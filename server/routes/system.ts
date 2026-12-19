import express from 'express';
import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { getJob, listJobs, subscribeJob } from '../jobs';
import { badRequest, notFound } from '../errors';
import { PROJECTS_DIR } from '../paths';
import { safeId } from '../store';
import { addLog, clearLogBuffer, recentLogs, type LogLevel } from '../logger';
import { listSkills, loadSkill } from '../skills';

const router = express.Router();

router.get('/jobs/:id', (req, res) => {
  const job = getJob(req.params.id);
  if (!job) throw notFound('Job');
  res.json({ job });
});

router.get('/projects/:id/jobs', (req, res) => {
  res.json({ jobs: listJobs(req.params.id) });
});

router.get('/jobs/:id/events', (req, res) => {
  const job = getJob(req.params.id);
  if (!job) throw notFound('Job');

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  const send = (payload: unknown) => {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };
  send({ type: 'snapshot', job });

  // Job sudah selesai sebelum SSE tersambung (pipeline bisa sangat cepat).
  // Tanpa ini, EventSource menggantung dan UI tidak pernah menerima "end".
  if (job.status === 'done' || job.status === 'error' || job.status === 'cancelled') {
    res.write('event: end\ndata: {}\n\n');
    res.end();
    return;
  }

  let closed = false;
  const cleanup = () => {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    unsubscribe();
  };
  const unsubscribe = subscribeJob(job.id, (next) => {
    send({ type: 'update', job: next });
    if (next.status === 'done' || next.status === 'error' || next.status === 'cancelled') {
      res.write('event: end\ndata: {}\n\n');
      cleanup();
      res.end();
    }
  });
  const heartbeat = setInterval(() => res.write(': ping\n\n'), 15_000);
  req.on('close', cleanup);
});

router.get('/projects/:id/thumb', async (req, res) => {
  const file = path.join(PROJECTS_DIR, safeId(String(req.params.id)), 'thumb.jpg');
  try {
    const stat = await fs.stat(file);
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Content-Length', String(stat.size));
    res.setHeader('Cache-Control', 'no-cache');
    res.end(await fs.readFile(file));
  } catch {
    throw notFound('Thumbnail');
  }
});

router.get('/exports/:projectId/:file', async (req, res) => {
  const { projectId, file } = req.params;
  if (!/^[A-Za-z0-9._-]+\.(mp4|mov|webm|srt|ass)$/.test(file)) throw badRequest('Nama file tidak valid');
  const full = path.join(PROJECTS_DIR, projectId, 'exports', file);
  let stat;
  try {
    stat = await fs.stat(full);
  } catch {
    throw notFound('File export');
  }
  const lower = file.toLowerCase();
  const contentType = lower.endsWith('.mp4')
    ? 'video/mp4'
    : lower.endsWith('.webm')
      ? 'video/webm'
      : 'text/plain; charset=utf-8';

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
        'Accept-Ranges': 'bytes',
        'Content-Length': end - start + 1,
        'Content-Type': contentType,
      });
      createReadStream(full, { start, end }).pipe(res);
      return;
    }
  }
  res.writeHead(200, {
    'Content-Length': stat.size,
    'Content-Type': contentType,
    'Content-Disposition': `inline; filename="${file}"`,
    'Accept-Ranges': 'bytes',
  });
  createReadStream(full).pipe(res);
});

router.get('/health', (_req, res) => {
  res.json({ ok: true, at: new Date().toISOString() });
});

router.get('/skills', async (_req, res) => {
  res.json({ skills: await listSkills() });
});

router.get('/skills/:id', async (req, res) => {
  const skill = await loadSkill(String(req.params.id));
  if (!skill) throw notFound('Skill');
  res.json(skill);
});

router.get('/logs', (req, res) => {
  const limit = Math.min(300, Math.max(1, Number(req.query.limit) || 150));
  const level = ['debug', 'info', 'warn', 'error'].includes(String(req.query.level))
    ? (String(req.query.level) as LogLevel)
    : undefined;
  res.json({ logs: recentLogs(limit, level) });
});

router.delete('/logs', (_req, res) => {
  clearLogBuffer();
  res.json({ ok: true });
});

router.post('/logs', (req, res) => {
  const body = req.body ?? {};
  const level = ['debug', 'info', 'warn', 'error'].includes(body.level) ? (body.level as LogLevel) : 'info';
  const message = String(body.message || 'client log').slice(0, 600);
  const detail = body.detail === undefined ? undefined : body.detail;
  const stack = typeof body.stack === 'string' ? body.stack.slice(0, 4000) : undefined;
  addLog({
    level,
    scope: 'client',
    message,
    detail: {
      ...(detail && typeof detail === 'object' ? detail : { value: detail }),
      url: String(body.url || '').slice(0, 500),
    },
    stack,
    projectId: typeof body.projectId === 'string' ? body.projectId.slice(0, 80) : undefined,
  });
  res.status(202).json({ ok: true });
});

export default router;
