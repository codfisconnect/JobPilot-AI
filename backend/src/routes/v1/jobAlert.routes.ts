import { Router } from 'express';
import { JobAlertController } from '../../controllers/v1/jobAlert.controller.js';
import { authenticateJwt, requireRole } from '../../middleware/auth.middleware.js';

export const jobAlertRouter = Router();

// Public unsubscribe link (token verified)
jobAlertRouter.get('/unsubscribe', JobAlertController.unsubscribe);

// Authenticated candidate notification preferences
jobAlertRouter.get('/preferences', authenticateJwt, requireRole(['CANDIDATE']), JobAlertController.getPreferences);
jobAlertRouter.put('/preferences', authenticateJwt, requireRole(['CANDIDATE']), JobAlertController.updatePreferences);

// Outbox batch process & admin monitoring (Admin only)
jobAlertRouter.post('/process', authenticateJwt, requireRole(['ADMIN']), JobAlertController.processQueue);
jobAlertRouter.get('/admin/stats', authenticateJwt, requireRole(['ADMIN']), JobAlertController.getAdminStats);

