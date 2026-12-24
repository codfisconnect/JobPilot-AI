import rateLimit from 'express-rate-limit';
import type { RequestHandler } from 'express';
import { env } from '../config/env.js';

/**
 * Rate limiting for credential/OTP endpoints.
 *
 * Limits are per-IP and env-configurable. `trust proxy` is set in server.ts
 * (Cloud Run sits behind Google's front end), so `req.ip` is the real client
 * IP rather than the proxy's. Disabled under NODE_ENV=test so the existing
 * supertest suite (many auth calls from one IP) is not throttled; the limiter
 * factory itself is unit-tested in tests/p0Security.test.ts.
 */
export function createRateLimiter(options: {
  windowMs: number;
  max: number;
  message: string;
  /** Override for tests of the limiter itself. */
  skip?: () => boolean;
}): RequestHandler {
  return rateLimit({
    windowMs: options.windowMs,
    limit: options.max,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: options.skip ?? (() => env.NODE_ENV === 'test'),
    message: {
      success: false,
      error: { code: 'RATE_LIMITED', message: options.message }
    }
  });
}

/** Login / register / social / refresh: generous enough for shared NATs. */
export const authRateLimiter = createRateLimiter({
  windowMs: env.AUTH_RATE_LIMIT_WINDOW_MS,
  max: env.AUTH_RATE_LIMIT_MAX,
  message: 'Too many authentication attempts. Please try again later.'
});

/** OTP request/resend/verify/reset: tighter — each request can cost an email. */
export const otpRateLimiter = createRateLimiter({
  windowMs: env.OTP_RATE_LIMIT_WINDOW_MS,
  max: env.OTP_RATE_LIMIT_MAX,
  message: 'Too many verification code attempts. Please try again later.'
});
