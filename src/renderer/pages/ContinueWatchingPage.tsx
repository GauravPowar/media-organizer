import { Clock, RotateCcw } from 'lucide-react';
import type { UiPreferences, VideoRecord } from '@shared/types';
import { VideoCard } from '../components/VideoCard';
import { formatDuration } from '../utils/format';
import { DEFAULT_UI_PREFERENCES } from '../utils/theme';

interface ContinueWatchingPageProps {
  continueWatching: VideoRecord[];
  completedVideos: VideoRecord[];
  uiPrefs?: UiPreferences;
  onOpenDetails: (video: VideoRecord) => void;
  onAddToPlaylist: (video: VideoRecord) => void;
  onRemoveContinueWatching: (video: VideoRecord) => Promise<void>;
  onReplayCompleted: (video: VideoRecord) => Promise<void>;
  onPlay?: (video: VideoRecord) => void;
}

export function ContinueWatchingPage({
  continueWatching,
  completedVideos,
  uiPrefs = DEFAULT_UI_PREFERENCES,
  onOpenDetails,
  onAddToPlaylist,
  onRemoveContinueWatching,
  onReplayCompleted,
  onPlay,
}: ContinueWatchingPageProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 32 }}>
      <section>
        <div className="section-header">
          <div>
            <h1 className="section-title" style={{ fontSize: 26 }}>
              Continue Watching
            </h1>
            <p style={{ margin: '6px 0 0', color: 'var(--text-secondary)', fontSize: 14 }}>
              Unfinished videos saved automatically with their last playback position.
            </p>
          </div>
        </div>

        {continueWatching.length === 0 ? (
          <div
            style={{
              padding: '48px 24px',
              textAlign: 'center',
              background: 'var(--bg-card)',
              borderRadius: 14,
              border: '1px solid var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            <Clock size={36} color="#e50914" style={{ marginBottom: 10 }} />
            <div style={{ fontSize: 16, fontWeight: 600, color: 'var(--text-primary)' }}>
              No unfinished videos right now
            </div>
            <p style={{ margin: '6px 0 0', fontSize: 13.5 }}>
              Any video you start watching will appear here with a live progress bar so you can resume
              anytime.
            </p>
          </div>
        ) : (
          <div className="video-grid">
            {continueWatching.map((video) => (
              <div key={video.id} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <VideoCard
                  video={video}
                  uiPrefs={uiPrefs}
                  onOpenDetails={onOpenDetails}
                  onPlay={onPlay}
                  onAddToPlaylist={onAddToPlaylist}
                  onRemoveContinueWatching={(v) => void onRemoveContinueWatching(v)}
                />
                <div
                  style={{
                    fontSize: 12,
                    color: 'var(--text-secondary)',
                    padding: '0 4px',
                    display: 'flex',
                    justifyContent: 'space-between',
                  }}
                >
                  <span>
                    Saved at {formatDuration(video.positionSeconds)} /{' '}
                    {formatDuration(video.durationSeconds)}
                  </span>
                  <span>{Math.round(video.progressPercent)}%</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {completedVideos.length > 0 && (
        <section>
          <div className="section-header">
            <h2 className="section-title">Completed Videos ({completedVideos.length})</h2>
          </div>
          <div className="video-grid">
            {completedVideos.map((video) => (
              <div key={video.id} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <VideoCard
                  video={video}
                  uiPrefs={uiPrefs}
                  onOpenDetails={onOpenDetails}
                  onPlay={onPlay}
                  onAddToPlaylist={onAddToPlaylist}
                />
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ width: '100%', padding: '7px 12px', fontSize: 12.5 }}
                  onClick={() => void onReplayCompleted(video)}
                >
                  <RotateCcw size={13} />
                  Replay from Beginning
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
