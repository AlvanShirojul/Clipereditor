import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  CircleAlert,
  Clapperboard,
  Cpu,
  Film,
  Flame,
  Layers,
  Loader2,
  Scissors,
  ScrollText,
  Settings2,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  Zap,
} from 'lucide-react';
import { api, watchJob, type Job } from '../lib/api';
import { SettingsModal } from '../components/SettingsModal';
import { LogsModal } from '../components/LogsModal';
import { useEditor } from '../store/editor';
import { cn, duration, relativeTime } from '../lib/format';
import type { AspectRatio, ProjectSummary } from '../../shared/project';

type Tools = Awaited<ReturnType<typeof api.tools>>;

export default function Dashboard() {
  const navigate = useNavigate();
  const toast = useEditor((state) => state.toast);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [tools, setTools] = useState<Tools | null>(null);
  const [url, setUrl] = useState('');
  const [brief, setBrief] = useState('');
  const parents = new Map(projects.map(project => [project.id, project]));
  const visibleProjects = projects.filter(project => {
    const parent = project.parentProjectId && parents.get(project.parentProjectId);
    return !parent || (parent.shortIds.length > 0 && !parent.shortIds.includes(project.id));
  });
  const [aspect, setAspect] = useState<AspectRatio>('9:16');
  const [importing, setImporting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [processing, setProcessing] = useState<{ job: Job; projectId: string; title: string } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [logsOpen, setLogsOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const watcherRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      watcherRef.current?.();
    };
  }, []);

  const refresh = () =>
    api
      .listProjects()
      .then((response) => setProjects(response.projects))
      .catch(() => toast('Gagal memuat daftar project', 'error'))
      .finally(() => setLoading(false));

  useEffect(() => {
    void refresh();
    void api.tools().then(setTools).catch(() => undefined);
  }, []);

  const [mode, setMode] = useState<'manual' | 'auto'>('manual');
  const manual = mode === 'manual';
  const runPipeline = async (projectId: string, title: string) => {
    if (manual) {
      navigate('/studio/' + projectId);
      return;
    }
    const response = await api.autoShorts(projectId, brief.trim());
    setProcessing({ job: response.job, projectId, title });
    watcherRef.current?.();
    watcherRef.current = watchJob(response.job, {
      onUpdate: (next) => setProcessing((current) => (current ? { ...current, job: next } : current)),
      onEnd: (next) => {
        setProcessing((current) => (current ? { ...current, job: next } : current));
        if (next.status === 'done') {
          setTimeout(() => navigate(`/studio/${projectId}`), 2200);
        }
      },
    });
  };

  const importUrl = async () => {
    if (!url.trim() || importing || uploading) return;
    setImporting(true);
    try {
      const response = await api.importUrl({ url: url.trim(), aspectRatio: aspect });
      if (response.warning) toast(response.warning, 'warn');
      await runPipeline(response.project.id, response.project.name);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Import gagal', 'error');
      setImporting(false);
    }
  };

  const upload = async (file: File) => {
    if (!file || uploading || importing) return;
    setUploading(true);
    try {
      const response = await api.importUpload(file, {
        name: file.name.replace(/\.[^.]+$/, ''),
        aspectRatio: aspect,
      });
      await runPipeline(response.project.id, response.project.name);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Upload gagal', 'error');
      setUploading(false);
    }
  };

  const remove = async (id: string, name: string) => {
    if (!window.confirm(`Hapus project "${name}"? Hasil ekspor proyek ini ikut terhapus. Short terpisah tetap tersedia.`)) return;
    try {
      await api.deleteProject(id);
      await refresh();
      toast('Project dihapus', 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Gagal menghapus', 'error');
    }
  };

  const duplicate = async (id: string) => {
    try {
      await api.duplicateProject(id);
      await refresh();
      toast('Project diduplikasi', 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Gagal menduplikasi', 'error');
    }
  };

  return (
    <div className="dash">
      <div className="dash-glow" />
      <div className="dash-grid" />

      <header className="dash-nav">
        <div className="brand">
          <span className="logo-mark">R</span>
          <div>
            <strong>rangkai</strong>
            <small>AI REMOTION EDITOR</small>
          </div>
        </div>
        <div className="dash-nav-right">
          <span className="env-chip">
            <Cpu size={12} /> {tools?.stt === 'none' ? 'STT belum siap' : `STT ${tools?.stt}`}
          </span>
          <button type="button" className="icon-btn" onClick={() => setLogsOpen(true)} title="Log & diagnostik">
            <ScrollText size={16} />
          </button>
          <button type="button" className="icon-btn" onClick={() => setSettingsOpen(true)} title="Pengaturan">
            <Settings2 size={16} />
          </button>
        </div>
      </header>

      <main className="dash-main">
        <section className="hero">
          <span className="eyebrow">
            <Sparkles size={12} /> WHISPER × GEMINI × DEEPSEEK × REMOTION
          </span>
          <h1>
            Dari video panjang,
            <br />
            jadi <em>klip siap viral</em>.
          </h1>
          <p className="hero-sub">
            Unggah video atau tempel tautan YouTube. Edit langsung di timeline atau gunakan transkripsi
            untuk menemukan momen menarik dan membuat hingga empat klip pendek.
          </p>

          <div className="import-card">
            <div className="import-mode" role="group" aria-label="Mode impor">
              <button type="button" disabled={uploading || importing} aria-pressed={manual} onClick={() => setMode('manual')}>Edit manual</button>
              <button type="button" disabled={uploading || importing} aria-pressed={!manual} onClick={() => setMode('auto')}>Buat short dengan AI</button>
            </div>
            <div className="import-main">
              <Film size={17} />
              <input
                value={url}
                placeholder="https://youtube.com/watch?v=… atau URL S3"
                onChange={(event) => setUrl(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void importUrl();
                }}
                spellCheck={false}
              />
              <select value={aspect} onChange={(event) => setAspect(event.target.value as AspectRatio)}>
                <option value="9:16">9:16</option>
                <option value="4:5">4:5</option>
                <option value="1:1">1:1</option>
                <option value="16:9">16:9</option>
              </select>
              <button type="button" className="btn btn-primary" onClick={importUrl} disabled={uploading || importing || !url.trim()}>
                {importing ? <Loader2 className="spin" size={15} /> : <ArrowRight size={15} />}
                {importing ? 'Menyiapkan…' : manual ? 'Buka editor' : 'Buat short'}
              </button>
            </div>
            {!manual && <div className="brief-row">
              <Sparkles size={14} />
              <textarea
                rows={2}
                maxLength={600}
                value={brief}
                placeholder="Brief untuk AI — momen apa yang kamu cari? Contoh: tips marketing yang kontroversial, 30–45 detik, hook berupa pertanyaan."
                onChange={(event) => setBrief(event.target.value)}
              />
              <span className="brief-count">{brief.length}/600</span>
            </div>}
            <div className="import-sub">
              <button
                type="button"
                className="link-btn"
                onClick={() => fileRef.current?.click()}
                disabled={uploading || importing}
              >
                {uploading ? <Loader2 className="spin" size={12} /> : <Upload size={12} />}
                {uploading ? 'Mengunggah file…' : 'atau upload video lokal'}
              </button>
              <span className="import-hint">{manual ? 'Langsung ke timeline tanpa transkripsi' : 'AI transkripsi → baca brief → hingga 4 short siap edit'}</span>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="video/*,audio/*"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) void upload(file);
              }}
            />
          </div>

          <div className="engine-row">
            <span className={cn('engine', tools?.ffmpeg ? 'ok' : 'off')}>FFmpeg smart cut</span>
            <span className={cn('engine', tools?.ytdlp ? 'ok' : 'off')}>yt-dlp</span>
            <span className={cn('engine', tools?.whisper.ready ? 'ok' : 'off')}>
              whisper.cpp {tools?.whisper.ready ? 'ready' : ''}
            </span>
            <span className={cn('engine', tools?.keys.groq ? 'ok' : 'off')}>Groq</span>
            <span className={cn('engine', tools?.keys.gemini ? 'ok' : 'off')}>Gemini</span>
            <span className={cn('engine', tools?.keys.llm ? 'ok' : 'off')}>DeepSeek</span>
          </div>
        </section>

        <section className="feature-grid">
          <article>
            <span className="feature-icon lime"><Scissors size={17} /></span>
            <h3>Zero-download cut</h3>
            <p>FFmpeg memotong langsung dari stream URL dengan stream copy. Tanpa unduh video penuh.</p>
          </article>
          <article>
            <span className="feature-icon violet"><Layers size={17} /></span>
            <h3>Word-level caption</h3>
            <p>Whisper memberi timestamp milidetik; caption kinetik aktif per kata, tersinkron ke frame.</p>
          </article>
          <article>
            <span className="feature-icon cyan"><Zap size={17} /></span>
            <h3>Remotion player</h3>
            <p>Preview multi-track tanpa render fisik. Setiap perubahan JSON state langsung ke canvas.</p>
          </article>
          <article>
            <span className="feature-icon amber"><Wand2 size={17} /></span>
            <h3>Human-in-the-loop</h3>
            <p>AI mengusulkan, kamu memutuskan. Semua operasi agent masuk revisi state yang bisa di-undo.</p>
          </article>
        </section>

        <section className="projects-section">
          <div className="section-title-row">
            <h2>
              <Clapperboard size={16} /> Project terakhir
            </h2>
            <span>{visibleProjects.length} project</span>
          </div>

          {loading ? (
            <div className="project-skeleton-row">
              {[0, 1, 2].map((index) => (
                <div key={index} className="project-skeleton" />
              ))}
            </div>
          ) : visibleProjects.length === 0 ? (
            <div className="empty-projects">
              <Flame size={26} />
              <h3>Belum ada project</h3>
              <p>Tempel satu link YouTube di atas. Import pertama biasanya 5–20 detik.</p>
            </div>
          ) : (
            <div className="project-grid">
              {visibleProjects.map((project) => (
                <article key={project.id} className="project-card">
                  <button
                    type="button"
                    className="project-thumb"
                    onClick={() => navigate(`/studio/${project.id}`)}
                    style={{ aspectRatio: project.aspectRatio.replace(':', '/') }}
                  >
                    {project.thumbnail ? <img src={project.thumbnail} alt="" /> : <div className="thumb-fallback" />}
                    <span className="thumb-badge">{project.aspectRatio}</span>
                    <span className="thumb-play">▶</span>
                  </button>
                  <div className="project-card-body">
                    <button type="button" className="project-card-title" onClick={() => navigate(`/studio/${project.id}`)}>
                      {project.name}
                    </button>
                    <p>
                      {duration(project.durationInFrames, project.fps)} · {project.clipCount} klip · rev #
                      {project.revision}
                    </p>
                    <div className="project-card-foot">
                      {project.shortIds.length ? (
                        <span className="status-pill ready">{project.shortIds.length} short</span>
                      ) : null}
                      <span className={cn('status-pill', project.transcriptStatus)}>
                        {project.transcriptStatus === 'ready' ? 'caption siap' : project.transcriptStatus === 'error' ? 'caption error' : 'belum caption'}
                      </span>
                      <span>{relativeTime(project.updatedAt)}</span>
                      <div className="project-actions">
                        <button type="button" onClick={() => void duplicate(project.id)} title="Duplikat">
                          <Layers size={13} />
                        </button>
                        <button type="button" onClick={() => void remove(project.id, project.name)} title="Hapus">
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </main>

      <footer className="dash-footer">
        <span>Rangkai Studio · Windows · 0.1.0</span>
        <span>JSON State SSOT · Lossless smart cut · Whisper auto-sync</span>
      </footer>

      <SettingsModal open={settingsOpen} onClose={() => { setSettingsOpen(false); void api.tools().then(setTools).catch(() => undefined); }} />
      <LogsModal open={logsOpen} onClose={() => setLogsOpen(false)} />
      {processing ? (
        <ProcessingOverlay
          job={processing.job}
          title={processing.title}
          brief={brief}
          onOpen={() => navigate(`/studio/${processing.projectId}`)}
          onClose={() => {
            watcherRef.current?.();
            setProcessing(null);
            setImporting(false);
            setUploading(false);
          }}
        />
      ) : null}
    </div>
  );
}

function ProcessingOverlay({
  job,
  title,
  brief,
  onOpen,
  onClose,
}: {
  job: Job;
  title: string;
  brief: string;
  onOpen: () => void;
  onClose: () => void;
}) {
  const done = job.status === 'done';
  const failed = job.status === 'error';
  const result = job.result as
    | { count?: number; suggestions?: Array<{ id: string; title: string; score: number }> }
    | undefined;
  const steps = [
    {
      label: 'Whisper word-level',
      detail: 'Transkripsi seluruh audio',
      complete: job.progress >= 0.54,
      active: job.progress < 0.54,
    },
    {
      label: 'Baca brief & momen',
      detail: 'Gemini Flash / heuristik brief',
      complete: job.progress >= 0.9,
      active: job.progress >= 0.54 && job.progress < 0.9,
    },
    {
      label: 'Potong klip dan buat caption',
      detail: 'Timeline + kinetic subtitle',
      complete: done,
      active: job.progress >= 0.9 && !done,
    },
  ];

  return (
    <div className="processing-overlay">
      <div className="processing-card">
        <div className="processing-head">
          <span className={`ai-orb ${done ? 'done' : failed ? 'failed' : ''}`}>
            {done ? <CheckCircle2 size={20} /> : failed ? <CircleAlert size={20} /> : <Sparkles size={20} />}
          </span>
          <div>
            <span className="processing-kicker">RANGKAI AI PIPELINE</span>
            <h2>
              {done
                ? `${result?.count ?? 0} short siap diedit`
                : failed
                  ? 'Pipeline gagal'
                  : 'AI memilih hingga 4 short'}
            </h2>
            <p className="processing-title">{title}</p>
          </div>
          {!done && !failed ? <Loader2 className="spin processing-spinner" size={20} /> : null}
        </div>

        {brief.trim() ? (
          <blockquote className="brief-quote">
            <span>BRIEF</span>
            {brief.trim()}
          </blockquote>
        ) : null}

        <ol className="processing-steps">
          {steps.map((step, index) => (
            <li key={step.label} className={`${step.complete ? 'complete' : ''} ${step.active ? 'active' : ''}`}>
              <span className="step-index">{step.complete ? <CheckCircle2 size={13} /> : index + 1}</span>
              <div>
                <strong>{step.label}</strong>
                <small>{step.detail}</small>
              </div>
            </li>
          ))}
        </ol>

        <div className="progress processing-progress">
          <div className="progress-fill" style={{ width: `${Math.max(3, Math.round(job.progress * 100))}%` }} />
        </div>
        <div className="processing-status">
          <span>{Math.round(job.progress * 100)}%</span>
          <span>{job.message}</span>
        </div>

        {job.logs.length ? (
          <div className="processing-log">
            {job.logs.slice(-3).map((line, index) => (
              <p key={index}>{line}</p>
            ))}
          </div>
        ) : null}

        {failed ? <p className="inline-error">{job.error ?? job.message}</p> : null}

        {done && result?.suggestions?.length ? (
          <div className="short-results">
            {result.suggestions.map((short, index) => (
              <div key={short.id} className="short-result">
                <span>{index + 1}</span>
                <strong>{short.title}</strong>
                <em>{Math.round(short.score)}</em>
              </div>
            ))}
          </div>
        ) : null}

        <div className="processing-actions">
          {done ? (
            <button type="button" className="btn btn-primary" onClick={onOpen}>
              Buka editor <ArrowRight size={14} />
            </button>
          ) : null}
          {failed ? (
            <>
              <button type="button" className="btn btn-primary" onClick={onOpen}>
                Buka project
              </button>
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                Tutup
              </button>
            </>
          ) : null}
          {!done && !failed ? (
            <span className="processing-note">
              Proses berjalan di server. Kamu akan diarahkan ke editor setelah selesai.
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
