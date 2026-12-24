import { Router } from 'express';
import multer from 'multer';
import {
  CandidateController,
  JobController,
  MatchController,
  ResumeController,
  ApplicationController,
  InterviewController,
  CompanyController,
  StrategyController,
  LearningController,
  JobAlertController
} from '../controllers/index.js';
import { authenticateJwt, authenticateJwtOrScope, optionalAuthenticateJwt, requireRole } from '../middleware/auth.middleware.js';
import { EXTENSION_TOKEN_SCOPE } from '../utils/jwt.js';
import { UserRole } from '@prisma/client';
import { prisma } from '../database/prisma.js';
import { CandidateRepository } from '../services/repositories.js';
import { UnauthorizedError, ForbiddenError } from '../utils/errors.js';
import type { Request, Response, NextFunction } from 'express';

const upload = multer({
  limits: { fileSize: 10 * 1024 * 1024 } // 10MB limit
});

export const apiRouter = Router();

// Transitional Ownership Guard for legacy candidate mutations
function requireCandidateOwnership(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user) {
    throw new UnauthorizedError('Authentication required');
  }
  const requestedId = req.params.id || req.params.candidateId || req.body?.candidateId || req.query?.candidateId;
  // If the user is an admin or employer or the requested ID matches the token identity or candidate ID, allow; otherwise block cross-tenant IDOR
  if (req.user.role === 'ADMIN' || req.user.role === 'EMPLOYER') {
    return next();
  }
  if (requestedId && req.user.userId !== requestedId && !String(requestedId).includes(req.user.userId)) {
    // Only permit access if explicitly targeting the authenticated user's scope
    throw new ForbiddenError('Access denied: You cannot access or modify another candidate profile');
  }
  next();
}

/**
 * Ownership guard for legacy application writes that take candidateId in the
 * body: the candidateId must belong to the authenticated user (their user id,
 * candidate profile id, or legacy candidate record with their email).
 * ADMIN may act on behalf. Fails closed.
 */
async function requireOwnCandidateId(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) throw new UnauthorizedError('Authentication required');
    if (req.user.role === 'ADMIN') return next();
    const candidateId = String(req.body?.candidateId || '');
    if (!candidateId) throw new ForbiddenError('candidateId is required');
    if (candidateId === req.user.userId) return next();
    const profile = await prisma.candidateProfile.findUnique({
      where: { userId: req.user.userId },
      select: { id: true }
    }).catch(() => null);
    if (profile && candidateId === profile.id) return next();
    const [legacy, user] = await Promise.all([
      CandidateRepository.getById(candidateId).catch(() => null),
      prisma.user.findUnique({ where: { id: req.user.userId }, select: { email: true } }).catch(() => null)
    ]);
    if (legacy?.email && user?.email && legacy.email.toLowerCase() === user.email.toLowerCase()) {
      return next();
    }
    throw new ForbiddenError('Access denied: candidateId does not belong to the authenticated user');
  } catch (err) {
    next(err);
  }
}

const requireEmployerOrAdmin = requireRole([UserRole.EMPLOYER, UserRole.ADMIN]);
const requireAdmin = requireRole([UserRole.ADMIN]);

// 1. Candidate Routes (Strictly Authenticated)
apiRouter.get('/candidates', authenticateJwt, CandidateController.getAll);
apiRouter.get('/candidates/:id', authenticateJwt, requireCandidateOwnership, CandidateController.getById);
apiRouter.put('/candidates/:id', authenticateJwt, requireCandidateOwnership, CandidateController.update);
apiRouter.post('/candidates/upload', authenticateJwt, upload.single('resume'), CandidateController.uploadResume);

// 2. Public / Semi-Public Job Discovery Routes
apiRouter.get('/jobs', JobController.getAll);
apiRouter.get('/jobs/sources', JobController.getSources);
apiRouter.get('/jobs/source-health', LearningController.getSourceHealth);
apiRouter.post('/jobs/sync-source', authenticateJwt, requireAdmin, JobController.syncSource);
apiRouter.get('/jobs/:id', optionalAuthenticateJwt, JobController.getById);
apiRouter.post('/jobs', authenticateJwt, requireEmployerOrAdmin, JobController.create);
apiRouter.post('/jobs/parse', authenticateJwtOrScope(EXTENSION_TOKEN_SCOPE), JobController.parseAndCreate);
apiRouter.post('/jobs/extract-url', authenticateJwt, JobController.extractUrl);

// 3. Company Registry & Reviews Routes
apiRouter.get('/companies', CompanyController.getAll);
apiRouter.get('/companies/:companyName/reviews', CompanyController.getReviews);
apiRouter.get('/reviews', CompanyController.getReviews);
apiRouter.post('/reviews', authenticateJwt, CompanyController.submitReview);
apiRouter.post('/companies/follow', authenticateJwt, CompanyController.followCompany);
apiRouter.post('/companies/unfollow', authenticateJwt, CompanyController.unfollowCompany);
apiRouter.get('/companies/followed/:candidateId', authenticateJwt, CompanyController.getFollowedCompanies);

// 4. Matching & Strategy Routes (Authenticated)
apiRouter.post('/match/analyze', authenticateJwt, requireCandidateOwnership, MatchController.analyze);
apiRouter.get('/match/:candidateId/:jobId', authenticateJwt, requireCandidateOwnership, MatchController.getByCandidateAndJob);
apiRouter.post('/strategy/evaluate', authenticateJwt, requireCandidateOwnership, StrategyController.getStrategy);

// 5. Tailored Resume Routes (Authenticated)
apiRouter.post('/resumes/tailor', authenticateJwt, requireCandidateOwnership, ResumeController.tailor);
apiRouter.post('/resumes/validate', authenticateJwt, requireCandidateOwnership, ResumeController.validate);
apiRouter.post('/resumes/export', authenticateJwt, ResumeController.exportDocument);
apiRouter.post('/resumes/versions', authenticateJwt, ResumeController.saveVersion);
apiRouter.get('/resumes/versions/:candidateId', authenticateJwt, requireCandidateOwnership, ResumeController.getVersions);
apiRouter.get('/resumes', authenticateJwt, ResumeController.getAll);
apiRouter.get('/resumes/:id', authenticateJwt, ResumeController.getById);

// 6. Applications Routes (Authenticated)
apiRouter.get('/applications', authenticateJwt, ApplicationController.getAll);
apiRouter.get('/applications/:id', authenticateJwt, ApplicationController.getById);
apiRouter.post('/applications', authenticateJwt, requireCandidateOwnership, ApplicationController.createOrUpdate);
apiRouter.post('/applications/apply-internal', authenticateJwt, requireOwnCandidateId, ApplicationController.applyInternal);
apiRouter.post('/applications/track-external', authenticateJwt, requireOwnCandidateId, ApplicationController.trackExternal);
apiRouter.patch('/applications/:id/employer-status', authenticateJwt, requireEmployerOrAdmin, ApplicationController.updateStatusByEmployer);
apiRouter.get('/employer/applicants', authenticateJwt, requireEmployerOrAdmin, ApplicationController.getEmployerApplicants);
apiRouter.delete('/applications/:id', authenticateJwt, ApplicationController.delete);
apiRouter.delete('/applications', authenticateJwt, requireCandidateOwnership, ApplicationController.deleteByCandidateAndJob);

// 7. Job Alerts Routes (Authenticated)
apiRouter.get('/alerts', authenticateJwt, JobAlertController.listAlerts);
apiRouter.post('/alerts', authenticateJwt, JobAlertController.createAlert);
apiRouter.delete('/alerts/:id', authenticateJwt, JobAlertController.deleteAlert);

// 8. Interview Preparation Routes (Authenticated)
apiRouter.post('/interview/generate', authenticateJwt, requireCandidateOwnership, InterviewController.generate);
apiRouter.get('/interview/:candidateId/:jobId', authenticateJwt, requireCandidateOwnership, InterviewController.getByCandidateAndJob);

// 9. Learning & Skill Gap Routes (Authenticated / Public Resources)
apiRouter.get('/learning/skill-gaps', authenticateJwt, requireCandidateOwnership, LearningController.getSkillGaps);
apiRouter.get('/learning/resources', LearningController.getResources);
apiRouter.get('/learning/institutes', LearningController.getInstitutes);
