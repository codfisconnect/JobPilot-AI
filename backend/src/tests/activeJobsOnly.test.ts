import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import { JobStatus } from '@prisma/client';
import { prisma } from '../database/prisma.js';
import {
  JobRepositoryV1,
  candidateVisibleJobWhere,
  isCandidateVisibleJob,
  decideReconciliation
} from '../repositories/job.repository.js';
import { LocationFilterService } from '../services/locationFilter.service.js';
import { JobNormalizationService } from '../services/jobNormalization.service.js';

/**
 * Salman rule (24 Dec 2026): do not delete the other world jobs — whatever
 * jobs are there, let them be. Only active jobs are displayed; a position
 * no longer on the career page must not show on Pilot Mama.
 */

describe('Active-jobs-only: grandfathered world sources', () => {
  it('pre-filter source resolves to filter OFF, even with baked-in chennai override', () => {
    const old = LocationFilterService.resolveModeForSource({
      override: 'chennai',
      sourceCreatedAt: new Date('2026-11-28T00:00:00.000Z')
    });
    assert.strictEqual(old.mode, 'off');
    assert.strictEqual(old.grandfathered, true);
    // World job from that source is kept.
    assert.strictEqual(
      LocationFilterService.evaluate({ location: 'Pittsburgh, PA, United States' }, old.mode).keep,
      true
    );
  });

  it('new Chennai-batch source keeps the Chennai filter', () => {
    const fresh = LocationFilterService.resolveModeForSource({
      override: undefined,
      sourceCreatedAt: new Date('2026-12-24T14:00:00.000Z')
    });
    assert.strictEqual(fresh.grandfathered, false);
    assert.strictEqual(fresh.mode, 'chennai');
    assert.strictEqual(
      LocationFilterService.evaluate({ location: 'Pittsburgh, PA, United States' }, fresh.mode).keep,
      false
    );
    assert.strictEqual(
      LocationFilterService.evaluate({ location: 'Chennai, Tamil Nadu, India' }, fresh.mode).keep,
      true
    );
  });

  it('explicit off override on a new source is honoured', () => {
    const r = LocationFilterService.resolveModeForSource({
      override: 'off',
      overrideExplicit: true,
      sourceCreatedAt: new Date('2026-12-25T00:00:00.000Z')
    });
    assert.strictEqual(r.mode, 'off');
    assert.strictEqual(r.grandfathered, false);
  });

  it('baked-in mode without explicit flag does not pin a new source (env wins)', () => {
    // Sources connected under chennai have locationFilter:'chennai' baked
    // in by sync; switching env to india must widen them on re-sync.
    const r = LocationFilterService.resolveModeForSource({
      override: 'chennai',
      sourceCreatedAt: new Date('2026-12-24T14:00:00.000Z'),
      globalMode: 'india'
    });
    assert.strictEqual(r.mode, 'india');
    assert.strictEqual(r.grandfathered, false);
    assert.strictEqual(
      LocationFilterService.evaluate({ location: 'Pune, Maharashtra, India' }, r.mode).keep,
      true
    );
    assert.strictEqual(
      LocationFilterService.evaluate({ location: 'Pittsburgh, PA, United States' }, r.mode).keep,
      false
    );
  });
});

describe('Active-jobs-only: reconciliation decision guards', () => {
  it('complete sync -> prompt expire missing jobs', () => {
    assert.strictEqual(decideReconciliation({
      completeness: 'COMPLETE', rawCount: 120, seenCount: 120,
      expectedJobCount: 120, previousActiveCount: 125
    }).mode, 'prompt');
  });

  it('unknown completeness with sane volume -> prompt', () => {
    assert.strictEqual(decideReconciliation({
      completeness: 'UNKNOWN', rawCount: 380, seenCount: 380, previousActiveCount: 400
    }).mode, 'prompt');
    // All jobs location-filtered out on a Chennai source still reconciles.
    assert.strictEqual(decideReconciliation({
      completeness: 'UNKNOWN', rawCount: 200, seenCount: 0, filteredOut: 200, previousActiveCount: 5
    }).mode, 'prompt');
  });

  it('failed / empty / partial sync never wipes a source', () => {
    for (const input of [
      { completeness: 'FAILED', rawCount: 0, seenCount: 0, previousActiveCount: 400 },
      { completeness: 'COMPLETE', rawCount: 0, seenCount: 0, previousActiveCount: 400 },
      { completeness: 'PARTIAL', rawCount: 50, seenCount: 50, previousActiveCount: 400 },
      { completeness: 'UNKNOWN', rawCount: 0, seenCount: 0, previousActiveCount: 0 }
    ]) {
      assert.strictEqual(decideReconciliation(input).mode, 'skip', JSON.stringify(input));
    }
  });

  it('suspiciously small sync (broken pagination) does not wipe', () => {
    assert.strictEqual(decideReconciliation({
      completeness: 'UNKNOWN', rawCount: 30, seenCount: 30, previousActiveCount: 400
    }).mode, 'skip');
    assert.strictEqual(decideReconciliation({
      completeness: 'UNKNOWN', rawCount: 100, seenCount: 100,
      expectedJobCount: 400, previousActiveCount: 90
    }).mode, 'skip');
  });
});

describe('Active-jobs-only: public visibility predicate', () => {
  it('only ACTIVE + published/unpublished-ingested jobs are candidate-visible', () => {
    assert.strictEqual(isCandidateVisibleJob({ status: JobStatus.ACTIVE, organizationJobStatus: null }), true);
    assert.strictEqual(isCandidateVisibleJob({ status: JobStatus.ACTIVE, organizationJobStatus: 'PUBLISHED' as any }), true);
    for (const status of [JobStatus.EXPIRED, JobStatus.CLOSED, JobStatus.REMOVED]) {
      assert.strictEqual(isCandidateVisibleJob({ status, organizationJobStatus: null }), false);
    }
    for (const org of ['DRAFT', 'PAUSED', 'CLOSED']) {
      assert.strictEqual(
        isCandidateVisibleJob({ status: JobStatus.ACTIVE, organizationJobStatus: org as any }),
        false
      );
    }
    assert.strictEqual((candidateVisibleJobWhere as any).status, JobStatus.ACTIVE);
  });
});

describe('Active-jobs-only: DB reconciliation', () => {
  let companyId: string;
  const domain = 'active-only-test.example.com';

  before(async () => {
    const company = await prisma.company.upsert({
      where: { officialDomain: domain },
      create: { name: 'Active Only Test Co', officialDomain: domain, careersUrl: `https://${domain}/careers` },
      update: {}
    });
    companyId = company.id;
  });

  after(async () => {
    await prisma.job.deleteMany({ where: { companyId } });
    await prisma.company.deleteMany({ where: { id: companyId } });
  });

  async function seedJob(externalJobId: string, location: string) {
    const { job } = await JobRepositoryV1.upsertNormalizedJob(companyId, JobNormalizationService.normalize({
      externalJobId,
      title: `Role ${externalJobId}`,
      companyName: 'Active Only Test Co',
      sourceType: 'ACTIVE_ONLY_TEST',
      sourceName: 'Active Only Test',
      sourceUrl: `https://${domain}/jobs/${externalJobId}`,
      descriptionText: 'Description',
      location
    }));
    return job;
  }

  it('missing job expires promptly after a complete sync; seen world job stays', async () => {
    const kept = await seedJob('AO-KEPT', 'Pittsburgh, PA, United States');
    const gone = await seedJob('AO-GONE', 'Chennai, Tamil Nadu, India');
    // Recently seen: prompt mode must not wait for any grace period.
    const result = await JobRepositoryV1.reconcileSourceJobs(
      companyId, 'ACTIVE_ONLY_TEST', [kept.id], { mode: 'prompt' }
    );
    assert.strictEqual(result.expiredCount, 1);
    assert.strictEqual((await prisma.job.findUnique({ where: { id: kept.id } }))?.status, JobStatus.ACTIVE);
    assert.strictEqual((await prisma.job.findUnique({ where: { id: gone.id } }))?.status, JobStatus.EXPIRED);
    // Public list excludes the expired job, includes the active world job.
    const list = await JobRepositoryV1.searchJobs({ companyId, pageSize: 50 });
    const ids = list.items.map((j: any) => j.id);
    assert.ok(ids.includes(kept.id));
    assert.ok(!ids.includes(gone.id));
  });

  it('legacy/grandfathered world job is not aged out by stale expiry', async () => {
    const world = await seedJob('AO-WORLD-STALE', 'Berlin, Germany');
    const longAgo = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000);
    await prisma.job.update({ where: { id: world.id }, data: { lastSeenAt: longAgo } });
    await JobRepositoryV1.expireStaleJobs(14);
    assert.strictEqual((await prisma.job.findUnique({ where: { id: world.id } }))?.status, JobStatus.ACTIVE);
  });

  it('employer/staff jobs are never reconciled away', async () => {
    const staff = await seedJob('AO-STAFF', 'Chennai, Tamil Nadu, India');
    await prisma.job.update({ where: { id: staff.id }, data: { createdVia: 'STAFF_ON_BEHALF' } });
    const result = await JobRepositoryV1.reconcileSourceJobs(
      companyId, 'ACTIVE_ONLY_TEST', [], { mode: 'prompt' }
    );
    assert.strictEqual((await prisma.job.findUnique({ where: { id: staff.id } }))?.status, JobStatus.ACTIVE);
    assert.ok(result.expiredCount >= 0);
  });
});
