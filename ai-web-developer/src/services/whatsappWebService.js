import fs from 'node:fs/promises';
import QRCode from 'qrcode';
import pino from 'pino';
import config from '../config/env.js';
import { badRequest } from '../utils/errors.js';
import { normalizePhone } from '../utils/helpers.js';
import { computeTypingDelayMs, sleep } from '../utils/typingEffect.js';
import { logActivity } from './activityLogService.js';
import { isBotOperationalNow } from './operatingHoursService.js';

/**
 * Transport WhatsApp Web (QR) memakai Baileys.
 *
 * Modul ini sengaja tidak mengimpor whatsappService.js agar tidak terjadi circular import:
 * whatsappService mendaftarkan handler pesan masuk lewat setWhatsAppWebIncomingHandler().
 * Library Baileys baru di-import saat koneksi dimulai (dynamic import) supaya test/CLI tidak berat.
 */

const logger = pino({ level: 'silent' });

const state = {
  started: false,
  connecting: false,
  connected: false,
  user: null,
  qr: null,
  qrDataUrl: null,
  qrGeneratedAt: null,
  lastConnectedAt: null,
  lastDisconnectedAt: null,
  lastDisconnectCode: null,
  lastDisconnectReason: null,
  lastError: null,
  reconnectAttempts: 0,
  reconnectScheduledAt: null,
  needsPairing: false,
  startedAt: null,
  stoppedAt: null,
  presenceAvailable: null,
};

let sock = null;
let baileys = null;
let starting = false;
let manualStop = false;
let generation = 0;
let reconnectTimer = null;
let presenceTimer = null;
let incomingHandler = null;

const PRESENCE_SYNC_MS = 60000;

export function setWhatsAppWebIncomingHandler(handler) {
  incomingHandler = typeof handler === 'function' ? handler : null;
}

export function isWhatsAppWebEnabled() {
  return Boolean(config.whatsappWeb.enabled);
}

export function isWhatsAppWebConnected() {
  return Boolean(sock && state.connected);
}

export function getWhatsAppWebStatus() {
  return {
    enabled: Boolean(config.whatsappWeb.enabled),
    started: state.started,
    connecting: state.connecting,
    connected: Boolean(state.connected && sock),
    user: state.user,
    qr_data_url: state.qrDataUrl,
    qr_generated_at: state.qrGeneratedAt,
    last_connected_at: state.lastConnectedAt,
    last_disconnected_at: state.lastDisconnectedAt,
    last_disconnect_code: state.lastDisconnectCode,
    last_disconnect_reason: state.lastDisconnectReason,
    last_error: state.lastError,
    reconnect_attempts: state.reconnectAttempts,
    reconnect_scheduled_at: state.reconnectScheduledAt,
    needs_pairing: state.needsPairing,
    started_at: state.startedAt,
    stopped_at: state.stoppedAt,
    presence_available: state.presenceAvailable,
    typing_enabled: Boolean(config.whatsappWeb.typing.enabled),
  };
}

async function loadBaileys() {
  if (!baileys) baileys = await import('@whiskeysockets/baileys');
  return baileys;
}

function normalizeJid(jid) {
  try {
    if (baileys?.jidNormalizedUser && typeof jid === 'string') return baileys.jidNormalizedUser(jid);
  } catch {
    // abaikan; pakai nilai asli
  }
  return jid;
}

function formatDisconnectReason(code) {
  if (!code || !baileys?.DisconnectReason) return null;
  const reason = baileys.DisconnectReason[code];
  return typeof reason === 'string' ? reason : null;
}

async function logWebActivity(action, status, summary, output = null) {
  await logActivity({
    agent: 'whatsapp',
    action,
    status,
    output,
    summary,
  }).catch(() => {});
}

function clearReconnectTimer() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  state.reconnectScheduledAt = null;
}

function stopPresenceSync() {
  if (presenceTimer) {
    clearInterval(presenceTimer);
    presenceTimer = null;
  }
  state.presenceAvailable = null;
}

/**
 * Menyelaraskan status online bot dengan jam operasional:
 * - dalam jam operasional: presence "available"
 * - di luar jam operasional: presence "unavailable" (bot tidak membalas pesan)
 */
async function syncBotPresence({ force = false } = {}) {
  if (!sock || !state.connected) return;
  const available = isBotOperationalNow();
  if (!force && state.presenceAvailable === available) return;
  try {
    await sock.sendPresenceUpdate?.(available ? 'available' : 'unavailable');
    state.presenceAvailable = available;
  } catch (error) {
    console.warn(`[whatsapp-web] Gagal memperbarui presence bot: ${error.message}`);
  }
}

function startPresenceSync() {
  if (presenceTimer) clearInterval(presenceTimer);
  presenceTimer = setInterval(() => {
    syncBotPresence().catch(() => {});
  }, PRESENCE_SYNC_MS);
  presenceTimer.unref?.();
}

async function clearAuthDir() {
  try {
    await fs.rm(config.whatsappWeb.authDir, { recursive: true, force: true });
  } catch (error) {
    console.error(`[whatsapp-web] Gagal membersihkan folder sesi: ${error.message}`);
  }
}

function unwrapMessage(message) {
  let current = message;
  for (let i = 0; i < 3 && current && typeof current === 'object'; i += 1) {
    if (current.ephemeralMessage?.message) {
      current = current.ephemeralMessage.message;
      continue;
    }
    if (current.viewOnceMessage?.message) {
      current = current.viewOnceMessage.message;
      continue;
    }
    if (current.viewOnceMessageV2?.message) {
      current = current.viewOnceMessageV2.message;
      continue;
    }
    if (current.documentWithCaptionMessage?.message) {
      current = current.documentWithCaptionMessage.message;
      continue;
    }
    break;
  }
  return current;
}

function extractWebContent(lib, rawMessage) {
  const message = unwrapMessage(rawMessage);
  if (!message) return null;
  const type = lib.getContentType?.(message);
  if (!type) return null;
  const content = message[type];

  switch (type) {
    case 'conversation':
      return { messageType: 'text', rawType: 'text', content: typeof content === 'string' ? content : '' };
    case 'extendedTextMessage':
      return { messageType: 'text', rawType: 'text', content: content?.text || '' };
    case 'imageMessage':
      return { messageType: 'image', rawType: 'image', content: content?.caption || '[Lampiran gambar]' };
    case 'videoMessage':
      return { messageType: 'video', rawType: 'video', content: content?.caption || '[Lampiran video]' };
    case 'audioMessage':
      return { messageType: 'audio', rawType: 'audio', content: '[Lampiran audio]' };
    case 'documentMessage':
      return {
        messageType: 'document',
        rawType: 'document',
        content: content?.caption || `[Lampiran dokumen] ${content?.fileName || ''}`.trim(),
      };
    case 'locationMessage': {
      const parts = [
        content?.name,
        content?.address,
        content?.degreesLatitude !== undefined ? `(${content?.degreesLatitude}, ${content?.degreesLongitude})` : null,
      ].filter(Boolean);
      return { messageType: 'location', rawType: 'location', content: `[Lokasi] ${parts.join(' - ') || 'Lokasi dibagikan'}` };
    }
    case 'buttonsResponseMessage':
      return {
        messageType: 'text',
        rawType: 'buttons_response',
        content: content?.selectedDisplayText || content?.selectedButtonId || '[Tombol dipilih]',
      };
    case 'listResponseMessage':
      return {
        messageType: 'text',
        rawType: 'list_response',
        content: content?.title || content?.singleSelectReply?.selectedRowId || '[Daftar dipilih]',
      };
    case 'templateButtonReplyMessage':
      return {
        messageType: 'text',
        rawType: 'template_button_reply',
        content: content?.selectedDisplayText || content?.selectedId || '[Tombol dipilih]',
      };
    case 'reactionMessage':
    case 'protocolMessage':
    case 'senderKeyDistributionMessage':
      return null;
    default:
      return { messageType: 'system', rawType: type, content: `[Pesan bertipe ${type} belum didukung]` };
  }
}

/**
 * Menentukan nomor telepon pengirim dari key pesan Baileys.
 * Mendukung JID telepon (@s.whatsapp.net) dan LID (@lid) yang dipetakan ke nomor telepon.
 */
async function resolveSenderPhone(key) {
  const candidates = [key?.remoteJidAlt, key?.remoteJid].filter((jid) => typeof jid === 'string' && jid);
  let pnJid = candidates.find((jid) => normalizeJid(jid).endsWith('@s.whatsapp.net'));

  if (!pnJid) {
    const lidJid = candidates.find((jid) => normalizeJid(jid).endsWith('@lid'));
    if (lidJid) {
      try {
        const mapped = await sock?.signalRepository?.lidMapping?.getPNForLID?.(normalizeJid(lidJid));
        if (mapped) pnJid = mapped;
      } catch {
        // pemetaan LID gagal; pesan akan dilewati
      }
    }
  }

  if (!pnJid) return null;
  const user = normalizeJid(pnJid).split('@')[0].split(':')[0];
  const phone = normalizePhone(user);
  return phone.length >= 8 && phone.length <= 18 ? phone : null;
}

/**
 * Meneruskan event pesan masuk (format sama dengan event webhook) ke handler yang terdaftar
 * di whatsappService. Diekspor agar mudah diuji tanpa koneksi WhatsApp sungguhan.
 */
export async function processWebIncomingEvent(event) {
  if (!incomingHandler) {
    console.warn('[whatsapp-web] Handler pesan masuk belum terdaftar.');
    return { handled: false };
  }
  return incomingHandler(event);
}

function scheduleReconnect(delayOverride = null) {
  if (manualStop || !config.whatsappWeb.enabled) return;
  clearReconnectTimer();
  const attempt = state.reconnectAttempts + 1;
  state.reconnectAttempts = attempt;
  const delay =
    delayOverride !== null
      ? Math.max(0, Number(delayOverride) || 0)
      : Math.min(config.whatsappWeb.reconnectBaseMs * 2 ** Math.min(attempt - 1, 5), 60000);
  state.reconnectScheduledAt = new Date(Date.now() + delay).toISOString();
  console.log(`[whatsapp-web] Menghubungkan ulang dalam ${delay} ms (percobaan ${attempt}).`);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (manualStop) return;
    connectSocket().catch((error) => {
      console.error(`[whatsapp-web] Gagal menghubungkan ulang: ${error.message}`);
    });
  }, delay);
  reconnectTimer.unref?.();
}

async function handleConnectionUpdate(update, gen) {
  if (gen !== generation) return;
  const { connection, lastDisconnect, qr } = update || {};

  if (qr) {
    try {
      const dataUrl = await QRCode.toDataURL(qr, { errorCorrectionLevel: 'M', margin: 1, width: 320 });
      if (gen !== generation) return;
      state.qr = qr;
      state.qrDataUrl = dataUrl;
      state.qrGeneratedAt = new Date().toISOString();
      state.connecting = true;
      state.connected = false;
      state.lastError = null;
      console.log('[whatsapp-web] QR tersedia — buka Dashboard > Simulator WA untuk scan.');
    } catch (error) {
      state.lastError = `Gagal membuat QR: ${error.message}`;
    }
    return;
  }

  if (connection === 'open') {
    const user = sock?.user || null;
    const jid = user?.id ? normalizeJid(user.id) : null;
    const phone = jid ? normalizePhone(jid.split('@')[0].split(':')[0]) : null;
    state.connected = true;
    state.connecting = false;
    state.qr = null;
    state.qrDataUrl = null;
    state.qrGeneratedAt = null;
    state.lastError = null;
    state.needsPairing = false;
    state.reconnectAttempts = 0;
    state.reconnectScheduledAt = null;
    state.lastConnectedAt = new Date().toISOString();
    state.user = { id: jid, phone: phone || null, name: user?.name || null };
    console.log(`[whatsapp-web] Terhubung ke WhatsApp${phone ? ` sebagai +${phone}` : ''}.`);
    // Presence mengikuti jadwal operasional; dicek berkala agar berubah otomatis saat jam buka/tutup.
    state.presenceAvailable = null;
    syncBotPresence({ force: true }).catch(() => {});
    startPresenceSync();
    await logWebActivity(
      'whatsapp_web_connected',
      'success',
      `Bot WhatsApp (QR) terhubung${phone ? ` sebagai +${phone}` : ''}.`,
      { user: state.user },
    );
    return;
  }

  if (connection === 'close') {
    const err = lastDisconnect?.error;
    const code = err?.output?.statusCode ?? err?.statusCode ?? null;
    const reason = formatDisconnectReason(code) || (code ? `code_${code}` : 'unknown');
    const errMessage = err?.message || null;
    const wasConnected = state.connected;
    const previousSock = sock;

    // Naikkan generation agar event susulan dari socket lama diabaikan.
    generation += 1;
    stopPresenceSync();
    sock = null;
    state.connected = false;
    state.connecting = false;
    state.qr = null;
    state.qrDataUrl = null;
    state.qrGeneratedAt = null;
    state.lastDisconnectedAt = new Date().toISOString();
    state.lastDisconnectCode = code;
    state.lastDisconnectReason = reason;
    state.needsPairing = false;
    state.reconnectScheduledAt = null;
    try {
      previousSock?.end?.(undefined);
    } catch {
      // abaikan
    }

    if (manualStop) {
      console.log('[whatsapp-web] Koneksi dihentikan.');
      return;
    }

    // 401 loggedOut, 403 forbidden, 411 multidevice mismatch: sesi tidak dapat dipakai ulang.
    if (code === 401 || code === 403 || code === 411) {
      state.lastError =
        code === 401
          ? 'Sesi logout dari perangkat tertaut. Klik "Mulai / Tampilkan QR" lalu scan ulang.'
          : errMessage || `Koneksi ditolak WhatsApp (${reason}).`;
      state.needsPairing = true;
      state.started = false;
      await clearAuthDir();
      console.error(`[whatsapp-web] Terputus (${reason}): ${state.lastError}`);
      await logWebActivity(
        'whatsapp_web_disconnected',
        'warning',
        `Bot WhatsApp (QR) terputus: ${reason}${errMessage ? ` (${errMessage})` : ''}. Perlu scan QR ulang.`,
        { code, reason, error: errMessage, was_connected: wasConnected },
      );
      return;
    }

    state.lastError = errMessage || `Koneksi terputus (${reason}). Menghubungkan ulang...`;
    console.warn(`[whatsapp-web] Koneksi terputus (${reason}, code ${code ?? '-'}).`);
    await logWebActivity(
      'whatsapp_web_disconnected',
      'warning',
      `Bot WhatsApp (QR) terputus: ${reason}. Akan mencoba menghubungkan ulang.`,
      { code, reason, error: errMessage, was_connected: wasConnected },
    );

    // restartRequired (515) → langsung sambung ulang; kode lain → backoff bertahap.
    scheduleReconnect(code === 515 ? 250 : null);
  }
}

async function handleMessagesUpsert(upsert, gen) {
  if (gen !== generation) return;
  const lib = baileys;
  if (!lib) return;
  const messages = Array.isArray(upsert?.messages) ? upsert.messages : [];
  // Hanya pesan real-time; riwayat sinkronisasi (append) tidak dibalas.
  if ((upsert?.type || 'notify') !== 'notify') return;

  for (const msg of messages) {
    try {
      if (!msg?.message || msg.key?.fromMe) continue;
      const remoteJid = msg.key?.remoteJid || '';
      if (!remoteJid || remoteJid === 'status@broadcast') continue;
      if (lib.isJidGroup?.(remoteJid) || lib.isJidBroadcast?.(remoteJid) || lib.isJidNewsletter?.(remoteJid)) continue;
      if (remoteJid.endsWith('@broadcast') || remoteJid.endsWith('@newsletter')) continue;

      const extracted = extractWebContent(lib, msg.message);
      if (!extracted) continue;

      const phone = await resolveSenderPhone(msg.key);
      if (!phone) {
        console.warn('[whatsapp-web] Nomor pengirim tidak dapat ditentukan; pesan dilewati.');
        continue;
      }
      const waMessageId = msg.key?.id || null;
      if (!waMessageId) continue;

      await processWebIncomingEvent({
        waMessageId,
        from: phone,
        profileName: msg.pushName || null,
        messageType: extracted.messageType,
        rawType: extracted.rawType,
        content: extracted.content || '[Pesan kosong]',
        timestamp: msg.messageTimestamp ? String(msg.messageTimestamp) : null,
        source: 'whatsapp_web',
      });
    } catch (error) {
      console.error(`[whatsapp-web] Gagal memproses pesan masuk: ${error.message}`);
    }
  }
}

async function connectSocket() {
  if (starting) return;
  if (manualStop) return;
  starting = true;
  clearReconnectTimer();
  const gen = ++generation;

  try {
    const lib = await loadBaileys();
    const { state: authState, saveCreds } = await lib.useMultiFileAuthState(config.whatsappWeb.authDir);

    let version;
    try {
      ({ version } = await lib.fetchLatestBaileysVersion());
    } catch {
      version = undefined;
    }

    const makeSocket = lib.makeWASocket ?? lib.default;
    const nextSock = makeSocket({
      ...(version ? { version } : {}),
      logger,
      auth: {
        creds: authState.creds,
        keys: lib.makeCacheableSignalKeyStore(authState.keys, logger),
      },
      browser: lib.Browsers?.appropriate ? lib.Browsers.appropriate('Chrome') : undefined,
      printQRInTerminal: false,
      markOnlineOnConnect: false,
      syncFullHistory: false,
      generateHighQualityLinkPreview: false,
      getMessage: async () => undefined,
    });

    if (gen !== generation || manualStop) {
      try {
        nextSock.end?.(undefined);
      } catch {
        // abaikan
      }
      return;
    }

    sock = nextSock;
    state.started = true;
    state.connecting = true;
    state.connected = false;
    state.needsPairing = false;
    state.lastError = null;
    state.stoppedAt = null;
    if (!state.startedAt) state.startedAt = new Date().toISOString();

    nextSock.ev.on('creds.update', saveCreds);
    nextSock.ev.on('connection.update', (update) => {
      handleConnectionUpdate(update, gen).catch((error) => {
        console.error(`[whatsapp-web] Error connection.update: ${error.message}`);
      });
    });
    nextSock.ev.on('messages.upsert', (upsert) => {
      handleMessagesUpsert(upsert, gen).catch((error) => {
        console.error(`[whatsapp-web] Error messages.upsert: ${error.message}`);
      });
    });
  } catch (error) {
    state.connecting = false;
    state.connected = false;
    state.lastError = error.message;
    console.error(`[whatsapp-web] Gagal membuat koneksi: ${error.message}`);
    scheduleReconnect();
  } finally {
    starting = false;
  }
}

/**
 * Memulai bot WhatsApp QR. Bila sudah berjalan dan restart=false, status saat ini dikembalikan.
 */
export async function startWhatsAppWeb({ restart = false } = {}) {
  if (!config.whatsappWeb.enabled) {
    throw badRequest('Bot WhatsApp QR dinonaktifkan (WHATSAPP_WEB_ENABLED=false di .env).');
  }
  if (starting) return getWhatsAppWebStatus();

  const alreadyActive = state.started && (state.connected || state.connecting || state.qrDataUrl || reconnectTimer);
  if (alreadyActive && !restart) return getWhatsAppWebStatus();

  if (restart && (sock || reconnectTimer || state.started || starting)) {
    await stopWhatsAppWeb();
  }

  manualStop = false;
  state.started = true;
  state.connecting = true;
  state.needsPairing = false;
  state.lastError = null;
  state.reconnectAttempts = 0;
  state.startedAt = new Date().toISOString();
  state.stoppedAt = null;
  await connectSocket();
  return getWhatsAppWebStatus();
}

export async function stopWhatsAppWeb({ logout = false } = {}) {
  manualStop = true;
  clearReconnectTimer();
  stopPresenceSync();
  generation += 1;
  const current = sock;
  sock = null;
  state.connected = false;
  state.connecting = false;
  state.qr = null;
  state.qrDataUrl = null;
  state.qrGeneratedAt = null;
  state.reconnectScheduledAt = null;

  if (current) {
    try {
      if (logout && typeof current.logout === 'function') await current.logout();
    } catch (error) {
      console.warn(`[whatsapp-web] Logout socket: ${error.message}`);
    }
    try {
      current.end?.(undefined);
    } catch {
      // abaikan
    }
  }

  state.started = false;
  state.stoppedAt = new Date().toISOString();

  if (logout) {
    await clearAuthDir();
    state.needsPairing = false;
    state.user = null;
    state.lastError = null;
    state.reconnectAttempts = 0;
    await logWebActivity('whatsapp_web_logout', 'info', 'Bot WhatsApp (QR) di-logout; sesi perangkat tertaut dihapus.');
  }
}

export async function restartWhatsAppWeb() {
  if (!config.whatsappWeb.enabled) {
    throw badRequest('Bot WhatsApp QR dinonaktifkan (WHATSAPP_WEB_ENABLED=false di .env).');
  }
  await stopWhatsAppWeb();
  return startWhatsAppWeb();
}

export async function logoutWhatsAppWeb() {
  await stopWhatsAppWeb({ logout: true });
  return getWhatsAppWebStatus();
}

/**
 * Mengirim pesan teks lewat socket WhatsApp Web yang sedang terhubung.
 * Bila efek mengetik aktif, kirim presence "composing" lebih dulu, beri jeda
 * proporsional panjang balasan, lalu akhiri dengan "paused" setelah terkirim.
 */
export async function sendViaWhatsAppWeb(to, text) {
  if (!sock || !state.connected) {
    throw new Error('Bot WhatsApp (QR) belum terhubung. Scan QR di dashboard terlebih dahulu.');
  }
  const recipient = normalizePhone(to);
  if (!recipient) throw new Error('Nomor tujuan WhatsApp tidak valid.');
  const jid = `${recipient}@s.whatsapp.net`;
  const typing = config.whatsappWeb.typing;
  const delayMs = computeTypingDelayMs(text, typing);
  let composing = false;

  if (typing.enabled) {
    try {
      await sock.sendPresenceUpdate('composing', jid);
      composing = true;
    } catch {
      // Presence gagal tidak boleh menggagalkan pengiriman pesan.
    }
  }

  try {
    if (delayMs > 0) await sleep(delayMs);
    const sent = await sock.sendMessage(jid, { text });
    return {
      sent: true,
      dryRun: false,
      waMessageId: sent?.key?.id ?? null,
      transport: 'whatsapp_web',
    };
  } finally {
    if (composing) {
      try {
        await sock.sendPresenceUpdate('paused', jid);
      } catch {
        // abaikan
      }
    }
  }
}
