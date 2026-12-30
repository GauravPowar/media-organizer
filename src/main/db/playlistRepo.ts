import type { DatabaseSync } from 'node:sqlite';
import type { PlaylistDetail, PlaylistItemRecord, PlaylistSummary } from '../../shared/types';
import { runInTransaction } from './database';
import { getActiveProfileId } from './profileRepo';
import { buildThumbnailUrl } from './videoRepo';

interface RawPlaylistSummaryRow {
  id: number;
  name: string;
  created_at: number;
  updated_at: number;
  item_count: number;
  total_duration: number | null;
  preview_thumb_path: string | null;
}

interface RawPlaylistItemRow {
  item_id: number;
  playlist_id: number;
  sort_order: number;
  added_at: number;
  id: number;
  file_path: string;
  file_name: string;
  title: string;
  extension: string;
  parent_folder: string;
  relative_folder: string;
  file_size: number;
  modified_ms: number;
  duration_seconds: number;
  width: number;
  height: number;
  video_codec: string | null;
  audio_codec: string | null;
  thumbnail_path: string | null;
  thumbnail_status: 'pending' | 'ready' | 'failed';
  metadata_status: 'pending' | 'ready' | 'failed';
  is_available: number;
  discovered_at: number;
  updated_at: number;
  position_seconds: number | null;
  progress_percent: number | null;
  completed: number | null;
  last_watched_at: number | null;
}

export class PlaylistRepo {
  constructor(private readonly db: DatabaseSync) {}

  listPlaylists(profileId?: number): PlaylistSummary[] {
    const activePid = profileId ?? getActiveProfileId(this.db);
    const rows = this.db
      .prepare(
        `SELECT
          p.id,
          p.name,
          p.created_at,
          p.updated_at,
          COUNT(pi.id) AS item_count,
          COALESCE(SUM(v.duration_seconds), 0) AS total_duration,
          (
            SELECT v2.thumbnail_path
            FROM playlist_items pi2
            INNER JOIN videos v2 ON v2.id = pi2.video_id
            WHERE pi2.playlist_id = p.id AND v2.thumbnail_status = 'ready'
            ORDER BY pi2.sort_order ASC
            LIMIT 1
          ) AS preview_thumb_path
        FROM playlists p
        LEFT JOIN playlist_items pi ON pi.playlist_id = p.id
        LEFT JOIN videos v ON v.id = pi.video_id AND v.is_available = 1
        WHERE p.profile_id = ?
        GROUP BY p.id
        ORDER BY p.updated_at DESC, p.name COLLATE NOCASE ASC`
      )
      .all(activePid) as unknown as RawPlaylistSummaryRow[];

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      itemCount: row.item_count,
      totalDurationSeconds: row.total_duration ?? 0,
      previewThumbnailUrl: buildThumbnailUrl(row.preview_thumb_path),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  }

  getPlaylistDetail(playlistId: number, profileId?: number): PlaylistDetail | null {
    const activePid = profileId ?? getActiveProfileId(this.db);
    const summary = this.listPlaylists(activePid).find((p) => p.id === playlistId);
    if (!summary) return null;

    const rows = this.db
      .prepare(
        `SELECT
          pi.id AS item_id,
          pi.playlist_id,
          pi.sort_order,
          pi.added_at,
          v.id, v.file_path, v.file_name, v.title, v.extension,
          v.parent_folder, v.relative_folder, v.file_size, v.modified_ms,
          v.duration_seconds, v.width, v.height, v.video_codec, v.audio_codec,
          v.thumbnail_path, v.thumbnail_status, v.metadata_status, v.is_available,
          v.discovered_at, v.updated_at,
          wh.position_seconds, wh.progress_percent, wh.completed, wh.last_watched_at
        FROM playlist_items pi
        INNER JOIN videos v ON v.id = pi.video_id
        LEFT JOIN watch_history wh ON wh.video_id = v.id AND wh.profile_id = ?
        WHERE pi.playlist_id = ? AND v.is_available = 1
        ORDER BY pi.sort_order ASC, pi.id ASC`
      )
      .all(activePid, playlistId) as unknown as RawPlaylistItemRow[];

    const items: PlaylistItemRecord[] = rows.map((row) => ({
      itemId: row.item_id,
      playlistId: row.playlist_id,
      sortOrder: row.sort_order,
      addedAt: row.added_at,
      video: {
        id: row.id,
        filePath: row.file_path,
        fileName: row.file_name,
        title: row.title,
        extension: row.extension,
        parentFolder: row.parent_folder,
        relativeFolder: row.relative_folder,
        fileSize: row.file_size,
        modifiedMs: row.modified_ms,
        durationSeconds: row.duration_seconds,
        width: row.width,
        height: row.height,
        videoCodec: row.video_codec,
        audioCodec: row.audio_codec,
        thumbnailPath: row.thumbnail_path,
        thumbnailUrl:
          row.thumbnail_status === 'ready' ? buildThumbnailUrl(row.thumbnail_path) : null,
        thumbnailStatus: row.thumbnail_status,
        metadataStatus: row.metadata_status,
        isAvailable: row.is_available === 1,
        discoveredAt: row.discovered_at,
        updatedAt: row.updated_at,
        positionSeconds: row.position_seconds ?? 0,
        progressPercent: row.progress_percent ?? 0,
        completed: row.completed === 1,
        lastWatchedAt: row.last_watched_at ?? null,
      },
    }));

    return { ...summary, items };
  }

  createPlaylist(name: string, profileId?: number): PlaylistSummary {
    const trimmed = name.trim();
    if (!trimmed) {
      throw new Error('Playlist name cannot be empty');
    }
    const activePid = profileId ?? getActiveProfileId(this.db);
    const now = Date.now();
    const info = this.db
      .prepare('INSERT INTO playlists (profile_id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .run(activePid, trimmed, now, now);
    const id = Number(info.lastInsertRowid);
    return {
      id,
      name: trimmed,
      itemCount: 0,
      totalDurationSeconds: 0,
      previewThumbnailUrl: null,
      createdAt: now,
      updatedAt: now,
    };
  }

  private assertPlaylistOwned(playlistId: number, profileId: number): boolean {
    return Boolean(
      this.db
        .prepare('SELECT id FROM playlists WHERE id = ? AND profile_id = ?')
        .get(playlistId, profileId)
    );
  }

  renamePlaylist(playlistId: number, name: string, profileId?: number): void {
    const trimmed = name.trim();
    if (!trimmed) {
      throw new Error('Playlist name cannot be empty');
    }
    const activePid = profileId ?? getActiveProfileId(this.db);
    this.db
      .prepare('UPDATE playlists SET name = ?, updated_at = ? WHERE id = ? AND profile_id = ?')
      .run(trimmed, Date.now(), playlistId, activePid);
  }

  deletePlaylist(playlistId: number, profileId?: number): void {
    const activePid = profileId ?? getActiveProfileId(this.db);
    this.db
      .prepare('DELETE FROM playlists WHERE id = ? AND profile_id = ?')
      .run(playlistId, activePid);
  }

  addVideos(playlistId: number, videoIds: number[], profileId?: number): void {
    const activePid = profileId ?? getActiveProfileId(this.db);
    const now = Date.now();
    runInTransaction(this.db, () => {
      if (!this.assertPlaylistOwned(playlistId, activePid)) {
        return;
      }
      const maxRow = this.db
        .prepare(
          'SELECT COALESCE(MAX(sort_order), -1) AS max_order FROM playlist_items WHERE playlist_id = ?'
        )
        .get(playlistId) as { max_order: number };
      let nextOrder = maxRow.max_order + 1;

      const existingRows = this.db
        .prepare('SELECT video_id FROM playlist_items WHERE playlist_id = ?')
        .all(playlistId) as Array<{ video_id: number }>;
      const existingSet = new Set(existingRows.map((r) => r.video_id));

      const insertStmt = this.db.prepare(
        'INSERT INTO playlist_items (playlist_id, video_id, sort_order, added_at) VALUES (?, ?, ?, ?)'
      );
      for (const vid of videoIds) {
        if (existingSet.has(vid)) continue;
        insertStmt.run(playlistId, vid, nextOrder++, now);
        existingSet.add(vid);
      }

      this.db
        .prepare('UPDATE playlists SET updated_at = ? WHERE id = ? AND profile_id = ?')
        .run(now, playlistId, activePid);
    });
  }

  removeItem(playlistId: number, itemId: number, profileId?: number): void {
    const activePid = profileId ?? getActiveProfileId(this.db);
    runInTransaction(this.db, () => {
      if (!this.assertPlaylistOwned(playlistId, activePid)) {
        return;
      }
      this.db
        .prepare('DELETE FROM playlist_items WHERE id = ? AND playlist_id = ?')
        .run(itemId, playlistId);
      const remaining = this.db
        .prepare(
          'SELECT id FROM playlist_items WHERE playlist_id = ? ORDER BY sort_order ASC, id ASC'
        )
        .all(playlistId) as Array<{ id: number }>;
      const upd = this.db.prepare('UPDATE playlist_items SET sort_order = ? WHERE id = ?');
      remaining.forEach((row, index) => upd.run(index, row.id));
      this.db
        .prepare('UPDATE playlists SET updated_at = ? WHERE id = ? AND profile_id = ?')
        .run(Date.now(), playlistId, activePid);
    });
  }

  reorderItems(playlistId: number, orderedItemIds: number[], profileId?: number): void {
    const activePid = profileId ?? getActiveProfileId(this.db);
    runInTransaction(this.db, () => {
      if (!this.assertPlaylistOwned(playlistId, activePid)) {
        return;
      }
      const upd = this.db.prepare(
        'UPDATE playlist_items SET sort_order = ? WHERE id = ? AND playlist_id = ?'
      );
      orderedItemIds.forEach((itemId, index) => {
        upd.run(index, itemId, playlistId);
      });
      this.db
        .prepare('UPDATE playlists SET updated_at = ? WHERE id = ? AND profile_id = ?')
        .run(Date.now(), playlistId, activePid);
    });
  }
}
