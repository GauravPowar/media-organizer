import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA_SQL } from './schema';

function ensureMetadataLinkColumns(db: DatabaseSync): void {
  const cols = db
    .prepare(`PRAGMA table_info(video_metadata_links)`)
    .all() as Array<{ name: string }>;
  const existing = new Set(cols.map((c) => c.name));

  const additions: Array<[string, string]> = [
    ['virtual_series_key', 'TEXT'],
    ['virtual_series_title', 'TEXT'],
    ['filename_title', 'TEXT'],
    ['is_manual_override', 'INTEGER NOT NULL DEFAULT 0'],
  ];

  for (const [col, def] of additions) {
    if (!existing.has(col)) {
      db.exec(`ALTER TABLE video_metadata_links ADD COLUMN ${col} ${def};`);
    }
  }

  db.exec(
    `CREATE INDEX IF NOT EXISTS idx_metadata_links_series ON video_metadata_links(virtual_series_key);`
  );
}

function ensureProfilesMigration(db: DatabaseSync): void {
  const existingProfile = db
    .prepare('SELECT id FROM profiles ORDER BY id ASC LIMIT 1')
    .get() as { id: number } | undefined;

  let defaultProfileId = existingProfile?.id;
  if (defaultProfileId === undefined) {
    const now = Date.now();
    const info = db
      .prepare(
        `INSERT INTO profiles (
          name, avatar_style, avatar_color, is_kids, preferred_audio_lang,
          auto_load_subtitles, created_at, updated_at
        ) VALUES (?, ?, ?, 0, 'default', 1, ?, ?)`
      )
      .run('Main', 'classic-smile', '#e50914', now, now);
    defaultProfileId = Number(info.lastInsertRowid);
  }

  // Migrate legacy single-user watch_history to composite (profile_id, video_id)
  const whCols = db
    .prepare(`PRAGMA table_info(watch_history)`)
    .all() as Array<{ name: string }>;
  const whHasProfileId = whCols.some((c) => c.name === 'profile_id');
  if (!whHasProfileId) {
    runInTransaction(db, () => {
      db.exec(`
        CREATE TABLE watch_history_v2 (
          profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
          video_id INTEGER NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
          position_seconds REAL NOT NULL DEFAULT 0,
          duration_seconds REAL NOT NULL DEFAULT 0,
          progress_percent REAL NOT NULL DEFAULT 0,
          completed INTEGER NOT NULL DEFAULT 0,
          last_watched_at INTEGER NOT NULL,
          watch_count INTEGER NOT NULL DEFAULT 1,
          PRIMARY KEY (profile_id, video_id)
        );
      `);
      db.prepare(
        `INSERT INTO watch_history_v2 (
          profile_id, video_id, position_seconds, duration_seconds,
          progress_percent, completed, last_watched_at, watch_count
        )
        SELECT ?, video_id, position_seconds, duration_seconds,
               progress_percent, completed, last_watched_at, watch_count
        FROM watch_history`
      ).run(defaultProfileId);
      db.exec(`
        DROP TABLE watch_history;
        ALTER TABLE watch_history_v2 RENAME TO watch_history;
      `);
    });
  }

  db.exec(
    `CREATE INDEX IF NOT EXISTS idx_watch_history_last_watched ON watch_history(last_watched_at DESC);`
  );
  db.exec(
    `CREATE INDEX IF NOT EXISTS idx_watch_history_profile_last_watched ON watch_history(profile_id, last_watched_at DESC);`
  );

  // Migrate legacy playlists to include profile_id
  const plCols = db
    .prepare(`PRAGMA table_info(playlists)`)
    .all() as Array<{ name: string }>;
  const plHasProfileId = plCols.some((c) => c.name === 'profile_id');
  if (!plHasProfileId) {
    runInTransaction(db, () => {
      db.exec(
        `ALTER TABLE playlists ADD COLUMN profile_id INTEGER REFERENCES profiles(id) ON DELETE CASCADE;`
      );
      db.prepare(`UPDATE playlists SET profile_id = ? WHERE profile_id IS NULL`).run(
        defaultProfileId
      );
    });
  }

  db.exec(`CREATE INDEX IF NOT EXISTS idx_playlists_profile ON playlists(profile_id);`);

  // Ensure activeProfileId points to a real profile row
  const activeSetting = db
    .prepare(`SELECT value FROM settings WHERE key = 'activeProfileId'`)
    .get() as { value: string } | undefined;
  const activeNum = activeSetting ? Number(activeSetting.value) : NaN;
  const activeExists =
    Number.isInteger(activeNum) &&
    Boolean(db.prepare('SELECT id FROM profiles WHERE id = ?').get(activeNum));
  if (!activeExists) {
    db.prepare(
      `INSERT INTO settings (key, value) VALUES ('activeProfileId', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    ).run(String(defaultProfileId));
  }
}

export function openAppDatabase(dbFilePath: string): DatabaseSync {
  const dir = path.dirname(dbFilePath);
  fs.mkdirSync(dir, { recursive: true });

  const db = new DatabaseSync(dbFilePath, {
    enableForeignKeyConstraints: true,
    timeout: 5000,
    readBigInts: false,
  });

  try {
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA synchronous = NORMAL;');
    db.exec('PRAGMA foreign_keys = ON;');
    db.exec(SCHEMA_SQL);
    ensureMetadataLinkColumns(db);
    ensureProfilesMigration(db);
    return db;
  } catch (err) {
    try {
      db.close();
    } catch {
      // Ignore close error on failed migration
    }
    throw err;
  }
}

export function runInTransaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn();
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // Ignore rollback errors if transaction already closed
    }
    throw err;
  }
}
