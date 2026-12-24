import { describe, it } from 'node:test';
import assert from 'node:assert';
import request from 'supertest';
import { app } from '../server.js';
import { ApplicationStatus, EmployerApplicationStage } from '@prisma/client';
import { deriveApplicationType, externalApplyUrl, withApplicationType } from '../utils/applicationType.js';
import { ApplicationStatusService } from '../modules/applications/application-status.service.js';
import {
  EMPLOYER_STAGE_TO_CANDIDATE_STATUS,
  resolveEmployerStageTransition
} from '../modules/employer/employer.service.js';
import { TrackExternalSchema, ApplyInternalSchema } from '../modules/applications/application.schemas.js';
import { createJobOnBehalfSchema } from '../modules/admin/admin.schemas.js';

describe('P1: server-derived applicationType', () => {
  it('ingested career-link jobs are EXTERNAL', () => {
    assert.strictEqual(
      deriveApplicationType({ sourceType: 'GREENHOUSE', organizationId: null, createdVia: 'INGESTED' }),
      'EXTERNAL'
    );
  });

  it('employer-direct jobs are INTERNAL', () => {
    assert.strictEqual(
      deriveApplicationType({ sourceType: 'DIRECT', organizationId: 'org-1', createdVia: 'EMPLOYER' }),
      'INTERNAL'
    );
  });

  it('staff-on-behalf jobs are INTERNAL even without sourceType DIRECT', () => {
    assert.strictEqual(
      deriveApplicationType({ sourceType: 'DIRECT', organizationId: 'org-1', createdVia: 'STAFF_ON_BEHALF' }),
      'INTERNAL'
    );
    assert.strictEqual(deriveApplicationType({ createdVia: 'STAFF_ON_BEHALF' }), 'INTERNAL');
  });

  it('externalApplyUrl never invents a fallback company URL', () => {
    assert.strictEqual(externalApplyUrl({ sourceType: 'GREENHOUSE' }), null);
    assert.strictEqual(
      externalApplyUrl({ sourceType: 'GREENHOUSE', applicationUrl: 'https://example.com/apply' }),
      'https://example.com/apply'
    );
    assert.strictEqual(
      externalApplyUrl({ sourceType: 'DIRECT', organizationId: 'org-1', applicationUrl: 'https://example.com/apply' }),
      null
    );
  });

  it('withApplicationType attaches type to payloads', () => {
    const job = withApplicationType({ id: '1', sourceType: 'LEVER', sourceUrl: 'https://example.com/job' } as any);
    assert.strictEqual(job.applicationType, 'EXTERNAL');
    assert.strictEqual(job.externalApplyUrl, 'https://example.com/job');
  });
});

describe('P1: candidate status transitions', () => {
  it('VIEWED can move to APPLIED (self-reported external apply)', () => {
    ApplicationStatusService.validateTransition(ApplicationStatus.VIEWED, ApplicationStatus.APPLIED);
  });

  it('APPLIED -> SHORTLISTED -> HR_SCREEN -> OFFER -> HIRED is valid', () => {
    ApplicationStatusService.validateTransition(ApplicationStatus.APPLIED, ApplicationStatus.SHORTLISTED);
    ApplicationStatusService.validateTransition(ApplicationStatus.SHORTLISTED, ApplicationStatus.HR_SCREEN);
    ApplicationStatusService.validateTransition(ApplicationStatus.HR_SCREEN, ApplicationStatus.OFFER);
    ApplicationStatusService.validateTransition(ApplicationStatus.OFFER, ApplicationStatus.HIRED);
  });

  it('HIRED is terminal', () => {
    assert.throws(() =>
      ApplicationStatusService.validateTransition(ApplicationStatus.HIRED, ApplicationStatus.APPLIED)
    );
  });
});

describe('P1: employer stage -> candidate status', () => {
  it('maps stages to candidate-visible statuses', () => {
    assert.strictEqual(EMPLOYER_STAGE_TO_CANDIDATE_STATUS[EmployerApplicationStage.NEW], 'APPLIED');
    assert.strictEqual(EMPLOYER_STAGE_TO_CANDIDATE_STATUS[EmployerApplicationStage.SCREENING], 'SHORTLISTED');
    assert.strictEqual(EMPLOYER_STAGE_TO_CANDIDATE_STATUS[EmployerApplicationStage.INTERVIEW], 'HR_SCREEN');
    assert.strictEqual(EMPLOYER_STAGE_TO_CANDIDATE_STATUS[EmployerApplicationStage.OFFER], 'OFFER');
    assert.strictEqual(EMPLOYER_STAGE_TO_CANDIDATE_STATUS[EmployerApplicationStage.HIRED], 'HIRED');
    assert.strictEqual(EMPLOYER_STAGE_TO_CANDIDATE_STATUS[EmployerApplicationStage.REJECTED], 'REJECTED');
    assert.strictEqual(EMPLOYER_STAGE_TO_CANDIDATE_STATUS[EmployerApplicationStage.ARCHIVED], null);
  });

  it('shortlisting an applied candidate moves them to SHORTLISTED', () => {
    assert.strictEqual(
      resolveEmployerStageTransition(ApplicationStatus.APPLIED, EmployerApplicationStage.SCREENING),
      'SHORTLISTED'
    );
  });

  it('archiving does not change candidate status', () => {
    assert.strictEqual(
      resolveEmployerStageTransition(ApplicationStatus.APPLIED, EmployerApplicationStage.ARCHIVED),
      null
    );
  });

  it('rejects backwards moves and moves after HIRED/REJECTED', () => {
    assert.throws(() =>
      resolveEmployerStageTransition(ApplicationStatus.OFFER, EmployerApplicationStage.SCREENING)
    );
    assert.throws(() =>
      resolveEmployerStageTransition(ApplicationStatus.HIRED, EmployerApplicationStage.REJECTED)
    );
    assert.throws(() =>
      resolveEmployerStageTransition(ApplicationStatus.REJECTED, EmployerApplicationStage.INTERVIEW)
    );
  });

  it('same-stage is a no-op (notes/rating only)', () => {
    assert.strictEqual(
      resolveEmployerStageTransition(ApplicationStatus.SHORTLISTED, EmployerApplicationStage.SCREENING),
      null
    );
  });
});

describe('P1: request schemas', () => {
  const jobId = '123e4567-e89b-12d3-a456-426614174000';

  it('track-external accepts the four actions and rejects others', () => {
    for (const action of ['VIEWED', 'CLICKED_LINK', 'CONFIRMED_APPLIED', 'APPLY_LATER', 'REQUEST_EMAIL']) {
      assert.strictEqual(TrackExternalSchema.parse({ jobId, action }).action, action);
    }
    assert.throws(() => TrackExternalSchema.parse({ jobId, action: 'SUBMITTED_FOR_ME' }));
  });

  it('apply-internal accepts resume + screening answers', () => {
    const parsed = ApplyInternalSchema.parse({
      jobId,
      customAnswers: { 'Notice period?': '30 days' }
    });
    assert.strictEqual(parsed.customAnswers?.['Notice period?'], '30 days');
  });

  it('staff-on-behalf requires an organisation and defaults to draft', () => {
    const parsed = createJobOnBehalfSchema.parse({
      organizationId: jobId,
      title: 'QA Engineer',
      description: 'A sufficiently long job description for validation.'
    });
    assert.strictEqual(parsed.publish, false);
    assert.throws(() =>
      createJobOnBehalfSchema.parse({ title: 'QA Engineer', description: 'A sufficiently long job description.' })
    );
  });
});

describe('P1: endpoint authorization (unauthenticated)', () => {
  const jobId = '123e4567-e89b-12d3-a456-426614174000';

  it('track-external requires auth', async () => {
    const res = await request(app).post('/api/v1/applications/track-external').send({ jobId, action: 'VIEWED' });
    assert.strictEqual(res.status, 401);
  });

  it('apply-internal requires auth', async () => {
    const res = await request(app).post('/api/v1/applications/apply-internal').send({ jobId });
    assert.strictEqual(res.status, 401);
  });

  it('notifications require auth', async () => {
    const res = await request(app).get('/api/v1/applications/notifications');
    assert.strictEqual(res.status, 401);
  });

  it('staff-on-behalf creation requires admin auth', async () => {
    const res = await request(app).post('/api/v1/admin/jobs/on-behalf').send({
      organizationId: jobId,
      title: 'QA Engineer',
      description: 'A sufficiently long job description for validation.'
    });
    assert.strictEqual(res.status, 401);
  });
});

// DB-backed flows (track-external upsert/no-downgrade, apply-internal
// duplicate 409 + employer visibility, stage sync + notification row,
// staff-on-behalf attribution/visibility) require Postgres and run in CI
// where Prisma is generated and migrations are applied.
