import { FFMPEG } from './config';
import { HttpError } from './errors';
import { resolvePlayback, runProcess } from './media';
import { clamp, normalizeProject, regenerateCaptions, uid, type Project, type VideoClip } from '../shared/project';

export type SilenceRange = { startFrame: number; endFrame: number };

export async function detectSilences(project: Project, noiseDb = -40, minDuration = 0.35): Promise<SilenceRange[]> {
  if (!project.source) throw new HttpError(400, 'Project belum punya sumber video', 'no_source');
  const playback = await resolvePlayback(project);
  const args = [
    '-hide_banner',
    '-nostats',
    '-i',
    playback.input,
    '-af',
    `silencedetect=noise=${noiseDb}dB:d=${minDuration}`,
    '-f',
    'null',
    '-',
  ];
  const result = await runProcess(FFMPEG, args, { timeoutMs: 15 * 60_000 });
  const log = result.stderr;
  const ranges: SilenceRange[] = [];
  const starts = [...log.matchAll(/silence_start:\s*([\d.]+)/g)].map((match) => Number(match[1]));
  const ends = [...log.matchAll(/silence_end:\s*([\d.]+)/g)].map((match) => Number(match[1]));
  for (let index = 0; index < starts.length; index += 1) {
    const start = starts[index];
    const end = ends[index] ?? project.source.durationSec;
    if (end <= start) continue;
    ranges.push({
      startFrame: clamp(Math.round(start * project.fps), 0, project.source.durationInFrames),
      endFrame: clamp(Math.round(end * project.fps), 0, project.source.durationInFrames),
    });
  }
  return ranges;
}

/** Buang rentang hening dari setiap klip video, lalu resync caption. */
export function cutSilences(project: Project, ranges: SilenceRange[]): { project: Project; removedFrames: number } {
  const sorted = [...ranges].sort((a, b) => a.startFrame - b.startFrame);
  const clips: VideoClip[] = [];
  let removedFrames = 0;

  const track = project.tracks.find((item) => item.type === 'video');
  const sourceClips = (track?.clips ?? [])
    .filter((clip): clip is VideoClip => clip.type === 'video')
    .sort((a, b) => a.startFrame - b.startFrame);

  for (const clip of sourceClips) {
    let cursor = clip.fromOffset;
    const end = clip.fromOffset + clip.durationInFrames;
    let startFrame = clip.startFrame;
    for (const range of sorted) {
      if (range.endFrame <= cursor) continue;
      if (range.startFrame >= end) break;
      const cutStart = Math.max(cursor, range.startFrame);
      const cutEnd = Math.min(end, range.endFrame);
      if (cutStart > cursor) {
        const duration = cutStart - cursor;
        clips.push({
          ...clip,
          id: uid('clip'),
          startFrame,
          fromOffset: cursor,
          durationInFrames: duration,
        });
        startFrame += duration;
      }
      removedFrames += Math.max(0, cutEnd - cutStart);
      cursor = Math.max(cursor, cutEnd);
    }
    if (cursor < end) {
      clips.push({
        ...clip,
        id: uid('clip'),
        startFrame,
        fromOffset: cursor,
        durationInFrames: end - cursor,
      });
    }
  }

  const next = normalizeProject({
    ...project,
    tracks: project.tracks.map((item) => (item.type === 'video' ? { ...item, clips } : item)),
  });
  return { project: regenerateCaptions(next), removedFrames };
}
