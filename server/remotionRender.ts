import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { bundle } from '@remotion/bundler';
import { ensureBrowser, renderMedia, selectComposition } from '@remotion/renderer';
import { FFMPEG, RENDER_PREFIX, HOST, PORT, ROOT } from './config';
import { probeMedia, runProcess } from './media';
import { projectExportsDir } from './paths';
import { buildSrt } from './captions';
import type { Project } from '../shared/project';

const COMPOSITION_ID = 'RangkaiVideo';

export type RemotionRenderResult = {
  file: string;
  width: number;
  height: number;
  durationFrames: number;
};

let bundlePromise: Promise<string> | null = null;
const browserExecutable = process.env.RANGKAI_BROWSER || [
  path.join(process.env.ProgramFiles || '', 'Google/Chrome/Application/chrome.exe'),
  path.join(process.env['ProgramFiles(x86)'] || '', 'Microsoft/Edge/Application/msedge.exe'),
].find(file => path.isAbsolute(file) && existsSync(file)) || null;
let browserPromise: Promise<unknown> | null = null;

const slug = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32) || 'rangkai';

const stamp = (): string => {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
};

function baseUrl(): string {
  const host = !HOST || HOST === '0.0.0.0' || HOST === '::' ? '127.0.0.1' : HOST;
  return `http://${host}:${PORT}${RENDER_PREFIX}`;
}

export async function getRenderBundle(): Promise<string> {
  if (!bundlePromise) {
    bundlePromise = bundle({
      entryPoint: path.join(ROOT, 'src/remotion/entry.tsx'),
      onProgress: () => undefined,
    }).catch((error) => {
      bundlePromise = null;
      throw error;
    });
  }
  return bundlePromise;
}

export async function ensureChrome(): Promise<void> {
  if (!browserPromise) {
    browserPromise = ensureBrowser({ browserExecutable }).catch((error) => {
      browserPromise = null;
      throw error;
    });
  }
  await browserPromise;
}

/** State for render: buang data besar yang tidak dipakai komposisi. */
function compactState(project: Project): Project {
  return {
    ...project,
    transcript: { ...project.transcript, words: [], segments: [] },
    suggestions: [],
    activity: [],
    exports: [],
  };
}

export async function renderRemotion(
  project: Project,
  options: { normalizeLoudness: boolean },
  onProgress: (value: number, message: string) => void,
  log: (line: string) => void,
): Promise<RemotionRenderResult> {
  if (project.durationInFrames < 1) throw new Error('Timeline kosong');
  onProgress(0.01, 'Menyiapkan Chromium Remotion');
  log(browserExecutable ? 'Menggunakan browser lokal' : 'Menyiapkan browser Remotion');
  await ensureChrome();

  onProgress(0.03, 'Bundling komposisi Remotion');
  const serveUrl = await getRenderBundle();
  const inputProps = { state: compactState(project), baseUrl: baseUrl() };

  log('Menghitung metadata komposisi dari state');
  const composition = await selectComposition({
    browserExecutable,
    serveUrl,
    id: COMPOSITION_ID,
    inputProps,
  });
  log(
    `Render ${composition.width}x${composition.height} @ ${composition.fps}fps · ${composition.durationInFrames} frame`,
  );

  const finalDir = projectExportsDir(project.id);
  await fs.mkdir(finalDir, { recursive: true });
  const baseName = `rangkai-${slug(project.name)}-${stamp()}`;
  const rawPath = path.join(finalDir, `${baseName}-render.mp4`);
  const finalFile = `${baseName}.mp4`;
  const finalPath = path.join(finalDir, finalFile);

  await renderMedia({
    composition,
    browserExecutable,
    serveUrl,
    codec: 'h264',
    audioCodec: 'aac',
    outputLocation: rawPath,
    inputProps,
    concurrency: 1, 
    crf: 18,
    imageFormat: 'jpeg',
    muted: false,
    onBrowserLog: (logEntry) => {
      if (logEntry.type === 'error') log(`[browser] ${logEntry.text.slice(0, 240)}`);
    },
    onProgress: ({ progress }) => {
      onProgress(0.05 + progress * 0.9, 'Merender komposisi (sama dengan preview)');
    },
  });

  let audioCodec = '';
  try {
    audioCodec = (await probeMedia(rawPath)).audioCodec;
  } catch {
    audioCodec = '';
  }

  if (options.normalizeLoudness && audioCodec) {
    onProgress(0.96, 'Normalisasi audio -14 LUFS');
    const normalized = path.join(finalDir, `${baseName}-norm.mp4`);
    const result = await runProcess(
      FFMPEG,
      [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        rawPath,
        '-c:v',
        'copy',
        '-af',
        `loudnorm=I=${project.settings.loudnessTarget}:TP=-1.5:LRA=11`,
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-movflags',
        '+faststart',
        normalized,
      ],
      { timeoutMs: 30 * 60_000 },
    );
    if (result.code !== 0) {
      log(`Loudnorm gagal, memakai audio render asli: ${result.stderr.slice(-200)}`);
      await fs.rename(rawPath, finalPath);
    } else {
      await fs.rename(normalized, finalPath);
      await fs.unlink(rawPath).catch(() => undefined);
    }
  } else {
    await fs.rename(rawPath, finalPath);
  }

  await fs.writeFile(
    path.join(finalDir, finalFile.replace(/\.mp4$/, '.srt')),
    buildSrt(project),
    'utf8',
  );

  return {
    file: finalFile,
    width: composition.width,
    height: composition.height,
    durationFrames: composition.durationInFrames,
  };
}

