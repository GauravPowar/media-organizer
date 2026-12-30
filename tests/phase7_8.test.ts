import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openAppDatabase } from '../src/main/db/database';
import { HistoryRepo } from '../src/main/db/historyRepo';
import { PlaylistRepo } from '../src/main/db/playlistRepo';
import { VideoRepo } from '../src/main/db/videoRepo';
import type { DiscoveredVideoFile } from '../src/main/media/scanner';

const tempDirs: string[] = [];

function createTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeDiscovered(root: string, relFolder: string, fileName: string): DiscoveredVideoFile {
  const fullPath = relFolder ? path.join(root, relFolder, fileName) : path.join(root, fileName);
  const ext = path.extname(fileName).toLowerCase();
  return {
    filePath: fullPath,
    canonicalKey: fullPath.toLowerCase(),
    fileName,
    title: fileName.slice(0, fileName.length - ext.length),
    extension: ext,
    parentFolder: relFolder ? path.basename(relFolder) : path.basename(root),
    relativeFolder: relFolder,
    fileSize: 1024 * 1024,
    modifiedMs: Date.now(),
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('Phase 7 & 8: Continue Watching, Watch History, Playlists, and Search', () => {
  it('tracks Continue Watching positions, removes completed videos, and supports restart/remove', () => {
    const dir = createTempDir('myvideos-history-');
    const db = openAppDatabase(path.join(dir, 'test.db'));
    try {
      const videoRepo = new VideoRepo(db);
      const historyRepo = new HistoryRepo(db);
      videoRepo.syncScanDiff(
        [
          makeDiscovered(dir, 'Movies', 'Movie_Alpha.mkv'),
          makeDiscovered(dir, 'Movies', 'Movie_Beta.mp4'),
        ],
        [],
        []
      );

      const videos = videoRepo.listVideos();
      const alpha = videos.find((v) => v.fileName === 'Movie_Alpha.mkv')!;
      const beta = videos.find((v) => v.fileName === 'Movie_Beta.mp4')!;
      videoRepo.updateMetadata(alpha.id, {
        durationSeconds: 1000,
        width: 1920,
        height: 1080,
        videoCodec: 'hevc',
        audioCodec: 'aac',
      });
      videoRepo.updateMetadata(beta.id, {
        durationSeconds: 1000,
        width: 1920,
        height: 1080,
        videoCodec: 'h264',
        audioCodec: 'aac',
      });

      // Under 5s threshold does not show in Continue Watching
      historyRepo.saveProgress(alpha.id, 3, 1000, 95);
      expect(historyRepo.getContinueWatching(5)).toHaveLength(0);

      // 350s shows in Continue Watching with 35% progress
      historyRepo.saveProgress(alpha.id, 350, 1000, 95);
      const cw1 = historyRepo.getContinueWatching(5);
      expect(cw1).toHaveLength(1);
      expect(cw1[0].id).toBe(alpha.id);
      expect(cw1[0].progressPercent).toBe(35);

      // Reaching >= 95% marks completed and removes from Continue Watching
      historyRepo.saveProgress(alpha.id, 960, 1000, 95);
      expect(historyRepo.getContinueWatching(5)).toHaveLength(0);
      expect(historyRepo.getCompletedVideos().map((v) => v.id)).toEqual([alpha.id]);

      // Restarting moves back to active state at 0s
      historyRepo.markRestarted(alpha.id);
      expect(historyRepo.getCompletedVideos()).toHaveLength(0);

      // Removing beta from Continue Watching deletes entry cleanly
      historyRepo.saveProgress(beta.id, 200, 1000, 95);
      expect(historyRepo.getContinueWatching(5)).toHaveLength(1);
      historyRepo.removeFromContinueWatching(beta.id);
      expect(historyRepo.getContinueWatching(5)).toHaveLength(0);
    } finally {
      db.close();
    }
  });

  it('supports full Playlist CRUD, reordering, and safe escaped SQLite search', () => {
    const dir = createTempDir('myvideos-playlist-');
    const db = openAppDatabase(path.join(dir, 'test.db'));
    try {
      const videoRepo = new VideoRepo(db);
      const playlistRepo = new PlaylistRepo(db);
      videoRepo.syncScanDiff(
        [
          makeDiscovered(dir, 'Anime', 'Blue_Lock_01.mkv'),
          makeDiscovered(dir, 'Anime', 'Blue_Lock_02.mkv'),
          makeDiscovered(dir, 'Movies', '100%_Pure_Action.mp4'),
        ],
        [],
        []
      );

      const all = videoRepo.listVideos();
      expect(all).toHaveLength(3);

      // Search handles special SQLite LIKE characters safely
      expect(videoRepo.listVideos('100%').map((v) => v.fileName)).toEqual([
        '100%_Pure_Action.mp4',
      ]);
      expect(videoRepo.listVideos('Blue_Lock').length).toBe(2);

      // Create & rename playlist
      const created = playlistRepo.createPlaylist('Weekend Watch');
      playlistRepo.renamePlaylist(created.id, 'Anime Marathon');
      expect(playlistRepo.listPlaylists()[0].name).toBe('Anime Marathon');

      // Add & prevent duplicate entry in same playlist
      playlistRepo.addVideos(created.id, [all[0].id, all[1].id, all[2].id]);
      playlistRepo.addVideos(created.id, [all[0].id]);
      let detail = playlistRepo.getPlaylistDetail(created.id)!;
      expect(detail.items).toHaveLength(3);

      // Reorder items (reverse)
      const reversedIds = detail.items.map((i) => i.itemId).reverse();
      playlistRepo.reorderItems(created.id, reversedIds);
      detail = playlistRepo.getPlaylistDetail(created.id)!;
      expect(detail.items.map((i) => i.itemId)).toEqual(reversedIds);

      // Remove middle item
      playlistRepo.removeItem(created.id, reversedIds[1]);
      detail = playlistRepo.getPlaylistDetail(created.id)!;
      expect(detail.items.map((i) => i.itemId)).toEqual([reversedIds[0], reversedIds[2]]);

      // Delete playlist
      playlistRepo.deletePlaylist(created.id);
      expect(playlistRepo.listPlaylists()).toHaveLength(0);
    } finally {
      db.close();
    }
  });
});
