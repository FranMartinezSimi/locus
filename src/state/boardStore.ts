// Unified Zustand state store for Pizarra Viva.
// Manages the BoardDocument, reactive DAG evaluation, UI tools, undo/redo history, and IndexedDB autosave.

import { create } from 'zustand';
import type {
  BoardDocument,
  BoardEdge,
  BoardNode,
  InkColor,
  InkMode,
  InkStroke,
  InkWidth,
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

  // Unified Undo / Redo history
  readonly past: readonly BoardDocument[];
  readonly future: readonly BoardDocument[];

  // Document metadata & camera actions
  setTheme: (theme: ThemeId) => void;
  setTitle: (title: string) => void;
  setCamera: (camera: Camera) => void;
  focusNode: (nodeId: string, viewportWidth?: number, viewportHeight?: number) => void;

  // Tool & UI actions
  setActiveTool: (tool: ToolId) => void;
  setInkMode: (mode: InkMode) => void;
  setInkColor: (color: InkColor) => void;
  setInkSize: (size: InkWidth) => void;
  toggleInspector: () => void;
  selectNode: (id: string | null) => void;
  selectStroke: (id: string | null) => void;

  // Node & Edge CRUD
  addNode: (kind: NodeKind, x: number, y: number) => BoardNode;
  addShapeNode: (shapeKind: ShapeKind, x: number, y: number) => BoardNode;
  updateNode: (id: string, updater: (node: BoardNode) => BoardNode) => void;
  moveNode: (id: string, x: number, y: number, pushHistory?: boolean) => void;
  deleteNode: (id: string) => void;
  connectNodes: (from: string, to: string) => ActionResult;
  deleteEdge: (edgeId: string) => void;

  // Ink stroke actions
  addStroke: (stroke: InkStroke) => void;
  deleteStroke: (strokeId: string) => void;
  clearStrokes: () => void;

  // History actions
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

let idCounter = 0;
function nextId(prefix: string): string {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}`;
}

let autosaveTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleAutosave(doc: BoardDocument): void {
  if (autosaveTimer !== null) {
    clearTimeout(autosaveTimer);
  }
  autosaveTimer = setTimeout(() => {
    autosaveTimer = null;
    void saveBoardToIndexedDB(doc).catch(() => {
      // Ignore persistence errors in restricted/private browsing contexts.
    });
  }, AUTOSAVE_DEBOUNCE_MS);
}

// Tracks pre-drag document snapshot during continuous pointer moves (`pushHistory = false`).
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

const initialDoc = createInitialDocument();
const initialEvaluation = evaluateBoard(initialDoc.nodes, initialDoc.edges);

export const useBoardStore = create<BoardStoreState>((set, get) => ({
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

  past: [],
  future: [],

  setTheme: (theme) => {
    set((state) => {
      if (state.doc.theme === theme) {
        return state;
      }
      const nextDoc: BoardDocument = { ...state.doc, theme };
      scheduleAutosave(nextDoc);
      return { doc: nextDoc };
    });
  },

  setTitle: (title) => {
    set((state) => {
      if (state.doc.title === title) {
        return state;
      }
      const nextDoc: BoardDocument = { ...state.doc, title };
      scheduleAutosave(nextDoc);
      return { doc: nextDoc };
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
    const centerY = node.y + (node.height ?? 240) / 2;
    set({
      camera: {
        x: viewportWidth / 2 - centerX * zoom,
        y: viewportHeight / 2 - centerY * zoom,
        zoom,
      },
      selectedNodeId: nodeId,
      selectedStrokeId: null,
    });
  },

  setActiveTool: (activeTool) => set({ activeTool }),
  setInkMode: (inkMode) => set({ inkMode }),
  setInkColor: (inkColor) => set({ inkColor }),
  setInkSize: (inkSize) => set({ inkSize }),
  toggleInspector: () => set((state) => ({ inspectorOpen: !state.inspectorOpen })),

  selectNode: (id) =>
    set({
      selectedNodeId: id,
      selectedStrokeId: id !== null ? null : get().selectedStrokeId,
    }),

  selectStroke: (id) =>
    set({
      selectedStrokeId: id,
      selectedNodeId: id !== null ? null : get().selectedNodeId,
    }),

  addNode: (kind, x, y) => {
    const newNode = createDefaultNode(kind, x, y);
    pendingDragSnapshot = null;
    set((state) => {
      const nextDoc: BoardDocument = {
        ...state.doc,
        nodes: [...state.doc.nodes, newNode],
      };
      const evaluation = evaluateBoard(nextDoc.nodes, nextDoc.edges);
      scheduleAutosave(nextDoc);
      return {
        doc: nextDoc,
        evaluation,
        past: pushPast(state.past, state.doc),
        future: [],
        selectedNodeId: newNode.id,
        selectedStrokeId: null,
      };
    });
    return newNode;
  },

  addShapeNode: (shapeKind, x, y) => {
    const meta: Record<ShapeKind, { title: string; label: string; width: number; height: number }> = {
      rect: { title: 'Rectángulo', label: 'Proceso', width: 184, height: 84 },
      ellipse: { title: 'Círculo', label: 'Inicio / Fin', width: 156, height: 96 },
      diamond: { title: 'Rombo', label: '¿Condición?', width: 168, height: 112 },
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
      scheduleAutosave(nextDoc);
      return {
        doc: nextDoc,
        evaluation,
        past: pushPast(state.past, state.doc),
        future: [],
        selectedNodeId: newNode.id,
        selectedStrokeId: null,
      };
    });
    return newNode;
  },

  updateNode: (id, updater) => {
    pendingDragSnapshot = null;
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
      scheduleAutosave(nextDoc);
      return {
        doc: nextDoc,
        evaluation,
        past: pushPast(state.past, state.doc),
        future: [],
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
        scheduleAutosave(nextDoc);
        return {
          doc: nextDoc,
          past: pushPast(state.past, snapshot),
          future: [],
        };
      }

      return { doc: nextDoc };
    });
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
      scheduleAutosave(nextDoc);
      return {
        doc: nextDoc,
        evaluation,
        past: pushPast(state.past, state.doc),
        future: [],
        selectedNodeId: state.selectedNodeId === id ? null : state.selectedNodeId,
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
      scheduleAutosave(nextDoc);
      return {
        doc: nextDoc,
        evaluation,
        past: pushPast(prev.past, prev.doc),
        future: [],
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
      scheduleAutosave(nextDoc);
      return {
        doc: nextDoc,
        evaluation,
        past: pushPast(state.past, state.doc),
        future: [],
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
      scheduleAutosave(nextDoc);
      return {
        doc: nextDoc,
        past: pushPast(state.past, state.doc),
        future: [],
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
      scheduleAutosave(nextDoc);
      return {
        doc: nextDoc,
        past: pushPast(state.past, state.doc),
        future: [],
        selectedStrokeId: state.selectedStrokeId === strokeId ? null : state.selectedStrokeId,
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
      scheduleAutosave(nextDoc);
      return {
        doc: nextDoc,
        past: pushPast(state.past, state.doc),
        future: [],
        selectedStrokeId: null,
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
      scheduleAutosave(previousDoc);
      return {
        doc: previousDoc,
        evaluation,
        past: nextPast,
        future: nextFuture,
        selectedNodeId: null,
        selectedStrokeId: null,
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
      scheduleAutosave(nextDoc);
      return {
        doc: nextDoc,
        evaluation,
        past: nextPast,
        future: nextFuture,
        selectedNodeId: null,
        selectedStrokeId: null,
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
      scheduleAutosave(nextDoc);
      return {
        doc: nextDoc,
        evaluation,
        camera: { x: 0, y: 0, zoom: 1 },
        past: pushPast(state.past, state.doc),
        future: [],
        selectedNodeId: null,
        selectedStrokeId: null,
      };
    });
  },

  importDocument: (json) => {
    try {
      const parsed = deserializeBoard(json);
      pendingDragSnapshot = null;
      set((state) => {
        const evaluation = evaluateBoard(parsed.nodes, parsed.edges);
        scheduleAutosave(parsed);
        return {
          doc: parsed,
          evaluation,
          past: pushPast(state.past, state.doc),
          future: [],
          selectedNodeId: null,
          selectedStrokeId: null,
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
    });
  },
}));
