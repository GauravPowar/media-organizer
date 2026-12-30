import fs from 'node:fs';
import path from 'node:path';

function firstExisting(candidates: Array<string | undefined | null>): string | null {
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function getPackagedResourcesPath(): string | null {
  const resPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  return typeof resPath === 'string' && resPath.length > 0 ? resPath : null;
}

export function resolveFfmpegPath(): string {
  const packagedRes = getPackagedResourcesPath();
  let staticPkgPath: string | null = null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    staticPkgPath = require('ffmpeg-static') as string | null;
  } catch {
    staticPkgPath = null;
  }

  const resolved = firstExisting([
    packagedRes ? path.join(packagedRes, 'bin', 'win-x64', 'ffmpeg.exe') : null,
    path.resolve(process.cwd(), 'resources', 'bin', 'win-x64', 'ffmpeg.exe'),
    staticPkgPath,
  ]);

  if (!resolved) {
    throw new Error('Bundled ffmpeg.exe binary not found.');
  }
  return resolved;
}

export function resolveFfprobePath(): string {
  const packagedRes = getPackagedResourcesPath();
  let staticPkgPath: string | null = null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('ffprobe-static') as { path?: string };
    staticPkgPath = mod?.path ?? null;
  } catch {
    staticPkgPath = null;
  }

  const resolved = firstExisting([
    packagedRes ? path.join(packagedRes, 'bin', 'win-x64', 'ffprobe.exe') : null,
    path.resolve(process.cwd(), 'resources', 'bin', 'win-x64', 'ffprobe.exe'),
    staticPkgPath,
  ]);

  if (!resolved) {
    throw new Error('Bundled ffprobe.exe binary not found.');
  }
  return resolved;
}

export function resolveLibVlcDirectory(): string | null {
  const packagedRes = getPackagedResourcesPath();
  return firstExisting([
    packagedRes ? path.join(packagedRes, 'bin', 'win-x64', 'vlc') : null,
    path.resolve(process.cwd(), 'resources', 'bin', 'win-x64', 'vlc'),
  ]);
}
