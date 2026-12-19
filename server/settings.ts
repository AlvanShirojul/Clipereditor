import { protect, unprotect } from './vault';
import { randomUUID } from 'node:crypto';
import { HttpError } from './errors';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config';

export type RuntimeSettings = {
  groqKey: string;
  openaiKey: string;
  geminiKey: string;
  geminiModel: string;
  llmBaseUrl: string;
  llmApiKey: string;
  llmModel: string;
  sttProvider: 'auto' | 'groq' | 'openai' | 'whispercpp';
  language: string;
  autoCaption: boolean;
  analyzeWithGemini: boolean;
};

const GEMINI_DEFAULT_MODEL = 'gemini-3.6-flash';
const LEGACY_GEMINI_MODELS = /^gemini-(?:2\.[05]-(?:flash|pro)|3\.5-flash)$/i;

export const DEFAULT_SETTINGS: RuntimeSettings = {
  groqKey: '',
  openaiKey: '',
  geminiKey: '',
  geminiModel: GEMINI_DEFAULT_MODEL,
  llmBaseUrl: 'https://api.deepseek.com',
  llmApiKey: '',
  llmModel: 'deepseek-flash',
  sttProvider: 'auto',
  language: 'auto',
  autoCaption: true,
  analyzeWithGemini: true,
};

const file = path.join(DATA_DIR, 'settings.json');


let cached: { blob: string; keys: Partial<RuntimeSettings> } | undefined;

export function readSettings(): RuntimeSettings {
  if (!fs.existsSync(file)) return { ...DEFAULT_SETTINGS };
  try {
    const { windowsVault, ...raw } = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!windowsVault) return { ...DEFAULT_SETTINGS, ...raw };
    if (cached?.blob !== windowsVault) {
      cached = { blob: windowsVault, keys: JSON.parse(unprotect(windowsVault)) };
    }
    return { ...DEFAULT_SETTINGS, ...raw, ...cached!.keys };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(503, 'Pengaturan gagal dibaca. Pulihkan data/settings.json dari cadangan.', 'settings_read');
  }
}

export function writeSettings(patch: Partial<RuntimeSettings>): RuntimeSettings {
  const previous = readSettings();
  const next = { ...previous, ...patch };
  if (patch.llmBaseUrl !== undefined) {
    next.llmBaseUrl = patch.llmBaseUrl.trim() || DEFAULT_SETTINGS.llmBaseUrl;
    const endpoint = URL.parse(next.llmBaseUrl);
    if (!endpoint || endpoint.username || endpoint.password || endpoint.search || endpoint.hash ||
        (endpoint.protocol !== 'https:' && !(endpoint.protocol === 'http:' &&
          ['localhost','127.0.0.1','[::1]'].includes(endpoint.hostname)))) {
      throw new HttpError(400, 'Gunakan alamat HTTPS atau HTTP lokal tanpa sandi dan parameter.', 'invalid_base');
    }
    if (previous.llmApiKey && patch.llmApiKey === undefined &&
        endpoint.origin !== URL.parse(previous.llmBaseUrl)?.origin) {
      throw new HttpError(400, 'Masukkan kunci baru atau hapus kunci lama sebelum mengganti penyedia.', 'provider_changed');
    }
  }
  const { groqKey, openaiKey, geminiKey, llmApiKey, ...options } = next;
  const keys = { groqKey, openaiKey, geminiKey, llmApiKey };
  const windowsVault = Object.values(keys).some(Boolean) ? protect(JSON.stringify(keys)) : undefined;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(tmp, JSON.stringify({ ...options, windowsVault }, null, 2), { flag: 'wx', mode: 0o600 });
    fs.renameSync(tmp, file);
    cached = windowsVault ? { blob: windowsVault, keys } : undefined;
  } finally {
    fs.rmSync(tmp, {force:true});
  }
  return next;
}

export function effectiveKeys(): {
  groqKey: string;
  openaiKey: string;
  geminiKey: string;
  geminiModel: string;
  llmBaseUrl: string;
  llmApiKey: string;
  llmModel: string;
  sttProvider: RuntimeSettings['sttProvider'];
} {
  const settings = readSettings();
  const storedGeminiModel = process.env.GEMINI_MODEL || settings.geminiModel || GEMINI_DEFAULT_MODEL;
  const base = (process.env.LLM_BASE_URL || settings.llmBaseUrl || DEFAULT_SETTINGS.llmBaseUrl).replace(/\/+$/, '');
  const deepSeek = base === 'https://api.deepseek.com' || base === 'https://api.deepseek.com/v1';
  const model = process.env.LLM_MODEL || settings.llmModel || DEFAULT_SETTINGS.llmModel;
  return {
    groqKey: process.env.GROQ_API_KEY || settings.groqKey || '',
    openaiKey: process.env.OPENAI_API_KEY || settings.openaiKey || '',
    geminiKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || settings.geminiKey || '',
    geminiModel:
      (LEGACY_GEMINI_MODELS.test(storedGeminiModel) ? GEMINI_DEFAULT_MODEL : storedGeminiModel),
    llmApiKey: ((process.env.LLM_BASE_URL || deepSeek) && process.env.LLM_API_KEY)
      || (URL.parse(base)?.origin === URL.parse(settings.llmBaseUrl)?.origin && settings.llmApiKey)
      || (deepSeek && process.env.DEEPSEEK_API_KEY) || '',
    llmBaseUrl: deepSeek ? DEFAULT_SETTINGS.llmBaseUrl : base,
    llmModel: deepSeek && model === 'deepseek-chat' ? DEFAULT_SETTINGS.llmModel : model,
    sttProvider: (process.env.STT_PROVIDER as RuntimeSettings['sttProvider']) || settings.sttProvider || 'auto',
  };
}

export function maskedSettings() {
  const settings = readSettings();
  const keys = effectiveKeys();
  const mask = (value: string) => value ? '••••' + (value.length > 8 ? value.slice(-4) : '') : '';
  return {
    language: settings.language,
    sttProvider: settings.sttProvider,
    autoCaption: settings.autoCaption,
    analyzeWithGemini: settings.analyzeWithGemini,
    llmApiKey: mask(keys.llmApiKey),
    groqKey: mask(keys.groqKey),
    openaiKey: mask(keys.openaiKey),
    geminiKey: mask(keys.geminiKey),
    geminiModel: keys.geminiModel,
    llmBaseUrl: keys.llmBaseUrl,
    llmModel: keys.llmModel,
    hasGroqKey: Boolean(keys.groqKey),
    hasOpenaiKey: Boolean(keys.openaiKey),
    hasGeminiKey: Boolean(keys.geminiKey),
    hasLlmKey: Boolean(keys.llmApiKey),
  };
}
