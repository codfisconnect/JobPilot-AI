import React, { useEffect, useState } from 'react';
import { apiClient } from '../../api/client';
import {
  Search,
  Loader2,
  Filter,
  RefreshCw,
  ExternalLink,
  Briefcase,
  MapPin,
  Clock,
  Building,
  DollarSign,
  X,
  Eye,
  CheckCircle2
} from 'lucide-react';
import './AdminPages.css';

interface AdminJobsProps {
  initialCompanyFilter?: string;
}

export const AdminJobs: React.FC<AdminJobsProps> = ({ initialCompanyFilter }) => {
  const [jobs, setJobs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');
  const [companyFilter, setCompanyFilter] = useState(initialCompanyFilter || '');
  const [sourceFilter, setSourceFilter] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  // Staff-on-behalf creation (Source 3)
  const [showOnBehalf, setShowOnBehalf] = useState(false);
  const [employers, setEmployers] = useState<any[]>([]);
  const [obOrgId, setObOrgId] = useState('');
  const [obTitle, setObTitle] = useState('');
  const [obDesc, setObDesc] = useState('');
  const [obLocation, setObLocation] = useState('');
  const [obSkills, setObSkills] = useState('');
  const [obQuestions, setObQuestions] = useState('');
  const [obPublish, setObPublish] = useState(true);
  const [obSubmitting, setObSubmitting] = useState(false);
  const [obError, setObError] = useState<string | null>(null);
  const [obSuccess, setObSuccess] = useState<string | null>(null);

  const openOnBehalf = async () => {
    setShowOnBehalf(true);
    setObError(null);
    try {
      const res: any = await apiClient.getAdminEmployers({ page: 1, pageSize: 100 });
      const list = res?.data || [];
      setEmployers(list);
      if (list.length > 0 && !obOrgId) setObOrgId(list[0].id);
    } catch (err: any) {
      setObError(err.message || 'Could not load employer organisations');
    }
  };

  const handleCreateOnBehalf = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setObSubmitting(true);
      setObError(null);
      await apiClient.createAdminJobOnBehalf({
        organizationId: obOrgId,
        title: obTitle,
        description: obDesc,
        location: obLocation || undefined,
        requirements: obSkills.split(',').map(x => x.trim()).filter(Boolean),
        responsibilities: [obDesc],
        skills: obSkills.split(',').map(x => x.trim()).filter(Boolean),
        screeningQuestions: obQuestions.split(',').map(x => x.trim()).filter(Boolean),
        publish: obPublish
      });
      setObSuccess(`Job "${obTitle}" created on behalf of the employer (${obPublish ? 'published' : 'draft'}).`);
      setShowOnBehalf(false);
      setObTitle(''); setObDesc('');
      await loadJobs(1);
    } catch (err: any) {
      setObError(err.message || 'Failed to create job on behalf');
    } finally {
      setObSubmitting(false);
    }
  };

  const handleStaffLifecycle = async (jobId: string, action: 'publish' | 'pause' | 'close') => {
    try {
      await apiClient.adminJobOnBehalfLifecycle(jobId, action);
      await loadJobs(page);
    } catch (err: any) {
      alert(err.message || 'Action failed');
    }
  };

  // Job Detail Modal State
  const [selectedJob, setSelectedJob] = useState<any | null>(null);
  const [loadingJobDetail, setLoadingJobDetail] = useState(false);

  const loadJobs = async (
    targetPage = 1,
    searchQuery = search,
    statusFilter = status,
    company = companyFilter,
    source = sourceFilter
  ) => {
    try {
      setLoading(true);
      const res = await apiClient.getAdminJobs({
        page: targetPage,
        pageSize: 15,
        search: searchQuery || undefined,
        status: statusFilter !== 'ALL' ? statusFilter : undefined,
        company: company || undefined,
        source: source || undefined
      });
      setJobs(res.data || []);
      if (res.pagination) {
        setPage(res.pagination.page);
        setTotalPages(res.pagination.totalPages);
        setTotalCount(res.pagination.total);
      }
    } catch (err: any) {
      console.error('Failed to load admin jobs:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadJobs(1);
  }, [status, companyFilter, sourceFilter]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    loadJobs(1, search, status, companyFilter, sourceFilter);
  };

  const handleViewJobDetail = async (jobId: string) => {
    try {
      setLoadingJobDetail(true);
      const res = await apiClient.getAdminJobDetail(jobId);
      setSelectedJob(res.data || res);
    } catch (err: any) {
      console.error('Failed to load job detail:', err);
    } finally {
      setLoadingJobDetail(false);
    }
  };

  const formatRelativeTime = (dateStr?: string) => {
    if (!dateStr) return 'Never';
    const diffMs = Date.now() - new Date(dateStr).getTime();
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    return `${days}d ago`;
  };

  return (
    <div className="admin-page-container">
      <div className="admin-page-header">
        <div>
          <h1 className="admin-page-title">Canonical Job Opportunities</h1>
          <p className="admin-page-desc">
            All jobs discovered, normalized, and persisted into the PostgreSQL production database.
          </p>
        </div>
        <button
          onClick={openOnBehalf}
          style={{ padding: '10px 16px', borderRadius: '8px', background: 'var(--accent-primary, #6366f1)', color: '#fff', border: 'none', fontWeight: 700, cursor: 'pointer' }}
        >
          + Create job on behalf of employer
        </button>
      </div>
      {obSuccess && (
        <div style={{ padding: '0.75rem 1rem', background: 'rgba(34,197,94,0.12)', color: '#4ade80', borderRadius: '8px', marginBottom: '1rem' }}>
          {obSuccess}
        </div>
      )}

      <div className="admin-table-container">
        <div className="admin-table-controls">
          <form onSubmit={handleSearch} className="admin-search-input-wrap">
            <Search className="admin-search-icon" size={16} />
            <input
              type="text"
              className="admin-search-input"
              placeholder="Search title, company, or location..."
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </form>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            <select
              className="admin-filter-select"
              value={status}
              onChange={e => setStatus(e.target.value)}
            >
              <option value="ALL">All Statuses</option>
              <option value="ACTIVE">ACTIVE</option>
              <option value="EXPIRED">EXPIRED</option>
              <option value="CLOSED">CLOSED</option>
            </select>

            <input
              type="text"
              placeholder="Filter by company..."
              value={companyFilter}
              onChange={e => setCompanyFilter(e.target.value)}
              style={{
                padding: '8px 12px',
                borderRadius: '8px',
                border: '1px solid var(--border-subtle, #334155)',
                background: '#0f172a',
                color: 'var(--text-primary, #f8fafc)',
                fontSize: '0.85rem',
                minWidth: '150px'
              }}
            />

            <input
              type="text"
              placeholder="Filter by source..."
              value={sourceFilter}
              onChange={e => setSourceFilter(e.target.value)}
              style={{
                padding: '8px 12px',
                borderRadius: '8px',
                border: '1px solid var(--border-subtle, #334155)',
                background: '#0f172a',
                color: 'var(--text-primary, #f8fafc)',
                fontSize: '0.85rem',
                minWidth: '140px'
              }}
            />

            <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
              Total: {totalCount} jobs
            </span>
          </div>
        </div>

        {loading ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '60px', gap: '12px' }}>
            <Loader2 className="animate-spin text-primary" size={24} />
            <span>Loading canonical jobs...</span>
          </div>
        ) : jobs.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '48px 24px', color: 'var(--text-secondary, #94a3b8)' }}>
            <Briefcase size={36} style={{ opacity: 0.4, marginBottom: '8px' }} />
            <p style={{ margin: 0 }}>No canonical jobs matching the current filters.</p>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="admin-data-table">
              <thead>
                <tr>
                  <th>Job Title</th>
                  <th>Company</th>
                  <th>Location / Mode</th>
                  <th>Source</th>
                  <th>Experience</th>
                  <th>Salary</th>
                  <th>Status</th>
                  <th>Posted</th>
                  <th>Last Synced</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map(job => (
                  <tr key={job.id} style={{ cursor: 'pointer' }} onClick={() => handleViewJobDetail(job.id)}>
                    <td>
                      <div style={{ fontWeight: 600, color: 'var(--text-primary, #f8fafc)' }}>
                        {job.title}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted, #64748b)' }}>
                        {job.externalJobId || 'ID: ' + job.id.slice(0, 8)}
                      </div>
                    </td>

                    <td>
                      <span style={{ fontWeight: 500, color: '#e2e8f0' }}>{job.companyName}</span>
                    </td>

                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.85rem', color: 'var(--text-secondary, #94a3b8)' }}>
                        <MapPin size={12} />
                        <span>{job.location || 'Not specified'}</span>
                      </div>
                      <span style={{ fontSize: '0.72rem', color: '#818cf8', fontWeight: 600 }}>
                        {job.remoteType || 'ONSITE'}
                      </span>
                    </td>

                    <td>
                      <span style={{ padding: '2px 6px', borderRadius: '4px', background: 'rgba(255,255,255,0.06)', fontSize: '0.75rem', fontWeight: 600 }}>
                        {job.createdVia === 'STAFF_ON_BEHALF' ? 'STAFF (on behalf)' : job.createdVia === 'EMPLOYER' ? 'EMPLOYER' : job.sourceType}
                      </span>
                    </td>

                    <td>
                      <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary, #94a3b8)' }}>
                        {job.experienceMin !== null && job.experienceMin !== undefined
                          ? `${job.experienceMin}${job.experienceMax ? `-${job.experienceMax}` : '+'} yrs`
                          : 'Not specified'}
                      </span>
                    </td>

                    <td>
                      <span style={{ fontSize: '0.85rem', color: '#4ade80' }}>
                        {job.salaryMin
                          ? `${job.salaryCurrency || '₹'} ${job.salaryMin.toLocaleString()}${job.salaryMax ? ` - ${job.salaryMax.toLocaleString()}` : ''}`
                          : 'Confidential'}
                      </span>
                    </td>

                    <td>
                      <span style={{
                        padding: '3px 8px',
                        borderRadius: '12px',
                        fontSize: '0.75rem',
                        fontWeight: 600,
                        background: job.status === 'ACTIVE' ? 'rgba(34, 197, 94, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                        color: job.status === 'ACTIVE' ? '#4ade80' : '#f87171'
                      }}>
                        {job.status}
                      </span>
                    </td>

                    <td>
                      <span style={{ fontSize: '0.8rem', color: 'var(--text-muted, #64748b)' }}>
                        {formatRelativeTime(job.postedAt || job.createdAt)}
                      </span>
                    </td>

                    <td>
                      <span style={{ fontSize: '0.8rem', color: 'var(--text-muted, #64748b)' }}>
                        {formatRelativeTime(job.lastSeenAt)}
                      </span>
                    </td>

                    <td>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleViewJobDetail(job.id);
                        }}
                        style={{ padding: '4px 8px', borderRadius: '4px', background: 'rgba(255,255,255,0.06)', border: '1px solid var(--border-subtle, #334155)', color: '#fff', fontSize: '0.78rem', cursor: 'pointer' }}
                      >
                        <Eye size={12} />
                      </button>
                      {job.createdVia === 'STAFF_ON_BEHALF' && (
                        <span style={{ display: 'inline-flex', gap: '4px', marginLeft: '6px' }}>
                          {job.organizationJobStatus !== 'PUBLISHED' && (
                            <button onClick={(e) => { e.stopPropagation(); handleStaffLifecycle(job.id, 'publish'); }} style={{ padding: '4px 8px', borderRadius: '4px', background: 'rgba(34,197,94,0.15)', color: '#4ade80', border: 'none', fontSize: '0.72rem', cursor: 'pointer' }}>Publish</button>
                          )}
                          {job.organizationJobStatus === 'PUBLISHED' && (
                            <button onClick={(e) => { e.stopPropagation(); handleStaffLifecycle(job.id, 'pause'); }} style={{ padding: '4px 8px', borderRadius: '4px', background: 'rgba(255,255,255,0.06)', color: '#fff', border: 'none', fontSize: '0.72rem', cursor: 'pointer' }}>Pause</button>
                          )}
                          {job.organizationJobStatus !== 'CLOSED' && (
                            <button onClick={(e) => { e.stopPropagation(); handleStaffLifecycle(job.id, 'close'); }} style={{ padding: '4px 8px', borderRadius: '4px', background: 'rgba(239,68,68,0.15)', color: '#f87171', border: 'none', fontSize: '0.72rem', cursor: 'pointer' }}>Close</button>
                          )}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Controls */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 20px', borderTop: '1px solid var(--border-subtle, #334155)', fontSize: '0.85rem' }}>
          <span style={{ color: 'var(--text-secondary, #94a3b8)' }}>Page {page} of {totalPages}</span>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              disabled={page <= 1}
              onClick={() => loadJobs(page - 1)}
              style={{ padding: '6px 12px', borderRadius: '6px', background: 'rgba(255,255,255,0.06)', border: '1px solid var(--border-subtle, #334155)', color: '#fff', cursor: page <= 1 ? 'not-allowed' : 'pointer', opacity: page <= 1 ? 0.5 : 1 }}
            >
              Previous
            </button>
            <button
              disabled={page >= totalPages}
              onClick={() => loadJobs(page + 1)}
              style={{ padding: '6px 12px', borderRadius: '6px', background: 'rgba(255,255,255,0.06)', border: '1px solid var(--border-subtle, #334155)', color: '#fff', cursor: page >= totalPages ? 'not-allowed' : 'pointer', opacity: page >= totalPages ? 0.5 : 1 }}
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* Create job on behalf of employer (Source 3) */}
      {showOnBehalf && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
          <div style={{ background: 'var(--bg-surface, #1e293b)', borderRadius: '12px', padding: '24px', maxWidth: '640px', width: '100%', maxHeight: '90vh', overflowY: 'auto' }}>
            <h2 style={{ marginTop: 0 }}>Create job on behalf of employer</h2>
            <p style={{ color: '#94a3b8', fontSize: '0.85rem' }}>
              Candidates will see the employer's branding and apply inside Pilot Mama. The posting is attributed to you as Pilot Mama staff.
            </p>
            {obError && <div style={{ color: '#f87171', marginBottom: '12px' }}>{obError}</div>}
            <form onSubmit={handleCreateOnBehalf} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <label>Employer organisation
                <select required value={obOrgId} onChange={e => setObOrgId(e.target.value)} style={{ display: 'block', width: '100%', padding: '10px', marginTop: '4px', borderRadius: '8px' }}>
                  <option value="">Select employer…</option>
                  {employers.map((org: any) => (
                    <option key={org.id} value={org.id}>{org.name}{org.verificationStatus ? ` (${org.verificationStatus})` : ''}</option>
                  ))}
                </select>
              </label>
              <label>Job title
                <input required value={obTitle} onChange={e => setObTitle(e.target.value)} style={{ display: 'block', width: '100%', padding: '10px', marginTop: '4px', borderRadius: '8px' }} />
              </label>
              <label>Location
                <input value={obLocation} onChange={e => setObLocation(e.target.value)} placeholder="Bengaluru, India" style={{ display: 'block', width: '100%', padding: '10px', marginTop: '4px', borderRadius: '8px' }} />
              </label>
              <label>Skills (comma-separated)
                <input value={obSkills} onChange={e => setObSkills(e.target.value)} style={{ display: 'block', width: '100%', padding: '10px', marginTop: '4px', borderRadius: '8px' }} />
              </label>
              <label>Screening questions (comma-separated)
                <input value={obQuestions} onChange={e => setObQuestions(e.target.value)} style={{ display: 'block', width: '100%', padding: '10px', marginTop: '4px', borderRadius: '8px' }} />
              </label>
              <label>Description
                <textarea required minLength={20} value={obDesc} onChange={e => setObDesc(e.target.value)} style={{ display: 'block', width: '100%', padding: '10px', marginTop: '4px', borderRadius: '8px', minHeight: '110px' }} />
              </label>
              <label style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <input type="checkbox" checked={obPublish} onChange={e => setObPublish(e.target.checked)} />
                Publish immediately (otherwise saved as draft)
              </label>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button type="button" onClick={() => setShowOnBehalf(false)} style={{ padding: '10px 16px', borderRadius: '8px', cursor: 'pointer' }}>Cancel</button>
                <button type="submit" disabled={obSubmitting || !obOrgId} style={{ padding: '10px 16px', borderRadius: '8px', background: 'var(--accent-primary, #6366f1)', color: '#fff', border: 'none', fontWeight: 700, cursor: 'pointer' }}>
                  {obSubmitting ? 'Creating…' : 'Create job'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Complete Normalized Job Detail Modal */}
      {selectedJob && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
          <div style={{ background: 'var(--bg-surface, #1e293b)', border: '1px solid var(--border-subtle, #334155)', borderRadius: '12px', padding: '24px', maxWidth: '750px', width: '100%', maxHeight: '90vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '16px', borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: '12px' }}>
              <div>
                <span style={{ padding: '2px 8px', borderRadius: '4px', background: 'rgba(99, 102, 241, 0.15)', color: '#818cf8', fontSize: '0.75rem', fontWeight: 700 }}>
                  {selectedJob.externalJobId || 'ID: ' + selectedJob.id}
                </span>
                <h2 style={{ fontSize: '1.35rem', fontWeight: 800, margin: '6px 0 2px', color: 'var(--text-primary, #f8fafc)' }}>
                  {selectedJob.title}
                </h2>
                <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary, #94a3b8)' }}>
                  {selectedJob.company?.name} • {selectedJob.location || 'Remote/Hybrid'} • {selectedJob.employmentType}
                </div>
              </div>
              <button onClick={() => setSelectedJob(null)} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px', marginBottom: '20px', fontSize: '0.85rem' }}>
              <div><strong>Source Type:</strong> {selectedJob.sourceType}</div>
              <div><strong>Application URL:</strong> <a href={selectedJob.applicationUrl || selectedJob.sourceUrl} target="_blank" rel="noreferrer" style={{ color: '#818cf8' }}>Link <ExternalLink size={12} style={{ display: 'inline' }} /></a></div>
              <div><strong>Experience:</strong> {selectedJob.experienceMin ?? 0} to {selectedJob.experienceMax ?? 'N/A'} yrs</div>
              <div><strong>Salary:</strong> {selectedJob.salaryMin ? `${selectedJob.salaryCurrency || '₹'} ${selectedJob.salaryMin}` : 'Confidential'}</div>
              <div><strong>Work Mode:</strong> {selectedJob.remoteType}</div>
              <div><strong>Status:</strong> {selectedJob.status}</div>
            </div>

            {selectedJob.description && (
              <div style={{ marginBottom: '16px' }}>
                <h4 style={{ fontSize: '0.9rem', color: 'var(--text-primary, #f8fafc)', marginBottom: '6px' }}>Role Description</h4>
                <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary, #94a3b8)', lineHeight: 1.5, background: 'rgba(0,0,0,0.2)', padding: '12px', borderRadius: '8px' }}>
                  {selectedJob.description}
                </p>
              </div>
            )}

            {selectedJob.responsibilities && selectedJob.responsibilities.length > 0 && (
              <div style={{ marginBottom: '16px' }}>
                <h4 style={{ fontSize: '0.9rem', color: 'var(--text-primary, #f8fafc)', marginBottom: '6px' }}>Responsibilities</h4>
                <ul style={{ fontSize: '0.85rem', color: 'var(--text-secondary, #94a3b8)', paddingLeft: '20px', lineHeight: 1.5 }}>
                  {selectedJob.responsibilities.map((r: string, idx: number) => (
                    <li key={idx}>{r}</li>
                  ))}
                </ul>
              </div>
            )}

            {selectedJob.skills && selectedJob.skills.length > 0 && (
              <div style={{ marginBottom: '20px' }}>
                <h4 style={{ fontSize: '0.9rem', color: 'var(--text-primary, #f8fafc)', marginBottom: '8px' }}>Normalized Skills</h4>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {selectedJob.skills.map((s: any, idx: number) => (
                    <span key={idx} style={{ padding: '3px 8px', borderRadius: '6px', background: s.skillType === 'REQUIRED' ? 'rgba(99, 102, 241, 0.15)' : 'rgba(16, 185, 129, 0.15)', color: s.skillType === 'REQUIRED' ? '#818cf8' : '#34d399', fontSize: '0.78rem', fontWeight: 600 }}>
                      {s.skill?.name || s.name || 'Skill'} ({s.skillType})
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button onClick={() => setSelectedJob(null)} style={{ padding: '8px 16px', borderRadius: '8px', background: 'var(--accent-primary, #6366f1)', color: '#fff', border: 'none', fontWeight: 600, cursor: 'pointer' }}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
