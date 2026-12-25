import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import type { TokenPayload } from '../types/auth.types.js';

import { randomUUID } from 'crypto';

const JWT_ISSUER = 'pilot-mama-auth';

export function signAccessToken(payload: TokenPayload): string {
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, {
    algorithm: 'HS256',
    expiresIn: env.JWT_ACCESS_EXPIRES_IN as any,
    jwtid: randomUUID(),
    issuer: JWT_ISSUER
  });
}

export function signRefreshToken(payload: TokenPayload): string {
  return jwt.sign(payload, env.JWT_REFRESH_SECRET, {
    algorithm: 'HS256',
    expiresIn: env.JWT_REFRESH_EXPIRES_IN as any,
    jwtid: randomUUID(),
    issuer: JWT_ISSUER
  });
}

/** Capabilities an extension token grants (space-separated scope claim). */
export const EXTENSION_TOKEN_SCOPE = 'extension:jobs:parse';
/** Read the candidate's own assisted-apply packet + resume file. */
export const EXTENSION_APPLY_SCOPE = 'extension:apply:packet';
export const EXTENSION_TOKEN_SCOPES = [EXTENSION_TOKEN_SCOPE, EXTENSION_APPLY_SCOPE];
export const EXTENSION_TOKEN_TTL = '7d';

/**
 * Short-lived, scoped token for the browser extension, issued to an
 * already-authenticated web session (POST /api/v1/auth/extension-token).
 * It is NOT a general access token: authenticateJwt rejects scoped tokens.
 * Revocation: tokens are stateless, so revocation today is expiry (7d) or
 * rotating JWT_ACCESS_SECRET (invalidates all access/extension tokens).
 * A DB-backed jti denylist is the follow-up if per-token revocation is needed.
 */
export function signExtensionToken(payload: TokenPayload): string {
  return jwt.sign(
    { userId: payload.userId, email: payload.email, role: payload.role, scope: EXTENSION_TOKEN_SCOPES.join(' '), typ: 'extension' },
    env.JWT_ACCESS_SECRET,
    {
      algorithm: 'HS256',
      expiresIn: EXTENSION_TOKEN_TTL as any,
      jwtid: randomUUID(),
      issuer: JWT_ISSUER
    }
  );
}

export function verifyAccessToken(token: string): TokenPayload {
  return jwt.verify(token, env.JWT_ACCESS_SECRET, {
    algorithms: ['HS256'],
    issuer: JWT_ISSUER
  }) as TokenPayload;
}

export function verifyRefreshToken(token: string): TokenPayload {
  return jwt.verify(token, env.JWT_REFRESH_SECRET, {
    algorithms: ['HS256'],
    issuer: JWT_ISSUER
  }) as TokenPayload;
}
