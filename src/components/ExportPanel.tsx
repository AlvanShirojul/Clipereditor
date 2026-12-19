import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownToLine,
  Captions,
  Check,
  Film,
  Gauge,
  Loader2,
  MonitorPlay,
  Scissors,
  Sparkles,
  Wand2,
  Zap,
} from 'lucide-react';
import { useEditor } from '../store/editor';
import { api } from '../lib/api';
import { bytes, duration } from '../lib/format';
import { aspectDimensions, captionClips, videoClips } from '../../shared/project';

export function ExportPanel() {
  const project = useEditor((state) => state.project);
  const job = useEditor((state) => state.job);
  const startJob = useEditor((state) => state.startJob);
  const toast = useEditor((state) => state.toast);
  const [mode, setMode] = useState<'remotion' | 'smart' | 'lossless'>('remotion');
  const [burnCaptions, setBurnCaptions] = useState(true);
  const [normalize, setNormalize] = useState(true);
  const [height, setHeight] = useState(1080);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    if (!project) return;
    setHeight(project.settings.targetHeight || 1080);
    setNormalize(project.settings.normalizeLoudness);
    setBurnCaptions(project.settings.burnCaptions);
  }, [project?.id]);

  const clips = useMemo(() => (project ? videoClips(project) : []), [project]);
  const cues = useMemo(() => (project ? captionClips(project) : []), [project]);
  if (!project) return null;

  const dims = mode === 'remotion'
    ? { width: project.width, height: project.height }
    : aspectDimensions(project.aspectRatio, height);
  const exportJob = job?.kind === 'export' ? job : null;
  const running = exportJob?.status === 'running';
  const result = exportJob?.result as { url?: string; file?: string; sizeBytes?: number } | undefined;

  const start = async () => {
    if (clips.length === 0) {
      toast('Timeline masih kosong', 'warn');
      return;
    }
    setStarting(true);
    try {
      await useEditor.getState().save();
      const response = await api.exportVideo(project.id, {
        mode,
        burnCaptions: mode === 'remotion' ? true : mode === 'lossless' ? false : burnCaptions,
        normalizeLoudness: normalize,
        targetHeight: height,
      });
      startJob(response.job);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Export gagal dimulai', 'error');
    } finally {
      setStarting(false);
    }
  };

  return (
    <div className="export-panel">
      <div className="export-summary">
        <div className="export-thumb">
          {project.source?.thumbnail ? <img src={project.source.thumbnail} alt="" /> : null}
          <span>{project.aspectRatio}</span>
        </div>
        <div>
          <strong>{project.name}</strong>
          <p>
            {clips.length} klip · {duration(project.durationInFrames, project.fps)} · {cues.length} caption ·{' '}
            {project.fps} fps
          </p>
          <p className="export-target">
            {mode === 'remotion'
              ? `Canvas ${dims.width}×${dims.height} · identik preview`
              : `Target ${dims.width}×${dims.height} · ${height}p`}
          </p>
        </div>
      </div>

      <div className="mode-grid three">
        <button
          type="button"
          className={`mode-card ${mode === 'remotion' ? 'active' : ''}`}
          onClick={() => setMode('remotion')}
        >
          <span className="mode-icon lime"><MonitorPlay size={16} /></span>
          <strong>Preview</strong>
          <small>Remotion render · rasio, reframe, B-roll, caption animasi sama persis</small>
          <span className="mode-tag">Rekomendasi</span>
        </button>
        <button
          type="button"
          className={`mode-card ${mode === 'smart' ? 'active' : ''}`}
          onClick={() => setMode('smart')}
        >
          <span className="mode-icon violet"><Sparkles size={16} /></span>
          <strong>Smart Cut</strong>
          <small>FFmpeg re-encode · caption statis · lebih cepat dari Remotion</small>
          <span className="mode-tag">FFmpeg</span>
        </button>
        <button
          type="button"
          className={`mode-card ${mode === 'lossless' ? 'active' : ''}`}
          onClick={() => setMode('lossless')}
        >
          <span className="mode-icon cyan"><Zap size={16} /></span>
          <strong>Lossless</strong>
          <small>Stream copy · keyframe-aligned · kilat 1–3 detik</small>
          <span className="mode-tag">0 re-encode</span>
        </button>
      </div>

      <div className="export-options">
        <label className={`option-row ${mode !== 'smart' ? 'disabled' : ''}`}>
          <div>
            <Captions size={14} />
            <span>{mode === 'remotion' ? 'Caption mengikuti preview' : 'Bakar caption kinetik'}</span>
          </div>
          <button
            type="button"
            className={`switch ${mode === 'remotion' || (burnCaptions && mode === 'smart') ? 'on' : ''}`}
            disabled={mode !== 'smart'}
            onClick={() => setBurnCaptions((value) => !value)}
          >
            <span />
          </button>
        </label>
        <label className="option-row">
          <div>
            <Gauge size={14} />
            <span>Normalisasi audio -{Math.abs(project.settings.loudnessTarget)} LUFS</span>
          </div>
          <button type="button" className={`switch ${normalize ? 'on' : ''}`} onClick={() => setNormalize((value) => !value)}>
            <span />
          </button>
        </label>
        <label className={`option-row ${mode !== 'smart' ? 'disabled' : ''}`}>
          <div>
            <Film size={14} />
            <span>Resolusi vertikal (FFmpeg)</span>
          </div>
          <select
            value={height}
            disabled={mode !== 'smart'}
            onChange={(event) => setHeight(Number(event.target.value))}
          >
            <option value={720}>720p</option>
            <option value={1080}>1080p</option>
            <option value={1440}>1440p</option>
            <option value={1920}>1920p</option>
          </select>
        </label>
      </div>

      {mode === 'remotion' ? (
        <p className="export-note">
          Render memakai komposisi Remotion yang sama dengan preview: rasio canvas, cover/focus point, scale,
          filter, SFX, overlay B-roll, dan caption kinetik ikut dirender. Proses lebih lama karena render per frame.
        </p>
      ) : mode === 'lossless' ? (
        <p className="export-note">
          Lossless memakai stream copy: resolusi & rasio mengikuti sumber, caption, SFX dan B-roll tidak disertakan.
          Cocok untuk trimming kilat sebelum di-upload.
        </p>
      ) : (
        <p className="export-note">
          Smart Cut me-render ulang klip (x264 CRF 19) + caption statis. SFX, B-roll dan animasi caption tidak
          disertakan — pilih mode Preview untuk hasil identik timeline.
        </p>
      )}

      <button type="button" className="btn btn-primary export-btn" onClick={start} disabled={running || starting}>
        {running || starting ? <Loader2 className="spin" size={15} /> : <Wand2 size={15} />}
        {running
          ? 'Merender…'
          : starting
            ? 'Menyiapkan…'
            : mode === 'remotion'
              ? 'Render sesuai preview'
              : 'Export MP4'}
      </button>

      {exportJob ? (
        <div className={`export-progress ${exportJob.status}`}>
          <div className="progress">
            <div className="progress-fill" style={{ width: `${Math.round(exportJob.progress * 100)}%` }} />
          </div>
          <p>
            {Math.round(exportJob.progress * 100)}% · {exportJob.message}
          </p>
          {exportJob.error ? <p className="inline-error">{exportJob.error}</p> : null}
          {result?.url ? (
            <a className="btn btn-primary small" href={result.url} download>
              <ArrowDownToLine size={13} /> Download {result.file}
            </a>
          ) : null}
        </div>
      ) : null}

      <section className="export-history">
        <div className="section-head">
          <h4>
            <Scissors size={13} /> Export terakhir
          </h4>
          <span className="count">{project.exports.length}</span>
        </div>
        {project.exports.length === 0 ? (
          <p className="empty-note">Belum ada export. File MP4 + SRT akan muncul di sini.</p>
        ) : (
          <ul>
            {project.exports.slice(0, 6).map((record) => (
              <li key={record.id}>
                <span className={`export-mode ${record.mode}`}>{record.mode}</span>
                <div>
                  <strong>{record.file}</strong>
                  <small>
                    {record.width}×{record.height} · {bytes(record.sizeBytes)} ·{' '}
                    {record.burnCaptions ? 'caption' : 'no caption'} ·{' '}
                    {record.normalized ? 'normalized' : 'raw audio'}
                  </small>
                </div>
                <a
                  className="icon-btn"
                  href={`/api/exports/${project.id}/${encodeURIComponent(record.file)}`}
                  download
                  title="Download"
                >
                  <ArrowDownToLine size={14} />
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="export-checklist">
        <p>
          <Check size={13} /> Export memakai stream remote langsung (zero-download source).
        </p>
        <p>
          <Check size={13} /> SRT sidecar selalu ditulis untuk upload platform lain.
        </p>
      </div>
    </div>
  );
}
