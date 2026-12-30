import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type {
  ApplyMetadataMatchRequest,
  ManualMetadataSearchRequest,
  UpdateVideoOrganizationRequest,
} from '../../shared/ipc';
import type {
  DetectedMediaType,
  MetadataCandidate,
  MetadataEnrichmentProgress,
  MetadataProviderId,
  VideoRecord,
} from '../../shared/types';
import { MetadataRepo } from '../db/metadataRepo';
import { SettingsRepo } from '../db/settingsRepo';
import { VideoRepo } from '../db/videoRepo';
import { PathGuard } from '../security/pathGuard';
import { AniListProvider } from './anilistProvider';
import { parseMediaFilename, type ParsedMediaFilename } from './filenameParser';
import { analyzeLibraryHierarchy } from './hierarchyAnalyzer';
import { evaluateMatchCandidates, normalizeTitleForMatch } from './matcher';
import { TmdbProvider } from './tmdbProvider';
import {
  MetadataProviderError,
  isOfflineOrNetworkError,
  type FetchLike,
  type MetadataProvider,
  type ProviderEntityDetail,
} from './types';

function inferImageExtension(urlStr: string): string {
  try {
    const pathname = new URL(urlStr).pathname.toLowerCase();
    const ext = path.extname(pathname);
    if (ext === '.png' || ext === '.webp' || ext === '.jpeg' || ext === '.jpg') {
      return ext;
    }
  } catch {
    // Fallback below
  }
  return '.jpg';
}

interface BatchSeriesResolution {
  decision: 'matched' | 'ambiguous' | 'unmatched' | 'error';
  entityId: number | null;
  provider: MetadataProviderId | null;
  externalId: string | null;
  confidence: number;
  scoredCandidates: MetadataCandidate[];
  errorMessage: string | null;
  isOffline: boolean;
}

export class MetadataManager {
  private readonly settingsRepo: SettingsRepo;
  private readonly videoRepo: VideoRepo;
  private readonly metadataRepo: MetadataRepo;
  private readonly tmdbProvider: TmdbProvider;
  private readonly anilistProvider: AniListProvider;
  private readonly artworkDir: string;
  private readonly fetchFn: FetchLike;
  private readonly onProgressListener?: (progress: MetadataEnrichmentProgress) => void;
  private readonly onLibraryChangedListener?: () => void;

  private enrichmentInFlight: Promise<MetadataEnrichmentProgress> | null = null;
  private progress: MetadataEnrichmentProgress = {
    phase: 'idle',
    processedCount: 0,
    totalCount: 0,
    matchedCount: 0,
    ambiguousCount: 0,
    failedCount: 0,
    currentFile: null,
    offline: false,
    message: null,
  };

  constructor(
    db: DatabaseSync,
    options: {
      artworkDir: string;
      fetchFn?: FetchLike;
      tmdbMinIntervalMs?: number;
      anilistMinIntervalMs?: number;
      onProgress?: (progress: MetadataEnrichmentProgress) => void;
      onLibraryChanged?: () => void;
    }
  ) {
    this.settingsRepo = new SettingsRepo(db);
    this.videoRepo = new VideoRepo(db);
    this.metadataRepo = new MetadataRepo(db);
    this.artworkDir = path.resolve(options.artworkDir);
    this.fetchFn = options.fetchFn ?? ((url, init) => fetch(url, init));
    this.onProgressListener = options.onProgress;
    this.onLibraryChangedListener = options.onLibraryChanged;

    this.tmdbProvider = new TmdbProvider({
      getApiKey: () => this.settingsRepo.getTmdbApiKey(),
      fetchFn: this.fetchFn,
      minIntervalMs: options.tmdbMinIntervalMs,
    });
    this.anilistProvider = new AniListProvider({
      fetchFn: this.fetchFn,
      minIntervalMs: options.anilistMinIntervalMs,
    });
  }

  getProgress(): MetadataEnrichmentProgress {
    return { ...this.progress };
  }

  private emitProgress(patch: Partial<MetadataEnrichmentProgress>): void {
    this.progress = { ...this.progress, ...patch };
    this.onProgressListener?.({ ...this.progress });
  }

  private getProvider(providerId: MetadataProviderId): MetadataProvider {
    return providerId === 'anilist' ? this.anilistProvider : this.tmdbProvider;
  }

  private selectProviderIdForType(mediaType: DetectedMediaType): MetadataProviderId {
    return mediaType === 'anime' ? 'anilist' : 'tmdb';
  }

  private ensureArtworkDir(): void {
    fs.mkdirSync(this.artworkDir, { recursive: true });
  }

  private isReusableLocalFile(localPath: string | null | undefined): localPath is string {
    if (!localPath) return false;
    try {
      if (!PathGuard.isInsideRoot(localPath, this.artworkDir)) return false;
      const stat = fs.statSync(localPath);
      return stat.isFile() && stat.size > 0;
    } catch {
      return false;
    }
  }

  private async downloadArtwork(
    remoteUrl: string | null,
    prefix: 'poster' | 'backdrop' | 'still',
    existingLocalPath: string | null
  ): Promise<string | null> {
    if (this.isReusableLocalFile(existingLocalPath)) {
      return existingLocalPath;
    }
    if (!remoteUrl || (!remoteUrl.startsWith('https://') && !remoteUrl.startsWith('http://'))) {
      return null;
    }

    this.ensureArtworkDir();
    const hash = crypto.createHash('sha256').update(`${prefix}:${remoteUrl}`).digest('hex').slice(0, 24);
    const ext = inferImageExtension(remoteUrl);
    const targetPath = PathGuard.assertInsideRoot(
      path.join(this.artworkDir, `${prefix}-${hash}${ext}`),
      this.artworkDir,
      'artwork'
    );

    if (this.isReusableLocalFile(targetPath)) {
      return targetPath;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
      const res = await this.fetchFn(remoteUrl, {
        method: 'GET',
        signal: controller.signal,
      });
      if (!res.ok || !res.arrayBuffer) {
        return null;
      }
      const buffer = Buffer.from(await res.arrayBuffer());
      if (buffer.byteLength === 0) {
        return null;
      }
      const tmpPath = `${targetPath}.tmp-${process.pid}`;
      PathGuard.assertInsideRoot(tmpPath, this.artworkDir, 'artwork tmp');
      fs.writeFileSync(tmpPath, buffer);
      fs.renameSync(tmpPath, targetPath);
      return targetPath;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  private async fetchAndPersistEntity(
    provider: MetadataProvider,
    externalId: string,
    mediaType: DetectedMediaType
  ): Promise<{ entityId: number; detail: ProviderEntityDetail }> {
    const detail = await provider.getEntityDetail(externalId, mediaType);
    const existing = this.metadataRepo.findEntity(detail.provider, detail.externalId, detail.mediaType);

    const posterLocalPath = await this.downloadArtwork(
      detail.posterUrl,
      'poster',
      existing?.poster_local_path ?? null
    );
    const backdropLocalPath = await this.downloadArtwork(
      detail.backdropUrl,
      'backdrop',
      existing?.backdrop_local_path ?? null
    );

    const entityId = this.metadataRepo.upsertEntity({
      provider: detail.provider,
      externalId: detail.externalId,
      mediaType: detail.mediaType,
      officialTitle: detail.officialTitle,
      alternativeTitles: detail.alternativeTitles,
      releaseYear: detail.releaseYear,
      synopsis: detail.synopsis,
      genres: detail.genres,
      runtimeMinutes: detail.runtimeMinutes,
      rating: detail.rating,
      cast: detail.cast,
      totalEpisodes: detail.totalEpisodes,
      seasonCount: detail.seasonCount,
      posterUrl: detail.posterUrl,
      posterLocalPath,
      backdropUrl: detail.backdropUrl,
      backdropLocalPath,
      attributionText: detail.attributionText,
    });

    return { entityId, detail };
  }

  private async ensureEpisodePersisted(
    provider: MetadataProvider,
    entityId: number,
    externalId: string,
    mediaType: DetectedMediaType,
    season: number | null,
    episode: number | null,
    episodeCache: Map<string, number | null>
  ): Promise<number | null> {
    if (mediaType === 'movie' || episode === null || season === null) {
      return null;
    }
    const cacheKey = `${entityId}:${season}:${episode}`;
    if (episodeCache.has(cacheKey)) {
      return episodeCache.get(cacheKey) ?? null;
    }

    const existingEp = this.metadataRepo.findEpisode(entityId, season, episode);
    if (existingEp && existingEp.episode_title) {
      // Ensure cached still file still exists if needed, or return existing
      if (!existingEp.still_local_path && existingEp.still_url) {
        const downloaded = await this.downloadArtwork(existingEp.still_url, 'still', null);
        if (downloaded) {
          this.metadataRepo.upsertEpisode({
            entityId,
            seasonNumber: season,
            episodeNumber: episode,
            episodeTitle: existingEp.episode_title,
            synopsis: existingEp.synopsis,
            airDate: existingEp.air_date,
            stillUrl: existingEp.still_url,
            stillLocalPath: downloaded,
          });
        }
      }
      episodeCache.set(cacheKey, existingEp.id);
      return existingEp.id;
    }

    if (!provider.getEpisodeDetail) {
      episodeCache.set(cacheKey, existingEp?.id ?? null);
      return existingEp?.id ?? null;
    }

    try {
      const epDetail = await provider.getEpisodeDetail(externalId, mediaType, season, episode);
      if (!epDetail) {
        episodeCache.set(cacheKey, existingEp?.id ?? null);
        return existingEp?.id ?? null;
      }
      const stillLocalPath = await this.downloadArtwork(
        epDetail.stillUrl,
        'still',
        existingEp?.still_local_path ?? null
      );
      const epId = this.metadataRepo.upsertEpisode({
        entityId,
        seasonNumber: epDetail.seasonNumber,
        episodeNumber: epDetail.episodeNumber,
        episodeTitle: epDetail.episodeTitle,
        synopsis: epDetail.synopsis,
        airDate: epDetail.airDate,
        stillUrl: epDetail.stillUrl,
        stillLocalPath,
      });
      episodeCache.set(cacheKey, epId);
      return epId;
    } catch {
      episodeCache.set(cacheKey, existingEp?.id ?? null);
      return existingEp?.id ?? null;
    }
  }

  private buildSeriesCacheKey(
    providerId: MetadataProviderId,
    virtualSeriesKey: string | null,
    primaryTitle: string,
    detectedType: DetectedMediaType,
    year: number | null
  ): string {
    if (virtualSeriesKey) {
      return `${providerId}|series|${virtualSeriesKey}`;
    }
    return `${providerId}|${detectedType}|${normalizeTitleForMatch(primaryTitle)}|${year ?? ''}`;
  }

  async enrichLibrary(forceRefresh = false): Promise<MetadataEnrichmentProgress> {
    if (this.enrichmentInFlight) {
      return this.enrichmentInFlight;
    }

    this.enrichmentInFlight = this.runEnrichBatch(null, forceRefresh).finally(() => {
      this.enrichmentInFlight = null;
    });
    return this.enrichmentInFlight;
  }

  async refreshVideo(videoId: number): Promise<MetadataEnrichmentProgress> {
    if (this.enrichmentInFlight) {
      return this.enrichmentInFlight;
    }
    this.enrichmentInFlight = this.runEnrichBatch(videoId, true).finally(() => {
      this.enrichmentInFlight = null;
    });
    return this.enrichmentInFlight;
  }

  private async runEnrichBatch(
    onlyVideoId: number | null,
    forceRefresh: boolean
  ): Promise<MetadataEnrichmentProgress> {
    const allVideos = this.videoRepo.listVideos();
    const hierarchyMap = analyzeLibraryHierarchy(allVideos);
    this.metadataRepo.syncVirtualStructure(hierarchyMap);

    const refreshedVideos = this.videoRepo.listVideos();
    const candidatesToProcess =
      onlyVideoId !== null
        ? refreshedVideos.filter((v) => v.id === onlyVideoId)
        : refreshedVideos.filter((v) => {
            if (forceRefresh) return true;
            const status = v.enriched?.matchStatus;
            if (!status || status === 'unmatched' || status === 'failed') return true;
            return false;
          });

    this.emitProgress({
      phase: 'enriching',
      processedCount: 0,
      totalCount: candidatesToProcess.length,
      matchedCount: 0,
      ambiguousCount: 0,
      failedCount: 0,
      currentFile: null,
      offline: false,
      message:
        candidatesToProcess.length === 0
          ? 'All library videos already have metadata.'
          : 'Identifying series, seasons, movies, and retrieving metadata...',
    });

    if (candidatesToProcess.length === 0) {
      this.emitProgress({
        phase: 'complete',
        message: 'Metadata is up to date.',
      });
      return this.getProgress();
    }

    const seriesCache = new Map<string, BatchSeriesResolution>();
    const episodeCache = new Map<string, number | null>();
    const offlineProviders = new Set<MetadataProviderId>();

    let processedCount = 0;
    let matchedCount = 0;
    let ambiguousCount = 0;
    let failedCount = 0;
    let sawOffline = false;
    let missingTmdbKeyCount = 0;

    for (const video of candidatesToProcess) {
      this.emitProgress({ currentFile: video.fileName });

      const analyzed = hierarchyMap.get(video.id);
      const isOverride = video.enriched?.isManualOverride === true;
      const effectiveType = isOverride
        ? video.enriched!.detectedType
        : analyzed?.detectedType ?? video.enriched?.detectedType ?? 'movie';
      const primaryTitle =
        (isOverride ? video.enriched!.virtualSeriesTitle || video.enriched!.parsedTitle : analyzed?.primaryTitle) ??
        video.enriched?.parsedTitle ??
        video.title;
      const filenameTitle = analyzed?.filenameTitle ?? video.enriched?.filenameTitle ?? primaryTitle;
      const virtualSeriesKey =
        effectiveType === 'movie'
          ? null
          : (isOverride ? video.enriched!.virtualSeriesKey : analyzed?.virtualSeriesKey) ??
            `${effectiveType}:${normalizeTitleForMatch(primaryTitle)}`;
      const virtualSeriesTitle =
        effectiveType === 'movie'
          ? null
          : (isOverride ? video.enriched!.virtualSeriesTitle : analyzed?.virtualSeriesTitle) ??
            primaryTitle;
      const effectiveYear = analyzed?.year ?? video.enriched?.parsedYear ?? null;
      const effectiveSeason = isOverride
        ? video.enriched!.parsedSeason
        : analyzed?.seasonNumber ?? video.enriched?.parsedSeason ?? (effectiveType !== 'movie' ? 1 : null);
      const effectiveEpisode = isOverride
        ? video.enriched!.parsedEpisode
        : analyzed?.episodeNumber ?? null;

      const parsedForScoring: ParsedMediaFilename = {
        rawFileName: video.fileName,
        parsedTitle: primaryTitle,
        year: effectiveYear,
        season: effectiveSeason,
        episode: effectiveEpisode,
        detectedType: effectiveType,
        releaseGroup: analyzed?.fileParsed.releaseGroup ?? null,
        seriesFolderHint: virtualSeriesTitle,
      };
      const alternateTitles =
        filenameTitle &&
        normalizeTitleForMatch(filenameTitle) !== normalizeTitleForMatch(primaryTitle)
          ? [filenameTitle]
          : [];

      const existingLink = this.metadataRepo.getVideoLink(video.id);

      // Preserve user's manual selection during single-video refresh by re-fetching its chosen entity directly
      if (
        onlyVideoId !== null &&
        existingLink &&
        (existingLink.matchStatus === 'manual' || existingLink.matchStatus === 'matched') &&
        existingLink.entityId !== null
      ) {
        const entity = this.metadataRepo.findEntityById(existingLink.entityId);
        if (entity) {
          const provider = this.getProvider(entity.provider);
          if (!offlineProviders.has(provider.id)) {
            try {
              const { entityId } = await this.fetchAndPersistEntity(
                provider,
                entity.external_id,
                entity.media_type
              );
              const epId = await this.ensureEpisodePersisted(
                provider,
                entityId,
                entity.external_id,
                entity.media_type,
                effectiveSeason,
                effectiveEpisode,
                episodeCache
              );
              this.metadataRepo.upsertVideoLink({
                videoId: video.id,
                parsedTitle: primaryTitle,
                detectedType: effectiveType,
                virtualSeriesKey,
                virtualSeriesTitle,
                filenameTitle,
                isManualOverride: isOverride,
                parsedYear: effectiveYear,
                parsedSeason: effectiveSeason,
                parsedEpisode: effectiveEpisode,
                matchStatus: existingLink.matchStatus,
                provider: entity.provider,
                entityId,
                episodeId: epId,
                confidence: existingLink.matchStatus === 'manual' ? 1 : 0.95,
                candidates: [],
                lastError: null,
              });
              matchedCount++;
              processedCount++;
              this.emitProgress({ processedCount, matchedCount });
              continue;
            } catch (err) {
              const isOffline =
                isOfflineOrNetworkError(err) ||
                (err instanceof MetadataProviderError && err.code === 'OFFLINE');
              if (isOffline) {
                offlineProviders.add(provider.id);
                sawOffline = true;
              }
              processedCount++;
              matchedCount++;
              this.emitProgress({
                processedCount,
                matchedCount,
                offline: sawOffline,
                message: sawOffline
                  ? 'Offline: using previously cached metadata.'
                  : err instanceof Error
                    ? err.message
                    : 'Refresh failed; kept cached metadata.',
              });
              continue;
            }
          }
        }
      }

      const providerId = this.selectProviderIdForType(effectiveType);
      const provider = this.getProvider(providerId);
      const cacheKey = this.buildSeriesCacheKey(
        providerId,
        virtualSeriesKey,
        primaryTitle,
        effectiveType,
        effectiveYear
      );

      let resolution = seriesCache.get(cacheKey);
      if (!resolution) {
        if (offlineProviders.has(providerId)) {
          resolution = {
            decision: 'error',
            entityId: null,
            provider: providerId,
            externalId: null,
            confidence: 0,
            scoredCandidates: [],
            errorMessage: 'Offline: metadata provider unreachable.',
            isOffline: true,
          };
        } else {
          try {
            let rawCandidates = await provider.search(
              primaryTitle,
              effectiveType,
              effectiveYear
            );
            let evaluation = evaluateMatchCandidates(
              parsedForScoring,
              rawCandidates,
              alternateTitles
            );

            // If primary folder title didn't yield a confident match and filename provides a distinct clue,
            // combine searches across both folder name and filename (Requirement #10).
            if (
              evaluation.decision !== 'matched' &&
              alternateTitles.length > 0 &&
              (evaluation.scoredCandidates[0]?.confidence ?? 0) < 0.78
            ) {
              const altCandidates = await provider.search(
                alternateTitles[0],
                effectiveType,
                effectiveYear
              );
              rawCandidates = [...rawCandidates, ...altCandidates];
              evaluation = evaluateMatchCandidates(
                parsedForScoring,
                rawCandidates,
                alternateTitles
              );
            }

            if (evaluation.decision === 'matched' && evaluation.selected) {
              const { entityId } = await this.fetchAndPersistEntity(
                provider,
                evaluation.selected.externalId,
                evaluation.selected.mediaType
              );
              resolution = {
                decision: 'matched',
                entityId,
                provider: providerId,
                externalId: evaluation.selected.externalId,
                confidence: evaluation.selected.confidence,
                scoredCandidates: evaluation.scoredCandidates,
                errorMessage: null,
                isOffline: false,
              };
            } else if (evaluation.decision === 'ambiguous') {
              resolution = {
                decision: 'ambiguous',
                entityId: null,
                provider: providerId,
                externalId: null,
                confidence: evaluation.scoredCandidates[0]?.confidence ?? 0,
                scoredCandidates: evaluation.scoredCandidates,
                errorMessage: evaluation.reason,
                isOffline: false,
              };
            } else {
              resolution = {
                decision: 'unmatched',
                entityId: null,
                provider: providerId,
                externalId: null,
                confidence: evaluation.scoredCandidates[0]?.confidence ?? 0,
                scoredCandidates: evaluation.scoredCandidates,
                errorMessage: evaluation.reason,
                isOffline: false,
              };
            }
          } catch (err) {
            const isOffline =
              isOfflineOrNetworkError(err) ||
              (err instanceof MetadataProviderError && err.code === 'OFFLINE');
            if (isOffline) {
              offlineProviders.add(providerId);
              sawOffline = true;
            }
            if (err instanceof MetadataProviderError && err.code === 'API_KEY_MISSING') {
              missingTmdbKeyCount++;
            }
            resolution = {
              decision: 'error',
              entityId: null,
              provider: providerId,
              externalId: null,
              confidence: 0,
              scoredCandidates: [],
              errorMessage: err instanceof Error ? err.message : String(err),
              isOffline,
            };
          }
          seriesCache.set(cacheKey, resolution);
        }
      }

      if (resolution.decision === 'matched' && resolution.entityId !== null && resolution.externalId) {
        const entity = this.metadataRepo.findEntityById(resolution.entityId);
        const targetType = entity?.media_type ?? effectiveType;
        const seasonForLookup =
          effectiveSeason ?? (targetType !== 'movie' && effectiveEpisode !== null ? 1 : null);
        const episodeId = await this.ensureEpisodePersisted(
          provider,
          resolution.entityId,
          resolution.externalId,
          targetType,
          seasonForLookup,
          effectiveEpisode,
          episodeCache
        );
        this.metadataRepo.upsertVideoLink({
          videoId: video.id,
          parsedTitle: primaryTitle,
          detectedType: effectiveType,
          virtualSeriesKey,
          virtualSeriesTitle,
          filenameTitle,
          isManualOverride: isOverride,
          parsedYear: effectiveYear,
          parsedSeason: effectiveSeason,
          parsedEpisode: effectiveEpisode,
          matchStatus: 'matched',
          provider: resolution.provider,
          entityId: resolution.entityId,
          episodeId,
          confidence: resolution.confidence,
          candidates: resolution.scoredCandidates,
          lastError: null,
        });
        matchedCount++;
      } else if (resolution.decision === 'ambiguous') {
        this.metadataRepo.upsertVideoLink({
          videoId: video.id,
          parsedTitle: primaryTitle,
          detectedType: effectiveType,
          virtualSeriesKey,
          virtualSeriesTitle,
          filenameTitle,
          isManualOverride: isOverride,
          parsedYear: effectiveYear,
          parsedSeason: effectiveSeason,
          parsedEpisode: effectiveEpisode,
          matchStatus: 'ambiguous',
          provider: resolution.provider,
          entityId: existingLink?.entityId ?? null,
          episodeId: existingLink?.episodeId ?? null,
          confidence: resolution.confidence,
          candidates: resolution.scoredCandidates,
          lastError: resolution.errorMessage,
        });
        ambiguousCount++;
      } else if (resolution.isOffline && existingLink?.entityId) {
        matchedCount++;
      } else {
        this.metadataRepo.upsertVideoLink({
          videoId: video.id,
          parsedTitle: primaryTitle,
          detectedType: effectiveType,
          virtualSeriesKey,
          virtualSeriesTitle,
          filenameTitle,
          isManualOverride: isOverride,
          parsedYear: effectiveYear,
          parsedSeason: effectiveSeason,
          parsedEpisode: effectiveEpisode,
          matchStatus: resolution.decision === 'error' ? 'failed' : 'unmatched',
          provider: resolution.provider,
          entityId: existingLink?.entityId ?? null,
          episodeId: existingLink?.episodeId ?? null,
          confidence: resolution.confidence,
          candidates: resolution.scoredCandidates,
          lastError: resolution.errorMessage,
        });
        failedCount++;
      }

      processedCount++;
      this.emitProgress({
        processedCount,
        matchedCount,
        ambiguousCount,
        failedCount,
        offline: sawOffline,
      });
    }

    let summaryMessage: string;
    if (sawOffline) {
      summaryMessage = `Offline: network unavailable (${matchedCount} using/kept cache, ${failedCount} pending internet).`;
    } else if (missingTmdbKeyCount > 0) {
      summaryMessage = `Matched ${matchedCount}, needs review ${ambiguousCount}. Add a TMDB API key in Settings to enrich movies & TV shows.`;
    } else {
      summaryMessage = `Enrichment complete: ${matchedCount} matched, ${ambiguousCount} need review, ${failedCount} unmatched.`;
    }

    this.onLibraryChangedListener?.();

    const finalProgressPatch: MetadataEnrichmentProgress = {
      phase: 'complete',
      processedCount,
      totalCount: candidatesToProcess.length,
      matchedCount,
      ambiguousCount,
      failedCount,
      currentFile: null,
      offline: sawOffline,
      message: summaryMessage,
    };
    this.emitProgress(finalProgressPatch);
    return this.getProgress();
  }

  async searchManual(request: ManualMetadataSearchRequest): Promise<{
    candidates: MetadataCandidate[];
    offline: boolean;
    error: string | null;
  }> {
    const providerId = request.provider ?? this.selectProviderIdForType(request.mediaType);
    const provider = this.getProvider(providerId);
    const parsedForScore: ParsedMediaFilename = {
      rawFileName: request.query,
      parsedTitle: request.query.trim(),
      year: request.year ?? null,
      season: null,
      episode: null,
      detectedType: request.mediaType,
      releaseGroup: null,
      seriesFolderHint: null,
    };

    try {
      const raw = await provider.search(request.query, request.mediaType, request.year);
      const evaluation = evaluateMatchCandidates(parsedForScore, raw);
      return {
        candidates: evaluation.scoredCandidates,
        offline: false,
        error: null,
      };
    } catch (err) {
      const offline =
        isOfflineOrNetworkError(err) ||
        (err instanceof MetadataProviderError && err.code === 'OFFLINE');
      return {
        candidates: [],
        offline,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async applyManualMatch(request: ApplyMetadataMatchRequest): Promise<void> {
    const video = this.videoRepo.getById(request.videoId);
    if (!video) {
      throw new Error(`Video #${request.videoId} not found.`);
    }

    const provider = this.getProvider(request.provider);
    const { entityId } = await this.fetchAndPersistEntity(
      provider,
      request.externalId,
      request.mediaType
    );

    const allVideos = this.videoRepo.listVideos();
    const hierarchyMap = analyzeLibraryHierarchy(allVideos);
    const primaryAnalyzed = hierarchyMap.get(video.id);
    const parsedPrimary = parseMediaFilename(video.fileName, video.relativeFolder);
    const targets: VideoRecord[] = [video];

    const targetSeriesKey =
      request.seriesKey ?? video.enriched?.virtualSeriesKey ?? primaryAnalyzed?.virtualSeriesKey ?? null;

    if ((request.applyToSeriesFolder || targetSeriesKey) && request.mediaType !== 'movie') {
      const targetNormTitle = normalizeTitleForMatch(
        primaryAnalyzed?.primaryTitle ?? parsedPrimary.parsedTitle
      );
      for (const candidateVideo of allVideos) {
        if (candidateVideo.id === video.id) continue;
        const candAnalyzed = hierarchyMap.get(candidateVideo.id);
        const candSeriesKey =
          candidateVideo.enriched?.virtualSeriesKey ?? candAnalyzed?.virtualSeriesKey ?? null;
        const sameSeriesKey =
          targetSeriesKey !== null && candSeriesKey !== null && candSeriesKey === targetSeriesKey;
        const sameNonEmptyFolder =
          video.relativeFolder !== '' && candidateVideo.relativeFolder === video.relativeFolder;
        const sameSeriesTitle =
          candAnalyzed &&
          candAnalyzed.detectedType !== 'movie' &&
          normalizeTitleForMatch(candAnalyzed.primaryTitle) === targetNormTitle;
        if (sameSeriesKey || sameNonEmptyFolder || sameSeriesTitle) {
          targets.push(candidateVideo);
        }
      }
    }

    const episodeCache = new Map<string, number | null>();
    for (const target of targets) {
      const candAnalyzed = hierarchyMap.get(target.id);
      const parsed =
        target.id === video.id
          ? parsedPrimary
          : parseMediaFilename(target.fileName, target.relativeFolder);
      const isOverride = target.enriched?.isManualOverride === true;

      const season =
        target.id === video.id && request.season !== undefined && request.season !== null
          ? request.season
          : isOverride
            ? target.enriched!.parsedSeason
            : candAnalyzed?.seasonNumber ?? parsed.season ?? (request.mediaType !== 'movie' ? 1 : null);
      const episode =
        target.id === video.id && request.episode !== undefined && request.episode !== null
          ? request.episode
          : isOverride
            ? target.enriched!.parsedEpisode
            : candAnalyzed?.episodeNumber ?? parsed.episode;

      const episodeId = await this.ensureEpisodePersisted(
        provider,
        entityId,
        request.externalId,
        request.mediaType,
        season,
        episode,
        episodeCache
      );

      const resolvedSeriesTitle =
        request.mediaType === 'movie'
          ? null
          : target.enriched?.virtualSeriesTitle ?? candAnalyzed?.virtualSeriesTitle ?? parsed.parsedTitle;
      const resolvedSeriesKey =
        request.mediaType === 'movie' || !resolvedSeriesTitle
          ? null
          : `${request.mediaType}:${normalizeTitleForMatch(resolvedSeriesTitle)}`;

      this.metadataRepo.upsertVideoLink({
        videoId: target.id,
        parsedTitle: resolvedSeriesTitle ?? candAnalyzed?.primaryTitle ?? parsed.parsedTitle,
        detectedType: request.mediaType,
        virtualSeriesKey: resolvedSeriesKey,
        virtualSeriesTitle: resolvedSeriesTitle,
        filenameTitle: candAnalyzed?.filenameTitle ?? parsed.parsedTitle,
        isManualOverride: isOverride,
        parsedYear: candAnalyzed?.year ?? parsed.year,
        parsedSeason: season,
        parsedEpisode: episode,
        matchStatus: 'manual',
        provider: request.provider,
        entityId,
        episodeId,
        confidence: 1,
        candidates: [],
        lastError: null,
      });
    }

    this.onLibraryChangedListener?.();
  }

  updateVideoOrganization(request: UpdateVideoOrganizationRequest): void {
    this.metadataRepo.updateEpisodeOverride(request);
    this.onLibraryChangedListener?.();
  }

  clearVideoMetadata(videoId: number): void {
    this.metadataRepo.clearVideoMetadata(videoId);
    this.cleanupUnreferencedArtworkFiles();
    this.onLibraryChangedListener?.();
  }

  clearAllMetadata(): void {
    this.metadataRepo.clearAllMetadata();
    this.cleanupUnreferencedArtworkFiles();
    this.emitProgress({
      phase: 'idle',
      processedCount: 0,
      totalCount: 0,
      matchedCount: 0,
      ambiguousCount: 0,
      failedCount: 0,
      currentFile: null,
      offline: false,
      message: 'All cached metadata cleared. Local video files and watch history preserved.',
    });
    this.onLibraryChangedListener?.();
  }

  private cleanupUnreferencedArtworkFiles(): void {
    if (!fs.existsSync(this.artworkDir)) return;
    const referenced = this.metadataRepo.listReferencedArtworkFiles();
    try {
      const files = fs.readdirSync(this.artworkDir);
      for (const file of files) {
        if (!referenced.has(file.toLowerCase())) {
          const full = PathGuard.assertInsideRoot(
            path.join(this.artworkDir, file),
            this.artworkDir,
            'artwork cleanup'
          );
          try {
            fs.unlinkSync(full);
          } catch {
            // Ignore locked files
          }
        }
      }
    } catch {
      // Ignore cleanup read errors
    }
  }
}
