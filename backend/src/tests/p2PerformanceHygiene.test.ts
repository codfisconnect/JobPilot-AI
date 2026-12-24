import { describe, it } from 'node:test';
import assert from 'node:assert';
import { JobStatus } from '@prisma/client';
import {
  shouldExpireForSource,
  isStaleIngestedJob,
  descriptionExcerpt,
  jobListSelect
} from '../repositories/job.repository.js';
import { env } from '../config/env.js';

describe('P2: ingestion lifecycle expiry scoping', () => {
  it('disabling a source expires only its own ingested jobs', () => {
    const mine = { status: JobStatus.ACTIVE, createdVia: 'INGESTED', jobSourceId: 'src-1' };
    assert.strictEqual(shouldExpireForSource(mine, 'src-1'), true);
    // Other source, employer, staff, already-expired: untouched.
    assert.strictEqual(shouldExpireForSource(mine, 'src-2'), false);
    assert.strictEqual(shouldExpireForSource({ ...mine, createdVia: 'EMPLOYER' }, 'src-1'), false);
    assert.strictEqual(shouldExpireForSource({ ...mine, createdVia: 'STAFF_ON_BEHALF' }, 'src-1'), false);
    assert.strictEqual(shouldExpireForSource({ ...mine, jobSourceId: null }, 'src-1'), false);
    assert.strictEqual(shouldExpireForSource({ ...mine, status: JobStatus.EXPIRED }, 'src-1'), false);
  });

  it('stale expiry never touches employer/staff postings', () => {
    const cutoff = new Date('2026-12-01T00:00:00Z');
    const old = new Date('2026-11-01T00:00:00Z');
    const fresh = new Date('2026-12-20T00:00:00Z');
    assert.strictEqual(isStaleIngestedJob({ status: JobStatus.ACTIVE, createdVia: 'INGESTED', lastSeenAt: old }, cutoff), true);
    assert.strictEqual(isStaleIngestedJob({ status: JobStatus.ACTIVE, createdVia: 'INGESTED', lastSeenAt: fresh }, cutoff), false);
    assert.strictEqual(isStaleIngestedJob({ status: JobStatus.ACTIVE, createdVia: 'EMPLOYER', lastSeenAt: old }, cutoff), false);
    assert.strictEqual(isStaleIngestedJob({ status: JobStatus.ACTIVE, createdVia: 'STAFF_ON_BEHALF', lastSeenAt: old }, cutoff), false);
  });

  it('grace days env is bounded with 14-day default', () => {
    assert.ok(env.JOB_EXPIRY_GRACE_DAYS >= 1 && env.JOB_EXPIRY_GRACE_DAYS <= 90);
  });
});

describe('P2: slim job list payload', () => {
  it('list select excludes heavy/internal columns', () => {
    const keys = Object.keys(jobListSelect);
    // externalJobId stays: it is a small identity field list consumers use.
    for (const heavy of ['description', 'responsibilities', 'requirements', 'preferredQualifications', 'screeningQuestions', 'contentHash', 'createdById']) {
      assert.ok(!keys.includes(heavy), `jobListSelect must not include ${heavy}`);
    }
    assert.ok(keys.includes('title') && keys.includes('company') && keys.includes('skills'));
  });

  it('description excerpt is short and whitespace-normalised', () => {
    assert.strictEqual(descriptionExcerpt(null), '');
    assert.strictEqual(descriptionExcerpt('  hello\n\n world  '), 'hello world');
    const long = descriptionExcerpt('x'.repeat(500));
    assert.ok(long.length <= 200 && long.endsWith('...'));
  });
});
