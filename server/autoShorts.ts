import { copyThumbnail } from './copyMedia';
import { createJob, completeJob, failJob, getJob, jobLog, jobProgress, type Job } from './jobs';
import { createProject, mustGetProject, mutateProject, replaceProject } from './store';
import { startTranscription } from './tasks';
import { selectShorts, geminiSuggestions, heuristicSuggestions } from './analyze';
import { effectiveKeys, readSettings } from './settings';
import { HttpError } from './errors';
import {
  normalizeProject,
  regenerateCaptions,
  uid,
  type Project,
  type Suggestion,
  type VideoClip,
} from '../shared/project';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function createShortProject(
  parent: Project,
  suggestion: Suggestion,
  index: number,
  brief: string,
): Promise<Project> {
  if (!parent.source) throw new HttpError(400, 'Project sumber tidak lengkap', 'no_source');
  const created = await createProject({
    name: `${parent.name} — Short ${index + 1}`.slice(0, 80),
    aspectRatio: parent.aspectRatio,
    targetHeight: parent.settings.targetHeight,
  });
  const now = new Date().toISOString();
  const source = structuredClone(parent.source);
  await copyThumbnail(source, created.id);
  const start = Math.max(0, suggestion.startFrame);
  const end = Math.max(start + 1, suggestion.endFrame);
  const clip: VideoClip = {
    id: uid('clip'),
    type: 'video',
    sourceId: source.id,
    src: `/api/projects/${created.id}/stream`,
    startFrame: 0,
    durationInFrames: end - start,
    fromOffset: start,
    label: suggestion.title.slice(0, 40),
    volume: 1,
    muted: false,
    style: { scale: 1, focusPoint: { x: 0.5, y: 0.5 }, fit: 'cover', rotate: 0 },
    effects: { blur: 0, playbackRate: 1, brightness: 1, saturation: 1 },
  };
  const transcript = {
    ...structuredClone(parent.transcript),
    status: 'ready' as const,
    words: parent.transcript.words.filter((word) => word.endFrame > start && word.startFrame < end),
    segments: parent.transcript.segments.filter((segment) => segment.endFrame > start && segment.startFrame < end),
  };
  const child = normalizeProject({
    ...structuredClone(parent),
    id: created.id,
    name: `${parent.name} — Short ${index + 1}`.slice(0, 80),
    brief,
    createdAt: now,
    updatedAt: now,
    revision: 1,
    source,
    transcript,
    suggestions: [],
    activeSuggestionId: undefined,
    shortIds: [],
    parentProjectId: parent.id,
    shortIndex: index + 1,
    suggestionId: suggestion.id,
    exports: [],
    transitions: [],
    tracks: parent.tracks.map((track) => {
      if (track.type === 'video') return { ...track, clips: [clip] };
      if (track.type === 'captions' || track.type === 'broll' || track.type === 'audio') {
        return { ...track, clips: [] };
      }
      return track;
    }),
    activity: [
      {
        id: uid('act'),
        at: now,
        actor: 'agent',
        action: 'short.created',
        detail: `Short ${index + 1} · ${suggestion.title}`,
      },
    ],
  });
  const withCaptions = regenerateCaptions(child);
  return replaceProject(created.id, withCaptions, {
    force: true,
    actor: 'agent',
    action: 'short.created',
    detail: `Short ${index + 1} · ${suggestion.title}`,
  });
}

/**
 * Pipeline "brief → 4 short":
 * 1. simpan brief
 * 2. transkripsi word-level seluruh audio
 * 3. Gemini Flash / heuristik memilih momen paling sesuai brief
 * 4. buat 4 short (suggestion) + muat short terbaik ke timeline
 */
export function startAutoShorts(projectId: string, brief: string): Job {
  const job = createJob(projectId, 'shorts', 'Menyimpan brief');
  void (async () => {
    try {
      const project = await mustGetProject(projectId);
      if (!project.source) throw new HttpError(400, 'Project belum punya sumber video', 'no_source');
      const cleanBrief = brief.trim().slice(0, 600);
      await mutateProject(
        projectId,
        (current) => ({ ...current, brief: cleanBrief }),
        { actor: 'human', action: 'brief.set', detail: cleanBrief.slice(0, 180) || 'brief kosong' },
      );
      jobLog(job.id, `Brief: ${cleanBrief || '(tanpa brief)'}`);

      jobProgress(job.id, 0.04, 'Transkripsi audio penuh');
      const beforeTranscribe = await mustGetProject(projectId);
      if (beforeTranscribe.transcript.words.length > 0) {
        jobLog(job.id, 'Transkrip word-level sudah tersedia — lewati transkripsi');
        jobProgress(job.id, 0.52, 'Transkrip siap');
      } else {
        const transcribeJob = startTranscription(projectId, {
          language: project.transcript.status === 'idle' ? readSettings().language : project.transcript.language || 'auto',
        });
        let lastProgress = -1;
        while (true) {
          await sleep(800);
          const currentJob = getJob(transcribeJob.id);
          if (!currentJob) throw new HttpError(500, 'Job transkripsi hilang', 'job_lost');
          const mapped = 0.04 + currentJob.progress * 0.48;
          if (currentJob.progress !== lastProgress) {
            lastProgress = currentJob.progress;
            jobProgress(job.id, mapped, `Transkripsi & word-level ${Math.round(currentJob.progress * 100)}%`);
          }
          if (currentJob.status === 'done') break;
          if (currentJob.status === 'error') {
            throw new HttpError(
              502,
              `Transkripsi gagal: ${currentJob.error ?? currentJob.message}`,
              'transcribe_failed',
            );
          }
        }
      }

      const current = await mustGetProject(projectId);
      if (current.transcript.segments.length === 0 && current.transcript.words.length === 0) {
        throw new HttpError(422, 'Transkrip kosong; tidak bisa mencari momen', 'no_transcript');
      }

      jobProgress(job.id, 0.58, 'AI membaca moment sesuai brief');
      let suggestions = heuristicSuggestions(current, cleanBrief);
      const keys = effectiveKeys();
      if (readSettings().analyzeWithGemini && keys.geminiKey) {
        jobLog(job.id, `Gemini ${keys.geminiModel} membaca brief & transkrip`);
        try {
          const gemini = await geminiSuggestions(current, cleanBrief);
          if (gemini.length > 0) {
            suggestions = [...gemini, ...suggestions];
            jobLog(job.id, `Gemini mengembalikan ${gemini.length} momen`);
          }
        } catch (error) {
          jobLog(job.id, `Gemini gagal, memakai heuristik brief: ${error instanceof Error ? error.message : error}`);
        }
      }

      suggestions = selectShorts(suggestions, 4);
      if (suggestions.length === 0) {
        throw new HttpError(422, 'Tidak ada momen yang cocok dengan brief', 'no_suggestions');
      }
      jobLog(job.id, `${suggestions.length} short terpilih`);

      jobProgress(job.id, 0.9, 'Membuat timeline terpisah untuk tiap short');
      const shorts: Project[] = [];
      for (let index = 0; index < suggestions.length; index += 1) {
        const suggestion = suggestions[index];
        jobProgress(
          job.id,
          0.9 + (index / suggestions.length) * 0.07,
          `Membuat Short ${index + 1}: ${suggestion.title.slice(0, 40)}`,
        );
        const child = await createShortProject(current, suggestion, index, cleanBrief);
        shorts.push(child);
        jobLog(job.id, `Short ${index + 1} → project ${child.id}`);
      }

      const updated = await mutateProject(
        projectId,
        (draft) => {
          const kept = draft.suggestions.filter((item) => item.status !== 'pending');
          return {
            ...draft,
            suggestions: [...suggestions, ...kept].slice(0, 16),
            activeSuggestionId: undefined,
            shortIds: shorts.map((short) => short.id),
          };
        },
        {
          actor: 'agent',
          action: 'shorts.created',
          detail: `${suggestions.length} short · ${cleanBrief.slice(0, 120)}`,
        },
      );

      completeJob(
        job.id,
        {
          count: suggestions.length,
          projectId,
          shortIds: shorts.map((short) => short.id),
          revision: updated.revision,
          shorts: shorts.map((short) => ({
            id: short.id,
            name: short.name,
            shortIndex: short.shortIndex,
            durationInFrames: short.durationInFrames,
            suggestionId: short.suggestionId,
          })),
          suggestions: suggestions.map((item: Suggestion) => ({
            id: item.id,
            title: item.title,
            score: item.score,
            startFrame: item.startFrame,
            endFrame: item.endFrame,
          })),
        },
        `${suggestions.length} timeline short dibuat`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      jobLog(job.id, `Gagal: ${message}`);
      failJob(job.id, message);
    }
  })();
  return job;
}

