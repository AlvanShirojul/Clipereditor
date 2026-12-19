import { effectiveKeys } from './settings';
import { HttpError } from './errors';

export type LlmMessage = { role: 'system' | 'user' | 'assistant'; content: string };

export async function chatJSON<T>(
  messages: LlmMessage[],
  options: { temperature?: number; maxTokens?: number } = {},
): Promise<T> {
  const keys = effectiveKeys();
  if (!keys.llmApiKey) {
    throw new HttpError(503, 'LLM belum dikonfigurasi. Isi API key di Pengaturan.', 'llm_missing');
  }
  const base = keys.llmBaseUrl.replace(/\/+$/, '');
  const body = {
    model: keys.llmModel,
    ...(base === 'https://api.deepseek.com' && keys.llmModel === 'deepseek-flash'
      ? { thinking: { type: 'disabled' } } : {}),
    messages,
    temperature: options.temperature ?? 0.3,
    max_tokens: options.maxTokens ?? 2200,
    response_format: { type: 'json_object' },
  };

  const call = async (withFormat: boolean): Promise<Response> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 90_000);
    try {
      return await fetch(`${base}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${keys.llmApiKey}`,
        },
        body: JSON.stringify(withFormat ? body : { ...body, response_format: undefined }),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  };

  let response = await call(true);
  if (!response.ok && (response.status === 400 || response.status === 422)) {
    await response.body?.cancel().catch(() => undefined);
    response = await call(false);
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new HttpError(502, `LLM gagal (${response.status}). Periksa kunci, model, dan kuota layanan.`, 'llm_failed');
  }
  const payload = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = payload.choices?.[0]?.message?.content ?? '';
  const cleaned = content
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    throw new HttpError(502, 'LLM tidak mengembalikan JSON valid', 'llm_bad_json');
  }
}
