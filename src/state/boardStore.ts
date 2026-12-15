// Unified Zustand state store for Pizarra Viva.
// Manages the BoardDocument, reactive DAG evaluation, UI tools, undo/redo history, and IndexedDB autosave.

import { create } from 'zustand';
import type {
  AppSettings,
  BoardDocument,
  BoardEdge,
  BoardNode,
  DatasetNodeData,
  InkColor,
  InkMode,
  InkStroke,
  InkWidth,
  PlotNodeData,
  PlotType,
  ShapeKind,
  ThemeId,
  ToolMode,
  Viewport,
} from '../domain/types';
import { evaluateBoard, wouldCreateCycle, type BoardEvaluation } from '../core/dag';
import {
  DEMO_BOARDS,
  deserializeBoard,
  loadBoardFromIndexedDB,
  saveBoardToIndexedDB,
  serializeBoard,
} from '../core/persistence';

export type NodeKind = BoardNode['type'];
export type ToolId = ToolMode;
export type Camera = Viewport;
export type SaveStatus = 'saved' | 'saving' | 'error';

export interface ActionResult {
  readonly ok: boolean;
  readonly error?: string;
}

export interface BoardStoreState {
  // Core document & reactive evaluation
  readonly doc: BoardDocument;
  readonly evaluation: BoardEvaluation;

  // Viewport camera
  readonly camera: Camera;

  // UI state
  readonly activeTool: ToolId;
  readonly inkMode: InkMode;
  readonly inkColor: InkColor;
  readonly inkSize: InkWidth;
  readonly inspectorOpen: boolean;
  readonly selectedNodeId: string | null;
  readonly selectedStrokeId: string | null;
  readonly selectedEdgeId: string | null;
  readonly saveStatus: SaveStatus;
  readonly settings: AppSettings;

  // Unified Undo / Redo history
  readonly past: readonly BoardDocument[];
  readonly future: readonly BoardDocument[];

  // Document metadata & camera actions
  setTheme: (theme: ThemeId) => void;
  setTitle: (title: string) => void;
  setCamera: (camera: Camera) => void;
  focusNode: (nodeId: string, viewportWidth?: number, viewportHeight?: number) => void;
  fitToView: (viewportWidth: number, viewportHeight: number) => void;

  // Tool & UI actions
  setActiveTool: (tool: ToolId) => void;
  setInkMode: (mode: InkMode) => void;
  setInkColor: (color: InkColor) => void;
  setInkSize: (size: InkWidth) => void;
  toggleInspector: () => void;
  selectNode: (id: string | null) => void;
  selectStroke: (id: string | null) => void;
  selectEdge: (id: string | null) => void;
  setSaveStatus: (status: SaveStatus) => void;
  saveNow: () => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => void;

  // Node & Edge CRUD
  addNode: (kind: NodeKind, x: number, y: number) => BoardNode;
  addShapeNode: (shapeKind: ShapeKind, x: number, y: number) => BoardNode;
  createPlotFromDataset: (
    datasetId: string,
    plotType: PlotType,
    xColumn?: string,
    yColumn?: string,
  ) => BoardNode | null;
  createDatasetFromText: (
    rawText: string,
    format: 'csv' | 'tsv' | 'json',
    title: string,
    x: number,
    y: number,
  ) => BoardNode;
  updateNode: (
    id: string,
    updater: (node: BoardNode) => BoardNode,
    pushHistory?: boolean,
  ) => void;
  moveNode: (id: string, x: number, y: number, pushHistory?: boolean) => void;
  resizeNode: (id: string, width: number, height?: number, pushHistory?: boolean) => void;
  duplicateNode: (id: string) => BoardNode | null;
  deleteNode: (id: string) => void;
  connectNodes: (from: string, to: string) => ActionResult;
  deleteEdge: (edgeId: string) => void;

  // Ink stroke actions
  addStroke: (stroke: InkStroke) => void;
  deleteStroke: (strokeId: string) => void;
  clearStrokes: () => void;

  // History actions
  commitPendingHistory: () => void;
  undo: () => void;
  redo: () => void;
  canUndo: () => boolean;
  canRedo: () => boolean;

  // Demos & Persistence
  loadDemo: (demoId: string) => void;
  importDocument: (json: string) => ActionResult;
  exportDocument: () => string;
  hydrateFromIndexedDB: () => Promise<void>;
}

const MAX_HISTORY = 60;
const AUTOSAVE_DEBOUNCE_MS = 350;
const MIN_ZOOM = 0.2;
const MAX_ZOOM = 3;
const FIT_MIN_ZOOM = 0.35;
const FIT_MAX_ZOOM = 1.15;
const FIT_PADDING = 64;
const MIN_NODE_WIDTH = 100;
const MIN_NODE_HEIGHT = 52;
const DUPLICATE_OFFSET = 28;
const DEFAULT_NODE_HEIGHT = 240;

let idCounter = 0;
function nextId(prefix: string): string {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}`;
}

let autosaveTimer: ReturnType<typeof setTimeout> | null = null;
let saveSequence = 0;

function scheduleAutosave(
  doc: BoardDocument,
  onStatus: (status: SaveStatus) => void,
): void {
  if (autosaveTimer !== null) {
    clearTimeout(autosaveTimer);
  }
  saveSequence += 1;
  const seq = saveSequence;
  autosaveTimer = setTimeout(() => {
    autosaveTimer = null;
    void saveBoardToIndexedDB(doc)
      .then(() => {
        if (saveSequence === seq) {
          onStatus('saved');
        }
      })
      .catch(() => {
        if (saveSequence === seq) {
          onStatus('error');
        }
      });
  }, AUTOSAVE_DEBOUNCE_MS);
}

// Tracks pre-drag document snapshot during continuous pointer moves or slider drags (`pushHistory = false`).
let pendingDragSnapshot: BoardDocument | null = null;

function pushPast(past: readonly BoardDocument[], snapshot: BoardDocument): BoardDocument[] {
  const next = [...past, snapshot];
  return next.length > MAX_HISTORY ? next.slice(next.length - MAX_HISTORY) : next;
}

function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) {
    return 1;
  }
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

function cloneNodeWithOffset(node: BoardNode): BoardNode {
  const id = nextId(node.type);
  const x = node.x + DUPLICATE_OFFSET;
  const y = node.y + DUPLICATE_OFFSET;
  switch (node.type) {
    case 'dataset':
      return { ...node, id, x, y, sampling: { ...node.sampling } };
    case 'transform':
      return { ...node, id, x, y, op: { ...node.op } };
    case 'math':
      return { ...node, id, x, y, sliders: node.sliders.map((s) => ({ ...s })) };
    case 'plot':
      return { ...node, id, x, y, domain: [node.domain[0], node.domain[1]] };
    case 'note':
      return { ...node, id, x, y };
    case 'shape':
      return { ...node, id, x, y };
  }
}

function createDefaultNode(kind: NodeKind, x: number, y: number): BoardNode {
  const id = nextId(kind);
  switch (kind) {
    case 'dataset':
      return {
        id,
        type: 'dataset',
        title: 'datos.csv',
        x,
        y,
        width: 310,
        rawText: 'x,y\n1,2.1\n2,3.9\n3,6.2\n4,8.0\n5,9.8',
        format: 'csv',
        sampling: { mode: 'all' },
        selectedColumn: 'y',
      };
    case 'transform':
      return {
        id,
        type: 'transform',
        title: 'Transformación',
        x,
        y,
        width: 300,
        op: { kind: 'filter', expression: '' },
      };
    case 'math':
      return {
        id,
        type: 'math',
        title: 'Cálculo',
        x,
        y,
        width: 320,
        expressions: 'a = 1\nf(x) = a * x^2',
        sliders: [{ varName: 'a', min: -5, max: 5, step: 0.1, enabled: true }],
      };
    case 'plot':
      return {
        id,
        type: 'plot',
        title: 'Gráfico',
        x,
        y,
        width: 400,
        height: 290,
        plotType: 'curve',
        domain: [-5, 5],
        showConfidenceBand: true,
        showDerivative: false,
      };
    case 'note':
      return {
        id,
        type: 'note',
        title: 'Nota',
        x,
        y,
        width: 300,
        content: 'Escribe aquí tus observaciones con **Markdown**, **HTML**, `mermaid` y $LaTeX$.',
      };
    case 'shape':
      return {
        id,
        type: 'shape',
        title: 'Forma',
        x,
        y,
        width: 180,
        height: 92,
        shapeKind: 'rect',
        label: 'Paso / Concepto',
      };
  }
}

function createInitialDocument(): BoardDocument {
  return DEMO_BOARDS[0].create();
}

const DEFAULT_SETTINGS: AppSettings = {
  language: 'es',
  gridStyle: 'grid',
  decimals: 3,
  confidenceLevel: 95,
  defaultStdMode: 'sample',
  autoShapeDefault: true,
};

function loadPersistedSettings(): AppSettings {
  try {
    if (typeof localStorage === 'undefined') return DEFAULT_SETTINGS;
    const raw = localStorage.getItem('locus-settings-v1');
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      language: parsed.language === 'es' || parsed.language === 'en' ? parsed.language : DEFAULT_SETTINGS.language,
      gridStyle:
        parsed.gridStyle === 'grid' || parsed.gridStyle === 'dots' || parsed.gridStyle === 'none'
          ? parsed.gridStyle
          : DEFAULT_SETTINGS.gridStyle,
      decimals:
        parsed.decimals === 2 || parsed.decimals === 3 || parsed.decimals === 4 || parsed.decimals === 6
          ? parsed.decimals
          : DEFAULT_SETTINGS.decimals,
      confidenceLevel:
        parsed.confidenceLevel === 90 || parsed.confidenceLevel === 95 || parsed.confidenceLevel === 99
          ? parsed.confidenceLevel
          : DEFAULT_SETTINGS.confidenceLevel,
      defaultStdMode:
        parsed.defaultStdMode === 'sample' || parsed.defaultStdMode === 'population'
          ? parsed.defaultStdMode
          : DEFAULT_SETTINGS.defaultStdMode,
      autoShapeDefault:
        typeof parsed.autoShapeDefault === 'boolean'
          ? parsed.autoShapeDefault
          : DEFAULT_SETTINGS.autoShapeDefault,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

const initialSettings = loadPersistedSettings();
const initialDoc = createInitialDocument();
const initialEvaluation = evaluateBoard(initialDoc.nodes, initialDoc.edges);

export const useBoardStore = create<BoardStoreState>((set, get) => {
  const queueSave = (doc: BoardDocument): void => {
    scheduleAutosave(doc, (status) => set({ saveStatus: status }));
  };

  return {
    doc: initialDoc,
    evaluation: initialEvaluation,
    camera: { x: 0, y: 0, zoom: 1 },

    activeTool: 'select',
    inkMode: 'smooth',
    inkColor: '#27272A',
    inkSize: 2,
    inspectorOpen: true,
    selectedNodeId: null,
    selectedStrokeId: null,
    selectedEdgeId: null,
    saveStatus: 'saved',
    settings: initialSettings,

    past: [],
    future: [],

    setTheme: (theme) => {
      set((state) => {
        if (state.doc.theme === theme) {
          return state;
        }
        const nextDoc: BoardDocument = { ...state.doc, theme };
        queueSave(nextDoc);
        return { doc: nextDoc, saveStatus: 'saving' };
      });
    },

    setTitle: (title) => {
      set((state) => {
        if (state.doc.title === title) {
          return state;
        }
        const nextDoc: BoardDocument = { ...state.doc, title };
        queueSave(nextDoc);
        return { doc: nextDoc, saveStatus: 'saving' };
      });
    },

    setCamera: (camera) => {
      set({
        camera: {
          x: Number.isFinite(camera.x) ? camera.x : 0,
          y: Number.isFinite(camera.y) ? camera.y : 0,
          zoom: clampZoom(camera.zoom),
        },
      });
    },

    focusNode: (nodeId, viewportWidth = 1200, viewportHeight = 800) => {
      const state = get();
      const node = state.doc.nodes.find((n) => n.id === nodeId);
      if (!node) {
        return;
      }
      const zoom = state.camera.zoom;
      const centerX = node.x + node.width / 2;
      const centerY = node.y + (node.height ?? DEFAULT_NODE_HEIGHT) / 2;
      set({
        camera: {
          x: viewportWidth / 2 - centerX * zoom,
          y: viewportHeight / 2 - centerY * zoom,
          zoom,
        },
        selectedNodeId: nodeId,
        selectedStrokeId: null,
        selectedEdgeId: null,
      });
    },

    fitToView: (viewportWidth, viewportHeight) => {
      const { nodes, strokes } = get().doc;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;

      const includePoint = (px: number, py: number): void => {
        if (!Number.isFinite(px) || !Number.isFinite(py)) {
          return;
        }
        if (px < minX) minX = px;
        if (py < minY) minY = py;
        if (px > maxX) maxX = px;
        if (py > maxY) maxY = py;
      };

      for (const node of nodes) {
        const h = node.height ?? DEFAULT_NODE_HEIGHT;
        includePoint(node.x, node.y);
        includePoint(node.x + node.width, node.y + h);
      }

      for (const stroke of strokes) {
        if (stroke.autoShape) {
          const shape = stroke.autoShape;
          if (shape.kind === 'line' || shape.kind === 'arrow') {
            includePoint(shape.start.x, shape.start.y);
            includePoint(shape.end.x, shape.end.y);
          } else if (shape.kind === 'ellipse') {
            includePoint(shape.cx - shape.rx, shape.cy - shape.ry);
            includePoint(shape.cx + shape.rx, shape.cy + shape.ry);
          } else if (shape.kind === 'rect') {
            includePoint(shape.x, shape.y);
            includePoint(shape.x + shape.width, shape.y + shape.height);
          }
        }
        for (const p of stroke.points) {
          includePoint(p.x, p.y);
        }
      }

      if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
        set({ camera: { x: 0, y: 0, zoom: 1 } });
        return;
      }

      const vw = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 1200;
      const vh = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 800;
      const contentWidth = Math.max(1, maxX - minX);
      const contentHeight = Math.max(1, maxY - minY);
      const availWidth = Math.max(1, vw - FIT_PADDING * 2);
      const availHeight = Math.max(1, vh - FIT_PADDING * 2);
      const rawZoom = Math.min(availWidth / contentWidth, availHeight / contentHeight);
      const zoom = Math.min(FIT_MAX_ZOOM, Math.max(FIT_MIN_ZOOM, rawZoom));
      const centerX = (minX + maxX) / 2;
      const centerY = (minY + maxY) / 2;

      set({
        camera: {
          x: vw / 2 - centerX * zoom,
          y: vh / 2 - centerY * zoom,
          zoom,
        },
      });
    },

    setActiveTool: (activeTool) => set({ activeTool }),
    setInkMode: (inkMode) => set({ inkMode }),
    setInkColor: (inkColor) => set({ inkColor }),
    setInkSize: (inkSize) => set({ inkSize }),
    toggleInspector: () => set((state) => ({ inspectorOpen: !state.inspectorOpen })),

    selectNode: (id) =>
      set((state) => ({
        selectedNodeId: id,
        selectedStrokeId: id !== null ? null : state.selectedStrokeId,
        selectedEdgeId: id !== null ? null : state.selectedEdgeId,
      })),

    selectStroke: (id) =>
      set((state) => ({
        selectedStrokeId: id,
        selectedNodeId: id !== null ? null : state.selectedNodeId,
        selectedEdgeId: id !== null ? null : state.selectedEdgeId,
      })),

    selectEdge: (id) =>
      set((state) => ({
        selectedEdgeId: id,
        selectedNodeId: id !== null ? null : state.selectedNodeId,
        selectedStrokeId: id !== null ? null : state.selectedStrokeId,
      })),

    setSaveStatus: (saveStatus) => set({ saveStatus }),

    saveNow: async () => {
      if (autosaveTimer !== null) {
        clearTimeout(autosaveTimer);
        autosaveTimer = null;
      }
      saveSequence += 1;
      const seq = saveSequence;
      set({ saveStatus: 'saving' });
      try {
        await saveBoardToIndexedDB(get().doc);
        if (saveSequence === seq) {
          set({ saveStatus: 'saved' });
        }
      } catch {
        if (saveSequence === seq) {
          set({ saveStatus: 'error' });
        }
      }
    },

    addNode: (kind, x, y) => {
      const newNode = createDefaultNode(kind, x, y);
      pendingDragSnapshot = null;
      set((state) => {
        const nextDoc: BoardDocument = {
          ...state.doc,
          nodes: [...state.doc.nodes, newNode],
        };
        const evaluation = evaluateBoard(nextDoc.nodes, nextDoc.edges);
        queueSave(nextDoc);
        return {
          doc: nextDoc,
          evaluation,
          past: pushPast(state.past, state.doc),
          future: [],
          selectedNodeId: newNode.id,
          selectedStrokeId: null,
          selectedEdgeId: null,
          saveStatus: 'saving',
        };
      });
      return newNode;
    },

    addShapeNode: (shapeKind, x, y) => {
      const meta: Record<
        ShapeKind,
        { title: string; label: string; width: number; height: number }
      > = {
        rect: { title: 'Rectángulo', label: 'Proceso', width: 184, height: 84 },
        ellipse: { title: 'Círculo', label: 'Inicio / Fin', width: 156, height: 96 },
        diamond: { title: 'Rombo', label: '¿Condición?', width: 168, height: 112 },
        pill: { title: 'Cápsula', label: 'Etapa', width: 180, height: 64 },
        cylinder: { title: 'Base de datos', label: 'Almacén / SQLite', width: 168, height: 108 },
        text: { title: 'Texto libre', label: 'Escribe una idea aquí…', width: 220, height: 48 },
        zone: { title: 'Zona de trabajo', label: 'Hipótesis / Sección', width: 520, height: 380 },
      };
      const cfg = meta[shapeKind];
      const newNode: BoardNode = {
        id: nextId('shape'),
        type: 'shape',
        title: cfg.title,
        x,
        y,
        width: cfg.width,
        height: cfg.height,
        shapeKind,
        label: cfg.label,
      };
      pendingDragSnapshot = null;
      set((state) => {
        const nextDoc: BoardDocument = {
          ...state.doc,
          nodes: [...state.doc.nodes, newNode],
        };
        const evaluation = evaluateBoard(nextDoc.nodes, nextDoc.edges);
        queueSave(nextDoc);
        return {
          doc: nextDoc,
          evaluation,
          past: pushPast(state.past, state.doc),
          future: [],
          selectedNodeId: newNode.id,
          selectedStrokeId: null,
          selectedEdgeId: null,
          saveStatus: 'saving',
        };
      });
      return newNode;
    },

    updateSettings: (patch) => {
      set((state) => {
        const nextSettings: AppSettings = { ...state.settings, ...patch };
        try {
          if (typeof localStorage !== 'undefined') {
            localStorage.setItem('locus-settings-v1', JSON.stringify(nextSettings));
          }
        } catch {
          // Ignore storage quota errors
        }
        return {
          settings: nextSettings,
          ...(patch.autoShapeDefault !== undefined
            ? { inkMode: patch.autoShapeDefault ? 'autoshape' : 'smooth' }
            : {}),
        };
      });
    },

    createPlotFromDataset: (datasetId, plotType, xColumn, yColumn) => {
      const state = get();
      const source = state.doc.nodes.find((n) => n.id === datasetId);
      if (!source) return null;
      const newPlot: PlotNodeData = {
        id: nextId('plot'),
        type: 'plot',
        title:
          plotType === 'scatter' && xColumn && yColumn
            ? `${yColumn} vs ${xColumn}`
            : plotType === 'distribution' && yColumn
              ? `Distribución de ${yColumn}`
              : plotType === 'bar' && xColumn && yColumn
                ? `${yColumn} por ${xColumn}`
                : 'Gráfico sugerido',
        x: Math.round(source.x + source.width + 64),
        y: Math.round(source.y),
        width: 400,
        height: 300,
        plotType,
        xColumn,
        yColumn,
        domain: [0, 60],
        showConfidenceBand: true,
        showDerivative: false,
      };
      const newEdge: BoardEdge = {
        id: nextId('edge'),
        source: datasetId,
        target: newPlot.id,
      };
      pendingDragSnapshot = null;
      set((s) => {
        const nextDoc: BoardDocument = {
          ...s.doc,
          nodes: [...s.doc.nodes, newPlot],
          edges: [...s.doc.edges, newEdge],
        };
        const evaluation = evaluateBoard(nextDoc.nodes, nextDoc.edges);
        queueSave(nextDoc);
        return {
          doc: nextDoc,
          evaluation,
          past: pushPast(s.past, s.doc),
          future: [],
          selectedNodeId: newPlot.id,
          selectedStrokeId: null,
          selectedEdgeId: null,
          saveStatus: 'saving',
        };
      });
      return newPlot;
    },

    createDatasetFromText: (rawText, format, title, x, y) => {
      const newNode: DatasetNodeData = {
        id: nextId('dataset'),
        type: 'dataset',
        title: title.trim() || `datos.${format}`,
        x,
        y,
        width: 310,
        rawText,
        format,
        sampling: { mode: 'all' },
      };
      pendingDragSnapshot = null;
      set((state) => {
        const nextDoc: BoardDocument = {
          ...state.doc,
          nodes: [...state.doc.nodes, newNode],
        };
        const evaluation = evaluateBoard(nextDoc.nodes, nextDoc.edges);
        queueSave(nextDoc);
        return {
          doc: nextDoc,
          evaluation,
          past: pushPast(state.past, state.doc),
          future: [],
          selectedNodeId: newNode.id,
          selectedStrokeId: null,
          selectedEdgeId: null,
          saveStatus: 'saving',
        };
      });
      return newNode;
    },

    updateNode: (id, updater, pushHistory = true) => {
      set((state) => {
        let changed = false;
        const nextNodes = state.doc.nodes.map((node) => {
          if (node.id !== id) {
            return node;
          }
          changed = true;
          return updater(node);
        });
        if (!changed) {
          return state;
        }
        const nextDoc: BoardDocument = { ...state.doc, nodes: nextNodes };
        const evaluation = evaluateBoard(nextDoc.nodes, nextDoc.edges);

        if (!pushHistory) {
          if (pendingDragSnapshot === null) {
            pendingDragSnapshot = state.doc;
          }
          return {
            doc: nextDoc,
            evaluation,
            saveStatus: 'saving',
          };
        }

        const snapshot = pendingDragSnapshot ?? state.doc;
        pendingDragSnapshot = null;
        queueSave(nextDoc);
        return {
          doc: nextDoc,
          evaluation,
          past: pushPast(state.past, snapshot),
          future: [],
          saveStatus: 'saving',
        };
      });
    },

    moveNode: (id, x, y, pushHistory = false) => {
      set((state) => {
        const target = state.doc.nodes.find((n) => n.id === id);
        if (!target) {
          return state;
        }

        if (!pushHistory && pendingDragSnapshot === null) {
          pendingDragSnapshot = state.doc;
        }

        const nextNodes = state.doc.nodes.map((node) =>
          node.id === id ? { ...node, x, y } : node,
        );
        const nextDoc: BoardDocument = { ...state.doc, nodes: nextNodes };

        if (pushHistory) {
          const snapshot = pendingDragSnapshot ?? state.doc;
          pendingDragSnapshot = null;
          queueSave(nextDoc);
          return {
            doc: nextDoc,
            past: pushPast(state.past, snapshot),
            future: [],
            saveStatus: 'saving',
          };
        }

        return { doc: nextDoc, saveStatus: 'saving' };
      });
    },

    resizeNode: (id, width, height, pushHistory = false) => {
      const clampedWidth = Math.max(
        MIN_NODE_WIDTH,
        Number.isFinite(width) ? width : MIN_NODE_WIDTH,
      );
      const clampedHeight =
        height !== undefined
          ? Math.max(MIN_NODE_HEIGHT, Number.isFinite(height) ? height : MIN_NODE_HEIGHT)
          : undefined;

      set((state) => {
        const target = state.doc.nodes.find((n) => n.id === id);
        if (!target) {
          return state;
        }

        if (!pushHistory && pendingDragSnapshot === null) {
          pendingDragSnapshot = state.doc;
        }

        const nextNodes = state.doc.nodes.map((node) => {
          if (node.id !== id) {
            return node;
          }
          return clampedHeight !== undefined
            ? { ...node, width: clampedWidth, height: clampedHeight }
            : { ...node, width: clampedWidth };
        });
        const nextDoc: BoardDocument = { ...state.doc, nodes: nextNodes };

        if (pushHistory) {
          const snapshot = pendingDragSnapshot ?? state.doc;
          pendingDragSnapshot = null;
          queueSave(nextDoc);
          return {
            doc: nextDoc,
            past: pushPast(state.past, snapshot),
            future: [],
            saveStatus: 'saving',
          };
        }

        return { doc: nextDoc, saveStatus: 'saving' };
      });
    },

    duplicateNode: (id) => {
      const source = get().doc.nodes.find((n) => n.id === id);
      if (!source) {
        return null;
      }
      const cloned = cloneNodeWithOffset(source);
      pendingDragSnapshot = null;
      set((state) => {
        const nextDoc: BoardDocument = {
          ...state.doc,
          nodes: [...state.doc.nodes, cloned],
        };
        const evaluation = evaluateBoard(nextDoc.nodes, nextDoc.edges);
        queueSave(nextDoc);
        return {
          doc: nextDoc,
          evaluation,
          past: pushPast(state.past, state.doc),
          future: [],
          selectedNodeId: cloned.id,
          selectedStrokeId: null,
          selectedEdgeId: null,
          saveStatus: 'saving',
        };
      });
      return cloned;
    },

    deleteNode: (id) => {
      pendingDragSnapshot = null;
      set((state) => {
        const exists = state.doc.nodes.some((n) => n.id === id);
        if (!exists) {
          return state;
        }
        const nextNodes = state.doc.nodes.filter((n) => n.id !== id);
        const nextEdges = state.doc.edges.filter((e) => e.source !== id && e.target !== id);
        const nextDoc: BoardDocument = {
          ...state.doc,
          nodes: nextNodes,
          edges: nextEdges,
        };
        const evaluation = evaluateBoard(nextDoc.nodes, nextDoc.edges);
        const selectedEdgeStillExists =
          state.selectedEdgeId !== null &&
          nextEdges.some((e) => e.id === state.selectedEdgeId);
        queueSave(nextDoc);
        return {
          doc: nextDoc,
          evaluation,
          past: pushPast(state.past, state.doc),
          future: [],
          selectedNodeId: state.selectedNodeId === id ? null : state.selectedNodeId,
          selectedEdgeId: selectedEdgeStillExists ? state.selectedEdgeId : null,
          saveStatus: 'saving',
        };
      });
    },

    connectNodes: (from, to) => {
      const state = get();
      const hasFrom = state.doc.nodes.some((n) => n.id === from);
      const hasTo = state.doc.nodes.some((n) => n.id === to);
      if (!hasFrom || !hasTo) {
        return { ok: false, error: 'Nodo origen o destino no encontrado.' };
      }

      const isDuplicate = state.doc.edges.some((e) => e.source === from && e.target === to);
      if (isDuplicate) {
        return { ok: false, error: 'La conexión ya existe.' };
      }

      if (wouldCreateCycle(state.doc.nodes, state.doc.edges, from, to)) {
        return { ok: false, error: 'No se puede conectar: se detectó un ciclo en el grafo.' };
      }

      const newEdge: BoardEdge = {
        id: nextId('edge'),
        source: from,
        target: to,
      };

      pendingDragSnapshot = null;
      set((prev) => {
        const nextDoc: BoardDocument = {
          ...prev.doc,
          edges: [...prev.doc.edges, newEdge],
        };
        const evaluation = evaluateBoard(nextDoc.nodes, nextDoc.edges);
        queueSave(nextDoc);
        return {
          doc: nextDoc,
          evaluation,
          past: pushPast(prev.past, prev.doc),
          future: [],
          saveStatus: 'saving',
        };
      });

      return { ok: true };
    },

    deleteEdge: (edgeId) => {
      pendingDragSnapshot = null;
      set((state) => {
        const exists = state.doc.edges.some((e) => e.id === edgeId);
        if (!exists) {
          return state;
        }
        const nextEdges = state.doc.edges.filter((e) => e.id !== edgeId);
        const nextDoc: BoardDocument = { ...state.doc, edges: nextEdges };
        const evaluation = evaluateBoard(nextDoc.nodes, nextDoc.edges);
        queueSave(nextDoc);
        return {
          doc: nextDoc,
          evaluation,
          past: pushPast(state.past, state.doc),
          future: [],
          selectedEdgeId: state.selectedEdgeId === edgeId ? null : state.selectedEdgeId,
          saveStatus: 'saving',
        };
      });
    },

    addStroke: (stroke) => {
      pendingDragSnapshot = null;
      set((state) => {
        const nextDoc: BoardDocument = {
          ...state.doc,
          strokes: [...state.doc.strokes, stroke],
        };
        queueSave(nextDoc);
        return {
          doc: nextDoc,
          past: pushPast(state.past, state.doc),
          future: [],
          saveStatus: 'saving',
        };
      });
    },

    deleteStroke: (strokeId) => {
      pendingDragSnapshot = null;
      set((state) => {
        const exists = state.doc.strokes.some((s) => s.id === strokeId);
        if (!exists) {
          return state;
        }
        const nextDoc: BoardDocument = {
          ...state.doc,
          strokes: state.doc.strokes.filter((s) => s.id !== strokeId),
        };
        queueSave(nextDoc);
        return {
          doc: nextDoc,
          past: pushPast(state.past, state.doc),
          future: [],
          selectedStrokeId: state.selectedStrokeId === strokeId ? null : state.selectedStrokeId,
          saveStatus: 'saving',
        };
      });
    },

    clearStrokes: () => {
      pendingDragSnapshot = null;
      set((state) => {
        if (state.doc.strokes.length === 0) {
          return state;
        }
        const nextDoc: BoardDocument = {
          ...state.doc,
          strokes: [],
        };
        queueSave(nextDoc);
        return {
          doc: nextDoc,
          past: pushPast(state.past, state.doc),
          future: [],
          selectedStrokeId: null,
          saveStatus: 'saving',
        };
      });
    },

    commitPendingHistory: () => {
      if (pendingDragSnapshot === null) {
        return;
      }
      const snapshot = pendingDragSnapshot;
      pendingDragSnapshot = null;
      set((state) => {
        queueSave(state.doc);
        return {
          past: pushPast(state.past, snapshot),
          future: [],
          saveStatus: 'saving',
        };
      });
    },

    undo: () => {
      pendingDragSnapshot = null;
      set((state) => {
        if (state.past.length === 0) {
          return state;
        }
        const previousDoc = state.past[state.past.length - 1];
        const nextPast = state.past.slice(0, state.past.length - 1);
        const nextFuture = [state.doc, ...state.future].slice(0, MAX_HISTORY);
        const evaluation = evaluateBoard(previousDoc.nodes, previousDoc.edges);
        queueSave(previousDoc);
        return {
          doc: previousDoc,
          evaluation,
          past: nextPast,
          future: nextFuture,
          selectedNodeId: null,
          selectedStrokeId: null,
          selectedEdgeId: null,
          saveStatus: 'saving',
        };
      });
    },

    redo: () => {
      pendingDragSnapshot = null;
      set((state) => {
        if (state.future.length === 0) {
          return state;
        }
        const nextDoc = state.future[0];
        const nextFuture = state.future.slice(1);
        const nextPast = pushPast(state.past, state.doc);
        const evaluation = evaluateBoard(nextDoc.nodes, nextDoc.edges);
        queueSave(nextDoc);
        return {
          doc: nextDoc,
          evaluation,
          past: nextPast,
          future: nextFuture,
          selectedNodeId: null,
          selectedStrokeId: null,
          selectedEdgeId: null,
          saveStatus: 'saving',
        };
      });
    },

    canUndo: () => get().past.length > 0,
    canRedo: () => get().future.length > 0,

    loadDemo: (demoId) => {
      const entry = DEMO_BOARDS.find((d) => d.id === demoId);
      if (!entry) {
        return;
      }
      pendingDragSnapshot = null;
      set((state) => {
        const nextDoc = entry.create();
        const evaluation = evaluateBoard(nextDoc.nodes, nextDoc.edges);
        queueSave(nextDoc);
        return {
          doc: nextDoc,
          evaluation,
          camera: { x: 0, y: 0, zoom: 1 },
          past: pushPast(state.past, state.doc),
          future: [],
          selectedNodeId: null,
          selectedStrokeId: null,
          selectedEdgeId: null,
          saveStatus: 'saving',
        };
      });
    },

    importDocument: (json) => {
      try {
        const parsed = deserializeBoard(json);
        pendingDragSnapshot = null;
        set((state) => {
          const evaluation = evaluateBoard(parsed.nodes, parsed.edges);
          queueSave(parsed);
          return {
            doc: parsed,
            evaluation,
            past: pushPast(state.past, state.doc),
            future: [],
            selectedNodeId: null,
            selectedStrokeId: null,
            selectedEdgeId: null,
            saveStatus: 'saving',
          };
        });
        return { ok: true };
      } catch (err: unknown) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    },

    exportDocument: () => serializeBoard(get().doc),

    hydrateFromIndexedDB: async () => {
      const saved = await loadBoardFromIndexedDB();
      if (saved === null) {
        return;
      }
      pendingDragSnapshot = null;
      const evaluation = evaluateBoard(saved.nodes, saved.edges);
      set({
        doc: saved,
        evaluation,
        past: [],
        future: [],
        selectedNodeId: null,
        selectedStrokeId: null,
        selectedEdgeId: null,
        saveStatus: 'saved',
      });
    },
  };
});
