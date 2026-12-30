import type { DetectedMediaType, MetadataCandidate } from '../../shared/types';
import {
  METADATA_ATTRIBUTIONS,
  MetadataProviderError,
  isOfflineOrNetworkError,
  type FetchLike,
  type MetadataProvider,
  type ProviderEntityDetail,
  type ProviderEpisodeDetail,
} from './types';

const TMDB_API_BASE = 'https://api.themoviedb.org/3';
const TMDB_POSTER_BASE = 'https://image.tmdb.org/t/p/w500';
const TMDB_BACKDROP_BASE = 'https://image.tmdb.org/t/p/w1280';
const TMDB_STILL_BASE = 'https://image.tmdb.org/t/p/w780';

function tmdbImageUrl(base: string, imagePath: string | null | undefined): string | null {
  if (!imagePath || !imagePath.trim()) return null;
  return `${base}${imagePath.startsWith('/') ? '' : '/'}${imagePath.trim()}`;
}

function parseYear(dateStr: string | null | undefined): number | null {
  if (!dateStr) return null;
  const m = /^(\d{4})/.exec(dateStr.trim());
  if (!m) return null;
  const yr = Number.parseInt(m[1], 10);
  return Number.isFinite(yr) ? yr : null;
}

interface TmdbSearchItem {
  id: number;
  title?: string;
  original_title?: string;
  name?: string;
  original_name?: string;
  release_date?: string;
  first_air_date?: string;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  vote_average?: number;
}

interface TmdbDetailRaw extends TmdbSearchItem {
  genres?: Array<{ name?: string }>;
  runtime?: number | null;
  episode_run_time?: number[];
  number_of_episodes?: number | null;
  number_of_seasons?: number | null;
  credits?: {
    cast?: Array<{ name?: string }>;
  };
  alternative_titles?: {
    titles?: Array<{ title?: string }>;
    results?: Array<{ title?: string }>;
  };
}

interface TmdbEpisodeRaw {
  name?: string;
  overview?: string;
  air_date?: string | null;
  still_path?: string | null;
}

export class TmdbProvider implements MetadataProvider {
  readonly id = 'tmdb' as const;
  private readonly getApiKey: () => string | null;
  private readonly fetchFn: FetchLike;
  private readonly minIntervalMs: number;
  private lastRequestAt = 0;

  constructor(options: {
    getApiKey: () => string | null;
    fetchFn?: FetchLike;
    minIntervalMs?: number;
  }) {
    this.getApiKey = options.getApiKey;
    this.fetchFn = options.fetchFn ?? ((url, init) => fetch(url, init));
    this.minIntervalMs = options.minIntervalMs ?? 120;
  }

  private async throttle(): Promise<void> {
    if (this.minIntervalMs <= 0) return;
    const elapsed = Date.now() - this.lastRequestAt;
    if (elapsed < this.minIntervalMs) {
      await new Promise((r) => setTimeout(r, this.minIntervalMs - elapsed));
    }
    this.lastRequestAt = Date.now();
  }

  private async requestJson<T>(
    apiPath: string,
    params: Record<string, string | number | boolean | undefined> = {},
    retry = true
  ): Promise<T> {
    const key = this.getApiKey()?.trim() || '';
    if (!key) {
      throw new MetadataProviderError(
        'API_KEY_MISSING',
        'TMDB API key is not configured. Add a TMDB API key in Settings -> Metadata.',
        'tmdb'
      );
    }

    await this.throttle();

    const isBearerToken = key.startsWith('eyJ') || key.length > 48;
    const searchParams = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined) {
        searchParams.set(k, String(v));
      }
    }
    if (!isBearerToken) {
      searchParams.set('api_key', key);
    }

    const qs = searchParams.toString();
    const url = `${TMDB_API_BASE}${apiPath}${qs ? `?${qs}` : ''}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
      const headers: Record<string, string> = {
        Accept: 'application/json',
      };
      if (isBearerToken) {
        headers.Authorization = `Bearer ${key}`;
      }

      const res = await this.fetchFn(url, {
        method: 'GET',
        headers,
        signal: controller.signal,
      });

      if (res.status === 401 || res.status === 403) {
        throw new MetadataProviderError(
          'API_KEY_INVALID',
          'TMDB API key was rejected (HTTP 401/403). Please verify your TMDB key in Settings.',
          'tmdb'
        );
      }

      if (res.status === 404) {
        throw new MetadataProviderError('NOT_FOUND', `TMDB resource not found: ${apiPath}`, 'tmdb');
      }

      if (res.status === 429) {
        if (retry) {
          const retryAfter = Number.parseInt(res.headers?.get('Retry-After') ?? '2', 10);
          const delay = Number.isFinite(retryAfter) ? Math.min(5000, Math.max(400, retryAfter * 1000)) : 1500;
          await new Promise((r) => setTimeout(r, delay));
          return this.requestJson<T>(apiPath, params, false);
        }
        throw new MetadataProviderError('RATE_LIMITED', 'TMDB rate limit exceeded.', 'tmdb');
      }

      if (!res.ok) {
        throw new MetadataProviderError(
          'HTTP_ERROR',
          `TMDB request failed with HTTP ${res.status}.`,
          'tmdb'
        );
      }

      return (await res.json()) as T;
    } catch (err) {
      if (err instanceof MetadataProviderError) throw err;
      if (isOfflineOrNetworkError(err)) {
        throw new MetadataProviderError(
          'OFFLINE',
          'Unable to reach TMDB. Check your internet connection.',
          'tmdb'
        );
      }
      throw new MetadataProviderError(
        'HTTP_ERROR',
        err instanceof Error ? err.message : String(err),
        'tmdb'
      );
    } finally {
      clearTimeout(timer);
    }
  }

  private mapCandidate(item: TmdbSearchItem, mediaType: DetectedMediaType): MetadataCandidate {
    const title = (item.title || item.name || item.original_title || item.original_name || '').trim();
    const altSet = new Set<string>();
    const alts: string[] = [];
    for (const candidateTitle of [item.original_title, item.original_name]) {
      const clean = candidateTitle?.trim();
      if (clean && clean.toLowerCase() !== title.toLowerCase() && !altSet.has(clean.toLowerCase())) {
        altSet.add(clean.toLowerCase());
        alts.push(clean);
      }
    }

    return {
      provider: 'tmdb',
      externalId: String(item.id),
      mediaType,
      title: title || `TMDB #${item.id}`,
      alternativeTitles: alts,
      releaseYear: parseYear(item.release_date || item.first_air_date),
      synopsis: item.overview?.trim() || null,
      posterRemoteUrl: tmdbImageUrl(TMDB_POSTER_BASE, item.poster_path),
      backdropRemoteUrl: tmdbImageUrl(TMDB_BACKDROP_BASE, item.backdrop_path),
      rating:
        typeof item.vote_average === 'number' && item.vote_average > 0
          ? Number(item.vote_average.toFixed(1))
          : null,
      confidence: 0,
    };
  }

  async search(
    query: string,
    mediaType: DetectedMediaType,
    year?: number | null
  ): Promise<MetadataCandidate[]> {
    const cleanQuery = query.trim();
    if (!cleanQuery) return [];

    const endpoint = mediaType === 'movie' ? '/search/movie' : '/search/tv';
    const yearParamKey = mediaType === 'movie' ? 'year' : 'first_air_date_year';

    const params: Record<string, string | number | boolean | undefined> = {
      query: cleanQuery,
      include_adult: false,
      page: 1,
    };
    if (year !== null && year !== undefined) {
      params[yearParamKey] = year;
    }

    let payload = await this.requestJson<{ results?: TmdbSearchItem[] }>(endpoint, params);
    let results = payload.results ?? [];

    // Retry without year filter if exact-year filter returned 0 results
    if (results.length === 0 && year !== null && year !== undefined) {
      payload = await this.requestJson<{ results?: TmdbSearchItem[] }>(endpoint, {
        query: cleanQuery,
        include_adult: false,
        page: 1,
      });
      results = payload.results ?? [];
    }

    const mappedType: DetectedMediaType = mediaType === 'movie' ? 'movie' : 'tv';
    return results.slice(0, 8).map((item) => this.mapCandidate(item, mappedType));
  }

  async getEntityDetail(
    externalId: string,
    mediaType: DetectedMediaType
  ): Promise<ProviderEntityDetail> {
    const tmdbType: DetectedMediaType = mediaType === 'movie' ? 'movie' : 'tv';
    const endpoint = tmdbType === 'movie' ? `/movie/${externalId}` : `/tv/${externalId}`;
    const raw = await this.requestJson<TmdbDetailRaw>(endpoint, {
      append_to_response: 'credits,alternative_titles',
    });

    const officialTitle =
      (raw.title || raw.name || raw.original_title || raw.original_name || '').trim() ||
      `TMDB #${externalId}`;

    const seenAlts = new Set<string>([officialTitle.toLowerCase()]);
    const alternativeTitles: string[] = [];
    const altRaw = [
      raw.original_title,
      raw.original_name,
      ...(raw.alternative_titles?.titles ?? []).map((t) => t.title),
      ...(raw.alternative_titles?.results ?? []).map((t) => t.title),
    ];
    for (const t of altRaw) {
      const clean = t?.trim();
      if (clean && !seenAlts.has(clean.toLowerCase())) {
        seenAlts.add(clean.toLowerCase());
        alternativeTitles.push(clean);
        if (alternativeTitles.length >= 10) break;
      }
    }

    const cast = (raw.credits?.cast ?? [])
      .map((c) => c.name?.trim())
      .filter((n): n is string => Boolean(n))
      .slice(0, 10);

    const genres = (raw.genres ?? [])
      .map((g) => g.name?.trim())
      .filter((n): n is string => Boolean(n));

    const runtimeMinutes =
      tmdbType === 'movie'
        ? raw.runtime ?? null
        : raw.episode_run_time && raw.episode_run_time.length > 0
          ? raw.episode_run_time[0]
          : null;

    return {
      provider: 'tmdb',
      externalId: String(raw.id),
      mediaType: tmdbType,
      officialTitle,
      alternativeTitles,
      releaseYear: parseYear(raw.release_date || raw.first_air_date),
      synopsis: raw.overview?.trim() || null,
      genres,
      runtimeMinutes,
      rating:
        typeof raw.vote_average === 'number' && raw.vote_average > 0
          ? Number(raw.vote_average.toFixed(1))
          : null,
      cast,
      totalEpisodes: raw.number_of_episodes ?? null,
      seasonCount: raw.number_of_seasons ?? null,
      posterUrl: tmdbImageUrl(TMDB_POSTER_BASE, raw.poster_path),
      backdropUrl: tmdbImageUrl(TMDB_BACKDROP_BASE, raw.backdrop_path),
      attributionText: METADATA_ATTRIBUTIONS.tmdb,
    };
  }

  async getEpisodeDetail(
    externalId: string,
    mediaType: DetectedMediaType,
    seasonNumber: number,
    episodeNumber: number
  ): Promise<ProviderEpisodeDetail | null> {
    if (mediaType === 'movie') return null;
    try {
      const ep = await this.requestJson<TmdbEpisodeRaw>(
        `/tv/${externalId}/season/${seasonNumber}/episode/${episodeNumber}`
      );
      return {
        seasonNumber,
        episodeNumber,
        episodeTitle: ep.name?.trim() || null,
        synopsis: ep.overview?.trim() || null,
        airDate: ep.air_date?.trim() || null,
        stillUrl: tmdbImageUrl(TMDB_STILL_BASE, ep.still_path),
      };
    } catch (err) {
      if (err instanceof MetadataProviderError && err.code === 'NOT_FOUND') {
        return null;
      }
      throw err;
    }
  }
}
