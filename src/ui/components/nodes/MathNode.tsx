import React, { useMemo, useRef, useState } from 'react';
import katex from 'katex';
import { Check, Database, HelpCircle, Link2, Sigma, SlidersHorizontal, Sparkles } from 'lucide-react';
import type { ComputedValue, MathLineResult, MathNodeData, MathSliderConfig } from '../../../domain/types';
import { buildAutocompleteSuggestions, type AutocompleteItem } from '../../../core/math';
import { useBoardStore } from '../../../state/boardStore';
import { useT } from '../../useT';
import { FormulaDictionaryModal } from './FormulaDictionaryModal';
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
  const { t } = useT();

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
  const [dictOpen, setDictOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [acQuery, setAcQuery] = useState<{ prefix: string; start: number; end: number } | null>(null);
  const [acIndex, setAcIndex] = useState(0);

  const localVarNames = useMemo(() => {
    const names: string[] = [];
    for (const line of node.expressions.split(/\r?\n/)) {
      const m = /^\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*(?:\([^)]*\))?\s*=/.exec(line);
      if (m) names.push(m[1]);
    }
    return names;
  }, [node.expressions]);

  const acItems = useMemo<AutocompleteItem[]>(() => {
    if (!acQuery || acQuery.prefix.length === 0) return [];
    return buildAutocompleteSuggestions(acQuery.prefix, upstreamCols, localVarNames);
  }, [acQuery, upstreamCols, localVarNames]);

  const updateAutocompleteFromCaret = (value: string, caret: number): void => {
    const before = value.slice(0, caret);
    const match = /([a-zA-Z_][a-zA-Z0-9_.]*)$/.exec(before);
    if (!match || match[1].length === 0) {
      setAcQuery(null);
      return;
    }
    setAcQuery({ prefix: match[1], start: caret - match[1].length, end: caret });
    setAcIndex(0);
  };

  const applyAutocomplete = (item: AutocompleteItem): void => {
    if (!acQuery) return;
    const before = node.expressions.slice(0, acQuery.start);
    const after = node.expressions.slice(acQuery.end);
    const next = `${before}${item.insertText}${after}`;
    const nextCaret = acQuery.start + item.insertText.length + item.caretOffset;
    updateNode(node.id, (n) => (n.type === 'math' ? { ...n, expressions: next } : n));
    setAcQuery(null);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(nextCaret, nextCaret);
      }
    });
  };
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
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          {evalResult?.edgeLabel && (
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
          )}
          <button
            type="button"
            title={t('math.helpTooltip')}
            aria-label={t('math.helpTooltip')}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              setDictOpen(true);
            }}
            style={{
              width: 22,
              height: 22,
              borderRadius: 999,
              border: '1px solid var(--border-strong)',
              background: dictOpen ? 'var(--bg-pill-accent)' : 'var(--bg-subtle)',
              color: dictOpen ? 'var(--accent)' : 'var(--text-secondary)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              padding: 0,
            }}
          >
            <HelpCircle size={12} />
          </button>
        </div>
      }
    >
      <FormulaDictionaryModal
        open={dictOpen}
        nodeTitle={node.title}
        activeColumn={activeCol || undefined}
        secondColumn={secondCol || undefined}
        onClose={() => setDictOpen(false)}
        onInsert={(exampleLine) => appendRawSnippet(exampleLine)}
      />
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
                  {t('math.column')}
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
                  {t('math.pureMode')}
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
                      { label: t('math.preset.mean'), base: 'prom', rhs: `mean(${activeCol})` },
                      { label: t('math.preset.min'), base: 'minimo', rhs: `min(${activeCol})` },
                      { label: t('math.preset.max'), base: 'maximo', rhs: `max(${activeCol})` },
                      { label: t('math.preset.median'), base: 'med', rhs: `median(${activeCol})` },
                      { label: t('math.preset.std'), base: 's', rhs: `std(${activeCol})` },
                      { label: t('math.preset.zscore'), base: 'z', rhs: `zscore(${activeCol})` },
                    ] as const
                  ).map((preset) => (
                    <button
                      key={preset.base}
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
                      {t('math.preset.ols')}
                    </button>
                  )}
                </>
              ) : (
                <>
                  {(
                    [
                      { key: 'fx', label: '+ f(x)', snippet: 'a = 1\nf(x) = a * x^2 + 1' },
                      { key: 'deriv', label: t('math.preset.deriv'), snippet: "df(x) = f'(x)" },
                      { key: 'integral', label: t('math.preset.integral'), snippet: 'area = integral(f, 0, 4)' },
                      { key: 'normal', label: t('math.preset.normal'), snippet: 'dist = normal(0, 1, 1.5)' },
                    ] as const
                  ).map((preset) => (
                    <button
                      key={preset.key}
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

      {/* Expression Editor + Live Autocomplete */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        style={{
          position: 'relative',
          padding: '8px 10px',
          borderBottom: '1px solid var(--border-subtle)',
        }}
      >
        <textarea
          ref={textareaRef}
          value={node.expressions}
          rows={Math.min(10, lineCount)}
          spellCheck={false}
          placeholder={'a = 1.5\nf(x) = a*x^2 + 1\narea = integral(f, 0, 4)'}
          onChange={(e) => {
            const next = e.target.value;
            const caret = e.target.selectionStart ?? next.length;
            updateNode(node.id, (n) => (n.type === 'math' ? { ...n, expressions: next } : n));
            updateAutocompleteFromCaret(next, caret);
          }}
          onKeyDown={(e) => {
            if (acItems.length > 0) {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setAcIndex((i) => (i + 1) % acItems.length);
                return;
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                setAcIndex((i) => (i - 1 + acItems.length) % acItems.length);
                return;
              }
              if (e.key === 'Tab' || e.key === 'Enter') {
                e.preventDefault();
                const chosen = acItems[acIndex] ?? acItems[0];
                if (chosen) applyAutocomplete(chosen);
                return;
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                setAcQuery(null);
                return;
              }
            }
          }}
          onBlur={() => {
            setTimeout(() => setAcQuery(null), 120);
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

        {acItems.length > 0 && (
          <div
            role="listbox"
            aria-label="Autocompletado de fórmulas"
            style={{
              position: 'absolute',
              left: 10,
              right: 10,
              top: 'calc(100% - 4px)',
              zIndex: 40,
              background: 'var(--bg-card)',
              border: '1px solid var(--border-strong)',
              borderRadius: 9,
              boxShadow: '0 8px 24px rgba(0,0,0,0.14)',
              padding: 4,
              display: 'flex',
              flexDirection: 'column',
              gap: 2,
              maxHeight: 210,
              overflowY: 'auto',
            }}
          >
            {acItems.map((item, idx) => {
              const active = idx === acIndex;
              return (
                <button
                  key={`${item.kind}-${item.label}`}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    applyAutocomplete(item);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    width: '100%',
                    textAlign: 'left',
                    padding: '5px 7px',
                    borderRadius: 6,
                    border: 'none',
                    background: active ? 'var(--bg-pill-accent)' : 'transparent',
                    color: 'var(--text-primary)',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div
                      style={{
                        fontFamily: 'var(--font-mono)',
                        fontSize: 11.5,
                        fontWeight: 600,
                        color: active ? 'var(--accent)' : 'var(--text-primary)',
                      }}
                    >
                      {item.label}
                    </div>
                    <div
                      style={{
                        fontSize: 10,
                        color: 'var(--text-muted)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {item.detail}
                    </div>
                  </div>
                  <span
                    style={{
                      fontFamily: 'var(--font-mono)',
                      fontSize: 9.5,
                      padding: '1px 5px',
                      borderRadius: 999,
                      background: 'var(--bg-pill)',
                      color: 'var(--text-secondary)',
                      flexShrink: 0,
                    }}
                  >
                    {item.badge}
                  </span>
                </button>
              );
            })}
          </div>
        )}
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
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                    <Check
                      size={11}
                      aria-label="Fórmula válida"
                      style={{ color: 'var(--success)', flexShrink: 0, opacity: 0.85 }}
                    />
                    <span
                      style={{
                        fontSize: 12,
                        color: 'var(--text-primary)',
                        lineHeight: 1.35,
                      }}
                      dangerouslySetInnerHTML={{ __html: renderKatexHtml(latexStr) }}
                    />
                  </span>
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
                        -{nulls} {t('dataset.nulls')}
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
