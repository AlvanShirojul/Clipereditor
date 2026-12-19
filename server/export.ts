import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { FFMPEG, workDir } from './config';
import { HttpError } from './errors';
import { createJob, completeJob, failJob, jobLog, jobProgress, type Job } from './jobs';
import { resolveExportInputs, probeMedia, headerArgs, type MediaInput } from './media';
import { mustGetProject, mutateProject } from './store';
import { projectExportsDir } from './paths';
import { buildAss, buildSrt, exportDimensions } from './captions';
import { renderRemotion } from './remotionRender';
import { uid, videoClips, type Project, type VideoClip } from '../shared/project';

export type ExportOptions = {
  mode: 'remotion' | 'smart' | 'lossless';
  burnCaptions: boolean;
  normalizeLoudness: boolean;
  targetHeight?: number;
};

const slug = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32) || 'rangkai';

const stamp = (): string => {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
};

function runFfmpeg(args: string[], options: { cwd: string; total: number; onProgress: (value: number) => void }): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG, ['-hide_banner', '-y', '-progress', 'pipe:1', '-nostats', ...args], {
      cwd: options.cwd,
      windowsHide: true,
    });
    let stderr = '';
    let buffer = '';
    let last = 0;
    let settled = false;

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const match = /^out_time_(us|ms)=(\d+)/.exec(line.trim());
        if (!match || options.total <= 0) continue;
        const seconds = Number(match[2]) / 1_000_000;
        const value = Math.min(0.999, Math.max(0, seconds / options.total));
        if (value - last >= 0.004) {
          last = value;
          options.onProgress(value);
        }
      }
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
      if (stderr.length > 300_000) stderr = stderr.slice(-80_000);
    });
    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      reject(new HttpError(500, `Gagal menjalankan ffmpeg: ${error.message}`, 'ffmpeg_failed'));
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      if (code === 0) {
        options.onProgress(1);
        resolve();
      } else {
        reject(
          new HttpError(
            500,
            `ffmpeg gagal (exit ${code}). ${stderr.split('\n').filter(Boolean).slice(-5).join(' ').slice(0, 600)}`,
            'ffmpeg_failed',
          ),
        );
      }
    });
  });
}

const clipSeconds = (project: Project, clip: VideoClip): { start: number; duration: number } => ({
  start: clip.fromOffset / project.fps,
  duration: clip.durationInFrames / project.fps,
});

async function writeCaptionFiles(project: Project, dir: string, dims: { width: number; height: number }): Promise<void> {
  await fs.writeFile(path.join(dir, 'captions.ass'), buildAss(project, dims.width, dims.height), 'utf8');
  await fs.writeFile(path.join(dir, 'captions.srt'), buildSrt(project), 'utf8');
}

async function renderLossless(
  project: Project,
  clips: VideoClip[],
  dir: string,
  inputs: { video: MediaInput; audio?: MediaInput; embeddedAudio?: boolean },
  options: ExportOptions,
  job: Job,
): Promise<{ file: string; durationFrames: number; width: number; height: number }> {
  const total = clips.reduce((sum, clip) => sum + clip.durationInFrames, 0);
  const totalSeconds = total / project.fps;
  await writeCaptionFiles(project, dir, { width: project.width, height: project.height });

  for (const [index, clip] of clips.entries()) {
    const { start, duration } = clipSeconds(project, clip);
    const args = ['-ss', String(start), ...headerArgs(inputs.video.headers), '-i', inputs.video.input];
    if (inputs.audio) {
      args.push('-ss', String(start), ...headerArgs(inputs.audio.headers), '-i', inputs.audio.input);
    }
    args.push(
      '-t',
      String(duration),
      '-map',
      '0:v:0',
      '-map',
      inputs.audio ? '1:a:0' : '0:a:0?',
      '-c',
      'copy',
      '-avoid_negative_ts',
      'make_zero',
      '-movflags',
      '+faststart',
      `seg-${index}.mp4`,
    );
    jobLog(job.id, `Lossless cut ${index + 1}/${clips.length} @ ${start.toFixed(2)}s (${duration.toFixed(2)}s)`);
    await runFfmpeg(args, {
      cwd: dir,
      total: duration,
      onProgress: (value) => jobProgress(job.id, ((index + value) / clips.length) * 0.7, `Cut klip ${index + 1}/${clips.length}`),
    });
  }

  const list = clips.map((_clip, index) => `file 'seg-${index}.mp4'`).join('\n');
  await fs.writeFile(path.join(dir, 'concat.txt'), `${list}\n`, 'utf8');
  jobProgress(job.id, 0.74, 'Concat lossless (stream copy)');
  await runFfmpeg(['-f', 'concat', '-safe', '0', '-i', 'concat.txt', '-c', 'copy', '-movflags', '+faststart', 'master.mp4'], {
    cwd: dir,
    total: totalSeconds,
    onProgress: (value) => jobProgress(job.id, 0.7 + value * 0.12, 'Menggabungkan klip'),
  });

  const finalDir = projectExportsDir(project.id);
  await fs.mkdir(finalDir, { recursive: true });
  const finalFile = `rangkai-${slug(project.name)}-${stamp()}.mp4`;
  const finalPath = path.join(finalDir, finalFile);
  const sourceProbe = await probeMedia(path.join(dir, 'master.mp4')).catch(() => null);

  if (options.normalizeLoudness) {
    jobLog(job.id, `Normalisasi loudness ${project.settings.loudnessTarget} LUFS (audio re-encode)`);
    await runFfmpeg(
      [
        '-i',
        'master.mp4',
        '-c:v',
        'copy',
        '-af',
        `loudnorm=I=${project.settings.loudnessTarget}:TP=-1.5:LRA=11`,
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-movflags',
        '+faststart',
        'final.mp4',
      ],
      {
        cwd: dir,
        total: totalSeconds,
        onProgress: (value) => jobProgress(job.id, 0.84 + value * 0.14, 'Normalisasi audio -14 LUFS'),
      },
    );
    await fs.rename(path.join(dir, 'final.mp4'), finalPath);
  } else {
    await fs.rename(path.join(dir, 'master.mp4'), finalPath);
  }

  await fs.copyFile(path.join(dir, 'captions.srt'), path.join(finalDir, finalFile.replace(/\.mp4$/, '.srt')));
  return {
    file: finalFile,
    durationFrames: total,
    width: sourceProbe?.width || project.source?.width || project.width,
    height: sourceProbe?.height || project.source?.height || project.height,
  };
}

async function renderSmart(
  project: Project,
  clips: VideoClip[],
  dir: string,
  inputs: { video: MediaInput; audio?: MediaInput; embeddedAudio?: boolean },
  options: ExportOptions,
  job: Job,
): Promise<{ file: string; durationFrames: number; width: number; height: number }> {
  const dims = exportDimensions(project, options.targetHeight);
  const total = clips.reduce((sum, clip) => sum + clip.durationInFrames, 0);
  const totalSeconds = total / project.fps;
  await writeCaptionFiles(project, dir, dims);

  const args: string[] = [];
  const filters: string[] = [];
  const concatInputs: string[] = [];
  let inputIndex = 0;
  const separateAudio = Boolean(inputs.audio);
  const useAudio = separateAudio || inputs.embeddedAudio;

  for (const [index, clip] of clips.entries()) {
    const { start, duration } = clipSeconds(project, clip);
    const videoIndex = inputIndex;
    args.push('-ss', String(start), '-t', String(duration), ...headerArgs(inputs.video.headers), '-i', inputs.video.input);
    inputIndex += 1;
    filters.push(
      `[${videoIndex}:v]setpts=PTS-STARTPTS,scale=${dims.width}:${dims.height}:force_original_aspect_ratio=decrease,pad=${dims.width}:${dims.height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=${project.fps}[v${index}]`,
    );
    concatInputs.push(`[v${index}]`);

    let audioIndex: number | null = null;
    if (separateAudio) {
      audioIndex = inputIndex;
      args.push('-ss', String(start), '-t', String(duration), ...headerArgs(inputs.audio!.headers), '-i', inputs.audio!.input);
      inputIndex += 1;
    } else if (inputs.embeddedAudio) {
      audioIndex = videoIndex;
    }
    if (audioIndex !== null) {
      filters.push(`[${audioIndex}:a]asetpts=PTS-STARTPTS,aresample=48000[a${index}]`);
      concatInputs.push(`[a${index}]`);
    }
  }

  if (useAudio) {
    filters.push(`${concatInputs.join('')}concat=n=${clips.length}:v=1:a=1[v][a]`);
  } else {
    filters.push(`${concatInputs.join('')}concat=n=${clips.length}:v=1:a=0[v]`);
  }

  let videoLabel = '[v]';
  if (options.burnCaptions) {
    filters.push('[v]ass=captions.ass[vc]');
    videoLabel = '[vc]';
  }
  let audioLabel = '[a]';
  if (useAudio && options.normalizeLoudness) {
    filters.push(`[a]loudnorm=I=${project.settings.loudnessTarget}:TP=-1.5:LRA=11[ao]`);
    audioLabel = '[ao]';
  }

  const finalDir = projectExportsDir(project.id);
  await fs.mkdir(finalDir, { recursive: true });
  const finalFile = `rangkai-${slug(project.name)}-${stamp()}.mp4`;
  const finalPath = path.join(finalDir, finalFile);

  args.push('-filter_complex', filters.join(';'), '-map', videoLabel);
  if (useAudio) {
    args.push('-map', audioLabel);
  }
  args.push(
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '19',
    '-profile:v',
    'high',
    '-level',
    '4.2',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-ar',
    '48000',
    '-movflags',
    '+faststart',
    '-max_muxing_queue_size',
    '1024',
    finalPath,
  );

  jobLog(job.id, `Smart render ${clips.length} klip → ${dims.width}x${dims.height}${options.burnCaptions ? ' + caption' : ''}`);
  await runFfmpeg(args, {
    cwd: dir,
    total: totalSeconds,
    onProgress: (value) => jobProgress(job.id, 0.02 + value * 0.96, 'Render presisi (smart cut + caption)'),
  });

  await fs.copyFile(path.join(dir, 'captions.srt'), path.join(finalDir, finalFile.replace(/\.mp4$/, '.srt')));
  return { file: finalFile, durationFrames: total, width: dims.width, height: dims.height };
}

export function startExport(projectId: string, options: ExportOptions): Job {
  const job = createJob(projectId, 'export', 'Menyiapkan render');
  void (async () => {
    try {
      const project = await mustGetProject(projectId);
      if (!project.source) throw new HttpError(400, 'Project belum punya sumber video', 'no_source');
      const clips = videoClips(project).filter((clip) => clip.durationInFrames > 1);
      if (clips.length === 0) throw new HttpError(400, 'Timeline masih kosong', 'no_clips');

      let rendered: { file: string; width: number; height: number; durationFrames: number };

      if (options.mode === 'remotion') {
        jobLog(job.id, 'Mode Preview: render komposisi Remotion (rasio, reframe, B-roll, caption identik preview)');
        rendered = await renderRemotion(
          project,
          { normalizeLoudness: options.normalizeLoudness },
          (value, message) => jobProgress(job.id, value, message),
          (line) => jobLog(job.id, line),
        );
      } else {
        jobProgress(job.id, 0.02, 'Menyiapkan stream sumber (zero-download)');
        const inputs = await resolveExportInputs(project);
        jobLog(job.id, `Sumber ${inputs.video.kind} · ${inputs.width}x${inputs.height} · ${inputs.durationSec.toFixed(1)}s`);
        jobLog(
          job.id,
          `Audio: ${inputs.audio ? 'track terpisah (DASH)' : inputs.embeddedAudio ? 'menempel di video' : 'tidak ada'}`,
        );
        const dir = workDir(projectId, `export-${job.id}`);
        rendered =
          options.mode === 'lossless'
            ? await renderLossless(project, clips, dir, inputs, options, job)
            : await renderSmart(project, clips, dir, inputs, options, job);
        await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
      }

      jobProgress(job.id, 0.99, 'Menulis metadata');
      const finalPath = path.join(projectExportsDir(projectId), rendered.file);
      const stat = await fs.stat(finalPath);

      const record = {
        id: uid('exp'),
        at: new Date().toISOString(),
        mode: options.mode,
        width: rendered.width,
        height: rendered.height,
        burnCaptions: options.mode === 'remotion' ? true : options.burnCaptions,
        normalized: options.normalizeLoudness,
        durationFrames: rendered.durationFrames,
        file: rendered.file,
        sizeBytes: stat.size,
        status: 'ready' as const,
      };
      const updated = await mutateProject(
        projectId,
        (current) => ({ ...current, exports: [record, ...current.exports].slice(0, 30) }),
        {
          actor: 'agent',
          action: 'export.completed',
          detail: `${options.mode} · ${rendered.file} · ${(stat.size / 1_000_000).toFixed(1)}MB`,
        },
      );
      completeJob(
        job.id,
        {
          ...record,
          url: `/api/exports/${projectId}/${encodeURIComponent(rendered.file)}`,
          revision: updated.revision,
        },
        'Export selesai',
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      jobLog(job.id, `Gagal: ${message}`);
      failJob(job.id, message);
    }
  })();
  return job;
}
