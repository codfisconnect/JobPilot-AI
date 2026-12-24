import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('../components/profile/ResumeUploadManager', () => ({
  ResumeUploadManager: () => <div>Upload box</div>
}));
vi.mock('../context/AppContext', () => ({ useApp: () => ({ refreshCandidates: vi.fn() }) }));
vi.mock('../api/client', () => ({ apiClient: { getCandidateProfile: vi.fn() } }));

import { ResumesPage } from './ResumesPage';

describe('ResumesPage compact', () => {
  it('simple title, upload first, no feature cards or heavy words', () => {
    render(<ResumesPage />);
    expect(screen.getByRole('heading', { name: 'My Resume' })).toBeInTheDocument();
    expect(screen.getByText('Upload box')).toBeInTheDocument();
    expect(screen.queryByText(/Vault|canonical|immutable|Zero-Fabrication/i)).not.toBeInTheDocument();
  });
});
