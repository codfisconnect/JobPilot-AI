import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { apiClient } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { ApplicationItem, ApplicationStatus, ApplicationStats } from '../types/applications';
import { ApplicationCard } from '../components/applications/ApplicationCard';
import { ApplicationFilters } from '../components/applications/ApplicationFilters';
import { ApplicationStatsWidget } from '../components/applications/ApplicationStats';
import { StatusUpdateModal } from '../components/applications/StatusUpdateModal';
import {
  APPLICATION_GROUPS,
  ApplicationGroup,
  matchesGroup
} from '../components/applications/applicationGroups';
import { ApplicationDetailPage } from './ApplicationDetailPage';
import { AlertCircle, RefreshCw } from 'lucide-react';
import './ApplicationsPage.css';

interface ApplicationsPageProps {
  onNavigate: (tab: string, contextId?: string) => void;
  preselectedAppId?: string;
}

export const ApplicationsPage: React.FC<ApplicationsPageProps> = ({
  onNavigate,
  preselectedAppId
}) => {
  const { isLoading: isAuthLoading } = useAuth();
  const [applications, setApplications] = useState<ApplicationItem[]>([]);
  const [stats, setStats] = useState<ApplicationStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedAppId, setSelectedAppId] = useState<string | null>(preselectedAppId || null);
  const [search, setSearch] = useState('');
  const [group, setGroup] = useState<ApplicationGroup>('ALL');
  const [modalApp, setModalApp] = useState<ApplicationItem | null>(null);

  const fetchApplicationsData = useCallback(async () => {
    if (isAuthLoading) return;
    try {
      setLoading(true);
      setError(null);
      const [appsResult, statsResult] = await Promise.all([
        apiClient.listApplications({ page: 1, pageSize: 100 }),
        apiClient.getApplicationStats()
      ]);
      setApplications(appsResult.data || []);
      setStats(statsResult);
    } catch (err: any) {
      setError(err?.message || 'Could not load your applications. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [isAuthLoading]);

  useEffect(() => {
    if (!isAuthLoading) fetchApplicationsData();
  }, [isAuthLoading, fetchApplicationsData]);

  useEffect(() => {
    if (preselectedAppId) setSelectedAppId(preselectedAppId);
  }, [preselectedAppId]);

  const handleStatusUpdate = async (newStatus: ApplicationStatus, reason?: string) => {
    if (!modalApp) return;
    await apiClient.updateApplicationStatus(modalApp.id, newStatus, reason);
    await fetchApplicationsData();
  };

  const counts = useMemo(() => {
    const result: Partial<Record<ApplicationGroup, number>> = {};
    for (const g of APPLICATION_GROUPS) {
      result[g.value] = applications.filter(app => matchesGroup(app.status, g.value)).length;
    }
    return result;
  }, [applications]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return applications.filter(app => {
      if (!matchesGroup(app.status, group)) return false;
      if (!q) return true;
      const haystack = `${app.job?.title || ''} ${app.job?.company?.name || ''} ${app.job?.location || ''}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [applications, group, search]);

  if (selectedAppId) {
    return (
      <ApplicationDetailPage
        applicationId={selectedAppId}
        onBack={() => {
          setSelectedAppId(null);
          fetchApplicationsData();
        }}
        onNavigateToJob={jobId => onNavigate('jobs', jobId)}
      />
    );
  }

  const filtering = group !== 'ALL' || search.trim() !== '';

  return (
    <div className="applications-page-container">
      <div className="applications-page-header">
        <div>
          <h1 className="applications-title">My Applications</h1>
          <p className="applications-subtitle">
            Jobs you applied to. See what happened and what to do next.
          </p>
        </div>
        <div className="header-links">
          <button type="button" className="header-link" onClick={() => onNavigate('saved-jobs')}>
            Saved jobs
          </button>
          <button type="button" className="header-link" onClick={() => onNavigate('jobs')}>
            Find jobs
          </button>
        </div>
      </div>

      <ApplicationStatsWidget
        stats={stats}
        loading={loading}
        activeGroup={group}
        onSelectGroup={setGroup}
      />

      <ApplicationFilters
        search={search}
        onSearchChange={setSearch}
        group={group}
        onGroupChange={setGroup}
        counts={counts}
        onRefresh={fetchApplicationsData}
        loading={loading}
      />

      {loading ? (
        <div className="applications-state">
          <RefreshCw size={24} className="spin" />
          <p>Loading your applications…</p>
        </div>
      ) : error ? (
        <div className="applications-state">
          <AlertCircle size={28} />
          <h3>Could not load applications</h3>
          <p>{error}</p>
          <button className="applications-primary-btn" onClick={fetchApplicationsData}>
            Try again
          </button>
        </div>
      ) : applications.length === 0 ? (
        <div className="applications-state">
          <h3>No applications yet</h3>
          <p>When you apply to a job, it will show here. You can see its status and next step.</p>
          <button className="applications-primary-btn" onClick={() => onNavigate('jobs')}>
            Find jobs
          </button>
        </div>
      ) : visible.length === 0 ? (
        <div className="applications-state">
          <h3>Nothing here</h3>
          <p>
            {filtering
              ? 'No applications match this filter. Try “All”.'
              : 'No applications to show.'}
          </p>
          {filtering && (
            <button
              className="applications-primary-btn"
              onClick={() => {
                setGroup('ALL');
                setSearch('');
              }}
            >
              Show all
            </button>
          )}
        </div>
      ) : (
        <div className="applications-cards-grid">
          {visible.map(app => (
            <ApplicationCard
              key={app.id}
              application={app}
              onClick={() => setSelectedAppId(app.id)}
              onViewJob={() => onNavigate('jobs', app.jobId)}
              onStatusClick={e => {
                e.stopPropagation();
                setModalApp(app);
              }}
            />
          ))}
        </div>
      )}

      {modalApp && (
        <StatusUpdateModal
          isOpen={Boolean(modalApp)}
          onClose={() => setModalApp(null)}
          currentStatus={modalApp.status}
          onUpdateStatus={handleStatusUpdate}
        />
      )}
    </div>
  );
};
