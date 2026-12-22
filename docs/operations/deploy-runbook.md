# Deploy runbook — Pilot Mama (canonical production)

Canonical production, and the only target of this runbook:

| Piece | Where |
|---|---|
| Frontend | https://pilotmama.in (static SPA; `frontend/vercel.json` rewrites + headers) |
| Backend API | Google Cloud Run, service `pilotmama-api`, region `asia-south1`, `https://pilotmama-api-318878936821.asia-south1.run.app/api/v1` |
| Database | Managed PostgreSQL 16 (Prisma) |
| Object storage | Google Cloud Storage (`STORAGE_PROVIDER=gcs`) |
| Email | Brevo (`BREVO_API_KEY`) or SMTP — required for OTP/reset mail |

Not canonical, never deploy production to these: the Vercel "pearl" sample,
the Render backend, `api.pilotmamaglobal.in` (does not resolve).

Deployment-as-code in this repo: `backend/Dockerfile`,
`backend/scripts/docker-entrypoint.sh`, `cloudbuild.yaml` (repo root),
`frontend/vercel.json`, `scripts/production-smoke.mjs`.

## Step 0 — one-time prerequisites (needs Salman / GCP owner)

1. Artifact Registry repository `pilotmama` in `asia-south1` (or override
   `_REPOSITORY` / `_REGION` substitutions in `cloudbuild.yaml`).
2. Secret Manager secrets (names are the defaults in `cloudbuild.yaml`;
   values are set in GCP only, never committed):
   `pilotmama-database-url`, `pilotmama-direct-url`,
   `pilotmama-jwt-access-secret`, `pilotmama-jwt-refresh-secret`,
   `pilotmama-brevo-api-key`, `pilotmama-job-sync-cron-secret`.
3. Cloud Build service account can push to Artifact Registry, read those
   secrets, and deploy Cloud Run (`roles/run.admin` +
   `roles/iam.serviceAccountUser` on the runtime service account).
4. GCS bucket for resume storage; its name is passed as `_STORAGE_BUCKET`.
5. Frontend host env: `VITE_API_URL` set to the Cloud Run `/api/v1` URL
   (the build falls back to it, but set it explicitly), plus
   `VITE_GOOGLE_CLIENT_ID` / `VITE_LINKEDIN_CLIENT_ID` if social login is on.

## Release sequence

1. **Push** the release branch and open/merge the PR into `develop`.
2. **CI green** (`.github/workflows/ci.yml`): backend tests + Prisma
   validate/generate/migrate on Postgres 16, frontend build + tests,
   extension build. Do not deploy red CI.
3. **Review migrations** in the diff (`backend/prisma/migrations/`).
   Index creation briefly locks writes — deploy in a low-traffic window.
4. **Backend deploy + migrate** (one command; Cloud Build builds the image,
   runs `prisma migrate deploy` from it, then deploys Cloud Run):

   ```bash
   gcloud builds submit --config cloudbuild.yaml \
     --substitutions=_STORAGE_BUCKET=<gcs-bucket-name>
   ```

   Migrations run once in the build, **not** on container start, so
   concurrent Cloud Run instances cannot race. (`RUN_MIGRATIONS=true` on
   the image exists only for a one-off Cloud Run Job if you ever need to
   migrate without a full build.)
5. **Verify backend**: `GET /api/v1/health` (DB connected, storage `gcs`
   READY, email configured) and `GET /api/v1/ready` on the Cloud Run URL.
6. **Frontend deploy**: build with `VITE_API_URL` pointing at Cloud Run
   `/api/v1`, deploy `frontend/dist` to the pilotmama.in host
   (`frontend/vercel.json` provides SPA rewrites, immutable `/assets`
   caching, and baseline security headers — keep hosting config in sync
   if the host changes).
7. **Smoke test** (read-only, non-mutating):

   ```bash
   npm run smoke:production
   ```

   This checks backend health/readiness, public jobs, auth guard,
   `/`, `/jobs`, `/companies` SPA routing, and that the **served bundle
   references the Cloud Run host and contains no `onrender.com` /
   `pilotmamaglobal.in` references**.
8. **Confirm job sync**: `.github/workflows/job-source-sync.yml` last run
   succeeded against Cloud Run (30-min cron, secret-guarded).

## Verifying the bundle calls Cloud Run (manual equivalent of smoke check 8)

```bash
curl -s https://pilotmama.in/ | grep -oE 'src="[^"]+\.js"'
# fetch each asset, then:
grep -c 'pilotmama-api-318878936821.asia-south1.run.app' bundle.js   # expect >= 1
grep -E 'onrender\.com|pilotmamaglobal\.in' bundle.js                # expect no match
```

## Environment checklist (backend, Cloud Run)

Non-secret (set by `cloudbuild.yaml`, keep in sync if changed in console):
`NODE_ENV=production`, `AUTO_APPLY_ENABLED=false` (auto-apply providers are
stubs — honest external redirect only), `REQUIRE_EMPLOYER_VERIFICATION`
(default `false`; enable when verification ops are ready),
`JOB_EXPIRY_GRACE_DAYS=14`, `CORS_ORIGIN=https://pilotmama.in`,
`APP_BASE_URL=https://pilotmama.in`, `STORAGE_PROVIDER=gcs`,
`STORAGE_BUCKET=<bucket>`. `PORT` is injected by Cloud Run.

Secret (Secret Manager, bound by name in `cloudbuild.yaml`):
`DATABASE_URL`, `DIRECT_URL` (non-pooled, required by Prisma),
`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` (distinct, ≥32 chars),
`BREVO_API_KEY` (or full `SMTP_HOST`/`SMTP_PORT`/`SMTP_USER`/`SMTP_PASS`/
`SMTP_FROM_EMAIL`/`SMTP_FROM_NAME`), `JOB_SYNC_CRON_SECRET`.

Also as needed: `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`,
`LINKEDIN_CLIENT_ID`/`LINKEDIN_CLIENT_SECRET` (social login),
`RAZORPAY_KEY_ID`/`RAZORPAY_KEY_SECRET`/`RAZORPAY_WEBHOOK_SECRET`
(billing), `GEMINI_API_KEY` (AI features; heuristic fallback without it),
rate-limit overrides `AUTH_RATE_LIMIT_*` / `OTP_RATE_LIMIT_*`.
Full template with comments: `.env.example`.

## Rollback

- **Backend**: Cloud Run keeps prior revisions. Shift traffic back:
  `gcloud run services update-traffic pilotmama-api --region=asia-south1 --to-revisions=<previous-revision>=100`
  (list with `gcloud run revisions list --service=pilotmama-api --region=asia-south1`).
- **Migrations**: Prisma migrations are forward-only. If a migration is the
  problem, roll the backend back first, then ship a new corrective
  migration; do not hand-edit `_prisma_migrations` in production.
  Take a DB snapshot before risky migrations.
- **Frontend**: redeploy the previous `frontend/dist` build (or the host's
  previous deployment) — the SPA is stateless; then re-run smoke.
- After any rollback, re-run `npm run smoke:production` and confirm the
  bundle check still passes (frontend/backend version skew is the usual
  failure mode).

## Known blockers at time of writing

- GitHub push/PR from Muse is blocked (GitHub App lacks contents write
  on `codfisconnect/JobPilot-AI`) — branches are local until Salman grants it.
- Cloud Run email env (`BREVO_API_KEY`/SMTP) and candidate/employer/admin
  test accounts are pending Salman; OTP login cannot be verified live
  until email is configured.
