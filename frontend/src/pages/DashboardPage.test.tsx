import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  getCanonicalJobs: vi.fn(),
  getRecommendedJobs: vi.fn(),
  getCandidateProfile: vi.fn(),
  listResumes: vi.fn(),
  listApplications: vi.fn(),
  createApplication: vi.fn(),
}));

vi.mock('../api/client', () => ({ apiClient: mocks }));
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u1', candidateProfile: { fullName: 'SYED SALMAN A' } },
  }),
}));
vi.mock('../context/AppContext', () => ({
  useApp: () => ({ activeCandidate: { name: 'SYED SALMAN A' } }),
}));

import { DashboardPage } from './DashboardPage';

const latestJob = {
  id: 'job-1',
  title: 'Latest Engineer',
  company: { name: 'Acme' },
  location: 'Chennai',
  remoteType: 'ON_SITE',
  employmentType: 'FULL_TIME',
  postedAt: new Date().toISOString(),
};
const recommendedJob = { ...latestJob, id: 'job-2', title: 'Recommended Engineer' };

const fullProfile = {
  fullName: 'SYED SALMAN A',
  email: 'a@example.com',
  headline: 'Engineer',
  summary: 'Summary',
  experiences: [{}],
  skills: [{ name: 'React' }],
  educations: [{}],
  certifications: [{}],
};

describe('DashboardPage jobs-first home', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getCanonicalJobs.mockResolvedValue({ data: [latestJob] });
    mocks.getRecommendedJobs.mockResolvedValue({ data: [recommendedJob] });
    mocks.getCandidateProfile.mockResolvedValue(fullProfile);
    mocks.listResumes.mockResolvedValue([{ id: 'r1', isMaster: true, originalFilename: 'cv.pdf' }]);
    mocks.listApplications.mockResolvedValue([
      { status: 'APPLIED', applicationType: 'INTERNAL' },
      { status: 'SAVED', applicationType: 'EXTERNAL' },
    ]);
  });

  it('shows first name only, 4 compact tiles, latest jobs before supporting tiles, recommended below latest', async () => {
    const { container } = render(<DashboardPage onNavigate={vi.fn()} />);

    expect(await screen.findByText('Latest Engineer')).toBeTruthy();
    expect(await screen.findByText('Recommended Engineer')).toBeTruthy();

    // Compact greeting: first name, not the full ALL-CAPS name
    expect(screen.getByText('Syed')).toBeTruthy();
    expect(screen.queryByText('SYED SALMAN A')).toBeNull();

    // Exactly 4 status tiles (was 8 large stat cards)
    expect(container.querySelectorAll('.dash-status-tile')).toHaveLength(4);
    expect(container.querySelectorAll('.dash-metric-pill-card')).toHaveLength(0);

    // Demoted counts still reachable in the secondary row
    expect(screen.getByText('Saved 1')).toBeTruthy();
    expect(screen.getByText('Internal 1')).toBeTruthy();
    expect(screen.getAllByText('Companies')).toHaveLength(2); // secondary row + mini tile

    // Order: search -> strip -> Latest -> Recommended -> supporting tiles
    const text = container.textContent || '';
    const latestIdx = text.indexOf('Latest Opportunities');
    const recommendedIdx = text.indexOf('Recommended for you');
    const profileTileIdx = text.indexOf('Skill Gaps');
    expect(latestIdx).toBeGreaterThan(-1);
    expect(recommendedIdx).toBeGreaterThan(latestIdx);
    expect(profileTileIdx).toBeGreaterThan(recommendedIdx);

    // Bottom shortcuts are compact mini tiles with simple words,
    // not the old big bento cards
    expect(container.querySelectorAll('.dash-mini-tile')).toHaveLength(7);
    expect(container.querySelectorAll('.bento-tile-profile, .bento-tile-resume')).toHaveLength(0);
    expect(screen.queryByText('Profile Readiness')).toBeNull();
    expect(screen.queryByText('Resume Vault')).toBeNull();
    expect(screen.queryByText(/Canonical ATS/)).toBeNull();
    expect(screen.queryByText(/Impacts job match/)).toBeNull();
    for (const label of ['Profile', 'Resume', 'Applications', 'Saved', 'Skill Gaps', 'Interview Prep', 'Companies']) {
      expect(container.querySelector('.dash-mini-grid')?.textContent).toContain(label);
    }

    // No action banner when profile complete + resume ready
    expect(container.querySelector('.dash-action-banner')).toBeNull();
  });

  it('shows one resume action banner when no resume is uploaded', async () => {
    mocks.listResumes.mockResolvedValue([]);
    const { container } = render(<DashboardPage onNavigate={vi.fn()} />);

    expect(await screen.findByText('Upload your resume to apply faster')).toBeTruthy();
    expect(screen.getAllByText('Upload resume').length).toBeGreaterThan(0);
    expect(container.querySelectorAll('.dash-action-banner')).toHaveLength(1);
    // Jobs still come first, below the banner
    expect(await screen.findByText('Latest Engineer')).toBeTruthy();
  });
});
