import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { FFMPEG, FFPROBE, TOOLS_DIR } from './config';
import { HttpError } from './errors';
import type { Project, Source } from '../shared/project';

export type RunResult = { stdout: string; stderr: string; code: number };

export function runProcess(
  command: string,
  args: string[],
  options: { timeoutMs?: number; cwd?: string } = {},
): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true, cwd: options.cwd });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = options.timeoutMs
      ? setTimeout(() => {
          if (settled) return;
          settled = true;
          child.kill();
          reject(new HttpError(504, `Perintah terlalu lama: ${command}`, 'timeout'));
        }, options.timeoutMs)
      : null;

    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
      if (stdout.length > 24_000_000) stdout = stdout.slice(-8_000_000);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
      if (stderr.length > 2_000_000) stderr = stderr.slice(-500_000);
    });
    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      reject(new HttpError(500, `Gagal menjalankan ${command}: ${error.message}`, 'spawn_failed'));
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve({ stdout, stderr, code: code ?? 0 });
    });
  });
}

const availability = new Map<string, boolean>();

export async function commandExists(command: string, args: string[] = ['-version']): Promise<boolean> {
  const key = `${command} ${args.join(' ')}`;
  if (availability.has(key)) return availability.get(key)!;
  try {
    const result = await runProcess(command, args, { timeoutMs: 15_000 });
    const ok = result.code === 0;
    availability.set(key, ok);
    return ok;
  } catch {
    availability.set(key, false);
    return false;
  }
}

export function ytDlpPath(): string {
  if (process.env.YTDLP_PATH) return process.env.YTDLP_PATH;
  const local = path.join(TOOLS_DIR, process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');
  return local;
}

export async function ytDlpAvailable(): Promise<boolean> {
  const local = ytDlpPath();
  const localExists = await fs
    .access(local)
    .then(() => true)
    .catch(() => false);
  if (localExists && (await commandExists(local, ['--version']))) return true;
  return commandExists('yt-dlp', ['--version']);
}

export async function ytDlpBinary(): Promise<string> {
  const local = ytDlpPath();
  const localExists = await fs
    .access(local)
    .then(() => true)
    .catch(() => false);
  if (localExists) return local;
  return 'yt-dlp';
}

export type MediaProbe = {
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  videoCodec: string;
  audioCodec: string;
  bitrate: number;
  sizeBytes: number;
};

export function headerArgs(headers?: Record<string, string>): string[] {
  if (!headers || Object.keys(headers).length === 0) return [];
  const value = Object.entries(headers)
    .map(([key, val]) => `${key}: ${val}`)
    .join('\r\n');
  return ['-headers', `${value}\r\n`];
}

const parseFps = (value?: string): number => {
  if (!value) return 0;
  const [num, den] = value.split('/').map(Number);
  if (!num) return 0;
  if (!den) return num;
  return Number((num / den).toFixed(3));
};

export async function probeMedia(input: string, headers?: Record<string, string>): Promise<MediaProbe> {
  const args = [
    '-v',
    'error',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    ...headerArgs(headers),
    input,
  ];
  const result = await runProcess(FFPROBE, args, { timeoutMs: 90_000 });
  if (result.code !== 0) {
    throw new HttpError(422, `Tidak bisa membaca media: ${result.stderr.slice(-400)}`, 'probe_failed');
  }
  const parsed = JSON.parse(result.stdout) as {
    format?: { duration?: string; bit_rate?: string; size?: string };
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      width?: number;
      height?: number;
      r_frame_rate?: string;
      duration?: string;
    }>;
  };
  const streams = parsed.streams ?? [];
  const video = streams.find((stream) => stream.codec_type === 'video');
  const audio = streams.find((stream) => stream.codec_type === 'audio');
  return {
    durationSec: Number(parsed.format?.duration ?? video?.duration ?? 0),
    width: video?.width ?? 0,
    height: video?.height ?? 0,
    fps: parseFps(video?.r_frame_rate),
    videoCodec: video?.codec_name ?? '',
    audioCodec: audio?.codec_name ?? '',
    bitrate: Number(parsed.format?.bit_rate ?? 0),
    sizeBytes: Number(parsed.format?.size ?? 0),
  };
}

export async function makeThumbnail(input: string, output: string, atSec: number, headers?: Record<string, string>) {
  await fs.mkdir(path.dirname(output), { recursive: true });
  const args = [
    '-y',
    '-ss',
    String(Math.max(0, atSec)),
    ...headerArgs(headers),
    '-i',
    input,
    '-frames:v',
    '1',
    '-vf',
    'scale=720:-2:force_original_aspect_ratio=decrease',
    '-q:v',
    '4',
    output,
  ];
  const result = await runProcess(FFMPEG, args, { timeoutMs: 90_000 });
  if (result.code !== 0) {
    throw new HttpError(500, `Gagal membuat thumbnail: ${result.stderr.slice(-400)}`, 'thumbnail_failed');
  }
}

export async function extractAudio(
  input: string,
  output: string,
  options: { start?: number; end?: number; headers?: Record<string, string> } = {},
): Promise<void> {
  await fs.mkdir(path.dirname(output), { recursive: true });
  const args = ['-y'];
  if (options.start !== undefined) args.push('-ss', String(options.start));
  if (options.end !== undefined) args.push('-to', String(options.end));
  args.push(...headerArgs(options.headers), '-i', input, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', output);
  const result = await runProcess(FFMPEG, args, { timeoutMs: 30 * 60_000 });
  if (result.code !== 0) {
    throw new HttpError(500, `Gagal mengekstrak audio: ${result.stderr.slice(-500)}`, 'audio_failed');
  }
}

/* --------------------------- YouTube / remote --------------------------- */

export type ResolvedStream = {
  previewUrl?: string;
  videoUrl?: string;
  audioUrl?: string;
  headers?: Record<string, string>;
  expiresAt: number;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  title: string;
  author: string;
  thumbnail?: string;
  /** true = previewUrl sudah mengandung audio (progressive muxed). */
  previewIsMuxed: boolean;
};

type YtFormat = {
  url?: string;
  protocol?: string;
  ext?: string;
  vcodec?: string;
  acodec?: string;
  height?: number;
  width?: number;
  fps?: number;
  tbr?: number;
  abr?: number;
  format_note?: string;
};

const httpFormat = (format: YtFormat): boolean =>
  Boolean(format.url) && (format.protocol === 'https' || format.protocol === 'http');

const isProgressive = (format: YtFormat): boolean =>
  httpFormat(format) && format.vcodec !== 'none' && format.acodec !== 'none';

const isVideoOnly = (format: YtFormat): boolean =>
  httpFormat(format) && format.vcodec !== 'none' && format.acodec === 'none';

const isAudioOnly = (format: YtFormat): boolean =>
  httpFormat(format) && format.vcodec === 'none' && format.acodec !== 'none';

const best = (formats: YtFormat[], score: (format: YtFormat) => number): YtFormat | undefined =>
  [...formats].sort((a, b) => score(b) - score(a))[0];

export async function resolveYoutube(url: string): Promise<ResolvedStream> {
  const binary = await ytDlpBinary();
  if (!(await ytDlpAvailable())) {
    throw new HttpError(
      503,
      'yt-dlp belum terpasang. Jalankan `npm run setup:tools` lalu coba lagi.',
      'ytdlp_missing',
    );
  }
  const args = ['--ignore-config', '--no-warnings', '--no-playlist', '--no-progress', '--socket-timeout', '20', '-J', url];
  const result = await runProcess(binary, args, { timeoutMs: 180_000 });
  if (result.code !== 0) {
    throw new HttpError(
      422,
      `yt-dlp gagal membaca video. ${result.stderr.split('\n').filter(Boolean).slice(-2).join(' ')}`,
      'ytdlp_failed',
    );
  }
  const info = JSON.parse(result.stdout) as {
    title?: string;
    uploader?: string;
    duration?: number;
    thumbnail?: string;
    width?: number;
    height?: number;
    fps?: number;
    http_headers?: Record<string, string>;
    formats?: YtFormat[];
  };
  const formats = (info.formats ?? []).filter((format) => format.url);
  if (formats.length === 0) {
    throw new HttpError(422, 'Tidak ada format stream yang bisa dipakai (video mungkin dibatasi).', 'no_formats');
  }

  const progressive = best(formats.filter(isProgressive), (format) => {
    const mp4 = format.ext === 'mp4' ? 1000 : 0;
    return (format.height ?? 0) * 10 + mp4;
  });
  const video = best(formats.filter(isVideoOnly), (format) => {
    const h264 = format.vcodec?.startsWith('avc1') ? 4000 : 0;
    const mp4 = format.ext === 'mp4' ? 800 : 0;
    const height = format.height ?? 0;
    return h264 + mp4 + (height <= 1080 ? height * 10 : 0);
  });
  const audio = best(formats.filter(isAudioOnly), (format) => {
    const m4a = format.ext === 'm4a' ? 1000 : 0;
    return m4a + (format.abr ?? 0);
  });

  if (!progressive && !video) {
    throw new HttpError(422, 'Format video tidak tersedia untuk stream.', 'no_video');
  }

  return {
    previewUrl: progressive?.url ?? video?.url,
    videoUrl: video?.url ?? progressive?.url,
    audioUrl: audio?.url,
    headers: info.http_headers,
    expiresAt: Date.now() + 45 * 60 * 1000,
    width: progressive?.width ?? video?.width ?? info.width ?? 0,
    height: progressive?.height ?? video?.height ?? info.height ?? 0,
    fps: progressive?.fps ?? video?.fps ?? info.fps ?? 0,
    durationSec: info.duration ?? 0,
    title: info.title ?? 'YouTube video',
    author: info.uploader ?? '',
    thumbnail: info.thumbnail,
    previewIsMuxed: Boolean(progressive),
  };
}

export function isYoutube(url: string): boolean {
  return /^(https?:\/\/)?((?:www|m|music)\.)?(youtube\.com|youtu\.be|youtube-nocookie\.com)\//i.test(url);
}

const streamCache = new Map<string, ResolvedStream>();

export function cachedStream(projectId: string): ResolvedStream | undefined {
  const cached = streamCache.get(projectId);
  if (!cached) return undefined;
  if (cached.expiresAt < Date.now() + 5 * 60_000) return undefined;
  return cached;
}

export function putStreamCache(projectId: string, stream: ResolvedStream): void {
  streamCache.set(projectId, stream);
}

export type MediaInput = { input: string; headers?: Record<string, string>; kind: 'file' | 'remote' };

/* -------------------------- yt-dlp audio extraction ---------------------- */

/**
 * Ekstrak track audio dari sumber langsung dengan yt-dlp (-x) agar URL
 * stream YouTube tidak pernah diputar ke ffmpeg. ffmpeg hanya memproses
 * file audio lokal yang sudah ter-unduh, sehingga hindari 403/blokir.
 * Mengembalikan path file audio (mp3/m4a/webm) di dalam outputDir.
 */
export async function downloadAudioWithYtDlp(
  url: string,
  outputDir: string,
  options: { cookieBrowser?: string } = {},
): Promise<string> {
  const binary = await ytDlpBinary();
  if (!(await ytDlpAvailable())) {
    throw new HttpError(503, 'yt-dlp belum tersedia. Jalankan npm run setup:tools.', 'ytdlp_missing');
  }
  await fs.mkdir(outputDir, { recursive: true });

  const cookieBrowser =
    options.cookieBrowser ||
    process.env.YTDLP_COOKIES_BROWSER ||
    process.env.YTDLP_COOKIES;

  const baseArgs = ['--no-warnings', '--no-playlist', '--no-progress', '--socket-timeout', '20'];
  if (cookieBrowser) {
    const browser = /^[a-z]+$/i.test(cookieBrowser) ? cookieBrowser : undefined;
    if (browser) baseArgs.push('--cookies-from-browser', browser);
    else baseArgs.push('--cookies', cookieBrowser);
  }

  const args = [
    ...baseArgs,
    '-x',
    '--audio-format',
    'mp3',
    '--audio-quality',
    '0',
    '-o',
    path.join(outputDir, 'audio.%(ext)s'),
    url,
  ];

  const result = await runProcess(binary, args, { timeoutMs: 5 * 60_000 });
  if (result.code !== 0) {
    throw new HttpError(
      422,
      `yt-dlp gagal ekstrak audio: ${result.stderr.split('\n').filter(Boolean).slice(-3).join(' ')}`,
      'ytdlp_audio_failed',
    );
  }

  const candidates = (await fs.readdir(outputDir))
    .filter((name) => /^audio\./i.test(name) && !/\.part$/i.test(name))
    .map((name) => path.join(outputDir, name));
  if (candidates.length === 0) {
    throw new HttpError(500, 'yt-dlp tidak menghasilkan file audio', 'ytdlp_audio_failed');
  }
  const audioFile = candidates
    .sort((a, b) => path.extname(b).localeCompare(path.extname(a)))
    .sort((a, b) => b.length - a.length)[0];
  return audioFile;
}

/**
 * Pilih jalur audio untuk transkripsi:
 * - YouTube: unduh dengan yt-dlp lalu proses lokal (tanpa stream URL ke ffmpeg)
 * - upload: file lokal
 * - url lain: tetap pakai stream, tapi hanya ffmpeg lokal
 */
export async function prepareSttAudio(
  project: Project,
  outputDir: string,
): Promise<{ file: string; kind: 'yt-dlp' | 'file' | 'remote' }> {
  const source = project.source;
  if (!source) throw new HttpError(404, 'Project belum punya sumber video', 'no_source');
  if (source.kind === 'upload') {
    return { file: source.origin, kind: 'file' };
  }
  if (source.kind === 'url') {
    // url lain: tetap ffmpeg lokal, tapi dengan stream (HTTP/remote) dulu
    return { file: source.origin, kind: 'remote' };
  }
  const audioFile = await downloadAudioWithYtDlp(source.origin, outputDir);
  return { file: audioFile, kind: 'yt-dlp' };
}

export async function resolvePlayback(project: Project): Promise<MediaInput> {
  const source = project.source;
  if (!source) throw new HttpError(404, 'Project belum punya sumber video', 'no_source');
  if (source.kind === 'upload') return { input: source.origin, kind: 'file' };
  if (source.kind === 'url') return { input: source.origin, kind: 'remote' };
  const cached = cachedStream(project.id);
  if (cached?.previewUrl) return { input: cached.previewUrl, headers: cached.headers, kind: 'remote' };
  const resolved = await resolveYoutube(source.origin);
  putStreamCache(project.id, resolved);
  if (!resolved.previewUrl) throw new HttpError(422, 'Stream preview tidak tersedia', 'no_preview');
  return { input: resolved.previewUrl, headers: resolved.headers, kind: 'remote' };
}

/** Audio terpisah untuk preview YouTube DASH (preview video-only). */
export async function resolvePreviewAudio(project: Project): Promise<MediaInput | null> {
  const source = project.source;
  if (!source) return null;
  if (source.previewAudio !== 'separate') return null;
  if (source.kind !== 'youtube') return null;
  const cached = cachedStream(project.id);
  if (cached?.audioUrl) return { input: cached.audioUrl, headers: cached.headers, kind: 'remote' };
  const resolved = await resolveYoutube(source.origin);
  putStreamCache(project.id, resolved);
  if (!resolved.audioUrl) return null;
  return { input: resolved.audioUrl, headers: resolved.headers, kind: 'remote' };
}

export async function resolveExportInputs(
  project: Project,
): Promise<{
  video: MediaInput;
  audio?: MediaInput;
  /** true = audio menempel di stream video (sumber lokal/direct/progressive). */
  embeddedAudio: boolean;
  durationSec: number;
  width: number;
  height: number;
}> {
  const source = project.source;
  if (!source) throw new HttpError(404, 'Project belum punya sumber video', 'no_source');
  if (source.kind === 'upload') {
    return {
      video: { input: source.origin, kind: 'file' },
      embeddedAudio: source.probe.audioCodec !== undefined ? Boolean(source.probe.audioCodec) : true,
      durationSec: source.durationSec,
      width: source.width,
      height: source.height,
    };
  }
  if (source.kind === 'url') {
    return {
      video: { input: source.origin, kind: 'remote' },
      embeddedAudio: source.probe.audioCodec !== undefined ? Boolean(source.probe.audioCodec) : true,
      durationSec: source.durationSec,
      width: source.width,
      height: source.height,
    };
  }
  const resolved = await resolveYoutube(source.origin);
  putStreamCache(project.id, resolved);
  const video = resolved.videoUrl ?? resolved.previewUrl;
  if (!video) throw new HttpError(422, 'Stream video tidak tersedia', 'no_stream');
  return {
    video: { input: video, headers: resolved.headers, kind: 'remote' },
    audio: resolved.audioUrl ? { input: resolved.audioUrl, headers: resolved.headers, kind: 'remote' } : undefined,
    embeddedAudio: !resolved.audioUrl,
    durationSec: resolved.durationSec,
    width: resolved.width,
    height: resolved.height,
  };
}

export async function downloadImage(url: string, output: string): Promise<boolean> {
  try {
    const response = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 RangkaiStudio' } });
    if (!response.ok) return false;
    const buffer = Buffer.from(await response.arrayBuffer());
    await fs.mkdir(path.dirname(output), { recursive: true });
    await fs.writeFile(output, buffer);
    return true;
  } catch {
    return false;
  }
}

export function originPath(source: Source): string {
  return source.origin;
}
