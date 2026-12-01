import React, { useMemo, useState } from 'react';
import katex from 'katex';
import { Database, Link2, Sigma, SlidersHorizontal, Sparkles } from 'lucide-react';
import type { ComputedValue, MathLineResult, MathNodeData, MathSliderConfig } from '../../../domain/types';
import { useBoardStore } from '../../../state/boardStore';
import { NodeShell } from './NodeShell';

export interface MathNodeProps {
  readonly node: MathNodeData;
  readonly selected: boolean;
  readonly onStartConnect: (
    fromNodeId: string,
    e: React.PointerEvent,
    portSide?: 'in' | 'out',
  ) => void;
  readonly onEndConnect: (toNodeId: string, portSide?: 'in' | 'out') => void;
}

interface ParsedScalarAssignment {
  readonly lineIndex: number;
  readonly varName: string;
  readonly value: number;
}

const SCALAR_ASSIGN_RE = /^\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*(-?\d+(?:\.\d+)?)\s*$/;

function parseScalarAssignments(expressions: string): ParsedScalarAssignment[] {
  const lines = expressions.split(/\r?\n/);
  const result: ParsedScalarAssignment[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const match = SCALAR_ASSIGN_RE.exec(lines[i]);
    if (match) {
      const value = Number(match[2]);
      if (Number.isFinite(value)) {
        result.push({ lineIndex: i, varName: match[1], value });
      }
    }
  }
  return result;
}

function defaultSliderFor(varName: string, value: number): MathSliderConfig {
  const span = Math.max(5, Math.ceil(Math.abs(value) * 2));
  return {
    varName,
    min: Number((value - span).toFixed(2)),
    max: Number((value + span).toFixed(2)),
    step: Math.abs(value) < 2 && !Number.isInteger(value) ? 0.1 : 0.2,
    enabled: true,
  };
}

function renderKatexHtml(latex: string): string {
  try {
    return katex.renderToString(latex, {
      throwOnError: false,
      displayMode: false,
      strict: 'ignore',
    });
  } catch {
    return latex;
  }
}

function extractLineBadges(val: ComputedValue | undefined): { n?: number; nulls?: number } {
  if (!val) {
    return {};
  }
  switch (val.kind) {
    case 'scalar':
      return {
        n: val.sampleSize,
        nulls: val.nullCount,
      };
    case 'regression':
      return {
        n: val.n,
        nulls: val.nullCount,
      };
    case 'vector':
      return {
        n: val.values.length,
        nulls: val.nullCount,
      };
    default:
      return {};
  }
}

function updateLineValue(expressions: string, lineIndex: number, varName: string, nextVal: number): string {
  const lines = expressions.split(/\r?\n/);
  if (lineIndex < 0 || lineIndex >= lines.length) {
    return expressions;
  }
  const formatted = Number(nextVal.toFixed(4)).toString();
  lines[lineIndex] = `${varName} = ${formatted}`;
  return lines.join('\n');
}

function sanitizeAlias(title: string): string {
  const base = title.replace(/\.(csv|tsv|json)$/i, '').replace(/[^a-zA-Z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
  if (!base) return 'datos';
  return /^[0-9]/.test(base) ? `d_${base}` : base;
}

function uniqueVarName(expressions: string, base: string): string {
  const existing = new Set<string>();
  for (const line of expressions.split(/\r?\n/)) {
    const m = /^\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*(?:\([^)]*\))?\s*=/.exec(line);
    if (m) existing.add(m[1]);
  }
  if (!existing.has(base)) return base;
  let idx = 2;
  while (existing.has(`${base}_${idx}`)) idx += 1;
  return `${base}_${idx}`;
}

interface UpstreamColumnOption {
  readonly refExpr: string;
  readonly label: string;
  readonly colName: string;
}

export function MathNode({
  node,
  selected,
  onStartConnect,
  onEndConnect,
}: MathNodeProps): React.JSX.Element {
  const updateNode = useBoardStore((s) => s.updateNode);
  const commitPendingHistory = useBoardStore((s) => s.commitPendingHistory);
  const connectNodes = useBoardStore((s) => s.connectNodes);
  const allNodes = useBoardStore((s) => s.doc.nodes);
  const edges = useBoardStore((s) => s.doc.edges);
  const results = useBoardStore((s) => s.evaluation.results);
  const evalResult = results[node.id];

  const upstreamCols = useMemo<UpstreamColumnOption[]>(() => {
    const incoming = edges.filter((e) => e.target === node.id);
    const rawEntries: { alias: string; colName: string; sourceTitle: string }[] = [];
    const colCounts = new Map<string, number>();

    for (const edge of incoming) {
      const table = results[edge.source]?.table;
      if (!table) continue;
      const srcNode = allNodes.find((n) => n.id === edge.source);
      const sourceTitle = srcNode?.title ?? table.name;
      const alias = sanitizeAlias(sourceTitle);
      for (const col of table.columns) {
        if (col.type !== 'number') continue;
        rawEntries.push({ alias, colName: col.name, sourceTitle });
        colCounts.set(col.name, (colCounts.get(col.name) ?? 0) + 1);
      }
    }

    return rawEntries.map(({ alias, colName, sourceTitle }) => {
      const duplicated = (colCounts.get(colName) ?? 0) > 1;
      return {
        refExpr: duplicated ? `${alias}.${colName}` : colName,
        label: duplicated ? `${sourceTitle} → ${colName}` : colName,
        colName,
      };
    });
  }, [edges, node.id, results, allNodes]);

  const availableDatasets = useMemo(() => {
    const connectedIds = new Set(edges.filter((e) => e.target === node.id).map((e) => e.source));
    return allNodes.filter(
      (n) => (n.type === 'dataset' || n.type === 'transform') && !connectedIds.has(n.id),
    );
  }, [allNodes, edges, node.id]);

  const [pickedCol, setPickedCol] = useState<string>('');
  const activeCol = useMemo(() => {
    if (upstreamCols.length === 0) return '';
    if (pickedCol && upstreamCols.some((c) => c.refExpr === pickedCol)) return pickedCol;
    return upstreamCols[upstreamCols.length - 1].refExpr;
  }, [upstreamCols, pickedCol]);

  const secondCol = useMemo(() => {
    const other = upstreamCols.find((c) => c.refExpr !== activeCol);
    return other?.refExpr ?? '';
  }, [upstreamCols, activeCol]);

  const appendExpressionLine = (varBase: string, rhs: string): void => {
    updateNode(node.id, (n) => {
      if (n.type !== 'math') return n;
      const name = uniqueVarName(n.expressions, varBase);
      const trimmed = n.expressions.trimEnd();
      const next = trimmed ? `${trimmed}\n${name} = ${rhs}` : `${name} = ${rhs}`;
      return { ...n, expressions: next };
    });
  };

  const appendRawSnippet = (snippet: string): void => {
    updateNode(node.id, (n) => {
      if (n.type !== 'math') return n;
      const trimmed = n.expressions.trimEnd();
      const next = trimmed ? `${trimmed}\n${snippet}` : snippet;
      return { ...n, expressions: next };
    });
  };

  const scalarAssignments = useMemo(
    () => parseScalarAssignments(node.expressions),
    [node.expressions],
  );

  const sliderMap = useMemo(() => {
    const map = new Map<string, MathSliderConfig>();
    for (const s of node.sliders) {
      map.set(s.varName, s);
    }
    return map;
  }, [node.sliders]);

  const mathLines: readonly MathLineResult[] = evalResult?.mathLines ?? [];
  const lineCount = Math.max(2, node.expressions.split(/\r?\n/).length);

  const handleToggleSlider = (varName: string, currentVal: number): void => {
    updateNode(node.id, (n) => {
      if (n.type !== 'math') {
        return n;
      }
      const existing = n.sliders.find((s) => s.varName === varName);
      if (existing) {
        return {
          ...n,
          sliders: n.sliders.map((s) =>
            s.varName === varName ? { ...s, enabled: !s.enabled } : s,
          ),
        };
      }
      return {
        ...n,
        sliders: [...n.sliders, defaultSliderFor(varName, currentVal)],
      };
    });
  };

  const handleSliderConfigChange = (
    varName: string,
    patch: Partial<Pick<MathSliderConfig, 'min' | 'max' | 'step'>>,
  ): void => {
    updateNode(node.id, (n) => {
      if (n.type !== 'math') {
        return n;
      }
      return {
        ...n,
        sliders: n.sliders.map((s) => (s.varName === varName ? { ...s, ...patch } : s)),
      };
    });
  };

  const handleSliderValueChange = (lineIndex: number, varName: string, nextVal: number): void => {
    updateNode(
      node.id,
      (n) => {
        if (n.type !== 'math') {
          return n;
        }
        return {
          ...n,
          expressions: updateLineValue(n.expressions, lineIndex, varName, nextVal),
        };
      },
      false,
    );
  };

  const showPresets = selected || node.expressions.trim().length === 0;

  return (
    <NodeShell
      node={node}
      selected={selected}
      onStartConnect={onStartConnect}
      onEndConnect={onEndConnect}
      icon={<Sigma size={13} />}
      headerExtra={
        evalResult?.edgeLabel ? (
          <span
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: 10.5,
              color: 'var(--accent)',
              background: 'var(--bg-pill-accent)',
              padding: '2px 6px',
              borderRadius: 999,
            }}
          >
            {evalResult.edgeLabel}
          </span>
        ) : undefined
      }
    >
      {/* Data Column Picker & Pre-made Formula Chips */}
      {(upstreamCols.length > 0 || showPresets) && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            padding: '7px 10px',
            borderBottom: '1px solid var(--border-subtle)',
            background: 'var(--bg-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <Database size={11} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
            {upstreamCols.length > 0 ? (
              <>
                <span style={{ fontSize: 10.5, color: 'var(--text-secondary)', fontWeight: 500 }}>
                  Columna:
                </span>
                <select
                  aria-label="Columna de datos para fórmulas"
                  value={activeCol}
                  onChange={(e) => setPickedCol(e.target.value)}
                  style={{
                    fontSize: 11,
                    fontFamily: 'var(--font-mono)',
                    padding: '2px 6px',
                    borderRadius: 6,
                    border: '1px solid var(--border-strong)',
                    background: 'var(--bg-card)',
                    color: 'var(--text-primary)',
                    outline: 'none',
                    cursor: 'pointer',
                  }}
                >
                  {upstreamCols.map((opt) => (
                    <option key={opt.refExpr} value={opt.refExpr}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </>
            ) : (
              <>
                <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                  Sin dataset conectado (matemática pura)
                </span>
                {availableDatasets.map((ds) => (
                  <button
                    key={ds.id}
                    type="button"
                    onClick={() => connectNodes(ds.id, node.id)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 3,
                      fontSize: 10.5,
                      fontFamily: 'var(--font-mono)',
                      padding: '1.5px 6px',
                      borderRadius: 999,
                      border: '1px solid var(--accent)',
                      background: 'var(--bg-pill-accent)',
                      color: 'var(--accent)',
                      cursor: 'pointer',
                    }}
                  >
                    <Link2 size={10} />
                    {ds.title}
                  </button>
                ))}
              </>
            )}
          </div>

          {showPresets && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
              <Sparkles size={11} style={{ color: 'var(--text-muted)', marginRight: 1, flexShrink: 0 }} />
              {upstreamCols.length > 0 && activeCol ? (
                <>
                  {(
                    [
                      { label: '+ Promedio', base: 'prom', rhs: `mean(${activeCol})` },
                      { label: '+ Mínima', base: 'minimo', rhs: `min(${activeCol})` },
                      { label: '+ Máxima', base: 'maximo', rhs: `max(${activeCol})` },
                      { label: '+ Mediana', base: 'med', rhs: `median(${activeCol})` },
                      { label: '+ Desv. s', base: 's', rhs: `std(${activeCol})` },
                      { label: '+ Z-Score', base: 'z', rhs: `zscore(${activeCol})` },
                    ] as const
                  ).map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => appendExpressionLine(preset.base, preset.rhs)}
                      style={{
                        fontSize: 10.5,
                        padding: '2px 7px',
                        borderRadius: 999,
                        border: '1px solid var(--border-subtle)',
                        background: 'var(--bg-card)',
                        color: 'var(--text-secondary)',
                        cursor: 'pointer',
                      }}
                    >
                      {preset.label}
                    </button>
                  ))}
                  {secondCol && (
                    <button
                      type="button"
                      onClick={() => appendExpressionLine('reg', `ols(${secondCol}, ${activeCol})`)}
                      style={{
                        fontSize: 10.5,
                        padding: '2px 7px',
                        borderRadius: 999,
                        border: '1px solid var(--accent)',
                        background: 'var(--bg-pill-accent)',
                        color: 'var(--accent)',
                        cursor: 'pointer',
                      }}
                    >
                      + Regresión
                    </button>
                  )}
                </>
              ) : (
                <>
                  {(
                    [
                      { label: '+ f(x)', snippet: 'a = 1\nf(x) = a * x^2 + 1' },
                      { label: '+ Derivada', snippet: "df(x) = f'(x)" },
                      { label: '+ Integral', snippet: 'area = integral(f, 0, 4)' },
                      { label: '+ Normal', snippet: 'dist = normal(0, 1, 1.5)' },
                    ] as const
                  ).map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => appendRawSnippet(preset.snippet)}
                      style={{
                        fontSize: 10.5,
                        padding: '2px 7px',
                        borderRadius: 999,
                        border: '1px solid var(--border-subtle)',
                        background: 'var(--bg-card)',
                        color: 'var(--text-secondary)',
                        cursor: 'pointer',
                      }}
                    >
                      {preset.label}
                    </button>
                  ))}
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* Expression Editor */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        style={{
          padding: '8px 10px',
          borderBottom: '1px solid var(--border-subtle)',
        }}
      >
        <textarea
          value={node.expressions}
          rows={Math.min(10, lineCount)}
          spellCheck={false}
          placeholder={'a = 1.5\nf(x) = a*x^2 + 1\narea = integral(f, 0, 4)'}
          onChange={(e) => {
            const next = e.target.value;
            updateNode(node.id, (n) => (n.type === 'math' ? { ...n, expressions: next } : n));
          }}
          style={{
            width: '100%',
            boxSizing: 'border-box',
            resize: 'vertical',
            fontFamily: 'var(--font-mono)',
            fontSize: 12,
            lineHeight: 1.55,
            padding: '7px 8px',
            borderRadius: 8,
            border: '1px solid var(--border-subtle)',
            background: 'var(--bg-subtle)',
            color: 'var(--text-primary)',
            outline: 'none',
            userSelect: 'text',
          }}
        />
      </div>

      {/* Interactive Sliders for Scalar Assignments */}
      {scalarAssignments.length > 0 && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            padding: '7px 10px',
            borderBottom: '1px solid var(--border-subtle)',
            background: 'var(--bg-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
            <SlidersHorizontal size={11} style={{ color: 'var(--text-muted)', marginRight: 2 }} />
            {scalarAssignments.map(({ varName, value }) => {
              const cfg = sliderMap.get(varName);
              const enabled = cfg?.enabled ?? false;
              return (
                <button
                  key={varName}
                  type="button"
                  onClick={() => handleToggleSlider(varName, value)}
                  style={{
                    fontSize: 10.5,
                    fontFamily: 'var(--font-mono)',
                    padding: '1.5px 6px',
                    borderRadius: 999,
                    border: enabled ? '1px solid var(--accent)' : '1px solid var(--border-subtle)',
                    background: enabled ? 'var(--bg-pill-accent)' : 'var(--bg-card)',
                    color: enabled ? 'var(--accent)' : 'var(--text-secondary)',
                    cursor: 'pointer',
                  }}
                >
                  {varName}
                </button>
              );
            })}
          </div>

          {scalarAssignments.map(({ lineIndex, varName, value }) => {
            const cfg = sliderMap.get(varName);
            if (!cfg || !cfg.enabled) {
              return null;
            }
            const safeMin = Math.min(cfg.min, value);
            const safeMax = Math.max(cfg.max, value);
            const safeStep = cfg.step > 0 ? cfg.step : 0.1;
            return (
              <div
                key={`slider-${varName}`}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 3,
                  padding: '5px 7px',
                  borderRadius: 7,
                  background: 'var(--bg-card)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    fontFamily: 'var(--font-mono)',
                    fontSize: 11,
                  }}
                >
                  <span style={{ fontWeight: 600, color: 'var(--accent)' }}>
                    {varName} = {Number(value.toFixed(3))}
                  </span>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 10, color: 'var(--text-muted)' }}>
                    <input
                      type="number"
                      value={cfg.min}
                      title="Mínimo"
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) {
                          handleSliderConfigChange(varName, { min: v });
                        }
                      }}
                      style={sliderBoundInputStyle}
                    />
                    <span>..</span>
                    <input
                      type="number"
                      value={cfg.max}
                      title="Máximo"
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) {
                          handleSliderConfigChange(varName, { max: v });
                        }
                      }}
                      style={sliderBoundInputStyle}
                    />
                    <span>Δ</span>
                    <input
                      type="number"
                      min={0.001}
                      step={0.1}
                      value={cfg.step}
                      title="Paso (step)"
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v) && v > 0) {
                          handleSliderConfigChange(varName, { step: v });
                        }
                      }}
                      style={sliderBoundInputStyle}
                    />
                  </div>
                </div>
                <input
                  type="range"
                  min={safeMin}
                  max={safeMax}
                  step={safeStep}
                  value={value}
                  onChange={(e) => handleSliderValueChange(lineIndex, varName, Number(e.target.value))}
                  onPointerUp={() => commitPendingHistory()}
                  onBlur={() => commitPendingHistory()}
                  onKeyUp={() => commitPendingHistory()}
                  style={{
                    width: '100%',
                    accentColor: 'var(--accent)',
                    cursor: 'pointer',
                    margin: 0,
                  }}
                />
              </div>
            );
          })}
        </div>
      )}

      {/* Live KaTeX Rendered Results */}
      {mathLines.length > 0 && (
        <div
          style={{
            padding: '8px 10px',
            display: 'flex',
            flexDirection: 'column',
            gap: 5,
            borderBottomLeftRadius: 12,
            borderBottomRightRadius: 12,
          }}
        >
          {mathLines.map((line, idx) => {
            if (line.source.trim().length === 0) {
              return null;
            }
            const { n, nulls } = extractLineBadges(line.value);
            const hasLineError = line.error !== undefined && line.error.length > 0;
            const latexStr =
              line.latex && line.latex.trim().length > 0
                ? line.latex
                : line.formattedResult ?? line.source;

            return (
              <div
                key={`${idx}-${line.source}`}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 6,
                  padding: '4px 8px',
                  borderRadius: 8,
                  background: hasLineError ? 'var(--danger-soft)' : 'var(--bg-pill)',
                  border: hasLineError ? '1px solid var(--danger)' : '1px solid transparent',
                  overflowX: 'auto',
                }}
              >
                {hasLineError ? (
                  <span style={{ fontSize: 11, color: 'var(--danger)', fontFamily: 'var(--font-mono)' }}>
                    {line.error}
                  </span>
                ) : (
                  <span
                    style={{
                      fontSize: 12,
                      color: 'var(--text-primary)',
                      lineHeight: 1.35,
                    }}
                    dangerouslySetInnerHTML={{ __html: renderKatexHtml(latexStr) }}
                  />
                )}

                {!hasLineError && (n !== undefined || (nulls !== undefined && nulls > 0)) && (
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                    {n !== undefined && (
                      <span
                        style={{
                          fontFamily: 'var(--font-mono)',
                          fontSize: 10,
                          color: 'var(--text-secondary)',
                          background: 'var(--bg-card)',
                          padding: '1px 5px',
                          borderRadius: 999,
                          border: '1px solid var(--border-subtle)',
                        }}
                      >
                        n={n}
                      </span>
                    )}
                    {nulls !== undefined && nulls > 0 && (
                      <span
                        style={{
                          fontFamily: 'var(--font-mono)',
                          fontSize: 10,
                          color: 'var(--danger)',
                          background: 'var(--danger-soft)',
                          padding: '1px 5px',
                          borderRadius: 999,
                          fontWeight: 600,
                        }}
                      >
                        -{nulls} {nulls === 1 ? 'nulo' : 'nulos'}
                      </span>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </NodeShell>
  );
}

const sliderBoundInputStyle: React.CSSProperties = {
  width: 44,
  fontSize: 10,
  fontFamily: 'var(--font-mono)',
  fontVariantNumeric: 'tabular-nums',
  padding: '1px 3px',
  borderRadius: 4,
  border: '1px solid var(--border-subtle)',
  background: 'var(--bg-subtle)',
  color: 'var(--text-secondary)',
  outline: 'none',
  textAlign: 'center',
};
