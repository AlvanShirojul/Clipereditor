export type SfxCategory = 'ui' | 'impact' | 'transition' | 'ambience';

export type SfxItem = {
  id: string;
  label: string;
  file: string;
  durationSec: number;
  category: SfxCategory;
  tags: string[];
  defaultVolume: number;
};

/**
 * SFX Library platform. File statis disajikan dari /sfx/<file>.
 * AI memilih item berdasarkan id — tidak membuat komponen/audio baru.
 */
export const SFX_LIBRARY: SfxItem[] = [
  {
    id: 'bass',
    label: 'Bass Drop',
    file: '/sfx/bass.wav',
    durationSec: 0.5,
    category: 'impact',
    tags: ['impact', 'drop', 'tebal'],
    defaultVolume: 0.4,
  },
  {
    id: 'click',
    label: 'UI Click',
    file: '/sfx/click.mp3',
    durationSec: 0.366,
    category: 'ui',
    tags: ['klik', 'ui', 'ringan'],
    defaultVolume: 0.4,
  },
  {
    id: 'correct',
    label: 'Correct',
    file: '/sfx/correct.mp3',
    durationSec: 1.32,
    category: 'ui',
    tags: ['benar', 'quiz', 'positif'],
    defaultVolume: 0.4,
  },
  {
    id: 'ding',
    label: 'Ding',
    file: '/sfx/ding.mp3',
    durationSec: 2.743,
    category: 'ui',
    tags: ['notifikasi', 'penanda', 'highlight'],
    defaultVolume: 0.4,
  },
  {
    id: 'kaching',
    label: 'Kaching',
    file: '/sfx/kaching.mp3',
    durationSec: 3.187,
    category: 'ui',
    tags: ['uang', 'profit', 'sales'],
    defaultVolume: 0.4,
  },
  {
    id: 'notify',
    label: 'Notify',
    file: '/sfx/notify.mp3',
    durationSec: 2.456,
    category: 'ui',
    tags: ['notifikasi', 'pesan', 'pop'],
    defaultVolume: 0.4,
  },
  {
    id: 'pad91',
    label: 'Pad Ambient 91s',
    file: '/sfx/pad91.wav',
    durationSec: 91.36,
    category: 'ambience',
    tags: ['background', 'ambience', 'lama', 'kalem'],
    defaultVolume: 0.4,
  },
  {
    id: 'pop',
    label: 'Pop',
    file: '/sfx/pop.wav',
    durationSec: 0.15,
    category: 'ui',
    tags: ['pop', 'teks', 'ringan'],
    defaultVolume: 0.4,
  },
  {
    id: 'pop-2',
    label: 'Pop 2',
    file: '/sfx/pop-2.mp3',
    durationSec: 0.72,
    category: 'ui',
    tags: ['pop', 'bubble', 'lucu'],
    defaultVolume: 0.4,
  },
  {
    id: 'riser',
    label: 'Riser',
    file: '/sfx/riser.wav',
    durationSec: 1.3,
    category: 'impact',
    tags: ['build up', 'transisi', 'tension'],
    defaultVolume: 0.4,
  },
  {
    id: 'shimmer',
    label: 'Shimmer',
    file: '/sfx/shimmer.wav',
    durationSec: 0.9,
    category: 'transition',
    tags: ['magic', 'sparkle', 'transisi'],
    defaultVolume: 0.4,
  },
  {
    id: 'tick',
    label: 'Tick',
    file: '/sfx/tick.wav',
    durationSec: 0.05,
    category: 'ui',
    tags: ['timer', 'kecil', 'cepat'],
    defaultVolume: 0.4,
  },
  {
    id: 'whoosh',
    label: 'Whoosh',
    file: '/sfx/whoosh.wav',
    durationSec: 0.42,
    category: 'transition',
    tags: ['transisi', 'slide', 'cepat'],
    defaultVolume: 0.4,
  },
];

export const SFX_BY_ID = new Map(SFX_LIBRARY.map((item) => [item.id, item]));

export const sfxById = (id: string): SfxItem | undefined => SFX_BY_ID.get(id);

export const SFX_CATEGORY_LABEL: Record<SfxCategory, string> = {
  ui: 'UI',
  impact: 'Impact',
  transition: 'Transisi',
  ambience: 'Ambience',
};
