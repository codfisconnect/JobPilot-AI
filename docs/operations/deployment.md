# Deployment — Pilot Mama

Canonical production only:

| Piece | Where |
|---|---|
| Frontend | https://pilotmama.in |
| Backend API | Google Cloud Run, `https://pilotmama-api-318878936821.asia-south1.run.app` (`/api/v1`) |
| Database | Managed PostgreSQL 16 (Prisma) |
| Object storage | Google Cloud Storage (`STORAGE_PROVIDER=gcs`) |
| Email | Brevo (`BREVO_API_KEY`) or SMTP — must be configured on Cloud Run for OTP/reset mail |
| Job sync | GitHub Actions peak-hours IST cron (every 30 min in windows; see `.github/workflows/job-source-sync.yml`) → `POST /api/v1/internal/job-sources/sync-all` (secret-guarded), targeting Cloud Run |

Not canonical: the Vercel "pearl" sample frontend, the Render backend, and
`api.pilotmamaglobal.in` (does not resolve). Do not deploy production changes
there or point smoke tests/sync at them.

## Release checklist

1. CI green (backend tests + migrations on Postgres 16, frontend build, extension build).
2. `prisma migrate deploy` against production DB (review migration SQL first;
   index creation briefly locks writes — low-traffic window).
3. Deploy backend to Cloud Run; check `/api/v1/health` and `/api/v1/ready`
   (DB connected, storage ready, email configured).
4. Deploy frontend with `VITE_API_URL` set to the Cloud Run `/api/v1` URL
   (the build also falls back to it, but set it explicitly).
5. Run `npm run smoke:production`.
6. Confirm job-source sync workflow targets Cloud Run and the last run succeeded.

## Required production env (backend)

See `.env.example`. At minimum: `DATABASE_URL`, `DIRECT_URL`, distinct
`JWT_ACCESS_SECRET`/`JWT_REFRESH_SECRET`, `CORS_ORIGIN=https://pilotmama.in`,
`JOB_SYNC_CRON_SECRET`, `BREVO_API_KEY` (or full SMTP_*), `STORAGE_PROVIDER=gcs`
+ bucket, OAuth client IDs/secrets if social login is enabled.
`JOB_EXPIRY_GRACE_DAYS` (default 14) controls stale ingested-job expiry.

Deployment-as-code lives in-repo: `backend/Dockerfile`, `cloudbuild.yaml`,
`frontend/vercel.json`. Full sequence, env checklist, and rollback:
`docs/operations/deploy-runbook.md`. Keep any dashboard settings in sync
with those files.
