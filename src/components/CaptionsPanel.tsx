import { useMemo, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  ArrowDownToLine,
  CaseUpper,
  Captions,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Type,
} from 'lucide-react';
import { useEditor } from '../store/editor';
import { api } from '../lib/api';
import { download, timecode } from '../lib/format';
import { captionClips, regenerateCaptions } from '../../shared/project';

export function CaptionsPanel() {
  const project = useEditor((state) => state.project);
  const update = useEditor((state) => state.update);
  const pushHistory = useEditor((state) => state.pushHistory);
  const toast = useEditor((state) => state.toast);
  const startJob = useEditor((state) => state.startJob);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);

  const cues = useMemo(() => (project ? captionClips(project) : []), [project]);
  if (!project) return null;
  const style = project.captionStyle;
  const filtered = query
    ? cues.filter((cue) => cue.text.toLowerCase().includes(query.toLowerCase()))
    : cues;

  const generate = async () => {
    setBusy(true);
    try {
      await useEditor.getState().save();
      const response = await api.transcribe(project.id, project.transcript.language || 'id');
      startJob(response.job);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Gagal transkripsi', 'error');
    } finally {
      setBusy(false);
    }
  };

  const resync = () => {
    pushHistory();
    update((draft) => regenerateCaptions(draft), { history: false });
    toast('Caption dipetakan ulang ke timeline', 'success');
  };

  const exportSrt = () => {
    const fps = project.fps;
    const toSrt = (seconds: number) => {
      const h = Math.floor(seconds / 3600);
      const m = Math.floor((seconds % 3600) / 60);
      const s = Math.floor(seconds % 60);
      const ms = Math.floor((seconds - Math.floor(seconds)) * 1000);
      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
    };
    const content = cues
      .map((cue, index) => {
        const text = style.uppercase ? cue.text.toUpperCase() : cue.text;
        return `${index + 1}\n${toSrt(cue.startFrame / fps)} --> ${toSrt((cue.startFrame + cue.durationInFrames) / fps)}\n${text}\n`;
      })
      .join('\n');
    download(`${project.name.replace(/\s+/g, '-').toLowerCase()}.srt`, content, 'text/plain');
  };

  return (
    <div className="captions-panel">
      <div className="caption-stats">
        <div>
          <Captions size={14} />
          <strong>{cues.length}</strong>
          <span>cue</span>
        </div>
        <div>
          <Type size={14} />
          <strong>{project.transcript.words.length}</strong>
          <span>kata</span>
        </div>
        <div>
          <Sparkles size={14} />
          <strong>{project.transcript.provider ? project.transcript.provider.split(':')[0] : '—'}</strong>
          <span>engine</span>
        </div>
      </div>

      <div className="caption-actions">
        <button type="button" className="btn btn-primary small" onClick={generate} disabled={busy}>
          {busy ? <Loader2 className="spin" size={13} /> : <Captions size={13} />}
          {cues.length ? 'Transkripsi ulang' : 'Generate caption'}
        </button>
        <button type="button" className="btn btn-ghost small" onClick={resync} disabled={cues.length === 0}>
          <RefreshCw size={13} /> Resync
        </button>
        <button type="button" className="btn btn-ghost small" onClick={exportSrt} disabled={cues.length === 0}>
          <ArrowDownToLine size={13} /> SRT
        </button>
      </div>

      {project.transcript.status === 'error' ? (
        <p className="inline-error">{project.transcript.error}</p>
      ) : null}

      <section className="style-studio">
        <div className="section-head">
          <h4>
            <Type size={13} /> Typography Studio
          </h4>
          <span className="section-model">{style.animation}</span>
        </div>

        <label className="field compact">
          <span>
            Font size <em>{style.fontSize}px</em>
          </span>
          <input
            type="range"
            min={28}
            max={110}
            value={style.fontSize}
            onChange={(event) => useEditor.getState().updateCaptionStyle({ fontSize: Number(event.target.value) })}
          />
        </label>

        <div className="field-grid">
          <label className="field compact">
            <span>
              Max kata <em>{style.maxWords}</em>
            </span>
            <input
              type="range"
              min={1}
              max={6}
              value={style.maxWords}
              onChange={(event) => useEditor.getState().updateCaptionStyle({ maxWords: Number(event.target.value) })}
            />
          </label>
          <label className="field compact">
            <span>
              Max karakter <em>{style.maxChars}</em>
            </span>
            <input
              type="range"
              min={10}
              max={42}
              value={style.maxChars}
              onChange={(event) => useEditor.getState().updateCaptionStyle({ maxChars: Number(event.target.value) })}
            />
          </label>
        </div>

        <div className="field compact">
          <span>Posisi</span>
          <div className="segmented">
            {(['top', 'center', 'bottom'] as const).map((position) => (
              <button
                key={position}
                type="button"
                className={style.position === position ? 'active' : ''}
                onClick={() => useEditor.getState().updateCaptionStyle({ position })}
              >
                {position === 'top' ? 'Atas' : position === 'center' ? 'Tengah' : 'Bawah'}
              </button>
            ))}
          </div>
        </div>

        <div className="field-grid">
          <label className="field compact">
            <span>Warna teks</span>
            <input
              type="color"
              value={style.color}
              onChange={(event) => useEditor.getState().updateCaptionStyle({ color: event.target.value })}
            />
          </label>
          <label className="field compact">
            <span>Active word</span>
            <input
              type="color"
              value={style.activeColor}
              onChange={(event) => useEditor.getState().updateCaptionStyle({ activeColor: event.target.value })}
            />
          </label>
          <label className="field compact">
            <span>Outline</span>
            <input
              type="color"
              value={style.outlineColor}
              onChange={(event) => useEditor.getState().updateCaptionStyle({ outlineColor: event.target.value })}
            />
          </label>
        </div>

        <label className="field compact">
          <span>
            Ketebalan outline <em>{style.outlineWidth}px</em>
          </span>
          <input
            type="range"
            min={0}
            max={10}
            step={0.5}
            value={style.outlineWidth}
            onChange={(event) => useEditor.getState().updateCaptionStyle({ outlineWidth: Number(event.target.value) })}
          />
        </label>

        <div className="field-grid">
          <label className="field compact">
            <span>Animasi</span>
            <select
              value={style.animation}
              onChange={(event) =>
                useEditor.getState().updateCaptionStyle({ animation: event.target.value as typeof style.animation })
              }
            >
              <option value="pop">Pop-up kinetic</option>
              <option value="slide">Slide up</option>
              <option value="fade">Fade</option>
              <option value="none">Statis</option>
            </select>
          </label>
          <label className="field compact">
            <span>Margin bawah <em>{style.marginV}px</em></span>
            <input
              type="range"
              min={0}
              max={500}
              step={10}
              value={style.marginV}
              onChange={(event) => useEditor.getState().updateCaptionStyle({ marginV: Number(event.target.value) })}
            />
          </label>
        </div>

        <div className="toggle-row">
          <button
            type="button"
            className={`toggle ${style.uppercase ? 'on' : ''}`}
            onClick={() => useEditor.getState().updateCaptionStyle({ uppercase: !style.uppercase })}
          >
            <CaseUpper size={13} /> UPPERCASE
          </button>
          <button
            type="button"
            className={`toggle ${style.backdrop ? 'on' : ''}`}
            onClick={() => useEditor.getState().updateCaptionStyle({ backdrop: !style.backdrop })}
          >
            <AlignCenter size={13} /> Backdrop
          </button>
          <button type="button" className="toggle" onClick={resync}>
            <AlignLeft size={13} /> Terapkan grouping
          </button>
        </div>
      </section>

      <div className="caption-search">
        <Search size={13} />
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Cari caption…" />
      </div>

      <div className="cue-list">
        {filtered.length === 0 ? (
          <p className="empty-note">
            {cues.length === 0
              ? 'Caption dibuat otomatis dari Whisper word-level dan dipetakan ke timeline.'
              : 'Tidak ada cue yang cocok.'}
          </p>
        ) : (
          filtered.map((cue) => (
            <div key={cue.id} className="cue-row">
              <button
                type="button"
                className="cue-time"
                onClick={() => useEditor.getState().seek(cue.startFrame)}
              >
                {timecode(cue.startFrame, project.fps)}
              </button>
              <textarea
                rows={1}
                value={cue.text}
                onFocus={() => pushHistory()}
                onChange={(event) =>
                  update(
                    (draft) => ({
                      ...draft,
                      tracks: draft.tracks.map((track) =>
                        track.type === 'captions'
                          ? {
                              ...track,
                              clips: track.clips.map((clip) =>
                                clip.id === cue.id && clip.type === 'text'
                                  ? { ...clip, text: event.target.value, words: [] }
                                  : clip,
                              ),
                            }
                          : track,
                      ),
                    }),
                    { history: false },
                  )
                }
              />
            </div>
          ))
        )}
      </div>
    </div>
  );
}
