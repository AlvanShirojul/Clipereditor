import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Player, type PlayerRef } from '@remotion/player';
import {
  Focus,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { RangkaiVideo } from '../remotion/RangkaiVideo';
import { useEditor } from '../store/editor';
import { bus, SEEK_EVENT, STEP_EVENT, TOGGLE_PLAY_EVENT } from '../lib/bus';
import { timecode } from '../lib/format';
import { reportClientLog } from '../lib/logger';
import { clamp, videoClips } from '../../shared/project';

function usePlayerSize(ref: React.RefObject<HTMLDivElement | null>, ratio: number) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const compute = () => {
      const rect = node.getBoundingClientRect();
      const padding = 28;
      const availableWidth = Math.max(120, rect.width - padding * 2);
      const availableHeight = Math.max(120, rect.height - padding * 2);
      let width = availableWidth;
      let height = width / ratio;
      if (height > availableHeight) {
        height = availableHeight;
        width = height * ratio;
      }
      setSize({ width: Math.round(width), height: Math.round(height) });
    };
    compute();
    const observer = new ResizeObserver(compute);
    observer.observe(node);
    return () => observer.disconnect();
  }, [ref, ratio]);
  return size;
}

export function PlayerStage() {
  const project = useEditor((state) => state.project);
  const playing = useEditor((state) => state.playing);
  const reframeMode = useEditor((state) => state.reframeMode);
  const setPlaying = useEditor((state) => state.setPlaying);
  const setPlayhead = useEditor((state) => state.setPlayhead);
  const toggleReframe = useEditor((state) => state.toggleReframe);
  const toast = useEditor((state) => state.toast);
  const playerRef = useRef<PlayerRef>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [hasPlayed, setHasPlayed] = useState(false);
  const [guides, setGuides] = useState(false);
  const mutedRef = useRef(muted);
  const volumeRef = useRef(volume);
  const toggleRef = useRef(() => undefined as void);
  const audioLoggedRef = useRef(false);
  mutedRef.current = muted;
  volumeRef.current = volume;

  const togglePlayback = () => {
    const player = playerRef.current;
    if (!player) return;
    if (player.isPlaying()) {
      player.pause();
      return;
    }
    if (muted) {
      player.mute();
    } else {
      player.unmute();
      player.setVolume(volume);
    }
    player.play();
    setHasPlayed(true);
  };
  toggleRef.current = togglePlayback;

  const width = project?.width ?? 1080;
  const height = project?.height ?? 1920;
  const size = usePlayerSize(shellRef, width / height);
  const hasClips = Boolean(project && videoClips(project).length > 0);
  const durationInFrames = Math.max(1, project?.durationInFrames ?? 1);

  useEffect(() => {
    const player = playerRef.current;
    if (!player || !project) return;
    const onFrame = (event: { detail: { frame: number } }) => setPlayhead(event.detail.frame);
    const onPlay = () => {
      setPlaying(true);
      setHasPlayed(true);
    };
    const onPause = () => setPlaying(false);
    const onEnded = () => setPlaying(false);
    const onError = (event: { detail: { error: Error } }) => {
      reportClientLog(
        'error',
        'remotion.player_error',
        { message: event.detail.error.message },
        event.detail.error.stack,
      );
      toast('Preview error — buka Log & Diagnostik untuk detail.', 'error');
    };
    player.addEventListener('frameupdate', onFrame);
    player.addEventListener('seeked', onFrame);
    player.addEventListener('play', onPlay);
    player.addEventListener('pause', onPause);
    player.addEventListener('ended', onEnded);
    player.addEventListener('error', onError);

    const offSeek = bus.on(SEEK_EVENT, (frame) => player.seekTo(Number(frame)));
    const offToggle = bus.on(TOGGLE_PLAY_EVENT, () => toggleRef.current());
    const offStep = bus.on(STEP_EVENT, (delta) => {
      const next = clamp(player.getCurrentFrame() + Number(delta), 0, Math.max(0, durationInFrames - 1));
      player.seekTo(next);
    });

    return () => {
      player.removeEventListener('frameupdate', onFrame);
      player.removeEventListener('seeked', onFrame);
      player.removeEventListener('play', onPlay);
      player.removeEventListener('pause', onPause);
      player.removeEventListener('ended', onEnded);
      player.removeEventListener('error', onError);
      offSeek();
      offToggle();
      offStep();
    };
  }, [project?.id, durationInFrames, setPlayhead, setPlaying, toast]);

  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => {
      const video = document.querySelector<HTMLVideoElement>('.player-frame video');
      if (!video) {
        reportClientLog('warn', 'preview.video_missing', { projectId: project?.id });
        return;
      }
      const videoAudioBytes = (video as HTMLVideoElement & { webkitAudioDecodedByteCount?: number })
        .webkitAudioDecodedByteCount;
      const separateAudio = project?.source?.previewAudio === 'separate';
      const audioElement = separateAudio ? document.querySelector<HTMLAudioElement>('.player-frame audio') : null;
      const audioDecodedBytes = (
        audioElement as (HTMLAudioElement & { webkitAudioDecodedByteCount?: number }) | null
      )?.webkitAudioDecodedByteCount;
      if (audioElement && audioElement.muted) {
        audioElement.muted = false;
        reportClientLog('warn', 'preview.audio_element_muted', {
          readyState: audioElement.readyState,
          currentTime: audioElement.currentTime,
        });
      }
      if (video.muted && !mutedRef.current && !separateAudio) {
        video.muted = false;
        playerRef.current?.unmute();
        playerRef.current?.setVolume(volumeRef.current);
        setMuted(false);
        toast('Browser memblokir audio — sudah diaktifkan. Cek volume sistem/tab jika masih bisu.', 'warn');
        reportClientLog('warn', 'preview.audio_blocked', {
          volume: video.volume,
          readyState: video.readyState,
          audioBytes: videoAudioBytes,
        });
      }
      if (video.error) {
        reportClientLog('error', 'preview.video_error', {
          code: video.error.code,
          message: video.error.message,
          readyState: video.readyState,
          networkState: video.networkState,
        });
        return;
      }
      if (!audioLoggedRef.current) {
        audioLoggedRef.current = true;
        reportClientLog('info', 'preview.audio_ready', {
          mode: separateAudio ? 'separate' : 'embedded',
          muted: separateAudio ? audioElement?.muted : video.muted,
          volume: separateAudio ? audioElement?.volume : video.volume,
          readyState: separateAudio ? audioElement?.readyState : video.readyState,
          audioBytes: separateAudio ? audioDecodedBytes : videoAudioBytes,
        });
      }
    }, 700);
    return () => clearTimeout(timer);
  }, [playing, project?.id, toast]);

  if (!project) return null;

  return (
    <section className="stage">
      <header className="stage-head">
        <div className="stage-title">
          <span className="live-dot" />
          <span>REMOTION PREVIEW</span>
          <span className="stage-meta">{width} × {height}</span>
          <span className="stage-meta">{project.fps} fps</span>
        </div>
        <div className="stage-actions">
          <button
            type="button"
            className={`chip ${guides ? 'active' : ''}`}
            onClick={() => setGuides((value) => !value)}
          >
            <Maximize2 size={13} /> Safe area
          </button>
          <button
            type="button"
            className={`chip ${reframeMode ? 'active' : ''}`}
            onClick={toggleReframe}
          >
            <Focus size={13} /> Reframe
          </button>
        </div>
      </header>

      <div className="player-shell" ref={shellRef}>
        {hasClips ? (
          <div
            className="player-frame"
            style={{ width: size.width || 300, height: size.height || 533, background: '#000' }}
            onClick={() => {
              if (!reframeMode) togglePlayback();
            }}
          >
            <Player
              ref={playerRef}
              component={RangkaiVideo}
              inputProps={{ state: project }}
              durationInFrames={durationInFrames}
              fps={project.fps}
              compositionWidth={width}
              compositionHeight={height}
              controls={false}
              clickToPlay={false}
              doubleClickToFullscreen={false}
              spaceKeyToPlayOrPause={false}
              acknowledgeRemotionLicense
              style={{ width: '100%', height: '100%' }}
            />
            {reframeMode ? <FocusOverlay /> : null}
            {!playing && !reframeMode ? (
              <button
                type="button"
                className="center-play"
                onClick={(event) => {
                  event.stopPropagation();
                  togglePlayback();
                }}
                aria-label="Putar preview"
              >
                <Play size={24} />
              </button>
            ) : null}
            {!hasPlayed ? (
              <div className="audio-hint">
                <Volume2 size={13} /> Klik video atau ▶ untuk memutar audio
              </div>
            ) : null}
            {guides ? (
              <div className="guides">
                <div className="guide-title">TITLE SAFE</div>
                <div className="guide-box" />
              </div>
            ) : null}
          </div>
        ) : (
          <div className="player-empty">
            <div className="player-empty-mark">◍</div>
            <h3>Belum ada media di timeline</h3>
            <p>Import video panjang, lalu tambahkan klip dari panel AI atau timeline.</p>
          </div>
        )}
      </div>

      <div className="transport">
        <div className="transport-left">
          <button type="button" className="icon-btn" onClick={() => bus.emit(SEEK_EVENT, 0)} title="Ke awal">
            <SkipBack size={15} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => bus.emit(STEP_EVENT, -1)}
            title="Mundur 1 frame"
          >
            <RotateCcw size={14} />
          </button>
          <button
            type="button"
            className="play-btn"
            onClick={togglePlayback}
            title={playing ? 'Pause (Space)' : 'Play (Space)'}
          >
            {playing ? <Pause size={18} /> : <Play size={18} />}
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => bus.emit(STEP_EVENT, 1)}
            title="Maju 1 frame"
          >
            <SkipForward size={15} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => bus.emit(SEEK_EVENT, project.durationInFrames)}
            title="Ke akhir"
          >
            <SkipForward size={15} />
          </button>
        </div>

        <div className="transport-center">
          <TransportClock />
        </div>

        <div className="transport-right">
          <input
            className="volume-slider"
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={muted ? 0 : volume}
            onChange={(event) => {
              const next = Number(event.target.value);
              setVolume(next);
              const player = playerRef.current;
              if (!player) return;
              if (next === 0) {
                player.mute();
                setMuted(true);
              } else {
                player.unmute();
                player.setVolume(next);
                setMuted(false);
              }
            }}
            aria-label="Volume preview"
            title="Volume preview"
          />
          <button
            type="button"
            className="icon-btn"
            onClick={() => {
              const player = playerRef.current;
              if (!player) return;
              if (muted) {
                const next = volume > 0 ? volume : 1;
                setVolume(next);
                player.unmute();
                player.setVolume(next);
                setMuted(false);
              } else {
                player.mute();
                setMuted(true);
              }
            }}
            title={muted ? 'Nyalakan suara' : 'Bisukan'}
          >
            {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </button>
          <span className="transport-badge">{project.aspectRatio}</span>
        </div>
      </div>
    </section>
  );
}

function TransportClock() {
  const project = useEditor((state) => state.project);
  const playhead = useEditor((state) => state.playhead);
  if (!project) return null;
  return (
    <div className="clock">
      <strong>{timecode(playhead, project.fps)}</strong>
      <span>/</span>
      <span>{timecode(project.durationInFrames, project.fps)}</span>
      <span className="clock-frames">f{playhead}</span>
    </div>
  );
}

function FocusOverlay() {
  const project = useEditor((state) => state.project);
  const playhead = useEditor((state) => state.playhead);
  const pushHistory = useEditor((state) => state.pushHistory);
  const update = useEditor((state) => state.update);
  const overlayRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);

  if (!project) return null;
  const clips = videoClips(project);
  const active = clips.find(
    (clip) => playhead >= clip.startFrame && playhead < clip.startFrame + clip.durationInFrames,
  );
  if (!active) {
    return (
      <div className="focus-empty">
        <Focus size={15} /> Geser playhead ke atas klip untuk mengatur fokus
      </div>
    );
  }

  const apply = (clientX: number, clientY: number) => {
    const rect = overlayRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = clamp((clientX - rect.left) / rect.width, 0, 1);
    const y = clamp((clientY - rect.top) / rect.height, 0, 1);
    update(
      (draft) => ({
        ...draft,
        tracks: draft.tracks.map((track) =>
          track.type === 'video'
            ? {
                ...track,
                clips: track.clips.map((clip) =>
                  clip.id === active.id && clip.type === 'video'
                    ? {
                        ...clip,
                        style: {
                          ...clip.style,
                          focusPoint: { x: Number(x.toFixed(3)), y: Number(y.toFixed(3)) },
                        },
                      }
                    : clip,
                ),
              }
            : track,
        ),
      }),
      { history: false },
    );
  };

  return (
    <div
      ref={overlayRef}
      className={`focus-overlay ${dragging ? 'dragging' : ''}`}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        pushHistory();
        setDragging(true);
        apply(event.clientX, event.clientY);
      }}
      onPointerMove={(event) => {
        if (!dragging) return;
        apply(event.clientX, event.clientY);
      }}
      onPointerUp={(event) => {
        event.currentTarget.releasePointerCapture(event.pointerId);
        setDragging(false);
      }}
    >
      <div className="focus-grid" />
      <div
        className="focus-marker"
        style={{ left: `${active.style.focusPoint.x * 100}%`, top: `${active.style.focusPoint.y * 100}%` }}
      >
        <span />
      </div>
      <div className="focus-hint">KLIK / GESER UNTUK FOCUS POINT</div>
    </div>
  );
}
