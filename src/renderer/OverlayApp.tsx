import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  AudioLines,
  Captions,
  Check,
  FolderOpen,
  Gauge,
  GripHorizontal,
  ListVideo,
  Maximize2,
  Minimize2,
  MoveDiagonal2,
  Pause,
  PictureInPicture2,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { PLAYBACK_SPEEDS } from '@shared/constants';
import type { PlaybackState } from '@shared/types';
import { formatDuration } from './utils/format';

type OpenMenu = 'none' | 'subtitles' | 'audio' | 'speed' | 'queue';

export function OverlayApp() {
  const [state, setState] = useState<PlaybackState | null>(null);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [openMenu, setOpenMenu] = useState<OpenMenu>('none');
  const [hoverTime, setHoverTime] = useState<{ ratio: number; seconds: number } | null>(null);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubValue, setScrubValue] = useState(0);
  const [osdMessage, setOsdMessage] = useState<string | null>(null);
  const [isDraggingPip, setIsDraggingPip] = useState(false);
  const [isResizingPip, setIsResizingPip] = useState(false);

  const isPipQuery = useMemo(
    () => new URLSearchParams(window.location.search).get('pip') === '1',
    []
  );

  const hideTimerRef = useRef<number | null>(null);
  const osdTimerRef = useRef<number | null>(null);
  const stateRef = useRef<PlaybackState | null>(null);
  const isScrubbingRef = useRef(false);
  const openMenuRef = useRef<OpenMenu>('none');
  const pipPointerRoleRef = useRef<'video' | 'header' | null>(null);
  const isResizingPipRef = useRef(false);

  stateRef.current = state;
  isScrubbingRef.current = isScrubbing;
  openMenuRef.current = openMenu;

  const flashOsd = useCallback((text: string) => {
    setOsdMessage(text);
    if (osdTimerRef.current !== null) {
      window.clearTimeout(osdTimerRef.current);
    }
    osdTimerRef.current = window.setTimeout(() => {
      setOsdMessage(null);
    }, 1200);
  }, []);

  const wakeControls = useCallback(() => {
    setControlsVisible(true);
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
    }
    hideTimerRef.current = window.setTimeout(() => {
      const cur = stateRef.current;
      if (
        cur?.isPlaying &&
        openMenuRef.current === 'none' &&
        !isScrubbingRef.current &&
        !isResizingPipRef.current
      ) {
        setControlsVisible(false);
      }
    }, 2800);
  }, []);

  useEffect(() => {
    const unsub = window.myVideosApi.onPlaybackState((nextState) => {
      setState(nextState);
      if (!isScrubbingRef.current) {
        setScrubValue(nextState.positionSeconds);
      }
    });

    void window.myVideosApi.getPlaybackState().then((initial) => {
      setState(initial);
      setScrubValue(initial.positionSeconds);
    });

    const onWindowBlur = () => {
      if (pipPointerRoleRef.current) {
        pipPointerRoleRef.current = null;
        setIsDraggingPip(false);
        void window.myVideosApi.endPipDrag();
      }
      if (isResizingPipRef.current) {
        isResizingPipRef.current = false;
        setIsResizingPip(false);
        void window.myVideosApi.endPipResize();
      }
      if (isScrubbingRef.current) {
        setIsScrubbing(false);
      }
    };
    window.addEventListener('blur', onWindowBlur);

    return () => {
      unsub();
      window.removeEventListener('blur', onWindowBlur);
      if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
      if (osdTimerRef.current !== null) window.clearTimeout(osdTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!state?.isPlaying || openMenu !== 'none' || isScrubbing) {
      setControlsVisible(true);
    } else {
      wakeControls();
    }
  }, [isScrubbing, openMenu, state?.isPlaying, wakeControls]);

  const handleTogglePlayPause = useCallback(async () => {
    const next = await window.myVideosApi.togglePause();
    flashOsd(next.isPaused ? 'Paused' : 'Playing');
    wakeControls();
  }, [flashOsd, wakeControls]);

  const handleSeekBy = useCallback(
    async (delta: number) => {
      await window.myVideosApi.seekPlayerBy(delta);
      flashOsd(delta > 0 ? `+${delta}s` : `${delta}s`);
      wakeControls();
    },
    [flashOsd, wakeControls]
  );

  const handleCycleAudio = useCallback(async () => {
    const cur = stateRef.current;
    if (!cur) return;
    if (cur.audioTracks.length <= 1) {
      flashOsd(cur.audioTracks[0] ? `Audio: ${cur.audioTracks[0].label}` : 'Single audio track');
      wakeControls();
      return;
    }
    const currentIdx = cur.audioTracks.findIndex((t) => t.id === cur.activeAudioTrackId);
    const nextIdx = (currentIdx + 1) % cur.audioTracks.length;
    const nextTrack = cur.audioTracks[nextIdx];
    await window.myVideosApi.setAudioTrack(nextTrack.id);
    flashOsd(`Audio: ${nextTrack.label}`);
    wakeControls();
  }, [flashOsd, wakeControls]);

  const handleCycleSubtitles = useCallback(async () => {
    const cur = stateRef.current;
    if (!cur) return;
    const options: Array<number | string | null> = [
      null,
      ...cur.subtitleTracks.map((t) => t.id),
    ];
    const currentIdx = options.indexOf(cur.activeSubtitleId);
    const nextIdx = (currentIdx + 1) % options.length;
    const nextId = options[nextIdx];
    await window.myVideosApi.setSubtitleTrack(nextId);
    const label =
      nextId === null
        ? 'Subtitles: Off'
        : `Subtitles: ${cur.subtitleTracks.find((t) => t.id === nextId)?.label ?? 'On'}`;
    flashOsd(label);
    wakeControls();
  }, [flashOsd, wakeControls]);

  const handleStepSpeed = useCallback(
    async (deltaIdx: -1 | 1) => {
      const cur = stateRef.current;
      if (!cur) return;
      const speeds: number[] = [...PLAYBACK_SPEEDS];
      let idx = speeds.findIndex((s) => Math.abs(s - cur.rate) < 0.05);
      if (idx === -1) idx = speeds.indexOf(1);
      const nextIdx = Math.min(speeds.length - 1, Math.max(0, idx + deltaIdx));
      const nextRate = speeds[nextIdx];
      await window.myVideosApi.setPlayerRate(nextRate);
      flashOsd(`Speed ${nextRate}x`);
      wakeControls();
    },
    [flashOsd, wakeControls]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const cur = stateRef.current;
      if (!cur?.isOpen) return;

      const key = e.key.toLowerCase();
      switch (key) {
        case ' ':
        case 'k':
          e.preventDefault();
          void handleTogglePlayPause();
          break;
        case 'arrowleft':
        case 'j':
          e.preventDefault();
          void handleSeekBy(-10);
          break;
        case 'arrowright':
        case 'l':
          e.preventDefault();
          void handleSeekBy(10);
          break;
        case 'arrowup': {
          e.preventDefault();
          const nextVol = Math.min(100, cur.volume + 5);
          void window.myVideosApi.setPlayerVolume(nextVol);
          flashOsd(`Volume ${nextVol}%`);
          wakeControls();
          break;
        }
        case 'arrowdown': {
          e.preventDefault();
          const nextVol = Math.max(0, cur.volume - 5);
          void window.myVideosApi.setPlayerVolume(nextVol);
          flashOsd(`Volume ${nextVol}%`);
          wakeControls();
          break;
        }
        case 'm':
          e.preventDefault();
          void window.myVideosApi.togglePlayerMute().then((s) => {
            flashOsd(s.isMuted ? 'Muted' : `Volume ${s.volume}%`);
          });
          wakeControls();
          break;
        case 'f':
          e.preventDefault();
          if (cur.isPip) {
            void window.myVideosApi.exitPip();
          } else {
            void window.myVideosApi.toggleFullscreen();
          }
          wakeControls();
          break;
        case 'i':
          e.preventDefault();
          void window.myVideosApi.togglePip();
          wakeControls();
          break;
        case 'n':
          e.preventDefault();
          void window.myVideosApi.nextVideo();
          wakeControls();
          break;
        case 'p':
          e.preventDefault();
          void window.myVideosApi.prevVideo();
          wakeControls();
          break;
        case 'r':
          e.preventDefault();
          void window.myVideosApi.restartVideo();
          flashOsd('Restarted');
          wakeControls();
          break;
        case 'c':
          e.preventDefault();
          void handleCycleSubtitles();
          break;
        case 'a':
          e.preventDefault();
          void handleCycleAudio();
          break;
        case '[':
          e.preventDefault();
          void handleStepSpeed(-1);
          break;
        case ']':
          e.preventDefault();
          void handleStepSpeed(1);
          break;
        case 'escape':
          e.preventDefault();
          if (openMenuRef.current !== 'none') {
            setOpenMenu('none');
          } else if (cur.isPip) {
            void window.myVideosApi.exitPip();
          } else if (cur.isFullscreen) {
            void window.myVideosApi.toggleFullscreen();
          } else {
            void window.myVideosApi.closePlayer();
          }
          break;
        default:
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    flashOsd,
    handleCycleAudio,
    handleCycleSubtitles,
    handleSeekBy,
    handleStepSpeed,
    handleTogglePlayPause,
    wakeControls,
  ]);

  const progressPct = useMemo(() => {
    const dur = state?.durationSeconds ?? 0;
    const pos = isScrubbing ? scrubValue : state?.positionSeconds ?? 0;
    if (dur <= 0) return 0;
    return Math.min(100, Math.max(0, (pos / dur) * 100));
  }, [isScrubbing, scrubValue, state?.durationSeconds, state?.positionSeconds]);

  if (!state || !state.isOpen || !state.video) {
    return null;
  }

  const isPipView = state.isPip || isPipQuery;
  const hasPrev = state.queueIndex > 0 || state.positionSeconds > 5;
  const hasNext = state.queueIndex >= 0 && state.queueIndex < state.queue.length - 1;
  const isEnded =
    !state.isPlaying &&
    !state.isPaused &&
    !state.error &&
    state.durationSeconds > 0 &&
    state.positionSeconds >= state.durationSeconds - 0.5;

  if (isPipView) {
    const startDrag = (role: 'video' | 'header', e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      pipPointerRoleRef.current = role;
      setIsDraggingPip(true);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable
      }
      wakeControls();
      void window.myVideosApi.startPipDrag();
    };

    const finishDrag = async (e?: React.PointerEvent<HTMLElement>) => {
      if (e) {
        try {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        } catch {
          // Ignore release failure
        }
      }
      if (!pipPointerRoleRef.current) return;
      const role = pipPointerRoleRef.current;
      pipPointerRoleRef.current = null;
      setIsDraggingPip(false);
      wakeControls();
      const { moved } = await window.myVideosApi.endPipDrag();
      if (!moved && role === 'video') {
        if (openMenu !== 'none') {
          setOpenMenu('none');
        } else {
          void handleTogglePlayPause();
        }
      }
    };

    const pipSpeeds = [1, 1.25, 1.5, 2, 0.75];
    const nextPipSpeed = () => {
      const idx = pipSpeeds.findIndex((s) => Math.abs(s - state.rate) < 0.05);
      const next = pipSpeeds[(idx + 1) % pipSpeeds.length];
      void window.myVideosApi.setPlayerRate(next);
      flashOsd(`Speed ${next}x`);
      wakeControls();
    };

    return (
      <div
        onMouseMove={wakeControls}
        onMouseLeave={() => {
          if (state.isPlaying && openMenu === 'none' && !isScrubbing && !isDraggingPip && !isResizingPip) {
            setControlsVisible(false);
          }
        }}
        onWheel={(e) => {
          const delta = e.deltaY < 0 ? 5 : -5;
          const nextVol = Math.min(100, Math.max(0, state.volume + delta));
          void window.myVideosApi.setPlayerVolume(nextVol);
          flashOsd(`Volume ${nextVol}%`);
          wakeControls();
        }}
        onPointerDown={(e) => startDrag('video', e)}
        onPointerUp={(e) => void finishDrag(e)}
        onPointerCancel={(e) => {
          void finishDrag(e);
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          void window.myVideosApi.exitPip();
        }}
        style={{
          width: '100vw',
          height: '100vh',
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          userSelect: 'none',
          // Tiny non-zero alpha forces Windows DWM per-pixel hit-testing across transparent areas
          background: 'rgba(0, 0, 0, 0.01)',
          color: '#ffffff',
          border: '1px solid rgba(255, 255, 255, 0.28)',
          boxSizing: 'border-box',
          overflow: 'hidden',
          cursor: isDraggingPip ? 'grabbing' : 'default',
        }}
      >
        {/* Compact PiP Top Header / Grab Handle Bar */}
        <div
          onPointerDown={(e) => {
            e.stopPropagation();
            startDrag('header', e);
          }}
          onPointerUp={(e) => {
            e.stopPropagation();
            void finishDrag(e);
          }}
          onPointerCancel={(e) => {
            e.stopPropagation();
            void finishDrag(e);
          }}
          onDoubleClick={(e) => e.stopPropagation()}
          style={{
            padding: '7px 9px 14px',
            background: 'linear-gradient(180deg, rgba(10,10,10,0.9) 0%, transparent 100%)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 6,
            opacity: controlsVisible || isDraggingPip || isResizingPip ? 1 : 0,
            pointerEvents: controlsVisible || isDraggingPip || isResizingPip ? 'auto' : 'none',
            transition: 'opacity 180ms ease',
            cursor: isDraggingPip ? 'grabbing' : 'grab',
          }}
          title="Drag anywhere here or on video to move Picture-in-Picture window"
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flex: 1 }}>
            <div
              onPointerDown={(e) => {
                e.stopPropagation();
                isResizingPipRef.current = true;
                setIsResizingPip(true);
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {
                  // Ignore capture error
                }
                void window.myVideosApi.startPipResize('nw');
              }}
              onPointerUp={(e) => {
                e.stopPropagation();
                isResizingPipRef.current = false;
                setIsResizingPip(false);
                try {
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  }
                } catch {
                  // Ignore release error
                }
                void window.myVideosApi.endPipResize();
                wakeControls();
              }}
              onPointerCancel={(e) => {
                e.stopPropagation();
                isResizingPipRef.current = false;
                setIsResizingPip(false);
                void window.myVideosApi.endPipResize();
                wakeControls();
              }}
              onDoubleClick={(e) => e.stopPropagation()}
              style={{
                width: 18,
                height: 18,
                display: 'grid',
                placeItems: 'center',
                cursor: 'nwse-resize',
                color: 'rgba(255,255,255,0.75)',
                flexShrink: 0,
              }}
              title="Drag top-left corner to resize PiP"
            >
              <MoveDiagonal2 size={12} />
            </div>
            <GripHorizontal size={14} color="rgba(255,255,255,0.72)" style={{ flexShrink: 0 }} />
            <div
              style={{
                fontSize: 12,
                fontWeight: 700,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {state.video.enriched?.officialTitle || state.video.title}
            </div>
          </div>

          <div
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            style={{ display: 'flex', alignItems: 'center', gap: 4, cursor: 'default' }}
          >
            <button
              type="button"
              onClick={() => void window.myVideosApi.setPipBounds({ width: 360 })}
              style={pipChipStyle}
              title="Small PiP (360×203)"
            >
              S
            </button>
            <button
              type="button"
              onClick={() => void window.myVideosApi.setPipBounds({ width: 480 })}
              style={pipChipStyle}
              title="Medium PiP (480×270)"
            >
              M
            </button>
            <button
              type="button"
              onClick={() => void window.myVideosApi.setPipBounds({ width: 640 })}
              style={pipChipStyle}
              title="Large PiP (640×360)"
            >
              L
            </button>
            <button
              type="button"
              onClick={() => void window.myVideosApi.exitPip()}
              style={pipIconButtonStyle}
              title="Expand to Full Player (I / Esc)"
            >
              <Maximize2 size={13} />
            </button>
            <button
              type="button"
              onClick={() => void window.myVideosApi.closePlayer()}
              style={pipIconButtonStyle}
              title="Close Player"
            >
              <X size={14} />
            </button>
          </div>
        </div>

        {/* Center OSD / Ended / Error inside PiP */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'grid',
            placeItems: 'center',
            pointerEvents: 'none',
            padding: 16,
          }}
        >
          {osdMessage && (
            <div
              style={{
                padding: '6px 12px',
                borderRadius: 8,
                background: 'rgba(14, 14, 14, 0.88)',
                border: '1px solid rgba(255,255,255,0.2)',
                fontSize: 13,
                fontWeight: 700,
              }}
            >
              {osdMessage}
            </div>
          )}

          {state.error && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              style={{
                pointerEvents: 'auto',
                padding: '10px 12px',
                borderRadius: 10,
                background: 'rgba(18, 18, 18, 0.94)',
                border: '1px solid rgba(229, 9, 20, 0.55)',
                maxWidth: 260,
                textAlign: 'center',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                alignItems: 'center',
              }}
            >
              <div style={{ fontSize: 11.5, color: '#fca5a5', fontWeight: 600 }}>{state.error}</div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ padding: '4px 8px', fontSize: 11 }}
                  onClick={() => void window.myVideosApi.exitPip()}
                >
                  Expand
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ padding: '4px 8px', fontSize: 11 }}
                  onClick={() => void window.myVideosApi.closePlayer()}
                >
                  Close
                </button>
              </div>
            </div>
          )}

          {isEnded && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              style={{
                pointerEvents: 'auto',
                padding: '12px 16px',
                borderRadius: 12,
                background: 'rgba(16, 16, 16, 0.92)',
                border: '1px solid rgba(255,255,255,0.18)',
                display: 'flex',
                gap: 8,
                alignItems: 'center',
              }}
            >
              <button
                type="button"
                className="btn btn-secondary"
                style={{ padding: '5px 10px', fontSize: 12 }}
                onClick={() => void window.myVideosApi.restartVideo()}
              >
                <RotateCcw size={13} />
                Replay
              </button>
              {hasNext && (
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ padding: '5px 10px', fontSize: 12 }}
                  onClick={() => void window.myVideosApi.nextVideo()}
                >
                  <SkipForward size={13} />
                  Next
                </button>
              )}
            </div>
          )}
        </div>

        {/* Audio Popover inside PiP */}
        {openMenu === 'audio' && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            style={{
              position: 'absolute',
              right: 8,
              bottom: 54,
              width: 230,
              maxHeight: 165,
              overflowY: 'auto',
              borderRadius: 10,
              background: 'rgba(18, 18, 18, 0.96)',
              border: '1px solid rgba(255, 255, 255, 0.2)',
              boxShadow: '0 10px 28px rgba(0,0,0,0.75)',
              padding: 8,
              display: 'flex',
              flexDirection: 'column',
              gap: 3,
              zIndex: 30,
            }}
          >
            <div style={menuHeaderStyle}>Audio Tracks</div>
            {state.audioTracks.length === 0 ? (
              <div style={{ fontSize: 11.5, color: '#9ca3af', padding: '5px 8px' }}>
                Default audio track active
              </div>
            ) : (
              state.audioTracks.map((track) => {
                const active = state.activeAudioTrackId === track.id;
                return (
                  <button
                    key={track.id}
                    type="button"
                    onClick={() => {
                      void window.myVideosApi.setAudioTrack(track.id);
                      flashOsd(`Audio: ${track.label}`);
                      setOpenMenu('none');
                    }}
                    style={menuItemStyle(active)}
                  >
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {track.label}
                    </span>
                    {active && <Check size={13} color="#e50914" />}
                  </button>
                );
              })
            )}
          </div>
        )}

        {/* Subtitle Popover inside PiP */}
        {openMenu === 'subtitles' && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            style={{
              position: 'absolute',
              right: 8,
              bottom: 54,
              width: 230,
              maxHeight: 165,
              overflowY: 'auto',
              borderRadius: 10,
              background: 'rgba(18, 18, 18, 0.96)',
              border: '1px solid rgba(255, 255, 255, 0.2)',
              boxShadow: '0 10px 28px rgba(0,0,0,0.75)',
              padding: 8,
              display: 'flex',
              flexDirection: 'column',
              gap: 3,
              zIndex: 30,
            }}
          >
            <div style={menuHeaderStyle}>Subtitles</div>
            <button
              type="button"
              onClick={() => {
                void window.myVideosApi.setSubtitleTrack(null);
                flashOsd('Subtitles: Off');
                setOpenMenu('none');
              }}
              style={menuItemStyle(state.activeSubtitleId === null)}
            >
              <span>Off</span>
              {state.activeSubtitleId === null && <Check size={13} color="#e50914" />}
            </button>
            {state.subtitleTracks.map((sub) => {
              const active = state.activeSubtitleId === sub.id;
              return (
                <button
                  key={String(sub.id)}
                  type="button"
                  onClick={() => {
                    void window.myVideosApi.setSubtitleTrack(sub.id);
                    flashOsd(`Subtitles: ${sub.label}`);
                    setOpenMenu('none');
                  }}
                  style={menuItemStyle(active)}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {sub.label}
                  </span>
                  {active && <Check size={13} color="#e50914" />}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                void window.myVideosApi.rescanSubtitles().then((next) => {
                  const extCount = next.subtitleTracks.filter((t) => t.source === 'external').length;
                  flashOsd(extCount > 0 ? `Found ${extCount} subtitle${extCount === 1 ? '' : 's'}` : 'No external subs found');
                });
                setOpenMenu('none');
              }}
              style={{
                ...menuItemStyle(false),
                marginTop: 4,
                borderTop: '1px solid rgba(255,255,255,0.12)',
                paddingTop: 7,
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <RefreshCw size={12} />
                Rescan Subtitles
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                void window.myVideosApi.pickExternalSubtitle();
                setOpenMenu('none');
              }}
              style={{
                ...menuItemStyle(false),
                color: '#ff8a8f',
              }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <FolderOpen size={12} />
                Load .SRT / .VTT / .ASS...
              </span>
            </button>
          </div>
        )}

        {/* Compact PiP Bottom Controls */}
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          style={{
            padding: '16px 10px 8px',
            background: 'linear-gradient(0deg, rgba(10,10,10,0.92) 0%, transparent 100%)',
            display: 'flex',
            flexDirection: 'column',
            gap: 5,
            opacity: controlsVisible || isDraggingPip || isResizingPip ? 1 : 0,
            pointerEvents: controlsVisible || isDraggingPip || isResizingPip ? 'auto' : 'none',
            transition: 'opacity 180ms ease',
          }}
        >
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center', height: 14 }}>
            <div
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                height: 4,
                borderRadius: 999,
                background: 'rgba(255, 255, 255, 0.28)',
                overflow: 'hidden',
                pointerEvents: 'none',
              }}
            >
              <div style={{ width: `${progressPct}%`, height: '100%', background: '#e50914' }} />
            </div>
            <input
              type="range"
              min={0}
              max={Math.max(1, state.durationSeconds || 1)}
              step={0.5}
              value={isScrubbing ? scrubValue : state.positionSeconds}
              onPointerDown={(e) => {
                setIsScrubbing(true);
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {
                  // Ignore capture failure
                }
              }}
              onChange={(e) => setScrubValue(Number(e.target.value))}
              onPointerUp={(e) => {
                try {
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  }
                } catch {
                  // Ignore release failure
                }
                const val = Number((e.target as HTMLInputElement).value);
                setIsScrubbing(false);
                void window.myVideosApi.seekPlayer(val);
              }}
              onPointerCancel={() => setIsScrubbing(false)}
              aria-label="PiP Seek position"
              style={{
                width: '100%',
                margin: 0,
                opacity: 0,
                cursor: 'pointer',
                height: 14,
                position: 'relative',
                zIndex: 2,
              }}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <button
                type="button"
                onClick={() => void handleTogglePlayPause()}
                style={{ ...pipIconButtonStyle, background: '#e50914', width: 26, height: 26 }}
                title="Play / Pause (Space)"
              >
                {state.isPlaying ? <Pause size={13} fill="#fff" /> : <Play size={13} fill="#fff" />}
              </button>
              <button
                type="button"
                onClick={() => void handleSeekBy(-10)}
                style={pipIconButtonStyle}
                title="Back 10s (J / Left)"
              >
                <RotateCcw size={12} />
              </button>
              <button
                type="button"
                onClick={() => void handleSeekBy(10)}
                style={pipIconButtonStyle}
                title="Forward 10s (L / Right)"
              >
                <RotateCw size={12} />
              </button>
              {hasPrev && (
                <button
                  type="button"
                  onClick={() => void window.myVideosApi.prevVideo()}
                  style={pipIconButtonStyle}
                  title="Previous (P)"
                >
                  <SkipBack size={12} />
                </button>
              )}
              {hasNext && (
                <button
                  type="button"
                  onClick={() => void window.myVideosApi.nextVideo()}
                  style={pipIconButtonStyle}
                  title="Next (N)"
                >
                  <SkipForward size={12} />
                </button>
              )}
              <button
                type="button"
                onClick={() => void window.myVideosApi.togglePlayerMute()}
                style={pipIconButtonStyle}
                title="Mute / Unmute (Scroll wheel adjusts volume)"
              >
                {state.isMuted || state.volume === 0 ? <VolumeX size={12} /> : <Volume2 size={12} />}
              </button>
              <span style={{ fontSize: 10.5, color: '#e5e5e5', fontWeight: 600, marginLeft: 2 }}>
                {formatDuration(isScrubbing ? scrubValue : state.positionSeconds)} /{' '}
                {formatDuration(state.durationSeconds)}
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <button
                type="button"
                onClick={nextPipSpeed}
                style={pipChipStyle}
                title="Cycle Playback Speed"
              >
                {state.rate}x
              </button>

              {state.audioTracks.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    if (openMenu !== 'audio') {
                      void window.myVideosApi.refreshTracks();
                      setOpenMenu('audio');
                    } else {
                      setOpenMenu('none');
                    }
                  }}
                  style={{
                    ...pipChipStyle,
                    padding: '3px 5px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 3,
                    background:
                      openMenu === 'audio' || state.audioTracks.length > 1
                        ? 'rgba(229, 9, 20, 0.78)'
                        : 'rgba(255,255,255,0.14)',
                  }}
                  title={
                    state.audioTracks.length > 1
                      ? `Audio Tracks (${state.audioTracks.length}) — Press A to cycle`
                      : 'Audio Track (A)'
                  }
                >
                  <AudioLines size={12} />
                  {state.audioTracks.length > 1 && <span>{state.audioTracks.length}</span>}
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  if (openMenu !== 'subtitles') {
                    void window.myVideosApi.refreshTracks();
                    setOpenMenu('subtitles');
                  } else {
                    setOpenMenu('none');
                  }
                }}
                style={{
                  ...pipChipStyle,
                  padding: '3px 6px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
                  background:
                    state.activeSubtitleId !== null ? 'rgba(229, 9, 20, 0.85)' : 'rgba(255,255,255,0.14)',
                }}
                title="Subtitles (C)"
              >
                <Captions size={12} />
                <span>CC</span>
              </button>

              <div
                onPointerDown={(e) => {
                  e.stopPropagation();
                  isResizingPipRef.current = true;
                  setIsResizingPip(true);
                  try {
                    e.currentTarget.setPointerCapture(e.pointerId);
                  } catch {
                    // Ignore capture error
                  }
                  void window.myVideosApi.startPipResize('se');
                }}
                onPointerUp={(e) => {
                  e.stopPropagation();
                  isResizingPipRef.current = false;
                  setIsResizingPip(false);
                  try {
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    }
                  } catch {
                    // Ignore release error
                  }
                  void window.myVideosApi.endPipResize();
                  wakeControls();
                }}
                onPointerCancel={(e) => {
                  e.stopPropagation();
                  isResizingPipRef.current = false;
                  setIsResizingPip(false);
                  void window.myVideosApi.endPipResize();
                  wakeControls();
                }}
                onDoubleClick={(e) => e.stopPropagation()}
                style={{
                  width: 22,
                  height: 22,
                  display: 'grid',
                  placeItems: 'center',
                  cursor: 'nwse-resize',
                  color: 'rgba(255,255,255,0.8)',
                }}
                title="Drag corner to resize PiP"
              >
                <MoveDiagonal2 size={13} />
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      onMouseMove={wakeControls}
      onClick={() => {
        if (openMenu !== 'none') {
          setOpenMenu('none');
          return;
        }
        void handleTogglePlayPause();
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        void window.myVideosApi.toggleFullscreen();
      }}
      style={{
        width: '100vw',
        height: '100vh',
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        userSelect: 'none',
        cursor: controlsVisible ? 'default' : 'none',
        background: 'transparent',
        color: '#ffffff',
      }}
    >
      {/* Top Bar */}
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          padding: '18px 26px 42px',
          background:
            'linear-gradient(180deg, rgba(10,10,10,0.88) 0%, rgba(10,10,10,0.45) 60%, transparent 100%)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 16,
          opacity: controlsVisible ? 1 : 0,
          pointerEvents: controlsVisible ? 'auto' : 'none',
          transition: 'opacity 220ms ease',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 0 }}>
          <button
            type="button"
            onClick={() => void window.myVideosApi.closePlayer()}
            style={iconButtonStyle}
            title="Back to Library (Esc)"
          >
            <ArrowLeft size={20} />
          </button>

          <div style={{ minWidth: 0 }}>
            <div
              style={{
                fontSize: 17,
                fontWeight: 700,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {state.video.title}
            </div>
            <div style={{ fontSize: 12.5, color: 'rgba(255,255,255,0.72)' }}>
              {state.video.parentFolder}
              {state.queue.length > 1
                ? ` • Video ${state.queueIndex + 1} of ${state.queue.length}`
                : ''}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            onClick={() => {
              void window.myVideosApi.restartVideo();
              flashOsd('Restarted');
            }}
            style={pillButtonStyle}
            title="Restart from Beginning (R)"
          >
            <RotateCcw size={15} />
            <span>Restart</span>
          </button>

          {state.queue.length > 1 && (
            <button
              type="button"
              onClick={() => setOpenMenu(openMenu === 'queue' ? 'none' : 'queue')}
              style={pillButtonStyle}
            >
              <ListVideo size={15} />
              <span>Queue ({state.queue.length})</span>
            </button>
          )}
        </div>
      </div>

      {/* Center OSD / Error / Playback Complete Card */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          display: 'grid',
          placeItems: 'center',
          pointerEvents: 'none',
        }}
      >
        {osdMessage && (
          <div
            style={{
              padding: '10px 20px',
              borderRadius: 10,
              background: 'rgba(15, 15, 15, 0.85)',
              border: '1px solid rgba(255,255,255,0.16)',
              fontSize: 16,
              fontWeight: 700,
              boxShadow: '0 10px 30px rgba(0,0,0,0.5)',
            }}
          >
            {osdMessage}
          </div>
        )}

        {state.error && (
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              pointerEvents: 'auto',
              padding: 24,
              borderRadius: 14,
              background: 'rgba(20, 20, 20, 0.94)',
              border: '1px solid #e50914',
              maxWidth: 460,
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
          >
            <div style={{ fontSize: 16, fontWeight: 700 }}>Playback Notice</div>
            <div style={{ fontSize: 13.5, color: '#d4d4d4' }}>{state.error}</div>
            <div style={{ display: 'flex', justifyContent: 'center', gap: 10 }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void window.myVideosApi.closePlayer()}
              >
                Back to Library
              </button>
            </div>
          </div>
        )}

        {isEnded && (
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              pointerEvents: 'auto',
              padding: 26,
              borderRadius: 14,
              background: 'rgba(18, 18, 18, 0.92)',
              border: '1px solid rgba(255,255,255,0.15)',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
          >
            <div style={{ fontSize: 18, fontWeight: 700 }}>Playback Finished</div>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void window.myVideosApi.restartVideo()}
              >
                <RotateCcw size={15} />
                Replay
              </button>
              {hasNext && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void window.myVideosApi.nextVideo()}
                >
                  <SkipForward size={15} />
                  Next Video
                </button>
              )}
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void window.myVideosApi.closePlayer()}
              >
                Back to Library
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Popover Menus */}
      {openMenu !== 'none' && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            right: 26,
            bottom: 108,
            width: openMenu === 'queue' ? 360 : 280,
            maxHeight: 360,
            overflowY: 'auto',
            borderRadius: 12,
            background: 'rgba(20, 20, 20, 0.96)',
            border: '1px solid rgba(255, 255, 255, 0.16)',
            boxShadow: '0 16px 40px rgba(0,0,0,0.65)',
            padding: 12,
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            zIndex: 20,
          }}
        >
          {openMenu === 'speed' && (
            <>
              <div style={menuHeaderStyle}>Playback Speed</div>
              {PLAYBACK_SPEEDS.map((speed) => {
                const active = Math.abs(state.rate - speed) < 0.05;
                return (
                  <button
                    key={speed}
                    type="button"
                    onClick={() => {
                      void window.myVideosApi.setPlayerRate(speed);
                      setOpenMenu('none');
                    }}
                    style={menuItemStyle(active)}
                  >
                    <span>{speed}x</span>
                    {active && <Check size={14} color="#e50914" />}
                  </button>
                );
              })}
            </>
          )}

          {openMenu === 'audio' && (
            <>
              <div style={menuHeaderStyle}>Audio Tracks</div>
              {state.audioTracks.length === 0 ? (
                <div style={{ fontSize: 12.5, color: '#9ca3af', padding: '6px 8px' }}>
                  Default audio track active
                </div>
              ) : (
                state.audioTracks.map((track) => {
                  const active = state.activeAudioTrackId === track.id;
                  return (
                    <button
                      key={track.id}
                      type="button"
                      onClick={() => {
                        void window.myVideosApi.setAudioTrack(track.id);
                        flashOsd(`Audio: ${track.label}`);
                        setOpenMenu('none');
                      }}
                      style={menuItemStyle(active)}
                    >
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {track.label}
                      </span>
                      {active && <Check size={14} color="#e50914" />}
                    </button>
                  );
                })
              )}
            </>
          )}

          {openMenu === 'subtitles' && (
            <>
              <div style={menuHeaderStyle}>Subtitles</div>
              <button
                type="button"
                onClick={() => {
                  void window.myVideosApi.setSubtitleTrack(null);
                  setOpenMenu('none');
                }}
                style={menuItemStyle(state.activeSubtitleId === null)}
              >
                <span>Off</span>
                {state.activeSubtitleId === null && <Check size={14} color="#e50914" />}
              </button>

              {state.subtitleTracks.map((sub) => {
                const active = state.activeSubtitleId === sub.id;
                return (
                  <button
                    key={String(sub.id)}
                    type="button"
                    onClick={() => {
                      void window.myVideosApi.setSubtitleTrack(sub.id);
                      setOpenMenu('none');
                    }}
                    style={menuItemStyle(active)}
                  >
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {sub.label}
                    </span>
                    {active && <Check size={14} color="#e50914" />}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  void window.myVideosApi.rescanSubtitles().then((next) => {
                    const extCount = next.subtitleTracks.filter((t) => t.source === 'external').length;
                    flashOsd(
                      extCount > 0
                        ? `Found ${extCount} external subtitle${extCount === 1 ? '' : 's'}`
                        : 'No external subtitles found'
                    );
                  });
                  setOpenMenu('none');
                }}
                style={{
                  ...menuItemStyle(false),
                  marginTop: 6,
                  borderTop: '1px solid rgba(255,255,255,0.12)',
                  paddingTop: 10,
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <RefreshCw size={14} />
                  Rescan Folder for Subtitles
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  void window.myVideosApi.pickExternalSubtitle();
                  setOpenMenu('none');
                }}
                style={{
                  ...menuItemStyle(false),
                  color: '#ff8a8f',
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <FolderOpen size={14} />
                  Load External .SRT / .VTT / .ASS...
                </span>
              </button>
            </>
          )}

          {openMenu === 'queue' && (
            <>
              <div style={menuHeaderStyle}>Playback Queue ({state.queue.length})</div>
              {state.queue.map((item, idx) => {
                const active = idx === state.queueIndex;
                return (
                  <button
                    key={`${item.id}-${idx}`}
                    type="button"
                    onClick={() => {
                      void window.myVideosApi.playVideo({
                        videoId: item.id,
                        queueVideoIds: state.queue.map((q) => q.id),
                        playlistId: state.playlistId,
                      });
                      setOpenMenu('none');
                    }}
                    style={menuItemStyle(active)}
                  >
                    <span
                      style={{
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        textAlign: 'left',
                      }}
                    >
                      {idx + 1}. {item.title}
                    </span>
                    {active && <Check size={14} color="#e50914" />}
                  </button>
                );
              })}
            </>
          )}
        </div>
      )}

      {/* Bottom Controls */}
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          padding: '44px 26px 20px',
          background:
            'linear-gradient(0deg, rgba(10,10,10,0.92) 0%, rgba(10,10,10,0.55) 65%, transparent 100%)',
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
          opacity: controlsVisible ? 1 : 0,
          pointerEvents: controlsVisible ? 'auto' : 'none',
          transition: 'opacity 220ms ease',
        }}
      >
        {/* Seek Bar */}
        <div
          style={{ position: 'relative', display: 'flex', alignItems: 'center', height: 22 }}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
            setHoverTime({
              ratio,
              seconds: ratio * (state.durationSeconds || 0),
            });
          }}
          onMouseLeave={() => setHoverTime(null)}
        >
          {hoverTime && state.durationSeconds > 0 && (
            <div
              style={{
                position: 'absolute',
                bottom: 24,
                left: `${hoverTime.ratio * 100}%`,
                transform: 'translateX(-50%)',
                padding: '3px 8px',
                borderRadius: 5,
                background: 'rgba(12, 12, 12, 0.92)',
                border: '1px solid rgba(255,255,255,0.18)',
                fontSize: 11.5,
                fontWeight: 600,
                pointerEvents: 'none',
              }}
            >
              {formatDuration(hoverTime.seconds)}
            </div>
          )}

          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              height: 5,
              borderRadius: 999,
              background: 'rgba(255, 255, 255, 0.24)',
              overflow: 'hidden',
              pointerEvents: 'none',
            }}
          >
            <div
              style={{
                width: `${progressPct}%`,
                height: '100%',
                background: '#e50914',
              }}
            />
          </div>

          <input
            type="range"
            min={0}
            max={Math.max(1, state.durationSeconds || 1)}
            step={0.25}
            value={isScrubbing ? scrubValue : state.positionSeconds}
            onPointerDown={() => setIsScrubbing(true)}
            onChange={(e) => {
              const val = Number(e.target.value);
              setScrubValue(val);
            }}
            onPointerUp={(e) => {
              const val = Number((e.target as HTMLInputElement).value);
              setIsScrubbing(false);
              void window.myVideosApi.seekPlayer(val);
            }}
            aria-label="Seek position"
            style={{
              width: '100%',
              margin: 0,
              opacity: 0,
              cursor: 'pointer',
              height: 22,
              position: 'relative',
              zIndex: 2,
            }}
          />
        </div>

        {/* Transport & Tool Row */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button
              type="button"
              onClick={() => void handleTogglePlayPause()}
              style={{
                ...iconButtonStyle,
                background: '#e50914',
                width: 40,
                height: 40,
              }}
              title="Play / Pause (Space)"
            >
              {state.isPlaying ? <Pause size={20} fill="#fff" /> : <Play size={20} fill="#fff" />}
            </button>

            <button
              type="button"
              disabled={!hasPrev}
              onClick={() => void window.myVideosApi.prevVideo()}
              style={{ ...iconButtonStyle, opacity: hasPrev ? 1 : 0.4 }}
              title="Previous Video (P)"
            >
              <SkipBack size={18} />
            </button>

            <button
              type="button"
              disabled={!hasNext}
              onClick={() => void window.myVideosApi.nextVideo()}
              style={{ ...iconButtonStyle, opacity: hasNext ? 1 : 0.4 }}
              title="Next Video (N)"
            >
              <SkipForward size={18} />
            </button>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginLeft: 4 }}>
              <button
                type="button"
                onClick={() => void window.myVideosApi.togglePlayerMute()}
                style={iconButtonStyle}
                title="Mute / Unmute (M)"
              >
                {state.isMuted || state.volume === 0 ? (
                  <VolumeX size={18} />
                ) : (
                  <Volume2 size={18} />
                )}
              </button>
              <input
                type="range"
                min={0}
                max={100}
                value={state.isMuted ? 0 : state.volume}
                onChange={(e) => void window.myVideosApi.setPlayerVolume(Number(e.target.value))}
                aria-label="Volume"
                style={{ width: 92, accentColor: '#e50914', cursor: 'pointer' }}
              />
            </div>

            <span style={{ fontSize: 13, fontWeight: 600, color: '#e5e5e5', marginLeft: 6 }}>
              {formatDuration(isScrubbing ? scrubValue : state.positionSeconds)} /{' '}
              {formatDuration(state.durationSeconds)}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              onClick={() => setOpenMenu(openMenu === 'speed' ? 'none' : 'speed')}
              style={pillButtonStyle}
              title="Playback Speed ([ / ])"
            >
              <Gauge size={15} />
              <span>{state.rate}x</span>
            </button>

            {state.audioTracks.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (openMenu !== 'audio') {
                    void window.myVideosApi.refreshTracks();
                    setOpenMenu('audio');
                  } else {
                    setOpenMenu('none');
                  }
                }}
                style={{
                  ...pillButtonStyle,
                  borderColor:
                    openMenu === 'audio' || state.audioTracks.length > 1
                      ? 'rgba(229, 9, 20, 0.7)'
                      : 'rgba(255,255,255,0.18)',
                }}
                title={
                  state.audioTracks.find((t) => t.id === state.activeAudioTrackId)
                    ? `Audio: ${state.audioTracks.find((t) => t.id === state.activeAudioTrackId)?.label} (A)`
                    : 'Audio Track (A)'
                }
              >
                <AudioLines size={15} />
                <span>
                  {state.audioTracks.length > 1
                    ? `Audio (${state.audioTracks.length})`
                    : 'Audio'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                if (openMenu !== 'subtitles') {
                  void window.myVideosApi.refreshTracks();
                  setOpenMenu('subtitles');
                } else {
                  setOpenMenu('none');
                }
              }}
              style={{
                ...pillButtonStyle,
                borderColor:
                  state.activeSubtitleId !== null
                    ? 'rgba(229, 9, 20, 0.7)'
                    : 'rgba(255,255,255,0.18)',
              }}
              title="Subtitles (C)"
            >
              <Captions size={15} />
              <span>Subtitles</span>
            </button>

            <button
              type="button"
              onClick={() => void window.myVideosApi.togglePip()}
              style={pillButtonStyle}
              title="Picture-in-Picture with Subtitles (I)"
            >
              <PictureInPicture2 size={15} />
              <span>PiP</span>
            </button>

            <button
              type="button"
              onClick={() => void window.myVideosApi.toggleFullscreen()}
              style={iconButtonStyle}
              title="Fullscreen (F)"
            >
              {state.isFullscreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

const iconButtonStyle: React.CSSProperties = {
  width: 36,
  height: 36,
  borderRadius: 999,
  border: 'none',
  background: 'rgba(255, 255, 255, 0.12)',
  color: '#ffffff',
  display: 'grid',
  placeItems: 'center',
  cursor: 'pointer',
};

const pipIconButtonStyle: React.CSSProperties = {
  width: 24,
  height: 24,
  borderRadius: 999,
  border: 'none',
  background: 'rgba(255, 255, 255, 0.14)',
  color: '#ffffff',
  display: 'grid',
  placeItems: 'center',
  cursor: 'pointer',
};

const pipChipStyle: React.CSSProperties = {
  padding: '2px 6px',
  borderRadius: 5,
  border: 'none',
  background: 'rgba(255, 255, 255, 0.14)',
  color: '#ffffff',
  fontSize: 10.5,
  fontWeight: 700,
  cursor: 'pointer',
};

const pillButtonStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  padding: '7px 12px',
  borderRadius: 8,
  border: '1px solid rgba(255,255,255,0.18)',
  background: 'rgba(20, 20, 20, 0.76)',
  color: '#ffffff',
  fontSize: 13,
  fontWeight: 600,
  cursor: 'pointer',
};

const menuHeaderStyle: React.CSSProperties = {
  fontSize: 11.5,
  fontWeight: 700,
  textTransform: 'uppercase',
  letterSpacing: '0.06em',
  color: '#9ca3af',
  padding: '4px 8px',
};

function menuItemStyle(active: boolean): React.CSSProperties {
  return {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    width: '100%',
    padding: '8px 10px',
    borderRadius: 8,
    border: 'none',
    background: active ? 'rgba(229, 9, 20, 0.2)' : 'transparent',
    color: '#f5f5f5',
    fontSize: 13,
    fontWeight: active ? 600 : 500,
    cursor: 'pointer',
    textAlign: 'left',
  };
}
