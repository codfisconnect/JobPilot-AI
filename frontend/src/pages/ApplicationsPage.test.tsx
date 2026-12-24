import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

const apps = [
  {
    id: 'a1', candidateProfileId: 'c1', jobId: 'j1', status: 'APPLIED',
    appliedAt: '2026-12-20T00:00:00.000Z', createdAt: '2026-12-20T00:00:00.000Z',
    updatedAt: '2026-12-20T00:00:00.000Z',
    job: { id: 'j1', title: 'QA Engineer', description: '', location: 'Chennai', sourceType: 'WORKDAY', applicationUrl: 'https://example.com/apply', company: { id: 'co1', name: 'Acme' } },
    _count: { notes: 2, reminders: 0, statusHistory: 1 }
  },
  {
    id: 'a2', candidateProfileId: 'c1', jobId: 'j2', status: 'HR_SCREEN',
    appliedAt: '2026-12-18T00:00:00.000Z', createdAt: '2026-12-18T00:00:00.000Z',
    updatedAt: '2026-12-18T00:00:00.000Z',
    job: { id: 'j2', title: 'SDET', description: '', location: 'Bengaluru', sourceType: 'EMPLOYER', company: { id: 'co2', name: 'Beta' } },
    _count: { notes: 0, reminders: 0, statusHistory: 2 }
  },
  {
    id: 'a3', candidateProfileId: 'c1', jobId: 'j3', status: 'SAVED',
    appliedAt: null, createdAt: '2026-12-22T00:00:00.000Z',
    updatedAt: '2026-12-22T00:00:00.000Z',
    job: { id: 'j3', title: 'Tester', description: '', location: 'Pune', sourceType: 'GREENHOUSE', applicationUrl: 'https://example.com/j3', company: { id: 'co3', name: 'Gamma' } },
    _count: { notes: 0, reminders: 0, statusHistory: 0 }
  }
];

const listApplications = vi.fn();
const getApplicationStats = vi.fn();

vi.mock('../api/client', () => ({
  apiClient: {
    listApplications: (...args: any[]) => listApplications(...args),
    getApplicationStats: (...args: any[]) => getApplicationStats(...args),
    updateApplicationStatus: vi.fn()
  }
}));
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ isAuthenticated: true, isLoading: false })
}));
vi.mock('./ApplicationDetailPage', () => ({
  ApplicationDetailPage: () => <div>Detail</div>
}));

import { ApplicationsPage } from './ApplicationsPage';
import { matchesGroup, nextStepFor } from '../components/applications/applicationGroups';

describe('application groups', () => {
  it('groups interview stages together', () => {
    expect(matchesGroup('HR_SCREEN', 'INTERVIEW')).toBe(true);
    expect(matchesGroup('TECHNICAL', 'INTERVIEW')).toBe(true);
    expect(matchesGroup('APPLIED', 'INTERVIEW')).toBe(false);
    expect(matchesGroup('VIEWED', 'SAVED_VIEWED')).toBe(true);
    expect(matchesGroup('HIRED', 'OFFER')).toBe(true);
  });

  it('next step in simple words', () => {
    expect(nextStepFor('APPLIED', true)).toMatch(/Waiting for company reply/);
    expect(nextStepFor('HR_SCREEN', false)).toMatch(/Prepare for the HR call/);
    expect(nextStepFor('SAVED', true)).toMatch(/Apply on the company site/);
  });
});

describe('ApplicationsPage useful redesign', () => {
  beforeEach(() => {
    listApplications.mockResolvedValue({ data: apps, pagination: {} });
    getApplicationStats.mockResolvedValue({
      total: 3, active: 3, saved: 1, readyToApply: 0, applied: 1, shortlisted: 0,
      assessment: 0, hrScreen: 1, technical: 0, finalRound: 0, interviewsTotal: 1,
      offers: 0, hired: 0, rejected: 0, withdrawn: 0, conversionRate: 0, responseRate: 0
    });
  });

  it('simple title, compact strip, list with next step, no heavy words', async () => {
    render(<ApplicationsPage onNavigate={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'My Applications' })).toBeInTheDocument();
    expect(screen.getByText(/Jobs you applied to/)).toBeInTheDocument();
    expect(await screen.findByText('QA Engineer')).toBeInTheDocument();
    expect(screen.getByText(/Waiting for company reply/)).toBeInTheDocument();
    expect(screen.getByText(/Applied on company site/)).toBeInTheDocument();
    expect(screen.getByText(/Prepare for the HR call/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Notes \(2\)/ })).toBeInTheDocument();
    expect(screen.queryByText(/Intelligence|Pipeline|progression|tailored|Total Tracked/i)).not.toBeInTheDocument();
  });

  it('chip filter shows only interview jobs', async () => {
    render(<ApplicationsPage onNavigate={vi.fn()} />);
    await screen.findByText('QA Engineer');
    fireEvent.click(screen.getByRole('button', { name: /Interview \(1\)/ }));
    expect(screen.getByText('SDET')).toBeInTheDocument();
    expect(screen.queryByText('QA Engineer')).not.toBeInTheDocument();
  });

  it('empty state is useful', async () => {
    listApplications.mockResolvedValue({ data: [], pagination: {} });
    render(<ApplicationsPage onNavigate={vi.fn()} />);
    expect(await screen.findByText('No applications yet')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Find jobs' }).length).toBeGreaterThan(0);
  });
});
