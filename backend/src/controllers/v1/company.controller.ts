import { Request, Response, NextFunction } from 'express';
import { JobQueryService } from '../../services/jobQuery.service.js';

export class CompanyControllerV1 {
  /**
   * GET /api/v1/companies - List canonical companies
   */
  public static async listCompanies(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      // Backward compatible: ?limit=100 returns data array; pagination sibling always present.
      const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize || req.query.limit) || 100));
      const result = await JobQueryService.searchCompanies({
        q: String(req.query.q || req.query.search || '').trim() || undefined,
        page: Math.max(1, Number(req.query.page) || 1),
        pageSize,
        hasJobs: req.query.hasJobs === 'true' || req.query.hasJobs === '1',
        sort: String(req.query.sort || 'name')
      });
      res.status(200).json({
        success: true,
        data: result.items,
        pagination: result.pagination
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /api/v1/companies/:id - Get company with source history
   */
  public static async getCompanyById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const company = await JobQueryService.getCompanyById(id);
      res.status(200).json({
        success: true,
        data: company
      });
    } catch (err) {
      next(err);
    }
  }
}
