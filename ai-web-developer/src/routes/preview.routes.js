import { Router } from 'express';
import { submitPreviewContact } from '../controllers/previewController.js';

const router = Router();

router.post('/preview/:slug/contact', submitPreviewContact);

export default router;
