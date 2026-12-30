import type { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import type {
  DetectedMediaType,
  MetadataMatchStatus,
  MetadataProviderId,
  VideoRecord,
} from '../../shared/types';
import type { DiscoveredVideoFile } from '../media/scanner';
import { runInTransaction } from './database';
import { mapEnrichedRow } from './metadataRepo';
import { getActiveProfileId } from './profileRepo';

export interface VideoMetadataUpdate {
  durationSeconds: number;
  width: number;
  height: number;
  videoCodec: string | null;
  audioCodec: string | null;
}

export interface RawVideoJoinRow {
  id: number;
  file_path: string;
  canonical_key: string;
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
  vml_match_status: MetadataMatchStatus | null;
  vml_detected_type: DetectedMediaType | null;
  vml_virtual_series_key: string | null;
  vml_virtual_series_title: string | null;
  vml_filename_title: string | null;
  vml_is_manual_override: number | null;
  vml_parsed_title: string | null;
  vml_parsed_year: number | null;
  vml_parsed_season: number | null;
  vml_parsed_episode: number | null;
  vml_provider: MetadataProviderId | null;
  vml_confidence: number | null;
  vml_candidates_json: string | null;
  vml_last_error: string | null;
  vml_last_refreshed_at: number | null;
  me_external_id: string | null;
  me_official_title: string | null;
  me_alternative_titles_json: string | null;
  me_release_year: number | null;
  me_synopsis: string | null;
  me_genres_json: string | null;
  me_runtime_minutes: number | null;
  me_rating: number | null;
  me_cast_json: string | null;
  me_total_episodes: number | null;
  me_season_count: number | null;
  me_poster_local_path: string | null;
  me_backdrop_local_path: string | null;
  me_attribution_text: string | null;
  mep_episode_title: string | null;
  mep_synopsis: string | null;
  mep_air_date: string | null;
  mep_still_local_path: string | null;
}

export function buildThumbnailUrl(thumbnailPath: string | null): string | null {
  if (!thumbnailPath) return null;
  const fileName = path.basename(thumbnailPath);
  if (!fileName) return null;
  return `media-thumb://thumb/${encodeURIComponent(fileName)}`;
}

export function mapRow(row: RawVideoJoinRow): VideoRecord {
  return {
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
    thumbnailUrl: row.thumbnail_status === 'ready' ? buildThumbnailUrl(row.thumbnail_path) : null,
    thumbnailStatus: row.thumbnail_status,
    metadataStatus: row.metadata_status,
    isAvailable: row.is_available === 1,
    discoveredAt: row.discovered_at,
    updatedAt: row.updated_at,
    positionSeconds: row.position_seconds ?? 0,
    progressPercent: row.progress_percent ?? 0,
    completed: row.completed === 1,
    lastWatchedAt: row.last_watched_at ?? null,
    enriched: mapEnrichedRow(row),
  };
}

export const BASE_SELECT = `
SELECT
  v.id,
  v.file_path,
  v.canonical_key,
  v.file_name,
  v.title,
  v.extension,
  v.parent_folder,
  v.relative_folder,
  v.file_size,
  v.modified_ms,
  v.duration_seconds,
  v.width,
  v.height,
  v.video_codec,
  v.audio_codec,
  v.thumbnail_path,
  v.thumbnail_status,
  v.metadata_status,
  v.is_available,
  v.discovered_at,
  v.updated_at,
  wh.position_seconds,
  wh.progress_percent,
  wh.completed,
  wh.last_watched_at,
  vml.match_status AS vml_match_status,
  vml.detected_type AS vml_detected_type,
  vml.virtual_series_key AS vml_virtual_series_key,
  vml.virtual_series_title AS vml_virtual_series_title,
  vml.filename_title AS vml_filename_title,
  vml.is_manual_override AS vml_is_manual_override,
  vml.parsed_title AS vml_parsed_title,
  vml.parsed_year AS vml_parsed_year,
  vml.parsed_season AS vml_parsed_season,
  vml.parsed_episode AS vml_parsed_episode,
  vml.provider AS vml_provider,
  vml.confidence AS vml_confidence,
  vml.candidates_json AS vml_candidates_json,
  vml.last_error AS vml_last_error,
  vml.last_refreshed_at AS vml_last_refreshed_at,
  me.external_id AS me_external_id,
  me.official_title AS me_official_title,
  me.alternative_titles_json AS me_alternative_titles_json,
  me.release_year AS me_release_year,
  me.synopsis AS me_synopsis,
  me.genres_json AS me_genres_json,
  me.runtime_minutes AS me_runtime_minutes,
  me.rating AS me_rating,
  me.cast_json AS me_cast_json,
  me.total_episodes AS me_total_episodes,
  me.season_count AS me_season_count,
  me.poster_local_path AS me_poster_local_path,
  me.backdrop_local_path AS me_backdrop_local_path,
  me.attribution_text AS me_attribution_text,
  mep.episode_title AS mep_episode_title,
  mep.synopsis AS mep_synopsis,
  mep.air_date AS mep_air_date,
  mep.still_local_path AS mep_still_local_path
FROM videos v
LEFT JOIN watch_history wh ON wh.video_id = v.id AND wh.profile_id = ?
LEFT JOIN video_metadata_links vml ON vml.video_id = v.id
LEFT JOIN metadata_entities me ON me.id = vml.entity_id
LEFT JOIN metadata_episodes mep ON mep.id = vml.episode_id
`;

export class VideoRepo {
  constructor(private readonly db: DatabaseSync) {}

  getExistingSnapshot(): Map<string, { filePath: string; fileSize: number; modifiedMs: number }> {
    const rows = this.db
      .prepare('SELECT canonical_key, file_path, file_size, modified_ms FROM videos')
      .all() as Array<{
      canonical_key: string;
      file_path: string;
      file_size: number;
      modified_ms: number;
    }>;

    const map = new Map<string, { filePath: string; fileSize: number; modifiedMs: number }>();
    for (const r of rows) {
      map.set(r.canonical_key, {
        filePath: r.file_path,
        fileSize: r.file_size,
        modifiedMs: r.modified_ms,
      });
    }
    return map;
  }

  syncScanDiff(
    added: DiscoveredVideoFile[],
    updated: DiscoveredVideoFile[],
    removedPaths: string[]
  ): void {
    const now = Date.now();
    const insertStmt = this.db.prepare(`
      INSERT INTO videos (
        file_path, canonical_key, file_name, title, extension,
        parent_folder, relative_folder, file_size, modified_ms,
        discovered_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(canonical_key) DO UPDATE SET
        file_path = excluded.file_path,
        file_name = excluded.file_name,
        title = excluded.title,
        parent_folder = excluded.parent_folder,
        relative_folder = excluded.relative_folder,
        file_size = excluded.file_size,
        modified_ms = excluded.modified_ms,
        is_available = 1,
        updated_at = excluded.updated_at
    `);

    const updateChangedStmt = this.db.prepare(`
      UPDATE videos
      SET file_size = ?,
          modified_ms = ?,
          file_name = ?,
          title = ?,
          parent_folder = ?,
          relative_folder = ?,
          metadata_status = 'pending',
          thumbnail_status = 'pending',
          is_available = 1,
          updated_at = ?
      WHERE canonical_key = ?
    `);

    const deleteByPathStmt = this.db.prepare('DELETE FROM videos WHERE canonical_key = ?');

    runInTransaction(this.db, () => {
      for (const pathStr of removedPaths) {
        deleteByPathStmt.run(pathStr.toLowerCase());
      }
      for (const item of added) {
        insertStmt.run(
          item.filePath,
          item.canonicalKey,
          item.fileName,
          item.title,
          item.extension,
          item.parentFolder,
          item.relativeFolder,
          item.fileSize,
          item.modifiedMs,
          now,
          now
        );
      }
      for (const item of updated) {
        updateChangedStmt.run(
          item.fileSize,
          item.modifiedMs,
          item.fileName,
          item.title,
          item.parentFolder,
          item.relativeFolder,
          now,
          item.canonicalKey
        );
      }
    });
  }

  clearAllVideos(): void {
    this.db.prepare('DELETE FROM videos').run();
  }

  listVideos(searchQuery?: string, profileId?: number): VideoRecord[] {
    const activePid = profileId ?? getActiveProfileId(this.db);
    const trimmed = searchQuery?.trim();
    if (trimmed) {
      const escaped = trimmed.replace(/[%_\\]/g, (m) => `\\${m}`);
      const pattern = `%${escaped}%`;
      const rows = this.db
        .prepare(
          `${BASE_SELECT}
            WHERE v.is_available = 1
              AND (v.file_name LIKE ? ESCAPE '\\'
                OR v.title LIKE ? ESCAPE '\\'
                OR v.relative_folder LIKE ? ESCAPE '\\'
                OR COALESCE(vml.virtual_series_title, '') LIKE ? ESCAPE '\\'
                OR COALESCE(me.official_title, '') LIKE ? ESCAPE '\\')
            ORDER BY v.file_name COLLATE NOCASE ASC`
        )
        .all(activePid, pattern, pattern, pattern, pattern, pattern) as unknown as RawVideoJoinRow[];
      return rows.map(mapRow);
    }

    const rows = this.db
      .prepare(
        `${BASE_SELECT}
         WHERE v.is_available = 1
         ORDER BY v.file_name COLLATE NOCASE ASC`
      )
      .all(activePid) as unknown as RawVideoJoinRow[];
    return rows.map(mapRow);
  }

  getById(id: number, profileId?: number): VideoRecord | null {
    const activePid = profileId ?? getActiveProfileId(this.db);
    const row = this.db
      .prepare(`${BASE_SELECT} WHERE v.id = ?`)
      .get(activePid, id) as unknown as RawVideoJoinRow | undefined;
    return row ? mapRow(row) : null;
  }

  getPendingMetadataVideos(): Array<{ id: number; filePath: string }> {
    const rows = this.db
      .prepare(
        `SELECT id, file_path FROM videos
         WHERE is_available = 1 AND metadata_status = 'pending'
         ORDER BY id ASC`
      )
      .all() as Array<{ id: number; file_path: string }>;
    return rows.map((r) => ({ id: r.id, filePath: r.file_path }));
  }

  updateMetadata(id: number, meta: VideoMetadataUpdate): void {
    this.db
      .prepare(
        `UPDATE videos
         SET duration_seconds = ?,
             width = ?,
             height = ?,
             video_codec = ?,
             audio_codec = ?,
             metadata_status = 'ready',
             updated_at = ?
         WHERE id = ?`
      )
      .run(
        meta.durationSeconds,
        meta.width,
        meta.height,
        meta.videoCodec,
        meta.audioCodec,
        Date.now(),
        id
      );
  }

  markMetadataFailed(id: number): void {
    this.db
      .prepare(`UPDATE videos SET metadata_status = 'failed', updated_at = ? WHERE id = ?`)
      .run(Date.now(), id);
  }

  getPendingThumbnailVideos(): Array<{
    id: number;
    filePath: string;
    durationSeconds: number;
    modifiedMs: number;
  }> {
    const rows = this.db
      .prepare(
        `SELECT id, file_path, duration_seconds, modified_ms FROM videos
         WHERE is_available = 1 AND thumbnail_status = 'pending'
         ORDER BY id ASC`
      )
      .all() as Array<{
      id: number;
      file_path: string;
      duration_seconds: number;
      modified_ms: number;
    }>;
    return rows.map((r) => ({
      id: r.id,
      filePath: r.file_path,
      durationSeconds: r.duration_seconds,
      modifiedMs: r.modified_ms,
    }));
  }

  updateThumbnail(id: number, thumbnailPath: string): void {
    this.db
      .prepare(
        `UPDATE videos
         SET thumbnail_path = ?,
             thumbnail_status = 'ready',
             updated_at = ?
         WHERE id = ?`
      )
      .run(thumbnailPath, Date.now(), id);
  }

  markThumbnailFailed(id: number): void {
    this.db
      .prepare(`UPDATE videos SET thumbnail_status = 'failed', updated_at = ? WHERE id = ?`)
      .run(Date.now(), id);
  }

  resetAllThumbnails(): void {
    this.db
      .prepare(
        `UPDATE videos SET thumbnail_status = 'pending', thumbnail_path = NULL, updated_at = ?`
      )
      .run(Date.now());
  }
}
