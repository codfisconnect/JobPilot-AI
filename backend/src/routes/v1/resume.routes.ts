import { Router } from 'express';
import multer from 'multer';
import { authenticateJwt, authenticateJwtOrScope } from '../../middleware/auth.middleware.js';
import { EXTENSION_APPLY_SCOPE } from '../../utils/jwt.js';
import { ResumeControllerV1 } from '../../controllers/v1/resume.controller.js';

// Multer memory storage (files will be validated and piped to IResumeStorage)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 } // 10MB
});

export const resumeRouter = Router();

// Resume download also accepts the scoped extension token so the extension
// can attach the candidate's own resume; ownership is enforced in service.
resumeRouter.get('/:id/download', authenticateJwtOrScope(EXTENSION_APPLY_SCOPE), ResumeControllerV1.downloadResume);

// Strictly enforce JWT authentication on all other resume operations
resumeRouter.use(authenticateJwt);

// Resumes collection
resumeRouter.get('/', ResumeControllerV1.listResumes);
resumeRouter.post('/', upload.single('resume'), ResumeControllerV1.uploadResume);
resumeRouter.get('/:id', ResumeControllerV1.getResume);
resumeRouter.delete('/:id', ResumeControllerV1.deleteResume);
resumeRouter.put('/:id/master', ResumeControllerV1.setPreferredResume);
resumeRouter.put('/:id/preferred', ResumeControllerV1.setPreferredResume);
resumeRouter.put('/:id/replace', upload.single('resume'), ResumeControllerV1.replaceResume);

// Parsing & Confirmation pipeline
resumeRouter.post('/:id/parse', ResumeControllerV1.parseResume);
resumeRouter.post('/:id/confirm', ResumeControllerV1.confirmParsedResume);

// Immutable Resume Versions
resumeRouter.get('/:id/versions', ResumeControllerV1.listVersions);
resumeRouter.post('/:id/versions', ResumeControllerV1.createVersion);
