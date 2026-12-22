import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { EMPLOYER_STAGE_OPTIONS } from '../types/employer';

const mocks = vi.hoisted(() => ({
  getEmployerOrg: vi.fn(),
  getEmployerDashboard: vi.fn(),
  getEmployerJobs: vi.fn(),
  getJobApplicants: vi.fn(),
  updateApplicantStage: vi.fn()
}));
vi.mock('../api/client', () => ({ apiClient: mocks }));

import { EmployerPage } from './EmployerPage';

describe('employer stage dropdown', () => {
  it('stage values match the backend EmployerApplicationStage enum', () => {
    expect(EMPLOYER_STAGE_OPTIONS.map(o => o.value)).toEqual([
      'NEW',
      'SCREENING',
      'INTERVIEW',
      'OFFER',
      'HIRED',
      'REJECTED',
      'ARCHIVED'
    ]);
    expect(EMPLOYER_STAGE_OPTIONS.find(o => o.value === 'SCREENING')?.label).toBe('Shortlisted');
    expect(EMPLOYER_STAGE_OPTIONS.find(o => o.value === 'INTERVIEW')?.label).toBe(
      'Called for Interview'
    );
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getEmployerOrg.mockResolvedValue({
      data: {
        organization: { id: 'org-1', name: 'Acme', verificationStatus: 'VERIFIED' },
        currentMember: { id: 'm1', role: 'OWNER' }
      }
    });
    mocks.getEmployerDashboard.mockResolvedValue({
      data: { jobs: { total: 1, active: 1, draft: 0, closed: 0 }, applicants: { total: 1, new: 1 } }
    });
    mocks.getEmployerJobs.mockResolvedValue({
      data: [
        {
          id: 'job-1',
          title: 'Engineer',
          location: 'Bangalore',
          organizationJobStatus: 'PUBLISHED',
          status: 'ACTIVE',
          _count: { applications: 1 }
        }
      ]
    });
    mocks.getJobApplicants.mockResolvedValue({
      data: [
        {
          id: 'app-1',
          candidateProfile: { fullName: 'Asha Rao', email: 'asha@example.com', headline: 'QA' },
          resumeVersion: { versionName: 'Master Resume' },
          customAnswers: {},
          reviews: [{ stage: 'NEW' }],
          appliedAt: '2026-12-20T00:00:00.000Z'
        }
      ]
    });
    mocks.updateApplicantStage.mockResolvedValue({ success: true, data: {} });
  });

  it('renders stage options and sends the enum value on change', async () => {
    render(<EmployerPage />);
    fireEvent.click(await screen.findByRole('button', { name: /View Pipeline/ }));
    expect(await screen.findByText('Asha Rao')).toBeInTheDocument();

    const select = screen.getByDisplayValue('New (Applied)') as HTMLSelectElement;
    const optionValues = within(select)
      .getAllByRole('option')
      .map(o => (o as HTMLOptionElement).value);
    expect(optionValues).toEqual(EMPLOYER_STAGE_OPTIONS.map(o => o.value));

    fireEvent.change(select, { target: { value: 'SCREENING' } });
    expect(mocks.updateApplicantStage).toHaveBeenCalledWith('app-1', { stage: 'SCREENING' });
    expect(await screen.findByText(/Candidate moved to SCREENING/)).toBeInTheDocument();
  });
});
