import { UserRole } from '@prisma/client';

export interface TokenPayload {
  userId: string;
  email: string;
  role: UserRole;
  /**
   * Present only on scoped tokens (e.g. the browser-extension token).
   * General API auth rejects scoped tokens; only endpoints that explicitly
   * opt in via authenticateJwtOrScope accept them, and only for their scope.
   */
  scope?: string;
  typ?: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
}

export interface SanitizedUser {
  id: string;
  email: string;
  role: UserRole;
  isActive: boolean;
  emailVerified: boolean;
  createdAt: Date;
  candidateProfile?: {
    id: string;
    fullName: string;
    avatarUrl?: string | null;
  } | null;
  connectedProviders?: string[];
}

