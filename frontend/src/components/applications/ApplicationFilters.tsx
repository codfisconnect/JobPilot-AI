import React from 'react';
import { Search, RefreshCw } from 'lucide-react';
import { APPLICATION_GROUPS, ApplicationGroup } from './applicationGroups';
import './ApplicationFilters.css';

interface ApplicationFiltersProps {
  search: string;
  onSearchChange: (search: string) => void;
  group: ApplicationGroup;
  onGroupChange: (group: ApplicationGroup) => void;
  counts?: Partial<Record<ApplicationGroup, number>>;
  onRefresh: () => void;
  loading?: boolean;
}

/** Search + simple filter chips. Tap a chip to see only those jobs. */
export const ApplicationFilters: React.FC<ApplicationFiltersProps> = ({
  search,
  onSearchChange,
  group,
  onGroupChange,
  counts,
  onRefresh,
  loading
}) => {
  return (
    <div className="app-filters">
      <div className="app-search-row">
        <div className="app-search-input-wrapper">
          <Search size={16} className="search-icon" />
          <input
            type="text"
            className="app-search-input"
            placeholder="Search job or company"
            value={search}
            onChange={e => onSearchChange(e.target.value)}
            aria-label="Search applications"
          />
          {search && (
            <button className="clear-search-btn" onClick={() => onSearchChange('')} aria-label="Clear search">
              ✕
            </button>
          )}
        </div>
        <button
          className="app-refresh-btn"
          onClick={onRefresh}
          disabled={loading}
          title="Refresh"
          aria-label="Refresh applications"
        >
          <RefreshCw size={16} className={loading ? 'spin' : ''} />
        </button>
      </div>

      <div className="app-filter-chips" role="group" aria-label="Filter applications">
        {APPLICATION_GROUPS.map(opt => {
          const count = counts?.[opt.value];
          if (opt.value !== 'ALL' && count === 0 && group !== opt.value) return null;
          return (
            <button
              key={opt.value}
              type="button"
              className={`app-filter-chip${group === opt.value ? ' is-active' : ''}`}
              onClick={() => onGroupChange(opt.value)}
              aria-pressed={group === opt.value}
            >
              {opt.label}
              {count !== undefined ? ` (${count})` : ''}
            </button>
          );
        })}
      </div>
    </div>
  );
};
