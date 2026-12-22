-- P2 performance + ingestion lifecycle.
-- Backward compatible: new column is nullable; indexes are additive.
-- NOTE: plain CREATE INDEX (not CONCURRENTLY) because Prisma runs migrations
-- in a transaction. On a large jobs table this briefly locks writes; run
-- during a low-traffic window. IF NOT EXISTS keeps re-runs idempotent.

-- Job -> ingesting source linkage (null for employer/staff/legacy jobs)
ALTER TABLE "jobs" ADD COLUMN IF NOT EXISTS "job_source_id" TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'jobs_job_source_id_fkey'
  ) THEN
    ALTER TABLE "jobs"
      ADD CONSTRAINT "jobs_job_source_id_fkey"
      FOREIGN KEY ("job_source_id") REFERENCES "job_source_configurations"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- Backfill only where unambiguous:
-- (a) job source_url exactly matches a single configuration for the company.
UPDATE "jobs" j
SET "job_source_id" = cfg."id"
FROM "job_source_configurations" cfg
WHERE j."job_source_id" IS NULL
  AND j."created_via" = 'INGESTED'
  AND cfg."company_id" = j."company_id"
  AND (cfg."source_url" = j."source_url" OR cfg."jobs_endpoint" = j."source_url")
  AND (
    SELECT COUNT(*) FROM "job_source_configurations" c2
    WHERE c2."company_id" = j."company_id"
      AND (c2."source_url" = j."source_url" OR c2."jobs_endpoint" = j."source_url")
  ) = 1;

-- (b) company has exactly one configured source and job was ingested.
UPDATE "jobs" j
SET "job_source_id" = cfg."id"
FROM "job_source_configurations" cfg
WHERE j."job_source_id" IS NULL
  AND j."created_via" = 'INGESTED'
  AND cfg."company_id" = j."company_id"
  AND (
    SELECT COUNT(*) FROM "job_source_configurations" c2
    WHERE c2."company_id" = j."company_id"
  ) = 1;

-- Composite indexes for hot candidate/employer/admin/application queries
CREATE INDEX IF NOT EXISTS "jobs_status_posted_at_idx" ON "jobs"("status", "posted_at");
CREATE INDEX IF NOT EXISTS "jobs_status_source_published_at_idx" ON "jobs"("status", "source_published_at");
CREATE INDEX IF NOT EXISTS "jobs_status_last_seen_at_idx" ON "jobs"("status", "last_seen_at");
CREATE INDEX IF NOT EXISTS "jobs_organization_id_organization_job_status_idx" ON "jobs"("organization_id", "organization_job_status");
CREATE INDEX IF NOT EXISTS "jobs_company_id_status_idx" ON "jobs"("company_id", "status");
CREATE INDEX IF NOT EXISTS "jobs_job_source_id_status_idx" ON "jobs"("job_source_id", "status");
CREATE INDEX IF NOT EXISTS "jobs_created_via_status_idx" ON "jobs"("created_via", "status");
CREATE INDEX IF NOT EXISTS "applications_job_id_status_idx" ON "applications"("job_id", "status");
CREATE INDEX IF NOT EXISTS "applications_candidate_profile_id_status_idx" ON "applications"("candidate_profile_id", "status");
CREATE INDEX IF NOT EXISTS "companies_status_name_idx" ON "companies"("status", "name");
CREATE INDEX IF NOT EXISTS "job_source_configurations_enabled_health_status_idx" ON "job_source_configurations"("enabled", "health_status");
CREATE INDEX IF NOT EXISTS "job_source_configurations_company_id_enabled_idx" ON "job_source_configurations"("company_id", "enabled");

-- Trigram indexes for ILIKE '%term%' search on short fields (title, company,
-- skill). Deliberately NOT on jobs.description: description is no longer
-- scanned by default search, and a trigram index on multi-KB text is large.
-- pg_trgm creation may need privileges the migration role lacks (e.g. some
-- managed Postgres setups); failure is swallowed so the migration still
-- applies, and search simply falls back to sequential scan on those fields.
DO $$
BEGIN
  BEGIN
    CREATE EXTENSION IF NOT EXISTS pg_trgm;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'pg_trgm unavailable (%); skipping trigram indexes', SQLERRM;
  END;

  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') THEN
    CREATE INDEX IF NOT EXISTS "jobs_title_trgm_idx" ON "jobs" USING gin ("title" gin_trgm_ops);
    CREATE INDEX IF NOT EXISTS "companies_name_trgm_idx" ON "companies" USING gin ("name" gin_trgm_ops);
    CREATE INDEX IF NOT EXISTS "skills_name_trgm_idx" ON "skills" USING gin ("name" gin_trgm_ops);
    CREATE INDEX IF NOT EXISTS "jobs_location_trgm_idx" ON "jobs" USING gin ("location" gin_trgm_ops);
    CREATE INDEX IF NOT EXISTS "jobs_city_trgm_idx" ON "jobs" USING gin ("city" gin_trgm_ops);
  END IF;
END $$;
