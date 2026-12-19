import fs from 'node:fs/promises';
import path from 'node:path';
import { ROOT } from './config';

export type SkillMeta = {
  id: string;
  name: string;
  description: string;
};

const SKILLS_DIR = path.join(ROOT, 'skills');

function parseSkill(id: string, raw: string): SkillMeta {
  const front = /^---\s*\n([\s\S]*?)\n---/.exec(raw)?.[1] ?? '';
  const field = (key: string, fallback: string): string => {
    const match = new RegExp(`^${key}:\\s*"?(.*?)"?\\s*$`, 'm').exec(front);
    return match?.[1]?.trim() || fallback;
  };
  return {
    id,
    name: field('name', id),
    description: field('description', ''),
  };
}

export async function listSkills(): Promise<SkillMeta[]> {
  let entries: string[] = [];
  try {
    entries = await fs.readdir(SKILLS_DIR);
  } catch {
    return [];
  }
  const skills: SkillMeta[] = [];
  for (const entry of entries) {
    const file = path.join(SKILLS_DIR, entry, 'SKILL.md');
    try {
      const raw = await fs.readFile(file, 'utf8');
      skills.push(parseSkill(entry, raw));
    } catch {
      // bukan folder skill
    }
  }
  return skills.sort((a, b) => a.name.localeCompare(b.name));
}

export async function loadSkill(id: string): Promise<{ meta: SkillMeta; body: string } | null> {
  if (!/^[a-z0-9-]+$/i.test(id)) return null;
  const file = path.join(SKILLS_DIR, id, 'SKILL.md');
  try {
    const raw = await fs.readFile(file, 'utf8');
    const body = raw.replace(/^---\s*\n[\s\S]*?\n---\s*\n?/, '').trim();
    return { meta: parseSkill(id, raw), body };
  } catch {
    return null;
  }
}
