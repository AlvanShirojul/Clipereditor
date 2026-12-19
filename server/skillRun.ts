import { z } from 'zod';
import { createJob, completeJob, failJob, jobLog, jobProgress, type Job } from './jobs';
import { loadSkill } from './skills';
import { mustGetProject, mutateProject } from './store';
import { effectiveKeys } from './settings';
import { geminiJSON } from './gemini';
import { chatJSON } from './llm';
import {
  captionClips,
  normalizeProject,
  sourceFrameToTimeline,
  timelineFrameToSource,
  uid,
  type BrollClip,
  type PopupClip,
  type Project,
  type SfxClip,
  type TextClip,
  type Transition,
  type VideoClip,
} from '../shared/project';
import { POPUP_ICONS, POPUP_THEMES } from '../shared/popups';
import { SFX_LIBRARY, sfxById } from '../shared/sfx';
import { TRANSITION_LIBRARY, transitionById } from '../shared/transitions';
import { SkillPlanSchema, fallbackSkillPlan, type SkillPlan, type SkillScene } from '../shared/skillPlan';

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function timelineContext(project: Project): string {
  const captions = captionClips(project)
    .slice(0, 100)
    .map((clip) => `${clip.startFrame}–${clip.startFrame + clip.durationInFrames}: ${clip.text}`);
  if (captions.length) return captions.join('\n');

  if (!project.source) return project.name;
  const lines: string[] = [];
  let current: { start: number; end: number; words: string[] } | null = null;
  for (const word of project.transcript.words) {
    const frame = sourceFrameToTimeline(project, project.source.id, word.startFrame);
    if (frame === null) continue;
    if (!current) current = { start: frame, end: frame, words: [word.text] };
    else {
      current.words.push(word.text);
      current.end = frame;
    }
    if (current.words.length >= 18) {
      lines.push(`${current.start}–${current.end}: ${current.words.join(' ')}`);
      current = null;
    }
  }
  if (current) lines.push(`${current.start}–${current.end}: ${current.words.join(' ')}`);
  return lines.join('\n') || project.name;
}

function normalizePlan(plan: SkillPlan, duration: number): SkillPlan {
  const scenes = plan.scenes
    .map((scene) => ({
      ...scene,
      startFrame: clamp(Math.round(scene.startFrame), 0, Math.max(0, duration - 1)),
      endFrame: clamp(Math.round(scene.endFrame), 1, duration),
    }))
    .filter((scene) => scene.endFrame - scene.startFrame >= 2)
    .sort((a, b) => a.startFrame - b.startFrame)
    .slice(0, 8);
  if (scenes.length < 2) throw new Error('Plan AI tidak punya cukup scene');
  return { ...plan, scenes };
}

async function makePlan(
  project: Project,
  skillBody: string,
  prompt: string,
  log: (line: string) => void,
): Promise<SkillPlan> {
  const duration = project.durationInFrames;
  const captions = captionClips(project).map((clip) => ({
    startFrame: clip.startFrame,
    endFrame: clip.startFrame + clip.durationInFrames,
    text: clip.text,
  }));
  const fallback = fallbackSkillPlan({ title: project.name, durationInFrames: duration, captions });
  const keys = effectiveKeys();
  if (!keys.geminiKey && !keys.llmApiKey) {
    log('Tidak ada API key AI — memakai plan skill deterministik');
    return fallback;
  }

  const system = `Kamu editor video pendek. Kamu mengubah transcript menjadi SATU timeline Remotion yang bisa diedit, bukan MP4.
Ikuti skill ini:
${skillBody.slice(0, 6000)}

Balas HANYA JSON dengan bentuk:
{"title":"...","scenes":[{"startFrame":0,"endFrame":150,"caption":"...","visual":"source","title":"...","subtitle":"...","icon":"sparkles","theme":"lime","popup":{"kind":"text","text":"...","icon":"sparkles","x":0.5,"y":0.24,"background":"#C8FF3D","color":"#0B0D10","animation":"pop"},"sfxId":"whoosh","transitionId":"dip-black"}]}

Aturan:
- 3 sampai 6 scene, urut, saling tidak overlap.
- startFrame/endFrame berada dalam 0..${duration} (frame timeline).
- Setiap scene wajib punya caption pendek (maks 12 kata).
- visual "source" memakai footage; "card" menampilkan B-roll card penuh.
- icon dari: ${POPUP_ICONS.join(', ')}.
- theme dari: ${POPUP_THEMES.join(', ')}.
- sfxId dari: ${SFX_LIBRARY.map((item) => item.id).join(', ')}.
- transitionId dari: ${TRANSITION_LIBRARY.map((item) => item.id).join(', ')}.
- Popup/transisi/SFX opsional, jangan berlebihan.
- Jangan mengarang fakta di luar transkrip.`;

  const userPrompt = `Durasi timeline: ${duration} frame @ ${project.fps}fps.
Transkrip/timeline:
${timelineContext(project)}

Arahan user: ${prompt || 'Buat satu video pendek yang lengkap dan enak ditonton.'}`;

  try {
    const callGemini = async (): Promise<unknown> => {
      try {
        return await geminiJSON<unknown>({ system, prompt: userPrompt, temperature: 0.5, maxTokens: 2200 });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!/503|UNAVAILABLE|high demand/i.test(message)) throw error;
        log('Gemini sibuk — mencoba sekali lagi');
        await new Promise((resolve) => setTimeout(resolve, 1500));
        return geminiJSON<unknown>({ system, prompt: userPrompt, temperature: 0.5, maxTokens: 2200 });
      }
    };
    const raw = keys.geminiKey
      ? await callGemini()
      : await chatJSON<unknown>(
          [
            { role: 'system', content: system },
            { role: 'user', content: userPrompt },
          ],
          { temperature: 0.5, maxTokens: 2200 },
        );
    const parsed = (() => {
      const root = (raw as { plan?: unknown })?.plan ?? raw;
      const candidate = root as {
        title?: unknown;
        scenes?: Array<Record<string, unknown>>;
      };
      const scenes = Array.isArray(candidate.scenes)
        ? candidate.scenes.map((scene) => ({
            ...scene,
            startFrame: Number(
              scene.startFrame ??
                scene.start ??
                (typeof scene.startSec === 'number' ? Math.round(scene.startSec * project.fps) : 0),
            ),
            endFrame: Number(
              scene.endFrame ??
                scene.end ??
                (typeof scene.endSec === 'number' ? Math.round(scene.endSec * project.fps) : 0),
            ),
            caption: scene.caption ?? scene.text ?? '',
            visual: scene.visual ?? 'source',
            title: scene.title ?? scene.cardTitle ?? '',
            subtitle: scene.subtitle ?? '',
            icon: scene.icon ?? 'sparkles',
            theme: scene.theme ?? 'lime',
          }))
        : [];
      return SkillPlanSchema.safeParse({
        title: typeof candidate.title === 'string' ? candidate.title : project.name,
        scenes,
      });
    })();
    if (!parsed.success) {
      log('Plan AI tidak valid — memakai plan deterministik');
      return fallback;
    }
    const normalized = normalizePlan(parsed.data, duration);
    const usefulCaptions = normalized.scenes.filter((scene) => {
      const caption = scene.caption.trim().toLowerCase();
      return caption.length > 3 && caption !== project.name.trim().toLowerCase();
    }).length;
    if (usefulCaptions < 2) {
      log('AI tidak menghasilkan caption dari transkrip — memakai plan deterministik');
      return fallback;
    }
    log(`AI membuat ${normalized.scenes.length} scene skill`);
    return normalized;
  } catch (error) {
    log(`AI skill gagal, memakai fallback: ${error instanceof Error ? error.message : String(error)}`);
    return fallback;
  }
}

function captionForScene(
  project: Project,
  start: number,
  end: number,
  index: number,
  total: number,
  fallback: string,
): string {
  const mapped = project.transcript.words
    .map((word) => ({
      text: word.text,
      frame: sourceFrameToTimeline(project, project.source?.id ?? '', word.startFrame),
    }))
    .filter((word): word is { text: string; frame: number } => word.frame !== null)
    .filter((word) => word.frame >= start && word.frame < end)
    .map((word) => word.text)
    .join(' ')
    .trim();
  if (mapped) return mapped.slice(0, 180);

  const captions = captionClips(project)
    .filter((clip) => clip.startFrame < end && clip.startFrame + clip.durationInFrames > start)
    .map((clip) => clip.text.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  if (captions.length === 0) return fallback.slice(0, 180);
  if (captions.length === 1 && total > 1) {
    const words = captions[0].split(/\s+/).filter(Boolean);
    const chunkSize = Math.max(1, Math.ceil(words.length / total));
    return words.slice(index * chunkSize, (index + 1) * chunkSize).join(' ') || captions[0];
  }
  return captions.join(' ').slice(0, 180);
}

function applyPlan(project: Project, plan: SkillPlan): Project {
  if (!project.source) throw new Error('Project belum punya sumber video');
  const source = project.source;
  const ordered = [...plan.scenes].sort((a, b) => a.startFrame - b.startFrame);
  const video: VideoClip[] = [];
  const captions: TextClip[] = [];
  const overlays: Array<BrollClip | PopupClip> = [];
  const audio: SfxClip[] = [];
  const transitions: Transition[] = [];
  let cursor = 0;

  ordered.forEach((scene, index) => {
    const start = clamp(Math.round(scene.startFrame), 0, Math.max(0, project.durationInFrames - 1));
    const end = clamp(Math.round(scene.endFrame), start + 1, project.durationInFrames);
    const duration = Math.max(1, end - start);
    const mappedStart = timelineFrameToSource(project, start) ?? timelineFrameToSource(project, 0);
    const fromOffset = mappedStart?.sourceFrame ?? 0;
    const clipId = uid('clip');

    const clip: VideoClip = {
      id: clipId,
      type: 'video',
      sourceId: source.id,
      src: `/api/projects/${project.id}/stream`,
      startFrame: cursor,
      durationInFrames: duration,
      fromOffset,
      label: (scene.title || scene.caption || `Scene ${index + 1}`).slice(0, 40),
      volume: 1,
      muted: false,
      style: { scale: 1, focusPoint: { x: 0.5, y: 0.5 }, fit: 'cover', rotate: 0 },
      effects: { blur: 0, playbackRate: 1, brightness: 1, saturation: 1 },
    };
    video.push(clip);

    const captionText = captionForScene(
      project,
      start,
      end,
      index,
      ordered.length,
      scene.caption || scene.title || project.name,
    );
    const captionWords = captionText.split(/\s+/).filter(Boolean);
    const words: TextClip['words'] = captionWords.map((word, wordIndex) => ({
      text: word,
      startFrame: cursor + Math.floor((duration * wordIndex) / Math.max(1, captionWords.length)),
      endFrame:
        cursor +
        Math.max(
          Math.floor((duration * (wordIndex + 1)) / Math.max(1, captionWords.length)),
          Math.floor((duration * wordIndex) / Math.max(1, captionWords.length)) + 2,
        ),
    }));
    captions.push({
      id: uid('text'),
      type: 'text',
      text: captionText.slice(0, 180),
      startFrame: cursor,
      durationInFrames: duration,
      words,
      animation: 'pop',
      label: `Caption — ${scene.title || index + 1}`.slice(0, 50),
    });

    if (scene.visual === 'card') {
      overlays.push({
        id: uid('broll'),
        type: 'broll',
        src: '',
        media: 'image',
        kind: 'card',
        title: (scene.title || scene.caption || plan.title).slice(0, 40),
        subtitle: scene.subtitle.slice(0, 90),
        icon: scene.icon,
        theme: scene.theme,
        startFrame: cursor,
        durationInFrames: duration,
        label: `Skill card — ${scene.title || index + 1}`.slice(0, 50),
        fit: 'cover',
        focusPoint: { x: 0.5, y: 0.5 },
        opacity: 1,
        radius: 0,
        ownerId: clipId,
      });
    }

    if (scene.popup) {
      overlays.push({
        id: uid('popup'),
        type: 'popup',
        kind: scene.popup.kind,
        text: scene.popup.text.slice(0, 60),
        icon: scene.popup.icon,
        startFrame: cursor + Math.min(24, Math.floor(duration * 0.2)),
        durationInFrames: Math.max(12, Math.min(60, Math.floor(duration * 0.45))),
        x: scene.popup.x,
        y: scene.popup.y,
        size: 1,
        color: scene.popup.color,
        background: scene.popup.background,
        animation: scene.popup.animation,
        rotation: -2,
        ownerId: clipId,
      });
    }

    if (scene.sfxId) {
      const item = sfxById(scene.sfxId);
      if (item) {
        audio.push({
          id: uid('sfx'),
          type: 'sfx',
          sfxId: item.id,
          src: item.file,
          name: item.label,
          startFrame: cursor,
          durationInFrames: Math.max(1, Math.round(item.durationSec * project.fps)),
          volume: item.defaultVolume,
          ownerId: clipId,
        });
      }
    }

    if (index > 0 && scene.transitionId) {
      const item = transitionById(scene.transitionId);
      const previous = video[index - 1];
      if (item && item.kind !== 'cut' && previous) {
        transitions.push({
          id: uid('tr'),
          libraryId: item.id,
          leftClipId: previous.id,
          rightClipId: clip.id,
          durationInFrames: Math.max(1, Math.min(item.durationFrames, previous.durationInFrames, duration)),
        });
      }
    }

    cursor += duration;
  });

  const tracks = project.tracks.map((track) => {
    if (track.type === 'video') return { ...track, clips: video };
    if (track.type === 'captions') return { ...track, clips: captions };
    if (track.type === 'broll') return { ...track, clips: overlays };
    if (track.type === 'audio') return { ...track, clips: audio };
    return track;
  });

  return normalizeProject({
    ...project,
    tracks,
    transitions,
    activeSuggestionId: undefined,
  });
}

export function startSkillRun(projectId: string, skillId: string, prompt: string): Job {
  const job = createJob(projectId, 'skill', 'Menyiapkan skill edit');
  void (async () => {
    try {
      const project = await mustGetProject(projectId);
      if (!project.source) throw new Error('Project belum punya sumber video');
      if (project.durationInFrames < 2) throw new Error('Timeline kosong');
      const skill = await loadSkill(skillId);
      if (!skill) throw new Error('Skill tidak ditemukan');
      jobLog(job.id, `Skill: ${skill.meta.name}`);
      jobProgress(job.id, 0.12, 'AI membaca skill & transkrip');
      const plan = await makePlan(project, skill.body, prompt, (line) => jobLog(job.id, line));
      jobProgress(job.id, 0.7, 'Menyusun timeline editabel');
      const updated = await mutateProject(
        projectId,
        () => applyPlan(project, plan),
        {
          actor: 'agent',
          baseRevision: project.revision,
          action: 'skill.applied',
          detail: `${skillId} · ${plan.scenes.length} scene`,
        },
      );
      jobLog(job.id, `${plan.scenes.length} scene · ${updated.durationInFrames} frame`);
      completeJob(
        job.id,
        {
          skillId,
          title: plan.title,
          scenes: plan.scenes.length,
          durationInFrames: updated.durationInFrames,
          revision: updated.revision,
        },
        'Skill edit selesai — timeline bisa diedit manual',
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      jobLog(job.id, `Gagal: ${message}`);
      failJob(job.id, message);
    }
  })();
  return job;
}
