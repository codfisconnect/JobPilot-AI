/** Route/tab mapping for the SPA shell (extracted from App for testability). */

export function getTabFromPath(path: string): string {
  const cleanPath = path.toLowerCase().replace(/\/$/, '');
  if (cleanPath === '/admin/login') return 'admin-login';
  if (cleanPath.startsWith('/admin')) return 'admin';
  if (cleanPath === '/login' || cleanPath === '/register' || cleanPath === '/auth') return 'auth';
  if (cleanPath === '/jobs') return 'jobs';
  if (cleanPath === '/companies' || cleanPath.startsWith('/companies/')) return 'companies';
  if (cleanPath === '/pricing') return 'pricing';
  if (cleanPath === '/resumes') return 'resumes';
  if (cleanPath.startsWith('/studio')) return 'studio';
  if (cleanPath === '/applications') return 'applications';
  if (cleanPath === '/profile') return 'profile';
  if (cleanPath === '/settings') return 'settings';
  if (cleanPath === '/saved-jobs') return 'saved-jobs';
  if (cleanPath === '/interview') return 'interview';
  if (cleanPath === '/career' || cleanPath === '/learning') return 'career';
  if (cleanPath.startsWith('/employer')) return 'employer';
  return 'dashboard';
}

export function getContextIdFromPath(path: string): string | undefined {
  const cleanPath = path.replace(/\/$/, '');
  if (cleanPath.startsWith('/studio/') || cleanPath.startsWith('/companies/')) {
    const parts = cleanPath.split('/');
    return parts[2] ? decodeURIComponent(parts[2]) : undefined;
  }
  return undefined;
}

/** Candidate-only tabs that redirect unauthenticated visitors to auth. */
export const PROTECTED_CANDIDATE_TABS = [
  'dashboard',
  'profile',
  'resumes',
  'studio',
  'analysis',
  'applications',
  'saved-jobs',
  'interview',
  'career',
  'learning',
  'agent',
  'settings'
];

/** Landing tab after login, by role. */
export function landingTabForRole(role: string | undefined): string {
  if (role === 'ADMIN') return 'admin';
  if (role === 'EMPLOYER') return 'employer';
  return 'dashboard';
}
