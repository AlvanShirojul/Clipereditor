import path from 'node:path';
import { PROJECTS_DIR } from './config';

export { PROJECTS_DIR };

export const projectDir = (id: string): string => path.join(PROJECTS_DIR, id);
export const projectThumbPath = (id: string): string => path.join(projectDir(id), 'thumb.jpg');
export const projectExportsDir = (id: string): string => path.join(projectDir(id), 'exports');
export const projectWorkDir = (id: string): string => path.join(projectDir(id), 'work');
