import { copyMedia, copyThumbnail } from '../copyMedia';
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import multer from 'multer';
import { UPLOADS_DIR } from '../config';
import { badRequest, notFound } from '../errors';
import {
  createProject,
  deleteProject,
  getProject,
  getRevision,
  listProjects,
  listRevisions,
  mustGetProject,
  mutateProject,
  projectDir,
  replaceProject,
  safeId,
  saveWithMerge,
} from '../store';
import { ingestSource } from '../ingest';
import { ProjectSchema } from '../../shared/project';

const router = express.Router();

const storage = multer.diskStorage({
  destination: (_req, _file, done) => done(null, UPLOADS_DIR),
  filename: (_req, file, done) => {
    const ext = (file.originalname.match(/\.[A-Za-z0-9]{1,6}$/)?.[0] || '.mp4').toLowerCase();
    done(null, `upload-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 4 * 1024 * 1024 * 1024 },
  fileFilter: (_req, file, done) => {
    if (!/^video\/|^audio\//.test(file.mimetype) && !/\.(mp4|mov|m4v|webm|mkv|avi|mp3|m4a|wav)$/i.test(file.originalname)) {
      done(badRequest('Format file tidak didukung'));
      return;
    }
    done(null, true);
  },
});

const brollStorage = multer.diskStorage({
  destination: (req, _file, done) => {
    try {
      const dir = path.join(projectDir(safeId(String(req.params.id))), 'broll');
      fs.mkdirSync(dir, { recursive: true });
      done(null, dir);
    } catch (error) {
      done(error as Error, '');
    }
  },
  filename: (_req, file, done) => {
    const ext = (file.originalname.match(/\.[A-Za-z0-9]{1,6}$/)?.[0] || '.bin').toLowerCase();
    done(null, `broll-${Date.now()}-${crypto.randomBytes(3).toString('hex')}${ext}`);
  },
});

const brollUpload = multer({
  storage: brollStorage,
  limits: { fileSize: 2 * 1024 * 1024 * 1024 },
  fileFilter: (_req, file, done) => {
    if (/^(image|video)\//.test(file.mimetype) || /\.(jpe?g|png|webp|gif|avif|mp4|webm|mov|m4v)$/i.test(file.originalname)) {
      done(null, true);
      return;
    }
    done(badRequest('B-roll harus berupa gambar atau video'));
  },
});

router.get('/', async (_req, res) => {
  res.json({ projects: await listProjects() });
});

router.post('/', async (req, res) => {
  const { name, aspectRatio, targetHeight } = req.body ?? {};
  const project = await createProject({
    name: String(name || 'Untitled').slice(0, 80),
    aspectRatio,
    targetHeight: Number(targetHeight) || 1080,
  });
  res.status(201).json({ project });
});

router.post('/import', async (req, res) => {
  const { url, path: filePath, name, aspectRatio, targetHeight } = req.body ?? {};
  if (!url && !filePath) throw badRequest('Isi URL video atau path file');
  const project = await createProject({
    name: String(name || 'Untitled').slice(0, 80),
    aspectRatio,
    targetHeight: Number(targetHeight) || 1080,
  });
  const result = await ingestSource(project.id, { url, filePath, title: name }).catch(async error => {
    await deleteProject(project.id);
    throw error;
  });
  res.status(201).json(result);
});

router.post('/import-upload', upload.single('file'), async (req, res) => {
  if (!req.file) throw badRequest('File tidak diterima');
  const name = String(req.body?.name || req.file.originalname).slice(0, 80);
  const filePath = req.file.path;
  let projectId: string | undefined;
  let result;
  try {
    const project = await createProject({
      name,
      aspectRatio: req.body?.aspectRatio,
      targetHeight: Number(req.body?.targetHeight) || 1080,
    });
    projectId = project.id;
    result = await ingestSource(project.id, { filePath, title: name });
  } catch (error) {
    await Promise.all([
      projectId ? deleteProject(projectId) : undefined,
      fsp.rm(filePath, { force: true }),
    ]);
    throw error;
  }
  res.status(201).json(result);
});

router.get('/:id/shorts', async (req, res) => {
  const parent = await mustGetProject(req.params.id);
  const all = await listProjects();
  const ids =
    parent.shortIds.length > 0
      ? new Set(parent.shortIds)
      : new Set(all.filter((project) => project.parentProjectId === parent.id).map((project) => project.id));
  const shorts = all
    .filter((project) => ids.has(project.id))
    .sort((a, b) => (a.shortIndex ?? 99) - (b.shortIndex ?? 99));
  res.json({ shorts });
});

router.get('/:id', async (req, res) => {
  const project = await getProject(req.params.id);
  if (!project) throw notFound('Project');
  res.json({ project, revisions: await listRevisions(project.id) });
});

/* ------------------------------ B-roll asset ----------------------------- */

router.post('/:id/broll-upload', brollUpload.single('file'), async (req, res) => {
  if (!req.file) throw badRequest('File B-roll tidak diterima');
  const id = safeId(String(req.params.id));
  const name = path.basename(req.file.filename);
  const isVideo =
    /^video\//.test(req.file.mimetype) || /\.(mp4|webm|mov|m4v)$/i.test(req.file.originalname);
  res.status(201).json({
    url: `/api/projects/${id}/broll/${encodeURIComponent(name)}`,
    media: isVideo ? 'video' : 'image',
    name,
    sizeBytes: req.file.size,
  });
});

router.get('/:id/broll/:file', async (req, res) => {
  const id = safeId(String(req.params.id));
  const name = path.basename(String(req.params.file));
  if (!/^[A-Za-z0-9._-]+$/.test(name)) throw badRequest('Nama file B-roll tidak valid');
  const full = path.join(projectDir(id), 'broll', name);
  let stat;
  try {
    stat = await fsp.stat(full);
  } catch {
    throw notFound('File B-roll');
  }
  const ext = path.extname(name).toLowerCase();
  const mime =
    ext === '.mp4'
      ? 'video/mp4'
      : ext === '.webm'
        ? 'video/webm'
        : ext === '.mov'
          ? 'video/quicktime'
          : ext === '.png'
            ? 'image/png'
            : ext === '.webp'
              ? 'image/webp'
              : ext === '.gif'
                ? 'image/gif'
                : 'image/jpeg';
  const range = req.headers.range;
  if (range) {
    const match = /bytes=(\d*)-(\d*)/.exec(range);
    if (match) {
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Number(match[2]) : stat.size - 1;
      if (start >= stat.size || end < start) {
        res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
        res.end();
        return;
      }
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Content-Length': end - start + 1,
        'Content-Type': mime,
        'Accept-Ranges': 'bytes',
      });
      fs.createReadStream(full, { start, end }).pipe(res);
      return;
    }
  }
  res.writeHead(200, {
    'Content-Length': stat.size,
    'Content-Type': mime,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-cache',
  });
  fs.createReadStream(full).pipe(res);
});

router.patch('/:id', async (req, res) => {
  const body = req.body ?? {};
  const incoming = ProjectSchema.safeParse(body.project);
  if (!incoming.success) {
    throw badRequest('State project tidak valid', incoming.error.issues);
  }
  const actor = body.actor === 'agent' ? 'agent' : 'human';
  const { project, merged, conflicts } = await saveWithMerge(
    req.params.id,
    incoming.data,
    {
      baseRevision: typeof body.baseRevision === 'number' ? body.baseRevision : null,
      force: Boolean(body.force),
      actor,
      action: String(body.action || 'state.updated').slice(0, 80),
      detail: String(body.detail || '').slice(0, 240),
    },
  );
  res.json({ project, meta: { merged, conflicts } });
});

router.delete('/:id', async (req, res) => {
  const parent = await mustGetProject(req.params.id);
  const children = (await listProjects()).filter(p => p.parentProjectId === parent.id);
  for (const child of children) {
    await mutateProject(child.id, async current => {
      await copyThumbnail(current.source, child.id);
      return { ...current, parentProjectId: undefined, shortIndex: undefined, suggestionId: undefined };
    }, { actor: 'human', action: 'short.detached' });
  }
  if (parent.parentProjectId && await getProject(parent.parentProjectId)) {
    await mutateProject(parent.parentProjectId, current => ({
      ...current, shortIds: current.shortIds.filter(id => id !== parent.id),
    }));
  }
  await deleteProject(parent.id);
  res.json({ ok: true });
});

router.post('/:id/duplicate', async (req, res) => {
  const original = await mustGetProject(req.params.id);
  const copy = await createProject({
    name: `${original.name} (copy)`.slice(0, 80),
    aspectRatio: original.aspectRatio,
    targetHeight: original.settings.targetHeight,
  });
  try {
    await copyMedia(original, copy.id);
    const project = await replaceProject(
      copy.id,
      {
        ...original,
        exports: [],
        shortIds: [],
        parentProjectId: undefined,
        shortIndex: undefined,
        suggestionId: undefined,
        name: copy.name,
        id: copy.id,
        revision: 1,
        createdAt: copy.createdAt,
        updatedAt: new Date().toISOString(),
        activity: original.activity.slice(0, 20),
      },
      { actor: 'human', action: 'project.duplicated', detail: original.id },
    );
    res.status(201).json({ project });
  } catch (error) {
    await deleteProject(copy.id);
    throw error;
  }
});

router.post('/:id/import', async (req, res) => {
  const { url, path: filePath, title } = req.body ?? {};
  const result = await ingestSource(req.params.id, { url, filePath, title });
  res.json(result);
});

router.post('/:id/upload', upload.single('file'), async (req, res) => {
  if (!req.file) throw badRequest('File tidak diterima');
  const result = await ingestSource(String(req.params.id), {
    filePath: req.file.path,
    title: req.body?.title,
  });
  res.json(result);
});

router.get('/:id/revisions', async (req, res) => {
  res.json({ revisions: await listRevisions(req.params.id) });
});

router.get('/:id/revisions/:revision', async (req, res) => {
  res.json({ project: await getRevision(String(req.params.id), Number(req.params.revision)) });
});

router.post('/:id/revisions/:revision/restore', async (req, res) => {
  const snapshot = await getRevision(req.params.id, Number(req.params.revision));
  const project = await mutateProject(
    req.params.id,
    () => snapshot,
    { actor: 'human', action: 'state.restored', detail: `revisi ${req.params.revision}` },
  );
  res.json({ project });
});

export default router;
