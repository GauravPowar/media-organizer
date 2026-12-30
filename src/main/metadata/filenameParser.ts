import path from 'node:path';
import type { DetectedMediaType } from '../../shared/types';

export interface ParsedMediaFilename {
  rawFileName: string;
  parsedTitle: string;
  year: number | null;
  season: number | null;
  episode: number | null;
  detectedType: DetectedMediaType;
  releaseGroup: string | null;
  seriesFolderHint: string | null;
}

const KNOWN_ANIME_GROUPS = new Set([
  'kayoanime',
  'subsplease',
  'erai-raws',
  'horriblesubs',
  'judas',
  'ember',
  'asw',
  'yameii',
  'commie',
  'damedesuyo',
  'mtbb',
  'gjm',
  'varyg',
  'toonshub',
  'animekaizoku',
  'animerg',
  'akihitosubs',
  'deanzel',
  'cleansub',
]);

const KNOWN_ANIME_TOKENS_RE = /\b(dual[\s._-]?audio|multi[\s._-]?subs?|10[\s._-]?bit|bdrip|fansub|ova|ona)\b/i;

const TECHNICAL_TOKEN_RE =
  /\b(480p|576p|720p|1080p|1440p|2160p|4k|8k|uhd|hdr10\+?|hdr|dv|dolby[\s._-]?vision|web[\s._-]?dl|webrip|web|bluray|blu[\s._-]?ray|bdrip|brrip|hdrip|dvdrip|hdtv|remux|x264|x265|h\.?264|h\.?265|hevc|avc|av1|xvid|divx|10bit|8bit|aac\d*(?:\.\d)?|ac3|eac3|ddp\d*(?:\.\d)?|dd\d*(?:\.\d)?|dts(?:-?hd)?|truehd|atmos|flac|mp3|opus|dual[\s._-]?audio|multi[\s._-]?audio|multi[\s._-]?subs?|esub|esubs|subbed|dubbed|repack|proper|extended|unrated|theatrical|imax|remastered|nf|amzn|dsnp|hmax|atvp|pcok)\b/gi;

const TRAILING_RELEASE_GROUP_RE = /-(?:yify|yts|rarbg|evo|sparks|geckos|kings|ntb|epsilon|flux|syncopy|cmrg|tgl|pahe|psarips|megusta|galaxyrg|stuttershit|nogrp|fgt|bone|ion10|vxt|cakes|btx)$/i;

const SEASON_FOLDER_RE = /^(?:season|series|s)[\s._-]*0*(\d{1,2})$/i;
const GENERIC_FOLDER_RE = /^(?:anime|movies|films|tv|tv shows|series|shows|specials|extras|ova|ovas|season\s*\d+|s\d+)$/i;

function cleanBracketContent(inner: string): string {
  return inner.trim().replace(/^[-_.\s]+|[-_.\s]+$/g, '');
}

function isYearNumber(num: number): boolean {
  return num >= 1920 && num <= 2035;
}

function isTechnicalBracketTag(content: string): boolean {
  const stripped = content.replace(TECHNICAL_TOKEN_RE, '').replace(/[\s._\-,+/]+/g, '');
  return stripped.length === 0;
}

function cleanFolderNameForTitle(folderName: string): string {
  return folderName
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(TECHNICAL_TOKEN_RE, ' ')
    .replace(/[._]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractFolderContext(relativeFolder?: string): {
  isAnimeFolder: boolean;
  folderSeason: number | null;
  seriesFolderHint: string | null;
} {
  if (!relativeFolder || relativeFolder === '.' || !relativeFolder.trim()) {
    return { isAnimeFolder: false, folderSeason: null, seriesFolderHint: null };
  }

  const segments = relativeFolder
    .split(/[\\/]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== '.');

  if (segments.length === 0) {
    return { isAnimeFolder: false, folderSeason: null, seriesFolderHint: null };
  }

  const isAnimeFolder = segments.some((seg) => /\banime\b/i.test(seg));
  let folderSeason: number | null = null;
  let seriesFolderHint: string | null = null;

  const last = segments[segments.length - 1];
  const seasonMatch = SEASON_FOLDER_RE.exec(last);
  if (seasonMatch) {
    folderSeason = Number.parseInt(seasonMatch[1], 10);
    for (let i = segments.length - 2; i >= 0; i--) {
      const candidate = cleanFolderNameForTitle(segments[i]);
      if (candidate && !GENERIC_FOLDER_RE.test(candidate)) {
        seriesFolderHint = candidate;
        break;
      }
    }
  } else {
    const candidate = cleanFolderNameForTitle(last);
    if (candidate && !GENERIC_FOLDER_RE.test(candidate)) {
      seriesFolderHint = candidate;
    }
  }

  return { isAnimeFolder, folderSeason, seriesFolderHint };
}

function cleanTitleText(raw: string): string {
  return raw
    .replace(/[._]+/g, ' ')
    .replace(/[-–—:\s]+$/g, '')
    .replace(/^[-–—:\s]+/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function parseMediaFilename(
  fileName: string,
  relativeFolder?: string
): ParsedMediaFilename {
  const folderCtx = extractFolderContext(relativeFolder);
  const baseName = path.basename(fileName, path.extname(fileName));

  let work = baseName.trim();
  let releaseGroup: string | null = null;
  let year: number | null = null;
  let hasAnimeSignal = folderCtx.isAnimeFolder;

  // Check if leading bracket is a release group (e.g. [Kayoanime], [SubsPlease])
  const leadingBracketMatch = /^\[([^\]]+)\]\s*/.exec(work);
  if (leadingBracketMatch) {
    const tag = cleanBracketContent(leadingBracketMatch[1]);
    if (tag && !/^(19\d{2}|20[0-3]\d)$/.test(tag)) {
      releaseGroup = tag;
      if (KNOWN_ANIME_GROUPS.has(tag.toLowerCase())) {
        hasAnimeSignal = true;
      }
    }
    work = work.slice(leadingBracketMatch[0].length).trim();
  }

  if (KNOWN_ANIME_TOKENS_RE.test(work)) {
    hasAnimeSignal = true;
  }

  // Extract explicit year in brackets/parentheses like [2025] or (2025)
  work = work.replace(/[\[(](19\d{2}|20[0-3]\d)[\])]/g, (_full, yStr: string) => {
    const parsedYear = Number.parseInt(yStr, 10);
    if (isYearNumber(parsedYear)) {
      year = parsedYear;
    }
    return ' ';
  });

  // Remove trailing or leftover bracketed technical/metadata blocks (e.g. [1080p], [HEVC x265 10bit], [720p AAC])
  // Preserve year if somehow still inside, already extracted above.
  work = work.replace(/\[([^\]]+)\]/g, (_full, inner: string) => {
    const cleaned = cleanBracketContent(inner);
    if (KNOWN_ANIME_TOKENS_RE.test(cleaned)) {
      hasAnimeSignal = true;
    }
    if (!releaseGroup && /^[A-Za-z0-9_-]{2,24}$/.test(cleaned) && !isTechnicalBracketTag(cleaned)) {
      releaseGroup = cleaned;
    }
    return ' ';
  });

  // Remove parenthesized technical tags (e.g. (1080p), (Dual Audio), (Uncensored), (Web))
  work = work.replace(/\(([^)]+)\)/g, (full, inner: string) => {
    const cleaned = cleanBracketContent(inner);
    if (KNOWN_ANIME_TOKENS_RE.test(cleaned)) {
      hasAnimeSignal = true;
    }
    if (
      isTechnicalBracketTag(cleaned) ||
      /^(uncensored|repack|proper|dubbed|subbed|web|bd|ova)$/i.test(cleaned)
    ) {
      return ' ';
    }
    return full;
  });

  // Strip trailing -GROUP release tag (before normalizing dots)
  work = work.replace(TRAILING_RELEASE_GROUP_RE, '').trim();

  // Normalize dots/underscores to spaces when filename uses dot-separated tokens (preserve decimals like 5.1 before technical strip)
  if (!work.includes(' ') || /\.[A-Za-z0-9]{2,}\./.test(work)) {
    work = work.replace(/[._]+/g, ' ');
  }

  let season: number | null = null;
  let episode: number | null = null;

  // 1) Standard S01E01 / S1E1 / S01 E01 / S01-E01 / S01x01
  const sxeMatch =
    /(?:^|[\s\-_.])S(\d{1,2})[\s._-]*(?:E|EP|X)[\s._-]*(\d{1,3})(?=$|[\s\-_.\[(])/i.exec(work);
  if (sxeMatch) {
    season = Number.parseInt(sxeMatch[1], 10);
    episode = Number.parseInt(sxeMatch[2], 10);
    work = work.slice(0, sxeMatch.index).trim();
  }

  // 2) Alternate 1x01 format
  if (episode === null) {
    const xMatch = /(?:^|[\s\-_.])(\d{1,2})x(\d{1,3})(?=$|[\s\-_.\[(])/i.exec(work);
    if (xMatch) {
      season = Number.parseInt(xMatch[1], 10);
      episode = Number.parseInt(xMatch[2], 10);
      work = work.slice(0, xMatch.index).trim();
    }
  }

  // 3) Season 1 Episode 05 / Season 01 - Ep 05
  if (episode === null) {
    const seasonEpWordMatch =
      /(?:^|[\s\-_.])Season[\s._-]*(\d{1,2})[\s\-_.]*(?:Episode|Ep\.?)[\s._-]*(\d{1,3})(?=$|[\s\-_.\[(])/i.exec(
        work
      );
    if (seasonEpWordMatch) {
      season = Number.parseInt(seasonEpWordMatch[1], 10);
      episode = Number.parseInt(seasonEpWordMatch[2], 10);
      work = work.slice(0, seasonEpWordMatch.index).trim();
    }
  }

  // 4) Episode 01 / Ep 01 / E01 standalone
  if (episode === null) {
    const epOnlyMatch =
      /(?:^|[\s\-_.])(?:Episode|Ep\.?|E)[\s._-]*0*(\d{1,3})(?:v\d)?(?=$|[\s\-_.\[(])/i.exec(
        work
      );
    if (epOnlyMatch) {
      episode = Number.parseInt(epOnlyMatch[1], 10);
      season = folderCtx.folderSeason ?? 1;
      work = work.slice(0, epOnlyMatch.index).trim();
    }
  }

  // Strip technical tags & extract bare year if present after title
  work = work.replace(TECHNICAL_TOKEN_RE, ' ').replace(/\s+/g, ' ').trim();

  // 5) Anime hyphenated episode number: "Blue Lock - 01" or "Jujutsu Kaisen - 24 v2"
  if (episode === null) {
    const animeDashEpMatch =
      /^(.+?)\s+[-–—]\s+0*(\d{1,3})(?:v\d)?(?:\s+.*)?$/i.exec(work);
    if (animeDashEpMatch) {
      const candidateNum = Number.parseInt(animeDashEpMatch[2], 10);
      if (candidateNum >= 1 && candidateNum <= 400) {
        episode = candidateNum;
        season = folderCtx.folderSeason ?? 1;
        work = animeDashEpMatch[1].trim();
      }
    }
  }

  // 6) Standalone numeric filename inside a series/season folder (e.g. "01.mkv" or "01 - Pilot.mkv")
  if (episode === null && folderCtx.seriesFolderHint) {
    const leadingNumMatch = /^0*(\d{1,3})(?:\s*[-–—]\s*.*)?$/.exec(work);
    if (leadingNumMatch) {
      const candidateNum = Number.parseInt(leadingNumMatch[1], 10);
      if (candidateNum >= 1 && candidateNum <= 400) {
        episode = candidateNum;
        season = folderCtx.folderSeason ?? 1;
        work = '';
      }
    }
  }

  // Extract trailing unbracketed year if still unset (only when preceded by non-empty title)
  if (year === null) {
    const trailingYearMatch = /^(.+?)\s+(19\d{2}|20[0-3]\d)(?:\s+.*)?$/.exec(work);
    if (trailingYearMatch) {
      const candidateYear = Number.parseInt(trailingYearMatch[2], 10);
      const beforeYear = cleanTitleText(trailingYearMatch[1]);
      if (beforeYear.length >= 2 && isYearNumber(candidateYear)) {
        year = candidateYear;
        work = beforeYear;
      }
    }
  }

  // Also strip Season N suffix left behind if any
  if (season === null && folderCtx.folderSeason !== null && episode !== null) {
    season = folderCtx.folderSeason;
  }

  let parsedTitle = cleanTitleText(work).replace(/^(?:eng\s*sub|raw|multi\s*sub)\s+/i, '').trim();
  if (
    folderCtx.seriesFolderHint &&
    folderCtx.seriesFolderHint.length >= 4 &&
    parsedTitle.toLowerCase().includes(folderCtx.seriesFolderHint.toLowerCase()) &&
    /[^\x00-\x7F]/.test(parsedTitle)
  ) {
    parsedTitle = folderCtx.seriesFolderHint;
  }
  if ((!parsedTitle || /^(?:episode|ep|part)$/i.test(parsedTitle)) && folderCtx.seriesFolderHint) {
    parsedTitle = folderCtx.seriesFolderHint;
  }
  if (!parsedTitle) {
    parsedTitle = cleanTitleText(baseName);
  }

  let detectedType: DetectedMediaType;
  if (hasAnimeSignal) {
    detectedType = 'anime';
  } else if (episode !== null || season !== null || folderCtx.folderSeason !== null) {
    detectedType = 'tv';
  } else {
    detectedType = 'movie';
  }

  return {
    rawFileName: fileName,
    parsedTitle,
    year,
    season,
    episode,
    detectedType,
    releaseGroup,
    seriesFolderHint: folderCtx.seriesFolderHint,
  };
}
