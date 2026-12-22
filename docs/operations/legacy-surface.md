# Legacy prototype API surface (`/api`)

Canonical Pilot Mama data lives in PostgreSQL behind `/api/v1`. The legacy
prototype router (`backend/src/routes/api.routes.ts`, sql.js SQLite) is still
mounted at `/api` because parts of the candidate tooling (match analysis,
resume tailoring, interview/learning, paste-JD) still call it through
`frontend/src/api/index.ts`. Do not delete it wholesale until those callers
migrate to `/api/v1`.

## Current gating (P0–P2)

- `POST /api/jobs/parse` and `POST /api/jobs/extract-url` require auth and save
  as **private, owner-scoped** jobs (`ownerUserId`): excluded from public
  `GET /api/jobs`, and `GET /api/jobs/:id` returns 404 to non-owners.
  This preserves the candidate "Add Target Job" paste-JD flow without letting
  any candidate publish a global listing.
- `POST /api/jobs` is employer/admin only; `POST /api/jobs/sync-source` admin only.
- Candidate/application writes are ownership-guarded; employer status/applicant
  endpoints require employer/admin context (see P0 fixes).
- Extension saves go through the same owner-scoped parse endpoint with the
  candidate's bearer token.

## Remaining surface to migrate

Candidates, jobs (read), companies/reviews/follows, match/strategy, resumes,
applications, alerts, interview, learning — roughly 46 routes. Migration order:
paste-JD → canonical `/api/v1` private-job endpoint; match/resume/interview
callers; then unmount the router and drop sql.js.

Until then: no new features on `/api`, no new public unauthenticated routes,
and every write must be authenticated + ownership-checked.
