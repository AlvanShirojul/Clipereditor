import { z } from 'zod';
import { POPUP_ICONS, POPUP_THEMES } from './popups';

/* ------------------------------------------------------------------ *
 * Rangkai VideoProjectState — v2 (PRD: Remotion AI Video Editor)
 *
 * Semua waktu memakai FRAME (bukan detik) pada fps project — sama
 * seperti Remotion Sequence: startFrame, durationInFrames, fromOffset.
 * Satu-satunya sumber kebenaran untuk Player, AI agent, dan export.
 * ------------------------------------------------------------------ */

export const PROJECT_VERSION = 2 as const;
export const DEFAULT_FPS = 30 as const;

export const uid = (prefix: string): string => {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}${rand}`;
};

export const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

export const secToFrame = (seconds: number, fps: number): number => Math.round(seconds * fps);
export const frameToSec = (frames: number, fps: number): number => frames / fps;

export const AspectRatioSchema = z.enum(['9:16', '4:5', '1:1', '16:9']);
export type AspectRatio = z.infer<typeof AspectRatioSchema>;

export const aspectDimensions = (aspect: AspectRatio, height: number): { width: number; height: number } => {
  const ratio = aspect === '9:16' ? 9 / 16 : aspect === '4:5' ? 4 / 5 : aspect === '1:1' ? 1 : 16 / 9;
  const width = Math.round((height * ratio) / 2) * 2;
  return { width, height: Math.round(height / 2) * 2 };
};

/** Kanvas komposisi Remotion: sisi terpendek 1080px (9:16 → 1080×1920). */
export function canvasDimensions(aspect: AspectRatio): { width: number; height: number } {
  if (aspect === '16:9') return { width: 1920, height: 1080 };
  if (aspect === '4:5') return { width: 1080, height: 1350 };
  if (aspect === '1:1') return { width: 1080, height: 1080 };
  return { width: 1080, height: 1920 };
}

/* --------------------------------- source -------------------------------- */

export const SourceSchema = z.object({
  id: z.string(),
  kind: z.enum(['youtube', 'url', 'upload']),
  origin: z.string(),
  title: z.string(),
  author: z.string().default(''),
  durationSec: z.number().min(0),
  durationInFrames: z.number().int().min(0),
  width: z.number().min(0),
  height: z.number().min(0),
  fps: z.number().optional(),
  thumbnail: z.string().optional(),
  audioOnly: z.boolean().default(false),
  /** Apakah audio ada di stream preview atau harus diputar terpisah. */
  previewAudio: z.enum(['embedded', 'separate', 'none']).default('embedded'),
  stream: z
    .object({
      previewUrl: z.string().optional(),
      videoUrl: z.string().optional(),
      audioUrl: z.string().optional(),
      expiresAt: z.number().optional(),
      headers: z.record(z.string(), z.string()).optional(),
    })
    .default({}),
  probe: z
    .object({
      videoCodec: z.string().optional(),
      audioCodec: z.string().optional(),
      bitrate: z.number().optional(),
      sizeBytes: z.number().optional(),
    })
    .default({}),
});
export type Source = z.infer<typeof SourceSchema>;

/* -------------------------------- clips --------------------------------- */

export const FocusPointSchema = z.object({
  x: z.number().min(0).max(1).default(0.5),
  y: z.number().min(0).max(1).default(0.5),
});

export const VideoStyleSchema = z.object({
  scale: z.number().min(0.5).max(3).default(1),
  focusPoint: FocusPointSchema.default(() => ({ x: 0.5, y: 0.5 })),
  fit: z.enum(['cover', 'contain']).default('cover'),
  /** Rotasi ringan / derajat, untuk koreksi horizon. */
  rotate: z.number().min(-15).max(15).default(0),
});

export const VideoEffectsSchema = z.object({
  blur: z.number().min(0).max(20).default(0),
  playbackRate: z.number().min(0.25).max(3).default(1),
  brightness: z.number().min(0.2).max(2).default(1),
  saturation: z.number().min(0).max(2).default(1),
});

export const VideoClipSchema = z.object({
  id: z.string(),
  type: z.literal('video'),
  sourceId: z.string(),
  src: z.string(),
  startFrame: z.number().int().min(0),
  durationInFrames: z.number().int().min(1),
  fromOffset: z.number().int().min(0),
  label: z.string().default(''),
  volume: z.number().min(0).max(2).default(1),
  muted: z.boolean().default(false),
  style: VideoStyleSchema.default(() => VideoStyleSchema.parse({})),
  effects: VideoEffectsSchema.default(() => VideoEffectsSchema.parse({})),
});
export type VideoClip = z.infer<typeof VideoClipSchema>;

export const CaptionWordSchema = z.object({
  text: z.string(),
  /** Frame absolut pada timeline. */
  startFrame: z.number().int().min(0),
  endFrame: z.number().int().min(0),
});
export type CaptionWord = z.infer<typeof CaptionWordSchema>;

export const TextClipSchema = z.object({
  id: z.string(),
  type: z.literal('text'),
  text: z.string(),
  startFrame: z.number().int().min(0),
  durationInFrames: z.number().int().min(1),
  words: z.array(CaptionWordSchema).default([]),
  /** Frame sumber untuk resync bila klip video digeser. */
  sourceStartFrame: z.number().int().min(0).optional(),
  animation: z.enum(['pop', 'slide', 'fade', 'none']).default('pop'),
  label: z.string().default(''),
});
export type TextClip = z.infer<typeof TextClipSchema>;

export const BrollClipSchema = z.object({
  id: z.string(),
  type: z.literal('broll'),
  src: z.string().default(''),
  media: z.enum(['image', 'video']).default('image'),
  kind: z.enum(['media', 'card']).default('media'),
  title: z.string().default(''),
  subtitle: z.string().default(''),
  icon: z.enum(POPUP_ICONS).default('sparkles'),
  theme: z.enum(POPUP_THEMES).default('lime'),
  startFrame: z.number().int().min(0),
  durationInFrames: z.number().int().min(1),
  label: z.string().default(''),
  fit: z.enum(['cover', 'contain']).default('cover'),
  focusPoint: FocusPointSchema.default(() => ({ x: 0.5, y: 0.5 })),
  opacity: z.number().min(0).max(1).default(1),
  radius: z.number().min(0).max(120).default(0),
  /** Klip video pemilik overlay ini (segment scope). */
  ownerId: z.string().optional(),
});
export type BrollClip = z.infer<typeof BrollClipSchema>;

export const PopupClipSchema = z.object({
  id: z.string(),
  type: z.literal('popup'),
  kind: z.enum(['text', 'icon']).default('text'),
  text: z.string().default(''),
  icon: z.enum(POPUP_ICONS).default('sparkles'),
  startFrame: z.number().int().min(0),
  durationInFrames: z.number().int().min(1),
  x: z.number().min(0).max(1).default(0.5),
  y: z.number().min(0).max(1).default(0.28),
  size: z.number().min(0.5).max(3).default(1),
  color: z.string().default('#0B0D10'),
  background: z.string().default('#C8FF3D'),
  animation: z.enum(['pop', 'slide-up', 'fade', 'none']).default('pop'),
  rotation: z.number().min(-30).max(30).default(-2),
  /** Klip video pemilik popup ini (segment scope). */
  ownerId: z.string().optional(),
});
export type PopupClip = z.infer<typeof PopupClipSchema>;

export const SfxClipSchema = z.object({
  id: z.string(),
  type: z.literal('sfx'),
  sfxId: z.string(),
  src: z.string(),
  name: z.string().default(''),
  startFrame: z.number().int().min(0),
  durationInFrames: z.number().int().min(1),
  volume: z.number().min(0).max(2).default(0.4),
  /** Klip video pemilik SFX ini (segment scope). */
  ownerId: z.string().optional(),
});
export type SfxClip = z.infer<typeof SfxClipSchema>;

export const TransitionSchema = z.object({
  id: z.string(),
  /** ID dari shared/transitions.ts */
  libraryId: z.string(),
  leftClipId: z.string(),
  rightClipId: z.string(),
  durationInFrames: z.number().int().min(1).max(60).default(12),
});
export type Transition = z.infer<typeof TransitionSchema>;

export const ClipSchema = z.union([
  VideoClipSchema,
  TextClipSchema,
  BrollClipSchema,
  PopupClipSchema,
  SfxClipSchema,
]);
export type Clip = z.infer<typeof ClipSchema>;
export type MediaClip = VideoClip | BrollClip;

export const TrackTypeSchema = z.enum(['video', 'captions', 'broll', 'audio']);
export type TrackType = z.infer<typeof TrackTypeSchema>;

export const TrackSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: TrackTypeSchema,
  hidden: z.boolean().default(false),
  muted: z.boolean().default(false),
  locked: z.boolean().default(false),
  clips: z.array(ClipSchema).default([]),
});
export type Track = z.infer<typeof TrackSchema>;

/* ------------------------------ caption style ---------------------------- */

export const CaptionStyleSchema = z.object({
  fontFamily: z.string().default('Instrument Sans'),
  fontSize: z.number().min(12).max(160).default(52),
  color: z.string().default('#FFFFFF'),
  activeColor: z.string().default('#C8FF3D'),
  outlineColor: z.string().default('#050607'),
  outlineWidth: z.number().min(0).max(14).default(4),
  backdrop: z.boolean().default(false),
  position: z.enum(['bottom', 'center', 'top']).default('bottom'),
  uppercase: z.boolean().default(true),
  animation: z.enum(['pop', 'slide', 'fade', 'none']).default('pop'),
  maxWords: z.number().min(1).max(8).default(3),
  maxChars: z.number().min(8).max(60).default(24),
  marginV: z.number().min(0).max(500).default(150),
});
export type CaptionStyle = z.infer<typeof CaptionStyleSchema>;

export const DEFAULT_CAPTION_STYLE: CaptionStyle = {
  fontFamily: 'Instrument Sans',
  fontSize: 52,
  color: '#FFFFFF',
  activeColor: '#C8FF3D',
  outlineColor: '#050607',
  outlineWidth: 4,
  backdrop: false,
  position: 'bottom',
  uppercase: true,
  animation: 'pop',
  maxWords: 3,
  maxChars: 24,
  marginV: 150,
};

/* ------------------------------- transcript ------------------------------ */

export const TranscriptWordSchema = z.object({
  id: z.string(),
  text: z.string(),
  /** Frame SUMBER (bukan timeline). */
  startFrame: z.number().int().min(0),
  endFrame: z.number().int().min(0),
  confidence: z.number().optional(),
});
export type TranscriptWord = z.infer<typeof TranscriptWordSchema>;

export const TranscriptSegmentSchema = z.object({
  id: z.string(),
  startFrame: z.number().int().min(0),
  endFrame: z.number().int().min(0),
  text: z.string(),
});
export type TranscriptSegment = z.infer<typeof TranscriptSegmentSchema>;

export const TranscriptSchema = z.object({
  status: z.enum(['idle', 'running', 'ready', 'error']).default('idle'),
  provider: z.string().optional(),
  language: z.string().default('id'),
  words: z.array(TranscriptWordSchema).default([]),
  segments: z.array(TranscriptSegmentSchema).default([]),
  error: z.string().optional(),
  updatedAt: z.string().optional(),
});
export type Transcript = z.infer<typeof TranscriptSchema>;

export const DEFAULT_TRANSCRIPT: Transcript = { status: 'idle', language: 'id', words: [], segments: [] };

/* ------------------------------- suggestions ----------------------------- */

export const SuggestionSchema = z.object({
  id: z.string(),
  title: z.string(),
  hook: z.string().default(''),
  reason: z.string().default(''),
  startFrame: z.number().int().min(0),
  endFrame: z.number().int().min(0),
  score: z.number().min(0).max(100),
  keywords: z.array(z.string()).default([]),
  status: z.enum(['pending', 'accepted', 'dismissed']).default('pending'),
  origin: z.enum(['gemini', 'heuristic', 'deepseek']).default('heuristic'),
  createdAt: z.string(),
});
export type Suggestion = z.infer<typeof SuggestionSchema>;

/* --------------------------------- misc ---------------------------------- */

export const ActivitySchema = z.object({
  id: z.string(),
  at: z.string(),
  actor: z.enum(['human', 'agent', 'system']),
  action: z.string(),
  detail: z.string().default(''),
});
export type Activity = z.infer<typeof ActivitySchema>;

export const ExportRecordSchema = z.object({
  id: z.string(),
  at: z.string(),
  mode: z.enum(['remotion', 'smart', 'lossless', 'precise']),
  width: z.number(),
  height: z.number(),
  burnCaptions: z.boolean(),
  normalized: z.boolean().default(false),
  durationFrames: z.number(),
  file: z.string(),
  sizeBytes: z.number().default(0),
  status: z.enum(['running', 'ready', 'error']).default('ready'),
});
export type ExportRecord = z.infer<typeof ExportRecordSchema>;

export const ProjectSettingsSchema = z.object({
  lossless: z.boolean().default(true),
  burnCaptions: z.boolean().default(true),
  normalizeLoudness: z.boolean().default(true),
  loudnessTarget: z.number().min(-24).max(-9).default(-14),
  targetHeight: z.number().default(1080),
});
export type ProjectSettings = z.infer<typeof ProjectSettingsSchema>;

export const DEFAULT_SETTINGS: ProjectSettings = {
  lossless: true,
  burnCaptions: true,
  normalizeLoudness: true,
  loudnessTarget: -14,
  targetHeight: 1080,
};

export const ProjectSchema = z.object({
  version: z.literal(PROJECT_VERSION),
  id: z.string(),
  name: z.string(),
  /** Brief dari editor: momen seperti apa yang dicari. */
  brief: z.string().default(''),
  createdAt: z.string(),
  updatedAt: z.string(),
  revision: z.number().int().min(1),
  fps: z.number().min(12).max(60).default(DEFAULT_FPS),
  width: z.number().min(16),
  height: z.number().min(16),
  aspectRatio: AspectRatioSchema.default('9:16'),
  durationInFrames: z.number().int().min(0).default(0),
  tracks: z.array(TrackSchema).default([]),
  transitions: z.array(TransitionSchema).default([]),
  source: SourceSchema.nullable().default(null),
  transcript: TranscriptSchema.default(() => ({ ...DEFAULT_TRANSCRIPT })),
  captionStyle: CaptionStyleSchema.default(() => ({ ...DEFAULT_CAPTION_STYLE })),
  suggestions: z.array(SuggestionSchema).default([]),
  activeSuggestionId: z.string().optional(),
  /** Short viral adalah project terpisah; parent menyimpan daftar short-nya. */
  shortIds: z.array(z.string()).default([]),
  parentProjectId: z.string().optional(),
  shortIndex: z.number().int().min(1).optional(),
  suggestionId: z.string().optional(),
  activity: z.array(ActivitySchema).default([]),
  exports: z.array(ExportRecordSchema).default([]),
  settings: ProjectSettingsSchema.default(() => ({ ...DEFAULT_SETTINGS })),
});
export type Project = z.infer<typeof ProjectSchema>;

/* ------------------------------- helpers -------------------------------- */

export const clipEnd = (clip: Pick<Clip, 'startFrame' | 'durationInFrames'>): number =>
  clip.startFrame + clip.durationInFrames;

export const videoTrack = (project: Project): Track | undefined =>
  project.tracks.find((track) => track.type === 'video');

export const captionTrack = (project: Project): Track | undefined =>
  project.tracks.find((track) => track.type === 'captions');

export const brollTrack = (project: Project): Track | undefined =>
  project.tracks.find((track) => track.type === 'broll');

export const videoClips = (project: Project): VideoClip[] =>
  (videoTrack(project)?.clips ?? []).filter((clip): clip is VideoClip => clip.type === 'video');

export const videoClipAt = (project: Project, frame: number): VideoClip | undefined =>
  videoClips(project).find((clip) => frame >= clip.startFrame && frame < clip.startFrame + clip.durationInFrames);

export const captionClips = (project: Project): TextClip[] =>
  (captionTrack(project)?.clips ?? []).filter((clip): clip is TextClip => clip.type === 'text');

export const audioTrack = (project: Project): Track | undefined =>
  project.tracks.find((track) => track.type === 'audio');

export const sfxClips = (project: Project): SfxClip[] =>
  (audioTrack(project)?.clips ?? []).filter((clip): clip is SfxClip => clip.type === 'sfx');

export function projectDuration(tracks: Track[]): number {
  let max = 0;
  for (const track of tracks) {
    for (const clip of track.clips) {
      if (clip.type === 'text' || clip.type === 'sfx') continue;
      max = Math.max(max, clipEnd(clip));
    }
  }
  return Math.round(max);
}

/** Frame sumber → frame timeline, memakai klip video yang menutupi frame tsb. */
export function sourceFrameToTimeline(project: Project, sourceId: string, sourceFrame: number): number | null {
  const clips = [...videoClips(project)].sort((a, b) => a.startFrame - b.startFrame);
  for (const clip of clips) {
    if (clip.sourceId !== sourceId) continue;
    if (sourceFrame >= clip.fromOffset && sourceFrame < clip.fromOffset + clip.durationInFrames) {
      const local = sourceFrame - clip.fromOffset;
      return clip.startFrame + Math.floor(local / (clip.effects.playbackRate || 1));
    }
  }
  return null;
}

/** Frame timeline → { clip, sourceFrame } untuk scrub/AI context. */
export function timelineFrameToSource(
  project: Project,
  frame: number,
): { clip: VideoClip; sourceFrame: number } | null {
  const clips = [...videoClips(project)].sort((a, b) => a.startFrame - b.startFrame);
  for (const clip of clips) {
    if (frame >= clip.startFrame && frame < clipEnd(clip)) {
      const local = (frame - clip.startFrame) * (clip.effects.playbackRate || 1);
      return { clip, sourceFrame: clip.fromOffset + Math.floor(local) };
    }
  }
  return null;
}

export function activeClipAt(project: Project, frame: number): VideoClip | null {
  return timelineFrameToSource(project, frame)?.clip ?? null;
}

export function formatTimecode(frame: number, fps = DEFAULT_FPS): string {
  const totalFrames = Math.max(0, Math.round(frame));
  const totalSeconds = Math.floor(totalFrames / fps);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const ff = totalFrames % fps;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(ff).padStart(2, '0')}`;
}

/* --------------------------- kinetic captions --------------------------- */

const normalizeText = (text: string): string => text.replace(/\s+/g, ' ').trim();

/**
 * Membentuk klip caption kinetik dari transcript (word-level, frame sumber)
 * dan memetakannya ke timeline melalui klip video. Dipakai saat transkripsi
 * selesai, setelah smart cut, dan saat user menekan "Resync".
 */
export function buildCaptionClips(project: Project, sourceId?: string): TextClip[] {
  const source = project.source;
  if (!source) return [];
  const targetSource = sourceId ?? source.id;
  const style = project.captionStyle;
  const words = project.transcript.words
    .filter((word) => sourceFrameToTimeline(project, targetSource, word.startFrame) !== null)
    .sort((a, b) => a.startFrame - b.startFrame);

  const groups: { words: TranscriptWord[]; start: number; end: number }[] = [];
  let current: { words: TranscriptWord[]; start: number; end: number } | null = null;

  for (const word of words) {
    const startFrame = sourceFrameToTimeline(project, targetSource, word.startFrame);
    const endFrame = sourceFrameToTimeline(project, targetSource, word.endFrame);
    if (startFrame === null) continue;
    const mappedEnd = Math.max(startFrame + 4, endFrame ?? startFrame + 8);
    if (!current) {
      current = { words: [word], start: startFrame, end: mappedEnd };
      continue;
    }
    const chars = current.words.map((item) => item.text).join(' ').length + 1 + word.text.length;
    const gap = startFrame - current.end;
    const span = mappedEnd - current.start;
    const last = current.words[current.words.length - 1];
    if (
      current.words.length >= style.maxWords ||
      chars > style.maxChars ||
      gap > 12 ||
      span > 100 ||
      /[.!?…]$/.test(last?.text ?? '')
    ) {
      groups.push(current);
      current = { words: [word], start: startFrame, end: mappedEnd };
    } else {
      current.words.push(word);
      current.end = Math.max(current.end, mappedEnd);
    }
  }
  if (current) groups.push(current);

  return groups.map((group) => {
    const mapped = group.words.map((word) => {
      const startFrame = sourceFrameToTimeline(project, targetSource, word.startFrame) ?? group.start;
      const endFrame = sourceFrameToTimeline(project, targetSource, word.endFrame) ?? startFrame + 8;
      return {
        text: word.text,
        startFrame,
        endFrame: Math.max(startFrame + 3, endFrame),
      };
    });
    const duration = Math.max(8, group.end - group.start);
    return {
      id: uid('cap'),
      type: 'text' as const,
      text: normalizeText(group.words.map((word) => word.text).join(' ')),
      startFrame: group.start,
      durationInFrames: duration,
      words: mapped,
      sourceStartFrame: group.words[0].startFrame,
      animation: style.animation,
      label: '',
    };
  });
}

export function regenerateCaptions(project: Project): Project {
  const clips = buildCaptionClips(project);
  const tracks = project.tracks.map((track) =>
    track.type === 'captions' ? { ...track, clips } : track,
  );
  return normalizeProject({ ...project, tracks });
}

export function normalizeProject(project: Project): Project {
  const duration = projectDuration(project.tracks);
  const video = project.tracks.find((track) => track.type === 'video');
  const captions = project.tracks.find((track) => track.type === 'captions');
  const broll = project.tracks.find((track) => track.type === 'broll');
  const audio = project.tracks.find((track) => track.type === 'audio');
  const tracks = [
    video ?? { id: 'track-video', name: 'Main Video Stream', type: 'video' as const, hidden: false, muted: false, locked: false, clips: [] },
    captions ?? { id: 'track-captions', name: 'Whisper Kinetic Subtitles', type: 'captions' as const, hidden: false, muted: false, locked: false, clips: [] },
    broll ?? { id: 'track-broll', name: 'B-Roll / Overlay', type: 'broll' as const, hidden: false, muted: false, locked: false, clips: [] },
    audio ?? { id: 'track-audio', name: 'SFX Library', type: 'audio' as const, hidden: false, muted: false, locked: false, clips: [] },
  ];
  const clipIds = new Set((video?.clips ?? []).filter((clip) => clip.type === 'video').map((clip) => clip.id));
  const transitions = (project.transitions ?? []).filter(
    (transition) => clipIds.has(transition.leftClipId) && clipIds.has(transition.rightClipId),
  );
  return { ...project, tracks, transitions, durationInFrames: duration };
}

export function makeDefaultProject(input: {
  id: string;
  name: string;
  aspectRatio?: AspectRatio;
  targetHeight?: number;
}): Project {
  const now = new Date().toISOString();
  const aspectRatio = input.aspectRatio ?? '9:16';
  const { width, height } = canvasDimensions(aspectRatio);
  return normalizeProject({
    version: PROJECT_VERSION,
    id: input.id,
    name: input.name,
    brief: '',
    createdAt: now,
    updatedAt: now,
    revision: 1,
    fps: DEFAULT_FPS,
    width,
    height,
    aspectRatio,
    durationInFrames: 0,
    tracks: [],
    transitions: [],
    source: null,
    transcript: { ...DEFAULT_TRANSCRIPT },
    captionStyle: { ...DEFAULT_CAPTION_STYLE },
    suggestions: [],
    shortIds: [],
    activity: [
      {
        id: uid('act'),
        at: now,
        actor: 'system',
        action: 'project.created',
        detail: 'VideoProjectState v2 dibuat (frame-based)',
      },
    ],
    exports: [],
    settings: { ...DEFAULT_SETTINGS },
  });
}

export function withActivity(project: Project, actor: Activity['actor'], action: string, detail = ''): Project {
  const entry: Activity = { id: uid('act'), at: new Date().toISOString(), actor, action, detail };
  return { ...project, activity: [entry, ...project.activity].slice(0, 240) };
}

export type ProjectSummary = {
  id: string;
  name: string;
  updatedAt: string;
  createdAt: string;
  revision: number;
  thumbnail?: string;
  aspectRatio: AspectRatio;
  durationInFrames: number;
  fps: number;
  clipCount: number;
  transcriptStatus: Transcript['status'];
  sourceTitle?: string;
  shortIds: string[];
  parentProjectId?: string;
  shortIndex?: number;
};

export function summarize(project: Project): ProjectSummary {
  return {
    id: project.id,
    name: project.name,
    updatedAt: project.updatedAt,
    createdAt: project.createdAt,
    revision: project.revision,
    thumbnail: project.source?.thumbnail,
    aspectRatio: project.aspectRatio,
    durationInFrames: project.durationInFrames,
    fps: project.fps,
    clipCount: videoClips(project).length,
    transcriptStatus: project.transcript.status,
    sourceTitle: project.source?.title,
    shortIds: project.shortIds,
    parentProjectId: project.parentProjectId,
    shortIndex: project.shortIndex,
  };
}
