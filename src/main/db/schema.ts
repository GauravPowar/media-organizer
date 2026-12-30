export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS videos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  file_path TEXT UNIQUE NOT NULL,
  canonical_key TEXT UNIQUE NOT NULL,
  file_name TEXT NOT NULL,
  title TEXT NOT NULL,
  extension TEXT NOT NULL,
  parent_folder TEXT NOT NULL,
  relative_folder TEXT NOT NULL,
  file_size INTEGER NOT NULL,
  modified_ms INTEGER NOT NULL,
  duration_seconds REAL NOT NULL DEFAULT 0,
  width INTEGER NOT NULL DEFAULT 0,
  height INTEGER NOT NULL DEFAULT 0,
  video_codec TEXT,
  audio_codec TEXT,
  thumbnail_path TEXT,
  thumbnail_status TEXT NOT NULL DEFAULT 'pending',
  metadata_status TEXT NOT NULL DEFAULT 'pending',
  is_available INTEGER NOT NULL DEFAULT 1,
  discovered_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS profiles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  avatar_style TEXT NOT NULL DEFAULT 'classic-smile',
  avatar_color TEXT NOT NULL DEFAULT '#e50914',
  is_kids INTEGER NOT NULL DEFAULT 0,
  preferred_audio_lang TEXT NOT NULL DEFAULT 'default',
  auto_load_subtitles INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS watch_history (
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

CREATE TABLE IF NOT EXISTS playlists (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_id INTEGER NOT NULL DEFAULT 1 REFERENCES profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS playlist_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  playlist_id INTEGER NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
  video_id INTEGER NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL,
  added_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS metadata_entities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider TEXT NOT NULL,
  external_id TEXT NOT NULL,
  media_type TEXT NOT NULL,
  official_title TEXT NOT NULL,
  alternative_titles_json TEXT NOT NULL DEFAULT '[]',
  release_year INTEGER,
  synopsis TEXT,
  genres_json TEXT NOT NULL DEFAULT '[]',
  runtime_minutes INTEGER,
  rating REAL,
  cast_json TEXT NOT NULL DEFAULT '[]',
  total_episodes INTEGER,
  season_count INTEGER,
  poster_url TEXT,
  poster_local_path TEXT,
  backdrop_url TEXT,
  backdrop_local_path TEXT,
  attribution_text TEXT,
  updated_at INTEGER NOT NULL,
  UNIQUE(provider, external_id, media_type)
);

CREATE TABLE IF NOT EXISTS metadata_episodes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_id INTEGER NOT NULL REFERENCES metadata_entities(id) ON DELETE CASCADE,
  season_number INTEGER NOT NULL,
  episode_number INTEGER NOT NULL,
  episode_title TEXT,
  synopsis TEXT,
  air_date TEXT,
  still_url TEXT,
  still_local_path TEXT,
  updated_at INTEGER NOT NULL,
  UNIQUE(entity_id, season_number, episode_number)
);

CREATE TABLE IF NOT EXISTS video_metadata_links (
  video_id INTEGER PRIMARY KEY REFERENCES videos(id) ON DELETE CASCADE,
  parsed_title TEXT NOT NULL,
  detected_type TEXT NOT NULL,
  virtual_series_key TEXT,
  virtual_series_title TEXT,
  filename_title TEXT,
  is_manual_override INTEGER NOT NULL DEFAULT 0,
  parsed_year INTEGER,
  parsed_season INTEGER,
  parsed_episode INTEGER,
  match_status TEXT NOT NULL DEFAULT 'unmatched',
  provider TEXT,
  entity_id INTEGER REFERENCES metadata_entities(id) ON DELETE SET NULL,
  episode_id INTEGER REFERENCES metadata_episodes(id) ON DELETE SET NULL,
  confidence REAL NOT NULL DEFAULT 0,
  candidates_json TEXT NOT NULL DEFAULT '[]',
  last_error TEXT,
  last_refreshed_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_videos_canonical_key ON videos(canonical_key);
CREATE INDEX IF NOT EXISTS idx_videos_file_name ON videos(file_name);
CREATE INDEX IF NOT EXISTS idx_videos_relative_folder ON videos(relative_folder);
CREATE INDEX IF NOT EXISTS idx_playlist_items_order ON playlist_items(playlist_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_metadata_links_status ON video_metadata_links(match_status);
CREATE INDEX IF NOT EXISTS idx_metadata_links_entity ON video_metadata_links(entity_id);
`;
