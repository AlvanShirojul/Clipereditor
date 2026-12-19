import { reportClientLog } from './logger';

export type JobKind = 'import' | 'transcribe' | 'analyze' | 'export' | 'agent' | 'shorts' | 'broll' | 'skill';
export type JobStatus = 'queued' | 'running' | 'done' | 'error' | 'cancelled';

export type Job = {
  id: string;
  projectId: string;
  kind: JobKind;
  status: JobStatus;
  progress: number;
  message: string;
  logs: string[];
  result?: Record<string, unknown>;
  error?: string;
  createdAt: string;
  updatedAt: string;
};

export type RevisionInfo = { revision: number; updatedAt: string };

type RequestOptions = { method?: string; body?: unknown; signal?: AbortSignal };

export type ServerLogEntry = {
  id: string;
  at: string;
  level: 'debug' | 'info' | 'warn' | 'error';
  scope: string;
  message: string;
  detail?: unknown;
  stack?: string;
  requestId?: string;
  projectId?: string;
};

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;
  requestId?: string;

  constructor(message: string, status: number, code: string, details?: unknown, requestId?: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: options.method ?? 'GET',
      headers: options.body instanceof FormData ? undefined : { 'Content-Type': 'application/json' },
      body:
        options.body === undefined
          ? undefined
          : options.body instanceof FormData
            ? options.body
            : JSON.stringify(options.body),
      signal: options.signal,
    });
  } catch (error) {
    reportClientLog('warn', 'network.request_failed', {
      path,
      method: options.method ?? 'GET',
      message: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }
  const text = await response.text();
  let payload: unknown = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = { message: text };
  }
  if (!response.ok) {
    const data = payload as { message?: string; error?: string; details?: unknown; requestId?: string };
    const requestId = data?.requestId || response.headers.get('X-Request-Id') || undefined;
    const message = data?.message || `HTTP ${response.status}`;
    reportClientLog(response.status >= 500 ? 'error' : 'warn', `API ${response.status} ${path}`, {
      code: data?.error,
      requestId,
      details: data?.details,
    });
    throw new ApiError(message, response.status, data?.error || 'error', data?.details, requestId);
  }
  return payload as T;
}

export type ProjectEnvelope = { project: import('../../shared/project').Project };

export const api = {
  listProjects: () =>
    request<{ projects: import('../../shared/project').ProjectSummary[] }>('/api/projects'),

  createProject: (input: { name?: string; aspectRatio?: string; targetHeight?: number }) =>
    request<ProjectEnvelope>('/api/projects', { method: 'POST', body: input }),

  getProject: (id: string) =>
    request<ProjectEnvelope & { revisions: RevisionInfo[] }>(`/api/projects/${id}`),

  shorts: (id: string) =>
    request<{ shorts: import('../../shared/project').ProjectSummary[] }>(`/api/projects/${id}/shorts`),

  saveProject: (
    id: string,
    project: import('../../shared/project').Project,
    baseRevision: number,
    action?: string,
  ) =>
    request<ProjectEnvelope & { meta: { merged: boolean; conflicts: string[] } }>(`/api/projects/${id}`, {
      method: 'PATCH',
      body: { project, baseRevision, action },
    }),

  deleteProject: (id: string) => request<{ ok: true }>(`/api/projects/${id}`, { method: 'DELETE' }),

  duplicateProject: (id: string) => request<ProjectEnvelope>(`/api/projects/${id}/duplicate`, { method: 'POST' }),

  importUrl: (input: { url: string; name?: string; aspectRatio?: string; targetHeight?: number }) =>
    request<ProjectEnvelope & { warning?: string }>('/api/projects/import', { method: 'POST', body: input }),

  importUpload: (file: File, input: { name?: string; aspectRatio?: string }) => {
    const form = new FormData();
    form.append('file', file);
    if (input.name) form.append('name', input.name);
    if (input.aspectRatio) form.append('aspectRatio', input.aspectRatio);
    return request<ProjectEnvelope & { warning?: string }>('/api/projects/import-upload', {
      method: 'POST',
      body: form,
    });
  },

  importIntoProject: (id: string, input: { url?: string; path?: string }) =>
    request<ProjectEnvelope>(`/api/projects/${id}/import`, { method: 'POST', body: input }),

  uploadBroll: (id: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return request<{ url: string; media: 'image' | 'video'; name: string; sizeBytes: number }>(
      `/api/projects/${id}/broll-upload`,
      { method: 'POST', body: form },
    );
  },

  transcribe: (id: string, language?: string) =>
    request<{ job: Job }>(`/api/projects/${id}/transcribe`, { method: 'POST', body: { language } }),

  analyze: (id: string) =>
    request<{ job: Job }>(`/api/projects/${id}/analyze`, { method: 'POST', body: {} }),

  autoShorts: (id: string, brief: string) =>
    request<{ job: Job }>(`/api/projects/${id}/auto-shorts`, { method: 'POST', body: { brief } }),

  motionBroll: (
    id: string,
    input: { startFrame: number; durationInFrames: number; text?: string; title?: string },
  ) => request<{ job: Job }>(`/api/projects/${id}/broll-motion`, { method: 'POST', body: input }),

  runSkill: (id: string, input: { skillId: string; prompt: string }) =>
    request<{ job: Job }>(`/api/projects/${id}/skill`, { method: 'POST', body: input }),

  exportVideo: (id: string, input: { mode: 'remotion' | 'smart' | 'lossless'; burnCaptions: boolean; normalizeLoudness: boolean; targetHeight: number }) =>
    request<{ job: Job }>(`/api/projects/${id}/export`, { method: 'POST', body: input }),

  silence: (id: string, apply: boolean, noiseDb = -40, minDuration = 0.35) =>
    request<{
      project?: import('../../shared/project').Project;
      silences: { startFrame: number; endFrame: number }[];
      removedFrames?: number;
      count?: number;
    }>(`/api/projects/${id}/silence`, { method: 'POST', body: { apply, noiseDb, minDuration } }),

  resync: (id: string) => request<ProjectEnvelope>(`/api/projects/${id}/resync`, { method: 'POST', body: {} }),

  extendToFull: (id: string) =>
    request<ProjectEnvelope>(`/api/projects/${id}/extend`, { method: 'POST', body: {} }),

  agent: (id: string, instruction: string) =>
    request<{ reply: string; applied: string[]; project: import('../../shared/project').Project }>(
      `/api/projects/${id}/agent`,
      { method: 'POST', body: { instruction } },
    ),

  getSettings: () =>
    request<{
      settings: {
        groqKey: string;
        openaiKey: string;
        geminiKey: string;
        geminiModel: string;
        llmBaseUrl: string;
        llmApiKey: string;
        llmModel: string;
        sttProvider: string;
        language: string;
        autoCaption: boolean;
        analyzeWithGemini: boolean;
        hasGroqKey: boolean;
        hasOpenaiKey: boolean;
        hasGeminiKey: boolean;
        hasLlmKey: boolean;
      };
    }>('/api/settings'),

  saveSettings: (patch: Record<string, unknown>) =>
    request<{ settings: Record<string, unknown> }>('/api/settings', { method: 'PUT', body: patch }),

  tools: () =>
    request<{
      ffmpeg: boolean;
      ffprobe: boolean;
      ytdlp: boolean;
      whisper: { ready: boolean; model?: string; models: string[] };
      stt: 'groq' | 'openai' | 'whisper.cpp' | 'none';
      keys: { groq: boolean; openai: boolean; gemini: boolean; llm: boolean; geminiModel: string; llmModel: string };
    }>('/api/tools'),

  skills: () => request<{ skills: Array<{ id: string; name: string; description: string }> }>('/api/skills'),

  job: (id: string) => request<{ job: Job }>(`/api/jobs/${id}`),

  logs: (limit = 150, level?: string) =>
    request<{ logs: ServerLogEntry[] }>(
      `/api/logs?limit=${limit}${level ? `&level=${encodeURIComponent(level)}` : ''}`,
    ),

  revisions: (id: string) => request<{ revisions: RevisionInfo[] }>(`/api/projects/${id}/revisions`),

  restoreRevision: (id: string, revision: number) =>
    request<ProjectEnvelope>(`/api/projects/${id}/revisions/${revision}/restore`, { method: 'POST', body: {} }),
};

export function watchJob(
  job: Job,
  handlers: { onUpdate: (job: Job) => void; onEnd: (job: Job) => void },
): () => void {
  let closed = false;
  let latest = job;
  const source = new EventSource(`/api/jobs/${job.id}/events`);
  const close = () => {
    if (closed) return;
    closed = true;
    source.close();
  };
  source.onmessage = (event) => {
    try {
      const payload = JSON.parse(event.data) as { type: 'snapshot' | 'update'; job: Job };
      if (payload.job) {
        latest = payload.job;
        handlers.onUpdate(latest);
      }
    } catch {
      // abaikan keep-alive
    }
  };
  source.addEventListener('end', () => {
    close();
    handlers.onEnd(latest);
  });
  source.onerror = () => {
    close();
    handlers.onEnd(latest);
  };
  return close;
}
