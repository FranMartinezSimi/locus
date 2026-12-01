import React, { useEffect, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { ShapeKind, ShapeNodeData } from '../../../domain/types';
import { useBoardStore } from '../../../state/boardStore';

export interface ShapeNodeProps {
  readonly node: ShapeNodeData;
  readonly selected: boolean;
  readonly onStartConnect: (
    fromNodeId: string,
    e: React.PointerEvent,
    portSide?: 'in' | 'out',
  ) => void;
  readonly onEndConnect: (toNodeId: string, portSide?: 'in' | 'out') => void;
}

const SHAPE_OPTIONS: ReadonlyArray<{ readonly kind: ShapeKind; readonly label: string }> = [
  { kind: 'rect', label: 'Rectángulo' },
  { kind: 'ellipse', label: 'Elipse' },
  { kind: 'diamond', label: 'Rombo' },
];

const ACCENT_OPTIONS: ReadonlyArray<{
  readonly value: string | undefined;
  readonly swatch: string;
  readonly label: string;
}> = [
  { value: undefined, swatch: 'var(--border-strong)', label: 'Predeterminado' },
  { value: '#2563EB', swatch: '#2563EB', label: 'Azul' },
  { value: '#059669', swatch: '#059669', label: 'Verde' },
  { value: '#D97706', swatch: '#D97706', label: 'Ámbar' },
  { value: '#DC2626', swatch: '#DC2626', label: 'Rojo' },
];

const MIN_SHAPE_W = 100;
const MIN_SHAPE_H = 56;

export function ShapeNode({
  node,
  selected,
  onStartConnect,
  onEndConnect,
}: ShapeNodeProps): React.JSX.Element {
  const moveNode = useBoardStore((s) => s.moveNode);
  const resizeNode = useBoardStore((s) => s.resizeNode);
  const updateNode = useBoardStore((s) => s.updateNode);
  const deleteNode = useBoardStore((s) => s.deleteNode);
  const selectNode = useBoardStore((s) => s.selectNode);

  const [hovered, setHovered] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(node.label);
  const [portHover, setPortHover] = useState<'in' | 'out' | null>(null);
  const [resizing, setResizing] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    moved: boolean;
    lastX: number;
    lastY: number;
  } | null>(null);

  const resizeRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startW: number;
    startH: number;
    moved: boolean;
    lastW: number;
    lastH: number;
  } | null>(null);

  useEffect(() => {
    if (!editing) setDraft(node.label);
  }, [node.label, editing]);

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editing]);

  const width = node.width;
  const height = node.height ?? 88;

  const commitLabel = (): void => {
    setEditing(false);
    const trimmed = draft.trim() || 'Forma';
    if (trimmed !== node.label) {
      updateNode(node.id, (n) =>
        n.type === 'shape' ? { ...n, label: trimmed, title: trimmed } : n,
      );
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0 || editing) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, input, [data-port], [data-shape-toolbar], [data-resize-handle]')) {
      return;
    }
    e.stopPropagation();
    selectNode(node.id);
    dragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: node.x,
      originY: node.y,
      moved: false,
      lastX: node.x,
      lastY: node.y,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const zoom = useBoardStore.getState().camera.zoom || 1;
    const dx = (e.clientX - drag.startClientX) / zoom;
    const dy = (e.clientY - drag.startClientY) / zoom;
    if (!drag.moved && Math.hypot(dx, dy) < 2) return;
    drag.moved = true;
    const nextX = Math.round(drag.originX + dx);
    const nextY = Math.round(drag.originY + dy);
    drag.lastX = nextX;
    drag.lastY = nextY;
    moveNode(node.id, nextX, nextY, false);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    e.stopPropagation();
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (drag.moved) {
      moveNode(node.id, drag.lastX, drag.lastY, true);
    }
  };

  const handleResizePointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return;
    e.stopPropagation();
    selectNode(node.id);
    setResizing(true);
    resizeRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startW: width,
      startH: height,
      moved: false,
      lastW: width,
      lastH: height,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleResizePointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    const r = resizeRef.current;
    if (!r || r.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const zoom = useBoardStore.getState().camera.zoom || 1;
    const dx = (e.clientX - r.startClientX) / zoom;
    const dy = (e.clientY - r.startClientY) / zoom;
    if (!r.moved && Math.hypot(dx, dy) < 2) return;
    r.moved = true;
    const nextW = Math.max(MIN_SHAPE_W, Math.round(r.startW + dx));
    const nextH = Math.max(MIN_SHAPE_H, Math.round(r.startH + dy));
    r.lastW = nextW;
    r.lastH = nextH;
    resizeNode(node.id, nextW, nextH, false);
  };

  const finishResize = (e: React.PointerEvent<HTMLDivElement>): void => {
    const r = resizeRef.current;
    if (!r || r.pointerId !== e.pointerId) return;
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

  const strokeColor = node.accent ?? (selected ? 'var(--accent)' : 'var(--border-strong)');
  const strokeWidth = selected ? 2 : 1.5;

  const diamondPoints = `${width / 2},2 ${width - 2},${height / 2} ${width / 2},${height - 2} 2,${height / 2}`;

  return (
    <div
      data-node-id={node.id}
      data-node-type="shape"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onDoubleClick={(e) => {
        e.stopPropagation();
        setEditing(true);
      }}
      style={{
        position: 'absolute',
        left: node.x,
        top: node.y,
        width,
        height,
        cursor: editing ? 'text' : 'grab',
        userSelect: 'none',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {/* Compact Floating Mini-Pill when Selected (not editing text) */}
      {selected && !editing && (
        <div
          data-shape-toolbar="true"
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            top: -36,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 10,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            padding: '3px 6px',
            borderRadius: 999,
            background: 'var(--bg-card)',
            border: '1px solid var(--border-subtle)',
            boxShadow: 'var(--shadow-card)',
            whiteSpace: 'nowrap',
          }}
        >
          {SHAPE_OPTIONS.map(({ kind, label }) => {
            const active = node.shapeKind === kind;
            return (
              <button
                key={kind}
                type="button"
                title={label}
                aria-label={label}
                onClick={(e) => {
                  e.stopPropagation();
                  if (node.shapeKind !== kind) {
                    updateNode(node.id, (n) =>
                      n.type === 'shape' ? { ...n, shapeKind: kind } : n,
                    );
                  }
                }}
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: 999,
                  border: active ? '1px solid var(--accent)' : '1px solid transparent',
                  background: active ? 'var(--bg-pill-accent)' : 'transparent',
                  color: active ? 'var(--accent)' : 'var(--text-secondary)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  padding: 0,
                }}
              >
                {kind === 'rect' && (
                  <svg width={12} height={12} viewBox="0 0 12 12">
                    <rect
                      x={1.5}
                      y={2.5}
                      width={9}
                      height={7}
                      rx={2}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={1.4}
                    />
                  </svg>
                )}
                {kind === 'ellipse' && (
                  <svg width={12} height={12} viewBox="0 0 12 12">
                    <ellipse
                      cx={6}
                      cy={6}
                      rx={4.5}
                      ry={3.5}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={1.4}
                    />
                  </svg>
                )}
                {kind === 'diamond' && (
                  <svg width={12} height={12} viewBox="0 0 12 12">
                    <polygon
                      points="6,1.2 10.8,6 6,10.8 1.2,6"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={1.4}
                      strokeLinejoin="round"
                    />
                  </svg>
                )}
              </button>
            );
          })}

          <span
            style={{
              width: 1,
              height: 14,
              background: 'var(--border-subtle)',
              margin: '0 2px',
            }}
          />

          {ACCENT_OPTIONS.map(({ value, swatch, label }) => {
            const active = node.accent === value;
            return (
              <button
                key={label}
                type="button"
                title={`Borde: ${label}`}
                aria-label={`Borde: ${label}`}
                onClick={(e) => {
                  e.stopPropagation();
                  updateNode(node.id, (n) =>
                    n.type === 'shape' ? { ...n, accent: value } : n,
                  );
                }}
                style={{
                  width: 16,
                  height: 16,
                  borderRadius: '50%',
                  border: active ? '2px solid var(--text-primary)' : '1px solid var(--border-subtle)',
                  background: swatch,
                  cursor: 'pointer',
                  padding: 0,
                  boxSizing: 'border-box',
                  transform: active ? 'scale(1.12)' : 'scale(1)',
                  transition: 'transform 100ms ease',
                }}
              />
            );
          })}
        </div>
      )}

      {/* Crisp Vector Shape with Selection Halo & Dark-Mode-Visible Shadow */}
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        style={{
          position: 'absolute',
          inset: 0,
          overflow: 'visible',
          filter: 'drop-shadow(0 4px 12px rgba(0, 0, 0, 0.22))',
          pointerEvents: 'none',
        }}
      >
        {selected && node.shapeKind === 'rect' && (
          <rect
            x={2}
            y={2}
            width={width - 4}
            height={height - 4}
            rx={12}
            fill="none"
            stroke="var(--accent-soft)"
            strokeWidth={8}
          />
        )}
        {selected && node.shapeKind === 'ellipse' && (
          <ellipse
            cx={width / 2}
            cy={height / 2}
            rx={width / 2 - 2}
            ry={height / 2 - 2}
            fill="none"
            stroke="var(--accent-soft)"
            strokeWidth={8}
          />
        )}
        {selected && node.shapeKind === 'diamond' && (
          <polygon
            points={diamondPoints}
            fill="none"
            stroke="var(--accent-soft)"
            strokeWidth={8}
            strokeLinejoin="round"
          />
        )}

        {node.shapeKind === 'rect' && (
          <rect
            x={2}
            y={2}
            width={width - 4}
            height={height - 4}
            rx={12}
            fill="var(--bg-card)"
            stroke={strokeColor}
            strokeWidth={strokeWidth}
          />
        )}
        {node.shapeKind === 'ellipse' && (
          <ellipse
            cx={width / 2}
            cy={height / 2}
            rx={width / 2 - 2}
            ry={height / 2 - 2}
            fill="var(--bg-card)"
            stroke={strokeColor}
            strokeWidth={strokeWidth}
          />
        )}
        {node.shapeKind === 'diamond' && (
          <polygon
            points={diamondPoints}
            fill="var(--bg-card)"
            stroke={strokeColor}
            strokeWidth={strokeWidth}
            strokeLinejoin="round"
          />
        )}
      </svg>

      {/* Editable Centered Label */}
      <div
        style={{
          position: 'relative',
          zIndex: 1,
          padding: node.shapeKind === 'diamond' ? '0 26px' : '0 16px',
          textAlign: 'center',
          width: '100%',
          boxSizing: 'border-box',
        }}
      >
        {editing ? (
          <input
            ref={inputRef}
            value={draft}
            onPointerDown={(e) => e.stopPropagation()}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitLabel}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitLabel();
              if (e.key === 'Escape') {
                setDraft(node.label);
                setEditing(false);
              }
            }}
            style={{
              width: '100%',
              textAlign: 'center',
              fontSize: 12.5,
              fontWeight: 500,
              fontFamily: 'var(--font-sans)',
              background: 'var(--bg-subtle)',
              color: 'var(--text-primary)',
              border: '1px solid var(--accent)',
              borderRadius: 6,
              padding: '2px 6px',
              outline: 'none',
            }}
          />
        ) : (
          <span
            style={{
              fontSize: 12.5,
              fontWeight: 500,
              color: 'var(--text-primary)',
              fontFamily: 'var(--font-sans)',
              lineHeight: 1.3,
              wordBreak: 'break-word',
            }}
          >
            {node.label}
          </span>
        )}
      </div>

      {/* Delete button on hover/selected */}
      {(hovered || selected) && (
        <button
          type="button"
          title="Eliminar forma"
          aria-label="Eliminar forma"
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            deleteNode(node.id);
          }}
          style={{
            position: 'absolute',
            top: -10,
            right: -6,
            zIndex: 6,
            width: 22,
            height: 22,
            borderRadius: 999,
            border: '1px solid var(--border-subtle)',
            background: 'var(--bg-card)',
            color: 'var(--text-muted)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            boxShadow: '0 2px 6px rgba(0,0,0,0.14)',
          }}
        >
          <Trash2 size={11} />
        </button>
      )}

      {/* Left Port (22x22 hitbox with 11px dot, bidirectional) */}
      <div
        data-port="in"
        data-node-id={node.id}
        data-port-node-id={node.id}
        title="Arrastra o suelta aquí para conectar"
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
        onDoubleClick={(e) => e.stopPropagation()}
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
          zIndex: 6,
        }}
      >
        <span
          style={{
            width: 11,
            height: 11,
            borderRadius: '50%',
            boxSizing: 'border-box',
            background: portHover === 'in' ? 'var(--accent)' : 'var(--bg-card)',
            border: '2px solid var(--accent)',
            opacity: hovered || selected || portHover === 'in' ? 1 : 0.72,
            transform: `scale(${portHover === 'in' ? 1.25 : 1})`,
            boxShadow: portHover === 'in' ? '0 0 0 4px var(--accent-soft)' : 'none',
            transition: 'transform 110ms ease, background 110ms ease, box-shadow 110ms ease, opacity 110ms ease',
            pointerEvents: 'none',
          }}
        />
      </div>

      {/* Right Port (22x22 hitbox with 11px dot, bidirectional) */}
      <div
        data-port="out"
        data-node-id={node.id}
        data-port-node-id={node.id}
        title="Arrastra o suelta aquí para conectar"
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
        onDoubleClick={(e) => e.stopPropagation()}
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
          zIndex: 6,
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
            opacity: hovered || selected || portHover === 'out' ? 1 : 0.78,
            transform: `scale(${portHover === 'out' ? 1.25 : 1})`,
            boxShadow: portHover === 'out' ? '0 0 0 4px var(--accent-soft)' : 'none',
            transition: 'transform 110ms ease, background 110ms ease, box-shadow 110ms ease, opacity 110ms ease',
            pointerEvents: 'none',
          }}
        />
      </div>

      {/* Bottom-right subtle resize handle */}
      <div
        data-resize-handle="true"
        title="Arrastra para redimensionar"
        onPointerDown={handleResizePointerDown}
        onPointerMove={handleResizePointerMove}
        onPointerUp={finishResize}
        onPointerCancel={finishResize}
        onDoubleClick={(e) => e.stopPropagation()}
        style={{
          position: 'absolute',
          right: -2,
          bottom: -2,
          width: 16,
          height: 16,
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'flex-end',
          padding: 3,
          boxSizing: 'border-box',
          cursor: 'nwse-resize',
          opacity: hovered || selected || resizing ? 0.85 : 0,
          transition: 'opacity 120ms ease',
          zIndex: 6,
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
