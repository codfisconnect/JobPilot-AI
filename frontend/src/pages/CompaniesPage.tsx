import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Building2, Search, MapPin, Briefcase, ExternalLink, ArrowLeft, AlertCircle } from 'lucide-react';
import { apiClient } from '../api/client';
import { normalizeApiError } from '../utils/errorUtils';
import { Spinner } from '../components/common/Spinner';
import './CompaniesPage.css';

interface CompanyItem {
  id: string;
  name: string;
  officialDomain?: string | null;
  careersUrl?: string | null;
  industry?: string | null;
  country?: string | null;
  description?: string | null;
  logoUrl?: string | null;
  activeJobCount?: number;
  _count?: { jobs: number };
}

interface CompaniesPageProps {
  onNavigate?: (tab: string, id?: string) => void;
  initialCompanyId?: string;
}

const PAGE_SIZE = 24;

export const CompaniesPage: React.FC<CompaniesPageProps> = ({ onNavigate, initialCompanyId }) => {
  const [companies, setCompanies] = useState<CompanyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'name' | 'jobs'>('jobs');
  const [hasJobsOnly, setHasJobsOnly] = useState(true);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [selected, setSelected] = useState<CompanyItem | null>(null);
  const [companyJobs, setCompanyJobs] = useState<any[]>([]);
  const [jobsLoading, setJobsLoading] = useState(false);
  const debounceRef = useRef<number | undefined>(undefined);

  const load = useCallback(async (targetPage: number, q: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.searchCompanies({
        q: q || undefined, page: targetPage, pageSize: PAGE_SIZE,
        hasJobs: hasJobsOnly, sort
      });
      setCompanies(Array.isArray(res.data) ? res.data : []);
      setPage(res.pagination?.page || targetPage);
      setTotalPages(res.pagination?.totalPages || 1);
      setTotal(res.pagination?.total || 0);
    } catch (err: any) {
      setError(normalizeApiError(err, 'Unable to load companies').message);
    } finally {
      setLoading(false);
    }
  }, [hasJobsOnly, sort]);

  useEffect(() => { load(1, query); /* initial + filter changes */
  }, [hasJobsOnly, sort]);

  const onQueryChange = (value: string) => {
    setQuery(value);
    window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => load(1, value.trim()), 300);
  };

  const openCompany = useCallback(async (company: CompanyItem) => {
    setSelected(company);
    setJobsLoading(true);
    try {
      const [detail, jobsRes] = await Promise.all([
        apiClient.getCompanyById(company.id).catch(() => null),
        apiClient.getCanonicalJobs({ companyId: company.id, page: 1, pageSize: 12, sortBy: 'latest' })
      ]);
      if (detail) setSelected({ ...company, ...detail });
      setCompanyJobs(Array.isArray(jobsRes.data) ? jobsRes.data : []);
    } catch {
      setCompanyJobs([]);
    } finally {
      setJobsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialCompanyId) {
      apiClient.getCompanyById(initialCompanyId)
        .then(c => { if (c) openCompany(c); })
        .catch(() => {});
    }
  }, [initialCompanyId, openCompany]);

  const jobCount = (c: CompanyItem) => c.activeJobCount ?? c._count?.jobs ?? 0;

  if (selected) {
    return (
      <div className="companies-page">
        <button type="button" className="companies-back" onClick={() => setSelected(null)}>
          <ArrowLeft size={16} /> All companies
        </button>
        <div className="companies-detail-header">
          {selected.logoUrl
            ? <img className="companies-logo" src={selected.logoUrl} alt="" loading="lazy" width={56} height={56} />
            : <span className="companies-logo-fallback"><Building2 size={26} /></span>}
          <div>
            <h1 className="companies-page-title">{selected.name}</h1>
            <p className="companies-page-sub">
              {[selected.industry, selected.country].filter(Boolean).join(' · ') || 'Company'}
              {' · '}{jobCount(selected)} active job{jobCount(selected) === 1 ? '' : 's'}
            </p>
          </div>
          {selected.careersUrl && (
            <a className="companies-careers-link" href={selected.careersUrl} target="_blank" rel="noopener noreferrer">
              Careers page <ExternalLink size={14} />
            </a>
          )}
        </div>
        {selected.description && <p className="companies-description">{selected.description}</p>}
        <h2 className="companies-section-title">Open roles</h2>
        {jobsLoading ? (
          <p className="companies-empty"><Spinner label="Loading jobs..." /></p>
        ) : companyJobs.length === 0 ? (
          <p className="companies-empty">No candidate-visible jobs right now.</p>
        ) : (
          <div className="companies-jobs-list">
            {companyJobs.map(job => (
              <button
                key={job.id}
                type="button"
                className="companies-job-row"
                onClick={() => onNavigate?.('analysis', job.id)}
              >
                <span className="companies-job-title">{job.title}</span>
                <span className="companies-job-meta">
                  <MapPin size={13} /> {job.location || job.city || job.country || 'Location not specified'}
                  {job.employmentType ? ` · ${String(job.employmentType).replace(/_/g, ' ')}` : ''}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="companies-page">
      <div className="companies-header-row">
        <div>
          <h1 className="companies-page-title">Companies</h1>
          <p className="companies-page-sub">Employers posting on Pilot Mama{total ? ` · ${total} companies` : ''}</p>
        </div>
      </div>

      <div className="companies-filter-bar">
        <label className="companies-search">
          <Search size={16} />
          <input
            value={query}
            onChange={e => onQueryChange(e.target.value)}
            placeholder="Search company, industry, country…"
            aria-label="Search companies"
          />
        </label>
        <select className="companies-select" value={sort} onChange={e => setSort(e.target.value as 'name' | 'jobs')} aria-label="Sort companies">
          <option value="jobs">Most jobs</option>
          <option value="name">Name A–Z</option>
        </select>
        <label className="companies-toggle">
          <input type="checkbox" checked={hasJobsOnly} onChange={e => setHasJobsOnly(e.target.checked)} />
          Hiring now
        </label>
      </div>

      {error && (
        <div className="companies-error"><AlertCircle size={16} /> {error}</div>
      )}

      {loading ? (
        <p className="companies-empty"><Spinner label="Loading companies..." /></p>
      ) : companies.length === 0 ? (
        <p className="companies-empty">No companies match your search.</p>
      ) : (
        <div className="companies-grid">
          {companies.map(company => (
            <button key={company.id} type="button" className="companies-card" onClick={() => openCompany(company)}>
              {company.logoUrl
                ? <img className="companies-logo" src={company.logoUrl} alt="" loading="lazy" width={44} height={44} />
                : <span className="companies-logo-fallback"><Building2 size={20} /></span>}
              <span className="companies-card-name">{company.name}</span>
              <span className="companies-card-meta">
                {[company.industry, company.country].filter(Boolean).join(' · ') || 'Company'}
              </span>
              <span className="companies-card-jobs">
                <Briefcase size={13} /> {jobCount(company)} active job{jobCount(company) === 1 ? '' : 's'}
              </span>
            </button>
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <div className="companies-pagination">
          <button type="button" disabled={page <= 1 || loading} onClick={() => load(page - 1, query.trim())}>Previous</button>
          <span>Page {page} of {totalPages}</span>
          <button type="button" disabled={page >= totalPages || loading} onClick={() => load(page + 1, query.trim())}>Next</button>
        </div>
      )}
    </div>
  );
};
