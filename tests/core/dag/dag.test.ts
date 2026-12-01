import { beforeEach, describe, expect, it } from 'vitest';
import type { BoardEdge, BoardNode, InkStroke, MathNodeData } from '../../../src/domain/types';
import {
  evaluateBoard,
  getDownstreamNodeIds,
  getUpstreamNodeIds,
  topologicalSort,
  wouldCreateCycle,
} from '../../../src/core/dag';
import { DEMO_BOARDS } from '../../../src/core/persistence';
import { useBoardStore } from '../../../src/state/boardStore';

function makeNote(id: string, title = id): BoardNode {
  return {
    id,
    type: 'note',
    title,
    x: 0,
    y: 0,
    width: 240,
    content: '',
  };
}

function makeEdge(id: string, source: string, target: string): BoardEdge {
  return { id, source, target };
}

function makeStroke(id: string): InkStroke {
  return {
    id,
    mode: 'smooth',
    color: '#2563EB',
    width: 2,
    pointerType: 'pen',
    points: [
      { x: 10, y: 10, pressure: 0.5 },
      { x: 40, y: 40, pressure: 0.5 },
    ],
  };
}

describe('DAG Graph Algorithms (graph.ts)', () => {
  it('topologicalSort orders a linear chain deterministically', () => {
    const nodes = [makeNote('c'), makeNote('a'), makeNote('b')];
    const edges = [makeEdge('e1', 'a', 'b'), makeEdge('e2', 'b', 'c')];

    const res = topologicalSort(nodes, edges);
    expect(res.hasCycle).toBe(false);
    expect(res.cycleNodeIds).toEqual([]);
    expect(res.order).toEqual(['a', 'b', 'c']);
  });

  it('topologicalSort orders a diamond DAG deterministically respecting input order on ties', () => {
    const nodes = [makeNote('a'), makeNote('b'), makeNote('c'), makeNote('d')];
    const edges = [
      makeEdge('e1', 'a', 'b'),
      makeEdge('e2', 'a', 'c'),
      makeEdge('e3', 'b', 'd'),
      makeEdge('e4', 'c', 'd'),
    ];

    const res = topologicalSort(nodes, edges);
    expect(res.hasCycle).toBe(false);
    expect(res.cycleNodeIds).toEqual([]);
    expect(res.order).toEqual(['a', 'b', 'c', 'd']);
  });

  it('topologicalSort detects cycles and isolates cycle nodes while sorting acyclic prefix', () => {
    const nodes = [makeNote('root'), makeNote('a'), makeNote('b'), makeNote('c')];
    const edges = [
      makeEdge('e0', 'root', 'a'),
      makeEdge('e1', 'a', 'b'),
      makeEdge('e2', 'b', 'c'),
      makeEdge('e3', 'c', 'a'),
    ];

    const res = topologicalSort(nodes, edges);
    expect(res.hasCycle).toBe(true);
    expect(res.order).toEqual(['root']);
    expect(res.cycleNodeIds).toEqual(['a', 'b', 'c']);
  });

  it('wouldCreateCycle rejects self-loops, direct 2-cycles, and transitive 3-cycles, while allowing valid edges', () => {
    const nodes = [makeNote('a'), makeNote('b'), makeNote('c'), makeNote('d')];
    const edges = [makeEdge('e1', 'a', 'b'), makeEdge('e2', 'b', 'c')];

    // Self-loop
    expect(wouldCreateCycle(nodes, edges, 'a', 'a')).toBe(true);
    // Direct 2-cycle
    expect(wouldCreateCycle(nodes, edges, 'b', 'a')).toBe(true);
    // Transitive 3-cycle
    expect(wouldCreateCycle(nodes, edges, 'c', 'a')).toBe(true);
    // Valid edges
    expect(wouldCreateCycle(nodes, edges, 'a', 'c')).toBe(false);
    expect(wouldCreateCycle(nodes, edges, 'c', 'd')).toBe(false);
    expect(wouldCreateCycle(nodes, edges, 'd', 'a')).toBe(false);
  });

  it('getUpstreamNodeIds and getDownstreamNodeIds return deduplicated direct neighbors', () => {
    const edges = [
      makeEdge('e1', 'a', 'c'),
      makeEdge('e2', 'b', 'c'),
      makeEdge('e3', 'a', 'c'), // duplicate
      makeEdge('e4', 'c', 'd'),
      makeEdge('e5', 'c', 'e'),
    ];

    expect(getUpstreamNodeIds(edges, 'c')).toEqual(['a', 'b']);
    expect(getDownstreamNodeIds(edges, 'c')).toEqual(['d', 'e']);
    expect(getUpstreamNodeIds(edges, 'a')).toEqual([]);
  });
});

describe('DAG Reactive Evaluator (engine.ts)', () => {
  it('evaluates DEMO_BOARDS[0] (demo-regression) with all nodes ok and accurate OLS r2', () => {
    const doc = DEMO_BOARDS[0].create();
    const evalRes = evaluateBoard(doc.nodes, doc.edges);

    expect(evalRes.cycleNodeIds).toEqual([]);
    expect(evalRes.totalEvalMs).toBeGreaterThanOrEqual(0);

    for (const node of doc.nodes) {
      const nodeRes = evalRes.results[node.id];
      expect(nodeRes, `Result missing for ${node.id}`).toBeDefined();
      expect(nodeRes.status, `Node ${node.id} error: ${nodeRes.error ?? ''}`).toBe('ok');
    }

    const dsRes = evalRes.results['ds-ventas'];
    expect(dsRes.fullTable?.rowCount).toBe(60);
    expect(dsRes.table?.rowCount).toBe(40);

    const mathRes = evalRes.results['math-ols'];
    const reg = mathRes.values['reg'];
    expect(reg?.kind).toBe('regression');
    if (reg?.kind === 'regression') {
      expect(Number.isFinite(reg.r2)).toBe(true);
      expect(reg.r2).toBeGreaterThan(0.5);
      expect(reg.r2).toBeLessThanOrEqual(1);
      expect(reg.slope).toBeGreaterThan(15);
    }

    const varNames = evalRes.liveVariables.map((v) => v.name);
    expect(varNames).toContain('reg');
    expect(varNames).toContain('mu');
    expect(varNames).toContain('s');
  });

  it('evaluates DEMO_BOARDS[1] (demo-math-gradient) with all nodes ok and accurate integral area', () => {
    const doc = DEMO_BOARDS[1].create();
    const evalRes = evaluateBoard(doc.nodes, doc.edges);

    expect(evalRes.cycleNodeIds).toEqual([]);
    for (const node of doc.nodes) {
      const nodeRes = evalRes.results[node.id];
      expect(nodeRes, `Result missing for ${node.id}`).toBeDefined();
      expect(nodeRes.status, `Node ${node.id} error: ${nodeRes.error ?? ''}`).toBe('ok');
    }

    // Integral of 0.4*x^2 - 1.6*x + 2 from 0 to 4 is 56/15 ≈ 3.733333...
    const areaVal = evalRes.results['math-func'].values['area'];
    expect(areaVal?.kind).toBe('integral');
    if (areaVal?.kind === 'integral') {
      expect(Number.isFinite(areaVal.area)).toBe(true);
      expect(areaVal.area).toBeCloseTo(56 / 15, 4);
    }

    const distVal = evalRes.results['math-dist'].values['dist'];
    expect(distVal?.kind).toBe('distribution');
    if (distVal?.kind === 'distribution') {
      expect(distVal.mean).toBeCloseTo(48.2, 6);
      expect(distVal.std).toBeCloseTo(6.4, 6);
      expect(distVal.tailProbability).toBeGreaterThan(0.1);
      expect(distVal.tailProbability).toBeLessThan(0.2);
    }

    const varNames = evalRes.liveVariables.map((v) => v.name);
    expect(varNames).toEqual(expect.arrayContaining(['a', 'b', 'x0', 'f', 'df', 'area', 'dist']));
  });

  it('marks nodes in a cycle with status error and Spanish cycle message without throwing', () => {
    const nodes: BoardNode[] = [
      {
        id: 'm1',
        type: 'math',
        title: 'M1',
        x: 0,
        y: 0,
        width: 300,
        expressions: 'x = 1',
        sliders: [],
      },
      {
        id: 'm2',
        type: 'math',
        title: 'M2',
        x: 350,
        y: 0,
        width: 300,
        expressions: 'y = x + 1',
        sliders: [],
      },
    ];
    const edges: BoardEdge[] = [makeEdge('e1', 'm1', 'm2'), makeEdge('e2', 'm2', 'm1')];

    const evalRes = evaluateBoard(nodes, edges);
    expect(evalRes.cycleNodeIds).toEqual(['m1', 'm2']);
    expect(evalRes.results['m1'].status).toBe('error');
    expect(evalRes.results['m1'].error).toBe('Ciclo detectado en el grafo');
    expect(evalRes.results['m2'].status).toBe('error');
    expect(evalRes.results['m2'].error).toBe('Ciclo detectado en el grafo');
  });

  it('evaluates dataset -> transform -> math pipeline and handles missing transform input cleanly', () => {
    const ds: BoardNode = {
      id: 'ds1',
      type: 'dataset',
      title: 'datos.csv',
      x: 0,
      y: 0,
      width: 300,
      rawText: 'x,y\n1,10\n2,20\n3,30\n4,40',
      format: 'csv',
      sampling: { mode: 'all' },
    };
    const tr: BoardNode = {
      id: 'tr1',
      type: 'transform',
      title: 'Filtro',
      x: 320,
      y: 0,
      width: 300,
      op: { kind: 'filter', expression: 'x >= 3' },
    };
    const mathNode: BoardNode = {
      id: 'm1',
      type: 'math',
      title: 'Resumen',
      x: 640,
      y: 0,
      width: 300,
      expressions: 'prom = mean(y)',
      sliders: [],
    };

    // Connected pipeline
    const okEval = evaluateBoard(
      [ds, tr, mathNode],
      [makeEdge('e1', 'ds1', 'tr1'), makeEdge('e2', 'tr1', 'm1')],
    );
    expect(okEval.results['tr1'].status).toBe('ok');
    expect(okEval.results['tr1'].table?.rowCount).toBe(2);
    const prom = okEval.results['m1'].values['prom'];
    expect(prom?.kind).toBe('scalar');
    if (prom?.kind === 'scalar') {
      expect(prom.value).toBeCloseTo(35, 6);
    }

    // Disconnected transform should report error, not throw
    const errEval = evaluateBoard([tr], []);
    expect(errEval.results['tr1'].status).toBe('error');
    expect(errEval.results['tr1'].error).toBeTruthy();
  });
});

describe('Board Zustand Store (boardStore.ts)', () => {
  beforeEach(() => {
    const initial = DEMO_BOARDS[0].create();
    useBoardStore.setState({
      doc: initial,
      evaluation: evaluateBoard(initial.nodes, initial.edges),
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
    });
  });

  it('adds nodes, connects edges, and rejects cycles and duplicates', () => {
    const store = useBoardStore.getState();
    store.loadDemo('blank');

    const n1 = useBoardStore.getState().addNode('math', 100, 100);
    const n2 = useBoardStore.getState().addNode('math', 500, 100);

    const res1 = useBoardStore.getState().connectNodes(n1.id, n2.id);
    expect(res1.ok).toBe(true);
    expect(useBoardStore.getState().doc.edges).toHaveLength(1);

    // Duplicate edge rejected
    const dup = useBoardStore.getState().connectNodes(n1.id, n2.id);
    expect(dup.ok).toBe(false);

    // Cycle rejected
    const cyc = useBoardStore.getState().connectNodes(n2.id, n1.id);
    expect(cyc.ok).toBe(false);
    expect(cyc.error).toContain('ciclo');

    // Self-loop rejected
    const selfLoop = useBoardStore.getState().connectNodes(n1.id, n1.id);
    expect(selfLoop.ok).toBe(false);
  });

  it('supports unified undo and redo across node CRUD, moves, and ink strokes', () => {
    useBoardStore.getState().loadDemo('blank');
    // Clear history from loadDemo for a clean baseline
    useBoardStore.setState({ past: [], future: [] });

    expect(useBoardStore.getState().canUndo()).toBe(false);
    expect(useBoardStore.getState().canRedo()).toBe(false);

    // 1. Add node
    const node = useBoardStore.getState().addNode('note', 50, 60);
    expect(useBoardStore.getState().doc.nodes).toHaveLength(1);
    expect(useBoardStore.getState().canUndo()).toBe(true);

    // 2. Move node (drag updates + final commit)
    useBoardStore.getState().moveNode(node.id, 100, 120, false);
    useBoardStore.getState().moveNode(node.id, 200, 240, true);
    expect(useBoardStore.getState().doc.nodes[0].x).toBe(200);
    expect(useBoardStore.getState().doc.nodes[0].y).toBe(240);

    // 3. Add ink stroke
    const stroke = makeStroke('s-test-1');
    useBoardStore.getState().addStroke(stroke);
    expect(useBoardStore.getState().doc.strokes).toHaveLength(1);

    // Undo stroke
    useBoardStore.getState().undo();
    expect(useBoardStore.getState().doc.strokes).toHaveLength(0);
    expect(useBoardStore.getState().canRedo()).toBe(true);

    // Undo move (returns to original pre-drag position 50, 60)
    useBoardStore.getState().undo();
    expect(useBoardStore.getState().doc.nodes[0].x).toBe(50);
    expect(useBoardStore.getState().doc.nodes[0].y).toBe(60);

    // Undo addNode
    useBoardStore.getState().undo();
    expect(useBoardStore.getState().doc.nodes).toHaveLength(0);

    // Redo all three steps
    useBoardStore.getState().redo();
    expect(useBoardStore.getState().doc.nodes).toHaveLength(1);
    useBoardStore.getState().redo();
    expect(useBoardStore.getState().doc.nodes[0].x).toBe(200);
    useBoardStore.getState().redo();
    expect(useBoardStore.getState().doc.strokes).toHaveLength(1);
  });

  it('supports zero-file pure math workflow (Math -> Math chaining with reactive updates)', () => {
    useBoardStore.getState().loadDemo('blank');

    const m1 = useBoardStore.getState().addNode('math', 80, 100);
    const m2 = useBoardStore.getState().addNode('math', 480, 100);

    useBoardStore.getState().updateNode(m1.id, (n) => {
      const mathN = n as MathNodeData;
      return {
        ...mathN,
        title: 'Modelo',
        expressions: 'k = 3\ng(x) = k * x + 1',
      };
    });

    useBoardStore.getState().updateNode(m2.id, (n) => {
      const mathN = n as MathNodeData;
      return {
        ...mathN,
        title: 'Evaluación',
        expressions: 'res = g(4)\ndoble = res * 2',
      };
    });

    const conn = useBoardStore.getState().connectNodes(m1.id, m2.id);
    expect(conn.ok).toBe(true);

    // Check initial chained evaluation: g(4) = 3*4 + 1 = 13, doble = 26
    const eval1 = useBoardStore.getState().evaluation;
    expect(eval1.results[m1.id].status).toBe('ok');
    expect(eval1.results[m2.id].status).toBe('ok');
    const res1 = eval1.results[m2.id].values['res'];
    const doble1 = eval1.results[m2.id].values['doble'];
    expect(res1?.kind === 'scalar' ? res1.value : NaN).toBeCloseTo(13, 6);
    expect(doble1?.kind === 'scalar' ? doble1.value : NaN).toBeCloseTo(26, 6);

    // Mutate upstream node: k = 10 -> g(4) = 41, doble = 82
    useBoardStore.getState().updateNode(m1.id, (n) => {
      const mathN = n as MathNodeData;
      return {
        ...mathN,
        expressions: 'k = 10\ng(x) = k * x + 1',
      };
    });

    const eval2 = useBoardStore.getState().evaluation;
    const res2 = eval2.results[m2.id].values['res'];
    const doble2 = eval2.results[m2.id].values['doble'];
    expect(res2?.kind === 'scalar' ? res2.value : NaN).toBeCloseTo(41, 6);
    expect(doble2?.kind === 'scalar' ? doble2.value : NaN).toBeCloseTo(82, 6);
  });

  it('loads demos and round-trips exportDocument / importDocument', () => {
    useBoardStore.getState().loadDemo('demo-math-gradient');
    expect(useBoardStore.getState().doc.title).toContain('Gradiente');
    expect(useBoardStore.getState().evaluation.results['math-func'].status).toBe('ok');

    const json = useBoardStore.getState().exportDocument();
    useBoardStore.getState().loadDemo('blank');
    expect(useBoardStore.getState().doc.nodes).toHaveLength(0);

    const imported = useBoardStore.getState().importDocument(json);
    expect(imported.ok).toBe(true);
    expect(useBoardStore.getState().doc.nodes.length).toBeGreaterThan(0);

    const bad = useBoardStore.getState().importDocument('{ invalid json');
    expect(bad.ok).toBe(false);
    expect(bad.error).toBeTruthy();
  });
});
