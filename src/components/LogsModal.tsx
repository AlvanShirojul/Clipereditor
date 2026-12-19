import { useEffect, useState } from 'react';
import { Activity, AlertTriangle, Clipboard, RefreshCw, ScrollText, Volume2 } from 'lucide-react';
import { Modal } from './Modal';
import { api, type ServerLogEntry } from '../lib/api';
import { mediaDiagnostics, reportClientLog } from '../lib/logger';
import { bus, TOGGLE_PLAY_EVENT } from '../lib/bus';
import { useEditor } from '../store/editor';

type Filter = 'all' | 'error' | 'warn' | 'info';

export function LogsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useEditor((state) => state.toast);
  const [logs, setLogs] = useState<ServerLogEntry[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [media, setMedia] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const response = await api.logs(200);
      setLogs(response.logs);
      setMedia(mediaDiagnostics());
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Gagal memuat log', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    void load();
    const timer = setInterval(() => setMedia(mediaDiagnostics()), 2500);
    return () => clearInterval(timer);
  }, [open]);

  const filtered = filter === 'all' ? logs : logs.filter((entry) => entry.level === filter);
  const audioInfo = (media as { separateAudioElement?: Record<string, unknown> } | null)?.separateAudioElement;
  const activeAudio = (audioInfo ?? media) as { muted?: boolean; volume?: number } | null;
  const decodedBytes =
    Number((audioInfo?.audioBytes as number | undefined) ?? 0) ||
    Number((media?.audioBytes as number | undefined) ?? 0);

  const copy = async () => {
    await navigator.clipboard.writeText(JSON.stringify({ diagnostics: media, logs }, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const testAudio = async () => {
    try {
      const ctx = new AudioContext();
      await ctx.resume();
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.value = 0.07;
      oscillator.frequency.value = 660;
      oscillator.connect(gain);
      gain.connect(ctx.destination);
      oscillator.start();
      setTimeout(() => {
        oscillator.stop();
        void ctx.close();
      }, 280);
      toast(`Tes audio diputar (AudioContext: ${ctx.state})`, 'info');
      reportClientLog('info', 'audio.test_beep', { state: ctx.state });
    } catch (error) {
      toast(error instanceof Error ? error.message : 'AudioContext gagal', 'error');
      reportClientLog('error', 'audio.test_beep_failed', undefined, error instanceof Error ? error.stack : undefined);
    }
  };

  const forceUnmute = async () => {
    const video = document.querySelector<HTMLVideoElement>('.player-frame video');
    if (!video) {
      toast('Video preview belum ter-mount. Tunggu project selesai dimuat.', 'warn');
      return;
    }
    const audioElement = document.querySelector<HTMLAudioElement>('.player-frame audio');
    if (audioElement) {
      audioElement.muted = false;
      audioElement.volume = 1;
    } else {
      video.muted = false;
      video.volume = 1;
    }
    try {
      if (video.paused) bus.emit(TOGGLE_PLAY_EVENT);
      toast(
        audioElement
          ? 'Track audio DASH diaktifkan. Jika masih bisu, cek volume sistem / tab browser.'
          : 'Audio di-unmute dan preview diputar. Jika masih bisu, cek volume sistem / tab browser.',
        'info',
      );
      reportClientLog('info', 'audio.force_unmute', mediaDiagnostics());
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Gagal memutar video', 'error');
      reportClientLog('error', 'audio.force_unmute_failed', { error: String(error) });
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Log & Diagnostik Runtime"
      subtitle="Error server, error browser, kegagalan media, dan status audio preview."
      width={820}
    >
      <div className="diag-grid">
        <div className="diag-item">
          <span>Video preview</span>
          <strong>{media ? (media.paused ? 'paused' : 'playing') : 'belum ada'}</strong>
        </div>
        <div className="diag-item">
          <span>Audio</span>
          <strong>
            {media
              ? audioInfo
                ? `DASH · ${audioInfo.muted ? 'muted' : `volume ${audioInfo.volume}`}`
                : media.muted
                  ? 'muted'
                  : `volume ${media.volume}`
              : '—'}
          </strong>
        </div>
        <div className="diag-item">
          <span>Audio decoded</span>
          <strong>{media ? `${decodedBytes} B` : '—'}</strong>
        </div>
        <div className="diag-item">
          <span>Error media</span>
          <strong>{media?.error ? String((media.error as { message?: string }).message) : 'tidak ada'}</strong>
        </div>
      </div>

      <div className="diag-actions">
        <button type="button" className="btn btn-ghost small" onClick={load} disabled={loading}>
          <RefreshCw size={13} className={loading ? 'spin' : undefined} /> Refresh
        </button>
        <button type="button" className="btn btn-ghost small" onClick={testAudio}>
          <Volume2 size={13} /> Tes audio
        </button>
        <button type="button" className="btn btn-ghost small" onClick={forceUnmute}>
          <Activity size={13} /> Paksa unmute + play
        </button>
        <button type="button" className="btn btn-ghost small" onClick={copy}>
          <Clipboard size={13} /> {copied ? 'Tersalin' : 'Salin semua'}
        </button>
      </div>

      <div className="log-filters">
        {(['all', 'error', 'warn', 'info'] as Filter[]).map((value) => (
          <button
            key={value}
            type="button"
            className={`log-filter ${filter === value ? 'active' : ''}`}
            onClick={() => setFilter(value)}
          >
            {value === 'all' ? 'Semua' : value}
            <span>{value === 'all' ? logs.length : logs.filter((entry) => entry.level === value).length}</span>
          </button>
        ))}
        <span className="log-file-hint">data/logs/YYYY-MM-DD.jsonl</span>
      </div>

      <div className="log-list">
        {filtered.length === 0 ? (
          <div className="logs-empty">
            <ScrollText size={18} />
            <p>Belum ada log. Error runtime akan muncul di sini otomatis.</p>
          </div>
        ) : (
          filtered.map((entry) => (
            <article key={entry.id} className={`log-entry ${entry.level}`}>
              <div className="log-meta">
                <span className={`log-badge ${entry.level}`}>{entry.level}</span>
                <span className="log-scope">{entry.scope}</span>
                <time>{new Date(entry.at).toLocaleTimeString('id-ID')}</time>
                {entry.requestId ? <code>req:{entry.requestId}</code> : null}
              </div>
              <p className="log-message">{entry.message}</p>
              {entry.detail || entry.stack ? (
                <details>
                  <summary>Detail</summary>
                  <pre>{JSON.stringify({ detail: entry.detail, stack: entry.stack }, null, 2)}</pre>
                </details>
              ) : null}
            </article>
          ))
        )}
      </div>

      <div className="logs-footer">
        <AlertTriangle size={13} />
        <span>
          Log ditulis ke <code>data/logs/</code>. Client error (window error, unhandled rejection, media error)
          otomatis dikirim ke <code>POST /api/logs</code>.
        </span>
      </div>
    </Modal>
  );
}
