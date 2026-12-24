import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  getRecommendedJobs: vi.fn(),
  getCanonicalJobs: vi.fn(),
  getCanonicalJobById: vi.fn(),
  listCompanies: vi.fn()
}));

vi.mock('../api/client', () => ({ apiClient: mocks }));
vi.mock('../api/index', () => ({ api: { parseJob: vi.fn(), extractJobUrl: vi.fn() } }));
vi.mock('../context/AppContext', () => {
  const value = { activeCandidate: { id: 'cand-1' }, showToast: vi.fn() };
  return { useApp: () => value };
});
vi.mock('../components/jobs/JobCard', () => ({
  JobCard: ({ job, onApply }: any) => (
    <div>
      <span>{job.title}</span>
      <button onClick={() => onApply(job)}>Apply to {job.title}</button>
    </div>
  )
}));
vi.mock('../components/jobs/ExternalApplyModal', () => ({
  ExternalApplyModal: ({ job, isOpen }: any) =>
    isOpen ? <div>External apply: {job.title}</div> : null
}));
vi.mock('../components/jobs/InternalApplyModal', () => ({
  InternalApplyModal: ({ job, isOpen }: any) =>
    isOpen ? <div>Internal apply: {job.title}</div> : null
}));
vi.mock('../components/jobs/JobDetailModal', () => ({ JobDetailModal: () => null }));

import { JobsPage } from './JobsPage';

const externalJob = {
  id: 'job-ext',
  title: 'Ingested Engineer',
  applicationType: 'EXTERNAL',
  externalApplyUrl: 'https://example.com/apply',
  company: { id: 'c1', name: 'Acme' },
  skills: []
};
const internalJob = {
  id: 'job-int',
  title: 'Employer Designer',
  applicationType: 'INTERNAL',
  company: { id: 'c2', name: 'Beta' },
  skills: []
};

describe('JobsPage render + applicationType routing', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listCompanies.mockResolvedValue([]);
    mocks.getRecommendedJobs.mockResolvedValue({
      data: [externalJob, internalJob],
      pagination: { page: 1, totalPages: 1, total: 2 },
      profileState: 'COMPLETE'
    });
    mocks.getCanonicalJobById.mockImplementation(async (id: string) => ({
      data: id === externalJob.id ? externalJob : internalJob
    }));
  });

  it('renders jobs returned by the API', async () => {
    render(<JobsPage />);
    expect(await screen.findByText('Ingested Engineer')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Jobs' })).toBeInTheDocument();
    expect(screen.queryByText(/Personalized Job Discovery|Curated opportunities/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Add a job/ })).toBeInTheDocument();
    expect(screen.getByText('Employer Designer')).toBeInTheDocument();
  });

  it('routes EXTERNAL jobs to the external apply modal', async () => {
    render(<JobsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Apply to Ingested Engineer' }));
    expect(await screen.findByText('External apply: Ingested Engineer')).toBeInTheDocument();
    expect(screen.queryByText(/Internal apply:/)).not.toBeInTheDocument();
  });

  it('routes INTERNAL jobs to the internal apply modal', async () => {
    render(<JobsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Apply to Employer Designer' }));
    expect(await screen.findByText('Internal apply: Employer Designer')).toBeInTheDocument();
    expect(screen.queryByText(/External apply:/)).not.toBeInTheDocument();
  });
});
