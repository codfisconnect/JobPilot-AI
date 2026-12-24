# Legacy prototype API surface (`/api`)

Canonical Pilot Mama data lives in PostgreSQL behind `/api/v1`. The legacy
prototype router (`backend/src/routes/api.routes.ts`, sql.js SQLite) is still
mounted at `/api` because parts of the candidate tooling (match analysis,
resume tailoring, interview/learning, paste-JD) still call it through
`frontend/src/api/index.ts`. Do not delete it wholesale until those callers
migrate to `/api/v1`.

## Current gating (P0–P3)

- `POST /api/jobs/parse` and `POST /api/jobs/extract-url` require auth and save
  as **private, owner-scoped** jobs (`ownerUserId`): excluded from public
  `GET /api/jobs`, and `GET /api/jobs/:id` returns 404 to non-owners.
  This preserves the candidate "Add Target Job" paste-JD flow without letting
  any candidate publish a global listing.
- `POST /api/jobs` is employer/admin only; `POST /api/jobs/sync-source` admin only.
- Candidate/application writes are ownership-guarded; employer status/applicant
  endpoints require employer/admin context (see P0 fixes).
- Extension saves go through the same owner-scoped parse endpoint, now with
  the scoped extension token (`POST /api/v1/auth/extension-token`, scope
  `extension:jobs:parse`, 7-day expiry) instead of a pasted session token.
  Full session tokens still work there for backward compatibility, and the
  scoped token is rejected everywhere else.

## Migrated to `/api/v1` in P3

Clear equivalents only; no behaviour change intended:

- Dashboard application stats: legacy `api.getApplications` →
  `apiClient.listApplications` (canonical tracker data, not SQLite).
- Profile save: dropped the legacy `api.updateCandidate` dual-write
  (v1 `updateCandidateProfile` already persisted the same fields).
- AppShell resume upload: dropped the dev-only legacy `api.uploadResume`
  fallback; v1 upload errors now surface instead of silently switching APIs.
- AppContext candidate bootstrap: dropped the dev-only legacy
  `api.getCandidates` fallback; v1 profile or clean unauthenticated state.

## Remaining frontend legacy callers (inventory, P3)

These have no clear v1 equivalent yet, or the v1 shape differs enough that
migrating needs product/API work first — do not force them:

| Caller | Legacy calls | Why it remains |
|---|---|---|
| `JobsPage` (Add Target Job) | `parseJob`, `extractJobUrl` | No canonical private-job endpoint yet; this is migration step 1 |
| `JobAnalysisPage`, `ResumeStudioPage` | `getJob`, `getMatch`, `analyzeMatch`, `getResumeStrategy`, `tailorResume`, `validateResume`, `exportResume`, `getResumes` | Match/tailor/validate operate on legacy job+resume ids; v1 match/tailor exist (`getJobMatch`, `tailorResume(jobId)`) but id spaces and payloads differ — needs an adapter pass with tests |
| `InterviewPage` | `getJobs`, `getInterviewPrep`, `generateInterviewPrep` | Prep records key off legacy job ids; v1 interview sessions are a different model |
| `LearningPage` | `getSkillGaps`, `getLearningResources`, `getLocalInstitutes` | No v1 learning endpoints |
| `NaukriJobDetail` | `getCompanyReviews`, `submitCompanyReview` | No v1 company-review endpoints |

## Remaining surface to migrate

Candidates, jobs (read), companies/reviews/follows, match/strategy, resumes,
applications, alerts, interview, learning — roughly 46 routes. Migration order:
paste-JD → canonical `/api/v1` private-job endpoint; match/resume/interview
callers; then unmount the router and drop sql.js.

Until then: no new features on `/api`, no new public unauthenticated routes,
and every write must be authenticated + ownership-checked.
