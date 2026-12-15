import { describe, expect, it } from 'vitest';
import type {
  BoardDocument,
  BoardEdge,
  BoardNode,
  DatasetNodeData,
  InkStroke,
  MathNodeData,
} from '../../src/domain/types';
import { evaluateBoard } from '../../src/core/dag';
import { computeColumnStats, getColumn, parseTabularText } from '../../src/core/data';
import {
  evaluateMathLines,
  numericalDerivative,
  olsRegression,
  simpsonIntegral,
  stdPop,
  stdSample,
  type EvalContext,
} from '../../src/core/math';
import { deserializeBoard, serializeBoard } from '../../src/core/persistence';
import { useBoardStore } from '../../src/state/boardStore';

const EMPTY_CTX: EvalContext = { tables: [], upstreamSymbols: [] };

describe('QA Audit — Analytical Math Accuracy', () => {
  it('integrates sin(x) on [0, pi] to 2 and x^2 on [0, 4] to 64/3 within 1e-6', () => {
    const sinAreaDirect = simpsonIntegral(Math.sin, 0, Math.PI);
    expect(Math.abs(sinAreaDirect - 2)).toBeLessThan(1e-6);

    const quadAreaDirect = simpsonIntegral((x) => x * x, 0, 4);
    expect(Math.abs(quadAreaDirect - 64 / 3)).toBeLessThan(1e-6);

    // Also verify end-to-end through the math DSL evaluator
    const bundle = evaluateMathLines(
      [
        'f(x) = sin(x)',
        'i_sin = integral(f, 0, pi)',
        'g(x) = x^2',
        'i_quad = integral(g, 0, 4)',
      ],
      EMPTY_CTX,
    );

    expect(bundle.hasError).toBe(false);
    expect(bundle.values.i_sin?.kind).toBe('integral');
    expect(bundle.values.i_quad?.kind).toBe('integral');

    if (bundle.values.i_sin?.kind === 'integral') {
      expect(Math.abs(bundle.values.i_sin.area - 2)).toBeLessThan(1e-6);
    }
    if (bundle.values.i_quad?.kind === 'integral') {
      expect(Math.abs(bundle.values.i_quad.area - 64 / 3)).toBeLessThan(1e-6);
    }
  });

  it('computes central-difference derivative of x^3 at x = 2 equal to 12 within 1e-5', () => {
    const dDirect = numericalDerivative((x) => x * x * x, 2);
    expect(Math.abs(dDirect - 12)).toBeLessThan(1e-5);

    // Verify both prime notation f'(2) and deriv(f, 2) in the DSL
    const bundle = evaluateMathLines(
      ["f(x) = x^3", "d_prime = f'(2)", 'd_fn = deriv(f, 2)'],
      EMPTY_CTX,
    );

    expect(bundle.hasError).toBe(false);
    expect(bundle.values.d_prime?.kind).toBe('scalar');
    expect(bundle.values.d_fn?.kind).toBe('scalar');

    if (bundle.values.d_prime?.kind === 'scalar') {
      expect(Math.abs(bundle.values.d_prime.value - 12)).toBeLessThan(1e-5);
    }
    if (bundle.values.d_fn?.kind === 'scalar') {
      expect(Math.abs(bundle.values.d_fn.value - 12)).toBeLessThan(1e-5);
    }
  });

  it('distinguishes sample std (n-1) = sqrt(32/7) vs population std (n) = 2.0 on [2,4,4,4,5,5,7,9]', () => {
    const data = [2, 4, 4, 4, 5, 5, 7, 9];
    const expectedSample = Math.sqrt(32 / 7);
    const expectedPop = 2.0;

    expect(stdSample(data)).toBeCloseTo(expectedSample, 12);
    expect(stdPop(data)).toBeCloseTo(expectedPop, 12);

    // Verify via ColumnTable + computeColumnStats (Welford algorithm)
    const table = parseTabularText(`v\n${data.join('\n')}`, 'csv', 'classic');
    const col = getColumn(table, 'v');
    expect(col).toBeDefined();
    if (col) {
      const stats = computeColumnStats(col);
      expect(stats.count).toBe(8);
      expect(stats.mean).toBeCloseTo(5.0, 12);
      expect(stats.stdSample).toBeCloseTo(expectedSample, 12);
      expect(stats.stdPop).toBeCloseTo(expectedPop, 12);
    }

    // Verify via math DSL (std = sample, stdPop = population)
    const bundle = evaluateMathLines(['s_sample = std(v)', 's_pop = stdPop(v)'], {
      tables: [{ alias: 'classic', table }],
      upstreamSymbols: [],
    });

    expect(bundle.hasError).toBe(false);
    if (bundle.values.s_sample?.kind === 'scalar') {
      expect(bundle.values.s_sample.value).toBeCloseTo(expectedSample, 12);
    }
    if (bundle.values.s_pop?.kind === 'scalar') {
      expect(bundle.values.s_pop.value).toBeCloseTo(expectedPop, 12);
    }
  });

  it('fits exact OLS regression on y = 2x + 3 with slope ≈ 2, intercept ≈ 3, r2 ≈ 1', () => {
    const xs = [0, 1, 2, 3, 4, 5];
    const ys = xs.map((x) => 2 * x + 3);

    const reg = olsRegression(xs, ys, 'x', 'y', 'modelo');
    expect(reg.slope).toBeCloseTo(2, 12);
    expect(reg.intercept).toBeCloseTo(3, 12);
    expect(reg.r2).toBeCloseTo(1, 12);
    expect(reg.sErr).toBeCloseTo(0, 12);
    expect(reg.predict(10)).toBeCloseTo(23, 12);
    expect(reg.ci95HalfWidth(2.5)).toBeCloseTo(0, 12);

    // Verify via math DSL
    const csv = ['x,y', ...xs.map((x, i) => `${x},${ys[i]}`)].join('\n');
    const table = parseTabularText(csv, 'csv', 'exact_line');
    const bundle = evaluateMathLines(['reg = ols(x, y)'], {
      tables: [{ alias: 'exact_line', table }],
      upstreamSymbols: [],
    });

    expect(bundle.hasError).toBe(false);
    expect(bundle.values.reg?.kind).toBe('regression');
    if (bundle.values.reg?.kind === 'regression') {
      expect(bundle.values.reg.slope).toBeCloseTo(2, 12);
      expect(bundle.values.reg.intercept).toBeCloseTo(3, 12);
      expect(bundle.values.reg.r2).toBeCloseTo(1, 12);
    }
  });

  it('returns NaN (never Infinity or crash) for stdSample on single-row numeric column [42]', () => {
    expect(Number.isNaN(stdSample([42]))).toBe(true);
    expect(stdPop([42])).toBe(0);

    const table = parseTabularText('valor\n42', 'csv', 'singleton');
    const col = getColumn(table, 'valor');
    expect(col).toBeDefined();
    expect(col?.type).toBe('number');

    if (col) {
      const stats = computeColumnStats(col);
      expect(stats.count).toBe(1);
      expect(stats.mean).toBe(42);
      expect(stats.median).toBe(42);
      expect(stats.stdPop).toBe(0);
      expect(Number.isNaN(stats.stdSample)).toBe(true);
      expect(Number.isFinite(stats.stdSample)).toBe(false);
    }

    const bundle = evaluateMathLines(['s = std(valor)', 'sp = stdPop(valor)'], {
      tables: [{ alias: 'singleton', table }],
      upstreamSymbols: [],
    });

    expect(bundle.hasError).toBe(false);
    if (bundle.values.s?.kind === 'scalar') {
      expect(Number.isNaN(bundle.values.s.value)).toBe(true);
    }
    if (bundle.values.sp?.kind === 'scalar') {
      expect(bundle.values.sp.value).toBe(0);
    }
  });
});

describe('QA Audit — Boundary & Failure Modes', () => {
  it('throws clean errors on empty/whitespace CSV and invalid JSON without crashing', () => {
    expect(() => parseTabularText('', 'csv', 'empty')).toThrow(/vac[ií]os/i);
    expect(() => parseTabularText('   \n\t\r\n  ', 'csv', 'ws')).toThrow(/vac[ií]os/i);
    expect(() => parseTabularText('{not valid json', 'json', 'bad_json')).toThrow(/JSON inv[aá]lido/i);
    expect(() => parseTabularText('{"a": 1}', 'json', 'obj_json')).toThrow(/arreglo/i);
    expect(() => parseTabularText('[]', 'json', 'empty_arr')).toThrow(/vac[ií]o/i);

    // Also verify DAG engine catches dataset parse failures gracefully without throwing
    const badNodes: BoardNode[] = [
      {
        id: 'ds-empty',
        type: 'dataset',
        title: 'vacio.csv',
        x: 0,
        y: 0,
        width: 300,
        rawText: '   \n  ',
        format: 'csv',
        sampling: { mode: 'all' },
      },
      {
        id: 'ds-bad-json',
        type: 'dataset',
        title: 'roto.json',
        x: 400,
        y: 0,
        width: 300,
        rawText: '[{bad',
        format: 'json',
        sampling: { mode: 'all' },
      },
    ];

    const evalRes = evaluateBoard(badNodes, []);
    expect(evalRes.results['ds-empty']?.status).toBe('error');
    expect(evalRes.results['ds-empty']?.error).toBeTruthy();
    expect(evalRes.results['ds-bad-json']?.status).toBe('error');
    expect(evalRes.results['ds-bad-json']?.error).toBeTruthy();
  });

  it('handles multi-input column collision: qualified names succeed, ambiguous bare name errors clearly', () => {
    const ventasNode: DatasetNodeData = {
      id: 'ds-ventas',
      type: 'dataset',
      title: 'ventas.csv',
      x: 0,
      y: 0,
      width: 300,
      rawText: 'monto\n100\n200\n300',
      format: 'csv',
      sampling: { mode: 'all' },
    };
    const muestraNode: DatasetNodeData = {
      id: 'ds-muestra',
      type: 'dataset',
      title: 'muestra.csv',
      x: 0,
      y: 300,
      width: 300,
      rawText: 'monto\n10\n20\n30',
      format: 'csv',
      sampling: { mode: 'all' },
    };
    const qualifiedMath: MathNodeData = {
      id: 'math-qualified',
      type: 'math',
      title: 'Cualificado',
      x: 400,
      y: 0,
      width: 320,
      expressions: [
        'm_v = mean(ventas.monto)',
        'm_m = mean(muestra.monto)',
        'diff = m_v - m_m',
      ].join('\n'),
      sliders: [],
    };
    const ambiguousMath: MathNodeData = {
      id: 'math-ambiguous',
      type: 'math',
      title: 'Ambiguo',
      x: 400,
      y: 300,
      width: 320,
      expressions: 'm_bad = mean(monto)',
      sliders: [],
    };

    const edges: BoardEdge[] = [
      { id: 'e1', source: 'ds-ventas', target: 'math-qualified' },
      { id: 'e2', source: 'ds-muestra', target: 'math-qualified' },
      { id: 'e3', source: 'ds-ventas', target: 'math-ambiguous' },
      { id: 'e4', source: 'ds-muestra', target: 'math-ambiguous' },
    ];

    const evaluation = evaluateBoard(
      [ventasNode, muestraNode, qualifiedMath, ambiguousMath],
      edges,
    );

    // Qualified names evaluate cleanly with exact expected values
    const qRes = evaluation.results['math-qualified'];
    expect(qRes?.status).toBe('ok');
    expect(qRes?.values.m_v?.kind).toBe('scalar');
    expect(qRes?.values.m_m?.kind).toBe('scalar');
    expect(qRes?.values.diff?.kind).toBe('scalar');
    if (
      qRes?.values.m_v?.kind === 'scalar' &&
      qRes?.values.m_m?.kind === 'scalar' &&
      qRes?.values.diff?.kind === 'scalar'
    ) {
      expect(qRes.values.m_v.value).toBeCloseTo(200, 12);
      expect(qRes.values.m_m.value).toBeCloseTo(20, 12);
      expect(qRes.values.diff.value).toBeCloseTo(180, 12);
    }

    // Ambiguous bare name fails loudly with a clear message naming the qualified options
    const aRes = evaluation.results['math-ambiguous'];
    expect(aRes?.status).toBe('error');
    expect(aRes?.error).toMatch(/ambiguo/i);
    expect(aRes?.error).toContain('ventas.monto');
    expect(aRes?.error).toContain('muestra.monto');
    expect(aRes?.values.m_bad).toBeUndefined();
  });

  it('rejects cycle A -> B -> C -> A via useBoardStore.connectNodes and leaves graph valid', () => {
    const emptyDoc: BoardDocument = {
      version: 1,
      title: 'Cycle Test',
      theme: 'white',
      nodes: [],
      edges: [],
      strokes: [],
    };
    expect(useBoardStore.getState().importDocument(serializeBoard(emptyDoc)).ok).toBe(true);

    const a = useBoardStore.getState().addNode('math', 0, 0);
    const b = useBoardStore.getState().addNode('math', 350, 0);
    const c = useBoardStore.getState().addNode('math', 700, 0);

    expect(useBoardStore.getState().connectNodes(a.id, b.id).ok).toBe(true);
    expect(useBoardStore.getState().connectNodes(b.id, c.id).ok).toBe(true);

    const edgeCountBefore = useBoardStore.getState().doc.edges.length;
    expect(edgeCountBefore).toBe(2);

    // Attempt to close cycle C -> A
    const cycleResult = useBoardStore.getState().connectNodes(c.id, a.id);
    expect(cycleResult.ok).toBe(false);
    expect(cycleResult.error).toMatch(/ciclo/i);

    // Also verify self-loop A -> A is rejected
    const selfLoop = useBoardStore.getState().connectNodes(a.id, a.id);
    expect(selfLoop.ok).toBe(false);

    // Graph remains valid and unchanged
    const state = useBoardStore.getState();
    expect(state.doc.edges.length).toBe(edgeCountBefore);
    expect(state.evaluation.cycleNodeIds).toEqual([]);
    expect(state.evaluation.order).toEqual([a.id, b.id, c.id]);
    expect(state.evaluation.results[a.id]?.status).toBe('ok');
    expect(state.evaluation.results[b.id]?.status).toBe('ok');
    expect(state.evaluation.results[c.id]?.status).toBe('ok');
  });

  it('supports zero-file pure math workflow (Math -> Math chaining + parameter mutation + Undo/Redo)', () => {
    const emptyDoc: BoardDocument = {
      version: 1,
      title: 'Pure Math Workflow',
      theme: 'cream',
      nodes: [],
      edges: [],
      strokes: [],
    };
    expect(useBoardStore.getState().importDocument(serializeBoard(emptyDoc)).ok).toBe(true);

    const m1 = useBoardStore.getState().addNode('math', 0, 0);
    const m2 = useBoardStore.getState().addNode('math', 400, 0);

    useBoardStore.getState().updateNode(m1.id, (n) =>
      n.type === 'math'
        ? { ...n, title: 'Modelo', expressions: 'k = 2\nf(x) = k * x^2' }
        : n,
    );
    useBoardStore.getState().updateNode(m2.id, (n) =>
      n.type === 'math'
        ? { ...n, title: 'Analisis', expressions: "area = integral(f, 0, 3)\nslope = f'(3)" }
        : n,
    );

    expect(useBoardStore.getState().connectNodes(m1.id, m2.id).ok).toBe(true);

    // Verify no DatasetNodes exist in this board
    expect(useBoardStore.getState().doc.nodes.every((n) => n.type === 'math')).toBe(true);

    // Initial evaluation: integral(2*x^2, 0, 3) = 2 * 27 / 3 = 18; d/dx(2*x^2)|_{x=3} = 12
    const evalInitial = useBoardStore.getState().evaluation.results[m2.id];
    expect(evalInitial?.status).toBe('ok');
    if (evalInitial?.values.area?.kind === 'integral') {
      expect(evalInitial.values.area.area).toBeCloseTo(18, 6);
    } else {
      throw new Error('Expected integral value for area');
    }
    if (evalInitial?.values.slope?.kind === 'scalar') {
      expect(evalInitial.values.slope.value).toBeCloseTo(12, 5);
    } else {
      throw new Error('Expected scalar value for slope');
    }

    // Mutate parameter k = 5 in upstream MathNode
    useBoardStore.getState().updateNode(m1.id, (n) =>
      n.type === 'math'
        ? { ...n, expressions: 'k = 5\nf(x) = k * x^2' }
        : n,
    );

    // Downstream updates reactively: integral(5*x^2, 0, 3) = 45; d/dx(5*x^2)|_{x=3} = 30
    const evalMutated = useBoardStore.getState().evaluation.results[m2.id];
    expect(evalMutated?.status).toBe('ok');
    if (evalMutated?.values.area?.kind === 'integral') {
      expect(evalMutated.values.area.area).toBeCloseTo(45, 6);
    }
    if (evalMutated?.values.slope?.kind === 'scalar') {
      expect(evalMutated.values.slope.value).toBeCloseTo(30, 5);
    }

    // Undo reverts parameter mutation and re-evaluates downstream
    expect(useBoardStore.getState().canUndo()).toBe(true);
    useBoardStore.getState().undo();
    const evalUndone = useBoardStore.getState().evaluation.results[m2.id];
    expect(evalUndone?.status).toBe('ok');
    if (evalUndone?.values.area?.kind === 'integral') {
      expect(evalUndone.values.area.area).toBeCloseTo(18, 6);
    }
    if (evalUndone?.values.slope?.kind === 'scalar') {
      expect(evalUndone.values.slope.value).toBeCloseTo(12, 5);
    }

    // Redo re-applies parameter mutation and re-evaluates downstream
    expect(useBoardStore.getState().canRedo()).toBe(true);
    useBoardStore.getState().redo();
    const evalRedone = useBoardStore.getState().evaluation.results[m2.id];
    expect(evalRedone?.status).toBe('ok');
    if (evalRedone?.values.area?.kind === 'integral') {
      expect(evalRedone.values.area.area).toBeCloseTo(45, 6);
    }
    if (evalRedone?.values.slope?.kind === 'scalar') {
      expect(evalRedone.values.slope.value).toBeCloseTo(30, 5);
    }
  });

  it('round-trips serializeBoard / deserializeBoard preserving nodes, edges, strokes, theme, and rejects corrupted JSON', () => {
    const stroke: InkStroke = {
      id: 'stroke-1',
      mode: 'autoshape',
      color: '#2563EB',
      width: 4,
      points: [
        { x: 10, y: 20, pressure: 0.5 },
        { x: 110, y: 120, pressure: 0.6 },
      ],
      pointerType: 'pen',
      autoShape: { kind: 'arrow', start: { x: 10, y: 20 }, end: { x: 110, y: 120 } },
      label: 'flecha clave',
    };

    const original: BoardDocument = {
      version: 1,
      title: 'Auditoría PhD',
      theme: 'dark',
      nodes: [
        {
          id: 'n1',
          type: 'dataset',
          title: 'experimento.csv',
          x: 20,
          y: 40,
          width: 310,
          rawText: 'x,y\n1,5\n2,7\n3,9',
          format: 'csv',
          sampling: { mode: 'all' },
          selectedColumn: 'y',
        },
        {
          id: 'n2',
          type: 'math',
          title: 'Regresión',
          x: 420,
          y: 40,
          width: 320,
          expressions: 'fit = ols(x, y)',
          sliders: [],
        },
        {
          id: 'n3',
          type: 'note',
          title: 'Observación',
          x: 420,
          y: 320,
          width: 300,
          content: 'Relación lineal exacta $y = 2x + 3$.',
        },
      ],
      edges: [{ id: 'e1', source: 'n1', target: 'n2', label: '3 filas' }],
      strokes: [stroke],
    };

    const json = serializeBoard(original);
    const restored = deserializeBoard(json);

    expect(restored).toEqual({ schema: 'locus/1', ...original });
    expect(restored.theme).toBe('dark');
    expect(restored.nodes).toHaveLength(3);
    expect(restored.edges).toHaveLength(1);
    expect(restored.strokes).toHaveLength(1);
    expect(restored.strokes[0].autoShape).toEqual(stroke.autoShape);

    // Corrupted JSON and schema violations throw clearly
    expect(() => deserializeBoard('{corrupted')).toThrow(/malformado/i);
    expect(() => deserializeBoard('null')).toThrow(/inv[aá]lido/i);
    expect(() =>
      deserializeBoard(JSON.stringify({ ...original, version: 99 })),
    ).toThrow(/versi[oó]n/i);
    expect(() =>
      deserializeBoard(JSON.stringify({ ...original, theme: 'neon' })),
    ).toThrow(/tema/i);
    expect(() =>
      deserializeBoard(JSON.stringify({ ...original, nodes: 'not-an-array' })),
    ).toThrow(/nodes/i);
    expect(() =>
      deserializeBoard(JSON.stringify({ ...original, strokes: [{ id: 's1', mode: 'bad', pointerType: 'pen', points: [] }] })),
    ).toThrow(/Trazo/i);
  });
});
