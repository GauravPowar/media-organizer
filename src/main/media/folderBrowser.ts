import path from 'node:path';
import type { FolderBrowseResult, FolderEntry, VideoRecord } from '../../shared/types';

function normalizeRelFolder(rel: string): string {
  const cleaned = rel
    .replace(/\//g, '\\')
    .replace(/^[\\]+|[\\]+$/g, '')
    .trim();
  if (!cleaned || cleaned === '.') {
    return '';
  }
  const parts = cleaned.split('\\').filter((part) => part && part !== '.' && part !== '..');
  return parts.join('\\');
}

export function buildFolderBrowseResult(
  libraryRoot: string,
  requestedRelativePath: string | undefined,
  allVideos: VideoRecord[]
): FolderBrowseResult {
  const currentRelativePath = normalizeRelFolder(requestedRelativePath ?? '');
  const rootLabel = path.basename(libraryRoot) || libraryRoot;

  const breadcrumbs: Array<{ name: string; relativePath: string }> = [
    { name: rootLabel, relativePath: '' },
  ];

  if (currentRelativePath) {
    const segments = currentRelativePath.split('\\');
    let acc = '';
    for (const seg of segments) {
      acc = acc ? `${acc}\\${seg}` : seg;
      breadcrumbs.push({ name: seg, relativePath: acc });
    }
  }

  const subfolderCounts = new Map<string, { name: string; relativePath: string; count: number }>();
  const directVideos: VideoRecord[] = [];

  const currentPrefix = currentRelativePath ? `${currentRelativePath.toLowerCase()}\\` : '';
  const currentLower = currentRelativePath.toLowerCase();

  for (const video of allVideos) {
    const videoRel = normalizeRelFolder(video.relativeFolder);
    const videoRelLower = videoRel.toLowerCase();

    if (videoRelLower === currentLower) {
      directVideos.push(video);
      continue;
    }

    let remainder = '';
    if (!currentRelativePath) {
      remainder = videoRel;
    } else if (videoRelLower.startsWith(currentPrefix)) {
      remainder = videoRel.slice(currentPrefix.length);
    } else {
      continue;
    }

    if (!remainder) {
      continue;
    }

    const firstChildSegment = remainder.split('\\')[0];
    const childRelPath = currentRelativePath
      ? `${currentRelativePath}\\${firstChildSegment}`
      : firstChildSegment;
    const childKey = childRelPath.toLowerCase();

    const existing = subfolderCounts.get(childKey);
    if (existing) {
      existing.count += 1;
    } else {
      subfolderCounts.set(childKey, {
        name: firstChildSegment,
        relativePath: childRelPath,
        count: 1,
      });
    }
  }

  const subfolders: FolderEntry[] = Array.from(subfolderCounts.values())
    .map((entry) => ({
      name: entry.name,
      relativePath: entry.relativePath,
      videoCount: entry.count,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

  directVideos.sort((a, b) =>
    a.fileName.localeCompare(b.fileName, undefined, { sensitivity: 'base' })
  );

  return {
    libraryRoot,
    currentRelativePath,
    breadcrumbs,
    subfolders,
    videos: directVideos,
  };
}
