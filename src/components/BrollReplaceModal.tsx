import { useEffect, useState } from 'react';
import { ImagePlus, Link2, Loader2, Upload } from 'lucide-react';
import { Modal } from './Modal';
import { api } from '../lib/api';
import { useEditor } from '../store/editor';
import type { VideoClip } from '../../shared/project';
import { cn } from '../lib/format';

export function BrollReplaceModal({
  open,
  projectId,
  clip,
  onClose,
}: {
  open: boolean;
  projectId: string;
  clip: VideoClip | null;
  onClose: () => void;
}) {
  const update = useEditor((state) => state.update);
  const pushHistory = useEditor((state) => state.pushHistory);
  const select = useEditor((state) => state.select);
  const toast = useEditor((state) => state.toast);
  const project = useEditor((state) => state.project);
  const [url, setUrl] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [isVideo, setIsVideo] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setUrl('');
    setFile(null);
    setPreview(null);
    setIsVideo(false);
    setBusy(false);
  }, [open, clip?.id]);

  useEffect(() => {
    if (!file) return;
    const objectUrl = URL.createObjectURL(file);
    setPreview(objectUrl);
    setIsVideo(file.type.startsWith('video/'));
    return () => URL.revokeObjectURL(objectUrl);
  }, [file]);

  if (!clip) return null;
  const fps = project?.fps ?? 30;
  const rangeLabel = `${(clip.startFrame / fps).toFixed(2)}s → ${((clip.startFrame + clip.durationInFrames) / fps).toFixed(2)}s`;

  const apply = async () => {
    if (!file && !url.trim()) {
      toast('Isi URL B-roll atau pilih file', 'warn');
      return;
    }
    setBusy(true);
    try {
      let src = url.trim();
      let media: 'image' | 'video' = /\.(mp4|webm|mov|m4v)(\?|$)/i.test(src) ? 'video' : 'image';
      if (file) {
        const uploaded = await api.uploadBroll(projectId, file);
        src = uploaded.url;
        media = uploaded.media;
      }
      const newId = `broll_${Date.now().toString(36)}`;
      pushHistory();
      update(
        (draft) => ({
          ...draft,
          tracks: draft.tracks.map((track) => {
            if (track.type !== 'broll') return track;
            return {
              ...track,
              hidden: false,
              clips: [
                ...track.clips,
                {
                  id: newId,
                  type: 'broll' as const,
                  src,
                  media,
                  kind: 'media' as const,
                  title: '',
                  subtitle: '',
                  icon: 'sparkles' as const,
                  theme: 'lime' as const,
                  startFrame: clip.startFrame,
                  durationInFrames: clip.durationInFrames,
                  label: `B-roll · ${clip.label || 'clip'}`.slice(0, 50),
                  fit: 'cover' as const,
                  focusPoint: { ...clip.style.focusPoint },
                  opacity: 1,
                  radius: 0,
                  ownerId: clip.id,
                },
              ],
            };
          }),
        }),
        { history: false, action: 'broll.replaced' },
      );
      select({ id: newId, type: 'broll' });
      toast('B-roll dipasang menutupi klip terpilih. Audio video asli tetap aktif.', 'success');
      onClose();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Gagal memasang B-roll', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Ganti visual klip dengan B-roll"
      subtitle={`Overlay full-frame pada ${rangeLabel}. Audio video asli tetap berjalan.`}
      width={540}
    >
      <label className="field">
        <span>
          <Link2 size={12} /> URL gambar / video B-roll
        </span>
        <input
          value={url}
          placeholder="https://…/broll.mp4 atau https://…/image.jpg"
          onChange={(event) => {
            setUrl(event.target.value);
            setFile(null);
            setPreview(event.target.value || null);
            setIsVideo(/\.(mp4|webm|mov|m4v)(\?|$)/i.test(event.target.value));
          }}
        />
      </label>

      <div className="broll-divider"><span>atau</span></div>

      <label className="broll-drop">
        <Upload size={18} />
        <strong>{file ? file.name : 'Upload gambar / video B-roll'}</strong>
        <small>JPG, PNG, WebP, MP4, WebM · maksimal 2GB</small>
        <input
          type="file"
          accept="image/*,video/*"
          hidden
          onChange={(event) => {
            setFile(event.target.files?.[0] ?? null);
            setUrl('');
          }}
        />
      </label>

      {preview ? (
        <div className={cn('broll-preview', isVideo && 'video')}>
          {isVideo ? (
            <video src={preview} muted autoPlay loop playsInline />
          ) : (
            <img src={preview} alt="Preview B-roll" />
          )}
          <span>{isVideo ? 'VIDEO' : 'IMAGE'}</span>
        </div>
      ) : (
        <div className="broll-empty">
          <ImagePlus size={18} />
          <p>Preview B-roll muncul di sini. Rasio mengikuti canvas {clip.style.fit === 'cover' ? 'cover' : 'contain'}.</p>
        </div>
      )}

      <footer className="modal-actions">
        <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
          Batal
        </button>
        <button type="button" className="btn btn-primary" onClick={apply} disabled={busy}>
          {busy ? <Loader2 className="spin" size={14} /> : <ImagePlus size={14} />}
          Pasang B-roll
        </button>
      </footer>
    </Modal>
  );
}
