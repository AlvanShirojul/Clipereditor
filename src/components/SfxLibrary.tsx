import { useEffect, useRef, useState } from 'react';
import { AudioLines, Pause, Play, Plus, Search } from 'lucide-react';
import { SFX_CATEGORY_LABEL, SFX_LIBRARY, type SfxItem } from '../../shared/sfx';
import { useEditor } from '../store/editor';
import { cn } from '../lib/format';
import { videoClipAt, type SfxClip } from '../../shared/project';

export function SfxLibrary() {
  const project = useEditor((state) => state.project);
  const playhead = useEditor((state) => state.playhead);
  const selection = useEditor((state) => state.selection);
  const update = useEditor((state) => state.update);
  const pushHistory = useEditor((state) => state.pushHistory);
  const select = useEditor((state) => state.select);
  const toast = useEditor((state) => state.toast);
  const [query, setQuery] = useState('');
  const [playing, setPlaying] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
    };
  }, []);

  if (!project) return null;

  const filtered = SFX_LIBRARY.filter((item) => {
    if (!query.trim()) return true;
    const haystack = `${item.label} ${item.id} ${item.category} ${item.tags.join(' ')}`.toLowerCase();
    return haystack.includes(query.toLowerCase());
  });

  const preview = (item: SfxItem) => {
    if (playing === item.id) {
      audioRef.current?.pause();
      setPlaying(null);
      return;
    }
    audioRef.current?.pause();
    const audio = new Audio(item.file);
    audio.volume = item.defaultVolume;
    audioRef.current = audio;
    audio.onended = () => setPlaying(null);
    audio.onerror = () => {
      setPlaying(null);
      toast(`Gagal memutar ${item.label}`, 'error');
    };
    void audio.play();
    setPlaying(item.id);
  };

  const add = (item: SfxItem) => {
    const start = Math.max(0, Math.min(playhead, project.durationInFrames));
    const startFrame = Math.min(start, Math.max(0, project.durationInFrames - 1));
    const maxFrames = Math.max(project.fps * 2, project.durationInFrames - startFrame);
    const durationInFrames = Math.max(
      1,
      Math.min(Math.round(item.durationSec * project.fps), maxFrames),
    );
    const id = `sfx_${Date.now().toString(36)}`;
    const owner =
      (selection?.type === 'video'
        ? project.tracks
            .flatMap((track) => track.clips)
            .find((clip) => clip.id === selection.id && clip.type === 'video')
        : null) ?? videoClipAt(project, startFrame);
    const clip: SfxClip = {
      id,
      type: 'sfx',
      sfxId: item.id,
      src: item.file,
      name: item.label,
      ownerId: owner?.id,
      startFrame,
      durationInFrames,
      volume: item.defaultVolume,
    };
    pushHistory();
    update(
      (draft) => {
        const audioTrack = draft.tracks.find((track) => track.type === 'audio');
        if (!audioTrack) {
          return {
            ...draft,
            tracks: [
              ...draft.tracks,
              {
                id: 'track-audio',
                name: 'SFX Library',
                type: 'audio' as const,
                hidden: false,
                muted: false,
                locked: false,
                clips: [clip],
              },
            ],
          };
        }
        return {
          ...draft,
          tracks: draft.tracks.map((track) =>
            track.id === audioTrack.id ? { ...track, clips: [...track.clips, clip] } : track,
          ),
        };
      },
      { history: false, action: 'sfx.added' },
    );
    select({ id, type: 'sfx' });
    toast(`${item.label} ditambahkan di ${(startFrame / project.fps).toFixed(2)}s`, 'success');
  };

  return (
    <section className="panel-card sfx-card">
      <div className="panel-card-head">
        <h3>
          <AudioLines size={14} /> SFX Library
        </h3>
        <span className="badge">{SFX_LIBRARY.length}</span>
      </div>
      <div className="sfx-search">
        <Search size={12} />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Cari sound…"
        />
      </div>
      <div className="sfx-list">
        {filtered.map((item) => (
          <div key={item.id} className="sfx-item">
            <button
              type="button"
              className={cn('sfx-play', playing === item.id && 'playing')}
              onClick={() => preview(item)}
              title="Preview"
            >
              {playing === item.id ? <Pause size={11} /> : <Play size={11} />}
            </button>
            <div className="sfx-meta">
              <strong>{item.label}</strong>
              <small>
                {SFX_CATEGORY_LABEL[item.category]} · {item.durationSec.toFixed(2)}s
              </small>
            </div>
            <button type="button" className="sfx-add" onClick={() => add(item)} title="Tambah di playhead">
              <Plus size={12} />
            </button>
          </div>
        ))}
        {filtered.length === 0 ? <p className="empty-note">Tidak ada sound yang cocok.</p> : null}
      </div>
      <p className="sfx-hint">Klik + untuk menaruh SFX di playhead (A1). SFX 40% · audio video 100%.</p>
    </section>
  );
}
