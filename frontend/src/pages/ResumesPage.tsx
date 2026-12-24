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
    <div className="resumes-page" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <div>
        <h2 style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>
          My Resume
        </h2>
        <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
          Upload your resume. We read it and fill your profile — you check everything before it is saved.
        </p>
      </div>

      <ResumeUploadManager onProfileUpdated={handleProfileUpdated} />
    </div>
  );
};
