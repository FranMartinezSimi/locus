import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AutoShapeGeometry,
  BoardNode,
  DatasetNodeData,
  InkPoint,
  InkStroke,
  Point2D,
} from '../../domain/types';
import { getStrokeSvgPath, hitTestStroke, recognizeAutoShape } from '../../core/ink';
import { useBoardStore } from '../../state/boardStore';
import { NodeRenderer } from './nodes';

const MINOR_GRID_PX = 32;
const MAJOR_GRID_PX = 160;
const DEFAULT_NODE_HEIGHT = 200;

interface PanSession {
  readonly pointerId: number;
  readonly startClientX: number;
  readonly startClientY: number;
  readonly startCamX: number;
  readonly startCamY: number;
}

interface ConnectSession {
  readonly fromNodeId: string;
  readonly startWorld: Point2D;
  readonly currentWorld: Point2D;
}

interface DraftStrokeSession {
  readonly pointerId: number;
  readonly pointerType: 'mouse' | 'pen' | 'touch';
  readonly points: InkPoint[];
}

function normalizePointerType(raw: string): 'mouse' | 'pen' | 'touch' {
  if (raw === 'pen' || raw === 'touch') {
    return raw;
  }
  return 'mouse';
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

function isInsideScrollableNode(target: EventTarget | null, deltaY: number): boolean {
  let el = target instanceof HTMLElement ? target : null;
  while (el && !el.classList.contains('pv-canvas-stage')) {
    if (el.scrollHeight > el.clientHeight + 2) {
      const style = window.getComputedStyle(el);
      const overflowY = style.overflowY;
      if (overflowY === 'auto' || overflowY === 'scroll') {
        const canScrollDown = deltaY > 0 && el.scrollTop + el.clientHeight < el.scrollHeight - 1;
        const canScrollUp = deltaY < 0 && el.scrollTop > 1;
        if (canScrollDown || canScrollUp) {
          return true;
        }
      }
    }
    el = el.parentElement;
  }
  return false;
}

function computeBezierPath(start: Point2D, end: Point2D): { path: string; mid: Point2D } {
  const dx = Math.max(56, Math.abs(end.x - start.x) * 0.45);
  const c1x = start.x + dx;
  const c1y = start.y;
  const c2x = end.x - dx;
  const c2y = end.y;
  const path = `M ${start.x.toFixed(1)} ${start.y.toFixed(1)} C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${end.x.toFixed(1)} ${end.y.toFixed(1)}`;
  // Cubic Bézier midpoint at t = 0.5
  const midX = 0.125 * start.x + 0.375 * c1x + 0.375 * c2x + 0.125 * end.x;
  const midY = 0.125 * start.y + 0.375 * c1y + 0.375 * c2y + 0.125 * end.y;
  return { path, mid: { x: midX, y: midY } };
}

function computeArrowheadPoints(start: Point2D, end: Point2D, strokeWidth: number): string {
  const angle = Math.atan2(end.y - start.y, end.x - start.x);
  const headLen = Math.max(10, strokeWidth * 3.8);
  const spread = Math.PI / 6.5;
  const leftX = end.x - headLen * Math.cos(angle - spread);
  const leftY = end.y - headLen * Math.sin(angle - spread);
  const rightX = end.x - headLen * Math.cos(angle + spread);
  const rightY = end.y - headLen * Math.sin(angle + spread);
  return `${end.x.toFixed(1)},${end.y.toFixed(1)} ${leftX.toFixed(1)},${leftY.toFixed(1)} ${rightX.toFixed(1)},${rightY.toFixed(1)}`;
}

function renderAutoShape(
  shape: AutoShapeGeometry,
  color: string,
  width: number,
  opacity: number,
  selected: boolean,
  label?: string,
) {
  const halo = selected ? (
    <>
      {shape.kind === 'line' || shape.kind === 'arrow' ? (
        <line
          x1={shape.start.x}
          y1={shape.start.y}
          x2={shape.end.x}
          y2={shape.end.y}
          stroke="var(--accent)"
          strokeOpacity={0.32}
          strokeWidth={width + 7}
          strokeLinecap="round"
        />
      ) : shape.kind === 'ellipse' ? (
        <ellipse
          cx={shape.cx}
          cy={shape.cy}
          rx={shape.rx}
          ry={shape.ry}
          fill="none"
          stroke="var(--accent)"
          strokeOpacity={0.32}
          strokeWidth={width + 7}
        />
      ) : (
        <rect
          x={shape.x}
          y={shape.y}
          width={shape.width}
          height={shape.height}
          rx={4}
          fill="none"
          stroke="var(--accent)"
          strokeOpacity={0.32}
          strokeWidth={width + 7}
        />
      )}
    </>
  ) : null;

  let labelPos: Point2D | null = null;
  if (label) {
    if (shape.kind === 'ellipse') {
      labelPos = { x: shape.cx, y: shape.cy - shape.ry - 10 };
    } else if (shape.kind === 'rect') {
      labelPos = { x: shape.x + shape.width / 2, y: shape.y - 10 };
    } else {
      labelPos = {
        x: (shape.start.x + shape.end.x) / 2,
        y: (shape.start.y + shape.end.y) / 2 - 10,
      };
    }
  }

  return (
    <g opacity={opacity}>
      {halo}
      {shape.kind === 'line' && (
        <line
          x1={shape.start.x}
          y1={shape.start.y}
          x2={shape.end.x}
          y2={shape.end.y}
          stroke={color}
          strokeWidth={width}
          strokeLinecap="round"
        />
      )}
      {shape.kind === 'arrow' && (
        <>
          <line
            x1={shape.start.x}
            y1={shape.start.y}
            x2={shape.end.x}
            y2={shape.end.y}
            stroke={color}
            strokeWidth={width}
            strokeLinecap="round"
          />
          <polygon points={computeArrowheadPoints(shape.start, shape.end, width)} fill={color} />
        </>
      )}
      {shape.kind === 'ellipse' && (
        <ellipse
          cx={shape.cx}
          cy={shape.cy}
          rx={shape.rx}
          ry={shape.ry}
          fill="none"
          stroke={color}
          strokeWidth={width}
        />
      )}
      {shape.kind === 'rect' && (
        <rect
          x={shape.x}
          y={shape.y}
          width={shape.width}
          height={shape.height}
          rx={4}
          fill="none"
          stroke={color}
          strokeWidth={width}
        />
      )}
      {label && labelPos && (
        <g transform={`translate(${labelPos.x.toFixed(1)}, ${labelPos.y.toFixed(1)})`}>
          <rect
            x={-(label.length * 3.6 + 8)}
            y={-10}
            width={label.length * 7.2 + 16}
            height={18}
            rx={9}
            fill="var(--bg-card)"
            stroke={color}
            strokeWidth={1}
          />
          <text
            x={0}
            y={2.5}
            textAnchor="middle"
            fill={color}
            style={{ fontSize: 10.5, fontFamily: 'var(--font-sans)', fontWeight: 500 }}
          >
            {label}
          </text>
        </g>
      )}
    </g>
  );
}

function inferFormatFromFilename(filename: string): 'csv' | 'tsv' | 'json' {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.tsv')) {
    return 'tsv';
  }
  if (lower.endsWith('.json')) {
    return 'json';
  }
  return 'csv';
}

export function Canvas() {
  const nodes = useBoardStore((s) => s.doc.nodes);
  const edges = useBoardStore((s) => s.doc.edges);
  const strokes = useBoardStore((s) => s.doc.strokes);
  const evaluation = useBoardStore((s) => s.evaluation);
  const camera = useBoardStore((s) => s.camera);
  const activeTool = useBoardStore((s) => s.activeTool);
  const inkMode = useBoardStore((s) => s.inkMode);
  const inkColor = useBoardStore((s) => s.inkColor);
  const inkSize = useBoardStore((s) => s.inkSize);
  const selectedNodeId = useBoardStore((s) => s.selectedNodeId);
  const selectedStrokeId = useBoardStore((s) => s.selectedStrokeId);

  const setCamera = useBoardStore((s) => s.setCamera);
  const setActiveTool = useBoardStore((s) => s.setActiveTool);
  const selectNode = useBoardStore((s) => s.selectNode);
  const selectStroke = useBoardStore((s) => s.selectStroke);
  const deleteNode = useBoardStore((s) => s.deleteNode);
  const connectNodes = useBoardStore((s) => s.connectNodes);
  const deleteEdge = useBoardStore((s) => s.deleteEdge);
  const addNode = useBoardStore((s) => s.addNode);
  const updateNode = useBoardStore((s) => s.updateNode);
  const addStroke = useBoardStore((s) => s.addStroke);
  const deleteStroke = useBoardStore((s) => s.deleteStroke);
  const undo = useBoardStore((s) => s.undo);
  const redo = useBoardStore((s) => s.redo);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const worldRef = useRef<HTMLDivElement | null>(null);
  const panRef = useRef<PanSession | null>(null);
  const draftRef = useRef<DraftStrokeSession | null>(null);

  const [spacePressed, setSpacePressed] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [connecting, setConnecting] = useState<ConnectSession | null>(null);
  const [draftPoints, setDraftPoints] = useState<readonly InkPoint[] | null>(null);
  const [draftPointerType, setDraftPointerType] = useState<'mouse' | 'pen' | 'touch'>('mouse');
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [nodeHeights, setNodeHeights] = useState<Readonly<Record<string, number>>>({});

  const screenToWorld = useCallback((clientX: number, clientY: number): Point2D => {
    const rect = stageRef.current?.getBoundingClientRect();
    const cam = useBoardStore.getState().camera;
    if (!rect) {
      return { x: clientX, y: clientY };
    }
    return {
      x: (clientX - rect.left - cam.x) / cam.zoom,
      y: (clientY - rect.top - cam.y) / cam.zoom,
    };
  }, []);

  // Measure actual rendered heights of nodes so SVG DAG cables anchor dead-center on ports.
  useEffect(() => {
    const worldEl = worldRef.current;
    if (!worldEl || typeof ResizeObserver === 'undefined') {
      return;
    }

    const measureAll = () => {
      const elements = worldEl.querySelectorAll<HTMLElement>('[data-node-id]');
      const next: Record<string, number> = {};
      elements.forEach((el) => {
        const id = el.dataset.nodeId;
        if (id && el.dataset.port === undefined) {
          next[id] = el.offsetHeight;
        }
      });
      setNodeHeights((prev) => {
        const prevKeys = Object.keys(prev);
        const nextKeys = Object.keys(next);
        if (
          prevKeys.length === nextKeys.length &&
          nextKeys.every((k) => prev[k] === next[k])
        ) {
          return prev;
        }
        return next;
      });
    };

    const observer = new ResizeObserver(measureAll);
    const elements = worldEl.querySelectorAll<HTMLElement>('[data-node-id]');
    elements.forEach((el) => {
      if (el.dataset.port === undefined) {
        observer.observe(el);
      }
    });
    measureAll();

    return () => observer.disconnect();
  }, [nodes]);

  // Auto-dismiss toast messages
  useEffect(() => {
    if (!toastMessage) {
      return;
    }
    const timer = window.setTimeout(() => setToastMessage(null), 2800);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  // Wheel pan & pinch-to-zoom (Ctrl/Cmd + wheel)
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) {
      return;
    }

    const handleWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey && isInsideScrollableNode(e.target, e.deltaY)) {
        return;
      }

      e.preventDefault();
      const cam = useBoardStore.getState().camera;

      if (e.ctrlKey || e.metaKey) {
        const rect = stage.getBoundingClientRect();
        const cursorX = e.clientX - rect.left;
        const cursorY = e.clientY - rect.top;
        const worldX = (cursorX - cam.x) / cam.zoom;
        const worldY = (cursorY - cam.y) / cam.zoom;

        const factor = Math.exp(-e.deltaY * 0.008);
        const nextZoom = Math.min(3, Math.max(0.2, cam.zoom * factor));
        const nextX = cursorX - worldX * nextZoom;
        const nextY = cursorY - worldY * nextZoom;
        setCamera({ x: nextX, y: nextY, zoom: nextZoom });
      } else {
        setCamera({
          x: cam.x - e.deltaX,
          y: cam.y - e.deltaY,
          zoom: cam.zoom,
        });
      }
    };

    stage.addEventListener('wheel', handleWheel, { passive: false });
    return () => stage.removeEventListener('wheel', handleWheel);
  }, [setCamera]);

  // Global keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !isEditableElement(e.target)) {
        e.preventDefault();
        setSpacePressed(true);
        return;
      }

      if (isEditableElement(e.target)) {
        return;
      }

      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();

      if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          redo();
        } else {
          undo();
        }
        return;
      }

      if (mod && key === 'y') {
        e.preventDefault();
        redo();
        return;
      }

      if (e.key === 'Backspace' || e.key === 'Delete') {
        const state = useBoardStore.getState();
        if (state.selectedNodeId) {
          e.preventDefault();
          deleteNode(state.selectedNodeId);
        } else if (state.selectedStrokeId) {
          e.preventDefault();
          deleteStroke(state.selectedStrokeId);
        }
        return;
      }

      if (!mod && !e.altKey) {
        if (key === 'v') {
          setActiveTool('select');
        } else if (key === 'p') {
          setActiveTool('pen');
        } else if (key === 'a') {
          setActiveTool('arrow');
        } else if (e.key === 'Escape') {
          setConnecting(null);
          selectNode(null);
          selectStroke(null);
        }
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setSpacePressed(false);
      }
    };

    const handleBlur = () => {
      setSpacePressed(false);
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
    };
  }, [deleteNode, deleteStroke, redo, selectNode, selectStroke, setActiveTool, undo]);

  // Live rubber-band wire pointer tracking
  useEffect(() => {
    if (!connecting) {
      return;
    }

    const handleWindowPointerMove = (e: PointerEvent) => {
      const worldPt = screenToWorld(e.clientX, e.clientY);
      setConnecting((prev) => (prev ? { ...prev, currentWorld: worldPt } : null));
    };

    const handleWindowPointerUp = () => {
      setConnecting(null);
    };

    window.addEventListener('pointermove', handleWindowPointerMove);
    window.addEventListener('pointerup', handleWindowPointerUp);
    window.addEventListener('pointercancel', handleWindowPointerUp);
    return () => {
      window.removeEventListener('pointermove', handleWindowPointerMove);
      window.removeEventListener('pointerup', handleWindowPointerUp);
      window.removeEventListener('pointercancel', handleWindowPointerUp);
    };
  }, [connecting, screenToWorld]);

  const nodesById = useMemo(() => {
    const map = new Map<string, BoardNode>();
    for (const node of nodes) {
      map.set(node.id, node);
    }
    return map;
  }, [nodes]);

  const getNodeHeight = useCallback(
    (node: BoardNode): number => nodeHeights[node.id] ?? node.height ?? DEFAULT_NODE_HEIGHT,
    [nodeHeights],
  );

  const handleStartConnect = useCallback(
    (fromNodeId: string, e: React.PointerEvent) => {
      const fromNode = useBoardStore.getState().doc.nodes.find((n) => n.id === fromNodeId);
      if (!fromNode) {
        return;
      }
      const startWorld: Point2D = {
        x: fromNode.x + fromNode.width,
        y: fromNode.y + getNodeHeight(fromNode) / 2,
      };
      const currentWorld = screenToWorld(e.clientX, e.clientY);
      setConnecting({ fromNodeId, startWorld, currentWorld });
    },
    [getNodeHeight, screenToWorld],
  );

  const handleEndConnect = useCallback(
    (toNodeId: string) => {
      if (!connecting) {
        return;
      }
      const fromId = connecting.fromNodeId;
      setConnecting(null);
      if (fromId === toNodeId) {
        return;
      }
      const result = connectNodes(fromId, toNodeId);
      if (!result.ok && result.error) {
        setToastMessage(result.error);
      }
    },
    [connectNodes, connecting],
  );

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Middle mouse or Space + primary drag => pan canvas
    if (e.button === 1 || (spacePressed && e.button === 0)) {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      panRef.current = {
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startCamX: camera.x,
        startCamY: camera.y,
      };
      setIsPanning(true);
      return;
    }

    if (e.button !== 0) {
      return;
    }

    const worldPt = screenToWorld(e.clientX, e.clientY);

    // Smart Ink capture when pen or arrow tool is active
    if (activeTool === 'pen' || activeTool === 'arrow') {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      const pType = normalizePointerType(e.pointerType);
      const pressure = pType === 'pen' ? (e.pressure > 0 ? e.pressure : 0.5) : 0.5;
      const initialPoint: InkPoint = { x: worldPt.x, y: worldPt.y, pressure };
      draftRef.current = {
        pointerId: e.pointerId,
        pointerType: pType,
        points: [initialPoint],
      };
      setDraftPointerType(pType);
      setDraftPoints([initialPoint]);
      selectNode(null);
      selectStroke(null);
      return;
    }

    // Select mode: hit-test ink strokes on canvas click
    const currentStrokes = useBoardStore.getState().doc.strokes;
    const hitTolerance = 10 / Math.max(0.3, camera.zoom);
    let hitId: string | null = null;
    for (let i = currentStrokes.length - 1; i >= 0; i--) {
      if (hitTestStroke(currentStrokes[i], worldPt, hitTolerance)) {
        hitId = currentStrokes[i].id;
        break;
      }
    }

    if (hitId !== null) {
      selectStroke(hitId);
    } else {
      selectNode(null);
      selectStroke(null);
    }
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const pan = panRef.current;
    if (pan && pan.pointerId === e.pointerId) {
      const dx = e.clientX - pan.startClientX;
      const dy = e.clientY - pan.startClientY;
      setCamera({
        x: pan.startCamX + dx,
        y: pan.startCamY + dy,
        zoom: useBoardStore.getState().camera.zoom,
      });
      return;
    }

    const draft = draftRef.current;
    if (draft && draft.pointerId === e.pointerId) {
      const nativeEvent = e.nativeEvent;
      const coalesced =
        typeof nativeEvent.getCoalescedEvents === 'function'
          ? nativeEvent.getCoalescedEvents()
          : [nativeEvent];
      const events = coalesced.length > 0 ? coalesced : [nativeEvent];

      for (const ev of events) {
        const pt = screenToWorld(ev.clientX, ev.clientY);
        const pressure =
          draft.pointerType === 'pen' ? (ev.pressure > 0 ? ev.pressure : 0.5) : 0.5;
        draft.points.push({ x: pt.x, y: pt.y, pressure });
      }
      setDraftPoints([...draft.points]);
    }
  };

  const finishStagePointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const pan = panRef.current;
    if (pan && pan.pointerId === e.pointerId) {
      panRef.current = null;
      setIsPanning(false);
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      return;
    }

    const draft = draftRef.current;
    if (draft && draft.pointerId === e.pointerId) {
      draftRef.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }

      const pts = draft.points;
      setDraftPoints(null);

      if (pts.length < 2) {
        return;
      }

      const state = useBoardStore.getState();
      let autoShape: AutoShapeGeometry | undefined;
      if (state.activeTool === 'arrow') {
        autoShape = recognizeAutoShape(pts, true) ?? undefined;
      } else if (state.inkMode === 'autoshape') {
        autoShape = recognizeAutoShape(pts, false) ?? undefined;
      }

      const stroke: InkStroke = {
        id: `stroke-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        mode: state.activeTool === 'arrow' ? 'autoshape' : state.inkMode,
        color: state.inkColor,
        width: state.inkSize,
        points: pts,
        pointerType: draft.pointerType,
        ...(autoShape ? { autoShape } : {}),
      };
      addStroke(stroke);
    }
  };

  // Drag & Drop CSV/TSV/JSON files directly onto the canvas
  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (Array.from(e.dataTransfer.types).includes('Files')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      if (!isDraggingFile) {
        setIsDraggingFile(true);
      }
    }
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.currentTarget === e.target) {
      setIsDraggingFile(false);
    }
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingFile(false);

    const files = Array.from(e.dataTransfer.files).filter((f) =>
      /\.(csv|tsv|json)$/i.test(f.name),
    );
    if (files.length === 0) {
      return;
    }

    const dropWorld = screenToWorld(e.clientX, e.clientY);
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      try {
        const rawText = await file.text();
        const format = inferFormatFromFilename(file.name);
        const created = addNode(
          'dataset',
          Math.round(dropWorld.x - 155 + i * 28),
          Math.round(dropWorld.y - 80 + i * 28),
        );
        updateNode(created.id, (n): DatasetNodeData => {
          if (n.type !== 'dataset') {
            return {
              id: created.id,
              type: 'dataset',
              title: file.name,
              x: n.x,
              y: n.y,
              width: 310,
              rawText,
              format,
              sampling: { mode: 'all' },
            };
          }
          return {
            ...n,
            title: file.name,
            rawText,
            format,
            sampling: { mode: 'all' },
            selectedColumn: undefined,
          };
        });
      } catch {
        setToastMessage(`No se pudo cargar ${file.name}`);
      }
    }
  };

  // Engineering grid CSS background scaled & translated with camera
  const minorSize = MINOR_GRID_PX * camera.zoom;
  const majorSize = MAJOR_GRID_PX * camera.zoom;
  const gridStyle: React.CSSProperties = {
    backgroundImage: [
      'linear-gradient(to right, var(--grid-minor) 1px, transparent 1px)',
      'linear-gradient(to bottom, var(--grid-minor) 1px, transparent 1px)',
      'linear-gradient(to right, var(--grid-major) 1px, transparent 1px)',
      'linear-gradient(to bottom, var(--grid-major) 1px, transparent 1px)',
    ].join(', '),
    backgroundSize: `${minorSize}px ${minorSize}px, ${minorSize}px ${minorSize}px, ${majorSize}px ${majorSize}px, ${majorSize}px ${majorSize}px`,
    backgroundPosition: `${camera.x}px ${camera.y}px`,
    cursor: isPanning
      ? 'grabbing'
      : spacePressed
        ? 'grab'
        : activeTool === 'pen' || activeTool === 'arrow'
          ? 'crosshair'
          : 'default',
  };

  const draftPreviewPath = useMemo(() => {
    if (!draftPoints || draftPoints.length < 2) {
      return '';
    }
    if (activeTool === 'arrow') {
      return '';
    }
    return getStrokeSvgPath(draftPoints, {
      size: inkSize * 2,
      isPen: draftPointerType === 'pen',
      isHighlighter: inkMode === 'highlighter',
    });
  }, [activeTool, draftPointerType, draftPoints, inkMode, inkSize]);

  const inkInteractive = activeTool === 'pen' || activeTool === 'arrow';

  return (
    <div
      ref={stageRef}
      className="pv-canvas-stage"
      style={gridStyle}
      onPointerDown={handleStagePointerDown}
      onPointerMove={handleStagePointerMove}
      onPointerUp={finishStagePointer}
      onPointerCancel={finishStagePointer}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={(e) => void handleDrop(e)}
    >
      <div
        ref={worldRef}
        className="pv-canvas-world"
        style={{
          transform: `translate3d(${camera.x}px, ${camera.y}px, 0) scale(${camera.zoom})`,
        }}
      >
        {/* Layer 1: SVG DAG Cables */}
        <svg className="pv-svg-layer" aria-label="Conexiones entre nodos">
          {edges.map((edge) => {
            const sourceNode = nodesById.get(edge.source);
            const targetNode = nodesById.get(edge.target);
            if (!sourceNode || !targetNode) {
              return null;
            }
            const start: Point2D = {
              x: sourceNode.x + sourceNode.width,
              y: sourceNode.y + getNodeHeight(sourceNode) / 2,
            };
            const end: Point2D = {
              x: targetNode.x,
              y: targetNode.y + getNodeHeight(targetNode) / 2,
            };
            const { path, mid } = computeBezierPath(start, end);
            const label = edge.label ?? evaluation.results[edge.source]?.edgeLabel;
            const pillW = label ? Math.max(46, label.length * 6.5 + 16) : 0;

            return (
              <g
                key={edge.id}
                className="pv-edge-group"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  deleteEdge(edge.id);
                }}
              >
                <title>Clic para eliminar conexión</title>
                <path className="pv-edge-hit" d={path} />
                <path className="pv-edge-path" d={path} />
                {label && (
                  <g transform={`translate(${mid.x.toFixed(1)}, ${mid.y.toFixed(1)})`}>
                    <rect
                      className="pv-edge-pill-bg"
                      x={-pillW / 2}
                      y={-10}
                      width={pillW}
                      height={20}
                      rx={10}
                    />
                    <text
                      className="pv-edge-pill-text"
                      x={0}
                      y={3.5}
                      textAnchor="middle"
                    >
                      {label}
                    </text>
                  </g>
                )}
              </g>
            );
          })}

          {/* Live rubber-band wire while dragging from a port */}
          {connecting && (
            <path
              d={computeBezierPath(connecting.startWorld, connecting.currentWorld).path}
              fill="none"
              stroke="var(--accent)"
              strokeWidth={2}
              strokeDasharray="6 4"
            />
          )}
        </svg>

        {/* Layer 2: Interactive Nodes */}
        <div style={{ pointerEvents: inkInteractive || spacePressed ? 'none' : 'auto' }}>
          {nodes.map((node) => (
            <NodeRenderer
              key={node.id}
              node={node}
              selected={selectedNodeId === node.id}
              onStartConnect={handleStartConnect}
              onEndConnect={handleEndConnect}
            />
          ))}
        </div>

        {/* Layer 3: Smart Ink SVG */}
        <svg className="pv-svg-layer" aria-label="Tinta inteligente">
          {strokes.map((stroke) => {
            const isSelected = selectedStrokeId === stroke.id;
            const opacity = stroke.mode === 'highlighter' ? 0.28 : 0.92;

            if (stroke.autoShape) {
              return (
                <g key={stroke.id}>
                  {renderAutoShape(
                    stroke.autoShape,
                    stroke.color,
                    stroke.width,
                    opacity,
                    isSelected,
                    stroke.label,
                  )}
                </g>
              );
            }

            const d = getStrokeSvgPath(stroke.points, {
              size: stroke.width * 2,
              isPen: stroke.pointerType === 'pen',
              isHighlighter: stroke.mode === 'highlighter',
            });

            if (!d) {
              return null;
            }

            return (
              <g key={stroke.id}>
                {isSelected && (
                  <path
                    d={d}
                    fill="none"
                    stroke="var(--accent)"
                    strokeWidth={4}
                    strokeOpacity={0.45}
                  />
                )}
                <path d={d} fill={stroke.color} fillOpacity={opacity} />
              </g>
            );
          })}

          {/* Live in-progress stroke preview */}
          {draftPoints && draftPoints.length >= 2 && (
            activeTool === 'arrow' ? (
              renderAutoShape(
                {
                  kind: 'arrow',
                  start: { x: draftPoints[0].x, y: draftPoints[0].y },
                  end: {
                    x: draftPoints[draftPoints.length - 1].x,
                    y: draftPoints[draftPoints.length - 1].y,
                  },
                },
                inkColor,
                inkSize,
                0.85,
                false,
              )
            ) : (
              draftPreviewPath && (
                <path
                  d={draftPreviewPath}
                  fill={inkColor}
                  fillOpacity={inkMode === 'highlighter' ? 0.28 : 0.92}
                />
              )
            )
          )}
        </svg>
      </div>

      {isDraggingFile && (
        <div className="pv-drop-overlay">
          <div className="pv-drop-badge">Suelta CSV, TSV o JSON para crear un nodo de Datos</div>
        </div>
      )}

      {toastMessage && <div className="pv-toast">{toastMessage}</div>}
    </div>
  );
}
