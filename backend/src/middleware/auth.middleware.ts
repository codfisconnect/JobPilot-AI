import type { Request, Response, NextFunction } from 'express';
import { verifyAccessToken } from '../utils/jwt.js';
import { UnauthorizedError, ForbiddenError } from '../utils/errors.js';
import type { TokenPayload } from '../types/auth.types.js';
import { UserRole } from '@prisma/client';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: TokenPayload;
    }
  }
}

export function authenticateJwt(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new UnauthorizedError('Authorization header with Bearer token is required');
  }

  const token = authHeader.split(' ')[1];
  try {
    const payload = verifyAccessToken(token);
    if (payload.scope) {
      // Scoped tokens (browser extension) are not general access tokens.
      throw new ForbiddenError('Scoped token is not accepted on this endpoint');
    }
    req.user = payload;
    next();
  } catch (err: any) {
    if (err instanceof ForbiddenError) throw err;
    if (err.name === 'TokenExpiredError') {
      throw new UnauthorizedError('Access token has expired');
    }
    throw new UnauthorizedError('Invalid access token');
  }
}

/**
 * Like authenticateJwt, but also accepts a scoped token carrying
 * `scope` (scope claim may hold several space-separated scopes). Unscoped (full session) tokens keep working for backward
 * compatibility; a scoped token for any other scope is rejected.
 */
export function authenticateJwtOrScope(scope: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedError('Authorization header with Bearer token is required');
    }
    const token = authHeader.split(' ')[1];
    try {
      const payload = verifyAccessToken(token);
      if (payload.scope && !payload.scope.split(' ').includes(scope)) {
        throw new ForbiddenError(`Token scope '${payload.scope}' is not accepted on this endpoint`);
      }
      req.user = payload;
      next();
    } catch (err: any) {
      if (err instanceof ForbiddenError) throw err;
      if (err.name === 'TokenExpiredError') {
        throw new UnauthorizedError('Access token has expired');
      }
      throw new UnauthorizedError('Invalid access token');
    }
  };
}

export function optionalAuthenticateJwt(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next();
  }

  const token = authHeader.split(' ')[1];
  try {
    const payload = verifyAccessToken(token);
    if (!payload.scope) {
      req.user = payload;
    }
  } catch {
    // Gracefully ignore expired/invalid token for optional routes
  }
  next();
}

export function requireRole(allowedRoles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      throw new UnauthorizedError('Authentication required');
    }

    if (!allowedRoles.includes(req.user.role)) {
      throw new ForbiddenError(
        `Role '${req.user.role}' is not authorized to access this resource. Required: ${allowedRoles.join(', ')}`
      );
    }

    next();
  };
}
