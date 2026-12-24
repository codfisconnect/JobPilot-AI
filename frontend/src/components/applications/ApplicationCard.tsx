import React from 'react';
import { ApplicationItem } from '../../types/applications';
import { ApplicationStatusBadge } from './ApplicationStatusBadge';
import { nextStepFor } from './applicationGroups';
import { isExternalJob, getExternalApplyUrl } from '../../utils/jobApplicationUtils';
import { MapPin, MessageSquare } from 'lucide-react';
import './ApplicationCard.css';

interface ApplicationCardProps {
  application: ApplicationItem;
  onClick: () => void;
  onStatusClick: (e: React.MouseEvent) => void;
  onViewJob?: () => void;
}

function formatDate(value?: string | null): string {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export const ApplicationCard: React.FC<ApplicationCardProps> = ({
  application,
  onClick,
  onStatusClick,
  onViewJob
}) => {
  const { job, status, appliedAt, createdAt, notes, _count } = application;
  const notesCount = notes ? notes.length : (_count?.notes || 0);
  const external = isExternalJob(job as any);
  const notAppliedYet = status === 'VIEWED' || status === 'SAVED' || status === 'READY_TO_APPLY';

  const dateLine = appliedAt
    ? `Applied on ${formatDate(appliedAt)}`
    : notAppliedYet
      ? `Saved on ${formatDate(createdAt)}`
      : `Added on ${formatDate(createdAt)}`;

  const sourceLine = notAppliedYet
    ? external
      ? 'Job from company site'
      : 'Job on Pilot Mama'
    : external
      ? 'Applied on company site'
      : 'Applied on Pilot Mama';

  const openExternalApply = (e: React.MouseEvent) => {
    e.stopPropagation();
    const url = getExternalApplyUrl(job as any) || application.externalUrl;
    if (url && /^https?:\/\//i.test(url)) {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <div className="app-card" onClick={onClick}>
      <div className="app-card-top">
        <div className="app-card-heading">
          <h4 className="app-job-title">{job?.title || 'Job'}</h4>
          <span className="app-company-name">
            {job?.company?.name || 'Company'}
            {job?.location ? (
              <>
                {' · '}
                <MapPin size={12} className="app-inline-icon" /> {job.location}
              </>
            ) : null}
          </span>
        </div>
        <ApplicationStatusBadge status={status} size="sm" />
      </div>

      <p className="app-card-meta">
        {dateLine} · {sourceLine}
      </p>

      <p className="app-next-step">
        <strong>Next:</strong> {nextStepFor(status, external)}
      </p>

      <div className="app-card-actions">
        {notAppliedYet && external ? (
          <button type="button" className="app-action-btn app-action-primary" onClick={openExternalApply}>
            Apply on company site
          </button>
        ) : (
          <button
            type="button"
            className="app-action-btn"
            onClick={e => {
              e.stopPropagation();
              if (onViewJob) onViewJob();
              else onClick();
            }}
          >
            View job
          </button>
        )}
        <button type="button" className="app-action-btn" onClick={onStatusClick}>
          Update status
        </button>
        <button
          type="button"
          className="app-action-btn app-action-quiet"
          onClick={e => {
            e.stopPropagation();
            onClick();
          }}
        >
          <MessageSquare size={14} /> Notes{notesCount > 0 ? ` (${notesCount})` : ''}
        </button>
      </div>
    </div>
  );
};
