import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  Bot,
  Captions,
  ChevronRight,
  Clapperboard,
  Flame,
  Loader2,
  Scissors,
  Send,
  Sparkles,
  TrendingUp,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import { api } from '../lib/api';
import { useEditor } from '../store/editor';
import { ScoreRing } from './ScoreRing';
import { relativeTime, timecode } from '../lib/format';
import { cn } from '../lib/format';

type Tools = Awaited<ReturnType<typeof api.tools>>;

type Message = { role: 'user' | 'assistant'; text: string; applied?: string[] };

export function AgentPanel() {
  const project = useEditor((state) => state.project);
  const job = useEditor((state) => state.job);
  const startJob = useEditor((state) => state.startJob);
  const applySuggestion = useEditor((state) => state.applySuggestion);
  const adopt = useEditor((state) => state.adopt);
  const update = useEditor((state) => state.update);
  const toast = useEditor((state) => state.toast);
  const toggleReframe = useEditor((state) => state.toggleReframe);
  const navigate = useNavigate();
  const [tools, setTools] = useState<Tools | null>(null);
  const [shorts, setShorts] = useState<Array<{ id: string; name: string; shortIndex?: number; durationInFrames: number; fps: number }>>([]);
  const [skills, setSkills] = useState<Array<{ id: string; name: string; description: string }>>([]);
  const [selectedSkillId, setSelectedSkillId] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [briefDraft, setBriefDraft] = useState(project?.brief ?? '');
  const [messages, setMessages] = useState<Message[]>([]);
  const [instruction, setInstruction] = useState('');
  const [thinking, setThinking] = useState(false);

  useEffect(() => {
    void api.tools().then(setTools).catch(() => undefined);
    void api.skills().then((result) => {
      setSkills(result.skills);
      setSelectedSkillId((current) => current || result.skills[0]?.id || '');
    }).catch(() => undefined);
  }, []);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ text?: string }>).detail;
      if (!detail?.text) return;
      setInstruction(detail.text);
      window.setTimeout(() => {
        document.querySelector<HTMLTextAreaElement>('.chat-input textarea')?.focus();
      }, 80);
    };
    window.addEventListener('rangkai:agent-prompt', handler);
    return () => window.removeEventListener('rangkai:agent-prompt', handler);
  }, []);

  useEffect(() => {
    setBriefDraft(project?.brief ?? '');
  }, [project?.id, project?.brief]);

  useEffect(() => {
    const groupId = project?.shortIds.length ? project.id : project?.parentProjectId;
    if (!project || !groupId) {
      setShorts([]);
      return;
    }
    void api.shorts(groupId).then((result) => setShorts(result.shorts)).catch(() => undefined);
  }, [project?.id, project?.shortIds.length, project?.parentProjectId]);

  if (!project) return null;
  const candidates = project.suggestions
    .filter((suggestion) => suggestion.status !== 'dismissed')
    .sort((a, b) => {
      const activeDelta =
        Number(b.id === project.activeSuggestionId) - Number(a.id === project.activeSuggestionId);
      return activeDelta !== 0 ? activeDelta : b.score - a.score;
    });
  const transcriptReady = project.transcript.words.length > 0;
  const jobRunning = job?.status === 'running';

  const flush = async () => {
    await useEditor.getState().save();
  };

  const runTranscribe = async () => {
    setBusy('caption');
    try {
      await flush();
      const response = await api.transcribe(project.id, project.transcript.language || 'id');
      startJob(response.job);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Gagal memulai transkripsi', 'error');
    } finally {
      setBusy(null);
    }
  };

  const runAnalyze = async () => {
    setBusy('analyze');
    try {
      await flush();
      const response = await api.analyze(project.id);
      startJob(response.job);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Gagal memulai analisis', 'error');
    } finally {
      setBusy(null);
    }
  };

  const runBriefPipeline = async () => {
    const value = briefDraft.trim();
    if (!value) {
      toast('Tulis brief dulu — momen seperti apa yang kamu cari?', 'warn');
      return;
    }
    setBusy('shorts');
    try {
      await flush();
      const response = await api.autoShorts(project.id, value);
      startJob(response.job);
      toast('Pipeline brief → 4 short dimulai', 'info');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Pipeline 4 short gagal dimulai', 'error');
    } finally {
      setBusy(null);
    }
  };

  const runSilence = async () => {
    setBusy('silence');
    try {
      await flush();
      const response = await api.silence(project.id, true, -40, 0.5);
      if (response.project) adopt(response.project);
      toast(
        response.count === 0
          ? 'Tidak ada jeda hening > 0.4s'
          : `${response.silences.length} jeda dibuang (${((response.removedFrames ?? 0) / project.fps).toFixed(1)}s)`,
        response.count === 0 ? 'info' : 'success',
      );
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Auto-cut silence gagal', 'error');
    } finally {
      setBusy(null);
    }
  };

  const runSkill = async () => {
    if (!selectedSkillId) {
      toast('Pilih skill terlebih dahulu', 'warn');
      return;
    }
    setBusy('skill');
    try {
      await flush();
      const response = await api.runSkill(project.id, {
        skillId: selectedSkillId,
        prompt: instruction.trim(),
      });
      startJob(response.job);
      toast('Skill sedang membangun timeline editabel…', 'info');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Skill gagal dimulai', 'error');
    } finally {
      setBusy(null);
    }
  };

  const send = async (text?: string) => {
    const prompt = (text ?? instruction).trim();
    if (!prompt || thinking) return;
    setMessages((prev) => [...prev, { role: 'user', text: prompt }]);
    setInstruction('');
    setThinking(true);
    try {
      await flush();
      const response = await api.agent(project.id, prompt);
      adopt(response.project);
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', text: response.reply, applied: response.applied },
      ]);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Copilot gagal';
      setMessages((prev) => [...prev, { role: 'assistant', text: message }]);
      toast(message, 'error');
    } finally {
      setThinking(false);
    }
  };

  return (
    <div className="agent-panel">
      <div className="model-strip">
        <span className={cn('model-chip', tools?.stt && tools.stt !== 'none' && 'ready')}>
          <Zap size={11} /> Whisper STT
        </span>
        <span className={cn('model-chip', tools?.keys.gemini && 'ready')}>
          <Sparkles size={11} /> Gemini Flash
        </span>
        <span className={cn('model-chip', tools?.keys.llm && 'ready')}>
          <Bot size={11} /> DeepSeek
        </span>
      </div>

      {project.brief ? (
        <div className="brief-inline">
          <span>BRIEF</span>
          <p>{project.brief}</p>
        </div>
      ) : null}

      <div className="brief-runner">
        <div className="brief-runner-head">
          <Sparkles size={12} /> Brief → 4 short
        </div>
        <div className="brief-runner-row">
          <input
            value={briefDraft}
            maxLength={600}
            placeholder="Momen apa yang dicari? mis. tips kontroversial, hook pertanyaan"
            onChange={(event) => setBriefDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void runBriefPipeline();
            }}
          />
          <button
            type="button"
            className="btn btn-primary small"
            onClick={runBriefPipeline}
            disabled={Boolean(busy) || jobRunning || !briefDraft.trim()}
          >
            {busy === 'shorts' ? <Loader2 className="spin" size={12} /> : <Sparkles size={12} />}
            Buat
          </button>
        </div>
        <small>Transkripsi → Gemini baca brief → 4 short + caption</small>
      </div>

      {shorts.length ? (
        <section className="panel-section project-switcher">
          <div className="section-head">
            <h4>
              <Clapperboard size={13} /> Pilih timeline proyek
            </h4>
            <span className="count">{shorts.length}</span>
          </div>
          <div className="project-switch-grid">
            {shorts.map((short, index) => {
              const active = project.id === short.id;
              return (
                <button
                  key={short.id}
                  type="button"
                  className={cn('project-switch', active && 'active')}
                  onClick={() => navigate(`/studio/${short.id}`)}
                >
                  <strong>Proyek {short.shortIndex ?? index + 1}</strong>
                  <small>{active ? 'sedang dibuka' : 'buka timeline'}</small>
                </button>
              );
            })}
          </div>
          {project.parentProjectId ? (
            <button
              type="button"
              className="source-link"
              onClick={() => navigate(`/studio/${project.parentProjectId}`)}
            >
              ← Kembali ke project sumber
            </button>
          ) : null}
        </section>
      ) : (
        <div className="action-grid">
          <button type="button" className="action-card" onClick={runTranscribe} disabled={Boolean(busy) || jobRunning}>
            <span className="action-icon lime">{busy === 'caption' ? <Loader2 className="spin" size={16} /> : <Captions size={16} />}</span>
            <span className="action-copy">
              <strong>Auto-Caption</strong>
              <small>
                {transcriptReady
                  ? `${project.transcript.words.length} kata · ${project.transcript.provider ?? ''}`
                  : 'Whisper word-level + sinkron'}
              </small>
            </span>
            <ChevronRight size={14} />
          </button>

          <button type="button" className="action-card" onClick={runAnalyze} disabled={!transcriptReady || Boolean(busy) || jobRunning}>
            <span className="action-icon violet">{busy === 'analyze' ? <Loader2 className="spin" size={16} /> : <Flame size={16} />}</span>
            <span className="action-copy">
              <strong>Viral Finder</strong>
              <small>Gemini Flash · hook & skor 0–100</small>
            </span>
            <ChevronRight size={14} />
          </button>

          <button type="button" className="action-card" onClick={runSilence} disabled={Boolean(busy) || jobRunning}>
            <span className="action-icon cyan">{busy === 'silence' ? <Loader2 className="spin" size={16} /> : <Scissors size={16} />}</span>
            <span className="action-copy">
              <strong>Auto-Cut Silence</strong>
              <small>Buang jeda &lt; -40 dB</small>
            </span>
            <ChevronRight size={14} />
          </button>

          <button type="button" className="action-card" onClick={toggleReframe}>
            <span className="action-icon amber"><Wand2 size={16} /></span>
            <span className="action-copy">
              <strong>Smart Reframe</strong>
              <small>9:16 · focus point manual</small>
            </span>
            <ChevronRight size={14} />
          </button>
        </div>
      )}

      {job && job.status !== 'done' ? (
        <div className={cn('job-card', `job-${job.status}`)}>
          <div className="job-head">
            <span className="job-kind">{job.kind}</span>
            <span>{job.status === 'running' ? job.message : job.status === 'error' ? 'Gagal' : 'Menunggu'}</span>
            {job.status === 'running' ? <Loader2 className="spin" size={13} /> : null}
          </div>
          <div className="progress">
            <div className="progress-fill" style={{ width: `${Math.round(job.progress * 100)}%` }} />
          </div>
          {job.logs.length ? <p className="job-log">{job.logs[job.logs.length - 1]}</p> : null}
          {job.error ? <p className="job-error">{job.error}</p> : null}
        </div>
      ) : null}

      {project.shortIds.length > 0 ? null : (
      <section className="panel-section">
        <div className="section-head">
          <h4>
            <TrendingUp size={13} /> {project.brief ? 'Short siap diedit' : 'Kandidat viral'}
          </h4>
          <span className="count">{candidates.length}</span>
        </div>
        {candidates.length === 0 ? (
          <p className="empty-note">
            {transcriptReady
              ? 'Belum ada kandidat. Jalankan Viral Finder untuk memindai transkrip.'
              : 'Transkripsi dulu, lalu AI akan memilih momen dengan hook terkuat.'}
          </p>
        ) : (
          <div className="suggestion-list">
            {candidates.map((suggestion) => (
              <article
                key={suggestion.id}
                className={cn('suggestion', suggestion.id === project.activeSuggestionId && 'active')}
              >
                <div className="suggestion-top">
                  <ScoreRing score={suggestion.score} />
                  <div className="suggestion-title">
                    <strong>{suggestion.title}</strong>
                    <span>
                      {timecode(suggestion.startFrame, project.fps)} –{' '}
                      {timecode(suggestion.endFrame, project.fps)} ·{' '}
                      {((suggestion.endFrame - suggestion.startFrame) / project.fps).toFixed(1)}s
                    </span>
                  </div>
                  {suggestion.id === project.activeSuggestionId ? (
                    <span className="active-pill">AKTIF</span>
                  ) : (
                    <span className={cn('origin-pill', suggestion.origin)}>
                      {suggestion.origin === 'gemini' ? 'Gemini' : suggestion.origin === 'deepseek' ? 'DeepSeek' : 'Heuristic'}
                    </span>
                  )}
                </div>
                {suggestion.hook ? <p className="suggestion-hook">“{suggestion.hook}”</p> : null}
                <p className="suggestion-reason">{suggestion.reason}</p>
                {suggestion.keywords.length ? (
                  <div className="keyword-row">
                    {suggestion.keywords.slice(0, 5).map((keyword) => (
                      <span key={keyword}>{keyword}</span>
                    ))}
                  </div>
                ) : null}
                <div className="suggestion-actions">
                  <button
                    type="button"
                    className="btn btn-primary small"
                    disabled={suggestion.id === project.activeSuggestionId}
                    onClick={() => void applySuggestion(suggestion.id)}
                  >
                    <Sparkles size={12} />
                    {suggestion.id === project.activeSuggestionId ? 'Sedang diedit' : 'Edit short'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost small"
                    onClick={() =>
                      update((draft) => ({
                        ...draft,
                        suggestions: draft.suggestions.map((item) =>
                          item.id === suggestion.id ? { ...item, status: 'dismissed' as const } : item,
                        ),
                      }))
                    }
                  >
                    <X size={12} /> Tolak
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
      )}

      <section className="panel-section copilot">
        <div className="section-head">
          <h4>
            <Bot size={13} /> Copilot state executor
          </h4>
          <span className="section-model">{tools?.keys.llmModel ?? 'DeepSeek'}</span>
        </div>
        <div className="chat">
          {messages.length === 0 ? (
            <div className="chat-prompts">
              {[
                'Buat versi 30 detik dari momen paling kuat',
                'Buang 5 detik pertama',
                'Caption lebih besar dan posisi tengah',
                'Zoom 110% ke wajah',
              ].map((prompt) => (
                <button key={prompt} type="button" onClick={() => void send(prompt)}>
                  {prompt}
                </button>
              ))}
            </div>
          ) : (
            messages.map((message, index) => (
              <div key={index} className={cn('chat-message', message.role)}>
                <p>{message.text}</p>
                {message.applied?.length ? (
                  <ul>
                    {message.applied.map((item, itemIndex) => (
                      <li key={itemIndex}>{item}</li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ))
          )}
          {thinking ? (
            <div className="chat-message assistant thinking">
              <Loader2 className="spin" size={13} /> Menyusun operasi state…
            </div>
          ) : null}
        </div>
        <div className="skill-runner">
          <div className="skill-runner-row">
            <label htmlFor="skill-select">Skill</label>
            <select
              id="skill-select"
              value={selectedSkillId}
              onChange={(event) => setSelectedSkillId(event.target.value)}
            >
              {skills.map((skill) => (
                <option key={skill.id} value={skill.id}>
                  {skill.name.replace(/-/g, ' ')}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-primary small"
              onClick={() => void runSkill()}
              disabled={!selectedSkillId || thinking || Boolean(busy) || jobRunning}
            >
              {busy === 'skill' ? <Loader2 className="spin" size={12} /> : <Wand2 size={12} />}
              Jalankan skill
            </button>
          </div>
          <p className="field-hint">
            AI membaca SKILL.md + prompt di atas, lalu mengganti timeline dengan satu video
            editabel. Hasil tetap bisa diedit manual dan dipulihkan lewat revisi.
          </p>
        </div>
        <div className="chat-input">
          <textarea
            rows={2}
            value={instruction}
            placeholder="Perintah untuk timeline…"
            onChange={(event) => setInstruction(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                void send();
              }
            }}
          />
          <button type="button" className="send-btn" onClick={() => void send()} disabled={thinking || !instruction.trim()}>
            {thinking ? <Loader2 className="spin" size={14} /> : <Send size={14} />}
          </button>
        </div>
        {!tools?.keys.llm ? (
          <p className="field-hint">Isi DeepSeek API key di Pengaturan untuk mengaktifkan copilot.</p>
        ) : null}
      </section>

      <section className="panel-section activity-section">
        <div className="section-head">
          <h4>
            <Activity size={13} /> Aktivitas state
          </h4>
          <span className="count">{project.activity.length}</span>
        </div>
        <ul className="activity-list">
          {project.activity.slice(0, 6).map((entry) => (
            <li key={entry.id}>
              <span className={cn('activity-dot', entry.actor)} />
              <div>
                <strong>{entry.action}</strong>
                <small>
                  {entry.detail} · {relativeTime(entry.at)}
                </small>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
