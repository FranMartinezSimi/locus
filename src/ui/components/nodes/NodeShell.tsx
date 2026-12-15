import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Trash2 } from 'lucide-react';
import type { BoardNode } from '../../../domain/types';
import { useBoardStore } from '../../../state/boardStore';
import { useT } from '../../useT';

export interface NodeShellProps {
  readonly node: BoardNode;
  readonly selected: boolean;
  readonly onStartConnect: (
    fromNodeId: string,
    e: React.PointerEvent,
    portSide?: 'in' | 'out',
  ) => void;
  readonly onEndConnect: (toNodeId: string, portSide?: 'in' | 'out') => void;
  readonly icon: React.ReactNode;
  readonly headerExtra?: React.ReactNode;
  readonly children: React.ReactNode;
}

interface DragOrigin {
  readonly pointerId: number;
  readonly startClientX: number;
  readonly startClientY: number;
  readonly startNodeX: number;
  readonly startNodeY: number;
  moved: boolean;
  lastX: number;
  lastY: number;
}

interface ResizeOrigin {
  readonly pointerId: number;
  readonly startClientX: number;
  readonly startClientY: number;
  readonly startW: number;
  readonly startH: number | undefined;
  moved: boolean;
  lastW: number;
  lastH: number | undefined;
}

const MIN_RESIZE_W = 240;
const MIN_RESIZE_H = 180;

const HAS_INPUT_PORT = new Set<BoardNode['type']>(['transform', 'math', 'plot']);
const HAS_OUTPUT_PORT = new Set<BoardNode['type']>(['dataset', 'transform', 'math']);

export function NodeShell({
  node,
  selected,
  onStartConnect,
  onEndConnect,
  icon,
  headerExtra,
  children,
}: NodeShellProps): React.JSX.Element {
  const selectNode = useBoardStore((s) => s.selectNode);
  const moveNode = useBoardStore((s) => s.moveNode);
  const resizeNode = useBoardStore((s) => s.resizeNode);
  const updateNode = useBoardStore((s) => s.updateNode);
  const deleteNode = useBoardStore((s) => s.deleteNode);
  const evalResult = useBoardStore((s) => s.evaluation.results[node.id]);
  const { t } = useT();

  const [hovered, setHovered] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(node.title);
  const [portHover, setPortHover] = useState<'in' | 'out' | null>(null);
  const [resizing, setResizing] = useState(false);

  const dragRef = useRef<DragOrigin | null>(null);
  const resizeRef = useRef<ResizeOrigin | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setTitleDraft(node.title);
  }, [node.title]);

  useEffect(() => {
    if (editingTitle && titleInputRef.current) {
      titleInputRef.current.focus();
      titleInputRef.current.select();
    }
  }, [editingTitle]);

  const hasInput = HAS_INPUT_PORT.has(node.type);
  const hasOutput = HAS_OUTPUT_PORT.has(node.type);
  const hasError = evalResult !== undefined && (evalResult.status === 'error' || evalResult.status === 'cycle');

  const handleCardPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    e.stopPropagation();
    selectNode(node.id);
  };

  const handleHeaderPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) {
      return;
    }
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, input, select, textarea')) {
      return;
    }
    e.stopPropagation();
    selectNode(node.id);
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startNodeX: node.x,
      startNodeY: node.y,
      moved: false,
      lastX: node.x,
      lastY: node.y,
    };
  };

  const handleHeaderPointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) {
      return;
    }
    const zoom = useBoardStore.getState().camera.zoom || 1;
    const dx = (e.clientX - drag.startClientX) / zoom;
    const dy = (e.clientY - drag.startClientY) / zoom;
    if (!drag.moved && Math.hypot(dx, dy) < 2) {
      return;
    }
    drag.moved = true;
    const nextX = Math.round(drag.startNodeX + dx);
    const nextY = Math.round(drag.startNodeY + dy);
    drag.lastX = nextX;
    drag.lastY = nextY;
    moveNode(node.id, nextX, nextY, false);
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) {
      return;
    }
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (drag.moved) {
      moveNode(node.id, drag.lastX, drag.lastY, true);
    }
  };

  const commitTitle = (): void => {
    setEditingTitle(false);
    const trimmed = titleDraft.trim();
    if (trimmed.length > 0 && trimmed !== node.title) {
      updateNode(node.id, (n) => ({ ...n, title: trimmed }));
    } else {
      setTitleDraft(node.title);
    }
  };

  const handleResizePointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) {
      return;
    }
    e.stopPropagation();
    selectNode(node.id);
    e.currentTarget.setPointerCapture(e.pointerId);
    setResizing(true);
    resizeRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startW: node.width,
      startH: node.height,
      moved: false,
      lastW: node.width,
      lastH: node.height,
    };
  };

  const handleResizePointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    const r = resizeRef.current;
    if (!r || r.pointerId !== e.pointerId) {
      return;
    }
    e.stopPropagation();
    const zoom = useBoardStore.getState().camera.zoom || 1;
    const dx = (e.clientX - r.startClientX) / zoom;
    const dy = (e.clientY - r.startClientY) / zoom;
    if (!r.moved && Math.hypot(dx, dy) < 2) {
      return;
    }
    r.moved = true;
    const nextW = Math.max(MIN_RESIZE_W, Math.round(r.startW + dx));
    const nextH =
      r.startH !== undefined ? Math.max(MIN_RESIZE_H, Math.round(r.startH + dy)) : undefined;
    r.lastW = nextW;
    r.lastH = nextH;
    resizeNode(node.id, nextW, nextH, false);
  };

  const finishResize = (e: React.PointerEvent<HTMLDivElement>): void => {
    const r = resizeRef.current;
    if (!r || r.pointerId !== e.pointerId) {
      return;
    }
    e.stopPropagation();
    resizeRef.current = null;
    setResizing(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (r.moved) {
      resizeNode(node.id, r.lastW, r.lastH, true);
    }
  };

  return (
    <div
      data-node-id={node.id}
      data-node-type={node.type}
      onPointerDown={handleCardPointerDown}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      style={{
        position: 'absolute',
        left: node.x,
        top: node.y,
        width: node.width,
        minHeight: node.height,
        borderRadius: 12,
        background: 'var(--bg-card)',
        border: selected
          ? '1px solid var(--accent)'
          : hasError
            ? '1px solid var(--danger)'
            : '1px solid var(--border-subtle)',
        boxShadow: selected
          ? '0 0 0 1px var(--accent), 0 0 0 4px var(--accent-soft), var(--shadow-card)'
          : 'var(--shadow-card)',
        color: 'var(--text-primary)',
        fontFamily: 'var(--font-sans)',
        userSelect: 'none',
        transition: 'box-shadow 120ms ease, border-color 120ms ease',
        boxSizing: 'border-box',
      }}
    >
      {/* Input Port (22x22 hitbox with 11px dot) */}
      {hasInput && (
        <div
          data-port="input"
          data-node-id={node.id}
          title={t('node.connectIn')}
          onPointerEnter={() => setPortHover('in')}
          onPointerLeave={() => setPortHover(null)}
          onPointerDown={(e) => {
            e.stopPropagation();
            onStartConnect(node.id, e, 'in');
          }}
          onPointerUp={(e) => {
            e.stopPropagation();
            onEndConnect(node.id, 'in');
          }}
          style={{
            position: 'absolute',
            left: -11,
            top: '50%',
            transform: 'translateY(-50%)',
            width: 22,
            height: 22,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'crosshair',
            zIndex: 5,
          }}
        >
          <span
            style={{
              width: 11,
              height: 11,
              borderRadius: '50%',
              boxSizing: 'border-box',
              background: portHover === 'in' ? 'var(--accent)' : 'var(--bg-card)',
              border: `2px solid ${portHover === 'in' ? 'var(--accent)' : 'var(--border-strong)'}`,
              transform: `scale(${portHover === 'in' ? 1.25 : 1})`,
              boxShadow: portHover === 'in' ? '0 0 0 4px var(--accent-soft)' : 'none',
              transition: 'transform 110ms ease, background 110ms ease, border-color 110ms ease, box-shadow 110ms ease',
              pointerEvents: 'none',
            }}
          />
        </div>
      )}

      {/* Output Port (22x22 hitbox with 11px dot) */}
      {hasOutput && (
        <div
          data-port="output"
          data-node-id={node.id}
          title={t('node.connectOut')}
          onPointerEnter={() => setPortHover('out')}
          onPointerLeave={() => setPortHover(null)}
          onPointerDown={(e) => {
            e.stopPropagation();
            onStartConnect(node.id, e, 'out');
          }}
          onPointerUp={(e) => {
            e.stopPropagation();
            onEndConnect(node.id, 'out');
          }}
          style={{
            position: 'absolute',
            right: -11,
            top: '50%',
            transform: 'translateY(-50%)',
            width: 22,
            height: 22,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'crosshair',
            zIndex: 5,
          }}
        >
          <span
            style={{
              width: 11,
              height: 11,
              borderRadius: '50%',
              boxSizing: 'border-box',
              background: portHover === 'out' ? 'var(--accent)' : 'var(--bg-card)',
              border: '2px solid var(--accent)',
              transform: `scale(${portHover === 'out' ? 1.25 : 1})`,
              boxShadow: portHover === 'out' ? '0 0 0 4px var(--accent-soft)' : 'none',
              transition: 'transform 110ms ease, background 110ms ease, box-shadow 110ms ease',
              pointerEvents: 'none',
            }}
          />
        </div>
      )}

      {/* Header */}
      <div
        onPointerDown={handleHeaderPointerDown}
        onPointerMove={handleHeaderPointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 7,
          padding: '8px 10px',
          borderBottom: '1px solid var(--border-subtle)',
          cursor: 'grab',
          borderTopLeftRadius: 12,
          borderTopRightRadius: 12,
        }}
      >
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 22,
            height: 22,
            borderRadius: 6,
            background: 'var(--bg-pill)',
            color: 'var(--text-secondary)',
            flexShrink: 0,
          }}
        >
          {icon}
        </span>

        {editingTitle ? (
          <input
            ref={titleInputRef}
            type="text"
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                commitTitle();
              } else if (e.key === 'Escape') {
                setTitleDraft(node.title);
                setEditingTitle(false);
              }
            }}
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              flex: 1,
              minWidth: 0,
              fontSize: 12.5,
              fontWeight: 600,
              color: 'var(--text-primary)',
              background: 'var(--bg-subtle)',
              border: '1px solid var(--accent)',
              borderRadius: 5,
              padding: '1px 5px',
              outline: 'none',
              fontFamily: 'var(--font-sans)',
            }}
          />
        ) : (
          <div
            onDoubleClick={(e) => {
              e.stopPropagation();
              setEditingTitle(true);
            }}
            title="Doble clic para renombrar"
            style={{
              flex: 1,
              minWidth: 0,
              fontSize: 12.5,
              fontWeight: 600,
              letterSpacing: '-0.01em',
              color: 'var(--text-primary)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {node.title}
          </div>
        )}

        {headerExtra !== undefined && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
            {headerExtra}
          </div>
        )}

        <button
          type="button"
          title={t('node.delete')}
          aria-label={t('node.delete')}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            deleteNode(node.id);
          }}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 22,
            height: 22,
            borderRadius: 6,
            border: 'none',
            background: 'transparent',
            color: 'var(--text-muted)',
            cursor: 'pointer',
            opacity: hovered || selected ? 1 : 0,
            transition: 'opacity 120ms ease, color 120ms ease, background 120ms ease',
            flexShrink: 0,
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.color = 'var(--danger)';
            e.currentTarget.style.background = 'var(--danger-soft)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.color = 'var(--text-muted)';
            e.currentTarget.style.background = 'transparent';
          }}
        >
          <Trash2 size={13} />
        </button>
      </div>

      {/* Inline Error Banner */}
      {hasError && evalResult.error !== undefined && (
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 6,
            padding: '6px 10px',
            background: 'var(--danger-soft)',
            color: 'var(--danger)',
            borderBottom: '1px solid var(--border-subtle)',
            fontSize: 11.5,
            lineHeight: 1.35,
          }}
        >
          <AlertCircle size={13} style={{ flexShrink: 0, marginTop: 1 }} />
          <span style={{ wordBreak: 'break-word' }}>{evalResult.error}</span>
        </div>
      )}

      {/* Body */}
      <div>{children}</div>

      {/* Bottom-right discrete resize handle */}
      <div
        title="Arrastra para redimensionar"
        onPointerDown={handleResizePointerDown}
        onPointerMove={handleResizePointerMove}
        onPointerUp={finishResize}
        onPointerCancel={finishResize}
        style={{
          position: 'absolute',
          right: 2,
          bottom: 2,
          width: 16,
          height: 16,
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'flex-end',
          padding: 3,
          boxSizing: 'border-box',
          cursor: node.height !== undefined ? 'nwse-resize' : 'ew-resize',
          opacity: hovered || selected || resizing ? 0.8 : 0,
          transition: 'opacity 120ms ease',
          zIndex: 4,
        }}
      >
        <svg width={9} height={9} viewBox="0 0 9 9" style={{ pointerEvents: 'none' }}>
          <line
            x1={2}
            y1={8}
            x2={8}
            y2={2}
            stroke="var(--text-muted)"
            strokeWidth={1.25}
            strokeLinecap="round"
          />
          <line
            x1={5.5}
            y1={8}
            x2={8}
            y2={5.5}
            stroke="var(--text-muted)"
            strokeWidth={1.25}
            strokeLinecap="round"
          />
        </svg>
      </div>
    </div>
  );
}
