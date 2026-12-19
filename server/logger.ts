import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { LOGS_DIR } from './config';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export type LogScope = 'http' | 'api' | 'job' | 'stt' | 'llm' | 'media' | 'export' | 'client' | 'system';

export type LogEntry = {
  id: string;
  at: string;
  level: LogLevel;
  scope: LogScope;
  message: string;
  detail?: unknown;
  stack?: string;
  requestId?: string;
  projectId?: string;
};

const MAX_BUFFER = 500;
const buffer: LogEntry[] = [];
let writeChain: Promise<void> = Promise.resolve();

const fileForToday = (): string =>
  path.join(LOGS_DIR, `${new Date().toISOString().slice(0, 10)}.jsonl`);

export function addLog(input: {
  level: LogLevel;
  scope: LogScope;
  message: string;
  detail?: unknown;
  stack?: string;
  requestId?: string;
  projectId?: string;
}): LogEntry {
  const clean = (value: string) => value
    .replace(/(https?:\/\/[^\s?]+)\?[^\s]*/gi,'$1?[redacted]')
    .replace(/(Bearer\s+)\S+/gi,'$1[redacted]');
  const entry: LogEntry = {
    id: crypto.randomUUID().slice(0, 12),
    at: new Date().toISOString(),
    ...input,
    message: clean(input.message).slice(0, 1000),
    stack: input.stack && clean(input.stack),
    detail: input.detail == null ? undefined : JSON.parse(JSON.stringify(input.detail, (key, value) =>
      /authorization|password|token|cookie|apiKey|groqKey|geminiKey|openaiKey/i.test(key)
        ? '[redacted]' : typeof value === 'string' ? clean(value) : value) ?? 'null'),
  };
  buffer.push(entry);
  if (buffer.length > MAX_BUFFER) buffer.splice(0, buffer.length - MAX_BUFFER);

  const prefix = `[${entry.at}] ${entry.level.toUpperCase().padEnd(5)} ${entry.scope.padEnd(6)}`;
  if (entry.level === 'error') console.error(prefix, entry.message, entry.detail ?? '');
  else if (entry.level === 'warn') console.warn(prefix, entry.message, entry.detail ?? '');
  else console.log(prefix, entry.message);

  const line = `${JSON.stringify(entry)}\n`;
  writeChain = writeChain
    .then(() => fs.mkdir(LOGS_DIR, { recursive: true }))
    .then(() => fs.appendFile(fileForToday(), line, 'utf8'))
    .catch((error) => {
      // Jangan pernah membuat logging menjatuhkan request.
      console.error('[logger] gagal menulis log', error);
    });
  return entry;
}

export function recentLogs(limit = 200, level?: LogLevel): LogEntry[] {
  const filtered = level ? buffer.filter((entry) => entry.level === level) : buffer;
  return filtered.slice(-Math.min(limit, 500)).reverse();
}

export function clearLogBuffer(): void {
  buffer.length = 0;
}

/**
 * Log setiap request API + navigasi halaman. SSE (/events) dilewati karena
 * koneksinya panjang. Error 4xx/5xx masuk level warn/error.
 */
export function requestLogger(req: Request, res: Response, next: NextFunction): void {
  const originalUrl = req.originalUrl.split('?')[0];
  const isApi = originalUrl.startsWith('/api');
  const isPage = req.method === 'GET' && (originalUrl === '/' || originalUrl.startsWith('/studio'));
  if (!isApi && !isPage) return next();
  if (originalUrl.includes('/events')) return next();

  const requestId = crypto.randomUUID().slice(0, 8);
  (req as Request & { requestId?: string; startedAt?: number }).requestId = requestId;
  (req as Request & { startedAt?: number }).startedAt = Date.now();
  res.setHeader('X-Request-Id', requestId);

  res.on('finish', () => {
    const durationMs = Date.now() - ((req as Request & { startedAt?: number }).startedAt ?? Date.now());
    const status = res.statusCode;
    const level: LogLevel = status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info';
    addLog({
      level,
      scope: 'http',
      message: `${req.method} ${originalUrl} → ${status} (${durationMs}ms)`,
      detail: { durationMs, status, requestId },
      requestId,
    });
  });

  next();
}
