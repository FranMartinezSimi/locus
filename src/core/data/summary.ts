// Plain-language (ES / EN) automatic dataset diagnostics for non-statisticians.
// Pure functions, strict TypeScript (zero `any`), zero DOM/React dependencies.

import type { ColumnTable, Language, NumericColumn, PlotType, StringColumn } from '../../domain/types';

export interface SuggestedChart {
  readonly plotType: PlotType;
  readonly xColumn?: string;
  readonly yColumn?: string;
  readonly label: string;
  readonly reason: string;
}

export interface DatasetSummary {
  readonly bullets: readonly string[];
  readonly outlierCount: number;
  readonly missingCells: number;
  readonly suggestedChart: SuggestedChart | null;
}

const ID_COL_RE = /^(id|idx|index|#|row|fila|nro|num)$/i;

function fmtNum(n: number, lang: Language): string {
  if (!Number.isFinite(n)) return String(n);
  if (Math.abs(n) >= 1000 && Number.isInteger(n)) {
    return n.toLocaleString(lang === 'en' ? 'en-US' : 'es-CL');
  }
  return Number(n.toFixed(2)).toString();
}

function sortedFinite(values: Float64Array): number[] {
  const arr: number[] = [];
  for (let i = 0; i < values.length; i += 1) {
    const v = values[i];
    if (Number.isFinite(v)) arr.push(v);
  }
  arr.sort((a, b) => a - b);
  return arr;
}

function linearQuantile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return Number.NaN;
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const frac = pos - lo;
  return sorted[lo] * (1 - frac) + sorted[hi] * frac;
}

function pairwiseCorr(a: Float64Array, b: Float64Array): { r: number; n: number } {
  const len = Math.min(a.length, b.length);
  let sumX = 0;
  let sumY = 0;
  let n = 0;
  for (let i = 0; i < len; i += 1) {
    const x = a[i];
    const y = b[i];
    if (Number.isFinite(x) && Number.isFinite(y)) {
      sumX += x;
      sumY += y;
      n += 1;
    }
  }
  if (n < 3) return { r: Number.NaN, n };
  const meanX = sumX / n;
  const meanY = sumY / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < len; i += 1) {
    const x = a[i];
    const y = b[i];
    if (Number.isFinite(x) && Number.isFinite(y)) {
      const dx = x - meanX;
      const dy = y - meanY;
      sxy += dx * dy;
      sxx += dx * dx;
      syy += dy * dy;
    }
  }
  const denom = Math.sqrt(sxx * syy);
  if (denom === 0) return { r: Number.NaN, n };
  return { r: sxy / denom, n };
}

export function summarizeTable(table: ColumnTable, lang: Language = 'es'): DatasetSummary {
  const isEn = lang === 'en';
  const bullets: string[] = [];
  const numCols: NumericColumn[] = [];
  const strCols: StringColumn[] = [];

  for (const col of table.columns) {
    if (col.type === 'number') numCols.push(col);
    else strCols.push(col);
  }

  if (table.rowCount === 0 || table.columns.length === 0) {
    return {
      bullets: [
        isEn
          ? 'This table has no rows yet. Paste or load a CSV/JSON to get started.'
          : 'La tabla no tiene filas todavía. Pega o carga un CSV/JSON para comenzar.',
      ],
      outlierCount: 0,
      missingCells: 0,
      suggestedChart: null,
    };
  }

  bullets.push(
    isEn
      ? `${table.rowCount} rows and ${table.columns.length} columns (${numCols.length} numeric).`
      : `${table.rowCount} filas y ${table.columns.length} columnas (${numCols.length} numéricas).`,
  );

  // 1. Missing values
  let missingCells = 0;
  const missingDetails: string[] = [];
  for (const col of table.columns) {
    if (col.nullCount > 0) {
      missingCells += col.nullCount;
      missingDetails.push(
        isEn
          ? `${col.nullCount === 1 ? '1 value' : `${col.nullCount} values`} in «${col.name}»`
          : `${col.nullCount === 1 ? '1 dato' : `${col.nullCount} datos`} en «${col.name}»`,
      );
    }
  }
  if (missingDetails.length > 0) {
    bullets.push(
      isEn
        ? `Missing data: ${missingDetails.slice(0, 3).join(', ')} (automatically omitted in calculations).`
        : `Faltan datos: ${missingDetails.slice(0, 3).join(', ')} (se omiten automáticamente en cálculos).`,
    );
  }

  // 2. Outliers via 1.5*IQR (or |z| > 2.5 if IQR == 0)
  let outlierCount = 0;
  let worstOutlier: { colName: string; row1Based: number; value: number; score: number; above: boolean } | null =
    null;

  const substantiveNumCols = numCols.filter((c) => !ID_COL_RE.test(c.name));
  const colsForOutliers = substantiveNumCols.length > 0 ? substantiveNumCols : numCols;

  for (const col of colsForOutliers) {
    const sorted = sortedFinite(col.values);
    if (sorted.length < 4) continue;
    const q1 = linearQuantile(sorted, 0.25);
    const q3 = linearQuantile(sorted, 0.75);
    const iqr = q3 - q1;
    const med = linearQuantile(sorted, 0.5);

    if (iqr > 0) {
      const low = q1 - 1.5 * iqr;
      const high = q3 + 1.5 * iqr;
      for (let i = 0; i < col.values.length; i += 1) {
        const v = col.values[i];
        if (!Number.isFinite(v)) continue;
        if (v < low || v > high) {
          outlierCount += 1;
          const dist = v > high ? (v - high) / iqr : (low - v) / iqr;
          if (!worstOutlier || dist > worstOutlier.score) {
            worstOutlier = {
              colName: col.name,
              row1Based: (table.sourceRowIndices?.[i] ?? i) + 1,
              value: v,
              score: dist,
              above: v > med,
            };
          }
        }
      }
    } else {
      // Fallback: Z-score when IQR is 0 (e.g. mostly constant column with 1 spike)
      let sum = 0;
      for (const v of sorted) sum += v;
      const mean = sum / sorted.length;
      let ss = 0;
      for (const v of sorted) ss += (v - mean) ** 2;
      const std = Math.sqrt(ss / (sorted.length - 1));
      if (std > 0) {
        for (let i = 0; i < col.values.length; i += 1) {
          const v = col.values[i];
          if (!Number.isFinite(v)) continue;
          const z = Math.abs((v - mean) / std);
          if (z > 2.5) {
            outlierCount += 1;
            if (!worstOutlier || z > worstOutlier.score) {
              worstOutlier = {
                colName: col.name,
                row1Based: (table.sourceRowIndices?.[i] ?? i) + 1,
                value: v,
                score: z,
                above: v > mean,
              };
            }
          }
        }
      }
    }
  }

  if (worstOutlier) {
    if (isEn) {
      const dir = worstOutlier.above ? 'above' : 'below';
      const extra = outlierCount > 1 ? ` (+${outlierCount - 1} more)` : '';
      bullets.push(
        `Outlier in «${worstOutlier.colName}»: row #${worstOutlier.row1Based} (${fmtNum(worstOutlier.value, lang)}), far ${dir} the usual range${extra}.`,
      );
    } else {
      const dir = worstOutlier.above ? 'por encima' : 'por debajo';
      const extra = outlierCount > 1 ? ` (+${outlierCount - 1} más)` : '';
      bullets.push(
        `Valor atípico en «${worstOutlier.colName}»: fila #${worstOutlier.row1Based} (${fmtNum(worstOutlier.value, lang)}), muy ${dir} del rango habitual${extra}.`,
      );
    }
  }

  // 3. Strongest pairwise correlation among substantive numeric columns
  let bestCorr: { x: string; y: string; r: number } | null = null;
  for (let i = 0; i < substantiveNumCols.length; i += 1) {
    for (let j = i + 1; j < substantiveNumCols.length; j += 1) {
      const { r } = pairwiseCorr(substantiveNumCols[i].values, substantiveNumCols[j].values);
      if (Number.isFinite(r) && (!bestCorr || Math.abs(r) > Math.abs(bestCorr.r))) {
        bestCorr = { x: substantiveNumCols[i].name, y: substantiveNumCols[j].name, r };
      }
    }
  }

  if (bestCorr && Math.abs(bestCorr.r) >= 0.55) {
    if (isEn) {
      const strength = Math.abs(bestCorr.r) >= 0.8 ? 'strong' : 'moderate';
      const direction = bestCorr.r > 0 ? 'move together' : 'move in opposite directions';
      bullets.push(
        `«${bestCorr.x}» and «${bestCorr.y}» ${direction} (${strength} relationship, r = ${bestCorr.r.toFixed(2)}).`,
      );
    } else {
      const strength = Math.abs(bestCorr.r) >= 0.8 ? 'fuerte' : 'moderada';
      const direction =
        bestCorr.r > 0 ? 'suben casi juntos' : 'se mueven en sentido opuesto';
      bullets.push(
        `«${bestCorr.x}» y «${bestCorr.y}» ${direction} (relación ${strength}, r = ${bestCorr.r.toFixed(2)}).`,
      );
    }
  }

  // 4. Suggested 1-click chart
  let suggestedChart: SuggestedChart | null = null;
  if (bestCorr && Math.abs(bestCorr.r) >= 0.55) {
    suggestedChart = {
      plotType: 'scatter',
      xColumn: bestCorr.x,
      yColumn: bestCorr.y,
      label: isEn
        ? `Plot ${bestCorr.y} vs ${bestCorr.x}`
        : `Graficar ${bestCorr.y} vs ${bestCorr.x}`,
      reason: isEn
        ? `Linear relationship detected (r = ${bestCorr.r.toFixed(2)})`
        : `Relación lineal detectada (r = ${bestCorr.r.toFixed(2)})`,
    };
  } else if (strCols.length > 0 && substantiveNumCols.length > 0) {
    suggestedChart = {
      plotType: 'bar',
      xColumn: strCols[0].name,
      yColumn: substantiveNumCols[0].name,
      label: isEn
        ? `Compare ${substantiveNumCols[0].name} by ${strCols[0].name}`
        : `Comparar ${substantiveNumCols[0].name} por ${strCols[0].name}`,
      reason: isEn
        ? 'Categorical column + numeric metric'
        : 'Columna categórica + métrica numérica',
    };
  } else if (substantiveNumCols.length > 0) {
    suggestedChart = {
      plotType: 'distribution',
      yColumn: substantiveNumCols[0].name,
      label: isEn
        ? `View distribution of ${substantiveNumCols[0].name}`
        : `Ver distribución de ${substantiveNumCols[0].name}`,
      reason: isEn
        ? 'Explore value shape and spread'
        : 'Explorar forma y dispersión de los valores',
    };
  }

  return {
    bullets,
    outlierCount,
    missingCells,
    suggestedChart,
  };
}
