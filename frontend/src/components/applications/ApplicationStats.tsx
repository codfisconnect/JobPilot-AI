import React from 'react';
import { ApplicationStats } from '../../types/applications';
import { ApplicationGroup } from './applicationGroups';
import './ApplicationStats.css';

interface ApplicationStatsProps {
  stats: ApplicationStats | null;
  loading?: boolean;
  activeGroup?: ApplicationGroup;
  onSelectGroup?: (group: ApplicationGroup) => void;
}

/**
 * One compact row: Applied · Shortlisted · Interview · Offer.
 * Tap a number to see only those applications.
 */
export const ApplicationStatsWidget: React.FC<ApplicationStatsProps> = ({
  stats,
  loading,
  activeGroup,
  onSelectGroup
}) => {
  const tiles: { group: ApplicationGroup; label: string; value: number }[] = [
    { group: 'APPLIED', label: 'Applied', value: stats?.applied ?? 0 },
    { group: 'SHORTLISTED', label: 'Shortlisted', value: stats?.shortlisted ?? 0 },
    { group: 'INTERVIEW', label: 'Interview', value: stats?.interviewsTotal ?? 0 },
    { group: 'OFFER', label: 'Offer', value: (stats?.offers ?? 0) + (stats?.hired ?? 0) }
  ];

  return (
    <div className="app-stats-strip" role="group" aria-label="Application counts">
      {tiles.map(tile => (
        <button
          key={tile.group}
          type="button"
          className={`app-stat-tile${activeGroup === tile.group ? ' is-active' : ''}`}
          onClick={() => onSelectGroup?.(activeGroup === tile.group ? 'ALL' : tile.group)}
          aria-pressed={activeGroup === tile.group}
        >
          <span className="app-stat-value">{loading && !stats ? '–' : tile.value}</span>
          <span className="app-stat-label">{tile.label}</span>
        </button>
      ))}
    </div>
  );
};
