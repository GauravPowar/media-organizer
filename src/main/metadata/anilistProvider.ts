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

const ANILIST_ENDPOINT = 'https://graphql.anilist.co';

const ANILIST_SEARCH_QUERY = `
query SearchAnime($search: String!, $perPage: Int!) {
  Page(page: 1, perPage: $perPage) {
    media(search: $search, type: ANIME, sort: [SEARCH_MATCH, POPULARITY_DESC]) {
      id
      title {
        romaji
        english
        native
      }
      synonyms
      description(asHtml: false)
      seasonYear
      startDate {
        year
      }
      averageScore
      episodes
      coverImage {
        extraLarge
        large
      }
      bannerImage
    }
  }
}
`;

const ANILIST_DETAIL_QUERY = `
query GetAnimeDetail($id: Int!) {
  Media(id: $id, type: ANIME) {
    id
    title {
      romaji
      english
      native
    }
    synonyms
    description(asHtml: false)
    seasonYear
    startDate {
      year
    }
    genres
    duration
    averageScore
    episodes
    coverImage {
      extraLarge
      large
    }
    bannerImage
    characters(sort: [ROLE, RELEVANCE], page: 1, perPage: 8) {
      nodes {
        name {
          full
        }
      }
    }
    streamingEpisodes {
      title
      thumbnail
    }
  }
}
`;

interface AniListMediaRaw {
  id: number;
  title?: {
    romaji?: string | null;
    english?: string | null;
    native?: string | null;
  } | null;
  synonyms?: Array<string | null> | null;
  description?: string | null;
  seasonYear?: number | null;
  startDate?: { year?: number | null } | null;
  genres?: Array<string | null> | null;
  duration?: number | null;
  averageScore?: number | null;
  episodes?: number | null;
  coverImage?: {
    extraLarge?: string | null;
    large?: string | null;
  } | null;
  bannerImage?: string | null;
  characters?: {
    nodes?: Array<{ name?: { full?: string | null } | null } | null> | null;
  } | null;
  streamingEpisodes?: Array<{
    title?: string | null;
    thumbnail?: string | null;
  } | null> | null;
}

function cleanSynopsis(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return cleaned || null;
}

function extractTitles(media: AniListMediaRaw): {
  officialTitle: string;
  alternativeTitles: string[];
} {
  const english = media.title?.english?.trim() || null;
  const romaji = media.title?.romaji?.trim() || null;
  const nat = media.title?.native?.trim() || null;
  const officialTitle = english || romaji || nat || `AniList #${media.id}`;

  const seen = new Set<string>([officialTitle.toLowerCase()]);
  const alt: string[] = [];
  for (const cand of [romaji, english, nat, ...(media.synonyms ?? [])]) {
    const t = cand?.trim();
    if (t && !seen.has(t.toLowerCase())) {
      seen.add(t.toLowerCase());
      alt.push(t);
    }
  }
  return { officialTitle, alternativeTitles: alt };
}

export class AniListProvider implements MetadataProvider {
  readonly id = 'anilist' as const;
  private readonly fetchFn: FetchLike;
  private readonly minIntervalMs: number;
  private lastRequestAt = 0;
  private readonly streamingEpisodesCache = new Map<
    string,
    Array<{ title: string; thumbnail: string | null }>
  >();

  constructor(options: { fetchFn?: FetchLike; minIntervalMs?: number } = {}) {
    this.fetchFn = options.fetchFn ?? ((url, init) => fetch(url, init));
    this.minIntervalMs = options.minIntervalMs ?? 650;
  }

  private async throttle(): Promise<void> {
    if (this.minIntervalMs <= 0) return;
    const elapsed = Date.now() - this.lastRequestAt;
    if (elapsed < this.minIntervalMs) {
      await new Promise((r) => setTimeout(r, this.minIntervalMs - elapsed));
    }
    this.lastRequestAt = Date.now();
  }

  private async queryGraphQL<T>(query: string, variables: Record<string, unknown>, retry = true): Promise<T> {
    await this.throttle();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
      const res = await this.fetchFn(ANILIST_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ query, variables }),
        signal: controller.signal,
      });

      if (res.status === 429) {
        if (retry) {
          const retryAfter = Number.parseInt(res.headers?.get('Retry-After') ?? '2', 10);
          const delay = Number.isFinite(retryAfter) ? Math.min(5000, Math.max(500, retryAfter * 1000)) : 2000;
          await new Promise((r) => setTimeout(r, delay));
          return this.queryGraphQL<T>(query, variables, false);
        }
        throw new MetadataProviderError('RATE_LIMITED', 'AniList API rate limit reached.', 'anilist');
      }

      if (!res.ok) {
        throw new MetadataProviderError(
          'HTTP_ERROR',
          `AniList request failed with HTTP ${res.status}.`,
          'anilist'
        );
      }

      const payload = (await res.json()) as {
        data?: T;
        errors?: Array<{ message?: string }>;
      };
      if (payload.errors?.length && !payload.data) {
        throw new MetadataProviderError(
          'HTTP_ERROR',
          payload.errors[0]?.message || 'AniList GraphQL error.',
          'anilist'
        );
      }
      if (!payload.data) {
        throw new MetadataProviderError('NOT_FOUND', 'Empty AniList response.', 'anilist');
      }
      return payload.data;
    } catch (err) {
      if (err instanceof MetadataProviderError) throw err;
      if (isOfflineOrNetworkError(err)) {
        throw new MetadataProviderError(
          'OFFLINE',
          'Unable to reach AniList. Check your internet connection.',
          'anilist'
        );
      }
      throw new MetadataProviderError(
        'HTTP_ERROR',
        err instanceof Error ? err.message : String(err),
        'anilist'
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async search(
    query: string,
    _mediaType: DetectedMediaType,
    _year?: number | null
  ): Promise<MetadataCandidate[]> {
    const cleanQuery = query.trim();
    if (!cleanQuery) return [];

    const data = await this.queryGraphQL<{
      Page?: { media?: AniListMediaRaw[] | null } | null;
    }>(ANILIST_SEARCH_QUERY, { search: cleanQuery, perPage: 8 });

    const items = data.Page?.media ?? [];
    return items.map((item) => {
      const { officialTitle, alternativeTitles } = extractTitles(item);
      return {
        provider: 'anilist',
        externalId: String(item.id),
        mediaType: 'anime',
        title: officialTitle,
        alternativeTitles,
        releaseYear: item.seasonYear ?? item.startDate?.year ?? null,
        synopsis: cleanSynopsis(item.description),
        posterRemoteUrl: item.coverImage?.extraLarge || item.coverImage?.large || null,
        backdropRemoteUrl: item.bannerImage || null,
        rating:
          item.averageScore !== null && item.averageScore !== undefined
            ? Number((item.averageScore / 10).toFixed(1))
            : null,
        confidence: 0,
      };
    });
  }

  async getEntityDetail(
    externalId: string,
    _mediaType: DetectedMediaType
  ): Promise<ProviderEntityDetail> {
    const numericId = Number.parseInt(externalId, 10);
    if (!Number.isFinite(numericId)) {
      throw new MetadataProviderError('NOT_FOUND', `Invalid AniList ID: ${externalId}`, 'anilist');
    }

    const data = await this.queryGraphQL<{ Media?: AniListMediaRaw | null }>(
      ANILIST_DETAIL_QUERY,
      { id: numericId }
    );

    const media = data.Media;
    if (!media) {
      throw new MetadataProviderError('NOT_FOUND', `AniList entry ${externalId} not found.`, 'anilist');
    }

    const { officialTitle, alternativeTitles } = extractTitles(media);
    const cast = (media.characters?.nodes ?? [])
      .map((n) => n?.name?.full?.trim())
      .filter((name): name is string => Boolean(name));

    const streaming = (media.streamingEpisodes ?? [])
      .map((ep) => ({
        title: ep?.title?.trim() ?? '',
        thumbnail: ep?.thumbnail?.trim() || null,
      }))
      .filter((ep) => ep.title.length > 0);
    this.streamingEpisodesCache.set(String(media.id), streaming);

    return {
      provider: 'anilist',
      externalId: String(media.id),
      mediaType: 'anime',
      officialTitle,
      alternativeTitles,
      releaseYear: media.seasonYear ?? media.startDate?.year ?? null,
      synopsis: cleanSynopsis(media.description),
      genres: (media.genres ?? []).filter((g): g is string => Boolean(g?.trim())),
      runtimeMinutes: media.duration ?? null,
      rating:
        media.averageScore !== null && media.averageScore !== undefined
          ? Number((media.averageScore / 10).toFixed(1))
          : null,
      cast,
      totalEpisodes: media.episodes ?? null,
      seasonCount: 1,
      posterUrl: media.coverImage?.extraLarge || media.coverImage?.large || null,
      backdropUrl: media.bannerImage || null,
      attributionText: METADATA_ATTRIBUTIONS.anilist,
    };
  }

  async getEpisodeDetail(
    externalId: string,
    _mediaType: DetectedMediaType,
    seasonNumber: number,
    episodeNumber: number
  ): Promise<ProviderEpisodeDetail | null> {
    let streaming = this.streamingEpisodesCache.get(externalId);
    if (!streaming) {
      try {
        await this.getEntityDetail(externalId, 'anime');
        streaming = this.streamingEpisodesCache.get(externalId);
      } catch {
        return null;
      }
    }
    if (!streaming || streaming.length === 0) return null;

    // Look for "Episode <N>" match in streamingEpisodes titles
    const matchRe = new RegExp(`\\bEpisode\\s+0*${episodeNumber}\\b(?:\\s*[-–:]\\s*(.+))?`, 'i');
    for (const ep of streaming) {
      const m = matchRe.exec(ep.title);
      if (m) {
        return {
          seasonNumber,
          episodeNumber,
          episodeTitle: (m[1] || ep.title).trim(),
          synopsis: null,
          airDate: null,
          stillUrl: ep.thumbnail,
        };
      }
    }

    return null;
  }
}
