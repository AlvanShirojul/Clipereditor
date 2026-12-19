import { z } from 'zod';
import { POPUP_ICONS, POPUP_THEMES } from './popups';

export const MotionSceneSchema = z.object({
  kind: z.enum(['title', 'words', 'stat', 'quote', 'icon', 'outro']),
  text: z.string().default(''),
  subtext: z.string().default(''),
  icon: z.enum(POPUP_ICONS).default('sparkles'),
  theme: z.enum(POPUP_THEMES).optional(),
});
export type MotionScene = z.infer<typeof MotionSceneSchema>;

export const MotionBrollSpecSchema = z.object({
  title: z.string().default('B-ROLL'),
  theme: z.enum(POPUP_THEMES).default('lime'),
  scenes: z.array(MotionSceneSchema).min(1).max(6),
  fps: z.number().int().min(15).max(60).default(30),
  width: z.number().int().min(320).max(4096).default(1080),
  height: z.number().int().min(320).max(4096).default(1920),
  durationInFrames: z.number().int().min(30).max(900).default(150),
});
export type MotionBrollSpec = z.infer<typeof MotionBrollSpecSchema>;

export function makeDefaultMotionSpec(): MotionBrollSpec {
  return {
    title: 'B-ROLL',
    theme: 'lime',
    fps: 30,
    width: 1080,
    height: 1920,
    durationInFrames: 150,
    scenes: [
      { kind: 'title', text: 'MOTION', subtext: 'Dibuat dengan Remotion', icon: 'sparkles' },
      { kind: 'words', text: 'SATU BEAT SATU IDE', subtext: '', icon: 'zap' },
      { kind: 'outro', text: 'RANGKAI', subtext: 'B-roll motion', icon: 'rocket' },
    ],
  };
}

const STOP_WORDS = new Set([
  'yang', 'dan', 'di', 'ke', 'dari', 'ini', 'itu', 'untuk', 'dengan', 'kamu', 'saya', 'kita',
  'the', 'and', 'that', 'this', 'with', 'you', 'for', 'are', 'is', 'a', 'an', 'to', 'of', 'in',
  'jadi', 'akan', 'bisa', 'ada', 'juga', 'sangat', 'lebih', 'atau', 'pada', 'sebagai',
]);

export function buildFallbackMotionSpec(input: {
  text: string;
  title?: string;
  durationInFrames: number;
  fps: number;
  width: number;
  height: number;
}): MotionBrollSpec {
  const clean = input.text.replace(/\s+/g, ' ').trim();
  const words = clean
    .replace(/[^\p{L}\p{N}\s%$.-]/gu, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 1 && !STOP_WORDS.has(word.toLowerCase()));
  const keywords = Array.from(new Set(words.map((word) => word.toUpperCase()))).slice(0, 5);
  const number =
    clean.match(/\d+(?:[.,]\d+)?\s?%/)?.[0] ??
    clean.match(/\b\d+(?:[.,]\d+)?\b/)?.[0];
  const firstPhrase = clean.split(/[.!?]/)[0]?.trim() || input.title || 'B-ROLL';
  const icon = /uang|profit|sales|jual|harga|rp|\$|dollar/i.test(clean)
    ? 'money'
    : /cepat|waktu|detik|tick|deadline/i.test(clean)
      ? 'clock'
      : /hati|suka|love|heart/i.test(clean)
        ? 'heart'
        : /bahaya|salah|error|alert|gagal/i.test(clean)
          ? 'alert'
          : /naik|growth|tumbuh|trend|meningkat/i.test(clean)
            ? 'trending'
            : 'sparkles';

  const scenes: MotionScene[] = [
    {
      kind: 'title',
      text: (input.title || firstPhrase).toUpperCase().slice(0, 42),
      subtext: firstPhrase.slice(0, 90),
      icon,
    },
    {
      kind: 'words',
      text: (keywords.slice(0, 4).join(' · ') || firstPhrase).toUpperCase().slice(0, 64),
      subtext: '',
      icon,
    },
  ];

  if (number) {
    scenes.push({
      kind: 'stat',
      text: number,
      subtext: firstPhrase.slice(0, 80),
      icon: 'target',
    });
  } else {
    scenes.push({
      kind: 'quote',
      text: firstPhrase.replace(/^["“]|["”]$/g, '').slice(0, 120),
      subtext: '',
      icon: 'sparkles',
    });
  }

  scenes.push({
    kind: 'outro',
    text: (input.title || 'RANGKAI').toUpperCase().slice(0, 28),
    subtext: 'Simpan untuk nanti',
    icon,
  });

  return {
    title: (input.title || firstPhrase).toUpperCase().slice(0, 42),
    theme: 'lime',
    fps: input.fps,
    width: input.width,
    height: input.height,
    durationInFrames: input.durationInFrames,
    scenes: scenes.slice(0, 4),
  };
}
