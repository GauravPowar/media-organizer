import type { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import type {
  DetectedMediaType,
  EnrichedVideoMetadata,
  MetadataCandidate,
  MetadataMatchStatus,
  MetadataProviderId,
} from '../../shared/types';
import type { UpdateVideoOrganizationRequest } from '../../shared/ipc';
import type { AnalyzedVideoHierarchy } from '../metadata/hierarchyAnalyzer';
import { normalizeTitleForMatch } from '../metadata/matcher';
import { runInTransaction } from './database';

export function buildArtworkUrl(localPath: string | null): string | null {
  if (!localPath) return null;
  const fileName = path.basename(localPath);
  if (!fileName) return null;
  return `media-thumb://art/${encodeURIComponent(fileName)}`;
}

export interface UpsertEntityInput {
  provider: MetadataProviderId;
  externalId: string;
  mediaType: DetectedMediaType;
  officialTitle: string;
  alternativeTitles: string[];
  releaseYear: number | null;
  synopsis: string | null;
  genres: string[];
  runtimeMinutes: number | null;
  rating: number | null;
  cast: string[];
  totalEpisodes: number | null;
  seasonCount: number | null;
  posterUrl: string | null;
  posterLocalPath: string | null;
  backdropUrl: string | null;
  backdropLocalPath: string | null;
  attributionText: string | null;
}

export interface UpsertEpisodeInput {
  entityId: number;
  seasonNumber: number;
  episodeNumber: number;
  episodeTitle: string | null;
  synopsis: string | null;
  airDate: string | null;
  stillUrl: string | null;
  stillLocalPath: string | null;
}

export interface UpsertVideoLinkInput {
  videoId: number;
  parsedTitle: string;
  detectedType: DetectedMediaType;
  virtualSeriesKey?: string | null;
  virtualSeriesTitle?: string | null;
  filenameTitle?: string | null;
  isManualOverride?: boolean;
  parsedYear: number | null;
  parsedSeason: number | null;
  parsedEpisode: number | null;
  matchStatus: MetadataMatchStatus;
  provider: MetadataProviderId | null;
  entityId: number | null;
  episodeId: number | null;
  confidence: number;
  candidates: MetadataCandidate[];
  lastError: string | null;
}

export interface StoredEntityRow {
  id: number;
  provider: MetadataProviderId;
  external_id: string;
  media_type: DetectedMediaType;
  official_title: string;
  alternative_titles_json: string;
  release_year: number | null;
  synopsis: string | null;
  genres_json: string;
  runtime_minutes: number | null;
  rating: number | null;
  cast_json: string;
  total_episodes: number | null;
  season_count: number | null;
  poster_url: string | null;
  poster_local_path: string | null;
  backdrop_url: string | null;
  backdrop_local_path: string | null;
  attribution_text: string | null;
  updated_at: number;
}

export interface StoredEpisodeRow {
  id: number;
  entity_id: number;
  season_number: number;
  episode_number: number;
  episode_title: string | null;
  synopsis: string | null;
  air_date: string | null;
  still_url: string | null;
  still_local_path: string | null;
  updated_at: number;
}

export function safeJsonParseArray<T>(raw: string | null | undefined): T[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export class MetadataRepo {
  constructor(private readonly db: DatabaseSync) {}

  findEntity(
    provider: MetadataProviderId,
    externalId: string,
    mediaType: DetectedMediaType
  ): StoredEntityRow | null {
    const row = this.db
      .prepare(
        `SELECT * FROM metadata_entities
         WHERE provider = ? AND external_id = ? AND media_type = ?`
      )
      .get(provider, externalId, mediaType) as unknown as StoredEntityRow | undefined;
    return row ?? null;
  }

  findEntityById(entityId: number): StoredEntityRow | null {
    const row = this.db
      .prepare(`SELECT * FROM metadata_entities WHERE id = ?`)
      .get(entityId) as unknown as StoredEntityRow | undefined;
    return row ?? null;
  }

  upsertEntity(input: UpsertEntityInput): number {
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO metadata_entities (
          provider, external_id, media_type, official_title, alternative_titles_json,
          release_year, synopsis, genres_json, runtime_minutes, rating, cast_json,
          total_episodes, season_count, poster_url, poster_local_path,
          backdrop_url, backdrop_local_path, attribution_text, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(provider, external_id, media_type) DO UPDATE SET
          official_title = excluded.official_title,
          alternative_titles_json = excluded.alternative_titles_json,
          release_year = excluded.release_year,
          synopsis = excluded.synopsis,
          genres_json = excluded.genres_json,
          runtime_minutes = excluded.runtime_minutes,
          rating = excluded.rating,
          cast_json = excluded.cast_json,
          total_episodes = excluded.total_episodes,
          season_count = excluded.season_count,
          poster_url = excluded.poster_url,
          poster_local_path = COALESCE(excluded.poster_local_path, metadata_entities.poster_local_path),
          backdrop_url = excluded.backdrop_url,
          backdrop_local_path = COALESCE(excluded.backdrop_local_path, metadata_entities.backdrop_local_path),
          attribution_text = excluded.attribution_text,
          updated_at = excluded.updated_at`
      )
      .run(
        input.provider,
        input.externalId,
        input.mediaType,
        input.officialTitle,
        JSON.stringify(input.alternativeTitles),
        input.releaseYear,
        input.synopsis,
        JSON.stringify(input.genres),
        input.runtimeMinutes,
        input.rating,
        JSON.stringify(input.cast),
        input.totalEpisodes,
        input.seasonCount,
        input.posterUrl,
        input.posterLocalPath,
        input.backdropUrl,
        input.backdropLocalPath,
        input.attributionText,
        now
      );

    const row = this.findEntity(input.provider, input.externalId, input.mediaType);
    if (!row) {
      throw new Error('Failed to load inserted metadata entity');
    }
    return row.id;
  }

  findEpisode(
    entityId: number,
    seasonNumber: number,
    episodeNumber: number
  ): StoredEpisodeRow | null {
    const row = this.db
      .prepare(
        `SELECT * FROM metadata_episodes
         WHERE entity_id = ? AND season_number = ? AND episode_number = ?`
      )
      .get(entityId, seasonNumber, episodeNumber) as unknown as StoredEpisodeRow | undefined;
    return row ?? null;
  }

  upsertEpisode(input: UpsertEpisodeInput): number {
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO metadata_episodes (
          entity_id, season_number, episode_number, episode_title,
          synopsis, air_date, still_url, still_local_path, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(entity_id, season_number, episode_number) DO UPDATE SET
          episode_title = excluded.episode_title,
          synopsis = excluded.synopsis,
          air_date = excluded.air_date,
          still_url = excluded.still_url,
          still_local_path = COALESCE(excluded.still_local_path, metadata_episodes.still_local_path),
          updated_at = excluded.updated_at`
      )
      .run(
        input.entityId,
        input.seasonNumber,
        input.episodeNumber,
        input.episodeTitle,
        input.synopsis,
        input.airDate,
        input.stillUrl,
        input.stillLocalPath,
        now
      );

    const row = this.findEpisode(input.entityId, input.seasonNumber, input.episodeNumber);
    if (!row) {
      throw new Error('Failed to load inserted metadata episode');
    }
    return row.id;
  }

  upsertVideoLink(input: UpsertVideoLinkInput): void {
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO video_metadata_links (
          video_id, parsed_title, detected_type, virtual_series_key, virtual_series_title,
          filename_title, is_manual_override, parsed_year, parsed_season, parsed_episode,
          match_status, provider, entity_id, episode_id, confidence,
          candidates_json, last_error, last_refreshed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(video_id) DO UPDATE SET
          parsed_title = excluded.parsed_title,
          detected_type = excluded.detected_type,
          virtual_series_key = COALESCE(excluded.virtual_series_key, video_metadata_links.virtual_series_key),
          virtual_series_title = COALESCE(excluded.virtual_series_title, video_metadata_links.virtual_series_title),
          filename_title = COALESCE(excluded.filename_title, video_metadata_links.filename_title),
          is_manual_override = CASE
            WHEN excluded.is_manual_override = 1 THEN 1
            ELSE video_metadata_links.is_manual_override
          END,
          parsed_year = excluded.parsed_year,
          parsed_season = CASE
            WHEN video_metadata_links.is_manual_override = 1 AND excluded.is_manual_override = 0
              THEN video_metadata_links.parsed_season
            ELSE excluded.parsed_season
          END,
          parsed_episode = CASE
            WHEN video_metadata_links.is_manual_override = 1 AND excluded.is_manual_override = 0
              THEN video_metadata_links.parsed_episode
            ELSE excluded.parsed_episode
          END,
          match_status = excluded.match_status,
          provider = excluded.provider,
          entity_id = excluded.entity_id,
          episode_id = excluded.episode_id,
          confidence = excluded.confidence,
          candidates_json = excluded.candidates_json,
          last_error = excluded.last_error,
          last_refreshed_at = excluded.last_refreshed_at`
      )
      .run(
        input.videoId,
        input.parsedTitle,
        input.detectedType,
        input.virtualSeriesKey ?? null,
        input.virtualSeriesTitle ?? null,
        input.filenameTitle ?? null,
        input.isManualOverride ? 1 : 0,
        input.parsedYear,
        input.parsedSeason,
        input.parsedEpisode,
        input.matchStatus,
        input.provider,
        input.entityId,
        input.episodeId,
        input.confidence,
        JSON.stringify(input.candidates),
        input.lastError,
        now
      );
  }

  syncVirtualStructure(analyses: Map<number, AnalyzedVideoHierarchy>): void {
    const insertMissingStmt = this.db.prepare(
      `INSERT INTO video_metadata_links (
        video_id, parsed_title, detected_type, virtual_series_key, virtual_series_title,
        filename_title, is_manual_override, parsed_year, parsed_season, parsed_episode,
        match_status, provider, entity_id, episode_id, confidence, candidates_json, last_error, last_refreshed_at
      ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 'unmatched', NULL, NULL, NULL, 0, '[]', NULL, NULL)
      ON CONFLICT(video_id) DO UPDATE SET
        parsed_title = CASE
          WHEN video_metadata_links.is_manual_override = 1 THEN video_metadata_links.parsed_title
          ELSE excluded.parsed_title
        END,
        detected_type = CASE
          WHEN video_metadata_links.is_manual_override = 1 THEN video_metadata_links.detected_type
          ELSE excluded.detected_type
        END,
        virtual_series_key = CASE
          WHEN video_metadata_links.is_manual_override = 1 THEN video_metadata_links.virtual_series_key
          ELSE excluded.virtual_series_key
        END,
        virtual_series_title = CASE
          WHEN video_metadata_links.is_manual_override = 1 THEN video_metadata_links.virtual_series_title
          ELSE excluded.virtual_series_title
        END,
        filename_title = excluded.filename_title,
        parsed_year = COALESCE(video_metadata_links.parsed_year, excluded.parsed_year),
        parsed_season = CASE
          WHEN video_metadata_links.is_manual_override = 1 THEN video_metadata_links.parsed_season
          ELSE excluded.parsed_season
        END,
        parsed_episode = CASE
          WHEN video_metadata_links.is_manual_override = 1 THEN video_metadata_links.parsed_episode
          ELSE excluded.parsed_episode
        END`
    );

    runInTransaction(this.db, () => {
      for (const item of analyses.values()) {
        insertMissingStmt.run(
          item.videoId,
          item.primaryTitle,
          item.detectedType,
          item.virtualSeriesKey,
          item.virtualSeriesTitle,
          item.filenameTitle,
          item.year,
          item.seasonNumber,
          item.episodeNumber
        );
      }
    });
  }

  updateEpisodeOverride(req: UpdateVideoOrganizationRequest): void {
    const existing = this.db
      .prepare(
        `SELECT v.title, v.file_name, v.relative_folder, vml.detected_type, vml.virtual_series_title,
                vml.virtual_series_key, vml.parsed_title, vml.filename_title, vml.parsed_year,
                vml.parsed_season, vml.parsed_episode, vml.match_status, vml.provider, vml.entity_id,
                vml.episode_id, vml.confidence, vml.candidates_json, vml.last_error, vml.last_refreshed_at
         FROM videos v
         LEFT JOIN video_metadata_links vml ON vml.video_id = v.id
         WHERE v.id = ?`
      )
      .get(req.videoId) as
      | {
          title: string;
          file_name: string;
          relative_folder: string;
          detected_type: DetectedMediaType | null;
          virtual_series_title: string | null;
          virtual_series_key: string | null;
          parsed_title: string | null;
          filename_title: string | null;
          parsed_year: number | null;
          parsed_season: number | null;
          parsed_episode: number | null;
          match_status: MetadataMatchStatus | null;
          provider: MetadataProviderId | null;
          entity_id: number | null;
          episode_id: number | null;
          confidence: number | null;
          candidates_json: string | null;
          last_error: string | null;
          last_refreshed_at: number | null;
        }
      | undefined;

    if (!existing) {
      throw new Error(`Video #${req.videoId} not found.`);
    }

    const nextType = req.detectedType ?? existing.detected_type ?? 'tv';
    const nextSeriesTitle =
      req.virtualSeriesTitle !== undefined
        ? req.virtualSeriesTitle?.trim() || null
        : existing.virtual_series_title ?? existing.parsed_title ?? existing.title;
    const nextSeriesKey =
      nextType === 'movie' || !nextSeriesTitle
        ? null
        : `${nextType}:${normalizeTitleForMatch(nextSeriesTitle) || nextSeriesTitle.toLowerCase()}`;
    const nextSeason =
      req.seasonNumber !== undefined
        ? req.seasonNumber
        : nextType === 'movie'
          ? null
          : existing.parsed_season ?? 1;
    const nextEpisode =
      req.episodeNumber !== undefined ? req.episodeNumber : existing.parsed_episode;

    this.db
      .prepare(
        `INSERT INTO video_metadata_links (
          video_id, parsed_title, detected_type, virtual_series_key, virtual_series_title,
          filename_title, is_manual_override, parsed_year, parsed_season, parsed_episode,
          match_status, provider, entity_id, episode_id, confidence, candidates_json, last_error, last_refreshed_at
        ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(video_id) DO UPDATE SET
          detected_type = excluded.detected_type,
          virtual_series_key = excluded.virtual_series_key,
          virtual_series_title = excluded.virtual_series_title,
          parsed_title = excluded.parsed_title,
          is_manual_override = 1,
          parsed_season = excluded.parsed_season,
          parsed_episode = excluded.parsed_episode`
      )
      .run(
        req.videoId,
        nextSeriesTitle ?? existing.parsed_title ?? existing.title,
        nextType,
        nextSeriesKey,
        nextType === 'movie' ? null : nextSeriesTitle,
        existing.filename_title ?? existing.title,
        existing.parsed_year,
        nextSeason,
        nextEpisode,
        existing.match_status ?? 'unmatched',
        existing.provider ?? null,
        existing.entity_id ?? null,
        existing.episode_id ?? null,
        existing.confidence ?? 0,
        existing.candidates_json ?? '[]',
        existing.last_error ?? null,
        existing.last_refreshed_at ?? null
      );
  }

  getVideoLink(videoId: number): {
    matchStatus: MetadataMatchStatus;
    entityId: number | null;
    episodeId: number | null;
    lastRefreshedAt: number | null;
  } | null {
    const row = this.db
      .prepare(
        `SELECT match_status, entity_id, episode_id, last_refreshed_at
         FROM video_metadata_links WHERE video_id = ?`
      )
      .get(videoId) as
      | {
          match_status: MetadataMatchStatus;
          entity_id: number | null;
          episode_id: number | null;
          last_refreshed_at: number | null;
        }
      | undefined;
    if (!row) return null;
    return {
      matchStatus: row.match_status,
      entityId: row.entity_id,
      episodeId: row.episode_id,
      lastRefreshedAt: row.last_refreshed_at,
    };
  }

  clearVideoMetadata(videoId: number): void {
    runInTransaction(this.db, () => {
      this.db.prepare('DELETE FROM video_metadata_links WHERE video_id = ?').run(videoId);
      this.cleanupOrphanEntities();
    });
  }

  clearAllMetadata(): void {
    runInTransaction(this.db, () => {
      this.db.prepare('DELETE FROM video_metadata_links').run();
      this.db.prepare('DELETE FROM metadata_episodes').run();
      this.db.prepare('DELETE FROM metadata_entities').run();
    });
  }

  cleanupOrphanEntities(): void {
    this.db
      .prepare(
        `DELETE FROM metadata_entities
         WHERE id NOT IN (
           SELECT DISTINCT entity_id FROM video_metadata_links WHERE entity_id IS NOT NULL
         )`
      )
      .run();
  }

  listReferencedArtworkFiles(): Set<string> {
    const rows = this.db
      .prepare(
        `SELECT poster_local_path AS p FROM metadata_entities WHERE poster_local_path IS NOT NULL
         UNION
         SELECT backdrop_local_path AS p FROM metadata_entities WHERE backdrop_local_path IS NOT NULL
         UNION
         SELECT still_local_path AS p FROM metadata_episodes WHERE still_local_path IS NOT NULL`
      )
      .all() as Array<{ p: string }>;
    return new Set(rows.map((r) => path.basename(r.p).toLowerCase()));
  }
}

export function mapEnrichedRow(row: {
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
}): EnrichedVideoMetadata | null {
  if (!row.vml_match_status) return null;

  return {
    matchStatus: row.vml_match_status,
    detectedType: row.vml_detected_type ?? 'movie',
    virtualSeriesKey: row.vml_virtual_series_key ?? null,
    virtualSeriesTitle: row.vml_virtual_series_title ?? null,
    filenameTitle: row.vml_filename_title ?? null,
    isManualOverride: row.vml_is_manual_override === 1,
    parsedTitle: row.vml_parsed_title ?? '',
    parsedYear: row.vml_parsed_year ?? null,
    parsedSeason: row.vml_parsed_season ?? null,
    parsedEpisode: row.vml_parsed_episode ?? null,
    provider: row.vml_provider ?? null,
    externalId: row.me_external_id ?? null,
    confidence: row.vml_confidence ?? 0,
    officialTitle: row.me_official_title ?? null,
    alternativeTitles: safeJsonParseArray<string>(row.me_alternative_titles_json),
    releaseYear: row.me_release_year ?? null,
    synopsis: row.me_synopsis ?? null,
    genres: safeJsonParseArray<string>(row.me_genres_json),
    runtimeMinutes: row.me_runtime_minutes ?? null,
    rating: row.me_rating ?? null,
    cast: safeJsonParseArray<string>(row.me_cast_json),
    totalEpisodes: row.me_total_episodes ?? null,
    seasonCount: row.me_season_count ?? null,
    posterUrl: buildArtworkUrl(row.me_poster_local_path),
    backdropUrl: buildArtworkUrl(row.me_backdrop_local_path),
    episodeTitle: row.mep_episode_title ?? null,
    episodeSynopsis: row.mep_synopsis ?? null,
    episodeAirDate: row.mep_air_date ?? null,
    episodeStillUrl: buildArtworkUrl(row.mep_still_local_path),
    attributionText: row.me_attribution_text ?? null,
    lastRefreshedAt: row.vml_last_refreshed_at ?? null,
    lastError: row.vml_last_error ?? null,
    candidates: safeJsonParseArray<MetadataCandidate>(row.vml_candidates_json),
  };
}
