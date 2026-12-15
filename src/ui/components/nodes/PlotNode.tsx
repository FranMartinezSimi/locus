import React, { useMemo, useRef } from 'react';
import { BarChart3, Download, Image as ImageIcon } from 'lucide-react';
import type {
  ColumnTable,
  DistributionValue,
  FunctionValue,
  IntegralValue,
  PlotNodeData,
  PlotType,
  Point2D,
  RegressionValue,
  ScalarValue,
} from '../../../domain/types';
import { getColumnByName, getNumericColumns } from '../../../core/data';
import type { TKey } from '../../../core/i18n';
import { useBoardStore } from '../../../state/boardStore';
import { useT } from '../../useT';
import { NodeShell } from './NodeShell';

export interface PlotNodeProps {
  readonly node: PlotNodeData;
  readonly selected: boolean;
  readonly onStartConnect: (
    fromNodeId: string,
    e: React.PointerEvent,
    portSide?: 'in' | 'out',
  ) => void;
  readonly onEndConnect: (toNodeId: string, portSide?: 'in' | 'out') => void;
}

interface UpstreamPlotData {
  readonly tables: readonly ColumnTable[];
  readonly functions: readonly FunctionValue[];
  readonly regressions: readonly RegressionValue[];
  readonly integrals: readonly IntegralValue[];
  readonly distributions: readonly DistributionValue[];
  readonly scalars: Readonly<Record<string, ScalarValue>>;
}

const PLOT_TYPES: ReadonlyArray<{ readonly id: PlotType; readonly labelKey: TKey }> = [
  { id: 'curve', labelKey: 'plot.curve' },
  { id: 'scatter', labelKey: 'plot.scatter' },
  { id: 'distribution', labelKey: 'plot.distribution' },
  { id: 'bar', labelKey: 'plot.bar' },
  { id: 'boxplot', labelKey: 'plot.boxplot' },
];

const SVG_W = 420;
const SVG_H = 240;
const PAD = { top: 18, right: 18, bottom: 32, left: 54 };
const PLOT_W = SVG_W - PAD.left - PAD.right;
const PLOT_H = SVG_H - PAD.top - PAD.bottom;

function computeBadgeWidth(text: string): number {
  return Math.max(120, Math.ceil(text.length * 5.8 + 16));
}

function niceTicks(min: number, max: number, count = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return [0, 1];
  }
  if (Math.abs(max - min) < 1e-12) {
    return [min - 1, min, min + 1];
  }
  const range = max - min;
  const roughStep = range / Math.max(2, count - 1);
  const mag = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const norm = roughStep / mag;
  const niceNorm = norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10;
  const step = niceNorm * mag;
  const start = Math.ceil(min / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= max + step * 1e-6 && ticks.length < 12; v += step) {
    ticks.push(Math.abs(v) < 1e-12 ? 0 : Number(v.toPrecision(10)));
  }
  return ticks.length > 0 ? ticks : [min, max];
}

function fmtTick(v: number): string {
  if (!Number.isFinite(v)) {
    return '';
  }
  const abs = Math.abs(v);
  if (abs >= 10000 || (abs > 0 && abs < 0.001)) {
    return v.toExponential(1);
  }
  return Number(v.toFixed(2)).toString();
}

function safeRange(min: number, max: number, padRatio = 0.08): [number, number] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return [-5, 5];
  }
  if (Math.abs(max - min) < 1e-9) {
    const delta = Math.abs(min) > 1 ? Math.abs(min) * 0.1 : 1;
    return [min - delta, max + delta];
  }
  const pad = (max - min) * padRatio;
  return [min - pad, max + pad];
}

function buildPolylineSegments(
  fn: (x: number) => number,
  xMin: number,
  xMax: number,
  steps: number,
  yClampMin: number,
  yClampMax: number,
): Point2D[][] {
  const segments: Point2D[][] = [];
  let current: Point2D[] = [];
  const dx = (xMax - xMin) / steps;
  const ySpan = Math.max(1e-6, yClampMax - yClampMin);
  const lo = yClampMin - ySpan * 2;
  const hi = yClampMax + ySpan * 2;

  for (let i = 0; i <= steps; i += 1) {
    const x = xMin + i * dx;
    let y = Number.NaN;
    try {
      y = fn(x);
    } catch {
      y = Number.NaN;
    }
    if (Number.isFinite(y) && y >= lo && y <= hi) {
      current.push({ x, y });
    } else if (current.length > 0) {
      segments.push(current);
      current = [];
    }
  }
  if (current.length > 0) {
    segments.push(current);
  }
  return segments;
}

function pointsToSvgPath(
  pts: readonly Point2D[],
  toX: (x: number) => number,
  toY: (y: number) => number,
): string {
  if (pts.length === 0) {
    return '';
  }
  return pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${toX(p.x).toFixed(2)},${toY(p.y).toFixed(2)}`)
    .join(' ');
}

function quantile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) {
    return Number.NaN;
  }
  if (sorted.length === 1) {
    return sorted[0];
  }
  const idx = p * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  const frac = idx - lo;
  return sorted[lo] * (1 - frac) + sorted[hi] * frac;
}

function resolveSvgCssVars(svgEl: SVGSVGElement): string {
  const computed = getComputedStyle(svgEl);
  const clone = svgEl.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(SVG_W));
  clone.setAttribute('height', String(SVG_H));

  let markup = new XMLSerializer().serializeToString(clone);
  markup = markup.replace(/var\((--[a-zA-Z0-9-]+)\)/g, (_m, varName: string) => {
    const val = computed.getPropertyValue(varName).trim();
    return val || '#52525B';
  });
  return markup;
}

function triggerDownload(url: string, filename: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

function slugify(title: string): string {
  return (
    title
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'grafico'
  );
}

export function PlotNode({
  node,
  selected,
  onStartConnect,
  onEndConnect,
}: PlotNodeProps): React.JSX.Element {
  const updateNode = useBoardStore((s) => s.updateNode);
  const edges = useBoardStore((s) => s.doc.edges);
  const results = useBoardStore((s) => s.evaluation.results);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const { t } = useT();

  const upstream = useMemo<UpstreamPlotData>(() => {
    const tables: ColumnTable[] = [];
    const functions: FunctionValue[] = [];
    const regressions: RegressionValue[] = [];
    const integrals: IntegralValue[] = [];
    const distributions: DistributionValue[] = [];
    const scalars: Record<string, ScalarValue> = {};

    for (const edge of edges) {
      if (edge.target !== node.id) {
        continue;
      }
      const res = results[edge.source];
      if (!res || res.status !== 'ok') {
        continue;
      }
      if (res.table) {
        tables.push(res.table);
      }
      for (const [key, val] of Object.entries(res.values)) {
        switch (val.kind) {
          case 'function':
            functions.push(val);
            break;
          case 'regression':
            regressions.push(val);
            break;
          case 'integral':
            integrals.push(val);
            break;
          case 'distribution':
            distributions.push(val);
            break;
          case 'scalar':
            scalars[val.name || key] = val;
            break;
          default:
            break;
        }
      }
    }
    return { tables, functions, regressions, integrals, distributions, scalars };
  }, [edges, results, node.id]);

  const primaryTable = upstream.tables[0];
  const allCols = useMemo(
    () => (primaryTable ? primaryTable.columns.map((c) => c.name) : []),
    [primaryTable],
  );
  const numericCols = useMemo(
    () => (primaryTable ? getNumericColumns(primaryTable).map((c) => c.name) : []),
    [primaryTable],
  );

  const effectiveXCol =
    node.xColumn && allCols.includes(node.xColumn)
      ? node.xColumn
      : numericCols[0] ?? allCols[0];
  const effectiveYCol =
    node.yColumn && allCols.includes(node.yColumn)
      ? node.yColumn
      : numericCols[1] ?? numericCols[0] ?? allCols[0];

  const handleExportSvg = (): void => {
    if (!svgRef.current) {
      return;
    }
    const markup = resolveSvgCssVars(svgRef.current);
    const blob = new Blob([markup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    triggerDownload(url, `${slugify(node.title)}.svg`);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExportPng = (): void => {
    if (!svgRef.current) {
      return;
    }
    const bgColor = getComputedStyle(svgRef.current).getPropertyValue('--bg-card').trim() || '#FFFFFF';
    const markup = resolveSvgCssVars(svgRef.current);
    const blob = new Blob([markup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const scale = 2;
      const canvas = document.createElement('canvas');
      canvas.width = SVG_W * scale;
      canvas.height = SVG_H * scale;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0, SVG_W, SVG_H);
        const pngUrl = canvas.toDataURL('image/png');
        triggerDownload(pngUrl, `${slugify(node.title)}.png`);
      }
      URL.revokeObjectURL(url);
    };
    img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  };

  const emptyHint = t('plot.empty');
  const plotSvgContent = useMemo(() => {
    switch (node.plotType) {
      case 'scatter':
        return renderScatterPlot(node, upstream, primaryTable, effectiveXCol, effectiveYCol, emptyHint);
      case 'curve':
        return renderCurvePlot(node, upstream, emptyHint);
      case 'distribution':
        return renderDistributionPlot(node, upstream, primaryTable, effectiveYCol ?? effectiveXCol, emptyHint);
      case 'bar':
        return renderBarPlot(primaryTable, effectiveXCol, effectiveYCol, emptyHint);
      case 'boxplot':
        return renderBoxplot(primaryTable, effectiveYCol ?? effectiveXCol, emptyHint);
    }
  }, [node, upstream, primaryTable, effectiveXCol, effectiveYCol, emptyHint]);

  const showTableSelectors =
    primaryTable !== undefined &&
    (node.plotType === 'scatter' ||
      node.plotType === 'bar' ||
      node.plotType === 'boxplot' ||
      (node.plotType === 'distribution' && upstream.distributions.length === 0));

  const showDomainInputs =
    node.plotType === 'curve' ||
    (node.plotType === 'distribution' && upstream.distributions.length > 0);

  return (
    <NodeShell
      node={node}
      selected={selected}
      onStartConnect={onStartConnect}
      onEndConnect={onEndConnect}
      icon={<BarChart3 size={13} />}
      headerExtra={
        <div
          onPointerDown={(e) => e.stopPropagation()}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}
        >
          <button
            type="button"
            title="Exportar SVG vectorial"
            onClick={handleExportSvg}
            style={exportBtnStyle}
          >
            <Download size={11} />
            SVG
          </button>
          <button
            type="button"
            title="Exportar PNG 2×"
            onClick={handleExportPng}
            style={exportBtnStyle}
          >
            <ImageIcon size={11} />
            PNG
          </button>
        </div>
      }
    >
      {/* Plot Type Pills & Compact Controls */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 6,
          padding: '7px 10px',
          borderBottom: '1px solid var(--border-subtle)',
          background: 'var(--bg-subtle)',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3 }}>
          {PLOT_TYPES.map((pt) => {
            const active = node.plotType === pt.id;
            return (
              <button
                key={pt.id}
                type="button"
                onClick={() =>
                  updateNode(node.id, (n) => (n.type === 'plot' ? { ...n, plotType: pt.id } : n))
                }
                style={{
                  fontSize: 10.5,
                  fontWeight: active ? 600 : 500,
                  padding: '2px 7px',
                  borderRadius: 999,
                  border: active ? '1px solid var(--accent)' : '1px solid var(--border-subtle)',
                  background: active ? 'var(--bg-pill-accent)' : 'var(--bg-card)',
                  color: active ? 'var(--accent)' : 'var(--text-secondary)',
                  cursor: 'pointer',
                  fontFamily: 'var(--font-sans)',
                }}
              >
                {t(pt.labelKey)}
              </button>
            );
          })}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, fontSize: 10.5 }}>
          {showTableSelectors && (
            <>
              {(node.plotType === 'scatter' || node.plotType === 'bar') && (
                <label style={inlineControlLabel}>
                  <span>X</span>
                  <select
                    value={effectiveXCol ?? ''}
                    onChange={(e) =>
                      updateNode(node.id, (n) =>
                        n.type === 'plot' ? { ...n, xColumn: e.target.value } : n,
                      )
                    }
                    style={compactSelectStyle}
                  >
                    {allCols.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label style={inlineControlLabel}>
                <span>{node.plotType === 'boxplot' || node.plotType === 'distribution' ? 'Col' : 'Y'}</span>
                <select
                  value={effectiveYCol ?? ''}
                  onChange={(e) =>
                    updateNode(node.id, (n) =>
                      n.type === 'plot' ? { ...n, yColumn: e.target.value } : n,
                    )
                  }
                  style={compactSelectStyle}
                >
                  {(numericCols.length > 0 ? numericCols : allCols).map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}

          {showDomainInputs && (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: 'var(--text-muted)' }}>
              <span>Dom</span>
              <input
                type="number"
                value={node.domain[0]}
                onChange={(e) => {
                  const lo = Number(e.target.value);
                  if (Number.isFinite(lo)) {
                    updateNode(node.id, (n) =>
                      n.type === 'plot' ? { ...n, domain: [lo, n.domain[1]] } : n,
                    );
                  }
                }}
                style={domainInputStyle}
              />
              <span>..</span>
              <input
                type="number"
                value={node.domain[1]}
                onChange={(e) => {
                  const hi = Number(e.target.value);
                  if (Number.isFinite(hi)) {
                    updateNode(node.id, (n) =>
                      n.type === 'plot' ? { ...n, domain: [n.domain[0], hi] } : n,
                    );
                  }
                }}
                style={domainInputStyle}
              />
            </div>
          )}

          {node.plotType === 'scatter' && upstream.regressions.length > 0 && (
            <label
              style={{
                ...inlineControlLabel,
                marginLeft: 'auto',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={node.showConfidenceBand}
                onChange={(e) =>
                  updateNode(node.id, (n) =>
                    n.type === 'plot' ? { ...n, showConfidenceBand: e.target.checked } : n,
                  )
                }
                style={{ accentColor: 'var(--accent)', margin: 0 }}
              />
              <span>IC 95%</span>
            </label>
          )}

          {node.plotType === 'curve' && upstream.functions.length > 0 && (
            <label
              style={{
                ...inlineControlLabel,
                marginLeft: 'auto',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={node.showDerivative}
                onChange={(e) =>
                  updateNode(node.id, (n) =>
                    n.type === 'plot' ? { ...n, showDerivative: e.target.checked } : n,
                  )
                }
                style={{ accentColor: 'var(--accent)', margin: 0 }}
              />
              <span>f&apos;(x)</span>
            </label>
          )}
        </div>
      </div>

      {/* Publication-grade SVG Viewport */}
      <div
        style={{
          padding: '8px 6px 6px',
          background: 'var(--bg-card)',
          borderBottomLeftRadius: 12,
          borderBottomRightRadius: 12,
        }}
      >
        <svg
          ref={svgRef}
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          style={{
            width: '100%',
            height: 'auto',
            display: 'block',
            overflow: 'visible',
          }}
        >
          {plotSvgContent}
        </svg>
      </div>
    </NodeShell>
  );
}

// ---------------------------------------------------------------------------
// Shared Axes & Gridlines
// ---------------------------------------------------------------------------

function AxesGrid({
  xMin,
  xMax,
  yMin,
  yMax,
  xLabel,
  yLabel,
  showZeroLines = false,
}: {
  readonly xMin: number;
  readonly xMax: number;
  readonly yMin: number;
  readonly yMax: number;
  readonly xLabel?: string;
  readonly yLabel?: string;
  readonly showZeroLines?: boolean;
}): React.JSX.Element {
  const xTicks = niceTicks(xMin, xMax, 5);
  const yTicks = niceTicks(yMin, yMax, 5);
  const toX = (x: number) => PAD.left + ((x - xMin) / (xMax - xMin)) * PLOT_W;
  const toY = (y: number) => PAD.top + PLOT_H - ((y - yMin) / (yMax - yMin)) * PLOT_H;

  return (
    <g>
      {/* Faint horizontal gridlines */}
      {yTicks.map((yt) => {
        const py = toY(yt);
        return (
          <g key={`y-${yt}`}>
            <line
              x1={PAD.left}
              y1={py}
              x2={PAD.left + PLOT_W}
              y2={py}
              stroke="var(--border-subtle)"
              strokeWidth={1}
              strokeDasharray="2 3"
            />
            <text
              x={PAD.left - 6}
              y={py + 3}
              textAnchor="end"
              fill="var(--text-muted)"
              fontSize={9.5}
              fontFamily="var(--font-mono)"
            >
              {fmtTick(yt)}
            </text>
          </g>
        );
      })}

      {/* X ticks */}
      {xTicks.map((xt) => {
        const px = toX(xt);
        return (
          <g key={`x-${xt}`}>
            <line
              x1={px}
              y1={PAD.top + PLOT_H}
              x2={px}
              y2={PAD.top + PLOT_H + 4}
              stroke="var(--border-strong)"
              strokeWidth={1}
            />
            <text
              x={px}
              y={PAD.top + PLOT_H + 15}
              textAnchor="middle"
              fill="var(--text-muted)"
              fontSize={9.5}
              fontFamily="var(--font-mono)"
            >
              {fmtTick(xt)}
            </text>
          </g>
        );
      })}

      {/* Zero reference axes for math curves */}
      {showZeroLines && xMin < 0 && xMax > 0 && (
        <line
          x1={toX(0)}
          y1={PAD.top}
          x2={toX(0)}
          y2={PAD.top + PLOT_H}
          stroke="var(--border-strong)"
          strokeWidth={1}
          opacity={0.7}
        />
      )}
      {showZeroLines && yMin < 0 && yMax > 0 && (
        <line
          x1={PAD.left}
          y1={toY(0)}
          x2={PAD.left + PLOT_W}
          y2={toY(0)}
          stroke="var(--border-strong)"
          strokeWidth={1}
          opacity={0.7}
        />
      )}

      {/* L-shaped clean axes */}
      <line
        x1={PAD.left}
        y1={PAD.top}
        x2={PAD.left}
        y2={PAD.top + PLOT_H}
        stroke="var(--border-strong)"
        strokeWidth={1.1}
      />
      <line
        x1={PAD.left}
        y1={PAD.top + PLOT_H}
        x2={PAD.left + PLOT_W}
        y2={PAD.top + PLOT_H}
        stroke="var(--border-strong)"
        strokeWidth={1.1}
      />

      {xLabel && (
        <text
          x={PAD.left + PLOT_W / 2}
          y={SVG_H - 4}
          textAnchor="middle"
          fill="var(--text-secondary)"
          fontSize={10}
          fontFamily="var(--font-sans)"
        >
          {xLabel}
        </text>
      )}
      {yLabel && (
        <text
          x={11}
          y={PAD.top + PLOT_H / 2}
          textAnchor="middle"
          fill="var(--text-secondary)"
          fontSize={10}
          fontFamily="var(--font-sans)"
          transform={`rotate(-90 11 ${PAD.top + PLOT_H / 2})`}
        >
          {yLabel}
        </text>
      )}
    </g>
  );
}

function EmptyPlotMessage({ text }: { readonly text: string }): React.JSX.Element {
  return (
    <g>
      <rect
        x={PAD.left}
        y={PAD.top}
        width={PLOT_W}
        height={PLOT_H}
        rx={8}
        fill="var(--bg-subtle)"
        stroke="var(--border-subtle)"
        strokeDasharray="4 4"
      />
      <text
        x={PAD.left + PLOT_W / 2}
        y={PAD.top + PLOT_H / 2 + 4}
        textAnchor="middle"
        fill="var(--text-muted)"
        fontSize={11.5}
        fontFamily="var(--font-sans)"
      >
        {text}
      </text>
    </g>
  );
}

// ---------------------------------------------------------------------------
// 1. Scatter + OLS Regression + Exact Student-t 95% CI Band
// ---------------------------------------------------------------------------

function renderScatterPlot(
  node: PlotNodeData,
  upstream: UpstreamPlotData,
  table: ColumnTable | undefined,
  xColName: string | undefined,
  yColName: string | undefined,
  emptyHint: string,
): React.JSX.Element {
  const reg = upstream.regressions[0];
  let points: Point2D[] = [];
  let xLabel = xColName;
  let yLabel = yColName;

  if (table && xColName && yColName) {
    const xCol = getColumnByName(table, xColName);
    const yCol = getColumnByName(table, yColName);
    if (xCol?.type === 'number' && yCol?.type === 'number') {
      const len = Math.min(xCol.values.length, yCol.values.length);
      for (let i = 0; i < len; i += 1) {
        const xv = xCol.values[i];
        const yv = yCol.values[i];
        if (Number.isFinite(xv) && Number.isFinite(yv)) {
          points.push({ x: xv, y: yv });
        }
      }
    }
  }

  if (points.length === 0 && reg) {
    points = [...reg.points];
    xLabel = reg.xLabel;
    yLabel = reg.yLabel;
  }

  if (points.length === 0) {
    return <EmptyPlotMessage text={emptyHint} />;
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  const [xMin, xMax] = safeRange(minX, maxX, 0.08);
  const [yMin, yMax] = safeRange(minY, maxY, 0.12);
  const toX = (x: number) => PAD.left + ((x - xMin) / (xMax - xMin)) * PLOT_W;
  const toY = (y: number) => PAD.top + PLOT_H - ((y - yMin) / (yMax - yMin)) * PLOT_H;

  let ciPolygon = '';
  let regLinePath = '';
  if (reg) {
    const steps = 60;
    const upperPts: string[] = [];
    const lowerPts: string[] = [];
    const linePts: Point2D[] = [];
    for (let i = 0; i <= steps; i += 1) {
      const x = minX + (i / steps) * (maxX - minX);
      const yHat = reg.predict(x);
      linePts.push({ x, y: yHat });
      if (node.showConfidenceBand) {
        const hw = reg.ci95HalfWidth(x);
        if (Number.isFinite(hw)) {
          upperPts.push(`${toX(x).toFixed(2)},${toY(yHat + hw).toFixed(2)}`);
          lowerPts.unshift(`${toX(x).toFixed(2)},${toY(yHat - hw).toFixed(2)}`);
        }
      }
    }
    regLinePath = pointsToSvgPath(linePts, toX, toY);
    if (upperPts.length > 1) {
      ciPolygon = [...upperPts, ...lowerPts].join(' ');
    }
  }

  return (
    <g>
      <AxesGrid xMin={xMin} xMax={xMax} yMin={yMin} yMax={yMax} xLabel={xLabel} yLabel={yLabel} />

      {/* 95% Student-t CI shaded band */}
      {ciPolygon && (
        <polygon points={ciPolygon} fill="var(--accent)" opacity={0.14} />
      )}

      {/* Regression line */}
      {regLinePath && (
        <path d={regLinePath} fill="none" stroke="var(--accent)" strokeWidth={2} />
      )}

      {/* Scatter points */}
      {points.map((p, idx) => (
        <circle
          key={idx}
          cx={toX(p.x)}
          cy={toY(p.y)}
          r={3.2}
          fill="var(--accent)"
          fillOpacity={0.78}
          stroke="var(--bg-card)"
          strokeWidth={1}
        />
      ))}

      {/* Crisp R² & CI badge */}
      {reg && (() => {
        const badgeText = node.showConfidenceBand
          ? `R²=${reg.r2.toFixed(3)} · IC 95% (t, n=${reg.n})`
          : `R² = ${reg.r2.toFixed(3)}`;
        const badgeW = computeBadgeWidth(badgeText);
        return (
          <g transform={`translate(${PAD.left + 8}, ${PAD.top + 4})`}>
            <rect
              x={0}
              y={0}
              width={badgeW}
              height={19}
              rx={5}
              fill="var(--bg-card)"
              fillOpacity={0.9}
              stroke="var(--border-subtle)"
            />
            <text
              x={7}
              y={13}
              fill="var(--text-primary)"
              fontSize={9.5}
              fontFamily="var(--font-mono)"
              fontWeight={600}
            >
              {badgeText}
            </text>
          </g>
        );
      })()}
    </g>
  );
}

// ---------------------------------------------------------------------------
// 2. Pure Mathematical Curve + Derivative + Integral Area + Tangent Line
// ---------------------------------------------------------------------------

function renderCurvePlot(
  node: PlotNodeData,
  upstream: UpstreamPlotData,
  emptyHint: string,
): React.JSX.Element {
  if (upstream.functions.length === 0) {
    return <EmptyPlotMessage text={emptyHint} />;
  }

  const xMin = Math.min(node.domain[0], node.domain[1]);
  const xMax = Math.max(node.domain[0], node.domain[1]);
  if (Math.abs(xMax - xMin) < 1e-9) {
    return <EmptyPlotMessage text="Dominio [min, max] inválido" />;
  }

  // Primary function (first non-derivative function, or first function)
  const primaryFn =
    upstream.functions.find((f) => !f.name.startsWith('df') && !f.name.endsWith("'")) ??
    upstream.functions[0];

  // Sample to determine clean Y bounds
  const sampleCount = 160;
  const ys: number[] = [];
  for (let i = 0; i <= sampleCount; i += 1) {
    const x = xMin + (i / sampleCount) * (xMax - xMin);
    try {
      const y = primaryFn.fn(x);
      if (Number.isFinite(y) && Math.abs(y) < 1e6) {
        ys.push(y);
      }
    } catch {
      // ignore domain singularities
    }
    if (node.showDerivative && primaryFn.derivativeFn) {
      try {
        const dy = primaryFn.derivativeFn(x);
        if (Number.isFinite(dy) && Math.abs(dy) < 1e6) {
          ys.push(dy);
        }
      } catch {
        // ignore
      }
    }
  }

  const rawYMin = ys.length > 0 ? Math.min(...ys, 0) : -5;
  const rawYMax = ys.length > 0 ? Math.max(...ys, 0) : 5;
  const [yMin, yMax] = safeRange(rawYMin, rawYMax, 0.12);

  const toX = (x: number) => PAD.left + ((x - xMin) / (xMax - xMin)) * PLOT_W;
  const toY = (y: number) => PAD.top + PLOT_H - ((y - yMin) / (yMax - yMin)) * PLOT_H;

  const primarySegments = buildPolylineSegments(primaryFn.fn, xMin, xMax, 200, yMin, yMax);

  // Derivative segments (either primaryFn.derivativeFn or explicit df function)
  const explicitDeriv = upstream.functions.find(
    (f) => f !== primaryFn && (f.name === 'df' || f.name.startsWith('d') || f.name.endsWith("'")),
  );
  const derivFn = explicitDeriv?.fn ?? primaryFn.derivativeFn;
  const derivSegments =
    node.showDerivative && derivFn
      ? buildPolylineSegments(derivFn, xMin, xMax, 180, yMin, yMax)
      : [];

  // Definite integral shaded polygon
  const integral = upstream.integrals[0];
  let integralPath = '';
  if (integral) {
    const a = Math.max(xMin, Math.min(integral.a, integral.b));
    const b = Math.min(xMax, Math.max(integral.a, integral.b));
    if (b > a) {
      const steps = 80;
      const pts: string[] = [];
      const baseY = toY(Math.max(yMin, Math.min(yMax, 0)));
      pts.push(`M${toX(a).toFixed(2)},${baseY.toFixed(2)}`);
      for (let i = 0; i <= steps; i += 1) {
        const x = a + (i / steps) * (b - a);
        const y = integral.fn(x);
        if (Number.isFinite(y)) {
          const clampedY = Math.max(yMin, Math.min(yMax, y));
          pts.push(`L${toX(x).toFixed(2)},${toY(clampedY).toFixed(2)}`);
        }
      }
      pts.push(`L${toX(b).toFixed(2)},${baseY.toFixed(2)} Z`);
      integralPath = pts.join(' ');
    }
  }

  // Tangent / gradient line at tangentAtVar (e.g. x0)
  const tangentVarName = node.tangentAtVar ?? (upstream.scalars['x0'] ? 'x0' : undefined);
  const x0Val = tangentVarName ? upstream.scalars[tangentVarName]?.value : undefined;
  let tangentInfo:
    | {
        readonly x0: number;
        readonly y0: number;
        readonly slope: number;
        readonly x1: number;
        readonly y1: number;
        readonly x2: number;
        readonly y2: number;
      }
    | undefined;

  if (x0Val !== undefined && Number.isFinite(x0Val) && x0Val >= xMin && x0Val <= xMax) {
    const y0 = primaryFn.fn(x0Val);
    const slope = derivFn
      ? derivFn(x0Val)
      : (primaryFn.fn(x0Val + 1e-4) - primaryFn.fn(x0Val - 1e-4)) / 2e-4;
    if (Number.isFinite(y0) && Number.isFinite(slope)) {
      const span = (xMax - xMin) * 0.22;
      const x1 = Math.max(xMin, x0Val - span);
      const x2 = Math.min(xMax, x0Val + span);
      tangentInfo = {
        x0: x0Val,
        y0,
        slope,
        x1,
        y1: y0 + slope * (x1 - x0Val),
        x2,
        y2: y0 + slope * (x2 - x0Val),
      };
    }
  }

  return (
    <g>
      <AxesGrid xMin={xMin} xMax={xMax} yMin={yMin} yMax={yMax} showZeroLines />

      <defs>
        <clipPath id={`clip-${node.id}`}>
          <rect x={PAD.left} y={PAD.top} width={PLOT_W} height={PLOT_H} />
        </clipPath>
      </defs>

      <g clipPath={`url(#clip-${node.id})`}>
        {/* Definite integral shaded area */}
        {integralPath && <path d={integralPath} fill="var(--accent)" opacity={0.16} />}

        {/* Derivative curve (dashed) */}
        {derivSegments.map((seg, i) => (
          <path
            key={`d-${i}`}
            d={pointsToSvgPath(seg, toX, toY)}
            fill="none"
            stroke="var(--text-secondary)"
            strokeWidth={1.5}
            strokeDasharray="5 4"
            opacity={0.75}
          />
        ))}

        {/* Primary function curve */}
        {primarySegments.map((seg, i) => (
          <path
            key={`f-${i}`}
            d={pointsToSvgPath(seg, toX, toY)}
            fill="none"
            stroke="var(--accent)"
            strokeWidth={2.2}
          />
        ))}

        {/* Tangent line & point at x0 */}
        {tangentInfo && (
          <g>
            <line
              x1={toX(tangentInfo.x1)}
              y1={toY(tangentInfo.y1)}
              x2={toX(tangentInfo.x2)}
              y2={toY(tangentInfo.y2)}
              stroke="var(--danger)"
              strokeWidth={1.8}
            />
            <circle
              cx={toX(tangentInfo.x0)}
              cy={toY(tangentInfo.y0)}
              r={4}
              fill="var(--danger)"
              stroke="var(--bg-card)"
              strokeWidth={1.5}
            />
          </g>
        )}
      </g>

      {/* Top-left legend / info pill */}
      {(integral || tangentInfo) && (() => {
        const badgeText = [
          integral ? `∫[${integral.a},${integral.b}] = ${integral.area.toFixed(2)}` : null,
          tangentInfo ? `f'(${tangentInfo.x0.toFixed(1)}) = ${tangentInfo.slope.toFixed(2)}` : null,
        ]
          .filter(Boolean)
          .join(' · ');
        const badgeW = computeBadgeWidth(badgeText);
        return (
          <g transform={`translate(${PAD.left + 8}, ${PAD.top + 4})`}>
            <rect
              x={0}
              y={0}
              width={badgeW}
              height={19}
              rx={5}
              fill="var(--bg-card)"
              fillOpacity={0.92}
              stroke="var(--border-subtle)"
            />
            <text
              x={7}
              y={13}
              fill="var(--text-primary)"
              fontSize={9.5}
              fontFamily="var(--font-mono)"
              fontWeight={600}
            >
              {badgeText}
            </text>
          </g>
        );
      })()}
    </g>
  );
}

// ---------------------------------------------------------------------------
// 3. Normal Distribution PDF + Shaded Tail OR Histogram + Fitted Density
// ---------------------------------------------------------------------------

function renderDistributionPlot(
  node: PlotNodeData,
  upstream: UpstreamPlotData,
  table: ColumnTable | undefined,
  colName: string | undefined,
  emptyHint: string,
): React.JSX.Element {
  const dist = upstream.distributions[0];

  if (dist) {
    const defaultMin = dist.mean - 3.8 * dist.std;
    const defaultMax = dist.mean + 3.8 * dist.std;
    const xMin = Number.isFinite(node.domain[0]) && node.domain[1] > node.domain[0]
      ? Math.min(node.domain[0], defaultMin)
      : defaultMin;
    const xMax = Number.isFinite(node.domain[1]) && node.domain[1] > node.domain[0]
      ? Math.max(node.domain[1], defaultMax)
      : defaultMax;
    const peak = dist.pdf(dist.mean);
    const yMin = 0;
    const yMax = Math.max(1e-6, peak * 1.18);

    const toX = (x: number) => PAD.left + ((x - xMin) / (xMax - xMin)) * PLOT_W;
    const toY = (y: number) => PAD.top + PLOT_H - ((y - yMin) / (yMax - yMin)) * PLOT_H;

    const steps = 160;
    const curvePts: Point2D[] = [];
    for (let i = 0; i <= steps; i += 1) {
      const x = xMin + (i / steps) * (xMax - xMin);
      curvePts.push({ x, y: dist.pdf(x) });
    }
    const curvePath = pointsToSvgPath(curvePts, toX, toY);

    let tailPath = '';
    if (dist.tailAbove !== undefined && dist.tailAbove < xMax) {
      const startX = Math.max(xMin, dist.tailAbove);
      const tSteps = 60;
      const parts: string[] = [`M${toX(startX).toFixed(2)},${toY(0).toFixed(2)}`];
      for (let i = 0; i <= tSteps; i += 1) {
        const x = startX + (i / tSteps) * (xMax - startX);
        parts.push(`L${toX(x).toFixed(2)},${toY(dist.pdf(x)).toFixed(2)}`);
      }
      parts.push(`L${toX(xMax).toFixed(2)},${toY(0).toFixed(2)} Z`);
      tailPath = parts.join(' ');
    }

    return (
      <g>
        <AxesGrid xMin={xMin} xMax={xMax} yMin={yMin} yMax={yMax} />

        {/* Shaded tail */}
        {tailPath && <path d={tailPath} fill="var(--danger)" opacity={0.22} />}

        {/* Mean vertical dashed line */}
        <line
          x1={toX(dist.mean)}
          y1={PAD.top}
          x2={toX(dist.mean)}
          y2={PAD.top + PLOT_H}
          stroke="var(--text-muted)"
          strokeWidth={1.2}
          strokeDasharray="4 3"
        />
        <text
          x={toX(dist.mean) - 6}
          y={PAD.top + 12}
          textAnchor="end"
          fill="var(--text-secondary)"
          fontSize={9.5}
          fontFamily="var(--font-mono)"
        >
          μ = {dist.mean.toFixed(1)}
        </text>

        {/* PDF curve */}
        <path d={curvePath} fill="none" stroke="var(--accent)" strokeWidth={2.2} />

        {/* Tail probability badge */}
        {dist.tailAbove !== undefined && dist.tailProbability !== undefined && (() => {
          const badgeText = `P(X > ${dist.tailAbove}) = ${(dist.tailProbability * 100).toFixed(2)}%`;
          const badgeW = computeBadgeWidth(badgeText);
          return (
            <g transform={`translate(${PAD.left + PLOT_W - badgeW - 4}, ${PAD.top + 4})`}>
              <rect
                x={0}
                y={0}
                width={badgeW}
                height={19}
                rx={5}
                fill="var(--danger-soft)"
                stroke="var(--danger)"
                strokeWidth={0.8}
              />
              <text
                x={7}
                y={13}
                fill="var(--danger)"
                fontSize={9.5}
                fontFamily="var(--font-mono)"
                fontWeight={600}
              >
                {badgeText}
              </text>
            </g>
          );
        })()}
      </g>
    );
  }

  // Fallback: Histogram + fitted normal from table column
  if (table && colName) {
    const col = getColumnByName(table, colName);
    if (col?.type === 'number') {
      const vals: number[] = [];
      for (let i = 0; i < col.values.length; i += 1) {
        if (Number.isFinite(col.values[i])) {
          vals.push(col.values[i]);
        }
      }
      if (vals.length >= 2) {
        const minV = Math.min(...vals);
        const maxV = Math.max(...vals);
        const [xMin, xMax] = safeRange(minV, maxV, 0.05);
        const binCount = Math.min(14, Math.max(5, Math.ceil(Math.sqrt(vals.length))));
        const binWidth = (xMax - xMin) / binCount;
        const bins = new Array<number>(binCount).fill(0);
        for (const v of vals) {
          const idx = Math.min(binCount - 1, Math.max(0, Math.floor((v - xMin) / binWidth)));
          bins[idx] += 1;
        }
        const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
        const variance =
          vals.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / Math.max(1, vals.length - 1);
        const std = Math.sqrt(variance);
        const maxDensity = Math.max(
          ...bins.map((c) => c / (vals.length * binWidth)),
          std > 0 ? 1 / (std * Math.sqrt(2 * Math.PI)) : 0,
        );
        const yMax = Math.max(1e-6, maxDensity * 1.15);
        const toX = (x: number) => PAD.left + ((x - xMin) / (xMax - xMin)) * PLOT_W;
        const toY = (y: number) => PAD.top + PLOT_H - (y / yMax) * PLOT_H;

        const densityPts: Point2D[] = [];
        if (std > 0) {
          for (let i = 0; i <= 100; i += 1) {
            const x = xMin + (i / 100) * (xMax - xMin);
            const z = (x - mean) / std;
            const pdf = Math.exp(-0.5 * z * z) / (std * Math.sqrt(2 * Math.PI));
            densityPts.push({ x, y: pdf });
          }
        }

        return (
          <g>
            <AxesGrid xMin={xMin} xMax={xMax} yMin={0} yMax={yMax} xLabel={colName} />
            {bins.map((count, i) => {
              const bx = xMin + i * binWidth;
              const density = count / (vals.length * binWidth);
              const x1 = toX(bx) + 1;
              const x2 = toX(bx + binWidth) - 1;
              const py = toY(density);
              return (
                <rect
                  key={i}
                  x={x1}
                  y={py}
                  width={Math.max(1, x2 - x1)}
                  height={Math.max(0, toY(0) - py)}
                  rx={2}
                  fill="var(--accent)"
                  opacity={0.28}
                />
              );
            })}
            {densityPts.length > 0 && (
              <path
                d={pointsToSvgPath(densityPts, toX, toY)}
                fill="none"
                stroke="var(--accent)"
                strokeWidth={2}
              />
            )}
            <line
              x1={toX(mean)}
              y1={PAD.top}
              x2={toX(mean)}
              y2={PAD.top + PLOT_H}
              stroke="var(--text-muted)"
              strokeWidth={1.2}
              strokeDasharray="4 3"
            />
          </g>
        );
      }
    }
  }

  return <EmptyPlotMessage text={emptyHint} />;
}

// ---------------------------------------------------------------------------
// 4. Bar Chart
// ---------------------------------------------------------------------------

function renderBarPlot(
  table: ColumnTable | undefined,
  xColName: string | undefined,
  yColName: string | undefined,
  emptyHint: string,
): React.JSX.Element {
  if (!table || !yColName) {
    return <EmptyPlotMessage text={emptyHint} />;
  }
  const yCol = getColumnByName(table, yColName);
  const xCol = xColName ? getColumnByName(table, xColName) : undefined;
  if (!yCol || yCol.type !== 'number') {
    return <EmptyPlotMessage text="Selecciona una columna Y numérica" />;
  }

  // Aggregate by label if string column or duplicate categories
  const buckets = new Map<string, { sum: number; count: number }>();
  for (let i = 0; i < table.rowCount; i += 1) {
    const yv = yCol.values[i];
    if (!Number.isFinite(yv)) {
      continue;
    }
    let label = `#${i + 1}`;
    if (xCol) {
      if (xCol.type === 'string') {
        label = xCol.values[i] ?? '(nulo)';
      } else {
        const xv = xCol.values[i];
        label = Number.isFinite(xv) ? String(xv) : '(nulo)';
      }
    }
    const prev = buckets.get(label) ?? { sum: 0, count: 0 };
    prev.sum += yv;
    prev.count += 1;
    buckets.set(label, prev);
  }

  const bars = Array.from(buckets.entries())
    .slice(0, 12)
    .map(([label, { sum, count }]) => ({ label, value: sum / count }));

  if (bars.length === 0) {
    return <EmptyPlotMessage text="Sin valores válidos para graficar" />;
  }

  const maxV = Math.max(...bars.map((b) => b.value), 0);
  const minV = Math.min(...bars.map((b) => b.value), 0);
  const [yMin, yMax] = safeRange(minV, maxV, 0.14);
  const yTicks = niceTicks(yMin, yMax, 5);
  const toY = (y: number) => PAD.top + PLOT_H - ((y - yMin) / (yMax - yMin)) * PLOT_H;
  const zeroY = toY(0);
  const slotW = PLOT_W / bars.length;
  const barW = Math.min(36, Math.max(8, slotW * 0.62));

  return (
    <g>
      {yTicks.map((yt) => {
        const py = toY(yt);
        return (
          <g key={`by-${yt}`}>
            <line
              x1={PAD.left}
              y1={py}
              x2={PAD.left + PLOT_W}
              y2={py}
              stroke="var(--border-subtle)"
              strokeDasharray="2 3"
            />
            <text
              x={PAD.left - 6}
              y={py + 3}
              textAnchor="end"
              fill="var(--text-muted)"
              fontSize={9.5}
              fontFamily="var(--font-mono)"
            >
              {fmtTick(yt)}
            </text>
          </g>
        );
      })}
      <line
        x1={PAD.left}
        y1={PAD.top}
        x2={PAD.left}
        y2={PAD.top + PLOT_H}
        stroke="var(--border-strong)"
        strokeWidth={1.1}
      />
      <line
        x1={PAD.left}
        y1={PAD.top + PLOT_H}
        x2={PAD.left + PLOT_W}
        y2={PAD.top + PLOT_H}
        stroke="var(--border-strong)"
        strokeWidth={1.1}
      />

      {minV < 0 && maxV > 0 && (
        <line
          x1={PAD.left}
          y1={zeroY}
          x2={PAD.left + PLOT_W}
          y2={zeroY}
          stroke="var(--border-strong)"
          strokeWidth={1}
          opacity={0.75}
        />
      )}

      {bars.map((b, i) => {
        const cx = PAD.left + slotW * (i + 0.5);
        const topY = b.value >= 0 ? toY(b.value) : zeroY;
        const h = Math.abs(toY(b.value) - zeroY);
        const labelFontSize = bars.length > 8 ? 8.5 : 9.5;
        const maxLabelChars = Math.max(3, Math.floor((slotW - 4) / (labelFontSize * 0.6)));
        const shortLabel =
          b.label.length > maxLabelChars ? `${b.label.slice(0, maxLabelChars - 1)}…` : b.label;
        const valLabelY = b.value >= 0 ? topY - 4 : toY(b.value) + 11;
        return (
          <g key={b.label}>
            <title>{`${b.label}: ${fmtTick(b.value)}`}</title>
            <rect
              x={cx - barW / 2}
              y={topY}
              width={barW}
              height={Math.max(1, h)}
              rx={3}
              fill="var(--accent)"
              opacity={0.82}
            />
            <text
              x={cx}
              y={valLabelY}
              textAnchor="middle"
              fill="var(--text-secondary)"
              fontSize={9}
              fontFamily="var(--font-mono)"
            >
              {fmtTick(b.value)}
            </text>
            <text
              x={cx}
              y={PAD.top + PLOT_H + 14}
              textAnchor="middle"
              fill="var(--text-muted)"
              fontSize={labelFontSize}
              fontFamily="var(--font-sans)"
            >
              {shortLabel}
            </text>
          </g>
        );
      })}
    </g>
  );
}

// ---------------------------------------------------------------------------
// 5. Boxplot (Q1-Q3, Median, 1.5×IQR Whiskers, Outliers)
// ---------------------------------------------------------------------------

function renderBoxplot(
  table: ColumnTable | undefined,
  colName: string | undefined,
  emptyHint: string,
): React.JSX.Element {
  if (!table || !colName) {
    return <EmptyPlotMessage text={emptyHint} />;
  }
  const col = getColumnByName(table, colName);
  if (!col || col.type !== 'number') {
    return <EmptyPlotMessage text="Selecciona una columna numérica" />;
  }

  const vals: number[] = [];
  for (let i = 0; i < col.values.length; i += 1) {
    if (Number.isFinite(col.values[i])) {
      vals.push(col.values[i]);
    }
  }
  if (vals.length < 3) {
    return <EmptyPlotMessage text="Se requieren al menos 3 valores válidos" />;
  }

  vals.sort((a, b) => a - b);
  const q1 = quantile(vals, 0.25);
  const med = quantile(vals, 0.5);
  const q3 = quantile(vals, 0.75);
  const iqr = q3 - q1;
  const loFence = q1 - 1.5 * iqr;
  const hiFence = q3 + 1.5 * iqr;

  const inliers = vals.filter((v) => v >= loFence && v <= hiFence);
  const outliers = vals.filter((v) => v < loFence || v > hiFence);
  const whiskerLo = inliers.length > 0 ? inliers[0] : q1;
  const whiskerHi = inliers.length > 0 ? inliers[inliers.length - 1] : q3;

  const [xMin, xMax] = safeRange(vals[0], vals[vals.length - 1], 0.1);
  const xTicks = niceTicks(xMin, xMax, 5);
  const toX = (x: number) => PAD.left + ((x - xMin) / (xMax - xMin)) * PLOT_W;
  const cy = PAD.top + PLOT_H * 0.48;
  const boxH = 44;

  return (
    <g>
      {/* Vertical faint gridlines */}
      {xTicks.map((xt) => {
        const px = toX(xt);
        return (
          <g key={`bx-${xt}`}>
            <line
              x1={px}
              y1={PAD.top}
              x2={px}
              y2={PAD.top + PLOT_H}
              stroke="var(--border-subtle)"
              strokeDasharray="2 3"
            />
            <text
              x={px}
              y={PAD.top + PLOT_H + 15}
              textAnchor="middle"
              fill="var(--text-muted)"
              fontSize={9.5}
              fontFamily="var(--font-mono)"
            >
              {fmtTick(xt)}
            </text>
          </g>
        );
      })}
      <line
        x1={PAD.left}
        y1={PAD.top + PLOT_H}
        x2={PAD.left + PLOT_W}
        y2={PAD.top + PLOT_H}
        stroke="var(--border-strong)"
        strokeWidth={1.1}
      />

      {/* Whiskers */}
      <line x1={toX(whiskerLo)} y1={cy} x2={toX(q1)} y2={cy} stroke="var(--text-secondary)" strokeWidth={1.6} />
      <line x1={toX(q3)} y1={cy} x2={toX(whiskerHi)} y2={cy} stroke="var(--text-secondary)" strokeWidth={1.6} />
      <line
        x1={toX(whiskerLo)}
        y1={cy - 12}
        x2={toX(whiskerLo)}
        y2={cy + 12}
        stroke="var(--text-secondary)"
        strokeWidth={1.6}
      />
      <line
        x1={toX(whiskerHi)}
        y1={cy - 12}
        x2={toX(whiskerHi)}
        y2={cy + 12}
        stroke="var(--text-secondary)"
        strokeWidth={1.6}
      />

      {/* Q1–Q3 Box */}
      <rect
        x={toX(q1)}
        y={cy - boxH / 2}
        width={Math.max(2, toX(q3) - toX(q1))}
        height={boxH}
        rx={4}
        fill="var(--accent)"
        fillOpacity={0.18}
        stroke="var(--accent)"
        strokeWidth={1.8}
      />

      {/* Median line */}
      <line
        x1={toX(med)}
        y1={cy - boxH / 2}
        x2={toX(med)}
        y2={cy + boxH / 2}
        stroke="var(--accent)"
        strokeWidth={2.6}
      />

      {/* Outliers */}
      {outliers.map((v, i) => (
        <circle
          key={i}
          cx={toX(v)}
          cy={cy}
          r={4}
          fill="var(--danger)"
          stroke="var(--bg-card)"
          strokeWidth={1.2}
        />
      ))}

      {/* Summary labels */}
      <text
        x={PAD.left + PLOT_W / 2}
        y={PAD.top + 14}
        textAnchor="middle"
        fill="var(--text-secondary)"
        fontSize={10}
        fontFamily="var(--font-mono)"
      >
        {colName}: Q1={fmtTick(q1)} · Med={fmtTick(med)} · Q3={fmtTick(q3)}
        {outliers.length > 0 ? ` · ${outliers.length} atíp.` : ''}
      </text>
    </g>
  );
}

const exportBtnStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 3,
  fontSize: 10,
  fontWeight: 500,
  fontFamily: 'var(--font-mono)',
  padding: '2px 5px',
  borderRadius: 5,
  border: '1px solid var(--border-subtle)',
  background: 'var(--bg-subtle)',
  color: 'var(--text-secondary)',
  cursor: 'pointer',
};

const inlineControlLabel: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  color: 'var(--text-secondary)',
  fontFamily: 'var(--font-sans)',
};

const compactSelectStyle: React.CSSProperties = {
  fontSize: 10.5,
  fontFamily: 'var(--font-mono)',
  padding: '1.5px 4px',
  borderRadius: 5,
  border: '1px solid var(--border-subtle)',
  background: 'var(--bg-card)',
  color: 'var(--text-primary)',
  outline: 'none',
};

const domainInputStyle: React.CSSProperties = {
  width: 44,
  fontSize: 10.5,
  fontFamily: 'var(--font-mono)',
  padding: '1.5px 4px',
  borderRadius: 5,
  border: '1px solid var(--border-subtle)',
  background: 'var(--bg-card)',
  color: 'var(--text-primary)',
  outline: 'none',
  textAlign: 'center',
};
