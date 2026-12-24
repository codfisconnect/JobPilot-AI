import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { PilotMamaLogo } from '../components/branding/PilotMamaLogo';
import {
  LayoutDashboard,
  User,
  Briefcase,
  FileText,
  Send,
  Bookmark,
  Headphones,
  Settings,
  Sparkles,
  Users,
  GraduationCap,
  CreditCard,
  LogOut,
  LogIn,
  Search,
  Bell,
  Building2,
  ExternalLink,
  Target,
  Wand2
} from 'lucide-react';
import './Sidebar.css';

interface SidebarProps {
  currentTab: string;
  onSelectTab: (tab: string) => void;
  isMobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentTab,
  onSelectTab,
  isMobileOpen = false,
  onCloseMobile
}) => {
  const { activeCandidate, candidates, setActiveCandidate } = useApp();


  const { user, isAuthenticated, logout } = useAuth();

  const candidateMenuItems = [
    { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
    { id: 'profile', label: 'My Profile', icon: User },
    { id: 'resumes', label: 'My Resume', icon: FileText },
    { id: 'jobs', label: 'Search Jobs', icon: Search },
    { id: 'companies', label: 'Companies', icon: Building2 },
    { id: 'saved-jobs', label: 'Saved Jobs', icon: Bookmark },
    { id: 'applications', label: 'Application Tracker', icon: Send },
    { id: 'studio', label: 'AI Resume Builder', icon: Wand2 },
    { id: 'career', label: 'Skill Gap Analysis', icon: Target },
    { id: 'interview', label: 'Interview Prep', icon: Headphones },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const publicMenuItems = [
    { id: 'jobs', label: 'Explore Jobs', icon: Briefcase },
    { id: 'companies', label: 'Companies', icon: Building2 },
    { id: 'pricing', label: 'Pricing & Plans', icon: CreditCard },
  ];

  const menuItems = (isAuthenticated && user) ? candidateMenuItems : publicMenuItems;


  const handleItemClick = (id: string) => {
    onSelectTab(id);
    if (onCloseMobile) {
      onCloseMobile();
    }
  };

  return (
    <>
      {/* Mobile Backdrop Overlay */}
      {isMobileOpen && (
        <div
          className="sidebar-backdrop"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside className={`app-sidebar ${isMobileOpen ? 'sidebar-mobile-open' : ''}`}>
        {/* Brand */}
        <div className="sidebar-brand">
          <PilotMamaLogo variant="full" size="md" className="sidebar-logo-brand" />
          {onCloseMobile && (
            <button
              type="button"
              className="sidebar-close-mobile-btn"
              onClick={onCloseMobile}
              aria-label="Close navigation sidebar"
            >
              ✕
            </button>
          )}
        </div>

      {/* Nav Menu */}
      <nav className="sidebar-nav">
        {menuItems.map(item => {
          const Icon = item.icon;
          const isActive = currentTab === item.id;
          return (
            <button
              key={item.id}
              className={`nav-item ${isActive ? 'nav-item-active' : ''}`}
              onClick={() => handleItemClick(item.id)}
            >
              <Icon size={18} className="nav-icon" />
              <span className="nav-label">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Footer Info & Auth */}
      <div className="sidebar-footer">
        <div className="footer-card">
          <p className="footer-title">Pilot Mama Platform</p>
          <p className="footer-sub">Candidate & Job Discovery Engine</p>
        </div>

        {isAuthenticated && user ? (
          <div className="sidebar-user-section" style={{ marginTop: '0.75rem', paddingTop: '0.75rem', borderTop: '1px solid var(--border-subtle)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ overflow: 'hidden' }}>
              <div style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-primary)', textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>
                {user.candidateProfile?.fullName?.trim() || activeCandidate?.name?.trim() || 'Candidate Profile'}
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                {user.role}
              </div>
            </div>
            <button
              onClick={() => logout()}
              title="Sign Out"
              aria-label="Sign Out"
              style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: '6px', borderRadius: 'var(--radius-sm)', display: 'inline-flex', alignItems: 'center' }}
            >
              <LogOut size={16} />
            </button>
          </div>
        ) : (
          <div style={{ marginTop: '0.75rem' }}>
            <button
              onClick={() => handleItemClick('auth')}
              style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', padding: '8px', fontSize: '0.8125rem', fontWeight: 600, background: 'var(--bg-surface-hover)', border: '1px solid var(--border-primary)', borderRadius: 'var(--radius-md)', color: 'var(--accent-primary)', cursor: 'pointer' }}
            >
              <LogIn size={15} />
              <span>Sign In / Register</span>
            </button>
          </div>
        )}

        {user?.role === 'ADMIN' && (
          <div style={{ marginTop: '0.5rem' }}>
            <button
              onClick={() => handleItemClick('admin')}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                padding: '6px',
                fontSize: '0.75rem',
                fontWeight: 700,
                background: 'rgba(239, 68, 68, 0.1)',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                borderRadius: 'var(--radius-sm)',
                color: '#dc2626',
                cursor: 'pointer'
              }}
            >
              Platform Admin Portal →
            </button>
          </div>
        )}
      </div>
    </aside>
    </>
  );
};
