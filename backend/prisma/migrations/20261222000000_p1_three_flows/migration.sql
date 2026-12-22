-- P1 three-flows: external tracking, internal apply, employer->candidate
-- status sync, staff-on-behalf posting. Backward compatible: all new
-- columns are nullable or defaulted; existing rows keep working.

-- New candidate-visible statuses (viewed external job, shortlisted, hired)
ALTER TYPE "ApplicationStatus" ADD VALUE IF NOT EXISTS 'VIEWED';
ALTER TYPE "ApplicationStatus" ADD VALUE IF NOT EXISTS 'SHORTLISTED';
ALTER TYPE "ApplicationStatus" ADD VALUE IF NOT EXISTS 'HIRED';

-- Application type (external career-link vs internal employer/staff job)
CREATE TYPE "ApplicationType" AS ENUM ('EXTERNAL', 'INTERNAL');

ALTER TABLE "applications"
  ADD COLUMN "application_type" "ApplicationType" NOT NULL DEFAULT 'EXTERNAL',
  ADD COLUMN "viewed_at" TIMESTAMP(3),
  ADD COLUMN "external_clicked_at" TIMESTAMP(3),
  ADD COLUMN "self_reported_applied_at" TIMESTAMP(3);

-- Backfill: applications to organisation (DIRECT/staff) jobs are internal
UPDATE "applications" a
SET "application_type" = 'INTERNAL'
FROM "jobs" j
WHERE a."job_id" = j."id"
  AND (j."organization_id" IS NOT NULL OR UPPER(j."source_type") IN ('DIRECT', 'STAFF', 'STAFF_ON_BEHALF'));

-- Status history actor (who changed it: candidate/employer/admin/system)
ALTER TABLE "application_status_history"
  ADD COLUMN "actor_user_id" TEXT,
  ADD COLUMN "actor_role" TEXT;

ALTER TABLE "application_status_history"
  ADD CONSTRAINT "application_status_history_actor_user_id_fkey"
  FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Job creation attribution (ingested / employer / staff-on-behalf)
ALTER TABLE "jobs"
  ADD COLUMN "created_by_id" TEXT,
  ADD COLUMN "created_via" TEXT NOT NULL DEFAULT 'INGESTED',
  ADD COLUMN "screening_questions" JSONB;

UPDATE "jobs"
SET "created_via" = 'EMPLOYER'
WHERE "organization_id" IS NOT NULL OR UPPER("source_type") = 'DIRECT';

ALTER TABLE "jobs"
  ADD CONSTRAINT "jobs_created_by_id_fkey"
  FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "jobs_created_by_id_idx" ON "jobs"("created_by_id");
CREATE INDEX "jobs_created_via_idx" ON "jobs"("created_via");

-- In-app notifications (candidate status updates etc.)
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "application_id" TEXT,
    "job_id" TEXT,
    "email_delivery_status" TEXT,
    "read_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "notifications_user_id_read_at_idx" ON "notifications"("user_id", "read_at");
CREATE INDEX "notifications_application_id_idx" ON "notifications"("application_id");

ALTER TABLE "notifications"
  ADD CONSTRAINT "notifications_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "notifications"
  ADD CONSTRAINT "notifications_application_id_fkey"
  FOREIGN KEY ("application_id") REFERENCES "applications"("id") ON DELETE SET NULL ON UPDATE CASCADE;
