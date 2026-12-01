// Immutable table transformations powered by safe mathjs AST compilation.

import {
  ConstantNode,
  FunctionNode,
  SymbolNode,
  parse,
  type EvalFunction,
  type MathNode,
} from 'mathjs';
import type {
  ColumnTable,
  DataColumn,
  NumericColumn,
  StringColumn,
  TransformOp,
} from '../../domain/types';
import { applySampling, computeColumnStats, getColumn, sliceRows } from './table';

interface CompiledRowExpression {
  readonly compiled: EvalFunction;
  readonly referencedColumns: readonly DataColumn[];
  readonly precomputedVectors: ReadonlyMap<string, Float64Array>;
}

function computeZScores(col: NumericColumn): Float64Array {
  const stats = computeColumnStats(col);
  const out = new Float64Array(col.values.length);
  const validStd = Number.isFinite(stats.stdSample) && stats.stdSample > 0;

  if (!validStd) {
    out.fill(Number.NaN);
    return out;
  }

  for (let i = 0; i < col.values.length; i++) {
    const v = col.values[i];
    out[i] = Number.isFinite(v) ? (v - stats.mean) / stats.stdSample : Number.NaN;
  }
  return out;
}

function resolveColumnScalarStat(col: NumericColumn, fnName: string): number | undefined {
  switch (fnName) {
    case 'mean':
      return computeColumnStats(col).mean;
    case 'median':
      return computeColumnStats(col).median;
    case 'std':
      return computeColumnStats(col).stdSample;
    case 'min':
      return computeColumnStats(col).min;
    case 'max':
      return computeColumnStats(col).max;
    default:
      return undefined;
  }
}

function isFunctionNode(node: MathNode): node is FunctionNode {
  return node.type === 'FunctionNode';
}

function isSymbolNode(node: MathNode): node is SymbolNode {
  return node.type === 'SymbolNode';
}

function compileRowExpression(
  table: ColumnTable,
  expression: string,
): CompiledRowExpression {
  const ast = parse(expression);
  const numericByName = new Map<string, NumericColumn>();
  const colByName = new Map<string, DataColumn>();

  for (const col of table.columns) {
    colByName.set(col.name, col);
    if (col.type === 'number') {
      numericByName.set(col.name, col);
    }
  }

  const precomputedVectors = new Map<string, Float64Array>();

  const transformed = ast.transform((node: MathNode) => {
    if (isFunctionNode(node) && node.args.length === 1) {
      const arg = node.args[0];
      if (isSymbolNode(arg)) {
        const numCol = numericByName.get(arg.name);
        if (numCol !== undefined) {
          const fnName = node.fn.name;
          if (fnName === 'zscore') {
            const key = `__zscore_${arg.name}`;
            if (!precomputedVectors.has(key)) {
              precomputedVectors.set(key, computeZScores(numCol));
            }
            return new SymbolNode(key);
          }
          const scalar = resolveColumnScalarStat(numCol, fnName);
          if (scalar !== undefined) {
            return new ConstantNode(scalar);
          }
        }
      }
    }
    return node;
  });

  const referencedColumns: DataColumn[] = [];
  const seenCols = new Set<string>();
  transformed.traverse((node: MathNode) => {
    if (isSymbolNode(node) && !seenCols.has(node.name)) {
      const col = colByName.get(node.name);
      if (col !== undefined) {
        seenCols.add(node.name);
        referencedColumns.push(col);
      }
    }
  });

  return {
    compiled: transformed.compile(),
    referencedColumns,
    precomputedVectors,
  };
}

function populateRowScope(
  scope: Record<string, number | string | null>,
  compiledExpr: CompiledRowExpression,
  rowIndex: number,
): void {
  for (let c = 0; c < compiledExpr.referencedColumns.length; c++) {
    const col = compiledExpr.referencedColumns[c];
    scope[col.name] = col.values[rowIndex];
  }
  for (const [key, vec] of compiledExpr.precomputedVectors) {
    scope[key] = vec[rowIndex];
  }
}

function applyFilter(table: ColumnTable, expression: string): ColumnTable {
  if (table.rowCount === 0 || expression.trim().length === 0) {
    return table;
  }

  const compiledExpr = compileRowExpression(table, expression);
  const scope: Record<string, number | string | null> = {};
  const keptIndices: number[] = [];

  for (let r = 0; r < table.rowCount; r++) {
    populateRowScope(scope, compiledExpr, r);
    try {
      const res: unknown = compiledExpr.compiled.evaluate(scope);
      const keep =
        typeof res === 'boolean'
          ? res
          : typeof res === 'number' && Number.isFinite(res) && res !== 0;
      if (keep) {
        keptIndices.push(r);
      }
    } catch {
      // Rows that fail evaluation (e.g., string compared numerically) are excluded.
    }
  }

  return sliceRows(table, keptIndices);
}

function applyAddColumn(
  table: ColumnTable,
  columnName: string,
  expression: string,
): ColumnTable {
  const safeName = columnName.trim().length > 0 ? columnName.trim() : 'computed';
  const compiledExpr = compileRowExpression(table, expression);
  const scope: Record<string, number | string | null> = {};

  const values = new Float64Array(table.rowCount);
  let nullCount = 0;

  for (let r = 0; r < table.rowCount; r++) {
    populateRowScope(scope, compiledExpr, r);
    try {
      const res: unknown = compiledExpr.compiled.evaluate(scope);
      if (typeof res === 'number' && Number.isFinite(res)) {
        values[r] = res;
      } else {
        values[r] = Number.NaN;
        nullCount++;
      }
    } catch {
      values[r] = Number.NaN;
      nullCount++;
    }
  }

  const newCol: NumericColumn = {
    name: safeName,
    type: 'number',
    values,
    nullCount,
  };

  const existingIdx = table.columns.findIndex((c) => c.name === safeName);
  const nextColumns =
    existingIdx >= 0
      ? table.columns.map((c, idx) => (idx === existingIdx ? newCol : c))
      : [...table.columns, newCol];

  return {
    ...table,
    columns: nextColumns,
  };
}

function computeAggregate(
  values: readonly number[],
  agg: 'mean' | 'sum' | 'count' | 'median' | 'min' | 'max',
): number {
  const n = values.length;
  if (agg === 'count') {
    return n;
  }
  if (n === 0) {
    return Number.NaN;
  }
  if (agg === 'sum') {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += values[i];
    return sum;
  }
  if (agg === 'mean') {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += values[i];
    return sum / n;
  }
  if (agg === 'min') {
    let min = values[0];
    for (let i = 1; i < n; i++) {
      if (values[i] < min) min = values[i];
    }
    return min;
  }
  if (agg === 'max') {
    let max = values[0];
    for (let i = 1; i < n; i++) {
      if (values[i] > max) max = values[i];
    }
    return max;
  }
  // median
  const sorted = Float64Array.from(values);
  sorted.sort();
  const mid = n >>> 1;
  return n % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function applyGroupBy(
  table: ColumnTable,
  groupColumn: string,
  valueColumn: string,
  agg: 'mean' | 'sum' | 'count' | 'median' | 'min' | 'max',
): ColumnTable {
  const gCol = getColumn(table, groupColumn);
  const vCol = getColumn(table, valueColumn);
  if (gCol === undefined) {
    throw new Error(`Columna de agrupación no encontrada: "${groupColumn}"`);
  }
  if (vCol === undefined) {
    throw new Error(`Columna de valor no encontrada: "${valueColumn}"`);
  }

  const groups = new Map<string | number | null, number[]>();

  for (let r = 0; r < table.rowCount; r++) {
    const rawKey = gCol.type === 'number'
      ? (Number.isFinite(gCol.values[r]) ? gCol.values[r] : null)
      : gCol.values[r];

    let bucket = groups.get(rawKey);
    if (bucket === undefined) {
      bucket = [];
      groups.set(rawKey, bucket);
    }

    if (vCol.type === 'number') {
      const val = vCol.values[r];
      if (Number.isFinite(val)) {
        bucket.push(val);
      }
    } else if (agg === 'count' && vCol.values[r] !== null) {
      bucket.push(1);
    }
  }

  const groupCount = groups.size;
  const aggValues = new Float64Array(groupCount);
  let aggNullCount = 0;

  let groupOutCol: DataColumn;
  if (gCol.type === 'number') {
    const keyValues = new Float64Array(groupCount);
    let keyNullCount = 0;
    let idx = 0;
    for (const [key, bucket] of groups) {
      if (key === null || typeof key !== 'number') {
        keyValues[idx] = Number.NaN;
        keyNullCount++;
      } else {
        keyValues[idx] = key;
      }
      const aggVal = computeAggregate(bucket, agg);
      aggValues[idx] = aggVal;
      if (!Number.isFinite(aggVal)) {
        aggNullCount++;
      }
      idx++;
    }
    groupOutCol = {
      name: groupColumn,
      type: 'number',
      values: keyValues,
      nullCount: keyNullCount,
    };
  } else {
    const keyValues = new Array<string | null>(groupCount);
    let keyNullCount = 0;
    let idx = 0;
    for (const [key, bucket] of groups) {
      if (key === null) {
        keyValues[idx] = null;
        keyNullCount++;
      } else {
        keyValues[idx] = String(key);
      }
      const aggVal = computeAggregate(bucket, agg);
      aggValues[idx] = aggVal;
      if (!Number.isFinite(aggVal)) {
        aggNullCount++;
      }
      idx++;
    }
    const strCol: StringColumn = {
      name: groupColumn,
      type: 'string',
      values: keyValues,
      nullCount: keyNullCount,
    };
    groupOutCol = strCol;
  }

  const aggOutCol: NumericColumn = {
    name: `${agg}_${valueColumn}`,
    type: 'number',
    values: aggValues,
    nullCount: aggNullCount,
  };

  return {
    name: `${table.name} (${agg} ${valueColumn} by ${groupColumn})`,
    rowCount: groupCount,
    columns: [groupOutCol, aggOutCol],
  };
}

/**
 * Applies an immutable TransformOp to a ColumnTable.
 */
export function applyTransform(table: ColumnTable, op: TransformOp): ColumnTable {
  switch (op.kind) {
    case 'filter':
      return applyFilter(table, op.expression);
    case 'sample':
      return applySampling(table, { mode: 'random', count: op.count, seed: op.seed });
    case 'addColumn':
      return applyAddColumn(table, op.columnName, op.expression);
    case 'groupBy':
      return applyGroupBy(table, op.groupColumn, op.valueColumn, op.agg);
  }
}
