import fs from 'node:fs/promises';
import path from 'node:path';
import { mutateProject, mustGetProject } from './store';
import { badRequest } from './errors';
import {
  downloadImage,
  isYoutube,
  makeThumbnail,
  probeMedia,
  putStreamCache,
  resolveYoutube,
  ytDlpAvailable,
} from './media';
import { projectThumbPath } from './paths';
import { normalizeProject, uid, type Project, type Source, type VideoClip } from '../shared/project';

export type ImportInput = { url?: string; filePath?: string; title?: string };
export type IngestResult = { project: Project; source: Source; warning?: string };

function initialClip(projectId: string, source: Source, fps: number): VideoClip {
  return {
    id: uid('clip'),
    type: 'video',
    sourceId: source.id,
    src: `/api/projects/${projectId}/stream`,
    startFrame: 0,
    durationInFrames: Math.max(1, source.durationInFrames || Math.round(fps * 30)),
    fromOffset: 0,
    label: 'Opening',
    volume: 1,
    muted: false,
    style: { scale: 1, focusPoint: { x: 0.5, y: 0.5 }, fit: 'cover', rotate: 0 },
    effects: { blur: 0, playbackRate: 1, brightness: 1, saturation: 1 },
  };
}

export async function ingestSource(projectId: string, input: ImportInput): Promise<IngestResult> {
  const project = await mustGetProject(projectId);
  const fps = project.fps || 30;
  const url = input.url?.trim();
  const filePath = input.filePath?.trim();
  if (!url && !filePath) throw badRequest('Butuh URL video atau file lokal');

  let source: Source;
  let warning: string | undefined;

  if (url) {
    if (!/^https?:\/\//i.test(url)) throw badRequest('URL harus diawali http:// atau https://');
    if (isYoutube(url)) {
      if (!(await ytDlpAvailable())) {
        throw badRequest('yt-dlp belum tersedia. Jalankan `npm run setup:tools`.');
      }
      const resolved = await resolveYoutube(url);
      putStreamCache(projectId, resolved);
      const durationSec = resolved.durationSec || 0;
      source = {
        id: uid('src'),
        kind: 'youtube',
        origin: url,
        title: resolved.title,
        author: resolved.author,
        durationSec,
        durationInFrames: Math.round(durationSec * fps),
        width: resolved.width,
        height: resolved.height,
        fps: resolved.fps,
        audioOnly: !resolved.previewUrl,
        previewAudio: resolved.previewIsMuxed ? 'embedded' : resolved.audioUrl ? 'separate' : 'none',
        stream: {
          previewUrl: resolved.previewUrl,
          videoUrl: resolved.videoUrl,
          audioUrl: resolved.audioUrl,
          headers: resolved.headers,
          expiresAt: resolved.expiresAt,
        },
        probe: {},
      };
      if (!resolved.previewUrl) {
        warning = 'Preview memakai stream video tanpa audio (format progresif tidak tersedia).';
      } else if (!resolved.previewIsMuxed && resolved.audioUrl) {
        warning = 'Preview memakai video DASH + track audio terpisah (diputar tersinkron di player).';
      }
      const thumbFile = projectThumbPath(projectId);
      let ok = false;
      if (resolved.thumbnail) ok = await downloadImage(resolved.thumbnail, thumbFile);
      if (!ok && resolved.previewUrl) {
        try {
          await makeThumbnail(resolved.previewUrl, thumbFile, Math.min(3, durationSec / 3), resolved.headers);
          ok = true;
        } catch {
          // opsional
        }
      }
      if (ok) source.thumbnail = `/api/projects/${projectId}/thumb`;
    } else {
      const probe = await probeMedia(url);
      if (!probe.durationSec) throw badRequest('Durasi video tidak terbaca dari URL tersebut.');
      source = {
        id: uid('src'),
        kind: 'url',
        origin: url,
        title: input.title || decodeURIComponent(url.split('/').pop()?.split('?')[0] || 'Remote video'),
        author: new URL(url).hostname,
        durationSec: probe.durationSec,
        durationInFrames: Math.round(probe.durationSec * fps),
        width: probe.width,
        height: probe.height,
        fps: probe.fps,
        audioOnly: false,
        previewAudio: 'embedded',
        stream: { previewUrl: url },
        probe: {
          videoCodec: probe.videoCodec,
          audioCodec: probe.audioCodec,
          bitrate: probe.bitrate,
          sizeBytes: probe.sizeBytes,
        },
      };
      const thumbFile = projectThumbPath(projectId);
      try {
        await makeThumbnail(url, thumbFile, Math.min(3, probe.durationSec / 3));
        source.thumbnail = `/api/projects/${projectId}/thumb`;
      } catch {
        // opsional
      }
    }
  } else {
    const absolute = path.resolve(filePath!);
    const stat = await fs.stat(absolute).catch(() => null);
    if (!stat || !stat.isFile()) throw badRequest('File tidak ditemukan di path tersebut');
    const probe = await probeMedia(absolute);
    if (!probe.durationSec) throw badRequest('File tidak punya durasi yang bisa dibaca');
    source = {
      id: uid('src'),
      kind: 'upload',
      origin: absolute,
      title: input.title || path.basename(absolute, path.extname(absolute)),
      author: 'File lokal',
      durationSec: probe.durationSec,
      durationInFrames: Math.round(probe.durationSec * fps),
      width: probe.width,
      height: probe.height,
      fps: probe.fps,
      audioOnly: false,
      previewAudio: 'embedded',
      stream: {},
      probe: {
        videoCodec: probe.videoCodec,
        audioCodec: probe.audioCodec,
        bitrate: probe.bitrate,
        sizeBytes: probe.sizeBytes,
      },
    };
    const thumbFile = projectThumbPath(projectId);
    try {
      await makeThumbnail(absolute, thumbFile, Math.min(3, probe.durationSec / 3));
      source.thumbnail = `/api/projects/${projectId}/thumb`;
    } catch {
      // opsional
    }
  }

  const updated = await mutateProject(
    projectId,
    (current) => {
      const clip = initialClip(projectId, source, current.fps);
      const tracks = [
        { id: 'track-video', name: 'Main Video Stream', type: 'video' as const, hidden: false, muted: false, locked: false, clips: [clip] },
        { id: 'track-captions', name: 'Whisper Kinetic Subtitles', type: 'captions' as const, hidden: false, muted: false, locked: false, clips: [] },
        { id: 'track-broll', name: 'B-Roll / Overlay', type: 'broll' as const, hidden: false, muted: false, locked: false, clips: [] },
      ];
      return normalizeProject({
        ...current,
        name:
          current.name && !/^untitled$/i.test(current.name)
            ? current.name
            : (input.title || source.title).slice(0, 80),
        source,
        tracks,
        transcript: { status: 'idle', language: current.transcript.language, words: [], segments: [] },
        suggestions: [],
      });
    },
    {
      actor: 'human',
      action: 'source.imported',
      detail: `${source.kind} · ${source.title} · ${source.durationSec.toFixed(1)}s · ${source.durationInFrames}f`,
    },
  );

  return { project: updated, source, warning };
}
