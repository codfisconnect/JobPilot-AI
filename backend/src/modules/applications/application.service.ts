import { ApplicationRepository } from './application.repository.js';
import { ApplicationStatusService } from './application-status.service.js';
import { CandidateProfileRepository } from '../../repositories/candidateProfile.repository.js';
import { JobRepositoryV1 } from '../../repositories/job.repository.js';
import { JobAvailabilityService } from '../../services/jobAvailability.service.js';
import { prisma } from '../../database/prisma.js';
import {
  NotFoundError,
  ForbiddenError,
  ConflictError,
  BadRequestError
} from '../../utils/errors.js';
import { ApplicationStatus, ApplicationType, Prisma } from '@prisma/client';
import { deriveApplicationType, externalApplyUrl } from '../../utils/applicationType.js';
import { isCandidateVisibleJob } from '../../repositories/job.repository.js';
import { EmailService } from '../../services/email/email.service.js';
import { NotificationService } from '../../services/notification.service.js';
import { AppError } from '../../utils/errors.js';
import type {
  CreateApplicationDTO,
  UpdateApplicationDTO,
  UpdateStatusDTO,
  CreateNoteDTO,
  CreateReminderDTO,
  TrackExternalDTO,
  ApplyInternalDTO,
  ApplicationFilterQuery,
  ApplicationStatsResponse
} from './application.types.js';

export class ApplicationService {
  private static async getCandidateProfileId(userId: string): Promise<string> {
    const profile = await CandidateProfileRepository.findByUserId(userId);
    if (!profile) {
      throw new NotFoundError('Candidate profile not found for authenticated user');
    }
    return profile.id;
  }

  /**
   * Verify candidate ownership of an application
   */
  private static async verifyApplicationOwnership(id: string, candidateProfileId: string) {
    const application = await ApplicationRepository.findById(id, candidateProfileId);
    if (!application) {
      // Check if application exists for another candidate to return 403 or 404
      const existing = await prisma.application.findUnique({ where: { id } });
      if (existing) {
        throw new ForbiddenError('Access denied: You do not own this application');
      }
      throw new NotFoundError(`Application not found with ID '${id}'`);
    }
    return application;
  }

  /**
   * Verify candidate ownership of a resume version
   */
  private static async verifyResumeVersionOwnership(resumeVersionId: string, candidateProfileId: string) {
    const version = await prisma.resumeVersion.findUnique({
      where: { id: resumeVersionId },
      include: { resume: true }
    });

    if (!version) {
      throw new NotFoundError(`ResumeVersion not found with ID '${resumeVersionId}'`);
    }

    if (version.resume.candidateProfileId !== candidateProfileId) {
      throw new ForbiddenError('Access denied: You cannot attach a resume version belonging to another candidate');
    }

    return version;
  }

  public static async listApplications(userId: string, query: ApplicationFilterQuery) {
    const candidateProfileId = await this.getCandidateProfileId(userId);
    return ApplicationRepository.list(candidateProfileId, query);
  }

  public static async getApplicationById(userId: string, id: string) {
    const candidateProfileId = await this.getCandidateProfileId(userId);
    return this.verifyApplicationOwnership(id, candidateProfileId);
  }

  public static async createApplication(userId: string, dto: CreateApplicationDTO) {
    const candidateProfileId = await this.getCandidateProfileId(userId);

    // 1. Verify Job existence
    const job = await JobRepositoryV1.findById(dto.jobId);
    if (!job) {
      throw new NotFoundError(`Job not found with ID '${dto.jobId}'`);
    }

    // Availability Check: Live verify availability and block application if job is closed
    const availability = await JobAvailabilityService.verifyJobAvailability(job.id, true);
    if (availability.status === 'CLOSED') {
      throw new BadRequestError('This job is no longer accepting applications. The employer has closed this opportunity.', {
        reason: availability.evidence,
        availabilityStatus: 'CLOSED'
      });
    }

    // 2. Duplicate Protection: Candidate cannot have multiple applications for same job
    const existing = await ApplicationRepository.findByCandidateAndJob(candidateProfileId, dto.jobId);
    if (existing) {
      throw new ConflictError('An application already exists for this job and candidate');
    }

    // 3. ResumeVersion Ownership Verification
    if (dto.resumeVersionId) {
      await this.verifyResumeVersionOwnership(dto.resumeVersionId, candidateProfileId);
    }

    // 4. Default externalUrl to job's applicationUrl if not provided
    const payload: CreateApplicationDTO = {
      ...dto,
      applicationType: deriveApplicationType(job as any),
      externalUrl: dto.externalUrl || job.applicationUrl || undefined
    };

    return ApplicationRepository.create(candidateProfileId, payload);
  }

  public static async updateApplication(userId: string, id: string, dto: UpdateApplicationDTO) {
    const candidateProfileId = await this.getCandidateProfileId(userId);
    await this.verifyApplicationOwnership(id, candidateProfileId);

    if (dto.resumeVersionId) {
      await this.verifyResumeVersionOwnership(dto.resumeVersionId, candidateProfileId);
    }

    return ApplicationRepository.update(id, candidateProfileId, dto);
  }

  public static async deleteApplication(userId: string, id: string) {
    const candidateProfileId = await this.getCandidateProfileId(userId);
    await this.verifyApplicationOwnership(id, candidateProfileId);

    await ApplicationRepository.delete(id, candidateProfileId);
    return { success: true, message: 'Application deleted successfully' };
  }

  public static async updateStatus(userId: string, id: string, dto: UpdateStatusDTO) {
    const candidateProfileId = await this.getCandidateProfileId(userId);
    const application = await this.verifyApplicationOwnership(id, candidateProfileId);

    // Validate status transition rule
    ApplicationStatusService.validateTransition(application.status, dto.status);

    return ApplicationRepository.addStatusHistory(
      id,
      application.status,
      dto.status,
      dto.reason,
      { userId, role: 'CANDIDATE' }
    );
  }

  public static async getStatusHistory(userId: string, id: string) {
    const candidateProfileId = await this.getCandidateProfileId(userId);
    await this.verifyApplicationOwnership(id, candidateProfileId);

    return ApplicationRepository.getStatusHistory(id);
  }

  // Notes
  public static async getNotes(userId: string, applicationId: string) {
    const candidateProfileId = await this.getCandidateProfileId(userId);
    await this.verifyApplicationOwnership(applicationId, candidateProfileId);

    return ApplicationRepository.getNotes(applicationId);
  }

  public static async addNote(userId: string, applicationId: string, dto: CreateNoteDTO) {
    const candidateProfileId = await this.getCandidateProfileId(userId);
    await this.verifyApplicationOwnership(applicationId, candidateProfileId);

    return ApplicationRepository.addNote(applicationId, dto.content.trim());
  }

  public static async deleteNote(userId: string, applicationId: string, noteId: string) {
    const candidateProfileId = await this.getCandidateProfileId(userId);
    await this.verifyApplicationOwnership(applicationId, candidateProfileId);

    const note = await prisma.applicationNote.findUnique({ where: { id: noteId } });
    if (!note || note.applicationId !== applicationId) {
      throw new NotFoundError('Note not found for this application');
    }

    await ApplicationRepository.deleteNote(noteId, applicationId);
    return { success: true, message: 'Note deleted successfully' };
  }

  // Reminders
  public static async getReminders(userId: string, applicationId: string) {
    const candidateProfileId = await this.getCandidateProfileId(userId);
    await this.verifyApplicationOwnership(applicationId, candidateProfileId);

    return ApplicationRepository.getReminders(applicationId);
  }

  public static async addReminder(userId: string, applicationId: string, dto: CreateReminderDTO) {
    const candidateProfileId = await this.getCandidateProfileId(userId);
    await this.verifyApplicationOwnership(applicationId, candidateProfileId);

    return ApplicationRepository.addReminder(applicationId, dto.title.trim(), dto.dueDate);
  }

  public static async deleteReminder(userId: string, applicationId: string, reminderId: string) {
    const candidateProfileId = await this.getCandidateProfileId(userId);
    await this.verifyApplicationOwnership(applicationId, candidateProfileId);

    const reminder = await prisma.applicationReminder.findUnique({ where: { id: reminderId } });
    if (!reminder || reminder.applicationId !== applicationId) {
      throw new NotFoundError('Reminder not found for this application');
    }

    await ApplicationRepository.deleteReminder(reminderId, applicationId);
    return { success: true, message: 'Reminder deleted successfully' };
  }


  /**
   * Source 1 (external career-link jobs): record viewed/clicked and the
   * candidate's self-reported "I applied" in the Prisma v1 tracker.
   * Never downgrades an application that already progressed further.
   */
  public static async trackExternal(userId: string, dto: TrackExternalDTO) {
    const candidateProfileId = await this.getCandidateProfileId(userId);
    const job = await JobRepositoryV1.findById(dto.jobId);
    if (!job || !isCandidateVisibleJob(job as any)) {
      throw new NotFoundError(`Job not found with ID '${dto.jobId}'`);
    }
    if (deriveApplicationType(job as any) !== ApplicationType.EXTERNAL) {
      throw new BadRequestError('This is an internal Pilot Mama job — apply in-app instead of external tracking.');
    }
    const url = externalApplyUrl(job as any);
    if (dto.resumeVersionId) {
      await this.verifyResumeVersionOwnership(dto.resumeVersionId, candidateProfileId);
    }

    if (dto.action === 'REQUEST_EMAIL') {
      if (!url) {
        throw new BadRequestError('No external application link is available for this job.');
      }
      const profile = await prisma.candidateProfile.findUnique({
        where: { id: candidateProfileId },
        select: { email: true }
      });
      const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
      const to = profile?.email || user?.email;
      if (!to) throw new BadRequestError('No email address on your profile to send the job link to.');
      const result = await EmailService.sendJobLinkEmail(to, {
        title: job.title,
        companyName: (job as any).company?.name || 'Employer',
        url
      });
      if (!result.success) {
        // Honest failure: never claim the email was sent when it was not.
        throw new AppError(
          'Email is not configured on the server yet, so we could not send the job link. Please use the company website link instead.',
          503,
          'EMAIL_NOT_CONFIGURED'
        );
      }
      return { emailSent: true, to, externalUrl: url };
    }

    const now = new Date();
    const existing = await ApplicationRepository.findByCandidateAndJob(candidateProfileId, dto.jobId);

    const rank: Record<string, number> = {
      VIEWED: 1, SAVED: 2, READY_TO_APPLY: 3, APPLIED: 4, SHORTLISTED: 5,
      ASSESSMENT: 6, HR_SCREEN: 6, TECHNICAL: 6, FINAL_ROUND: 7, OFFER: 8, HIRED: 9,
      REJECTED: 10, WITHDRAWN: 10
    };

    let targetStatus: ApplicationStatus | null = null;
    if (dto.action === 'VIEWED' || dto.action === 'CLICKED_LINK') targetStatus = ApplicationStatus.VIEWED;
    if (dto.action === 'APPLY_LATER') targetStatus = ApplicationStatus.SAVED;
    if (dto.action === 'CONFIRMED_APPLIED') targetStatus = ApplicationStatus.APPLIED;

    const timestamps: Record<string, Date> = {};
    if (dto.action === 'VIEWED' || dto.action === 'CLICKED_LINK') {
      timestamps.viewedAt = now;
      if (dto.action === 'CLICKED_LINK') timestamps.externalClickedAt = now;
    }
    if (dto.action === 'CONFIRMED_APPLIED') timestamps.selfReportedAppliedAt = now;

    if (!existing) {
      const status = targetStatus || ApplicationStatus.VIEWED;
      return prisma.$transaction(async tx => {
        const application = await tx.application.create({
          data: {
            candidateProfileId,
            jobId: dto.jobId,
            resumeVersionId: dto.resumeVersionId || null,
            status,
            applicationType: ApplicationType.EXTERNAL,
            externalUrl: url,
            appliedAt: status === ApplicationStatus.APPLIED ? now : null,
            ...timestamps
          },
          include: { job: { include: { company: true } }, resumeVersion: true }
        });
        await tx.applicationStatusHistory.create({
          data: {
            applicationId: application.id,
            previousStatus: null,
            newStatus: status,
            reason: `External tracking: ${dto.action}`,
            actorUserId: userId,
            actorRole: 'CANDIDATE'
          }
        });
        return application;
      });
    }

    // Existing: update timestamps always; move status only forward.
    const shouldMove = targetStatus !== null && rank[targetStatus] > (rank[existing.status] ?? 0)
      && existing.status !== ApplicationStatus.REJECTED && existing.status !== ApplicationStatus.WITHDRAWN;
    const newStatus = shouldMove ? targetStatus! : existing.status;

    return prisma.$transaction(async tx => {
      const updated = await tx.application.update({
        where: { id: existing.id },
        data: {
          status: newStatus,
          applicationType: ApplicationType.EXTERNAL,
          externalUrl: url || existing.externalUrl,
          ...(newStatus === ApplicationStatus.APPLIED && !existing.appliedAt ? { appliedAt: now } : {}),
          ...timestamps
        },
        include: { job: { include: { company: true } }, resumeVersion: true }
      });
      if (shouldMove) {
        await tx.applicationStatusHistory.create({
          data: {
            applicationId: existing.id,
            previousStatus: existing.status,
            newStatus,
            reason: `External tracking: ${dto.action}`,
            actorUserId: userId,
            actorRole: 'CANDIDATE'
          }
        });
      }
      return updated;
    });
  }

  /**
   * Sources 2/3 (employer-direct and staff-on-behalf jobs): apply in-app.
   * Creates/upgrades a Prisma Application(APPLIED) visible immediately in
   * the employer pipeline. Duplicate applied-or-beyond -> 409, no downgrade.
   */
  public static async applyInternal(userId: string, dto: ApplyInternalDTO) {
    const candidateProfileId = await this.getCandidateProfileId(userId);
    const job = await JobRepositoryV1.findById(dto.jobId);
    if (!job || !isCandidateVisibleJob(job as any)) {
      throw new NotFoundError(`Job not found with ID '${dto.jobId}'`);
    }
    if (deriveApplicationType(job as any) !== ApplicationType.INTERNAL) {
      throw new BadRequestError('This job is applied for on the company website — use the external apply flow.');
    }
    const availability = await JobAvailabilityService.verifyJobAvailability(job.id, true);
    if (availability.status === 'CLOSED') {
      throw new BadRequestError('This job is no longer accepting applications.', {
        reason: availability.evidence,
        availabilityStatus: 'CLOSED'
      });
    }
    if (dto.resumeVersionId) {
      await this.verifyResumeVersionOwnership(dto.resumeVersionId, candidateProfileId);
    }

    const existing = await ApplicationRepository.findByCandidateAndJob(candidateProfileId, dto.jobId);
    const now = new Date();

    if (existing) {
      const upgradeable: ApplicationStatus[] = [
        ApplicationStatus.VIEWED,
        ApplicationStatus.SAVED,
        ApplicationStatus.READY_TO_APPLY
      ];
      if (!upgradeable.includes(existing.status)) {
        throw new ConflictError(
          existing.status === ApplicationStatus.APPLIED
            ? 'You have already applied to this job'
            : `An application already exists for this job with status ${existing.status}`
        );
      }
      return prisma.$transaction(async tx => {
        const updated = await tx.application.update({
          where: { id: existing.id },
          data: {
            status: ApplicationStatus.APPLIED,
            applicationType: ApplicationType.INTERNAL,
            appliedAt: now,
            resumeVersionId: dto.resumeVersionId ?? existing.resumeVersionId,
            customAnswers: dto.customAnswers ? (dto.customAnswers as Prisma.InputJsonValue) : existing.customAnswers ?? Prisma.JsonNull,
            notesSummary: dto.notesSummary ?? existing.notesSummary
          },
          include: { job: { include: { company: true } }, resumeVersion: true }
        });
        await tx.applicationStatusHistory.create({
          data: {
            applicationId: existing.id,
            previousStatus: existing.status,
            newStatus: ApplicationStatus.APPLIED,
            reason: 'Applied in-app (internal job)',
            actorUserId: userId,
            actorRole: 'CANDIDATE'
          }
        });
        return updated;
      });
    }

    return prisma.$transaction(async tx => {
      const application = await tx.application.create({
        data: {
          candidateProfileId,
          jobId: dto.jobId,
          resumeVersionId: dto.resumeVersionId || null,
          status: ApplicationStatus.APPLIED,
          applicationType: ApplicationType.INTERNAL,
          appliedAt: now,
          notesSummary: dto.notesSummary || null,
          customAnswers: dto.customAnswers ? (dto.customAnswers as Prisma.InputJsonValue) : Prisma.JsonNull
        },
        include: { job: { include: { company: true } }, resumeVersion: true }
      });
      await tx.applicationStatusHistory.create({
        data: {
          applicationId: application.id,
          previousStatus: null,
          newStatus: ApplicationStatus.APPLIED,
          reason: 'Applied in-app (internal job)',
          actorUserId: userId,
          actorRole: 'CANDIDATE'
        }
      });
      return application;
    });
  }

  public static async listNotifications(userId: string) {
    return NotificationService.listForUser(userId);
  }

  public static async markNotificationRead(userId: string, notificationId: string) {
    const updated = await NotificationService.markRead(userId, notificationId);
    if (!updated) throw new NotFoundError('Notification not found');
    return updated;
  }

  // Analytics
  public static async getStats(userId: string): Promise<ApplicationStatsResponse> {
    const candidateProfileId = await this.getCandidateProfileId(userId);
    const counts = await ApplicationRepository.countByStatus(candidateProfileId);

    const map: Record<ApplicationStatus, number> = {
      [ApplicationStatus.VIEWED]: 0,
      [ApplicationStatus.SAVED]: 0,
      [ApplicationStatus.READY_TO_APPLY]: 0,
      [ApplicationStatus.APPLIED]: 0,
      [ApplicationStatus.SHORTLISTED]: 0,
      [ApplicationStatus.ASSESSMENT]: 0,
      [ApplicationStatus.HR_SCREEN]: 0,
      [ApplicationStatus.TECHNICAL]: 0,
      [ApplicationStatus.FINAL_ROUND]: 0,
      [ApplicationStatus.OFFER]: 0,
      [ApplicationStatus.HIRED]: 0,
      [ApplicationStatus.REJECTED]: 0,
      [ApplicationStatus.WITHDRAWN]: 0
    };

    let total = 0;
    for (const c of counts) {
      map[c.status] = c._count.status;
      total += c._count.status;
    }

    const interviewsTotal =
      map[ApplicationStatus.ASSESSMENT] +
      map[ApplicationStatus.HR_SCREEN] +
      map[ApplicationStatus.TECHNICAL] +
      map[ApplicationStatus.FINAL_ROUND];

    const active =
      map[ApplicationStatus.VIEWED] +
      map[ApplicationStatus.SAVED] +
      map[ApplicationStatus.READY_TO_APPLY] +
      map[ApplicationStatus.APPLIED] +
      interviewsTotal +
      map[ApplicationStatus.OFFER];

    // Response rate: percentage of non-saved/ready that reached applied or beyond
    const appliedAndBeyond = total - map[ApplicationStatus.VIEWED] - map[ApplicationStatus.SAVED] - map[ApplicationStatus.READY_TO_APPLY];
    const advancedPastApplied = interviewsTotal + map[ApplicationStatus.OFFER];

    const conversionRate = appliedAndBeyond > 0 ? Math.round((advancedPastApplied / appliedAndBeyond) * 100) : 0;
    const responseRate = appliedAndBeyond > 0 ? Math.round(((appliedAndBeyond - map[ApplicationStatus.APPLIED]) / appliedAndBeyond) * 100) : 0;

    return {
      total,
      active,
      viewed: map[ApplicationStatus.VIEWED],
      saved: map[ApplicationStatus.SAVED],
      readyToApply: map[ApplicationStatus.READY_TO_APPLY],
      applied: map[ApplicationStatus.APPLIED],
      assessment: map[ApplicationStatus.ASSESSMENT],
      hrScreen: map[ApplicationStatus.HR_SCREEN],
      technical: map[ApplicationStatus.TECHNICAL],
      finalRound: map[ApplicationStatus.FINAL_ROUND],
      interviewsTotal,
      offers: map[ApplicationStatus.OFFER],
      shortlisted: map[ApplicationStatus.SHORTLISTED],
      hired: map[ApplicationStatus.HIRED],
      rejected: map[ApplicationStatus.REJECTED],
      withdrawn: map[ApplicationStatus.WITHDRAWN],
      conversionRate,
      responseRate
    };
  }
}
