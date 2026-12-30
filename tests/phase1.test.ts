import { describe, expect, it } from 'vitest';
import {
  APP_NAME,
  DEFAULT_LIBRARY_ROOT,
  SUPPORTED_SUBTITLE_EXTENSIONS,
  SUPPORTED_VIDEO_EXTENSIONS,
} from '../src/shared/constants';
import { IPC_CHANNELS } from '../src/shared/ipc';

describe('Phase 1: Core Constants & IPC Contract', () => {
  it('configures default root as E:\\Media and required video formats', () => {
    expect(APP_NAME).toBe('My Videos');
    expect(DEFAULT_LIBRARY_ROOT).toBe('E:\\Media');
    expect(SUPPORTED_VIDEO_EXTENSIONS).toEqual([
      '.mp4',
      '.mkv',
      '.avi',
      '.mov',
      '.wmv',
      '.m4v',
      '.webm',
      '.mpeg',
      '.mpg',
      '.ts',
      '.flv',
    ]);
    expect(SUPPORTED_SUBTITLE_EXTENSIONS).toEqual(['.srt', '.vtt', '.ass', '.ssa']);
  });

  it('defines unique scoped IPC channel names including core app channels', () => {
    const channels = Object.values(IPC_CHANNELS);
    expect(new Set(channels).size).toBe(channels.length);
    expect(channels).toEqual(
      expect.arrayContaining([
        'app:get-info',
        'app:ping',
        'app:toggle-fullscreen',
        'app:is-fullscreen',
      ])
    );
  });
});
