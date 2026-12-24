import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

const mocks = vi.hoisted(() => ({ getCandidateProfile: vi.fn() }));

vi.mock('../api/client', () => ({ apiClient: mocks }));
vi.mock('../context/AppContext', () => ({
  useApp: () => ({
    activeCandidate: null,
    updateActiveCandidate: vi.fn(),
    refreshCandidates: vi.fn(),
    showToast: vi.fn()
  })
}));
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ isAuthenticated: true, isLoading: false, updateUserProfile: vi.fn() })
}));
vi.mock('../components/profile/ResumeUploadManager', () => ({
  ResumeUploadManager: () => <div>Resume upload</div>
}));
vi.mock('../components/common/LocationInput', () => ({
  LocationInput: ({ value }: any) => <input aria-label="location" value={value} readOnly />
}));

import { ProfilePage } from './ProfilePage';

const longBullet =
  'Develop and maintain automation test frameworks for web and API testing across many releases';

describe('ProfilePage simple words + wrapping bullets', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getCandidateProfile.mockResolvedValue({
      id: 'cand-1',
      fullName: 'Test User',
      headline: 'QA Engineer',
      email: 'test@example.com',
      phone: '123',
      location: 'Chennai',
      summary: 'Summary text',
      skills: [{ skill: { name: 'Playwright' } }],
      experiences: [
        {
          id: 'exp-1',
          jobTitle: 'QA Engineer',
          company: 'Acme',
          responsibilities: [longBullet]
        }
      ],
      educations: [{ id: 'edu-1', degree: 'B.E.', institution: 'College' }],
      certifications: ['ISTQB'],
      projects: [
        {
          id: 'proj-1',
          name: 'Automation Suite',
          description: 'Built the suite\n• Cut run time\n• Added reports',
          technologies: ['Playwright']
        }
      ]
    });
  });

  it('shows simple headings, no heavy words, and bullets in a textarea', async () => {
    const { container } = render(<ProfilePage />);

    expect(await screen.findByText('My Profile')).toBeTruthy();
    expect(screen.getByText('Contact Details')).toBeTruthy();
    expect(screen.getByText('Skills')).toBeTruthy();
    expect(screen.getByText('More Skills / Tools')).toBeTruthy();
    expect(screen.getByText('Summary')).toBeTruthy();
    expect(screen.getByText(/Experience \(1\)/)).toBeTruthy();
    expect(screen.getByText(/Projects \(1\)/)).toBeTruthy();
    expect(screen.getByText('Education')).toBeTruthy();
    expect(screen.getByText('Certifications')).toBeTruthy();
    expect(screen.getByText('Save Profile')).toBeTruthy();

    const text = container.textContent || '';
    for (const heavy of [
      'Canonical',
      'Master Profile',
      'Verified Source of Truth',
      'Vault',
      'Truth Guarantee',
      'Adjacent',
      'Academics',
      'Credentials'
    ]) {
      expect(text).not.toContain(heavy);
    }

    // Long experience bullet is fully present in a wrapping textarea, not a 1-line input
    const bullet = screen.getByDisplayValue(longBullet);
    expect(bullet.tagName).toBe('TEXTAREA');

    // Project description keeps line breaks and renders bullets
    expect(screen.getByText('Built the suite')).toBeTruthy();
    expect(screen.getByText('Cut run time')).toBeTruthy();
    expect(container.querySelector('.project-bullet')?.textContent).toBe('Cut run time');
  });
});
