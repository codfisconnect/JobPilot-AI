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
  EmployerApplicationStage
} from '@prisma/client';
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
  async listJobs(userId: string) {
    const member = await this.requireEmployerContext(userId);
    return this.repo.listOrganizationJobs(member.organizationId);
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

    return this.repo.createEmployerJob(member.organizationId, org.companyId, input);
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
    const job = await this.repo.findOrganizationJob(member.organizationId, jobId);
    if (!job) {
      throw new NotFoundError('Job not found in your organization');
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
  async listJobApplications(userId: string, jobId: string) {
    const member = await this.requireEmployerContext(userId);
    const job = await this.repo.findOrganizationJob(member.organizationId, jobId);
    if (!job) {
      throw new NotFoundError('Job not found in your organization');
    }

    return this.repo.listJobApplications(member.organizationId, jobId);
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

    return this.repo.recordApplicationReview(applicationId, userId, data);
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
    });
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

    // 3. Link discovered jobs to this EmployerOrganization
    if (org.companyId || onboardResult.companyId) {
      const companyId = org.companyId || onboardResult.companyId;
      await prisma.job.updateMany({
        where: { companyId },
        data: {
          organizationId: member.organizationId,
          organizationJobStatus: 'PUBLISHED'
        }
      });
    }

    return {
      organizationId: member.organizationId,
      careersUrl,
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

