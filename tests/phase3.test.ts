import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openAppDatabase } from '../src/main/db/database';
import { HistoryRepo } from '../src/main/db/historyRepo';
import { PlaylistRepo } from '../src/main/db/playlistRepo';
import { SettingsRepo } from '../src/main/db/settingsRepo';
import { VideoRepo } from '../src/main/db/videoRepo';
import { resolveFfmpegPath, resolveFfprobePath } from '../src/main/media/binaries';
import { probeVideoMetadata } from '../src/main/media/ffprobe';
import { MediaManager } from '../src/main/media/mediaManager';

const tempDirs: string[] = [];

function createTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function generateTestVideo(outputPath: string, durationSec = 1, size = '320x180'): void {
  const ffmpeg = resolveFfmpegPath();
  execFileSync(
    ffmpeg,
    [
      '-y',
      '-f',
      'lavfi',
      '-i',
      `color=c=red:s=${size}:d=${durationSec}:r=15`,
      '-f',
      'lavfi',
      '-i',
      `sine=frequency=440:duration=${durationSec}`,
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-shortest',
      outputPath,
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

describe('Phase 3: SQLite Persistence & FFprobe Metadata', () => {
  it('resolves bundled ffmpeg and ffprobe executables', () => {
    expect(fs.existsSync(resolveFfmpegPath())).toBe(true);
    expect(fs.existsSync(resolveFfprobePath())).toBe(true);
  });

  it('persists settings, videos, metadata, watch history, and playlists across DB reopen', async () => {
    const dir = createTempDir('myvideos-db-');
    const libDir = path.join(dir, 'library');
    fs.mkdirSync(libDir, { recursive: true });

    const sampleVideo = path.join(libDir, 'clip_one.mp4');
    generateTestVideo(sampleVideo, 1, '640x360');

    const dbPath = path.join(dir, 'db', 'my-videos.db');
    const db1 = openAppDatabase(dbPath);
    let plId = 0;

    try {
      const settingsRepo1 = new SettingsRepo(db1);
      const defaults1 = settingsRepo1.getAllSettings();
      expect(defaults1.showFileInfoTags).toBe(false);
      expect(defaults1.autoLoadSubtitles).toBe(true);
      expect(defaults1.accentColor).toBe('red');
      expect(defaults1.cardDensity).toBe('comfortable');

      settingsRepo1.updateSettings({
        libraryRoot: libDir,
        defaultVolume: 72,
        showFileInfoTags: true,
        showDurationBadges: false,
        showCardActionBar: false,
        showMediaTypeBadges: false,
        showRatingsAndYear: false,
        accentColor: 'blue',
        cardDensity: 'compact',
        autoLoadSubtitles: false,
      });

      const manager1 = new MediaManager(db1);
      const scanRes = await manager1.scanLibrary({ waitForBackground: true });
      expect(scanRes.discoveredCount).toBe(1);

      const videos1 = manager1.getVideos();
      expect(videos1).toHaveLength(1);
      expect(videos1[0].metadataStatus).toBe('ready');
      expect(videos1[0].width).toBe(640);
      expect(videos1[0].height).toBe(360);
      expect(videos1[0].durationSeconds).toBeGreaterThan(0.5);
      expect(videos1[0].videoCodec).toBe('h264');

      const historyRepo1 = new HistoryRepo(db1);
      historyRepo1.saveProgress(videos1[0].id, 0.7, videos1[0].durationSeconds, 95);

      const playlistRepo1 = new PlaylistRepo(db1);
      const pl = playlistRepo1.createPlaylist('Favorites');
      plId = pl.id;
      playlistRepo1.addVideos(pl.id, [videos1[0].id]);
    } finally {
      db1.close();
    }

    // Reopen fresh SQLite connection to verify persistence
    const db2 = openAppDatabase(dbPath);
    try {
      const settings2 = new SettingsRepo(db2).getAllSettings();
      expect(settings2.libraryRoot).toBe(libDir);
      expect(settings2.defaultVolume).toBe(72);
      expect(settings2.showFileInfoTags).toBe(true);
      expect(settings2.showDurationBadges).toBe(false);
      expect(settings2.showCardActionBar).toBe(false);
      expect(settings2.showMediaTypeBadges).toBe(false);
      expect(settings2.showRatingsAndYear).toBe(false);
      expect(settings2.accentColor).toBe('blue');
      expect(settings2.cardDensity).toBe('compact');
      expect(settings2.autoLoadSubtitles).toBe(false);

      const videos2 = new VideoRepo(db2).listVideos();
      expect(videos2).toHaveLength(1);
      expect(videos2[0].width).toBe(640);
      expect(videos2[0].positionSeconds).toBeCloseTo(0.7, 1);

      const cw = new HistoryRepo(db2).getContinueWatching(0.5);
      expect(cw).toHaveLength(1);

      const plDetail = new PlaylistRepo(db2).getPlaylistDetail(plId);
      expect(plDetail?.items).toHaveLength(1);
    } finally {
      db2.close();
    }
  }, 20000);

  it('probes real E:\\Media sample file via ffprobe without modifying it', async () => {
    const sample = 'E:\\Media\\Obsession - [2025].mkv';
    if (!fs.existsSync(sample)) {
      return;
    }
    const meta = await probeVideoMetadata(sample, 'E:\\Media');
    expect(meta.durationSeconds).toBeGreaterThan(60);
    expect(meta.width).toBeGreaterThan(0);
    expect(meta.height).toBeGreaterThan(0);
    expect(meta.videoCodec).toBeTruthy();
  });
});
