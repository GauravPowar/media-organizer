import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Clapperboard,
  Film,
  Hash,
  Info,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Tv,
} from 'lucide-react';
import type {
  DetectedMediaType,
  UiPreferences,
  VideoRecord,
  VirtualLibraryOverview,
  VirtualSeriesSummary,
} from '@shared/types';
import { VideoCard } from '../components/VideoCard';
import { formatBytes, formatDuration, formatResolutionLabel } from '../utils/format';
import { DEFAULT_UI_PREFERENCES } from '../utils/theme';

type LibraryFilter = 'all' | 'anime' | 'tv' | 'movies';

interface LibraryPageProps {
  library: VirtualLibraryOverview | null;
  allVideos: VideoRecord[];
  uiPrefs?: UiPreferences;
  selectedSeriesKey: string | null;
  onSelectSeriesKey: (key: string | null) => void;
  onOpenDetails: (video: VideoRecord) => void;
  onAddToPlaylist: (video: VideoRecord) => void;
  onPlay: (video: VideoRecord, queue?: VideoRecord[], playlistId?: number | null, restart?: boolean) => void;
  onEnrichMetadata: () => Promise<void>;
  onOpenMatchForSeries: (video: VideoRecord, series: VirtualSeriesSummary) => void;
  onRefreshVideoMetadata: (videoId: number) => Promise<void>;
  onUpdateOrganization: (req: {
    videoId: number;
    detectedType?: DetectedMediaType;
    seasonNumber?: number | null;
    episodeNumber?: number | null;
  }) => Promise<void>;
}

export function LibraryPage({
  library,
  allVideos,
  uiPrefs = DEFAULT_UI_PREFERENCES,
  selectedSeriesKey,
  onSelectSeriesKey,
  onOpenDetails,
  onAddToPlaylist,
  onPlay,
  onEnrichMetadata,
  onOpenMatchForSeries,
  onRefreshVideoMetadata,
  onUpdateOrganization,
}: LibraryPageProps) {
  const [filter, setFilter] = useState<LibraryFilter>('all');

  const selectedSeries = useMemo(() => {
    if (!selectedSeriesKey || !library) return null;
    return (
      library.animeSeries.find((s) => s.seriesKey === selectedSeriesKey) ??
      library.tvSeries.find((s) => s.seriesKey === selectedSeriesKey) ??
      null
    );
  }, [library, selectedSeriesKey]);

  const representativeVideoMap = useMemo(() => {
    const map = new Map<number, VideoRecord>();
    for (const v of allVideos) {
      map.set(v.id, v);
    }
    return map;
  }, [allVideos]);

  if (!library) {
    return <div style={{ padding: 32, color: 'var(--text-secondary)' }}>Loading virtual library...</div>;
  }

  if (selectedSeries) {
    const repVideo = representativeVideoMap.get(selectedSeries.representativeVideoId);
    return (
      <SeriesDetailView
        series={selectedSeries}
        uiPrefs={uiPrefs}
        representativeVideo={repVideo ?? selectedSeries.seasons[0]?.episodes[0]}
        onBack={() => onSelectSeriesKey(null)}
        onPlay={onPlay}
        onOpenDetails={onOpenDetails}
        onFixMatch={() => {
          const target = repVideo ?? selectedSeries.seasons[0]?.episodes[0];
          if (target) {
            onOpenMatchForSeries(target, selectedSeries);
          }
        }}
        onRefreshSeries={async () => {
          const target = repVideo ?? selectedSeries.seasons[0]?.episodes[0];
          if (target) {
            await onRefreshVideoMetadata(target.id);
          }
        }}
        onUpdateOrganization={onUpdateOrganization}
      />
    );
  }

  const totalItems =
    library.animeSeries.length + library.tvSeries.length + library.movies.length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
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
          <h1 className="section-title" style={{ fontSize: 26 }}>
            Virtual Media Library
          </h1>
          <p style={{ margin: '5px 0 0', color: 'var(--text-secondary)', fontSize: 13.5 }}>
            Organized virtually from folder structure & metadata without touching your original files.
          </p>
        </div>

        <button type="button" className="btn btn-primary" onClick={() => void onEnrichMetadata()}>
          <Sparkles size={15} />
          Enrich Metadata
        </button>
      </div>

      <div className="season-tabs">
        {(
          [
            { id: 'all', label: `All (${totalItems})` },
            { id: 'anime', label: `Anime (${library.animeSeries.length})` },
            { id: 'tv', label: `TV Shows (${library.tvSeries.length})` },
            { id: 'movies', label: `Movies (${library.movies.length})` },
          ] as Array<{ id: LibraryFilter; label: string }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={`season-tab ${filter === tab.id ? 'active' : ''}`}
            onClick={() => setFilter(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {filter === 'all' && library.continueWatching.length > 0 && (
        <section>
          <div className="section-header">
            <h2 className="section-title">Continue Watching</h2>
          </div>
          <div className="carousel-row">
            {library.continueWatching.slice(0, 12).map((video) => (
              <VideoCard
                key={video.id}
                video={video}
                uiPrefs={uiPrefs}
                onOpenDetails={onOpenDetails}
                onPlay={(v) => onPlay(v, library.continueWatching)}
                onAddToPlaylist={onAddToPlaylist}
              />
            ))}
          </div>
        </section>
      )}

      {(filter === 'all' || filter === 'anime') && library.animeSeries.length > 0 && (
        <section>
          <div className="section-header">
            <h2 className="section-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Sparkles size={18} color="#e50914" />
              Anime ({library.animeSeries.length})
            </h2>
          </div>
          <div className="poster-grid">
            {library.animeSeries.map((series) => (
              <SeriesPosterCard
                key={series.seriesKey}
                series={series}
                uiPrefs={uiPrefs}
                onOpen={() => onSelectSeriesKey(series.seriesKey)}
              />
            ))}
          </div>
        </section>
      )}

      {(filter === 'all' || filter === 'tv') && library.tvSeries.length > 0 && (
        <section>
          <div className="section-header">
            <h2 className="section-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Tv size={18} color="#e50914" />
              TV Shows ({library.tvSeries.length})
            </h2>
          </div>
          <div className="poster-grid">
            {library.tvSeries.map((series) => (
              <SeriesPosterCard
                key={series.seriesKey}
                series={series}
                uiPrefs={uiPrefs}
                onOpen={() => onSelectSeriesKey(series.seriesKey)}
              />
            ))}
          </div>
        </section>
      )}

      {(filter === 'all' || filter === 'movies') && library.movies.length > 0 && (
        <section>
          <div className="section-header">
            <h2 className="section-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Clapperboard size={18} color="#e50914" />
              Movies ({library.movies.length})
            </h2>
          </div>
          <div className="poster-grid">
            {library.movies.map((movie) => (
              <MoviePosterCard
                key={movie.id}
                movie={movie}
                uiPrefs={uiPrefs}
                onPlay={() => onPlay(movie, library.movies)}
                onOpenDetails={() => onOpenDetails(movie)}
              />
            ))}
          </div>
        </section>
      )}

      {totalItems === 0 && (
        <div
          style={{
            padding: 48,
            textAlign: 'center',
            background: 'var(--bg-card)',
            borderRadius: 14,
            border: '1px solid var(--border-subtle)',
            color: 'var(--text-secondary)',
          }}
        >
          No library items scanned yet. Click Scan Now in top navigation or check Settings.
        </div>
      )}
    </div>
  );
}

export function SeriesPosterCard({
  series,
  uiPrefs = DEFAULT_UI_PREFERENCES,
  onOpen,
}: {
  series: VirtualSeriesSummary;
  uiPrefs?: UiPreferences;
  onOpen: () => void;
}) {
  const artwork = series.posterUrl || series.backdropUrl;
  return (
    <article
      className="poster-card"
      onClick={onOpen}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen();
        }
      }}
    >
      <div className="poster-art-wrap">
        {artwork ? (
          <img src={artwork} alt={series.title} loading="lazy" className="poster-art-img" />
        ) : (
          <Film size={40} color="rgba(255,255,255,0.3)" />
        )}

        {uiPrefs.showMediaTypeBadges && (
          <span
            className="badge-top-right"
            style={{
              background: 'rgba(12, 12, 12, 0.86)',
            }}
          >
            {series.mediaType.toUpperCase()}
          </span>
        )}

        {series.matchStatus === 'ambiguous' && (
          <span
            style={{
              position: 'absolute',
              top: 8,
              left: 8,
              padding: '3px 7px',
              borderRadius: 5,
              background: 'rgba(245, 158, 11, 0.92)',
              color: '#111',
              fontSize: 10.5,
              fontWeight: 700,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 3,
            }}
          >
            <AlertTriangle size={11} />
            Review
          </span>
        )}

        <span className="badge-bottom-right">
          {series.seasonCount > 1 ? `${series.seasonCount} Seasons • ` : ''}
          {series.episodeCount} Ep{series.episodeCount === 1 ? '' : 's'}
        </span>
      </div>

      <div className="card-body">
        <div className="card-title" title={series.folderTitle}>
          {series.title}
        </div>
        <div className="card-meta-row">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            {uiPrefs.showRatingsAndYear && series.rating != null && (
              <span style={{ color: '#fbbf24', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                <Star size={11} fill="#fbbf24" />
                {series.rating.toFixed(1)}
              </span>
            )}
            {uiPrefs.showRatingsAndYear && series.releaseYear && <span>{series.releaseYear}</span>}
            {(!uiPrefs.showRatingsAndYear || (!series.rating && !series.releaseYear)) && (
              <span>{series.folderTitle}</span>
            )}
          </span>
          {series.unnumberedCount > 0 && (
            <span style={{ color: '#fbbf24', fontSize: 11 }}>
              {series.unnumberedCount} unnumbered
            </span>
          )}
        </div>
      </div>
    </article>
  );
}

function MoviePosterCard({
  movie,
  uiPrefs = DEFAULT_UI_PREFERENCES,
  onPlay,
  onOpenDetails,
}: {
  movie: VideoRecord;
  uiPrefs?: UiPreferences;
  onPlay: () => void;
  onOpenDetails: () => void;
}) {
  const meta = movie.enriched;
  const hasMatch =
    Boolean(meta?.officialTitle) &&
    (meta?.matchStatus === 'matched' || meta?.matchStatus === 'manual');
  const artwork = meta?.posterUrl || meta?.backdropUrl || movie.thumbnailUrl;
  const title = hasMatch ? meta!.officialTitle! : meta?.parsedTitle || movie.title;

  return (
    <article
      className="poster-card"
      onClick={onPlay}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onPlay();
        }
      }}
    >
      <div className="poster-art-wrap">
        {artwork ? (
          <img src={artwork} alt={title} loading="lazy" className="poster-art-img" />
        ) : (
          <Film size={40} color="rgba(255,255,255,0.3)" />
        )}
        <div className="video-play-hover">
          <div className="play-circle">
            <Play size={20} fill="#fff" />
          </div>
        </div>
        {uiPrefs.showMediaTypeBadges && <span className="badge-top-right">MOVIE</span>}
        {uiPrefs.showDurationBadges && movie.durationSeconds > 0 && (
          <span className="badge-bottom-right">{formatDuration(movie.durationSeconds)}</span>
        )}
        {movie.progressPercent > 0 && !movie.completed && (
          <div className="progress-track">
            <div
              className="progress-fill"
              style={{ width: `${Math.min(100, Math.max(2, movie.progressPercent))}%` }}
            />
          </div>
        )}
      </div>
      <div className="card-body">
        <div className="card-title" title={uiPrefs.showFileInfoTags ? movie.fileName : title}>
          {title}
        </div>
        <div className="card-meta-row">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            {uiPrefs.showRatingsAndYear && meta?.rating != null && (
              <span style={{ color: '#fbbf24', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                <Star size={11} fill="#fbbf24" />
                {meta.rating.toFixed(1)}
              </span>
            )}
            {uiPrefs.showRatingsAndYear && (meta?.releaseYear ?? meta?.parsedYear) && (
              <span>{meta?.releaseYear ?? meta?.parsedYear}</span>
            )}
          </span>
          {uiPrefs.showCardActionBar && (
            <button
              type="button"
              className="btn btn-ghost"
              style={{ padding: '2px 6px', fontSize: 11.5 }}
              onClick={(e) => {
                e.stopPropagation();
                onOpenDetails();
              }}
            >
              <Info size={12} /> Details
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

function SeriesDetailView({
  series,
  uiPrefs = DEFAULT_UI_PREFERENCES,
  representativeVideo,
  onBack,
  onPlay,
  onOpenDetails,
  onFixMatch,
  onRefreshSeries,
  onUpdateOrganization,
}: {
  series: VirtualSeriesSummary;
  uiPrefs?: UiPreferences;
  representativeVideo?: VideoRecord;
  onBack: () => void;
  onPlay: (video: VideoRecord, queue?: VideoRecord[]) => void;
  onOpenDetails: (video: VideoRecord) => void;
  onFixMatch: () => void;
  onRefreshSeries: () => Promise<void>;
  onUpdateOrganization: (req: {
    videoId: number;
    detectedType?: DetectedMediaType;
    seasonNumber?: number | null;
    episodeNumber?: number | null;
  }) => Promise<void>;
}) {
  const [selectedSeasonNum, setSelectedSeasonNum] = useState<number>(
    series.seasons[0]?.seasonNumber ?? 1
  );
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    const stillExists = series.seasons.some((s) => s.seasonNumber === selectedSeasonNum);
    if (!stillExists && series.seasons[0]) {
      setSelectedSeasonNum(series.seasons[0].seasonNumber);
    }
  }, [series, selectedSeasonNum]);

  const activeSeason =
    series.seasons.find((s) => s.seasonNumber === selectedSeasonNum) ?? series.seasons[0];

  const allSeriesEpisodes = useMemo(
    () => series.seasons.flatMap((s) => s.episodes),
    [series]
  );

  const heroBg = series.backdropUrl || series.posterUrl;
  const playTarget = series.resumeVideo ?? activeSeason?.episodes[0] ?? allSeriesEpisodes[0];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <div>
        <button type="button" className="btn btn-secondary" onClick={onBack}>
          <ArrowLeft size={15} />
          Back to Library
        </button>
      </div>

      <section className="series-hero">
        {heroBg && <img src={heroBg} alt={series.title} className="hero-backdrop" />}
        <div className="hero-scrim" />
        <div
          className="hero-body"
          style={{
            flexDirection: 'row',
            alignItems: 'flex-end',
            gap: 24,
            width: '100%',
            flexWrap: 'wrap',
          }}
        >
          {series.posterUrl && (
            <img
              src={series.posterUrl}
              alt={`${series.title} poster`}
              style={{
                width: 145,
                height: 218,
                objectFit: 'cover',
                borderRadius: 12,
                border: '1px solid rgba(255,255,255,0.28)',
                boxShadow: '0 12px 32px rgba(0,0,0,0.8)',
                flexShrink: 0,
              }}
            />
          )}

          <div style={{ flex: 1, minWidth: 260, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              {uiPrefs.showMediaTypeBadges && (
                <span
                  style={{
                    padding: '3px 9px',
                    borderRadius: 6,
                    background: 'var(--accent-red)',
                    color: '#fff',
                    fontSize: 11,
                    fontWeight: 700,
                  }}
                >
                  {series.mediaType.toUpperCase()}
                </span>
              )}
              {uiPrefs.showRatingsAndYear && series.releaseYear && (
                <span style={pillStyle}>{series.releaseYear}</span>
              )}
              {uiPrefs.showRatingsAndYear && series.rating != null && (
                <span style={{ ...pillStyle, color: '#fbbf24', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <Star size={12} fill="#fbbf24" />
                  {series.rating.toFixed(1)}
                </span>
              )}
              <span style={pillStyle}>
                {series.seasonCount} Season{series.seasonCount === 1 ? '' : 's'}
              </span>
              <span style={pillStyle}>{series.episodeCount} Episodes</span>
              {uiPrefs.showFileInfoTags && series.provider && (
                <span style={pillStyle}>{series.provider.toUpperCase()}</span>
              )}
            </div>

            <h1 style={{ margin: 0, fontSize: 'clamp(26px, 3vw, 38px)', fontWeight: 800 }}>
              {series.title}
            </h1>

            {series.title.toLowerCase() !== series.folderTitle.toLowerCase() && (
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                Folder: <strong>{series.folderTitle}</strong>
              </div>
            )}

            {series.synopsis && (
              <p
                style={{
                  margin: 0,
                  maxWidth: 760,
                  fontSize: 13.5,
                  lineHeight: 1.55,
                  color: 'rgba(255,255,255,0.86)',
                }}
              >
                {series.synopsis}
              </p>
            )}

            {series.genres.length > 0 && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {series.genres.map((g) => (
                  <span
                    key={g}
                    style={{
                      padding: '3px 9px',
                      borderRadius: 999,
                      background: 'rgba(255,255,255,0.1)',
                      fontSize: 11.5,
                    }}
                  >
                    {g}
                  </span>
                ))}
              </div>
            )}

            {series.cast.length > 0 && (
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                <strong>Cast / Characters:</strong> {series.cast.slice(0, 6).join(', ')}
              </div>
            )}

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 4 }}>
              {playTarget && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => onPlay(playTarget, allSeriesEpisodes)}
                >
                  <Play size={16} fill="#fff" />
                  {playTarget.positionSeconds > 5 && !playTarget.completed
                    ? `Resume S${playTarget.enriched?.parsedSeason ?? 1}${
                        playTarget.enriched?.parsedEpisode != null
                          ? `E${playTarget.enriched.parsedEpisode}`
                          : ''
                      } (${formatDuration(playTarget.positionSeconds)})`
                    : 'Play First Episode'}
                </button>
              )}

              {representativeVideo && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={refreshing}
                  onClick={async () => {
                    setRefreshing(true);
                    try {
                      await onRefreshSeries();
                    } finally {
                      setRefreshing(false);
                    }
                  }}
                >
                  <RefreshCw size={15} />
                  {refreshing ? 'Refreshing...' : 'Refresh Metadata'}
                </button>
              )}

              <button
                type="button"
                className="btn btn-secondary"
                style={
                  series.matchStatus === 'ambiguous'
                    ? { borderColor: 'rgba(245, 158, 11, 0.6)', color: '#fbbf24' }
                    : undefined
                }
                onClick={onFixMatch}
              >
                <Search size={15} />
                {series.matchStatus === 'ambiguous' ? 'Resolve Match' : 'Fix Series Match'}
              </button>
            </div>

            {series.attributionText && (
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                {series.attributionText}
              </div>
            )}
          </div>
        </div>
      </section>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div className="season-tabs">
          {series.seasons.map((season) => (
            <button
              key={season.seasonNumber}
              type="button"
              className={`season-tab ${activeSeason?.seasonNumber === season.seasonNumber ? 'active' : ''}`}
              onClick={() => setSelectedSeasonNum(season.seasonNumber)}
            >
              {season.label} ({season.episodes.length})
            </button>
          ))}
        </div>

        {activeSeason && activeSeason.unnumberedCount > 0 && (
          <div style={{ fontSize: 12.5, color: '#fbbf24' }}>
            {activeSeason.unnumberedCount} unnumbered file(s) — assign virtual episode numbers without altering disk files.
          </div>
        )}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {activeSeason?.episodes.map((ep) => (
          <EpisodeListRow
            key={ep.id}
            episode={ep}
            uiPrefs={uiPrefs}
            queue={activeSeason.episodes}
            onPlay={(v, q) => onPlay(v, q)}
            onOpenDetails={() => onOpenDetails(ep)}
            onUpdateOrganization={onUpdateOrganization}
          />
        ))}
      </div>
    </div>
  );
}

function EpisodeListRow({
  episode,
  uiPrefs = DEFAULT_UI_PREFERENCES,
  queue,
  onPlay,
  onOpenDetails,
  onUpdateOrganization,
}: {
  episode: VideoRecord;
  uiPrefs?: UiPreferences;
  queue: VideoRecord[];
  onPlay: (video: VideoRecord, queue: VideoRecord[]) => void;
  onOpenDetails: () => void;
  onUpdateOrganization: (req: {
    videoId: number;
    detectedType?: DetectedMediaType;
    seasonNumber?: number | null;
    episodeNumber?: number | null;
  }) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const meta = episode.enriched;
  const seasonNum = meta?.parsedSeason ?? 1;
  const epNum = meta?.parsedEpisode ?? null;
  const [seasonDraft, setSeasonDraft] = useState(String(seasonNum));
  const [epDraft, setEpDraft] = useState(epNum !== null ? String(epNum) : '');

  const thumb = meta?.episodeStillUrl || episode.thumbnailUrl || meta?.backdropUrl;
  const epTitle = meta?.episodeTitle || episode.title;

  const handleSaveOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    const s = Number.parseInt(seasonDraft, 10);
    const ep = epDraft.trim() ? Number.parseInt(epDraft, 10) : null;
    await onUpdateOrganization({
      videoId: episode.id,
      seasonNumber: Number.isFinite(s) ? s : 1,
      episodeNumber: ep !== null && Number.isFinite(ep) ? ep : null,
    });
    setEditing(false);
  };

  return (
    <div className="episode-row">
      <div
        style={{
          fontSize: epNum !== null ? 18 : 11,
          fontWeight: 700,
          color: epNum !== null ? 'var(--text-secondary)' : '#fbbf24',
          textAlign: 'center',
        }}
      >
        {epNum !== null ? epNum : 'UN# '}
      </div>

      <div
        onClick={() => onPlay(episode, queue)}
        style={{
          position: 'relative',
          aspectRatio: '16 / 9',
          borderRadius: 8,
          overflow: 'hidden',
          background: '#111',
          cursor: 'pointer',
          display: 'grid',
          placeItems: 'center',
        }}
      >
        {thumb ? (
          <img
            src={thumb}
            alt={epTitle}
            loading="lazy"
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
          />
        ) : (
          <Film size={24} color="rgba(255,255,255,0.3)" />
        )}
        {uiPrefs.showDurationBadges && episode.durationSeconds > 0 && (
          <span className="badge-bottom-right">{formatDuration(episode.durationSeconds)}</span>
        )}
        {episode.progressPercent > 0 && !episode.completed && (
          <div className="progress-track">
            <div
              className="progress-fill"
              style={{ width: `${Math.min(100, Math.max(3, episode.progressPercent))}%` }}
            />
          </div>
        )}
      </div>

      <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <strong
            style={{ fontSize: 15, cursor: 'pointer' }}
            onClick={() => onPlay(episode, queue)}
          >
            {epTitle}
          </strong>
          {epNum === null && (
            <span
              style={{
                padding: '2px 7px',
                borderRadius: 5,
                background: 'rgba(245, 158, 11, 0.16)',
                color: '#fbbf24',
                fontSize: 11,
                fontWeight: 600,
              }}
            >
              Unnumbered Episode
            </span>
          )}
          {meta?.episodeAirDate && (
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              {meta.episodeAirDate}
            </span>
          )}
        </div>

        {uiPrefs.showFileInfoTags && (
          <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', wordBreak: 'break-all' }}>
            {episode.fileName}
            {episode.height > 0 ? ` • ${formatResolutionLabel(episode.width, episode.height)}` : ''}
            {` • ${formatBytes(episode.fileSize)}`}
          </div>
        )}

        {meta?.episodeSynopsis && (
          <div
            style={{
              fontSize: 12.5,
              color: 'var(--text-secondary)',
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
              overflow: 'hidden',
            }}
          >
            {meta.episodeSynopsis}
          </div>
        )}

        {editing && (
          <form
            onSubmit={(e) => void handleSaveOrg(e)}
            style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4, flexWrap: 'wrap' }}
          >
            <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 4 }}>
              Season:
              <input
                type="number"
                min={0}
                value={seasonDraft}
                onChange={(e) => setSeasonDraft(e.target.value)}
                style={{ width: 58, padding: '4px 6px', borderRadius: 6, background: '#121212', border: '1px solid var(--border-strong)', color: '#fff' }}
              />
            </label>
            <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 4 }}>
              Ep #:
              <input
                type="number"
                min={1}
                placeholder="blank"
                value={epDraft}
                onChange={(e) => setEpDraft(e.target.value)}
                style={{ width: 68, padding: '4px 6px', borderRadius: 6, background: '#121212', border: '1px solid var(--border-strong)', color: '#fff' }}
              />
            </label>
            <button type="submit" className="btn btn-primary" style={{ padding: '4px 10px', fontSize: 12 }}>
              <Check size={13} /> Save
            </button>
            <button type="button" className="btn btn-ghost" style={{ padding: '4px 8px', fontSize: 12 }} onClick={() => setEditing(false)}>
              Cancel
            </button>
          </form>
        )}
      </div>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <button
          type="button"
          className="btn btn-primary"
          style={{ padding: '7px 12px', fontSize: 12.5 }}
          onClick={() => onPlay(episode, queue)}
        >
          <Play size={14} fill="#fff" />
          Play
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          style={{ padding: '7px 10px', fontSize: 12.5 }}
          onClick={() => setEditing((prev) => !prev)}
          title="Assign virtual season/episode number in SQLite"
        >
          <Hash size={14} />
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          style={{ padding: '7px 10px', fontSize: 12.5 }}
          onClick={onOpenDetails}
        >
          <Info size={14} />
        </button>
      </div>
    </div>
  );
}

const pillStyle: React.CSSProperties = {
  padding: '4px 9px',
  borderRadius: 6,
  background: 'rgba(255, 255, 255, 0.12)',
  color: '#f2f2f2',
  fontSize: 12,
  fontWeight: 600,
};
