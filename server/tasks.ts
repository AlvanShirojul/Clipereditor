import fs from 'node:fs/promises';
import path from 'node:path';
import { workDir } from './config';
import { createJob, completeJob, failJob, jobLog, jobProgress, type Job } from './jobs';
import { mustGetProject, mutateProject } from './store';
import { extractAudio, prepareSttAudio } from './media';
import { transcribeAudio } from './stt';
import { dedupeSuggestions, geminiSuggestions, heuristicSuggestions } from './analyze';
import { effectiveKeys, readSettings } from './settings';
import { HttpError } from './errors';
import { regenerateCaptions, uid } from '../shared/project';

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : typeof error === 'string' ? error : 'Terjadi kesalahan tidak dikenal';

export function startTranscription(projectId: string, options: { language?: string } = {}): Job {
  const job = createJob(projectId, 'transcribe', 'Menyiapkan audio (low-bitrate)');
  void (async () => {
    let audioFile: string | null = null;
    let sttDir: string | null = null;
    try {
      const project = await mustGetProject(projectId);
      if (!project.source) throw new HttpError(400, 'Project belum punya sumber video', 'no_source');
      const fps = project.fps;
      const language = options.language || project.transcript.language || 'id';
      jobProgress(job.id, 0.04, 'Menyiapkan audio (audio-only)');
      sttDir = workDir(projectId, `stt-${job.id}`);
      const prepared = await prepareSttAudio(project, sttDir);
      jobLog(
        job.id,
        prepared.kind === 'yt-dlp'
          ? 'Audio diekstrak yt-dlp -x ke file lokal (URL stream tidak dikirim ke ffmpeg)'
          : prepared.kind === 'file'
            ? 'Audio dari file upload lokal'
            : 'Audio dari URL remote non-YouTube',
      );
      jobProgress(job.id, 0.16, 'Konversi audio ke 16 kHz mono');
      audioFile = path.join(sttDir, 'audio-16k.wav');
      await extractAudio(prepared.file, audioFile);
      jobProgress(job.id, 0.24, 'Transkripsi word-level');

      const result = await transcribeAudio(audioFile, {
        language,
        onProgress: (value, message) => jobProgress(job.id, 0.24 + value * 0.68, message),
      });
      if (result.segments.length === 0) throw new HttpError(422, 'Tidak ada ucapan terdeteksi', 'empty_transcript');

      jobProgress(job.id, 0.94, 'Menyusun caption kinetik');
      const words = result.words
        .filter((word) => word.text.trim() && word.end > word.start)
        .map((word) => ({
          id: uid('w'),
          text: word.text.trim(),
          startFrame: Math.max(0, Math.round(word.start * fps)),
          endFrame: Math.max(1, Math.round(word.end * fps)),
          confidence: word.confidence,
        }))
        .slice(0, 40_000);
      const segments = result.segments.map((segment) => ({
        id: uid('seg'),
        startFrame: Math.max(0, Math.round(segment.start * fps)),
        endFrame: Math.max(1, Math.round(segment.end * fps)),
        text: segment.text.trim(),
      }));

      const updated = await mutateProject(
        projectId,
        (current) =>
          regenerateCaptions({
            ...current,
            transcript: {
              status: 'ready',
              provider: result.provider,
              language: result.language,
              words,
              segments,
              updatedAt: new Date().toISOString(),
            },
          }),
        {
          actor: 'agent',
          action: 'transcript.generated',
          detail: `${words.length} kata · ${result.provider} · ${result.language}`,
        },
      );
      jobLog(job.id, `${words.length} kata, ${segments.length} segmen, caption tersinkron`);
      completeJob(
        job.id,
        { words: words.length, segments: segments.length, provider: result.provider, language: result.language, revision: updated.revision },
        'Transkripsi & sinkronisasi caption selesai',
      );
    } catch (error) {
      const message = errorMessage(error);
      jobLog(job.id, `Gagal: ${message}`);
      failJob(job.id, message);
      await mutateProject(
        projectId,
        (current) => ({ ...current, transcript: { ...current.transcript, status: 'error', error: message } }),
        { actor: 'agent', action: 'transcript.failed', detail: message.slice(0, 160) },
      ).catch(() => undefined);
    } finally {
      if (audioFile) await fs.unlink(audioFile).catch(() => undefined);
      if (sttDir) await fs.rm(sttDir, { recursive: true, force: true }).catch(() => undefined);
    }
  })();
  return job;
}

export function startAnalysis(projectId: string, options: { useGemini?: boolean } = {}): Job {
  const job = createJob(projectId, 'analyze', 'Membaca transkrip');
  void (async () => {
    try {
      const project = await mustGetProject(projectId);
      if (!project.source) throw new HttpError(400, 'Project belum punya sumber video', 'no_source');
      if (project.transcript.segments.length === 0 && project.transcript.words.length === 0) {
        throw new HttpError(400, 'Transkrip masih kosong. Jalankan Auto-Caption dulu.', 'no_transcript');
      }
      const keys = effectiveKeys();
      jobProgress(job.id, 0.15, 'Menyusun kandidat klip');
      let suggestions = heuristicSuggestions(project, project.brief);

      if (readSettings().analyzeWithGemini && (options.useGemini ?? true) && keys.geminiKey) {
        jobLog(job.id, `Gemini ${keys.geminiModel} membaca transkrip`);
        jobProgress(job.id, 0.4, `Gemini ${keys.geminiModel} mencari hook`);
        try {
          const gemini = await geminiSuggestions(project, project.brief);
          if (gemini.length > 0) {
            suggestions = dedupeSuggestions([...gemini, ...suggestions]);
            jobLog(job.id, `Gemini mengembalikan ${gemini.length} kandidat viral`);
          }
        } catch (error) {
          jobLog(job.id, `Gemini gagal, memakai heuristik: ${errorMessage(error).slice(0, 160)}`);
        }
      }

      const kept = project.suggestions.filter((suggestion) => suggestion.status !== 'pending');
      const updated = await mutateProject(
        projectId,
        (current) => ({ ...current, suggestions: [...suggestions, ...kept].slice(0, 16) }),
        {
          actor: 'agent',
          action: 'suggestions.generated',
          detail: `${suggestions.length} kandidat · ${suggestions[0]?.origin ?? 'heuristic'} · skor ${suggestions[0]?.score ?? 0}`,
        },
      );
      completeJob(job.id, { count: suggestions.length, revision: updated.revision }, `${suggestions.length} kandidat viral`);
    } catch (error) {
      const message = errorMessage(error);
      jobLog(job.id, `Gagal: ${message}`);
      failJob(job.id, message);
    }
  })();
  return job;
}
