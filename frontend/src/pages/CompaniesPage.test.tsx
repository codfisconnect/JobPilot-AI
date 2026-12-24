import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  searchCompanies: vi.fn(),
  getCompanyById: vi.fn(),
  getCanonicalJobs: vi.fn()
}));
vi.mock('../api/client', () => ({ apiClient: mocks }));

import { CompaniesPage } from './CompaniesPage';

describe('CompaniesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.searchCompanies.mockResolvedValue({
      data: [
        { id: 'c1', name: 'Acme Corp', industry: 'SaaS', country: 'India', activeJobCount: 3 },
        { id: 'c2', name: 'Beta Labs', industry: 'Fintech', country: 'India', activeJobCount: 1 }
      ],
      pagination: { page: 1, totalPages: 1, total: 2 }
    });
  });

  it('renders companies with active job counts', async () => {
    render(<CompaniesPage />);
    expect(await screen.findByText('Acme Corp')).toBeInTheDocument();
    expect(screen.getByText('Beta Labs')).toBeInTheDocument();
    expect(screen.getByText(/3 active jobs/)).toBeInTheDocument();
    expect(mocks.searchCompanies).toHaveBeenCalled();
  });

  it('shows an error state when the API fails', async () => {
    mocks.searchCompanies.mockRejectedValue(new Error('Network down'));
    render(<CompaniesPage />);
    expect(await screen.findByText(/Network down|Unable to load companies/)).toBeInTheDocument();
  });
});
