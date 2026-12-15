import React, { useMemo } from 'react';
import { Filter } from 'lucide-react';
import type { ColumnTable, TransformNodeData, TransformOp } from '../../../domain/types';
import { useBoardStore } from '../../../state/boardStore';
import { useT } from '../../useT';
import { NodeShell } from './NodeShell';

export interface TransformNodeProps {
  readonly node: TransformNodeData;
  readonly selected: boolean;
  readonly onStartConnect: (fromNodeId: string, e: React.PointerEvent) => void;
  readonly onEndConnect: (toNodeId: string) => void;
}

const AGG_OPTIONS: ReadonlyArray<{ readonly value: 'mean' | 'sum' | 'count' | 'median' | 'min' | 'max'; readonly label: string }> = [
  { value: 'mean', label: 'Promedio (mean)' },
  { value: 'sum', label: 'Suma (sum)' },
  { value: 'count', label: 'Conteo (count)' },
  { value: 'median', label: 'Mediana (median)' },
  { value: 'min', label: 'Mínimo (min)' },
  { value: 'max', label: 'Máximo (max)' },
];

export function TransformNode({
  node,
  selected,
  onStartConnect,
  onEndConnect,
}: TransformNodeProps): React.JSX.Element {
  const updateNode = useBoardStore((s) => s.updateNode);
  const edges = useBoardStore((s) => s.doc.edges);
  const results = useBoardStore((s) => s.evaluation.results);
  const { t } = useT();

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

  const setOp = (op: TransformOp): void => {
    updateNode(node.id, (n) => (n.type === 'transform' ? { ...n, op } : n));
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
        {node.op.kind === 'filter' && (
          <label style={fieldLabelStyle}>
            <span>Expresión booleana</span>
            <input
              type="text"
              placeholder="ej. monto > 500 && unidades >= 15"
              value={node.op.expression}
              onChange={(e) => setOp({ kind: 'filter', expression: e.target.value })}
              style={textInputStyle}
            />
          </label>
        )}

        {node.op.kind === 'sample' && (
          <div style={{ display: 'flex', gap: 8 }}>
            <label style={{ ...fieldLabelStyle, flex: 1 }}>
              <span>Tamaño (n)</span>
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
              <span>Semilla (seed)</span>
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
              <span>Nombre de columna</span>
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
              <span>Fórmula por fila</span>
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
                <span>Agrupar por</span>
                <select
                  value={node.op.groupColumn}
                  onChange={(e) => {
                    if (node.op.kind === 'groupBy') {
                      setOp({ ...node.op, groupColumn: e.target.value });
                    }
                  }}
                  style={selectStyle}
                >
                  {allColumns.length === 0 && <option value="">— sin tabla —</option>}
                  {allColumns.map((col) => (
                    <option key={col} value={col}>
                      {col}
                    </option>
                  ))}
                </select>
              </label>
              <label style={{ ...fieldLabelStyle, flex: 1 }}>
                <span>Columna valor</span>
                <select
                  value={node.op.valueColumn}
                  onChange={(e) => {
                    if (node.op.kind === 'groupBy') {
                      setOp({ ...node.op, valueColumn: e.target.value });
                    }
                  }}
                  style={selectStyle}
                >
                  {(numericColumns.length > 0 ? numericColumns : allColumns).length === 0 && (
                    <option value="">— sin tabla —</option>
                  )}
                  {(numericColumns.length > 0 ? numericColumns : allColumns).map((col) => (
                    <option key={col} value={col}>
                      {col}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label style={fieldLabelStyle}>
              <span>Agregación</span>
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
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
      </div>

      {/* Footer */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '6px 10px',
          borderTop: '1px solid var(--border-subtle)',
          background: 'var(--bg-subtle)',
          borderBottomLeftRadius: 12,
          borderBottomRightRadius: 12,
          fontFamily: 'var(--font-mono)',
          fontSize: 10.5,
          color: 'var(--text-secondary)',
        }}
      >
        <span>
          {inRows !== undefined && outRows !== undefined
            ? `${outRows} / ${inRows} ${t('inspector.rows')}`
            : t('transform.connectInput')}
        </span>
        {evalResult?.table && (
          <span style={{ color: 'var(--text-muted)' }}>
            {evalResult.table.columns.length} cols
          </span>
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
  padding: '5px 7px',
  borderRadius: 6,
  border: '1px solid var(--border-subtle)',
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
  borderRadius: 6,
  border: '1px solid var(--border-subtle)',
  background: 'var(--bg-subtle)',
  color: 'var(--text-primary)',
  outline: 'none',
};
