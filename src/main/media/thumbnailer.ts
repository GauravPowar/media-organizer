import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { PathGuard } from '../security/pathGuard';
import { resolveFfmpegPath } from './binaries';

const execFileAsync = promisify(execFile);

export function computeThumbnailSeekSeconds(durationSeconds: number): number {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return 0;
  }
  if (durationSeconds >= 20) {
    return Number(Math.min(Math.max(durationSeconds * 0.15, 8), 180).toFixed(2));
  }
  if (durationSeconds >= 2) {
    return Number((durationSeconds * 0.35).toFixed(2));
  }
  return 0;
}

export function getThumbnailOutputPath(thumbnailsDir: string, filePath: string): string {
  const key = PathGuard.normalizeForCompare(PathGuard.resolveCanonical(filePath));
  const hash = crypto.createHash('sha256').update(key).digest('hex');
  return path.join(path.resolve(thumbnailsDir), `${hash}.jpg`);
}

async function runFfmpegFrame(
  ffmpegExecutable: string,
  videoPath: string,
  seekSeconds: number,
  tempOutPath: string
): Promise<boolean> {
  const args = ['-y'];
  if (seekSeconds > 0) {
    args.push('-ss', String(seekSeconds));
  }
  args.push(
    '-i',
    videoPath,
    '-frames:v',
    '1',
    '-vf',
    "scale='min(640,iw)':-2",
    '-q:v',
    '3',
    '-f',
    'image2',
    tempOutPath
  );

  try {
    await execFileAsync(ffmpegExecutable, args, {
      windowsHide: true,
      timeout: 25000,
      maxBuffer: 2 * 1024 * 1024,
    });
    const stat = await fs.promises.stat(tempOutPath);
    return stat.isFile() && stat.size > 0;
  } catch {
    return false;
  }
}

export async function generateVideoThumbnail(params: {
  filePath: string;
  libraryRoot: string;
  thumbnailsDir: string;
  durationSeconds: number;
  ffmpegExecutable?: string;
}): Promise<string> {
  const ffmpegExecutable = params.ffmpegExecutable ?? resolveFfmpegPath();
  const safeVideoPath = PathGuard.assertInsideRoot(
    params.filePath,
    params.libraryRoot,
    'video file'
  );

  const resolvedThumbDir = path.resolve(params.thumbnailsDir);
  await fs.promises.mkdir(resolvedThumbDir, { recursive: true });

  const finalPath = PathGuard.assertInsideRoot(
    getThumbnailOutputPath(resolvedThumbDir, safeVideoPath),
    resolvedThumbDir,
    'thumbnail output'
  );
  const tempPath = `${finalPath}.${process.pid}.${Date.now()}.tmp.jpg`;

  try {
    const preferredSeek = computeThumbnailSeekSeconds(params.durationSeconds);
    let ok = await runFfmpegFrame(ffmpegExecutable, safeVideoPath, preferredSeek, tempPath);

    if (!ok && preferredSeek > 0) {
      ok = await runFfmpegFrame(ffmpegExecutable, safeVideoPath, 0, tempPath);
    }

    if (!ok) {
      throw new Error(`Failed to extract thumbnail for ${path.basename(safeVideoPath)}`);
    }

    await fs.promises.rename(tempPath, finalPath);
    return finalPath;
  } finally {
    if (fs.existsSync(tempPath)) {
      await fs.promises.rm(tempPath, { force: true }).catch(() => undefined);
    }
  }
}
