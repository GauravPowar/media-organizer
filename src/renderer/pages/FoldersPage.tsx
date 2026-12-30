import { ChevronRight, Folder, FolderOpen, Play } from 'lucide-react';
import type { FolderBrowseResult, UiPreferences, VideoRecord } from '@shared/types';
import { VideoCard } from '../components/VideoCard';
import { DEFAULT_UI_PREFERENCES } from '../utils/theme';

interface FoldersPageProps {
  folderData: FolderBrowseResult | null;
  uiPrefs?: UiPreferences;
  embedded?: boolean;
  onSelectFolder: (relativePath: string) => void;
  onOpenDetails: (video: VideoRecord) => void;
  onAddToPlaylist: (video: VideoRecord) => void;
  onPlay?: (video: VideoRecord, queue?: VideoRecord[], index?: number) => void;
}

export function FoldersPage({
  folderData,
  uiPrefs = DEFAULT_UI_PREFERENCES,
  embedded = false,
  onSelectFolder,
  onOpenDetails,
  onAddToPlaylist,
  onPlay,
}: FoldersPageProps) {
  if (!folderData) {
    return (
      <div style={{ color: 'var(--text-secondary)', padding: 32 }}>
        Loading folder structure...
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <div>
          {embedded ? (
            <h2 className="section-title" style={{ fontSize: 20 }}>
              Folders
            </h2>
          ) : (
            <h1 className="section-title" style={{ fontSize: 26 }}>
              Folders
            </h1>
          )}
          <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 }}>
            Read-only directory view inside {folderData.libraryRoot}
          </div>
        </div>

        {onPlay && folderData.videos.length > 0 && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onPlay(folderData.videos[0], folderData.videos, 0)}
          >
            <Play size={15} fill="#fff" />
            Play Folder ({folderData.videos.length})
          </button>
        )}
      </div>

      <nav
        aria-label="Folder breadcrumbs"
        style={{
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 6,
          padding: '10px 14px',
          borderRadius: 10,
          background: 'var(--bg-card)',
          border: '1px solid var(--border-subtle)',
        }}
      >
        {folderData.breadcrumbs.map((crumb, index) => {
          const isCurrent = crumb.relativePath === folderData.currentRelativePath;
          return (
            <div
              key={crumb.relativePath || 'root'}
              style={{ display: 'flex', alignItems: 'center', gap: 6 }}
            >
              {index > 0 && <ChevronRight size={14} color="var(--text-muted)" />}
              <button
                type="button"
                className={`nav-pill ${isCurrent ? 'active' : ''}`}
                style={{ padding: '5px 10px', fontSize: 13 }}
                onClick={() => onSelectFolder(crumb.relativePath)}
              >
                <FolderOpen size={14} />
                {crumb.name}
              </button>
            </div>
          );
        })}
      </nav>

      {folderData.subfolders.length > 0 && (
        <section>
          <h2 className="section-title" style={{ fontSize: 16, marginBottom: 12 }}>
            Subfolders ({folderData.subfolders.length})
          </h2>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
              gap: 14,
            }}
          >
            {folderData.subfolders.map((folder) => (
              <button
                key={folder.relativePath}
                type="button"
                onClick={() => onSelectFolder(folder.relativePath)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 14,
                  padding: 16,
                  borderRadius: 12,
                  background: 'var(--bg-card)',
                  border: '1px solid var(--border-subtle)',
                  color: 'var(--text-primary)',
                  textAlign: 'left',
                  cursor: 'pointer',
                  transition: 'border-color 180ms ease, transform 180ms ease',
                }}
              >
                <div
                  style={{
                    width: 42,
                    height: 42,
                    borderRadius: 10,
                    background: 'rgba(229, 9, 20, 0.14)',
                    display: 'grid',
                    placeItems: 'center',
                    flexShrink: 0,
                  }}
                >
                  <Folder size={20} color="#e50914" />
                </div>
                <div style={{ minWidth: 0 }}>
                  <div
                    title={folder.name}
                    style={{
                      fontWeight: 600,
                      fontSize: 14,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {folder.name}
                  </div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                    {folder.videoCount} {folder.videoCount === 1 ? 'video' : 'videos'}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      <section>
        <h2 className="section-title" style={{ fontSize: 16, marginBottom: 12 }}>
          Videos in This Folder ({folderData.videos.length})
        </h2>
        {folderData.videos.length === 0 ? (
          <div
            style={{
              padding: 36,
              textAlign: 'center',
              background: 'var(--bg-card)',
              borderRadius: 12,
              border: '1px solid var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            {folderData.subfolders.length > 0
              ? 'Open a subfolder above to view its videos.'
              : 'No videos directly in this folder.'}
          </div>
        ) : (
          <div className="video-grid">
            {folderData.videos.map((video, index) => (
              <VideoCard
                key={video.id}
                video={video}
                uiPrefs={uiPrefs}
                onOpenDetails={onOpenDetails}
                onAddToPlaylist={onAddToPlaylist}
                onPlay={onPlay ? (v) => onPlay(v, folderData.videos, index) : undefined}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
