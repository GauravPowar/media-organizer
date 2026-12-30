import { useState } from 'react';
import {
  AlertTriangle,
  Folder,
  FolderOpen,
  Image,
  KeyRound,
  Palette,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { AUDIO_LANGUAGE_OPTIONS, PLAYBACK_SPEEDS } from '@shared/constants';
import type {
  AppRuntimeInfo,
  AppSettings,
  CardDensity,
  CreateProfileInput,
  FolderBrowseResult,
  MetadataEnrichmentProgress,
  ScanProgress,
  SettingsUpdateInput,
  UiPreferences,
  UpdateProfileInput,
  UserProfile,
  VideoRecord,
} from '@shared/types';
import { ProfileAvatar } from '../components/ProfileAvatar';
import { ProfileEditorModal } from '../components/ProfileEditorModal';
import { FoldersPage } from './FoldersPage';
import { ACCENT_THEME_LIST, DEFAULT_UI_PREFERENCES } from '../utils/theme';

export type SettingsTab = 'general' | 'profiles' | 'folders';

interface SettingsPageProps {
  info: AppRuntimeInfo | null;
  settings: AppSettings | null;
  uiPrefs: UiPreferences;
  profiles: UserProfile[];
  activeProfile: UserProfile | null;
  activeTab: SettingsTab;
  onSelectTab: (tab: SettingsTab) => void;
  folderData: FolderBrowseResult | null;
  onSelectFolder: (relativePath: string) => void;
  onOpenDetails: (video: VideoRecord) => void;
  onAddToPlaylist: (video: VideoRecord) => void;
  onPlayVideo: (video: VideoRecord, queue?: VideoRecord[]) => void;
  scanProgress: ScanProgress | null;
  metadataProgress: MetadataEnrichmentProgress | null;
  ambiguousVideos: VideoRecord[];
  onChooseLibraryFolder: () => Promise<void>;
  onUpdateSettings: (patch: SettingsUpdateInput) => Promise<void>;
  onSwitchProfile: (profileId: number) => Promise<void>;
  onCreateProfile: (input: CreateProfileInput) => Promise<void>;
  onUpdateProfile: (input: UpdateProfileInput) => Promise<void>;
  onDeleteProfile: (profileId: number) => Promise<void>;
  onOpenProfileGate: () => void;
  onRescan: () => Promise<void>;
  onRegenerateThumbnails: () => Promise<void>;
  onEnrichMetadata: (forceRefresh?: boolean) => Promise<void>;
  onClearAllMetadata: () => Promise<void>;
  onReviewAmbiguous: (video: VideoRecord) => void;
}

export function SettingsPage({
  info,
  settings,
  uiPrefs,
  profiles,
  activeProfile,
  activeTab,
  onSelectTab,
  folderData,
  onSelectFolder,
  onOpenDetails,
  onAddToPlaylist,
  onPlayVideo,
  scanProgress,
  metadataProgress,
  ambiguousVideos,
  onChooseLibraryFolder,
  onUpdateSettings,
  onSwitchProfile,
  onCreateProfile,
  onUpdateProfile,
  onDeleteProfile,
  onOpenProfileGate,
  onRescan,
  onRegenerateThumbnails,
  onEnrichMetadata,
  onClearAllMetadata,
  onReviewAmbiguous,
}: SettingsPageProps) {
  const [tmdbKeyDraft, setTmdbKeyDraft] = useState('');
  const [keyStatusMsg, setKeyStatusMsg] = useState<string | null>(null);
  const [profileEditorTarget, setProfileEditorTarget] = useState<{
    profile: UserProfile | null;
  } | null>(null);

  if (!settings) {
    return <div style={{ color: 'var(--text-secondary)', padding: 32 }}>Loading settings...</div>;
  }

  const isBusy =
    scanProgress?.phase === 'scanning' ||
    scanProgress?.phase === 'probing' ||
    scanProgress?.phase === 'thumbnails';

  const isEnriching = metadataProgress?.phase === 'enriching';

  const handleSaveTmdbKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = tmdbKeyDraft.trim();
    if (!trimmed) return;
    await onUpdateSettings({ tmdbApiKey: trimmed });
    setTmdbKeyDraft('');
    setKeyStatusMsg('TMDB API key saved securely in local main-process database.');
  };

  const handleClearTmdbKey = async () => {
    await onUpdateSettings({ tmdbApiKey: null });
    setTmdbKeyDraft('');
    setKeyStatusMsg('TMDB API key removed.');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24, maxWidth: activeTab === 'folders' ? 1480 : 960 }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-end',
          flexWrap: 'wrap',
          gap: 16,
        }}
      >
        <div>
          <h1 className="section-title" style={{ fontSize: 26 }}>
            Settings
          </h1>
          <p style={{ margin: '6px 0 0', color: 'var(--text-secondary)', fontSize: 14 }}>
            Personalize your interface, manage your library folders, and configure playback & metadata defaults.
          </p>
        </div>

        <div className="season-tabs" role="tablist" aria-label="Settings sections">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'general'}
            className={`season-tab ${activeTab === 'general' ? 'active' : ''}`}
            onClick={() => onSelectTab('general')}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}
          >
            <SlidersHorizontal size={14} />
            General
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'profiles'}
            className={`season-tab ${activeTab === 'profiles' ? 'active' : ''}`}
            onClick={() => onSelectTab('profiles')}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}
          >
            <Users size={14} />
            Profiles
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'folders'}
            className={`season-tab ${activeTab === 'folders' ? 'active' : ''}`}
            onClick={() => onSelectTab('folders')}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}
          >
            <Folder size={14} />
            Folders
          </button>
        </div>
      </div>

      {activeTab === 'folders' ? (
        <FoldersPage
          folderData={folderData}
          uiPrefs={uiPrefs}
          embedded
          onSelectFolder={onSelectFolder}
          onOpenDetails={onOpenDetails}
          onAddToPlaylist={onAddToPlaylist}
          onPlay={(v, queue) => onPlayVideo(v, queue)}
        />
      ) : activeTab === 'profiles' ? (
        <section style={panelStyle}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 16,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Users size={19} color="var(--accent-red)" />
              <div>
                <h2 style={{ margin: 0, fontSize: 18 }}>User Profiles</h2>
                <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 2 }}>
                  Each profile keeps separate Continue Watching, watched history, playlists, and audio/subtitle defaults.
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={onOpenProfileGate}
              >
                <Users size={15} />
                Switch Profile
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setProfileEditorTarget({ profile: null })}
              >
                <Plus size={15} />
                Add Profile
              </button>
            </div>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
              gap: 14,
              paddingTop: 6,
            }}
          >
            {profiles.map((prof) => {
              const isCurrent = activeProfile?.id === prof.id;
              const audioLabel =
                AUDIO_LANGUAGE_OPTIONS.find((o) => o.code === prof.preferredAudioLang)?.label ??
                'File Default';
              return (
                <div
                  key={prof.id}
                  style={{
                    padding: 16,
                    borderRadius: 12,
                    background: '#141414',
                    border: isCurrent
                      ? '1px solid var(--accent-red-border)'
                      : '1px solid var(--border-subtle)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 12,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                    <ProfileAvatar
                      styleId={prof.avatarStyle}
                      color={prof.avatarColor}
                      size={56}
                      isKids={prof.isKids}
                      borderRadius={9}
                    />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div
                        style={{
                          fontSize: 15.5,
                          fontWeight: 700,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {prof.name}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
                        Audio: {audioLabel}
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                        {isCurrent ? 'Active now' : 'Ready to switch'}
                      </div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    {!isCurrent && (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ flex: 1, padding: '6px 10px', fontSize: 12.5 }}
                        onClick={() => void onSwitchProfile(prof.id)}
                      >
                        Use Profile
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-ghost"
                      style={{ flex: isCurrent ? 1 : undefined, padding: '6px 10px', fontSize: 12.5 }}
                      onClick={() => setProfileEditorTarget({ profile: prof })}
                    >
                      <Pencil size={13} />
                      Edit
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <ToggleRow
            label="Ask who's watching on launch"
            description="Display the Netflix-style profile chooser every time My Videos opens"
            checked={settings.askProfileOnLaunch}
            onChange={(checked) => void onUpdateSettings({ askProfileOnLaunch: checked })}
          />
        </section>
      ) : (
        <>

      <section style={panelStyle}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 16,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Palette size={18} color="var(--accent-red)" />
            <div>
              <h2 style={{ margin: 0, fontSize: 17 }}>Display & Tags</h2>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 2 }}>
                Configure theme accent, card density, and poster badges. Looking for &ldquo;Who&apos;s watching?&rdquo; user profiles?{' '}
                <button
                  type="button"
                  onClick={() => onSelectTab('profiles')}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--accent-red-hover)',
                    fontWeight: 600,
                    padding: 0,
                    cursor: 'pointer',
                    textDecoration: 'underline',
                  }}
                >
                  Open Profiles
                </button>
              </div>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() =>
              void onUpdateSettings({
                showFileInfoTags: DEFAULT_UI_PREFERENCES.showFileInfoTags,
                showDurationBadges: DEFAULT_UI_PREFERENCES.showDurationBadges,
                showCardActionBar: DEFAULT_UI_PREFERENCES.showCardActionBar,
                showMediaTypeBadges: DEFAULT_UI_PREFERENCES.showMediaTypeBadges,
                showRatingsAndYear: DEFAULT_UI_PREFERENCES.showRatingsAndYear,
                accentColor: DEFAULT_UI_PREFERENCES.accentColor,
                cardDensity: DEFAULT_UI_PREFERENCES.cardDensity,
              })
            }
            style={{ fontSize: 12.5 }}
          >
            <RotateCcw size={14} />
            Reset Defaults
          </button>
        </div>

        <div style={settingRowStyle}>
          <div>
            <div style={{ fontWeight: 600, fontSize: 14 }}>Accent Color</div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
              Personalize buttons, active navigation highlights, and progress bars
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {ACCENT_THEME_LIST.map((theme) => {
              const selected = settings.accentColor === theme.id;
              return (
                <button
                  key={theme.id}
                  type="button"
                  onClick={() => void onUpdateSettings({ accentColor: theme.id })}
                  title={theme.label}
                  aria-label={theme.label}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '6px 10px',
                    borderRadius: 999,
                    border: selected
                      ? `2px solid ${theme.hover}`
                      : '1px solid var(--border-strong)',
                    background: selected ? 'rgba(255,255,255,0.1)' : '#141414',
                    color: 'var(--text-primary)',
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  <span
                    style={{
                      width: 12,
                      height: 12,
                      borderRadius: 999,
                      background: theme.primary,
                      display: 'inline-block',
                    }}
                  />
                  {theme.label}
                </button>
              );
            })}
          </div>
        </div>

        <div style={settingRowStyle}>
          <div>
            <div style={{ fontWeight: 600, fontSize: 14 }}>Card Density</div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
              Choose how large video cards and posters appear across Home and Library
            </div>
          </div>
          <select
            value={settings.cardDensity}
            onChange={(e) => void onUpdateSettings({ cardDensity: e.target.value as CardDensity })}
            style={selectStyle}
          >
            <option value="compact">Compact (More per row)</option>
            <option value="comfortable">Comfortable (Default)</option>
            <option value="large">Large (Cinematic)</option>
          </select>
        </div>

        <ToggleRow
          label="Show file information tags"
          description="Show format (MKV/MP4), resolution (1080p), codec, file size, and raw filenames on cards, rows, and hero banner"
          checked={settings.showFileInfoTags}
          onChange={(checked) => void onUpdateSettings({ showFileInfoTags: checked })}
        />
        <ToggleRow
          label="Show duration badges"
          description="Display video length on thumbnails and inside episode/playlist rows"
          checked={settings.showDurationBadges}
          onChange={(checked) => void onUpdateSettings({ showDurationBadges: checked })}
        />
        <ToggleRow
          label="Show ratings & release year"
          description="Display star rating and release year on matched titles and banners"
          checked={settings.showRatingsAndYear}
          onChange={(checked) => void onUpdateSettings({ showRatingsAndYear: checked })}
        />
        <ToggleRow
          label="Show media type badges"
          description="Show ANIME, TV, and MOVIE corner labels on Library posters"
          checked={settings.showMediaTypeBadges}
          onChange={(checked) => void onUpdateSettings({ showMediaTypeBadges: checked })}
        />
        <ToggleRow
          label="Show card action buttons"
          description="Show Details and Playlist quick-action buttons underneath video thumbnails"
          checked={settings.showCardActionBar}
          onChange={(checked) => void onUpdateSettings({ showCardActionBar: checked })}
        />
      </section>

      <section style={panelStyle}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 16,
            flexWrap: 'wrap',
          }}
        >
          <div>
            <h2 style={{ margin: '0 0 6px', fontSize: 17 }}>Video Library Directory</h2>
            <div style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>
              My Videos scans only inside this folder recursively and never modifies original files.
            </div>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void onChooseLibraryFolder()}
          >
            <FolderOpen size={15} />
            Change Folder...
          </button>
        </div>

        <div
          style={{
            padding: '12px 14px',
            borderRadius: 10,
            background: '#141414',
            border: '1px solid var(--border-subtle)',
            fontFamily: 'Consolas, monospace',
            fontSize: 13.5,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <span>{settings.libraryRoot}</span>
          <span
            style={{
              fontFamily: 'inherit',
              fontSize: 12,
              fontWeight: 600,
              color: info?.libraryRootExists ? '#4ade80' : '#ff8a8f',
            }}
          >
            {info?.libraryRootExists ? 'Accessible' : 'Folder Missing'}
          </span>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
          }}
        >
          <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={settings.autoScanOnLaunch}
              onChange={(e) => void onUpdateSettings({ autoScanOnLaunch: e.target.checked })}
              style={{ width: 16, height: 16, accentColor: '#e50914' }}
            />
            Automatically scan library when application launches
          </label>

          <div style={{ display: 'flex', gap: 10 }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void onRescan()}
              disabled={isBusy}
            >
              <RefreshCw size={15} />
              {isBusy ? 'Scanning...' : 'Scan Now'}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void onRegenerateThumbnails()}
              disabled={isBusy}
            >
              <Image size={15} />
              Regenerate Thumbnails
            </button>
          </div>
        </div>
      </section>

      <section style={panelStyle}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: 16,
            flexWrap: 'wrap',
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Sparkles size={18} color="#e50914" />
              <h2 style={{ margin: 0, fontSize: 17 }}>Metadata Enrichment (Optional)</h2>
            </div>
            <div style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginTop: 4 }}>
              Automatically identify movies, TV shows (TMDB), and anime (AniList), caching metadata and artwork locally for offline browsing.
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-primary"
              disabled={isEnriching}
              onClick={() => void onEnrichMetadata(false)}
            >
              <Sparkles size={15} />
              {isEnriching ? 'Enriching...' : 'Enrich Metadata'}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={isEnriching}
              onClick={() => void onEnrichMetadata(true)}
            >
              <RefreshCw size={15} />
              Refresh All
            </button>
            {ambiguousVideos.length > 0 && (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ borderColor: 'rgba(245, 158, 11, 0.5)', color: '#fbbf24' }}
                onClick={() => onReviewAmbiguous(ambiguousVideos[0])}
              >
                <AlertTriangle size={15} />
                Review Ambiguous ({ambiguousVideos.length})
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost"
              disabled={isEnriching}
              style={{ color: '#ff8a8f' }}
              onClick={() => void onClearAllMetadata()}
            >
              <Trash2 size={15} />
              Clear Metadata
            </button>
          </div>
        </div>

        {(isEnriching || metadataProgress?.message) && (
          <div
            style={{
              padding: '12px 14px',
              borderRadius: 10,
              background: metadataProgress?.offline
                ? 'rgba(245, 158, 11, 0.12)'
                : 'rgba(255, 255, 255, 0.05)',
              border: '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                fontSize: 13,
                gap: 10,
              }}
            >
              <span>{metadataProgress?.message}</span>
              {metadataProgress && metadataProgress.totalCount > 0 && (
                <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>
                  {metadataProgress.processedCount}/{metadataProgress.totalCount}
                </span>
              )}
            </div>
            {isEnriching && metadataProgress && metadataProgress.totalCount > 0 && (
              <div
                style={{
                  height: 6,
                  borderRadius: 999,
                  background: 'rgba(255,255,255,0.1)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    height: '100%',
                    width: `${Math.round((metadataProgress.processedCount / metadataProgress.totalCount) * 100)}%`,
                    background: 'var(--accent-red)',
                    transition: 'width 0.2s ease',
                  }}
                />
              </div>
            )}
          </div>
        )}

        <div style={settingRowStyle}>
          <div style={{ flex: 1, minWidth: 240 }}>
            <div style={{ fontWeight: 600, fontSize: 14, display: 'flex', alignItems: 'center', gap: 6 }}>
              <KeyRound size={14} color="#e50914" />
              TMDB API Key (Movies & TV Shows)
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 2 }}>
              {settings.hasTmdbApiKey
                ? `Configured (${settings.tmdbApiKeyMasked}) — stored strictly in the main-process SQLite database and never sent to the UI.`
                : 'Required only if you want TMDB movie and TV metadata. AniList (anime) works without an API key.'}
            </div>
            {keyStatusMsg && (
              <div style={{ fontSize: 12, color: '#4ade80', marginTop: 4 }}>{keyStatusMsg}</div>
            )}
          </div>

          <form onSubmit={(e) => void handleSaveTmdbKey(e)} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input
              type="password"
              value={tmdbKeyDraft}
              onChange={(e) => setTmdbKeyDraft(e.target.value)}
              placeholder={settings.hasTmdbApiKey ? 'Replace TMDB API key...' : 'TMDB v3 Key or v4 Token'}
              style={{
                ...selectStyle,
                minWidth: 220,
              }}
            />
            <button type="submit" className="btn btn-secondary" disabled={!tmdbKeyDraft.trim()}>
              Save Key
            </button>
            {settings.hasTmdbApiKey && (
              <button
                type="button"
                className="btn btn-ghost"
                style={{ color: '#ff8a8f' }}
                onClick={() => void handleClearTmdbKey()}
              >
                Remove
              </button>
            )}
          </form>
        </div>

        <div
          style={{
            padding: '12px 14px',
            borderRadius: 10,
            background: '#141414',
            border: '1px solid var(--border-subtle)',
            fontSize: 12.5,
            color: 'var(--text-secondary)',
            lineHeight: 1.6,
          }}
        >
          <div>
            <strong>Providers & Attribution:</strong> Movie and TV data provided by{' '}
            <strong>TMDB</strong> (themoviedb.org) — this product uses the TMDB API but is not endorsed or certified by TMDB (free personal API key required at themoviedb.org).
          </div>
          <div style={{ marginTop: 4 }}>
            Anime metadata provided by <strong>AniList</strong> (anilist.co) via public GraphQL API (keyless, rate-limited). Ordinary video playback makes zero network requests.
          </div>
        </div>
      </section>

      <section style={panelStyle}>
        <h2 style={{ margin: 0, fontSize: 17 }}>Playback Defaults</h2>

        <div style={settingRowStyle}>
          <div>
            <div style={{ fontWeight: 600, fontSize: 14 }}>Auto-scan & Load Sidecar Subtitles</div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
              Automatically detect and load matching .srt, .vtt, .ass, and .ssa subtitles beside the video or in Subs/ subfolders
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.autoLoadSubtitles}
            onChange={(e) => void onUpdateSettings({ autoLoadSubtitles: e.target.checked })}
            style={{ width: 16, height: 16, accentColor: '#e50914', cursor: 'pointer' }}
          />
        </div>

        <div style={settingRowStyle}>
          <div>
            <div style={{ fontWeight: 600, fontSize: 14 }}>Default Volume</div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
              Initial volume for new playback sessions ({settings.defaultVolume}%)
            </div>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={settings.defaultVolume}
            onChange={(e) => void onUpdateSettings({ defaultVolume: Number(e.target.value) })}
            style={{ width: 180, accentColor: '#e50914' }}
          />
        </div>

        <div style={settingRowStyle}>
          <div>
            <div style={{ fontWeight: 600, fontSize: 14 }}>Default Playback Speed</div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
              Initial playback rate for newly opened videos
            </div>
          </div>
          <select
            value={settings.defaultRate}
            onChange={(e) => void onUpdateSettings({ defaultRate: Number(e.target.value) })}
            style={selectStyle}
          >
            {PLAYBACK_SPEEDS.map((speed) => (
              <option key={speed} value={speed}>
                {speed}x
              </option>
            ))}
          </select>
        </div>

        <div style={settingRowStyle}>
          <div>
            <div style={{ fontWeight: 600, fontSize: 14 }}>Completion Threshold</div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
              Mark videos completed and clear from Continue Watching at {settings.completionThresholdPercent}%
            </div>
          </div>
          <select
            value={settings.completionThresholdPercent}
            onChange={(e) =>
              void onUpdateSettings({ completionThresholdPercent: Number(e.target.value) })
            }
            style={selectStyle}
          >
            {[85, 90, 95, 98].map((pct) => (
              <option key={pct} value={pct}>
                {pct}%
              </option>
            ))}
          </select>
        </div>
      </section>

      <section style={panelStyle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <ShieldCheck size={18} color="#4ade80" />
          <h2 style={{ margin: 0, fontSize: 17 }}>Offline Storage & Isolation</h2>
        </div>
        <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.65 }}>
          <div>
            <strong>Version:</strong> v{info?.appVersion ?? '1.3.1'}
          </div>
          <div>
            <strong>Local App Data:</strong> {info?.userDataPath ?? '...'}
          </div>
          <div>
            <strong>Database:</strong> Local SQLite (WAL mode) — profile-scoped watch history,
            playlists, and cached metadata/artwork stored locally. Zero online calls during playback.
          </div>
          <div>
            <strong>Electron Security:</strong> Context isolation enabled, Node integration disabled,
            sandboxed renderer, path-guarded read-only media access, API keys isolated in main process.
          </div>
        </div>
      </section>
        </>
      )}

      {profileEditorTarget && (
        <ProfileEditorModal
          profile={profileEditorTarget.profile}
          canDelete={profiles.length > 1}
          onClose={() => setProfileEditorTarget(null)}
          onSave={async (payload, isEdit) => {
            if (isEdit) {
              await onUpdateProfile(payload as UpdateProfileInput);
            } else {
              await onCreateProfile(payload as CreateProfileInput);
            }
          }}
          onDelete={async (id) => {
            await onDeleteProfile(id);
          }}
        />
      )}
    </div>
  );
}

function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label style={{ ...settingRowStyle, cursor: 'pointer' }}>
      <div>
        <div style={{ fontWeight: 600, fontSize: 14 }}>{label}</div>
        <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>{description}</div>
      </div>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        style={{ width: 17, height: 17, accentColor: 'var(--accent-red)', flexShrink: 0, cursor: 'pointer' }}
      />
    </label>
  );
}

const panelStyle: React.CSSProperties = {
  padding: 22,
  borderRadius: 14,
  background: 'var(--bg-card)',
  border: '1px solid var(--border-subtle)',
  display: 'flex',
  flexDirection: 'column',
  gap: 16,
};

const settingRowStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 16,
  paddingTop: 12,
  borderTop: '1px solid var(--border-subtle)',
};

const selectStyle: React.CSSProperties = {
  padding: '8px 12px',
  borderRadius: 8,
  background: '#141414',
  border: '1px solid var(--border-strong)',
  color: 'var(--text-primary)',
  fontSize: 13.5,
};
