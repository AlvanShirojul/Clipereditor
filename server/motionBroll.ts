import fs from 'node:fs/promises';
import path from 'node:path';
import { renderMedia, selectComposition } from '@remotion/renderer';
import { projectDir } from './store';
import { mustGetProject, mutateProject } from './store';
import { createJob, completeJob, failJob, jobLog, jobProgress, type Job } from './jobs';
import { effectiveKeys } from './settings';
import { geminiJSON } from './gemini';
import { chatJSON } from './llm';
import { loadSkill } from './skills';
import { ensureChrome, getRenderBundle } from './remotionRender';
import { buildFallbackMotionSpec, MotionBrollSpecSchema, type MotionBrollSpec } from '../shared/motion';
import { POPUP_ICONS, POPUP_THEMES } from '../shared/popups';
import type { BrollClip, Project } from '../shared/project';

export type MotionBrollOptions = {
  startFrame: number;
  durationInFrames: number;
  text?: string;
  title?: string;
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const stamp = (): string => {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
};

function transcriptText(project: Project, startFrame: number, endFrame: number): string {
  const captions = (project.tracks.find((track) => track.type === 'captions')?.clips ?? [])
    .filter((clip) => clip.type === 'text')
    .filter((clip) => clip.startFrame < endFrame && clip.startFrame + clip.durationInFrames > startFrame)
    .sort((a, b) => a.startFrame - b.startFrame);
  const fromCaptions = captions.map((clip) => clip.text).join(' ').replace(/\s+/g, ' ').trim();
  if (fromCaptions) return fromCaptions.slice(0, 1400);

  const words = project.transcript.words
    .filter((word) => word.endFrame > startFrame && word.startFrame < endFrame)
    .map((word) => word.text)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (words) return words.slice(0, 1400);

  const video = (project.tracks.find((track) => track.type === 'video')?.clips ?? []).find(
    (clip) => clip.type === 'video' && clip.startFrame < endFrame && clip.startFrame + clip.durationInFrames > startFrame,
  );
  return `${project.name} ${video && video.type === 'video' ? video.label : ''}`.trim();
}

async function generateSpec(
  project: Project,
  input: { text: string; title: string; durationInFrames: number },
  log: (line: string) => void,
): Promise<MotionBrollSpec> {
  const base = {
    theme: 'lime' as const,
    fps: project.fps,
    width: project.width,
    height: project.height,
    durationInFrames: input.durationInFrames,
  };
  const fallback = buildFallbackMotionSpec({
    text: input.text,
    title: input.title,
    durationInFrames: input.durationInFrames,
    fps: project.fps,
    width: project.width,
    height: project.height,
  });

  const keys = effectiveKeys();
  if (!keys.geminiKey && !keys.llmApiKey) {
    log('Tidak ada API key AI — memakai fallback motion dari transkrip');
    return fallback;
  }

  const skill = await loadSkill('transcript-to-launch-film').catch(() => null);
  const prompt = `Buat spec B-roll motion graphic untuk video pendek berdasarkan potongan transkrip ini.

TRANSKRIP / KONTEKS:
${input.text}

JUDUL VIDEO: ${input.title}
DURASI: ${(input.durationInFrames / project.fps).toFixed(1)} detik
ICON YANG TERSEDIA: ${POPUP_ICONS.join(', ')}
TEMA: ${POPUP_THEMES.join(', ')}

Balas HANYA JSON:
{
  "title": "judul singkat",
  "theme": "lime",
  "scenes": [
    {"kind":"title","text":"3 MISTAKE","subtext":"yang bikin video sepi","icon":"alert","theme":"red"},
    {"kind":"words","text":"HOOK · RETENSI · CTA","subtext":"","icon":"zap"},
    {"kind":"stat","text":"38%","subtext":"watch time naik","icon":"trending"},
    {"kind":"quote","text":"kutipan singkat dari transkrip","subtext":"","icon":"sparkles"},
    {"kind":"outro","text":"RANGKAI","subtext":"Simpan untuk nanti","icon":"rocket"}
  ]
}

Aturan: 3-4 scene, teks pendek (maks 4 kata per scene), satu ide per scene, tanpa mengarang fakta yang tidak ada di transkrip, ikuti arah visual Apple-keynote yang bersih dan tipografi kinetik.`;

  try {
    const system = `Kamu motion designer untuk launch film vertikal. ${skill?.body ? `Ikuti skill ini:\n${skill.body.slice(0, 5000)}` : ''}`;
    const callGemini = async (): Promise<unknown> => {
      try {
        return await geminiJSON<unknown>({ system, prompt, temperature: 0.5, maxTokens: 1400 });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!/503|UNAVAILABLE|high demand/i.test(message)) throw error;
        log('Gemini sedang sibuk — coba sekali lagi');
        await new Promise((resolve) => setTimeout(resolve, 1500));
        return geminiJSON<unknown>({ system, prompt, temperature: 0.5, maxTokens: 1400 });
      }
    };
    const raw = keys.geminiKey
      ? await callGemini()
      : await chatJSON<unknown>(
          [
            { role: 'system', content: system },
            { role: 'user', content: prompt },
          ],
          { temperature: 0.5, maxTokens: 1400 },
        );
    const candidate = raw as { title?: unknown; theme?: unknown; scenes?: unknown };
    const parsed = MotionBrollSpecSchema.safeParse({
      ...base,
      title: typeof candidate.title === 'string' ? candidate.title.slice(0, 42) : fallback.title,
      theme: typeof candidate.theme === 'string' ? candidate.theme : 'lime',
      scenes: Array.isArray(candidate.scenes) ? candidate.scenes.slice(0, 4) : fallback.scenes,
    });
    if (parsed.success) {
      log(`AI membuat ${parsed.data.scenes.length} scene motion`);
      return parsed.data;
    }
    log('Spec AI tidak valid — memakai fallback');
    return fallback;
  } catch (error) {
    log(`AI motion gagal, memakai fallback: ${error instanceof Error ? error.message : String(error)}`);
    return fallback;
  }
}

export function startMotionBroll(projectId: string, options: MotionBrollOptions): Job {
  const job = createJob(projectId, 'broll', 'Membuat B-roll motion');
  void (async () => {
    try {
      const project = await mustGetProject(projectId);
      if (!project.source) throw new Error('Project belum punya sumber video');
      const fps = project.fps;
      const maxDuration = Math.max(1, project.durationInFrames - 1);
      const startFrame = clamp(Math.round(options.startFrame), 0, maxDuration);
      const available = Math.max(1, project.durationInFrames - startFrame);
      const durationInFrames = clamp(
        Math.round(options.durationInFrames || fps * 5),
        Math.min(fps * 2, available),
        Math.min(fps * 12, available),
      );

      const text = (options.text || transcriptText(project, startFrame, startFrame + durationInFrames)).trim();
      const title = (options.title || project.name || text.split(/[.!?]/)[0] || 'B-roll').slice(0, 50);
      jobLog(job.id, `${(durationInFrames / fps).toFixed(1)}s · ${text.slice(0, 100)}`);

      jobProgress(job.id, 0.06, 'AI menyusun motion dari transkrip');
      const spec = await generateSpec(project, { text, title, durationInFrames }, (line) => jobLog(job.id, line));

      jobProgress(job.id, 0.22, 'Menyiapkan render Remotion');
      await ensureChrome();
      const serveUrl = await getRenderBundle();
      const inputProps = { spec };
      const composition = await selectComposition({ serveUrl, id: 'MotionBroll', inputProps });
      const dir = path.join(projectDir(projectId), 'broll');
      await fs.mkdir(dir, { recursive: true });
      const file = `motion-${stamp()}.mp4`;
      const output = path.join(dir, file);

      await renderMedia({
        composition,
        serveUrl,
        codec: 'h264',
        audioCodec: 'aac',
        outputLocation: output,
        inputProps,
        crf: 18,
        imageFormat: 'jpeg',
        muted: true,
        onBrowserLog: (entry) => {
          if (entry.type === 'error') jobLog(job.id, `[browser] ${entry.text.slice(0, 200)}`);
        },
        onProgress: ({ progress }) => {
          jobProgress(job.id, 0.24 + progress * 0.66, 'Merender motion B-roll');
        },
      });

      jobProgress(job.id, 0.94, 'Menambahkan ke timeline');
      const src = `/api/projects/${projectId}/broll/${encodeURIComponent(file)}`;
      const updated = await mutateProject(
        projectId,
        (current) => {
          const owner = (current.tracks.find((track) => track.type === 'video')?.clips ?? []).find(
            (item) =>
              item.type === 'video' &&
              startFrame >= item.startFrame &&
              startFrame < item.startFrame + item.durationInFrames,
          );
          const clip: BrollClip = {
            id: `broll_motion_${Date.now().toString(36)}`,
            type: 'broll',
            src,
            media: 'video',
            kind: 'media',
            title: spec.title,
            subtitle: '',
            icon: spec.scenes[0]?.icon ?? 'sparkles',
            theme: spec.theme,
            startFrame,
            durationInFrames: spec.durationInFrames,
            label: `AI motion · ${spec.title}`.slice(0, 50),
            fit: 'cover',
            focusPoint: { x: 0.5, y: 0.5 },
            opacity: 1,
            radius: 0,
            ownerId: owner?.id,
          };
          const broll = current.tracks.find((track) => track.type === 'broll');
          return {
            ...current,
            tracks: broll
              ? current.tracks.map((track) =>
                  track.type === 'broll' ? { ...track, hidden: false, clips: [...track.clips, clip] } : track,
                )
              : [
                  ...current.tracks,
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
        },
        { actor: 'agent', action: 'broll.motion', detail: `${spec.title} · ${spec.durationInFrames}f` },
      );

      completeJob(
        job.id,
        { file, url: src, spec, startFrame, durationInFrames: spec.durationInFrames, revision: updated.revision },
        'B-roll motion selesai',
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      jobLog(job.id, `Gagal: ${message}`);
      failJob(job.id, message);
    }
  })();
  return job;
}
