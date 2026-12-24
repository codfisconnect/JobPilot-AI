import { describe, it, expect } from 'vitest';
import {
  getTabFromPath,
  getContextIdFromPath,
  PROTECTED_CANDIDATE_TABS,
  landingTabForRole
} from './routing';

describe('routing', () => {
  it('maps paths to tabs', () => {
    expect(getTabFromPath('/')).toBe('dashboard');
    expect(getTabFromPath('/jobs')).toBe('jobs');
    expect(getTabFromPath('/companies')).toBe('companies');
    expect(getTabFromPath('/companies/acme-123')).toBe('companies');
    expect(getTabFromPath('/login')).toBe('auth');
    expect(getTabFromPath('/register')).toBe('auth');
    expect(getTabFromPath('/employer')).toBe('employer');
    expect(getTabFromPath('/employer/candidates')).toBe('employer');
    expect(getTabFromPath('/admin')).toBe('admin');
    expect(getTabFromPath('/admin/job-sources')).toBe('admin');
    expect(getTabFromPath('/admin/login')).toBe('admin-login');
    expect(getTabFromPath('/applications/')).toBe('applications');
  });

  it('extracts context ids for companies/studio detail routes', () => {
    expect(getContextIdFromPath('/companies/acme-123')).toBe('acme-123');
    expect(getContextIdFromPath('/companies')).toBeUndefined();
    expect(getContextIdFromPath('/jobs')).toBeUndefined();
  });

  it('protects candidate tabs but not public jobs/companies/pricing', () => {
    for (const tab of ['dashboard', 'applications', 'profile', 'settings']) {
      expect(PROTECTED_CANDIDATE_TABS).toContain(tab);
    }
    for (const tab of ['jobs', 'companies', 'pricing', 'auth', 'employer', 'admin']) {
      expect(PROTECTED_CANDIDATE_TABS).not.toContain(tab);
    }
  });

  it('lands each role on its workspace', () => {
    expect(landingTabForRole('ADMIN')).toBe('admin');
    expect(landingTabForRole('EMPLOYER')).toBe('employer');
    expect(landingTabForRole('CANDIDATE')).toBe('dashboard');
    expect(landingTabForRole(undefined)).toBe('dashboard');
  });
});
