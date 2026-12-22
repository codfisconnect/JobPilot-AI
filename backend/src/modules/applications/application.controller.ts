import type { Request, Response, NextFunction } from 'express';
import { ApplicationService } from './application.service.js';
import { SavedJobService } from './saved-job.service.js';
import {
  CreateApplicationSchema,
  UpdateApplicationSchema,
  UpdateApplicationStatusSchema,
  CreateApplicationNoteSchema,
  CreateApplicationReminderSchema,
  ApplicationFilterSchema,
  SaveJobBodySchema,
  TrackExternalSchema,
  ApplyInternalSchema
} from './application.schemas.js';

export class ApplicationController {
  // GET /api/v1/applications
  public static async listApplications(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const query = ApplicationFilterSchema.parse(req.query);
      const result = await ApplicationService.listApplications(userId, query);
      res.json({
        success: true,
        data: result.items,
        pagination: result.pagination
      });
    } catch (err) {
      next(err);
    }
  }

  // GET /api/v1/applications/stats
  public static async getStats(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const stats = await ApplicationService.getStats(userId);
      res.json({
        success: true,
        data: stats
      });
    } catch (err) {
      next(err);
    }
  }

  // GET /api/v1/applications/:id
  public static async getApplicationById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const application = await ApplicationService.getApplicationById(userId, id);
      res.json({
        success: true,
        data: application
      });
    } catch (err) {
      next(err);
    }
  }

  // POST /api/v1/applications
  public static async createApplication(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const body = CreateApplicationSchema.parse(req.body);
      const created = await ApplicationService.createApplication(userId, body);
      res.status(201).json({
        success: true,
        data: created
      });
    } catch (err) {
      next(err);
    }
  }

  // PATCH /api/v1/applications/:id
  public static async updateApplication(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const body = UpdateApplicationSchema.parse(req.body);
      const updated = await ApplicationService.updateApplication(userId, id, body);
      res.json({
        success: true,
        data: updated
      });
    } catch (err) {
      next(err);
    }
  }

  // DELETE /api/v1/applications/:id
  public static async deleteApplication(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const result = await ApplicationService.deleteApplication(userId, id);
      res.json({
        success: true,
        data: result
      });
    } catch (err) {
      next(err);
    }
  }

  // POST /api/v1/applications/:id/status
  public static async updateStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const body = UpdateApplicationStatusSchema.parse(req.body);
      const updated = await ApplicationService.updateStatus(userId, id, body);
      res.json({
        success: true,
        data: updated
      });
    } catch (err) {
      next(err);
    }
  }

  // GET /api/v1/applications/:id/history
  public static async getStatusHistory(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const history = await ApplicationService.getStatusHistory(userId, id);
      res.json({
        success: true,
        data: history
      });
    } catch (err) {
      next(err);
    }
  }

  // GET /api/v1/applications/:id/notes
  public static async getNotes(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const notes = await ApplicationService.getNotes(userId, id);
      res.json({
        success: true,
        data: notes
      });
    } catch (err) {
      next(err);
    }
  }

  // POST /api/v1/applications/:id/notes
  public static async addNote(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const body = CreateApplicationNoteSchema.parse(req.body);
      const note = await ApplicationService.addNote(userId, id, body);
      res.status(201).json({
        success: true,
        data: note
      });
    } catch (err) {
      next(err);
    }
  }

  // DELETE /api/v1/applications/:id/notes/:noteId
  public static async deleteNote(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const noteId = Array.isArray(req.params.noteId) ? req.params.noteId[0] : req.params.noteId;
      const result = await ApplicationService.deleteNote(userId, id, noteId);
      res.json({
        success: true,
        data: result
      });
    } catch (err) {
      next(err);
    }
  }

  // GET /api/v1/applications/:id/reminders
  public static async getReminders(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const reminders = await ApplicationService.getReminders(userId, id);
      res.json({
        success: true,
        data: reminders
      });
    } catch (err) {
      next(err);
    }
  }

  // POST /api/v1/applications/:id/reminders
  public static async addReminder(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const body = CreateApplicationReminderSchema.parse(req.body);
      const reminder = await ApplicationService.addReminder(userId, id, body);
      res.status(201).json({
        success: true,
        data: reminder
      });
    } catch (err) {
      next(err);
    }
  }

  // DELETE /api/v1/applications/:id/reminders/:reminderId
  public static async deleteReminder(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const reminderId = Array.isArray(req.params.reminderId) ? req.params.reminderId[0] : req.params.reminderId;
      const result = await ApplicationService.deleteReminder(userId, id, reminderId);
      res.json({
        success: true,
        data: result
      });
    } catch (err) {
      next(err);
    }
  }

  // GET /api/v1/saved-jobs
  public static async listSavedJobs(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const list = await SavedJobService.listSavedJobs(userId);
      res.json({
        success: true,
        data: list
      });
    } catch (err) {
      next(err);
    }
  }

  // POST /api/v1/saved-jobs/:jobId
  public static async saveJob(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const jobId = Array.isArray(req.params.jobId) ? req.params.jobId[0] : req.params.jobId;
      const body = SaveJobBodySchema.parse(req.body || {});
      const saved = await SavedJobService.saveJob(userId, jobId, body.notes);
      res.status(201).json({
        success: true,
        data: saved
      });
    } catch (err) {
      next(err);
    }
  }

  // DELETE /api/v1/saved-jobs/:jobId
  public static async removeSavedJob(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const jobId = Array.isArray(req.params.jobId) ? req.params.jobId[0] : req.params.jobId;
      const result = await SavedJobService.removeSavedJob(userId, jobId);
      res.json({
        success: true,
        data: result
      });
    } catch (err) {
      next(err);
    }
  }

  // POST /api/v1/applications/track-external (Source 1: viewed/clicked/self-reported)
  public static async trackExternal(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const body = TrackExternalSchema.parse(req.body);
      const result = await ApplicationService.trackExternal(req.user!.userId, body);
      res.json({ success: true, data: result });
    } catch (err) { next(err); }
  }

  // POST /api/v1/applications/apply-internal (Sources 2/3: in-app apply)
  public static async applyInternal(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const body = ApplyInternalSchema.parse(req.body);
      const result = await ApplicationService.applyInternal(req.user!.userId, body);
      res.status(201).json({ success: true, data: result });
    } catch (err) { next(err); }
  }

  // GET /api/v1/applications/notifications
  public static async listNotifications(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await ApplicationService.listNotifications(req.user!.userId);
      res.json({ success: true, data: result });
    } catch (err) { next(err); }
  }

  // POST /api/v1/applications/notifications/:id/read
  public static async markNotificationRead(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const result = await ApplicationService.markNotificationRead(req.user!.userId, id);
      res.json({ success: true, data: result });
    } catch (err) { next(err); }
  }

  // POST /api/v1/applications/orchestrate/start
  public static async startOrchestration(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const { ApplicationOrchestratorService } = await import('./applicationOrchestrator.service.js');
      const attempt = await ApplicationOrchestratorService.startAttempt(userId, req.body);
      res.status(201).json({
        success: true,
        data: attempt
      });
    } catch (err) {
      next(err);
    }
  }

  // GET /api/v1/applications/orchestrate/:attemptId/status
  public static async getOrchestrationStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const attemptId = Array.isArray(req.params.attemptId) ? req.params.attemptId[0] : req.params.attemptId;
      const { ApplicationOrchestratorService } = await import('./applicationOrchestrator.service.js');
      const attempt = ApplicationOrchestratorService.getAttemptStatus(userId, attemptId);
      res.json({
        success: true,
        data: attempt
      });
    } catch (err) {
      next(err);
    }
  }

  // POST /api/v1/applications/orchestrate/:attemptId/respond
  public static async respondMissingField(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const attemptId = Array.isArray(req.params.attemptId) ? req.params.attemptId[0] : req.params.attemptId;
      const { ApplicationOrchestratorService } = await import('./applicationOrchestrator.service.js');
      const attempt = await ApplicationOrchestratorService.respondMissingField(userId, attemptId, req.body);
      res.json({
        success: true,
        data: attempt
      });
    } catch (err) {
      next(err);
    }
  }

  // POST /api/v1/applications/orchestrate/:attemptId/cancel
  public static async cancelOrchestration(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const attemptId = Array.isArray(req.params.attemptId) ? req.params.attemptId[0] : req.params.attemptId;
      const { ApplicationOrchestratorService } = await import('./applicationOrchestrator.service.js');
      const result = ApplicationOrchestratorService.cancelAttempt(userId, attemptId);
      res.json({
        success: true,
        data: result
      });
    } catch (err) {
      next(err);
    }
  }

  // POST /api/v1/applications/start (legacy bridge)
  public static async startApplication(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user!.userId;
      const { jobId, resumeVersionId, autoApply } = req.body;
      if (!jobId) {
        res.status(400).json({ success: false, message: 'jobId is required to start application automation' });
        return;
      }
      const { ApplicationAgentService } = await import('./applicationAgent.service.js');
      const result = await ApplicationAgentService.startApplicationFlow(userId, {
        jobId,
        resumeVersionId,
        autoApply
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  }

  // GET /api/v1/applications/tasks/:taskId (legacy bridge)
  public static async getTaskStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const taskId = Array.isArray(req.params.taskId) ? req.params.taskId[0] : req.params.taskId;
      const { ApplicationAgentService } = await import('./applicationAgent.service.js');
      const task = ApplicationAgentService.getTaskStatus(taskId);
      if (!task) {
        res.status(404).json({ success: false, message: 'Application automation task not found' });
        return;
      }
      res.json({ success: true, data: task });
    } catch (err) {
      next(err);
    }
  }
}


