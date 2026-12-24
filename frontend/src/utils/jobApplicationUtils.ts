export interface JobSourceLike {
  isExternal?: boolean | null;
  sourceType?: string | null;
  organizationId?: string | null;
  applicationUrl?: string | null;
  sourceUrl?: string | null;
}

/**
 * Single source of truth for distinguishing externally sourced jobs from
 * jobs created directly by employers inside PilotMama.
 */
export function isExternalJob(job?: JobSourceLike | null): boolean {
  if (!job) return false;
  if (job.organizationId) return false;
  if (job.isExternal === true) return true;
  const anyJob = job as any;
  if (anyJob.applicationType === 'EXTERNAL' || anyJob.applicationMode === 'external') return true;
  const src = (job.sourceType || '').toUpperCase();
  if (src && src !== 'EMPLOYER' && src !== 'INTERNAL' && src !== 'DIRECT') return true;
  if (!job.organizationId && Boolean(job.applicationUrl || job.sourceUrl)) return true;
  return false;
}

/**
 * Returns a safe, usable external application URL if present.
 */
export function getExternalApplyUrl(job?: JobSourceLike | null): string | null {
  if (!job) return null;
  const candidate = (job.applicationUrl || job.sourceUrl || '').trim();
  if (!candidate) return null;
  if (/^(https?:\/\/|mailto:)/i.test(candidate)) {
    return candidate;
  }
  return null;
}

/**
 * Consistent apply button label across JobCard, JobDetail, and modals.
 */
export function getApplyButtonLabel(job?: JobSourceLike | null): string {
  return isExternalJob(job) ? 'Apply on company site' : 'Apply now';
}
