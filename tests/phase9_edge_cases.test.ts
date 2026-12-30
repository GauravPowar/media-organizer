import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openAppDatabase } from '../src/main/db/database';
import { HistoryRepo } from '../src/main/db/historyRepo';
import { SettingsRepo } from '../src/main/db/settingsRepo';
import { MediaManager } from '../src/main/media/mediaManager';
import { findSidecarSubtitles, scanLibraryDirectory } from '../src/main/media/scanner';

const tempDirs: string[] = [];

function createTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('Phase 9: Resilience, Security & Edge Cases', () => {
  it('handles corrupt/zero-byte video files gracefully without crashing background processing', async () => {
    const dir = createTempDir('myvideos-corrupt-');
    const libDir = path.join(dir, 'lib');
    const thumbsDir = path.join(dir, 'thumbs');
    fs.mkdirSync(libDir, { recursive: true });
    const badFile = path.join(libDir, 'broken.mkv');
    fs.writeFileSync(badFile, 'not a real matroska stream');

    const db = openAppDatabase(path.join(dir, 'app.db'));
    try {
      new SettingsRepo(db).updateSettings({ libraryRoot: libDir });
      const manager = new MediaManager(db, { thumbnailsDir: thumbsDir });
      const res = await manager.scanLibrary({ waitForBackground: true });
      expect(res.phase).toBe('complete');

      const videos = manager.getVideos();
      expect(videos).toHaveLength(1);
      expect(videos[0].metadataStatus).toBe('failed');
      expect(videos[0].thumbnailStatus).toBe('failed');
    } finally {
      db.close();
    }
  }, 15000);

  it('preserves existing SQLite catalog and history if library folder is temporarily unavailable', async () => {
    const dir = createTempDir('myvideos-missing-');
    const libDir = path.join(dir, 'removable_drive');
    fs.mkdirSync(libDir, { recursive: true });
    fs.writeFileSync(path.join(libDir, 'episode.mp4'), 'dummy');

    const db = openAppDatabase(path.join(dir, 'app.db'));
    try {
      new SettingsRepo(db).updateSettings({ libraryRoot: libDir });
      const manager = new MediaManager(db);
      await manager.scanLibrary({ waitForBackground: true });
      const vid = manager.getVideos()[0];
      new HistoryRepo(db).saveProgress(vid.id, 42, 120, 95);

      // Simulate drive disconnected
      fs.rmSync(libDir, { recursive: true, force: true });
      const errScan = await manager.scanLibrary({ waitForBackground: true });
      expect(errScan.phase).toBe('error');

      // Existing indexed video and watch progress are preserved
      expect(manager.getVideos()).toHaveLength(1);
      expect(new HistoryRepo(db).getContinueWatching(5)).toHaveLength(1);
    } finally {
      db.close();
    }
  });

  it('blocks directory junction symlink escapes outside configured library root', async () => {
    const dir = createTempDir('myvideos-junction-');
    const libDir = path.join(dir, 'lib');
    const outsideDir = path.join(dir, 'outside');
    fs.mkdirSync(libDir, { recursive: true });
    fs.mkdirSync(outsideDir, { recursive: true });
    fs.writeFileSync(path.join(libDir, 'inside.mp4'), 'ok');
    fs.writeFileSync(path.join(outsideDir, 'secret.mkv'), 'outside');

    const linkPath = path.join(libDir, 'escape_link');
    fs.symlinkSync(outsideDir, linkPath, 'junction');

    const scan = await scanLibraryDirectory(libDir);
    expect(scan.videos.map((v) => v.fileName)).toEqual(['inside.mp4']);
  });

  it('matches external SRT/VTT subtitles strictly to matching video stems in the same folder', async () => {
    const dir = createTempDir('myvideos-subs-');
    const vidA = path.join(dir, 'Episode_01.mkv');
    const vidB = path.join(dir, 'Episode_02.mkv');
    fs.writeFileSync(vidA, 'a');
    fs.writeFileSync(vidB, 'b');
    fs.writeFileSync(path.join(dir, 'Episode_01.srt'), '1\n00:00:00,000 --> 00:00:01,000\nA\n');
    fs.writeFileSync(path.join(dir, 'Episode_01.en.vtt'), 'WEBVTT\n');
    fs.writeFileSync(path.join(dir, 'Episode_02.srt'), '1\n00:00:00,000 --> 00:00:01,000\nB\n');

    const subsA = await findSidecarSubtitles(vidA, dir);
    expect(subsA.map((s) => path.basename(s.filePath!)).sort()).toEqual([
      'Episode_01.en.vtt',
      'Episode_01.srt',
    ]);
  });
});
