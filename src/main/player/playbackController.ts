import { BrowserWindow, dialog, screen } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { PipBoundsPatch, PlayVideoRequest } from '../../shared/ipc';
import type {
  AudioLanguagePreference,
  AudioTrack,
  PlaybackState,
  SubtitleTrack,
  VideoRecord,
} from '../../shared/types';
import { HistoryRepo } from '../db/historyRepo';
import { ProfileRepo } from '../db/profileRepo';
import { SettingsRepo } from '../db/settingsRepo';
import { VideoRepo } from '../db/videoRepo';
import { findSidecarSubtitles } from '../media/scanner';
import { PathGuard } from '../security/pathGuard';
import {
  createPipHostWindow,
  createPipOverlayWindow,
  createPlayerOverlayWindow,
} from '../windows';
import { LibVlcPlayer, LibVlcState } from './libvlc';
import {
  createVideoHostHwnd,
  destroyVideoHostHwnd,
  extractNativeHwnd,
  getCursorScreenPointPhys,
  getWin32ClientScreenRect,
  getWindowScreenRect,
  isAnyMouseButtonDown,
  isVideoHostTopmost,
  measureWindowZOrder,
  moveHwndNoSize,
  setHwndScreenRect,
  setVideoHostOwner,
  setVideoHostTopmost,
  setVideoHostVisible,
  syncVideoHostHwnd,
} from './win32';

const AUDIO_LANG_PATTERNS: Record<Exclude<AudioLanguagePreference, 'default'>, RegExp> = {
  en: /\b(en|eng|english)\b/i,
  ja: /\b(ja|jp|jpn|japanese)\b|日本/i,
  hi: /\b(hi|hin|hindi)\b|हिन्दी/i,
  ko: /\b(ko|kor|korean)\b|한국/i,
  zh: /\b(zh|zho|chi|chinese|mandarin|cantonese)\b|中文|國語|国语/i,
  es: /\b(es|spa|spanish|español)\b/i,
  fr: /\b(fr|fra|fre|french|français)\b/i,
  de: /\b(de|deu|ger|german|deutsch)\b/i,
};

export function pickPreferredAudioTrack(
  tracks: AudioTrack[],
  preferredLang: AudioLanguagePreference
): AudioTrack | null {
  if (preferredLang === 'default' || tracks.length <= 1) return null;
  const pattern = AUDIO_LANG_PATTERNS[preferredLang];
  if (!pattern) return null;
  const isCommentary = (t: AudioTrack) => /\bcommentary\b/i.test(t.label);
  return (
    tracks.find((t) => pattern.test(`${t.language ?? ''} ${t.label}`) && !isCommentary(t)) ??
    tracks.find((t) => pattern.test(`${t.language ?? ''} ${t.label}`)) ??
    null
  );
}

function extractLanguageHint(label: string): string | undefined {
  const bracket = label.match(/\[([^\]]{2,24})\]/);
  if (bracket?.[1]) return bracket[1].trim();
  const paren = label.match(/\(([A-Za-z][A-Za-z\s-]{1,20})\)/);
  if (paren?.[1]) return paren[1].trim();
  return undefined;
}

export function pickPreferredSubtitleTrack(tracks: SubtitleTrack[]): SubtitleTrack | null {
  if (tracks.length === 0) return null;
  const isEng = (t: SubtitleTrack) =>
    /\b(en|eng|english)\b/i.test(`${t.language ?? ''} ${t.label}`);
  const isForcedOrSigns = (t: SubtitleTrack) => /\b(forced|signs?|songs?)\b/i.test(t.label);

  const engExternalFull = tracks.find(
    (t) => t.source === 'external' && isEng(t) && !isForcedOrSigns(t)
  );
  if (engExternalFull) return engExternalFull;

  const engExternal = tracks.find((t) => t.source === 'external' && isEng(t));
  if (engExternal) return engExternal;

  const anyExternal = tracks.find((t) => t.source === 'external');
  if (anyExternal) return anyExternal;

  const engDialogue = tracks.find(
    (t) =>
      /\b(en|eng|english|dialogue|full)\b/i.test(`${t.language ?? ''} ${t.label}`) &&
      !isForcedOrSigns(t)
  );
  if (engDialogue) return engDialogue;

  const engAny = tracks.find((t) => isEng(t));
  if (engAny) return engAny;

  return tracks[0];
}

export class PlaybackController {
  private overlayWindow: BrowserWindow | null = null;
  private pipHostWindow: BrowserWindow | null = null;
  private pipOverlayWindow: BrowserWindow | null = null;
  private videoHostHwnd: bigint = 0n;
  private vlc: LibVlcPlayer | null = null;
  private pollTimer: NodeJS.Timeout | null = null;
  private transientTimers = new Set<NodeJS.Timeout>();
  private cleanupListeners: Array<() => void> = [];
  private pipCleanupListeners: Array<() => void> = [];
  private pipGestureTimer: NodeJS.Timeout | null = null;
  private pipGestureState: {
    mode: 'drag' | 'resize-se' | 'resize-nw';
    startCursorPhys: { x: number; y: number };
    startRectPhys: { x: number; y: number; width: number; height: number };
    moved: boolean;
    startedAt: number;
  } | null = null;
  private lastDragMoved = false;
  private pipSyncing = false;
  private lastPipBounds: { x: number; y: number; width: number; height: number } | null = null;
  private tearingDownPip = false;
  private pendingAutoEnableSubtitles = false;
  private pendingAutoLoadSidecar = false;
  private pendingAutoAudioLang: AudioLanguagePreference = 'default';
  private userSelectedAudioInSession = false;
  private userDisabledSubtitlesInSession = false;
  private activeVideoProfileId: number | null = null;
  private lastSavedTickAt = 0;
  private lastTrackRecheckAt = 0;
  private trackRecheckCount = 0;
  private pendingSeekSeconds = 0;
  private tracksLoaded = false;
  private externalSpuIdByPath = new Map<string, number>();
  private sidecarSubtitles: SubtitleTrack[] = [];
  private manuallyAddedSubtitles: SubtitleTrack[] = [];
  private isDisposing = false;

  private state: PlaybackState = {
    isOpen: false,
    video: null,
    isPlaying: false,
    isPaused: false,
    positionSeconds: 0,
    durationSeconds: 0,
    volume: 85,
    isMuted: false,
    rate: 1,
    isFullscreen: false,
    isPip: false,
    audioTracks: [],
    activeAudioTrackId: null,
    subtitleTracks: [],
    activeSubtitleId: null,
    queue: [],
    queueIndex: -1,
    playlistId: null,
    error: null,
  };

  constructor(
    private readonly mainWindow: BrowserWindow,
    private readonly videoRepo: VideoRepo,
    private readonly historyRepo: HistoryRepo,
    private readonly settingsRepo: SettingsRepo,
    private readonly options: {
      profileRepo?: ProfileRepo;
      onLibraryChanged?: () => void;
      onStateBroadcast?: (state: PlaybackState) => void;
      headless?: boolean;
    } = {}
  ) {
    this.attachWindowLifecycle();
  }

  private scheduleTimer(fn: () => void, delayMs: number): void {
    const handle = setTimeout(() => {
      this.transientTimers.delete(handle);
      if (!this.isDisposing) {
        fn();
      }
    }, delayMs);
    this.transientTimers.add(handle);
  }

  private clearTransientTimers(): void {
    for (const handle of this.transientTimers) {
      clearTimeout(handle);
    }
    this.transientTimers.clear();
  }

  private attachWindowLifecycle(): void {
    if (this.options.headless) {
      return;
    }
    const sync = () => this.syncBounds();
    const syncAnimated = () => {
      this.syncBounds();
      this.scheduleTimer(() => {
        if (this.state.isOpen) {
          this.syncBounds();
        }
      }, 140);
    };

    const onFocus = () => {
      if (this.state.isOpen) {
        this.syncBounds();
      }
    };
    const onEnterFullscreen = () => {
      this.state.isFullscreen = true;
      syncAnimated();
      if (this.state.isOpen && this.overlayWindow && !this.overlayWindow.isDestroyed()) {
        this.overlayWindow.focus();
      }
      this.broadcastState();
    };
    const onLeaveFullscreen = () => {
      this.state.isFullscreen = false;
      syncAnimated();
      if (this.state.isOpen && this.overlayWindow && !this.overlayWindow.isDestroyed()) {
        this.overlayWindow.focus();
      }
      this.broadcastState();
    };
    const onHideOrMinimize = () => {
      if (this.state.isPip) {
        // Picture-in-Picture floats independently even when mainWindow minimizes or hides
        syncAnimated();
        return;
      }
      if (this.videoHostHwnd !== 0n) {
        setVideoHostVisible(this.videoHostHwnd, false);
      }
      if (this.overlayWindow && !this.overlayWindow.isDestroyed()) {
        this.overlayWindow.hide();
      }
    };
    const onShowOrRestore = () => {
      if (this.state.isOpen && !this.state.isPip) {
        if (this.videoHostHwnd !== 0n) {
          setVideoHostVisible(this.videoHostHwnd, true);
        }
        if (this.overlayWindow && !this.overlayWindow.isDestroyed()) {
          this.overlayWindow.showInactive();
        }
        syncAnimated();
      } else if (this.state.isOpen && this.state.isPip) {
        syncAnimated();
      }
    };
    const onDisplayChange = () => {
      if (this.state.isOpen) {
        if (this.state.isPip) {
          this.setPipBounds({});
        }
        syncAnimated();
      }
    };
    const onClose = () => {
      this.isDisposing = true;
      this.saveCurrentProgress();
      this.dispose();
    };

    this.mainWindow.on('move', sync);
    this.mainWindow.on('moved', sync);
    this.mainWindow.on('resize', sync);
    this.mainWindow.on('resized', sync);
    this.mainWindow.on('maximize', syncAnimated);
    this.mainWindow.on('unmaximize', syncAnimated);
    this.mainWindow.on('focus', onFocus);
    this.mainWindow.on('enter-full-screen', onEnterFullscreen);
    this.mainWindow.on('leave-full-screen', onLeaveFullscreen);
    this.mainWindow.on('minimize', onHideOrMinimize);
    this.mainWindow.on('hide', onHideOrMinimize);
    this.mainWindow.on('restore', onShowOrRestore);
    this.mainWindow.on('show', onShowOrRestore);
    this.mainWindow.on('close', onClose);

    screen.on('display-metrics-changed', onDisplayChange);
    screen.on('display-added', onDisplayChange);
    screen.on('display-removed', onDisplayChange);

    this.cleanupListeners.push(() => {
      if (!this.mainWindow.isDestroyed()) {
        this.mainWindow.off('move', sync);
        this.mainWindow.off('moved', sync);
        this.mainWindow.off('resize', sync);
        this.mainWindow.off('resized', sync);
        this.mainWindow.off('maximize', syncAnimated);
        this.mainWindow.off('unmaximize', syncAnimated);
        this.mainWindow.off('focus', onFocus);
        this.mainWindow.off('enter-full-screen', onEnterFullscreen);
        this.mainWindow.off('leave-full-screen', onLeaveFullscreen);
        this.mainWindow.off('minimize', onHideOrMinimize);
        this.mainWindow.off('hide', onHideOrMinimize);
        this.mainWindow.off('restore', onShowOrRestore);
        this.mainWindow.off('show', onShowOrRestore);
        this.mainWindow.off('close', onClose);
      }
      screen.off('display-metrics-changed', onDisplayChange);
      screen.off('display-added', onDisplayChange);
      screen.off('display-removed', onDisplayChange);
    });
  }

  private ensureVideoSurface(): void {
    if (this.options.headless) {
      return;
    }

    if (!this.overlayWindow || this.overlayWindow.isDestroyed()) {
      this.overlayWindow = createPlayerOverlayWindow(this.mainWindow);
      this.overlayWindow.webContents.once('did-finish-load', () => {
        if (this.state.isOpen) {
          this.syncBounds();
          this.broadcastState();
        }
      });
      this.overlayWindow.on('close', (e) => {
        if (!this.isDisposing) {
          e.preventDefault();
          this.closePlayer();
        }
      });
    }

    if (this.videoHostHwnd === 0n) {
      const ownerHwnd = extractNativeHwnd(this.mainWindow.getNativeWindowHandle());
      this.videoHostHwnd = createVideoHostHwnd(ownerHwnd);
    }
  }

  syncBounds(): void {
    if (this.options.headless) {
      return;
    }

    if (this.state.isPip && this.pipHostWindow && !this.pipHostWindow.isDestroyed()) {
      if (this.pipSyncing) {
        return;
      }
      this.pipSyncing = true;
      try {
        const pipHostHwnd = extractNativeHwnd(this.pipHostWindow.getNativeWindowHandle());
        const hostRect = getWin32ClientScreenRect(pipHostHwnd);
        let pipOverlayHwnd = 0n;
        if (this.pipOverlayWindow && !this.pipOverlayWindow.isDestroyed()) {
          pipOverlayHwnd = extractNativeHwnd(this.pipOverlayWindow.getNativeWindowHandle());
          const ovRect = getWindowScreenRect(pipOverlayHwnd);
          if (
            ovRect &&
            ovRect.width === hostRect.width &&
            ovRect.height === hostRect.height
          ) {
            if (ovRect.x !== hostRect.x || ovRect.y !== hostRect.y) {
              moveHwndNoSize(pipOverlayHwnd, hostRect.x, hostRect.y);
            }
          } else {
            this.pipOverlayWindow.setResizable(true);
            setHwndScreenRect(
              pipOverlayHwnd,
              hostRect.x,
              hostRect.y,
              hostRect.width,
              hostRect.height
            );
            this.pipOverlayWindow.setResizable(false);
          }
        }
        if (this.videoHostHwnd !== 0n) {
          this.ensurePipTopmost(pipHostHwnd, pipOverlayHwnd);
          const videoRect = getWindowScreenRect(this.videoHostHwnd);
          if (
            videoRect &&
            videoRect.width === hostRect.width &&
            videoRect.height === hostRect.height
          ) {
            moveHwndNoSize(this.videoHostHwnd, hostRect.x, hostRect.y, pipOverlayHwnd);
          } else {
            syncVideoHostHwnd(this.videoHostHwnd, pipHostHwnd, pipOverlayHwnd);
          }
        }
      } finally {
        this.pipSyncing = false;
      }
      return;
    }

    if (this.mainWindow.isDestroyed()) {
      return;
    }
    let overlayHwnd = 0n;
    if (this.overlayWindow && !this.overlayWindow.isDestroyed()) {
      const bounds = this.mainWindow.getContentBounds();
      this.overlayWindow.setBounds({
        x: bounds.x,
        y: bounds.y,
        width: Math.max(320, bounds.width),
        height: Math.max(240, bounds.height),
      });
      overlayHwnd = extractNativeHwnd(this.overlayWindow.getNativeWindowHandle());
    }
    if (this.videoHostHwnd !== 0n) {
      const ownerHwnd = extractNativeHwnd(this.mainWindow.getNativeWindowHandle());
      syncVideoHostHwnd(this.videoHostHwnd, ownerHwnd, overlayHwnd);
    }
  }

  private ensurePipTopmost(
    pipHostHwnd: bigint,
    pipOverlayHwnd: bigint,
    force = false
  ): void {
    const needHost = force || !isVideoHostTopmost(pipHostHwnd);
    const needOverlay = force || (pipOverlayHwnd !== 0n && !isVideoHostTopmost(pipOverlayHwnd));
    const needVideo = force || (this.videoHostHwnd !== 0n && !isVideoHostTopmost(this.videoHostHwnd));
    if (needHost || needOverlay || needVideo) {
      setVideoHostTopmost(pipHostHwnd, true);
      if (pipOverlayHwnd !== 0n) {
        setVideoHostTopmost(pipOverlayHwnd, true);
      }
      if (this.videoHostHwnd !== 0n) {
        setVideoHostTopmost(this.videoHostHwnd, true);
      }
    }
  }

  private movePipSurfacesPhys(physX: number, physY: number): void {
    if (!this.pipHostWindow || this.pipHostWindow.isDestroyed() || this.pipSyncing) {
      return;
    }
    this.pipSyncing = true;
    try {
      const pipHostHwnd = extractNativeHwnd(this.pipHostWindow.getNativeWindowHandle());
      moveHwndNoSize(pipHostHwnd, physX, physY);
      const hostRect = getWin32ClientScreenRect(pipHostHwnd);
      let pipOverlayHwnd = 0n;
      if (this.pipOverlayWindow && !this.pipOverlayWindow.isDestroyed()) {
        pipOverlayHwnd = extractNativeHwnd(this.pipOverlayWindow.getNativeWindowHandle());
        moveHwndNoSize(pipOverlayHwnd, hostRect.x, hostRect.y);
      }
      if (this.videoHostHwnd !== 0n) {
        this.ensurePipTopmost(pipHostHwnd, pipOverlayHwnd);
        const videoRect = getWindowScreenRect(this.videoHostHwnd);
        if (
          videoRect &&
          videoRect.width === hostRect.width &&
          videoRect.height === hostRect.height
        ) {
          moveHwndNoSize(this.videoHostHwnd, hostRect.x, hostRect.y, pipOverlayHwnd);
        } else {
          syncVideoHostHwnd(this.videoHostHwnd, pipHostHwnd, pipOverlayHwnd);
        }
      }
      this.lastPipBounds = screen.screenToDipRect(null, hostRect);
    } finally {
      this.pipSyncing = false;
    }
  }

  private resizePipSurfacesPhys(
    physX: number,
    physY: number,
    physWidth: number,
    physHeight: number
  ): void {
    if (!this.pipHostWindow || this.pipHostWindow.isDestroyed() || this.pipSyncing) {
      return;
    }
    this.pipSyncing = true;
    try {
      const w = Math.max(1, Math.round(physWidth));
      const h = Math.max(1, Math.round(physHeight));
      const pipHostHwnd = extractNativeHwnd(this.pipHostWindow.getNativeWindowHandle());
      this.pipHostWindow.setResizable(true);
      setHwndScreenRect(pipHostHwnd, physX, physY, w, h);
      this.pipHostWindow.setResizable(false);
      const hostRect = getWin32ClientScreenRect(pipHostHwnd);
      let pipOverlayHwnd = 0n;
      if (this.pipOverlayWindow && !this.pipOverlayWindow.isDestroyed()) {
        pipOverlayHwnd = extractNativeHwnd(this.pipOverlayWindow.getNativeWindowHandle());
        this.pipOverlayWindow.setResizable(true);
        setHwndScreenRect(pipOverlayHwnd, hostRect.x, hostRect.y, hostRect.width, hostRect.height);
        this.pipOverlayWindow.setResizable(false);
      }
      if (this.videoHostHwnd !== 0n) {
        this.ensurePipTopmost(pipHostHwnd, pipOverlayHwnd);
        setHwndScreenRect(
          this.videoHostHwnd,
          hostRect.x,
          hostRect.y,
          hostRect.width,
          hostRect.height,
          pipOverlayHwnd
        );
      }
      this.lastPipBounds = screen.screenToDipRect(null, hostRect);
    } finally {
      this.pipSyncing = false;
    }
  }

  private getInitialPipBounds(): { x: number; y: number; width: number; height: number } {
    if (this.lastPipBounds) {
      const display = screen.getDisplayMatching(this.lastPipBounds);
      const wa = display.workArea;
      const width = Math.min(wa.width - 16, Math.max(280, this.lastPipBounds.width));
      const height = Math.round((width * 9) / 16);
      const x = Math.min(Math.max(wa.x + 8, this.lastPipBounds.x), wa.x + wa.width - width - 8);
      const y = Math.min(Math.max(wa.y + 8, this.lastPipBounds.y), wa.y + wa.height - height - 8);
      return { x, y, width, height };
    }
    const display = !this.mainWindow.isDestroyed()
      ? screen.getDisplayMatching(this.mainWindow.getBounds())
      : screen.getPrimaryDisplay();
    const wa = display.workArea;
    const width = 480;
    const height = 270;
    return {
      x: wa.x + wa.width - width - 24,
      y: wa.y + wa.height - height - 24,
      width,
      height,
    };
  }

  private stopPipGestureTimer(): void {
    if (this.pipGestureTimer) {
      clearInterval(this.pipGestureTimer);
      this.pipGestureTimer = null;
    }
    this.pipGestureState = null;
  }

  private destroyPipWindows(): void {
    this.tearingDownPip = true;
    this.stopPipGestureTimer();
    try {
      for (const unsub of this.pipCleanupListeners) {
        unsub();
      }
      this.pipCleanupListeners = [];
      if (this.pipOverlayWindow && !this.pipOverlayWindow.isDestroyed()) {
        this.pipOverlayWindow.destroy();
      }
      this.pipOverlayWindow = null;
      if (this.pipHostWindow && !this.pipHostWindow.isDestroyed()) {
        this.pipHostWindow.destroy();
      }
      this.pipHostWindow = null;
    } finally {
      this.tearingDownPip = false;
    }
  }

  private ensureSubtitlesEnabledForPip(): void {
    if (this.userDisabledSubtitlesInSession) return;
    if (this.state.activeSubtitleId !== null) return;
    const preferred = pickPreferredSubtitleTrack(this.state.subtitleTracks);
    if (preferred) {
      this.setSubtitleTrack(preferred.id);
    }
  }

  enterPip(): PlaybackState {
    if (!this.state.isOpen || !this.state.video) {
      return this.getState();
    }
    this.pendingAutoEnableSubtitles = true;
    this.userDisabledSubtitlesInSession = false;

    if (this.state.isPip) {
      if (this.tracksLoaded) {
        this.ensureSubtitlesEnabledForPip();
      }
      return this.getState();
    }

    if (!this.options.headless) {
      this.ensureVideoSurface();
      if (this.mainWindow && !this.mainWindow.isDestroyed() && this.mainWindow.isFullScreen()) {
        this.mainWindow.setFullScreen(false);
        this.state.isFullscreen = false;
      }

      const bounds = this.getInitialPipBounds();
      this.lastPipBounds = bounds;
      const pipHost = createPipHostWindow(bounds);
      const pipOverlay = createPipOverlayWindow(pipHost);
      this.pipHostWindow = pipHost;
      this.pipOverlayWindow = pipOverlay;

      const onPipMoveOrResize = () => {
        if (this.pipSyncing) {
          return;
        }
        this.syncBounds();
      };
      const onPipClose = (e: Electron.Event) => {
        if (!this.tearingDownPip && !this.isDisposing) {
          e.preventDefault();
          this.closePlayer();
        }
      };

      pipHost.on('move', onPipMoveOrResize);
      pipHost.on('moved', onPipMoveOrResize);
      pipHost.on('resize', onPipMoveOrResize);
      pipHost.on('resized', onPipMoveOrResize);
      pipHost.on('focus', onPipMoveOrResize);
      pipHost.on('close', onPipClose);
      pipOverlay.on('focus', onPipMoveOrResize);
      pipOverlay.on('close', onPipClose);
      pipOverlay.webContents.once('did-finish-load', () => {
        if (this.state.isOpen && this.state.isPip) {
          this.syncBounds();
          this.broadcastState();
        }
      });

      this.pipCleanupListeners.push(() => {
        if (!pipHost.isDestroyed()) {
          pipHost.off('move', onPipMoveOrResize);
          pipHost.off('moved', onPipMoveOrResize);
          pipHost.off('resize', onPipMoveOrResize);
          pipHost.off('resized', onPipMoveOrResize);
          pipHost.off('focus', onPipMoveOrResize);
          pipHost.off('close', onPipClose);
        }
        if (!pipOverlay.isDestroyed()) {
          pipOverlay.off('focus', onPipMoveOrResize);
          pipOverlay.off('close', onPipClose);
        }
      });

      if (this.overlayWindow && !this.overlayWindow.isDestroyed()) {
        this.overlayWindow.hide();
      }

      if (this.videoHostHwnd !== 0n) {
        const pipHostHwnd = extractNativeHwnd(pipHost.getNativeWindowHandle());
        setVideoHostOwner(this.videoHostHwnd, pipHostHwnd);
        setVideoHostTopmost(this.videoHostHwnd, true);
        setVideoHostVisible(this.videoHostHwnd, true);
      }

      pipHost.showInactive();
      pipOverlay.showInactive();
      pipHost.setAlwaysOnTop(true, 'floating');
      pipOverlay.setAlwaysOnTop(true, 'floating');
      pipOverlay.moveTop();
      pipOverlay.focus();
    }

    this.state.isPip = true;

    if (!this.options.headless) {
      const initial = this.lastPipBounds ?? this.getInitialPipBounds();
      const display = screen.getDisplayMatching(initial);
      const physRect = screen.dipToScreenRect(null, initial);
      const exactPhysW = Math.max(1, Math.round(initial.width * display.scaleFactor));
      const exactPhysH = Math.max(1, Math.round((exactPhysW * 9) / 16));
      this.resizePipSurfacesPhys(physRect.x, physRect.y, exactPhysW, exactPhysH);
      if (this.pipHostWindow && !this.pipHostWindow.isDestroyed()) {
        const pipHostHwnd = extractNativeHwnd(this.pipHostWindow.getNativeWindowHandle());
        const pipOverlayHwnd =
          this.pipOverlayWindow && !this.pipOverlayWindow.isDestroyed()
            ? extractNativeHwnd(this.pipOverlayWindow.getNativeWindowHandle())
            : 0n;
        this.ensurePipTopmost(pipHostHwnd, pipOverlayHwnd, true);
        if (this.videoHostHwnd !== 0n && pipOverlayHwnd !== 0n) {
          const hostRect = getWin32ClientScreenRect(pipHostHwnd);
          moveHwndNoSize(this.videoHostHwnd, hostRect.x, hostRect.y, pipOverlayHwnd);
        }
      }
      this.scheduleTimer(() => {
        if (this.state.isOpen && this.state.isPip) {
          this.syncBounds();
        }
      }, 90);
    }

    if (this.tracksLoaded) {
      this.refreshTrackLists();
      this.ensureSubtitlesEnabledForPip();
    }
    this.broadcastState();
    return this.getState();
  }

  exitPip(options: { skipShowMainOverlay?: boolean } = {}): PlaybackState {
    if (!this.state.isPip) {
      return this.getState();
    }
    this.state.isPip = false;

    if (!this.options.headless) {
      const mainReady = this.mainWindow && !this.mainWindow.isDestroyed();
      if (mainReady && !options.skipShowMainOverlay) {
        if (this.mainWindow.isMinimized()) {
          this.mainWindow.restore();
        }
        this.mainWindow.show();
      }

      if (this.videoHostHwnd !== 0n) {
        setVideoHostTopmost(this.videoHostHwnd, false);
        if (mainReady) {
          const mainHwnd = extractNativeHwnd(this.mainWindow.getNativeWindowHandle());
          setVideoHostOwner(this.videoHostHwnd, mainHwnd);
        }
      }

      this.destroyPipWindows();

      if (mainReady && !options.skipShowMainOverlay && this.state.isOpen) {
        if (this.videoHostHwnd !== 0n) {
          setVideoHostVisible(this.videoHostHwnd, true);
        }
        if (this.overlayWindow && !this.overlayWindow.isDestroyed()) {
          this.overlayWindow.showInactive();
          this.overlayWindow.moveTop();
          this.overlayWindow.focus();
        }
        this.syncBounds();
        this.scheduleTimer(() => {
          if (this.state.isOpen && !this.state.isPip) {
            this.syncBounds();
          }
        }, 90);
      }
    }

    this.broadcastState();
    return this.getState();
  }

  togglePip(): PlaybackState {
    if (!this.state.isOpen) {
      return this.getState();
    }
    return this.state.isPip ? this.exitPip() : this.enterPip();
  }

  setPipBounds(patch: PipBoundsPatch): void {
    if (this.options.headless || !this.state.isPip || !this.pipHostWindow || this.pipHostWindow.isDestroyed()) {
      return;
    }
    const pipHostHwnd = extractNativeHwnd(this.pipHostWindow.getNativeWindowHandle());
    const curPhys = getWindowScreenRect(pipHostHwnd) ?? getWin32ClientScreenRect(pipHostHwnd);
    const curDip = screen.screenToDipRect(null, curPhys);
    const curDisplay = screen.getDisplayMatching(curDip);
    const scale = curDisplay.scaleFactor;

    const hasWidth = typeof patch.width === 'number' && Number.isFinite(patch.width);
    const hasHeight = typeof patch.height === 'number' && Number.isFinite(patch.height);
    const isSizeChange = hasWidth || hasHeight;

    let targetPhysX =
      typeof patch.dx === 'number' && Number.isFinite(patch.dx)
        ? Math.round(curPhys.x + patch.dx * scale)
        : curPhys.x;
    let targetPhysY =
      typeof patch.dy === 'number' && Number.isFinite(patch.dy)
        ? Math.round(curPhys.y + patch.dy * scale)
        : curPhys.y;

    let targetPhysW = curPhys.width;
    let targetPhysH = curPhys.height;
    if (hasWidth) {
      const curWaPhys = screen.dipToScreenRect(null, curDisplay.workArea);
      const minW = Math.round(280 * scale);
      targetPhysW = Math.round(
        Math.min(Math.max(minW, curWaPhys.width - Math.round(20 * scale)), Math.max(minW, patch.width! * scale))
      );
      targetPhysH = Math.round((targetPhysW * 9) / 16);
    } else if (hasHeight) {
      const curWaPhys = screen.dipToScreenRect(null, curDisplay.workArea);
      const minH = Math.round(158 * scale);
      targetPhysH = Math.round(
        Math.min(Math.max(minH, curWaPhys.height - Math.round(20 * scale)), Math.max(minH, patch.height! * scale))
      );
      targetPhysW = Math.round((targetPhysH * 16) / 9);
    }

    const centerDip = screen.screenToDipPoint({
      x: Math.round(targetPhysX + targetPhysW / 2),
      y: Math.round(targetPhysY + targetPhysH / 2),
    });
    const nearest = screen.getDisplayNearestPoint(centerDip);
    const waPhys = screen.dipToScreenRect(null, nearest.workArea);

    const isPresetResizeOnly =
      typeof patch.dx !== 'number' && typeof patch.dy !== 'number' && isSizeChange;
    if (isPresetResizeOnly) {
      const pad = Math.round(8 * scale);
      const edgePad = Math.round(12 * scale);
      targetPhysX = Math.min(
        Math.max(waPhys.x + pad, targetPhysX),
        Math.max(waPhys.x + pad, waPhys.x + waPhys.width - targetPhysW - edgePad)
      );
      targetPhysY = Math.min(
        Math.max(waPhys.y + pad, targetPhysY),
        Math.max(waPhys.y + pad, waPhys.y + waPhys.height - targetPhysH - edgePad)
      );
    } else {
      const minVisibleX = Math.min(Math.round(140 * nearest.scaleFactor), targetPhysW);
      const minVisibleY = Math.min(Math.round(90 * nearest.scaleFactor), targetPhysH);
      targetPhysX = Math.min(
        Math.max(waPhys.x - targetPhysW + minVisibleX, targetPhysX),
        waPhys.x + waPhys.width - minVisibleX
      );
      targetPhysY = Math.min(
        Math.max(waPhys.y, targetPhysY),
        waPhys.y + waPhys.height - minVisibleY
      );
    }

    if (isSizeChange) {
      this.resizePipSurfacesPhys(targetPhysX, targetPhysY, targetPhysW, targetPhysH);
    } else {
      this.movePipSurfacesPhys(targetPhysX, targetPhysY);
    }
  }

  startPipDrag(): void {
    if (this.options.headless || !this.state.isPip || !this.pipHostWindow || this.pipHostWindow.isDestroyed()) {
      return;
    }
    this.stopPipGestureTimer();
    this.lastDragMoved = false;
    const pipHostHwnd = extractNativeHwnd(this.pipHostWindow.getNativeWindowHandle());
    const startCursorPhys =
      getCursorScreenPointPhys() ?? screen.dipToScreenPoint(screen.getCursorScreenPoint());
    const startRectPhys = getWindowScreenRect(pipHostHwnd) ?? getWin32ClientScreenRect(pipHostHwnd);
    this.pipGestureState = {
      mode: 'drag',
      startCursorPhys,
      startRectPhys,
      moved: false,
      startedAt: Date.now(),
    };

    this.pipGestureTimer = setInterval(() => {
      if (
        this.isDisposing ||
        !this.state.isPip ||
        !this.pipHostWindow ||
        this.pipHostWindow.isDestroyed() ||
        !this.pipGestureState
      ) {
        this.stopPipGestureTimer();
        return;
      }

      // Stop cleanly if physical mouse button was released outside the window;
      // preserve `moved` so endPipDrag() never misreports a drag as a click-to-pause.
      if (Date.now() - this.pipGestureState.startedAt > 75 && !isAnyMouseButtonDown()) {
        if (this.pipGestureState.mode === 'drag') {
          this.lastDragMoved = this.pipGestureState.moved;
        }
        this.stopPipGestureTimer();
        return;
      }

      const curPhys =
        getCursorScreenPointPhys() ?? screen.dipToScreenPoint(screen.getCursorScreenPoint());
      const dx = curPhys.x - this.pipGestureState.startCursorPhys.x;
      const dy = curPhys.y - this.pipGestureState.startCursorPhys.y;
      if (!this.pipGestureState.moved && Math.abs(dx) < 5 && Math.abs(dy) < 5) {
        return;
      }
      this.pipGestureState.moved = true;

      const { width, height } = this.pipGestureState.startRectPhys;
      let nextPhysX = Math.round(this.pipGestureState.startRectPhys.x + dx);
      let nextPhysY = Math.round(this.pipGestureState.startRectPhys.y + dy);

      const nearest = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
      const waPhys = screen.dipToScreenRect(null, nearest.workArea);
      const minVisibleX = Math.min(Math.round(140 * nearest.scaleFactor), width);
      const minVisibleY = Math.min(Math.round(90 * nearest.scaleFactor), height);
      nextPhysX = Math.min(
        Math.max(waPhys.x - width + minVisibleX, nextPhysX),
        waPhys.x + waPhys.width - minVisibleX
      );
      nextPhysY = Math.min(
        Math.max(waPhys.y, nextPhysY),
        waPhys.y + waPhys.height - minVisibleY
      );

      this.movePipSurfacesPhys(nextPhysX, nextPhysY);
    }, 12);
  }

  endPipDrag(): { moved: boolean } {
    const moved = this.pipGestureState?.moved ?? this.lastDragMoved;
    this.lastDragMoved = false;
    this.stopPipGestureTimer();
    return { moved };
  }

  startPipResize(corner: 'se' | 'nw' = 'se'): void {
    if (this.options.headless || !this.state.isPip || !this.pipHostWindow || this.pipHostWindow.isDestroyed()) {
      return;
    }
    this.stopPipGestureTimer();
    const pipHostHwnd = extractNativeHwnd(this.pipHostWindow.getNativeWindowHandle());
    const startCursorPhys =
      getCursorScreenPointPhys() ?? screen.dipToScreenPoint(screen.getCursorScreenPoint());
    const startRectPhys = getWindowScreenRect(pipHostHwnd) ?? getWin32ClientScreenRect(pipHostHwnd);
    const mode = corner === 'nw' ? 'resize-nw' : 'resize-se';
    this.pipGestureState = {
      mode,
      startCursorPhys,
      startRectPhys,
      moved: true,
      startedAt: Date.now(),
    };

    this.pipGestureTimer = setInterval(() => {
      if (
        this.isDisposing ||
        !this.state.isPip ||
        !this.pipHostWindow ||
        this.pipHostWindow.isDestroyed() ||
        !this.pipGestureState
      ) {
        this.stopPipGestureTimer();
        return;
      }

      if (Date.now() - this.pipGestureState.startedAt > 75 && !isAnyMouseButtonDown()) {
        this.stopPipGestureTimer();
        return;
      }

      const curPhys =
        getCursorScreenPointPhys() ?? screen.dipToScreenPoint(screen.getCursorScreenPoint());
      const start = this.pipGestureState.startRectPhys;
      const startDip = screen.screenToDipRect(null, start);
      const display = screen.getDisplayMatching(startDip);
      const scale = display.scaleFactor;
      const waPhys = screen.dipToScreenRect(null, display.workArea);
      const pad = Math.round(8 * scale);
      const edgePad = Math.round(12 * scale);

      const minW = Math.round(280 * scale);
      const maxW = Math.max(
        minW,
        Math.min(
          Math.round(960 * scale),
          waPhys.width - Math.round(24 * scale),
          Math.floor(((waPhys.height - Math.round(24 * scale)) * 16) / 9)
        )
      );

      let nextW = start.width;
      let nextH = start.height;
      let nextX = start.x;
      let nextY = start.y;

      if (this.pipGestureState.mode === 'resize-nw') {
        const anchorRight = start.x + start.width;
        const anchorBottom = start.y + start.height;
        const dx = this.pipGestureState.startCursorPhys.x - curPhys.x;
        const dy = this.pipGestureState.startCursorPhys.y - curPhys.y;
        const deltaW = Math.abs(dx) >= Math.abs(dy) ? dx : Math.round((dy * 16) / 9);
        nextW = Math.round(Math.min(maxW, Math.max(minW, start.width + deltaW)));
        nextH = Math.round((nextW * 9) / 16);
        nextX = Math.min(
          Math.max(waPhys.x + pad, anchorRight - nextW),
          Math.max(waPhys.x + pad, waPhys.x + waPhys.width - nextW - pad)
        );
        nextY = Math.min(
          Math.max(waPhys.y + pad, anchorBottom - nextH),
          Math.max(waPhys.y + pad, waPhys.y + waPhys.height - nextH - pad)
        );
      } else {
        const dx = curPhys.x - this.pipGestureState.startCursorPhys.x;
        const dy = curPhys.y - this.pipGestureState.startCursorPhys.y;
        const deltaW = Math.abs(dx) >= Math.abs(dy) ? dx : Math.round((dy * 16) / 9);
        nextW = Math.round(Math.min(maxW, Math.max(minW, start.width + deltaW)));
        nextH = Math.round((nextW * 9) / 16);
        nextX = Math.min(
          Math.max(waPhys.x + pad, start.x),
          Math.max(waPhys.x + pad, waPhys.x + waPhys.width - nextW - edgePad)
        );
        nextY = Math.min(
          Math.max(waPhys.y + pad, start.y),
          Math.max(waPhys.y + pad, waPhys.y + waPhys.height - nextH - edgePad)
        );
      }

      this.resizePipSurfacesPhys(nextX, nextY, nextW, nextH);
    }, 12);
  }

  endPipResize(): void {
    this.stopPipGestureTimer();
  }

  private ensureVlcInstance(): LibVlcPlayer {
    if (!this.vlc) {
      this.vlc = new LibVlcPlayer(this.options.headless ? 0n : this.videoHostHwnd);
    }
    return this.vlc;
  }

  getState(): PlaybackState {
    return { ...this.state };
  }

  getSurfaceZOrder(): string[] {
    if (this.options.headless || this.videoHostHwnd === 0n) {
      return [];
    }
    if (this.state.isPip) {
      if (
        !this.pipOverlayWindow ||
        this.pipOverlayWindow.isDestroyed() ||
        !this.pipHostWindow ||
        this.pipHostWindow.isDestroyed()
      ) {
        return [];
      }
      return measureWindowZOrder({
        pipOverlay: extractNativeHwnd(this.pipOverlayWindow.getNativeWindowHandle()),
        videoHost: this.videoHostHwnd,
        pipHost: extractNativeHwnd(this.pipHostWindow.getNativeWindowHandle()),
        main: extractNativeHwnd(this.mainWindow.getNativeWindowHandle()),
      });
    }
    if (!this.overlayWindow || this.overlayWindow.isDestroyed()) {
      return [];
    }
    return measureWindowZOrder({
      overlay: extractNativeHwnd(this.overlayWindow.getNativeWindowHandle()),
      videoHost: this.videoHostHwnd,
      main: extractNativeHwnd(this.mainWindow.getNativeWindowHandle()),
    });
  }

  private broadcastState(): void {
    const snapshot = this.getState();
    if (!this.options.headless) {
      if (this.mainWindow && !this.mainWindow.isDestroyed()) {
        this.mainWindow.webContents.send('player:state', snapshot);
      }
      if (this.overlayWindow && !this.overlayWindow.isDestroyed()) {
        this.overlayWindow.webContents.send('player:state', snapshot);
      }
      if (this.pipOverlayWindow && !this.pipOverlayWindow.isDestroyed()) {
        this.pipOverlayWindow.webContents.send('player:state', snapshot);
      }
    }
    this.options.onStateBroadcast?.(snapshot);
  }

  async playVideo(request: PlayVideoRequest): Promise<PlaybackState> {
    const settings = this.settingsRepo.getAllSettings();
    const targetVideo = this.videoRepo.getById(request.videoId);
    if (!targetVideo) {
      throw new Error(`Video record #${request.videoId} not found.`);
    }

    const safeVideoPath = PathGuard.assertInsideRoot(
      targetVideo.filePath,
      settings.libraryRoot,
      'video file'
    );
    if (!fs.existsSync(safeVideoPath)) {
      throw new Error(`Video file no longer exists on disk: ${targetVideo.fileName}`);
    }

    // Save progress for previous video before switching
    if (this.state.isOpen && this.state.video) {
      this.saveCurrentProgress();
    }

    // Build playback queue
    let queue: VideoRecord[] = [];
    if (request.queueVideoIds && request.queueVideoIds.length > 0) {
      queue = request.queueVideoIds
        .map((id) => this.videoRepo.getById(id))
        .filter((v): v is VideoRecord => Boolean(v));
    }
    if (queue.length === 0) {
      queue = [targetVideo];
    }
    let queueIndex = queue.findIndex((v) => v.id === targetVideo.id);
    if (queueIndex === -1) {
      queue = [targetVideo, ...queue];
      queueIndex = 0;
    }

    this.ensureVideoSurface();
    const vlc = this.ensureVlcInstance();

    if (!this.options.headless) {
      setVideoHostVisible(this.videoHostHwnd, true);
      if (this.state.isPip && this.pipOverlayWindow && !this.pipOverlayWindow.isDestroyed()) {
        this.pipOverlayWindow.show();
      } else if (this.overlayWindow && !this.overlayWindow.isDestroyed()) {
        this.overlayWindow.show();
        this.overlayWindow.focus();
      }
      this.syncBounds();
      this.scheduleTimer(() => {
        if (this.state.isOpen) {
          this.syncBounds();
        }
      }, 80);
    }

    this.tracksLoaded = false;
    this.externalSpuIdByPath.clear();
    this.manuallyAddedSubtitles = [];
    this.trackRecheckCount = 0;
    this.lastTrackRecheckAt = Date.now();
    this.userSelectedAudioInSession = false;
    const activeProfile = this.options.profileRepo?.getActiveProfile() ?? null;
    this.activeVideoProfileId = activeProfile?.id ?? null;
    this.pendingAutoAudioLang = activeProfile?.preferredAudioLang ?? 'default';
    this.sidecarSubtitles = await findSidecarSubtitles(safeVideoPath, settings.libraryRoot);

    let startPosition = 0;
    if (request.restart) {
      this.historyRepo.markRestarted(targetVideo.id, this.activeVideoProfileId ?? undefined);
      startPosition = 0;
    } else if (
      !targetVideo.completed &&
      targetVideo.positionSeconds >= settings.resumeThresholdSeconds &&
      (targetVideo.durationSeconds <= 0 ||
        targetVideo.positionSeconds < targetVideo.durationSeconds - 2)
    ) {
      startPosition = targetVideo.positionSeconds;
    }

    this.pendingSeekSeconds = startPosition;
    this.lastSavedTickAt = Date.now();

    const volumeToApply = this.state.isOpen ? this.state.volume : settings.defaultVolume;
    const rateToApply = this.state.isOpen ? this.state.rate : settings.defaultRate;
    const preservePip = (this.state.isOpen && this.state.isPip) || request.pip === true;
    if (!preservePip) {
      this.pendingAutoEnableSubtitles = false;
      this.userDisabledSubtitlesInSession = false;
    } else if (request.pip === true) {
      this.pendingAutoEnableSubtitles = true;
      this.userDisabledSubtitlesInSession = false;
    }
    const autoLoadSubsForProfile = activeProfile
      ? activeProfile.autoLoadSubtitles
      : settings.autoLoadSubtitles;
    this.pendingAutoLoadSidecar = autoLoadSubsForProfile && this.sidecarSubtitles.length > 0;

    this.state = {
      isOpen: true,
      video: targetVideo,
      isPlaying: true,
      isPaused: false,
      positionSeconds: startPosition,
      durationSeconds: targetVideo.durationSeconds,
      volume: volumeToApply,
      isMuted: this.state.isMuted,
      rate: rateToApply,
      isFullscreen: this.mainWindow.isFullScreen(),
      isPip: preservePip,
      audioTracks: [],
      activeAudioTrackId: null,
      subtitleTracks: [...this.sidecarSubtitles],
      activeSubtitleId: null,
      queue,
      queueIndex,
      playlistId: request.playlistId ?? null,
      error: null,
    };

    try {
      const prevState = vlc.getState();
      if (prevState === LibVlcState.Error || prevState === LibVlcState.Ended) {
        vlc.stop();
      }
      vlc.openAndPlay(safeVideoPath);
      vlc.setVolume(volumeToApply);
      vlc.setMuted(this.state.isMuted);
      vlc.setRate(rateToApply);
    } catch (err) {
      this.state.error = err instanceof Error ? err.message : 'Failed to start playback';
      this.state.isPlaying = false;
      this.broadcastState();
      return this.getState();
    }

    this.startPolling();
    if (request.pip && !this.pipHostWindow) {
      // Transition cleanly into PiP surface when requested at launch
      this.state.isPip = false;
      this.enterPip();
    } else {
      this.broadcastState();
    }
    this.options.onLibraryChanged?.();
    return this.getState();
  }

  closePlayer(): void {
    this.stopPolling();
    this.clearTransientTimers();
    this.saveCurrentProgress();
    const wasPip = this.state.isPip;
    this.pendingAutoEnableSubtitles = false;
    this.userDisabledSubtitlesInSession = false;
    try {
      this.vlc?.stop();
    } catch {
      // Ignore stop failure
    }

    if (wasPip) {
      this.exitPip({ skipShowMainOverlay: true });
    }

    if (!this.options.headless) {
      if (this.videoHostHwnd !== 0n) {
        setVideoHostVisible(this.videoHostHwnd, false);
      }
      if (this.overlayWindow && !this.overlayWindow.isDestroyed()) {
        this.overlayWindow.hide();
      }
      if (!wasPip && this.mainWindow && !this.mainWindow.isDestroyed()) {
        if (this.mainWindow.isFullScreen()) {
          this.mainWindow.setFullScreen(false);
        }
        this.mainWindow.focus();
      }
    }

    this.state = {
      ...this.state,
      isOpen: false,
      isPip: false,
      isPlaying: false,
      isPaused: false,
      error: null,
    };
    this.broadcastState();
    this.options.onLibraryChanged?.();
  }

  togglePause(): PlaybackState {
    if (!this.vlc || !this.state.isOpen) return this.getState();
    const currentlyPaused = this.state.isPaused || !this.vlc.isPlaying();
    if (currentlyPaused) {
      this.vlc.setPaused(false);
      this.state.isPaused = false;
      this.state.isPlaying = true;
    } else {
      this.vlc.setPaused(true);
      this.state.isPaused = true;
      this.state.isPlaying = false;
      this.saveCurrentProgress();
    }
    this.broadcastState();
    return this.getState();
  }

  seekTo(seconds: number): PlaybackState {
    if (!this.vlc || !this.state.isOpen) return this.getState();
    const dur = this.state.durationSeconds;
    const clamped = dur > 0 ? Math.min(dur, Math.max(0, seconds)) : Math.max(0, seconds);
    this.vlc.seekSeconds(clamped);
    this.state.positionSeconds = clamped;
    this.saveCurrentProgress();
    this.broadcastState();
    return this.getState();
  }

  seekBy(deltaSeconds: number): PlaybackState {
    return this.seekTo(this.state.positionSeconds + deltaSeconds);
  }

  setVolume(volume: number): PlaybackState {
    const clamped = Math.min(100, Math.max(0, Math.round(volume)));
    this.state.volume = clamped;
    if (clamped > 0 && this.state.isMuted) {
      this.state.isMuted = false;
      this.vlc?.setMuted(false);
    }
    this.vlc?.setVolume(clamped);
    this.broadcastState();
    return this.getState();
  }

  toggleMute(): PlaybackState {
    this.state.isMuted = !this.state.isMuted;
    this.vlc?.setMuted(this.state.isMuted);
    this.broadcastState();
    return this.getState();
  }

  setRate(rate: number): PlaybackState {
    const safe = Math.min(4, Math.max(0.25, rate));
    this.state.rate = safe;
    this.vlc?.setRate(safe);
    this.broadcastState();
    return this.getState();
  }

  async restartVideo(): Promise<PlaybackState> {
    if (!this.state.video) return this.getState();
    return this.playVideo({
      videoId: this.state.video.id,
      queueVideoIds: this.state.queue.map((v) => v.id),
      playlistId: this.state.playlistId,
      restart: true,
    });
  }

  async nextVideo(): Promise<PlaybackState> {
    if (!this.state.isOpen || this.state.queue.length === 0) return this.getState();
    const nextIdx = this.state.queueIndex + 1;
    if (nextIdx >= this.state.queue.length) {
      return this.getState();
    }
    const nextVid = this.state.queue[nextIdx];
    return this.playVideo({
      videoId: nextVid.id,
      queueVideoIds: this.state.queue.map((v) => v.id),
      playlistId: this.state.playlistId,
    });
  }

  async prevVideo(): Promise<PlaybackState> {
    if (!this.state.isOpen || this.state.queue.length === 0) return this.getState();
    // If more than 5s into current video, restart it unless at first item
    if (this.state.positionSeconds > 5 && this.state.queueIndex > 0) {
      return this.seekTo(0);
    }
    const prevIdx = this.state.queueIndex - 1;
    if (prevIdx < 0) {
      return this.seekTo(0);
    }
    const prevVid = this.state.queue[prevIdx];
    return this.playVideo({
      videoId: prevVid.id,
      queueVideoIds: this.state.queue.map((v) => v.id),
      playlistId: this.state.playlistId,
    });
  }

  setAudioTrack(trackId: number): PlaybackState {
    if (!this.vlc || !this.state.isOpen) return this.getState();
    this.userSelectedAudioInSession = true;
    this.pendingAutoAudioLang = 'default';
    this.vlc.setAudioTrack(trackId);
    this.state.activeAudioTrackId = trackId;
    this.broadcastState();
    return this.getState();
  }

  refreshTracks(): PlaybackState {
    if (!this.vlc || !this.state.isOpen) return this.getState();
    this.refreshTrackLists();
    this.broadcastState();
    return this.getState();
  }

  setSubtitleTrack(subtitleId: number | string | null): PlaybackState {
    if (!this.vlc || !this.state.isOpen || !this.state.video) return this.getState();
    const settings = this.settingsRepo.getAllSettings();

    if (subtitleId === null) {
      this.userDisabledSubtitlesInSession = true;
      this.pendingAutoEnableSubtitles = false;
      this.vlc.setSubtitleTrack(-1);
      this.state.activeSubtitleId = null;
      this.broadcastState();
      return this.getState();
    }

    this.userDisabledSubtitlesInSession = false;

    if (typeof subtitleId === 'number') {
      this.vlc.setSubtitleTrack(subtitleId);
      this.state.activeSubtitleId = subtitleId;
      this.broadcastState();
      return this.getState();
    }

    if (typeof subtitleId === 'string' && subtitleId.startsWith('ext:')) {
      const subPath = subtitleId.slice(4);
      const safeSubPath = PathGuard.assertInsideRoot(
        subPath,
        settings.libraryRoot,
        'subtitle file'
      );
      const pathKey = PathGuard.normalizeForCompare(safeSubPath);
      const cachedId = this.externalSpuIdByPath.get(pathKey);
      if (cachedId !== undefined) {
        this.vlc.setSubtitleTrack(cachedId);
        this.state.activeSubtitleId = subtitleId;
      } else {
        const beforeIds = new Set(this.vlc.getSubtitleTracks().map((t) => t.id));
        const expectedVideoId = this.state.video.id;
        const ok = this.vlc.addExternalSubtitle(safeSubPath, true);
        if (ok) {
          this.state.activeSubtitleId = subtitleId;
          this.scheduleTimer(() => {
            if (!this.vlc || !this.state.isOpen || this.state.video?.id !== expectedVideoId) {
              return;
            }
            const after = this.vlc.getSubtitleTracks();
            const added = after.find((t) => !beforeIds.has(t.id) && t.id !== -1);
            if (added) {
              this.externalSpuIdByPath.set(pathKey, added.id);
              this.refreshTrackLists();
              this.broadcastState();
            }
          }, 180);
        }
      }
      this.broadcastState();
    }

    return this.getState();
  }

  async rescanSubtitles(): Promise<PlaybackState> {
    if (!this.state.isOpen || !this.state.video) return this.getState();
    const settings = this.settingsRepo.getAllSettings();
    const safeVideoPath = PathGuard.assertInsideRoot(
      this.state.video.filePath,
      settings.libraryRoot,
      'video file'
    );
    this.sidecarSubtitles = await findSidecarSubtitles(safeVideoPath, settings.libraryRoot);
    this.refreshTrackLists();

    if (this.state.activeSubtitleId === null && this.sidecarSubtitles.length > 0) {
      const preferred = pickPreferredSubtitleTrack(this.sidecarSubtitles);
      if (preferred) {
        return this.setSubtitleTrack(preferred.id);
      }
    }

    this.broadcastState();
    return this.getState();
  }

  async pickExternalSubtitle(): Promise<PlaybackState> {
    if (!this.state.isOpen || !this.state.video) return this.getState();
    const settings = this.settingsRepo.getAllSettings();
    const dialogParent =
      this.state.isPip && this.pipOverlayWindow && !this.pipOverlayWindow.isDestroyed()
        ? this.pipOverlayWindow
        : this.overlayWindow && !this.overlayWindow.isDestroyed()
          ? this.overlayWindow
          : this.mainWindow;

    const defaultDir = fs.existsSync(path.dirname(this.state.video.filePath))
      ? path.dirname(this.state.video.filePath)
      : settings.libraryRoot;

    const result = await dialog.showOpenDialog(dialogParent, {
      title: 'Load External Subtitle (.srt / .vtt / .ass / .ssa)',
      defaultPath: defaultDir,
      filters: [{ name: 'Subtitle Files', extensions: ['srt', 'vtt', 'ass', 'ssa'] }],
      properties: ['openFile'],
    });

    if (result.canceled || result.filePaths.length === 0) {
      return this.getState();
    }

    const chosen = result.filePaths[0];
    if (!PathGuard.isInsideRoot(chosen, settings.libraryRoot)) {
      this.state.error =
        'External subtitles must be inside your configured video library folder.';
      this.broadcastState();
      return this.getState();
    }

    const canonicalChosen = PathGuard.resolveCanonical(chosen);
    const trackId = `ext:${canonicalChosen}`;
    if (
      !this.sidecarSubtitles.some((t) => t.id === trackId) &&
      !this.manuallyAddedSubtitles.some((t) => t.id === trackId)
    ) {
      const ext = path.extname(canonicalChosen).slice(1).toUpperCase();
      const newTrack: SubtitleTrack = {
        id: trackId,
        label: `${path.basename(canonicalChosen)} (${ext})`,
        source: 'external',
        filePath: canonicalChosen,
      };
      this.manuallyAddedSubtitles = [...this.manuallyAddedSubtitles, newTrack];
    }
    this.refreshTrackLists();

    return this.setSubtitleTrack(trackId);
  }

  private refreshTrackLists(): void {
    if (!this.vlc) return;
    const rawAudio = this.vlc.getAudioTracks().filter((t) => t.id !== -1);
    const audioTracks: AudioTrack[] = rawAudio.map((t) => ({
      id: t.id,
      label: t.name,
      language: extractLanguageHint(t.name),
    }));

    const rawSubs = this.vlc.getSubtitleTracks().filter((t) => t.id !== -1);
    const cachedExtIds = new Set(this.externalSpuIdByPath.values());
    const embeddedSubs: SubtitleTrack[] = rawSubs
      .filter((t) => !cachedExtIds.has(t.id))
      .map((t) => ({
        id: t.id,
        label: t.name,
        language: extractLanguageHint(t.name),
        source: 'embedded' as const,
      }));

    const mergedExternal: SubtitleTrack[] = [];
    const seenExternal = new Set<string>();
    for (const track of [...this.sidecarSubtitles, ...this.manuallyAddedSubtitles]) {
      const key = typeof track.id === 'string' ? track.id.toLowerCase() : String(track.id);
      if (seenExternal.has(key)) continue;
      seenExternal.add(key);
      mergedExternal.push(track);
    }

    this.state.audioTracks = audioTracks;
    this.state.subtitleTracks = [...embeddedSubs, ...mergedExternal];

    if (!this.userSelectedAudioInSession && this.pendingAutoAudioLang !== 'default' && audioTracks.length > 1) {
      const preferredAudio = pickPreferredAudioTrack(audioTracks, this.pendingAutoAudioLang);
      this.pendingAutoAudioLang = 'default';
      if (preferredAudio) {
        this.vlc.setAudioTrack(preferredAudio.id);
        this.state.activeAudioTrackId = preferredAudio.id;
      }
    }

    const activeAudio = this.vlc.getActiveAudioTrack();
    if (!this.userSelectedAudioInSession || activeAudio >= 0) {
      this.state.activeAudioTrackId = activeAudio >= 0 ? activeAudio : audioTracks[0]?.id ?? null;
    }

    if (!this.state.activeSubtitleId || typeof this.state.activeSubtitleId === 'number') {
      const activeSub = this.vlc.getActiveSubtitleTrack();
      this.state.activeSubtitleId = activeSub >= 0 ? activeSub : null;
    }

    this.tracksLoaded = true;
    if (
      this.pendingAutoLoadSidecar &&
      !this.userDisabledSubtitlesInSession &&
      this.state.activeSubtitleId === null &&
      this.sidecarSubtitles.length > 0
    ) {
      this.pendingAutoLoadSidecar = false;
      const preferred = pickPreferredSubtitleTrack(this.sidecarSubtitles);
      if (preferred) {
        this.setSubtitleTrack(preferred.id);
      }
    }
    if (
      (this.state.isPip || this.pendingAutoEnableSubtitles) &&
      !this.userDisabledSubtitlesInSession &&
      this.state.activeSubtitleId === null
    ) {
      this.ensureSubtitlesEnabledForPip();
    }
  }

  private startPolling(): void {
    this.stopPolling();
    this.pollTimer = setInterval(() => {
      void this.tick();
    }, 250);
  }

  private stopPolling(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private async tick(): Promise<void> {
    if (!this.vlc || !this.state.isOpen || !this.state.video) return;

    const vlcState = this.vlc.getState();

    if (vlcState === LibVlcState.Error) {
      this.state.isPlaying = false;
      this.state.error = 'Playback error encountered for this media file.';
      this.stopPolling();
      this.broadcastState();
      return;
    }

    if (vlcState === LibVlcState.Stopped && this.state.isPlaying) {
      this.state.isPlaying = false;
      this.state.isPaused = false;
      this.state.error =
        'Playback stopped unexpectedly. The file may be unreadable or missing.';
      this.stopPolling();
      this.broadcastState();
      return;
    }

    if (vlcState === LibVlcState.Ended) {
      const dur = Math.max(this.state.durationSeconds, this.state.video.durationSeconds);
      if (!this.tracksLoaded && dur <= 0) {
        this.state.isPlaying = false;
        this.state.isPaused = false;
        this.state.error =
          'Unable to decode this media file. It may be corrupted or use an unsupported stream.';
        this.stopPolling();
        this.broadcastState();
        return;
      }

      const settings = this.settingsRepo.getAllSettings();
      this.historyRepo.saveProgress(
        this.state.video.id,
        dur,
        dur,
        settings.completionThresholdPercent,
        this.activeVideoProfileId ?? undefined
      );
      this.options.onLibraryChanged?.();

      if (this.state.queueIndex + 1 < this.state.queue.length) {
        await this.nextVideo();
        return;
      }

      this.state.isPlaying = false;
      this.state.isPaused = false;
      this.state.positionSeconds = dur;
      this.stopPolling();
      this.broadcastState();
      return;
    }

    if (vlcState === LibVlcState.Playing || vlcState === LibVlcState.Paused) {
      if (this.pendingSeekSeconds > 0) {
        this.vlc.seekSeconds(this.pendingSeekSeconds);
        this.pendingSeekSeconds = 0;
      }

      if (!this.tracksLoaded) {
        this.vlc.setVolume(this.state.volume);
        this.vlc.setMuted(this.state.isMuted);
        if (Math.abs(this.state.rate - 1) > 0.01) {
          this.vlc.setRate(this.state.rate);
        }
        this.refreshTrackLists();
        this.lastTrackRecheckAt = Date.now();
      } else if (this.trackRecheckCount < 8 && Date.now() - this.lastTrackRecheckAt >= 500) {
        this.trackRecheckCount += 1;
        this.lastTrackRecheckAt = Date.now();
        const audioCount = this.vlc.getAudioTracks().filter((t) => t.id !== -1).length;
        const subCount = this.vlc.getSubtitleTracks().filter((t) => t.id !== -1).length;
        const cachedExtCount = this.state.subtitleTracks.filter((t) => t.source === 'embedded').length;
        if (audioCount !== this.state.audioTracks.length || subCount > cachedExtCount) {
          this.refreshTrackLists();
        }
      }

      const dur = this.vlc.getDurationSeconds();
      const pos = this.vlc.getPositionSeconds();
      if (dur > 0) {
        this.state.durationSeconds = dur;
      }
      this.state.positionSeconds = pos;
      this.state.isPlaying = vlcState === LibVlcState.Playing;
      this.state.isPaused = vlcState === LibVlcState.Paused;
      this.state.isFullscreen = this.mainWindow.isFullScreen();

      if (this.state.isPlaying && Date.now() - this.lastSavedTickAt >= 3000) {
        this.saveCurrentProgress();
        this.lastSavedTickAt = Date.now();
      }

      this.broadcastState();
    }
  }

  saveCurrentProgress(): void {
    if (!this.state.video) return;
    const settings = this.settingsRepo.getAllSettings();
    const duration = Math.max(this.state.durationSeconds, this.state.video.durationSeconds);
    const pos = this.state.positionSeconds;
    if (pos <= 0) return;

    this.historyRepo.saveProgress(
      this.state.video.id,
      pos,
      duration,
      settings.completionThresholdPercent,
      this.activeVideoProfileId ?? undefined
    );
  }

  dispose(): void {
    this.isDisposing = true;
    this.stopPolling();
    this.clearTransientTimers();
    for (const unsub of this.cleanupListeners) {
      unsub();
    }
    this.cleanupListeners = [];
    this.state = {
      ...this.state,
      isOpen: false,
      isPip: false,
      isPlaying: false,
      isPaused: false,
    };
    if (this.vlc) {
      this.vlc.dispose();
      this.vlc = null;
    }
    this.destroyPipWindows();
    if (this.overlayWindow && !this.overlayWindow.isDestroyed()) {
      this.overlayWindow.destroy();
      this.overlayWindow = null;
    }
    if (this.videoHostHwnd !== 0n) {
      destroyVideoHostHwnd(this.videoHostHwnd);
      this.videoHostHwnd = 0n;
    }
  }
}
