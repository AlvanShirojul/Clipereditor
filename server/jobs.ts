import { EventEmitter } from 'node:events';
import { uid } from '../shared/project';
import { addLog } from './logger';

export type JobStatus = 'queued' | 'running' | 'done' | 'error' | 'cancelled';

export type Job = {
  id: string;
  projectId: string;
  kind: 'import' | 'transcribe' | 'analyze' | 'export' | 'agent' | 'shorts' | 'broll' | 'skill';
  status: JobStatus;
  progress: number;
  message: string;
  logs: string[];
  result?: unknown;
  error?: string;
  createdAt: string;
  updatedAt: string;
};

const jobs = new Map<string, Job>();
const emitter = new EventEmitter();
emitter.setMaxListeners(0);

const MAX_JOBS = 120;

export function createJob(projectId: string, kind: Job['kind'], message: string): Job {
  const now = new Date().toISOString();
  const job: Job = {
    id: uid('job'),
    projectId,
    kind,
    status: 'running',
    progress: 0,
    message,
    logs: [],
    createdAt: now,
    updatedAt: now,
  };
  jobs.set(job.id, job);
  addLog({
    level: 'info',
    scope: 'job',
    message: `job ${kind} dimulai`,
    detail: { jobId: job.id, projectId, message },
    projectId,
  });
  if (jobs.size > MAX_JOBS) {
    const oldest = [...jobs.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    for (const stale of oldest.slice(0, jobs.size - MAX_JOBS)) {
      if (stale.status !== 'running') jobs.delete(stale.id);
    }
  }
  emit(job);
  return job;
}

function emit(job: Job): void {
  emitter.emit(`job:${job.id}`, job);
}

export function getJob(id: string): Job | undefined {
  return jobs.get(id);
}

export function listJobs(projectId: string): Job[] {
  return [...jobs.values()]
    .filter((job) => job.projectId === projectId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function updateJob(id: string, patch: Partial<Omit<Job, 'id' | 'createdAt'>>): Job | undefined {
  const job = jobs.get(id);
  if (!job) return undefined;
  Object.assign(job, patch, { updatedAt: new Date().toISOString() });
  emit(job);
  return job;
}

export function jobProgress(id: string, progress: number, message?: string): void {
  const job = jobs.get(id);
  if (!job) return;
  updateJob(id, {
    progress: Math.max(0, Math.min(1, progress)),
    ...(message ? { message } : {}),
  });
}

export function jobLog(id: string, line: string): void {
  const job = jobs.get(id);
  if (!job) return;
  const clean = line.trim();
  if (!clean) return;
  job.logs.push(clean.slice(0, 400));
  if (job.logs.length > 60) job.logs.splice(0, job.logs.length - 60);
  job.updatedAt = new Date().toISOString();
  emit(job);
}

export function completeJob(id: string, result: unknown, message = 'Selesai'): Job | undefined {
  const job = updateJob(id, { status: 'done', progress: 1, message, result });
  if (job) {
    addLog({
      level: 'info',
      scope: 'job',
      message: `job ${job.kind} selesai: ${message}`,
      detail: { jobId: job.id, projectId: job.projectId },
      projectId: job.projectId,
    });
    emitter.emit('done', job);
  }
  return job;
}

export function failJob(id: string, error: string): Job | undefined {
  const job = updateJob(id, { status: 'error', error, message: error });
  if (job) {
    addLog({
      level: 'error',
      scope: 'job',
      message: `job ${job.kind} gagal: ${error}`,
      detail: { jobId: job.id, projectId: job.projectId, logs: job.logs.slice(-8) },
      projectId: job.projectId,
    });
    emitter.emit('done', job);
  }
  return job;
}

export function subscribeJob(id: string, listener: (job: Job) => void): () => void {
  const handler = (job: Job) => listener(job);
  emitter.on(`job:${id}`, handler);
  return () => emitter.off(`job:${id}`, handler);
}

export function subscribeAll(listener: (job: Job) => void): () => void {
  const handler = (job: Job) => listener(job);
  emitter.on('done', handler);
  return () => emitter.off('done', handler);
}
