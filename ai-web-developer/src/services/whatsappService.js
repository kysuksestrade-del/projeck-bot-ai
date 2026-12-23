import crypto from 'node:crypto';
import axios from 'axios';
import config from '../config/env.js';
import { AppError, badRequest } from '../utils/errors.js';
import { normalizePhone, requireString, truncate } from '../utils/helpers.js';
import { findOrCreateClientByPhone, getClientById } from './clientService.js';
import {
  addMessage,
  findMessageByWaId,
  findOrCreateOpenConversation,
  getConversationById,
  getMessageById,
  listMessagesByConversation,
  updateMessageStatusByWaId,
} from './conversationService.js';
import { logActivity } from './activityLogService.js';
import { handleIncomingClientMessage } from '../agents/clientSupportAgent.js';
import { getOperatingHoursStatus } from './operatingHoursService.js';
import {
  getWhatsAppWebStatus,
  isWhatsAppWebConnected,
  sendViaWhatsAppWeb,
  setWhatsAppWebIncomingHandler,
  startWhatsAppWeb,
  stopWhatsAppWeb,
} from './whatsappWebService.js';

const MEDIA_TYPES = new Set(['image', 'document', 'audio', 'video', 'location']);

export function isWhatsAppConfigured() {
  return Boolean(config.whatsapp.accessToken && config.whatsapp.phoneNumberId);
}

/**
 * Transport yang benar-benar aktif saat ini:
 * - cloud_api    : Meta WhatsApp Cloud API siap dipakai
 * - whatsapp_web : Bot QR (WhatsApp Web/Baileys) sedang terhubung
 * - dry_run      : belum ada transport aktif atau dry-run dipaksa
 */
export function getActiveWhatsAppTransport() {
  if (config.whatsapp.forceDryRun) return 'dry_run';
  if (config.whatsapp.cloudConfigured) return 'cloud_api';
  if (config.whatsappWeb.enabled && isWhatsAppWebConnected()) return 'whatsapp_web';
  return 'dry_run';
}

export function isWhatsAppDryRun() {
  return getActiveWhatsAppTransport() === 'dry_run';
}

export async function startWhatsAppTransport() {
  if (!config.whatsappWeb.enabled) return null;
  return startWhatsAppWeb();
}

export async function stopWhatsAppTransport() {
  await stopWhatsAppWeb();
}

export function getWhatsAppTransportStatus() {
  return {
    active_transport: getActiveWhatsAppTransport(),
    cloud_configured: Boolean(config.whatsapp.cloudConfigured),
    dry_run: isWhatsAppDryRun(),
    force_dry_run: Boolean(config.whatsapp.forceDryRun),
    web: getWhatsAppWebStatus(),
    operating_hours: getOperatingHoursStatus(),
  };
}

export function verifyWebhookSignature(rawBody, signatureHeader) {
  // Fail-closed: tanpa APP_SECRET, signature tidak bisa diverifikasi.
  if (!config.whatsapp.appSecret) return false;
  if (!rawBody || !signatureHeader || typeof signatureHeader !== 'string') return false;

  const expected = `sha256=${crypto.createHmac('sha256', config.whatsapp.appSecret).update(rawBody).digest('hex')}`;
  const providedBuffer = Buffer.from(signatureHeader);
  const expectedBuffer = Buffer.from(expected);
  if (providedBuffer.length !== expectedBuffer.length) return false;
  return crypto.timingSafeEqual(providedBuffer, expectedBuffer);
}

export async function sendTextMessage(to, body) {
  const text = requireString(body, 'Isi pesan WhatsApp', { min: 1, max: 4096 });
  const recipient = normalizePhone(to);
  if (!recipient) throw badRequest('Nomor tujuan WhatsApp tidak valid.');

  if (config.whatsapp.forceDryRun) {
    console.log(`[whatsapp] DRY-RUN ke ${recipient}: ${truncate(text, 120)}`);
    return { sent: false, dryRun: true, waMessageId: null, transport: 'dry_run' };
  }

  if (!config.whatsapp.cloudConfigured) {
    if (config.whatsappWeb.enabled && isWhatsAppWebConnected()) {
      try {
        const sent = await sendViaWhatsAppWeb(recipient, text);
        return {
          sent: true,
          dryRun: false,
          waMessageId: sent.waMessageId ?? null,
          transport: 'whatsapp_web',
        };
      } catch (error) {
        throw new Error(`Gagal mengirim pesan WhatsApp: ${error.message}`);
      }
    }
    console.log(
      `[whatsapp] DRY-RUN ke ${recipient} (${config.whatsappWeb.enabled ? 'bot QR belum terhubung' : 'Cloud API & bot QR belum dikonfigurasi'}): ${truncate(text, 120)}`,
    );
    return { sent: false, dryRun: true, waMessageId: null, transport: 'dry_run' };
  }

  const url = `https://graph.facebook.com/${config.whatsapp.apiVersion}/${config.whatsapp.phoneNumberId}/messages`;
  try {
    const response = await axios.post(
      url,
      {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: recipient,
        type: 'text',
        text: { preview_url: false, body: text },
      },
      {
        headers: {
          Authorization: `Bearer ${config.whatsapp.accessToken}`,
          'Content-Type': 'application/json',
        },
        timeout: 20000,
      },
    );
    return {
      sent: true,
      dryRun: false,
      waMessageId: response.data?.messages?.[0]?.id ?? null,
      transport: 'cloud_api',
    };
  } catch (error) {
    const metaMessage = error?.response?.data?.error?.message || error.message;
    throw new Error(`Gagal mengirim pesan WhatsApp: ${metaMessage}`);
  }
}

function extractContent(message) {
  const type = message.type || 'unknown';
  switch (type) {
    case 'text':
      return { messageType: 'text', content: message.text?.body || '' };
    case 'button':
      return { messageType: 'text', content: message.button?.text || '' };
    case 'interactive': {
      const interactive = message.interactive || {};
      const content =
        interactive.button_reply?.title ||
        interactive.list_reply?.title ||
        interactive.nfm_reply?.response_json ||
        '';
      return { messageType: 'text', content: content || '[Pesan interaktif]' };
    }
    case 'image':
      return { messageType: 'image', content: message.image?.caption || '[Lampiran gambar]' };
    case 'document':
      return {
        messageType: 'document',
        content: message.document?.caption || `[Lampiran dokumen] ${message.document?.filename || ''}`.trim(),
      };
    case 'audio':
      return { messageType: 'audio', content: '[Lampiran audio]' };
    case 'video':
      return { messageType: 'video', content: message.video?.caption || '[Lampiran video]' };
    case 'location': {
      const loc = message.location || {};
      const parts = [loc.name, loc.address, loc.latitude !== undefined ? `(${loc.latitude}, ${loc.longitude})` : null].filter(Boolean);
      return { messageType: 'location', content: `[Lokasi] ${parts.join(' - ') || 'Lokasi dibagikan'}` };
    }
    default:
      return { messageType: 'system', content: `[Pesan bertipe ${type} belum didukung]` };
  }
}

export function extractWebhookEvents(payload = {}) {
  const events = [];
  const statusUpdates = [];

  for (const entry of Array.isArray(payload.entry) ? payload.entry : []) {
    for (const change of Array.isArray(entry.changes) ? entry.changes : []) {
      const value = change?.value || {};
      const contacts = Array.isArray(value.contacts) ? value.contacts : [];
      const contactByWaId = new Map(contacts.map((contact) => [String(contact.wa_id ?? contact.user_id ?? ''), contact]));

      for (const status of Array.isArray(value.statuses) ? value.statuses : []) {
        if (status?.id && status?.status) {
          statusUpdates.push({ waMessageId: status.id, status: status.status, recipient: status.recipient_id || null });
        }
      }

      for (const message of Array.isArray(value.messages) ? value.messages : []) {
        if (!message?.from || !message?.id) continue;
        const contact = contactByWaId.get(String(message.from));
        const extracted = extractContent(message);
        events.push({
          waMessageId: message.id,
          from: message.from,
          profileName: contact?.profile?.name || null,
          timestamp: message.timestamp || null,
          phoneNumberId: value.metadata?.phone_number_id || null,
          displayPhoneNumber: value.metadata?.display_phone_number || null,
          rawType: message.type || 'unknown',
          ...extracted,
        });
      }
    }
  }

  return { events, statusUpdates };
}

/**
 * Menyimpan satu event pesan masuk (dari webhook Cloud API maupun Bot QR/WhatsApp Web)
 * lalu menjadwalkan pemrosesan agen di background. Mengembalikan null bila duplikat.
 */
async function acceptIncomingEvent(event, { source = 'cloud_api' } = {}) {
  if (!event?.waMessageId || !event?.from) return null;

  const existing = await findMessageByWaId(event.waMessageId);
  if (existing) return null;

  const client = await findOrCreateClientByPhone(event.from, event.profileName);
  const conversation = await findOrCreateOpenConversation(client.id, 'whatsapp');
  const inbound = await addMessage({
    conversationId: conversation.id,
    clientId: client.id,
    direction: 'inbound',
    senderType: 'client',
    messageType: event.messageType,
    content: event.content || '[Pesan kosong]',
    waMessageId: event.waMessageId,
    status: 'received',
    metadata: {
      profile_name: event.profileName,
      wa_timestamp: event.timestamp,
      raw_type: event.rawType,
      phone_number_id: event.phoneNumberId ?? null,
      source,
    },
  });

  await logActivity({
    clientId: client.id,
    conversationId: conversation.id,
    agent: 'whatsapp',
    action: 'inbound_message',
    status: 'info',
    input: { wa_message_id: event.waMessageId, type: event.rawType, source },
    output: { message_id: inbound.id, conversation_id: conversation.id },
    summary:
      source === 'whatsapp_web'
        ? `Pesan masuk WhatsApp (bot QR) dari ${client.wa_phone} disimpan.`
        : `Pesan masuk WhatsApp dari ${client.wa_phone} disimpan.`,
  });

  const job = {
    clientId: client.id,
    conversationId: conversation.id,
    messageId: inbound.id,
  };

  setImmediate(() => {
    processIncomingMessage({ ...job, trigger: source === 'whatsapp_web' ? 'whatsapp_web' : 'webhook' }).catch((error) => {
      console.error(`[whatsapp] Gagal memproses pesan #${job.messageId}: ${error.message}`);
    });
  });

  return job;
}

/**
 * Handler event pesan masuk dari Bot QR (whatsappWebService).
 */
export async function handleIncomingWebEvent(event = {}) {
  const job = await acceptIncomingEvent(event, { source: 'whatsapp_web' });
  if (!job) return { handled: false, duplicate: true };
  return { handled: true, ...job };
}

setWhatsAppWebIncomingHandler(handleIncomingWebEvent);

/**
 * Menyimpan pesan masuk dan menjadwalkan pemrosesan AI di background.
 * Mengembalikan segera agar webhook Meta dapat dijawab cepat (200).
 */
export async function handleIncomingPayload(payload = {}) {
  const { events, statusUpdates } = extractWebhookEvents(payload);

  for (const update of statusUpdates) {
    await updateMessageStatusByWaId(update.waMessageId, update.status).catch(() => {});
  }

  const accepted = [];
  for (const event of events) {
    const job = await acceptIncomingEvent(event, { source: 'cloud_api' });
    if (job) accepted.push(job);
  }

  return { accepted, statusUpdates: statusUpdates.length, duplicates: events.length - accepted.length };
}

/**
 * Memproses satu pesan masuk: panggil AI/agen, kirim balasan, simpan pesan keluar.
 */
export async function processIncomingMessage({ clientId, conversationId, messageId, trigger = 'webhook' }) {
  const startedAt = Date.now();
  const client = await getClientById(clientId);
  const message = await getMessageById(messageId);
  if (message.direction !== 'inbound') throw badRequest('Pesan yang diproses harus pesan masuk (inbound).');

  // Di luar jam operasional bot tidak membalas dan tidak memicu proyek otomatis.
  // Pesan masuk tetap tersimpan di percakapan agar dapat ditindaklanjuti tim.
  const operatingHours = getOperatingHoursStatus();
  if (!operatingHours.is_open) {
    await logActivity({
      clientId,
      conversationId,
      agent: 'client_support',
      action: 'process_message',
      status: 'info',
      input: { message_id: message.id, trigger },
      output: { skipped: true, reason: 'outside_operating_hours', operating_hours: operatingHours },
      summary: `Pesan diterima di luar jam operasional (${operatingHours.label}); disimpan tanpa dibalas otomatis.`,
      durationMs: Date.now() - startedAt,
    });
    return {
      reply: null,
      mode: 'skipped',
      request: null,
      auto_project: null,
      skipped: true,
      skip_reason: 'outside_operating_hours',
      operating_hours: operatingHours,
      delivery: {
        sent: false,
        dryRun: isWhatsAppDryRun(),
        waMessageId: null,
        error: null,
        transport: null,
        skipped: true,
      },
      inboundMessage: message,
      outboundMessage: null,
    };
  }

  const allMessages = await listMessagesByConversation(conversationId);
  const history = allMessages.filter((item) => item.id <= message.id);

  let agentResult;
  let agentError = null;
  try {
    agentResult = await handleIncomingClientMessage({
      clientId,
      conversationId,
      history,
      text: message.content,
      messageType: message.message_type,
    });
  } catch (error) {
    agentError = error;
    console.error(`[whatsapp] Agent error untuk pesan #${message.id}: ${error.message}`);
    agentResult = {
      reply:
        'Mohon maaf, sistem kami sedang mengalami kendala teknis saat memproses pesan Anda. Pesan Anda sudah tersimpan dan tim kami akan segera menindaklanjuti.',
      mode: 'fallback',
      request: null,
      toolCalls: 0,
    };
    await logActivity({
      clientId,
      conversationId,
      agent: 'client_support',
      action: 'process_message',
      status: 'failed',
      input: { message_id: message.id, trigger },
      output: { error: error.message },
      summary: truncate(`Gagal memproses pesan: ${error.message}`, 300),
      durationMs: Date.now() - startedAt,
    });
  }

  let delivery = { sent: false, dryRun: isWhatsAppDryRun(), waMessageId: null, error: null, transport: null };
  try {
    const sent = await sendTextMessage(client.wa_phone, agentResult.reply);
    delivery = { ...sent, error: null };
  } catch (error) {
    delivery.error = error.message;
    console.error(`[whatsapp] ${error.message}`);
  }

  const status = delivery.sent ? 'sent' : delivery.dryRun ? 'queued' : 'failed';
  const outbound = await addMessage({
    conversationId,
    clientId,
    direction: 'outbound',
    senderType: 'ai',
    messageType: 'text',
    content: agentResult.reply,
    waMessageId: delivery.waMessageId,
    status,
    metadata: {
      mode: agentResult.mode,
      dry_run: delivery.dryRun,
      transport: delivery.transport ?? null,
      error: delivery.error,
      trigger,
      duration_ms: Date.now() - startedAt,
    },
  });

  await logActivity({
    clientId,
    conversationId,
    agent: 'client_support',
    action: 'outbound_message',
    status: delivery.error || agentError ? 'failed' : 'success',
    input: { message_id: message.id, trigger },
    output: {
      outbound_message_id: outbound.id,
      message_status: status,
      dry_run: delivery.dryRun,
      sent: delivery.sent,
      transport: delivery.transport ?? null,
      mode: agentResult.mode,
    },
    summary: delivery.dryRun
      ? 'Balasan disimpan sebagai pesan keluar (dry-run; belum dikirim ke WhatsApp).'
      : delivery.sent
        ? 'Balasan AI terkirim ke WhatsApp client.'
        : `Balasan gagal dikirim: ${delivery.error}`,
    durationMs: Date.now() - startedAt,
  });

  return {
    reply: agentResult.reply,
    mode: agentResult.mode,
    request: agentResult.request ?? null,
    auto_project: agentResult.autoProject ?? null,
    delivery,
    inboundMessage: message,
    outboundMessage: outbound,
  };
}

export async function sendProjectUpdate(projectId, text) {
  const { getProjectById } = await import('./projectService.js');
  const project = await getProjectById(projectId);
  const client = await getClientById(project.client_id);
  const conversation = await findOrCreateOpenConversation(client.id, 'whatsapp', `Proyek: ${project.name}`);

  let delivery = { sent: false, dryRun: isWhatsAppDryRun(), waMessageId: null, error: null, transport: null };
  try {
    const sent = await sendTextMessage(client.wa_phone, text);
    delivery = { ...sent, error: null };
  } catch (error) {
    delivery.error = error.message;
  }

  const status = delivery.sent ? 'sent' : delivery.dryRun ? 'queued' : 'failed';
  const message = await addMessage({
    conversationId: conversation.id,
    clientId: client.id,
    direction: 'outbound',
    senderType: 'ai',
    messageType: 'text',
    content: text,
    waMessageId: delivery.waMessageId,
    status,
    metadata: {
      project_id: project.id,
      notification: true,
      dry_run: delivery.dryRun,
      transport: delivery.transport ?? null,
      error: delivery.error,
    },
  });

  await logActivity({
    projectId: project.id,
    clientId: client.id,
    conversationId: conversation.id,
    agent: 'notification',
    action: 'send_project_update',
    status: delivery.error ? 'failed' : 'success',
    output: { message_id: message.id, status, sent: delivery.sent, dry_run: delivery.dryRun },
    summary: delivery.dryRun
      ? 'Notifikasi proyek disimpan sebagai pesan keluar (dry-run).'
      : delivery.sent
        ? 'Notifikasi proyek terkirim ke client.'
        : `Notifikasi proyek gagal dikirim: ${delivery.error}`,
  });

  return { message, delivery };
}

export async function sendManualReply(conversationId, input) {
  const content = requireString(input?.content, 'Isi pesan', { min: 1, max: 4096 });
  const conversation = await getConversationById(conversationId);
  const client = await getClientById(conversation.client_id);

  let delivery = { sent: false, dryRun: isWhatsAppDryRun(), waMessageId: null, error: null, transport: null };
  try {
    const sent = await sendTextMessage(client.wa_phone, content);
    delivery = { ...sent, error: null };
  } catch (error) {
    delivery.error = error.message;
  }

  const status = delivery.sent ? 'sent' : delivery.dryRun ? 'queued' : 'failed';
  const message = await addMessage({
    conversationId,
    clientId: client.id,
    direction: 'outbound',
    senderType: 'admin',
    messageType: 'text',
    content,
    waMessageId: delivery.waMessageId,
    status,
    metadata: {
      sent_by: 'admin',
      dry_run: delivery.dryRun,
      transport: delivery.transport ?? null,
      error: delivery.error,
    },
  });

  await logActivity({
    clientId: client.id,
    conversationId,
    agent: 'admin',
    action: 'manual_reply',
    status: delivery.error ? 'failed' : 'success',
    output: { message_id: message.id, status, sent: delivery.sent, dry_run: delivery.dryRun },
    summary: delivery.dryRun ? 'Balasan admin disimpan (dry-run).' : 'Balasan admin diproses.',
  });

  return { message, delivery };
}

/**
 * Simulator WhatsApp untuk dashboard: memproses pesan masuk secara sinkron tanpa webhook Meta.
 */
export async function simulateIncomingMessage({ phone, name = null, message }) {
  const text = requireString(message, 'Pesan', { min: 1, max: 4000 });
  const rawPhone = requireString(String(phone ?? ''), 'Nomor WhatsApp', { min: 6, max: 30 });
  const client = await findOrCreateClientByPhone(rawPhone, name);
  if (!client) throw new AppError(500, 'Gagal menyiapkan data client.');
  const conversation = await findOrCreateOpenConversation(client.id, 'whatsapp', 'Simulasi WhatsApp');
  const inbound = await addMessage({
    conversationId: conversation.id,
    clientId: client.id,
    direction: 'inbound',
    senderType: 'client',
    messageType: 'text',
    content: text,
    status: 'received',
    metadata: { source: 'simulator' },
  });

  const result = await processIncomingMessage({
    clientId: client.id,
    conversationId: conversation.id,
    messageId: inbound.id,
    trigger: 'simulator',
  });

  return {
    client: { id: client.id, name: client.name, business_name: client.business_name, wa_phone: client.wa_phone },
    conversation_id: conversation.id,
    ...result,
  };
}
