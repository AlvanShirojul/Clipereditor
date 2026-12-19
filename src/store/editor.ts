import { create } from 'zustand';
import {
  canvasDimensions,
  normalizeProject,
  regenerateCaptions,
  videoClips,
  type CaptionStyle,
  type Clip,
  type Project,
  type TextClip,
  type VideoClip,
} from '../../shared/project';
import { api, ApiError, watchJob, type Job } from '../lib/api';
import { bus, SEEK_EVENT } from '../lib/bus';

export type ToastTone = 'success' | 'error' | 'info' | 'warn';
export type Toast = { id: string; message: string; tone: ToastTone };
export type SaveState = 'idle' | 'saving' | 'saved' | 'error';
export type Panel = 'agent' | 'captions' | 'state' | 'export';
export type Selection = { id: string; type: 'video' | 'text' | 'broll' | 'sfx' | 'popup' } | null;

type EditorStore = {
  project: Project | null;
  baseRevision: number;
  revisions: { revision: number; updatedAt: string }[];
  loading: boolean;
  error: string | null;
  saveState: SaveState;
  dirty: boolean;
  history: Project[];
  future: Project[];
  selection: Selection;
  zoom: number;
  playhead: number;
  playing: boolean;
  panel: Panel;
  reframeMode: boolean;
  job: Job | null;
  toasts: Toast[];

  load: (id: string) => Promise<void>;
  refresh: () => Promise<void>;
  update: (
    mutator: (draft: Project) => Project,
    options?: { history?: boolean; action?: string },
  ) => void;
  adopt: (project: Project) => void;
  pushHistory: () => void;
  undo: () => void;
  redo: () => void;
  save: () => Promise<void>;
  select: (selection: Selection) => void;
  seek: (frame: number) => void;
  setPlayhead: (frame: number) => void;
  setPlaying: (playing: boolean) => void;
  setZoom: (zoom: number) => void;
  setPanel: (panel: Panel) => void;
  toggleReframe: () => void;
  setAspect: (aspect: Project['aspectRatio']) => void;
  updateCaptionStyle: (patch: Partial<CaptionStyle>) => void;
  startJob: (job: Job) => void;
  toast: (message: string, tone?: ToastTone) => void;
  dismissToast: (id: string) => void;
  applySuggestion: (suggestionId: string) => Promise<void>;
  splitAtPlayhead: () => void;
  deleteSelection: () => void;
  duplicateSelection: () => void;
};

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let stopWatching: (() => void) | null = null;

const scheduleSave = () => {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    void useEditor.getState().save();
  }, 750);
};

export const useEditor = create<EditorStore>((set, get) => ({
  project: null,
  baseRevision: 0,
  revisions: [],
  loading: true,
  error: null,
  saveState: 'idle',
  dirty: false,
  history: [],
  future: [],
  selection: null,
  zoom: 1.8,
  playhead: 0,
  playing: false,
  panel: 'agent',
  reframeMode: false,
  job: null,
  toasts: [],

  load: async (id) => {
    set({ loading: true, error: null, project: null, history: [], future: [], selection: null, playhead: 0 });
    try {
      const response = await api.getProject(id);
      set({
        project: response.project,
        baseRevision: response.project.revision,
        revisions: response.revisions,
        loading: false,
        dirty: false,
        saveState: 'saved',
      });
      bus.emit(SEEK_EVENT, 0);
    } catch (error) {
      set({ loading: false, error: error instanceof Error ? error.message : 'Gagal memuat project' });
    }
  },

  refresh: async () => {
    const id = get().project?.id;
    if (!id) return;
    if (get().dirty) await get().save();
    try {
      const response = await api.getProject(id);
      set({
        project: response.project,
        baseRevision: response.project.revision,
        revisions: response.revisions,
        dirty: false,
        saveState: 'saved',
      });
    } catch {
      // diamkan, UI tetap memakai state lokal
    }
  },

  update: (mutator, options = {}) => {
    const current = get().project;
    if (!current) return;
    const next = normalizeProject(mutator(structuredClone(current)));
    if (JSON.stringify(next) === JSON.stringify(current)) return;
    set((state) => ({
      project: next,
      dirty: true,
      saveState: state.saveState === 'saving' ? state.saveState : 'idle',
      history:
        options.history === false ? state.history : [...state.history.slice(-49), current],
      future: [],
    }));
    scheduleSave();
  },

  pushHistory: () => {
    const current = get().project;
    if (!current) return;
    set((state) => ({ history: [...state.history.slice(-49), current], future: [] }));
  },

  adopt: (project) => {
    set({
      project,
      baseRevision: project.revision,
      dirty: false,
      saveState: 'saved',
      revisions: get().revisions,
    });
  },

  undo: () => {
    const { history, project, future } = get();
    const previous = history[history.length - 1];
    if (!previous || !project) return;
    set({
      project: previous,
      history: history.slice(0, -1),
      future: [project, ...future].slice(0, 50),
      dirty: true,
    });
    scheduleSave();
  },

  redo: () => {
    const { future, project, history } = get();
    const next = future[0];
    if (!next || !project) return;
    set({
      project: next,
      future: future.slice(1),
      history: [...history.slice(-49), project],
      dirty: true,
    });
    scheduleSave();
  },

  save: async () => {
    const state = get();
    const project = state.project;
    if (!project) return;
    if (state.saveState === 'saving') {
      scheduleSave();
      return;
    }
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    set({ saveState: 'saving' });
    try {
      const response = await api.saveProject(project.id, project, state.baseRevision, 'state.updated');
      const current = get().project;
      if (current === project) {
        set({
          project: response.project,
          baseRevision: response.project.revision,
          dirty: false,
          saveState: 'saved',
        });
        if (response.meta?.merged) get().toast('Perubahan digabung dengan update AI', 'info');
      } else {
        set({ baseRevision: response.project.revision, saveState: 'idle' });
        scheduleSave();
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        get().toast('State berubah dari server — memuat versi terbaru', 'warn');
        await get().refresh();
      } else {
        set({ saveState: 'error' });
        get().toast(error instanceof Error ? error.message : 'Gagal menyimpan', 'error');
      }
    }
  },

  select: (selection) => set({ selection }),

  seek: (frame) => {
    const project = get().project;
    const clamped = Math.max(0, Math.min(Math.round(frame), project?.durationInFrames ?? 0));
    set({ playhead: clamped });
    bus.emit(SEEK_EVENT, clamped);
  },

  setPlayhead: (frame) => set({ playhead: Math.max(0, Math.round(frame)) }),
  setPlaying: (playing) => set({ playing }),
  setZoom: (zoom) => set({ zoom: Math.max(0.3, Math.min(12, zoom)) }),
  setPanel: (panel) => set({ panel }),
  toggleReframe: () => set((state) => ({ reframeMode: !state.reframeMode })),

  setAspect: (aspect) => {
    const project = get().project;
    if (!project) return;
    const dims = canvasDimensions(aspect);
    get().update(
      (draft) => ({ ...draft, aspectRatio: aspect, width: dims.width, height: dims.height }),
      { action: 'aspect.changed' },
    );
  },

  updateCaptionStyle: (patch) => {
    const project = get().project;
    if (!project) return;
    get().update((draft) => {
      const style = { ...draft.captionStyle, ...patch };
      return {
        ...draft,
        captionStyle: style,
        tracks: draft.tracks.map((track) =>
          track.type === 'captions'
            ? {
                ...track,
                clips: track.clips.map((clip) =>
                  clip.type === 'text'
                    ? {
                        ...(clip as TextClip),
                        animation: patch.animation ?? (clip as TextClip).animation,
                      }
                    : clip,
                ),
              }
            : track,
        ),
      };
    });
  },

  startJob: (job) => {
    stopWatching?.();
    set({ job });
    stopWatching = watchJob(job, {
      onUpdate: (next) => set({ job: next }),
      onEnd: async (next) => {
        set({ job: next });
        if (next.status === 'done') {
          await get().refresh();
          get().toast(next.message || 'Selesai', 'success');
        } else if (next.status === 'error') {
          await get().refresh().catch(() => undefined);
          get().toast(next.error || 'Job gagal', 'error');
        }
      },
    });
  },

  toast: (message, tone = 'info') => {
    const id = Math.random().toString(36).slice(2, 9);
    set((state) => ({ toasts: [...state.toasts, { id, message, tone }].slice(-4) }));
    setTimeout(() => get().dismissToast(id), 4800);
  },

  dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),

  applySuggestion: async (suggestionId) => {
    const project = get().project;
    if (!project || !project.source) return;
    const suggestion = project.suggestions.find((item) => item.id === suggestionId);
    if (!suggestion) return;
    const duration = Math.max(1, suggestion.endFrame - suggestion.startFrame);
    get().pushHistory();
    get().update(
      (draft) => {
        const withClip = {
          ...draft,
          tracks: draft.tracks.map((track) => {
            if (track.type !== 'video') return track;
            const clip: VideoClip = {
              id: `clip_${Date.now().toString(36)}`,
              type: 'video',
              sourceId: draft.source!.id,
              src: `/api/projects/${draft.id}/stream`,
              startFrame: 0,
              durationInFrames: duration,
              fromOffset: suggestion.startFrame,
              label: suggestion.title.slice(0, 40),
              volume: 1,
              muted: false,
              style: { scale: 1, focusPoint: { x: 0.5, y: 0.5 }, fit: 'cover', rotate: 0 },
              effects: { blur: 0, playbackRate: 1, brightness: 1, saturation: 1 },
            };
            return { ...track, clips: [clip] };
          }),
          suggestions: draft.suggestions.map((item) =>
            item.id === suggestion.id ? { ...item, status: 'accepted' as const } : item,
          ),
          activeSuggestionId: suggestion.id,
        };
        return regenerateCaptions(withClip);
      },
      { history: false },
    );
    get().seek(0);
    get().toast(`"${suggestion.title}" masuk timeline`, 'success');
  },

  splitAtPlayhead: () => {
    const { project, playhead, selection } = get();
    if (!project) return;
    const clips = videoClips(project);
    const target =
      clips.find(
        (clip) =>
          clip.id === selection?.id &&
          playhead > clip.startFrame &&
          playhead < clip.startFrame + clip.durationInFrames,
      ) ??
      clips.find((clip) => playhead > clip.startFrame && playhead < clip.startFrame + clip.durationInFrames);
    if (!target) {
      get().toast('Posisikan playhead di dalam klip video untuk split', 'warn');
      return;
    }
    const local = playhead - target.startFrame;
    if (local < 1 || local >= target.durationInFrames - 1) {
      get().toast('Terlalu dekat tepi klip', 'warn');
      return;
    }
    get().pushHistory();
    const secondId = `clip_${Date.now().toString(36)}b`;
    get().update(
      (draft) => ({
        ...draft,
        tracks: draft.tracks.map((track) =>
          track.type === 'video'
            ? {
                ...track,
                clips: track.clips.flatMap((clip) =>
                  clip.id === target.id && clip.type === 'video'
                    ? [
                        { ...clip, durationInFrames: local, label: `${clip.label || 'Clip'} A` },
                        {
                          ...clip,
                          id: secondId,
                          startFrame: clip.startFrame + local,
                          fromOffset: clip.fromOffset + local,
                          durationInFrames: clip.durationInFrames - local,
                          label: `${clip.label || 'Clip'} B`,
                        },
                      ]
                    : [clip],
                ),
              }
            : {
                ...track,
                clips: track.clips.map((clip) =>
                  'ownerId' in clip && clip.ownerId === target.id
                    ? { ...clip, ownerId: clip.startFrame < playhead ? target.id : secondId }
                    : clip,
                ),
              },
        ),
        transitions: draft.transitions.filter(
          (transition) =>
            transition.leftClipId !== target.id && transition.rightClipId !== target.id,
        ),
      }),
      { history: false, action: 'clip.split' },
    );
    get().toast('Klip dipotong di playhead — titik + muncul di antara potongan', 'success');
  },

  deleteSelection: () => {
    const { project, selection } = get();
    if (!project || !selection) return;
    const remainingVideo = videoClips(project).filter((clip) => clip.id !== selection.id);
    get().pushHistory();
    get().update(
      (draft) => ({
        ...draft,
        tracks: draft.tracks.map((track) => ({
          ...track,
          clips: track.clips.filter((clip) => clip.id !== selection.id),
        })),
      }),
      { history: false, action: 'clip.deleted' },
    );
    if (selection.type === 'video' && remainingVideo.length > 0) {
      get().update((draft) => regenerateCaptions(draft), { history: false });
    }
    get().select(null);
    if (selection.type === 'video' && remainingVideo.length === 0) {
      get().toast('Timeline kosong — tambahkan klip dari panel AI', 'info');
    }
  },

  duplicateSelection: () => {
    const { project, selection } = get();
    if (!project || !selection) return;
    get().pushHistory();
    get().update(
      (draft) => ({
        ...draft,
        tracks: draft.tracks.map((track) => {
          const clip = track.clips.find((item) => item.id === selection.id);
          if (!clip) return track;
          const clone = structuredClone(clip) as Clip;
          const copy: Clip = {
            ...clone,
            id: `${clip.id}_copy${Date.now().toString(36).slice(-3)}`,
            startFrame: clip.startFrame + clip.durationInFrames,
          };
          if (copy.type === 'text' && clip.type === 'text') {
            copy.words = clip.words.map((word) => ({
              ...word,
              startFrame: word.startFrame + clip.durationInFrames,
              endFrame: word.endFrame + clip.durationInFrames,
            }));
          }
          return { ...track, clips: [...track.clips, copy] };
        }),
      }),
      { history: false, action: 'clip.duplicated' },
    );
  },
}));
