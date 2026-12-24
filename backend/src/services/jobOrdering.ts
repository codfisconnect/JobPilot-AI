import type { Prisma } from '@prisma/client';

/**
 * Canonical job-list ordering (Salman, 24 Dec 2026): the latest posted job
 * is first, older jobs go to the back — everywhere candidates see job lists.
 *
 * The displayed "Posted Xd ago" date is `postedAt`, so ordering must key on
 * `postedAt` itself. Sorting by sourcePublishedAt/firstDiscoveredAt instead
 * let a job displayed as "Posted 26d ago" sit above one displayed as
 * "Posted 6d ago" in the home feed.
 *
 * Jobs without a postedAt go last (nulls last), tie-broken by createdAt
 * desc, then id desc for a deterministic order.
 */
export const LATEST_JOBS_ORDER_BY: Prisma.JobOrderByWithRelationInput[] = [
  { postedAt: { sort: 'desc', nulls: 'last' } },
  { createdAt: 'desc' },
  { id: 'desc' }
];

export const OLDEST_JOBS_ORDER_BY: Prisma.JobOrderByWithRelationInput[] = [
  { postedAt: { sort: 'asc', nulls: 'last' } },
  { createdAt: 'asc' },
  { id: 'asc' }
];

/**
 * Order-by for the public jobs list. Default / 'latest' is latest-posted
 * first; explicit user sort options keep working, with latest-posted as
 * their tie-break.
 */
export function jobOrderByForSort(
  sortBy?: string | null
): Prisma.JobOrderByWithRelationInput[] {
  switch (sortBy) {
    case 'oldest':
      return OLDEST_JOBS_ORDER_BY;
    case 'salary':
      return [
        { salaryMax: { sort: 'desc', nulls: 'last' } },
        ...LATEST_JOBS_ORDER_BY
      ];
    case 'company':
      return [{ company: { name: 'asc' } }, ...LATEST_JOBS_ORDER_BY];
    case 'location':
      return [
        { location: { sort: 'asc', nulls: 'last' } },
        ...LATEST_JOBS_ORDER_BY
      ];
    case 'latest':
    default:
      return LATEST_JOBS_ORDER_BY;
  }
}

export interface JobDateFields {
  postedAt?: Date | string | null;
  createdAt?: Date | string | null;
  id?: string;
}

function timeOf(value?: Date | string | null): number | null {
  if (!value) return null;
  const time = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isNaN(time) ? null : time;
}

/**
 * In-memory equivalent of LATEST_JOBS_ORDER_BY, for lists ranked/filtered
 * in code (e.g. recommendations) so they match the database ordering:
 * postedAt desc (nulls last), createdAt desc, id desc.
 */
export function compareJobsLatestFirst(a: JobDateFields, b: JobDateFields): number {
  const postedA = timeOf(a.postedAt);
  const postedB = timeOf(b.postedAt);
  if (postedA !== postedB) {
    if (postedA === null) return 1; // nulls last
    if (postedB === null) return -1;
    return postedB - postedA;
  }
  const createdA = timeOf(a.createdAt) ?? 0;
  const createdB = timeOf(b.createdAt) ?? 0;
  if (createdA !== createdB) return createdB - createdA;
  return (b.id || '').localeCompare(a.id || '');
}
