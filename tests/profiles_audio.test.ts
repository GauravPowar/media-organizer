import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { openAppDatabase } from '../src/main/db/database';
import { HistoryRepo } from '../src/main/db/historyRepo';
import { PlaylistRepo } from '../src/main/db/playlistRepo';
import { ProfileRepo } from '../src/main/db/profileRepo';
import { SettingsRepo } from '../src/main/db/settingsRepo';
import { VideoRepo } from '../src/main/db/videoRepo';
import { resolveFfmpegPath } from '../src/main/media/binaries';
import {
  pickPreferredAudioTrack,
  PlaybackController,
} from '../src/main/player/playbackController';

const tempDirs: string[] = [];

function createTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function createDualAudioMkv(outPath: string, durationSec = 4): void {
  const ffmpeg = resolveFfmpegPath();
  execFileSync(
    ffmpeg,
    [
      '-y',
      '-f',
      'lavfi',
      '-i',
      `testsrc=duration=${durationSec}:size=320x180:rate=15`,
      '-f',
      'lavfi',
      '-i',
      `sine=frequency=440:duration=${durationSec}`,
      '-f',
      'lavfi',
      '-i',
      `sine=frequency=880:duration=${durationSec}`,
      '-map',
      '0:v:0',
      '-map',
      '1:a:0',
      '-map',
      '2:a:0',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-metadata:s:a:0',
      'language=jpn',
      '-metadata:s:a:0',
      'title=Japanese',
      '-metadata:s:a:1',
      'language=eng',
      '-metadata:s:a:1',
      'title=English',
      '-shortest',
      outPath,
    ],
    { windowsHide: true, stdio: 'ignore' }
  );
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('v1.3.1: Netflix-Style User Profiles & Multi-Audio Track Selection', () => {
  it('migrates legacy single-user watch_history and playlists losslessly to default profile', () => {
    const dir = createTempDir('myvideos-legacy-');
    const dbPath = path.join(dir, 'my-videos.db');
    const now = Date.now();

    // Create a pre-1.3.1 database with legacy watch_history(video_id PK) and playlists without profile_id
    const legacy = new DatabaseSync(dbPath);
    legacy.exec(`
      CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE videos (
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
      CREATE TABLE watch_history (
        video_id INTEGER PRIMARY KEY REFERENCES videos(id) ON DELETE CASCADE,
        position_seconds REAL NOT NULL DEFAULT 0,
        duration_seconds REAL NOT NULL DEFAULT 0,
        progress_percent REAL NOT NULL DEFAULT 0,
        completed INTEGER NOT NULL DEFAULT 0,
        last_watched_at INTEGER NOT NULL,
        watch_count INTEGER NOT NULL DEFAULT 1
      );
      CREATE TABLE playlists (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE playlist_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        playlist_id INTEGER NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
        video_id INTEGER NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
        sort_order INTEGER NOT NULL,
        added_at INTEGER NOT NULL
      );
      CREATE TABLE video_metadata_links (
        video_id INTEGER PRIMARY KEY,
        parsed_title TEXT NOT NULL,
        detected_type TEXT NOT NULL,
        parsed_year INTEGER,
        parsed_season INTEGER,
        parsed_episode INTEGER,
        match_status TEXT NOT NULL DEFAULT 'unmatched',
        provider TEXT,
        entity_id INTEGER,
        episode_id INTEGER,
        confidence REAL NOT NULL DEFAULT 0,
        candidates_json TEXT NOT NULL DEFAULT '[]',
        last_error TEXT,
        last_refreshed_at INTEGER
      );
    `);
    legacy
      .prepare(
        `INSERT INTO videos (
          file_path, canonical_key, file_name, title, extension,
          parent_folder, relative_folder, file_size, modified_ms,
          duration_seconds, discovered_at, updated_at
        ) VALUES ('E:\\Media\\movie.mkv', 'e:\\media\\movie.mkv', 'movie.mkv', 'movie', '.mkv', 'Media', '', 1000, ?, 120, ?, ?)`
      )
      .run(now, now, now);
    legacy
      .prepare(
        `INSERT INTO watch_history (video_id, position_seconds, duration_seconds, progress_percent, completed, last_watched_at, watch_count)
         VALUES (1, 45, 120, 37.5, 0, ?, 1)`
      )
      .run(now);
    legacy
      .prepare(`INSERT INTO playlists (name, created_at, updated_at) VALUES ('Watch Later', ?, ?)`)
      .run(now, now);
    legacy
      .prepare(
        `INSERT INTO playlist_items (playlist_id, video_id, sort_order, added_at) VALUES (1, 1, 0, ?)`
      )
      .run(now);
    legacy.close();

    // Open with v1.3.1 migration
    const db = openAppDatabase(dbPath);
    try {
      const profileRepo = new ProfileRepo(db);
      const profiles = profileRepo.listProfiles();
      expect(profiles).toHaveLength(1);
      expect(profiles[0].name).toBe('Main');
      expect(profileRepo.getActiveProfile().id).toBe(profiles[0].id);

      const cw = new HistoryRepo(db).getContinueWatching(5);
      expect(cw).toHaveLength(1);
      expect(cw[0].positionSeconds).toBe(45);

      const playlists = new PlaylistRepo(db).listPlaylists();
      expect(playlists).toHaveLength(1);
      expect(playlists[0].name).toBe('Watch Later');
      expect(new PlaylistRepo(db).getPlaylistDetail(playlists[0].id)?.items).toHaveLength(1);
    } finally {
      db.close();
    }
  });

  it('isolates watch history, completed items, playlists, and settings per profile', () => {
    const dir = createTempDir('myvideos-profiles-');
    const dbPath = path.join(dir, 'app.db');
    const db = openAppDatabase(dbPath);
    try {
      const profileRepo = new ProfileRepo(db);
      const settingsRepo = new SettingsRepo(db);
      const videoRepo = new VideoRepo(db);
      const historyRepo = new HistoryRepo(db);
      const playlistRepo = new PlaylistRepo(db);

      expect(settingsRepo.getAllSettings().askProfileOnLaunch).toBe(true);
      settingsRepo.updateSettings({ askProfileOnLaunch: false });
      expect(settingsRepo.getAllSettings().askProfileOnLaunch).toBe(false);

      const now = Date.now();
      videoRepo.syncScanDiff(
        [
          {
            filePath: 'E:\\Media\\ep1.mkv',
            canonicalKey: 'e:\\media\\ep1.mkv',
            fileName: 'ep1.mkv',
            title: 'ep1',
            extension: '.mkv',
            parentFolder: 'Media',
            relativeFolder: '',
            fileSize: 5000,
            modifiedMs: now,
          },
        ],
        [],
        []
      );
      const vid = videoRepo.listVideos()[0];
      videoRepo.updateMetadata(vid.id, {
        durationSeconds: 1000,
        width: 1920,
        height: 1080,
        videoCodec: 'hevc',
        audioCodec: 'aac',
      });

      const mainProfile = profileRepo.getActiveProfile();
      const alice = profileRepo.createProfile({
        name: 'Alice',
        avatarStyle: 'sunglasses',
        avatarColor: '#2563eb',
        isKids: false,
        preferredAudioLang: 'en',
        autoLoadSubtitles: true,
      });
      const bob = profileRepo.createProfile({
        name: 'Bob',
        avatarStyle: 'whiskers',
        avatarColor: '#10b981',
        isKids: true,
        preferredAudioLang: 'ja',
        autoLoadSubtitles: false,
      });

      // Main cannot be deleted if it were last, but Alice/Bob exist now
      profileRepo.setActiveProfile(alice.id);
      historyRepo.saveProgress(vid.id, 300, 1000, 95);
      const alicePl = playlistRepo.createPlaylist('Alice Picks');
      playlistRepo.addVideos(alicePl.id, [vid.id]);

      profileRepo.setActiveProfile(bob.id);
      historyRepo.saveProgress(vid.id, 980, 1000, 95); // Completed for Bob!
      const bobPl = playlistRepo.createPlaylist('Bob Cartoons');
      // Cross-profile mutation attempts must be ignored
      playlistRepo.renamePlaylist(alicePl.id, 'Hacked');
      playlistRepo.deletePlaylist(alicePl.id);

      // Verify Bob sees completed + own playlist only
      expect(historyRepo.getContinueWatching(5)).toHaveLength(0);
      expect(historyRepo.getCompletedVideos()).toHaveLength(1);
      expect(playlistRepo.listPlaylists().map((p) => p.name)).toEqual(['Bob Cartoons']);
      expect(videoRepo.getById(vid.id)?.completed).toBe(true);
      expect(bobPl.name).toBe('Bob Cartoons');

      // Verify Alice still has 300s progress + untouched playlist
      profileRepo.setActiveProfile(alice.id);
      expect(historyRepo.getContinueWatching(5)[0].positionSeconds).toBe(300);
      expect(historyRepo.getCompletedVideos()).toHaveLength(0);
      expect(playlistRepo.listPlaylists().map((p) => p.name)).toEqual(['Alice Picks']);
      expect(videoRepo.getById(vid.id)?.positionSeconds).toBe(300);

      // Verify Main profile still has zero history and zero playlists
      profileRepo.setActiveProfile(mainProfile.id);
      expect(historyRepo.getContinueWatching(5)).toHaveLength(0);
      expect(historyRepo.getCompletedVideos()).toHaveLength(0);
      expect(playlistRepo.listPlaylists()).toHaveLength(0);

      // Deleting active profile promotes another remaining profile cleanly
      profileRepo.setActiveProfile(bob.id);
      const nextActive = profileRepo.deleteProfile(bob.id);
      expect(nextActive.id).not.toBe(bob.id);
      expect(profileRepo.listProfiles()).toHaveLength(2);

      // Deleting down to 1 works, then deleting the final profile throws
      profileRepo.deleteProfile(alice.id);
      expect(profileRepo.listProfiles()).toHaveLength(1);
      expect(() => profileRepo.deleteProfile(mainProfile.id)).toThrow(/At least one profile/);
    } finally {
      db.close();
    }
  });

  it('picks preferred audio language accurately and switches dual-audio tracks in PlaybackController + PiP', async () => {
    expect(
      pickPreferredAudioTrack(
        [
          { id: 1, label: 'Track 1 - [Japanese]' },
          { id: 2, label: 'Track 2 - [English Commentary]' },
          { id: 3, label: 'Track 3 - [English]' },
        ],
        'en'
      )?.id
    ).toBe(3);

    expect(
      pickPreferredAudioTrack(
        [
          { id: 1, label: 'Track 1 - [Japanese]' },
          { id: 2, label: 'Track 2 - [English]' },
        ],
        'default'
      )
    ).toBeNull();

    const dir = createTempDir('myvideos-dualaudio-');
    const mkvPath = path.join(dir, 'dual_audio.mkv');
    createDualAudioMkv(mkvPath, 8);

    const db = openAppDatabase(path.join(dir, 'app.db'));
    try {
      const settingsRepo = new SettingsRepo(db);
      settingsRepo.updateSettings({ libraryRoot: dir });
      const profileRepo = new ProfileRepo(db);
      const enProfile = profileRepo.createProfile({
        name: 'English Dub Fan',
        avatarStyle: 'bolt',
        avatarColor: '#d97706',
        preferredAudioLang: 'en',
        autoLoadSubtitles: true,
      });
      profileRepo.setActiveProfile(enProfile.id);

      const videoRepo = new VideoRepo(db);
      videoRepo.syncScanDiff(
        [
          {
            filePath: mkvPath,
            canonicalKey: mkvPath.toLowerCase(),
            fileName: 'dual_audio.mkv',
            title: 'dual_audio',
            extension: '.mkv',
            parentFolder: path.basename(dir),
            relativeFolder: '',
            fileSize: fs.statSync(mkvPath).size,
            modifiedMs: Date.now(),
          },
        ],
        [],
        []
      );
      const vid = videoRepo.listVideos()[0];

      const fakeWin = {
        isDestroyed: () => true,
        isFullScreen: () => false,
        on: () => {},
        off: () => {},
      } as unknown as Electron.BrowserWindow;

      const controller = new PlaybackController(
        fakeWin,
        videoRepo,
        new HistoryRepo(db),
        settingsRepo,
        { profileRepo, headless: true }
      );
      try {
        await controller.playVideo({ videoId: vid.id });
        let st = controller.getState();
        for (let attempt = 0; attempt < 25; attempt++) {
          await sleep(200);
          st = controller.refreshTracks();
          if (st.audioTracks.length >= 2) break;
        }
        expect(st.audioTracks.length, JSON.stringify({ error: st.error, audioTracks: st.audioTracks })).toBeGreaterThanOrEqual(2);
        const engTrack = st.audioTracks.find((t) => /eng/i.test(`${t.language ?? ''} ${t.label}`));
        const jpnTrack = st.audioTracks.find((t) => /jpn|jap/i.test(`${t.language ?? ''} ${t.label}`));
        expect(engTrack).toBeTruthy();
        expect(jpnTrack).toBeTruthy();
        // Profile preferredAudioLang='en' auto-selected English!
        expect(st.activeAudioTrackId).toBe(engTrack!.id);

        // Manual switch to Japanese persists in state and survives entering PiP
        const switched = controller.setAudioTrack(jpnTrack!.id);
        expect(switched.activeAudioTrackId).toBe(jpnTrack!.id);

        const pipState = controller.enterPip();
        expect(pipState.isPip).toBe(true);
        expect(pipState.audioTracks.length).toBeGreaterThanOrEqual(2);
        expect(pipState.activeAudioTrackId).toBe(jpnTrack!.id);

        controller.closePlayer();
      } finally {
        controller.dispose();
      }
    } finally {
      db.close();
    }
  }, 25000);
});
