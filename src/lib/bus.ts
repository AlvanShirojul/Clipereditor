type Handler = (payload: unknown) => void;

const listeners = new Map<string, Set<Handler>>();

export const bus = {
  on(event: string, handler: Handler): () => void {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event)!.add(handler);
    return () => listeners.get(event)?.delete(handler);
  },
  emit(event: string, payload?: unknown): void {
    listeners.get(event)?.forEach((handler) => handler(payload));
  },
};

export const SEEK_EVENT = 'rangkai:seek';
export const TOGGLE_PLAY_EVENT = 'rangkai:toggle-play';
export const STEP_EVENT = 'rangkai:step';
