import type { Request, Response, NextFunction } from 'express';
import { adminService } from './admin.service.js';
import {
  paginationQuerySchema,
  jobsFilterSchema,
  resumesFilterSchema,
  applicationsFilterSchema,
  paymentsFilterSchema,
  subscriptionsFilterSchema,
  candidateIdParamSchema,
  createJobOnBehalfSchema,
  updateJobOnBehalfSchema
} from './admin.schemas.js';

export class AdminController {
  async getDashboard(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await adminService.getDashboardMetrics();
      res.status(200).json({
        success: true,
        data,
        meta: {
          requestId: (req as any).id,
          timestamp: new Date().toISOString()
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async getCandidates(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const query = paginationQuerySchema.parse(req.query);
      const data = await adminService.getCandidates(query);
      res.status(200).json({
        success: true,
        data: data.items,
        pagination: {
          total: data.total,
          page: data.page,
          pageSize: data.pageSize,
          totalPages: data.totalPages
        },
        meta: {
          requestId: (req as any).id,
          timestamp: new Date().toISOString()
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async getCandidateById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = candidateIdParamSchema.parse(req.params);
      const data = await adminService.getCandidateById(id);
      res.status(200).json({
        success: true,
        data,
        meta: {
          requestId: (req as any).id,
          timestamp: new Date().toISOString()
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async getResumes(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const query = resumesFilterSchema.parse(req.query);
      const data = await adminService.getResumes(query);
      res.status(200).json({
        success: true,
        data: data.items,
        pagination: {
          total: data.total,
          page: data.page,
          pageSize: data.pageSize,
          totalPages: data.totalPages
        },
        meta: {
          requestId: (req as any).id,
          timestamp: new Date().toISOString()
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async getJobs(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const query = jobsFilterSchema.parse(req.query);
      const data = await adminService.getJobs(query);
      res.status(200).json({
        success: true,
        data: data.items,
        pagination: {
          total: data.total,
          page: data.page,
          pageSize: data.pageSize,
          totalPages: data.totalPages
        },
        meta: {
          requestId: (req as any).id,
          timestamp: new Date().toISOString()
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async getJobById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const id = String(req.params.id);
      const data = await adminService.getJobById(id);
      res.status(200).json({
        success: true,
        data,
        meta: {
          requestId: (req as any).id,
          timestamp: new Date().toISOString()
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async createJobOnBehalf(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const body = createJobOnBehalfSchema.parse(req.body);
      const data = await adminService.createJobOnBehalf(req.user!.userId, body);
      res.status(201).json({ success: true, data });
    } catch (err) { next(err); }
  }

  async updateJobOnBehalf(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const body = updateJobOnBehalfSchema.parse(req.body);
      const data = await adminService.updateJobOnBehalf(req.user!.userId, String(req.params.id), body);
      res.status(200).json({ success: true, data });
    } catch (err) { next(err); }
  }

  async publishJobOnBehalf(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { EmployerJobStatus } = await import('@prisma/client');
      const data = await adminService.setJobLifecycleOnBehalf(req.user!.userId, String(req.params.id), EmployerJobStatus.PUBLISHED);
      res.status(200).json({ success: true, data });
    } catch (err) { next(err); }
  }

  async pauseJobOnBehalf(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { EmployerJobStatus } = await import('@prisma/client');
      const data = await adminService.setJobLifecycleOnBehalf(req.user!.userId, String(req.params.id), EmployerJobStatus.PAUSED);
      res.status(200).json({ success: true, data });
    } catch (err) { next(err); }
  }

  async closeJobOnBehalf(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { EmployerJobStatus } = await import('@prisma/client');
      const data = await adminService.setJobLifecycleOnBehalf(req.user!.userId, String(req.params.id), EmployerJobStatus.CLOSED);
      res.status(200).json({ success: true, data });
    } catch (err) { next(err); }
  }

  async getApplications(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const query = applicationsFilterSchema.parse(req.query);
      const data = await adminService.getApplications(query);
      res.status(200).json({
        success: true,
        data: data.items,
        pagination: {
          total: data.total,
          page: data.page,
          pageSize: data.pageSize,
          totalPages: data.totalPages
        },
        meta: {
          requestId: (req as any).id,
          timestamp: new Date().toISOString()
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async getEmployers(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const query = paginationQuerySchema.parse(req.query);
      const data = await adminService.getEmployers(query);
      res.status(200).json({
        success: true,
        data: data.items,
        pagination: {
          total: data.total,
          page: data.page,
          pageSize: data.pageSize,
          totalPages: data.totalPages
        },
        meta: {
          requestId: (req as any).id,
          timestamp: new Date().toISOString()
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async verifyEmployer(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const id = String(req.params.id);
      const { status } = req.body;
      const org = await adminService.verifyEmployer(id, status || 'VERIFIED');
      res.status(200).json({
        success: true,
        data: org,
        message: `Employer organization status updated to ${status || 'VERIFIED'}`
      });
    } catch (err) {
      next(err);
    }
  }


  async getPayments(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const query = paymentsFilterSchema.parse(req.query);
      const data = await adminService.getPayments(query);
      res.status(200).json({
        success: true,
        data: data.items,
        pagination: {
          total: data.total,
          page: data.page,
          pageSize: data.pageSize,
          totalPages: data.totalPages
        },
        meta: {
          requestId: (req as any).id,
          timestamp: new Date().toISOString()
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async getSubscriptions(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const query = subscriptionsFilterSchema.parse(req.query);
      const data = await adminService.getSubscriptions(query);
      res.status(200).json({
        success: true,
        data: data.items,
        pagination: {
          total: data.total,
          page: data.page,
          pageSize: data.pageSize,
          totalPages: data.totalPages
        },
        meta: {
          requestId: (req as any).id,
          timestamp: new Date().toISOString()
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async getCredits(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const query = paginationQuerySchema.parse(req.query);
      const data = await adminService.getCredits(query);
      res.status(200).json({
        success: true,
        data: {
          wallets: data.wallets,
          recentActivity: data.recentActivity
        },
        pagination: {
          total: data.total,
          page: data.page,
          pageSize: data.pageSize,
          totalPages: data.totalPages
        },
        meta: {
          requestId: (req as any).id,
          timestamp: new Date().toISOString()
        }
      });
    } catch (err) {
      next(err);
    }
  }

  async getHealth(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await adminService.getSystemHealth();
      res.status(200).json({
        success: true,
        data,
        meta: {
          requestId: (req as any).id,
          timestamp: new Date().toISOString()
        }
      });
    } catch (err) {
      next(err);
    }
  }
}

export const adminController = new AdminController();
