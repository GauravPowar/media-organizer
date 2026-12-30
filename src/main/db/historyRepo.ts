import type { DatabaseSync } from 'node:sqlite';
import {
  COMPLETION_THRESHOLD_PERCENT,
  RESUME_THRESHOLD_SECONDS,
} from '../../shared/constants';
import type { VideoRecord } from '../../shared/types';
import { getActiveProfileId } from './profileRepo';
import { BASE_SELECT, mapRow, type RawVideoJoinRow } from './videoRepo';

export class HistoryRepo {
  constructor(private readonly db: DatabaseSync) {}

  saveProgress(
    videoId: number,
    positionSeconds: number,
    durationSeconds: number,
    completionThresholdPercent = COMPLETION_THRESHOLD_PERCENT,
    profileId?: number
  ): { positionSeconds: number; progressPercent: number; completed: boolean } {
    const activePid = profileId ?? getActiveProfileId(this.db);
    const safeDuration = Math.max(0, Number.isFinite(durationSeconds) ? durationSeconds : 0);
    const clampedPos =
      safeDuration > 0
        ? Math.min(safeDuration, Math.max(0, positionSeconds))
        : Math.max(0, positionSeconds);
    const progressPercent =
      safeDuration > 0 ? Math.min(100, Math.round((clampedPos / safeDuration) * 1000) / 10) : 0;
    const completed = safeDuration > 0 && progressPercent >= completionThresholdPercent;

    this.db
      .prepare(
        `INSERT INTO watch_history (
          profile_id, video_id, position_seconds, duration_seconds, progress_percent, completed, last_watched_at, watch_count
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 1)
        ON CONFLICT(profile_id, video_id) DO UPDATE SET
          position_seconds = excluded.position_seconds,
          duration_seconds = CASE
            WHEN excluded.duration_seconds > 0 THEN excluded.duration_seconds
            ELSE watch_history.duration_seconds
          END,
          progress_percent = excluded.progress_percent,
          completed = excluded.completed,
          last_watched_at = excluded.last_watched_at`
      )
      .run(
        activePid,
        videoId,
        completed ? safeDuration : clampedPos,
        safeDuration,
        completed ? 100 : progressPercent,
        completed ? 1 : 0,
        Date.now()
      );

    return {
      positionSeconds: completed ? safeDuration : clampedPos,
      progressPercent: completed ? 100 : progressPercent,
      completed,
    };
  }

  markRestarted(videoId: number, profileId?: number): void {
    const activePid = profileId ?? getActiveProfileId(this.db);
    this.db
      .prepare(
        `INSERT INTO watch_history (
          profile_id, video_id, position_seconds, duration_seconds, progress_percent, completed, last_watched_at, watch_count
        ) VALUES (?, ?, 0, 0, 0, 0, ?, 1)
        ON CONFLICT(profile_id, video_id) DO UPDATE SET
          position_seconds = 0,
          progress_percent = 0,
          completed = 0,
          last_watched_at = excluded.last_watched_at,
          watch_count = watch_history.watch_count + 1`
      )
      .run(activePid, videoId, Date.now());
  }

  removeFromContinueWatching(videoId: number, profileId?: number): void {
    const activePid = profileId ?? getActiveProfileId(this.db);
    this.db
      .prepare('DELETE FROM watch_history WHERE profile_id = ? AND video_id = ?')
      .run(activePid, videoId);
  }

  getContinueWatching(
    resumeThresholdSeconds = RESUME_THRESHOLD_SECONDS,
    profileId?: number
  ): VideoRecord[] {
    const activePid = profileId ?? getActiveProfileId(this.db);
    const rows = this.db
      .prepare(
        `${BASE_SELECT}
        WHERE v.is_available = 1
          AND wh.completed = 0
          AND wh.position_seconds >= ?
        ORDER BY wh.last_watched_at DESC`
      )
      .all(activePid, resumeThresholdSeconds) as unknown as RawVideoJoinRow[];

    return rows.map(mapRow);
  }

  getCompletedVideos(profileId?: number): VideoRecord[] {
    const activePid = profileId ?? getActiveProfileId(this.db);
    const rows = this.db
      .prepare(
        `${BASE_SELECT}
        WHERE v.is_available = 1 AND wh.completed = 1
        ORDER BY wh.last_watched_at DESC`
      )
      .all(activePid) as unknown as RawVideoJoinRow[];

    return rows.map(mapRow);
  }
}
