import fs from 'node:fs/promises';
import path from 'node:path';
import { projectDir } from './store';
import type { Project } from '../shared/project';

export async function copyThumbnail(source: Project['source'], target: string) {
  const owner = source?.thumbnail?.match(/^\/api\/projects\/([\w-]+)\/thumb$/)?.[1];
  if (!source || !owner || owner === target) return;
  try {
    await fs.copyFile(path.join(projectDir(owner), 'thumb.jpg'), path.join(projectDir(target), 'thumb.jpg'));
    source.thumbnail = '/api/projects/' + target + '/thumb';
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    source.thumbnail = undefined;
  }
}

export async function copyMedia(project: Project, target: string) {
  await copyThumbnail(project.source, target);
  const copied = new Set<string>();
  for (const track of project.tracks) {
    for (const clip of track.clips) {
      if (!('src' in clip)) continue;
      const match = clip.src.match(/^\/api\/projects\/([\w-]+)\/(stream|audio|broll\/([\w-]+\.[a-z0-9]+))$/i);
      if (!match) continue;
      const [, owner, route, file] = match;
      if (file && !copied.has(file)) {
        const dir = path.join(projectDir(target), 'broll');
        await fs.mkdir(dir, {recursive:true});
        await fs.copyFile(path.join(projectDir(owner), 'broll', file), path.join(dir, file));
        copied.add(file);
      }
      clip.src = '/api/projects/' + target + '/' + route;
    }
  }
}
