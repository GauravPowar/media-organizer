import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { APP_NAME, DEFAULT_LIBRARY_ROOT } from '../shared/constants';
import {
  IPC_CHANNELS,
  type ApplyMetadataMatchRequest,
  type ManualMetadataSearchRequest,
  type PipBoundsPatch,
  type PlayVideoRequest,
  type UpdateVideoOrganizationRequest,
} from '../shared/ipc';
import type {
  AppRuntimeInfo,
  CreateProfileInput,
  MetadataEnrichmentProgress,
  PlaybackState,
  ScanProgress,
  SettingsUpdateInput,
  UpdateProfileInput,
} from '../shared/types';
import { openAppDatabase } from './db/database';
import { HistoryRepo } from './db/historyRepo';
import { PlaylistRepo } from './db/playlistRepo';
import { ProfileRepo } from './db/profileRepo';
import { SettingsRepo } from './db/settingsRepo';
import { VideoRepo } from './db/videoRepo';
import { MediaManager } from './media/mediaManager';
import { buildVirtualLibraryOverview } from './metadata/hierarchyAnalyzer';
import { MetadataManager } from './metadata/metadataManager';
import { PlaybackController } from './player/playbackController';
import { registerThumbProtocolHandler, registerThumbSchemePrivileges } from './protocol';
import { createMainWindow } from './windows';

registerThumbSchemePrivileges();

let mainWindow: BrowserWindow | null = null;
let appDb: DatabaseSync | null = null;
let mediaManager: MediaManager | null = null;
let metadataManager: MetadataManager | null = null;
let historyRepo: HistoryRepo | null = null;
let playlistRepo: PlaylistRepo | null = null;
let profileRepo: ProfileRepo | null = null;
let playbackController: PlaybackController | null = null;

function broadcastScanProgress(progress: ScanProgress): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(IPC_CHANNELS.LIBRARY_SCAN_PROGRESS_EVENT, progress);
  }
}

function broadcastMetadataProgress(progress: MetadataEnrichmentProgress): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(IPC_CHANNELS.METADATA_PROGRESS_EVENT, progress);
  }
}

function broadcastLibraryUpdated(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(IPC_CHANNELS.LIBRARY_UPDATED_EVENT);
  }
}

function buildRuntimeInfo(): AppRuntimeInfo {
  const root = mediaManager?.getLibraryRoot() ?? DEFAULT_LIBRARY_ROOT;
  return {
    appName: APP_NAME,
    appVersion: app.getVersion(),
    electronVersion: process.versions.electron,
    chromeVersion: process.versions.chrome,
    nodeVersion: process.versions.node,
    platform: process.platform,
    arch: process.arch,
    libraryRoot: root,
    libraryRootExists: fs.existsSync(root),
    userDataPath: app.getPath('userData'),
    isPackaged: app.isPackaged,
    contextIsolated: true,
  };
}

function registerIpcHandlers(): void {
  ipcMain.handle(IPC_CHANNELS.APP_GET_INFO, () => buildRuntimeInfo());

  ipcMain.handle(IPC_CHANNELS.APP_PING, (_event, nonce: unknown) => {
    const safeNonce = typeof nonce === 'string' ? nonce.slice(0, 64) : '';
    return {
      ok: true as const,
      nonce: safeNonce,
      timestamp: Date.now(),
    };
  });

  ipcMain.handle(IPC_CHANNELS.APP_TOGGLE_FULLSCREEN, () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return false;
    }
    const nextState = !mainWindow.isFullScreen();
    mainWindow.setFullScreen(nextState);
    return nextState;
  });

  ipcMain.handle(IPC_CHANNELS.APP_IS_FULLSCREEN, () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return false;
    }
    return mainWindow.isFullScreen();
  });

  ipcMain.handle(IPC_CHANNELS.LIBRARY_SCAN, async () => {
    if (!mediaManager) throw new Error('MediaManager not initialized');
    return mediaManager.scanLibrary();
  });

  ipcMain.handle(IPC_CHANNELS.LIBRARY_REGENERATE_THUMBNAILS, async () => {
    if (!mediaManager) throw new Error('MediaManager not initialized');
    await mediaManager.regenerateAllThumbnails();
  });

  ipcMain.handle(IPC_CHANNELS.LIBRARY_GET_VIDEOS, (_event, searchQuery: unknown) => {
    if (!mediaManager) return [];
    const q = typeof searchQuery === 'string' ? searchQuery : undefined;
    return mediaManager.getVideos(q);
  });

  ipcMain.handle(IPC_CHANNELS.LIBRARY_BROWSE_FOLDER, (_event, relativePath: unknown) => {
    if (!mediaManager) throw new Error('MediaManager not initialized');
    const rel = typeof relativePath === 'string' ? relativePath : undefined;
    return mediaManager.browseFolder(rel);
  });

  ipcMain.handle(IPC_CHANNELS.LIBRARY_GET_VIRTUAL_VIEW, () => {
    if (!mediaManager || !historyRepo) {
      return {
        continueWatching: [],
        animeSeries: [],
        tvSeries: [],
        movies: [],
      };
    }
    const allVideos = mediaManager.getVideos();
    const cw = historyRepo.getContinueWatching(mediaManager.getSettings().resumeThresholdSeconds);
    return buildVirtualLibraryOverview(allVideos, cw);
  });

  ipcMain.handle(IPC_CHANNELS.LIBRARY_GET_SCAN_PROGRESS, () => {
    if (!mediaManager) {
      return {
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
      } satisfies ScanProgress;
    }
    return mediaManager.getScanProgress();
  });

  ipcMain.handle(IPC_CHANNELS.SETTINGS_GET, () => {
    if (!mediaManager) throw new Error('MediaManager not initialized');
    return mediaManager.getSettings();
  });

  ipcMain.handle(IPC_CHANNELS.SETTINGS_UPDATE, (_event, patch: unknown) => {
    if (!mediaManager) throw new Error('MediaManager not initialized');
    const raw = (patch && typeof patch === 'object' ? patch : {}) as SettingsUpdateInput;
    const safePatch: SettingsUpdateInput = {
      autoScanOnLaunch: raw.autoScanOnLaunch,
      autoLoadSubtitles: raw.autoLoadSubtitles,
      askProfileOnLaunch: raw.askProfileOnLaunch,
      showFileInfoTags: raw.showFileInfoTags,
      showDurationBadges: raw.showDurationBadges,
      showCardActionBar: raw.showCardActionBar,
      showMediaTypeBadges: raw.showMediaTypeBadges,
      showRatingsAndYear: raw.showRatingsAndYear,
      accentColor: raw.accentColor,
      cardDensity: raw.cardDensity,
      defaultVolume: raw.defaultVolume,
      defaultRate: raw.defaultRate,
      resumeThresholdSeconds: raw.resumeThresholdSeconds,
      completionThresholdPercent: raw.completionThresholdPercent,
    };
    if (typeof raw.tmdbApiKey === 'string' || raw.tmdbApiKey === null) {
      safePatch.tmdbApiKey = raw.tmdbApiKey;
    }
    return mediaManager.updateSettings(safePatch);
  });

  ipcMain.handle(IPC_CHANNELS.SETTINGS_CHOOSE_LIBRARY_FOLDER, async () => {
    if (!mediaManager || !mainWindow || mainWindow.isDestroyed()) {
      throw new Error('Window not ready');
    }
    const current = mediaManager.getSettings();
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Video Library Folder',
      defaultPath: fs.existsSync(current.libraryRoot) ? current.libraryRoot : undefined,
      properties: ['openDirectory'],
    });
    if (res.canceled || res.filePaths.length === 0) {
      return { canceled: true, settings: current };
    }
    const chosenPath = path.resolve(res.filePaths[0]);
    const updated = mediaManager.setLibraryRoot(chosenPath);
    void mediaManager.scanLibrary();
    return { canceled: false, settings: updated };
  });

  ipcMain.handle(IPC_CHANNELS.PROFILES_LIST, () => {
    if (!profileRepo) return [];
    return profileRepo.listProfiles();
  });

  ipcMain.handle(IPC_CHANNELS.PROFILES_GET_ACTIVE, () => {
    if (!profileRepo) throw new Error('ProfileRepo not initialized');
    return profileRepo.getActiveProfile();
  });

  ipcMain.handle(IPC_CHANNELS.PROFILES_SWITCH, (_event, profileId: unknown) => {
    if (!profileRepo || typeof profileId !== 'number') {
      throw new Error('Invalid profileId');
    }
    playbackController?.saveCurrentProgress();
    const active = profileRepo.setActiveProfile(profileId);
    broadcastLibraryUpdated();
    return active;
  });

  ipcMain.handle(IPC_CHANNELS.PROFILES_CREATE, (_event, input: unknown) => {
    if (!profileRepo) throw new Error('ProfileRepo not initialized');
    const raw = (input && typeof input === 'object' ? input : {}) as CreateProfileInput;
    if (typeof raw.name !== 'string') {
      throw new Error('Invalid profile name');
    }
    const created = profileRepo.createProfile({
      name: raw.name,
      avatarStyle: raw.avatarStyle,
      avatarColor: raw.avatarColor,
      isKids: raw.isKids === true,
      preferredAudioLang: raw.preferredAudioLang,
      autoLoadSubtitles: raw.autoLoadSubtitles,
    });
    broadcastLibraryUpdated();
    return created;
  });

  ipcMain.handle(IPC_CHANNELS.PROFILES_UPDATE, (_event, input: unknown) => {
    if (!profileRepo) throw new Error('ProfileRepo not initialized');
    const raw = (input && typeof input === 'object' ? input : {}) as UpdateProfileInput;
    if (typeof raw.id !== 'number') {
      throw new Error('Invalid profile id');
    }
    const updated = profileRepo.updateProfile({
      id: raw.id,
      name: typeof raw.name === 'string' ? raw.name : undefined,
      avatarStyle: raw.avatarStyle,
      avatarColor: raw.avatarColor,
      isKids: typeof raw.isKids === 'boolean' ? raw.isKids : undefined,
      preferredAudioLang: raw.preferredAudioLang,
      autoLoadSubtitles:
        typeof raw.autoLoadSubtitles === 'boolean' ? raw.autoLoadSubtitles : undefined,
    });
    broadcastLibraryUpdated();
    return updated;
  });

  ipcMain.handle(IPC_CHANNELS.PROFILES_DELETE, (_event, profileId: unknown) => {
    if (!profileRepo || typeof profileId !== 'number') {
      throw new Error('Invalid profileId');
    }
    playbackController?.saveCurrentProgress();
    const active = profileRepo.deleteProfile(profileId);
    broadcastLibraryUpdated();
    return active;
  });

  ipcMain.handle(IPC_CHANNELS.HISTORY_GET_CONTINUE_WATCHING, () => {
    if (!historyRepo || !mediaManager) return [];
    const settings = mediaManager.getSettings();
    return historyRepo.getContinueWatching(settings.resumeThresholdSeconds);
  });

  ipcMain.handle(IPC_CHANNELS.HISTORY_GET_COMPLETED, () => {
    if (!historyRepo) return [];
    return historyRepo.getCompletedVideos();
  });

  ipcMain.handle(IPC_CHANNELS.HISTORY_REMOVE_CONTINUE_WATCHING, (_event, videoId: unknown) => {
    if (!historyRepo || typeof videoId !== 'number') return;
    historyRepo.removeFromContinueWatching(videoId);
    broadcastLibraryUpdated();
  });

  ipcMain.handle(IPC_CHANNELS.HISTORY_MARK_RESTARTED, (_event, videoId: unknown) => {
    if (!historyRepo || typeof videoId !== 'number') return;
    historyRepo.markRestarted(videoId);
    broadcastLibraryUpdated();
  });

  ipcMain.handle(IPC_CHANNELS.PLAYLISTS_LIST, () => {
    if (!playlistRepo) return [];
    return playlistRepo.listPlaylists();
  });

  ipcMain.handle(IPC_CHANNELS.PLAYLISTS_GET_DETAIL, (_event, playlistId: unknown) => {
    if (!playlistRepo || typeof playlistId !== 'number') return null;
    return playlistRepo.getPlaylistDetail(playlistId);
  });

  ipcMain.handle(IPC_CHANNELS.PLAYLISTS_CREATE, (_event, name: unknown) => {
    if (!playlistRepo || typeof name !== 'string') {
      throw new Error('Invalid playlist name');
    }
    return playlistRepo.createPlaylist(name);
  });

  ipcMain.handle(IPC_CHANNELS.PLAYLISTS_RENAME, (_event, playlistId: unknown, name: unknown) => {
    if (!playlistRepo || typeof playlistId !== 'number' || typeof name !== 'string') {
      throw new Error('Invalid playlist rename request');
    }
    playlistRepo.renamePlaylist(playlistId, name);
  });

  ipcMain.handle(IPC_CHANNELS.PLAYLISTS_DELETE, (_event, playlistId: unknown) => {
    if (!playlistRepo || typeof playlistId !== 'number') return;
    playlistRepo.deletePlaylist(playlistId);
  });

  ipcMain.handle(
    IPC_CHANNELS.PLAYLISTS_ADD_VIDEOS,
    (_event, playlistId: unknown, videoIds: unknown) => {
      if (!playlistRepo || typeof playlistId !== 'number' || !Array.isArray(videoIds)) return;
      const validIds = videoIds.filter((id): id is number => typeof id === 'number');
      playlistRepo.addVideos(playlistId, validIds);
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.PLAYLISTS_REMOVE_ITEM,
    (_event, playlistId: unknown, itemId: unknown) => {
      if (!playlistRepo || typeof playlistId !== 'number' || typeof itemId !== 'number') return;
      playlistRepo.removeItem(playlistId, itemId);
    }
  );

  ipcMain.handle(
    IPC_CHANNELS.PLAYLISTS_REORDER_ITEMS,
    (_event, playlistId: unknown, orderedItemIds: unknown) => {
      if (!playlistRepo || typeof playlistId !== 'number' || !Array.isArray(orderedItemIds)) return;
      const validIds = orderedItemIds.filter((id): id is number => typeof id === 'number');
      playlistRepo.reorderItems(playlistId, validIds);
    }
  );

  // Player IPC handlers
  ipcMain.handle(IPC_CHANNELS.PLAYER_PLAY, async (_event, request: unknown) => {
    if (!playbackController) throw new Error('PlaybackController not initialized');
    const raw = (request && typeof request === 'object' ? request : {}) as PlayVideoRequest;
    if (typeof raw.videoId !== 'number') {
      throw new Error('Invalid videoId');
    }
    return playbackController.playVideo({
      videoId: raw.videoId,
      queueVideoIds: Array.isArray(raw.queueVideoIds) ? raw.queueVideoIds : undefined,
      playlistId: typeof raw.playlistId === 'number' || raw.playlistId === null ? raw.playlistId : undefined,
      restart: raw.restart === true,
      pip: raw.pip === true,
    });
  });

  ipcMain.handle(IPC_CHANNELS.PLAYER_CLOSE, () => {
    playbackController?.closePlayer();
  });

  ipcMain.handle(IPC_CHANNELS.PLAYER_TOGGLE_PAUSE, () => {
    if (!playbackController) throw new Error('PlaybackController not initialized');
    return playbackController.togglePause();
  });

  ipcMain.handle(IPC_CHANNELS.PLAYER_SEEK, (_event, seconds: unknown) => {
    if (!playbackController || typeof seconds !== 'number') {
      throw new Error('Invalid seek request');
    }
    return playbackController.seekTo(seconds);
  });

  ipcMain.handle(IPC_CHANNELS.PLAYER_SEEK_BY, (_event, deltaSeconds: unknown) => {
    if (!playbackController || typeof deltaSeconds !== 'number') {
      throw new Error('Invalid seek delta');
    }
    return playbackController.seekBy(deltaSeconds);
  });

  ipcMain.handle(IPC_CHANNELS.PLAYER_SET_VOLUME, (_event, volume: unknown) => {
    if (!playbackController || typeof volume !== 'number') {
      throw new Error('Invalid volume');
    }
    return playbackController.setVolume(volume);
  });

  ipcMain.handle(IPC_CHANNELS.PLAYER_TOGGLE_MUTE, () => {
    if (!playbackController) throw new Error('PlaybackController not initialized');
    return playbackController.toggleMute();
  });

  ipcMain.handle(IPC_CHANNELS.PLAYER_SET_RATE, (_event, rate: unknown) => {
    if (!playbackController || typeof rate !== 'number') {
      throw new Error('Invalid playback rate');
    }
    return playbackController.setRate(rate);
  });

  ipcMain.handle(IPC_CHANNELS.PLAYER_NEXT, () => {
    if (!playbackController) throw new Error('PlaybackController not initialized');
    return playbackController.nextVideo();
  });

  ipcMain.handle(IPC_CHANNELS.PLAYER_PREV, () => {
    if (!playbackController) throw new Error('PlaybackController not initialized');
    return playbackController.prevVideo();
  });

  ipcMain.handle(IPC_CHANNELS.PLAYER_RESTART, () => {
    if (!playbackController) throw new Error('PlaybackController not initialized');
    return playbackController.restartVideo();
  });

  ipcMain.handle(IPC_CHANNELS.PLAYER_SET_AUDIO_TRACK, (_event, trackId: unknown) => {
    if (!playbackController || typeof trackId !== 'number') {
      throw new Error('Invalid audio track');
    }
    return playbackController.setAudioTrack(trackId);
  });

  ipcMain.handle(IPC_CHANNELS.PLAYER_SET_SUBTITLE_TRACK, (_event, subtitleId: unknown) => {
    if (!playbackController) throw new Error('PlaybackController not initialized');
    const safeId =
      subtitleId === null || typeof subtitleId === 'number' || typeof subtitleId === 'string'
        ? subtitleId
        : null;
    return playbackController.setSubtitleTrack(safeId);
  });

  ipcMain.handle(IPC_CHANNELS.PLAYER_PICK_EXTERNAL_SUBTITLE, () => {
    if (!playbackController) throw new Error('PlaybackController not initialized');
    return playbackController.pickExternalSubtitle();
  });

  ipcMain.handle(IPC_CHANNELS.PLAYER_RESCAN_SUBTITLES, () => {
    if (!playbackController) throw new Error('PlaybackController not initialized');
    return playbackController.rescanSubtitles();
  });

  ipcMain.handle(IPC_CHANNELS.PLAYER_REFRESH_TRACKS, () => {
    if (!playbackController) throw new Error('PlaybackController not initialized');
    return playbackController.refreshTracks();
  });

  ipcMain.handle(IPC_CHANNELS.PLAYER_TOGGLE_PIP, () => {
    if (!playbackController) throw new Error('PlaybackController not initialized');
    return playbackController.togglePip();
  });

  ipcMain.handle(IPC_CHANNELS.PLAYER_EXIT_PIP, () => {
    if (!playbackController) throw new Error('PlaybackController not initialized');
    return playbackController.exitPip();
  });

  ipcMain.handle(IPC_CHANNELS.PLAYER_SET_PIP_BOUNDS, (_event, patch: unknown) => {
    if (!playbackController) throw new Error('PlaybackController not initialized');
    const raw = (patch && typeof patch === 'object' ? patch : {}) as PipBoundsPatch;
    playbackController.setPipBounds(raw);
  });

  ipcMain.handle(IPC_CHANNELS.PLAYER_START_PIP_DRAG, () => {
    playbackController?.startPipDrag();
  });

  ipcMain.handle(IPC_CHANNELS.PLAYER_END_PIP_DRAG, () => {
    return playbackController?.endPipDrag() ?? { moved: false };
  });

  ipcMain.handle(IPC_CHANNELS.PLAYER_START_PIP_RESIZE, (_event, corner: unknown) => {
    const safeCorner = corner === 'nw' ? 'nw' : 'se';
    playbackController?.startPipResize(safeCorner);
  });

  ipcMain.handle(IPC_CHANNELS.PLAYER_END_PIP_RESIZE, () => {
    playbackController?.endPipResize();
  });

  ipcMain.handle(IPC_CHANNELS.PLAYER_GET_STATE, () => {
    if (!playbackController) {
      return {
        isOpen: false,
        video: null,
        isPlaying: false,
        isPaused: false,
        positionSeconds: 0,
        durationSeconds: 0,
        volume: 85,
        isMuted: false,
        rate: 1,
        isFullscreen: false,
        isPip: false,
        audioTracks: [],
        activeAudioTrackId: null,
        subtitleTracks: [],
        activeSubtitleId: null,
        queue: [],
        queueIndex: -1,
        playlistId: null,
        error: null,
      } satisfies PlaybackState;
    }
    return playbackController.getState();
  });

  // Metadata IPC handlers
  ipcMain.handle(IPC_CHANNELS.METADATA_ENRICH_LIBRARY, async (_event, forceRefresh: unknown) => {
    if (!metadataManager) throw new Error('MetadataManager not initialized');
    return metadataManager.enrichLibrary(forceRefresh === true);
  });

  ipcMain.handle(IPC_CHANNELS.METADATA_REFRESH_VIDEO, async (_event, videoId: unknown) => {
    if (!metadataManager) throw new Error('MetadataManager not initialized');
    if (typeof videoId !== 'number') throw new Error('Invalid videoId');
    return metadataManager.refreshVideo(videoId);
  });

  ipcMain.handle(IPC_CHANNELS.METADATA_SEARCH_MANUAL, async (_event, request: unknown) => {
    if (!metadataManager) throw new Error('MetadataManager not initialized');
    const raw = (request && typeof request === 'object' ? request : {}) as ManualMetadataSearchRequest;
    if (typeof raw.query !== 'string' || !raw.query.trim()) {
      return { candidates: [], offline: false, error: 'Search query cannot be empty.' };
    }
    const safeType = raw.mediaType === 'tv' || raw.mediaType === 'anime' ? raw.mediaType : 'movie';
    const safeProvider =
      raw.provider === 'tmdb' || raw.provider === 'anilist' ? raw.provider : undefined;
    const safeYear = typeof raw.year === 'number' && Number.isFinite(raw.year) ? raw.year : null;
    return metadataManager.searchManual({
      query: raw.query,
      mediaType: safeType,
      year: safeYear,
      provider: safeProvider,
    });
  });

  ipcMain.handle(IPC_CHANNELS.METADATA_APPLY_MATCH, async (_event, request: unknown) => {
    if (!metadataManager) throw new Error('MetadataManager not initialized');
    const raw = (request && typeof request === 'object' ? request : {}) as ApplyMetadataMatchRequest;
    if (
      typeof raw.videoId !== 'number' ||
      (raw.provider !== 'tmdb' && raw.provider !== 'anilist') ||
      typeof raw.externalId !== 'string' ||
      !raw.externalId.trim()
    ) {
      throw new Error('Invalid manual metadata match request.');
    }
    const safeType = raw.mediaType === 'tv' || raw.mediaType === 'anime' ? raw.mediaType : 'movie';
    await metadataManager.applyManualMatch({
      videoId: raw.videoId,
      provider: raw.provider,
      externalId: raw.externalId.trim(),
      mediaType: safeType,
      season: typeof raw.season === 'number' ? raw.season : null,
      episode: typeof raw.episode === 'number' ? raw.episode : null,
      applyToSeriesFolder: raw.applyToSeriesFolder === true,
      seriesKey: typeof raw.seriesKey === 'string' ? raw.seriesKey : null,
    });
  });

  ipcMain.handle(IPC_CHANNELS.METADATA_UPDATE_EPISODE_OVERRIDE, (_event, request: unknown) => {
    if (!metadataManager) throw new Error('MetadataManager not initialized');
    const raw = (request && typeof request === 'object' ? request : {}) as UpdateVideoOrganizationRequest;
    if (typeof raw.videoId !== 'number') {
      throw new Error('Invalid videoId');
    }
    const safeType =
      raw.detectedType === 'anime' || raw.detectedType === 'tv' || raw.detectedType === 'movie'
        ? raw.detectedType
        : undefined;
    metadataManager.updateVideoOrganization({
      videoId: raw.videoId,
      detectedType: safeType,
      virtualSeriesTitle:
        typeof raw.virtualSeriesTitle === 'string' || raw.virtualSeriesTitle === null
          ? raw.virtualSeriesTitle
          : undefined,
      seasonNumber:
        typeof raw.seasonNumber === 'number' || raw.seasonNumber === null
          ? raw.seasonNumber
          : undefined,
      episodeNumber:
        typeof raw.episodeNumber === 'number' || raw.episodeNumber === null
          ? raw.episodeNumber
          : undefined,
    });
  });

  ipcMain.handle(IPC_CHANNELS.METADATA_CLEAR_VIDEO, (_event, videoId: unknown) => {
    if (!metadataManager) throw new Error('MetadataManager not initialized');
    if (typeof videoId !== 'number') return;
    metadataManager.clearVideoMetadata(videoId);
  });

  ipcMain.handle(IPC_CHANNELS.METADATA_CLEAR_ALL, () => {
    if (!metadataManager) throw new Error('MetadataManager not initialized');
    metadataManager.clearAllMetadata();
  });

  ipcMain.handle(IPC_CHANNELS.METADATA_GET_PROGRESS, () => {
    if (!metadataManager) {
      return {
        phase: 'idle',
        processedCount: 0,
        totalCount: 0,
        matchedCount: 0,
        ambiguousCount: 0,
        failedCount: 0,
        currentFile: null,
        offline: false,
        message: null,
      } satisfies MetadataEnrichmentProgress;
    }
    return metadataManager.getProgress();
  });
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.setName(APP_NAME);

  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    const dbPath = path.join(app.getPath('userData'), 'database', 'my-videos.db');
    const thumbnailsDir = path.join(app.getPath('userData'), 'thumbnails');
    const artworkDir = path.join(app.getPath('userData'), 'artwork');
    registerThumbProtocolHandler(thumbnailsDir, artworkDir);

    appDb = openAppDatabase(dbPath);
    const videoRepo = new VideoRepo(appDb);
    const settingsRepo = new SettingsRepo(appDb);
    profileRepo = new ProfileRepo(appDb);
    historyRepo = new HistoryRepo(appDb);
    playlistRepo = new PlaylistRepo(appDb);
    mediaManager = new MediaManager(appDb, {
      thumbnailsDir,
      onProgress: broadcastScanProgress,
      onLibraryChanged: broadcastLibraryUpdated,
    });
    // Sync virtual folder-derived series/season/episode structure offline immediately on launch
    mediaManager.syncVirtualLibraryStructure();
    metadataManager = new MetadataManager(appDb, {
      artworkDir,
      onProgress: broadcastMetadataProgress,
      onLibraryChanged: broadcastLibraryUpdated,
    });

    registerIpcHandlers();
    mainWindow = createMainWindow();
    playbackController = new PlaybackController(
      mainWindow,
      videoRepo,
      historyRepo,
      settingsRepo,
      {
        profileRepo,
        onLibraryChanged: broadcastLibraryUpdated,
      }
    );

    if (process.argv.includes('--smoke-test')) {
      const consoleErrors: string[] = [];
      mainWindow.webContents.on('console-message', (details) => {
        if (details.level === 'error') {
          consoleErrors.push(details.message);
        }
      });
      mainWindow.webContents.once('did-fail-load', (_e, code, desc) => {
        console.error(`SMOKE_TEST_FAIL: did-fail-load ${code} ${desc}`);
        app.exit(1);
      });
      mainWindow.webContents.once('did-finish-load', async () => {
        try {
          await mediaManager!.scanLibrary({ waitForBackground: true });
          const videos = mediaManager!.getVideos();
          const firstVideo =
            videos.find((v) => /blue lock.*s01e01/i.test(v.fileName)) ??
            videos.find((v) => /blue lock/i.test(v.fileName)) ??
            videos[0];
          const sidecarSample = videos.find((v) => /fall in love.*ep01/i.test(v.fileName));
          let playCheck: Record<string, unknown> | null = null;
          let sidecarCheck: Record<string, unknown> | null = null;
          if (sidecarSample) {
            await playbackController!.playVideo({ videoId: sidecarSample.id });
            await new Promise((r) => setTimeout(r, 900));
            const sidecarSt = playbackController!.getState();
            sidecarCheck = {
              videoName: sidecarSample.fileName,
              subtitleTrackCount: sidecarSt.subtitleTracks.length,
              activeSubtitleId: sidecarSt.activeSubtitleId,
              autoLoaded:
                typeof sidecarSt.activeSubtitleId === 'string' &&
                sidecarSt.activeSubtitleId.startsWith('ext:'),
            };
            playbackController!.closePlayer();
            await new Promise((r) => setTimeout(r, 200));
          }
          if (firstVideo) {
            await playbackController!.playVideo({ videoId: firstVideo.id });
            await new Promise((r) => setTimeout(r, 900));
            const st = playbackController!.getState();
            const zOrder = playbackController!.getSurfaceZOrder();
            let audioSwitchWorked = true;
            if (st.audioTracks.length >= 2) {
              const targetTrack = st.audioTracks.find((t) => t.id !== st.activeAudioTrackId) ?? st.audioTracks[1];
              const switched = playbackController!.setAudioTrack(targetTrack.id);
              audioSwitchWorked = switched.activeAudioTrackId === targetTrack.id;
            }
            playbackController!.enterPip();
            await new Promise((r) => setTimeout(r, 350));
            const pipSt = playbackController!.getState();
            const pipZOrder = playbackController!.getSurfaceZOrder();
            playbackController!.exitPip();
            await new Promise((r) => setTimeout(r, 250));
            const restoredZOrder = playbackController!.getSurfaceZOrder();
            playCheck = {
              isOpen: st.isOpen,
              isPlaying: st.isPlaying,
              durationSeconds: st.durationSeconds,
              audioTrackCount: st.audioTracks.length,
              audioSwitchWorked,
              subtitleTrackCount: st.subtitleTracks.length,
              zOrder,
              pipEntered: pipSt.isPip,
              pipActiveSubtitleId: pipSt.activeSubtitleId,
              pipZOrder,
              restoredZOrder,
              error: pipSt.error ?? st.error,
            };
            playbackController!.closePlayer();
          }
          const check = await mainWindow!.webContents.executeJavaScript(`
            (async () => {
              const info = await window.myVideosApi.getAppInfo();
              const videosList = await window.myVideosApi.getVideos();
              const virtualLib = await window.myVideosApi.getVirtualLibrary();
              const profiles = await window.myVideosApi.listProfiles();
              const activeProfile = await window.myVideosApi.getActiveProfile();
              // Dismiss "Who's watching?" overlay if displayed on launch
              const profileGateBtn = Array.from(document.querySelectorAll('button')).find(
                (b) => b.getAttribute('data-profile-id') === String(activeProfile.id)
              );
              if (profileGateBtn) profileGateBtn.click();
              await new Promise((r) => setTimeout(r, 120));
              const buttons = Array.from(document.querySelectorAll('nav button'));
              const navLabels = buttons.map((b) => (b.textContent || '').trim());
              const libraryBtn = buttons.find((b) => b.textContent?.includes('Library'));
              if (libraryBtn) libraryBtn.click();
              let hasLibraryHeading = false;
              for (let i = 0; i < 30; i++) {
                await new Promise((r) => setTimeout(r, 50));
                if (document.body.textContent?.includes('Virtual Media Library')) {
                  hasLibraryHeading = true;
                  break;
                }
              }
              const settingsBtn = buttons.find((b) => b.textContent?.includes('Settings'));
              if (settingsBtn) settingsBtn.click();
              let hasFoldersInSettings = false;
              for (let i = 0; i < 30; i++) {
                await new Promise((r) => setTimeout(r, 50));
                const settingsFoldersTab = Array.from(document.querySelectorAll('button')).find(
                  (b) => b.textContent?.trim() === 'Folders'
                );
                if (settingsFoldersTab) {
                  hasFoldersInSettings = true;
                  break;
                }
              }
              return {
                info,
                videoCount: videosList.length,
                profileCount: profiles.length,
                activeProfileName: activeProfile.name,
                navCount: buttons.length,
                navLabels,
                hasAllVideosNav: navLabels.some((l) => l.includes('All Videos')),
                hasFoldersNav: navLabels.some((l) => l.includes('Folders')),
                hasFoldersInSettings,
                animeCount: virtualLib.animeSeries.length,
                tvCount: virtualLib.tvSeries.length,
                movieCount: virtualLib.movies.length,
                hasLibraryHeading,
              };
            })()
          `);
          const zOrderValid =
            Array.isArray(playCheck?.zOrder) &&
            playCheck.zOrder[0] === 'overlay' &&
            playCheck.zOrder[1] === 'videoHost' &&
            playCheck.zOrder[2] === 'main';
          const pipZValid =
            Array.isArray(playCheck?.pipZOrder) &&
            playCheck.pipZOrder[0] === 'pipOverlay' &&
            playCheck.pipZOrder[1] === 'videoHost' &&
            playCheck.pipZOrder[2] === 'pipHost';
          const restoredZValid =
            Array.isArray(playCheck?.restoredZOrder) &&
            playCheck.restoredZOrder[0] === 'overlay' &&
            playCheck.restoredZOrder[1] === 'videoHost' &&
            playCheck.restoredZOrder[2] === 'main';
          const sidecarValid = !sidecarCheck || sidecarCheck.autoLoaded === true;
          if (
            check.info.appVersion !== '1.3.1' ||
            check.videoCount === 0 ||
            check.profileCount < 1 ||
            check.navCount !== 5 ||
            check.hasAllVideosNav ||
            check.hasFoldersNav ||
            !check.hasFoldersInSettings ||
            !check.hasLibraryHeading ||
            !playCheck?.isOpen ||
            playCheck?.audioSwitchWorked === false ||
            !zOrderValid ||
            !pipZValid ||
            !restoredZValid ||
            !playCheck?.pipEntered ||
            playCheck?.pipActiveSubtitleId === null ||
            !sidecarValid ||
            playCheck?.error ||
            consoleErrors.length > 0
          ) {
            console.error(
              'SMOKE_TEST_FAIL:',
              JSON.stringify({ check, playCheck, sidecarCheck, consoleErrors })
            );
            app.exit(1);
            return;
          }
          console.log('SMOKE_TEST_PASS:', JSON.stringify({ check, playCheck, sidecarCheck }));
          app.exit(0);
        } catch (err) {
          console.error('SMOKE_TEST_FAIL:', err);
          app.exit(1);
        }
      });
    }
  });

  app.on('will-quit', () => {
    try {
      playbackController?.saveCurrentProgress();
      playbackController?.dispose();
    } catch {
      // Ignore player cleanup error on shutdown
    }
    try {
      appDb?.close();
    } catch {
      // Ignore close errors on shutdown
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
