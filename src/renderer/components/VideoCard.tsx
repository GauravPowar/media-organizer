import { AlertTriangle, Film, Info, ListPlus, Play, Star, Trash2 } from 'lucide-react';
import type { UiPreferences, VideoRecord } from '@shared/types';
import { formatBytes, formatDuration, formatResolutionLabel } from '../utils/format';
import { DEFAULT_UI_PREFERENCES } from '../utils/theme';

interface VideoCardProps {
  video: VideoRecord;
  uiPrefs?: UiPreferences;
  onOpenDetails: (video: VideoRecord) => void;
  onPlay?: (video: VideoRecord) => void;
  onAddToPlaylist?: (video: VideoRecord) => void;
  onRemoveContinueWatching?: (video: VideoRecord) => void;
}

export function VideoCard({
  video,
  uiPrefs = DEFAULT_UI_PREFERENCES,
  onOpenDetails,
  onPlay,
  onAddToPlaylist,
  onRemoveContinueWatching,
}: VideoCardProps) {
  const enriched = video.enriched;
  const hasMatch =
    Boolean(enriched?.officialTitle) &&
    (enriched?.matchStatus === 'matched' || enriched?.matchStatus === 'manual');
  const isAmbiguous = enriched?.matchStatus === 'ambiguous';

  const cardImage =
    enriched?.episodeStillUrl ||
    enriched?.backdropUrl ||
    video.thumbnailUrl ||
    enriched?.posterUrl ||
    null;

  const displayTitle = hasMatch
    ? enriched!.parsedSeason != null && enriched!.parsedEpisode != null
      ? `${enriched!.officialTitle} • S${String(enriched!.parsedSeason).padStart(2, '0')}E${String(enriched!.parsedEpisode).padStart(2, '0')}`
      : enriched!.officialTitle!
    : video.title;

  const handlePrimaryClick = () => {
    if (onPlay) {
      onPlay(video);
    } else {
      onOpenDetails(video);
    }
  };

  return (
    <article
      className="video-card"
      onClick={handlePrimaryClick}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handlePrimaryClick();
        }
      }}
    >
      <div className="video-thumb-wrap">
        {cardImage ? (
          <img
            src={cardImage}
            alt={displayTitle}
            loading="lazy"
            className="video-thumb-img"
            style={!enriched?.episodeStillUrl && !enriched?.backdropUrl && !video.thumbnailUrl ? { objectPosition: 'center 22%' } : undefined}
          />
        ) : (
          <Film size={34} color="rgba(255,255,255,0.35)" />
        )}

        {enriched?.posterUrl && (
          <img
            src={enriched.posterUrl}
            alt={`${displayTitle} poster`}
            loading="lazy"
            style={{
              position: 'absolute',
              left: 8,
              bottom: 8,
              width: 34,
              height: 50,
              objectFit: 'cover',
              borderRadius: 5,
              border: '1px solid rgba(255,255,255,0.28)',
              boxShadow: '0 4px 12px rgba(0,0,0,0.8)',
              zIndex: 2,
              pointerEvents: 'none',
            }}
          />
        )}

        <div className="video-play-hover">
          <div className="play-circle">
            {onPlay ? <Play size={20} fill="#fff" /> : <Info size={20} />}
          </div>
        </div>

        {uiPrefs.showFileInfoTags && (
          <span className="badge-top-right">
            {video.extension.replace('.', '')}
            {video.height > 0 ? ` • ${formatResolutionLabel(video.width, video.height)}` : ''}
          </span>
        )}

        {isAmbiguous && (
          <span
            style={{
              position: 'absolute',
              top: 8,
              left: 8,
              padding: '3px 7px',
              borderRadius: 5,
              background: 'rgba(245, 158, 11, 0.9)',
              color: '#111',
              fontSize: 10.5,
              fontWeight: 700,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              zIndex: 2,
            }}
          >
            <AlertTriangle size={11} />
            Needs Review
          </span>
        )}

        {uiPrefs.showDurationBadges && video.durationSeconds > 0 && (
          <span className="badge-bottom-right">{formatDuration(video.durationSeconds)}</span>
        )}

        {video.progressPercent > 0 && !video.completed && (
          <div className="progress-track">
            <div
              className="progress-fill"
              style={{ width: `${Math.min(100, Math.max(2, video.progressPercent))}%` }}
            />
          </div>
        )}
      </div>

      <div className="card-body">
        <div className="card-title" title={uiPrefs.showFileInfoTags ? video.fileName : displayTitle}>
          {displayTitle}
        </div>

        <div className="card-meta-row">
            <span
              title={enriched?.episodeTitle || video.relativeFolder || video.parentFolder}
              style={{
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              {hasMatch ? (
                <>
                  {uiPrefs.showRatingsAndYear && enriched?.rating != null && (
                    <span style={{ color: '#fbbf24', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                      <Star size={11} fill="#fbbf24" />
                      {enriched.rating.toFixed(1)}
                    </span>
                  )}
                  {uiPrefs.showRatingsAndYear && enriched?.releaseYear && (
                    <span>{enriched.releaseYear}</span>
                  )}
                  {enriched?.episodeTitle && (
                    <span>
                      {uiPrefs.showRatingsAndYear && (enriched?.rating != null || enriched?.releaseYear)
                        ? `• ${enriched.episodeTitle}`
                        : enriched.episodeTitle}
                    </span>
                  )}
                </>
              ) : (
                video.parentFolder
              )}
            </span>
            {uiPrefs.showFileInfoTags && (
              <span style={{ flexShrink: 0 }}>{formatBytes(video.fileSize)}</span>
            )}
          </div>

        {uiPrefs.showCardActionBar && (onAddToPlaylist || onRemoveContinueWatching || onPlay) && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 6,
              paddingTop: 4,
              borderTop: '1px solid var(--border-subtle)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="btn btn-ghost"
              style={{ padding: '4px 8px', fontSize: 12 }}
              onClick={() => onOpenDetails(video)}
            >
              <Info size={13} />
              Details
            </button>

            <div style={{ display: 'flex', gap: 4 }}>
              {onAddToPlaylist && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ padding: '4px 8px', fontSize: 12 }}
                  onClick={() => onAddToPlaylist(video)}
                  title="Add to playlist"
                >
                  <ListPlus size={13} />
                  Playlist
                </button>
              )}
              {onRemoveContinueWatching && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ padding: '4px 8px', fontSize: 12, color: '#ff8a8f' }}
                  onClick={() => onRemoveContinueWatching(video)}
                  title="Remove from Continue Watching"
                >
                  <Trash2 size={13} />
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </article>
  );
}
