import config from '../config/env.js';
import { badRequest } from '../utils/errors.js';
import {
  getWhatsAppTransportStatus,
  handleIncomingPayload,
  isWhatsAppConfigured,
  simulateIncomingMessage,
  verifyWebhookSignature,
} from '../services/whatsappService.js';
import {
  logoutWhatsAppWeb,
  restartWhatsAppWeb,
  startWhatsAppWeb,
} from '../services/whatsappWebService.js';

function buildStatus() {
  const transport = getWhatsAppTransportStatus();
  return {
    configured: isWhatsAppConfigured(),
    dry_run: transport.dry_run,
    force_dry_run: transport.force_dry_run,
    transport: transport.active_transport,
    cloud_api_configured: transport.cloud_configured,
    app_secret_configured: Boolean(config.whatsapp.appSecret),
    auto_build_from_chat: config.chat.autoBuildFromChat,
    webhook_path: '/api/webhooks/whatsapp',
    operating_hours: transport.operating_hours,
    whatsapp_web: transport.web,
  };
}

export function verifyWebhook(req, res) {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && typeof token === 'string' && token === config.whatsapp.verifyToken) {
    return res.status(200).type('text/plain').send(String(challenge ?? ''));
  }
  return res.status(403).json({ success: false, error: { code: 403, message: 'Verifikasi webhook gagal.' } });
}

export async function receiveWebhook(req, res) {
  if (config.whatsapp.appSecret) {
    const signature = req.get('x-hub-signature-256');
    const valid = verifyWebhookSignature(req.rawBody, signature);
    if (!valid) {
      return res.status(401).json({ success: false, error: { code: 401, message: 'Signature webhook tidak valid.' } });
    }
  } else if (!config.whatsapp.allowUnsignedWebhook) {
    // Fail-closed: tanpa APP_SECRET, webhook publik tidak boleh memproses payload apa pun.
    return res.status(503).json({
      success: false,
      error: {
        code: 503,
        message: 'Webhook WhatsApp belum dikonfigurasi (WHATSAPP_APP_SECRET kosong).',
      },
    });
  }

  const payload = req.body && typeof req.body === 'object' ? req.body : {};
  try {
    const result = await handleIncomingPayload(payload);
    return res.status(200).json({ success: true, received: true, data: result });
  } catch (error) {
    // Balas 200 agar Meta tidak mengulang tanpa henti; detail error hanya dicatat di log server.
    console.error(`[whatsapp] Gagal memproses webhook: ${error.message}`);
    return res.status(200).json({ success: false, received: true, error: { code: 500, message: 'Pesan gagal diproses.' } });
  }
}

export async function simulate(req, res) {
  const body = req.body || {};
  if (!body.phone) throw badRequest('phone wajib diisi.');
  if (!body.message) throw badRequest('message wajib diisi.');
  const result = await simulateIncomingMessage({
    phone: body.phone,
    name: typeof body.name === 'string' ? body.name : null,
    message: body.message,
  });
  res.status(201).json({
    success: true,
    message: 'Pesan simulasi diproses.',
    data: result,
  });
}

export function getWhatsAppStatus(req, res) {
  res.json({ success: true, data: buildStatus() });
}

export async function startWebBot(req, res) {
  await startWhatsAppWeb();
  res.json({
    success: true,
    message: 'Bot WhatsApp (QR) dimulai. QR akan tampil otomatis di panel setelah diterbitkan WhatsApp.',
    data: buildStatus(),
  });
}

export async function restartWebBot(req, res) {
  await restartWhatsAppWeb();
  res.json({
    success: true,
    message: 'Bot WhatsApp (QR) di-restart. QR baru akan tampil otomatis di panel.',
    data: buildStatus(),
  });
}

export async function logoutWebBot(req, res) {
  await logoutWhatsAppWeb();
  res.json({
    success: true,
    message: 'Bot WhatsApp (QR) di-logout dan sesi perangkat tertaut dihapus.',
    data: buildStatus(),
  });
}
