import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('../../api/index', () => ({
  api: { getCompanyReviews: vi.fn().mockResolvedValue([]), trackExternal: vi.fn(), submitCompanyReview: vi.fn() }
}));
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('../../context/AppContext', () => ({
  useApp: () => ({ activeCandidate: { id: 'c1', location: 'Chennai' }, showToast: vi.fn() })
}));
vi.mock('./InternalApplyModal', () => ({ InternalApplyModal: () => null }));
vi.mock('./ExternalApplyModal', () => ({ ExternalApplyModal: () => null }));

import { NaukriJobDetail } from './NaukriJobDetail';

const externalJob = {
  id: 'job-1',
  title: 'Group SDE I - P&T Systems',
  company: { name: 'DP World' },
  applicationType: 'EXTERNAL',
  applicationUrl: 'https://example.com/apply',
  location: 'India',
  employmentType: 'FULL_TIME',
  remoteType: 'ON_SITE',
  sourcePublishedAt: '2026-12-24T00:00:00.000Z',
  description: 'Build supply chain systems.'
};

describe('NaukriJobDetail compact, real data only', () => {
  it('shows title once, humanised type, no invented rating/applicants/salary', async () => {
    render(<NaukriJobDetail job={externalJob} />);
    expect(screen.getAllByText('Group SDE I - P&T Systems')).toHaveLength(1);
    expect(screen.getByText('DP World')).toBeInTheDocument();
    expect(screen.getByText(/Full Time · On Site/)).toBeInTheDocument();
    expect(screen.queryByText(/4\.2/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Verified Recruiter/)).not.toBeInTheDocument();
    expect(screen.queryByText(/42/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Compensation not specified/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Aggregated External Job/)).not.toBeInTheDocument();
    expect(screen.queryByText(/FULL_TIME|ON_SITE/)).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Apply on company site/ }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: /Save/ })[0]).toBeInTheDocument();
  });
});
