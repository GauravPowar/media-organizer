import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_LIBRARY_ROOT, SUPPORTED_VIDEO_EXTENSIONS } from '../src/shared/constants';
import { openAppDatabase } from '../src/main/db/database';
import { PathGuard } from '../src/main/security/pathGuard';
import {
  diffDiscoveredVideos,
  findSidecarSubtitles,
  scanLibraryDirectory,
} from '../src/main/media/scanner';
import { buildFolderBrowseResult } from '../src/main/media/folderBrowser';
import { MediaManager } from '../src/main/media/mediaManager';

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

describe('Phase 2: PathGuard Security & Video Discovery', () => {
  it('enforces strict root boundary containment and rejects sibling/traversal paths', () => {
    const root = createTempDir('myvideos-guard-');
    const nested = path.join(root, 'Anime', 'Season 1', 'ep1.mkv');
    const traversal = path.join(root, '..', 'outside.mkv');
    const sibling = `${root}2`;

    expect(PathGuard.isInsideRoot(root, root)).toBe(true);
    expect(PathGuard.isInsideRoot(nested, root)).toBe(true);
    expect(PathGuard.isInsideRoot(traversal, root)).toBe(false);
    expect(PathGuard.isInsideRoot(path.join(sibling, 'video.mp4'), root)).toBe(false);
    expect(() => PathGuard.assertInsideRoot(traversal, root, 'video')).toThrow(/Access denied/);
  });

  it('discovers all 11 video extensions recursively without duplicates and finds sidecar subtitles', async () => {
    const root = createTempDir('myvideos-scan-');
    const subDir = path.join(root, 'Movies', 'SciFi');
    fs.mkdirSync(subDir, { recursive: true });

    for (const ext of SUPPORTED_VIDEO_EXTENSIONS) {
      const upperOrLower = ext === '.mkv' ? '.MKV' : ext;
      fs.writeFileSync(path.join(subDir, `sample_${ext.slice(1)}${upperOrLower}`), 'dummy');
    }

    fs.writeFileSync(path.join(root, 'root_clip.mp4'), 'video');
    fs.writeFileSync(path.join(root, 'root_clip.srt'), '1\n00:00:00,000 --> 00:00:01,000\nHi\n');
    fs.writeFileSync(path.join(root, 'root_clip.en.vtt'), 'WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nHi\n');
    fs.writeFileSync(path.join(root, 'ignore_me.txt'), 'not a video');
    fs.writeFileSync(path.join(subDir, 'poster.jpg'), 'image');

    const res = await scanLibraryDirectory(root);
    expect(res.videos).toHaveLength(SUPPORTED_VIDEO_EXTENSIONS.length + 1);

    const keys = new Set(res.videos.map((v) => v.canonicalKey));
    expect(keys.size).toBe(res.videos.length);

    const rootClip = res.videos.find((v) => v.fileName === 'root_clip.mp4');
    expect(rootClip).toBeDefined();
    expect(rootClip!.relativeFolder).toBe('');

    const subs = await findSidecarSubtitles(rootClip!.filePath, root);
    expect(subs).toHaveLength(2);
    expect(subs.map((s) => path.basename(s.filePath!)).sort()).toEqual([
      'root_clip.en.vtt',
      'root_clip.srt',
    ]);
  });

  it('detects added, updated, unchanged, and removed files across rescans', async () => {
    const root = createTempDir('myvideos-diff-');
    const aPath = path.join(root, 'a.mp4');
    const bPath = path.join(root, 'b.mkv');
    fs.writeFileSync(aPath, '1234');
    fs.writeFileSync(bPath, '5678');

    const db = openAppDatabase(':memory:');
    try {
      const manager = new MediaManager(db);
      manager.setLibraryRoot(root);
      const first = await manager.scanLibrary({ waitForBackground: true });
      expect(first.discoveredCount).toBe(2);
      expect(first.addedCount).toBe(2);

      fs.unlinkSync(bPath);
      fs.writeFileSync(aPath, '123456789');
      fs.writeFileSync(path.join(root, 'c.avi'), 'new');

      const second = await manager.scanLibrary({ waitForBackground: true });
      expect(second.discoveredCount).toBe(2);
      expect(second.addedCount).toBe(1);
      expect(second.removedCount).toBe(1);

      const remaining = manager.getVideos();
      expect(remaining.map((v) => v.fileName)).toEqual(['a.mp4', 'c.avi']);

      const diff = diffDiscoveredVideos(
        [],
        new Map([[aPath.toLowerCase(), { filePath: aPath, fileSize: 9, modifiedMs: 1 }]])
      );
      expect(diff.removedPaths).toEqual([aPath]);
    } finally {
      db.close();
    }
  });

  it('builds folder hierarchy and breadcrumbs accurately', async () => {
    const root = createTempDir('myvideos-folders-');
    fs.mkdirSync(path.join(root, 'Anime', 'Blue Lock'), { recursive: true });
    fs.writeFileSync(path.join(root, 'movie.mkv'), '1');
    fs.writeFileSync(path.join(root, 'Anime', 'Blue Lock', 'ep1.mkv'), '2');
    fs.writeFileSync(path.join(root, 'Anime', 'Blue Lock', 'ep2.mkv'), '3');

    const db = openAppDatabase(':memory:');
    try {
      const manager = new MediaManager(db);
      manager.setLibraryRoot(root);
      await manager.scanLibrary({ waitForBackground: true });

      const top = buildFolderBrowseResult(root, '', manager.getVideos());
      expect(top.videos).toHaveLength(1);
      expect(top.subfolders).toEqual([
        { name: 'Anime', relativePath: 'Anime', videoCount: 2 },
      ]);

      const anime = buildFolderBrowseResult(root, 'Anime', manager.getVideos());
      expect(anime.breadcrumbs.map((b) => b.name)).toEqual([path.basename(root), 'Anime']);
      expect(anime.subfolders).toEqual([
        { name: 'Blue Lock', relativePath: 'Anime\\Blue Lock', videoCount: 2 },
      ]);
    } finally {
      db.close();
    }
  });

  it('scans E:\\Media cleanly without duplicates when present', async () => {
    if (!fs.existsSync(DEFAULT_LIBRARY_ROOT)) {
      return;
    }
    const result = await scanLibraryDirectory(DEFAULT_LIBRARY_ROOT);
    expect(result.videos.length).toBeGreaterThan(0);

    const uniqueKeys = new Set(result.videos.map((v) => v.canonicalKey));
    expect(uniqueKeys.size).toBe(result.videos.length);

    for (const v of result.videos) {
      expect(PathGuard.isInsideRoot(v.filePath, DEFAULT_LIBRARY_ROOT)).toBe(true);
    }
  });
});
