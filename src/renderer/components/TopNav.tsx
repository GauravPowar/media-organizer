import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Clapperboard,
  Clock,
  Film,
  Home,
  ListVideo,
  Maximize2,
  Minimize2,
  RefreshCw,
  Search,
  Settings,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import type { NavSection, ScanProgress, UserProfile } from '@shared/types';
import { ProfileAvatar } from './ProfileAvatar';

interface TopNavProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  scanProgress: ScanProgress | null;
  onRescan: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  continueWatchingCount: number;
  profiles: UserProfile[];
  activeProfile: UserProfile | null;
  onSwitchProfile: (profileId: number) => void;
  onOpenProfileGate: () => void;
  onManageProfiles: () => void;
}

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: React.ReactNode }> = [
  { id: 'home', label: 'Home', icon: <Home size={15} /> },
  { id: 'library', label: 'Library', icon: <Clapperboard size={15} /> },
  { id: 'continue-watching', label: 'Continue Watching', icon: <Clock size={15} /> },
  { id: 'playlists', label: 'Playlists', icon: <ListVideo size={15} /> },
  { id: 'settings', label: 'Settings', icon: <Settings size={15} /> },
];

export function TopNav({
  activeSection,
  onSelectSection,
  searchQuery,
  onSearchChange,
  scanProgress,
  onRescan,
  isFullscreen,
  onToggleFullscreen,
  continueWatchingCount,
  profiles,
  activeProfile,
  onSwitchProfile,
  onOpenProfileGate,
  onManageProfiles,
}: TopNavProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [menuOpen]);

  const isBusy =
    scanProgress?.phase === 'scanning' ||
    scanProgress?.phase === 'probing' ||
    scanProgress?.phase === 'thumbnails';

  return (
    <header className="top-nav">
      <div style={{ display: 'flex', alignItems: 'center', gap: 22, minWidth: 0 }}>
        <div
          className="brand-mark"
          onClick={() => onSelectSection('home')}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') onSelectSection('home');
          }}
        >
          <div className="brand-badge">
            <Film size={18} color="#fff" />
          </div>
          <span style={{ fontSize: 19, fontWeight: 800, letterSpacing: '-0.02em' }}>
            My Videos
          </span>
        </div>

        <nav className="nav-links" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`nav-pill ${isActive ? 'active' : ''}`}
                onClick={() => onSelectSection(item.id)}
              >
                {item.icon}
                <span>{item.label}</span>
                {item.id === 'continue-watching' && continueWatchingCount > 0 && (
                  <span
                    style={{
                      fontSize: 11,
                      padding: '1px 6px',
                      borderRadius: 999,
                      background: isActive ? 'var(--accent-red)' : 'rgba(255,255,255,0.14)',
                      color: '#fff',
                    }}
                  >
                    {continueWatchingCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
        <div className="search-box">
          <Search size={15} color="var(--text-secondary)" />
          <input
            type="text"
            className="search-input"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search videos..."
            aria-label="Search videos by filename"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              style={{
                background: 'none',
                border: 'none',
                color: 'var(--text-secondary)',
                cursor: 'pointer',
                padding: 2,
                display: 'grid',
                placeItems: 'center',
              }}
            >
              <X size={14} />
            </button>
          )}
        </div>

        <button
          type="button"
          className="btn btn-secondary"
          disabled={isBusy}
          onClick={onRescan}
          title={scanProgress?.message ?? 'Rescan video library'}
        >
          <RefreshCw size={15} />
          <span>{isBusy ? 'Indexing...' : 'Rescan'}</span>
        </button>

        <button
          type="button"
          className="btn btn-secondary"
          onClick={onToggleFullscreen}
          title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
          style={{ padding: '9px 11px' }}
        >
          {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
        </button>

        {activeProfile && (
          <div ref={menuRef} style={{ position: 'relative' }}>
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              title={`Profile: ${activeProfile.name}`}
              aria-label={`Profile menu (${activeProfile.name})`}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '3px 6px 3px 3px',
                borderRadius: 8,
                border: menuOpen
                  ? '1px solid var(--border-strong)'
                  : '1px solid transparent',
                background: menuOpen ? 'rgba(255,255,255,0.09)' : 'transparent',
                color: '#fff',
                cursor: 'pointer',
              }}
            >
              <ProfileAvatar
                styleId={activeProfile.avatarStyle}
                color={activeProfile.avatarColor}
                size={32}
                isKids={activeProfile.isKids}
                borderRadius={6}
              />
              <ChevronDown size={14} color="var(--text-secondary)" />
            </button>

            {menuOpen && (
              <div
                style={{
                  position: 'absolute',
                  right: 0,
                  top: 'calc(100% + 8px)',
                  minWidth: 224,
                  borderRadius: 12,
                  background: 'rgba(22, 22, 22, 0.98)',
                  border: '1px solid var(--border-strong)',
                  boxShadow: '0 16px 40px rgba(0,0,0,0.68)',
                  padding: 8,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 2,
                  zIndex: 60,
                }}
              >
                <div
                  style={{
                    padding: '6px 10px 8px',
                    borderBottom: '1px solid var(--border-subtle)',
                    marginBottom: 4,
                  }}
                >
                  <div style={{ fontSize: 13, fontWeight: 700, color: '#fff' }}>
                    {activeProfile.name}
                    {activeProfile.isKids && (
                      <span
                        style={{
                          marginLeft: 6,
                          fontSize: 10,
                          color: '#facc15',
                          letterSpacing: '0.06em',
                        }}
                      >
                        KIDS
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Active profile</div>
                </div>

                {profiles
                  .filter((p) => p.id !== activeProfile.id)
                  .map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className="profile-menu-item"
                      onClick={() => {
                        setMenuOpen(false);
                        onSwitchProfile(p.id);
                      }}
                    >
                      <ProfileAvatar
                        styleId={p.avatarStyle}
                        color={p.avatarColor}
                        size={26}
                        isKids={p.isKids}
                        borderRadius={5}
                      />
                      <span
                        style={{
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {p.name}
                      </span>
                    </button>
                  ))}

                <div
                  style={{
                    borderTop: '1px solid var(--border-subtle)',
                    marginTop: 4,
                    paddingTop: 4,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 2,
                  }}
                >
                  <button
                    type="button"
                    className="profile-menu-item"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenProfileGate();
                    }}
                  >
                    <Users size={15} color="var(--text-secondary)" />
                    <span>Who&apos;s Watching?</span>
                  </button>
                  <button
                    type="button"
                    className="profile-menu-item"
                    onClick={() => {
                      setMenuOpen(false);
                      onManageProfiles();
                    }}
                  >
                    <UserCog size={15} color="var(--text-secondary)" />
                    <span>Manage Profiles</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
