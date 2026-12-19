import { geminiJSON } from './gemini';
import { effectiveKeys } from './settings';
import { clamp, uid, type Project, type Suggestion } from '../shared/project';

type Sentence = { startFrame: number; endFrame: number; text: string };

const HOOK_WORDS =
  /(rahasia|jangan|ternyata|padahal|kesalahan|salah|tips|trik|cara|kenapa|mengapa|bagaimana|gimana|bukan|tanpa|hanya|cuma|harus|wajib|bahaya|awas|hati-hati|untung|rugi|hasilnya|akhirnya|intinya|sebenarnya|fakta|mitos|stop|mulai|terbaik|terburuk|termurah|tercepat|gratis|jutaan|ribuan|persen|juta|miliar|secret|mistake|never|nobody|wrong|stop|why|how|tested|proven|percent|best|worst|free|nobody|hack|trick|truth|myth)/i;
const QUESTION = /^(apa|apakah|kenapa|mengapa|bagaimana|gimana|siapa|kapan|di ?mana|berapa|bolehkah|bisakah|pernahkah|kok)\b/i;
const PAYOFF = /(jadi|makanya|intinya|hasilnya|akhirnya|kesimpulannya|itulah|nah|karena itu|oleh karena itu|simpulannya|poinnya|kuncinya)/i;

const STOPWORDS = new Set(
  `yang dan di ke dari untuk dengan ini itu adalah akan pada juga tidak ada bisa sudah saya kamu kita kami mereka dia anda tapi atau kalau jika karena saat ketika setelah sebelum dalam atas bawah sangat lebih paling sekali gitu gini nya lah kah pun se ya oke ok nah jadi apa bagaimana kenapa cara harus bisa akan sudah belum masih hanya cuma juga semua banyak sedikit orang video kalian aku gue mereka nya sih dong deh kan ya nih tuh lah pun agar supaya oleh terhadap sebagai para suatu sebuah the and for with that this you your are was were will can just have has not but dari itu`.split(
    /\s+/,
  ),
);

const tokenize = (text: string): string[] => text.toLowerCase().match(/[a-z0-9]+/g) ?? [];

export function buildSentences(project: Project): Sentence[] {
  const fps = project.fps || 30;
  const words = project.transcript.words;
  const sentences: Sentence[] = [];

  if (words.length > 0) {
    let current: { startFrame: number; endFrame: number; text: string } | null = null;
    for (const word of [...words].sort((a, b) => a.startFrame - b.startFrame)) {
      const text = word.text.trim();
      if (!text) continue;
      if (!current) {
        current = { startFrame: word.startFrame, endFrame: word.endFrame, text };
        continue;
      }
      const gap = word.startFrame - current.endFrame;
      const joined = `${current.text} ${text}`;
      if (gap > Math.round(fps * 0.7) || joined.length > 110) {
        sentences.push(current);
        current = { startFrame: word.startFrame, endFrame: word.endFrame, text };
      } else {
        current.text = joined;
        current.endFrame = word.endFrame;
      }
      if (/[.!?…]$/.test(text)) {
        sentences.push(current);
        current = null;
      }
    }
    if (current) sentences.push(current);
  } else {
    for (const segment of project.transcript.segments) {
      const text = segment.text.trim();
      if (text) sentences.push({ startFrame: segment.startFrame, endFrame: segment.endFrame, text });
    }
  }

  return sentences.filter((sentence) => sentence.text.length > 1 && sentence.endFrame > sentence.startFrame);
}

export function topKeywords(project: Project, limit = 16): string[] {
  const frequency = new Map<string, number>();
  const texts = project.transcript.words.length
    ? project.transcript.words.map((word) => word.text)
    : project.transcript.segments.map((segment) => segment.text);
  for (const text of texts) {
    for (const word of tokenize(text)) {
      if (word.length < 5 || STOPWORDS.has(word) || /^\d+$/.test(word)) continue;
      frequency.set(word, (frequency.get(word) ?? 0) + 1);
    }
  }
  return [...frequency.entries()]
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([word]) => word);
}

type Candidate = {
  startFrame: number;
  endFrame: number;
  score: number;
  reasons: string[];
  firstSentence: string;
  text: string;
};

export function heuristicSuggestions(project: Project, brief = project.brief): Suggestion[] {
  const fps = project.fps;
  const durationFrames = project.source?.durationInFrames ?? project.durationInFrames;
  const sentences = buildSentences(project);
  if (sentences.length === 0) return [];
  const keywords = topKeywords(project);
  const keywordSet = new Set(keywords);
  const briefKeywords = tokenize(brief).filter((word) => word.length >= 4 && !STOPWORDS.has(word));
  const briefSet = new Set(briefKeywords);

  if (durationFrames <= fps * 20) {
    return [
      makeSuggestion(project, {
        startFrame: sentences[0].startFrame,
        endFrame: Math.min(durationFrames, sentences[sentences.length - 1].endFrame),
        title: titleFrom(sentences[0].text),
        hook: sentences[0].text,
        reason: 'Transkrip pendek — seluruh klip jadi kandidat.',
        score: 78,
        keywords,
      }),
    ];
  }

  const candidates: Candidate[] = [];
  const minFrames = Math.min(fps * 13, Math.max(fps * 8, Math.floor(durationFrames / 5)));
  const maxFrames = fps * 60;
  const targetFrames = fps * 28;

  for (let i = 0; i < sentences.length; i += 1) {
    let endIndex = i;
    while (endIndex < sentences.length - 1) {
      const nextDuration = sentences[endIndex + 1].endFrame - sentences[i].startFrame;
      if (nextDuration > maxFrames) break;
      endIndex += 1;
      if (nextDuration >= Math.min(fps * 16, Math.max(fps * 9, durationFrames / 5))) break;
      if (endIndex - i >= 6) break;
    }
    const span = sentences.slice(i, endIndex + 1);
    const startFrame = span[0].startFrame;
    const endFrame = span[span.length - 1].endFrame;
    const lengthFrames = endFrame - startFrame;
    if (lengthFrames < minFrames || lengthFrames > maxFrames + fps * 6) continue;
    const length = lengthFrames / fps;
    const text = span.map((sentence) => sentence.text).join(' ');
    const wordCount = tokenize(text).length;
    const pace = wordCount / Math.max(1, length);
    const reasons: string[] = [];
    let score = 42;

    const first = span[0].text.trim();
    const opensWithQuestion = QUESTION.test(first);
    if (opensWithQuestion) {
      score += 18;
      reasons.push('dibuka dengan pertanyaan');
    }
    const hookMatches = first.match(HOOK_WORDS)?.length ?? 0;
    if (hookMatches > 0) {
      score += Math.min(16, hookMatches * 6);
      reasons.push('hook kuat di pembuka');
    }
    if (/\d/.test(text)) {
      score += 5;
      reasons.push('ada angka/data');
    }
    if (text.includes('!')) score += 3;
    if (text.includes('?')) score += 3;

    const uniqueImportant = [...new Set(tokenize(text).filter((word) => keywordSet.has(word)))];
    score += Math.min(16, uniqueImportant.length * 4);
    if (uniqueImportant.length >= 3) reasons.push(`${uniqueImportant.length} kata kunci utama`);

    const briefHits = [...new Set(tokenize(text).filter((word) => briefSet.has(word)))];
    if (briefHits.length > 0) {
      score += Math.min(22, briefHits.length * 4);
      reasons.push(`sesuai brief: ${briefHits.slice(0, 3).join(', ')}`);
    }

    if (pace >= 2.1 && pace <= 4.8) {
      score += 8;
      reasons.push(`tempo ${pace.toFixed(1)} kata/dtk`);
    } else if (pace > 5.4) {
      score -= 6;
    }

    score += (1 - Math.abs(lengthFrames - targetFrames) / targetFrames) * 16;
    if (PAYOFF.test(span[span.length - 1].text)) {
      score += 10;
      reasons.push('punya penutup/kesimpulan');
    }
    if (startFrame < fps * 4 && (hookMatches > 0 || opensWithQuestion)) {
      score += 6;
      reasons.push('hook langsung di awal');
    }
    if (startFrame < fps * 3 && (hookMatches === 0 && !opensWithQuestion)) score -= 4;

    candidates.push({
      startFrame,
      endFrame,
      score: clamp(score, 35, 99),
      reasons,
      firstSentence: span[0].text,
      text,
    });
  }

  candidates.sort((a, b) => b.score - a.score);
  // Prefer distinct moments. On shorter recordings allow some shared context.
  let picked: Candidate[] = [];
  for (const threshold of [0.25, 0.4, 0.5]) {
    const pass: Candidate[] = [];
    for (const candidate of candidates) {
      const overlap = pass.some(other => {
        const shared = Math.min(candidate.endFrame, other.endFrame) - Math.max(candidate.startFrame, other.startFrame);
        return shared > threshold * Math.min(candidate.endFrame - candidate.startFrame, other.endFrame - other.startFrame);
      });
      if (!overlap) pass.push(candidate);
      if (pass.length >= 5) break;
    }
    if (pass.length > picked.length) picked = pass;
    if (picked.length >= 4) break;
  }

  return picked.map((candidate, index) =>
    makeSuggestion(project, {
      startFrame: candidate.startFrame,
      endFrame: candidate.endFrame,
      title: titleFrom(candidate.firstSentence),
      hook: candidate.firstSentence,
      reason:
        candidate.reasons.slice(0, 2).join(' · ') +
        ` · ${Math.round((candidate.endFrame - candidate.startFrame) / fps)} dtk` +
        (index === 0 ? ' · skor tertinggi' : ''),
      score: Math.round(candidate.score),
      keywords: candidate.reasons.length ? [...new Set(tokenize(candidate.text).filter((word) => keywordSet.has(word)))].slice(0, 6) : [],
    }),
  );
}

function titleFrom(text: string): string {
  const cleaned = text.replace(/^(jadi|oke|ok|nah|ya|gitu|dan|tapi)[,\s]+/i, '').replace(/\s+/g, ' ').trim();
  return cleaned.length <= 62 ? cleaned : `${cleaned.slice(0, 59).trimEnd()}…`;
}

function makeSuggestion(
  project: Project,
  input: {
    startFrame: number;
    endFrame: number;
    title: string;
    hook: string;
    reason: string;
    score: number;
    keywords: string[];
    origin?: Suggestion['origin'];
  },
): Suggestion {
  return {
    id: uid('sug'),
    title: input.title,
    hook: input.hook,
    reason: input.reason,
    startFrame: Math.round(input.startFrame),
    endFrame: Math.round(input.endFrame),
    score: Math.round(clamp(input.score, 0, 100)),
    keywords: input.keywords,
    status: 'pending',
    origin: input.origin ?? 'heuristic',
    createdAt: new Date().toISOString(),
  };
}

export async function geminiSuggestions(project: Project, brief = project.brief): Promise<Suggestion[]> {
  const keys = effectiveKeys();
  if (!keys.geminiKey) throw new Error('gemini-key-missing');
  const fps = project.fps;
  const sentences = buildSentences(project);
  if (sentences.length === 0) return [];
  const language = project.transcript.language || 'id';

  const budget = 15_000;
  const lines: string[] = [];
  let used = 0;
  for (const sentence of sentences) {
    const line = `[${(sentence.startFrame / fps).toFixed(1)}s - ${(sentence.endFrame / fps).toFixed(1)}s] ${sentence.text}`;
    if (used + line.length > budget) break;
    lines.push(line);
    used += line.length;
  }

  const payload = await geminiJSON<{
    clips?: Array<{ start?: number; end?: number; title?: string; hook?: string; reason?: string; score?: number }>;
  }>({
    system:
      'Kamu adalah Viral Hook Finder untuk video short-form (TikTok/Reels/YouTube Shorts) berbahasa Indonesia. Pilih momen dengan potensi viral tertinggi dan paling sesuai brief editor. Setiap klip 15-60 detik, mulai di awal kalimat, punya hook kuat dan penutup utuh. Balas HANYA JSON: {"clips":[{"start":12.3,"end":45.6,"title":"judul punchy max 55 karakter","hook":"kalimat pembuka","reason":"alasan singkat bahasa Indonesia","score":92}]}. Pilih tepat 4 klip tidak tumpang tindih, urut skor tertinggi.',
    prompt: `Brief editor: ${brief || 'pilih momen viral paling kuat secara umum'}.\nPrioritaskan momen yang paling sesuai brief tersebut. Pilih tepat 4 klip, tidak tumpang tindih, urut skor tertinggi.\n\nDurasi video: ${((project.source?.durationInFrames ?? 0) / fps).toFixed(1)} detik. Bahasa: ${language}.\n\nTranskrip bertimestamp:\n${lines.join('\n')}`,
    temperature: 0.5,
  });

  const clips = Array.isArray(payload.clips) ? payload.clips : [];
  const durationFrames = project.source?.durationInFrames ?? project.durationInFrames;
  return clips
    .map((clip) => {
      const startFrame = clamp(Math.round((Number(clip.start) || 0) * fps), 0, Math.max(0, durationFrames - fps * 8));
      const endFrame = clamp(
        Math.round((Number(clip.end) || 0) * fps),
        startFrame + fps * 8,
        Math.min(durationFrames, startFrame + fps * 90),
      );
      return makeSuggestion(project, {
        startFrame,
        endFrame,
        title: titleFrom(String(clip.title || clip.hook || 'Momen viral')),
        hook: String(clip.hook || '').slice(0, 180),
        reason: String(clip.reason || 'Dipilih Gemini berdasarkan hook & konteks').slice(0, 220),
        score: clamp(Number(clip.score) || 82, 0, 100),
        keywords: topKeywords(project, 8),
        origin: 'gemini',
      });
    })
    .filter((suggestion) => suggestion.endFrame - suggestion.startFrame >= fps * 8)
    .slice(0, 5);
}

export function dedupeSuggestions(pool: Suggestion[]): Suggestion[] {
  const sorted = [...pool].sort((a, b) => b.score - a.score);
  const picked: Suggestion[] = [];
  for (const suggestion of sorted) {
    const overlap = picked.some((other) => {
      const intersection = Math.min(suggestion.endFrame, other.endFrame) - Math.max(suggestion.startFrame, other.startFrame);
      return intersection > 0.3 * (suggestion.endFrame - suggestion.startFrame);
    });
    if (!overlap) picked.push(suggestion);
    if (picked.length >= 5) break;
  }
  return picked;
}

/**
 * Untuk pipeline "brief → 4 short": tetap ambil 4 kandidat terbaik walau
 * sebagian overlap (video pendek tidak selalu punya 4 segmen 15-30 detik
 * yang benar-benar terpisah). Overlap dilonggarkan bertahap.
 */
export function selectShorts(pool: Suggestion[], count = 4): Suggestion[] {
  const sorted = [...pool].sort((a, b) => b.score - a.score);
  for (const threshold of [0.3, 0.5, 0.7, 0.9]) {
    const picked: Suggestion[] = [];
    for (const suggestion of sorted) {
      const overlaps = picked.some((other) => {
        const intersection =
          Math.min(suggestion.endFrame, other.endFrame) - Math.max(suggestion.startFrame, other.startFrame);
        return intersection > threshold * Math.min(
          suggestion.endFrame - suggestion.startFrame,
          other.endFrame - other.startFrame,
        );
      });
      if (!overlaps) picked.push(suggestion);
      if (picked.length >= count) break;
    }
    if (picked.length >= count) return picked;
  }
  return sorted.slice(0, count);
}

