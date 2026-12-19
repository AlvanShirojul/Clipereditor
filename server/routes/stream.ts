import express from 'express';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { Readable } from 'node:stream';
import { mustGetProject } from '../store';
import { resolvePlayback, resolvePreviewAudio, type MediaInput } from '../media';
import { badRequest, notFound } from '../errors';

const router = express.Router();

async function serveLocal(req: express.Request, res: express.Response, file: string): Promise<void> {
  const stat = await fsp.stat(file);
  const total = stat.size;
  const range = req.headers.range;
  const mime = file.toLowerCase().endsWith('.webm') ? 'video/webm' : 'video/mp4';

  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (match && (match[1] || match[2])) {
      const start = match[1] ? Number(match[1]) : Math.max(0, total - Number(match[2]));
      const end = match[1] && match[2] ? Math.min(total - 1, Number(match[2])) : total - 1;
      if (start >= total || end < start) {
        res.writeHead(416, { 'Content-Range': `bytes */${total}` });
        res.end();
        return;
      }
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': end - start + 1,
        'Content-Type': mime,
        'Cache-Control': 'no-store',
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      fs.createReadStream(file, { start, end }).pipe(res);
      return;
    }
  }

  res.writeHead(200, {
    'Content-Length': total,
    'Content-Type': mime,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(file).pipe(res);
}

async function proxyRemote(
  req: express.Request,
  res: express.Response,
  media: MediaInput,
  fallbackType: string,
): Promise<void> {
  const headers: Record<string, string> = {
    ...(media.headers ?? {}),
    'Accept-Encoding': 'identity',
  };
  if (req.headers.range) headers.Range = req.headers.range;
  if (!headers['User-Agent']) headers['User-Agent'] = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60_000);
  res.once('close', () => controller.abort());
  let upstream: Response;
  try {
    upstream = await fetch(media.input, { headers, signal: controller.signal, redirect: 'follow' });
  } finally {
    clearTimeout(timeout);
  }

  if (!upstream.ok) {
    await upstream.body?.cancel().catch(() => undefined);
    res.status(upstream.status === 403 ? 403 : 502).json({
      error: 'stream_failed',
      message: `Sumber menolak stream (HTTP ${upstream.status}). Coba import ulang.`,
    });
    return;
  }

  res.status(upstream.status);
  const pass = ['content-length', 'content-range', 'content-type', 'accept-ranges', 'etag', 'last-modified'];
  for (const key of pass) {
    const value = upstream.headers.get(key);
    if (value) res.setHeader(key, value);
  }
  if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', fallbackType);
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'HEAD' || !upstream.body) {
    await upstream.body?.cancel().catch(() => undefined);
    res.end();
    return;
  }

  const stream = Readable.fromWeb(upstream.body as unknown as import('node:stream/web').ReadableStream);
  const cleanup = () => {
    stream.destroy();
    upstream.body?.cancel().catch(() => undefined);
  };
  res.on('close', cleanup);
  stream.on('error', () => {
    if (!res.headersSent) res.status(502);
    res.end();
  });
  stream.pipe(res);
}

async function handleStream(req: express.Request, res: express.Response): Promise<void> {
  const project = await mustGetProject(String(req.params.id));
  if (!project.source) throw notFound('Sumber video');
  const media = await resolvePlayback(project);
  if (media.kind === 'file') {
    await serveLocal(req, res, media.input);
    return;
  }
  await proxyRemote(req, res, media, 'video/mp4');
}

async function handleAudioStream(req: express.Request, res: express.Response): Promise<void> {
  const project = await mustGetProject(String(req.params.id));
  if (!project.source) throw notFound('Sumber video');
  const media = await resolvePreviewAudio(project);
  if (!media) throw notFound('Track audio preview');
  if (media.kind === 'file') {
    await serveLocal(req, res, media.input);
    return;
  }
  await proxyRemote(req, res, media, 'audio/mp4');
}

router.get('/projects/:id/stream', handleStream);
router.head('/projects/:id/stream', handleStream);
router.get('/projects/:id/audio', handleAudioStream);
router.head('/projects/:id/audio', handleAudioStream);

router.get('/projects/:id/download', async (req, res) => {
  const project = await mustGetProject(String(req.params.id));
  if (!project.source) throw notFound('Sumber video');
  if (project.source.kind !== 'upload') throw badRequest('Download langsung hanya untuk file lokal');
  res.download(project.source.origin);
});

export default router;
