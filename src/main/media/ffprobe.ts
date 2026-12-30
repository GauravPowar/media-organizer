import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { PathGuard } from '../security/pathGuard';
import type { VideoMetadataUpdate } from '../db/videoRepo';
import { resolveFfprobePath } from './binaries';

const execFileAsync = promisify(execFile);

interface FfprobeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  duration?: string;
}

interface FfprobeOutput {
  format?: {
    duration?: string;
  };
  streams?: FfprobeStream[];
}

export async function probeVideoMetadata(
  filePath: string,
  libraryRoot: string,
  ffprobeExecutable = resolveFfprobePath()
): Promise<VideoMetadataUpdate> {
  const safePath = PathGuard.assertInsideRoot(filePath, libraryRoot, 'video file');

  const { stdout } = await execFileAsync(
    ffprobeExecutable,
    [
      '-v',
      'quiet',
      '-print_format',
      'json',
      '-show_format',
      '-show_streams',
      safePath,
    ],
    {
      windowsHide: true,
      timeout: 20000,
      maxBuffer: 4 * 1024 * 1024,
    }
  );

  const parsed = JSON.parse(stdout) as FfprobeOutput;
  const streams = parsed.streams ?? [];
  const videoStream = streams.find((s) => s.codec_type === 'video');
  const audioStream = streams.find((s) => s.codec_type === 'audio');

  const rawDuration =
    parsed.format?.duration ??
    videoStream?.duration ??
    audioStream?.duration ??
    '0';
  const durationNum = Number.parseFloat(rawDuration);
  const durationSeconds = Number.isFinite(durationNum) && durationNum > 0 ? durationNum : 0;

  return {
    durationSeconds,
    width: typeof videoStream?.width === 'number' ? videoStream.width : 0,
    height: typeof videoStream?.height === 'number' ? videoStream.height : 0,
    videoCodec: videoStream?.codec_name ?? null,
    audioCodec: audioStream?.codec_name ?? null,
  };
}
