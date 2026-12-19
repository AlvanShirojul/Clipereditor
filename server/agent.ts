import { z } from 'zod';
import { chatJSON } from './llm';
import { mutateProject, mustGetProject } from './store';
import { HttpError } from './errors';
import {
  CaptionStyleSchema,
  clipEnd,
  normalizeProject,
  regenerateCaptions,
  uid,
  type BrollClip,
  type PopupClip,
  type Project,
  type SfxClip,
  type VideoClip,
} from '../shared/project';
import { POPUP_ICONS, POPUP_THEMES } from '../shared/popups';
import { loadSkill } from './skills';
import { SFX_LIBRARY, sfxById } from '../shared/sfx';

const OpSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('trim'), clipId: z.string(), fromOffset: z.number().optional(), durationInFrames: z.number().optional() }),
  z.object({ op: z.literal('move'), clipId: z.string(), startFrame: z.number() }),
  z.object({ op: z.literal('delete_clip'), clipId: z.string() }),
  z.object({ op: z.literal('split'), clipId: z.string(), frame: z.number() }),
  z.object({ op: z.literal('apply_suggestion'), suggestionId: z.string() }),
  z.object({ op: z.literal('set_caption'), clipId: z.string(), text: z.string() }),
  z.object({ op: z.literal('style'), patch: z.record(z.string(), z.unknown()) }),
  z.object({ op: z.literal('reframe'), scale: z.number().optional(), focusPoint: z.object({ x: z.number(), y: z.number() }).optional() }),
  z.object({ op: z.literal('add_sfx'), sfxId: z.string(), startFrame: z.number().optional(), volume: z.number().min(0).max(2).optional() }),
  z.object({
    op: z.literal('add_broll'),
    mode: z.enum(['card', 'media']).default('card'),
    title: z.string().optional(),
    subtitle: z.string().optional(),
    icon: z.enum(POPUP_ICONS).optional(),
    theme: z.enum(POPUP_THEMES).optional(),
    src: z.string().optional(),
    media: z.enum(['image', 'video']).optional(),
    startFrame: z.number().int().min(0),
    durationInFrames: z.number().int().min(1).optional(),
  }),
  z.object({
    op: z.literal('add_popup'),
    kind: z.enum(['text', 'icon']).default('text'),
    text: z.string().optional(),
    icon: z.enum(POPUP_ICONS).optional(),
    startFrame: z.number().int().min(0),
    durationInFrames: z.number().int().min(1).optional(),
    x: z.number().min(0).max(1).optional(),
    y: z.number().min(0).max(1).optional(),
    size: z.number().min(0.5).max(3).optional(),
    color: z.string().optional(),
    background: z.string().optional(),
    animation: z.enum(['pop', 'slide-up', 'fade', 'none']).optional(),
    rotation: z.number().min(-30).max(30).optional(),
  }),
  z.object({ op: z.literal('set_name'), name: z.string() }),
]);

const ReplySchema = z.object({ reply: z.string().default(''), ops: z.array(OpSchema).default([]) });

export function videoClipsOf(project: Project): VideoClip[] {
  const track = project.tracks.find((item) => item.type === 'video');
  return (track?.clips ?? []).filter((clip): clip is VideoClip => clip.type === 'video');
}

function setVideoClips(project: Project, clips: VideoClip[]): Project {
  return {
    ...project,
    tracks: project.tracks.map((track) => (track.type === 'video' ? { ...track, clips } : track)),
  };
}

function addOverlayClip(project: Project, clip: BrollClip | PopupClip): Project {
  const broll = project.tracks.find((track) => track.type === 'broll');
  if (!broll) {
    return {
      ...project,
      tracks: [
        ...project.tracks,
        {
          id: 'track-broll',
          name: 'B-Roll / Overlay',
          type: 'broll' as const,
          hidden: false,
          muted: false,
          locked: false,
          clips: [clip],
        },
      ],
    };
  }
  return {
    ...project,
    tracks: project.tracks.map((track) =>
      track.type === 'broll' ? { ...track, clips: [...track.clips, clip] } : track,
    ),
  };
}

function describeProject(project: Project): string {
  const fps = project.fps;
  const clips = videoClipsOf(project);
  const clipLines = clips.map((clip, index) => {
    const duration = (clip.durationInFrames / fps).toFixed(2);
    return `${index + 1}. clipId=${clip.id} · startFrame=${clip.startFrame} · fromOffset=${clip.fromOffset} · duration=${clip.durationInFrames}f (${duration}s) · "${clip.label || 'tanpa label'}"`;
  });
  const captions = (project.tracks.find((track) => track.type === 'captions')?.clips ?? []).slice(0, 80);
  const captionLines = captions
    .filter((clip) => clip.type === 'text')
    .map((clip) => `captionId=${clip.id} · ${clip.startFrame}f–${clipEnd(clip)}f · ${clip.text}`);
  const suggestions = project.suggestions
    .filter((suggestion) => suggestion.status === 'pending')
    .map(
      (suggestion) =>
        `suggestionId=${suggestion.id} · ${suggestion.startFrame}f–${suggestion.endFrame}f · skor ${suggestion.score} · ${suggestion.title}`,
    );
  const audioClips = (project.tracks.find((track) => track.type === 'audio')?.clips ?? [])
    .filter((clip) => clip.type === 'sfx')
    .map((clip) => `sfxId=${clip.sfxId} · ${clip.startFrame}f–${clipEnd(clip)}f · "${clip.name}"`);
  const overlays = (project.tracks.find((track) => track.type === 'broll')?.clips ?? [])
    .map((clip) => {
      if (clip.type === 'broll') {
        return `broll ${clip.kind === 'card' ? 'CARD' : 'MEDIA'} · ${clip.startFrame}f–${clipEnd(clip)}f · "${clip.title || clip.label}"`;
      }
      if (clip.type === 'popup') {
        return `popup ${clip.kind.toUpperCase()} · ${clip.startFrame}f–${clipEnd(clip)}f · "${clip.text || clip.icon}"`;
      }
      return '';
    })
    .filter(Boolean);
  const sfxLibrary = SFX_LIBRARY.map(
    (item) => `${item.id} (${item.label}, ${item.durationSec.toFixed(2)}s, ${item.category})`,
  ).join(', ');
  return [
    `Project "${project.name}" · fps ${fps} · sumber ${project.source?.durationInFrames ?? 0} frame (${(
      (project.source?.durationInFrames ?? 0) / fps
    ).toFixed(1)}s) · kanvas ${project.width}x${project.height} · rasio ${project.aspectRatio}`,
    `Timeline (${clips.length} klip video, total ${project.durationInFrames} frame):\n${clipLines.join('\n')}`,
    suggestions.length ? `Kandidat viral:\n${suggestions.join('\n')}` : 'Belum ada kandidat viral.',
    `Gaya caption: ${JSON.stringify(project.captionStyle)}`,
    captionLines.length ? `Caption (${captionLines.length}):\n${captionLines.join('\n')}` : 'Caption belum dibuat.',
    audioClips.length ? `SFX terpasang:\n${audioClips.join('\n')}` : 'Belum ada SFX terpasang.',
    overlays.length ? `B-roll/popup terpasang:\n${overlays.join('\n')}` : 'Belum ada B-roll/popup.',
    `SFX library (gunakan sfxId persis): ${sfxLibrary}`,
  ].join('\n\n');
}

export async function runAgent(projectId: string, instruction: string): Promise<{
  reply: string;
  applied: string[];
  project: Project;
}> {
  const project = await mustGetProject(projectId);
  if (!project.source) throw new HttpError(400, 'Project belum punya sumber video', 'no_source');

  const wantsLaunchFilm = /launch|film|transkrip|transcript|keynote|peluncuran/i.test(instruction);
  const skill = wantsLaunchFilm ? await loadSkill('transcript-to-launch-film') : null;
  const skillBlock = skill
    ? `\n\nSKILL WAJIB DIIKUTI: ${skill.meta.name}\n${skill.body}\n`
    : '';

  const parsed = await chatJSON<unknown>(
    [
      {
        role: 'system',
        content: `Kamu "Rangkai Copilot", State Executor untuk editor video pendek. Semua waktu memakai FRAME pada fps project. Kamu mengubah state lewat operasi JSON tervalidasi.
Balas HANYA JSON: {"reply":"penjelasan singkat bahasa Indonesia","ops":[...]}.
Operasi:
- {"op":"trim","clipId":"...","fromOffset":1350,"durationInFrames":300}
- {"op":"move","clipId":"...","startFrame":120}
- {"op":"delete_clip","clipId":"..."}
- {"op":"split","clipId":"...","frame":450}
- {"op":"apply_suggestion","suggestionId":"..."}
- {"op":"set_caption","clipId":"...","text":"teks baru"}
- {"op":"style","patch":{"fontSize":58,"activeColor":"#C8FF3D","animation":"pop"}}
- {"op":"reframe","scale":1.15,"focusPoint":{"x":0.5,"y":0.4}}
- {"op":"add_sfx","sfxId":"whoosh","startFrame":120,"volume":0.8}
- {"op":"add_broll","mode":"card","title":"3 MISTAKE","subtitle":"yang bikin video sepi","icon":"alert","theme":"red","startFrame":90,"durationInFrames":90}
- {"op":"add_broll","mode":"media","src":"https://...","media":"video","startFrame":120,"durationInFrames":90}
- {"op":"add_popup","kind":"text","text":"JANGAN SKIP","startFrame":60,"durationInFrames":60,"x":0.5,"y":0.25}
- {"op":"add_popup","kind":"icon","icon":"flame","text":"HOT","startFrame":120,"durationInFrames":45}
- {"op":"set_name","name":"..."}
Icon popup/B-roll: ${POPUP_ICONS.join(', ')}. Tema B-roll card: ${POPUP_THEMES.join(', ')}.
Gunakan ID persis dari konteks. Jangan mengarang ID. Untuk SFX, pilih hanya dari SFX library di konteks (jangan mengarang file/URL). Volume mix default: audio video 100%, SFX 40%. Jika permintaan tidak bisa dilakukan, balas ops kosong dan jelaskan. Maksimal 8 operasi.
${skillBlock}`,
      },
      { role: 'user', content: `Konteks project:\n\n${describeProject(project)}\n\nPerintah editor: ${instruction}` },
    ],
    { temperature: 0.2 },
  );

  const result = ReplySchema.safeParse(parsed);
  if (!result.success) throw new HttpError(502, 'Copilot mengembalikan operasi tidak valid', 'agent_bad_ops');
  const { reply, ops } = result.data;
  if (ops.length === 0) return { reply: reply || 'Tidak ada perubahan yang diterapkan.', applied: [], project };

  const applied: string[] = [];
  const updated = await mutateProject(
    projectId,
    (current) => {
      let next = structuredClone(current);
      let touchedVideo = false;
      const fps = next.fps;
      const sourceFrames = next.source?.durationInFrames ?? next.durationInFrames;

      for (const op of ops) {
        const clips = videoClipsOf(next);
        const ownerAt = (frame: number) =>
          clips.find((clip) => frame >= clip.startFrame && frame < clip.startFrame + clip.durationInFrames)?.id;
        if (op.op === 'trim') {
          const clip = clips.find((item) => item.id === op.clipId);
          if (!clip) continue;
          const fromOffset = Math.max(0, Math.round(op.fromOffset ?? clip.fromOffset));
          const maxDuration = Math.max(1, sourceFrames - fromOffset);
          const durationInFrames = Math.max(1, Math.min(Math.round(op.durationInFrames ?? clip.durationInFrames), maxDuration));
          next = setVideoClips(next, clips.map((item) => (item.id === clip.id ? { ...item, fromOffset, durationInFrames } : item)));
          touchedVideo = true;
          applied.push(`trim ${clip.label || clip.id} → ${durationInFrames}f`);
        } else if (op.op === 'move') {
          const clip = clips.find((item) => item.id === op.clipId);
          if (!clip) continue;
          next = setVideoClips(next, clips.map((item) => (item.id === clip.id ? { ...item, startFrame: Math.max(0, Math.round(op.startFrame)) } : item)));
          applied.push(`pindah ${clip.label || clip.id} → ${Math.round(op.startFrame)}f`);
        } else if (op.op === 'delete_clip') {
          if (clips.length <= 1) continue;
          next = setVideoClips(next, clips.filter((item) => item.id !== op.clipId));
          touchedVideo = true;
          applied.push(`hapus klip ${op.clipId}`);
        } else if (op.op === 'split') {
          const clip = clips.find((item) => item.id === op.clipId);
          if (!clip) continue;
          const local = Math.round(op.frame) - clip.startFrame;
          if (local <= 1 || local >= clip.durationInFrames - 1) continue;
          const first: VideoClip = { ...clip, durationInFrames: local };
          const second: VideoClip = {
            ...clip,
            id: uid('clip'),
            startFrame: clip.startFrame + local,
            fromOffset: clip.fromOffset + local,
            durationInFrames: clip.durationInFrames - local,
            label: `${clip.label || 'Clip'} (2)`,
          };
          next = setVideoClips(next, clips.flatMap((item) => (item.id === clip.id ? [first, second] : [item])));
          touchedVideo = true;
          applied.push(`split ${clip.label || clip.id} @ ${op.frame}f`);
        } else if (op.op === 'apply_suggestion') {
          const suggestion = next.suggestions.find((item) => item.id === op.suggestionId);
          if (!suggestion || !next.source) continue;
          const clip: VideoClip = {
            id: uid('clip'),
            type: 'video',
            sourceId: next.source.id,
            src: `/api/projects/${next.id}/stream`,
            startFrame: 0,
            durationInFrames: suggestion.endFrame - suggestion.startFrame,
            fromOffset: suggestion.startFrame,
            label: suggestion.title.slice(0, 40),
            volume: 1,
            muted: false,
            style: { scale: 1, focusPoint: { x: 0.5, y: 0.5 }, fit: 'cover', rotate: 0 },
            effects: { blur: 0, playbackRate: 1, brightness: 1, saturation: 1 },
          };
          next = setVideoClips(next, [clip]);
          next = {
            ...next,
            activeSuggestionId: suggestion.id,
            suggestions: next.suggestions.map((item) => (item.id === suggestion.id ? { ...item, status: 'accepted' } : item)),
          };
          touchedVideo = true;
          applied.push(`pakai kandidat "${suggestion.title}"`);
        } else if (op.op === 'set_caption') {
          const tracks = next.tracks.map((track) => {
            if (track.type !== 'captions') return track;
            return {
              ...track,
              clips: track.clips.map((clip) =>
                clip.id === op.clipId && clip.type === 'text'
                  ? { ...clip, text: op.text.slice(0, 300), words: [] }
                  : clip,
              ),
            };
          });
          next = { ...next, tracks };
          applied.push('ubah teks caption');
        } else if (op.op === 'style') {
          const merged = CaptionStyleSchema.safeParse({ ...next.captionStyle, ...op.patch });
          if (!merged.success) continue;
          next = { ...next, captionStyle: merged.data };
          applied.push('perbarui gaya caption');
        } else if (op.op === 'reframe') {
          next = {
            ...next,
            tracks: next.tracks.map((track) => {
              if (track.type !== 'video') return track;
              return {
                ...track,
                clips: track.clips.map((clip) => {
                  if (clip.type !== 'video') return clip;
                  return {
                    ...clip,
                    style: {
                      ...clip.style,
                      ...(op.scale !== undefined ? { scale: Math.min(3, Math.max(0.5, op.scale)) } : {}),
                      ...(op.focusPoint
                        ? {
                            focusPoint: {
                              x: Math.min(1, Math.max(0, op.focusPoint.x)),
                              y: Math.min(1, Math.max(0, op.focusPoint.y)),
                            },
                          }
                        : {}),
                    },
                  };
                }),
              };
            }),
          };
          applied.push('smart reframe');
        } else if (op.op === 'add_sfx') {
          const item = sfxById(op.sfxId);
          if (!item) continue;
          const startFrame = Math.max(0, Math.round(op.startFrame ?? 0));
          const durationInFrames = Math.max(1, Math.round(item.durationSec * fps));
          const clip: SfxClip = {
            id: uid('sfx'),
            type: 'sfx',
            sfxId: item.id,
            src: item.file,
            name: item.label,
            startFrame,
            durationInFrames,
            volume: op.volume ?? item.defaultVolume,
            ownerId: ownerAt(startFrame),
          };
          const audio = next.tracks.find((track) => track.type === 'audio');
          next = {
            ...next,
            tracks: audio
              ? next.tracks.map((track) =>
                  track.type === 'audio' ? { ...track, clips: [...track.clips, clip] } : track,
                )
              : [
                  ...next.tracks,
                  {
                    id: 'track-audio',
                    name: 'SFX Library',
                    type: 'audio' as const,
                    hidden: false,
                    muted: false,
                    locked: false,
                    clips: [clip],
                  },
                ],
          };
          applied.push(`SFX "${item.label}" @ ${startFrame}f`);
        } else if (op.op === 'add_broll') {
          const startFrame = Math.max(0, Math.round(op.startFrame));
          const durationInFrames = Math.max(1, Math.round(op.durationInFrames ?? fps * 3));
          const label = (op.title || op.subtitle || 'B-roll').slice(0, 50);
          if (op.mode === 'media') {
            const src = (op.src ?? '').trim();
            if (!src) continue;
            const media =
              op.media ??
              (/\.(mp4|webm|mov|m4v)(\?|$)/i.test(src) ? 'video' : 'image');
            const clip: BrollClip = {
              id: uid('broll'),
              type: 'broll',
              src,
              media,
              kind: 'media',
              title: op.title ?? '',
              subtitle: op.subtitle ?? '',
              icon: op.icon ?? 'sparkles',
              theme: op.theme ?? 'lime',
              startFrame,
              durationInFrames,
              label,
              fit: 'cover',
              focusPoint: { x: 0.5, y: 0.5 },
              opacity: 1,
              radius: 0,
              ownerId: ownerAt(startFrame),
            };
            next = addOverlayClip(next, clip);
            applied.push(`B-roll media "${label}" @ ${startFrame}f`);
          } else {
            const clip: BrollClip = {
              id: uid('broll'),
              type: 'broll',
              src: '',
              media: 'image',
              kind: 'card',
              title: (op.title ?? 'B-ROLL').slice(0, 40),
              subtitle: (op.subtitle ?? '').slice(0, 90),
              icon: op.icon ?? 'sparkles',
              theme: op.theme ?? 'lime',
              startFrame,
              durationInFrames,
              label,
              fit: 'cover',
              focusPoint: { x: 0.5, y: 0.5 },
              opacity: 1,
              radius: 0,
              ownerId: ownerAt(startFrame),
            };
            next = addOverlayClip(next, clip);
            applied.push(`B-roll card "${clip.title}" @ ${startFrame}f`);
          }
        } else if (op.op === 'add_popup') {
          const startFrame = Math.max(0, Math.round(op.startFrame));
          const durationInFrames = Math.max(1, Math.round(op.durationInFrames ?? fps * 2));
          const clip: PopupClip = {
            id: uid('popup'),
            type: 'popup',
            kind: op.kind,
            text: (op.text ?? '').slice(0, 60),
            icon: op.icon ?? 'sparkles',
            startFrame,
            durationInFrames,
            x: op.x ?? 0.5,
            y: op.y ?? 0.3,
            size: op.size ?? 1,
            color: op.color ?? '#0B0D10',
            background: op.background ?? '#C8FF3D',
            animation: op.animation ?? 'pop',
            rotation: op.rotation ?? -2,
            ownerId: ownerAt(startFrame),
          };
          next = addOverlayClip(next, clip);
          applied.push(`popup "${clip.text || clip.icon}" @ ${startFrame}f`);
        } else if (op.op === 'set_name') {
          next = { ...next, name: op.name.slice(0, 80) };
          applied.push(`ganti nama "${next.name}"`);
        }
      }

      next = normalizeProject(next);
      if (touchedVideo) next = regenerateCaptions(next);
      return next;
    },
    { actor: 'agent', action: 'agent.edit', detail: applied.join(' · ').slice(0, 220) || 'Copilot tanpa perubahan' },
  );

  return { reply: reply || 'Perubahan diterapkan.', applied, project: updated };
}
