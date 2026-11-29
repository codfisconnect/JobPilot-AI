import React, { useState, useEffect } from 'react';
import { CanonicalJob } from '../../types/job.types';
import { Card } from '../common/Card';
import { Button } from '../common/Button';
import { MapPin, Briefcase, ExternalLink, Building, DollarSign, Send, Sparkles, Clock, Calendar } from 'lucide-react';
import { getApplyButtonLabel, isExternalJob } from '../../utils/jobApplicationUtils';
import { detectViewerCurrency, getExchangeRates, formatLocalizedSalary } from '../../utils/currencyLocalization';

interface JobCardProps {
  job: CanonicalJob;
  onSelect: (job: CanonicalJob) => void;
  onApply?: (job: CanonicalJob) => void;
  onOpenSourceUrl?: (url: string) => void;
}

export const JobCard: React.FC<JobCardProps> = ({ job, onSelect, onApply, onOpenSourceUrl }) => {
  const [fxRates, setFxRates] = useState<Record<string, number> | null>(null);
  useEffect(() => {
    getExchangeRates().then(res => { if (res?.rates) setFxRates(res.rates); }).catch(() => {});
  }, []);
  const viewerCurrency = detectViewerCurrency();

  const formatSalary = () => {
    if (!job.salaryMin && !job.salaryMax) {
      return 'Salary Not Disclosed';
    }
    return formatLocalizedSalary({
      min: job.salaryMin ? Number(job.salaryMin) : null,
      max: job.salaryMax ? Number(job.salaryMax) : null,
      originalCurrency: job.salaryCurrency || 'USD',
      period: (job as any).salaryPeriod || 'year',
      viewerCurrency,
      rates: fxRates
    }).display;
  };

  const getRemoteBadgeClass = (type: string) => {
    switch (type) {
      case 'REMOTE':
        return 'badge-remote';
      case 'HYBRID':
        return 'badge-hybrid';
      case 'ON_SITE':
        return 'badge-onsite';
      default:
        return 'badge-unknown';
    }
  };

  const getSourceBadgeClass = (sourceType: string) => {
    switch (sourceType.toUpperCase()) {
      case 'CODEWALLA':
        return 'source-codewalla';
      case 'GREENHOUSE':
        return 'source-greenhouse';
      case 'LEVER':
        return 'source-lever';
      case 'ASHBY':
        return 'source-ashby';
      default:
        return 'source-default';
    }
  };

  return (
    <Card className="canonical-job-card" hoverable onClick={() => onSelect(job)}>
      <div className="job-card-header">
        <div className="job-company-info">
          <Building size={16} className="company-icon" />
          <span className="job-company-name">{job.company?.name || 'Company'}</span>
          {job.rating && (
            <span className="job-card-rating" style={{ display: 'inline-flex', alignItems: 'center', gap: '2px', fontSize: '0.75rem', fontWeight: 700, color: '#f59e0b', marginLeft: '6px' }}>
              ★ {job.rating}
            </span>
          )}
        </div>
        <div className="job-badges-row">
          <span className={`source-type-badge ${job.applicationType === 'EXTERNAL' ? 'badge-external' : 'badge-internal'}`} style={{ fontSize: '0.6875rem', padding: '2px 7px', borderRadius: '999px', fontWeight: 600 }}>
            {job.applicationType === 'EXTERNAL' ? 'External' : 'Direct'}
          </span>
          {job.recommendation && (
            <span className={`recommendation-badge ${job.recommendation.isStrongMatch ? 'badge-strong-match' : 'badge-good-match'}`}>
              <Sparkles size={12} className="inline mr-1" />
              {job.recommendation.score}% Match
            </span>
          )}
          <span className={`remote-badge ${getRemoteBadgeClass(job.remoteType)}`}>
            {job.remoteType ? job.remoteType.replace('_', ' ') : 'Flexible'}
          </span>
        </div>
      </div>

      <h3 className="job-title-heading">{job.title}</h3>

      <p className="job-card-description-excerpt">
        {job.description && job.description.trim()
          ? job.description.length > 160
            ? `${job.description.slice(0, 157)}...`
            : job.description
          : 'Job description unavailable'}
      </p>

      {job.recommendation && job.recommendation.headline && (
        <div className="job-recommendation-reason">
          <span className="recommendation-reason-text">
            💡 {job.recommendation.headline}
          </span>
        </div>
      )}

      <div className="job-meta-details">
        <div className="meta-item">
          <MapPin size={14} />
          <span>{job.location || job.city || 'Location unlisted'}</span>
        </div>
        <div className="meta-item">
          <Briefcase size={14} />
          <span>{job.employmentType.replace('_', ' ')}</span>
        </div>
        {/* Date Transparency: Source Publication Date vs First Discovered Date */}
        <div className="meta-item" title={job.sourcePublishedAt ? 'Original employer publication timestamp' : 'First discovered by Pilot Mama'}>
          {job.sourcePublishedAt ? <Calendar size={14} className="text-primary" /> : <Clock size={14} />}
          <span>
            {job.sourcePublishedAt
              ? `Posted ${new Date(job.sourcePublishedAt).toLocaleDateString()}`
              : `Added ${new Date(job.firstDiscoveredAt || job.firstSeenAt).toLocaleDateString()}`}
          </span>
        </div>
        {job.salaryMin && (
          <div className="meta-item salary-highlight">
            <DollarSign size={14} />
            <span>{formatSalary()}</span>
          </div>
        )}
      </div>

      {job.skills && job.skills.length > 0 && (
        <div className="job-skills-container">
          {job.skills.slice(0, 4).map(s => (
            <span key={s.id || s.name} className={`job-skill-chip ${s.type === 'REQUIRED' ? 'skill-required' : ''}`}>
              {s.name}
            </span>
          ))}
          {job.skills.length > 4 && (
            <span className="job-skill-chip-more">+{job.skills.length - 4} more</span>
          )}
        </div>
      )}

      <div className="job-card-actions">
        <Button variant="outline" size="sm" onClick={(e) => { e.stopPropagation(); onSelect(job); }}>
          <span className="desktop-only-text">View Details</span>
          <span className="mobile-only-text">Details</span>
        </Button>
        <Button
          variant="primary"
          size="sm"
          icon={isExternalJob(job) ? <ExternalLink size={14} /> : <Send size={14} />}
          onClick={(e) => {
            e.stopPropagation();
            if (onApply) {
              onApply(job);
            } else {
              onSelect(job);
            }
          }}
        >
          <span>{getApplyButtonLabel(job)}</span>
        </Button>
      </div>
    </Card>
  );
};
