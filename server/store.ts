import fs from 'node:fs/promises';
import path from 'node:path';
import { PROJECTS_DIR, WORK_DIR } from './config';
import { HttpError, notFound } from './errors';
import {
  Project,
  ProjectSchema,
  makeDefaultProject,
  normalizeProject,
  summarize,
  withActivity,
  type Activity,
  type ProjectSummary,
} from '../shared/project';

const locks = new Map<string, Promise<unknown>>();
const MAX_REVISIONS = 40;

export function safeId(id: string): string {
  if (!/^[A-Za-z0-9_-]{3,80}$/.test(id)) throw new HttpError(400, 'ID project tidak valid', 'bad_id');
  return id;
}

export function projectDir(id: string): string {
  return path.join(PROJECTS_DIR, safeId(id));
}

const projectFile = (id: string) => path.join(projectDir(id), 'project.json');
const revisionsDir = (id: string) => path.join(projectDir(id), 'revisions');

async function withLock<T>(id: string, task: () => Promise<T>): Promise<T> {
  const previous = locks.get(id) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chain = previous.then(() => current);
  locks.set(id, chain);
  try {
    await previous;
    return await task();
  } finally {
    release();
    if (locks.get(id) === chain) locks.delete(id);
  }
}

async function writeJsonAtomic(file: string, value: unknown): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(value, null, 2), 'utf8');
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      await fs.rename(tmp, file);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (attempt === 3) {
        // Windows: rename bisa EPERM/EBUSY bila file sedang dibuka antivirus
        // atau proses lain. Fallback copy-to-temp lalu replace.
        await fs.copyFile(tmp, file);
        await fs.unlink(tmp).catch(() => undefined);
        return;
      }
      if (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES') throw error;
      await new Promise((resolve) => setTimeout(resolve, 80 * (attempt + 1)));
    }
  }
}

export async function readProjectUnsafe(id: string): Promise<Project> {
  let raw: string;
  try {
    raw = await fs.readFile(projectFile(id), 'utf8');
  } catch {
    throw notFound('Project');
  }
  const parsedJson = JSON.parse(raw) as Record<string, unknown> & {
    source?: {
      kind?: string;
      previewAudio?: string;
      stream?: { previewUrl?: string; videoUrl?: string; audioUrl?: string };
    };
  };
  // Migrasi project lama: infer apakah audio preview menempel atau terpisah.
  if (parsedJson.source?.kind === 'youtube' && !parsedJson.source.previewAudio) {
    const stream = parsedJson.source.stream ?? {};
    parsedJson.source.previewAudio =
      stream.audioUrl && stream.previewUrl && stream.previewUrl === stream.videoUrl ? 'separate' : 'embedded';
  }
  const parsed = ProjectSchema.safeParse(parsedJson);
  if (!parsed.success) {
    throw new HttpError(500, 'Project state rusak / tidak sesuai skema', 'invalid_state', parsed.error.issues);
  }
  return parsed.data;
}

export async function getProject(id: string): Promise<Project | null> {
  try {
    return await readProjectUnsafe(id);
  } catch (error) {
    if (error instanceof HttpError && error.status === 404) return null;
    throw error;
  }
}

export async function mustGetProject(id: string): Promise<Project> {
  return readProjectUnsafe(id);
}

export async function listProjects(): Promise<ProjectSummary[]> {
  await fs.mkdir(PROJECTS_DIR, { recursive: true });
  const entries = await fs.readdir(PROJECTS_DIR, { withFileTypes: true });
  const projects: Project[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    try {
      projects.push(await readProjectUnsafe(entry.name));
    } catch {
      // project rusak / sedang ditulis: lewati
    }
  }
  return projects.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(summarize);
}

export async function createProject(input: {
  name: string;
  aspectRatio?: Project['aspectRatio'];
  targetHeight?: number;
  id?: string;
}): Promise<Project> {
  const now = Date.now().toString(36);
  const base = (input.name || 'Untitled')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  const id = input.id ?? `${base || 'project'}-${now}`;
  const project = makeDefaultProject({
    id,
    name: input.name || 'Untitled',
    aspectRatio: input.aspectRatio,
    targetHeight: input.targetHeight,
  });
  await writeJsonAtomic(projectFile(id), project);
  await writeJsonAtomic(path.join(revisionsDir(id), `${project.revision}.json`), project);
  return project;
}

export type MutationOptions = {
  actor?: Activity['actor'];
  action?: string;
  detail?: string;
  /** Revisi yang dipegang klien; null/undefined = paksa tulis versi terbaru. */
  baseRevision?: number | null;
  force?: boolean;
};

export async function mutateProject(
  id: string,
  recipe: (current: Project) => Project | Promise<Project>,
  options: MutationOptions = {},
): Promise<Project> {
  return withLock(id, async () => {
    const current = await readProjectUnsafe(id);
    if (
      !options.force &&
      typeof options.baseRevision === 'number' &&
      options.baseRevision !== current.revision
    ) {
      throw new HttpError(409, 'State sudah berubah (revisi lain menang)', 'revision_conflict', {
        project: current,
      });
    }
    const draft = await recipe(structuredClone(current));
    let next: Project = normalizeProject({
      ...draft,
      id: current.id,
      createdAt: current.createdAt,
      revision: current.revision + 1,
      updatedAt: new Date().toISOString(),
    });
    if (options.action) {
      next = withActivity(next, options.actor ?? 'human', options.action, options.detail ?? '');
    }
    const validated = ProjectSchema.parse(next);
    await writeJsonAtomic(path.join(revisionsDir(id), `${validated.revision}.json`), validated);
    await writeJsonAtomic(projectFile(id), validated);
    await pruneRevisions(id);
    return validated;
  });
}

export async function replaceProject(id: string, next: Project, options: MutationOptions = {}): Promise<Project> {
  return mutateProject(id, () => next, options);
}

const MERGE_KEYS = [
  'name',
  'fps',
  'width',
  'height',
  'aspectRatio',
  'source',
  'tracks',
  'transcript',
  'captionStyle',
  'suggestions',
  'settings',
] as const;

/**
 * Simpan perubahan dari klien yang mungkin tertinggal beberapa revisi
 * (mis. AI agent menulis transkrip saat manusia menggeser klip).
 * Perubahan dihitung per top-level key terhadap snapshot baseRevision,
 * lalu diterapkan pada state terbaru. Key yang bentrok memakai versi klien.
 */
export async function saveWithMerge(
  id: string,
  incoming: Project,
  options: { baseRevision?: number | null; force?: boolean; actor?: Activity['actor']; action?: string; detail?: string },
): Promise<{ project: Project; merged: boolean; conflicts: string[] }> {
  const current = await readProjectUnsafe(id);
  const base = typeof options.baseRevision === 'number' ? options.baseRevision : null;
  if (options.force || base === null || base === current.revision) {
    const project = await mutateProject(id, () => incoming, {
      ...options,
      baseRevision: null,
      force: true,
    });
    return { project, merged: false, conflicts: [] };
  }

  let snapshot: Project | null = null;
  try {
    snapshot = await getRevision(id, base);
  } catch {
    snapshot = null;
  }
  if (!snapshot) {
    throw new HttpError(409, 'Revisi dasar tidak ditemukan; muat ulang state terbaru.', 'revision_conflict', {
      project: current,
    });
  }

  const conflicts: string[] = [];
  const merged = structuredClone(current) as unknown as Record<string, unknown>;
  for (const key of MERGE_KEYS) {
    const baseValue = JSON.stringify((snapshot as unknown as Record<string, unknown>)[key]);
    const incomingValue = JSON.stringify((incoming as unknown as Record<string, unknown>)[key]);
    const currentValue = JSON.stringify((current as unknown as Record<string, unknown>)[key]);
    if (incomingValue === baseValue) continue;
    if (currentValue !== baseValue) conflicts.push(key);
    merged[key] = (incoming as unknown as Record<string, unknown>)[key];
  }
  merged.activity = current.activity;
  merged.exports = mergeExports(current.exports, incoming.exports);

  const project = await mutateProject(id, () => merged as unknown as Project, {
    ...options,
    baseRevision: null,
    force: true,
  });
  return { project, merged: true, conflicts };
}

function mergeExports(current: Project['exports'], incoming: Project['exports']): Project['exports'] {
  const map = new Map(current.map((item) => [item.id, item]));
  for (const item of incoming) map.set(item.id, item);
  return [...map.values()].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 30);
}

async function pruneRevisions(id: string): Promise<void> {
  try {
    const dir = revisionsDir(id);
    const files = (await fs.readdir(dir))
      .filter((name) => /^\d+\.json$/.test(name))
      .map((name) => ({ name, revision: Number(name.replace('.json', '')) }))
      .sort((a, b) => b.revision - a.revision);
    for (const file of files.slice(MAX_REVISIONS)) {
      await fs.unlink(path.join(dir, file.name)).catch(() => undefined);
    }
  } catch {
    // best effort
  }
}

export async function listRevisions(id: string): Promise<{ revision: number; updatedAt: string }[]> {
  const dir = revisionsDir(id);
  const files = (await fs.readdir(dir).catch(() => [] as string[])).filter((name) => /^\d+\.json$/.test(name));
  const result: { revision: number; updatedAt: string }[] = [];
  for (const name of files) {
    try {
      const raw = JSON.parse(await fs.readFile(path.join(dir, name), 'utf8')) as Project;
      result.push({ revision: Number(name.replace('.json', '')), updatedAt: raw.updatedAt });
    } catch {
      // skip
    }
  }
  return result.sort((a, b) => b.revision - a.revision);
}

export async function getRevision(id: string, revision: number): Promise<Project> {
  const file = path.join(revisionsDir(id), `${revision}.json`);
  try {
    return ProjectSchema.parse(JSON.parse(await fs.readFile(file, 'utf8')));
  } catch {
    throw notFound(`Revisi ${revision}`);
  }
}

export async function deleteProject(id: string): Promise<void> {
  await fs.rm(projectDir(id), { recursive: true, force: true });
  await fs.rm(path.join(WORK_DIR, safeId(id)), { recursive: true, force: true }).catch(() => undefined);
}
