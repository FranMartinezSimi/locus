import { useEffect, useState } from 'react';
import { evaluateBoard } from '../core/dag';
import {
  isTauriDesktop,
  loadBoardFromSqlite,
  saveBoardToSqlite,
} from '../core/persistence/desktopSqlite';
import { useBoardStore } from '../state/boardStore';
import { Canvas } from './components/Canvas';
import { InkBar } from './components/InkBar';
import { Inspector } from './components/Inspector';
import { SettingsModal } from './components/SettingsModal';
import { TopBar } from './components/TopBar';

const SQLITE_AUTOSAVE_DEBOUNCE_MS = 400;

export function App() {
  const theme = useBoardStore((s) => s.doc.theme);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Sync theme attribute on document root for scrollbars & global tokens
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  // Global Cmd+, / Ctrl+, shortcut to toggle Settings modal anywhere in Locus
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault();
        setSettingsOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Hydrate board on mount (SQLite on Tauri desktop, IndexedDB in browser)
  useEffect(() => {
    let cancelled = false;

    const hydrate = async () => {
      try {
        if (isTauriDesktop()) {
          const saved = await loadBoardFromSqlite();
          if (cancelled) {
            return;
          }
          if (saved !== null) {
            const evaluation = evaluateBoard(saved.nodes, saved.edges);
            useBoardStore.setState({
              doc: saved,
              evaluation,
              past: [],
              future: [],
              selectedNodeId: null,
              selectedStrokeId: null,
              selectedEdgeId: null,
              saveStatus: 'saved',
            });
            return;
          }
        }
        await useBoardStore.getState().hydrateFromIndexedDB();
      } catch {
        // Safely fall back to the default demo board if storage is unavailable.
      }
    };

    void hydrate();

    return () => {
      cancelled = true;
    };
  }, []);

  // Debounced SQLite autosave when running on Tauri desktop
  useEffect(() => {
    if (!isTauriDesktop()) {
      return;
    }

    let timer: ReturnType<typeof setTimeout> | null = null;
    let lastDoc = useBoardStore.getState().doc;
    let saveSeq = 0;

    const unsubscribe = useBoardStore.subscribe((state) => {
      if (state.doc === lastDoc) {
        return;
      }
      lastDoc = state.doc;
      if (timer !== null) {
        clearTimeout(timer);
      }
      saveSeq += 1;
      const seq = saveSeq;
      const docToSave = state.doc;
      useBoardStore.getState().setSaveStatus('saving');
      timer = setTimeout(() => {
        timer = null;
        void saveBoardToSqlite(docToSave)
          .then(() => {
            if (saveSeq === seq) {
              useBoardStore.getState().setSaveStatus('saved');
            }
          })
          .catch(() => {
            if (saveSeq === seq) {
              useBoardStore.getState().setSaveStatus('error');
            }
          });
      }, SQLITE_AUTOSAVE_DEBOUNCE_MS);
    });

    return () => {
      unsubscribe();
      if (timer !== null) {
        clearTimeout(timer);
      }
    };
  }, []);

  return (
    <div className="pv-app" data-theme={theme}>
      <TopBar
        settingsOpen={settingsOpen}
        onOpenSettings={() => setSettingsOpen(true)}
      />
      <main className="pv-workspace">
        <Inspector />
        <Canvas />
        <InkBar />
      </main>
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}
