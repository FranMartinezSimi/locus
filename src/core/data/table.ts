// Pure columnar table operations, statistics, slicing, and sampling.

import type {
  ColumnStats,
  ColumnTable,
  DataColumn,
  NumericColumn,
  SamplingConfig,
  StringColumn,
} from '../../domain/types';
import { sampleIndices } from './prng';

/**
 * Looks up a column by exact name.
 */
export function getColumn(table: ColumnTable, name: string): DataColumn | undefined {
  return table.columns.find((col) => col.name === name);
}

/**
 * Looks up a column by exact name (alias for getColumn).
 */
export function getColumnByName(table: ColumnTable, name: string): DataColumn | undefined {
  return getColumn(table, name);
}

/**
 * Returns all numeric columns in the table.
 */
export function getNumericColumns(table: ColumnTable): NumericColumn[] {
  return table.columns.filter((col): col is NumericColumn => col.type === 'number');
}

/**
 * Computes descriptive statistics for a column.
 * Uses Welford's online algorithm for numerically stable mean and variance.
 * For StringColumn or empty NumericColumn, numeric metrics are NaN.
 */
export function computeColumnStats(col: DataColumn): ColumnStats {
  if (col.type === 'string') {
    let validCount = 0;
    let nullCount = 0;
    for (let i = 0; i < col.values.length; i++) {
      if (col.values[i] === null) {
        nullCount++;
      } else {
        validCount++;
      }
    }
    return {
      count: validCount,
      nullCount,
      min: Number.NaN,
      max: Number.NaN,
      mean: Number.NaN,
      median: Number.NaN,
      stdSample: Number.NaN,
      stdPop: Number.NaN,
    };
  }

  const src = col.values;
  const total = src.length;
  const valid = new Float64Array(total);
  let count = 0;
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  let mean = 0;
  let m2 = 0;

  for (let i = 0; i < total; i++) {
    const v = src[i];
    if (!Number.isFinite(v)) {
      continue;
    }
    valid[count] = v;
    count++;
    if (v < min) min = v;
    if (v > max) max = v;
    const delta = v - mean;
    mean += delta / count;
    const delta2 = v - mean;
    m2 += delta * delta2;
  }

  const nullCount = total - count;
  if (count === 0) {
    return {
      count: 0,
      nullCount,
      min: Number.NaN,
      max: Number.NaN,
      mean: Number.NaN,
      median: Number.NaN,
      stdSample: Number.NaN,
      stdPop: Number.NaN,
    };
  }

  const sorted = valid.subarray(0, count);
  sorted.sort();
  const mid = count >>> 1;
  const median = count % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  const stdPop = Math.sqrt(m2 / count);
  const stdSample = count >= 2 ? Math.sqrt(m2 / (count - 1)) : Number.NaN;

  return {
    count,
    nullCount,
    min,
    max,
    mean,
    median,
    stdSample,
    stdPop,
  };
}

/**
 * Creates a new immutable ColumnTable containing only the rows at the given indices.
 * Preserves and chains sourceRowIndices back to the original table.
 */
export function sliceRows(table: ColumnTable, indices: readonly number[]): ColumnTable {
  const validIndices: number[] = [];
  for (let i = 0; i < indices.length; i++) {
    const idx = Math.floor(indices[i]);
    if (idx >= 0 && idx < table.rowCount) {
      validIndices.push(idx);
    }
  }

  const newRowCount = validIndices.length;
  const prevSource = table.sourceRowIndices;
  const sourceRowIndices = new Array<number>(newRowCount);
  for (let i = 0; i < newRowCount; i++) {
    const idx = validIndices[i];
    sourceRowIndices[i] = prevSource !== undefined ? prevSource[idx] : idx;
  }

  const newColumns: DataColumn[] = table.columns.map((col) => {
    if (col.type === 'number') {
      const values = new Float64Array(newRowCount);
      let nullCount = 0;
      for (let i = 0; i < newRowCount; i++) {
        const v = col.values[validIndices[i]];
        values[i] = v;
        if (!Number.isFinite(v)) {
          nullCount++;
        }
      }
      const next: NumericColumn = {
        name: col.name,
        type: 'number',
        values,
        nullCount,
      };
      return next;
    }

    const values = new Array<string | null>(newRowCount);
    let nullCount = 0;
    for (let i = 0; i < newRowCount; i++) {
      const v = col.values[validIndices[i]];
      values[i] = v;
      if (v === null) {
        nullCount++;
      }
    }
    const next: StringColumn = {
      name: col.name,
      type: 'string',
      values,
      nullCount,
    };
    return next;
  });

  return {
    name: table.name,
    rowCount: newRowCount,
    columns: newColumns,
    sourceRowIndices,
  };
}

/**
 * Applies a SamplingConfig immutably to a ColumnTable.
 */
export function applySampling(table: ColumnTable, sampling: SamplingConfig): ColumnTable {
  switch (sampling.mode) {
    case 'all':
      return table;
    case 'random': {
      const indices = sampleIndices(table.rowCount, sampling.count, sampling.seed);
      return sliceRows(table, indices);
    }
    case 'range': {
      if (table.rowCount === 0) {
        return sliceRows(table, []);
      }
      const start = Math.max(0, Math.floor(sampling.start));
      const end = Math.min(table.rowCount - 1, Math.floor(sampling.end));
      if (start > end || end < 0 || start >= table.rowCount) {
        return sliceRows(table, []);
      }
      const length = end - start + 1;
      const indices = new Array<number>(length);
      for (let i = 0; i < length; i++) {
        indices[i] = start + i;
      }
      return sliceRows(table, indices);
    }
  }
}
