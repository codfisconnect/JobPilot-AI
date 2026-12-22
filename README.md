# Pilot Mama (JobPilot-AI)

Pilot Mama is a job platform for candidates, employers, and the Pilot Mama team.

**Canonical production:** https://pilotmama.in (frontend) + Google Cloud Run backend
(`https://pilotmama-api-318878936821.asia-south1.run.app`, API under `/api/v1`).
The Vercel "pearl" URL was an early sample and the Render backend is not canonical;
do not point production traffic, smoke tests, or job sync at them.

## How jobs reach candidates

1. **Ingested (external):** an admin adds a company's career-page link in the admin
   dashboard; jobs are discovered/ingested and listed. Candidates apply on the
   company's own page (new tab); Pilot Mama tracks viewed/clicked and the
   candidate's self-reported "I applied". It never fabricates a submission.
2. **Employer-direct (internal):** employers post from the employer dashboard;
   candidates apply inside Pilot Mama and track applied → shortlisted →
   interview → offer/hired. Employer stage changes update the candidate.
3. **Staff-on-behalf (internal):** Pilot Mama staff create postings for an
   employer from the admin dashboard, attributed to that organisation.

Candidates also get a companies directory (`/companies`), resume tooling,
match analysis, saved jobs, and an application tracker.

## Stack

- Frontend: React 18 + Vite + TypeScript (`frontend/`)
- Backend: Express + Prisma + PostgreSQL 16 (`backend/`), Node 24
- Extension: Chrome MV3, click-to-save (`extension/`) — no static content script
- Storage: Google Cloud Storage in production; email via Brevo/SMTP
- A legacy prototype API (`/api`, sql.js) still serves some candidate tooling;
  canonical data lives in PostgreSQL via `/api/v1`. Candidate-pasted jobs are
  private to their owner and never public listings.

## Local development

Prerequisites: Node 24, PostgreSQL 16.

```bash
npm ci && npm --prefix backend ci && npm --prefix frontend ci && npm --prefix extension ci
cp .env.example backend/.env   # fill in DATABASE_URL / DIRECT_URL / JWT secrets
cd backend && npx prisma migrate deploy && cd ..
npm run dev                    # backend :5000 + frontend :5173 (Vite proxy)
```

## Verify

```bash
npm run verify   # frontend build + extension build + backend tests
npm run lint     # ESLint baseline (warnings tracked, errors fail)
npm run smoke:production  # read-only checks against pilotmama.in + Cloud Run
```

## Docs

- [Setup](docs/setup.md)
- [API](docs/api.md)
- [Architecture](docs/architecture.md)
- [Security](docs/architecture/security.md)
- [Deployment](docs/operations/deployment.md)
- [Environment strategy](docs/operations/environment-strategy.md)

Historical sprint/QA docs under `docs/development` and `docs/qa` describe earlier
prototype states (SQLite/Render/Vercel) and are not current production truth.
