import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openAppDatabase } from '../src/main/db/database';
import { SettingsRepo } from '../src/main/db/settingsRepo';
import { resolveFfmpegPath } from '../src/main/media/binaries';
import { MediaManager } from '../src/main/media/mediaManager';
import {
  computeThumbnailSeekSeconds,
  generateVideoThumbnail,
} from '../src/main/media/thumbnailer';
import { PathGuard } from '../src/main/security/pathGuard';

const tempDirs: string[] = [];

function createTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function generateTestVideo(outputPath: string, durationSec = 2): void {
  const ffmpeg = resolveFfmpegPath();
  execFileSync(
    ffmpeg,
    [
      '-y',
      '-f',
      'lavfi',
      '-i',
      `testsrc=duration=${durationSec}:size=640x360:rate=15`,
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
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

describe('Phase 4: Background FFmpeg Thumbnail Generation', () => {
  it('computes smart seek timestamps for short and long videos', () => {
    expect(computeThumbnailSeekSeconds(0)).toBe(0);
    expect(computeThumbnailSeekSeconds(1.2)).toBe(0);
    expect(computeThumbnailSeekSeconds(10)).toBe(3.5);
    expect(computeThumbnailSeekSeconds(40)).toBe(8);
    expect(computeThumbnailSeekSeconds(600)).toBe(90);
    expect(computeThumbnailSeekSeconds(7200)).toBe(180);
  });

  it('stores generated JPEG thumbnails strictly in app thumbnailsDir, never inside library folder', async () => {
    const dir = createTempDir('myvideos-thumb-');
    const libDir = path.join(dir, 'library');
    const thumbsDir = path.join(dir, 'appData', 'thumbnails');
    fs.mkdirSync(libDir, { recursive: true });

    const videoPath = path.join(libDir, 'sample.mp4');
    generateTestVideo(videoPath, 2);

    const db = openAppDatabase(path.join(dir, 'appData', 'test.db'));
    try {
      new SettingsRepo(db).updateSettings({ libraryRoot: libDir });
      const manager = new MediaManager(db, { thumbnailsDir: thumbsDir });
      await manager.scanLibrary({ waitForBackground: true });

      const videos = manager.getVideos();
      expect(videos).toHaveLength(1);
      expect(videos[0].thumbnailStatus).toBe('ready');
      expect(videos[0].thumbnailPath).toBeTruthy();
      expect(videos[0].thumbnailUrl).toMatch(/^media-thumb:\/\/thumb\/[a-f0-9]+\.jpg$/);

      const thumbPath = videos[0].thumbnailPath!;
      expect(fs.existsSync(thumbPath)).toBe(true);
      expect(fs.statSync(thumbPath).size).toBeGreaterThan(500);
      expect(PathGuard.isInsideRoot(thumbPath, thumbsDir)).toBe(true);
      expect(PathGuard.isInsideRoot(thumbPath, libDir)).toBe(false);

      // Verify library folder contains ONLY the original video file
      expect(fs.readdirSync(libDir)).toEqual(['sample.mp4']);
    } finally {
      db.close();
    }
  }, 20000);

  it('rejects thumbnail generation for paths outside configured library root', async () => {
    const dir = createTempDir('myvideos-thumb-sec-');
    const libDir = path.join(dir, 'library');
    const outsideDir = path.join(dir, 'outside');
    const thumbsDir = path.join(dir, 'thumbs');
    fs.mkdirSync(libDir, { recursive: true });
    fs.mkdirSync(outsideDir, { recursive: true });
    const outsideVideo = path.join(outsideDir, 'evil.mp4');
    generateTestVideo(outsideVideo, 1);

    await expect(
      generateVideoThumbnail({
        filePath: outsideVideo,
        libraryRoot: libDir,
        thumbnailsDir: thumbsDir,
        durationSeconds: 1,
      })
    ).rejects.toThrow(/Access denied/);
  }, 20000);
});
