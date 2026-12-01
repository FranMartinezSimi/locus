import { useEffect } from 'react';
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
import { TopBar } from './components/TopBar';

const SQLITE_AUTOSAVE_DEBOUNCE_MS = 400;

export function App() {
  const theme = useBoardStore((s) => s.doc.theme);

  // Sync theme attribute on document root for scrollbars & global tokens
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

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

    const unsubscribe = useBoardStore.subscribe((state) => {
      if (state.doc === lastDoc) {
        return;
      }
      lastDoc = state.doc;
      if (timer !== null) {
        clearTimeout(timer);
      }
      const docToSave = state.doc;
      timer = setTimeout(() => {
        timer = null;
        void saveBoardToSqlite(docToSave).catch(() => {
          // Ignore SQLite persistence failures silently.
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
      <TopBar />
      <main className="pv-workspace">
        <Inspector />
        <Canvas />
        <InkBar />
      </main>
    </div>
  );
}
