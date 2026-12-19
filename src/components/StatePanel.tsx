import { useEffect, useMemo, useState } from 'react';
import { Check, Clipboard, Code2, Download, History, Redo2, RotateCcw, Undo2 } from 'lucide-react';
import { useEditor } from '../store/editor';
import { api, type RevisionInfo } from '../lib/api';
import { download, relativeTime } from '../lib/format';
import { captionClips, videoClips } from '../../shared/project';

const escapeHtml = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function highlightJson(json: string): string {
  return escapeHtml(json).replace(
    /("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g,
    (match) => {
      let cls = 'json-number';
      if (match.startsWith('"')) cls = match.endsWith(':') ? 'json-key' : 'json-string';
      else if (/true|false/.test(match)) cls = 'json-bool';
      else if (/null/.test(match)) cls = 'json-null';
      return `<span class="${cls}">${match}</span>`;
    },
  );
}

export function StatePanel() {
  const project = useEditor((state) => state.project);
  const adopt = useEditor((state) => state.adopt);
  const undo = useEditor((state) => state.undo);
  const redo = useEditor((state) => state.redo);
  const toast = useEditor((state) => state.toast);
  const [revisions, setRevisions] = useState<RevisionInfo[]>([]);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!project) return;
    void api.revisions(project.id).then((response) => setRevisions(response.revisions)).catch(() => undefined);
  }, [project?.id, project?.revision]);

  const fullJson = useMemo(() => (project ? JSON.stringify(project, null, 2) : ''), [project]);
  const previewLimit = 140_000;
  const json = fullJson.length > previewLimit ? `${fullJson.slice(0, previewLimit)}\n… (preview dipotong — gunakan Copy/JSON untuk state lengkap)` : fullJson;
  if (!project) return null;

  const copy = async () => {
    await navigator.clipboard.writeText(fullJson);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const restore = async (revision: number) => {
    if (!window.confirm(`Kembalikan state ke revisi #${revision}?`)) return;
    try {
      const response = await api.restoreRevision(project.id, revision);
      adopt(response.project);
      setRevisions((await api.revisions(project.id)).revisions);
      toast(`State dikembalikan ke revisi #${revision}`, 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Restore gagal', 'error');
    }
  };

  return (
    <div className="state-panel">
      <div className="state-meta">
        <div>
          <span className="state-label">VideoProjectState</span>
          <strong>v{project.version} · rev #{project.revision}</strong>
        </div>
        <div className="state-pills">
          <span>{project.fps} fps</span>
          <span>{project.width}×{project.height}</span>
          <span>{project.aspectRatio}</span>
        </div>
      </div>

      <div className="state-toolbar">
        <button type="button" className="btn btn-ghost small" onClick={undo}>
          <Undo2 size={13} /> Undo
        </button>
        <button type="button" className="btn btn-ghost small" onClick={redo}>
          <Redo2 size={13} /> Redo
        </button>
        <button type="button" className="btn btn-ghost small" onClick={copy}>
          {copied ? <Check size={13} /> : <Clipboard size={13} />} {copied ? 'Tersalin' : 'Copy'}
        </button>
        <button
          type="button"
          className="btn btn-ghost small"
          onClick={() => download(`${project.id}-rev${project.revision}.json`, fullJson)}
        >
          <Download size={13} /> JSON
        </button>
      </div>

      <div className="state-summary">
        <div>
          <span>Tracks</span>
          <strong>{project.tracks.length}</strong>
        </div>
        <div>
          <span>Video clips</span>
          <strong>{videoClips(project).length}</strong>
        </div>
        <div>
          <span>Captions</span>
          <strong>{captionClips(project).length}</strong>
        </div>
        <div>
          <span>Frames</span>
          <strong>{project.durationInFrames}</strong>
        </div>
      </div>

      <div className="json-view">
        <div className="json-head">
          <Code2 size={12} />
          <span>project.json</span>
          <span className="json-live">LIVE SSOT</span>
        </div>
        <pre dangerouslySetInnerHTML={{ __html: highlightJson(json) }} />
      </div>

      <section className="revision-section">
        <div className="section-head">
          <h4>
            <History size={13} /> Riwayat revisi
          </h4>
          <button
            type="button"
            className="icon-btn tiny"
            onClick={() => void api.revisions(project.id).then((response) => setRevisions(response.revisions))}
            title="Muat ulang riwayat"
          >
            <RotateCcw size={12} />
          </button>
        </div>
        <ul className="revision-list">
          {revisions.slice(0, 12).map((revision) => (
            <li key={revision.revision} className={revision.revision === project.revision ? 'current' : ''}>
              <span className="rev-number">#{revision.revision}</span>
              <span className="rev-time">{relativeTime(revision.updatedAt)}</span>
              {revision.revision === project.revision ? (
                <span className="rev-current">aktif</span>
              ) : (
                <button type="button" onClick={() => void restore(revision.revision)}>
                  Restore
                </button>
              )}
            </li>
          ))}
        </ul>
        <p className="field-hint">
          Setiap penyimpanan menulis snapshot immutable ke disk. AI agent dan editor manual berbagi revisi yang sama.
        </p>
      </section>
    </div>
  );
}
