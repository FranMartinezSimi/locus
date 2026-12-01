// Reactive DAG evaluator for Pizarra Viva.
// Pure functions, strict TypeScript (zero `any`), never throws unhandled exceptions.

import type {
  BoardEdge,
  BoardNode,
  ColumnTable,
  ComputedValue,
  DatasetNodeData,
  EvalSnapshot,
  LiveVariableEntry,
  MathNodeData,
  NodeEvalResult,
  TableValue,
  TransformNodeData,
} from '../../domain/types';
import { applySampling, applyTransform, parseTabularText } from '../data';
import { evaluateMathLines, type EvalContext } from '../math';
import { getUpstreamNodeIds, topologicalSort } from './graph';

export interface BoardEvaluation extends EvalSnapshot {
  readonly order: readonly string[];
  readonly results: Readonly<Record<string, NodeEvalResult>>;
  readonly liveVariables: readonly LiveVariableEntry[];
  readonly cycleNodeIds: readonly string[];
  readonly totalEvalMs: number;
}

const CYCLE_ERROR_MESSAGE = 'Ciclo detectado en el grafo';

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function toErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Sanitizes a node title into a valid identifier alias for qualified math expressions
 * (e.g., "ventas.csv" -> "ventas", "Cálculo 1" -> "Calculo_1").
 */
function buildUniqueAlias(title: string, fallbackId: string, used: Set<string>): string {
  const withoutExt = title.trim().replace(/\.(csv|tsv|json)$/i, '');
  const normalized = withoutExt
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');

  const fallback = fallbackId.replace(/[^a-zA-Z0-9_]+/g, '_') || 'nodo';
  let base = normalized.length > 0 ? normalized : fallback;
  if (/^[0-9]/.test(base)) {
    base = `_${base}`;
  }

  let candidate = base;
  let suffix = 2;
  while (used.has(candidate)) {
    candidate = `${base}_${suffix}`;
    suffix += 1;
  }
  used.add(candidate);
  return candidate;
}

function formatTableEdgeLabel(sampled: ColumnTable, full?: ColumnTable): string {
  if (full !== undefined && sampled.rowCount !== full.rowCount) {
    return `${sampled.rowCount}/${full.rowCount} filas`;
  }
  return `${sampled.rowCount} ${sampled.rowCount === 1 ? 'fila' : 'filas'}`;
}

function summarizeMathEdgeLabel(values: Readonly<Record<string, ComputedValue>>): string | undefined {
  const entries = Object.values(values);
  if (entries.length === 0) {
    return undefined;
  }
  for (const val of entries) {
    if (val.kind === 'regression') {
      return `R² = ${val.r2.toFixed(2)}`;
    }
  }
  for (const val of entries) {
    if (val.kind === 'integral') {
      return `∫ = ${Number(val.area.toFixed(3))}`;
    }
  }
  for (const val of entries) {
    if (val.kind === 'function') {
      return `${val.name}(x)`;
    }
  }
  for (const val of entries) {
    if (val.kind === 'distribution') {
      return `N(${Number(val.mean.toFixed(2))}, ${Number(val.std.toFixed(2))})`;
    }
  }
  return `${entries.length} ${entries.length === 1 ? 'var' : 'vars'}`;
}

function evaluateDatasetNode(node: DatasetNodeData): NodeEvalResult {
  const fullTable = parseTabularText(node.rawText, node.format, node.title);
  const sampledTable = applySampling(fullTable, node.sampling);
  const edgeLabel = formatTableEdgeLabel(sampledTable, fullTable);
  const tableVal: TableValue = {
    kind: 'table',
    table: sampledTable,
    label: edgeLabel,
  };

  return {
    nodeId: node.id,
    status: 'ok',
    table: sampledTable,
    fullTable,
    values: { data: tableVal },
    edgeLabel,
  };
}

function evaluateTransformNode(
  node: TransformNodeData,
  edges: readonly BoardEdge[],
  results: Readonly<Record<string, NodeEvalResult>>,
): NodeEvalResult {
  const upstreamIds = getUpstreamNodeIds(edges, node.id);
  let inputTable: ColumnTable | undefined;

  for (const upId of upstreamIds) {
    const upRes = results[upId];
    if (upRes !== undefined && upRes.status === 'ok' && upRes.table !== undefined) {
      inputTable = upRes.table;
      break;
    }
  }

  if (inputTable === undefined) {
    return {
      nodeId: node.id,
      status: 'error',
      error: 'Conecta una tabla de entrada válida para transformar.',
      values: {},
    };
  }

  const outTable = applyTransform(inputTable, node.op);
  const edgeLabel = formatTableEdgeLabel(outTable);
  const tableVal: TableValue = {
    kind: 'table',
    table: outTable,
    label: edgeLabel,
  };

  return {
    nodeId: node.id,
    status: 'ok',
    table: outTable,
    values: { data: tableVal },
    edgeLabel,
  };
}

function evaluateMathNode(
  node: MathNodeData,
  edges: readonly BoardEdge[],
  nodeMap: ReadonlyMap<string, BoardNode>,
  results: Readonly<Record<string, NodeEvalResult>>,
  liveVariables: LiveVariableEntry[],
): NodeEvalResult {
  const upstreamIds = getUpstreamNodeIds(edges, node.id);
  const usedAliases = new Set<string>();
  const tables: Array<{ readonly alias: string; readonly table: ColumnTable }> = [];
  const upstreamSymbols: Array<{
    readonly alias: string;
    readonly symbols: Readonly<Record<string, ComputedValue>>;
  }> = [];

  for (const upId of upstreamIds) {
    const upNode = nodeMap.get(upId);
    const upRes = results[upId];
    if (upNode === undefined || upRes === undefined || upRes.status !== 'ok') {
      continue;
    }

    const alias = buildUniqueAlias(upNode.title, upNode.id, usedAliases);
    if (upRes.table !== undefined) {
      tables.push({ alias, table: upRes.table });
    }
    if (Object.keys(upRes.values).length > 0) {
      upstreamSymbols.push({ alias, symbols: upRes.values });
    }
  }

  const ctx: EvalContext = { tables, upstreamSymbols };
  const rawLines = node.expressions.split(/\r?\n/);
  const bundle = evaluateMathLines(rawLines, ctx);

  // Record latest live variable entry per name in this node.
  const latestByName = new Map<string, LiveVariableEntry>();
  for (const line of bundle.lines) {
    if (line.value === undefined) {
      continue;
    }
    const varName =
      line.name ??
      (line.value.kind === 'regression' ||
      line.value.kind === 'integral' ||
      line.value.kind === 'distribution' ||
      line.value.kind === 'function'
        ? line.value.name
        : undefined);
    if (varName === undefined || varName.length === 0) {
      continue;
    }
    latestByName.set(varName, {
      nodeId: node.id,
      nodeTitle: node.title,
      name: varName,
      formatted: line.formattedResult ?? '',
      value: line.value,
    });
  }

  for (const entry of latestByName.values()) {
    liveVariables.push(entry);
  }

  const edgeLabel = summarizeMathEdgeLabel(bundle.values);
  return {
    nodeId: node.id,
    status: bundle.hasError ? 'error' : 'ok',
    ...(bundle.firstError !== undefined ? { error: bundle.firstError } : {}),
    values: bundle.values,
    mathLines: bundle.lines,
    ...(edgeLabel !== undefined ? { edgeLabel } : {}),
  };
}

/**
 * Evaluates all nodes in the board DAG in deterministic topological order.
 * Catches per-node errors cleanly and marks cycle nodes with a Spanish error message.
 */
export function evaluateBoard(
  nodes: readonly BoardNode[],
  edges: readonly BoardEdge[],
): BoardEvaluation {
  const startMs = nowMs();
  const { order, cycleNodeIds } = topologicalSort(nodes, edges);
  const nodeMap = new Map<string, BoardNode>();
  for (const node of nodes) {
    nodeMap.set(node.id, node);
  }

  const results: Record<string, NodeEvalResult> = {};
  const liveVariables: LiveVariableEntry[] = [];

  for (const cycleId of cycleNodeIds) {
    results[cycleId] = {
      nodeId: cycleId,
      status: 'error',
      error: CYCLE_ERROR_MESSAGE,
      values: {},
    };
  }

  for (const nodeId of order) {
    const node = nodeMap.get(nodeId);
    if (node === undefined) {
      continue;
    }

    try {
      switch (node.type) {
        case 'dataset':
          results[nodeId] = evaluateDatasetNode(node);
          break;
        case 'transform':
          results[nodeId] = evaluateTransformNode(node, edges, results);
          break;
        case 'math':
          results[nodeId] = evaluateMathNode(node, edges, nodeMap, results, liveVariables);
          break;
        case 'plot':
        case 'note':
        case 'shape':
          results[nodeId] = {
            nodeId,
            status: 'ok',
            values: {},
          };
          break;
      }
    } catch (err: unknown) {
      results[nodeId] = {
        nodeId,
        status: 'error',
        error: toErrorMessage(err),
        values: {},
      };
    }
  }

  const totalEvalMs = Math.max(0, nowMs() - startMs);

  return {
    order,
    results,
    liveVariables,
    cycleNodeIds,
    totalEvalMs,
  };
}
