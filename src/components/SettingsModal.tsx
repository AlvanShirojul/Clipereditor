import { useEffect, useState } from 'react';
import { Check, CircleAlert, Cpu, KeyRound, Sparkles, Zap } from 'lucide-react';
import { Modal } from './Modal';
import { api } from '../lib/api';
import { useEditor } from '../store/editor';

type SettingsShape = {
  groqKey: string;
  openaiKey: string;
  geminiKey: string;
  geminiModel: string;
  llmBaseUrl: string;
  llmApiKey: string;
  llmModel: string;
  sttProvider: string;
  language: string;
  analyzeWithGemini: boolean;
  hasGroqKey: boolean;
  hasOpenaiKey: boolean;
  hasGeminiKey: boolean;
  hasLlmKey: boolean;
};

type ToolsShape = {
  ffmpeg: boolean;
  ffprobe: boolean;
  ytdlp: boolean;
  whisper: { ready: boolean; model?: string };
  stt: string;
  keys: { groq: boolean; openai: boolean; gemini: boolean; llm: boolean; geminiModel: string; llmModel: string };
};

const EMPTY: SettingsShape = {
  groqKey: '',
  openaiKey: '',
  geminiKey: '',
  geminiModel: 'gemini-3.6-flash',
  llmBaseUrl: 'https://api.deepseek.com',
  llmApiKey: '',
  llmModel: 'deepseek-flash',
  sttProvider: 'auto',
  language: 'auto',
  analyzeWithGemini: true,
  hasGroqKey: false,
  hasOpenaiKey: false,
  hasGeminiKey: false,
  hasLlmKey: false,
};

export function SettingsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const toast = useEditor((state) => state.toast);
  const [settings, setSettings] = useState<SettingsShape>(EMPTY);
  const [keys, setKeys] = useState({ groqKey: '', geminiKey: '', openaiKey: '', llmApiKey: '' });
  const [tools, setTools] = useState<ToolsShape | null>(null);
  const [ready, setReady] = useState(false);
  const [clearKeys, setClearKeys] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setReady(false);
    setClearKeys(false);
    setKeys({ groqKey: '', geminiKey: '', openaiKey: '', llmApiKey: '' });
    if (!open) return;
    let active = true;
    void api.getSettings().then(response => {
      if (!active) return;
      setSettings({ ...EMPTY, ...(response.settings as SettingsShape) });
      setReady(true);
    }).catch(() => {
      if (active) toast('Pengaturan gagal dibaca. Periksa data/settings.json dan akun Windows.', 'error');
    });
    void api.tools().then(value => { if (active) setTools(value); }).catch(() => undefined);
    return () => { active = false; };
  }, [open, toast]);

  const save = async () => {
    setSaving(true);
    try {
      const patch: Record<string, unknown> = {
        geminiModel: settings.geminiModel,
        llmBaseUrl: settings.llmBaseUrl,
        llmModel: settings.llmModel,
        sttProvider: settings.sttProvider,
        language: settings.language,
        analyzeWithGemini: settings.analyzeWithGemini,
      };
      for (const [key, value] of Object.entries(keys)) {
        if (clearKeys) patch[key] = '';
        else if (value.trim()) patch[key] = value.trim();
      }
      await api.saveSettings(patch);
      toast('Pengaturan AI disimpan', 'success');
      onClose();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Gagal menyimpan pengaturan', 'error');
    } finally {
      setSaving(false);
    }
  };

  const status = (ok: boolean, label: string) => (
    <span className={`tool-pill ${ok ? 'ok' : 'off'}`}>
      {ok ? <Check size={12} /> : <CircleAlert size={12} />} {label}
    </span>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Pengaturan AI & Engine"
      subtitle="Kunci yang disimpan di sini dienkripsi untuk akun Windows ini."
      width={620}
    >
      <section className="settings-section">
        <h3><KeyRound size={14} /> API pelanggan · opsional</h3>
        <p className="field-hint">Edit manual dan Whisper lokal bisa digunakan tanpa kunci.
          Fitur cloud memakai akun dan kuota Anda sendiri. Indikator kunci hanya menunjukkan bahwa kunci telah diisi.</p>
        <a className="btn btn-ghost" href="/Panduan-API.html" target="_blank" rel="noopener noreferrer">
          Panduan API pelanggan ↗
        </a>
      </section>

      <section className="settings-section">
        <h3>
          <Cpu size={14} /> Engine lokal
        </h3>
        <div className="tool-row">
          {status(Boolean(tools?.ffmpeg), 'FFmpeg')}
          {status(Boolean(tools?.ytdlp), 'yt-dlp')}
          {status(Boolean(tools?.whisper.ready), `whisper.cpp ${tools?.whisper.model ?? ''}`)}
          {status(Boolean(tools?.keys.gemini), 'Gemini')}
          {status(Boolean(tools?.keys.llm), 'DeepSeek')}
        </div>
      </section>

      <section className="settings-section">
        <h3>
          <Zap size={14} /> Speech-to-Text (word-level)
        </h3>
        <label className="field">
          <span>Groq API key</span>
          <input
            type="password" autoComplete="off" spellCheck={false}
            value={keys.groqKey}
            placeholder={settings.hasGroqKey ? settings.groqKey : 'gsk_...'}
            onChange={(event) => setKeys({ ...keys, groqKey: event.target.value })}
          />
          <small>Groq dan OpenAI menerima audio untuk transkripsi. Pilih whisper.cpp untuk memproses audio lokal.</small>
        </label>
        <div className="field-grid">
          <label className="field">
            <span>Provider STT</span>
            <select
              value={settings.sttProvider}
              onChange={(event) => setSettings({ ...settings, sttProvider: event.target.value })}
            >
              <option value="auto">Auto (Groq → OpenAI → whisper.cpp)</option>
              <option value="groq">Groq</option>
              <option value="openai">OpenAI</option>
              <option value="whispercpp">whisper.cpp lokal</option>
            </select>
          </label>
          <label className="field">
            <span>Bahasa</span>
            <select
              value={settings.language}
              onChange={(event) => setSettings({ ...settings, language: event.target.value })}
            >
              <option value="id">Indonesia</option>
              <option value="en">English</option>
              <option value="auto">Auto-detect</option>
            </select>
          </label>
        </div>
        <label className="field">
          <span>OpenAI API key (fallback)</span>
          <input
            type="password" autoComplete="off" spellCheck={false}
            value={keys.openaiKey}
            placeholder={settings.hasOpenaiKey ? settings.openaiKey : 'sk-...'}
            onChange={(event) => setKeys({ ...keys, openaiKey: event.target.value })}
          />
        </label>
      </section>

      <section className="settings-section">
        <h3>
          <Sparkles size={14} /> Viral Hook Finder — Gemini Flash
        </h3>
        <label className="field">
          <span>Analisis momen</span>
          <select value={settings.analyzeWithGemini ? 'gemini' : 'local'}
            onChange={event => setSettings({...settings, analyzeWithGemini: event.target.value === 'gemini'})}>
            <option value="local">Lokal saja</option>
            <option value="gemini">Kirim transkrip ke Gemini jika tersedia</option>
          </select>
        </label>
        <label className="field">
          <span>Gemini API key</span>
          <input
            type="password" autoComplete="off" spellCheck={false}
            value={keys.geminiKey}
            placeholder={settings.hasGeminiKey ? settings.geminiKey : 'Kunci dari Google AI Studio'}
            onChange={(event) => setKeys({ ...keys, geminiKey: event.target.value })}
          />
        </label>
        <label className="field">
          <span>Model</span>
          <input
            value={settings.geminiModel}
            onChange={(event) => setSettings({ ...settings, geminiModel: event.target.value })}
            placeholder="gemini-3.6-flash"
          />
        </label>
      </section>

      <section className="settings-section">
        <h3>
          <KeyRound size={14} /> State Executor — DeepSeek (OpenAI-compatible)
        </h3>
        <div className="field-grid">
          <label className="field">
            <span>Base URL</span>
            <input
              value={settings.llmBaseUrl}
              onChange={(event) => setSettings({ ...settings, llmBaseUrl: event.target.value })}
            />
          </label>
          <label className="field">
            <span>Model</span>
            <input
              value={settings.llmModel}
              onChange={(event) => setSettings({ ...settings, llmModel: event.target.value })}
            />
          </label>
        </div>
        <label className="field">
          <span>API key</span>
          <input
            type="password" autoComplete="off" spellCheck={false}
            value={keys.llmApiKey}
            placeholder={settings.hasLlmKey ? settings.llmApiKey : 'sk-...'}
            onChange={(event) => setKeys({ ...keys, llmApiKey: event.target.value })}
          />
          <small>Dipakai oleh Rangkai Copilot untuk tool-calling ke JSON state.</small>
        </label>
      </section>

      <label className="option-row">
        <input type="checkbox" checked={clearKeys} onChange={event => setClearKeys(event.target.checked)} />
        Hapus semua kunci tersimpan saat menyimpan (kunci .env tetap aktif)
      </label>
      <footer className="modal-actions">
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Batal
        </button>
        <button type="button" className="btn btn-primary" onClick={save} disabled={saving || !ready}>
          {saving ? 'Menyimpan…' : 'Simpan pengaturan'}
        </button>
      </footer>
    </Modal>
  );
}
