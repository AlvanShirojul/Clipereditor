import fs from 'node:fs/promises';
import path from 'node:path';
import { TOOLS_DIR } from './config';

export type WhisperSetup = { binary?: string; model?: string; models: string[] };

let cache: { at: number; setup: WhisperSetup } | null = null;

async function exists(file: string): Promise<boolean> {
  return fs
    .access(file)
    .then(() => true)
    .catch(() => false);
}

async function collect(dir: string, depth = 0): Promise<string[]> {
  if (depth > 2) return [];
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const files: string[] = [];
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) files.push(...(await collect(full, depth + 1)));
      else files.push(full);
    }
    return files;
  } catch {
    return [];
  }
}

export async function findWhisper(force = false): Promise<WhisperSetup> {
  if (!force && cache && Date.now() - cache.at < 20_000) return cache.setup;
  const root = path.join(TOOLS_DIR, 'whisper');
  const files = await collect(root);
  const exeNames = process.platform === 'win32' ? ['whisper-cli.exe', 'main.exe', 'whisper.exe'] : ['whisper-cli', 'main', 'whisper'];
  let binary: string | undefined;
  for (const name of exeNames) {
    const found = files.find((file) => path.basename(file).toLowerCase() === name);
    if (found) {
      binary = found;
      break;
    }
  }
  const models = files.filter((file) => file.toLowerCase().endsWith('.bin') && !file.includes('for-tests'));
  models.sort((a, b) => {
    const weight = (file: string) => {
      const name = path.basename(file).toLowerCase();
      if (name.includes('small')) return 0;
      if (name.includes('base')) return 1;
      if (name.includes('medium')) return 2;
      if (name.includes('tiny')) return 3;
      return 4;
    };
    return weight(a) - weight(b);
  });
  const setup: WhisperSetup = { binary, model: models[0], models };
  cache = { at: Date.now(), setup };
  return setup;
}

export async function whisperReady(): Promise<boolean> {
  const setup = await findWhisper();
  return Boolean(setup.binary && setup.model);
}

export async function fileExists(file: string): Promise<boolean> {
  return exists(file);
}
