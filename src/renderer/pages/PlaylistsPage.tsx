import { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  Edit3,
  Film,
  ListVideo,
  Play,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { PlaylistDetail, PlaylistSummary, UiPreferences, VideoRecord } from '@shared/types';
import { formatDuration, formatResolutionLabel } from '../utils/format';
import { DEFAULT_UI_PREFERENCES } from '../utils/theme';

interface PlaylistsPageProps {
  playlists: PlaylistSummary[];
  selectedPlaylist: PlaylistDetail | null;
  allVideos: VideoRecord[];
  uiPrefs?: UiPreferences;
  onSelectPlaylist: (playlistId: number | null) => void;
  onCreatePlaylist: (name: string) => Promise<void>;
  onRenamePlaylist: (playlistId: number, name: string) => Promise<void>;
  onDeletePlaylist: (playlistId: number) => Promise<void>;
  onAddVideos: (playlistId: number, videoIds: number[]) => Promise<void>;
  onRemoveItem: (playlistId: number, itemId: number) => Promise<void>;
  onReorderItems: (playlistId: number, orderedItemIds: number[]) => Promise<void>;
  onPlayPlaylist?: (playlist: PlaylistDetail, startIndex?: number) => void;
}

export function PlaylistsPage({
  playlists,
  selectedPlaylist,
  allVideos,
  uiPrefs = DEFAULT_UI_PREFERENCES,
  onSelectPlaylist,
  onCreatePlaylist,
  onRenamePlaylist,
  onDeletePlaylist,
  onAddVideos,
  onRemoveItem,
  onReorderItems,
  onPlayPlaylist,
}: PlaylistsPageProps) {
  const [newName, setNewName] = useState('');
  const [isRenaming, setIsRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [showAddPicker, setShowAddPicker] = useState(false);
  const [pickerSearch, setPickerSearch] = useState('');
  const [pickedIds, setPickedIds] = useState<Set<number>>(new Set());

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    await onCreatePlaylist(trimmed);
    setNewName('');
  };

  const handleMove = async (index: number, delta: -1 | 1) => {
    if (!selectedPlaylist) return;
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= selectedPlaylist.items.length) return;
    const ids = selectedPlaylist.items.map((item) => item.itemId);
    const [moved] = ids.splice(index, 1);
    ids.splice(targetIdx, 0, moved);
    await onReorderItems(selectedPlaylist.id, ids);
  };

  const existingVideoIds = useMemo(() => {
    return new Set(selectedPlaylist?.items.map((item) => item.video.id) ?? []);
  }, [selectedPlaylist]);

  const pickerCandidates = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return allVideos.filter((v) => {
      if (existingVideoIds.has(v.id)) return false;
      if (!q) return true;
      return (
        v.fileName.toLowerCase().includes(q) ||
        v.title.toLowerCase().includes(q) ||
        v.relativeFolder.toLowerCase().includes(q)
      );
    });
  }, [allVideos, existingVideoIds, pickerSearch]);

  if (selectedPlaylist) {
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
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setIsRenaming(false);
                onSelectPlaylist(null);
              }}
            >
              <ArrowLeft size={15} />
              All Playlists
            </button>

            {isRenaming ? (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!renameDraft.trim()) return;
                  await onRenamePlaylist(selectedPlaylist.id, renameDraft.trim());
                  setIsRenaming(false);
                }}
                style={{ display: 'flex', gap: 8, alignItems: 'center' }}
              >
                <input
                  type="text"
                  value={renameDraft}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  autoFocus
                  style={textInputStyle}
                />
                <button type="submit" className="btn btn-primary" style={{ padding: '8px 12px' }}>
                  <Check size={15} />
                  Save
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setIsRenaming(false)}
                >
                  Cancel
                </button>
              </form>
            ) : (
              <div>
                <h1 className="section-title" style={{ fontSize: 25 }}>
                  {selectedPlaylist.name}
                </h1>
                <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 2 }}>
                  {selectedPlaylist.items.length} videos •{' '}
                  {formatDuration(selectedPlaylist.totalDurationSeconds)} total
                </div>
              </div>
            )}
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {onPlayPlaylist && selectedPlaylist.items.length > 0 && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onPlayPlaylist(selectedPlaylist, 0)}
              >
                <Play size={15} fill="#fff" />
                Play Playlist
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setPickedIds(new Set());
                setPickerSearch('');
                setShowAddPicker(true);
              }}
            >
              <Plus size={15} />
              Add Videos
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setRenameDraft(selectedPlaylist.name);
                setIsRenaming(true);
              }}
            >
              <Edit3 size={15} />
              Rename
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              style={{ color: '#ff8a8f' }}
              onClick={() => void onDeletePlaylist(selectedPlaylist.id)}
            >
              <Trash2 size={15} />
              Delete
            </button>
          </div>
        </div>

        {selectedPlaylist.items.length === 0 ? (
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
            This playlist has no videos yet. Click &ldquo;Add Videos&rdquo; above to add entries.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {selectedPlaylist.items.map((item, idx) => (
              <div
                key={item.itemId}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 14,
                  padding: 12,
                  borderRadius: 12,
                  background: 'var(--bg-card)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <span
                  style={{
                    width: 28,
                    textAlign: 'center',
                    fontSize: 13,
                    fontWeight: 700,
                    color: 'var(--text-muted)',
                  }}
                >
                  {idx + 1}
                </span>

                <div
                  style={{
                    width: 128,
                    aspectRatio: '16 / 9',
                    borderRadius: 8,
                    overflow: 'hidden',
                    background: '#111',
                    display: 'grid',
                    placeItems: 'center',
                    flexShrink: 0,
                  }}
                >
                  {item.video.thumbnailUrl ? (
                    <img
                      src={item.video.thumbnailUrl}
                      alt={item.video.title}
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                  ) : (
                    <Film size={22} color="rgba(255,255,255,0.35)" />
                  )}
                </div>

                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      fontWeight: 600,
                      fontSize: 14.5,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {item.video.title}
                  </div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 4 }}>
                    {item.video.parentFolder}
                    {uiPrefs.showDurationBadges
                      ? ` • ${formatDuration(item.video.durationSeconds)}`
                      : ''}
                    {uiPrefs.showFileInfoTags && item.video.height > 0
                      ? ` • ${formatResolutionLabel(item.video.width, item.video.height)}`
                      : ''}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  {onPlayPlaylist && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ padding: '6px 10px', fontSize: 12 }}
                      onClick={() => onPlayPlaylist(selectedPlaylist, idx)}
                      title="Play from here"
                    >
                      <Play size={13} fill="#fff" />
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ padding: 7 }}
                    disabled={idx === 0}
                    onClick={() => void handleMove(idx, -1)}
                    title="Move up"
                  >
                    <ArrowUp size={15} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ padding: 7 }}
                    disabled={idx === selectedPlaylist.items.length - 1}
                    onClick={() => void handleMove(idx, 1)}
                    title="Move down"
                  >
                    <ArrowDown size={15} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ padding: 7, color: '#ff8a8f' }}
                    onClick={() => void onRemoveItem(selectedPlaylist.id, item.itemId)}
                    title="Remove from playlist"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {showAddPicker && (
          <div className="modal-backdrop" onClick={() => setShowAddPicker(false)}>
            <div
              className="modal-panel"
              style={{ padding: 22, display: 'flex', flexDirection: 'column', gap: 14 }}
              onClick={(e) => e.stopPropagation()}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <h2 style={{ margin: 0, fontSize: 18 }}>
                  Add Videos to &ldquo;{selectedPlaylist.name}&rdquo;
                </h2>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setShowAddPicker(false)}
                >
                  <X size={18} />
                </button>
              </div>

              <div className="search-box" style={{ width: '100%' }}>
                <Search size={15} color="var(--text-secondary)" />
                <input
                  type="text"
                  className="search-input"
                  value={pickerSearch}
                  onChange={(e) => setPickerSearch(e.target.value)}
                  placeholder="Filter library videos..."
                />
              </div>

              <div
                style={{
                  maxHeight: 340,
                  overflowY: 'auto',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                {pickerCandidates.slice(0, 120).map((video) => {
                  const checked = pickedIds.has(video.id);
                  return (
                    <label
                      key={video.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        padding: '8px 10px',
                        borderRadius: 8,
                        background: checked ? 'rgba(229, 9, 20, 0.14)' : '#141414',
                        border: '1px solid var(--border-subtle)',
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          const next = new Set(pickedIds);
                          if (checked) next.delete(video.id);
                          else next.add(video.id);
                          setPickedIds(next);
                        }}
                      />
                      <span
                        style={{
                          flex: 1,
                          fontSize: 13.5,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {video.title}
                      </span>
                      <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                        {video.parentFolder}
                      </span>
                    </label>
                  );
                })}
                {pickerCandidates.length === 0 && (
                  <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-secondary)' }}>
                    No remaining videos match this filter.
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowAddPicker(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={pickedIds.size === 0}
                  onClick={async () => {
                    await onAddVideos(selectedPlaylist.id, Array.from(pickedIds));
                    setShowAddPicker(false);
                  }}
                >
                  Add {pickedIds.size} {pickedIds.size === 1 ? 'Video' : 'Videos'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 14,
        }}
      >
        <div>
          <h1 className="section-title" style={{ fontSize: 26 }}>
            Playlists
          </h1>
          <div style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginTop: 4 }}>
            Organize custom collections and queue sequential playback locally.
          </div>
        </div>

        <form onSubmit={(e) => void handleCreate(e)} style={{ display: 'flex', gap: 8 }}>
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="New playlist name..."
            style={textInputStyle}
          />
          <button type="submit" className="btn btn-primary" disabled={!newName.trim()}>
            <Plus size={15} />
            Create Playlist
          </button>
        </form>
      </div>

      {playlists.length === 0 ? (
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
          <ListVideo size={38} color="#e50914" style={{ marginBottom: 10 }} />
          <div style={{ fontSize: 16, fontWeight: 600, color: 'var(--text-primary)' }}>
            No playlists created yet
          </div>
          <p style={{ margin: '6px 0 0', fontSize: 13.5 }}>
            Create a playlist above or add videos directly from any video card.
          </p>
        </div>
      ) : (
        <div className="video-grid">
          {playlists.map((pl) => (
            <article
              key={pl.id}
              className="video-card"
              onClick={() => onSelectPlaylist(pl.id)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') onSelectPlaylist(pl.id);
              }}
            >
              <div className="video-thumb-wrap">
                {pl.previewThumbnailUrl ? (
                  <img
                    src={pl.previewThumbnailUrl}
                    alt={pl.name}
                    className="video-thumb-img"
                  />
                ) : (
                  <ListVideo size={36} color="rgba(255,255,255,0.35)" />
                )}
                <span className="badge-top-right">
                  {pl.itemCount} {pl.itemCount === 1 ? 'video' : 'videos'}
                </span>
                {pl.totalDurationSeconds > 0 && (
                  <span className="badge-bottom-right">
                    {formatDuration(pl.totalDurationSeconds)}
                  </span>
                )}
              </div>
              <div className="card-body">
                <div className="card-title">{pl.name}</div>
                <div className="card-meta-row">
                  <span>Click to manage order & videos</span>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

const textInputStyle: React.CSSProperties = {
  padding: '9px 12px',
  borderRadius: 8,
  background: 'var(--bg-elevated)',
  border: '1px solid var(--border-strong)',
  color: 'var(--text-primary)',
  fontSize: 13.5,
  minWidth: 220,
};
