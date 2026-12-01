import { describe, expect, it } from 'vitest';
import {
  applySampling,
  applyTransform,
  computeColumnStats,
  getColumn,
  getColumnByName,
  getNumericColumns,
  mulberry32,
  parseTabularText,
  sampleIndices,
  sliceRows,
} from '../../../src/core/data';
import type { NumericColumn, StringColumn } from '../../../src/domain/types';

describe('prng', () => {
  it('mulberry32 produces deterministic sequence in [0, 1) for same seed', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    const c = mulberry32(43);

    const seqA = Array.from({ length: 20 }, () => a());
    const seqB = Array.from({ length: 20 }, () => b());
    const seqC = Array.from({ length: 20 }, () => c());

    expect(seqA).toEqual(seqB);
    expect(seqA).not.toEqual(seqC);
    for (const v of seqA) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('sampleIndices returns sorted unique indices without replacement and is deterministic', () => {
    const first = sampleIndices(100, 15, 12345);
    const second = sampleIndices(100, 15, 12345);
    const other = sampleIndices(100, 15, 99999);

    expect(first).toEqual(second);
    expect(first).not.toEqual(other);
    expect(first).toHaveLength(15);
    expect(new Set(first).size).toBe(15);

    for (let i = 0; i < first.length; i++) {
      expect(first[i]).toBeGreaterThanOrEqual(0);
      expect(first[i]).toBeLessThan(100);
      if (i > 0) {
        expect(first[i]).toBeGreaterThan(first[i - 1]);
      }
    }
  });

  it('sampleIndices handles boundary sizes (0, negative, >= total)', () => {
    expect(sampleIndices(10, 0, 1)).toEqual([]);
    expect(sampleIndices(10, -5, 1)).toEqual([]);
    expect(sampleIndices(0, 5, 1)).toEqual([]);
    expect(sampleIndices(5, 10, 1)).toEqual([0, 1, 2, 3, 4]);
    expect(sampleIndices(5, 5, 1)).toEqual([0, 1, 2, 3, 4]);
  });
});

describe('parseTabularText', () => {
  it('parses CSV with quotes, escaped quotes, CRLF, empty lines, and missing values', () => {
    const csv = [
      'city,temp,notes',
      '"San, Francisco",21.5,"warm ""sunny"""',
      '',
      'Bogota,NA,high altitude',
      'Lima,,coastal',
      'Quito,null,NA',
      'Cusco,NaN,null',
    ].join('\r\n');

    const table = parseTabularText(csv, 'csv', 'weather');
    expect(table.name).toBe('weather');
    expect(table.rowCount).toBe(5);
    expect(table.columns).toHaveLength(3);

    const city = getColumn(table, 'city') as StringColumn;
    expect(city.type).toBe('string');
    expect(city.nullCount).toBe(0);
    expect(city.values).toEqual(['San, Francisco', 'Bogota', 'Lima', 'Quito', 'Cusco']);

    const temp = getColumn(table, 'temp') as NumericColumn;
    expect(temp.type).toBe('number');
    expect(temp.values).toBeInstanceOf(Float64Array);
    expect(temp.values[0]).toBe(21.5);
    expect(Number.isNaN(temp.values[1])).toBe(true);
    expect(Number.isNaN(temp.values[2])).toBe(true);
    expect(Number.isNaN(temp.values[3])).toBe(true);
    expect(Number.isNaN(temp.values[4])).toBe(true);
    expect(temp.nullCount).toBe(4);

    const notes = getColumn(table, 'notes') as StringColumn;
    expect(notes.type).toBe('string');
    expect(notes.values[0]).toBe('warm "sunny"');
    expect(notes.values[3]).toBeNull();
    expect(notes.values[4]).toBeNull();
    expect(notes.nullCount).toBe(2);
  });

  it('parses TSV format accurately', () => {
    const tsv = 'x\ty\n1\t10\n2\t20\n3\t30';
    const table = parseTabularText(tsv, 'tsv', 'pairs');
    expect(table.rowCount).toBe(3);
    const x = getColumn(table, 'x') as NumericColumn;
    const y = getColumn(table, 'y') as NumericColumn;
    expect(x.type).toBe('number');
    expect(Array.from(x.values)).toEqual([1, 2, 3]);
    expect(Array.from(y.values)).toEqual([10, 20, 30]);
  });

  it('parses JSON array of objects and handles missing keys/nulls', () => {
    const json = JSON.stringify([
      { id: 1, label: 'a', score: 10 },
      { id: 2, label: null, score: 'NaN' },
      { id: 3, score: 30 },
    ]);

    const table = parseTabularText(json, 'json', 'items');
    expect(table.rowCount).toBe(3);

    const id = getColumn(table, 'id') as NumericColumn;
    expect(id.type).toBe('number');
    expect(Array.from(id.values)).toEqual([1, 2, 3]);

    const label = getColumn(table, 'label') as StringColumn;
    expect(label.type).toBe('string');
    expect(label.values).toEqual(['a', null, null]);
    expect(label.nullCount).toBe(2);

    const score = getColumn(table, 'score') as NumericColumn;
    expect(score.type).toBe('number');
    expect(score.values[0]).toBe(10);
    expect(Number.isNaN(score.values[1])).toBe(true);
    expect(score.values[2]).toBe(30);
    expect(score.nullCount).toBe(1);
  });

  it('throws clear Spanish errors on empty or invalid JSON inputs and parses ragged CSV', () => {
    expect(() => parseTabularText('', 'csv', 'empty')).toThrow(/vacío/i);
    expect(() => parseTabularText('   \n\r\n  ', 'tsv', 'blank')).toThrow(/vacío/i);
    expect(() => parseTabularText('{not valid json', 'json', 'corrupt-json')).toThrow(/JSON/i);
    expect(() => parseTabularText('{"not":"an array"}', 'json', 'obj-json')).toThrow(/arreglo/i);
    expect(() => parseTabularText('[]', 'json', 'empty-json')).toThrow(/vacío/i);

    // Ragged CSV with unclosed quote still parses without crashing
    const ragged = 'a,b\n1\n2,3,4\n"unclosed,5';
    const parsed = parseTabularText(ragged, 'csv', 'ragged');
    expect(parsed.rowCount).toBe(3);
    expect(parsed.columns).toHaveLength(2);
  });

  it('handles embedded newlines inside RFC-4180 quoted CSV fields', () => {
    const csv = 'name,bio,score\n"Ana","Línea 1\nLínea 2",95\n"Luis","Simple",88';
    const table = parseTabularText(csv, 'csv', 'profiles');
    expect(table.rowCount).toBe(2);
    const bio = getColumnByName(table, 'bio') as StringColumn;
    expect(bio.values).toEqual(['Línea 1\nLínea 2', 'Simple']);
  });

  it('auto-detects numeric column when >= 80% of non-empty values are finite numbers', () => {
    const csv = 'mostly_num,mixed_str\n10,100\n20,200\n30,ABC\n40,300\nerr,XYZ';
    const table = parseTabularText(csv, 'csv', 'threshold');

    // 4/5 = 80% numeric -> NumericColumn with 'err' as NaN
    const mostlyNum = getColumnByName(table, 'mostly_num') as NumericColumn;
    expect(mostlyNum.type).toBe('number');
    expect(mostlyNum.values).toBeInstanceOf(Float64Array);
    expect(mostlyNum.nullCount).toBe(1);
    expect(Number.isNaN(mostlyNum.values[4])).toBe(true);

    // 3/5 = 60% numeric -> StringColumn
    const mixedStr = getColumnByName(table, 'mixed_str') as StringColumn;
    expect(mixedStr.type).toBe('string');
  });

  it('infers string when mixed numeric and text values exist (< 80%)', () => {
    const csv = 'code\n100\n200\nABC';
    const table = parseTabularText(csv, 'csv', 'codes');
    const col = getColumn(table, 'code');
    expect(col?.type).toBe('string');
  });
});

describe('table operations and statistics', () => {
  it('computeColumnStats calculates exact metrics for NumericColumn including NaN handling', () => {
    const csv = 'v\n2\n4\n4\n4\n5\n5\n7\n9\nNA';
    const table = parseTabularText(csv, 'csv', 'nums');
    const col = getColumn(table, 'v')!;
    const stats = computeColumnStats(col);

    expect(stats.count).toBe(8);
    expect(stats.nullCount).toBe(1);
    expect(stats.min).toBe(2);
    expect(stats.max).toBe(9);
    expect(stats.mean).toBeCloseTo(5, 10);
    expect(stats.median).toBeCloseTo(4.5, 10);
    expect(stats.stdPop).toBeCloseTo(2, 10);
    expect(stats.stdSample).toBeCloseTo(Math.sqrt(32 / 7), 10);
  });

  it('computeColumnStats returns NaN for stdSample when valid count < 2 and for StringColumn', () => {
    const single = parseTabularText('v\n42\nNA', 'csv', 'one');
    const s1 = computeColumnStats(getColumn(single, 'v')!);
    expect(s1.count).toBe(1);
    expect(s1.nullCount).toBe(1);
    expect(s1.mean).toBe(42);
    expect(s1.median).toBe(42);
    expect(s1.stdPop).toBe(0);
    expect(Number.isNaN(s1.stdSample)).toBe(true);

    const strTable = parseTabularText('s\na\nNA\nb', 'csv', 'strs');
    const s2 = computeColumnStats(getColumn(strTable, 's')!);
    expect(s2.count).toBe(2);
    expect(s2.nullCount).toBe(1);
    expect(Number.isNaN(s2.mean)).toBe(true);
    expect(Number.isNaN(s2.stdSample)).toBe(true);
  });

  it('applySampling supports all, random, and range without mutating original table', () => {
    const rows = Array.from({ length: 20 }, (_, i) => `${i},${i * 10}`).join('\n');
    const table = parseTabularText(`id,val\n${rows}`, 'csv', 'seq');

    const all = applySampling(table, { mode: 'all' });
    expect(all.rowCount).toBe(20);

    const range = applySampling(table, { mode: 'range', start: 5, end: 9 });
    expect(range.rowCount).toBe(5);
    expect(range.sourceRowIndices).toEqual([5, 6, 7, 8, 9]);
    expect(Array.from((getColumn(range, 'id') as NumericColumn).values)).toEqual([5, 6, 7, 8, 9]);

    const rand1 = applySampling(table, { mode: 'random', count: 6, seed: 77 });
    const rand2 = applySampling(table, { mode: 'random', count: 6, seed: 77 });
    expect(rand1.rowCount).toBe(6);
    expect(rand1.sourceRowIndices).toEqual(rand2.sourceRowIndices);
    expect(Array.from((getColumn(rand1, 'id') as NumericColumn).values)).toEqual(
      Array.from((getColumn(rand2, 'id') as NumericColumn).values),
    );

    // Chained slicing preserves original sourceRowIndices
    const chained = sliceRows(range, [1, 3]);
    expect(chained.sourceRowIndices).toEqual([6, 8]);

    // Original untouched
    expect(table.rowCount).toBe(20);
  });

  it('getColumnByName and getNumericColumns return expected columns', () => {
    const table = parseTabularText('label,a,b\nx,1,2\ny,3,4', 'csv', 'mix');
    expect(getColumnByName(table, 'a')?.type).toBe('number');
    expect(getColumnByName(table, 'missing')).toBeUndefined();

    const numerics = getNumericColumns(table);
    expect(numerics.map((c) => c.name)).toEqual(['a', 'b']);
  });
});

describe('applyTransform', () => {
  const sampleCsv = [
    'group,x,y',
    'A,10,2',
    'A,20,4',
    'B,30,6',
    'B,40,8',
    'B,1000,10',
  ].join('\n');

  it('filter evaluates boolean mathjs expression and supports zscore(col)', () => {
    const table = parseTabularText(sampleCsv, 'csv', 'raw');

    const filtered = applyTransform(table, { kind: 'filter', expression: 'y >= 4 and x < 100' });
    expect(filtered.rowCount).toBe(3);
    expect(filtered.sourceRowIndices).toEqual([1, 2, 3]);
    expect(Array.from((getColumn(filtered, 'x') as NumericColumn).values)).toEqual([20, 30, 40]);

    // Outlier removal using zscore(x)
    const noOutlier = applyTransform(table, { kind: 'filter', expression: 'abs(zscore(x)) < 1.5' });
    expect(noOutlier.rowCount).toBe(4);
    expect(Array.from((getColumn(noOutlier, 'x') as NumericColumn).values)).toEqual([10, 20, 30, 40]);
  });

  it('sample delegates deterministically to applySampling', () => {
    const table = parseTabularText(sampleCsv, 'csv', 'raw');
    const s1 = applyTransform(table, { kind: 'sample', count: 3, seed: 11 });
    const s2 = applyTransform(table, { kind: 'sample', count: 3, seed: 11 });
    expect(s1.rowCount).toBe(3);
    expect(s1.sourceRowIndices).toEqual(s2.sourceRowIndices);
  });

  it('addColumn evaluates expression per row, appends or replaces NumericColumn immutably', () => {
    const table = parseTabularText(sampleCsv, 'csv', 'raw');
    const derived = applyTransform(table, {
      kind: 'addColumn',
      columnName: 'ratio',
      expression: 'x / y',
    });

    expect(table.columns).toHaveLength(3);
    expect(derived.columns).toHaveLength(4);
    const ratio = getColumn(derived, 'ratio') as NumericColumn;
    expect(ratio.type).toBe('number');
    expect(Array.from(ratio.values)).toEqual([5, 5, 5, 5, 100]);

    const replaced = applyTransform(derived, {
      kind: 'addColumn',
      columnName: 'ratio',
      expression: 'y * 2',
    });
    expect(replaced.columns).toHaveLength(4);
    expect(Array.from((getColumn(replaced, 'ratio') as NumericColumn).values)).toEqual([4, 8, 12, 16, 20]);
    expect(Array.from((getColumn(derived, 'ratio') as NumericColumn).values)).toEqual([5, 5, 5, 5, 100]);
  });

  it('groupBy aggregates with mean, sum, count, median, min, max', () => {
    const table = parseTabularText(sampleCsv, 'csv', 'raw');

    const byMean = applyTransform(table, {
      kind: 'groupBy',
      groupColumn: 'group',
      valueColumn: 'y',
      agg: 'mean',
    });
    expect(byMean.rowCount).toBe(2);
    expect((getColumn(byMean, 'group') as StringColumn).values).toEqual(['A', 'B']);
    expect(Array.from((getColumn(byMean, 'mean_y') as NumericColumn).values)).toEqual([3, 8]);

    const bySum = applyTransform(table, {
      kind: 'groupBy',
      groupColumn: 'group',
      valueColumn: 'y',
      agg: 'sum',
    });
    expect(Array.from((getColumn(bySum, 'sum_y') as NumericColumn).values)).toEqual([6, 24]);

    const byCount = applyTransform(table, {
      kind: 'groupBy',
      groupColumn: 'group',
      valueColumn: 'y',
      agg: 'count',
    });
    expect(Array.from((getColumn(byCount, 'count_y') as NumericColumn).values)).toEqual([2, 3]);

    const byMedian = applyTransform(table, {
      kind: 'groupBy',
      groupColumn: 'group',
      valueColumn: 'x',
      agg: 'median',
    });
    expect(Array.from((getColumn(byMedian, 'median_x') as NumericColumn).values)).toEqual([15, 40]);

    const byMin = applyTransform(table, {
      kind: 'groupBy',
      groupColumn: 'group',
      valueColumn: 'x',
      agg: 'min',
    });
    expect(Array.from((getColumn(byMin, 'min_x') as NumericColumn).values)).toEqual([10, 30]);

    const byMax = applyTransform(table, {
      kind: 'groupBy',
      groupColumn: 'group',
      valueColumn: 'x',
      agg: 'max',
    });
    expect(Array.from((getColumn(byMax, 'max_x') as NumericColumn).values)).toEqual([20, 1000]);
  });
});

describe('performance', () => {
  it('parses, stats, and samples 50,000 rows in under 300ms', () => {
    const lines = new Array<string>(50_001);
    lines[0] = 'id,x,y,cat';
    for (let i = 0; i < 50_000; i++) {
      lines[i + 1] = `${i},${(i * 1.5).toFixed(2)},${(i % 100) + 0.25},g${i % 5}`;
    }
    const bigCsv = lines.join('\n');

    const t0 = performance.now();
    const table = parseTabularText(bigCsv, 'csv', 'big');
    const stats = computeColumnStats(getColumn(table, 'x')!);
    const sampled = applySampling(table, { mode: 'random', count: 500, seed: 42 });
    const elapsed = performance.now() - t0;

    expect(table.rowCount).toBe(50_000);
    expect(stats.count).toBe(50_000);
    expect(sampled.rowCount).toBe(500);
    expect(elapsed).toBeLessThan(300);
  });
});
