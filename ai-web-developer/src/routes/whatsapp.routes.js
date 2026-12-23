import { Router } from 'express';
import requireAdmin from '../middleware/adminAuth.js';
import { adminAuthLimiter, webhookLimiter } from '../middleware/rateLimit.js';
import {
  getWhatsAppStatus,
  logoutWebBot,
  receiveWebhook,
  restartWebBot,
  simulate,
  startWebBot,
  verifyWebhook,
} from '../controllers/whatsappController.js';

// Router publik: webhook Meta (diverifikasi lewat verify token / signature) dan simulator khusus admin.
const router = Router();

router.get('/webhooks/whatsapp', verifyWebhook);
router.post('/webhooks/whatsapp', webhookLimiter, receiveWebhook);
router.post('/simulator/whatsapp', adminAuthLimiter, requireAdmin, simulate);
router.get('/whatsapp/status', adminAuthLimiter, requireAdmin, getWhatsAppStatus);
// Bot WhatsApp via scan QR (WhatsApp Web/Baileys) — khusus admin.
router.post('/whatsapp/web/start', adminAuthLimiter, requireAdmin, startWebBot);
router.post('/whatsapp/web/restart', adminAuthLimiter, requireAdmin, restartWebBot);
router.post('/whatsapp/web/logout', adminAuthLimiter, requireAdmin, logoutWebBot);

export default router;
