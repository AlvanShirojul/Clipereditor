import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { effectiveKeys } from './settings';
import { FFMPEG } from './config';
import { HttpError } from './errors';
import { probeMedia, runProcess } from './media';
import { findWhisper } from './tools';

export type SttWord = { text: string; start: number; end: number; confidence?: number };
export type SttSegment = { start: number; end: number; text: string };
export type SttResult = { words: SttWord[]; segments: SttSegment[]; provider: string; language: string };

type Progress = (value: number, message?: string) => void;

type CompatibleOptions = {
  baseUrl: string;
  apiKey: string;
  model: string;
  language: string;
  onProgress: Progress;
  label: string;
};

const CHUNK_SECONDS = 540;

function synthesizeWords(segments: SttSegment[]): SttWord[] {
  const words: SttWord[] = [];
  for (const segment of segments) {
    const tokens = segment.text.trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) continue;
    const duration = Math.max(0.15, segment.end - segment.start);
    const weights = tokens.map((token) => Math.max(1, token.length));
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
    let cursor = segment.start;
    tokens.forEach((token, index) => {
      const share = (weights[index] / totalWeight) * duration;
      const end = index === tokens.length - 1 ? segment.end : cursor + share;
      words.push({ text: token, start: Number(cursor.toFixed(3)), end: Number(Math.max(cursor + 0.05, end).toFixed(3)) });
      cursor = end;
    });
  }
  return words;
}

async function transcribeCompatible(wavFile: string, options: CompatibleOptions): Promise<SttResult> {
  const probe = await probeMedia(wavFile);
  const chunks = Math.max(1, Math.ceil(probe.durationSec / CHUNK_SECONDS));
  const dir = path.dirname(wavFile);
  const words: SttWord[] = [];
  const segments: SttSegment[] = [];
  const requestedLanguage = options.language === 'auto' ? '' : options.language;
  let language = requestedLanguage;

  for (let index = 0; index < chunks; index += 1) {
    const offset = index * CHUNK_SECONDS;
    const file = path.join(dir, `chunk-${crypto.randomUUID()}.wav`);
    try {
      const cut = await runProcess(
        FFMPEG,
        ['-y', '-ss', String(offset), '-t', String(CHUNK_SECONDS), '-i', wavFile, '-c', 'copy', file],
        { timeoutMs: 300_000 },
      );
      if (cut.code !== 0) throw new HttpError(500, 'Gagal memotong audio untuk transkripsi', 'chunk_failed');

      const buffer = await fs.readFile(file);
      const form = new FormData();
      form.append('file', new Blob([buffer], { type: 'audio/wav' }), `chunk-${index}.wav`);
      form.append('model', options.model);
      form.append('response_format', 'verbose_json');
      form.append('timestamp_granularities[]', 'word');
      form.append('timestamp_granularities[]', 'segment');
      if (requestedLanguage) form.append('language', requestedLanguage);

      const response = await fetch(`${options.baseUrl.replace(/\/+$/, '')}/audio/transcriptions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${options.apiKey}` },
        signal: AbortSignal.timeout(180000),
        body: form,
      });
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        throw new HttpError(502, `${options.label} gagal (${response.status}). Periksa kunci, model, dan kuota layanan.`, 'stt_failed');
      }
      const payload = (await response.json()) as {
        language?: string;
        words?: Array<{ word?: string; text?: string; start: number; end: number }>;
        segments?: Array<{ start: number; end: number; text: string }>;
        text?: string;
      };
      if (payload.language) language = payload.language;
      const before = words.length;
      const segmentStart = segments.length;
      for (const word of payload.words ?? []) {
        const text = (word.word ?? word.text ?? '').trim();
        if (!text) continue;
        words.push({ text, start: offset + word.start, end: offset + word.end });
      }
      for (const segment of payload.segments ?? []) {
        segments.push({ start: offset + segment.start, end: offset + segment.end, text: segment.text });
      }
      if (!payload.segments?.length && payload.text) {
        segments.push({ start: offset, end: Math.min(probe.durationSec, offset + CHUNK_SECONDS), text: payload.text });
      }
      if (words.length === before) words.push(...synthesizeWords(segments.slice(segmentStart)));
      options.onProgress(0.3 + (0.6 * (index + 1)) / chunks, `${options.label} chunk ${index + 1}/${chunks}`);
    } finally {
      await fs.unlink(file).catch(() => undefined);
    }
  }

  return {
    words: words.length > 0 ? words : synthesizeWords(segments),
    segments,
    provider: `${options.label.toLowerCase()}:${options.model}`,
    language: language || 'auto',
  };
}

async function transcribeWhisperCpp(
  wavFile: string,
  options: { language: string; onProgress: Progress },
): Promise<SttResult> {
  const setup = await findWhisper(true);
  if (!setup.binary || !setup.model) {
    throw new HttpError(503, 'whisper.cpp tidak ditemukan di folder tools/whisper', 'whisper_missing');
  }
  const outPrefix = path.join(path.dirname(wavFile), `whisper-${Date.now()}`);
  const threads = Math.min(8, Math.max(2, os.cpus().length - 1));
  const result = await runProcess(
    setup.binary,
    ['-m', setup.model, '-f', wavFile, '-l', options.language || 'auto', '-t', String(threads), '-oj', '-pp', '-of', outPrefix],
    { timeoutMs: 3 * 60 * 60_000 },
  );
  const log = `${result.stdout}\n${result.stderr}`;
  if (result.code !== 0) throw new HttpError(500, `whisper.cpp gagal: ${log.slice(-600)}`, 'whisper_failed');
  const progressValues = [...log.matchAll(/progress\s*=\s*(\d+)\s*%/g)].map((match) => Number(match[1]));
  if (progressValues.length) {
    options.onProgress(0.3 + 0.65 * (progressValues[progressValues.length - 1] / 100), 'whisper.cpp berjalan');
  }
  const parsed = JSON.parse(await fs.readFile(`${outPrefix}.json`, 'utf8')) as {
    transcription?: Array<{ offsets?: { from?: number; to?: number }; text?: string }>;
  };
  const segments: SttSegment[] = (parsed.transcription ?? [])
    .map((item) => ({
      start: (item.offsets?.from ?? 0) / 1000,
      end: (item.offsets?.to ?? 0) / 1000,
      text: (item.text ?? '').trim(),
    }))
    .filter((segment) => segment.text.length > 0);

  return {
    words: synthesizeWords(segments),
    segments,
    provider: `whisper.cpp:${path.basename(setup.model)}`,
    language: options.language || 'auto',
  };
}

export async function transcribeAudio(
  wavFile: string,
  options: { language?: string; onProgress?: Progress },
): Promise<SttResult> {
  const keys = effectiveKeys();
  const language = options.language || 'id';
  const onProgress = options.onProgress ?? (() => undefined);
  const requested = keys.sttProvider;
  const errors: string[] = [];

  const attempts: Array<{ id: string; run: () => Promise<SttResult> }> = [];
  if (keys.groqKey) {
    attempts.push({
      id: 'groq',
      run: () =>
        transcribeCompatible(wavFile, {
          baseUrl: 'https://api.groq.com/openai/v1',
          apiKey: keys.groqKey,
          model: process.env.GROQ_STT_MODEL || 'whisper-large-v3-turbo',
          language,
          onProgress,
          label: 'Groq Whisper',
        }),
    });
  }
  if (keys.openaiKey) {
    attempts.push({
      id: 'openai',
      run: () =>
        transcribeCompatible(wavFile, {
          baseUrl: 'https://api.openai.com/v1',
          apiKey: keys.openaiKey,
          model: process.env.OPENAI_STT_MODEL || 'whisper-1',
          language,
          onProgress,
          label: 'OpenAI Whisper',
        }),
    });
  }
  attempts.push({
    id: 'whispercpp',
    run: () => transcribeWhisperCpp(wavFile, { language, onProgress }),
  });

  const filtered = requested === 'auto' ? attempts : attempts.filter((attempt) => attempt.id === requested);
  if (!filtered.length) {
    throw new HttpError(503, 'Penyedia transkripsi yang dipilih belum dikonfigurasi. Periksa Pengaturan.', 'provider_missing');
  }
  const queue = filtered;

  for (const attempt of queue) {
    try {
      return await attempt.run();
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
      if (requested !== 'auto') break;
    }
  }

  throw new HttpError(
    503,
    `Transkripsi gagal. Isi Groq/OpenAI API key di Pengaturan untuk word-level timestamp, atau pastikan whisper.cpp siap. ${errors
      .slice(0, 2)
      .join(' | ')}`,
    'stt_unavailable',
  );
}
