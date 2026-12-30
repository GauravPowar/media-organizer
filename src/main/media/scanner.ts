import fs from 'node:fs';
import path from 'node:path';
import {
  SUPPORTED_SUBTITLE_EXTENSIONS,
  SUPPORTED_VIDEO_EXTENSIONS,
} from '../../shared/constants';
import type { SubtitleTrack } from '../../shared/types';
import { PathGuard } from '../security/pathGuard';

const VIDEO_EXTENSION_SET = new Set<string>(SUPPORTED_VIDEO_EXTENSIONS);
const SUBTITLE_EXTENSION_SET = new Set<string>(SUPPORTED_SUBTITLE_EXTENSIONS);
const IGNORED_DIRECTORIES = new Set<string>([
  '$recycle.bin',
  'system volume information',
  '.git',
  'node_modules',
]);

export interface DiscoveredVideoFile {
  filePath: string;
  canonicalKey: string;
  fileName: string;
  title: string;
  extension: string;
  parentFolder: string;
  relativeFolder: string;
  fileSize: number;
  modifiedMs: number;
}

export interface ScanResult {
  rootPath: string;
  videos: DiscoveredVideoFile[];
  skippedDirectories: number;
  durationMs: number;
}

export interface ScanDiffResult {
  added: DiscoveredVideoFile[];
  updated: DiscoveredVideoFile[];
  unchangedCount: number;
  removedPaths: string[];
}

export function isSupportedVideoFile(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase();
  return VIDEO_EXTENSION_SET.has(ext);
}

export function deriveCleanTitle(fileName: string): string {
  const ext = path.extname(fileName);
  return fileName.slice(0, fileName.length - ext.length).trim() || fileName;
}

export async function scanLibraryDirectory(
  libraryRoot: string,
  onProgress?: (discoveredCount: number, currentFile: string) => void
): Promise<ScanResult> {
  const startedAt = Date.now();
  const canonicalRoot = PathGuard.resolveCanonical(libraryRoot);

  if (!fs.existsSync(canonicalRoot)) {
    throw new Error(`Library folder does not exist: ${canonicalRoot}`);
  }

  const rootStat = await fs.promises.stat(canonicalRoot);
  if (!rootStat.isDirectory()) {
    throw new Error(`Library path is not a directory: ${canonicalRoot}`);
  }

  const seenCanonicalKeys = new Set<string>();
  const visitedDirectories = new Set<string>();
  const videos: DiscoveredVideoFile[] = [];
  let skippedDirectories = 0;

  async function walk(currentDir: string): Promise<void> {
    if (!PathGuard.isInsideRoot(currentDir, canonicalRoot)) {
      skippedDirectories++;
      return;
    }

    const dirKey = PathGuard.normalizeForCompare(PathGuard.resolveCanonical(currentDir));
    if (visitedDirectories.has(dirKey)) {
      return;
    }
    visitedDirectories.add(dirKey);

    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(currentDir, { withFileTypes: true });
    } catch {
      skippedDirectories++;
      return;
    }

    // Sort deterministically so results are consistent across rescans
    entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);

      if (entry.isDirectory()) {
        if (IGNORED_DIRECTORIES.has(entry.name.toLowerCase())) {
          continue;
        }
        await walk(fullPath);
        continue;
      }

      if (entry.isSymbolicLink()) {
        try {
          const resolved = PathGuard.resolveCanonical(fullPath);
          if (!PathGuard.isInsideRoot(resolved, canonicalRoot)) {
            continue;
          }
          const targetStat = await fs.promises.stat(resolved);
          if (targetStat.isDirectory()) {
            await walk(resolved);
            continue;
          }
          if (!targetStat.isFile()) {
            continue;
          }
        } catch {
          continue;
        }
      } else if (!entry.isFile()) {
        continue;
      }

      if (!isSupportedVideoFile(entry.name)) {
        continue;
      }

      let canonicalFilePath: string;
      let stat: fs.Stats;
      try {
        canonicalFilePath = PathGuard.assertInsideRoot(fullPath, canonicalRoot, 'video file');
        stat = await fs.promises.stat(canonicalFilePath);
        if (!stat.isFile()) {
          continue;
        }
      } catch {
        continue;
      }

      const canonicalKey = PathGuard.normalizeForCompare(canonicalFilePath);
      if (seenCanonicalKeys.has(canonicalKey)) {
        continue;
      }
      seenCanonicalKeys.add(canonicalKey);

      const fileName = path.basename(canonicalFilePath);
      const parentDirPath = path.dirname(canonicalFilePath);
      const relFolderRaw = path.relative(canonicalRoot, parentDirPath);
      const relativeFolder = relFolderRaw === '.' ? '' : relFolderRaw;
      const parentFolder = relativeFolder
        ? path.basename(parentDirPath)
        : path.basename(canonicalRoot) || canonicalRoot;

      const record: DiscoveredVideoFile = {
        filePath: canonicalFilePath,
        canonicalKey,
        fileName,
        title: deriveCleanTitle(fileName),
        extension: path.extname(fileName).toLowerCase(),
        parentFolder,
        relativeFolder,
        fileSize: stat.size,
        modifiedMs: Math.floor(stat.mtimeMs),
      };

      videos.push(record);
      onProgress?.(videos.length, fileName);
    }
  }

  await walk(canonicalRoot);

  return {
    rootPath: canonicalRoot,
    videos,
    skippedDirectories,
    durationMs: Date.now() - startedAt,
  };
}

export function diffDiscoveredVideos(
  discovered: DiscoveredVideoFile[],
  existingByPath: Map<string, { filePath: string; fileSize: number; modifiedMs: number }>
): ScanDiffResult {
  const added: DiscoveredVideoFile[] = [];
  const updated: DiscoveredVideoFile[] = [];
  let unchangedCount = 0;
  const seenKeys = new Set<string>();

  for (const video of discovered) {
    seenKeys.add(video.canonicalKey);
    const existing = existingByPath.get(video.canonicalKey);
    if (!existing) {
      added.push(video);
    } else if (existing.fileSize !== video.fileSize || existing.modifiedMs !== video.modifiedMs) {
      updated.push(video);
    } else {
      unchangedCount++;
    }
  }

  const removedPaths: string[] = [];
  for (const [key, existing] of existingByPath.entries()) {
    if (!seenKeys.has(key)) {
      removedPaths.push(existing.filePath);
    }
  }

  return {
    added,
    updated,
    unchangedCount,
    removedPaths,
  };
}

const SUBTITLE_DIR_NAMES = new Set<string>(['subs', 'subtitles', 'sub', 'captions']);
const SUBTITLE_SEPARATORS = new Set<string>(['.', '_', '-', ' ', '(', '[', '【', '（']);

const LANGUAGE_ALIASES: Record<string, { code: string; display: string }> = {
  en: { code: 'en', display: 'EN' },
  eng: { code: 'en', display: 'EN' },
  english: { code: 'en', display: 'EN' },
  es: { code: 'es', display: 'ES' },
  spa: { code: 'es', display: 'ES' },
  spanish: { code: 'es', display: 'ES' },
  fr: { code: 'fr', display: 'FR' },
  fre: { code: 'fr', display: 'FR' },
  fra: { code: 'fr', display: 'FR' },
  french: { code: 'fr', display: 'FR' },
  de: { code: 'de', display: 'DE' },
  ger: { code: 'de', display: 'DE' },
  deu: { code: 'de', display: 'DE' },
  german: { code: 'de', display: 'DE' },
  ja: { code: 'ja', display: 'JA' },
  jpn: { code: 'ja', display: 'JA' },
  japanese: { code: 'ja', display: 'JA' },
  zh: { code: 'zh', display: 'ZH' },
  chi: { code: 'zh', display: 'ZH' },
  zho: { code: 'zh', display: 'ZH' },
  chs: { code: 'zh', display: 'ZH-CHS' },
  cht: { code: 'zh', display: 'ZH-CHT' },
  chinese: { code: 'zh', display: 'ZH' },
  mandarin: { code: 'zh', display: 'ZH' },
  cantonese: { code: 'zh', display: 'ZH-HK' },
  ko: { code: 'ko', display: 'KO' },
  kor: { code: 'ko', display: 'KO' },
  korean: { code: 'ko', display: 'KO' },
  pt: { code: 'pt', display: 'PT' },
  por: { code: 'pt', display: 'PT' },
  portuguese: { code: 'pt', display: 'PT' },
  it: { code: 'it', display: 'IT' },
  ita: { code: 'it', display: 'IT' },
  italian: { code: 'it', display: 'IT' },
  ru: { code: 'ru', display: 'RU' },
  rus: { code: 'ru', display: 'RU' },
  russian: { code: 'ru', display: 'RU' },
  ar: { code: 'ar', display: 'AR' },
  ara: { code: 'ar', display: 'AR' },
  arabic: { code: 'ar', display: 'AR' },
  hi: { code: 'hi', display: 'HI' },
  hin: { code: 'hi', display: 'HI' },
  hindi: { code: 'hi', display: 'HI' },
  id: { code: 'id', display: 'ID' },
  ind: { code: 'id', display: 'ID' },
  indonesian: { code: 'id', display: 'ID' },
  th: { code: 'th', display: 'TH' },
  tha: { code: 'th', display: 'TH' },
  thai: { code: 'th', display: 'TH' },
  vi: { code: 'vi', display: 'VI' },
  vie: { code: 'vi', display: 'VI' },
  vietnamese: { code: 'vi', display: 'VI' },
  ms: { code: 'ms', display: 'MS' },
  msa: { code: 'ms', display: 'MS' },
  may: { code: 'ms', display: 'MS' },
  malay: { code: 'ms', display: 'MS' },
};

function normalizeStem(raw: string): string {
  return raw.normalize('NFC').toLowerCase().trim();
}

function collapseWhitespace(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

function matchStemPrefix(subStemRaw: string, videoStemRaw: string): { matched: boolean; suffix: string } {
  const subNorm = normalizeStem(subStemRaw);
  const vidNorm = normalizeStem(videoStemRaw);
  if (subNorm === vidNorm) {
    return { matched: true, suffix: '' };
  }
  if (subNorm.startsWith(vidNorm)) {
    const nextChar = subNorm.charAt(vidNorm.length);
    if (SUBTITLE_SEPARATORS.has(nextChar)) {
      return {
        matched: true,
        suffix: subNorm.slice(vidNorm.length).replace(/^[\s._\-([【（]+/, '').replace(/[\s._\-)\]】）]+$/, ''),
      };
    }
  }
  const subCollapsed = collapseWhitespace(subNorm);
  const vidCollapsed = collapseWhitespace(vidNorm);
  if (subCollapsed === vidCollapsed) {
    return { matched: true, suffix: '' };
  }
  if (subCollapsed.startsWith(vidCollapsed)) {
    const nextChar = subCollapsed.charAt(vidCollapsed.length);
    if (SUBTITLE_SEPARATORS.has(nextChar)) {
      return {
        matched: true,
        suffix: subCollapsed
          .slice(vidCollapsed.length)
          .replace(/^[\s._\-([【（]+/, '')
          .replace(/[\s._\-)\]】）]+$/, ''),
      };
    }
  }
  return { matched: false, suffix: '' };
}

function extractEpisodeKey(stemRaw: string): string | null {
  const s = stemRaw.normalize('NFC');
  const sxe = s.match(/(?:^|[\s._\-[({【（])s(\d{1,3})[\s._-]*e(\d{1,4})(?=$|[\s._\-)\]}】）])/i);
  if (sxe) {
    return `s${Number(sxe[1])}e${Number(sxe[2])}`;
  }
  const xFmt = s.match(/(?:^|[\s._\-[({【（])(\d{1,2})x(\d{1,4})(?=$|[\s._\-)\]}】）])/i);
  if (xFmt) {
    return `s${Number(xFmt[1])}e${Number(xFmt[2])}`;
  }
  const cjkEp = s.match(/第\s*(\d{1,4})\s*[集话話回]/);
  if (cjkEp) {
    return `e${Number(cjkEp[1])}`;
  }
  const epFmt = s.match(/(?:^|[\s._\-[({【（])(?:ep|episode)[\s._-]*(\d{1,4})(?=$|[\s._\-)\]}】）])/i);
  if (epFmt) {
    return `e${Number(epFmt[1])}`;
  }
  const eFmt = s.match(/(?:^|[\s._\-[({【（])e(\d{1,4})(?=$|[\s._\-)\]}】）])/i);
  if (eFmt) {
    return `e${Number(eFmt[1])}`;
  }
  return null;
}

function parseSubtitleLanguageMeta(text: string): {
  language?: string;
  displayTag: string;
  isEnglish: boolean;
  isForced: boolean;
} {
  const tokens = text
    .normalize('NFC')
    .toLowerCase()
    .split(/[\s._\-()[\]{}【】（）]+/)
    .filter(Boolean);

  let lang: { code: string; display: string } | undefined;
  let isForced = false;
  let isSdh = false;

  for (const tok of tokens) {
    if (tok === 'forced') {
      isForced = true;
      continue;
    }
    if (tok === 'sdh' || tok === 'cc') {
      isSdh = true;
      continue;
    }
    if (!lang && LANGUAGE_ALIASES[tok]) {
      lang = LANGUAGE_ALIASES[tok];
    }
  }

  const parts: string[] = [];
  if (lang) {
    parts.push(lang.display);
  } else if (text.trim()) {
    parts.push(text.trim().toUpperCase());
  }
  if (isForced && !parts.some((p) => p.includes('FORCED'))) {
    parts.push('FORCED');
  }
  if (isSdh && !parts.some((p) => p.includes('SDH') || p.includes('CC'))) {
    parts.push('SDH');
  }

  return {
    language: lang?.code ?? (text.trim() ? text.trim().toLowerCase() : undefined),
    displayTag: parts.join(' '),
    isEnglish: lang?.code === 'en',
    isForced,
  };
}

async function resolveSafeFileInsideRoot(
  candidatePath: string,
  libraryRoot: string,
  label: string
): Promise<string | null> {
  try {
    const resolved = PathGuard.assertInsideRoot(candidatePath, libraryRoot, label);
    const stat = await fs.promises.stat(resolved);
    return stat.isFile() ? resolved : null;
  } catch {
    return null;
  }
}

async function resolveSafeDirInsideRoot(candidatePath: string, libraryRoot: string): Promise<string | null> {
  try {
    const resolved = PathGuard.assertInsideRoot(candidatePath, libraryRoot, 'subtitle directory');
    const stat = await fs.promises.stat(resolved);
    return stat.isDirectory() ? resolved : null;
  } catch {
    return null;
  }
}

export async function findSidecarSubtitles(
  videoFilePath: string,
  libraryRoot: string
): Promise<SubtitleTrack[]> {
  const canonicalVideo = PathGuard.assertInsideRoot(videoFilePath, libraryRoot, 'video file');
  const videoDir = path.dirname(canonicalVideo);
  const videoExt = path.extname(canonicalVideo);
  const videoStemRaw = path.basename(canonicalVideo, videoExt);
  const videoKey = PathGuard.normalizeForCompare(canonicalVideo);
  const videoEpKey = extractEpisodeKey(videoStemRaw);

  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(videoDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const siblingVideos: Array<{ key: string; stemRaw: string; epKey: string | null }> = [];
  const sameDirSubEntries: string[] = [];
  const subtitleSubDirs: string[] = [];

  for (const entry of entries) {
    const fullEntryPath = path.join(videoDir, entry.name);
    if (entry.isDirectory() || entry.isSymbolicLink()) {
      const safeDir = await resolveSafeDirInsideRoot(fullEntryPath, libraryRoot);
      if (safeDir && SUBTITLE_DIR_NAMES.has(entry.name.normalize('NFC').toLowerCase().trim())) {
        subtitleSubDirs.push(safeDir);
        continue;
      }
      if (safeDir) {
        continue;
      }
    }

    const ext = path.extname(entry.name).toLowerCase();
    if (VIDEO_EXTENSION_SET.has(ext)) {
      const safeVid = await resolveSafeFileInsideRoot(fullEntryPath, libraryRoot, 'video file');
      if (safeVid) {
        const stem = path.basename(safeVid, path.extname(safeVid));
        siblingVideos.push({
          key: PathGuard.normalizeForCompare(safeVid),
          stemRaw: stem,
          epKey: extractEpisodeKey(stem),
        });
      }
      continue;
    }

    if (SUBTITLE_EXTENSION_SET.has(ext)) {
      const safeSub = await resolveSafeFileInsideRoot(fullEntryPath, libraryRoot, 'subtitle file');
      if (safeSub) {
        sameDirSubEntries.push(safeSub);
      }
    }
  }

  const otherSiblingVideos = siblingVideos.filter((v) => v.key !== videoKey);
  const isEpKeyUnique =
    videoEpKey !== null && !otherSiblingVideos.some((v) => v.epKey === videoEpKey);

  const seenPaths = new Set<string>();
  const candidates: Array<{ track: SubtitleTrack; rank: number }> = [];

  const addCandidate = (
    fullSubPath: string,
    suffixOrName: string,
    folderPrefix: string | null,
    matchKindRank: number
  ) => {
    const normKey = PathGuard.normalizeForCompare(fullSubPath);
    if (seenPaths.has(normKey)) return;
    seenPaths.add(normKey);

    const extLabel = path.extname(fullSubPath).slice(1).toUpperCase();
    const meta = parseSubtitleLanguageMeta(suffixOrName);
    const descriptorParts: string[] = [];
    if (folderPrefix) {
      descriptorParts.push(folderPrefix);
    }
    if (meta.displayTag) {
      descriptorParts.push(`${meta.displayTag} ${extLabel}`);
    } else {
      descriptorParts.push(extLabel);
    }
    const label = `External (${descriptorParts.join(' / ')})`;

    // Lower rank sorts first: English non-forced -> other -> forced, direct stem -> folder/episode
    const langRank = meta.isEnglish ? (meta.isForced ? 2 : 0) : 1;
    const rank = langRank * 10 + matchKindRank;

    candidates.push({
      track: {
        id: `ext:${fullSubPath}`,
        label,
        language: meta.language,
        source: 'external',
        filePath: fullSubPath,
      },
      rank,
    });
  };

  // Pass 1 & 2: Direct video directory subtitle files
  for (const fullSubPath of sameDirSubEntries) {
    const ext = path.extname(fullSubPath);
    const subStemRaw = path.basename(fullSubPath, ext);
    const stemMatch = matchStemPrefix(subStemRaw, videoStemRaw);
    if (stemMatch.matched) {
      addCandidate(fullSubPath, stemMatch.suffix, null, 0);
      continue;
    }

    const claimedByOtherVideo = otherSiblingVideos.some(
      (other) => matchStemPrefix(subStemRaw, other.stemRaw).matched
    );
    if (claimedByOtherVideo) {
      continue;
    }

    if (isEpKeyUnique && extractEpisodeKey(subStemRaw) === videoEpKey) {
      addCandidate(fullSubPath, subStemRaw, null, 2);
    }
  }

  // Pass 3: Common subtitle subdirectories (e.g., Subs/, Subtitles/, Subs/<videoStem>/)
  for (const subDir of subtitleSubDirs) {
    const subDirLabel = path.basename(subDir);
    let subEntries: fs.Dirent[];
    try {
      subEntries = await fs.promises.readdir(subDir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of subEntries) {
      const fullEntryPath = path.join(subDir, entry.name);
      if (entry.isDirectory() || entry.isSymbolicLink()) {
        const nestedDir = await resolveSafeDirInsideRoot(fullEntryPath, libraryRoot);
        if (nestedDir && matchStemPrefix(entry.name, videoStemRaw).matched) {
          let nestedFiles: fs.Dirent[];
          try {
            nestedFiles = await fs.promises.readdir(nestedDir, { withFileTypes: true });
          } catch {
            continue;
          }
          for (const nf of nestedFiles) {
            if (!SUBTITLE_EXTENSION_SET.has(path.extname(nf.name).toLowerCase())) continue;
            const safeNestedSub = await resolveSafeFileInsideRoot(
              path.join(nestedDir, nf.name),
              libraryRoot,
              'subtitle file'
            );
            if (safeNestedSub) {
              const nfStem = path.basename(safeNestedSub, path.extname(safeNestedSub));
              addCandidate(safeNestedSub, nfStem, subDirLabel, 1);
            }
          }
          continue;
        }
        if (nestedDir) {
          continue;
        }
      }

      const ext = path.extname(entry.name).toLowerCase();
      if (!SUBTITLE_EXTENSION_SET.has(ext)) continue;
      const safeSub = await resolveSafeFileInsideRoot(fullEntryPath, libraryRoot, 'subtitle file');
      if (!safeSub) continue;

      const subStemRaw = path.basename(safeSub, path.extname(safeSub));
      const stemMatch = matchStemPrefix(subStemRaw, videoStemRaw);
      if (stemMatch.matched) {
        addCandidate(safeSub, stemMatch.suffix, subDirLabel, 1);
        continue;
      }

      const claimedByOtherVideo = otherSiblingVideos.some(
        (other) => matchStemPrefix(subStemRaw, other.stemRaw).matched
      );
      if (claimedByOtherVideo) continue;

      if (otherSiblingVideos.length === 0) {
        addCandidate(safeSub, subStemRaw, subDirLabel, 2);
      } else if (isEpKeyUnique && extractEpisodeKey(subStemRaw) === videoEpKey) {
        addCandidate(safeSub, subStemRaw, subDirLabel, 3);
      }
    }
  }

  candidates.sort((a, b) => a.rank - b.rank || a.track.label.localeCompare(b.track.label));
  return candidates.map((c) => c.track);
}
