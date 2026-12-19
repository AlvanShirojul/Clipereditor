import { spawn } from 'node:child_process';
import { SFX_LIBRARY } from '../shared/sfx';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { MulterError } from 'multer';
import { RENDER_PREFIX, DATA_DIR, HOST, IS_PROD, PORT, ROOT, ensureDataDirs } from './config';
import { HttpError } from './errors';
import { addLog, requestLogger } from './logger';
import projectsRouter from './routes/projects';
import streamRouter from './routes/stream';
import systemRouter from './routes/system';
import aiRouter from './routes/ai';

ensureDataDirs();

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('X-Frame-Options', 'DENY');
  // The headless renderer loads media from its own temporary origin.
  const renderMedia = ['GET', 'HEAD'].includes(req.method) &&
    req.path.startsWith(RENDER_PREFIX + '/') &&
    (SFX_LIBRARY.some(item => req.path === RENDER_PREFIX + item.file) ||
     /^\/api\/projects\/[\w-]+\/(stream|audio|broll\/[\w.-]+)$/.test(req.path.slice(RENDER_PREFIX.length)));
  if (renderMedia) {
    req.url = req.url.slice(RENDER_PREFIX.length);
    req.originalUrl = req.url;
  }
  if (IS_PROD && HOST === '127.0.0.1') {
    const hosts = ['127.0.0.1', 'localhost'].map(name => name + ':' + PORT);
    const origin = req.get('origin');
    if (!hosts.includes(req.get('host') || '') ||
        (!renderMedia && origin && origin !== 'http://' + req.get('host')) ||
        (!renderMedia && req.get('sec-fetch-site') === 'cross-site')) {
      res.status(403).json({ error: 'forbidden', message: 'Akses lintas situs ditolak' });
      return;
    }
  }
  next();
});
app.get('/api/health', (_req, res) => {
  res.json({ service: 'rangkai', ready: true });
});
app.use(express.json({ limit: '30mb' }));
app.use(requestLogger);

app.use('/api', systemRouter);
app.use('/api', aiRouter);
app.use('/api', streamRouter);
app.use('/api/projects', projectsRouter);

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'not_found', message: 'Endpoint API tidak ditemukan' });
});

async function start(): Promise<void> {
  if (IS_PROD) {
    const dist = path.join(ROOT, 'dist');
    if (!fs.existsSync(path.join(dist, 'index.html'))) {
      console.error('Build belum ada. Jalankan `npm run build` dulu.');
      process.exit(1);
    }
    app.use(express.static(dist));
    app.use((_req, res) => {
      res.sendFile(path.join(dist, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      root: ROOT,
      server: { middlewareMode: true },
      appType: 'custom',
    });
    app.use(vite.middlewares);
    app.use(async (req, res, next) => {
      if (req.method !== 'GET') return next();
      try {
        const template = await fs.promises.readFile(path.join(ROOT, 'index.html'), 'utf8');
        const html = await vite.transformIndexHtml(req.originalUrl, template);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
      } catch (error) {
        next(error);
      }
    });
  }

  app.use((error: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    if (res.headersSent) return _next(error);
    if (error instanceof MulterError) {
      res.status(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({
        error: error.code, message: 'Periksa ukuran dan kolom berkas unggahan.'
      });
      return;
    }
    if (error instanceof Error && 'type' in error &&
        (error.type === 'entity.parse.failed' || error.type === 'entity.too.large')) {
      const large = error.type === 'entity.too.large';
      res.status(large ? 413 : 400).json({ message: large ? 'Data terlalu besar' : 'JSON tidak valid' });
      return;
    }
    const status = error instanceof HttpError ? error.status : 500;
    const message =
      error instanceof HttpError ? error.message : error instanceof Error ? error.message : 'Terjadi kesalahan';
    const requestId = (req as express.Request & { requestId?: string }).requestId;
    if (!IS_PROD && status >= 500) console.error('[rangkai]', error);
    addLog({
      level: status >= 500 ? 'error' : 'warn',
      scope: 'api',
      message: `${req.method} ${req.originalUrl} → ${message}`,
      detail: {
        status,
        code: error instanceof HttpError ? error.code : 'internal_error',
        ...(error instanceof HttpError && error.payload ? { payload: error.payload } : {}),
      },
      stack: error instanceof Error ? error.stack : undefined,
      requestId,
    });
    res.status(status).json({
      error: error instanceof HttpError ? error.code : 'internal_error',
      message: IS_PROD && status >= 500 && !(error instanceof HttpError) ? 'Kesalahan server. Periksa log lokal.' : message,
      requestId,
      ...(error instanceof HttpError && error.payload ? { details: error.payload } : {}),
    });
  });

  const server = app.listen(PORT, HOST, () => {
    const url = `http://${HOST}:${PORT}`;
    if (process.platform === 'win32' && HOST === '127.0.0.1' && process.env.RANGKAI_OPEN === '1') {
      const opener = spawn('explorer.exe', [url], { windowsHide: true, stdio: 'ignore' });
      opener.on('error', () => console.warn('Buka ' + url + ' di browser.'));
      opener.unref();
    }
    console.log(`\n  Rangkai Studio siap di ${url}\n  Data: ${DATA_DIR}\n  Mode: ${IS_PROD ? 'production' : 'development'}\n`);
  });
  server.once('error', (error: NodeJS.ErrnoException) => {
    console.error(error.code === 'EADDRINUSE'
      ? 'Port ' + PORT + ' sedang dipakai. Tutup sesi lain atau pilih PORT berbeda.'
      : 'Server gagal berjalan (' + error.code + ').');
    process.exit(1);
  });
}

start().catch((error) => {
  console.error(error);
  process.exit(1);
});

