// Boundary-disciplined tabular parser for CSV, TSV, and JSON.
// Infers NumericColumn (Float64Array) vs StringColumn with exact nullCount.

import type {
  ColumnTable,
  DataColumn,
  NumericColumn,
  StringColumn,
} from '../../domain/types';

const CHAR_QUOTE = 34; // "
const CHAR_LF = 10; // \n
const CHAR_CR = 13; // \r
const CHAR_COMMA = 44; // ,
const CHAR_TAB = 9; // \t

function isMissingString(trimmed: string): boolean {
  if (trimmed.length === 0) {
    return true;
  }
  const lower = trimmed.toLowerCase();
  return lower === 'na' || lower === 'n/a' || lower === 'null' || lower === 'nan';
}

function normalizeHeaders(rawHeaders: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return rawHeaders.map((raw, idx) => {
    const base = raw.trim().length > 0 ? raw.trim() : `col_${idx + 1}`;
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count === 0 ? base : `${base}_${count + 1}`;
  });
}

function isEmptyRow(row: readonly string[]): boolean {
  return row.length === 0 || (row.length === 1 && row[0].trim().length === 0);
}

/**
 * Character-by-character RFC 4180 parser for CSV/TSV.
 * Handles quoted fields, escaped quotes (""), embedded delimiters/newlines,
 * CRLF/LF/CR line endings, empty lines, and unclosed quotes gracefully.
 */
function parseDelimitedRows(text: string, delimiterCode: number): string[][] {
  const len = text.length;
  const rows: string[][] = [];
  let row: string[] = [];
  let i = 0;

  while (i < len) {
    let field: string;

    if (text.charCodeAt(i) === CHAR_QUOTE) {
      i++; // skip opening quote
      let start = i;
      let chunks: string[] | null = null;

      while (i < len) {
        if (text.charCodeAt(i) === CHAR_QUOTE) {
          if (i + 1 < len && text.charCodeAt(i + 1) === CHAR_QUOTE) {
            if (chunks === null) {
              chunks = [];
            }
            chunks.push(text.slice(start, i));
            chunks.push('"');
            i += 2;
            start = i;
          } else {
            break;
          }
        } else {
          i++;
        }
      }

      if (chunks !== null) {
        chunks.push(text.slice(start, i));
        field = chunks.join('');
      } else {
        field = text.slice(start, i);
      }

      if (i < len && text.charCodeAt(i) === CHAR_QUOTE) {
        i++; // skip closing quote
      }

      // Advance to next delimiter or newline
      while (i < len) {
        const c = text.charCodeAt(i);
        if (c === delimiterCode || c === CHAR_LF || c === CHAR_CR) {
          break;
        }
        i++;
      }
    } else {
      const start = i;
      while (i < len) {
        const c = text.charCodeAt(i);
        if (c === delimiterCode || c === CHAR_LF || c === CHAR_CR) {
          break;
        }
        i++;
      }
      field = text.slice(start, i);
    }

    row.push(field);

    if (i < len) {
      const sep = text.charCodeAt(i);
      if (sep === delimiterCode) {
        i++;
        if (i === len) {
          row.push('');
        }
      } else if (sep === CHAR_CR) {
        i++;
        if (i < len && text.charCodeAt(i) === CHAR_LF) {
          i++;
        }
        if (!isEmptyRow(row)) {
          rows.push(row);
        }
        row = [];
      } else if (sep === CHAR_LF) {
        i++;
        if (!isEmptyRow(row)) {
          rows.push(row);
        }
        row = [];
      }
    }
  }

  if (!isEmptyRow(row)) {
    rows.push(row);
  }

  return rows;
}

function buildColumnFromStrings(
  colName: string,
  rows: readonly (readonly string[])[],
  colIdx: number,
  startRow: number,
): DataColumn {
  const rowCount = rows.length - startRow;
  let hasValidValue = false;
  let allNumeric = true;

  for (let r = 0; r < rowCount; r++) {
    const raw = rows[startRow + r][colIdx] ?? '';
    const trimmed = raw.trim();
    if (isMissingString(trimmed)) {
      continue;
    }
    hasValidValue = true;
    const num = Number(trimmed);
    if (!Number.isFinite(num)) {
      allNumeric = false;
      break;
    }
  }

  if (hasValidValue && allNumeric) {
    const values = new Float64Array(rowCount);
    let nullCount = 0;
    for (let r = 0; r < rowCount; r++) {
      const raw = rows[startRow + r][colIdx] ?? '';
      const trimmed = raw.trim();
      if (isMissingString(trimmed)) {
        values[r] = Number.NaN;
        nullCount++;
      } else {
        values[r] = Number(trimmed);
      }
    }
    const col: NumericColumn = {
      name: colName,
      type: 'number',
      values,
      nullCount,
    };
    return col;
  }

  const values = new Array<string | null>(rowCount);
  let nullCount = 0;
  for (let r = 0; r < rowCount; r++) {
    const raw = rows[startRow + r][colIdx] ?? '';
    const trimmed = raw.trim();
    if (isMissingString(trimmed)) {
      values[r] = null;
      nullCount++;
    } else {
      values[r] = trimmed;
    }
  }
  const col: StringColumn = {
    name: colName,
    type: 'string',
    values,
    nullCount,
  };
  return col;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseJsonTable(rawText: string, name: string): ColumnTable {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { name, rowCount: 0, columns: [] };
  }

  if (!Array.isArray(parsed) || parsed.length === 0) {
    return { name, rowCount: 0, columns: [] };
  }

  const records: Record<string, unknown>[] = [];
  const keySet = new Set<string>();
  for (const item of parsed) {
    if (isPlainRecord(item)) {
      records.push(item);
      for (const k of Object.keys(item)) {
        keySet.add(k);
      }
    }
  }

  if (records.length === 0 || keySet.size === 0) {
    return { name, rowCount: 0, columns: [] };
  }

  const keys = Array.from(keySet);
  const rowCount = records.length;
  const columns: DataColumn[] = keys.map((key) => {
    let hasValidValue = false;
    let allNumeric = true;

    for (let r = 0; r < rowCount; r++) {
      const val = records[r][key];
      if (val === null || val === undefined) {
        continue;
      }
      if (typeof val === 'number') {
        if (Number.isFinite(val)) {
          hasValidValue = true;
        }
        continue;
      }
      if (typeof val === 'string') {
        const trimmed = val.trim();
        if (isMissingString(trimmed)) {
          continue;
        }
        hasValidValue = true;
        if (!Number.isFinite(Number(trimmed))) {
          allNumeric = false;
          break;
        }
        continue;
      }
      hasValidValue = true;
      allNumeric = false;
      break;
    }

    if (hasValidValue && allNumeric) {
      const values = new Float64Array(rowCount);
      let nullCount = 0;
      for (let r = 0; r < rowCount; r++) {
        const val = records[r][key];
        if (val === null || val === undefined) {
          values[r] = Number.NaN;
          nullCount++;
        } else if (typeof val === 'number') {
          if (Number.isFinite(val)) {
            values[r] = val;
          } else {
            values[r] = Number.NaN;
            nullCount++;
          }
        } else {
          const trimmed = String(val).trim();
          if (isMissingString(trimmed)) {
            values[r] = Number.NaN;
            nullCount++;
          } else {
            values[r] = Number(trimmed);
          }
        }
      }
      return { name: key, type: 'number', values, nullCount };
    }

    const values = new Array<string | null>(rowCount);
    let nullCount = 0;
    for (let r = 0; r < rowCount; r++) {
      const val = records[r][key];
      if (val === null || val === undefined) {
        values[r] = null;
        nullCount++;
      } else if (typeof val === 'number' && !Number.isFinite(val)) {
        values[r] = null;
        nullCount++;
      } else {
        const trimmed = String(val).trim();
        if (isMissingString(trimmed)) {
          values[r] = null;
          nullCount++;
        } else {
          values[r] = trimmed;
        }
      }
    }
    return { name: key, type: 'string', values, nullCount };
  });

  return { name, rowCount, columns };
}

/**
 * Parses CSV, TSV, or JSON text into an immutable ColumnTable.
 * Never throws on empty or malformed input; returns an empty ColumnTable instead.
 */
export function parseTabularText(
  rawText: string,
  format: 'csv' | 'tsv' | 'json',
  name: string,
): ColumnTable {
  const cleaned = rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText;
  if (cleaned.trim().length === 0) {
    return { name, rowCount: 0, columns: [] };
  }

  if (format === 'json') {
    return parseJsonTable(cleaned, name);
  }

  const delimiterCode = format === 'tsv' ? CHAR_TAB : CHAR_COMMA;
  const rows = parseDelimitedRows(cleaned, delimiterCode);
  if (rows.length === 0) {
    return { name, rowCount: 0, columns: [] };
  }

  const headers = normalizeHeaders(rows[0]);
  const rowCount = Math.max(0, rows.length - 1);
  const columns: DataColumn[] = headers.map((header, idx) =>
    buildColumnFromStrings(header, rows, idx, 1),
  );

  return { name, rowCount, columns };
}
