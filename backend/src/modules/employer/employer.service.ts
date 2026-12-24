import { EmployerRepository } from './employer.repository.js';
import {
  NotFoundError,
  ForbiddenError,
  ValidationError,
  BadRequestError
} from '../../utils/errors.js';
import {
  EmployerRole,
  EmployerJobStatus,
  EmployerApplicationStage,
  ApplicationStatus,
  OrgVerificationStatus
} from '@prisma/client';
import { env } from '../../config/env.js';
import { NotificationService } from '../../services/notification.service.js';

/** Employer pipeline stage -> candidate-visible application status. */
export const EMPLOYER_STAGE_TO_CANDIDATE_STATUS: Record<EmployerApplicationStage, ApplicationStatus | null> = {
  [EmployerApplicationStage.NEW]: ApplicationStatus.APPLIED,
  [EmployerApplicationStage.SCREENING]: ApplicationStatus.SHORTLISTED,
  [EmployerApplicationStage.INTERVIEW]: ApplicationStatus.HR_SCREEN,
  [EmployerApplicationStage.OFFER]: ApplicationStatus.OFFER,
  [EmployerApplicationStage.HIRED]: ApplicationStatus.HIRED,
  [EmployerApplicationStage.REJECTED]: ApplicationStatus.REJECTED,
  // Archiving is employer-side housekeeping; candidate status is unchanged.
  [EmployerApplicationStage.ARCHIVED]: null
};

const STATUS_RANK: Record<string, number> = {
  VIEWED: 1, SAVED: 2, READY_TO_APPLY: 3, APPLIED: 4, SHORTLISTED: 5,
  ASSESSMENT: 6, HR_SCREEN: 6, TECHNICAL: 6, FINAL_ROUND: 7, OFFER: 8, HIRED: 9
};

export function resolveEmployerStageTransition(
  current: ApplicationStatus,
  stage: EmployerApplicationStage
): ApplicationStatus | null {
  const target = EMPLOYER_STAGE_TO_CANDIDATE_STATUS[stage];
  if (!target || target === current) return null;
  if (current === ApplicationStatus.HIRED) {
    throw new BadRequestError('Application is already HIRED and cannot move to another stage');
  }
  if (target === ApplicationStatus.REJECTED) return target;
  if (current === ApplicationStatus.REJECTED || current === ApplicationStatus.WITHDRAWN) {
    throw new BadRequestError(`Application is ${current} and cannot be moved by the employer`);
  }
  if ((STATUS_RANK[target] ?? 0) < (STATUS_RANK[current] ?? 0)) {
    throw new BadRequestError(`Cannot move application backwards from ${current} to ${target}`);
  }
  return target;
}

const CANDIDATE_STATUS_LABEL: Record<string, string> = {
  APPLIED: 'Applied',
  SHORTLISTED: 'Shortlisted',
  HR_SCREEN: 'Called for interview',
  OFFER: 'Offer received',
  HIRED: 'Hired',
  REJECTED: 'Not selected'
};
import type {
  CreateOrganizationInput,
  CreateEmployerJobInput,
  UpdateEmployerJobInput
} from './employer.schemas.js';

export class EmployerService {
  constructor(private repo: EmployerRepository = new EmployerRepository()) {}

  /**
   * Resolve authenticated user's organization context
   */
  async requireEmployerContext(userId: string) {
    const member = await this.repo.findMemberByUserId(userId);
    if (!member) {
      throw new ForbiddenError('User is not associated with an employer organization');
    }
    return member;
  }

  /**
   * Onboard or create employer organization
   */
  async createOrganization(userId: string, input: CreateOrganizationInput) {
    const existingMember = await this.repo.findMemberByUserId(userId);
    if (existingMember) {
      throw new ValidationError('User is already a member of an employer organization');
    }

    const slug = input.name
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') + '-' + Math.floor(1000 + Math.random() * 9000);

    return this.repo.createOrganization(userId, {
      ...input,
      slug
    });
  }

  /**
   * Get organization profile and member info
   */
  async getMyOrganization(userId: string) {
    const member = await this.repo.findMemberByUserId(userId);
    if (!member) {
      return {
        organization: null,
        currentMember: null
      };
    }
    const org = await this.repo.findOrganizationById(member.organizationId);
    if (!org) {
      return {
        organization: null,
        currentMember: null
      };
    }
    return {
      organization: org,
      currentMember: member
    };
  }

  /**
   * Employer dashboard overview metrics
   */
  async getDashboardMetrics(userId: string) {
    const member = await this.requireEmployerContext(userId);
    return this.repo.getDashboardMetrics(member.organizationId);
  }

  /**
   * List jobs for organization
   */
  async listJobs(userId: string, page = 1, pageSize = 50) {
    const member = await this.requireEmployerContext(userId);
    return this.repo.listOrganizationJobs(member.organizationId, page, pageSize);
  }

  /**
   * Create employer job
   */
  async createJob(userId: string, input: CreateEmployerJobInput) {
    const member = await this.requireEmployerContext(userId);
    const org = await this.repo.findOrganizationById(member.organizationId);
    if (!org || !org.companyId) {
      throw new ValidationError('Organization must have an attached company profile to create jobs');
    }

    return this.repo.createEmployerJob(member.organizationId, org.companyId, input, userId);
  }

  /**
   * Get job details
   */
  async getJob(userId: string, jobId: string) {
    const member = await this.requireEmployerContext(userId);
    const job = await this.repo.findOrganizationJob(member.organizationId, jobId);
    if (!job) {
      throw new NotFoundError('Job not found in your organization');
    }
    return job;
  }

  /**
   * Update employer job
   */
  async updateJob(userId: string, jobId: string, input: UpdateEmployerJobInput) {
    const member = await this.requireEmployerContext(userId);
    const job = await this.repo.findOrganizationJob(member.organizationId, jobId);
    if (!job) {
      throw new NotFoundError('Job not found in your organization');
    }

    return this.repo.updateEmployerJob(member.organizationId, jobId, input);
  }

  /**
   * Change job status (PUBLISHED, PAUSED, CLOSED)
   */
  async updateJobStatus(userId: string, jobId: string, status: EmployerJobStatus) {
    const member = await this.requireEmployerContext(userId);
    // Publishing/pausing/closing is restricted to OWNER/ADMIN members.
    if (member.role !== EmployerRole.OWNER && member.role !== EmployerRole.ADMIN) {
      throw new ForbiddenError('Only organization owners and admins can publish, pause, or close jobs');
    }
    const job = await this.repo.findOrganizationJob(member.organizationId, jobId);
    if (!job) {
      throw new NotFoundError('Job not found in your organization');
    }
    if (status === EmployerJobStatus.PUBLISHED && env.REQUIRE_EMPLOYER_VERIFICATION) {
      const org = await this.repo.findOrganizationById(member.organizationId);
      if (!org || org.verificationStatus !== OrgVerificationStatus.VERIFIED) {
        throw new ForbiddenError('Your organization must be verified by Pilot Mama before publishing jobs');
      }
    }

    const updatedJob = await this.repo.updateJobLifecycleStatus(member.organizationId, jobId, status);

    if (status === EmployerJobStatus.PUBLISHED && updatedJob) {
      // 1. Trigger candidate job-alert evaluation and immediate outbox processing if enabled
      import('../../services/jobAlert.service.js')
        .then(async ({ JobAlertService }) => {
          await JobAlertService.evaluateAndEnqueue(updatedJob);
          if (process.env.ENABLE_JOB_ALERT_OUTBOX_PROCESSING === 'true') {
            await JobAlertService.processOutboxBatch(50);
          }
        })
        .catch(err => {
          console.error('[EmployerService] Non-blocking job alert evaluation error:', err);
        });

      // 2. Send employer job publication confirmation email (non-blocking)
      import('../../services/email/email.service.js')
        .then(async ({ EmailService }) => {
          const { prisma } = await import('../../database/prisma.js');
          const { env } = await import('../../config/env.js');
          const employerUser = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
          const org = await this.repo.findOrganizationById(member.organizationId);
          if (employerUser?.email) {
            const appBaseUrl = env.APP_BASE_URL || 'https://pilotmama.in';
            const salaryText = updatedJob.salaryMin || updatedJob.salaryMax
              ? `${updatedJob.salaryCurrency || 'INR'} ${updatedJob.salaryMin ?? ''}${updatedJob.salaryMax ? ` - ${updatedJob.salaryMax}` : ''}`
              : 'Not specified';
            await EmailService.getProvider().sendEmail({
              to: employerUser.email,
              subject: `Job Published – ${updatedJob.title}`,
              text: `Hello ${org?.name || 'Employer'},\n\nYour job "${updatedJob.title}" (${updatedJob.location || 'Flexible'}) has been published on PilotMama.\nSalary: ${salaryText}\n\nManage job: ${appBaseUrl}/employer`,
              html: `<div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:10px;">
                <h2 style="color:#4f46e5;margin-top:0;">PilotMama Employer Portal</h2>
                <p>Hello ${org?.name || 'Employer'},</p>
                <p>Your job <strong>${updatedJob.title}</strong> has been published.</p>
                <p><strong>Location:</strong> ${updatedJob.location || 'Flexible'}<br/><strong>Salary:</strong> ${salaryText}</p>
                <p><a href="${appBaseUrl}/employer" style="display:inline-block;background:#4f46e5;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;">Manage Published Job</a></p>
              </div>`
            });
          }
        })
        .catch(err => {
          console.error('[EmployerService] Non-blocking employer publication email error:', err);
        });
    }

    return updatedJob;
  }

  /**
   * Safely delete a draft job without applications
   */
  async deleteJob(userId: string, jobId: string) {
    const member = await this.requireEmployerContext(userId);
    const job = await this.repo.findOrganizationJob(member.organizationId, jobId);
    if (!job) {
      throw new NotFoundError('Job not found in your organization');
    }

    const { prisma } = await import('../../database/prisma.js');
    const [appCount, savedCount] = await Promise.all([
      prisma.application.count({ where: { jobId } }),
      prisma.savedJob.count({ where: { jobId } })
    ]);
    if (appCount > 0 || savedCount > 0) {
      throw new BadRequestError('Cannot delete a job with existing applications or saved-job references. Close or archive it instead.');
    }

    if (job.organizationJobStatus !== EmployerJobStatus.DRAFT) {
      throw new BadRequestError('Only draft jobs without applications can be permanently deleted. Close or pause active jobs instead.');
    }

    await prisma.job.delete({ where: { id: jobId } });
    return { deleted: true, jobId };
  }

  /**
   * List applicants for a specific organization job
   */
  async listJobApplications(userId: string, jobId: string, page = 1, pageSize = 50) {
    const member = await this.requireEmployerContext(userId);
    const job = await this.repo.findOrganizationJob(member.organizationId, jobId);
    if (!job) {
      throw new NotFoundError('Job not found in your organization');
    }

    return this.repo.listJobApplications(member.organizationId, jobId, page, pageSize);
  }

  /**
   * Get application detail for applicant
   */
  async getApplicationDetail(userId: string, applicationId: string) {
    const member = await this.requireEmployerContext(userId);
    const application = await this.repo.findApplicationDetail(member.organizationId, applicationId);
    if (!application) {
      throw new NotFoundError('Application not found or unauthorized');
    }
    return application;
  }

  /**
   * Advance candidate application stage
   */
  async updateApplicationStage(
    userId: string,
    applicationId: string,
    data: { stage: EmployerApplicationStage; rating?: number; notes?: string }
  ) {
    const member = await this.requireEmployerContext(userId);
    const application = await this.repo.findApplicationDetail(member.organizationId, applicationId);
    if (!application) {
      throw new NotFoundError('Application not found or unauthorized');
    }

    const candidateStatus = resolveEmployerStageTransition(application.status, data.stage);
    const result = await this.repo.recordApplicationReview(applicationId, userId, data, candidateStatus);

    if (result.statusChanged) {
      const label = CANDIDATE_STATUS_LABEL[result.newStatus] || result.newStatus;
      const jobTitle = (application as any).job?.title || 'the role';
      const companyName = (application as any).job?.company?.name || 'the employer';
      const candidateUserId = (application as any).candidateProfile?.userId;
      if (candidateUserId) {
        await NotificationService.notifyUser({
          userId: candidateUserId,
          type: 'APPLICATION_STATUS',
          title: `Application update: ${label}`,
          body: `Your application for ${jobTitle} at ${companyName} is now: ${label}.`,
          applicationId,
          jobId: (application as any).job?.id,
          email: (application as any).candidateProfile?.email
            ? {
                to: (application as any).candidateProfile.email,
                subject: `Pilot Mama: application update — ${label}`,
                html: `<p>Your application for <strong>${jobTitle}</strong> at <strong>${companyName}</strong> is now: <strong>${label}</strong>.</p><p>Track it in Pilot Mama.</p>`,
                text: `Your application for ${jobTitle} at ${companyName} is now: ${label}. Track it in Pilot Mama.`
              }
            : undefined
        }).catch(() => undefined); // notification failure must not fail the stage change
      }
    }

    return result;
  }

  /**
   * Add internal recruiter notes/rating
   */
  async addApplicationNote(
    userId: string,
    applicationId: string,
    data: { notes: string; rating?: number }
  ) {
    const member = await this.requireEmployerContext(userId);
    const application = await this.repo.findApplicationDetail(member.organizationId, applicationId);
    if (!application) {
      throw new NotFoundError('Application not found or unauthorized');
    }

    return this.repo.recordApplicationReview(applicationId, userId, {
      notes: data.notes,
      rating: data.rating
    }, null);
  }

  /**
   * Connect Careers URL and trigger universal discovery sync into the employer organization
   */
  async connectCareersUrl(userId: string, careersUrl: string) {
    const member = await this.requireEmployerContext(userId);
    const org = await this.repo.findOrganizationById(member.organizationId);
    if (!org) {
      throw new NotFoundError('Employer organization not found');
    }

    const { JobSourceDiscoveryService } = await import('../../services/jobSourceDiscovery.service.js');
    const { prisma } = await import('../../database/prisma.js');

    // 1. Run universal discovery and onboarding
    const onboardResult = await JobSourceDiscoveryService.discoverAndOnboard(careersUrl);
    if (!onboardResult.success) {
      throw new ValidationError(onboardResult.error || 'Failed to discover jobs from careers URL');
    }

    // 2. Update employer organization careers URL
    await this.repo.updateCareersUrl(member.organizationId, careersUrl);

    // 3. Ownership-safe scoping: connecting a careers URL must NOT claim
    // every ingested job of that company as this organisation's internal
    // postings. Discovered jobs stay external (Source 1) and candidate-
    // visible as before. We only link the organisation to the discovered
    // company when ownership is already established (org already linked to
    // that company, or the careers hostname matches the org domain).
    let companyLinked = false;
    let ownershipNote = 'Jobs imported as external listings; organisation ownership of this company is pending verification, so no jobs were claimed as internal postings.';
    try {
      const host = new URL(careersUrl).hostname.replace(/^www\./, '').toLowerCase();
      const orgDomain = (org.domain || '').replace(/^www\./, '').toLowerCase();
      const domainMatches = Boolean(orgDomain) && (host === orgDomain || host.endsWith(`.${orgDomain}`));
      if (onboardResult.companyId && (org.companyId === onboardResult.companyId || domainMatches)) {
        if (!org.companyId) {
          await prisma.employerOrganization.update({
            where: { id: member.organizationId },
            data: { companyId: onboardResult.companyId }
          });
        }
        companyLinked = true;
        ownershipNote = 'Company linked to your organisation based on domain match. Imported jobs remain external listings; post roles directly for internal applications.';
      }
    } catch {
      // URL already validated upstream; keep the safe default above.
    }

    return {
      organizationId: member.organizationId,
      careersUrl,
      companyLinked,
      claimedJobs: 0,
      ownershipNote,
      discovery: onboardResult.discovery,
      onboardResult
    };
  }


  /**
   * Search candidate talent pool (verified consent)
   */
  async searchCandidates(
    userId: string,
    params: { query?: string; skills?: string; location?: string; page: number; limit: number }
  ) {
    await this.requireEmployerContext(userId);
    return this.repo.searchCandidates(params);
  }

  /**
   * List team members
   */
  async listMembers(userId: string) {
    const member = await this.requireEmployerContext(userId);
    return this.repo.listMembers(member.organizationId);
  }

  /**
   * Invite / add team member
   */
  async addMember(userId: string, data: { email: string; role: EmployerRole; title?: string }) {
    const member = await this.requireEmployerContext(userId);
    if (member.role !== EmployerRole.OWNER && member.role !== EmployerRole.ADMIN) {
      throw new ForbiddenError('Only organization owners and admins can invite team members');
    }
    return this.repo.addMember(member.organizationId, data.email, data.role, data.title);
  }
}

