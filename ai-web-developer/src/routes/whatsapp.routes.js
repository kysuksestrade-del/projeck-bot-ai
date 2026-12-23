import { Router } from 'express';
import requireAdmin from '../middleware/adminAuth.js';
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
router.post('/webhooks/whatsapp', receiveWebhook);
router.post('/simulator/whatsapp', requireAdmin, simulate);
router.get('/whatsapp/status', requireAdmin, getWhatsAppStatus);
// Bot WhatsApp via scan QR (WhatsApp Web/Baileys) — khusus admin.
router.post('/whatsapp/web/start', requireAdmin, startWebBot);
router.post('/whatsapp/web/restart', requireAdmin, restartWebBot);
router.post('/whatsapp/web/logout', requireAdmin, logoutWebBot);

export default router;
