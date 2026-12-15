import { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  ChevronDown,
  Circle,
  Database,
  Diamond,
  Download,
  FilePlus2,
  FileText,
  Filter,
  Frame,
  HelpCircle,
  Layers,
  MousePointer2,
  PanelLeft,
  PenTool,
  Plus,
  RectangleHorizontal,
  Redo2,
  Settings,
  Shapes,
  Sigma,
  Square,
  Table2,
  TrendingUp,
  Type,
  Undo2,
  Upload,
} from 'lucide-react';
import type { TKey } from '../../core/i18n';
import type { ShapeKind, ThemeId, ToolMode } from '../../domain/types';
import { DEMO_BOARDS } from '../../core/persistence';
import { isTauriDesktop } from '../../core/persistence/desktopSqlite';
import { useBoardStore, type NodeKind } from '../../state/boardStore';
import { useT } from '../useT';

const TOOLS: readonly {
  readonly id: ToolMode;
  readonly labelKey: TKey;
  readonly shortcut: string;
  readonly icon: typeof MousePointer2;
}[] = [
  { id: 'select', labelKey: 'topbar.tool.select', shortcut: 'V', icon: MousePointer2 },
  { id: 'pen', labelKey: 'topbar.tool.pen', shortcut: 'P', icon: PenTool },
  { id: 'arrow', labelKey: 'topbar.tool.arrow', shortcut: 'A', icon: ArrowUpRight },
];

const NODE_OPTIONS: readonly {
  readonly kind: NodeKind;
  readonly labelKey: TKey;
  readonly subtitleKey: TKey;
  readonly icon: typeof Table2;
}[] = [
  { kind: 'dataset', labelKey: 'node.dataset', subtitleKey: 'node.datasetSub', icon: Table2 },
  { kind: 'transform', labelKey: 'node.transform', subtitleKey: 'node.transformSub', icon: Filter },
  { kind: 'math', labelKey: 'node.math', subtitleKey: 'node.mathSub', icon: Sigma },
  { kind: 'plot', labelKey: 'node.plot', subtitleKey: 'node.plotSub', icon: TrendingUp },
  { kind: 'note', labelKey: 'node.note', subtitleKey: 'node.noteSub', icon: FileText },
];

const SHAPE_OPTIONS: readonly {
  readonly kind: ShapeKind;
  readonly labelKey: TKey;
  readonly subtitleKey: TKey;
  readonly icon: typeof Square;
}[] = [
  { kind: 'rect', labelKey: 'shape.rect', subtitleKey: 'shape.rectSub', icon: Square },
  { kind: 'ellipse', labelKey: 'shape.ellipse', subtitleKey: 'shape.ellipseSub', icon: Circle },
  { kind: 'diamond', labelKey: 'shape.diamond', subtitleKey: 'shape.diamondSub', icon: Diamond },
  { kind: 'pill', labelKey: 'shape.pill', subtitleKey: 'shape.pillSub', icon: RectangleHorizontal },
  { kind: 'cylinder', labelKey: 'shape.cylinder', subtitleKey: 'shape.cylinderSub', icon: Database },
  { kind: 'text', labelKey: 'shape.text', subtitleKey: 'shape.textSub', icon: Type },
  { kind: 'zone', labelKey: 'shape.zone', subtitleKey: 'shape.zoneSub', icon: Frame },
];

const THEME_OPTIONS: readonly {
  readonly id: ThemeId;
  readonly labelKey: TKey;
  readonly swatch: string;
}[] = [
  { id: 'white', labelKey: 'topbar.theme.white', swatch: '#FFFFFF' },
  { id: 'cream', labelKey: 'topbar.theme.cream', swatch: '#F5EEDB' },
  { id: 'dark', labelKey: 'topbar.theme.dark', swatch: '#1F2229' },
];

const KEYBOARD_SHORTCUTS: readonly {
  readonly labelKey: TKey;
  readonly keysEs: string;
  readonly keysEn: string;
}[] = [
  { labelKey: 'shortcut.pan', keysEs: 'Space + arrastre', keysEn: 'Space + drag' },
  { labelKey: 'shortcut.zoom', keysEs: '⌘ + rueda', keysEn: '⌘ + scroll' },
  { labelKey: 'shortcut.tools', keysEs: 'V / P / A / E', keysEn: 'V / P / A / E' },
  { labelKey: 'shortcut.duplicate', keysEs: '⌘D', keysEn: '⌘D' },
  { labelKey: 'shortcut.paste', keysEs: '⌘V', keysEn: '⌘V' },
  { labelKey: 'shortcut.save', keysEs: '⌘S', keysEn: '⌘S' },
  { labelKey: 'shortcut.fit', keysEs: '⇧1', keysEn: '⇧1' },
  { labelKey: 'shortcut.undoRedo', keysEs: '⌘Z / ⇧⌘Z', keysEn: '⌘Z / ⇧⌘Z' },
  { labelKey: 'shortcut.settings', keysEs: '⌘,', keysEn: '⌘,' },
];

export interface TopBarProps {
  readonly settingsOpen?: boolean;
  readonly onOpenSettings?: () => void;
}

function sanitizeFilename(title: string): string {
  const cleaned = title
    .trim()
    .toLowerCase()
    .replace(/(\.locus|\.pizarra(\.json)?)$/i, '')
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${cleaned.length > 0 ? cleaned : 'locus'}.locus`;
}

export function TopBar({ settingsOpen = false, onOpenSettings }: TopBarProps) {
  const { lang, t } = useT();
  const title = useBoardStore((s) => s.doc.title);
  const theme = useBoardStore((s) => s.doc.theme);
  const activeTool = useBoardStore((s) => s.activeTool);
  const inspectorOpen = useBoardStore((s) => s.inspectorOpen);
  const camera = useBoardStore((s) => s.camera);
  const saveStatus = useBoardStore((s) => s.saveStatus);
  const pastLen = useBoardStore((s) => s.past.length);
  const futureLen = useBoardStore((s) => s.future.length);

  const setTitle = useBoardStore((s) => s.setTitle);
  const setTheme = useBoardStore((s) => s.setTheme);
  const setActiveTool = useBoardStore((s) => s.setActiveTool);
  const toggleInspector = useBoardStore((s) => s.toggleInspector);
  const fitToView = useBoardStore((s) => s.fitToView);
  const addNode = useBoardStore((s) => s.addNode);
  const addShapeNode = useBoardStore((s) => s.addShapeNode);
  const undo = useBoardStore((s) => s.undo);
  const redo = useBoardStore((s) => s.redo);
  const loadDemo = useBoardStore((s) => s.loadDemo);
  const importDocument = useBoardStore((s) => s.importDocument);
  const exportDocument = useBoardStore((s) => s.exportDocument);

  const [openMenu, setOpenMenu] = useState<'node' | 'shapes' | 'demos' | 'shortcuts' | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const menuHostRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const tauriDesktop = isTauriDesktop();

  useEffect(() => {
    if (openMenu === null) {
      return;
    }
    const handlePointerDown = (e: PointerEvent) => {
      if (menuHostRef.current && !menuHostRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
      }
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenu]);

  useEffect(() => {
    if (importError === null) {
      return;
    }
    const timer = window.setTimeout(() => setImportError(null), 3200);
    return () => window.clearTimeout(timer);
  }, [importError]);

  const handleAddNode = (kind: NodeKind) => {
    const sidebarW = inspectorOpen ? 240 : 0;
    const viewW = Math.max(400, window.innerWidth - sidebarW);
    const viewH = Math.max(300, window.innerHeight - 46);
    const jitter = Math.round((Math.random() - 0.5) * 40);
    const worldX = Math.round((viewW / 2 - camera.x) / camera.zoom - 160 + jitter);
    const worldY = Math.round((viewH / 2 - camera.y) / camera.zoom - 120 + jitter);
    addNode(kind, worldX, worldY);
    setActiveTool('select');
    setOpenMenu(null);
  };

  const handleFitToView = () => {
    const sidebarW = inspectorOpen ? 240 : 0;
    const vw = Math.max(400, window.innerWidth - sidebarW);
    const vh = Math.max(300, window.innerHeight - 46);
    fitToView(vw, vh);
  };

  const handleExport = () => {
    const json = exportDocument();
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = sanitizeFilename(title);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) {
      return;
    }
    try {
      const text = await file.text();
      const res = importDocument(text);
      if (!res.ok) {
        setImportError(res.error ?? t('topbar.importInvalid'));
      }
    } catch {
      setImportError(t('topbar.importReadError'));
    }
  };

  const zoomPercent = Math.round(camera.zoom * 100);
  const blankDemo = DEMO_BOARDS.find((d) => d.id === 'blank');
  const showcaseDemos = DEMO_BOARDS.filter((d) => d.id !== 'blank');

  return (
    <header
      ref={menuHostRef}
      className="pv-topbar"
      data-tauri-drag-region
      style={{ paddingLeft: tauriDesktop ? 78 : 16 }}
    >
      {/* Left: Inspector toggle + editable title + subtle save status */}
      <div className="pv-topbar-group">
        <button
          type="button"
          className={`pv-icon-btn is-square${inspectorOpen ? ' is-active' : ''}`}
          onClick={toggleInspector}
          title={t('topbar.toggleInspector')}
          aria-label={t('topbar.toggleInspector')}
        >
          <PanelLeft size={15} />
        </button>

        <input
          type="text"
          className="pv-title-input"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === 'Escape') {
              e.currentTarget.blur();
            }
          }}
          aria-label={t('topbar.titleAria')}
          spellCheck={false}
        />

        <span
          className={`pv-save-status${saveStatus === 'error' ? ' is-error' : saveStatus === 'saving' ? ' is-saving' : ''}`}
          aria-live="polite"
          title={
            saveStatus === 'saving'
              ? t('topbar.saving')
              : saveStatus === 'error'
                ? t('topbar.saveError')
                : t('topbar.saved')
          }
        >
          <span className="pv-save-dot" aria-hidden="true" />
          <span>
            {saveStatus === 'saving'
              ? t('topbar.saving')
              : saveStatus === 'error'
                ? t('topbar.saveError')
                : t('topbar.saved')}
          </span>
        </span>
      </div>

      {/* Center: Segmented tools + Shapes + Add Node menu */}
      <div className="pv-topbar-center">
        <div className="pv-segmented" role="group" aria-label={t('shortcut.tools')}>
          {TOOLS.map((tool) => {
            const Icon = tool.icon;
            const label = t(tool.labelKey);
            return (
              <button
                key={tool.id}
                type="button"
                className={`pv-seg-btn${activeTool === tool.id ? ' is-active' : ''}`}
                onClick={() => setActiveTool(tool.id)}
                title={`${label} (${tool.shortcut})`}
              >
                <Icon size={13} />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        <div className="pv-popover-anchor">
          <button
            type="button"
            className={`pv-icon-btn${openMenu === 'shapes' ? ' is-active' : ''}`}
            onClick={() => setOpenMenu((m) => (m === 'shapes' ? null : 'shapes'))}
            title={t('topbar.shapes')}
            aria-expanded={openMenu === 'shapes'}
          >
            <Shapes size={14} />
            <span>{t('topbar.shapes')}</span>
          </button>

          {openMenu === 'shapes' && (
            <div className="pv-popover align-left" role="menu">
              {SHAPE_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                return (
                  <button
                    key={opt.kind}
                    type="button"
                    className="pv-menu-item"
                    role="menuitem"
                    onClick={() => {
                      const sidebarW = inspectorOpen ? 240 : 0;
                      const vw = Math.max(400, window.innerWidth - sidebarW);
                      const vh = Math.max(300, window.innerHeight - 46);
                      const offsetX = opt.kind === 'zone' ? 260 : 90;
                      const offsetY = opt.kind === 'zone' ? 190 : 46;
                      const worldX = (vw / 2 - camera.x) / camera.zoom - offsetX;
                      const worldY = (vh / 2 - camera.y) / camera.zoom - offsetY;
                      addShapeNode(opt.kind, Math.round(worldX), Math.round(worldY));
                      setActiveTool('select');
                      setOpenMenu(null);
                    }}
                  >
                    <Icon size={15} style={{ marginTop: 2, color: 'var(--accent)', flexShrink: 0 }} />
                    <div>
                      <div className="pv-menu-item-title">{t(opt.labelKey)}</div>
                      <div className="pv-menu-item-sub">{t(opt.subtitleKey)}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="pv-popover-anchor">
          <button
            type="button"
            className={`pv-icon-btn${openMenu === 'node' ? ' is-active' : ''}`}
            onClick={() => setOpenMenu((m) => (m === 'node' ? null : 'node'))}
            aria-expanded={openMenu === 'node'}
          >
            <Plus size={14} />
            <span>{t('topbar.addNode')}</span>
          </button>

          {openMenu === 'node' && (
            <div className="pv-popover align-left" role="menu">
              {NODE_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                return (
                  <button
                    key={opt.kind}
                    type="button"
                    className="pv-menu-item"
                    role="menuitem"
                    onClick={() => handleAddNode(opt.kind)}
                  >
                    <Icon size={15} style={{ marginTop: 2, color: 'var(--accent)', flexShrink: 0 }} />
                    <div>
                      <div className="pv-menu-item-title">{t(opt.labelKey)}</div>
                      <div className="pv-menu-item-sub">{t(opt.subtitleKey)}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Right: Demos, Undo/Redo, Zoom, Import/Export, Shortcuts, 3 Theme Dots */}
      <div className="pv-topbar-group">
        <div className="pv-popover-anchor">
          <button
            type="button"
            className={`pv-icon-btn${openMenu === 'demos' ? ' is-active' : ''}`}
            onClick={() => setOpenMenu((m) => (m === 'demos' ? null : 'demos'))}
            aria-expanded={openMenu === 'demos'}
          >
            <Layers size={13} />
            <span>{t('topbar.demos')}</span>
            <ChevronDown size={12} />
          </button>

          {openMenu === 'demos' && (
            <div className="pv-popover align-right" style={{ minWidth: 276 }} role="menu">
              {blankDemo && (
                <>
                  <button
                    type="button"
                    className="pv-menu-item"
                    role="menuitem"
                    onClick={() => {
                      loadDemo(blankDemo.id);
                      setOpenMenu(null);
                    }}
                  >
                    <FilePlus2
                      size={15}
                      style={{ marginTop: 2, color: 'var(--accent)', flexShrink: 0 }}
                    />
                    <div>
                      <div className="pv-menu-item-title">{t('topbar.blankBoard')}</div>
                      <div className="pv-menu-item-sub">{t('topbar.blankBoardSub')}</div>
                    </div>
                  </button>
                  <div className="pv-menu-divider" role="separator" />
                </>
              )}

              {showcaseDemos.map((demo) => (
                <button
                  key={demo.id}
                  type="button"
                  className="pv-menu-item"
                  role="menuitem"
                  onClick={() => {
                    loadDemo(demo.id);
                    setOpenMenu(null);
                  }}
                >
                  <div>
                    <div className="pv-menu-item-title">{demo.name}</div>
                    <div className="pv-menu-item-sub">{demo.subtitle}</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <span className="pv-divider-v" aria-hidden="true" />

        <button
          type="button"
          className="pv-icon-btn is-square"
          disabled={pastLen === 0}
          onClick={undo}
          title={t('topbar.undo')}
          aria-label={t('topbar.undo')}
        >
          <Undo2 size={14} />
        </button>

        <button
          type="button"
          className="pv-icon-btn is-square"
          disabled={futureLen === 0}
          onClick={redo}
          title={t('topbar.redo')}
          aria-label={t('topbar.redo')}
        >
          <Redo2 size={14} />
        </button>

        <button
          type="button"
          className="pv-zoom-pill"
          onClick={handleFitToView}
          title={t('topbar.fitView')}
        >
          {zoomPercent}%
        </button>

        <span className="pv-divider-v" aria-hidden="true" />

        <input
          ref={fileInputRef}
          type="file"
          accept=".locus,.json,.pizarra.json,application/json"
          style={{ display: 'none' }}
          onChange={(e) => void handleImportFile(e)}
        />

        <button
          type="button"
          className="pv-icon-btn is-square"
          onClick={() => fileInputRef.current?.click()}
          title={t('topbar.import')}
          aria-label={t('topbar.import')}
        >
          <Upload size={14} />
        </button>

        <button
          type="button"
          className="pv-icon-btn is-square"
          onClick={handleExport}
          title={t('topbar.export')}
          aria-label={t('topbar.export')}
        >
          <Download size={14} />
        </button>

        <div className="pv-popover-anchor">
          <button
            type="button"
            className={`pv-icon-btn is-square${openMenu === 'shortcuts' ? ' is-active' : ''}`}
            onClick={() => setOpenMenu((m) => (m === 'shortcuts' ? null : 'shortcuts'))}
            title={t('topbar.shortcuts')}
            aria-label={t('topbar.shortcuts')}
            aria-expanded={openMenu === 'shortcuts'}
          >
            <HelpCircle size={14} />
          </button>

          {openMenu === 'shortcuts' && (
            <div
              className="pv-popover align-right pv-shortcuts-popover"
              role="dialog"
              aria-label={t('topbar.shortcuts')}
            >
              <div className="pv-shortcuts-title">{t('topbar.shortcuts')}</div>
              {KEYBOARD_SHORTCUTS.map((sc) => (
                <div key={sc.labelKey} className="pv-shortcut-row">
                  <span>{t(sc.labelKey)}</span>
                  <kbd className="pv-kbd">{lang === 'en' ? sc.keysEn : sc.keysEs}</kbd>
                </div>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          className={`pv-icon-btn is-square${settingsOpen ? ' is-active' : ''}`}
          onClick={() => {
            setOpenMenu(null);
            onOpenSettings?.();
          }}
          title={t('topbar.settings')}
          aria-label={t('topbar.settings')}
        >
          <Settings size={14} />
        </button>

        <span className="pv-divider-v" aria-hidden="true" />

        <div className="pv-theme-dots" role="group" aria-label={t('settings.theme')}>
          {THEME_OPTIONS.map((opt) => {
            const label = t(opt.labelKey);
            return (
              <button
                key={opt.id}
                type="button"
                className={`pv-theme-dot${theme === opt.id ? ' is-active' : ''}`}
                style={{ backgroundColor: opt.swatch }}
                title={label}
                aria-label={label}
                onClick={() => setTheme(opt.id)}
              />
            );
          })}
        </div>
      </div>

      {importError && <div className="pv-toast">{importError}</div>}
    </header>
  );
}
