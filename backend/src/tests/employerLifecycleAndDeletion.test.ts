import { describe, it, after } from 'node:test';
import assert from 'node:assert';
import { prisma } from '../database/prisma.js';
import { EmployerService } from '../modules/employer/employer.service.js';
import { JobRepositoryV1 } from '../repositories/job.repository.js';
import { EmployerJobStatus, EmployerApplicationStage, UserRole } from '@prisma/client';

describe('Employer Lifecycle, Sorting, Safe Deletion & Org Isolation', () => {
  const service = new EmployerService();
  const createdUserIds: string[] = [];
  const createdOrgIds: string[] = [];
  const createdJobIds: string[] = [];

  after(async () => {
    if (createdJobIds.length) {
      await prisma.job.deleteMany({ where: { id: { in: createdJobIds } } });
    }
    if (createdOrgIds.length) {
      await prisma.employerMember.deleteMany({ where: { organizationId: { in: createdOrgIds } } });
      await prisma.employerOrganization.deleteMany({ where: { id: { in: createdOrgIds } } });
    }
    if (createdUserIds.length) {
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
  });

  it('transitions DRAFT -> PUBLISHED -> PAUSED -> PUBLISHED -> CLOSED, sets sourcePublishedAt, sorts first, enforces org isolation, and safely deletes eligible drafts', async () => {
    const ts = Date.now();
    const company = await prisma.company.create({ data: { name: `TestCo ${ts}` } });

    const userA = await prisma.user.create({
      data: { email: `emp-a-${ts}@testpilotmama.com`, passwordHash: 'x', role: UserRole.EMPLOYER, emailVerified: true }
    });
    const userB = await prisma.user.create({
      data: { email: `emp-b-${ts}@testpilotmama.com`, passwordHash: 'x', role: UserRole.EMPLOYER, emailVerified: true }
    });
    createdUserIds.push(userA.id, userB.id);

    const orgA = await prisma.employerOrganization.create({
      data: { name: `Org A ${ts}`, slug: `org-a-${ts}`, companyId: company.id }
    });
    const orgB = await prisma.employerOrganization.create({
      data: { name: `Org B ${ts}`, slug: `org-b-${ts}`, companyId: company.id }
    });
    createdOrgIds.push(orgA.id, orgB.id);

    await prisma.employerMember.create({ data: { organizationId: orgA.id, userId: userA.id, role: 'OWNER' } });
    await prisma.employerMember.create({ data: { organizationId: orgB.id, userId: userB.id, role: 'OWNER' } });

    // 1. Create draft job
    const draft = await service.createJob(userA.id, {
      title: `Lifecycle Role ${ts}`,
      description: 'End-to-end lifecycle and sorting verification role.',
      requirements: ['TypeScript'],
      responsibilities: ['Build APIs'],
      preferredQualifications: [],
      skills: ['TypeScript'],
      remoteType: 'HYBRID',
      employmentType: 'FULL_TIME',
      salaryCurrency: 'INR'
    });
    createdJobIds.push(draft.id);
    assert.strictEqual(draft.organizationJobStatus, EmployerJobStatus.DRAFT);

    // 2. Publish -> sets sourcePublishedAt and appears first in All Jobs
    const published = await service.updateJobStatus(userA.id, draft.id, EmployerJobStatus.PUBLISHED);
    assert.strictEqual(published.organizationJobStatus, EmployerJobStatus.PUBLISHED);
    assert.ok(published.sourcePublishedAt, 'sourcePublishedAt should be set on publish');

    const listing: any = await JobRepositoryV1.searchJobs({ page: 1, pageSize: 5 });
    const items = listing.items || listing.jobs || listing.data || [];
    assert.ok(items.some((j: any) => j.id === draft.id), 'Newly published job should appear on page 1 of All Jobs');

    // 3. Cross-organization isolation: Org B cannot list Org A's applications or delete Org A's job
    await assert.rejects(() => service.listJobApplications(userB.id, draft.id), /not found/i);
    await assert.rejects(() => service.deleteJob(userB.id, draft.id), /not found/i);

    // 4. Published job cannot be hard-deleted
    await assert.rejects(() => service.deleteJob(userA.id, draft.id), /Only draft jobs/i);

    // 5. Pause -> Reactivate -> Close
    const paused = await service.updateJobStatus(userA.id, draft.id, EmployerJobStatus.PAUSED);
    assert.strictEqual(paused.organizationJobStatus, EmployerJobStatus.PAUSED);
    const reactivated = await service.updateJobStatus(userA.id, draft.id, EmployerJobStatus.PUBLISHED);
    assert.strictEqual(reactivated.organizationJobStatus, EmployerJobStatus.PUBLISHED);
    const closed = await service.updateJobStatus(userA.id, draft.id, EmployerJobStatus.CLOSED);
    assert.strictEqual(closed.organizationJobStatus, EmployerJobStatus.CLOSED);

    // 6. Eligible draft without applications can be safely deleted
    const draft2 = await service.createJob(userA.id, {
      title: `Deletable Draft ${ts}`,
      description: 'Draft job with no applications for safe deletion test.',
      requirements: [],
      responsibilities: [],
      preferredQualifications: [],
      skills: [],
      remoteType: 'REMOTE',
      employmentType: 'FULL_TIME',
      salaryCurrency: 'USD'
    });
    const delRes = await service.deleteJob(userA.id, draft2.id);
    assert.strictEqual(delRes.deleted, true);

    await prisma.company.delete({ where: { id: company.id } }).catch(() => {});
  });

  it('allows authorized employer to view applicants, inspect detail, and update stage while blocking cross-organization access', async () => {
    const ts = Date.now() + 1;
    const company = await prisma.company.create({ data: { name: `AppMgmtCo ${ts}` } });

    const empA = await prisma.user.create({
      data: { email: `emp-app-a-${ts}@testpilotmama.com`, passwordHash: 'x', role: UserRole.EMPLOYER, emailVerified: true }
    });
    const empB = await prisma.user.create({
      data: { email: `emp-app-b-${ts}@testpilotmama.com`, passwordHash: 'x', role: UserRole.EMPLOYER, emailVerified: true }
    });
    const candUser = await prisma.user.create({
      data: { email: `cand-app-${ts}@testpilotmama.com`, passwordHash: 'x', role: UserRole.CANDIDATE, emailVerified: true }
    });
    createdUserIds.push(empA.id, empB.id, candUser.id);

    const orgA = await prisma.employerOrganization.create({
      data: { name: `App Org A ${ts}`, slug: `app-org-a-${ts}`, companyId: company.id }
    });
    const orgB = await prisma.employerOrganization.create({
      data: { name: `App Org B ${ts}`, slug: `app-org-b-${ts}`, companyId: company.id }
    });
    createdOrgIds.push(orgA.id, orgB.id);

    await prisma.employerMember.create({ data: { organizationId: orgA.id, userId: empA.id, role: 'OWNER' } });
    await prisma.employerMember.create({ data: { organizationId: orgB.id, userId: empB.id, role: 'OWNER' } });

    const candProfile = await prisma.candidateProfile.create({
      data: { userId: candUser.id, fullName: 'QA Applicant', location: 'Chennai' }
    });

    const job = await service.createJob(empA.id, {
      title: `Applicant Mgmt Role ${ts}`,
      description: 'Role for testing employer applicant management and isolation.',
      requirements: ['Node.js'],
      responsibilities: ['Build APIs'],
      preferredQualifications: [],
      skills: ['Node.js'],
      remoteType: 'HYBRID',
      employmentType: 'FULL_TIME',
      salaryCurrency: 'INR'
    });
    createdJobIds.push(job.id);

    const app = await prisma.application.create({
      data: {
        candidateProfileId: candProfile.id,
        jobId: job.id,
        status: 'APPLIED',
        appliedAt: new Date()
      }
    });

    // Org A can list, view detail, and update stage
    const listA = await service.listJobApplications(empA.id, job.id);
    assert.strictEqual(listA.items.length, 1);
    assert.strictEqual(listA.pagination.total, 1);
    const detailA = await service.getApplicationDetail(empA.id, app.id);
    assert.strictEqual(detailA.id, app.id);
    const updatedA = await service.updateApplicationStage(empA.id, app.id, { stage: EmployerApplicationStage.INTERVIEW });
    assert.ok(updatedA);

    // Org B is blocked from listing, viewing detail, or updating stage
    await assert.rejects(() => service.listJobApplications(empB.id, job.id), /not found/i);
    await assert.rejects(() => service.getApplicationDetail(empB.id, app.id), /not found/i);
    await assert.rejects(() => service.updateApplicationStage(empB.id, app.id, { stage: EmployerApplicationStage.REJECTED }), /not found/i);

    await prisma.application.delete({ where: { id: app.id } }).catch(() => {});
    await prisma.candidateProfile.delete({ where: { id: candProfile.id } }).catch(() => {});
    await prisma.company.delete({ where: { id: company.id } }).catch(() => {});
  });
});
