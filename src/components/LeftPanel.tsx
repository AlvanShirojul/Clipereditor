import { useMemo, useState } from 'react';
import {
  AudioLines,
  Crop,
  Film,
  Gauge,
  Image as ImageIcon,
  Link2,
  Loader2,
  Maximize,
  MessageSquare,
  RefreshCw,
  Sparkles,
  Trash2,
  Type,
  Volume2,
  Wand2,
} from 'lucide-react';
import { api } from '../lib/api';
import { BrollReplaceModal } from './BrollReplaceModal';
import { SfxLibrary } from './SfxLibrary';
import { POPUP_ICON_LABEL, POPUP_ICONS, POPUP_THEMES } from '../../shared/popups';
import { useEditor } from '../store/editor';
import { cn, duration, timecode } from '../lib/format';
import {
  regenerateCaptions,
  videoClips,
  type BrollClip,
  type Clip,
  type Project,
  type TextClip,
  type VideoClip,
} from '../../shared/project';

function findClip(project: Project, id: string | undefined): Clip | null {
  if (!id) return null;
  for (const track of project.tracks) {
    const found = track.clips.find((clip) => clip.id === id);
    if (found) return found;
  }
  return null;
}

export function LeftPanel() {
  const project = useEditor((state) => state.project);
  const selection = useEditor((state) => state.selection);
  const update = useEditor((state) => state.update);
  const select = useEditor((state) => state.select);
  const toast = useEditor((state) => state.toast);
  const adopt = useEditor((state) => state.adopt);
  const [url, setUrl] = useState('');
  const [replacing, setReplacing] = useState(false);
  const [extending, setExtending] = useState(false);
  const [brollOpen, setBrollOpen] = useState(false);

  const clip = useMemo(
    () => (project ? findClip(project, selection?.id) : null),
    [project, selection?.id],
  );

  if (!project) return null;
  const source = project.source;
  const mainClips = videoClips(project);
  const canExtend = Boolean(
    source &&
      source.durationInFrames > 0 &&
      mainClips.length === 1 &&
      mainClips[0].fromOffset === 0 &&
      mainClips[0].durationInFrames < source.durationInFrames,
  );

  const extendToFull = async () => {
    setExtending(true);
    try {
      const response = await api.extendToFull(project.id);
      adopt(response.project);
      toast(`Timeline diperluas ke durasi penuh (${duration(response.project.durationInFrames, project.fps)})`, 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Gagal memperluas durasi', 'error');
    } finally {
      setExtending(false);
    }
  };

  const patchClip = (patch: Record<string, unknown>) => {
    if (!clip) return;
    update(
      (draft) => ({
        ...draft,
        tracks: draft.tracks.map((track) => ({
          ...track,
          clips: track.clips.map((item) => (item.id === clip.id ? ({ ...item, ...patch } as Clip) : item)),
        })),
      }),
      { history: false },
    );
  };

  const replaceSource = async () => {
    if (!url.trim()) return;
    setReplacing(true);
    try {
      const response = await api.importIntoProject(project.id, { url: url.trim() });
      adopt(response.project);
      setUrl('');
      toast('Sumber video diganti', 'success');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Gagal import', 'error');
    } finally {
      setReplacing(false);
    }
  };

  const removeClip = () => {
    if (!clip) return;
    update(
      (draft) => ({
        ...draft,
        tracks: draft.tracks.map((track) => ({
          ...track,
          clips: track.clips.filter((item) => item.id !== clip.id),
        })),
      }),
      { action: 'clip.deleted' },
    );
    if (clip.type === 'video' && videoClips(project).length > 1) {
      update((draft) => regenerateCaptions(draft), { history: false });
    }
    select(null);
  };

  return (
    <aside className="left-panel">
      <section className="panel-card source-card">
        <div className="panel-card-head">
          <h3>
            <Film size={14} /> Sumber
          </h3>
          {source ? <span className={`badge badge-${source.kind}`}>{source.kind}</span> : null}
        </div>
        {source ? (
          <>
            <div className="source-thumb">
              {source.thumbnail ? <img src={source.thumbnail} alt="" /> : <div className="thumb-fallback" />}
              <div className="source-thumb-shade" />
              <span className="source-duration">{duration(source.durationInFrames, project.fps)}</span>
            </div>
            <h4 className="source-title">{source.title}</h4>
            <p className="source-sub">{source.author || 'Tanpa author'}</p>
            <div className="source-stats">
              <span>{source.width}×{source.height}</span>
              <span>{source.durationInFrames} frame</span>
              <span>{source.fps ? `${Math.round(source.fps)} fps` : `${project.fps} fps`}</span>
            </div>
            <div className="source-stream">
              <span className={cn('dot', source.kind === 'youtube' ? 'live' : 'ok')} />
              Zero-download stream proxy
            </div>
            {canExtend ? (
              <button type="button" className="btn btn-ghost full" onClick={extendToFull} disabled={extending}>
                {extending ? <Loader2 className="spin" size={13} /> : <Maximize size={13} />}
                Muat durasi penuh · {duration(source.durationInFrames, project.fps)}
              </button>
            ) : null}
            <div className="source-replace">
              <div className="input-with-icon">
                <Link2 size={13} />
                <input
                  value={url}
                  placeholder="Ganti dengan URL YouTube / S3"
                  onChange={(event) => setUrl(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') void replaceSource();
                  }}
                />
              </div>
              <button type="button" className="icon-btn" onClick={replaceSource} disabled={replacing} title="Import">
                {replacing ? <Loader2 className="spin" size={14} /> : <RefreshCw size={14} />}
              </button>
            </div>
          </>
        ) : (
          <div className="source-empty">
            <ImageIcon size={22} />
            <p>Belum ada sumber. Import dari dashboard.</p>
          </div>
        )}
      </section>

      <SfxLibrary />

      {clip ? (
        <section className="panel-card inspector">
          <div className="panel-card-head">
            <h3>
              {clip.type === 'video' ? (
                <Crop size={14} />
              ) : clip.type === 'text' ? (
                <Type size={14} />
              ) : clip.type === 'sfx' ? (
                <AudioLines size={14} />
              ) : clip.type === 'popup' ? (
                <MessageSquare size={14} />
              ) : clip.type === 'broll' && clip.kind === 'card' ? (
                <Sparkles size={14} />
              ) : (
                <ImageIcon size={14} />
              )}
              Inspector
            </h3>
            <span className="badge">{clip.type}</span>
          </div>

          <label className="field compact">
            <span>Label</span>
            <input
              value={
                'label' in clip && clip.type !== 'broll'
                  ? clip.label
                  : clip.type === 'sfx'
                    ? clip.name
                    : clip.type === 'popup'
                      ? clip.text
                      : clip.type === 'broll'
                        ? clip.title || clip.label
                        : ''
              }
              onChange={(event) =>
                patchClip(
                  clip.type === 'sfx'
                    ? { name: event.target.value }
                    : clip.type === 'popup'
                      ? { text: event.target.value }
                      : clip.type === 'broll' && clip.kind === 'card'
                        ? { title: event.target.value }
                        : { label: event.target.value },
                )
              }
              placeholder="Nama klip"
            />
          </label>

          <div className="field-grid">
            <label className="field compact">
              <span>Mulai (frame)</span>
              <input
                type="number"
                value={clip.startFrame}
                min={0}
                onChange={(event) => patchClip({ startFrame: Math.max(0, Number(event.target.value)) })}
              />
            </label>
            <label className="field compact">
              <span>Durasi (frame)</span>
              <input
                type="number"
                value={clip.durationInFrames}
                min={1}
                onChange={(event) =>
                  patchClip({ durationInFrames: Math.max(1, Number(event.target.value)) })
                }
              />
            </label>
          </div>
          <p className="field-hint">
            {timecode(clip.startFrame, project.fps)} → {timecode(clip.startFrame + clip.durationInFrames, project.fps)} ·{' '}
            {(clip.durationInFrames / project.fps).toFixed(2)}s
          </p>

          {clip.type === 'sfx' ? (
            <>
              <label className="field compact">
                <span>
                  <Volume2 size={12} /> Volume <em>{Math.round(clip.volume * 100)}%</em>
                </span>
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.01}
                  value={clip.volume}
                  onChange={(event) => patchClip({ volume: Number(event.target.value) })}
                />
              </label>
              <div className="sfx-source">
                <AudioLines size={12} />
                <span>{clip.sfxId}</span>
                <code>{clip.src}</code>
              </div>
            </>
          ) : null}

          {clip.type === 'video' ? (
            <>
              <div className="field-grid">
                <label className="field compact">
                  <span>In point (sumber)</span>
                  <input
                    type="number"
                    value={(clip as VideoClip).fromOffset}
                    min={0}
                    onChange={(event) => patchClip({ fromOffset: Math.max(0, Number(event.target.value)) })}
                  />
                </label>
                <label className="field compact">
                  <span>Fit</span>
                  <select
                    value={(clip as VideoClip).style.fit}
                    onChange={(event) =>
                      patchClip({ style: { ...(clip as VideoClip).style, fit: event.target.value } })
                    }
                  >
                    <option value="cover">Cover (crop)</option>
                    <option value="contain">Contain (letterbox)</option>
                  </select>
                </label>
              </div>

              <label className="field compact">
                <span>
                  Scale <em>{((clip as VideoClip).style.scale * 100).toFixed(0)}%</em>
                </span>
                <input
                  type="range"
                  min={0.5}
                  max={2.5}
                  step={0.01}
                  value={(clip as VideoClip).style.scale}
                  onChange={(event) =>
                    patchClip({ style: { ...(clip as VideoClip).style, scale: Number(event.target.value) } })
                  }
                />
              </label>

              <div className="field-grid">
                <label className="field compact">
                  <span>Focus X</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={(clip as VideoClip).style.focusPoint.x}
                    onChange={(event) =>
                      patchClip({
                        style: {
                          ...(clip as VideoClip).style,
                          focusPoint: { ...(clip as VideoClip).style.focusPoint, x: Number(event.target.value) },
                        },
                      })
                    }
                  />
                </label>
                <label className="field compact">
                  <span>Focus Y</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={(clip as VideoClip).style.focusPoint.y}
                    onChange={(event) =>
                      patchClip({
                        style: {
                          ...(clip as VideoClip).style,
                          focusPoint: { ...(clip as VideoClip).style.focusPoint, y: Number(event.target.value) },
                        },
                      })
                    }
                  />
                </label>
              </div>

              <label className="field compact">
                <span>
                  <Volume2 size={12} /> Volume <em>{(clip as VideoClip).volume.toFixed(2)}</em>
                </span>
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.01}
                  value={(clip as VideoClip).volume}
                  onChange={(event) => patchClip({ volume: Number(event.target.value) })}
                />
              </label>

              <button
                type="button"
                className="btn btn-ghost full"
                onClick={() => useEditor.getState().toggleReframe()}
              >
                <Wand2 size={14} /> Smart reframe di preview
              </button>

              <button type="button" className="btn btn-ghost full" onClick={() => setBrollOpen(true)}>
                <ImageIcon size={14} /> Ganti dengan B-roll
              </button>
            </>
          ) : null}

          {clip.type === 'text' ? (
            <>
              <label className="field compact">
                <span>Teks caption</span>
                <textarea
                  rows={2}
                  value={(clip as TextClip).text}
                  onChange={(event) => patchClip({ text: event.target.value, words: [] })}
                />
              </label>
              <label className="field compact">
                <span>Animasi</span>
                <select
                  value={(clip as TextClip).animation}
                  onChange={(event) => patchClip({ animation: event.target.value })}
                >
                  <option value="pop">Pop-up</option>
                  <option value="slide">Slide</option>
                  <option value="fade">Fade</option>
                  <option value="none">Tanpa animasi</option>
                </select>
              </label>
            </>
          ) : null}

          {clip.type === 'broll' && clip.kind === 'card' ? (
            <>
              <label className="field compact">
                <span>Subtitle</span>
                <input
                  value={clip.subtitle}
                  onChange={(event) => patchClip({ subtitle: event.target.value })}
                  placeholder="Penjelasan singkat"
                />
              </label>
              <div className="field-grid">
                <label className="field compact">
                  <span>Icon</span>
                  <select value={clip.icon} onChange={(event) => patchClip({ icon: event.target.value })}>
                    {POPUP_ICONS.map((icon) => (
                      <option key={icon} value={icon}>
                        {POPUP_ICON_LABEL[icon]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field compact">
                  <span>Tema</span>
                  <select value={clip.theme} onChange={(event) => patchClip({ theme: event.target.value })}>
                    {POPUP_THEMES.map((theme) => (
                      <option key={theme} value={theme}>
                        {theme}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </>
          ) : null}

          {clip.type === 'popup' ? (
            <>
              <div className="field-grid">
                <label className="field compact">
                  <span>Jenis</span>
                  <select value={clip.kind} onChange={(event) => patchClip({ kind: event.target.value })}>
                    <option value="text">Teks</option>
                    <option value="icon">Icon</option>
                  </select>
                </label>
                <label className="field compact">
                  <span>Animasi</span>
                  <select
                    value={clip.animation}
                    onChange={(event) => patchClip({ animation: event.target.value })}
                  >
                    <option value="pop">Pop</option>
                    <option value="slide-up">Slide up</option>
                    <option value="fade">Fade</option>
                    <option value="none">Tanpa animasi</option>
                  </select>
                </label>
              </div>
              <div className="field-grid">
                <label className="field compact">
                  <span>Icon</span>
                  <select value={clip.icon} onChange={(event) => patchClip({ icon: event.target.value })}>
                    {POPUP_ICONS.map((icon) => (
                      <option key={icon} value={icon}>
                        {POPUP_ICON_LABEL[icon]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field compact">
                  <span>Ukuran {clip.size.toFixed(2)}×</span>
                  <input
                    type="range"
                    min={0.5}
                    max={3}
                    step={0.05}
                    value={clip.size}
                    onChange={(event) => patchClip({ size: Number(event.target.value) })}
                  />
                </label>
              </div>
              <div className="field-grid">
                <label className="field compact">
                  <span>Posisi X</span>
                  <input
                    type="number"
                    min={0}
                    max={1}
                    step={0.01}
                    value={clip.x}
                    onChange={(event) => patchClip({ x: Number(event.target.value) })}
                  />
                </label>
                <label className="field compact">
                  <span>Posisi Y</span>
                  <input
                    type="number"
                    min={0}
                    max={1}
                    step={0.01}
                    value={clip.y}
                    onChange={(event) => patchClip({ y: Number(event.target.value) })}
                  />
                </label>
              </div>
              <div className="field-grid">
                <label className="field compact">
                  <span>Warna teks</span>
                  <input
                    type="color"
                    value={clip.color.startsWith('#') ? clip.color : '#0B0D10'}
                    onChange={(event) => patchClip({ color: event.target.value })}
                  />
                </label>
                <label className="field compact">
                  <span>Background</span>
                  <input
                    type="color"
                    value={clip.background.startsWith('#') ? clip.background : '#C8FF3D'}
                    onChange={(event) => patchClip({ background: event.target.value })}
                  />
                </label>
              </div>
              <label className="field compact">
                <span>Rotasi {clip.rotation}°</span>
                <input
                  type="range"
                  min={-30}
                  max={30}
                  step={1}
                  value={clip.rotation}
                  onChange={(event) => patchClip({ rotation: Number(event.target.value) })}
                />
              </label>
            </>
          ) : null}

          {clip.type === 'broll' ? (
            <>
              <label className="field compact">
                <span>Opacity {(clip as BrollClip).opacity.toFixed(2)}</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={(clip as BrollClip).opacity}
                  onChange={(event) => patchClip({ opacity: Number(event.target.value) })}
                />
              </label>
              <label className="field compact">
                <span>Radius</span>
                <input
                  type="range"
                  min={0}
                  max={120}
                  step={1}
                  value={(clip as BrollClip).radius}
                  onChange={(event) => patchClip({ radius: Number(event.target.value) })}
                />
              </label>
            </>
          ) : null}

          <div className="inspector-actions">
            <button type="button" className="btn btn-danger-ghost" onClick={removeClip}>
              <Trash2 size={13} /> Hapus
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                useEditor.getState().seek(clip.startFrame);
                select(null);
              }}
            >
              Tutup
            </button>
          </div>
        </section>
      ) : (
        <section className="panel-card hints-card">
          <div className="panel-card-head">
            <h3>
              <Sparkles size={14} /> Human-in-the-loop
            </h3>
          </div>
          <ul className="shortcut-list">
            <li><kbd>Space</kbd> play / pause</li>
            <li><kbd>←</kbd> <kbd>→</kbd> geser 1 frame</li>
            <li><kbd>Shift</kbd> + <kbd>←</kbd> 1 detik</li>
            <li><kbd>S</kbd> split di playhead</li>
            <li><kbd>Del</kbd> hapus klip terpilih</li>
            <li><kbd>Ctrl</kbd> + <kbd>Z</kbd> undo</li>
          </ul>
          <p className="hint-note">
            AI agent menulis ke JSON state yang sama dengan timelinemu. Setiap perubahan punya revisi & bisa di-undo.
          </p>
        </section>
      )}

      <section className="panel-card metric-card">
        <div>
          <Gauge size={14} />
          <span>State revisi</span>
          <strong>#{project.revision}</strong>
        </div>
        <div>
          <Film size={14} />
          <span>Durasi</span>
          <strong>{duration(project.durationInFrames, project.fps)}</strong>
        </div>
      </section>

      <BrollReplaceModal
        open={brollOpen}
        projectId={project.id}
        clip={clip?.type === 'video' ? (clip as VideoClip) : null}
        onClose={() => setBrollOpen(false)}
      />
    </aside>
  );
}
