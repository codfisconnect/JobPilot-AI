import { test, describe, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { prisma } from '../database/prisma.js';
import { ApplicationStatus } from '@prisma/client';
import { ApplicationOrchestratorService } from '../modules/applications/applicationOrchestrator.service.js';
import { ApplicationProviderRegistry } from '../modules/applications/providers/applicationProvider.registry.js';
import { resolveApplicationTarget } from '../utils/targetUrlResolver.js';
import { ProductionMatchingService } from '../services/matching.service.js';
import { JobRecommendationService } from '../services/jobRecommendation.service.js';
import { JobAvailabilityService, JobAvailabilityResult } from '../services/jobAvailability.service.js';

describe('One-Click Application Orchestrator Deterministic Test Suite', () => {
  const ts = Date.now();
  let candidateUserA: any;
  let candidateUserB: any;
  let testCompany: any;
  let ripplehireJob: any;
  let workdayJob: any;
  let standardJob: any;
  let resumeVersionA: any;
  let originalVerifyJobAvailability: typeof JobAvailabilityService.verifyJobAvailability;

  beforeEach(() => {
    // Preserve original method before each test
    originalVerifyJobAvailability = JobAvailabilityService.verifyJobAvailability;
  });

  afterEach(() => {
    // Restore original method after each test to prevent test leakage
    if (originalVerifyJobAvailability) {
      JobAvailabilityService.verifyJobAvailability = originalVerifyJobAvailability;
    }
  });

  before(async () => {
    // 1. Create Test Company
    testCompany = await prisma.company.create({
      data: {
        name: `Acme Corp ${ts}`
      }
    });

    // 2. Create Candidate A with complete profile
    candidateUserA = await prisma.user.create({
      data: {
        email: `cand.orch.a.${ts}@pilotmama.test`,
        passwordHash: 'dummy_hash',
        role: 'CANDIDATE',
        candidateProfile: {
          create: {
            fullName: 'Jane Doe',
            headline: 'Senior Full Stack Engineer',
            location: 'Bangalore, India',
            phone: '+919876543210',
            linkedinUrl: 'https://linkedin.com/in/janedoe-test',
            portfolioUrl: 'https://github.com/janedoe-test',
            summary: 'Experienced Full Stack Engineer with Node.js, React, TypeScript, and SQL.'
          }
        }
      },
      include: {
        candidateProfile: true
      }
    });

    // 3. Create Candidate B (for ownership isolation tests)
    candidateUserB = await prisma.user.create({
      data: {
        email: `cand.orch.b.${ts}@pilotmama.test`,
        passwordHash: 'dummy_hash',
        role: 'CANDIDATE',
        candidateProfile: {
          create: {
            fullName: 'Bob Smith',
            headline: 'Frontend Engineer',
            location: 'Mumbai, India',
            phone: '+919123456789'
          }
        }
      },
      include: {
        candidateProfile: true
      }
    });

    // 4. Create Master Resume for Candidate A
    resumeVersionA = await prisma.resume.create({
      data: {
        candidateProfileId: candidateUserA.candidateProfile.id,
        title: 'Master Resume - Software Engineering',
        isMaster: true,
        originalFileName: 'resume.pdf',
        mimeType: 'application/pdf',
        fileSize: 1024,
        storageProvider: 'LOCAL_DISK',
        storageKey: `test_key_${ts}`,
        status: 'PARSED',
        rawText: 'Jane Doe. Senior Full Stack Engineer. Skills: Node.js, React, TypeScript, PostgreSQL. 5 years experience.'
      }
    });

    // 5. Create Canonical Jobs
    // 5a. Bahwan RippleHire Job with exact #detail/job/<externalJobId>
    ripplehireJob = await prisma.job.create({
      data: {
        companyId: testCompany.id,
        title: 'Bahwan RippleHire Lead Engineer',
        description: 'Lead developer role at Bahwan CyberTek using RippleHire platform.',
        sourceType: 'RIPPLEHIRE',
        sourceName: 'Bahwan Careers',
        contentHash: `hash_rh_${ts}`,
        sourceUrl: 'https://bahwancybertek.ripplehire.com/candidate/?token=ABC123XYZ#detail/job/98765',
        applicationUrl: 'https://bahwancybertek.ripplehire.com/candidate/?token=ABC123XYZ#detail/job/98765',
        externalJobId: '98765',
        remoteType: 'HYBRID',
        employmentType: 'FULL_TIME',
        location: 'Chennai, India',
        status: 'ACTIVE'
      }
    });

    // 5b. Synechron Workday Job with exact requisition target
    workdayJob = await prisma.job.create({
      data: {
        companyId: testCompany.id,
        title: 'Synechron Workday Specialist',
        description: 'Specialist engineer role at Synechron Workday careers.',
        sourceType: 'WORKDAY',
        sourceName: 'Synechron Workday',
        contentHash: `hash_wd_${ts}`,
        sourceUrl: 'https://synechron.wd1.myworkdayjobs.com/en-US/Careers/job/Bangalore/Senior-Developer_JR-100234',
        applicationUrl: 'https://synechron.wd1.myworkdayjobs.com/en-US/Careers/job/Bangalore/Senior-Developer_JR-100234/apply',
        externalJobId: 'JR-100234',
        remoteType: 'ON_SITE',
        employmentType: 'FULL_TIME',
        location: 'Bangalore, India',
        status: 'ACTIVE'
      }
    });

    // 5c. Standard Greenhouse Job
    standardJob = await prisma.job.create({
      data: {
        companyId: testCompany.id,
        title: 'Full Stack Engineer',
        description: 'Standard Greenhouse job requiring Node.js and React.',
        sourceType: 'GREENHOUSE',
        sourceName: 'Greenhouse Board',
        contentHash: `hash_gh_${ts}`,
        sourceUrl: 'https://boards.greenhouse.io/acmetech/jobs/54321',
        applicationUrl: 'https://boards.greenhouse.io/acmetech/jobs/54321#app',
        externalJobId: '54321',
        remoteType: 'REMOTE',
        employmentType: 'FULL_TIME',
        location: 'Remote',
        status: 'ACTIVE'
      }
    });
  });

  after(async () => {
    // Cleanup created test records
    await prisma.application.deleteMany({
      where: { candidateProfileId: { in: [candidateUserA.candidateProfile.id, candidateUserB.candidateProfile.id] } }
    });
    await prisma.resume.deleteMany({
      where: { candidateProfileId: { in: [candidateUserA.candidateProfile.id, candidateUserB.candidateProfile.id] } }
    });
    await prisma.job.deleteMany({
      where: { id: { in: [ripplehireJob.id, workdayJob.id, standardJob.id] } }
    });
    await prisma.company.deleteMany({
      where: { id: testCompany.id }
    });
    await prisma.user.deleteMany({
      where: { id: { in: [candidateUserA.id, candidateUserB.id] } }
    });
  });

  // TEST 1: Exact target resolver preserves Bahwan CyberTek RippleHire exact target
  test('1. Exact target resolver preserves Bahwan RippleHire #detail/job/<externalJobId>', () => {
    const resolved = resolveApplicationTarget({
      applicationUrl: ripplehireJob.applicationUrl,
      sourceUrl: ripplehireJob.sourceUrl
    });
    assert.ok(resolved.url?.includes('#detail/job/98765'), `Expected #detail/job/98765 in resolved URL: ${resolved.url}`);
    assert.ok(!resolved.url?.includes('#list'), 'Should never fall back to generic #list for RippleHire');
  });

  // TEST 2: Exact target resolver preserves Synechron Workday requisition target
  test('2. Exact target resolver preserves Synechron Workday requisition target', () => {
    const resolved = resolveApplicationTarget({
      applicationUrl: workdayJob.applicationUrl,
      sourceUrl: workdayJob.sourceUrl
    });
    assert.ok(resolved.url?.includes('JR-100234'), `Expected requisition ID JR-100234 in resolved URL: ${resolved.url}`);
    assert.ok(!resolved.url?.includes('/login'), 'Should not redirect to bare login');
  });

  // TEST 3: Registry selects appropriate provider
  test('3. ApplicationProviderRegistry correctly resolves ATS providers', () => {
    const ripplehireRes = ApplicationProviderRegistry.resolveProvider(ripplehireJob.applicationUrl, ripplehireJob);
    assert.equal(ripplehireRes.provider.providerName, 'RIPPLEHIRE');

    const workdayRes = ApplicationProviderRegistry.resolveProvider(workdayJob.applicationUrl, workdayJob);
    assert.equal(workdayRes.provider.providerName, 'WORKDAY');

    const greenhouseRes = ApplicationProviderRegistry.resolveProvider(standardJob.applicationUrl, standardJob);
    assert.equal(greenhouseRes.provider.providerName, 'GREENHOUSE');
  });

  // TEST 4: Apply starts orchestrator, canonical job fetched, default resume is Master Resume
  test('4. Apply starts orchestrator using Master Resume by default without requiring wizard', async () => {
    // Deterministic Mock: Ensure standardJob returns OPEN availability
    JobAvailabilityService.verifyJobAvailability = async (jobId: string, _checkLive = false): Promise<JobAvailabilityResult> => {
      return {
        status: 'OPEN',
        confidence: 95,
        evidence: 'Deterministic test verification: job is OPEN and active',
        checkedAt: new Date().toISOString()
      };
    };

    const attempt = await ApplicationOrchestratorService.startAttempt(
      candidateUserA.id,
      {
        jobId: standardJob.id,
        resumeChoice: 'master'
      }
    );

    assert.ok(attempt.attemptId, 'Attempt ID must be generated');
    assert.equal(attempt.resumeChoice, 'master');
    assert.equal(attempt.selectedResumeId, resumeVersionA.id, 'Must resolve preferred Master Resume');
    // AUTO_APPLY_ENABLED is off by default: honest external handoff, never a
    // fabricated submission/confirmation.
    assert.equal(attempt.state, 'REDIRECTED_TO_EMPLOYER', 'Must hand off to employer portal, not claim submission');
    assert.ok(attempt.submissionResult, 'Must contain handoff details');
    assert.equal(attempt.submissionResult?.confirmationNumber, '', 'Must not invent a confirmation number');
    assert.ok(attempt.submissionResult?.employerUrl, 'Must provide the external employer URL');
    const persisted = await prisma.application.findFirst({
      where: { candidateProfileId: candidateUserA.candidateProfile.id, jobId: standardJob.id }
    });
    assert.equal(persisted?.status, 'READY_TO_APPLY', 'Persisted status must not be APPLIED');
    assert.equal(attempt.submissionResult?.role, standardJob.title);
  });

  // TEST 5: Orchestrator is retry-safe (idempotency prevents duplicate application)
  test('5. Retrying application does not duplicate application record', async () => {
    // Deterministic Mock: Return OPEN so duplicate-application protection is tested without closed-job blocking
    JobAvailabilityService.verifyJobAvailability = async (jobId: string, _checkLive = false): Promise<JobAvailabilityResult> => {
      return {
        status: 'OPEN',
        confidence: 95,
        evidence: 'Deterministic test verification: job is OPEN and active',
        checkedAt: new Date().toISOString()
      };
    };

    // Retrying the handoff must not duplicate the application record.
    const retry = await ApplicationOrchestratorService.startAttempt(
      candidateUserA.id,
      { jobId: standardJob.id, resumeChoice: 'master' }
    );
    assert.equal(retry.state, 'REDIRECTED_TO_EMPLOYER');
    const records = await prisma.application.findMany({
      where: { candidateProfileId: candidateUserA.candidateProfile.id, jobId: standardJob.id }
    });
    assert.equal(records.length, 1, 'Retry must not duplicate application record');
    assert.equal(records[0].status, 'READY_TO_APPLY');
  });

  // TEST 6: Candidate can select Tailored Resume optionally without forcing tailoring
  test('6. Candidate can select Tailored Resume optionally', async () => {
    // Deterministic Mock: Return OPEN for ripplehireJob
    JobAvailabilityService.verifyJobAvailability = async (jobId: string, _checkLive = false): Promise<JobAvailabilityResult> => {
      return {
        status: 'OPEN',
        confidence: 95,
        evidence: 'Deterministic test verification: job is OPEN and active',
        checkedAt: new Date().toISOString()
      };
    };

    const attempt = await ApplicationOrchestratorService.startAttempt(
      candidateUserA.id,
      {
        jobId: ripplehireJob.id,
        resumeChoice: 'tailored'
      }
    );

    assert.equal(attempt.resumeChoice, 'tailored');
    assert.equal(attempt.state, 'REDIRECTED_TO_EMPLOYER');
    assert.equal(attempt.submissionResult?.confirmationNumber, '');
    assert.equal(attempt.submissionResult?.provider, 'EXTERNAL_REDIRECT');
  });

  // TEST 7: Mandatory missing information triggers WAITING_FOR_CANDIDATE without asking for known fields
  test('7. With auto-apply off, missing fields do not block honest external handoff', async () => {
    // Deterministic Mock: Return OPEN for workdayJob
    JobAvailabilityService.verifyJobAvailability = async (jobId: string, _checkLive = false): Promise<JobAvailabilityResult> => {
      return {
        status: 'OPEN',
        confidence: 95,
        evidence: 'Deterministic test verification: job is OPEN and active',
        checkedAt: new Date().toISOString()
      };
    };
    // Create Candidate C with missing phone number
    const candC = await prisma.user.create({
      data: {
        email: `cand.orch.c.${ts}@pilotmama.test`,
        passwordHash: 'dummy_hash',
        role: 'CANDIDATE',
        candidateProfile: {
          create: {
            fullName: 'Charlie Davis',
            headline: 'DevOps Engineer',
            location: 'Pune, India',
            phone: '' // deliberately empty phone
          }
        }
      },
      include: { candidateProfile: true }
    });

    const resC = await prisma.resume.create({
      data: {
        candidateProfileId: candC.candidateProfile!.id,
        title: 'Charlie Master Resume',
        isMaster: true,
        originalFileName: 'charlie.pdf',
        mimeType: 'application/pdf',
        fileSize: 1024,
        storageProvider: 'LOCAL_DISK',
        storageKey: `test_charlie_${ts}`,
        status: 'PARSED',
        rawText: 'Charlie Davis. DevOps Engineer.'
      }
    });

    const attempt = await ApplicationOrchestratorService.startAttempt(
      candC.id,
      {
        jobId: workdayJob.id,
        resumeChoice: 'master'
      }
    );

    // No provider form is filled while auto-apply is off, so a missing phone
    // must not pause or fabricate anything: straight to employer handoff.
    assert.equal(attempt.state, 'REDIRECTED_TO_EMPLOYER');
    assert.equal(attempt.submissionResult?.confirmationNumber, '');
    assert.ok(attempt.submissionResult?.employerUrl);
    const persistedC = await prisma.application.findFirst({
      where: { candidateProfileId: candC.candidateProfile!.id, jobId: workdayJob.id }
    });
    assert.equal(persistedC?.status, 'READY_TO_APPLY');

    // TEST 9: Candidate B cannot inspect Candidate C orchestration attempt (IDOR protection)
    assert.throws(
      () => {
        ApplicationOrchestratorService.getAttemptStatus(candidateUserB.id, attempt.attemptId);
      },
      (err: any) => {
        assert.ok(err.message.includes('not found') || err.message.includes('denied') || err.statusCode === 400 || err.statusCode === 404);
        return true;
      }
    );

    // Cleanup Cand C
    await prisma.application.deleteMany({ where: { candidateProfileId: candC.candidateProfile!.id } });
    await prisma.resume.deleteMany({ where: { candidateProfileId: candC.candidateProfile!.id } });
    await prisma.user.delete({ where: { id: candC.id } });
  });

  // TEST 10: Existing Match, ATS, and Recommendation calculations remain intact internally
  test('10. Existing Match and ATS calculations remain operational internally', async () => {
    const match = await ProductionMatchingService.analyzeFit(
      candidateUserA.id,
      standardJob.id
    );
    assert.ok(typeof match.overallScore === 'number');
    assert.ok(match.overallScore >= 0 && match.overallScore <= 100);

    const recs = await JobRecommendationService.getRecommendations(
      candidateUserA.id
    );
    assert.ok(recs);
  });

  // TEST 11: CLOSED jobs are strictly blocked before application creation
  test('11. CLOSED jobs are blocked before application creation with exact error message', async () => {
    JobAvailabilityService.verifyJobAvailability = async (jobId: string, _checkLive = false): Promise<JobAvailabilityResult> => {
      return {
        status: 'CLOSED',
        confidence: 95,
        evidence: 'Employer requisition has closed on external portal',
        checkedAt: new Date().toISOString()
      };
    };

    await assert.rejects(
      async () => {
        await ApplicationOrchestratorService.startAttempt(
          candidateUserB.id,
          {
            jobId: standardJob.id,
            resumeChoice: 'master'
          }
        );
      },
      (err: any) => {
        assert.ok(
          err.message.includes('This job is no longer accepting applications. The employer has closed this opportunity.'),
          `Expected exact closed job message, got: ${err.message}`
        );
        return true;
      }
    );
  });

  // TEST 12: Inconclusive UNKNOWN availability does NOT block application creation
  test('12. Inconclusive UNKNOWN availability does not incorrectly block application creation', async () => {
    JobAvailabilityService.verifyJobAvailability = async (jobId: string, _checkLive = false): Promise<JobAvailabilityResult> => {
      return {
        status: 'UNKNOWN',
        confidence: 40,
        evidence: 'Network timeout during live check; inconclusive status',
        checkedAt: new Date().toISOString()
      };
    };

    // Create a resume for candidateUserB so they can submit standardJob
    const resB = await prisma.resume.create({
      data: {
        candidateProfileId: candidateUserB.candidateProfile.id,
        title: 'Master Resume B',
        isMaster: true,
        originalFileName: 'resumeB.pdf',
        mimeType: 'application/pdf',
        fileSize: 1024,
        storageProvider: 'LOCAL_DISK',
        storageKey: `test_b_${ts}`,
        status: 'PARSED',
        rawText: 'Bob Smith. Frontend Engineer.'
      }
    });

    const attempt = await ApplicationOrchestratorService.startAttempt(
      candidateUserB.id,
      {
        jobId: standardJob.id,
        resumeChoice: 'master'
      }
    );

    assert.ok(attempt.attemptId, 'Attempt must proceed when status is UNKNOWN');
    // AUTO_APPLY_ENABLED is off by default: UNKNOWN must not block creation,
    // and the honest outcome is an employer-portal handoff, never a claimed
    // submission (same contract as the OPEN-availability tests above).
    assert.equal(attempt.state, 'REDIRECTED_TO_EMPLOYER', 'Proceeds normally through orchestration pipeline');

    // Cleanup
    await prisma.application.deleteMany({ where: { candidateProfileId: candidateUserB.candidateProfile.id } });
    await prisma.resume.deleteMany({ where: { id: resB.id } });
  });

  // TEST 13: Unsupported provider fallback preserves existing application status, resumeVersionId, appliedAt, and history
  test('13. Unsupported provider fallback preserves existing application status, resumeVersionId, appliedAt, and history', async () => {
    let unsupportedJob: any;
    let existingApp: any;
    let seededResumeVersion: any;
    const originalDate = new Date('2026-11-01T10:00:00Z');
    const origVerifyJobAvailability = JobAvailabilityService.verifyJobAvailability;

    try {
      // Create job with an unsupported provider application URL (e.g. mailto: or proprietary schema)
      unsupportedJob = await prisma.job.create({
        data: {
          companyId: testCompany.id,
          title: 'Senior Specialist on Custom Portal',
          description: 'Requires application through custom proprietary portal',
          location: 'Remote',
          employmentType: 'FULL_TIME',
          status: 'ACTIVE',
          sourceType: 'EXTERNAL',
          sourceName: 'Custom Portal',
          contentHash: `hash_custom_${Date.now()}`,
          applicationUrl: 'mailto:careers@custom-portal-company.com?subject=JobApplication',
          sourceUrl: 'https://custom-portal-company.com/careers'
        }
      });

      seededResumeVersion = await prisma.resumeVersion.create({
        data: {
          jobId: unsupportedJob.id,
          resumeId: resumeVersionA.id,
          versionName: 'Custom_Portal_v1',
          structuredContent: { summary: 'Test' }
        }
      });

      // Create an existing application in an advanced status (e.g. TECHNICAL interview) with existing appliedAt and resume
      existingApp = await prisma.application.create({
        data: {
          candidateProfileId: candidateUserA.candidateProfile.id,
          jobId: unsupportedJob.id,
          resumeVersionId: seededResumeVersion.id,
          status: ApplicationStatus.TECHNICAL,
          appliedAt: originalDate,
          externalUrl: 'mailto:careers@custom-portal-company.com?subject=JobApplication'
        }
      });

      // Also record status history
      await prisma.applicationStatusHistory.create({
        data: {
          applicationId: existingApp.id,
          previousStatus: ApplicationStatus.HR_SCREEN,
          newStatus: ApplicationStatus.TECHNICAL,
          reason: 'Candidate cleared HR round'
        }
      });

      // Mock open availability
      JobAvailabilityService.verifyJobAvailability = async (): Promise<JobAvailabilityResult> => ({
        status: 'OPEN',
        confidence: 100,
        evidence: 'Job is open',
        checkedAt: new Date().toISOString()
      });

      // Candidate starts orchestration on this unsupported job
      const attempt = await ApplicationOrchestratorService.startAttempt(
        candidateUserA.id,
        {
          jobId: unsupportedJob.id,
          resumeChoice: 'master'
        }
      );

      // State transitions cleanly to REDIRECTED_TO_EMPLOYER
      assert.equal(attempt.state, 'REDIRECTED_TO_EMPLOYER');
      assert.ok(attempt.submissionResult?.employerUrl.includes('mailto:careers@custom-portal-company.com'));

      // Verify existing database record status, appliedAt, and resumeVersionId
      const reloadedApp = await prisma.application.findUnique({
        where: { id: existingApp.id },
        include: { statusHistory: true }
      });

      assert.equal(reloadedApp?.status, ApplicationStatus.TECHNICAL, 'Status must remain TECHNICAL, not overwritten to READY_TO_APPLY');
      assert.equal(reloadedApp?.resumeVersionId, seededResumeVersion.id, 'Existing resumeVersionId must remain unchanged');
      assert.equal(reloadedApp?.appliedAt?.toISOString(), originalDate.toISOString(), 'appliedAt timestamp must remain preserved');
      assert.equal(reloadedApp?.statusHistory.length, 1, 'Status history must be preserved');
      assert.equal(reloadedApp?.statusHistory[0].newStatus, ApplicationStatus.TECHNICAL);
    } finally {
      JobAvailabilityService.verifyJobAvailability = origVerifyJobAvailability;
      // Guaranteed cleanup inside finally
      if (existingApp?.id) {
        await prisma.applicationStatusHistory.deleteMany({ where: { applicationId: existingApp.id } });
        await prisma.application.deleteMany({ where: { id: existingApp.id } });
      }
      if (seededResumeVersion?.id) {
        await prisma.resumeVersion.deleteMany({ where: { id: seededResumeVersion.id } });
      }
      if (unsupportedJob?.id) {
        await prisma.job.deleteMany({ where: { id: unsupportedJob.id } });
      }
    }
  });

  // TEST 14: Concurrent application creation handles Prisma P2002 race condition safely
  test('14. Unsupported provider fallback safely handles concurrent P2002 unique constraint race', async () => {
    let raceJob: any;
    let raceApp: any;
    const origVerifyJobAvailability = JobAvailabilityService.verifyJobAvailability;

    try {
      raceJob = await prisma.job.create({
        data: {
          companyId: testCompany.id,
          title: 'Concurrent Race Portal Engineer',
          description: 'Requires application through custom portal with high concurrency',
          location: 'Remote',
          employmentType: 'FULL_TIME',
          status: 'ACTIVE',
          sourceType: 'EXTERNAL',
          sourceName: 'Race Portal',
          contentHash: `hash_race_${Date.now()}`,
          applicationUrl: 'mailto:concurrency@raceportal.test?subject=Apply',
          sourceUrl: 'https://raceportal.test/careers'
        }
      });

      // Mock open availability
      JobAvailabilityService.verifyJobAvailability = async (): Promise<JobAvailabilityResult> => ({
        status: 'OPEN',
        confidence: 100,
        evidence: 'Job is open',
        checkedAt: new Date().toISOString()
      });

      // Hook prisma.application.create on the first attempt to simulate a concurrent insert colliding with P2002
      const originalCreate = prisma.application.create;
      let intercepted = false;

      (prisma.application as any).create = async (args: any) => {
        if (!intercepted && args.data?.jobId === raceJob.id) {
          intercepted = true;
          // Concurrently insert the record in the background before create finishes
          raceApp = await originalCreate.call(prisma.application, {
            data: {
              candidateProfileId: candidateUserA.candidateProfile.id,
              jobId: raceJob.id,
              status: ApplicationStatus.OFFER,
              appliedAt: new Date('2026-11-05T08:00:00Z'),
              externalUrl: 'mailto:concurrency@raceportal.test?subject=Apply'
            }
          });

          // Throw simulated Prisma P2002 Unique Constraint violation error
          const p2002Error: any = new Error('Unique constraint failed on the fields: (`candidateProfileId`,`jobId`)');
          p2002Error.code = 'P2002';
          p2002Error.meta = { target: ['candidateProfileId', 'jobId'] };
          throw p2002Error;
        }
        return originalCreate.call(prisma.application, args);
      };

      try {
        const attempt = await ApplicationOrchestratorService.startAttempt(
          candidateUserA.id,
          {
            jobId: raceJob.id,
            resumeChoice: 'master'
          }
        );

        assert.equal(attempt.state, 'REDIRECTED_TO_EMPLOYER');

        // Confirm that the application created by the concurrent request was recovered and its OFFER status preserved
        const reloaded = await prisma.application.findUnique({
          where: { id: raceApp.id }
        });

        assert.ok(reloaded, 'Application must exist and be recovered');
        assert.equal(reloaded?.status, ApplicationStatus.OFFER, 'Existing OFFER status must be preserved despite P2002 race recovery');
        assert.equal(reloaded?.appliedAt?.toISOString(), new Date('2026-11-05T08:00:00Z').toISOString(), 'appliedAt must be preserved');
      } finally {
        prisma.application.create = originalCreate;
      }
    } finally {
      JobAvailabilityService.verifyJobAvailability = origVerifyJobAvailability;
      if (raceApp?.id) {
        await prisma.applicationStatusHistory.deleteMany({ where: { applicationId: raceApp.id } });
        await prisma.application.deleteMany({ where: { id: raceApp.id } });
      }
      if (raceJob?.id) {
        await prisma.job.deleteMany({ where: { id: raceJob.id } });
      }
    }
  });
});
