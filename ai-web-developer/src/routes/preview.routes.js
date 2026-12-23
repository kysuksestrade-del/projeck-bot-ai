import { Router } from 'express';
import { submitPreviewContact } from '../controllers/previewController.js';
import { contactLimiter } from '../middleware/rateLimit.js';

const router = Router();

router.post('/preview/:slug/contact', contactLimiter, submitPreviewContact);

export default router;
