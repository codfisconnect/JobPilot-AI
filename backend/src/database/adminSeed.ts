import { prisma } from './prisma.js';
import { env } from '../config/env.js';
import { hashPassword } from '../utils/password.js';
import { logger } from '../utils/logger.js';
import { UserRole } from '@prisma/client';

export interface AdminProvisionResult {
  email: string;
  action: 'created' | 'promoted' | 'password_updated' | 'unchanged';
  role: UserRole;
  emailVerified: boolean;
  isActive: boolean;
}

/**
 * Trusted server-side admin provisioning and password reset utility.
 *
 * @param options.forcePasswordReset If true, intentionally updates the administrator password
 *                                  hash with ADMIN_PASSWORD and revokes active refresh tokens.
 *                                  If false, preserves existing credentials and only ensures
 *                                  the account exists with role ADMIN, emailVerified=true, isActive=true.
 */
export async function provisionAdministrator(options: { forcePasswordReset?: boolean } = {}): Promise<AdminProvisionResult> {
  const isProduction = process.env.NODE_ENV === 'production' || env.NODE_ENV === 'production';
  const rawAdminEmail = process.env.ADMIN_EMAIL || (!isProduction ? env.ADMIN_EMAIL : '');
  const rawAdminPassword = process.env.ADMIN_PASSWORD || (!isProduction ? env.ADMIN_PASSWORD : '');

  const adminEmail = (rawAdminEmail || '').toLowerCase().trim();
  const adminPassword = rawAdminPassword || '';

  // In production, prohibit known development default credentials and require explicit configuration
  const DEV_DEFAULT_PASSWORD = 'Admin@PilotMama2026!';
  if (isProduction) {
    if (!adminEmail || !adminPassword) {
      throw new Error('[AdminProvision] Required ADMIN_EMAIL and ADMIN_PASSWORD must be explicitly configured in production environment.');
    }
    if (adminPassword === DEV_DEFAULT_PASSWORD) {
      throw new Error('[AdminProvision] Development default ADMIN_PASSWORD is strictly prohibited in production.');
    }
  }

  if (!adminEmail || !adminPassword) {
    throw new Error('ADMIN_EMAIL and ADMIN_PASSWORD must be configured in environment');
  }

  if (adminPassword.length < 8) {
    throw new Error('ADMIN_PASSWORD must be at least 8 characters long');
  }

  const existing = await prisma.user.findUnique({
    where: { email: adminEmail }
  });

  if (existing) {
    const shouldUpdateRole = existing.role !== UserRole.ADMIN || !existing.emailVerified || !existing.isActive;
    const shouldUpdatePassword = Boolean(options.forcePasswordReset);

    if (shouldUpdateRole || shouldUpdatePassword) {
      const updateData: any = {
        role: UserRole.ADMIN,
        emailVerified: true,
        isActive: true
      };

      if (shouldUpdatePassword) {
        updateData.passwordHash = await hashPassword(adminPassword);
        // Revoke all existing sessions for this administrator
        await prisma.refreshToken.deleteMany({
          where: { userId: existing.id }
        });
      }

      await prisma.user.update({
        where: { id: existing.id },
        data: updateData
      });

      logger.info(`[AdminProvision] Administrator ${adminEmail} updated (role: ADMIN, passwordUpdated: ${shouldUpdatePassword})`);
      return {
        email: adminEmail,
        action: shouldUpdatePassword ? 'password_updated' : 'promoted',
        role: UserRole.ADMIN,
        emailVerified: true,
        isActive: true
      };
    }

    return {
      email: adminEmail,
      action: 'unchanged',
      role: existing.role as UserRole,
      emailVerified: existing.emailVerified,
      isActive: existing.isActive
    };
  }

  // Create brand new administrator account
  const hashedPassword = await hashPassword(adminPassword);
  await prisma.user.create({
    data: {
      email: adminEmail,
      passwordHash: hashedPassword,
      role: UserRole.ADMIN,
      emailVerified: true,
      isActive: true
    }
  });

  logger.info(`[AdminProvision] Provisioned initial administrator account: ${adminEmail}`);
  return {
    email: adminEmail,
    action: 'created',
    role: UserRole.ADMIN,
    emailVerified: true,
    isActive: true
  };
}

/**
 * Backward-compatible bootstrap helper: only provisions or promotes the role without
 * resetting existing administrator passwords on application startup.
 */
export async function provisionDefaultAdmin(): Promise<void> {
  try {
    // Startup bootstrap only ensures the account exists and has role=ADMIN, emailVerified=true.
    // It NEVER resets an existing administrator's password on startup.
    await provisionAdministrator({ forcePasswordReset: false });
  } catch (err: any) {
    logger.warn('Notice in startup admin check:', { error: err.message });
  }
}
