import { describe, expect, it } from 'vitest';
import type { BoardDocument, InkPoint, InkStroke } from '../../../src/domain/types';
import { getStrokeSvgPath, hitTestStroke, recognizeAutoShape } from '../../../src/core/ink';
import {
  DEMO_BOARDS,
  deserializeBoard,
  loadBoardFromIndexedDB,
  saveBoardToIndexedDB,
  serializeBoard,
} from '../../../src/core/persistence';

function makeLinePoints(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  steps = 20,
  pressure = 0.5,
): InkPoint[] {
  const pts: InkPoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pts.push({
      x: x1 + (x2 - x1) * t,
      y: y1 + (y2 - y1) * t,
      pressure,
    });
  }
  return pts;
}

function makeEllipsePoints(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  steps = 48,
): InkPoint[] {
  const pts: InkPoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const angle = (i / steps) * Math.PI * 2;
    pts.push({
      x: cx + Math.cos(angle) * rx,
      y: cy + Math.sin(angle) * ry,
      pressure: 0.5,
    });
  }
  return pts;
}

function makeRectPoints(
  x: number,
  y: number,
  width: number,
  height: number,
  stepsPerSide = 12,
): InkPoint[] {
  const pts: InkPoint[] = [];
  const corners = [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
    { x, y },
  ];
  for (let side = 0; side < 4; side++) {
    const a = corners[side];
    const b = corners[side + 1];
    for (let i = 0; i < stepsPerSide; i++) {
      const t = i / stepsPerSide;
      pts.push({
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        pressure: 0.5,
      });
    }
  }
  pts.push({ x, y, pressure: 0.5 });
  return pts;
}

describe('Ink smoothing (perfect-freehand)', () => {
  it('returns empty string for empty points', () => {
    expect(getStrokeSvgPath([], { size: 4, isPen: false, isHighlighter: false })).toBe('');
  });

  it('generates a closed quadratic SVG path (M ... Q ... Z) for mouse input', () => {
    const points = makeLinePoints(0, 0, 120, 40, 16, 0.5);
    const path = getStrokeSvgPath(points, { size: 4, isPen: false, isHighlighter: false });
    expect(path.startsWith('M ')).toBe(true);
    expect(path).toContain(' Q ');
    expect(path.endsWith(' Z')).toBe(true);
  });

  it('produces different geometry for pen with real pressure vs mouse with simulated pressure', () => {
    const points: InkPoint[] = Array.from({ length: 16 }, (_, i) => ({
      x: i * 10,
      y: Math.sin(i * 0.3) * 15,
      pressure: i < 8 ? 0.15 : 0.95,
    }));
    const mousePath = getStrokeSvgPath(points, { size: 4, isPen: false, isHighlighter: false });
    const penPath = getStrokeSvgPath(points, { size: 4, isPen: true, isHighlighter: false });
    expect(penPath.startsWith('M ')).toBe(true);
    expect(penPath.endsWith(' Z')).toBe(true);
    expect(penPath).not.toBe(mousePath);
  });

  it('generates a valid closed SVG path for highlighter mode', () => {
    const points = makeLinePoints(10, 20, 180, 20, 12, 0.5);
    const path = getStrokeSvgPath(points, { size: 7, isPen: false, isHighlighter: true });
    expect(path.startsWith('M ')).toBe(true);
    expect(path).toContain(' Q ');
    expect(path.endsWith(' Z')).toBe(true);
  });
});

describe('Ink hit-testing', () => {
  it('hits a freehand stroke near its path and misses far away', () => {
    const stroke: InkStroke = {
      id: 's1',
      mode: 'smooth',
      color: '#27272A',
      width: 4,
      points: makeLinePoints(0, 0, 100, 0, 10),
      pointerType: 'mouse',
    };
    expect(hitTestStroke(stroke, { x: 50, y: 3 })).toBe(true);
    expect(hitTestStroke(stroke, { x: 50, y: 40 })).toBe(false);
  });

  it('hits AutoShape line and arrow along their segment', () => {
    const stroke: InkStroke = {
      id: 's2',
      mode: 'autoshape',
      color: '#2563EB',
      width: 2,
      points: makeLinePoints(0, 0, 100, 100, 5),
      pointerType: 'mouse',
      autoShape: { kind: 'arrow', start: { x: 0, y: 0 }, end: { x: 100, y: 100 } },
    };
    expect(hitTestStroke(stroke, { x: 50, y: 52 })).toBe(true);
    expect(hitTestStroke(stroke, { x: 10, y: 90 })).toBe(false);
  });

  it('hits AutoShape ellipse on its border and misses at its center or far outside', () => {
    const stroke: InkStroke = {
      id: 's3',
      mode: 'autoshape',
      color: '#DC2626',
      width: 2,
      points: makeEllipsePoints(100, 100, 60, 40),
      pointerType: 'pen',
      autoShape: { kind: 'ellipse', cx: 100, cy: 100, rx: 60, ry: 40 },
    };
    expect(hitTestStroke(stroke, { x: 160, y: 100 })).toBe(true);
    expect(hitTestStroke(stroke, { x: 100, y: 140 })).toBe(true);
    expect(hitTestStroke(stroke, { x: 100, y: 100 })).toBe(false);
    expect(hitTestStroke(stroke, { x: 220, y: 220 })).toBe(false);
  });

  it('hits AutoShape rect on its perimeter and misses at its interior center', () => {
    const stroke: InkStroke = {
      id: 's4',
      mode: 'autoshape',
      color: '#27272A',
      width: 2,
      points: makeRectPoints(10, 20, 120, 80),
      pointerType: 'mouse',
      autoShape: { kind: 'rect', x: 10, y: 20, width: 120, height: 80 },
    };
    expect(hitTestStroke(stroke, { x: 70, y: 21 })).toBe(true);
    expect(hitTestStroke(stroke, { x: 130, y: 60 })).toBe(true);
    expect(hitTestStroke(stroke, { x: 70, y: 60 })).toBe(false);
  });
});

describe('AutoShape recognition', () => {
  it('always returns an arrow when forceArrow is true', () => {
    const pts = makeLinePoints(10, 20, 140, 80, 10);
    const shape = recognizeAutoShape(pts, true);
    expect(shape).toEqual({
      kind: 'arrow',
      start: { x: 10, y: 20 },
      end: { x: 140, y: 80 },
    });
  });

  it('recognizes a straight line', () => {
    const pts = makeLinePoints(0, 0, 150, 60, 20).map((p, i) => ({
      ...p,
      y: p.y + (i % 2 === 0 ? 1.5 : -1.5),
    }));
    const shape = recognizeAutoShape(pts);
    expect(shape?.kind).toBe('line');
    if (shape?.kind === 'line') {
      expect(shape.start.x).toBeCloseTo(0, 1);
      expect(shape.end.x).toBeCloseTo(150, 1);
    }
  });

  it('recognizes a circle/ellipse', () => {
    const pts = makeEllipsePoints(200, 150, 70, 50, 48);
    const shape = recognizeAutoShape(pts);
    expect(shape?.kind).toBe('ellipse');
    if (shape?.kind === 'ellipse') {
      expect(shape.cx).toBeCloseTo(200, 0);
      expect(shape.cy).toBeCloseTo(150, 0);
      expect(shape.rx).toBeCloseTo(70, 0);
      expect(shape.ry).toBeCloseTo(50, 0);
    }
  });

  it('recognizes a rectangle', () => {
    const pts = makeRectPoints(40, 60, 160, 100, 14);
    const shape = recognizeAutoShape(pts);
    expect(shape?.kind).toBe('rect');
    if (shape?.kind === 'rect') {
      expect(shape.x).toBeCloseTo(40, 0);
      expect(shape.y).toBeCloseTo(60, 0);
      expect(shape.width).toBeCloseTo(160, 0);
      expect(shape.height).toBeCloseTo(100, 0);
    }
  });

  it('recognizes a single-stroke arrow with a small hook at the tip', () => {
    const shaft = makeLinePoints(20, 100, 180, 100, 18);
    const hook = makeLinePoints(180, 100, 155, 80, 5).slice(1);
    const shape = recognizeAutoShape([...shaft, ...hook]);
    expect(shape?.kind).toBe('arrow');
    if (shape?.kind === 'arrow') {
      expect(shape.start).toEqual({ x: 20, y: 100 });
      expect(shape.end.x).toBeCloseTo(180, 0);
      expect(shape.end.y).toBeCloseTo(100, 0);
    }
  });

  it('returns null for a freehand wavy scribble (e.g. letter S)', () => {
    const pts: InkPoint[] = Array.from({ length: 40 }, (_, i) => {
      const t = i / 39;
      return {
        x: 100 + Math.sin(t * Math.PI * 2) * 45,
        y: 20 + t * 140,
        pressure: 0.5,
      };
    });
    expect(recognizeAutoShape(pts)).toBeNull();
  });
});

describe('Persistence (serialization & IndexedDB fallback)', () => {
  it('round-trips a valid BoardDocument via serializeBoard / deserializeBoard', () => {
    const doc = DEMO_BOARDS[0].create();
    const json = serializeBoard(doc);
    const parsed = deserializeBoard(json);
    expect(parsed).toEqual({ schema: 'locus/1', ...doc });
  });

  it('rejects invalid JSON or unsupported version with a clear error', () => {
    expect(() => deserializeBoard('{not-valid-json')).toThrow();
    expect(() =>
      deserializeBoard(JSON.stringify({ version: 2, title: 'x', theme: 'white', nodes: [], edges: [], strokes: [] })),
    ).toThrow(/versi[oó]n/i);
    expect(() =>
      deserializeBoard(JSON.stringify({ version: 1, title: 'x', theme: 'invalid', nodes: [], edges: [], strokes: [] })),
    ).toThrow();
  });

  it('gracefully handles missing indexedDB in Node test environment', async () => {
    const doc: BoardDocument = DEMO_BOARDS[2].create();
    await expect(saveBoardToIndexedDB(doc)).resolves.toBeUndefined();
    await expect(loadBoardFromIndexedDB()).resolves.toBeNull();
  });
});

describe('Demo boards', () => {
  it('exports 3 entry points: demo-regression, demo-math-gradient, and blank', () => {
    expect(DEMO_BOARDS.map((d) => d.id)).toEqual([
      'demo-regression',
      'demo-math-gradient',
      'blank',
    ]);
  });

  it('demo-regression has ~60 CSV rows with 1 null, random sampling (40, seed 42), OLS math, scatter plot with CI, note, and AutoShape annotations', () => {
    const entry = DEMO_BOARDS.find((d) => d.id === 'demo-regression');
    expect(entry).toBeDefined();
    const doc = entry!.create();
    expect(doc.version).toBe(1);

    const ds = doc.nodes.find((n) => n.type === 'dataset');
    expect(ds).toBeDefined();
    if (ds?.type === 'dataset') {
      const lines = ds.rawText.trim().split('\n');
      expect(lines.length).toBeGreaterThanOrEqual(55); // header + ~60 rows
      expect(ds.sampling).toEqual({ mode: 'random', count: 40, seed: 42 });
      // At least 1 row has an empty monto cell (null)
      const nullRows = lines.slice(1).filter((line) => line.split(',')[2]?.trim() === '');
      expect(nullRows.length).toBe(1);
    }

    const math = doc.nodes.find((n) => n.type === 'math');
    expect(math).toBeDefined();
    if (math?.type === 'math') {
      expect(math.expressions).toContain('reg = ols(unidades, monto)');
      expect(math.expressions).toContain('mu = mean(monto)');
      expect(math.expressions).toContain('s = std(monto)');
    }

    const plot = doc.nodes.find((n) => n.type === 'plot');
    expect(plot).toBeDefined();
    if (plot?.type === 'plot') {
      expect(plot.plotType).toBe('scatter');
      expect(plot.showConfidenceBand).toBe(true);
    }

    expect(doc.nodes.some((n) => n.type === 'note')).toBe(true);
    expect(doc.strokes.some((s) => s.autoShape?.kind === 'ellipse')).toBe(true);
    expect(doc.strokes.some((s) => s.autoShape?.kind === 'arrow')).toBe(true);
    expect(() => deserializeBoard(serializeBoard(doc))).not.toThrow();
  });

  it('demo-math-gradient has zero datasets, sliders, curve plot with tangent, and normal distribution block', () => {
    const entry = DEMO_BOARDS.find((d) => d.id === 'demo-math-gradient');
    expect(entry).toBeDefined();
    const doc = entry!.create();
    expect(doc.nodes.some((n) => n.type === 'dataset')).toBe(false);

    const curvePlot = doc.nodes.find((n) => n.type === 'plot' && n.plotType === 'curve');
    expect(curvePlot).toBeDefined();
    if (curvePlot?.type === 'plot') {
      expect(curvePlot.domain).toEqual([-2, 6]);
      expect(curvePlot.tangentAtVar).toBe('x0');
      expect(curvePlot.showDerivative).toBe(true);
    }

    const distPlot = doc.nodes.find((n) => n.type === 'plot' && n.plotType === 'distribution');
    expect(distPlot).toBeDefined();

    const mathNodes = doc.nodes.filter((n) => n.type === 'math');
    expect(mathNodes.length).toBe(2);
    const funcNode = mathNodes.find((m) => m.expressions.includes('integral(f, 0, 4)'));
    expect(funcNode).toBeDefined();
    if (funcNode?.type === 'math') {
      expect(funcNode.sliders.map((s) => s.varName)).toEqual(['a', 'b', 'x0']);
    }
    const distNode = mathNodes.find((m) => m.expressions.includes('normal(48.2, 6.4, 55)'));
    expect(distNode).toBeDefined();
    expect(() => deserializeBoard(serializeBoard(doc))).not.toThrow();
  });

  it('blank board is completely empty and valid', () => {
    const entry = DEMO_BOARDS.find((d) => d.id === 'blank');
    expect(entry).toBeDefined();
    const doc = entry!.create();
    expect(doc.nodes).toEqual([]);
    expect(doc.edges).toEqual([]);
    expect(doc.strokes).toEqual([]);
    expect(() => deserializeBoard(serializeBoard(doc))).not.toThrow();
  });
});
