import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const parsed = vi.hoisted(() => ({
  needsReview: true,
  reviewReasons: ['Candidate location could not be identified with certainty'],
  parseConfidence: 72,
  personalInfo: { fullName: 'Test Person', email: 't@example.com', phone: '123', location: '' },
  summary: 'Summary text',
  experience: [{ jobTitle: 'SDET', company: 'Acme', duration: '2 years', responsibilities: ['Built tests', 'Ran CI'] }],
  projects: [{
    name: 'EasyJet Airlines Inc.',
    description: 'Worked on booking workflows.\n• Flight search\n• Seat selection\n• Payments',
  }],
  education: [{ degree: 'B.E.', institution: 'ABC College', endDate: '2015' }],
  skills: [{ name: 'Playwright' }],
}));

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ isAuthenticated: true, isLoading: false }),
}));
vi.mock('../../api/client', () => ({
  apiClient: {
    listResumes: async () => ([
      { id: 'r1', title: 'resume.pdf', status: 'PARSED', uploadedAt: '2026-12-24', fileSize: 1024, versions: [] },
    ]),
    parseResume: async () => parsed,
    getApiUrl: () => 'http://localhost',
  },
}));

import { ResumeUploadManager, renderDescriptionBlocks, simpleReviewReason } from './ResumeUploadManager';

describe('resume review modal helpers', () => {
  it('bullet lines render as a bullet list, paragraphs stay paragraphs', () => {
    const { container } = render(<>{renderDescriptionBlocks(parsed.projects[0].description)}</>);
    expect(container.querySelector('p')?.textContent).toContain('booking workflows');
    const items = [...container.querySelectorAll('li')].map(li => li.textContent);
    expect(items).toEqual(['Flight search', 'Seat selection', 'Payments']);
  });

  it('review reasons become plain language', () => {
    expect(simpleReviewReason('Candidate location could not be identified with certainty'))
      .toBe('We could not find your location. Please add it.');
  });
});

describe('resume review modal layout', () => {
  it('compact header, no duplicate chips, one-row footer, warning only on contact step', async () => {
    render(<ResumeUploadManager />);
    fireEvent.click(await screen.findByRole('button', { name: /Check parsed details/ }, { timeout: 5000 }));
    await screen.findByRole('heading', { name: 'Check resume details' });

    // No duplicate metric chips / jargon
    expect(screen.queryByText(/Experience:/)).not.toBeInTheDocument();
    expect(screen.queryByText(/identified with certainty/)).not.toBeInTheDocument();
    // Simple warning on contact step
    expect(screen.getByText('We could not find your location. Please add it.')).toBeInTheDocument();
    // Footer: Step + Next, no stacked Close
    expect(screen.getByText('Step 1 of 7')).toBeInTheDocument();
    expect(screen.getByText('Next →')).toBeInTheDocument();
    expect(screen.queryByText('Close')).not.toBeInTheDocument();

    // Go to Projects (step 4): location warning gone, bullets are a list
    fireEvent.click(screen.getByText('Projects (1)'));
    await waitFor(() => expect(screen.getByText('Step 4 of 7')).toBeInTheDocument());
    expect(screen.queryByText('We could not find your location. Please add it.')).not.toBeInTheDocument();
    expect(screen.getByText('Flight search').tagName).toBe('LI');
    expect(screen.getByText('Back')).toBeInTheDocument();
  });
});
