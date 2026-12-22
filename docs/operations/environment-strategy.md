# Environment strategy — Pilot Mama

| Environment | Frontend | Backend | Database |
|---|---|---|---|
| Production | https://pilotmama.in | Cloud Run (`pilotmama-api-…asia-south1.run.app`) | Managed PostgreSQL 16 |
| Local dev | http://localhost:5173 (Vite proxy) | http://localhost:5000 | Local PostgreSQL 16 |
| CI | build only | tests + migrations | Postgres 16 service container |

Rules:

- One canonical API base: frontend `VITE_API_URL` (must include `/api/v1`).
  Production builds fall back to the Cloud Run URL if unset; set it explicitly.
- CORS is an exact allowlist (`CORS_ORIGIN` + `https://pilotmama.in`);
  localhost origins are allowed only outside production. No wildcard domains.
- Secrets live in provider secret stores / local `.env` (git-ignored), never in
  the repo. `.env.example` documents names only.
- Refresh tokens travel only in the httpOnly cookie; access tokens are
  in-memory in the frontend. Nothing auth-related goes in localStorage.
- The Vercel sample and Render backend are not environments; treat any
  reference to them as stale.
