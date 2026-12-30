import type {
  AppRuntimeInfo,
  AppSettings,
  CreateProfileInput,
  DetectedMediaType,
  FolderBrowseResult,
  MetadataCandidate,
  MetadataEnrichmentProgress,
  MetadataProviderId,
  PlaybackState,
  PlaylistDetail,
  PlaylistSummary,
  ScanProgress,
  SettingsUpdateInput,
  UpdateProfileInput,
  UserProfile,
  VideoRecord,
  VirtualLibraryOverview,
} from './types';

export const IPC_CHANNELS = {
  APP_GET_INFO: 'app:get-info',
  APP_PING: 'app:ping',
  APP_TOGGLE_FULLSCREEN: 'app:toggle-fullscreen',
  APP_IS_FULLSCREEN: 'app:is-fullscreen',

  LIBRARY_SCAN: 'library:scan',
  LIBRARY_REGENERATE_THUMBNAILS: 'library:regenerate-thumbnails',
  LIBRARY_GET_VIDEOS: 'library:get-videos',
  LIBRARY_BROWSE_FOLDER: 'library:browse-folder',
  LIBRARY_GET_VIRTUAL_VIEW: 'library:get-virtual-view',
  LIBRARY_GET_SCAN_PROGRESS: 'library:get-scan-progress',
  LIBRARY_SCAN_PROGRESS_EVENT: 'library:scan-progress',
  LIBRARY_UPDATED_EVENT: 'library:updated',

  SETTINGS_GET: 'settings:get',
  SETTINGS_UPDATE: 'settings:update',
  SETTINGS_CHOOSE_LIBRARY_FOLDER: 'settings:choose-library-folder',

  PROFILES_LIST: 'profiles:list',
  PROFILES_GET_ACTIVE: 'profiles:get-active',
  PROFILES_SWITCH: 'profiles:switch',
  PROFILES_CREATE: 'profiles:create',
  PROFILES_UPDATE: 'profiles:update',
  PROFILES_DELETE: 'profiles:delete',

  HISTORY_GET_CONTINUE_WATCHING: 'history:get-continue-watching',
  HISTORY_GET_COMPLETED: 'history:get-completed',
  HISTORY_REMOVE_CONTINUE_WATCHING: 'history:remove-continue-watching',
  HISTORY_MARK_RESTARTED: 'history:mark-restarted',

  PLAYLISTS_LIST: 'playlists:list',
  PLAYLISTS_GET_DETAIL: 'playlists:get-detail',
  PLAYLISTS_CREATE: 'playlists:create',
  PLAYLISTS_RENAME: 'playlists:rename',
  PLAYLISTS_DELETE: 'playlists:delete',
  PLAYLISTS_ADD_VIDEOS: 'playlists:add-videos',
  PLAYLISTS_REMOVE_ITEM: 'playlists:remove-item',
  PLAYLISTS_REORDER_ITEMS: 'playlists:reorder-items',

  PLAYER_PLAY: 'player:play',
  PLAYER_CLOSE: 'player:close',
  PLAYER_TOGGLE_PAUSE: 'player:toggle-pause',
  PLAYER_SEEK: 'player:seek',
  PLAYER_SEEK_BY: 'player:seek-by',
  PLAYER_SET_VOLUME: 'player:set-volume',
  PLAYER_TOGGLE_MUTE: 'player:toggle-mute',
  PLAYER_SET_RATE: 'player:set-rate',
  PLAYER_NEXT: 'player:next',
  PLAYER_PREV: 'player:prev',
  PLAYER_RESTART: 'player:restart',
  PLAYER_SET_AUDIO_TRACK: 'player:set-audio-track',
  PLAYER_SET_SUBTITLE_TRACK: 'player:set-subtitle-track',
  PLAYER_PICK_EXTERNAL_SUBTITLE: 'player:pick-external-subtitle',
  PLAYER_RESCAN_SUBTITLES: 'player:rescan-subtitles',
  PLAYER_REFRESH_TRACKS: 'player:refresh-tracks',
  PLAYER_TOGGLE_PIP: 'player:toggle-pip',
  PLAYER_EXIT_PIP: 'player:exit-pip',
  PLAYER_SET_PIP_BOUNDS: 'player:set-pip-bounds',
  PLAYER_START_PIP_DRAG: 'player:start-pip-drag',
  PLAYER_END_PIP_DRAG: 'player:end-pip-drag',
  PLAYER_START_PIP_RESIZE: 'player:start-pip-resize',
  PLAYER_END_PIP_RESIZE: 'player:end-pip-resize',
  PLAYER_GET_STATE: 'player:get-state',
  PLAYER_STATE_EVENT: 'player:state',

  METADATA_ENRICH_LIBRARY: 'metadata:enrich-library',
  METADATA_REFRESH_VIDEO: 'metadata:refresh-video',
  METADATA_SEARCH_MANUAL: 'metadata:search-manual',
  METADATA_APPLY_MATCH: 'metadata:apply-match',
  METADATA_CLEAR_VIDEO: 'metadata:clear-video',
  METADATA_CLEAR_ALL: 'metadata:clear-all',
  METADATA_UPDATE_EPISODE_OVERRIDE: 'metadata:update-episode-override',
  METADATA_GET_PROGRESS: 'metadata:get-progress',
  METADATA_PROGRESS_EVENT: 'metadata:progress',
} as const;

export interface PlayVideoRequest {
  videoId: number;
  queueVideoIds?: number[];
  playlistId?: number | null;
  restart?: boolean;
  pip?: boolean;
}

export interface ManualMetadataSearchRequest {
  query: string;
  mediaType: DetectedMediaType;
  year?: number | null;
  provider?: MetadataProviderId;
}

export interface ApplyMetadataMatchRequest {
  videoId: number;
  provider: MetadataProviderId;
  externalId: string;
  mediaType: DetectedMediaType;
  season?: number | null;
  episode?: number | null;
  applyToSeriesFolder?: boolean;
  seriesKey?: string | null;
}

export interface PipBoundsPatch {
  dx?: number;
  dy?: number;
  width?: number;
  height?: number;
}

export interface UpdateVideoOrganizationRequest {
  videoId: number;
  detectedType?: DetectedMediaType;
  virtualSeriesTitle?: string | null;
  seasonNumber?: number | null;
  episodeNumber?: number | null;
}

export interface MyVideosApi {
  getAppInfo: () => Promise<AppRuntimeInfo>;
  ping: (nonce: string) => Promise<{ ok: true; nonce: string; timestamp: number }>;
  toggleFullscreen: () => Promise<boolean>;
  isFullscreen: () => Promise<boolean>;

  scanLibrary: () => Promise<ScanProgress>;
  regenerateThumbnails: () => Promise<void>;
  getVideos: (searchQuery?: string) => Promise<VideoRecord[]>;
  browseFolder: (relativePath?: string) => Promise<FolderBrowseResult>;
  getVirtualLibrary: () => Promise<VirtualLibraryOverview>;
  getScanProgress: () => Promise<ScanProgress>;
  onScanProgress: (listener: (progress: ScanProgress) => void) => () => void;
  onLibraryUpdated: (listener: () => void) => () => void;

  getSettings: () => Promise<AppSettings>;
  updateSettings: (patch: SettingsUpdateInput) => Promise<AppSettings>;
  chooseLibraryFolder: () => Promise<{ canceled: boolean; settings: AppSettings }>;

  listProfiles: () => Promise<UserProfile[]>;
  getActiveProfile: () => Promise<UserProfile>;
  switchProfile: (profileId: number) => Promise<UserProfile>;
  createProfile: (input: CreateProfileInput) => Promise<UserProfile>;
  updateProfile: (input: UpdateProfileInput) => Promise<UserProfile>;
  deleteProfile: (profileId: number) => Promise<UserProfile>;

  getContinueWatching: () => Promise<VideoRecord[]>;
  getCompletedVideos: () => Promise<VideoRecord[]>;
  removeFromContinueWatching: (videoId: number) => Promise<void>;
  markVideoRestarted: (videoId: number) => Promise<void>;

  listPlaylists: () => Promise<PlaylistSummary[]>;
  getPlaylistDetail: (playlistId: number) => Promise<PlaylistDetail | null>;
  createPlaylist: (name: string) => Promise<PlaylistSummary>;
  renamePlaylist: (playlistId: number, name: string) => Promise<void>;
  deletePlaylist: (playlistId: number) => Promise<void>;
  addVideosToPlaylist: (playlistId: number, videoIds: number[]) => Promise<void>;
  removePlaylistItem: (playlistId: number, itemId: number) => Promise<void>;
  reorderPlaylistItems: (playlistId: number, orderedItemIds: number[]) => Promise<void>;

  playVideo: (request: PlayVideoRequest) => Promise<PlaybackState>;
  closePlayer: () => Promise<void>;
  togglePause: () => Promise<PlaybackState>;
  seekPlayer: (seconds: number) => Promise<PlaybackState>;
  seekPlayerBy: (deltaSeconds: number) => Promise<PlaybackState>;
  setPlayerVolume: (volume: number) => Promise<PlaybackState>;
  togglePlayerMute: () => Promise<PlaybackState>;
  setPlayerRate: (rate: number) => Promise<PlaybackState>;
  nextVideo: () => Promise<PlaybackState>;
  prevVideo: () => Promise<PlaybackState>;
  restartVideo: () => Promise<PlaybackState>;
  setAudioTrack: (trackId: number) => Promise<PlaybackState>;
  setSubtitleTrack: (subtitleId: number | string | null) => Promise<PlaybackState>;
  pickExternalSubtitle: () => Promise<PlaybackState>;
  rescanSubtitles: () => Promise<PlaybackState>;
  refreshTracks: () => Promise<PlaybackState>;
  togglePip: () => Promise<PlaybackState>;
  exitPip: () => Promise<PlaybackState>;
  setPipBounds: (patch: PipBoundsPatch) => Promise<void>;
  startPipDrag: () => Promise<void>;
  endPipDrag: () => Promise<{ moved: boolean }>;
  startPipResize: (corner?: 'se' | 'nw') => Promise<void>;
  endPipResize: () => Promise<void>;
  getPlaybackState: () => Promise<PlaybackState>;
  onPlaybackState: (listener: (state: PlaybackState) => void) => () => void;

  enrichMetadata: (forceRefresh?: boolean) => Promise<MetadataEnrichmentProgress>;
  refreshVideoMetadata: (videoId: number) => Promise<MetadataEnrichmentProgress>;
  searchMetadataManual: (request: ManualMetadataSearchRequest) => Promise<{
    candidates: MetadataCandidate[];
    offline: boolean;
    error: string | null;
  }>;
  applyMetadataMatch: (request: ApplyMetadataMatchRequest) => Promise<void>;
  clearVideoMetadata: (videoId: number) => Promise<void>;
  clearAllMetadata: () => Promise<void>;
  updateVideoOrganization: (request: UpdateVideoOrganizationRequest) => Promise<void>;
  getMetadataProgress: () => Promise<MetadataEnrichmentProgress>;
  onMetadataProgress: (listener: (progress: MetadataEnrichmentProgress) => void) => () => void;
}
