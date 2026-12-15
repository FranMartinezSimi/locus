import { Plus } from 'lucide-react';
import type { BoardNode, DatasetNodeData, TransformNodeData } from '../../domain/types';
import { useBoardStore } from '../../state/boardStore';
import { useT } from '../useT';

const KIND_DOT_COLORS: Readonly<Record<BoardNode['type'], string>> = {
  dataset: '#2563EB',
  transform: '#D97706',
  math: '#7C3AED',
  plot: '#059669',
  note: '#71717A',
  shape: '#0891B2',
};

function getViewportSize(inspectorOpen: boolean): { width: number; height: number } {
  const sidebarW = inspectorOpen ? 240 : 0;
  return {
    width: Math.max(400, window.innerWidth - sidebarW),
    height: Math.max(300, window.innerHeight - 46),
  };
}

export function Inspector() {
  const { t } = useT();
  const inspectorOpen = useBoardStore((s) => s.inspectorOpen);
  const nodes = useBoardStore((s) => s.doc.nodes);
  const edges = useBoardStore((s) => s.doc.edges);
  const evaluation = useBoardStore((s) => s.evaluation);
  const selectedNodeId = useBoardStore((s) => s.selectedNodeId);
  const camera = useBoardStore((s) => s.camera);

  const addNode = useBoardStore((s) => s.addNode);
  const focusNode = useBoardStore((s) => s.focusNode);

  if (!inspectorOpen) {
    return null;
  }

  const datasets = nodes.filter((n): n is DatasetNodeData => n.type === 'dataset');
  const transformsById = new Map<string, TransformNodeData>();
  for (const n of nodes) {
    if (n.type === 'transform') {
      transformsById.set(n.id, n);
    }
  }

  const handleFocus = (nodeId: string) => {
    const { width, height } = getViewportSize(inspectorOpen);
    focusNode(nodeId, width, height);
  };

  const handleQuickAddDataset = () => {
    const { width, height } = getViewportSize(inspectorOpen);
    const worldX = (width / 2 - camera.x) / camera.zoom - 155;
    const worldY = (height / 2 - camera.y) / camera.zoom - 110;
    const created = addNode('dataset', Math.round(worldX), Math.round(worldY));
    focusNode(created.id, width, height);
  };

  const rowsUnit = t('inspector.rows');

  return (
    <aside className="pv-inspector" aria-label={t('topbar.toggleInspector')}>
      {/* 1. DATASETS & SAMPLES */}
      <section className="pv-inspector-section">
        <div className="pv-inspector-header">
          <span className="pv-inspector-label">{t('inspector.datasets')}</span>
          <button
            type="button"
            className="pv-inspector-add-btn"
            onClick={handleQuickAddDataset}
            title={t('node.dataset')}
          >
            <Plus size={11} />
            <span>{t('inspector.addData')}</span>
          </button>
        </div>

        {datasets.length === 0 ? (
          <div className="pv-inspector-empty">{t('inspector.noDatasets')}</div>
        ) : (
          <div className="pv-inspector-list">
            {datasets.map((ds) => {
              const evalRes = evaluation.results[ds.id];
              const sampledRows = evalRes?.table?.rowCount;
              const totalRows = evalRes?.fullTable?.rowCount;
              const rowLabel =
                sampledRows !== undefined && totalRows !== undefined && sampledRows !== totalRows
                  ? `${sampledRows}/${totalRows} ${rowsUnit}`
                  : sampledRows !== undefined
                    ? `${sampledRows} ${rowsUnit}`
                    : '—';

              const childTransforms: TransformNodeData[] = [];
              for (const edge of edges) {
                if (edge.source === ds.id) {
                  const tr = transformsById.get(edge.target);
                  if (tr) {
                    childTransforms.push(tr);
                  }
                }
              }

              return (
                <div key={ds.id}>
                  <button
                    type="button"
                    className={`pv-inspector-item${selectedNodeId === ds.id ? ' is-selected' : ''}`}
                    onClick={() => handleFocus(ds.id)}
                  >
                    <span className="pv-inspector-item-left">
                      <span
                        className="pv-kind-dot"
                        style={{ backgroundColor: KIND_DOT_COLORS.dataset }}
                      />
                      <span className="pv-inspector-item-name">{ds.title}</span>
                    </span>
                    <span className="pv-inspector-badge">{rowLabel}</span>
                  </button>

                  {childTransforms.map((tr) => {
                    const trRes = evaluation.results[tr.id];
                    const trRows = trRes?.table?.rowCount;
                    return (
                      <button
                        key={tr.id}
                        type="button"
                        className={`pv-inspector-item is-nested${selectedNodeId === tr.id ? ' is-selected' : ''}`}
                        onClick={() => handleFocus(tr.id)}
                      >
                        <span className="pv-inspector-item-left">
                          <span className="pv-inspector-item-name">↳ {tr.title}</span>
                        </span>
                        {trRows !== undefined && (
                          <span className="pv-inspector-badge">
                            {trRows} {rowsUnit}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 2. LIVE VARIABLES */}
      <section className="pv-inspector-section">
        <div className="pv-inspector-header">
          <span className="pv-inspector-label">{t('inspector.liveVars')}</span>
        </div>

        {evaluation.liveVariables.length === 0 ? (
          <div className="pv-inspector-empty">{t('inspector.noVars')}</div>
        ) : (
          <div className="pv-var-list">
            {evaluation.liveVariables.map((entry) => (
              <button
                key={`${entry.nodeId}:${entry.name}`}
                type="button"
                className="pv-var-pill"
                title={`${entry.nodeTitle}: ${entry.name} = ${entry.formatted}`}
                onClick={() => handleFocus(entry.nodeId)}
              >
                <span className="pv-var-name">{entry.name}</span>
                <span className="pv-var-val">= {entry.formatted}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* 3. NODES ON BOARD */}
      <section className="pv-inspector-section">
        <div className="pv-inspector-header">
          <span className="pv-inspector-label">{t('inspector.nodes')}</span>
          <span className="pv-inspector-badge">{nodes.length}</span>
        </div>

        {nodes.length === 0 ? (
          <div className="pv-inspector-empty">{t('inspector.noNodes')}</div>
        ) : (
          <div className="pv-inspector-list">
            {nodes.map((node) => (
              <button
                key={node.id}
                type="button"
                className={`pv-inspector-item${selectedNodeId === node.id ? ' is-selected' : ''}`}
                onClick={() => handleFocus(node.id)}
              >
                <span className="pv-inspector-item-left">
                  <span
                    className="pv-kind-dot"
                    style={{ backgroundColor: KIND_DOT_COLORS[node.type] }}
                  />
                  <span className="pv-inspector-item-name">{node.title}</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </section>
    </aside>
  );
}
