import type {
  DetectedMediaType,
  MetadataCandidate,
  MetadataProviderId,
} from '../../shared/types';

export interface FetchResponseLike {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
  arrayBuffer?: () => Promise<ArrayBuffer>;
  headers?: {
    get(name: string): string | null;
  };
}

export type FetchLike = (url: string, init?: RequestInit) => Promise<FetchResponseLike>;

export interface ProviderEntityDetail {
  provider: MetadataProviderId;
  externalId: string;
  mediaType: DetectedMediaType;
  officialTitle: string;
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
  attributionText: string;
}

export interface ProviderEpisodeDetail {
  seasonNumber: number;
  episodeNumber: number;
  episodeTitle: string | null;
  synopsis: string | null;
  airDate: string | null;
  stillUrl: string | null;
}

export type MetadataProviderErrorCode =
  | 'OFFLINE'
  | 'API_KEY_MISSING'
  | 'API_KEY_INVALID'
  | 'RATE_LIMITED'
  | 'HTTP_ERROR'
  | 'NOT_FOUND';

export class MetadataProviderError extends Error {
  constructor(
    public readonly code: MetadataProviderErrorCode,
    message: string,
    public readonly provider?: MetadataProviderId
  ) {
    super(message);
    this.name = 'MetadataProviderError';
  }
}

export function isOfflineOrNetworkError(error: unknown): boolean {
  if (error instanceof MetadataProviderError) {
    return error.code === 'OFFLINE';
  }
  const msg = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  const causeCode =
    error &&
    typeof error === 'object' &&
    'cause' in error &&
    error.cause &&
    typeof error.cause === 'object' &&
    'code' in error.cause
      ? String((error.cause as { code?: unknown }).code ?? '')
      : '';
  const combined = `${msg} ${causeCode}`;
  return /ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH|ERR_INTERNET_DISCONNECTED|fetch failed|networkerror|aborted|timeout/i.test(
    combined
  );
}

export const METADATA_ATTRIBUTIONS = {
  tmdb: 'Metadata and artwork provided by TMDB (themoviedb.org). This product uses the TMDB API but is not endorsed or certified by TMDB.',
  anilist: 'Anime metadata provided by AniList (anilist.co).',
} as const;

export interface MetadataProvider {
  readonly id: MetadataProviderId;
  search(
    query: string,
    mediaType: DetectedMediaType,
    year?: number | null
  ): Promise<MetadataCandidate[]>;
  getEntityDetail(
    externalId: string,
    mediaType: DetectedMediaType
  ): Promise<ProviderEntityDetail>;
  getEpisodeDetail?(
    externalId: string,
    mediaType: DetectedMediaType,
    seasonNumber: number,
    episodeNumber: number
  ): Promise<ProviderEpisodeDetail | null>;
}
