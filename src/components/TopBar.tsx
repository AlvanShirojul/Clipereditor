import { useEffect, useState } from 'react';
import { ArrowLeft, ChevronDown, Download, ScrollText, Settings2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useEditor } from '../store/editor';
import type { AspectRatio } from '../../shared/project';

const ASPECTS: { value: AspectRatio; label: string }[] = [
  { value: '9:16', label: '9:16 · Shorts' },
  { value: '4:5', label: '4:5 · Feed' },
  { value: '1:1', label: '1:1 · Square' },
  { value: '16:9', label: '16:9 · Landscape' },
];

export function TopBar({ onSettings, onLogs }: { onSettings: () => void; onLogs: () => void }) {
  const project = useEditor((state) => state.project);
  const saveState = useEditor((state) => state.saveState);
  const setAspect = useEditor((state) => state.setAspect);
  const setPanel = useEditor((state) => state.setPanel);
  const update = useEditor((state) => state.update);
  const navigate = useNavigate();
  const [name, setName] = useState(project?.name ?? '');

  useEffect(() => {
    setName(project?.name ?? '');
  }, [project?.id]);

  if (!project) return null;

  const commitName = () => {
    const trimmed = name.trim();
    if (!trimmed || trimmed === project.name) {
      setName(project.name);
      return;
    }
    update((draft) => ({ ...draft, name: trimmed.slice(0, 80) }), { action: 'project.renamed' });
  };

  const saveLabel =
    saveState === 'saving'
      ? 'Menyimpan…'
      : saveState === 'error'
        ? 'Gagal menyimpan'
        : saveState === 'saved'
          ? 'Tersimpan'
          : 'Autosave';

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button type="button" className="icon-btn" onClick={() => navigate('/')} title="Kembali ke dashboard">
          <ArrowLeft size={16} />
        </button>
        <div className="brand small">
          <span className="logo-mark">R</span>
        </div>
        <div className="project-block">
          <input
            className="project-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            onBlur={commitName}
            onKeyDown={(event) => {
              if (event.key === 'Enter') (event.target as HTMLInputElement).blur();
            }}
            aria-label="Nama project"
          />
          <div className="project-meta">
            <span className="state-badge">VideoProjectState v{project.version}</span>
            <span>rev #{project.revision}</span>
            <span>{project.fps} fps</span>
            <span className={`save-indicator ${saveState}`}>
              <i /> {saveLabel}
            </span>
          </div>
        </div>
      </div>

      <div className="topbar-right">
        <label className="aspect-select">
          <span>Canvas</span>
          <select value={project.aspectRatio} onChange={(event) => setAspect(event.target.value as AspectRatio)}>
            {ASPECTS.map((aspect) => (
              <option key={aspect.value} value={aspect.value}>
                {aspect.label}
              </option>
            ))}
          </select>
          <ChevronDown size={13} />
        </label>
        <button type="button" className="icon-btn" onClick={onLogs} title="Log & diagnostik">
          <ScrollText size={16} />
        </button>
        <button type="button" className="icon-btn" onClick={onSettings} title="Pengaturan AI">
          <Settings2 size={16} />
        </button>
        <button type="button" className="btn btn-primary" onClick={() => setPanel('export')}>
          <Download size={14} /> Export
        </button>
      </div>
    </header>
  );
}
