import { useEffect, useState } from 'react';
import { Check, Film, Search, Trash2, WifiOff, X } from 'lucide-react';
import type {
  DetectedMediaType,
  MetadataCandidate,
  MetadataProviderId,
  VideoRecord,
} from '@shared/types';

interface MetadataMatchModalProps {
  video: VideoRecord;
  seriesKey?: string | null;
  seriesTitle?: string | null;
  onClose: () => void;
  onApplied: () => Promise<void>;
}

export function MetadataMatchModal({
  video,
  seriesKey,
  seriesTitle,
  onClose,
  onApplied,
}: MetadataMatchModalProps) {
  const enriched = video.enriched;
  const initialQuery =
    seriesTitle || enriched?.virtualSeriesTitle || enriched?.parsedTitle || video.title;
  const [query, setQuery] = useState(initialQuery);
  const [mediaType, setMediaType] = useState<DetectedMediaType>(enriched?.detectedType ?? 'movie');
  const [provider, setProvider] = useState<'auto' | MetadataProviderId>('auto');
  const [yearInput, setYearInput] = useState(
    enriched?.parsedYear ? String(enriched.parsedYear) : ''
  );
  const [seasonInput, setSeasonInput] = useState(
    enriched?.parsedSeason != null ? String(enriched.parsedSeason) : ''
  );
  const [episodeInput, setEpisodeInput] = useState(
    enriched?.parsedEpisode != null ? String(enriched.parsedEpisode) : ''
  );
  const [applyToSeries, setApplyToSeries] = useState(
    Boolean(seriesKey || enriched?.virtualSeriesKey) || (enriched?.detectedType ?? 'movie') !== 'movie'
  );
  const [candidates, setCandidates] = useState<MetadataCandidate[]>(enriched?.candidates ?? []);
  const [searching, setSearching] = useState(false);
  const [applyingId, setApplyingId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(enriched?.lastError ?? null);
  const [isOffline, setIsOffline] = useState(false);

  useEffect(() => {
    setCandidates(video.enriched?.candidates ?? []);
  }, [video]);

  const handleSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    setStatusMessage(null);
    setIsOffline(false);
    try {
      const parsedYear = Number.parseInt(yearInput.trim(), 10);
      const res = await window.myVideosApi.searchMetadataManual({
        query: query.trim(),
        mediaType,
        year: Number.isFinite(parsedYear) ? parsedYear : null,
        provider: provider === 'auto' ? undefined : provider,
      });
      setCandidates(res.candidates);
      setIsOffline(res.offline);
      if (res.error) {
        setStatusMessage(res.error);
      } else if (res.candidates.length === 0) {
        setStatusMessage(`No results found for "${query.trim()}". Try adjusting title or year.`);
      }
    } finally {
      setSearching(false);
    }
  };

  const handleSelectCandidate = async (candidate: MetadataCandidate) => {
    const key = `${candidate.provider}:${candidate.externalId}`;
    setApplyingId(key);
    setStatusMessage(null);
    try {
      const seasonNum = Number.parseInt(seasonInput.trim(), 10);
      const epNum = Number.parseInt(episodeInput.trim(), 10);
      await window.myVideosApi.applyMetadataMatch({
        videoId: video.id,
        provider: candidate.provider,
        externalId: candidate.externalId,
        mediaType: candidate.mediaType,
        season: Number.isFinite(seasonNum) ? seasonNum : null,
        episode: Number.isFinite(epNum) ? epNum : null,
        applyToSeriesFolder: candidate.mediaType !== 'movie' && applyToSeries,
        seriesKey:
          candidate.mediaType !== 'movie' && applyToSeries
            ? seriesKey ?? enriched?.virtualSeriesKey ?? null
            : null,
      });
      await onApplied();
      onClose();
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Failed to apply selected match.');
    } finally {
      setApplyingId(null);
    }
  };

  const handleClear = async () => {
    await window.myVideosApi.clearVideoMetadata(video.id);
    await onApplied();
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-panel"
        style={{ maxWidth: 820, maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            padding: '18px 22px',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>Match Metadata</h2>
            <div
              style={{
                fontSize: 12.5,
                color: 'var(--text-secondary)',
                marginTop: 4,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
              title={video.fileName}
            >
              File: {video.fileName}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close match dialog"
            className="btn btn-ghost"
            style={{ padding: 6 }}
          >
            <X size={18} />
          </button>
        </div>

        <div style={{ padding: 20, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
          <form
            onSubmit={(e) => void handleSearch(e)}
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr auto auto auto auto',
              gap: 8,
              alignItems: 'center',
            }}
          >
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Title to search..."
              style={inputStyle}
            />
            <select
              value={mediaType}
              onChange={(e) => {
                const nextType = e.target.value as DetectedMediaType;
                setMediaType(nextType);
                setApplyToSeries(nextType !== 'movie');
              }}
              style={inputStyle}
            >
              <option value="movie">Movie</option>
              <option value="tv">TV Show</option>
              <option value="anime">Anime</option>
            </select>
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value as 'auto' | MetadataProviderId)}
              style={inputStyle}
            >
              <option value="auto">Auto Provider</option>
              <option value="tmdb">TMDB</option>
              <option value="anilist">AniList</option>
            </select>
            <input
              type="text"
              value={yearInput}
              onChange={(e) => setYearInput(e.target.value.replace(/[^\d]/g, '').slice(0, 4))}
              placeholder="Year"
              style={{ ...inputStyle, width: 72 }}
            />
            <button type="submit" className="btn btn-primary" disabled={searching}>
              <Search size={15} />
              {searching ? 'Searching...' : 'Search'}
            </button>
          </form>

          {mediaType !== 'movie' && (
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: 14,
                fontSize: 12.5,
                color: 'var(--text-secondary)',
              }}
            >
              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span>Season:</span>
                <input
                  type="text"
                  value={seasonInput}
                  onChange={(e) => setSeasonInput(e.target.value.replace(/[^\d]/g, '').slice(0, 3))}
                  placeholder="1"
                  style={{ ...inputStyle, width: 56, padding: '5px 8px' }}
                />
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span>Episode:</span>
                <input
                  type="text"
                  value={episodeInput}
                  onChange={(e) => setEpisodeInput(e.target.value.replace(/[^\d]/g, '').slice(0, 4))}
                  placeholder="1"
                  style={{ ...inputStyle, width: 56, padding: '5px 8px' }}
                />
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={applyToSeries}
                  onChange={(e) => setApplyToSeries(e.target.checked)}
                  style={{ accentColor: '#e50914' }}
                />
                <span>Apply series match to other episodes in this folder/series</span>
              </label>
            </div>
          )}

          {statusMessage && (
            <div
              style={{
                padding: '10px 14px',
                borderRadius: 10,
                background: isOffline ? 'rgba(245, 158, 11, 0.14)' : 'rgba(229, 9, 20, 0.14)',
                border: `1px solid ${isOffline ? 'rgba(245, 158, 11, 0.4)' : 'rgba(229, 9, 20, 0.38)'}`,
                fontSize: 13,
                color: isOffline ? '#fde68a' : '#ffd1d4',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              {isOffline && <WifiOff size={15} />}
              <span>{statusMessage}</span>
            </div>
          )}

          {candidates.length === 0 ? (
            <div
              style={{
                padding: 28,
                textAlign: 'center',
                color: 'var(--text-secondary)',
                border: '1px dashed var(--border-subtle)',
                borderRadius: 12,
                fontSize: 13.5,
              }}
            >
              Search TMDB or AniList above to find matching metadata and artwork.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {candidates.map((cand) => {
                const key = `${cand.provider}:${cand.externalId}`;
                const isApplying = applyingId === key;
                return (
                  <div
                    key={key}
                    style={{
                      display: 'flex',
                      gap: 14,
                      padding: 12,
                      borderRadius: 12,
                      background: '#141414',
                      border: '1px solid var(--border-subtle)',
                      alignItems: 'center',
                    }}
                  >
                    <div
                      style={{
                        width: 58,
                        height: 86,
                        borderRadius: 8,
                        overflow: 'hidden',
                        background: '#202020',
                        flexShrink: 0,
                        display: 'grid',
                        placeItems: 'center',
                      }}
                    >
                      {cand.posterRemoteUrl ? (
                        <img
                          src={cand.posterRemoteUrl}
                          alt={cand.title}
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                        />
                      ) : (
                        <Film size={22} color="rgba(255,255,255,0.35)" />
                      )}
                    </div>

                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: 15 }}>{cand.title}</strong>
                        {cand.releaseYear && (
                          <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                            ({cand.releaseYear})
                          </span>
                        )}
                        <span style={tagBadgeStyle}>{cand.mediaType.toUpperCase()}</span>
                        <span style={tagBadgeStyle}>{cand.provider.toUpperCase()}</span>
                        {cand.confidence > 0 && (
                          <span
                            style={{
                              ...tagBadgeStyle,
                              background:
                                cand.confidence >= 0.85
                                  ? 'rgba(74, 222, 128, 0.16)'
                                  : 'rgba(245, 158, 11, 0.16)',
                              color: cand.confidence >= 0.85 ? '#4ade80' : '#fbbf24',
                            }}
                          >
                            {Math.round(cand.confidence * 100)}% match
                          </span>
                        )}
                      </div>
                      {cand.alternativeTitles.length > 0 && (
                        <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                          Also known as: {cand.alternativeTitles.slice(0, 2).join(', ')}
                        </div>
                      )}
                      {cand.synopsis && (
                        <div
                          style={{
                            fontSize: 12.5,
                            color: 'var(--text-secondary)',
                            marginTop: 5,
                            display: '-webkit-box',
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: 'vertical',
                            overflow: 'hidden',
                          }}
                        >
                          {cand.synopsis}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={applyingId !== null}
                      onClick={() => void handleSelectCandidate(cand)}
                    >
                      <Check size={15} />
                      {isApplying ? 'Applying...' : 'Select'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div
          style={{
            padding: '14px 20px',
            borderTop: '1px solid var(--border-subtle)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <button
            type="button"
            className="btn btn-ghost"
            style={{ color: '#ff8a8f' }}
            onClick={() => void handleClear()}
          >
            <Trash2 size={14} />
            Clear Metadata Link
          </button>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  padding: '8px 11px',
  borderRadius: 8,
  background: '#141414',
  border: '1px solid var(--border-strong)',
  color: 'var(--text-primary)',
  fontSize: 13,
};

const tagBadgeStyle: React.CSSProperties = {
  padding: '2px 7px',
  borderRadius: 5,
  background: 'rgba(255,255,255,0.1)',
  fontSize: 11,
  fontWeight: 600,
};
