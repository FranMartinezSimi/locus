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
import type { ShapeKind, ThemeId, ToolMode } from '../../domain/types';
import { DEMO_BOARDS } from '../../core/persistence';
import { isTauriDesktop } from '../../core/persistence/desktopSqlite';
import { useBoardStore, type NodeKind } from '../../state/boardStore';

const TOOLS: readonly {
  readonly id: ToolMode;
  readonly label: string;
  readonly shortcut: string;
  readonly icon: typeof MousePointer2;
}[] = [
  { id: 'select', label: 'Seleccionar', shortcut: 'V', icon: MousePointer2 },
  { id: 'pen', label: 'Lápiz', shortcut: 'P', icon: PenTool },
  { id: 'arrow', label: 'Flecha', shortcut: 'A', icon: ArrowUpRight },
];

const NODE_OPTIONS: readonly {
  readonly kind: NodeKind;
  readonly label: string;
  readonly subtitle: string;
  readonly icon: typeof Table2;
}[] = [
  { kind: 'dataset', label: 'Datos', subtitle: 'CSV, TSV o JSON con muestreo', icon: Table2 },
  { kind: 'transform', label: 'Transformar', subtitle: 'Filtrar, muestrear o agrupar', icon: Filter },
  { kind: 'math', label: 'Cálculo', subtitle: 'Expresiones, sliders y OLS', icon: Sigma },
  { kind: 'plot', label: 'Gráfico', subtitle: 'Curva, dispersión o densidad', icon: TrendingUp },
  { kind: 'note', label: 'Nota', subtitle: 'Markdown, HTML, Mermaid y LaTeX', icon: FileText },
];

const SHAPE_OPTIONS: readonly {
  readonly kind: ShapeKind;
  readonly label: string;
  readonly subtitle: string;
  readonly icon: typeof Square;
}[] = [
  { kind: 'rect', label: 'Rectángulo', subtitle: 'Bloque / proceso conectable', icon: Square },
  { kind: 'ellipse', label: 'Círculo', subtitle: 'Estado / inicio / fin conectable', icon: Circle },
  { kind: 'diamond', label: 'Rombo', subtitle: 'Decisión / condición conectable', icon: Diamond },
  { kind: 'pill', label: 'Cápsula', subtitle: 'Etapa o terminal redondeada', icon: RectangleHorizontal },
  { kind: 'cylinder', label: 'Base de datos', subtitle: 'Almacén de datos o SQLite', icon: Database },
  { kind: 'text', label: 'Texto libre', subtitle: 'Etiqueta o anotación directa', icon: Type },
  { kind: 'zone', label: 'Zona / Marco', subtitle: 'Agrupa ideas o experimentos detrás', icon: Frame },
];

const THEME_OPTIONS: readonly {
  readonly id: ThemeId;
  readonly label: string;
  readonly swatch: string;
}[] = [
  { id: 'white', label: 'Papel Blanco', swatch: '#FFFFFF' },
  { id: 'cream', label: 'Papel Crema', swatch: '#F5EEDB' },
  { id: 'dark', label: 'Oscuro', swatch: '#1F2229' },
];

const KEYBOARD_SHORTCUTS: readonly { readonly label: string; readonly keys: string }[] = [
  { label: 'Mover lienzo', keys: 'Space + arrastre' },
  { label: 'Zoom en cursor', keys: '⌘ + rueda' },
  { label: 'Herramientas', keys: 'V / P / A / E' },
  { label: 'Duplicar nodo', keys: '⌘D' },
  { label: 'Pegar datos', keys: '⌘V' },
  { label: 'Guardar pizarra', keys: '⌘S' },
  { label: 'Ajustar todo', keys: '⇧1' },
  { label: 'Deshacer / Rehacer', keys: '⌘Z / ⇧⌘Z' },
  { label: 'Configuración', keys: '⌘,' },
];

export interface TopBarProps {
  readonly settingsOpen?: boolean;
  readonly onOpenSettings?: () => void;
}

function sanitizeFilename(title: string): string {
  const cleaned = title
    .trim()
    .toLowerCase()
    .replace(/\.pizarra(\.json)?$/i, '')
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${cleaned.length > 0 ? cleaned : 'pizarra'}.pizarra.json`;
}

export function TopBar({ settingsOpen = false, onOpenSettings }: TopBarProps) {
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
        setImportError(res.error ?? 'Archivo .pizarra.json inválido');
      }
    } catch {
      setImportError('No se pudo leer el archivo seleccionado');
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
          title={inspectorOpen ? 'Ocultar inspector' : 'Mostrar inspector'}
          aria-label="Alternar inspector"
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
          aria-label="Título de la pizarra"
          spellCheck={false}
        />

        <span
          className={`pv-save-status${saveStatus === 'error' ? ' is-error' : saveStatus === 'saving' ? ' is-saving' : ''}`}
          aria-live="polite"
          title="Estado de guardado automático"
        >
          <span className="pv-save-dot" aria-hidden="true" />
          <span>
            {saveStatus === 'saving'
              ? 'Guardando…'
              : saveStatus === 'error'
                ? 'Error'
                : 'Guardado'}
          </span>
        </span>
      </div>

      {/* Center: Segmented tools + Shapes + Add Node menu */}
      <div className="pv-topbar-center">
        <div className="pv-segmented" role="group" aria-label="Herramientas">
          {TOOLS.map((tool) => {
            const Icon = tool.icon;
            return (
              <button
                key={tool.id}
                type="button"
                className={`pv-seg-btn${activeTool === tool.id ? ' is-active' : ''}`}
                onClick={() => setActiveTool(tool.id)}
                title={`${tool.label} (${tool.shortcut})`}
              >
                <Icon size={13} />
                <span>{tool.label}</span>
              </button>
            );
          })}
        </div>

        <div className="pv-popover-anchor">
          <button
            type="button"
            className={`pv-icon-btn${openMenu === 'shapes' ? ' is-active' : ''}`}
            onClick={() => setOpenMenu((m) => (m === 'shapes' ? null : 'shapes'))}
            title="Agregar forma conectable"
            aria-expanded={openMenu === 'shapes'}
          >
            <Shapes size={14} />
            <span>Formas</span>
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
                      <div className="pv-menu-item-title">{opt.label}</div>
                      <div className="pv-menu-item-sub">{opt.subtitle}</div>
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
            <span>Nodo</span>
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
                      <div className="pv-menu-item-title">{opt.label}</div>
                      <div className="pv-menu-item-sub">{opt.subtitle}</div>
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
            <span>Demos</span>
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
                      <div className="pv-menu-item-title">Nueva pizarra en blanco</div>
                      <div className="pv-menu-item-sub">{blankDemo.subtitle}</div>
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
          title="Deshacer (⌘Z)"
          aria-label="Deshacer"
        >
          <Undo2 size={14} />
        </button>

        <button
          type="button"
          className="pv-icon-btn is-square"
          disabled={futureLen === 0}
          onClick={redo}
          title="Rehacer (⇧⌘Z)"
          aria-label="Rehacer"
        >
          <Redo2 size={14} />
        </button>

        <button
          type="button"
          className="pv-zoom-pill"
          onClick={handleFitToView}
          title="Ajustar todo a la vista (⇧1)"
        >
          {zoomPercent}%
        </button>

        <span className="pv-divider-v" aria-hidden="true" />

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,.pizarra.json,application/json"
          style={{ display: 'none' }}
          onChange={(e) => void handleImportFile(e)}
        />

        <button
          type="button"
          className="pv-icon-btn is-square"
          onClick={() => fileInputRef.current?.click()}
          title="Importar .pizarra.json"
          aria-label="Importar"
        >
          <Upload size={14} />
        </button>

        <button
          type="button"
          className="pv-icon-btn is-square"
          onClick={handleExport}
          title="Exportar .pizarra.json"
          aria-label="Exportar"
        >
          <Download size={14} />
        </button>

        <div className="pv-popover-anchor">
          <button
            type="button"
            className={`pv-icon-btn is-square${openMenu === 'shortcuts' ? ' is-active' : ''}`}
            onClick={() => setOpenMenu((m) => (m === 'shortcuts' ? null : 'shortcuts'))}
            title="Atajos de teclado"
            aria-label="Atajos de teclado"
            aria-expanded={openMenu === 'shortcuts'}
          >
            <HelpCircle size={14} />
          </button>

          {openMenu === 'shortcuts' && (
            <div className="pv-popover align-right pv-shortcuts-popover" role="dialog" aria-label="Atajos de teclado">
              <div className="pv-shortcuts-title">Atajos de teclado</div>
              {KEYBOARD_SHORTCUTS.map((sc) => (
                <div key={sc.label} className="pv-shortcut-row">
                  <span>{sc.label}</span>
                  <kbd className="pv-kbd">{sc.keys}</kbd>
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
          title="Configuración (⌘,)"
          aria-label="Configuración"
        >
          <Settings size={14} />
        </button>

        <span className="pv-divider-v" aria-hidden="true" />

        <div className="pv-theme-dots" role="group" aria-label="Tema de papel">
          {THEME_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={`pv-theme-dot${theme === opt.id ? ' is-active' : ''}`}
              style={{ backgroundColor: opt.swatch }}
              title={opt.label}
              aria-label={opt.label}
              onClick={() => setTheme(opt.id)}
            />
          ))}
        </div>
      </div>

      {importError && <div className="pv-toast">{importError}</div>}
    </header>
  );
}
