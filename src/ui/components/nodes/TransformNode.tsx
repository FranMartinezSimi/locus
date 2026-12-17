import React, { useMemo, useState } from 'react';
import { Code2, Filter, Link2, RotateCcw, Sparkles } from 'lucide-react';
import type { ColumnTable, DataColumn, TransformNodeData, TransformOp } from '../../../domain/types';
import { computeColumnStats } from '../../../core/data';
import { useBoardStore } from '../../../state/boardStore';
import { useT } from '../../useT';
import { NodeShell } from './NodeShell';

export interface TransformNodeProps {
  readonly node: TransformNodeData;
  readonly selected: boolean;
  readonly onStartConnect: (fromNodeId: string, e: React.PointerEvent, portSide?: 'in' | 'out') => void;
  readonly onEndConnect: (toNodeId: string, portSide?: 'in' | 'out') => void;
}

type NumericOp = '>' | '>=' | '<' | '<=' | '==' | 'between';

const AGG_OPTIONS: ReadonlyArray<{
  readonly value: 'mean' | 'sum' | 'count' | 'median' | 'min' | 'max';
  readonly es: string;
  readonly en: string;
}> = [
  { value: 'mean', es: 'Promedio (mean)', en: 'Mean' },
  { value: 'sum', es: 'Suma (sum)', en: 'Sum' },
  { value: 'count', es: 'Conteo (count)', en: 'Count' },
  { value: 'median', es: 'Mediana (median)', en: 'Median' },
  { value: 'min', es: 'Mínimo (min)', en: 'Min' },
  { value: 'max', es: 'Máximo (max)', en: 'Max' },
];

function escapeMathString(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function getUniqueStringValues(col: DataColumn): Array<{ value: string; count: number }> {
  if (col.type !== 'string') return [];
  const counts = new Map<string, number>();
  for (const v of col.values) {
    if (v === null || v === undefined || v === '') continue;
    counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 16);
}

function formatNumCompact(n: number): string {
  if (!Number.isFinite(n)) return '0';
  return Number(n.toFixed(2)).toString();
}

export function TransformNode({
  node,
  selected,
  onStartConnect,
  onEndConnect,
}: TransformNodeProps): React.JSX.Element {
  const updateNode = useBoardStore((s) => s.updateNode);
  const commitPendingHistory = useBoardStore((s) => s.commitPendingHistory);
  const connectNodes = useBoardStore((s) => s.connectNodes);
  const allNodes = useBoardStore((s) => s.doc.nodes);
  const edges = useBoardStore((s) => s.doc.edges);
  const results = useBoardStore((s) => s.evaluation.results);
  const { t, lang } = useT();

  const evalResult = results[node.id];

  const upstreamTable = useMemo<ColumnTable | undefined>(() => {
    for (const edge of edges) {
      if (edge.target !== node.id) {
        continue;
      }
      const up = results[edge.source];
      if (up !== undefined && up.status === 'ok' && up.table !== undefined) {
        return up.table;
      }
    }
    return undefined;
  }, [edges, results, node.id]);

  const availableSources = useMemo(() => {
    const connected = new Set(edges.filter((e) => e.target === node.id).map((e) => e.source));
    return allNodes.filter(
      (n) => n.id !== node.id && (n.type === 'dataset' || n.type === 'transform') && !connected.has(n.id),
    );
  }, [allNodes, edges, node.id]);

  const allColumns = useMemo(
    () => (upstreamTable ? upstreamTable.columns.map((c) => c.name) : []),
    [upstreamTable],
  );
  const numericColumns = useMemo(
    () =>
      upstreamTable
        ? upstreamTable.columns.filter((c) => c.type === 'number').map((c) => c.name)
        : [],
    [upstreamTable],
  );

  // Visual filter local builder state
  const [advancedMode, setAdvancedMode] = useState(false);
  const [pickedColName, setPickedColName] = useState<string>('');
  const [numOp, setNumOp] = useState<NumericOp>('>');
  const [numVal, setNumVal] = useState<string>('');
  const [numValMax, setNumValMax] = useState<string>('');
  const [selectedCats, setSelectedCats] = useState<string[]>([]);

  const activeFilterCol = useMemo<DataColumn | undefined>(() => {
    if (!upstreamTable || upstreamTable.columns.length === 0) return undefined;
    if (pickedColName) {
      const found = upstreamTable.columns.find((c) => c.name === pickedColName);
      if (found) return found;
    }
    // Prefer first non-id numeric column, otherwise first column
    const preferred = upstreamTable.columns.find(
      (c) => c.type === 'number' && !/^(id|idx|index|#)$/i.test(c.name),
    );
    return preferred ?? upstreamTable.columns[0];
  }, [upstreamTable, pickedColName]);

  const activeColStats = useMemo(() => {
    if (!activeFilterCol || activeFilterCol.type !== 'number') return null;
    return computeColumnStats(activeFilterCol);
  }, [activeFilterCol]);

  const uniqueCategories = useMemo(
    () => (activeFilterCol ? getUniqueStringValues(activeFilterCol) : []),
    [activeFilterCol],
  );

  const setOp = (op: TransformOp, pushHistory = true): void => {
    updateNode(node.id, (n) => (n.type === 'transform' ? { ...n, op } : n), pushHistory);
  };

  const applyNumericFilter = (
    colName: string,
    op: NumericOp,
    valA: number,
    valB: number,
    pushHistory = true,
  ): void => {
    const a = formatNumCompact(valA);
    const b = formatNumCompact(valB);
    const expr =
      op === 'between'
        ? `${colName} >= ${a} and ${colName} <= ${b}`
        : `${colName} ${op} ${a}`;
    setOp({ kind: 'filter', expression: expr }, pushHistory);
  };

  const toggleCategoryChip = (colName: string, catVal: string): void => {
    const next = selectedCats.includes(catVal)
      ? selectedCats.filter((c) => c !== catVal)
      : [...selectedCats, catVal];
    setSelectedCats(next);
    if (next.length === 0) {
      setOp({ kind: 'filter', expression: '' });
    } else {
      const expr = next.map((v) => `${colName} == "${escapeMathString(v)}"`).join(' or ');
      setOp({ kind: 'filter', expression: expr });
    }
  };

  const handleKindSelect = (kind: TransformOp['kind']): void => {
    if (node.op.kind === kind) {
      return;
    }
    switch (kind) {
      case 'filter':
        setOp({ kind: 'filter', expression: '' });
        break;
      case 'sample':
        setOp({
          kind: 'sample',
          count: Math.min(20, Math.max(1, upstreamTable?.rowCount ?? 20)),
          seed: 42,
        });
        break;
      case 'addColumn':
        setOp({ kind: 'addColumn', columnName: 'nueva_col', expression: '' });
        break;
      case 'groupBy':
        setOp({
          kind: 'groupBy',
          groupColumn: allColumns[0] ?? '',
          valueColumn: numericColumns[0] ?? allColumns[0] ?? '',
          agg: 'mean',
        });
        break;
    }
  };

  const outRows = evalResult?.table?.rowCount;
  const inRows = upstreamTable?.rowCount;

  const sliderMin = activeColStats && Number.isFinite(activeColStats.min) ? activeColStats.min : 0;
  const sliderMax = activeColStats && Number.isFinite(activeColStats.max) ? activeColStats.max : 100;
  const sliderStep =
    sliderMax > sliderMin
      ? Number(((sliderMax - sliderMin) / 100).toPrecision(2)) || 1
      : 1;
  const currentNumVal =
    numVal !== '' && Number.isFinite(Number(numVal))
      ? Number(numVal)
      : activeColStats && Number.isFinite(activeColStats.median)
        ? Number(activeColStats.median.toFixed(2))
        : sliderMin;
  const currentNumMax =
    numValMax !== '' && Number.isFinite(Number(numValMax))
      ? Number(numValMax)
      : sliderMax;

  return (
    <NodeShell
      node={node}
      selected={selected}
      onStartConnect={onStartConnect}
      onEndConnect={onEndConnect}
      icon={<Filter size={13} />}
    >
      {/* Mode Selector Pills */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        style={{
          display: 'flex',
          gap: 4,
          padding: '7px 10px',
          borderBottom: '1px solid var(--border-subtle)',
          background: 'var(--bg-subtle)',
        }}
      >
        {(
          [
            { kind: 'filter', label: t('transform.filter') },
            { kind: 'sample', label: t('transform.sample') },
            { kind: 'addColumn', label: t('transform.addColumn') },
            { kind: 'groupBy', label: t('transform.groupBy') },
          ] as const
        ).map(({ kind, label }) => {
          const active = node.op.kind === kind;
          return (
            <button
              key={kind}
              type="button"
              onClick={() => handleKindSelect(kind)}
              style={{
                flex: 1,
                fontSize: 11,
                fontWeight: active ? 600 : 500,
                padding: '3px 6px',
                borderRadius: 999,
                border: active ? '1px solid var(--accent)' : '1px solid var(--border-subtle)',
                background: active ? 'var(--bg-pill-accent)' : 'var(--bg-card)',
                color: active ? 'var(--accent)' : 'var(--text-secondary)',
                cursor: 'pointer',
                fontFamily: 'var(--font-sans)',
              }}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* Operation Controls */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        style={{
          padding: '10px',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
      >
        {!upstreamTable && availableSources.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center' }}>
            <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
              {lang === 'en' ? 'Connect:' : 'Conectar:'}
            </span>
            {availableSources.map((src) => (
              <button
                key={src.id}
                type="button"
                onClick={() => connectNodes(src.id, node.id)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
                  fontSize: 10.5,
                  fontFamily: 'var(--font-mono)',
                  padding: '2px 7px',
                  borderRadius: 999,
                  border: '1px solid var(--accent)',
                  background: 'var(--bg-pill-accent)',
                  color: 'var(--accent)',
                  cursor: 'pointer',
                }}
              >
                <Link2 size={10} />
                {src.title}
              </button>
            ))}
          </div>
        )}

        {node.op.kind === 'filter' && (
          <>
            {/* Top row: Column picker + Advanced toggle */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              {upstreamTable && activeFilterCol ? (
                <select
                  aria-label={lang === 'en' ? 'Column to filter' : 'Columna a filtrar'}
                  value={activeFilterCol.name}
                  onChange={(e) => {
                    const nextName = e.target.value;
                    setPickedColName(nextName);
                    setSelectedCats([]);
                    setNumVal('');
                    setNumValMax('');
                  }}
                  style={{ ...selectStyle, flex: 1 }}
                >
                  {upstreamTable.columns.map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name} ({c.type === 'number' ? '#' : 'Aa'})
                    </option>
                  ))}
                </select>
              ) : (
                <span style={{ fontSize: 11, color: 'var(--text-muted)', flex: 1 }}>
                  {t('transform.connectInput')}
                </span>
              )}

              <button
                type="button"
                title={lang === 'en' ? 'Toggle raw expression' : 'Mostrar expresión avanzada'}
                onClick={() => setAdvancedMode((v) => !v)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
                  fontSize: 10.5,
                  padding: '4px 7px',
                  borderRadius: 7,
                  border: advancedMode ? '1px solid var(--accent)' : '1px solid var(--border-subtle)',
                  background: advancedMode ? 'var(--bg-pill-accent)' : 'var(--bg-subtle)',
                  color: advancedMode ? 'var(--accent)' : 'var(--text-secondary)',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                <Code2 size={11} />
                {lang === 'en' ? 'Expr' : 'Avanzado'}
              </button>
            </div>

            {/* Visual Numeric Filter Builder */}
            {!advancedMode && activeFilterCol && activeFilterCol.type === 'number' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
                  <select
                    aria-label={lang === 'en' ? 'Operator' : 'Operador'}
                    value={numOp}
                    onChange={(e) => {
                      const nextOp = e.target.value as NumericOp;
                      setNumOp(nextOp);
                      applyNumericFilter(activeFilterCol.name, nextOp, currentNumVal, currentNumMax);
                    }}
                    style={{ ...selectStyle, width: 88, flexShrink: 0 }}
                  >
                    <option value=">">&gt; {lang === 'en' ? 'above' : 'mayor'}</option>
                    <option value=">=">≥ {lang === 'en' ? 'at least' : 'mín.'}</option>
                    <option value="<">&lt; {lang === 'en' ? 'below' : 'menor'}</option>
                    <option value="<=">≤ {lang === 'en' ? 'at most' : 'máx.'}</option>
                    <option value="==">= {lang === 'en' ? 'equals' : 'igual'}</option>
                    <option value="between">{lang === 'en' ? 'between' : 'entre'}</option>
                  </select>

                  <input
                    type="number"
                    step="any"
                    value={numVal !== '' ? numVal : String(currentNumVal)}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setNumVal(raw);
                      const parsed = Number(raw);
                      if (raw !== '' && Number.isFinite(parsed)) {
                        applyNumericFilter(activeFilterCol.name, numOp, parsed, currentNumMax);
                      }
                    }}
                    style={{ ...textInputStyle, flex: 1, minWidth: 0 }}
                  />

                  {numOp === 'between' && (
                    <>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>..</span>
                      <input
                        type="number"
                        step="any"
                        value={numValMax !== '' ? numValMax : String(currentNumMax)}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setNumValMax(raw);
                          const parsed = Number(raw);
                          if (raw !== '' && Number.isFinite(parsed)) {
                            applyNumericFilter(activeFilterCol.name, 'between', currentNumVal, parsed);
                          }
                        }}
                        style={{ ...textInputStyle, flex: 1, minWidth: 0 }}
                      />
                    </>
                  )}
                </div>

                {/* Live Threshold Slider */}
                {numOp !== 'between' && sliderMax > sliderMin && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <input
                      type="range"
                      min={sliderMin}
                      max={sliderMax}
                      step={sliderStep}
                      value={Math.min(sliderMax, Math.max(sliderMin, currentNumVal))}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setNumVal(formatNumCompact(v));
                        applyNumericFilter(activeFilterCol.name, numOp, v, currentNumMax, false);
                      }}
                      onPointerUp={() => commitPendingHistory()}
                      onBlur={() => commitPendingHistory()}
                      style={{ width: '100%', accentColor: 'var(--accent)', cursor: 'pointer', margin: 0 }}
                    />
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        fontSize: 9.5,
                        fontFamily: 'var(--font-mono)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      <span>{formatNumCompact(sliderMin)}</span>
                      <span>{formatNumCompact(sliderMax)}</span>
                    </div>
                  </div>
                )}

                {/* 1-Click Smart Filter Presets */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
                  <Sparkles size={10.5} style={{ color: 'var(--text-muted)' }} />
                  {[
                    {
                      label: lang === 'en' ? 'No outliers' : 'Sin outliers',
                      expr: `abs(zscore(${activeFilterCol.name})) < 2.5`,
                    },
                    {
                      label: lang === 'en' ? 'Above avg' : 'Sobre prom.',
                      expr: `${activeFilterCol.name} > mean(${activeFilterCol.name})`,
                    },
                    {
                      label: lang === 'en' ? 'Below avg' : 'Bajo prom.',
                      expr: `${activeFilterCol.name} < mean(${activeFilterCol.name})`,
                    },
                    {
                      label: lang === 'en' ? 'No nulls' : 'Sin nulos',
                      expr: `${activeFilterCol.name} == ${activeFilterCol.name}`,
                    },
                  ].map((preset) => {
                    const isActive = node.op.kind === 'filter' && node.op.expression === preset.expr;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => setOp({ kind: 'filter', expression: preset.expr })}
                        style={{
                          fontSize: 10,
                          padding: '2px 7px',
                          borderRadius: 999,
                          border: isActive ? '1px solid var(--accent)' : '1px solid var(--border-subtle)',
                          background: isActive ? 'var(--bg-pill-accent)' : 'var(--bg-subtle)',
                          color: isActive ? 'var(--accent)' : 'var(--text-secondary)',
                          cursor: 'pointer',
                        }}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Visual Category Chips Filter */}
            {!advancedMode && activeFilterCol && activeFilterCol.type === 'string' && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                {uniqueCategories.map(({ value, count }) => {
                  const active = selectedCats.includes(value);
                  return (
                    <button
                      key={value}
                      type="button"
                      onClick={() => toggleCategoryChip(activeFilterCol.name, value)}
                      style={{
                        fontSize: 11,
                        padding: '3px 8px',
                        borderRadius: 999,
                        border: active ? '1px solid var(--accent)' : '1px solid var(--border-subtle)',
                        background: active ? 'var(--bg-pill-accent)' : 'var(--bg-subtle)',
                        color: active ? 'var(--accent)' : 'var(--text-primary)',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                      }}
                    >
                      <span>{value}</span>
                      <span style={{ fontSize: 9.5, fontFamily: 'var(--font-mono)', opacity: 0.7 }}>
                        {count}
                      </span>
                    </button>
                  );
                })}
                {uniqueCategories.length === 0 && (
                  <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    {lang === 'en' ? 'No text values found' : 'Sin valores de texto'}
                  </span>
                )}
              </div>
            )}

            {/* Raw Boolean Expression (Advanced Mode or Preview) */}
            {advancedMode ? (
              <label style={fieldLabelStyle}>
                <span>{lang === 'en' ? 'Boolean expression' : 'Expresión booleana'}</span>
                <input
                  type="text"
                  placeholder={lang === 'en' ? 'e.g. monto > 500 and unidades >= 15' : 'ej. monto > 500 and unidades >= 15'}
                  value={node.op.expression}
                  onChange={(e) => setOp({ kind: 'filter', expression: e.target.value })}
                  style={textInputStyle}
                />
              </label>
            ) : (
              node.op.expression.trim().length > 0 && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 6,
                    padding: '4px 7px',
                    borderRadius: 6,
                    background: 'var(--bg-subtle)',
                    border: '1px solid var(--border-subtle)',
                  }}
                >
                  <code
                    style={{
                      fontFamily: 'var(--font-mono)',
                      fontSize: 10.5,
                      color: 'var(--accent)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {node.op.expression}
                  </code>
                  <button
                    type="button"
                    title={lang === 'en' ? 'Clear filter' : 'Limpiar filtro'}
                    onClick={() => {
                      setSelectedCats([]);
                      setOp({ kind: 'filter', expression: '' });
                    }}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 2,
                      fontSize: 10,
                      border: 'none',
                      background: 'transparent',
                      color: 'var(--text-muted)',
                      cursor: 'pointer',
                      padding: 0,
                      flexShrink: 0,
                    }}
                  >
                    <RotateCcw size={10} />
                    {lang === 'en' ? 'Reset' : 'Limpiar'}
                  </button>
                </div>
              )
            )}
          </>
        )}

        {node.op.kind === 'sample' && (
          <div style={{ display: 'flex', gap: 8 }}>
            <label style={{ ...fieldLabelStyle, flex: 1 }}>
              <span>{lang === 'en' ? 'Size (n)' : 'Tamaño (n)'}</span>
              <input
                type="number"
                min={1}
                value={node.op.count}
                onChange={(e) => {
                  const count = Math.max(1, Math.floor(Number(e.target.value) || 1));
                  if (node.op.kind === 'sample') {
                    setOp({ kind: 'sample', count, seed: node.op.seed });
                  }
                }}
                style={textInputStyle}
              />
            </label>
            <label style={{ ...fieldLabelStyle, flex: 1 }}>
              <span>{lang === 'en' ? 'Seed' : 'Semilla (seed)'}</span>
              <input
                type="number"
                value={node.op.seed}
                onChange={(e) => {
                  const seed = Math.floor(Number(e.target.value) || 0);
                  if (node.op.kind === 'sample') {
                    setOp({ kind: 'sample', count: node.op.count, seed });
                  }
                }}
                style={textInputStyle}
              />
            </label>
          </div>
        )}

        {node.op.kind === 'addColumn' && (
          <>
            <label style={fieldLabelStyle}>
              <span>{lang === 'en' ? 'Column name' : 'Nombre de columna'}</span>
              <input
                type="text"
                placeholder="ej. precio_unit"
                value={node.op.columnName}
                onChange={(e) => {
                  if (node.op.kind === 'addColumn') {
                    setOp({
                      kind: 'addColumn',
                      columnName: e.target.value,
                      expression: node.op.expression,
                    });
                  }
                }}
                style={textInputStyle}
              />
            </label>
            <label style={fieldLabelStyle}>
              <span>{lang === 'en' ? 'Row formula' : 'Fórmula por fila'}</span>
              <input
                type="text"
                placeholder="ej. monto / unidades"
                value={node.op.expression}
                onChange={(e) => {
                  if (node.op.kind === 'addColumn') {
                    setOp({
                      kind: 'addColumn',
                      columnName: node.op.columnName,
                      expression: e.target.value,
                    });
                  }
                }}
                style={textInputStyle}
              />
            </label>
          </>
        )}

        {node.op.kind === 'groupBy' && (
          <>
            <div style={{ display: 'flex', gap: 8 }}>
              <label style={{ ...fieldLabelStyle, flex: 1 }}>
                <span>{lang === 'en' ? 'Group by' : 'Agrupar por'}</span>
                <select
                  value={node.op.groupColumn}
                  onChange={(e) => {
                    if (node.op.kind === 'groupBy') {
                      setOp({ ...node.op, groupColumn: e.target.value });
                    }
                  }}
                  style={selectStyle}
                >
                  {allColumns.length === 0 && <option value="">—</option>}
                  {allColumns.map((col) => (
                    <option key={col} value={col}>
                      {col}
                    </option>
                  ))}
                </select>
              </label>

              <label style={{ ...fieldLabelStyle, flex: 1 }}>
                <span>{lang === 'en' ? 'Value column' : 'Columna valor'}</span>
                <select
                  value={node.op.valueColumn}
                  onChange={(e) => {
                    if (node.op.kind === 'groupBy') {
                      setOp({ ...node.op, valueColumn: e.target.value });
                    }
                  }}
                  style={selectStyle}
                >
                  {allColumns.length === 0 && <option value="">—</option>}
                  {(numericColumns.length > 0 ? numericColumns : allColumns).map((col) => (
                    <option key={col} value={col}>
                      {col}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label style={fieldLabelStyle}>
              <span>{lang === 'en' ? 'Aggregation' : 'Agregación'}</span>
              <select
                value={node.op.agg}
                onChange={(e) => {
                  if (node.op.kind === 'groupBy') {
                    setOp({
                      ...node.op,
                      agg: e.target.value as 'mean' | 'sum' | 'count' | 'median' | 'min' | 'max',
                    });
                  }
                }}
                style={selectStyle}
              >
                {AGG_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {lang === 'en' ? opt.en : opt.es}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
      </div>

      {/* Output Row Count Footer */}
      <div
        style={{
          padding: '6px 10px',
          borderTop: '1px solid var(--border-subtle)',
          background: 'var(--bg-subtle)',
          fontFamily: 'var(--font-mono)',
          fontSize: 10.5,
          color: 'var(--text-secondary)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          borderBottomLeftRadius: 12,
          borderBottomRightRadius: 12,
        }}
      >
        {upstreamTable ? (
          <>
            <span>
              {lang === 'en' ? 'In:' : 'Entrada:'} <strong style={{ color: 'var(--text-primary)' }}>{inRows}</strong>
            </span>
            <span>
              {lang === 'en' ? 'Out:' : 'Salida:'}{' '}
              <strong style={{ color: 'var(--accent)' }}>{outRows ?? '—'}</strong> {t('inspector.rows')}
            </span>
          </>
        ) : (
          <span style={{ color: 'var(--text-muted)' }}>{t('transform.connectInput')}</span>
        )}
      </div>
    </NodeShell>
  );
}

const fieldLabelStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 3,
  fontSize: 10.5,
  fontWeight: 500,
  color: 'var(--text-secondary)',
};

const textInputStyle: React.CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  fontFamily: 'var(--font-mono)',
  fontSize: 11.5,
  padding: '5px 8px',
  borderRadius: 7,
  border: '1px solid var(--border-strong)',
  background: 'var(--bg-subtle)',
  color: 'var(--text-primary)',
  outline: 'none',
  userSelect: 'text',
};

const selectStyle: React.CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  fontFamily: 'var(--font-mono)',
  fontSize: 11.5,
  padding: '5px 6px',
  borderRadius: 7,
  border: '1px solid var(--border-strong)',
  background: 'var(--bg-subtle)',
  color: 'var(--text-primary)',
  outline: 'none',
  cursor: 'pointer',
};
