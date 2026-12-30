import { useMemo } from 'react';
import { ArrowRight, Film, Info, Play, Sparkles, Star, Tv } from 'lucide-react';
import type { NavSection, UiPreferences, VideoRecord, VirtualLibraryOverview } from '@shared/types';
import { VideoCard } from '../components/VideoCard';
import { SeriesPosterCard } from './LibraryPage';
import { formatBytes, formatDuration, formatResolutionLabel } from '../utils/format';
import { DEFAULT_UI_PREFERENCES } from '../utils/theme';

interface HomePageProps {
  videos: VideoRecord[];
  continueWatching: VideoRecord[];
  virtualLibrary: VirtualLibraryOverview | null;
  uiPrefs?: UiPreferences;
  onNavigate: (section: NavSection) => void;
  onOpenFolders: () => void;
  onOpenSeries: (seriesKey: string) => void;
  onOpenDetails: (video: VideoRecord) => void;
  onAddToPlaylist: (video: VideoRecord) => void;
  onPlay?: (video: VideoRecord) => void;
}

export function HomePage({
  videos,
  continueWatching,
  virtualLibrary,
  uiPrefs = DEFAULT_UI_PREFERENCES,
  onNavigate,
  onOpenFolders,
  onOpenSeries,
  onOpenDetails,
  onAddToPlaylist,
  onPlay,
}: HomePageProps) {
  const featured = useMemo(() => {
    if (continueWatching.length > 0) return continueWatching[0];
    const withBackdrop = videos.find((v) => v.enriched?.backdropUrl && v.durationSeconds > 60);
    if (withBackdrop) return withBackdrop;
    const withThumb = videos.find((v) => v.thumbnailUrl && v.durationSeconds > 60);
    return withThumb ?? videos[0] ?? null;
  }, [continueWatching, videos]);

  const folderGroups = useMemo(() => {
    const groups = new Map<string, VideoRecord[]>();
    for (const video of videos) {
      const topFolder = video.relativeFolder
        ? video.relativeFolder.split('\\')[0]
        : video.parentFolder;
      const list = groups.get(topFolder);
      if (list) {
        list.push(video);
      } else {
        groups.set(topFolder, [video]);
      }
    }
    return Array.from(groups.entries())
      .map(([name, items]) => ({ name, items }))
      .sort((a, b) => b.items.length - a.items.length)
      .slice(0, 6);
  }, [videos]);

  const recentVideos = useMemo(() => {
    return [...videos]
      .sort((a, b) => b.modifiedMs - a.modifiedMs)
      .slice(0, 18);
  }, [videos]);

  if (!featured) {
    return (
      <div
        style={{
          padding: '64px 24px',
          textAlign: 'center',
          background: 'var(--bg-card)',
          borderRadius: 16,
          border: '1px solid var(--border-subtle)',
        }}
      >
        <Film size={44} color="#e50914" style={{ marginBottom: 12 }} />
        <h2 style={{ margin: '0 0 8px' }}>Your video library is empty</h2>
        <p style={{ color: 'var(--text-secondary)', margin: '0 0 20px' }}>
          Check your library folder in Settings or run a manual rescan.
        </p>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => onNavigate('settings')}
        >
          Open Settings
        </button>
      </div>
    );
  }

  const featuredMeta =
    featured.enriched &&
    (featured.enriched.matchStatus === 'matched' || featured.enriched.matchStatus === 'manual') &&
    featured.enriched.officialTitle
      ? featured.enriched
      : null;

  const heroImage =
    featuredMeta?.backdropUrl || featured.thumbnailUrl || featuredMeta?.posterUrl || null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 34 }}>
      <section className="hero-banner">
        {heroImage && (
          <img
            src={heroImage}
            alt={featuredMeta?.officialTitle || featured.title}
            className="hero-backdrop"
          />
        )}
        <div className="hero-scrim" />
        <div
          className="hero-body"
          style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 22 }}
        >
          {featuredMeta?.posterUrl && (
            <img
              src={featuredMeta.posterUrl}
              alt={`${featuredMeta.officialTitle} poster`}
              style={{
                width: 112,
                height: 166,
                objectFit: 'cover',
                borderRadius: 10,
                border: '1px solid rgba(255,255,255,0.22)',
                boxShadow: '0 10px 28px rgba(0,0,0,0.75)',
                flexShrink: 0,
              }}
            />
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <span
                style={{
                  padding: '4px 10px',
                  borderRadius: 6,
                  background: 'var(--accent-red)',
                  color: '#fff',
                  fontSize: 11,
                  fontWeight: 700,
                  letterSpacing: '0.06em',
                  textTransform: 'uppercase',
                }}
              >
                {continueWatching.length > 0 ? 'Continue Watching' : 'Featured in Library'}
              </span>
              {uiPrefs.showRatingsAndYear && featuredMeta?.releaseYear && (
                <span style={pillTagStyle}>{featuredMeta.releaseYear}</span>
              )}
              {uiPrefs.showRatingsAndYear && featuredMeta?.rating != null && (
                <span style={{ ...pillTagStyle, color: '#fbbf24', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <Star size={11} fill="#fbbf24" />
                  {featuredMeta.rating.toFixed(1)}
                </span>
              )}
              {uiPrefs.showFileInfoTags && featured.height > 0 && (
                <span style={pillTagStyle}>
                  {formatResolutionLabel(featured.width, featured.height)}
                </span>
              )}
              {uiPrefs.showFileInfoTags && (
                <span style={pillTagStyle}>{featured.extension.replace('.', '').toUpperCase()}</span>
              )}
              {uiPrefs.showDurationBadges && featured.durationSeconds > 0 && (
                <span style={pillTagStyle}>{formatDuration(featured.durationSeconds)}</span>
              )}
              {uiPrefs.showFileInfoTags && (
                <span style={pillTagStyle}>{formatBytes(featured.fileSize)}</span>
              )}
            </div>

            <h1
              style={{
                margin: 0,
                fontSize: 'clamp(24px, 3vw, 38px)',
                fontWeight: 800,
                lineHeight: 1.15,
                letterSpacing: '-0.02em',
              }}
            >
              {featuredMeta?.officialTitle || featured.title}
            </h1>

            {featuredMeta?.parsedSeason != null && featuredMeta?.parsedEpisode != null && (
              <div style={{ fontSize: 14, color: '#e5e5e5', fontWeight: 600 }}>
                S{String(featuredMeta.parsedSeason).padStart(2, '0')}E
                {String(featuredMeta.parsedEpisode).padStart(2, '0')}
                {featuredMeta.episodeTitle ? ` — ${featuredMeta.episodeTitle}` : ''}
              </div>
            )}

            {featuredMeta?.synopsis ? (
              <p
                style={{
                  margin: 0,
                  maxWidth: 680,
                  fontSize: 13.5,
                  color: 'rgba(255,255,255,0.82)',
                  lineHeight: 1.5,
                  display: '-webkit-box',
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: 'vertical',
                  overflow: 'hidden',
                }}
              >
                {featuredMeta.synopsis}
              </p>
            ) : (
              <div style={{ fontSize: 14, color: 'var(--text-secondary)' }}>
                Folder: <strong style={{ color: 'var(--text-primary)' }}>{featured.parentFolder}</strong>
                {uiPrefs.showFileInfoTags && featured.videoCodec
                  ? ` • ${featured.videoCodec.toUpperCase()}`
                  : ''}
                {uiPrefs.showFileInfoTags && featured.audioCodec
                  ? ` • ${featured.audioCodec.toUpperCase()}`
                  : ''}
              </div>
            )}

            <div style={{ display: 'flex', gap: 12, marginTop: 4, flexWrap: 'wrap' }}>
              {onPlay && (
                <button type="button" className="btn btn-primary" onClick={() => onPlay(featured)}>
                  <Play size={16} fill="#fff" />
                  {featured.positionSeconds > 5 && !featured.completed
                    ? `Resume (${formatDuration(featured.positionSeconds)})`
                    : 'Play Now'}
                </button>
              )}
              <button
                type="button"
                className={onPlay ? 'btn btn-secondary' : 'btn btn-primary'}
                onClick={() => onOpenDetails(featured)}
              >
                <Info size={16} />
                Video Details
              </button>
            </div>
          </div>
        </div>
      </section>

      {continueWatching.length > 0 && (
        <section>
          <div className="section-header">
            <h2 className="section-title">Continue Watching</h2>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => onNavigate('continue-watching')}
            >
              View All <ArrowRight size={15} />
            </button>
          </div>
          <div className="carousel-row">
            {continueWatching.slice(0, 12).map((video) => (
              <VideoCard
                key={video.id}
                video={video}
                uiPrefs={uiPrefs}
                onOpenDetails={onOpenDetails}
                onPlay={onPlay}
                onAddToPlaylist={onAddToPlaylist}
              />
            ))}
          </div>
        </section>
      )}

      {virtualLibrary && virtualLibrary.animeSeries.length > 0 && (
        <section>
          <div className="section-header">
            <h2 className="section-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Sparkles size={17} color="#e50914" />
              Anime Series ({virtualLibrary.animeSeries.length})
            </h2>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => onNavigate('library')}
            >
              Open Library <ArrowRight size={15} />
            </button>
          </div>
          <div className="poster-grid">
            {virtualLibrary.animeSeries.slice(0, 12).map((series) => (
              <SeriesPosterCard
                key={series.seriesKey}
                series={series}
                uiPrefs={uiPrefs}
                onOpen={() => onOpenSeries(series.seriesKey)}
              />
            ))}
          </div>
        </section>
      )}

      {virtualLibrary && virtualLibrary.tvSeries.length > 0 && (
        <section>
          <div className="section-header">
            <h2 className="section-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Tv size={17} color="#e50914" />
              TV Shows ({virtualLibrary.tvSeries.length})
            </h2>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => onNavigate('library')}
            >
              Open Library <ArrowRight size={15} />
            </button>
          </div>
          <div className="poster-grid">
            {virtualLibrary.tvSeries.slice(0, 12).map((series) => (
              <SeriesPosterCard
                key={series.seriesKey}
                series={series}
                uiPrefs={uiPrefs}
                onOpen={() => onOpenSeries(series.seriesKey)}
              />
            ))}
          </div>
        </section>
      )}

      {virtualLibrary && virtualLibrary.movies.length > 0 && (
        <section>
          <div className="section-header">
            <h2 className="section-title">Movies ({virtualLibrary.movies.length})</h2>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => onNavigate('library')}
            >
              Open Library <ArrowRight size={15} />
            </button>
          </div>
          <div className="carousel-row">
            {virtualLibrary.movies.slice(0, 12).map((video) => (
              <VideoCard
                key={video.id}
                video={video}
                uiPrefs={uiPrefs}
                onOpenDetails={onOpenDetails}
                onPlay={onPlay}
                onAddToPlaylist={onAddToPlaylist}
              />
            ))}
          </div>
        </section>
      )}

      <section>
        <div className="section-header">
          <h2 className="section-title">Recently Modified in Library</h2>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => onNavigate('library')}
            >
              Browse Library <ArrowRight size={15} />
            </button>
        </div>
        <div className="carousel-row">
          {recentVideos.map((video) => (
            <VideoCard
              key={video.id}
              video={video}
              onOpenDetails={onOpenDetails}
              onPlay={onPlay}
              onAddToPlaylist={onAddToPlaylist}
            />
          ))}
        </div>
      </section>

      {folderGroups.map((group) => (
        <section key={group.name}>
          <div className="section-header">
            <h2 className="section-title">
              {group.name}{' '}
              <span style={{ fontSize: 13, color: 'var(--text-secondary)', fontWeight: 500 }}>
                ({group.items.length})
              </span>
            </h2>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={onOpenFolders}
            >
              Browse in Settings <ArrowRight size={15} />
            </button>
          </div>
          <div className="carousel-row">
            {group.items.slice(0, 18).map((video) => (
              <VideoCard
                key={video.id}
                video={video}
                uiPrefs={uiPrefs}
                onOpenDetails={onOpenDetails}
                onPlay={onPlay}
                onAddToPlaylist={onAddToPlaylist}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

const pillTagStyle: React.CSSProperties = {
  padding: '4px 9px',
  borderRadius: 6,
  background: 'rgba(255, 255, 255, 0.12)',
  color: '#f2f2f2',
  fontSize: 12,
  fontWeight: 600,
};
