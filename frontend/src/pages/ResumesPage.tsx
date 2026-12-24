import React from 'react';
import { ResumeUploadManager } from '../components/profile/ResumeUploadManager';
import { useApp } from '../context/AppContext';
import { apiClient } from '../api/client';
import './ResumeStudioPage.css';

interface ResumesPageProps {
  onNavigate?: (tab: string, contextId?: string) => void;
}

export const ResumesPage: React.FC<ResumesPageProps> = () => {
  const { refreshCandidates } = useApp();

  const handleProfileUpdated = () => {
    apiClient.getCandidateProfile(true).catch(() => {});
    refreshCandidates();
  };

  return (
    <div className="resumes-page" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div>
        <h2 style={{ fontSize: '1.25rem', fontWeight: 700, color: 'var(--text-primary)' }}>
          My Resumes
        </h2>
        <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
          Upload your resume and check the details.
        </p>
      </div>

      <ResumeUploadManager onProfileUpdated={handleProfileUpdated} />
    </div>
  );
};
