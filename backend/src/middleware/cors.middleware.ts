/**
 * Exact-origin CORS allowlist.
 *
 * Credentialed CORS must never reflect wildcard origins (previously any
 * `*.vercel.app` site could make credentialed, response-readable requests
 * with a logged-in victim's refresh cookie). Only exact origins listed in
 * CORS_ORIGIN, the canonical production frontend, and — outside production —
 * localhost dev origins are allowed.
 */
export const CANONICAL_FRONTEND_ORIGIN = 'https://pilotmama.in';

export function buildAllowedOrigins(corsOriginEnv: string | undefined): string[] {
  const fromEnv = (corsOriginEnv || '')
    .split(',')
    .map(o => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  return Array.from(new Set([...fromEnv, CANONICAL_FRONTEND_ORIGIN]));
}

const LOCALHOST_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

export function isOriginAllowed(
  requestOrigin: string | undefined,
  allowedOrigins: string[],
  isProduction: boolean
): boolean {
  // Non-browser requests (curl, health checks, server-to-server) have no Origin.
  if (!requestOrigin) return true;
  if (allowedOrigins.includes(requestOrigin)) return true;
  if (!isProduction && LOCALHOST_ORIGIN.test(requestOrigin)) return true;
  return false;
}
