import express from 'express';
import { badRequest, notFound, HttpError } from '../errors';
import { mustGetProject, mutateProject } from '../store';
import { startTranscription, startAnalysis } from '../tasks';
import { startAutoShorts } from '../autoShorts';
import { startMotionBroll } from '../motionBroll';
import { startSkillRun } from '../skillRun';
import { startExport } from '../export';
import { runAgent } from '../agent';
import { cutSilences, detectSilences } from '../silence';
import { effectiveKeys, maskedSettings, writeSettings } from '../settings';
import { commandExists, ytDlpAvailable } from '../media';
import { findWhisper } from '../tools';
import { regenerateCaptions } from '../../shared/project';

const router = express.Router();

router.post('/projects/:id/transcribe', async (req, res) => {
  const project = await mustGetProject(req.params.id);
  if (!project.source) throw badRequest('Import video dulu sebelum transkripsi');
  const language = String(req.body?.language || project.transcript.language || 'id');
  res.status(202).json({ job: startTranscription(project.id, { language }) });
});

router.post('/projects/:id/analyze', async (req, res) => {
  const project = await mustGetProject(req.params.id);
  if (!project.source) throw badRequest('Import video dulu sebelum analisis');
  res.status(202).json({ job: startAnalysis(project.id, { useGemini: req.body?.useGemini !== false }) });
});

router.post('/projects/:id/auto-shorts', async (req, res) => {
  const project = await mustGetProject(req.params.id);
  if (!project.source) throw badRequest('Import video dulu sebelum brief');
  const brief = String(req.body?.brief || '').slice(0, 600);
  res.status(202).json({ job: startAutoShorts(project.id, brief) });
});

router.post('/projects/:id/broll-motion', async (req, res) => {
  const project = await mustGetProject(req.params.id);
  if (!project.source) throw new HttpError(400, 'Project belum punya sumber video', 'no_source');
  const startFrame = Math.max(0, Number(req.body?.startFrame) || 0);
  const durationInFrames = Math.max(
    1,
    Number(req.body?.durationInFrames) || Math.round(project.fps * 5),
  );
  const job = startMotionBroll(project.id, {
    startFrame,
    durationInFrames,
    text: typeof req.body?.text === 'string' ? req.body.text.slice(0, 1600) : undefined,
    title: typeof req.body?.title === 'string' ? req.body.title.slice(0, 80) : undefined,
  });
  res.status(202).json({ job });
});

router.post('/projects/:id/skill', async (req, res) => {
  const project = await mustGetProject(req.params.id);
  const skillId = String(req.body?.skillId || '').trim();
  if (!skillId) throw new HttpError(400, 'Pilih skill terlebih dahulu', 'skill_missing');
  const prompt = String(req.body?.prompt || '').slice(0, 1200);
  res.status(202).json({ job: startSkillRun(project.id, skillId, prompt) });
});

router.post('/projects/:id/export', async (req, res) => {
  const project = await mustGetProject(req.params.id);
  if (!project.source) throw badRequest('Import video dulu sebelum export');
  const rawMode = String(req.body?.mode || 'remotion');
  const mode = rawMode === 'smart' || rawMode === 'lossless' ? rawMode : 'remotion';
  const job = startExport(project.id, {
    mode,
    burnCaptions: req.body?.burnCaptions !== false,
    normalizeLoudness: req.body?.normalizeLoudness !== false,
    targetHeight: Number(req.body?.targetHeight) || project.settings.targetHeight,
  });
  res.status(202).json({ job });
});

router.post('/projects/:id/silence', async (req, res) => {
  const project = await mustGetProject(req.params.id);
  if (!project.source) throw badRequest('Import video dulu');
  const noiseDb = Number(req.body?.noiseDb) || -40;
  const minDuration = Number(req.body?.minDuration) || 0.35;
  const apply = Boolean(req.body?.apply);
  const silences = await detectSilences(project, noiseDb, minDuration);

  if (!apply) {
    res.json({ silences, count: silences.length });
    return;
  }
  let removedFrames = 0;
  const updated = await mutateProject(
    req.params.id,
    (current) => {
      const result = cutSilences(current, silences);
      removedFrames = result.removedFrames;
      return result.project;
    },
    {
      actor: 'agent',
      action: 'silence.removed',
      detail: `${silences.length} jeda · ${(removedFrames / project.fps).toFixed(1)}s dibuang`,
    },
  );
  res.json({ project: updated, silences, removedFrames });
});

router.post('/projects/:id/resync', async (req, res) => {
  const project = await mustGetProject(req.params.id);
  const updated = await mutateProject(
    req.params.id,
    (current) => regenerateCaptions(current),
    { actor: 'agent', action: 'captions.resynced', detail: 'Caption dipetakan ulang ke timeline' },
  );
  res.json({ project: updated });
});

/**
 * Project lama (sebelum perbaikan) membuat klip awal maksimum 120 detik.
 * Endpoint ini memperluas satu klip utama ke durasi penuh sumber.
 */
router.post('/projects/:id/extend', async (req, res) => {
  const project = await mustGetProject(req.params.id);
  if (!project.source) throw badRequest('Project belum punya sumber video');
  const updated = await mutateProject(
    req.params.id,
    (current) => {
      const sourceFrames = current.source?.durationInFrames ?? 0;
      const track = current.tracks.find((item) => item.type === 'video');
      const clips = (track?.clips ?? []).filter((clip) => clip.type === 'video');
      if (clips.length !== 1) {
        throw badRequest('Perluas durasi hanya tersedia bila timeline punya satu klip utama.');
      }
      const clip = clips[0];
      if (clip.fromOffset > 0) {
        throw badRequest('Klip utama tidak dimulai dari awal sumber.');
      }
      const full = { ...clip, durationInFrames: Math.max(1, sourceFrames) };
      const next = {
        ...current,
        tracks: current.tracks.map((item) =>
          item.type === 'video' ? { ...item, clips: [full] } : item,
        ),
      };
      return regenerateCaptions(next);
    },
    {
      actor: 'human',
      action: 'clip.extended',
      detail: `durasi penuh ${project.source.durationSec.toFixed(1)}s`,
    },
  );
  res.json({ project: updated });
});

router.post('/projects/:id/agent', async (req, res) => {
  const instruction = String(req.body?.instruction || '').trim();
  if (!instruction) throw badRequest('Tulis instruksi untuk copilot');
  res.json(await runAgent(req.params.id, instruction.slice(0, 600)));
});

router.get('/settings', (_req, res) => {
  res.set('Cache-Control', 'no-store').json({ settings: maskedSettings() });
});

router.put('/settings', (req, res) => {
  const body = req.body ?? {};
  const patch: Record<string, string | boolean> = {};
  for (const field of ['groqKey', 'openaiKey', 'geminiKey', 'llmApiKey'] as const) {
    const value = body[field];
    if (typeof value === 'string' && !value.includes('••••')) patch[field] = value.trim();
  }
  for (const field of ['geminiModel', 'llmBaseUrl', 'llmModel', 'language'] as const) {
    if (typeof body[field] === 'string') patch[field] = body[field].trim();
  }
  if (typeof body.sttProvider === 'string' && ['auto', 'groq', 'openai', 'whispercpp'].includes(body.sttProvider)) {
    patch.sttProvider = body.sttProvider;
  }
  if (typeof body.autoCaption === 'boolean') patch.autoCaption = body.autoCaption;
  if (typeof body.analyzeWithGemini === 'boolean') patch.analyzeWithGemini = body.analyzeWithGemini;
  writeSettings(patch as never);
  res.set('Cache-Control', 'no-store').json({ settings: maskedSettings() });
});

router.get('/tools', async (_req, res) => {
  const [ffmpeg, ffprobe, ytdlp, whisper] = await Promise.all([
    commandExists('ffmpeg'),
    commandExists('ffprobe'),
    ytDlpAvailable(),
    findWhisper(),
  ]);
  const keys = effectiveKeys();
  const providers = {
    groq: keys.groqKey ? 'groq' : '',
    openai: keys.openaiKey ? 'openai' : '',
    whispercpp: whisper.binary && whisper.model ? 'whisper.cpp' : '',
  };
  const stt = (keys.sttProvider === 'auto'
    ? Object.values(providers).find(Boolean)
    : providers[keys.sttProvider]) || 'none';
  res.json({
    ffmpeg: Boolean(ffmpeg),
    ffprobe: Boolean(ffprobe),
    ytdlp: Boolean(ytdlp),
    whisper: {
      ready: Boolean(whisper.binary && whisper.model),
      model: whisper.model ? whisper.model.split(/[\\/]/).slice(-1)[0] : undefined,
      models: whisper.models.map((model) => model.split(/[\\/]/).slice(-1)[0]),
    },
    stt,
    keys: {
      groq: Boolean(keys.groqKey),
      openai: Boolean(keys.openaiKey),
      gemini: Boolean(keys.geminiKey),
      llm: Boolean(keys.llmApiKey),
      geminiModel: keys.geminiModel,
      llmModel: keys.llmModel,
    },
  });
});

router.get('/projects/:id/export/:file', async (req, res) => {
  const project = await mustGetProject(req.params.id);
  if (!project) throw notFound('Project');
  res.redirect(`/api/exports/${project.id}/${req.params.file}`);
});

export default router;
