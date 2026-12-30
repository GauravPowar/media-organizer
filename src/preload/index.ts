import { contextBridge, ipcRenderer } from 'electron';
import {
  IPC_CHANNELS,
  type ApplyMetadataMatchRequest,
  type ManualMetadataSearchRequest,
  type MyVideosApi,
  type PipBoundsPatch,
  type PlayVideoRequest,
  type UpdateVideoOrganizationRequest,
} from '../shared/ipc';
import type {
  CreateProfileInput,
  MetadataEnrichmentProgress,
  PlaybackState,
  ScanProgress,
  SettingsUpdateInput,
  UpdateProfileInput,
} from '../shared/types';

const api: MyVideosApi = {
  getAppInfo: () => ipcRenderer.invoke(IPC_CHANNELS.APP_GET_INFO),
  ping: (nonce: string) => ipcRenderer.invoke(IPC_CHANNELS.APP_PING, nonce),
  toggleFullscreen: () => ipcRenderer.invoke(IPC_CHANNELS.APP_TOGGLE_FULLSCREEN),
  isFullscreen: () => ipcRenderer.invoke(IPC_CHANNELS.APP_IS_FULLSCREEN),

  scanLibrary: () => ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_SCAN),
  regenerateThumbnails: () => ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_REGENERATE_THUMBNAILS),
  getVideos: (searchQuery?: string) => ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_GET_VIDEOS, searchQuery),
  browseFolder: (relativePath?: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_BROWSE_FOLDER, relativePath),
  getVirtualLibrary: () => ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_GET_VIRTUAL_VIEW),
  getScanProgress: () => ipcRenderer.invoke(IPC_CHANNELS.LIBRARY_GET_SCAN_PROGRESS),
  onScanProgress: (listener: (progress: ScanProgress) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, progress: ScanProgress) => {
      listener(progress);
    };
    ipcRenderer.on(IPC_CHANNELS.LIBRARY_SCAN_PROGRESS_EVENT, handler);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.LIBRARY_SCAN_PROGRESS_EVENT, handler);
    };
  },
  onLibraryUpdated: (listener: () => void) => {
    const handler = () => {
      listener();
    };
    ipcRenderer.on(IPC_CHANNELS.LIBRARY_UPDATED_EVENT, handler);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.LIBRARY_UPDATED_EVENT, handler);
    };
  },

  getSettings: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_GET),
  updateSettings: (patch: SettingsUpdateInput) =>
    ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_UPDATE, patch),
  chooseLibraryFolder: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_CHOOSE_LIBRARY_FOLDER),

  listProfiles: () => ipcRenderer.invoke(IPC_CHANNELS.PROFILES_LIST),
  getActiveProfile: () => ipcRenderer.invoke(IPC_CHANNELS.PROFILES_GET_ACTIVE),
  switchProfile: (profileId: number) =>
    ipcRenderer.invoke(IPC_CHANNELS.PROFILES_SWITCH, profileId),
  createProfile: (input: CreateProfileInput) =>
    ipcRenderer.invoke(IPC_CHANNELS.PROFILES_CREATE, input),
  updateProfile: (input: UpdateProfileInput) =>
    ipcRenderer.invoke(IPC_CHANNELS.PROFILES_UPDATE, input),
  deleteProfile: (profileId: number) =>
    ipcRenderer.invoke(IPC_CHANNELS.PROFILES_DELETE, profileId),

  getContinueWatching: () => ipcRenderer.invoke(IPC_CHANNELS.HISTORY_GET_CONTINUE_WATCHING),
  getCompletedVideos: () => ipcRenderer.invoke(IPC_CHANNELS.HISTORY_GET_COMPLETED),
  removeFromContinueWatching: (videoId: number) =>
    ipcRenderer.invoke(IPC_CHANNELS.HISTORY_REMOVE_CONTINUE_WATCHING, videoId),
  markVideoRestarted: (videoId: number) =>
    ipcRenderer.invoke(IPC_CHANNELS.HISTORY_MARK_RESTARTED, videoId),

  listPlaylists: () => ipcRenderer.invoke(IPC_CHANNELS.PLAYLISTS_LIST),
  getPlaylistDetail: (playlistId: number) =>
    ipcRenderer.invoke(IPC_CHANNELS.PLAYLISTS_GET_DETAIL, playlistId),
  createPlaylist: (name: string) => ipcRenderer.invoke(IPC_CHANNELS.PLAYLISTS_CREATE, name),
  renamePlaylist: (playlistId: number, name: string) =>
    ipcRenderer.invoke(IPC_CHANNELS.PLAYLISTS_RENAME, playlistId, name),
  deletePlaylist: (playlistId: number) =>
    ipcRenderer.invoke(IPC_CHANNELS.PLAYLISTS_DELETE, playlistId),
  addVideosToPlaylist: (playlistId: number, videoIds: number[]) =>
    ipcRenderer.invoke(IPC_CHANNELS.PLAYLISTS_ADD_VIDEOS, playlistId, videoIds),
  removePlaylistItem: (playlistId: number, itemId: number) =>
    ipcRenderer.invoke(IPC_CHANNELS.PLAYLISTS_REMOVE_ITEM, playlistId, itemId),
  reorderPlaylistItems: (playlistId: number, orderedItemIds: number[]) =>
    ipcRenderer.invoke(IPC_CHANNELS.PLAYLISTS_REORDER_ITEMS, playlistId, orderedItemIds),

  playVideo: (request: PlayVideoRequest) => ipcRenderer.invoke(IPC_CHANNELS.PLAYER_PLAY, request),
  closePlayer: () => ipcRenderer.invoke(IPC_CHANNELS.PLAYER_CLOSE),
  togglePause: () => ipcRenderer.invoke(IPC_CHANNELS.PLAYER_TOGGLE_PAUSE),
  seekPlayer: (seconds: number) => ipcRenderer.invoke(IPC_CHANNELS.PLAYER_SEEK, seconds),
  seekPlayerBy: (deltaSeconds: number) =>
    ipcRenderer.invoke(IPC_CHANNELS.PLAYER_SEEK_BY, deltaSeconds),
  setPlayerVolume: (volume: number) => ipcRenderer.invoke(IPC_CHANNELS.PLAYER_SET_VOLUME, volume),
  togglePlayerMute: () => ipcRenderer.invoke(IPC_CHANNELS.PLAYER_TOGGLE_MUTE),
  setPlayerRate: (rate: number) => ipcRenderer.invoke(IPC_CHANNELS.PLAYER_SET_RATE, rate),
  nextVideo: () => ipcRenderer.invoke(IPC_CHANNELS.PLAYER_NEXT),
  prevVideo: () => ipcRenderer.invoke(IPC_CHANNELS.PLAYER_PREV),
  restartVideo: () => ipcRenderer.invoke(IPC_CHANNELS.PLAYER_RESTART),
  setAudioTrack: (trackId: number) =>
    ipcRenderer.invoke(IPC_CHANNELS.PLAYER_SET_AUDIO_TRACK, trackId),
  setSubtitleTrack: (subtitleId: number | string | null) =>
    ipcRenderer.invoke(IPC_CHANNELS.PLAYER_SET_SUBTITLE_TRACK, subtitleId),
  pickExternalSubtitle: () => ipcRenderer.invoke(IPC_CHANNELS.PLAYER_PICK_EXTERNAL_SUBTITLE),
  rescanSubtitles: () => ipcRenderer.invoke(IPC_CHANNELS.PLAYER_RESCAN_SUBTITLES),
  refreshTracks: () => ipcRenderer.invoke(IPC_CHANNELS.PLAYER_REFRESH_TRACKS),
  togglePip: () => ipcRenderer.invoke(IPC_CHANNELS.PLAYER_TOGGLE_PIP),
  exitPip: () => ipcRenderer.invoke(IPC_CHANNELS.PLAYER_EXIT_PIP),
  setPipBounds: (patch: PipBoundsPatch) =>
    ipcRenderer.invoke(IPC_CHANNELS.PLAYER_SET_PIP_BOUNDS, patch),
  startPipDrag: () => ipcRenderer.invoke(IPC_CHANNELS.PLAYER_START_PIP_DRAG),
  endPipDrag: () => ipcRenderer.invoke(IPC_CHANNELS.PLAYER_END_PIP_DRAG),
  startPipResize: (corner?: 'se' | 'nw') =>
    ipcRenderer.invoke(IPC_CHANNELS.PLAYER_START_PIP_RESIZE, corner),
  endPipResize: () => ipcRenderer.invoke(IPC_CHANNELS.PLAYER_END_PIP_RESIZE),
  getPlaybackState: () => ipcRenderer.invoke(IPC_CHANNELS.PLAYER_GET_STATE),
  onPlaybackState: (listener: (state: PlaybackState) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, state: PlaybackState) => {
      listener(state);
    };
    ipcRenderer.on(IPC_CHANNELS.PLAYER_STATE_EVENT, handler);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.PLAYER_STATE_EVENT, handler);
    };
  },

  enrichMetadata: (forceRefresh?: boolean) =>
    ipcRenderer.invoke(IPC_CHANNELS.METADATA_ENRICH_LIBRARY, forceRefresh),
  refreshVideoMetadata: (videoId: number) =>
    ipcRenderer.invoke(IPC_CHANNELS.METADATA_REFRESH_VIDEO, videoId),
  searchMetadataManual: (request: ManualMetadataSearchRequest) =>
    ipcRenderer.invoke(IPC_CHANNELS.METADATA_SEARCH_MANUAL, request),
  applyMetadataMatch: (request: ApplyMetadataMatchRequest) =>
    ipcRenderer.invoke(IPC_CHANNELS.METADATA_APPLY_MATCH, request),
  clearVideoMetadata: (videoId: number) =>
    ipcRenderer.invoke(IPC_CHANNELS.METADATA_CLEAR_VIDEO, videoId),
  clearAllMetadata: () => ipcRenderer.invoke(IPC_CHANNELS.METADATA_CLEAR_ALL),
  updateVideoOrganization: (request: UpdateVideoOrganizationRequest) =>
    ipcRenderer.invoke(IPC_CHANNELS.METADATA_UPDATE_EPISODE_OVERRIDE, request),
  getMetadataProgress: () => ipcRenderer.invoke(IPC_CHANNELS.METADATA_GET_PROGRESS),
  onMetadataProgress: (listener: (progress: MetadataEnrichmentProgress) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, progress: MetadataEnrichmentProgress) => {
      listener(progress);
    };
    ipcRenderer.on(IPC_CHANNELS.METADATA_PROGRESS_EVENT, handler);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.METADATA_PROGRESS_EVENT, handler);
    };
  },
};

contextBridge.exposeInMainWorld('myVideosApi', api);
