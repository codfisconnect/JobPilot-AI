import type { Request, Response, NextFunction } from 'express';
import { authService } from '../../services/auth.service.js';
import { env } from '../../config/env.js';
import { OtpPurpose } from '@prisma/client';
import { signExtensionToken, EXTENSION_TOKEN_SCOPES } from '../../utils/jwt.js';

const REFRESH_COOKIE_NAME = 'pm_refresh_token';

// The refresh token is delivered ONLY via this httpOnly cookie; it is never
// returned in a JSON body. SameSite=None+Secure is required in production
// while the frontend (pilotmama.in) and API (run.app) are cross-site; switch
// to SameSite=Lax once an api.pilotmama.in same-site domain exists.
const COOKIE_OPTIONS = {
  httpOnly: true,
  secure: env.NODE_ENV === 'production',
  sameSite: env.NODE_ENV === 'production' ? ('none' as const) : ('lax' as const),
  maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
  path: '/api/v1/auth'
};

export class AuthController {
  /**
   * POST /api/v1/auth/register
   * Candidate initiates signup -> sends 6-digit OTP to verify email ownership
   */
  static async register(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const outcome = await authService.register(req.body);

      res.status(200).json({
        success: true,
        data: outcome,
        meta: {
          requestId: (req as any).id,
          timestamp: new Date().toISOString()
        }
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/auth/verify-otp
   * Verifies 6-digit OTP code for SIGNUP, LOGIN, or PASSWORD_RESET
   */
  static async verifyOtp(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { email, code, purpose = 'SIGNUP' } = req.body;

      if (purpose === 'SIGNUP') {
        const { user, accessToken, refreshToken } = await authService.verifyRegistrationOtp({ email, code });
        res.cookie(REFRESH_COOKIE_NAME, refreshToken, COOKIE_OPTIONS);
        res.status(200).json({
          success: true,
          data: { user, accessToken }
        });
        return;
      }

      if (purpose === 'LOGIN') {
        const { fullName } = req.body;
        const { user, accessToken, refreshToken } = await authService.loginWithOtp({ email, code, fullName });
        res.cookie(REFRESH_COOKIE_NAME, refreshToken, COOKIE_OPTIONS);
        res.status(200).json({
          success: true,
          data: { user, accessToken }
        });
        return;
      }

      if (purpose === 'PASSWORD_RESET') {
        const { newPassword } = req.body;
        const outcome = await authService.resetPassword({ email, code, newPassword });
        res.status(200).json({
          success: true,
          data: outcome
        });
        return;
      }

      res.status(400).json({ success: false, message: 'Invalid OTP purpose' });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/auth/request-otp
   * Request OTP for passwordless login, registration verification, or password reset
   */
  static async requestOtp(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { email, purpose = 'LOGIN' } = req.body;
      const outcome = await authService.requestOtp(email, purpose as OtpPurpose);
      res.status(200).json({
        success: true,
        data: outcome
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/auth/resend-otp
   * Resend OTP with cooldown guard
   */
  static async resendOtp(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { email, purpose = 'SIGNUP' } = req.body;
      const outcome = await authService.requestOtp(email, purpose as OtpPurpose);
      res.status(200).json({
        success: true,
        data: outcome
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /api/v1/auth/login
   * Password login (with unverified-email OTP challenge protection)
   */
  static async login(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const result = await authService.login(req.body);

      if ('requiresOtp' in result) {
        res.status(200).json({
          success: true,
          data: result,
          meta: {
            requestId: (req as any).id,
            timestamp: new Date().toISOString()
          }
        });
        return;
      }

      const { user, accessToken, refreshToken } = result;
      res.cookie(REFRESH_COOKIE_NAME, refreshToken, COOKIE_OPTIONS);

      res.status(200).json({
        success: true,
        data: {
          user,
          accessToken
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

  /**
   * POST /api/v1/auth/refresh
   */
  static async refresh(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      // Cookie-only: refresh tokens are no longer accepted from the request body.
      const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME];
      const { accessToken, refreshToken, user } = await authService.refreshToken(rawRefreshToken);

      res.cookie(REFRESH_COOKIE_NAME, refreshToken, COOKIE_OPTIONS);

      res.status(200).json({
        success: true,
        data: {
          user,
          accessToken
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

  /**
   * POST /api/v1/auth/logout
   */
  static async logout(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (req.user?.userId) {
        await authService.logout(req.user.userId);
      }

      res.clearCookie(REFRESH_COOKIE_NAME, {
        httpOnly: true,
        secure: env.NODE_ENV === 'production',
        sameSite: env.NODE_ENV === 'production' ? 'none' : 'lax',
        path: '/api/v1/auth'
      });

      res.status(200).json({
        success: true,
        data: {
          message: 'Logged out successfully'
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

  /**
   * GET /api/v1/auth/me
   */
  static async me(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = await authService.getMe(req.user!.userId);

      res.status(200).json({
        success: true,
        data: {
          user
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

  /**
   * POST /api/v1/auth/extension-token
   * Issues a short-lived, single-scope token for the browser extension to an
   * authenticated web session, replacing the old "paste your access token"
   * flow. The token can only save parsed jobs privately
   * (scope extension:jobs:parse, 7-day expiry); general API auth rejects it,
   * and it cannot mint further tokens. Revocation is expiry or rotating
   * JWT_ACCESS_SECRET (see signExtensionToken).
   */
  static async extensionToken(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const token = signExtensionToken(req.user!);
      const expiresInSeconds = 7 * 24 * 60 * 60;
      res.status(201).json({
        success: true,
        data: {
          token,
          tokenType: 'extension',
          scope: EXTENSION_TOKEN_SCOPES.join(' '),
          expiresInSeconds,
          expiresAt: new Date(Date.now() + expiresInSeconds * 1000).toISOString()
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

  /**
   * POST /api/v1/auth/google
   * Google sign-in with verified identity linking
   */
  static async googleAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const verified = await authService.verifyGoogleCredential(req.body);

      const { user, accessToken, refreshToken } = await authService.authenticateSocialUser({
        provider: 'GOOGLE',
        providerSubjectId: verified.subject,
        email: verified.email,
        fullName: verified.name,
        avatarUrl: verified.picture,
        emailVerified: verified.emailVerified,
        role: req.body.role
      });

      res.cookie(REFRESH_COOKIE_NAME, refreshToken, COOKIE_OPTIONS);

      res.status(200).json({
        success: true,
        data: {
          user,
          accessToken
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

  /**
   * POST /api/v1/auth/linkedin
   * LinkedIn sign-in with verified identity linking
   */
  static async linkedinAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const verified = await authService.verifyLinkedInToken(req.body);

      const { user, accessToken, refreshToken } = await authService.authenticateSocialUser({
        provider: 'LINKEDIN',
        providerSubjectId: verified.subject,
        email: verified.email,
        fullName: verified.name,
        avatarUrl: verified.picture,
        emailVerified: true
      });

      res.cookie(REFRESH_COOKIE_NAME, refreshToken, COOKIE_OPTIONS);

      res.status(200).json({
        success: true,
        data: {
          user,
          accessToken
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
}
