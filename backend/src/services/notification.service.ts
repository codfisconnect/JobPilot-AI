import { prisma } from '../database/prisma.js';
import { EmailService } from './email/email.service.js';
import { logger } from '../utils/logger.js';

/**
 * In-app notifications + optional email mirror.
 * Email is only reported as SENT when a configured provider actually
 * accepted it; otherwise emailDeliveryStatus records NOT_CONFIGURED/FAILED
 * and callers must not claim an email was sent.
 */
export class NotificationService {
  public static async notifyUser(params: {
    userId: string;
    type: string;
    title: string;
    body: string;
    applicationId?: string;
    jobId?: string;
    email?: { to: string; subject: string; html: string; text: string };
  }) {
    let emailDeliveryStatus: string | null = null;

    if (params.email) {
      if (!EmailService.isConfigured()) {
        emailDeliveryStatus = 'NOT_CONFIGURED';
        logger.warn(`[Notification] Email not configured; in-app only for user ${params.userId} (${params.type})`);
      } else {
        try {
          const result = await EmailService.sendWithRetry({
            to: params.email.to,
            subject: params.email.subject,
            html: params.email.html,
            text: params.email.text,
            metadata: { type: params.type }
          });
          emailDeliveryStatus = result.success ? 'SENT' : 'FAILED';
        } catch (err: any) {
          emailDeliveryStatus = 'FAILED';
          logger.error(`[Notification] Email failed for user ${params.userId}: ${err.message}`);
        }
      }
    }

    const notification = await prisma.notification.create({
      data: {
        userId: params.userId,
        type: params.type,
        title: params.title,
        body: params.body,
        applicationId: params.applicationId || null,
        jobId: params.jobId || null,
        emailDeliveryStatus
      }
    });

    return { notification, emailDeliveryStatus };
  }

  public static async listForUser(userId: string, limit = 50) {
    return prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: Math.min(100, Math.max(1, limit))
    });
  }

  public static async markRead(userId: string, notificationId: string) {
    const existing = await prisma.notification.findFirst({ where: { id: notificationId, userId } });
    if (!existing) return null;
    return prisma.notification.update({
      where: { id: notificationId },
      data: { readAt: existing.readAt || new Date() }
    });
  }
}
