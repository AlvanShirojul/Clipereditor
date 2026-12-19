import { useRef, useState } from 'react';
import {
  AudioLines,
  Eye,
  EyeOff,
  Maximize,
  Minus,
  Plus,
  Redo2,
  Scissors,
  Trash2,
  Copy,
  Undo2,
  Magnet,
  Link2,
  MessageSquare,
  Upload,
  Sparkles,
} from 'lucide-react';
import { Modal } from './Modal';
import { api } from '../lib/api';
import { TRANSITION_LIBRARY, transitionById } from '../../shared/transitions';
import {
  audioTrack,
  brollTrack,
  captionTrack,
  regenerateCaptions,
  videoClipAt,
  videoClips,
  videoTrack,
  type Clip,
  type Project,
  type TextClip,
  type VideoClip,
} from '../../shared/project';
import { useEditor } from '../store/editor';
import { clamp, cn, timecode, tickInterval } from '../lib/format';

const ROW = { video: 84, captions: 44, broll: 56, audio: 44 };
const RULER = 30;

type DragMode = 'move' | 'left' | 'right';
type DragState = {
  mode: DragMode;
  id: string;
  type: 'video' | 'text' | 'broll' | 'sfx' | 'popup';
  startX: number;
  origStart: number;
  origOffset: number;
  origDuration: number;
  origWords: TextClip['words'];
  moved: boolean;
};

const rowHeight = (type: 'video' | 'captions' | 'broll'): number => ROW[type];

function snapValue(value: number, excludeId: string, threshold: number, project: Project, playhead: number): number {
  const candidates = [0, playhead];
  for (const track of project.tracks) {
    for (const clip of track.clips) {
      if (clip.id === excludeId) continue;
      candidates.push(clip.startFrame, clip.startFrame + clip.durationInFrames);
    }
  }
  let best = value;
  let bestDistance = threshold;
  for (const candidate of candidates) {
    const distance = Math.abs(candidate - value);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = candidate;
    }
  }
  return Math.round(best);
}

export function Timeline() {
  const project = useEditor((state) => state.project);
  const zoom = useEditor((state) => state.zoom);
  const playhead = useEditor((state) => state.playhead);
  const selection = useEditor((state) => state.selection);
  const update = useEditor((state) => state.update);
  const pushHistory = useEditor((state) => state.pushHistory);
  const select = useEditor((state) => state.select);
  const seek = useEditor((state) => state.seek);
  const setZoom = useEditor((state) => state.setZoom);
  const undo = useEditor((state) => state.undo);
  const redo = useEditor((state) => state.redo);
  const splitAtPlayhead = useEditor((state) => state.splitAtPlayhead);
  const deleteSelection = useEditor((state) => state.deleteSelection);
  const duplicateSelection = useEditor((state) => state.duplicateSelection);
  const startJob = useEditor((state) => state.startJob);
  const [snap, setSnap] = useState(true);
  const [overlayMenuOpen, setOverlayMenuOpen] = useState(false);
  const [transitionPoint, setTransitionPoint] = useState<{ boundary: number; leftId: string; rightId: string } | null>(null);
  const [selectedTransitionId, setSelectedTransitionId] = useState('dip-black');
  const [transitionDuration, setTransitionDuration] = useState(12);
  const [uploading, setUploading] = useState(false);
  const brollFileRef = useRef<HTMLInputElement>(null);
  const toast = useEditor((state) => state.toast);
  const dragRef = useRef<DragState | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  if (!project) return null;
  const fps = project.fps;
  const totalFrames = Math.max(project.durationInFrames, fps * 12);
  const width = totalFrames * zoom + 180;
  const video = videoTrack(project);
  const captions = captionTrack(project);
  const broll = brollTrack(project);
  const audio = audioTrack(project);
  const orderedVideo = [...videoClips(project)].sort((a, b) => a.startFrame - b.startFrame);
  const cutPoints = orderedVideo.slice(0, -1).map((left, index) => {
    const right = orderedVideo[index + 1];
    return {
      boundary: left.startFrame + left.durationInFrames,
      leftId: left.id,
      rightId: right.id,
      transition: project.transitions.find(
        (transition) => transition.leftClipId === left.id && transition.rightClipId === right.id,
      ),
    };
  });
  const currentTransition = transitionPoint
    ? project.transitions.find(
        (transition) =>
          transition.leftClipId === transitionPoint.leftId &&
          transition.rightClipId === transitionPoint.rightId,
      )
    : undefined;

  const seekAt = (clientX: number) => {
    const rect = contentRef.current?.getBoundingClientRect();
    if (!rect) return;
    seek(clamp(Math.round((clientX - rect.left) / zoom), 0, project.durationInFrames));
  };

  const beginDrag = (
    event: React.PointerEvent,
    clip: Clip,
    type: 'video' | 'text' | 'broll' | 'sfx' | 'popup',
    mode: DragMode,
  ) => {
    event.stopPropagation();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    pushHistory();
    select({ id: clip.id, type });
    dragRef.current = {
      mode,
      id: clip.id,
      type,
      startX: event.clientX,
      origStart: clip.startFrame,
      origOffset: clip.type === 'video' ? clip.fromOffset : 0,
      origDuration: clip.durationInFrames,
      origWords: clip.type === 'text' ? clip.words : [],
      moved: false,
    };
  };

  const onDragMove = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const delta = Math.round((event.clientX - drag.startX) / zoom);
    if (!drag.moved && Math.abs(event.clientX - drag.startX) < 2) return;
    drag.moved = true;
    const state = useEditor.getState();
    const current = state.project;
    if (!current) return;
    const sourceFrames = current.source?.durationInFrames ?? current.durationInFrames;
    const threshold = 7 / state.zoom;

    update((draft) => {
      const apply = (clip: Clip): Clip => {
        if (clip.id !== drag.id) return clip;
        if (drag.mode === 'move') {
          let startFrame = Math.max(0, drag.origStart + delta);
          if (snap) startFrame = snapValue(startFrame, drag.id, threshold, current, state.playhead);
          if (clip.type === 'text') {
            const shift = startFrame - drag.origStart;
            return {
              ...clip,
              startFrame,
              words: drag.origWords.map((word) => ({
                ...word,
                startFrame: Math.max(0, word.startFrame + shift),
                endFrame: Math.max(1, word.endFrame + shift),
              })),
            };
          }
          return { ...clip, startFrame };
        }
        if (drag.mode === 'left') {
          const maxDelta = drag.origDuration - 2;
          const minDelta = clip.type === 'video' ? -drag.origOffset : -drag.origStart;
          const d = clamp(delta, minDelta, maxDelta);
          let startFrame = drag.origStart + d;
          if (snap) startFrame = snapValue(startFrame, drag.id, threshold, current, state.playhead);
          const applied = startFrame - drag.origStart;
          if (clip.type === 'video') {
            return {
              ...clip,
              startFrame,
              fromOffset: drag.origOffset + applied,
              durationInFrames: drag.origDuration - applied,
            };
          }
          return { ...clip, startFrame, durationInFrames: drag.origDuration - applied };
        }
        const maxDuration = clip.type === 'video' ? sourceFrames - drag.origOffset : fps * 600;
        let end = drag.origStart + drag.origDuration + delta;
        if (snap) end = snapValue(end, drag.id, threshold, current, state.playhead);
        return { ...clip, durationInFrames: clamp(end - drag.origStart, 2, maxDuration) };
      };

      return {
        ...draft,
        tracks: draft.tracks.map((track) => ({ ...track, clips: track.clips.map(apply) })),
      };
    }, { history: false });
  };

  const endDrag = () => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag?.moved) return;
    if (drag.type === 'video') {
      const current = useEditor.getState().project;
      if (current && current.transcript.words.length > 0) {
        update((draft) => regenerateCaptions(draft), { history: false });
      }
    }
  };

  const fitZoom = () => {
    const node = scrollRef.current;
    if (!node) return;
    const frames = Math.max(project.durationInFrames, fps * 5);
    setZoom(clamp((node.clientWidth - 160) / frames, 0.3, 12));
  };

  const toggleHide = (trackId: string) => {
    update((draft) => ({
      ...draft,
      tracks: draft.tracks.map((track) =>
        track.id === trackId ? { ...track, hidden: !track.hidden } : track,
      ),
    }));
  };

  const toggleSnap = () => setSnap((value) => !value);

  const addMediaOverlay = (src: string, media: 'image' | 'video', label: string) => {
    const start = Math.max(0, Math.min(useEditor.getState().playhead, Math.max(0, project.durationInFrames - 1)));
    const owner = videoClipAt(project, start);
    update(
      (draft) => ({
        ...draft,
        tracks: draft.tracks.map((track) =>
          track.type === 'broll'
            ? {
                ...track,
                hidden: false,
                clips: [
                  ...track.clips,
                  {
                    id: `broll_${Date.now().toString(36)}`,
                    type: 'broll' as const,
                    src,
                    media,
                    kind: 'media' as const,
                    title: '',
                    subtitle: '',
                    icon: 'sparkles' as const,
                    theme: 'lime' as const,
                    startFrame: start,
                    durationInFrames: Math.round(draft.fps * 4),
                    label,
                    fit: 'cover' as const,
                    focusPoint: { x: 0.5, y: 0.5 },
                    opacity: 1,
                    radius: 28,
                    ownerId: owner?.id,
                  },
                ],
              }
            : track,
        ),
      }),
      { action: 'broll.added' },
    );
  };

  const addBroll = () => {
    const url = window.prompt('URL gambar / video untuk overlay B-roll:');
    if (!url) return;
    addMediaOverlay(url, /\.(mp4|webm|mov|m4v)(\?|$)/i.test(url) ? 'video' : 'image', 'B-roll overlay');
  };

  const uploadBroll = async (file: File) => {
    setUploading(true);
    try {
      const uploaded = await api.uploadBroll(project.id, file);
      addMediaOverlay(uploaded.url, uploaded.media, file.name.slice(0, 50));
      toast(`B-roll ${file.name} ditambahkan`, 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Upload B-roll gagal', 'error');
    } finally {
      setUploading(false);
    }
  };

  const askAgentBroll = () => {
    setOverlayMenuOpen(false);
    useEditor.getState().setPanel('agent');
    void (async () => {
      const selected = selection
        ? project.tracks.flatMap((track) => track.clips).find((clip) => clip.id === selection.id)
        : null;
      const startFrame = selected?.startFrame ?? playhead;
      const requestedDuration = selected?.durationInFrames ?? Math.round(project.fps * 5);
      const durationInFrames = Math.min(requestedDuration, Math.round(project.fps * 12));
      const captions = (project.tracks.find((track) => track.type === 'captions')?.clips ?? [])
        .filter((clip) => clip.type === 'text')
        .filter((clip) => clip.startFrame < startFrame + durationInFrames && clip.startFrame + clip.durationInFrames > startFrame)
        .sort((a, b) => a.startFrame - b.startFrame);
      const text =
        (selected && selected.type === 'text' ? selected.text : '') ||
        captions.map((clip) => clip.text).join(' ') ||
        (selected && 'label' in selected ? selected.label : '') ||
        project.name;
      const title =
        (selected && 'label' in selected && selected.label) ||
        (selected && selected.type === 'text' ? selected.text.slice(0, 40) : '') ||
        project.name;
      try {
        const response = await api.motionBroll(project.id, {
          startFrame,
          durationInFrames,
          text: text.slice(0, 1500),
          title,
        });
        startJob(response.job);
        toast('AI sedang membuat B-roll motion Remotion…', 'info');
      } catch (error) {
        toast(error instanceof Error ? error.message : 'Gagal memulai B-roll motion', 'error');
      }
    })();
  };

  const addPopup = () => {
    const id = `popup_${Date.now().toString(36)}`;
    const start = Math.max(0, Math.min(playhead, Math.max(0, project.durationInFrames - 1)));
    const owner = videoClipAt(project, start);
    update(
      (draft) => ({
        ...draft,
        tracks: draft.tracks.map((track) =>
          track.type === 'broll'
            ? {
                ...track,
                hidden: false,
                clips: [
                  ...track.clips,
                  {
                    id,
                    type: 'popup' as const,
                    kind: 'text' as const,
                    text: 'JANGAN SKIP',
                    icon: 'sparkles' as const,
                    startFrame: start,
                    durationInFrames: Math.round(draft.fps * 2),
                    x: 0.5,
                    y: 0.27,
                    size: 1,
                    color: '#0B0D10',
                    background: '#C8FF3D',
                    animation: 'pop' as const,
                    rotation: -2,
                    ownerId: owner?.id,
                  },
                ],
              }
            : track,
        ),
      }),
      { action: 'popup.added' },
    );
    select({ id, type: 'popup' });
  };

  const openTransition = (point: { boundary: number; leftId: string; rightId: string }) => {
    const existing = project.transitions.find(
      (transition) =>
        transition.leftClipId === point.leftId && transition.rightClipId === point.rightId,
    );
    setTransitionPoint(point);
    const item = existing ? transitionById(existing.libraryId) : undefined;
    setSelectedTransitionId(existing?.libraryId ?? 'dip-black');
    setTransitionDuration(existing?.durationInFrames ?? item?.durationFrames ?? 12);
  };

  const applyTransition = () => {
    if (!transitionPoint) return;
    const item = transitionById(selectedTransitionId);
    if (!item) return;
    const left = videoClips(project).find((clip) => clip.id === transitionPoint.leftId);
    const right = videoClips(project).find((clip) => clip.id === transitionPoint.rightId);
    if (!left || !right) return;
    const duration = Math.max(
      1,
      Math.min(Math.round(transitionDuration), item.kind === 'cut' ? 1 : 60, left.durationInFrames, right.durationInFrames),
    );
    update(
      (draft) => {
        const remaining = draft.transitions.filter(
          (transition) =>
            !(
              transition.leftClipId === transitionPoint.leftId &&
              transition.rightClipId === transitionPoint.rightId
            ),
        );
        return {
          ...draft,
          transitions:
            item.kind === 'cut'
              ? remaining
              : [
                  ...remaining,
                  {
                    id: `tr_${Date.now().toString(36)}`,
                    libraryId: item.id,
                    leftClipId: transitionPoint.leftId,
                    rightClipId: transitionPoint.rightId,
                    durationInFrames: duration,
                  },
                ],
        };
      },
      { action: 'transition.applied' },
    );
    setTransitionPoint(null);
    toast(
      item.kind === 'cut'
        ? 'Transisi dihapus (hard cut)'
        : `${item.label} ${(duration / project.fps).toFixed(2)}s diterapkan`,
      'success',
    );
  };

  const removeTransition = () => {
    if (!transitionPoint) return;
    update(
      (draft) => ({
        ...draft,
        transitions: draft.transitions.filter(
          (transition) =>
            !(
              transition.leftClipId === transitionPoint.leftId &&
              transition.rightClipId === transitionPoint.rightId
            ),
        ),
      }),
      { action: 'transition.removed' },
    );
    setTransitionPoint(null);
    toast('Transisi dihapus', 'info');
  };

  const renderClip = (clip: Clip, kind: 'video' | 'text' | 'broll') => {
    if (clip.type === 'sfx') {
      const active = selection?.id === clip.id;
      return (
        <div
          key={clip.id}
          className={`sfx-clip ${active ? 'selected' : ''} ${selection?.type === 'video' && clip.ownerId && clip.ownerId !== selection.id ? 'other-segment' : ''}`}
          style={{ left: clip.startFrame * zoom, width: Math.max(18, clip.durationInFrames * zoom) }}
          onPointerDown={(event) => beginDrag(event, clip, 'sfx', 'move')}
          onPointerMove={onDragMove}
          onPointerUp={() => endDrag()}
          title={`${clip.name} · ${(clip.durationInFrames / fps).toFixed(2)}s`}
        >
          <AudioLines size={10} />
          <span>{clip.name}</span>
        </div>
      );
    }
    if (clip.type === 'text') {
      const active = selection?.id === clip.id;
      return (
        <div
          key={clip.id}
          className={`caption-clip ${active ? 'selected' : ''}`}
          style={{ left: clip.startFrame * zoom, width: Math.max(16, clip.durationInFrames * zoom) }}
          onPointerDown={(event) => beginDrag(event, clip, 'text', 'move')}
          onPointerMove={onDragMove}
          onPointerUp={(event) => {
            const moved = dragRef.current?.moved;
            endDrag();
            if (!moved) seek(clip.startFrame);
            event.stopPropagation();
          }}
          title={clip.text}
        >
          <span>{clip.text}</span>
        </div>
      );
    }
    if (clip.type === 'popup') {
      const active = selection?.id === clip.id;
      return (
        <div
          key={clip.id}
          className={`popup-clip ${active ? 'selected' : ''} ${selection?.type === 'video' && clip.ownerId && clip.ownerId !== selection.id ? 'other-segment' : ''}`}
          style={{ left: clip.startFrame * zoom, width: Math.max(24, clip.durationInFrames * zoom) }}
          onPointerDown={(event) => beginDrag(event, clip, 'popup', 'move')}
          onPointerMove={onDragMove}
          onPointerUp={() => endDrag()}
          title={`${clip.kind === 'icon' ? clip.icon : clip.text} · ${(clip.durationInFrames / fps).toFixed(2)}s`}
        >
          <Sparkles size={10} />
          <span>{clip.text || clip.icon}</span>
        </div>
      );
    }
    if (clip.type === 'broll') {
      const active = selection?.id === clip.id;
      const card = clip.kind === 'card';
      return (
        <div
          key={clip.id}
          className={`broll-clip ${active ? 'selected' : ''} ${card ? 'card' : ''} ${selection?.type === 'video' && clip.ownerId && clip.ownerId !== selection.id ? 'other-segment' : ''}`}
          style={{ left: clip.startFrame * zoom, width: Math.max(24, clip.durationInFrames * zoom) }}
          onPointerDown={(event) => beginDrag(event, clip, 'broll', 'move')}
          onPointerMove={onDragMove}
          onPointerUp={() => endDrag()}
        >
          {!card && clip.media === 'image' && clip.src ? <img src={clip.src} alt="" /> : null}
          {card ? <Sparkles size={11} /> : null}
          <span>{card ? clip.title || 'B-roll card' : clip.label || 'B-Roll'}</span>
        </div>
      );
    }
    const video = clip as VideoClip;
    const active = selection?.id === clip.id;
    return (
      <div
        key={clip.id}
        className={`video-clip ${active ? 'selected' : ''}`}
        style={{ left: clip.startFrame * zoom, width: Math.max(30, clip.durationInFrames * zoom) }}
        onPointerDown={(event) => beginDrag(event, clip, 'video', 'move')}
        onPointerMove={onDragMove}
        onPointerUp={(event) => {
          endDrag();
          event.stopPropagation();
        }}
      >
        <div
          className="clip-thumb"
          style={{ backgroundImage: project.source?.thumbnail ? `url(${project.source.thumbnail})` : undefined }}
        />
        <div className="clip-shade" />
        <div className="clip-text">
          <span className="clip-label">{video.label || `Clip ${video.id.slice(-3)}`}</span>
          <span className="clip-time">
            {timecode(video.startFrame, fps)} · {(video.durationInFrames / fps).toFixed(1)}s
          </span>
        </div>
        <button
          type="button"
          className="trim-handle left"
          aria-label="Trim kiri"
          onPointerDown={(event) => beginDrag(event, clip, 'video', 'left')}
          onPointerMove={onDragMove}
          onPointerUp={() => endDrag()}
        />
        <button
          type="button"
          className="trim-handle right"
          aria-label="Trim kanan"
          onPointerDown={(event) => beginDrag(event, clip, 'video', 'right')}
          onPointerMove={onDragMove}
          onPointerUp={() => endDrag()}
        />
      </div>
    );
  };

  const interval = tickInterval(zoom);
  const tickCount = Math.ceil(totalFrames / interval);

  return (
    <section className="timeline">
      <div className="tl-toolbar">
        <div className="tl-tools">
          <button type="button" className="icon-btn" onClick={undo} title="Undo (Ctrl+Z)">
            <Undo2 size={15} />
          </button>
          <button type="button" className="icon-btn" onClick={redo} title="Redo (Ctrl+Shift+Z)">
            <Redo2 size={15} />
          </button>
          <span className="tl-divider" />
          <button type="button" className="icon-btn" onClick={splitAtPlayhead} title="Split di playhead (S)">
            <Scissors size={15} />
          </button>
          <button type="button" className="icon-btn" onClick={duplicateSelection} title="Duplikat klip">
            <Copy size={15} />
          </button>
          <button type="button" className="icon-btn" onClick={deleteSelection} title="Hapus klip (Del)">
            <Trash2 size={15} />
          </button>
          <span className="tl-divider" />
          <button
            type="button"
            className={`chip ${snap ? 'active' : ''}`}
            onClick={toggleSnap}
            title="Snap ke playhead & tepi klip"
          >
            <Magnet size={12} /> Snap
          </button>
        </div>

        <TimelineClock />

        <div className="tl-zoom">
          <button type="button" className="icon-btn" onClick={() => setZoom(zoom / 1.3)} title="Zoom out">
            <Minus size={14} />
          </button>
          <input
            type="range"
            min={0.3}
            max={10}
            step={0.1}
            value={zoom}
            onChange={(event) => setZoom(Number(event.target.value))}
            aria-label="Zoom timeline"
          />
          <button type="button" className="icon-btn" onClick={() => setZoom(zoom * 1.3)} title="Zoom in">
            <Plus size={14} />
          </button>
          <button type="button" className="icon-btn" onClick={fitZoom} title="Fit timeline">
            <Maximize size={14} />
          </button>
        </div>
      </div>

      <div className="tl-body">
        <div className="tl-labels">
          <div style={{ height: RULER }} className="tl-label-head">
            TRACKS
          </div>
          <div className="tl-label" style={{ height: ROW.video }}>
            <span className="track-dot video">V1</span>
            <div>
              <strong>Video</strong>
              <small>{video?.clips.length ?? 0} klip</small>
            </div>
            {video ? (
              <button type="button" className="icon-btn tiny" onClick={() => toggleHide(video.id)}>
                {video.hidden ? <EyeOff size={12} /> : <Eye size={12} />}
              </button>
            ) : null}
          </div>
          <div className="tl-label" style={{ height: ROW.captions }}>
            <span className="track-dot caption">C1</span>
            <div>
              <strong>Caption</strong>
              <small>{captions?.clips.length ?? 0} cue</small>
            </div>
            {captions ? (
              <button type="button" className="icon-btn tiny" onClick={() => toggleHide(captions.id)}>
                {captions.hidden ? <EyeOff size={12} /> : <Eye size={12} />}
              </button>
            ) : null}
          </div>
          <div className="tl-label" style={{ height: ROW.broll }}>
            <span className="track-dot broll">B1</span>
            <div>
              <strong>B-roll</strong>
              <small>{broll?.clips.length ?? 0} overlay</small>
            </div>
            {broll ? (
              <button type="button" className="icon-btn tiny" onClick={() => toggleHide(broll.id)} title="Sembunyikan B-roll">
                {broll.hidden ? <EyeOff size={12} /> : <Eye size={12} />}
              </button>
            ) : null}
            <button
              type="button"
              className="icon-btn tiny broll-add-btn"
              onClick={() => setOverlayMenuOpen(true)}
              title="Tambah B-roll / popup"
            >
              <Plus size={13} />
            </button>
            <input
              ref={brollFileRef}
              type="file"
              hidden
              accept="image/*,video/*"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) void uploadBroll(file);
              }}
            />
          </div>
          <div className="tl-label" style={{ height: ROW.audio }}>
            <span className="track-dot audio">A1</span>
            <div>
              <strong>SFX</strong>
              <small>{audio?.clips.length ?? 0} sound</small>
            </div>
            {audio ? (
              <button type="button" className="icon-btn tiny" onClick={() => toggleHide(audio.id)}>
                {audio.hidden ? <EyeOff size={12} /> : <Eye size={12} />}
              </button>
            ) : null}
          </div>
        </div>

        <div className="tl-scroll" ref={scrollRef}>
          <div
            className="tl-content"
            ref={contentRef}
            style={{ width, height: RULER + ROW.video + ROW.captions + ROW.broll + ROW.audio }}
            onPointerDown={(event) => {
              if (event.target === event.currentTarget) seekAt(event.clientX);
            }}
          >
            <div
              className="tl-ruler"
              style={{ height: RULER }}
              onPointerDown={(event) => {
                (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
                seekAt(event.clientX);
              }}
              onPointerMove={(event) => {
                if (event.buttons === 1) seekAt(event.clientX);
              }}
            >
              {Array.from({ length: tickCount + 1 }, (_, index) => {
                const frame = index * interval;
                return (
                  <div key={frame} className="ruler-tick" style={{ left: frame * zoom }}>
                    <span>{timecode(frame, fps).slice(0, 5)}</span>
                  </div>
                );
              })}
            </div>

            <div
              className="track-row"
              style={{ height: ROW.video }}
              onPointerDown={(event) => {
                if (event.target === event.currentTarget) seekAt(event.clientX);
              }}
            >
              {video?.hidden ? <div className="track-muted-note">Track disembunyikan di preview</div> : null}
              {(video?.clips ?? []).map((clip) => renderClip(clip, 'video'))}
              {cutPoints.map((point) => (
                <button
                  key={`${point.leftId}-${point.rightId}`}
                  type="button"
                  className={cn('cut-plus', point.transition && 'has-transition')}
                  style={{ left: point.boundary * zoom }}
                  title={point.transition ? 'Ganti transisi' : 'Tambah transisi'}
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation();
                    openTransition({
                      boundary: point.boundary,
                      leftId: point.leftId,
                      rightId: point.rightId,
                    });
                  }}
                >
                  <Plus size={11} />
                  {point.transition ? <span className="transition-dot" /> : null}
                </button>
              ))}
            </div>

            <div
              className="track-row caption-row"
              style={{ height: ROW.captions }}
              onPointerDown={(event) => {
                if (event.target === event.currentTarget) seekAt(event.clientX);
              }}
            >
              {(captions?.clips ?? []).length === 0 ? (
                <span className="track-hint">Belum ada caption — jalankan Auto-Caption di panel AI.</span>
              ) : null}
              {(captions?.clips ?? []).map((clip) => renderClip(clip, 'text'))}
            </div>

            <div
              className="track-row broll-row"
              style={{ height: ROW.broll }}
              onPointerDown={(event) => {
                if (event.target === event.currentTarget) seekAt(event.clientX);
              }}
            >
              {(broll?.clips ?? []).length === 0 ? (
                <span className="track-hint">Overlay B-roll / gambar (opsional).</span>
              ) : null}
              {(broll?.clips ?? []).map((clip) => renderClip(clip, 'broll'))}
            </div>

            <div
              className="track-row audio-row"
              style={{ height: ROW.audio }}
              onPointerDown={(event) => {
                if (event.target === event.currentTarget) seekAt(event.clientX);
              }}
            >
              {(audio?.clips ?? []).length === 0 ? (
                <span className="track-hint">SFX library — pilih sound di panel kiri.</span>
              ) : null}
              {(audio?.clips ?? []).map((clip) => renderClip(clip, 'video'))}
            </div>

            <PlayheadLine zoom={zoom} />
          </div>
        </div>
      </div>

      <Modal
        open={Boolean(transitionPoint)}
        onClose={() => setTransitionPoint(null)}
        title="Library transisi"
        subtitle={`Durasi ${(transitionDuration / project.fps).toFixed(2)}s · ${transitionDuration} frame`}
        width={520}
      >
        <div className="transition-grid">
          {TRANSITION_LIBRARY.map((item) => (
            <button
              key={item.id}
              type="button"
              className={cn('transition-option', selectedTransitionId === item.id && 'active')}
              onClick={() => {
                setSelectedTransitionId(item.id);
                if (item.kind !== 'cut') setTransitionDuration(item.durationFrames);
              }}
            >
              <span
                className={`transition-swatch ${item.kind}`}
                style={{ background: item.color }}
              />
              <div>
                <strong>{item.label}</strong>
                <small>{item.description}</small>
                <em>{item.kind === 'cut' ? 'langsung' : `${item.durationFrames} frame default`}</em>
              </div>
            </button>
          ))}
        </div>
        <label className="field transition-duration">
          <span>Durasi transisi</span>
          <div className="transition-duration-row">
            <input
              type="range"
              min={2}
              max={60}
              step={1}
              value={transitionDuration}
              disabled={selectedTransitionId === 'hard-cut'}
              onChange={(event) => setTransitionDuration(Number(event.target.value))}
            />
            <input
              type="number"
              min={2}
              max={60}
              value={transitionDuration}
              disabled={selectedTransitionId === 'hard-cut'}
              onChange={(event) =>
                setTransitionDuration(Math.min(60, Math.max(2, Number(event.target.value) || 2)))
              }
            />
            <em>{(transitionDuration / project.fps).toFixed(2)}s</em>
          </div>
        </label>
        <div className="modal-actions">
          {currentTransition ? (
            <button type="button" className="btn btn-danger-ghost" onClick={removeTransition}>
              <Trash2 size={13} /> Hapus transisi
            </button>
          ) : (
            <span />
          )}
          <button type="button" className="btn btn-primary" onClick={applyTransition}>
            <Sparkles size={14} />
            {selectedTransitionId === 'hard-cut' ? 'Terapkan hard cut' : 'Terapkan transisi'}
          </button>
        </div>
      </Modal>

      <Modal
        open={overlayMenuOpen}
        onClose={() => setOverlayMenuOpen(false)}
        title="Tambah ke B-roll"
        subtitle={`Playhead ${timecode(playhead, project.fps)} · pilih sumber overlay`}
        width={460}
      >
        <div className="overlay-menu">
          <button
            type="button"
            className="overlay-option"
            onClick={() => {
              setOverlayMenuOpen(false);
              addBroll();
            }}
          >
            <span className="overlay-option-icon"><Link2 size={17} /></span>
            <div>
              <strong>Import dari URL</strong>
              <small>Tempel URL gambar atau video B-roll.</small>
            </div>
          </button>
          <button
            type="button"
            className="overlay-option"
            onClick={() => {
              setOverlayMenuOpen(false);
              window.setTimeout(() => brollFileRef.current?.click(), 60);
            }}
            disabled={uploading}
          >
            <span className="overlay-option-icon"><Upload size={17} /></span>
            <div>
              <strong>{uploading ? 'Mengupload…' : 'Upload video / image'}</strong>
              <small>File lokal JPG, PNG, WebP, MP4, WebM.</small>
            </div>
          </button>
          <button type="button" className="overlay-option" onClick={askAgentBroll}>
            <span className="overlay-option-icon ai"><Sparkles size={17} /></span>
            <div>
              <strong>Buat B-roll motion dengan AI</strong>
              <small>Render video motion Remotion dari klip/transkrip terpilih.</small>
            </div>
          </button>
          <button
            type="button"
            className="overlay-option"
            onClick={() => {
              setOverlayMenuOpen(false);
              addPopup();
            }}
          >
            <span className="overlay-option-icon"><MessageSquare size={17} /></span>
            <div>
              <strong>Popup teks / icon</strong>
              <small>Tambah pop-up manual di playhead, edit di Inspector.</small>
            </div>
          </button>
        </div>
      </Modal>
    </section>
  );
}

function TimelineClock() {
  const project = useEditor((state) => state.project);
  const playhead = useEditor((state) => state.playhead);
  if (!project) return null;
  return (
    <div className="tl-clock">
      <span className="tl-dot" />
      <strong>{timecode(playhead, project.fps)}</strong>
      <span className="muted">/ {timecode(project.durationInFrames, project.fps)}</span>
      <span className="tl-frames">{project.durationInFrames} frames</span>
    </div>
  );
}

function PlayheadLine({ zoom }: { zoom: number }) {
  const playhead = useEditor((state) => state.playhead);
  const project = useEditor((state) => state.project);
  const seek = useEditor((state) => state.seek);
  const dragging = useRef(false);
  if (!project) return null;
  return (
    <div
      className="playhead"
      style={{ left: playhead * zoom }}
      onPointerDown={(event) => {
        (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
        dragging.current = true;
      }}
      onPointerMove={(event) => {
        if (!dragging.current) return;
        const parent = event.currentTarget.parentElement;
        if (!parent) return;
        const rect = parent.getBoundingClientRect();
        seek(clamp(Math.round((event.clientX - rect.left) / zoom), 0, project.durationInFrames));
      }}
      onPointerUp={(event) => {
        (event.currentTarget as HTMLElement).releasePointerCapture(event.pointerId);
        dragging.current = false;
      }}
    >
      <div className="playhead-grip" />
    </div>
  );
}
