import { Router } from 'express';
import { ApplicationController } from './application.controller.js';
import { authenticateJwt } from '../../middleware/auth.middleware.js';

export const applicationRouter = Router();

// Strict candidate authentication required on all application endpoints
applicationRouter.use(authenticateJwt);

// Analytics
applicationRouter.get('/stats', ApplicationController.getStats);

// P1 three-flows (must precede /:id routes)
applicationRouter.post('/track-external', ApplicationController.trackExternal);
applicationRouter.post('/apply-internal', ApplicationController.applyInternal);
applicationRouter.get('/notifications', ApplicationController.listNotifications);
applicationRouter.post('/notifications/:id/read', ApplicationController.markNotificationRead);

// One-Click Application Orchestrator Endpoints
applicationRouter.post('/orchestrate/start', ApplicationController.startOrchestration);
applicationRouter.get('/orchestrate/:attemptId/status', ApplicationController.getOrchestrationStatus);
applicationRouter.post('/orchestrate/:attemptId/respond', ApplicationController.respondMissingField);
applicationRouter.post('/orchestrate/:attemptId/cancel', ApplicationController.cancelOrchestration);

// Application Automation Agent Start & Status (legacy bridge)
applicationRouter.post('/start', ApplicationController.startApplication);
applicationRouter.get('/tasks/:taskId', ApplicationController.getTaskStatus);

// Status and History
applicationRouter.post('/:id/status', ApplicationController.updateStatus);
applicationRouter.get('/:id/history', ApplicationController.getStatusHistory);

// Notes
applicationRouter.get('/:id/notes', ApplicationController.getNotes);
applicationRouter.post('/:id/notes', ApplicationController.addNote);
applicationRouter.delete('/:id/notes/:noteId', ApplicationController.deleteNote);

// Reminders
applicationRouter.get('/:id/reminders', ApplicationController.getReminders);
applicationRouter.post('/:id/reminders', ApplicationController.addReminder);
applicationRouter.delete('/:id/reminders/:reminderId', ApplicationController.deleteReminder);

// Applications CRUD
applicationRouter.get('/', ApplicationController.listApplications);
applicationRouter.get('/:id', ApplicationController.getApplicationById);
applicationRouter.post('/', ApplicationController.createApplication);
applicationRouter.patch('/:id', ApplicationController.updateApplication);
applicationRouter.delete('/:id', ApplicationController.deleteApplication);

// Saved Jobs router
export const savedJobRouter = Router();
savedJobRouter.use(authenticateJwt);
savedJobRouter.get('/', ApplicationController.listSavedJobs);
savedJobRouter.post('/:jobId', ApplicationController.saveJob);
savedJobRouter.delete('/:jobId', ApplicationController.removeSavedJob);
