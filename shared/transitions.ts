export type TransitionKind = 'dip' | 'flash' | 'cut';

export type TransitionLibraryItem = {
  id: string;
  label: string;
  kind: TransitionKind;
  color: string;
  durationFrames: number;
  description: string;
};

/**
 * Library transisi platform. UI memilih item dari katalog ini; project hanya
 * menyimpan transitionId + referensi dua klip, bukan definisi efeknya.
 * Efek saat ini adalah dip/flash di titik cut (overlap crossfade belum ada).
 */
export const TRANSITION_LIBRARY: TransitionLibraryItem[] = [
  {
    id: 'dip-black',
    label: 'Dip to Black',
    kind: 'dip',
    color: '#000000',
    durationFrames: 12,
    description: 'Layar meredup hitam lalu kembali ke klip berikutnya.',
  },
  {
    id: 'dip-white',
    label: 'Dip to White',
    kind: 'dip',
    color: '#F4F1E8',
    durationFrames: 12,
    description: 'Kilatan putih lembut, cocok untuk pergantian babak.',
  },
  {
    id: 'flash',
    label: 'Flash',
    kind: 'flash',
    color: '#FFFFFF',
    durationFrames: 6,
    description: 'Kilatan cepat tepat di titik potong.',
  },
  {
    id: 'hard-cut',
    label: 'Hard Cut',
    kind: 'cut',
    color: 'transparent',
    durationFrames: 1,
    description: 'Tanpa overlay — potongan langsung.',
  },
];

export const transitionById = (id: string): TransitionLibraryItem | undefined =>
  TRANSITION_LIBRARY.find((item) => item.id === id);
