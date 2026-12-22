import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { env } from './config/env.js';
import { requestLogger } from './middleware/requestLogger.middleware.js';
import { buildAllowedOrigins, isOriginAllowed } from './middleware/cors.middleware.js';
import { errorHandler } from './middleware/error.middleware.js';
import { authRouter } from './routes/v1/auth.routes.js';
import { healthRouter } from './routes/v1/health.routes.js';
import { candidateRouter } from './routes/v1/candidate.routes.js';
import { resumeRouter } from './routes/v1/resume.routes.js';
import { resumeVersionRouter } from './routes/v1/resumeVersion.routes.js';
import { jobRouter } from './routes/v1/job.routes.js';
import { companyRouter } from './routes/v1/company.routes.js';
import { interviewRouter } from './modules/interviews/interview.routes.js';
import { careerRouter } from './modules/career/career.routes.js';
import { applicationRouter, savedJobRouter } from './modules/applications/application.routes.js';
import { billingRouter } from './modules/billing/billing.routes.js';
import { employerRouter } from './modules/employer/employer.routes.js';
import { agentRouter } from './modules/agent/agent.routes.js';
import { adminRouter } from './modules/admin/admin.routes.js';
import { jobAlertRouter } from './routes/v1/jobAlert.routes.js';
import { internalRouter } from './routes/internal.routes.js';
import { apiRouter as prototypeApiRouter } from './routes/api.routes.js';
import { checkDatabaseConnection } from './database/prisma.js';
import { logger } from './utils/logger.js';

export const app = express();

// Cloud Run terminates TLS at Google's front end and forwards with
// X-Forwarded-For; trust exactly one proxy hop so req.ip (rate limiting)
// is the real client IP without allowing spoofed chains.
app.set('trust proxy', 1);

// 1. Structured Request ID & Logging
app.use(requestLogger);

// 2. Security headers & Cookie Parsing
app.use(helmet());

// Exact-origin allowlist only: CORS_ORIGIN entries + canonical frontend.
// No wildcard reflection with credentials. Localhost only outside production.
const allowedOrigins = buildAllowedOrigins(env.CORS_ORIGIN);
const isProduction = env.NODE_ENV === 'production';

app.use(cors({
  origin: (requestOrigin, callback) => {
    if (isOriginAllowed(requestOrigin, allowedOrigins, isProduction)) {
      return callback(null, true);
    }
    return callback(new Error(`Origin ${requestOrigin} not permitted by CORS`));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'x-request-id']
}));

app.use(cookieParser());
app.use(express.json({
  limit: '10mb',
  verify: (req: any, _res, buf) => {
    req.rawBody = buf;
  }
}));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// 3. V1 Production API Routes
app.use('/api/v1/auth', authRouter);
app.use('/api/v1/candidates', candidateRouter);
app.use('/api/v1/resumes', resumeRouter);
app.use('/api/v1/resume-versions', resumeVersionRouter);
app.use('/api/v1/jobs', jobRouter);
app.use('/api/v1/companies', companyRouter);
app.use('/api/v1/applications', applicationRouter);
app.use('/api/v1/saved-jobs', savedJobRouter);
app.use('/api/v1/interview', interviewRouter);
app.use('/api/v1/career', careerRouter);
app.use('/api/v1/billing', billingRouter);
app.use('/api/v1/employer', employerRouter);
app.use('/api/v1/agent', agentRouter);
app.use('/api/v1/admin', adminRouter);
app.use('/api/v1/alerts', jobAlertRouter);
app.use('/api/v1/internal', internalRouter);
app.use('/api/v1', healthRouter);

// 4. Preserved Prototype API Routes
app.use('/api', prototypeApiRouter);

// 5. Global Error Handling
app.use(errorHandler);

// 6. Server Bootstrap
const PORT = env.PORT;

// Only bind listener when this file is executed directly (not during test runs)
const isTestEnv = process.env.NODE_ENV === 'test' || Boolean(process.env.TEST_MODE) || process.argv.some(arg => arg.includes('test'));

if (!isTestEnv) {
  // Bind HTTP listener immediately so container orchestration / Cloud Run startup probes succeed promptly
  app.listen(PORT, () => {
    logger.info(`Pilot Mama backend listening on port ${PORT} [${env.NODE_ENV}]`);

    // Asynchronous background dependencies verification (database, storage, admin seed)
    // Connectivity problems or temporary network latency must not block the port or fail the HTTP server process
    checkDatabaseConnection()
      .then((dbStatus) => {
        if (dbStatus.connected) {
          logger.info(`PostgreSQL connected successfully (${dbStatus.latencyMs}ms)`);
          // Idempotently provision initial platform administrator if configured
          import('./database/adminSeed.js')
            .then(m => m.provisionDefaultAdmin())
            .catch((err) => {
              logger.warn('Default admin provisioning notice:', { error: err.message });
            });
        } else {
          logger.warn('PostgreSQL database notice on startup:', { error: dbStatus.error });
        }
      })
      .catch((err) => {
        logger.warn('Unexpected database check error on startup:', { error: err.message });
      });

    // Check and report resume storage health status on startup
    import('./storage/index.js')
      .then(async ({ resumeStorage }) => {
        if (resumeStorage.checkHealth) {
          const health = await resumeStorage.checkHealth();
          if (health.status === 'READY') {
            logger.info(`Resume storage: READY (${health.provider.toUpperCase()})`);
          } else {
            logger.warn(`Resume storage: ${health.status} (${health.provider.toUpperCase()}) - ${health.message}`);
          }
        }
      })
      .catch((err) => {
        logger.warn('Unexpected storage health check error on startup:', { error: err.message });
      });
  });
}

