import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Bot, Captions, Code2, Download, Loader2, TriangleAlert } from 'lucide-react';
import { useEditor } from '../store/editor';
import { TopBar } from '../components/TopBar';
import { LeftPanel } from '../components/LeftPanel';
import { PlayerStage } from '../components/PlayerStage';
import { Timeline } from '../components/Timeline';
import { AgentPanel } from '../components/AgentPanel';
import { CaptionsPanel } from '../components/CaptionsPanel';
import { StatePanel } from '../components/StatePanel';
import { ExportPanel } from '../components/ExportPanel';
import { SettingsModal } from '../components/SettingsModal';
import { LogsModal } from '../components/LogsModal';
import { bus, STEP_EVENT, TOGGLE_PLAY_EVENT } from '../lib/bus';
import { cn } from '../lib/format';

const TABS = [
  { id: 'agent', label: 'Agent', icon: Bot },
  { id: 'captions', label: 'Caption', icon: Captions },
  { id: 'state', label: 'State', icon: Code2 },
  { id: 'export', label: 'Export', icon: Download },
] as const;

export default function Studio() {
  const { id } = useParams<{ id: string }>();
  const project = useEditor((state) => state.project);
  const loading = useEditor((state) => state.loading);
  const error = useEditor((state) => state.error);
  const panel = useEditor((state) => state.panel);
  const setPanel = useEditor((state) => state.setPanel);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [logsOpen, setLogsOpen] = useState(false);

  useEffect(() => {
    if (id) void useEditor.getState().load(id);
  }, [id]);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable
      ) {
        return;
      }
      const state = useEditor.getState();
      if (event.code === 'Space') {
        event.preventDefault();
        bus.emit(TOGGLE_PLAY_EVENT);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        bus.emit(STEP_EVENT, event.shiftKey ? -state.project!.fps : -1);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        bus.emit(STEP_EVENT, event.shiftKey ? state.project!.fps : 1);
      } else if (event.key === 's' || event.key === 'S') {
        state.splitAtPlayhead();
      } else if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        state.deleteSelection();
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) state.redo();
        else state.undo();
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void state.save();
      } else if (event.key === 'Escape') {
        state.select(null);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  if (loading) {
    return (
      <div className="studio-loading">
        <Loader2 className="spin" size={22} />
        <p>Memuat VideoProjectState…</p>
      </div>
    );
  }

  if (error || !project) {
    return (
      <div className="studio-loading">
        <TriangleAlert size={22} />
        <p>{error ?? 'Project tidak ditemukan'}</p>
        <a className="btn btn-ghost" href="/">
          Kembali ke dashboard
        </a>
      </div>
    );
  }

  return (
    <div className="studio">
      <TopBar onSettings={() => setSettingsOpen(true)} onLogs={() => setLogsOpen(true)} />
      <div className="studio-body">
        <LeftPanel />
        <main className="center-column">
          <PlayerStage />
          <Timeline />
        </main>
        <aside className="right-panel">
          <nav className="panel-tabs">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  className={cn('panel-tab', panel === tab.id && 'active')}
                  onClick={() => setPanel(tab.id)}
                >
                  <Icon size={14} />
                  <span>{tab.label}</span>
                  {tab.id === 'agent' && project.suggestions.some((item) => item.status === 'pending') ? (
                    <i className="tab-dot" />
                  ) : null}
                </button>
              );
            })}
          </nav>
          <div className="panel-content">
            {panel === 'agent' ? <AgentPanel /> : null}
            {panel === 'captions' ? <CaptionsPanel /> : null}
            {panel === 'state' ? <StatePanel /> : null}
            {panel === 'export' ? <ExportPanel /> : null}
          </div>
        </aside>
      </div>
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <LogsModal open={logsOpen} onClose={() => setLogsOpen(false)} />
    </div>
  );
}
