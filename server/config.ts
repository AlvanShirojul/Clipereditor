import { randomUUID } from 'node:crypto';
export const RENDER_PREFIX = '/render/' + randomUUID();
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import 'dotenv/config';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = process.env.RANGKAI_DATA_DIR
  ? path.resolve(process.env.RANGKAI_DATA_DIR)
  : path.join(ROOT, 'data');
export const PROJECTS_DIR = path.join(DATA_DIR, 'projects');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
export const WORK_DIR = path.join(DATA_DIR, 'work');
export const EXPORTS_DIR = path.join(DATA_DIR, 'exports');
export const LOGS_DIR = path.join(DATA_DIR, 'logs');
export const TOOLS_DIR = path.join(ROOT, 'tools');
export const WHISPER_DIR = path.join(TOOLS_DIR, 'whisper');

export const PORT = Number(process.env.PORT || 5173);
export const HOST = process.env.HOST || '127.0.0.1';
export const IS_PROD = process.env.NODE_ENV === 'production';

export function ensureDataDirs(): void {
  for (const dir of [DATA_DIR, PROJECTS_DIR, UPLOADS_DIR, WORK_DIR, EXPORTS_DIR, LOGS_DIR]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function workDir(...parts: string[]): string {
  const dir = path.join(WORK_DIR, ...parts);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';
export const FFPROBE = process.env.FFPROBE_PATH || 'ffprobe';
