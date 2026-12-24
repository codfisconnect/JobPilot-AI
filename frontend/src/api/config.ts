/**
 * Canonical API configuration for Pilot Mama.
 *
 * Production frontend: https://pilotmama.in
 * Production backend:  Google Cloud Run (see fallback below).
 *
 * `VITE_API_URL` is the single env var for every API client and must point at
 * the versioned API root, e.g. `https://<cloud-run-host>/api/v1`.
 * The legacy prototype client (`api/index.ts`) derives its `/api` base from
 * the same value so the two clients can never drift to different backends.
 */
const CANONICAL_PROD_API_V1_BASE =
  'https://pilotmama-api-318878936821.asia-south1.run.app/api/v1';

function normalize(url: string): string {
  return url.replace(/\/+$/, '');
}

export const API_V1_BASE = normalize(
  import.meta.env?.VITE_API_URL ||
    (import.meta.env?.PROD ? CANONICAL_PROD_API_V1_BASE : '/api/v1')
);

/** Legacy prototype API base (`/api`), derived from the canonical v1 base. */
export const API_LEGACY_BASE = API_V1_BASE.replace(/\/v1$/, '');
