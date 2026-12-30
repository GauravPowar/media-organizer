export const APP_NAME = 'My Videos';

export const DEFAULT_LIBRARY_ROOT = 'E:\\Media';

export const SUPPORTED_VIDEO_EXTENSIONS = [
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
] as const;

export const SUPPORTED_SUBTITLE_EXTENSIONS = ['.srt', '.vtt', '.ass', '.ssa'] as const;

export const PLAYBACK_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;

export const RESUME_THRESHOLD_SECONDS = 5;
export const COMPLETION_THRESHOLD_PERCENT = 95;

export const PROFILE_AVATAR_COLORS = [
  '#e50914',
  '#2563eb',
  '#10b981',
  '#d97706',
  '#7c3aed',
  '#ec4899',
  '#0891b2',
  '#64748b',
] as const;

export const PROFILE_AVATAR_STYLES = [
  'classic-smile',
  'sunglasses',
  'visor',
  'whiskers',
  'robot',
  'bolt',
  'star',
  'minimal',
] as const;

export const AUDIO_LANGUAGE_OPTIONS = [
  { code: 'default', label: 'File Default' },
  { code: 'en', label: 'English' },
  { code: 'ja', label: 'Japanese' },
  { code: 'hi', label: 'Hindi' },
  { code: 'ko', label: 'Korean' },
  { code: 'zh', label: 'Chinese' },
  { code: 'es', label: 'Spanish' },
  { code: 'fr', label: 'French' },
  { code: 'de', label: 'German' },
] as const;
