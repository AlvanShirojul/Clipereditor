export type ClientLogLevel = 'debug' | 'info' | 'warn' | 'error';

const recent = new Map<string, number>();

function projectIdFromUrl(): string | undefined {
  const match = window.location.pathname.match(/\/studio\/([^/?#]+)/);
  return match?.[1];
}

function shouldSend(key: string): boolean {
  const now = Date.now();
  const last = recent.get(key) ?? 0;
  if (now - last < 8000) return false;
  recent.set(key, now);
  if (recent.size > 80) {
    for (const [entry, at] of recent) {
      if (now - at > 60_000) recent.delete(entry);
    }
  }
  return true;
}

export function reportClientLog(
  level: ClientLogLevel,
  message: string,
  detail?: unknown,
  stack?: string,
): void {
  if (!shouldSend(`${level}:${message}`)) return;
  const payload = {
    level,
    message: message.slice(0, 500),
    detail,
    stack,
    url: window.location.href,
    projectId: projectIdFromUrl(),
  };
  try {
    void fetch('/api/logs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // logging tidak boleh melempar error
  }
}

function describeMedia(element: HTMLMediaElement) {
  return {
    tag: element.tagName,
    src: (element.currentSrc || element.src || '').slice(0, 400),
    currentTime: element.currentTime,
    duration: element.duration,
    paused: element.paused,
    muted: element.muted,
    volume: element.volume,
    readyState: element.readyState,
    networkState: element.networkState,
    error: element.error ? { code: element.error.code, message: element.error.message } : null,
    audioBytes: (element as HTMLMediaElement & { webkitAudioDecodedByteCount?: number }).webkitAudioDecodedByteCount,
  };
}

export function mediaDiagnostics(): Record<string, unknown> | null {
  const video = document.querySelector<HTMLVideoElement>('.player-frame video');
  if (!video) return null;
  const audio = document.querySelector<HTMLAudioElement>('.player-frame audio');
  return {
    ...describeMedia(video),
    hasAudioTrack: Boolean((video as HTMLVideoElement & { audioTracks?: { length: number } }).audioTracks?.length),
    separateAudioElement: audio ? describeMedia(audio) : null,
    sourceBuffered: video.buffered.length
      ? Array.from({ length: video.buffered.length }, (_, index) => ({
          start: video.buffered.start(index),
          end: video.buffered.end(index),
        }))
      : [],
  };
}

export function installClientLogging(): void {
  window.addEventListener(
    'error',
    (event) => {
      const target = event.target as HTMLElement | null;
      if (target instanceof HTMLMediaElement) {
        reportClientLog('error', `media.${target.tagName.toLowerCase()}.error`, describeMedia(target));
        return;
      }
      reportClientLog(
        'error',
        event.message || 'window.error',
        { source: event.filename, line: event.lineno, column: event.colno },
        event.error instanceof Error ? event.error.stack : undefined,
      );
    },
    true,
  );

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    reportClientLog(
      'error',
      `unhandledrejection: ${reason instanceof Error ? reason.message : String(reason).slice(0, 300)}`,
      undefined,
      reason instanceof Error ? reason.stack : undefined,
    );
  });

  document.addEventListener(
    'stalled',
    (event) => {
      const target = event.target as HTMLElement | null;
      if (target instanceof HTMLMediaElement) {
        reportClientLog('warn', 'media.stalled', describeMedia(target));
      }
    },
    true,
  );
}
