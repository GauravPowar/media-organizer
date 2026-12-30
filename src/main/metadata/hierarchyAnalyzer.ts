import type {
  DetectedMediaType,
  VideoRecord,
  VirtualLibraryOverview,
  VirtualSeasonGroup,
  VirtualSeriesSummary,
} from '../../shared/types';
import { parseMediaFilename, type ParsedMediaFilename } from './filenameParser';
import { normalizeTitleForMatch } from './matcher';

export type CategoryHint = 'anime' | 'tv' | 'movie' | 'generic';

const CATEGORY_FOLDER_MAP = new Map<string, CategoryHint>([
  ['anime', 'anime'],
  ['animes', 'anime'],
  ['anime series', 'anime'],
  ['anime shows', 'anime'],
  ['donghua', 'anime'],
  ['tv', 'tv'],
  ['tv show', 'tv'],
  ['tv shows', 'tv'],
  ['tv-shows', 'tv'],
  ['tv series', 'tv'],
  ['series', 'tv'],
  ['shows', 'tv'],
  ['kdrama', 'tv'],
  ['k-drama', 'tv'],
  ['cdrama', 'tv'],
  ['c-drama', 'tv'],
  ['dramas', 'tv'],
  ['movies', 'movie'],
  ['movie', 'movie'],
  ['films', 'movie'],
  ['film', 'movie'],
  ['cinema', 'movie'],
  ['videos', 'generic'],
  ['downloads', 'generic'],
  ['new', 'generic'],
  ['media', 'generic'],
  ['misc', 'generic'],
  ['duplicates', 'generic'],
  ['duplicate', 'generic'],
  ['backup', 'generic'],
  ['backups', 'generic'],
  ['unsorted', 'generic'],
  ['temp', 'generic'],
  ['staging', 'generic'],
  ['inbox', 'generic'],
]);

const GENERIC_MOVIE_FILENAMES = new Set([
  'movie',
  'film',
  'video',
  'feature',
  'main',
  'part1',
  'cd1',
  'disc1',
  'bdmv',
  'index',
]);

const SEASON_FOLDER_RE = /^(?:season|series|s)[\s._-]*0*(\d{1,3})$/i;
const SPECIALS_FOLDER_RE = /^(?:specials?|extras?|ova|ovas|bonus)$/i;

export function getCategoryHintForFolder(folderName: string): CategoryHint | null {
  const key = folderName.trim().toLowerCase().replace(/[\s_]+/g, ' ');
  return CATEGORY_FOLDER_MAP.get(key) ?? null;
}

export function isCategoryFolder(folderName: string): boolean {
  return getCategoryHintForFolder(folderName) !== null;
}

function stripTrailingBracketBlocks(raw: string): string {
  let s = raw.trim();
  let prev = '';
  while (s !== prev) {
    prev = s;
    s = s.replace(/\s*(?:\[[^\]]*\]|\([^)]*\))\s*$/g, '').trim();
  }
  return s;
}

/**
 * Recognizes season folders such as:
 * "Season 1", "Season 01", "Season 001", "S01", "S1", "Season 2", "Season 04",
 * and normalizes all leading-zero variants to the same integer season number.
 */
export function parseSeasonFolderNumber(folderName: string): number | null {
  const trimmed = stripTrailingBracketBlocks(folderName);
  const seasonMatch = SEASON_FOLDER_RE.exec(trimmed);
  if (seasonMatch) {
    const num = Number.parseInt(seasonMatch[1], 10);
    return Number.isFinite(num) ? num : null;
  }
  if (SPECIALS_FOLDER_RE.test(trimmed)) {
    return 0;
  }
  return null;
}

function cleanSeriesOrMovieFolderTitle(rawFolderName: string): {
  title: string;
  year: number | null;
} {
  let work = rawFolderName.trim();
  let year: number | null = null;

  // Strip leading release group tags [Kayoanime]
  work = work.replace(/^\[[^\]]+\]\s*/, '').trim();

  // Extract explicit year in [2025] or (2025)
  work = work.replace(/[\[(](19\d{2}|20[0-3]\d)[\])]/g, (_full, yStr: string) => {
    const y = Number.parseInt(yStr, 10);
    if (y >= 1920 && y <= 2035) {
      year = y;
    }
    return ' ';
  });

  // Strip bracketed/parenthesized technical tags & trailing season tag if inside folder name
  work = work
    .replace(/\[[^\]]+\]/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[._]+/g, ' ')
    .replace(/\b(?:480p|720p|1080p|2160p|4k|web-dl|webrip|bluray|hevc|x265|x264|10bit)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return { title: work || rawFolderName.trim(), year };
}

export interface LibraryHierarchyInput {
  id: number;
  fileName: string;
  relativeFolder: string;
}

export interface AnalyzedVideoHierarchy {
  videoId: number;
  detectedType: DetectedMediaType;
  primaryTitle: string;
  filenameTitle: string;
  virtualSeriesKey: string | null;
  virtualSeriesTitle: string | null;
  year: number | null;
  seasonNumber: number | null;
  episodeNumber: number | null;
  isUnnumberedEpisode: boolean;
  fileParsed: ParsedMediaFilename;
}

interface IntermediatePathParse {
  video: LibraryHierarchyInput;
  fileParsed: ParsedMediaFilename;
  categoryType: 'anime' | 'tv' | 'movie' | null;
  remainingSegments: string[];
  seasonIdx: number;
  folderSeason: number | null;
  seriesFolderSegment: string | null;
  treeKey: string | null;
}

export function analyzeLibraryHierarchy(
  videos: LibraryHierarchyInput[]
): Map<number, AnalyzedVideoHierarchy> {
  const intermediates: IntermediatePathParse[] = [];
  const treeStats = new Map<
    string,
    {
      count: number;
      hasSeasonFolder: boolean;
      hasEpisodeMarkers: boolean;
      hasAnimeSignal: boolean;
    }
  >();

  for (const video of videos) {
    const fileParsed = parseMediaFilename(video.fileName, video.relativeFolder);
    const segments = (video.relativeFolder || '')
      .split(/[\\/]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && s !== '.');

    let catEnd = 0;
    let categoryType: 'anime' | 'tv' | 'movie' | null = null;
    while (catEnd < segments.length) {
      const hint = getCategoryHintForFolder(segments[catEnd]);
      if (!hint) break;
      if (hint !== 'generic') {
        categoryType = hint;
      }
      catEnd++;
    }

    const remainingSegments = segments.slice(catEnd);
    let seasonIdx = -1;
    let folderSeason: number | null = null;
    for (let i = 0; i < remainingSegments.length; i++) {
      const sNum = parseSeasonFolderNumber(remainingSegments[i]);
      if (sNum !== null) {
        seasonIdx = i;
        folderSeason = sNum;
        break;
      }
    }

    let seriesFolderSegment: string | null = null;
    let treeKey: string | null = null;

    if (seasonIdx > 0) {
      // e.g., Blue Lock / Season 1 / [Wrapper] -> series folder is segments before seasonIdx
      seriesFolderSegment = remainingSegments[seasonIdx - 1];
      const pathSegments = [
        ...segments.slice(0, catEnd).map((s) => s.toLowerCase()),
        ...remainingSegments.slice(0, seasonIdx).map((s) => s.toLowerCase()),
      ];
      treeKey = pathSegments.join('\\');
    } else if (remainingSegments.length > 0) {
      // e.g., Chillin' in My 30s / ep01.mkv OR Put Your Head On My Shoulder / EP01.mp4 OR Inception (2010) / movie.mkv
      seriesFolderSegment = remainingSegments[0];
      const pathSegments = [
        ...segments.slice(0, catEnd).map((s) => s.toLowerCase()),
        remainingSegments[0].toLowerCase(),
      ];
      treeKey = pathSegments.join('\\');
    }

    intermediates.push({
      video,
      fileParsed,
      categoryType,
      remainingSegments,
      seasonIdx,
      folderSeason,
      seriesFolderSegment,
      treeKey,
    });

    if (treeKey) {
      const stat = treeStats.get(treeKey) ?? {
        count: 0,
        hasSeasonFolder: false,
        hasEpisodeMarkers: false,
        hasAnimeSignal: false,
      };
      stat.count++;
      if (seasonIdx > 0) {
        stat.hasSeasonFolder = true;
      }
      if (fileParsed.episode !== null || fileParsed.season !== null) {
        stat.hasEpisodeMarkers = true;
      }
      if (fileParsed.detectedType === 'anime' || categoryType === 'anime') {
        stat.hasAnimeSignal = true;
      }
      treeStats.set(treeKey, stat);
    }
  }

  const results = new Map<number, AnalyzedVideoHierarchy>();

  for (const item of intermediates) {
    const { video, fileParsed, categoryType, folderSeason, seriesFolderSegment, treeKey } = item;
    const filenameTitle = fileParsed.parsedTitle;

    // Case 1: Loose file directly in root E:\Media or directly inside a category folder (Anime\, Movies\, TV Shows\)
    if (!seriesFolderSegment || !treeKey) {
      const hasEpisodeMarker = fileParsed.episode !== null || fileParsed.season !== null;
      if (hasEpisodeMarker && categoryType !== 'movie') {
        const detectedType: DetectedMediaType =
          categoryType === 'anime' || fileParsed.detectedType === 'anime' ? 'anime' : 'tv';
        const norm = normalizeTitleForMatch(filenameTitle) || filenameTitle.toLowerCase();
        results.set(video.id, {
          videoId: video.id,
          detectedType,
          primaryTitle: filenameTitle,
          filenameTitle,
          virtualSeriesKey: `${detectedType}:${norm}`,
          virtualSeriesTitle: filenameTitle,
          year: fileParsed.year,
          seasonNumber: fileParsed.season ?? 1,
          episodeNumber: fileParsed.episode,
          isUnnumberedEpisode: fileParsed.episode === null,
          fileParsed,
        });
      } else {
        results.set(video.id, {
          videoId: video.id,
          detectedType: 'movie',
          primaryTitle: filenameTitle,
          filenameTitle,
          virtualSeriesKey: null,
          virtualSeriesTitle: null,
          year: fileParsed.year,
          seasonNumber: null,
          episodeNumber: null,
          isUnnumberedEpisode: false,
          fileParsed,
        });
      }
      continue;
    }

    // Case 2: Video resides inside a non-category folder (possibly with Season folders or direct episodes or single movie)
    const stat = treeStats.get(treeKey)!;
    const cleanedFolder = cleanSeriesOrMovieFolderTitle(seriesFolderSegment);

    const isSeriesFolder =
      stat.hasSeasonFolder ||
      stat.count > 1 ||
      stat.hasEpisodeMarkers ||
      categoryType === 'tv';

    if (!isSeriesFolder) {
      // Single-file folder with no season folders and no episode markers -> Movie folder containing a single movie
      const useFolderTitle =
        GENERIC_MOVIE_FILENAMES.has(filenameTitle.toLowerCase()) ||
        filenameTitle.length < 2;
      const primaryMovieTitle = useFolderTitle ? cleanedFolder.title : filenameTitle;
      const resolvedYear = fileParsed.year ?? cleanedFolder.year;

      results.set(video.id, {
        videoId: video.id,
        detectedType: 'movie',
        primaryTitle: primaryMovieTitle,
        filenameTitle,
        virtualSeriesKey: null,
        virtualSeriesTitle: null,
        year: resolvedYear,
        seasonNumber: null,
        episodeNumber: null,
        isUnnumberedEpisode: false,
        fileParsed,
      });
      continue;
    }

    // Series (Anime or TV Show):
    // Requirement #1: Treat parent series folder as primary title when it clearly identifies a TV show or anime
    const detectedType: DetectedMediaType =
      categoryType === 'anime' || stat.hasAnimeSignal
        ? 'anime'
        : categoryType === 'tv'
          ? 'tv'
          : fileParsed.detectedType === 'anime'
            ? 'anime'
            : 'tv';

    // Only use filename show title over folder if folder is a generic bucket OR contains just a single
    // non-season-folder episode whose filename explicitly names an unrelated series.
    const folderNormTokens = new Set(
      normalizeTitleForMatch(cleanedFolder.title)
        .split(' ')
        .filter(Boolean)
    );
    const fileNormTokens = normalizeTitleForMatch(filenameTitle)
      .split(' ')
      .filter(Boolean);
    const hasTokenOverlap = fileNormTokens.some((t) => folderNormTokens.has(t));
    const preferFilenameOverUnrelatedFolder =
      !stat.hasSeasonFolder &&
      stat.count === 1 &&
      fileParsed.episode !== null &&
      fileNormTokens.length > 0 &&
      !hasTokenOverlap &&
      normalizeTitleForMatch(filenameTitle) !== normalizeTitleForMatch(cleanedFolder.title);

    const seriesTitle =
      cleanedFolder.title &&
      !isCategoryFolder(cleanedFolder.title) &&
      !preferFilenameOverUnrelatedFolder
        ? cleanedFolder.title
        : filenameTitle;

    // Requirement #3 & #4 & #5: Normalized integer season (Season 01 === Season 1 === 1; direct episodes default to Season 1)
    const seasonNumber =
      folderSeason !== null ? folderSeason : fileParsed.season ?? 1;
    const episodeNumber = fileParsed.episode;
    const seriesNormKey = normalizeTitleForMatch(seriesTitle) || seriesTitle.toLowerCase();

    results.set(video.id, {
      videoId: video.id,
      detectedType,
      primaryTitle: seriesTitle,
      filenameTitle,
      virtualSeriesKey: `${detectedType}:${seriesNormKey}`,
      virtualSeriesTitle: seriesTitle,
      year: cleanedFolder.year ?? fileParsed.year,
      seasonNumber,
      episodeNumber,
      isUnnumberedEpisode: episodeNumber === null,
      fileParsed,
    });
  }

  return results;
}

export function formatSeasonLabel(seasonNumber: number): string {
  if (seasonNumber === 0) return 'Specials';
  return `Season ${seasonNumber}`;
}

export function buildVirtualLibraryOverview(
  allVideos: VideoRecord[],
  continueWatching: VideoRecord[]
): VirtualLibraryOverview {
  const analyzed = analyzeLibraryHierarchy(allVideos);
  const seriesMap = new Map<
    string,
    {
      mediaType: 'anime' | 'tv';
      folderTitle: string;
      episodes: VideoRecord[];
    }
  >();
  const movies: VideoRecord[] = [];

  for (const video of allVideos) {
    const fallback = analyzed.get(video.id);
    const enriched = video.enriched;

    const detectedType = enriched?.detectedType ?? fallback?.detectedType ?? 'movie';
    const seriesKey =
      enriched?.virtualSeriesKey ??
      (detectedType !== 'movie' ? fallback?.virtualSeriesKey ?? null : null);

    if (detectedType === 'movie' || !seriesKey) {
      movies.push(video);
      continue;
    }

    const folderTitle =
      enriched?.virtualSeriesTitle ??
      fallback?.virtualSeriesTitle ??
      enriched?.parsedTitle ??
      fallback?.primaryTitle ??
      video.title;

    let entry = seriesMap.get(seriesKey);
    if (!entry) {
      entry = {
        mediaType: detectedType === 'anime' ? 'anime' : 'tv',
        folderTitle,
        episodes: [],
      };
      seriesMap.set(seriesKey, entry);
    }
    entry.episodes.push(video);
  }

  const animeSeries: VirtualSeriesSummary[] = [];
  const tvSeries: VirtualSeriesSummary[] = [];

  for (const [seriesKey, group] of seriesMap.entries()) {
    const fallbackFirst = analyzed.get(group.episodes[0].id);

    // Pick best representative enriched video (prefer matched/manual with artwork & highest confidence)
    const sortedReps = [...group.episodes].sort((a, b) => {
      const aMatched =
        a.enriched?.matchStatus === 'manual'
          ? 3
          : a.enriched?.matchStatus === 'matched'
            ? 2
            : a.enriched?.matchStatus === 'ambiguous'
              ? 1
              : 0;
      const bMatched =
        b.enriched?.matchStatus === 'manual'
          ? 3
          : b.enriched?.matchStatus === 'matched'
            ? 2
            : b.enriched?.matchStatus === 'ambiguous'
              ? 1
              : 0;
      if (aMatched !== bMatched) return bMatched - aMatched;
      const aHasPoster = a.enriched?.posterUrl ? 1 : 0;
      const bHasPoster = b.enriched?.posterUrl ? 1 : 0;
      if (aHasPoster !== bHasPoster) return bHasPoster - aHasPoster;
      return (b.enriched?.confidence ?? 0) - (a.enriched?.confidence ?? 0);
    });
    const rep = sortedReps[0];
    const repEnriched = rep.enriched;

    const seasonBuckets = new Map<number, VideoRecord[]>();
    let totalUnnumbered = 0;

    for (const ep of group.episodes) {
      const fb = analyzed.get(ep.id);
      const seasonNum = ep.enriched?.parsedSeason ?? fb?.seasonNumber ?? 1;
      const epNum =
        ep.enriched !== undefined && ep.enriched !== null
          ? ep.enriched.parsedEpisode
          : fb?.episodeNumber ?? null;
      if (epNum === null) {
        totalUnnumbered++;
      }
      const list = seasonBuckets.get(seasonNum);
      if (list) {
        list.push(ep);
      } else {
        seasonBuckets.set(seasonNum, [ep]);
      }
    }

    const seasons: VirtualSeasonGroup[] = Array.from(seasonBuckets.entries())
      .sort(([aNum], [bNum]) => {
        if (aNum === 0 && bNum !== 0) return 1; // Put Specials after numbered seasons
        if (bNum === 0 && aNum !== 0) return -1;
        return aNum - bNum;
      })
      .map(([seasonNumber, eps]) => {
        let unnumberedInSeason = 0;
        const sortedEps = [...eps].sort((a, b) => {
          const aEp = a.enriched ? a.enriched.parsedEpisode : analyzed.get(a.id)?.episodeNumber ?? null;
          const bEp = b.enriched ? b.enriched.parsedEpisode : analyzed.get(b.id)?.episodeNumber ?? null;
          if (aEp !== null && bEp !== null) {
            if (aEp !== bEp) return aEp - bEp;
            return a.fileName.localeCompare(b.fileName, undefined, { sensitivity: 'base' });
          }
          if (aEp !== null) return -1;
          if (bEp !== null) return 1;
          return a.fileName.localeCompare(b.fileName, undefined, { sensitivity: 'base' });
        });
        for (const ep of sortedEps) {
          const epNum = ep.enriched
            ? ep.enriched.parsedEpisode
            : analyzed.get(ep.id)?.episodeNumber ?? null;
          if (epNum === null) unnumberedInSeason++;
        }
        return {
          seasonNumber,
          label: formatSeasonLabel(seasonNumber),
          episodes: sortedEps,
          unnumberedCount: unnumberedInSeason,
        };
      });

    // Pick best resume episode (most recently watched unfinished episode, or first episode of lowest season)
    const unfinished = group.episodes
      .filter((ep) => !ep.completed && ep.positionSeconds > 5 && ep.lastWatchedAt !== null)
      .sort((a, b) => (b.lastWatchedAt ?? 0) - (a.lastWatchedAt ?? 0));
    const resumeVideo = unfinished[0] ?? seasons[0]?.episodes[0] ?? group.episodes[0] ?? null;

    const firstWithThumb = group.episodes.find((e) => e.thumbnailUrl);
    const hasMatch =
      Boolean(repEnriched?.officialTitle) &&
      (repEnriched?.matchStatus === 'matched' || repEnriched?.matchStatus === 'manual');

    const summary: VirtualSeriesSummary = {
      seriesKey,
      title: hasMatch ? repEnriched!.officialTitle! : group.folderTitle || fallbackFirst?.primaryTitle || rep.title,
      folderTitle: group.folderTitle,
      mediaType: group.mediaType,
      posterUrl: repEnriched?.posterUrl ?? null,
      backdropUrl: repEnriched?.backdropUrl ?? firstWithThumb?.thumbnailUrl ?? null,
      synopsis: hasMatch ? repEnriched?.synopsis ?? null : null,
      genres: hasMatch ? repEnriched?.genres ?? [] : [],
      rating: hasMatch ? repEnriched?.rating ?? null : null,
      releaseYear: hasMatch ? repEnriched?.releaseYear ?? null : null,
      cast: hasMatch ? repEnriched?.cast ?? [] : [],
      provider: repEnriched?.provider ?? null,
      matchStatus: repEnriched?.matchStatus ?? 'unmatched',
      attributionText: repEnriched?.attributionText ?? null,
      episodeCount: group.episodes.length,
      seasonCount: seasons.length,
      unnumberedCount: totalUnnumbered,
      representativeVideoId: rep.id,
      resumeVideo,
      seasons,
      candidates: repEnriched?.candidates ?? [],
      lastError: repEnriched?.lastError ?? null,
    };

    if (group.mediaType === 'anime') {
      animeSeries.push(summary);
    } else {
      tvSeries.push(summary);
    }
  }

  animeSeries.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
  tvSeries.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
  movies.sort((a, b) => {
    const aName = a.enriched?.officialTitle || a.title;
    const bName = b.enriched?.officialTitle || b.title;
    return aName.localeCompare(bName, undefined, { sensitivity: 'base' });
  });

  return {
    continueWatching,
    animeSeries,
    tvSeries,
    movies,
  };
}
