import React, { useState, lazy, Suspense } from 'react';
import { useAuth } from '../../context/AuthContext';
import { AdminLayout } from '../../layouts/AdminLayout';
import { Spinner } from '../../components/common/Spinner';
const AdminDashboardOverview = lazy(() => import('./AdminDashboardOverview').then(m => ({ default: m.AdminDashboardOverview })));
const AdminCandidates = lazy(() => import('./AdminCandidates').then(m => ({ default: m.AdminCandidates })));
const AdminJobs = lazy(() => import('./AdminJobs').then(m => ({ default: m.AdminJobs })));
const AdminApplications = lazy(() => import('./AdminApplications').then(m => ({ default: m.AdminApplications })));
const AdminEmployers = lazy(() => import('./AdminEmployers').then(m => ({ default: m.AdminEmployers })));
const AdminPayments = lazy(() => import('./AdminPayments').then(m => ({ default: m.AdminPayments })));
const AdminHealth = lazy(() => import('./AdminHealth').then(m => ({ default: m.AdminHealth })));
const AdminJobSources = lazy(() => import('./AdminJobSources').then(m => ({ default: m.AdminJobSources })));
import { ShieldAlert, ArrowLeft } from 'lucide-react';

interface AdminRootProps {
  onExitAdmin: () => void;
  initialSection?: string;
}

export const AdminRoot: React.FC<AdminRootProps> = ({ onExitAdmin, initialSection = 'dashboard' }) => {
  const { user, isAuthenticated, isLoading } = useAuth();
  const [activeSection, setActiveSection] = useState(initialSection);
  const [selectedCompanyFilter, setSelectedCompanyFilter] = useState<string | undefined>(undefined);
  const [selectedSourceId, setSelectedSourceId] = useState<string | undefined>(undefined);

  // Sync if initialSection changes from URL navigation
  React.useEffect(() => {
    if (initialSection) {
      setActiveSection(initialSection);
    }
  }, [initialSection]);

  const navigateToSection = (section: string, meta?: { company?: string; sourceId?: string }) => {
    setActiveSection(section);
    if (meta?.company) setSelectedCompanyFilter(meta.company);
    if (meta?.sourceId) setSelectedSourceId(meta.sourceId);

    const path = section === 'dashboard' ? '/admin' : `/admin/${section === 'health' ? 'system' : section}`;
    if (window.location.pathname !== path) {
      window.history.pushState({}, '', path);
    }
  };

  if (isLoading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', background: 'var(--bg-canvas)' }}>
        <p style={{ color: 'var(--text-secondary)' }}>Verifying administrative credentials...</p>
      </div>
    );
  }

  // Strict Client-Side Role Guard + Backend Enforced JWT
  if (!isAuthenticated || user?.role !== 'ADMIN') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', padding: '24px', background: 'var(--bg-canvas)', textAlign: 'center', gap: '16px' }}>
        <div style={{ width: '64px', height: '64px', borderRadius: '50%', background: 'rgba(239, 68, 68, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#dc2626' }}>
          <ShieldAlert size={36} />
        </div>
        <h1 style={{ fontSize: '1.75rem', fontWeight: 800 }}>403 - Restricted Admin Area</h1>
        <p style={{ color: 'var(--text-secondary)', maxWidth: '480px' }}>
          Access to the Pilot Mama Platform Admin Dashboard is restricted to verified administrators. Your current account role ({user?.role || 'Unauthenticated'}) is not authorized.
        </p>
        <div style={{ display: 'flex', gap: '12px', marginTop: '8px' }}>
          <button
            onClick={() => {
              window.history.pushState({}, '', '/admin/login');
              window.dispatchEvent(new PopStateEvent('popstate'));
            }}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '10px 20px', borderRadius: '8px', background: '#171717', color: '#fff', border: 'none', fontWeight: 600, cursor: 'pointer' }}
          >
            Admin Sign In
          </button>
          <button
            onClick={onExitAdmin}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '10px 20px', borderRadius: '8px', background: 'rgba(23, 23, 23, 0.04)', color: 'var(--text-primary)', border: 'none', fontWeight: 600, cursor: 'pointer' }}
          >
            <ArrowLeft size={16} /> Return to Main Application
          </button>
        </div>
      </div>
    );
  }

  return (
    <AdminLayout
      activeSection={activeSection}
      onSelectSection={section => navigateToSection(section)}
      onExitAdmin={onExitAdmin}
    >
      <Suspense fallback={<div className="loading-block"><Spinner size={28} label="Loading..." /></div>}>
      {activeSection === 'dashboard' && (
        <AdminDashboardOverview onNavigateSection={sec => navigateToSection(sec)} />
      )}
      {(activeSection === 'job-sources' || activeSection === 'job_sources' || activeSection === 'job-sources-bulk') && (
        <AdminJobSources
          onViewJobs={compName => navigateToSection('jobs', { company: compName })}
          preselectedSourceId={selectedSourceId}
          initialShowBulk={activeSection === 'job-sources-bulk'}
        />
      )}
      {activeSection === 'candidates' && <AdminCandidates />}
      {activeSection === 'jobs' && <AdminJobs initialCompanyFilter={selectedCompanyFilter} />}
      {activeSection === 'applications' && <AdminApplications />}
      {activeSection === 'employers' && <AdminEmployers />}
      {activeSection === 'payments' && <AdminPayments />}
      {(activeSection === 'health' || activeSection === 'system') && <AdminHealth />}
      </Suspense>
    </AdminLayout>
  );
};
