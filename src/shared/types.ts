export type NavSection =
  | 'home'
  | 'library'
  | 'continue-watching'
  | 'playlists'
  | 'settings';

export type AccentColorId = 'red' | 'blue' | 'emerald' | 'amber' | 'violet';
export type CardDensity = 'compact' | 'comfortable' | 'large';
export type AvatarStyleId =
  | 'classic-smile'
  | 'sunglasses'
  | 'visor'
  | 'whiskers'
  | 'robot'
  | 'bolt'
  | 'star'
  | 'minimal';
export type AudioLanguagePreference =
  | 'default'
  | 'en'
  | 'ja'
  | 'hi'
  | 'ko'
  | 'zh'
  | 'es'
  | 'fr'
  | 'de';

export interface UserProfile {
  id: number;
  name: string;
  avatarStyle: AvatarStyleId;
  avatarColor: string;
  isKids: boolean;
  preferredAudioLang: AudioLanguagePreference;
  autoLoadSubtitles: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface CreateProfileInput {
  name: string;
  avatarStyle: AvatarStyleId;
  avatarColor: string;
  isKids?: boolean;
  preferredAudioLang?: AudioLanguagePreference;
  autoLoadSubtitles?: boolean;
}

export interface UpdateProfileInput {
  id: number;
  name?: string;
  avatarStyle?: AvatarStyleId;
  avatarColor?: string;
  isKids?: boolean;
  preferredAudioLang?: AudioLanguagePreference;
  autoLoadSubtitles?: boolean;
}

export interface UiPreferences {
  showFileInfoTags: boolean;
  showDurationBadges: boolean;
  showCardActionBar: boolean;
  showMediaTypeBadges: boolean;
  showRatingsAndYear: boolean;
  accentColor: AccentColorId;
  cardDensity: CardDensity;
}

export type MetadataProviderId = 'tmdb' | 'anilist';
export type DetectedMediaType = 'movie' | 'tv' | 'anime';
export type MetadataMatchStatus =
  | 'unmatched'
  | 'matched'
  | 'ambiguous'
  | 'failed'
  | 'manual';

export interface MetadataCandidate {
  provider: MetadataProviderId;
  externalId: string;
  mediaType: DetectedMediaType;
  title: string;
  alternativeTitles: string[];
  releaseYear: number | null;
  synopsis: string | null;
  posterRemoteUrl: string | null;
  backdropRemoteUrl: string | null;
  rating: number | null;
  confidence: number;
}

export interface EnrichedVideoMetadata {
  matchStatus: MetadataMatchStatus;
  detectedType: DetectedMediaType;
  virtualSeriesKey: string | null;
  virtualSeriesTitle: string | null;
  filenameTitle: string | null;
  isManualOverride: boolean;
  parsedTitle: string;
  parsedYear: number | null;
  parsedSeason: number | null;
  parsedEpisode: number | null;
  provider: MetadataProviderId | null;
  externalId: string | null;
  confidence: number;
  officialTitle: string | null;
  alternativeTitles: string[];
  releaseYear: number | null;
  synopsis: string | null;
  genres: string[];
  runtimeMinutes: number | null;
  rating: number | null;
  cast: string[];
  totalEpisodes: number | null;
  seasonCount: number | null;
  posterUrl: string | null;
  backdropUrl: string | null;
  episodeTitle: string | null;
  episodeSynopsis: string | null;
  episodeAirDate: string | null;
  episodeStillUrl: string | null;
  attributionText: string | null;
  lastRefreshedAt: number | null;
  lastError: string | null;
  candidates: MetadataCandidate[];
}

export interface VirtualSeasonGroup {
  seasonNumber: number;
  label: string;
  episodes: VideoRecord[];
  unnumberedCount: number;
}

export interface VirtualSeriesSummary {
  seriesKey: string;
  title: string;
  folderTitle: string;
  mediaType: 'anime' | 'tv';
  posterUrl: string | null;
  backdropUrl: string | null;
  synopsis: string | null;
  genres: string[];
  rating: number | null;
  releaseYear: number | null;
  cast: string[];
  provider: MetadataProviderId | null;
  matchStatus: MetadataMatchStatus;
  attributionText: string | null;
  episodeCount: number;
  seasonCount: number;
  unnumberedCount: number;
  representativeVideoId: number;
  resumeVideo: VideoRecord | null;
  seasons: VirtualSeasonGroup[];
  candidates: MetadataCandidate[];
  lastError: string | null;
}

export interface VirtualLibraryOverview {
  continueWatching: VideoRecord[];
  animeSeries: VirtualSeriesSummary[];
  tvSeries: VirtualSeriesSummary[];
  movies: VideoRecord[];
}

export interface AppRuntimeInfo {
  appName: string;
  appVersion: string;
  electronVersion: string;
  chromeVersion: string;
  nodeVersion: string;
  platform: string;
  arch: string;
  libraryRoot: string;
  libraryRootExists: boolean;
  userDataPath: string;
  isPackaged: boolean;
  contextIsolated: boolean;
}

export interface VideoRecord {
  id: number;
  filePath: string;
  fileName: string;
  title: string;
  extension: string;
  parentFolder: string;
  relativeFolder: string;
  fileSize: number;
  modifiedMs: number;
  durationSeconds: number;
  width: number;
  height: number;
  videoCodec: string | null;
  audioCodec: string | null;
  thumbnailPath: string | null;
  thumbnailUrl: string | null;
  thumbnailStatus: 'pending' | 'ready' | 'failed';
  metadataStatus: 'pending' | 'ready' | 'failed';
  isAvailable: boolean;
  discoveredAt: number;
  updatedAt: number;
  positionSeconds: number;
  progressPercent: number;
  completed: boolean;
  lastWatchedAt: number | null;
  enriched?: EnrichedVideoMetadata | null;
}

export interface SubtitleTrack {
  id: number | string;
  label: string;
  language?: string;
  source: 'embedded' | 'external';
  filePath?: string;
}

export interface AudioTrack {
  id: number;
  label: string;
  language?: string;
}

export interface PlaybackState {
  isOpen: boolean;
  video: VideoRecord | null;
  isPlaying: boolean;
  isPaused: boolean;
  positionSeconds: number;
  durationSeconds: number;
  volume: number;
  isMuted: boolean;
  rate: number;
  isFullscreen: boolean;
  isPip: boolean;
  audioTracks: AudioTrack[];
  activeAudioTrackId: number | null;
  subtitleTracks: SubtitleTrack[];
  activeSubtitleId: number | string | null;
  queue: VideoRecord[];
  queueIndex: number;
  playlistId: number | null;
  error: string | null;
}

export interface PlaylistSummary {
  id: number;
  name: string;
  itemCount: number;
  totalDurationSeconds: number;
  previewThumbnailUrl: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface PlaylistDetail extends PlaylistSummary {
  items: PlaylistItemRecord[];
}

export interface PlaylistItemRecord {
  itemId: number;
  playlistId: number;
  sortOrder: number;
  addedAt: number;
  video: VideoRecord;
}

export interface ScanProgress {
  phase: 'idle' | 'scanning' | 'probing' | 'thumbnails' | 'complete' | 'error';
  discoveredCount: number;
  addedCount: number;
  removedCount: number;
  probedCount: number;
  probeTotal: number;
  thumbnailCount: number;
  thumbnailTotal: number;
  currentFile: string | null;
  message: string | null;
}

export interface MetadataEnrichmentProgress {
  phase: 'idle' | 'enriching' | 'complete' | 'error';
  processedCount: number;
  totalCount: number;
  matchedCount: number;
  ambiguousCount: number;
  failedCount: number;
  currentFile: string | null;
  offline: boolean;
  message: string | null;
}

export interface AppSettings {
  libraryRoot: string;
  autoScanOnLaunch: boolean;
  autoLoadSubtitles: boolean;
  askProfileOnLaunch: boolean;
  activeProfileId: number;
  showFileInfoTags: boolean;
  showDurationBadges: boolean;
  showCardActionBar: boolean;
  showMediaTypeBadges: boolean;
  showRatingsAndYear: boolean;
  accentColor: AccentColorId;
  cardDensity: CardDensity;
  defaultVolume: number;
  defaultRate: number;
  resumeThresholdSeconds: number;
  completionThresholdPercent: number;
  hasTmdbApiKey: boolean;
  tmdbApiKeyMasked: string | null;
}

export interface SettingsUpdateInput {
  autoScanOnLaunch?: boolean;
  autoLoadSubtitles?: boolean;
  askProfileOnLaunch?: boolean;
  showFileInfoTags?: boolean;
  showDurationBadges?: boolean;
  showCardActionBar?: boolean;
  showMediaTypeBadges?: boolean;
  showRatingsAndYear?: boolean;
  accentColor?: AccentColorId;
  cardDensity?: CardDensity;
  defaultVolume?: number;
  defaultRate?: number;
  resumeThresholdSeconds?: number;
  completionThresholdPercent?: number;
  tmdbApiKey?: string | null;
}

export interface FolderEntry {
  name: string;
  relativePath: string;
  videoCount: number;
}

export interface FolderBrowseResult {
  libraryRoot: string;
  currentRelativePath: string;
  breadcrumbs: Array<{ name: string; relativePath: string }>;
  subfolders: FolderEntry[];
  videos: VideoRecord[];
}
