import { Router } from 'express';
import healthRoutes from './health.routes.js';
import adminRoutes from './admin.routes.js';
import whatsappRoutes from './whatsapp.routes.js';
import previewRoutes from './preview.routes.js';
import requireAdmin from '../middleware/adminAuth.js';
import { adminAuthLimiter } from '../middleware/rateLimit.js';

const router = Router();

// Publik
router.use('/health', healthRoutes);
router.use('/', whatsappRoutes);
router.use('/', previewRoutes);

// Admin (wajib x-admin-key atau Authorization: Bearer <ADMIN_API_KEY>)
const adminPrefixes = [
  '/dashboard',
  '/clients',
  '/conversations',
  '/messages',
  '/projects',
  '/project-requests',
  '/maintenance',
  '/ai-activities',
  '/reports',
  '/project-files',
];
for (const prefix of adminPrefixes) {
  router.use(prefix, adminAuthLimiter, requireAdmin);
}
router.use('/', adminRoutes);

export default router;
