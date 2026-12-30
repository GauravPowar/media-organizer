import koffi from 'koffi';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { resolveLibVlcDirectory } from '../media/binaries';

export enum LibVlcState {
  NothingSpecial = 0,
  Opening = 1,
  Buffering = 2,
  Playing = 3,
  Paused = 4,
  Stopped = 5,
  Ended = 6,
  Error = 7,
}

export interface LibVlcTrackItem {
  id: number;
  name: string;
}

const TrackDescStruct = koffi.struct('libvlc_track_description_t', {
  i_id: 'int32',
  psz_name: 'str',
  p_next: 'void*',
});

interface LibVlcApi {
  libvlc_get_version: () => string;
  libvlc_errmsg: () => string | null;
  libvlc_new: (argc: number, argv: string[]) => unknown;
  libvlc_release: (instance: unknown) => void;
  libvlc_media_new_path: (instance: unknown, filePath: string) => unknown;
  libvlc_media_release: (media: unknown) => void;
  libvlc_media_player_new: (instance: unknown) => unknown;
  libvlc_media_player_set_media: (mp: unknown, media: unknown) => void;
  libvlc_media_player_release: (mp: unknown) => void;
  libvlc_media_player_set_hwnd: (mp: unknown, hwnd: bigint) => void;
  libvlc_video_set_mouse_input: (mp: unknown, on: number) => void;
  libvlc_video_set_key_input: (mp: unknown, on: number) => void;
  libvlc_media_player_play: (mp: unknown) => number;
  libvlc_media_player_set_pause: (mp: unknown, doPause: number) => void;
  libvlc_media_player_stop: (mp: unknown) => void;
  libvlc_media_player_is_playing: (mp: unknown) => number;
  libvlc_media_player_get_state: (mp: unknown) => number;
  libvlc_media_player_get_length: (mp: unknown) => number;
  libvlc_media_player_get_time: (mp: unknown) => number;
  libvlc_media_player_set_time: (mp: unknown, timeMs: number) => void;
  libvlc_media_player_set_rate: (mp: unknown, rate: number) => number;
  libvlc_media_player_get_rate: (mp: unknown) => number;
  libvlc_audio_get_volume: (mp: unknown) => number;
  libvlc_audio_set_volume: (mp: unknown, volume: number) => number;
  libvlc_audio_get_mute: (mp: unknown) => number;
  libvlc_audio_set_mute: (mp: unknown, status: number) => void;
  libvlc_audio_get_track_description: (mp: unknown) => unknown;
  libvlc_audio_get_track: (mp: unknown) => number;
  libvlc_audio_set_track: (mp: unknown, track: number) => number;
  libvlc_video_get_spu_description: (mp: unknown) => unknown;
  libvlc_video_get_spu: (mp: unknown) => number;
  libvlc_video_set_spu: (mp: unknown, spu: number) => number;
  libvlc_track_description_list_release: (list: unknown) => void;
  libvlc_media_player_add_slave: (
    mp: unknown,
    slaveType: number,
    uri: string,
    select: boolean
  ) => number;
}

let cachedApi: LibVlcApi | null = null;
let cachedVlcDir: string | null = null;

function loadLibVlcApi(): { api: LibVlcApi; vlcDir: string } {
  if (cachedApi && cachedVlcDir) {
    return { api: cachedApi, vlcDir: cachedVlcDir };
  }

  const vlcDir = resolveLibVlcDirectory();
  if (!vlcDir) {
    throw new Error(
      'Bundled 64-bit libVLC runtime directory not found. Run scripts/fetch-runtime-deps.mjs first.'
    );
  }

  process.env.VLC_PLUGIN_PATH = path.join(vlcDir, 'plugins');
  // Load libvlccore.dll explicitly first so libvlc.dll resolves it from the bundled folder
  koffi.load(path.join(vlcDir, 'libvlccore.dll'));
  const lib = koffi.load(path.join(vlcDir, 'libvlc.dll'));

  cachedApi = {
    libvlc_get_version: lib.func('const char* libvlc_get_version()'),
    libvlc_errmsg: lib.func('const char* libvlc_errmsg()'),
    libvlc_new: lib.func('void* libvlc_new(int argc, const char** argv)'),
    libvlc_release: lib.func('void libvlc_release(void* instance)'),
    libvlc_media_new_path: lib.func('void* libvlc_media_new_path(void* instance, const char* path)'),
    libvlc_media_release: lib.func('void libvlc_media_release(void* media)'),
    libvlc_media_player_new: lib.func('void* libvlc_media_player_new(void* instance)'),
    libvlc_media_player_set_media: lib.func(
      'void libvlc_media_player_set_media(void* mp, void* media)'
    ),
    libvlc_media_player_release: lib.func('void libvlc_media_player_release(void* mp)'),
    libvlc_media_player_set_hwnd: lib.func(
      'void libvlc_media_player_set_hwnd(void* mp, uintptr hwnd)'
    ),
    libvlc_video_set_mouse_input: lib.func(
      'void libvlc_video_set_mouse_input(void* mp, uint32 on)'
    ),
    libvlc_video_set_key_input: lib.func(
      'void libvlc_video_set_key_input(void* mp, uint32 on)'
    ),
    libvlc_media_player_play: lib.func('int libvlc_media_player_play(void* mp)'),
    libvlc_media_player_set_pause: lib.func(
      'void libvlc_media_player_set_pause(void* mp, int do_pause)'
    ),
    libvlc_media_player_stop: lib.func('void libvlc_media_player_stop(void* mp)'),
    libvlc_media_player_is_playing: lib.func('int libvlc_media_player_is_playing(void* mp)'),
    libvlc_media_player_get_state: lib.func('int libvlc_media_player_get_state(void* mp)'),
    libvlc_media_player_get_length: lib.func('int64 libvlc_media_player_get_length(void* mp)'),
    libvlc_media_player_get_time: lib.func('int64 libvlc_media_player_get_time(void* mp)'),
    libvlc_media_player_set_time: lib.func(
      'void libvlc_media_player_set_time(void* mp, int64 time_ms)'
    ),
    libvlc_media_player_set_rate: lib.func(
      'int libvlc_media_player_set_rate(void* mp, float rate)'
    ),
    libvlc_media_player_get_rate: lib.func('float libvlc_media_player_get_rate(void* mp)'),
    libvlc_audio_get_volume: lib.func('int libvlc_audio_get_volume(void* mp)'),
    libvlc_audio_set_volume: lib.func('int libvlc_audio_set_volume(void* mp, int volume)'),
    libvlc_audio_get_mute: lib.func('int libvlc_audio_get_mute(void* mp)'),
    libvlc_audio_set_mute: lib.func('void libvlc_audio_set_mute(void* mp, int status)'),
    libvlc_audio_get_track_description: lib.func(
      'void* libvlc_audio_get_track_description(void* mp)'
    ),
    libvlc_audio_get_track: lib.func('int libvlc_audio_get_track(void* mp)'),
    libvlc_audio_set_track: lib.func('int libvlc_audio_set_track(void* mp, int track)'),
    libvlc_video_get_spu_description: lib.func(
      'void* libvlc_video_get_spu_description(void* mp)'
    ),
    libvlc_video_get_spu: lib.func('int libvlc_video_get_spu(void* mp)'),
    libvlc_video_set_spu: lib.func('int libvlc_video_set_spu(void* mp, int spu)'),
    libvlc_track_description_list_release: lib.func(
      'void libvlc_track_description_list_release(void* list)'
    ),
    libvlc_media_player_add_slave: lib.func(
      'int libvlc_media_player_add_slave(void* mp, int type, const char* uri, bool select)'
    ),
  };
  cachedVlcDir = vlcDir;
  return { api: cachedApi, vlcDir };
}

export class LibVlcPlayer {
  private readonly api: LibVlcApi;
  private instance: unknown;
  private player: unknown;

  constructor(targetHwnd?: bigint) {
    const { api } = loadLibVlcApi();
    this.api = api;

    const args = [
      '--no-video-title-show',
      '--no-osd',
      '--ignore-config',
      '--quiet',
      '--no-sub-autodetect-file',
      '--avcodec-hw=any',
    ];
    this.instance = this.api.libvlc_new(args.length, args);
    if (!this.instance) {
      throw new Error(`libvlc_new failed: ${this.api.libvlc_errmsg() ?? 'unknown error'}`);
    }

    this.player = this.api.libvlc_media_player_new(this.instance);
    if (!this.player) {
      this.api.libvlc_release(this.instance);
      this.instance = null;
      throw new Error('libvlc_media_player_new failed');
    }

    this.api.libvlc_video_set_mouse_input(this.player, 0);
    this.api.libvlc_video_set_key_input(this.player, 0);

    if (targetHwnd && targetHwnd !== 0n) {
      this.api.libvlc_media_player_set_hwnd(this.player, targetHwnd);
    }
  }

  getVersion(): string {
    return this.api.libvlc_get_version();
  }

  setHwnd(hwnd: bigint): void {
    if (!this.player) return;
    this.api.libvlc_media_player_set_hwnd(this.player, hwnd);
  }

  openAndPlay(filePath: string): void {
    if (!this.instance || !this.player) {
      throw new Error('LibVlcPlayer has been disposed');
    }
    const media = this.api.libvlc_media_new_path(this.instance, filePath);
    if (!media) {
      throw new Error(`Unable to open media file: ${filePath}`);
    }
    try {
      this.api.libvlc_media_player_set_media(this.player, media);
      const rc = this.api.libvlc_media_player_play(this.player);
      if (rc !== 0) {
        throw new Error(`libVLC play failed: ${this.api.libvlc_errmsg() ?? `code ${rc}`}`);
      }
    } finally {
      this.api.libvlc_media_release(media);
    }
  }

  setPaused(paused: boolean): void {
    if (!this.player) return;
    this.api.libvlc_media_player_set_pause(this.player, paused ? 1 : 0);
  }

  stop(): void {
    if (!this.player) return;
    this.api.libvlc_media_player_stop(this.player);
  }

  getState(): LibVlcState {
    if (!this.player) return LibVlcState.Stopped;
    return this.api.libvlc_media_player_get_state(this.player) as LibVlcState;
  }

  isPlaying(): boolean {
    if (!this.player) return false;
    return this.api.libvlc_media_player_is_playing(this.player) === 1;
  }

  getDurationSeconds(): number {
    if (!this.player) return 0;
    const ms = Number(this.api.libvlc_media_player_get_length(this.player));
    return ms > 0 ? ms / 1000 : 0;
  }

  getPositionSeconds(): number {
    if (!this.player) return 0;
    const ms = Number(this.api.libvlc_media_player_get_time(this.player));
    return ms >= 0 ? ms / 1000 : 0;
  }

  seekSeconds(seconds: number): void {
    if (!this.player) return;
    const clampedMs = Math.max(0, Math.round(seconds * 1000));
    this.api.libvlc_media_player_set_time(this.player, clampedMs);
  }

  setRate(rate: number): void {
    if (!this.player) return;
    this.api.libvlc_media_player_set_rate(this.player, rate);
  }

  getRate(): number {
    if (!this.player) return 1;
    const rate = this.api.libvlc_media_player_get_rate(this.player);
    return Number.isFinite(rate) && rate > 0 ? Number(rate.toFixed(2)) : 1;
  }

  setVolume(volume: number): void {
    if (!this.player) return;
    const clamped = Math.min(100, Math.max(0, Math.round(volume)));
    this.api.libvlc_audio_set_volume(this.player, clamped);
  }

  getVolume(): number {
    if (!this.player) return 85;
    const vol = this.api.libvlc_audio_get_volume(this.player);
    return vol >= 0 ? Math.min(100, vol) : 85;
  }

  setMuted(muted: boolean): void {
    if (!this.player) return;
    this.api.libvlc_audio_set_mute(this.player, muted ? 1 : 0);
  }

  isMuted(): boolean {
    if (!this.player) return false;
    return this.api.libvlc_audio_get_mute(this.player) === 1;
  }

  getAudioTracks(): LibVlcTrackItem[] {
    if (!this.player) return [];
    const head = this.api.libvlc_audio_get_track_description(this.player);
    return this.readTrackList(head);
  }

  getActiveAudioTrack(): number {
    if (!this.player) return -1;
    return this.api.libvlc_audio_get_track(this.player);
  }

  setAudioTrack(trackId: number): void {
    if (!this.player) return;
    this.api.libvlc_audio_set_track(this.player, trackId);
  }

  getSubtitleTracks(): LibVlcTrackItem[] {
    if (!this.player) return [];
    const head = this.api.libvlc_video_get_spu_description(this.player);
    return this.readTrackList(head);
  }

  getActiveSubtitleTrack(): number {
    if (!this.player) return -1;
    return this.api.libvlc_video_get_spu(this.player);
  }

  setSubtitleTrack(spuId: number): void {
    if (!this.player) return;
    this.api.libvlc_video_set_spu(this.player, spuId);
  }

  addExternalSubtitle(subtitleFilePath: string, select = true): boolean {
    if (!this.player) return false;
    const uri = pathToFileURL(subtitleFilePath).toString();
    // 0 = libvlc_media_slave_type_subtitle
    return this.api.libvlc_media_player_add_slave(this.player, 0, uri, select) === 0;
  }

  private readTrackList(headPtr: unknown): LibVlcTrackItem[] {
    if (!headPtr) return [];
    const result: LibVlcTrackItem[] = [];
    try {
      let currentPtr: unknown = headPtr;
      let guard = 0;
      while (currentPtr && guard < 128) {
        guard += 1;
        const decoded = koffi.decode(currentPtr, TrackDescStruct) as {
          i_id: number;
          psz_name: string | null;
          p_next: unknown;
        };
        result.push({
          id: decoded.i_id,
          name: decoded.psz_name ?? `Track ${decoded.i_id}`,
        });
        currentPtr = decoded.p_next;
      }
    } finally {
      this.api.libvlc_track_description_list_release(headPtr);
    }
    return result;
  }

  dispose(): void {
    if (this.player) {
      try {
        this.api.libvlc_media_player_stop(this.player);
      } catch {
        // Ignore stop error on dispose
      }
      this.api.libvlc_media_player_release(this.player);
      this.player = null;
    }
    if (this.instance) {
      this.api.libvlc_release(this.instance);
      this.instance = null;
    }
  }
}
