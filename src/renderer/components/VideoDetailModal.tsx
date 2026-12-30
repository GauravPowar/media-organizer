import { useState } from 'react';
import {
  AlertTriangle,
  Film,
  Folder,
  ListPlus,
  PictureInPicture2,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type { DetectedMediaType, PlaylistSummary, UiPreferences, VideoRecord } from '@shared/types';
import { formatBytes, formatDuration, formatResolutionLabel } from '../utils/format';
import { DEFAULT_UI_PREFERENCES } from '../utils/theme';

interface VideoDetailModalProps {
  video: VideoRecord;
  playlists: PlaylistSummary[];
  uiPrefs?: UiPreferences;
  onClose: () => void;
  onAddToPlaylist: (playlistId: number, videoId: number) => Promise<void>;
  onCreatePlaylistWithVideo: (name: string, videoId: number) => Promise<void>;
  onPlay?: (video: VideoRecord, restart?: boolean, pip?: boolean) => void;
  onRefreshMetadata?: (video: VideoRecord) => Promise<void>;
  onOpenMatchModal?: (video: VideoRecord) => void;
  onClearMetadata?: (video: VideoRecord) => Promise<void>;
  onUpdateOrganization?: (req: {
    videoId: number;
    detectedType: DetectedMediaType;
    virtualSeriesTitle: string | null;
    seasonNumber: number | null;
    episodeNumber: number | null;
  }) => Promise<void>;
}

export function VideoDetailModal({
  video,
  playlists,
  uiPrefs = DEFAULT_UI_PREFERENCES,
  onClose,
  onAddToPlaylist,
  onCreatePlaylistWithVideo,
  onPlay,
  onRefreshMetadata,
  onOpenMatchModal,
  onClearMetadata,
  onUpdateOrganization,
}: VideoDetailModalProps) {
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string>(
    playlists[0] ? String(playlists[0].id) : ''
  );
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [refreshingMeta, setRefreshingMeta] = useState(false);

  const enriched = video.enriched;
  const [orgType, setOrgType] = useState<DetectedMediaType>(enriched?.detectedType ?? 'movie');
  const [orgSeriesTitle, setOrgSeriesTitle] = useState(
    enriched?.virtualSeriesTitle ?? enriched?.parsedTitle ?? ''
  );
  const [orgSeason, setOrgSeason] = useState(
    enriched?.parsedSeason != null ? String(enriched.parsedSeason) : ''
  );
  const [orgEpisode, setOrgEpisode] = useState(
    enriched?.parsedEpisode != null ? String(enriched.parsedEpisode) : ''
  );
  const hasMatchedEntity =
    Boolean(enriched?.officialTitle) &&
    (enriched?.matchStatus === 'matched' || enriched?.matchStatus === 'manual');

  const bannerImage =
    enriched?.backdropUrl || enriched?.episodeStillUrl || video.thumbnailUrl || enriched?.posterUrl;

  const handleAddExisting = async () => {
    const pid = Number(selectedPlaylistId);
    if (!pid) return;
    setSaving(true);
    try {
      await onAddToPlaylist(pid, video.id);
      const match = playlists.find((p) => p.id === pid);
      setFeedback(`Added to "${match?.name ?? 'playlist'}"`);
    } finally {
      setSaving(false);
    }
  };

  const handleCreateAndAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newPlaylistName.trim();
    if (!trimmed) return;
    setSaving(true);
    try {
      await onCreatePlaylistWithVideo(trimmed, video.id);
      setNewPlaylistName('');
      setFeedback(`Created "${trimmed}" and added video`);
    } finally {
      setSaving(false);
    }
  };

  const handleRefresh = async () => {
    if (!onRefreshMetadata) return;
    setRefreshingMeta(true);
    try {
      await onRefreshMetadata(video);
    } finally {
      setRefreshingMeta(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div
          style={{
            position: 'relative',
            aspectRatio: '16 / 9',
            background: '#111',
            overflow: 'hidden',
          }}
        >
          {bannerImage ? (
            <img
              src={bannerImage}
              alt={enriched?.officialTitle || video.title}
              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
            />
          ) : (
            <div style={{ width: '100%', height: '100%', display: 'grid', placeItems: 'center' }}>
              <Film size={54} color="rgba(255,255,255,0.3)" />
            </div>
          )}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background:
                'linear-gradient(0deg, #1b1b1b 0%, rgba(27,27,27,0.4) 55%, rgba(0,0,0,0.4) 100%)',
            }}
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            style={{
              position: 'absolute',
              top: 14,
              right: 14,
              width: 36,
              height: 36,
              borderRadius: 999,
              border: '1px solid rgba(255,255,255,0.2)',
              background: 'rgba(15,15,15,0.8)',
              color: '#fff',
              cursor: 'pointer',
              display: 'grid',
              placeItems: 'center',
            }}
          >
            <X size={18} />
          </button>

          <div
            style={{
              position: 'absolute',
              bottom: 18,
              left: 24,
              right: 24,
              display: 'flex',
              alignItems: 'flex-end',
              gap: 16,
            }}
          >
            {enriched?.posterUrl && (
              <img
                src={enriched.posterUrl}
                alt={`${enriched.officialTitle ?? video.title} poster`}
                style={{
                  width: 84,
                  height: 124,
                  objectFit: 'cover',
                  borderRadius: 8,
                  border: '1px solid rgba(255,255,255,0.28)',
                  boxShadow: '0 8px 20px rgba(0,0,0,0.8)',
                  flexShrink: 0,
                }}
              />
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
              <h2 style={{ margin: 0, fontSize: 22, fontWeight: 700, lineHeight: 1.25 }}>
                {hasMatchedEntity ? enriched!.officialTitle : video.title}
              </h2>
              {hasMatchedEntity && (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', fontSize: 12.5, color: '#e5e5e5' }}>
                  {uiPrefs.showRatingsAndYear && enriched!.releaseYear && (
                    <span>{enriched!.releaseYear}</span>
                  )}
                  {uiPrefs.showRatingsAndYear && enriched!.rating != null && (
                    <span style={{ color: '#fbbf24', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                      <Star size={12} fill="#fbbf24" />
                      {enriched!.rating.toFixed(1)}
                    </span>
                  )}
                  {uiPrefs.showDurationBadges && enriched!.runtimeMinutes != null && (
                    <span>{enriched!.runtimeMinutes} min</span>
                  )}
                  {uiPrefs.showFileInfoTags && enriched!.provider && (
                    <span>{enriched!.provider.toUpperCase()}</span>
                  )}
                </div>
              )}
              {onPlay && (
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => onPlay(video, false)}
                  >
                    <Play size={16} fill="#fff" />
                    {video.positionSeconds > 5 && !video.completed
                      ? `Resume from ${formatDuration(video.positionSeconds)}`
                      : 'Play Video'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => onPlay(video, false, true)}
                    title="Watch in Picture-in-Picture with subtitles on"
                  >
                    <PictureInPicture2 size={15} />
                    PiP
                  </button>
                  {video.positionSeconds > 5 && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => onPlay(video, true)}
                    >
                      <RotateCcw size={15} />
                      Restart from Beginning
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {onRefreshMetadata && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={refreshingMeta}
                  onClick={() => void handleRefresh()}
                >
                  <RefreshCw size={14} />
                  {refreshingMeta ? 'Refreshing...' : 'Refresh Metadata'}
                </button>
              )}
              {onOpenMatchModal && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={
                    enriched?.matchStatus === 'ambiguous'
                      ? { borderColor: 'rgba(245, 158, 11, 0.6)', color: '#fbbf24' }
                      : undefined
                  }
                  onClick={() => onOpenMatchModal(video)}
                >
                  {enriched?.matchStatus === 'ambiguous' ? (
                    <AlertTriangle size={14} />
                  ) : (
                    <Search size={14} />
                  )}
                  {enriched?.matchStatus === 'ambiguous' ? 'Review Match' : 'Fix / Manual Match'}
                </button>
              )}
              {onClearMetadata && enriched && enriched.matchStatus !== 'unmatched' && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ color: '#ff8a8f' }}
                  onClick={() => void onClearMetadata(video)}
                >
                  <Trash2 size={14} />
                  Clear Metadata
                </button>
              )}
            </div>
          </div>

          {hasMatchedEntity && (
            <div
              style={{
                padding: 16,
                borderRadius: 12,
                background: '#141414',
                border: '1px solid var(--border-subtle)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              {enriched!.alternativeTitles.length > 0 && (
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  Also known as: {enriched!.alternativeTitles.slice(0, 3).join(' • ')}
                </div>
              )}

              {enriched!.parsedSeason != null && enriched!.parsedEpisode != null && (
                <div
                  style={{
                    display: 'flex',
                    gap: 12,
                    padding: 10,
                    borderRadius: 10,
                    background: 'rgba(255,255,255,0.04)',
                    alignItems: 'center',
                  }}
                >
                  {enriched!.episodeStillUrl && (
                    <img
                      src={enriched!.episodeStillUrl}
                      alt={enriched!.episodeTitle ?? 'Episode still'}
                      style={{
                        width: 112,
                        height: 64,
                        objectFit: 'cover',
                        borderRadius: 6,
                        flexShrink: 0,
                      }}
                    />
                  )}
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 13.5 }}>
                      Season {enriched!.parsedSeason}, Episode {enriched!.parsedEpisode}
                      {enriched!.episodeTitle ? ` — ${enriched!.episodeTitle}` : ''}
                    </div>
                    {enriched!.episodeAirDate && (
                      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                        Air Date: {enriched!.episodeAirDate}
                      </div>
                    )}
                    {enriched!.episodeSynopsis && (
                      <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 4 }}>
                        {enriched!.episodeSynopsis}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {enriched!.synopsis && (
                <div style={{ fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                  {enriched!.synopsis}
                </div>
              )}

              {enriched!.genres.length > 0 && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {enriched!.genres.map((genre) => (
                    <span
                      key={genre}
                      style={{
                        padding: '3px 9px',
                        borderRadius: 999,
                        background: 'rgba(255,255,255,0.08)',
                        fontSize: 11.5,
                        color: '#e5e5e5',
                      }}
                    >
                      {genre}
                    </span>
                  ))}
                </div>
              )}

              {enriched!.cast.length > 0 && (
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                  <strong>Cast / Characters:</strong> {enriched!.cast.slice(0, 8).join(', ')}
                </div>
              )}

              {enriched!.attributionText && (
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  {enriched!.attributionText}
                </div>
              )}
            </div>
          )}

          {!hasMatchedEntity && enriched?.lastError && (
            <div
              style={{
                padding: '10px 14px',
                borderRadius: 10,
                background: 'rgba(245, 158, 11, 0.12)',
                border: '1px solid rgba(245, 158, 11, 0.35)',
                fontSize: 12.5,
                color: '#fde68a',
              }}
            >
              {enriched.lastError}
            </div>
          )}

          {onUpdateOrganization && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const sNum = orgSeason.trim() ? Number.parseInt(orgSeason.trim(), 10) : null;
                const eNum = orgEpisode.trim() ? Number.parseInt(orgEpisode.trim(), 10) : null;
                await onUpdateOrganization({
                  videoId: video.id,
                  detectedType: orgType,
                  virtualSeriesTitle:
                    orgType === 'movie' ? null : orgSeriesTitle.trim() || video.title,
                  seasonNumber: orgType === 'movie' ? null : sNum !== null && Number.isFinite(sNum) ? sNum : 1,
                  episodeNumber: orgType === 'movie' ? null : eNum !== null && Number.isFinite(eNum) ? eNum : null,
                });
                setFeedback('Saved virtual SQLite organization (original file untouched)');
              }}
              style={{
                padding: 14,
                borderRadius: 12,
                background: '#141414',
                border: '1px solid var(--border-subtle)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ fontSize: 13, fontWeight: 600 }}>
                Virtual Organization (SQLite only — never alters files)
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <select
                  value={orgType}
                  onChange={(e) => setOrgType(e.target.value as DetectedMediaType)}
                  style={orgInputStyle}
                >
                  <option value="movie">Movie</option>
                  <option value="tv">TV Show</option>
                  <option value="anime">Anime</option>
                </select>
                {orgType !== 'movie' && (
                  <>
                    <input
                      type="text"
                      value={orgSeriesTitle}
                      onChange={(e) => setOrgSeriesTitle(e.target.value)}
                      placeholder="Series title"
                      style={{ ...orgInputStyle, flex: 1, minWidth: 160 }}
                    />
                    <input
                      type="number"
                      min={0}
                      value={orgSeason}
                      onChange={(e) => setOrgSeason(e.target.value)}
                      placeholder="Season"
                      style={{ ...orgInputStyle, width: 82 }}
                    />
                    <input
                      type="number"
                      min={1}
                      value={orgEpisode}
                      onChange={(e) => setOrgEpisode(e.target.value)}
                      placeholder="Ep # (optional)"
                      style={{ ...orgInputStyle, width: 112 }}
                    />
                  </>
                )}
                <button type="submit" className="btn btn-secondary" style={{ padding: '7px 12px', fontSize: 12.5 }}>
                  Save Virtual Tags
                </button>
              </div>
            </form>
          )}

          {uiPrefs.showFileInfoTags ? (
            <>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                  gap: 12,
                }}
              >
                <MetaItem label="Duration" value={formatDuration(video.durationSeconds)} />
                <MetaItem
                  label="Resolution"
                  value={
                    video.width > 0
                      ? `${video.width}×${video.height} (${formatResolutionLabel(video.width, video.height)})`
                      : 'Unknown'
                  }
                />
                <MetaItem label="File Size" value={formatBytes(video.fileSize)} />
                <MetaItem label="Format" value={video.extension.replace('.', '').toUpperCase()} />
                <MetaItem
                  label="Codecs"
                  value={
                    [video.videoCodec?.toUpperCase(), video.audioCodec?.toUpperCase()]
                      .filter(Boolean)
                      .join(' / ') || 'Unknown'
                  }
                />
                <MetaItem label="Parent Folder" value={video.parentFolder} />
              </div>

              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: 10,
                  background: '#141414',
                  border: '1px solid var(--border-subtle)',
                  fontSize: 12.5,
                  color: 'var(--text-secondary)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  wordBreak: 'break-all',
                }}
              >
                <Folder size={16} color="var(--accent-red)" style={{ flexShrink: 0 }} />
                <span>{video.filePath}</span>
              </div>
            </>
          ) : (
            <details
              style={{
                padding: '10px 14px',
                borderRadius: 10,
                background: '#141414',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <summary
                style={{
                  cursor: 'pointer',
                  fontSize: 13,
                  fontWeight: 600,
                  color: 'var(--text-secondary)',
                }}
              >
                File & Technical Details
              </summary>
              <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                    gap: 10,
                  }}
                >
                  <MetaItem label="Duration" value={formatDuration(video.durationSeconds)} />
                  <MetaItem
                    label="Resolution"
                    value={
                      video.width > 0
                        ? `${video.width}×${video.height} (${formatResolutionLabel(video.width, video.height)})`
                        : 'Unknown'
                    }
                  />
                  <MetaItem label="File Size" value={formatBytes(video.fileSize)} />
                  <MetaItem label="Format" value={video.extension.replace('.', '').toUpperCase()} />
                  <MetaItem
                    label="Codecs"
                    value={
                      [video.videoCodec?.toUpperCase(), video.audioCodec?.toUpperCase()]
                        .filter(Boolean)
                        .join(' / ') || 'Unknown'
                    }
                  />
                  <MetaItem label="Parent Folder" value={video.parentFolder} />
                </div>
                <div
                  style={{
                    fontSize: 12,
                    color: 'var(--text-muted)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    wordBreak: 'break-all',
                  }}
                >
                  <Folder size={14} color="var(--accent-red)" style={{ flexShrink: 0 }} />
                  <span>{video.filePath}</span>
                </div>
              </div>
            </details>
          )}

          <div
            style={{
              paddingTop: 16,
              borderTop: '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div style={{ fontWeight: 600, fontSize: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
              <ListPlus size={16} color="#e50914" />
              Add to Playlist
            </div>

            {playlists.length > 0 && (
              <div style={{ display: 'flex', gap: 8 }}>
                <select
                  value={selectedPlaylistId}
                  onChange={(e) => setSelectedPlaylistId(e.target.value)}
                  style={{
                    flex: 1,
                    padding: '9px 12px',
                    borderRadius: 8,
                    background: '#141414',
                    border: '1px solid var(--border-strong)',
                    color: 'var(--text-primary)',
                    fontSize: 13,
                  }}
                >
                  {playlists.map((pl) => (
                    <option key={pl.id} value={pl.id}>
                      {pl.name} ({pl.itemCount} videos)
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={saving || !selectedPlaylistId}
                  onClick={() => void handleAddExisting()}
                >
                  Add
                </button>
              </div>
            )}

            <form onSubmit={(e) => void handleCreateAndAdd(e)} style={{ display: 'flex', gap: 8 }}>
              <input
                type="text"
                value={newPlaylistName}
                onChange={(e) => setNewPlaylistName(e.target.value)}
                placeholder="Or create a new playlist..."
                style={{
                  flex: 1,
                  padding: '9px 12px',
                  borderRadius: 8,
                  background: '#141414',
                  border: '1px solid var(--border-subtle)',
                  color: 'var(--text-primary)',
                  fontSize: 13,
                }}
              />
              <button
                type="submit"
                className="btn btn-primary"
                disabled={saving || !newPlaylistName.trim()}
              >
                Create & Add
              </button>
            </form>

            {feedback && (
              <div style={{ fontSize: 13, color: '#4ade80', fontWeight: 500 }}>{feedback}</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

const orgInputStyle: React.CSSProperties = {
  padding: '7px 10px',
  borderRadius: 8,
  background: '#1b1b1b',
  border: '1px solid var(--border-strong)',
  color: 'var(--text-primary)',
  fontSize: 12.5,
};

function MetaItem({ label, value }: { label: string; value: string }) {
  return (
    <div
      style={{
        padding: '10px 12px',
        borderRadius: 10,
        background: '#141414',
        border: '1px solid var(--border-subtle)',
      }}
    >
      <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
        {label}
      </div>
      <div style={{ fontSize: 13.5, fontWeight: 600, marginTop: 4, color: 'var(--text-primary)' }}>
        {value}
      </div>
    </div>
  );
}
