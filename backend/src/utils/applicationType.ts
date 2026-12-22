import { ApplicationType } from '@prisma/client';

/**
 * Server-derived application type for a job (P1 three-flows).
 *
 * INTERNAL: employer-direct (Source 2) and staff-on-behalf (Source 3) jobs.
 *   Candidates apply inside Pilot Mama; employer pipeline + full status
 *   tracking (applied -> shortlisted -> interview -> offer/hired).
 * EXTERNAL: ingested career-link jobs (Source 1). Candidates apply on the
 *   company's own page in a new tab; Pilot Mama only tracks viewed/clicked
 *   and the candidate's self-reported "I applied".
 *
 * Derivation is authoritative on the server so card and detail views can
 * never disagree (previously the frontend hard-coded external for all jobs).
 */
export interface JobApplicationTypeFields {
  organizationId?: string | null;
  sourceType?: string | null;
  createdVia?: string | null;
  applicationUrl?: string | null;
  sourceUrl?: string | null;
}

const INTERNAL_SOURCE_TYPES = new Set(['DIRECT', 'STAFF', 'STAFF_ON_BEHALF', 'EMPLOYER']);
const INTERNAL_CREATED_VIA = new Set(['EMPLOYER', 'STAFF_ON_BEHALF']);

export function deriveApplicationType(job: JobApplicationTypeFields): ApplicationType {
  if (job.organizationId) return ApplicationType.INTERNAL;
  if (job.createdVia && INTERNAL_CREATED_VIA.has(job.createdVia.toUpperCase())) {
    return ApplicationType.INTERNAL;
  }
  if (job.sourceType && INTERNAL_SOURCE_TYPES.has(job.sourceType.toUpperCase())) {
    return ApplicationType.INTERNAL;
  }
  return ApplicationType.EXTERNAL;
}

export function isInternalJob(job: JobApplicationTypeFields): boolean {
  return deriveApplicationType(job) === ApplicationType.INTERNAL;
}

/** External apply URL for EXTERNAL jobs; null when none is known (never a
 * hard-coded fallback to an unrelated company's careers page). */
export function externalApplyUrl(
  job: JobApplicationTypeFields & { company?: { careersUrl?: string | null } | null }
): string | null {
  if (isInternalJob(job)) return null;
  return job.applicationUrl || job.sourceUrl || job.company?.careersUrl || null;
}

/** Attach applicationType (+ externalApplyUrl) to a job payload. */
export function withApplicationType<T extends JobApplicationTypeFields & { company?: any }>(job: T) {
  const applicationType = deriveApplicationType(job);
  return {
    ...job,
    applicationType,
    externalApplyUrl: applicationType === ApplicationType.EXTERNAL ? externalApplyUrl(job) : null
  };
}
