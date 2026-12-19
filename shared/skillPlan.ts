import { z } from 'zod';
import { POPUP_ICONS, POPUP_THEMES } from './popups';

export const SkillPopupSchema = z.object({
  kind: z.enum(['text', 'icon']).default('text'),
  text: z.string().default(''),
  icon: z.enum(POPUP_ICONS).default('sparkles'),
  x: z.number().min(0).max(1).default(0.5),
  y: z.number().min(0).max(1).default(0.25),
  background: z.string().default('#C8FF3D'),
  color: z.string().default('#0B0D10'),
  animation: z.enum(['pop', 'slide-up', 'fade', 'none']).default('pop'),
});
export type SkillPopup = z.infer<typeof SkillPopupSchema>;

export const SkillSceneSchema = z.object({
  startFrame: z.number().int().min(0),
  endFrame: z.number().int().min(1),
  caption: z.string().default(''),
  visual: z.enum(['source', 'card']).default('source'),
  title: z.string().default(''),
  subtitle: z.string().default(''),
  icon: z.enum(POPUP_ICONS).default('sparkles'),
  theme: z.enum(POPUP_THEMES).default('lime'),
  popup: SkillPopupSchema.optional(),
  sfxId: z.string().optional(),
  transitionId: z.string().optional(),
});
export type SkillScene = z.infer<typeof SkillSceneSchema>;

export const SkillPlanSchema = z.object({
  title: z.string().default('Skill edit'),
  scenes: z.array(SkillSceneSchema).min(2).max(8),
});
export type SkillPlan = z.infer<typeof SkillPlanSchema>;

/** Plan deterministik saat AI tidak tersedia / gagal. */
export function fallbackSkillPlan(input: {
  title: string;
  durationInFrames: number;
  captions: Array<{ startFrame: number; endFrame: number; text: string }>;
}): SkillPlan {
  const duration = Math.max(2, input.durationInFrames);
  const usable = input.captions
    .filter((caption) => caption.endFrame > caption.startFrame)
    .sort((a, b) => a.startFrame - b.startFrame)
    .slice(0, 4);
  const ranges =
    usable.length >= 2
      ? usable.map((caption) => ({ start: caption.startFrame, end: caption.endFrame, text: caption.text }))
      : Array.from({ length: 4 }, (_, index) => {
          const start = Math.round((duration / 4) * index);
          const end = index === 3 ? duration : Math.round((duration / 4) * (index + 1));
          const words = (usable[0]?.text || input.title).split(/\s+/).filter(Boolean);
          const chunkSize = Math.max(1, Math.ceil(words.length / 4));
          return {
            start,
            end,
            text: words.slice(index * chunkSize, (index + 1) * chunkSize).join(' ') || input.title,
          };
        });

  return {
    title: input.title,
    scenes: ranges.map((range, index) => ({
      startFrame: range.start,
      endFrame: Math.max(range.start + 1, range.end),
      caption: range.text.slice(0, 120),
      visual: index % 2 === 0 ? 'card' : 'source',
      title: (index === 0 ? input.title : range.text.split(/\s+/).slice(0, 4).join(' ')).toUpperCase().slice(0, 40),
      subtitle: index === 0 ? 'Dibuat dengan skill' : '',      icon: index === 0 ? 'rocket' : index === ranges.length - 1 ? 'sparkles' : 'zap',
      theme: index % 2 === 0 ? 'lime' : 'dark',
      popup:
        index === 1
          ? {
              kind: 'text' as const,
              text: 'JANGAN SKIP',
              icon: 'sparkles' as const,
              x: 0.5,
              y: 0.24,
              background: '#C8FF3D',
              color: '#0B0D10',
              animation: 'pop' as const,
            }
          : undefined,
      sfxId: index === 0 ? 'whoosh' : index === ranges.length - 1 ? 'ding' : 'pop',
      transitionId: 'dip-black',
    })),
  };
}
