import { test } from 'node:test';
import assert from 'node:assert';
import {
  LATEST_JOBS_ORDER_BY,
  OLDEST_JOBS_ORDER_BY,
  compareJobsLatestFirst,
  jobOrderByForSort
} from '../services/jobOrdering.js';

// Regression tests for 24 Dec 2026 (Salman): latest posted job should be
// top, older at the back. Home feed showed Synechron "Posted 26d ago"
// above Kuehne+Nagel "Posted 6d ago" because (a) the "Latest
// Opportunities" section loaded score-sorted recommendations and (b) the
// jobs list ordered by sourcePublishedAt/firstDiscoveredAt while the card
// displays postedAt.

test('default/latest orderBy is postedAt desc nulls last, createdAt desc', () => {
  assert.deepStrictEqual(LATEST_JOBS_ORDER_BY, [
    { postedAt: { sort: 'desc', nulls: 'last' } },
    { createdAt: 'desc' },
    { id: 'desc' }
  ]);
  assert.deepStrictEqual(jobOrderByForSort(undefined), LATEST_JOBS_ORDER_BY);
  assert.deepStrictEqual(jobOrderByForSort(null), LATEST_JOBS_ORDER_BY);
  assert.deepStrictEqual(jobOrderByForSort('latest'), LATEST_JOBS_ORDER_BY);
  assert.deepStrictEqual(jobOrderByForSort('bogus'), LATEST_JOBS_ORDER_BY);
});

test('explicit sort options keep working with latest-posted tie-break', () => {
  assert.deepStrictEqual(jobOrderByForSort('oldest'), OLDEST_JOBS_ORDER_BY);
  assert.deepStrictEqual(jobOrderByForSort('salary')[0], {
    salaryMax: { sort: 'desc', nulls: 'last' }
  });
  assert.deepStrictEqual(jobOrderByForSort('company')[0], {
    company: { name: 'asc' }
  });
  assert.deepStrictEqual(jobOrderByForSort('location')[0], {
    location: { sort: 'asc', nulls: 'last' }
  });
  for (const sort of ['salary', 'company', 'location']) {
    assert.deepStrictEqual(
      jobOrderByForSort(sort).slice(1),
      LATEST_JOBS_ORDER_BY,
      `${sort} tie-breaks latest-posted first`
    );
  }
});

test('6d-old job sorts above 26d-old job (screenshot regression)', () => {
  const now = new Date('2026-12-24T21:52:00+05:30').getTime();
  const day = 24 * 60 * 60 * 1000;
  const jobs = [
    { id: 'synechron', postedAt: new Date(now - 26 * day), createdAt: new Date(now - 26 * day) },
    { id: 'kuehne', postedAt: new Date(now - 6 * day), createdAt: new Date(now - 6 * day) },
    { id: 'today', postedAt: new Date(now - 2 * 60 * 60 * 1000), createdAt: new Date(now) }
  ];
  const sorted = [...jobs].sort(compareJobsLatestFirst).map((j) => j.id);
  assert.deepStrictEqual(sorted, ['today', 'kuehne', 'synechron']);
});

test('null postedAt goes last; createdAt desc breaks ties', () => {
  const jobs = [
    { id: 'no-date-newer-created', postedAt: null, createdAt: new Date('2026-12-24T10:00:00Z') },
    { id: 'dated', postedAt: new Date('2026-12-01T10:00:00Z'), createdAt: new Date('2026-12-01T10:00:00Z') },
    { id: 'no-date-older-created', postedAt: null, createdAt: new Date('2026-12-20T10:00:00Z') },
    { id: 'same-posted-newer-created', postedAt: new Date('2026-12-23T10:00:00Z'), createdAt: new Date('2026-12-24T09:00:00Z') },
    { id: 'same-posted-older-created', postedAt: new Date('2026-12-23T10:00:00Z'), createdAt: new Date('2026-12-23T11:00:00Z') }
  ];
  const sorted = [...jobs].sort(compareJobsLatestFirst).map((j) => j.id);
  assert.deepStrictEqual(sorted, [
    'same-posted-newer-created',
    'same-posted-older-created',
    'dated',
    'no-date-newer-created',
    'no-date-older-created'
  ]);
});

test('string dates (API payloads) compare the same as Date objects', () => {
  const jobs = [
    { id: 'old', postedAt: '2026-11-28T10:00:00.000Z', createdAt: '2026-11-28T10:00:00.000Z' },
    { id: 'new', postedAt: '2026-12-18T10:00:00.000Z', createdAt: '2026-12-18T10:00:00.000Z' }
  ];
  assert.deepStrictEqual(
    [...jobs].sort(compareJobsLatestFirst).map((j) => j.id),
    ['new', 'old']
  );
});
