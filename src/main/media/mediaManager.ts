import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type {
  AppSettings,
  FolderBrowseResult,
  ScanProgress,
  SettingsUpdateInput,
  VideoRecord,
} from '../../shared/types';
import { MetadataRepo } from '../db/metadataRepo';
import { SettingsRepo } from '../db/settingsRepo';
import { VideoRepo } from '../db/videoRepo';
import { analyzeLibraryHierarchy } from '../metadata/hierarchyAnalyzer';
import { buildFolderBrowseResult } from './folderBrowser';
import { probeVideoMetadata } from './ffprobe';
import { diffDiscoveredVideos, scanLibraryDirectory } from './scanner';
import { generateVideoThumbnail } from './thumbnailer';

export class MediaManager {
  private readonly settingsRepo: SettingsRepo;
  private readonly videoRepo: VideoRepo;
  private readonly metadataRepo: MetadataRepo;
  private scanInFlight: Promise<ScanProgress> | null = null;
  private backgroundWorkerInFlight: Promise<void> | null = null;
  private scanProgress: ScanProgress = {
    phase: 'idle',
    discoveredCount: 0,
    addedCount: 0,
    removedCount: 0,
    probedCount: 0,
    probeTotal: 0,
    thumbnailCount: 0,
    thumbnailTotal: 0,
    currentFile: null,
    message: null,
  };
  private onProgressListener?: (progress: ScanProgress) => void;
  private onLibraryChangedListener?: () => void;
  private thumbnailsDir?: string;

  constructor(
    db: DatabaseSync,
    options: {
      thumbnailsDir?: string;
      onProgress?: (progress: ScanProgress) => void;
      onLibraryChanged?: () => void;
    } = {}
  ) {
    this.settingsRepo = new SettingsRepo(db);
    this.videoRepo = new VideoRepo(db);
    this.metadataRepo = new MetadataRepo(db);
    this.thumbnailsDir = options.thumbnailsDir;
    this.onProgressListener = options.onProgress;
    this.onLibraryChangedListener = options.onLibraryChanged;
  }

  getSettings(): AppSettings {
    return this.settingsRepo.getAllSettings();
  }

  updateSettings(patch: SettingsUpdateInput): AppSettings {
    return this.settingsRepo.updateSettings(patch);
  }

  getLibraryRoot(): string {
    return this.settingsRepo.getAllSettings().libraryRoot;
  }

  setLibraryRoot(newRoot: string): AppSettings {
    const prev = this.getLibraryRoot();
    const updated = this.settingsRepo.updateSettings({ libraryRoot: newRoot });
    if (prev.toLowerCase() !== newRoot.toLowerCase()) {
      this.videoRepo.clearAllVideos();
      this.onLibraryChangedListener?.();
    }
    return updated;
  }

  getScanProgress(): ScanProgress {
    return { ...this.scanProgress };
  }

  syncVirtualLibraryStructure(): void {
    const videos = this.videoRepo.listVideos();
    const analyses = analyzeLibraryHierarchy(videos);
    this.metadataRepo.syncVirtualStructure(analyses);
  }

  private emitProgress(patch: Partial<ScanProgress>): void {
    this.scanProgress = { ...this.scanProgress, ...patch };
    this.onProgressListener?.({ ...this.scanProgress });
  }

  async scanLibrary(options?: { waitForBackground?: boolean }): Promise<ScanProgress> {
    if (this.scanInFlight) {
      const progress = await this.scanInFlight;
      if (options?.waitForBackground && this.backgroundWorkerInFlight) {
        await this.backgroundWorkerInFlight;
        return this.getScanProgress();
      }
      return progress;
    }

    this.scanInFlight = (async () => {
      const root = this.getLibraryRoot();
      try {
        if (!fs.existsSync(root)) {
          throw new Error(`Configured library folder not found: ${root}`);
        }

        this.emitProgress({
          phase: 'scanning',
          discoveredCount: 0,
          addedCount: 0,
          removedCount: 0,
          probedCount: 0,
          probeTotal: 0,
          thumbnailCount: 0,
          thumbnailTotal: 0,
          currentFile: null,
          message: `Scanning ${root}...`,
        });

        const result = await scanLibraryDirectory(root, (count, currentFile) => {
          if (count === 1 || count % 15 === 0) {
            this.emitProgress({
              discoveredCount: count,
              currentFile,
            });
          }
        });

        const existingMap = this.videoRepo.getExistingSnapshot();
        const diff = diffDiscoveredVideos(result.videos, existingMap);
        this.videoRepo.syncScanDiff(diff.added, diff.updated, diff.removedPaths);
        this.syncVirtualLibraryStructure();
        this.onLibraryChangedListener?.();

        const pendingMeta = this.videoRepo.getPendingMetadataVideos();
        const pendingThumbs = this.thumbnailsDir
          ? this.videoRepo.getPendingThumbnailVideos()
          : [];

        this.emitProgress({
          phase:
            pendingMeta.length > 0
              ? 'probing'
              : pendingThumbs.length > 0
                ? 'thumbnails'
                : 'complete',
          discoveredCount: result.videos.length,
          addedCount: diff.added.length,
          removedCount: diff.removedPaths.length,
          probedCount: 0,
          probeTotal: pendingMeta.length,
          thumbnailCount: 0,
          thumbnailTotal: pendingThumbs.length,
          currentFile: null,
          message:
            pendingMeta.length > 0
              ? `Found ${result.videos.length} videos. Inspecting metadata...`
              : pendingThumbs.length > 0
                ? `Found ${result.videos.length} videos. Generating thumbnails...`
                : `Library ready • ${result.videos.length} videos indexed`,
        });

        this.startBackgroundProcessing();
        return this.getScanProgress();
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Library scan failed';
        this.emitProgress({
          phase: 'error',
          currentFile: null,
          message,
        });
        return this.getScanProgress();
      } finally {
        this.scanInFlight = null;
      }
    })();

    const progress = await this.scanInFlight;
    if (options?.waitForBackground && this.backgroundWorkerInFlight) {
      await this.backgroundWorkerInFlight;
      return this.getScanProgress();
    }
    return progress;
  }

  startBackgroundProcessing(): void {
    if (this.backgroundWorkerInFlight) {
      return;
    }

    this.backgroundWorkerInFlight = (async () => {
      try {
        await this.processPendingMetadata();
        if (this.thumbnailsDir) {
          await this.processPendingThumbnails(this.thumbnailsDir);
          await this.cleanupOrphanThumbnails(this.thumbnailsDir);
        }
        const total = this.videoRepo.listVideos().length;
        if (this.scanProgress.phase !== 'error') {
          this.emitProgress({
            phase: 'complete',
            currentFile: null,
            message: `Library ready • ${total} videos indexed`,
          });
        }
      } finally {
        this.backgroundWorkerInFlight = null;
      }
    })();
  }

  async waitForBackgroundProcessing(): Promise<void> {
    if (this.backgroundWorkerInFlight) {
      await this.backgroundWorkerInFlight;
    }
  }

  async regenerateAllThumbnails(): Promise<void> {
    this.videoRepo.resetAllThumbnails();
    this.onLibraryChangedListener?.();
    this.startBackgroundProcessing();
    await this.waitForBackgroundProcessing();
  }

  private async processPendingMetadata(): Promise<void> {
    const pending = this.videoRepo.getPendingMetadataVideos();
    if (pending.length === 0) {
      return;
    }

    const libraryRoot = this.getLibraryRoot();
    const total = pending.length;
    let completed = 0;
    let cursor = 0;

    this.emitProgress({
      phase: 'probing',
      probedCount: 0,
      probeTotal: total,
      message: `Analyzing media metadata (0/${total})...`,
    });

    const workerCount = Math.min(3, total);
    const workers = Array.from({ length: workerCount }, async () => {
      while (cursor < pending.length) {
        const idx = cursor++;
        const item = pending[idx];
        try {
          const meta = await probeVideoMetadata(item.filePath, libraryRoot);
          this.videoRepo.updateMetadata(item.id, meta);
        } catch {
          this.videoRepo.markMetadataFailed(item.id);
        }
        completed += 1;
        if (completed === total || completed % 6 === 0) {
          this.emitProgress({
            phase: 'probing',
            probedCount: completed,
            probeTotal: total,
            currentFile: path.basename(item.filePath),
            message: `Analyzing media metadata (${completed}/${total})...`,
          });
          this.onLibraryChangedListener?.();
        }
      }
    });

    await Promise.all(workers);
    this.onLibraryChangedListener?.();
  }

  private async processPendingThumbnails(thumbnailsDir: string): Promise<void> {
    const pending = this.videoRepo.getPendingThumbnailVideos();
    if (pending.length === 0) {
      return;
    }

    const libraryRoot = this.getLibraryRoot();
    const total = pending.length;
    let completed = 0;
    let cursor = 0;

    this.emitProgress({
      phase: 'thumbnails',
      thumbnailCount: 0,
      thumbnailTotal: total,
      message: `Generating thumbnails (0/${total})...`,
    });

    const workerCount = Math.min(2, total);
    const workers = Array.from({ length: workerCount }, async () => {
      while (cursor < pending.length) {
        const idx = cursor++;
        const item = pending[idx];
        try {
          const thumbPath = await generateVideoThumbnail({
            filePath: item.filePath,
            libraryRoot,
            thumbnailsDir,
            durationSeconds: item.durationSeconds,
          });
          this.videoRepo.updateThumbnail(item.id, thumbPath);
        } catch {
          this.videoRepo.markThumbnailFailed(item.id);
        }
        completed += 1;
        if (completed === total || completed % 4 === 0) {
          this.emitProgress({
            phase: 'thumbnails',
            thumbnailCount: completed,
            thumbnailTotal: total,
            currentFile: path.basename(item.filePath),
            message: `Generating thumbnails (${completed}/${total})...`,
          });
          this.onLibraryChangedListener?.();
        }
      }
    });

    await Promise.all(workers);
    this.onLibraryChangedListener?.();
  }

  private async cleanupOrphanThumbnails(thumbnailsDir: string): Promise<void> {
    if (!fs.existsSync(thumbnailsDir)) {
      return;
    }
    const referenced = new Set(
      this.videoRepo
        .listVideos()
        .map((v) => v.thumbnailPath)
        .filter((p): p is string => Boolean(p))
        .map((p) => path.basename(p).toLowerCase())
    );
    const files = await fs.promises.readdir(thumbnailsDir).catch(() => [] as string[]);
    for (const fileName of files) {
      if (!referenced.has(fileName.toLowerCase())) {
        await fs.promises.rm(path.join(thumbnailsDir, fileName), { force: true }).catch(() => undefined);
      }
    }
  }

  getVideos(searchQuery?: string): VideoRecord[] {
    return this.videoRepo.listVideos(searchQuery);
  }

  getVideoById(id: number): VideoRecord | null {
    return this.videoRepo.getById(id);
  }

  browseFolder(relativePath?: string): FolderBrowseResult {
    return buildFolderBrowseResult(
      this.getLibraryRoot(),
      relativePath,
      this.videoRepo.listVideos()
    );
  }
}
