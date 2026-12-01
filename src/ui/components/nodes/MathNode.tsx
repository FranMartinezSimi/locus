import React, { useMemo } from 'react';
import katex from 'katex';
import { Sigma, SlidersHorizontal } from 'lucide-react';
import type { ComputedValue, MathLineResult, MathNodeData, MathSliderConfig } from '../../../domain/types';
import { useBoardStore } from '../../../state/boardStore';
import { NodeShell } from './NodeShell';

export interface MathNodeProps {
  readonly node: MathNodeData;
  readonly selected: boolean;
  readonly onStartConnect: (fromNodeId: string, e: React.PointerEvent) => void;
  readonly onEndConnect: (toNodeId: string) => void;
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

export function MathNode({
  node,
  selected,
  onStartConnect,
  onEndConnect,
}: MathNodeProps): React.JSX.Element {
  const updateNode = useBoardStore((s) => s.updateNode);
  const evalResult = useBoardStore((s) => s.evaluation.results[node.id]);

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
    updateNode(node.id, (n) => {
      if (n.type !== 'math') {
        return n;
      }
      return {
        ...n,
        expressions: updateLineValue(n.expressions, lineIndex, varName, nextVal),
      };
    });
  };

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
  width: 38,
  fontSize: 10,
  fontFamily: 'var(--font-mono)',
  padding: '1px 3px',
  borderRadius: 4,
  border: '1px solid var(--border-subtle)',
  background: 'var(--bg-subtle)',
  color: 'var(--text-secondary)',
  outline: 'none',
  textAlign: 'center',
};
