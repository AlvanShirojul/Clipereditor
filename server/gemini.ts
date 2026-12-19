import { effectiveKeys } from './settings';
import { HttpError } from './errors';

type GeminiOptions = {
  system?: string;
  prompt: string;
  temperature?: number;
  maxTokens?: number;
};

/** Google Gemini generateContent (JSON mode). Dipakai Viral Hook Finder. */
export async function geminiJSON<T>(options: GeminiOptions): Promise<T> {
  const keys = effectiveKeys();
  if (!keys.geminiKey) throw new HttpError(503, 'Gemini API key belum diisi', 'gemini_missing');
  const model = keys.geminiModel;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 150_000);
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': keys.geminiKey },
      signal: controller.signal,
      body: JSON.stringify({
        ...(options.system ? { systemInstruction: { parts: [{ text: options.system }] } } : {}),
        contents: [{ role: 'user', parts: [{ text: options.prompt }] }],
        generationConfig: {
          ...(!model.startsWith('gemini-3.') ? { temperature: options.temperature ?? 0.4 } : {}),
          maxOutputTokens: (options.maxTokens ?? 3000) + (model === 'gemini-3.6-flash' ? 2048 : 0),
          responseMimeType: 'application/json',
          ...(model === 'gemini-3.6-flash' ? { thinkingConfig: { thinkingLevel: 'medium' } } : {}),
        },
      }),
    });
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new HttpError(502, `Gemini gagal (${response.status}). Periksa kunci, model, dan kuota layanan.`, 'gemini_failed');
  }
  const payload = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
  };
  const text = (payload.candidates?.[0]?.content?.parts ?? []).filter(part => !part.thought).map((part) => part.text ?? '').join('');
  const cleaned = text.replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    throw new HttpError(502, 'Gemini tidak mengembalikan JSON valid', 'gemini_bad_json');
  }
}
