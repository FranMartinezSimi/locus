import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Database, Pencil, Sparkles, TrendingUp, Upload } from 'lucide-react';
import type { DataColumn, DatasetNodeData, SamplingConfig } from '../../../domain/types';
import { computeColumnStats, getColumnByName, getNumericColumns, summarizeTable } from '../../../core/data';
import { useBoardStore } from '../../../state/boardStore';
import { useT } from '../../useT';
import { NodeShell } from './NodeShell';

export interface DatasetNodeProps {
  readonly node: DatasetNodeData;
  readonly selected: boolean;
  readonly onStartConnect: (
    fromNodeId: string,
    e: React.PointerEvent,
    portSide?: 'in' | 'out',
  ) => void;
  readonly onEndConnect: (toNodeId: string, portSide?: 'in' | 'out') => void;
}

const MAX_PREVIEW_ROWS = 30;

function formatStat(val: number): string {
  if (!Number.isFinite(val)) {
    return '—';
  }
  const abs = Math.abs(val);
  if (abs >= 10000 || (abs > 0 && abs < 0.001)) {
    return val.toExponential(2);
  }
  return Number(val.toFixed(2)).toLocaleString('es-CL', { maximumFractionDigits: 2 });
}

function formatCell(col: DataColumn, rowIdx: number): { text: string; isNull: boolean } {
  if (col.type === 'number') {
    const v = col.values[rowIdx];
    if (v === undefined || Number.isNaN(v)) {
      return { text: 'null', isNull: true };
    }
    return { text: Number.isInteger(v) ? String(v) : String(Number(v.toFixed(3))), isNull: false };
  }
  const s = col.values[rowIdx];
  if (s === null || s === undefined) {
    return { text: 'null', isNull: true };
  }
  return { text: s, isNull: false };
}

function detectFormatFromName(fileName: string): 'csv' | 'tsv' | 'json' {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.json')) {
    return 'json';
  }
  if (lower.endsWith('.tsv')) {
    return 'tsv';
  }
  return 'csv';
}

function detectFormatFromText(text: string): 'csv' | 'tsv' | 'json' {
  const trimmed = text.trim();
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    return 'json';
  }
  const firstLine = trimmed.split(/\r?\n/, 1)[0] ?? '';
  if (firstLine.includes('\t')) {
    return 'tsv';
  }
  return 'csv';
}

export function DatasetNode({
  node,
  selected,
  onStartConnect,
  onEndConnect,
}: DatasetNodeProps): React.JSX.Element {
  const updateNode = useBoardStore((s) => s.updateNode);
  const createPlotFromDataset = useBoardStore((s) => s.createPlotFromDataset);
  const evalResult = useBoardStore((s) => s.evaluation.results[node.id]);
  const { lang, t } = useT();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const rawTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [editingRaw, setEditingRaw] = useState(false);
  const [showSummary, setShowSummary] = useState(false);
  const [rawDraft, setRawDraft] = useState(node.rawText);

  useEffect(() => {
    if (!editingRaw) {
      setRawDraft(node.rawText);
    }
  }, [node.rawText, editingRaw]);

  useEffect(() => {
    if (editingRaw && rawTextareaRef.current) {
      rawTextareaRef.current.focus();
    }
  }, [editingRaw]);

  const applyRawDraft = (): void => {
    const format = detectFormatFromText(rawDraft);
    updateNode(node.id, (n) =>
      n.type === 'dataset'
        ? {
            ...n,
            rawText: rawDraft,
            format,
            sampling: { mode: 'all' },
          }
        : n,
    );
    setEditingRaw(false);
  };

  const table = evalResult?.table;
  const fullTable = evalResult?.fullTable;
  const totalRows = fullTable?.rowCount ?? table?.rowCount ?? 0;
  const shownRows = table?.rowCount ?? 0;
  const colCount = table?.columns.length ?? 0;

  const summary = useMemo(() => (table ? summarizeTable(table, lang) : null), [table, lang]);

  const rowsWord = t('inspector.rows');
  const badgeText =
    shownRows !== totalRows
      ? `${shownRows} / ${totalRows} ${rowsWord} · ${colCount} cols`
      : `${shownRows} ${rowsWord} · ${colCount} cols`;

  const activeColumn = useMemo<DataColumn | undefined>(() => {
    if (!table || table.columns.length === 0) {
      return undefined;
    }
    if (node.selectedColumn !== undefined) {
      const found = getColumnByName(table, node.selectedColumn);
      if (found !== undefined) {
        return found;
      }
    }
    const numerics = getNumericColumns(table);
    return numerics[0] ?? table.columns[0];
  }, [table, node.selectedColumn]);

  const activeStats = useMemo(() => {
    if (!activeColumn) {
      return undefined;
    }
    return computeColumnStats(activeColumn);
  }, [activeColumn]);

  const setSampling = (sampling: SamplingConfig): void => {
    updateNode(node.id, (n) => (n.type === 'dataset' ? { ...n, sampling } : n));
  };

  const handleModeClick = (mode: SamplingConfig['mode']): void => {
    if (mode === 'all') {
      setSampling({ mode: 'all' });
    } else if (mode === 'random') {
      const defaultCount = Math.min(Math.max(1, totalRows), 40);
      setSampling({
        mode: 'random',
        count: node.sampling.mode === 'random' ? node.sampling.count : defaultCount,
        seed: node.sampling.mode === 'random' ? node.sampling.seed : 42,
      });
    } else {
      const defaultEnd = Math.min(Math.max(1, totalRows), 25);
      setSampling({
        mode: 'range',
        start: node.sampling.mode === 'range' ? node.sampling.start : 0,
        end: node.sampling.mode === 'range' ? node.sampling.end : defaultEnd,
      });
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>): void => {
    const file = e.target.files?.[0];
    if (!file) {
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const format = detectFormatFromName(file.name);
      updateNode(node.id, (n) =>
        n.type === 'dataset'
          ? {
              ...n,
              title: file.name,
              rawText: text,
              format,
              sampling: { mode: 'all' },
              selectedColumn: undefined,
            }
          : n,
      );
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const previewRowCount = Math.min(shownRows, MAX_PREVIEW_ROWS);
  const rowIndices = useMemo(() => {
    const arr: number[] = [];
    for (let i = 0; i < previewRowCount; i += 1) {
      arr.push(i);
    }
    return arr;
  }, [previewRowCount]);

  return (
    <NodeShell
      node={node}
      selected={selected}
      onStartConnect={onStartConnect}
      onEndConnect={onEndConnect}
      icon={<Database size={13} />}
      headerExtra={
        <span
          style={{
            fontFamily: 'var(--font-mono)',
            fontSize: 10.5,
            color: 'var(--text-secondary)',
            background: 'var(--bg-pill)',
            padding: '2px 6px',
            borderRadius: 999,
            whiteSpace: 'nowrap',
          }}
        >
          {badgeText}
        </span>
      }
    >
      {/* Sampling & File Strip */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 5,
          padding: '6px 10px',
          borderBottom: '1px solid var(--border-subtle)',
          background: 'var(--bg-subtle)',
        }}
      >
        <div style={{ display: 'inline-flex', gap: 3 }}>
          {(
            [
              { mode: 'all', label: t('dataset.all') },
              { mode: 'random', label: t('dataset.sample') },
              { mode: 'range', label: t('dataset.range') },
            ] as const
          ).map(({ mode, label }) => {
            const active = node.sampling.mode === mode;
            return (
              <button
                key={mode}
                type="button"
                onClick={() => handleModeClick(mode)}
                style={{
                  fontSize: 11,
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
                {label}
              </button>
            );
          })}
        </div>

        {node.sampling.mode === 'random' && (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11 }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: 'var(--text-muted)' }}>
              n
              <input
                type="number"
                min={1}
                max={Math.max(1, totalRows)}
                value={node.sampling.count}
                onChange={(e) => {
                  const val = Math.max(1, Math.floor(Number(e.target.value) || 1));
                  if (node.sampling.mode === 'random') {
                    setSampling({ mode: 'random', count: val, seed: node.sampling.seed });
                  }
                }}
                style={miniInputStyle}
              />
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: 'var(--text-muted)' }}>
              Seed
              <input
                type="number"
                value={node.sampling.seed}
                onChange={(e) => {
                  const val = Math.floor(Number(e.target.value) || 0);
                  if (node.sampling.mode === 'random') {
                    setSampling({ mode: 'random', count: node.sampling.count, seed: val });
                  }
                }}
                style={miniInputStyle}
              />
            </label>
          </div>
        )}

        {node.sampling.mode === 'range' && (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11 }}>
            <input
              type="number"
              min={0}
              max={Math.max(0, totalRows)}
              value={node.sampling.start}
              onChange={(e) => {
                const start = Math.max(0, Math.floor(Number(e.target.value) || 0));
                if (node.sampling.mode === 'range') {
                  setSampling({ mode: 'range', start, end: Math.max(start, node.sampling.end) });
                }
              }}
              style={miniInputStyle}
            />
            <span style={{ color: 'var(--text-muted)' }}>..</span>
            <input
              type="number"
              min={0}
              max={Math.max(0, totalRows)}
              value={node.sampling.end}
              onChange={(e) => {
                const end = Math.max(0, Math.floor(Number(e.target.value) || 0));
                if (node.sampling.mode === 'range') {
                  setSampling({ mode: 'range', start: Math.min(node.sampling.start, end), end });
                }
              }}
              style={miniInputStyle}
            />
          </div>
        )}

        <div style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <button
            type="button"
            title={t('dataset.quickRead')}
            onClick={() => setShowSummary((prev) => !prev)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 3,
              fontSize: 10.5,
              padding: '2px 7px',
              borderRadius: 999,
              border: showSummary ? '1px solid var(--accent)' : '1px solid var(--border-subtle)',
              background: showSummary ? 'var(--bg-pill-accent)' : 'var(--bg-card)',
              color: showSummary ? 'var(--accent)' : 'var(--text-secondary)',
              cursor: 'pointer',
              fontFamily: 'var(--font-sans)',
            }}
          >
            <Sparkles size={11} />
            {t('dataset.summary')}
          </button>

          <button
            type="button"
            title={t('dataset.pasteEdit')}
            onClick={() => {
              if (!editingRaw) {
                setRawDraft(node.rawText);
              }
              setEditingRaw((prev) => !prev);
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              fontSize: 10.5,
              fontWeight: editingRaw ? 600 : 500,
              padding: '2px 7px',
              borderRadius: 6,
              border: editingRaw ? '1px solid var(--accent)' : '1px solid var(--border-subtle)',
              background: editingRaw ? 'var(--bg-pill-accent)' : 'var(--bg-card)',
              color: editingRaw ? 'var(--accent)' : 'var(--text-secondary)',
              cursor: 'pointer',
              fontFamily: 'var(--font-sans)',
            }}
          >
            <Pencil size={10} />
            {t('dataset.pasteEdit')}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.tsv,.json,text/csv,application/json"
            onChange={handleFileChange}
            style={{ display: 'none' }}
          />
          <button
            type="button"
            title="Cargar archivo CSV, TSV o JSON"
            onClick={() => fileInputRef.current?.click()}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              fontSize: 10.5,
              fontWeight: 500,
              padding: '2px 7px',
              borderRadius: 6,
              border: '1px solid var(--border-subtle)',
              background: 'var(--bg-card)',
              color: 'var(--text-secondary)',
              cursor: 'pointer',
              fontFamily: 'var(--font-sans)',
            }}
          >
            <Upload size={11} />
            CSV/JSON
          </button>
        </div>
      </div>

      {/* Plain-Spanish Automatic Summary Panel */}
      {showSummary && summary && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            padding: '9px 11px',
            borderBottom: '1px solid var(--border-subtle)',
            background: 'var(--bg-pill-accent)',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            fontSize: 11.5,
            lineHeight: 1.45,
            color: 'var(--text-primary)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
            <span style={{ fontWeight: 600, fontSize: 11, color: 'var(--accent)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Sparkles size={11} />
              {t('dataset.quickRead')}
            </span>
          </div>
          <ul style={{ margin: 0, paddingLeft: 16, display: 'flex', flexDirection: 'column', gap: 3 }}>
            {summary.bullets.map((bullet, idx) => (
              <li key={idx} style={{ color: 'var(--text-primary)' }}>
                {bullet}
              </li>
            ))}
          </ul>
          {summary.suggestedChart && (
            <button
              type="button"
              onClick={() => {
                const sc = summary.suggestedChart;
                if (sc) {
                  createPlotFromDataset(node.id, sc.plotType, sc.xColumn, sc.yColumn);
                }
              }}
              style={{
                alignSelf: 'flex-start',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                fontSize: 11,
                fontWeight: 500,
                padding: '4px 9px',
                borderRadius: 7,
                border: '1px solid var(--accent)',
                background: 'var(--bg-card)',
                color: 'var(--accent)',
                cursor: 'pointer',
              }}
            >
              <TrendingUp size={12} />
              {summary.suggestedChart.label}
            </button>
          )}
        </div>
      )}

      {/* Inline Raw CSV/TSV/JSON Editor */}
      {editingRaw && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
          style={{
            padding: '8px 10px',
            borderBottom: '1px solid var(--border-subtle)',
            background: 'var(--bg-card)',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          <textarea
            ref={rawTextareaRef}
            value={rawDraft}
            rows={7}
            spellCheck={false}
            placeholder={'Pega aquí datos en CSV, TSV (Excel/Sheets) o JSON...\nej:\nx,y\n1,2.1\n2,3.9'}
            onChange={(e) => setRawDraft(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                applyRawDraft();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setRawDraft(node.rawText);
                setEditingRaw(false);
              }
            }}
            style={{
              width: '100%',
              boxSizing: 'border-box',
              resize: 'vertical',
              fontFamily: 'var(--font-mono)',
              fontSize: 11,
              lineHeight: 1.45,
              padding: '6px 8px',
              borderRadius: 7,
              border: '1px solid var(--accent)',
              background: 'var(--bg-subtle)',
              color: 'var(--text-primary)',
              outline: 'none',
              userSelect: 'text',
            }}
          />
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
            <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
              Auto-detecta CSV, TSV o JSON · ⌘↵ para aplicar
            </span>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <button
                type="button"
                onClick={() => {
                  setRawDraft(node.rawText);
                  setEditingRaw(false);
                }}
                style={{
                  fontSize: 10.5,
                  padding: '2px 8px',
                  borderRadius: 6,
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--bg-subtle)',
                  color: 'var(--text-secondary)',
                  cursor: 'pointer',
                  fontFamily: 'var(--font-sans)',
                }}
              >
                {t('dataset.cancel')}
              </button>
              <button
                type="button"
                onClick={applyRawDraft}
                style={{
                  fontSize: 10.5,
                  fontWeight: 600,
                  padding: '2px 9px',
                  borderRadius: 6,
                  border: '1px solid var(--accent)',
                  background: 'var(--accent)',
                  color: '#FFFFFF',
                  cursor: 'pointer',
                  fontFamily: 'var(--font-sans)',
                }}
              >
                {t('dataset.apply')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Table Preview */}
      {table && table.columns.length > 0 ? (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
          style={{
            maxHeight: 184,
            overflow: 'auto',
            fontFamily: 'var(--font-mono)',
            fontSize: 11,
          }}
        >
          <table
            style={{
              width: '100%',
              borderCollapse: 'collapse',
              tableLayout: 'auto',
            }}
          >
            <thead>
              <tr>
                {table.columns.map((col) => {
                  const isSel = activeColumn?.name === col.name;
                  return (
                    <th
                      key={col.name}
                      onClick={() =>
                        updateNode(node.id, (n) =>
                          n.type === 'dataset' ? { ...n, selectedColumn: col.name } : n,
                        )
                      }
                      title={`Clic para ver estadísticas de "${col.name}"`}
                      style={{
                        position: 'sticky',
                        top: 0,
                        zIndex: 1,
                        textAlign: col.type === 'number' ? 'right' : 'left',
                        padding: '5px 8px',
                        fontWeight: 600,
                        fontSize: 10.5,
                        color: isSel ? 'var(--accent)' : 'var(--text-secondary)',
                        background: isSel ? 'var(--bg-pill-accent)' : 'var(--bg-subtle)',
                        borderBottom: '1px solid var(--border-subtle)',
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {col.name}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {rowIndices.map((rowIdx) => (
                <tr key={rowIdx}>
                  {table.columns.map((col) => {
                    const isSel = activeColumn?.name === col.name;
                    const { text, isNull } = formatCell(col, rowIdx);
                    return (
                      <td
                        key={col.name}
                        style={{
                          textAlign: col.type === 'number' ? 'right' : 'left',
                          padding: '3.5px 8px',
                          borderBottom: '1px solid var(--border-subtle)',
                          background: isSel ? 'var(--accent-soft)' : 'transparent',
                          color: isNull ? 'var(--text-muted)' : 'var(--text-primary)',
                          fontStyle: isNull ? 'italic' : 'normal',
                          whiteSpace: 'nowrap',
                          maxWidth: 110,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {text}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          {shownRows > MAX_PREVIEW_ROWS && (
            <div
              style={{
                padding: '4px 8px',
                fontSize: 10,
                color: 'var(--text-muted)',
                textAlign: 'center',
                background: 'var(--bg-subtle)',
              }}
            >
              Mostrando {MAX_PREVIEW_ROWS} de {shownRows} filas
            </div>
          )}
        </div>
      ) : (
        <div
          style={{
            padding: '16px 12px',
            fontSize: 12,
            color: 'var(--text-muted)',
            textAlign: 'center',
          }}
        >
          Sin datos tabulares. Carga un CSV o JSON.
        </div>
      )}

      {/* Column Stats Footer */}
      {activeColumn && activeStats && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 6,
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
          <span
            style={{
              fontWeight: 600,
              color: 'var(--accent)',
              marginRight: 2,
            }}
          >
            {activeColumn.name}
          </span>
          {activeColumn.type === 'number' ? (
            <>
              <span>min {formatStat(activeStats.min)}</span>
              <span>prom {formatStat(activeStats.mean)}</span>
              <span>med {formatStat(activeStats.median)}</span>
              <span>s(n-1) {formatStat(activeStats.stdSample)}</span>
              <span>max {formatStat(activeStats.max)}</span>
            </>
          ) : (
            <span>válidos {activeStats.count}</span>
          )}
          {activeStats.nullCount > 0 && (
            <span
              style={{
                marginLeft: 'auto',
                padding: '1px 6px',
                borderRadius: 999,
                background: 'var(--danger-soft)',
                color: 'var(--danger)',
                fontWeight: 600,
                fontSize: 10,
              }}
            >
              {activeStats.nullCount} {t('dataset.nulls')}
            </span>
          )}
        </div>
      )}
    </NodeShell>
  );
}

const miniInputStyle: React.CSSProperties = {
  width: 48,
  fontSize: 11,
  fontFamily: 'var(--font-mono)',
  padding: '1px 4px',
  borderRadius: 5,
  border: '1px solid var(--border-subtle)',
  background: 'var(--bg-card)',
  color: 'var(--text-primary)',
  outline: 'none',
};
