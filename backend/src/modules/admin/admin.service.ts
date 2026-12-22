import { adminRepository } from './admin.repository.js';
import { checkDatabaseConnection } from '../../database/prisma.js';
import { env } from '../../config/env.js';
import { NotFoundError, ForbiddenError } from '../../utils/errors.js';
import { EmployerJobStatus, JobStatus } from '@prisma/client';
import crypto from 'crypto';
import type { CreateJobOnBehalfInput, UpdateJobOnBehalfInput } from './admin.schemas.js';

export class AdminService {
  async getDashboardMetrics() {
    return adminRepository.getDashboardMetrics();
  }

  async getCandidates(params: { page: number; pageSize: number; search?: string }) {
    return adminRepository.getCandidates(params);
  }

  async getCandidateById(id: string) {
    const candidate = await adminRepository.getCandidateById(id);
    if (!candidate) {
      throw new NotFoundError(`Candidate with ID '${id}' not found`);
    }
    return candidate;
  }

  async getResumes(params: { page: number; pageSize: number; search?: string; status?: string }) {
    return adminRepository.getResumes(params);
  }

  async getJobs(params: { page: number; pageSize: number; search?: string; status?: string; source?: string; company?: string }) {
    return adminRepository.getJobs(params);
  }

  async getJobById(id: string) {
    const job = await adminRepository.getJobById(id);
    if (!job) {
      throw new NotFoundError(`Job with ID '${id}' not found`);
    }
    return job;
  }

  async getApplications(params: { page: number; pageSize: number; search?: string; status?: string }) {
    return adminRepository.getApplications(params);
  }

  async getEmployers(params: { page: number; pageSize: number; search?: string }) {
    return adminRepository.getEmployers(params);
  }

  async verifyEmployer(id: string, status: string) {
    const { prisma } = await import('../../database/prisma.js');
    return prisma.employerOrganization.update({
      where: { id },
      data: { verificationStatus: status as any }
    });
  }

  /**
   * Source 3: staff (ADMIN only — enforced by adminRouter requireRole)
   * creates a job on behalf of an employer organisation. The job is an
   * internal Pilot Mama job attributed to the organisation (candidate sees
   * employer branding), with createdById/createdVia audit attribution.
   * Draft vs published follows the same visibility rules as employer jobs.
   */
  async createJobOnBehalf(adminUserId: string, input: CreateJobOnBehalfInput) {
    const { prisma } = await import('../../database/prisma.js');
    const org = await prisma.employerOrganization.findUnique({ where: { id: input.organizationId } });
    if (!org) throw new NotFoundError(`Employer organization '${input.organizationId}' not found`);

    let companyId = org.companyId;
    if (!companyId) {
      const company = await prisma.company.create({
        data: {
          name: org.name,
          officialDomain: org.domain || null,
          careersUrl: org.website || null,
          industry: org.industry || null,
          description: org.description || null,
          logoUrl: org.logoUrl || null,
          sourceType: 'DIRECT'
        }
      });
      companyId = company.id;
      await prisma.employerOrganization.update({ where: { id: org.id }, data: { companyId } });
    }

    const contentHash = crypto
      .createHash('sha256')
      .update(`staff-${org.id}-${input.title}-${Date.now()}`)
      .digest('hex');

    return prisma.job.create({
      data: {
        companyId,
        organizationId: org.id,
        organizationJobStatus: input.publish ? EmployerJobStatus.PUBLISHED : EmployerJobStatus.DRAFT,
        status: input.publish ? JobStatus.ACTIVE : JobStatus.CLOSED,
        postedAt: input.publish ? new Date() : null,
        sourceType: 'DIRECT',
        sourceName: `Pilot Mama (on behalf of ${org.name})`,
        sourceUrl: '',
        title: input.title,
        description: input.description,
        requirements: input.requirements || [],
        responsibilities: input.responsibilities || [],
        preferredQualifications: input.preferredQualifications || [],
        location: input.location || null,
        country: input.country || null,
        city: input.city || null,
        remoteType: input.remoteType,
        employmentType: input.employmentType,
        salaryMin: input.salaryMin || null,
        salaryMax: input.salaryMax || null,
        salaryCurrency: input.salaryCurrency || 'USD',
        experienceMin: input.experienceMin || null,
        experienceMax: input.experienceMax || null,
        screeningQuestions: input.screeningQuestions || [],
        createdById: adminUserId,
        createdVia: 'STAFF_ON_BEHALF',
        contentHash
      },
      include: { company: true, organization: true }
    });
  }

  private async requireStaffJob(jobId: string) {
    const { prisma } = await import('../../database/prisma.js');
    const job = await prisma.job.findUnique({ where: { id: jobId } });
    if (!job) throw new NotFoundError(`Job '${jobId}' not found`);
    if (job.createdVia !== 'STAFF_ON_BEHALF') {
      throw new ForbiddenError('Only staff-created (on-behalf) jobs can be edited through this endpoint');
    }
    return job;
  }

  async updateJobOnBehalf(adminUserId: string, jobId: string, input: UpdateJobOnBehalfInput) {
    const { prisma } = await import('../../database/prisma.js');
    await this.requireStaffJob(jobId);
    return prisma.job.update({
      where: { id: jobId },
      data: {
        title: input.title,
        description: input.description,
        requirements: input.requirements,
        responsibilities: input.responsibilities,
        preferredQualifications: input.preferredQualifications,
        location: input.location,
        country: input.country,
        city: input.city,
        remoteType: input.remoteType,
        employmentType: input.employmentType,
        salaryMin: input.salaryMin,
        salaryMax: input.salaryMax,
        salaryCurrency: input.salaryCurrency,
        experienceMin: input.experienceMin,
        experienceMax: input.experienceMax,
        ...(input.screeningQuestions !== undefined ? { screeningQuestions: input.screeningQuestions } : {})
      },
      include: { company: true, organization: true }
    });
  }

  async setJobLifecycleOnBehalf(adminUserId: string, jobId: string, status: EmployerJobStatus) {
    const { prisma } = await import('../../database/prisma.js');
    await this.requireStaffJob(jobId);
    return prisma.job.update({
      where: { id: jobId },
      data: {
        organizationJobStatus: status,
        status: status === EmployerJobStatus.PUBLISHED ? JobStatus.ACTIVE : JobStatus.CLOSED,
        postedAt: status === EmployerJobStatus.PUBLISHED ? new Date() : undefined
      },
      include: { company: true, organization: true }
    });
  }

  async getPayments(params: { page: number; pageSize: number; search?: string; status?: string }) {

    return adminRepository.getPayments(params);
  }

  async getSubscriptions(params: { page: number; pageSize: number; search?: string; status?: string }) {
    return adminRepository.getSubscriptions(params);
  }

  async getCredits(params: { page: number; pageSize: number; search?: string }) {
    return adminRepository.getCredits(params);
  }

  async getSystemHealth() {
    const dbHealth = await checkDatabaseConnection();
    return {
      status: dbHealth.connected ? 'healthy' : 'degraded',
      environment: env.NODE_ENV,
      database: {
        engine: 'PostgreSQL',
        connected: dbHealth.connected,
        latencyMs: dbHealth.latencyMs,
        error: dbHealth.error
      },
      uptimeSeconds: Math.floor(process.uptime()),
      nodeVersion: process.version,
      memoryUsageMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
      timestamp: new Date().toISOString()
    };
  }
}

export const adminService = new AdminService();
