import React, { useEffect, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { ShapeNodeData } from '../../../domain/types';
import { useBoardStore } from '../../../state/boardStore';

export interface ShapeNodeProps {
  readonly node: ShapeNodeData;
  readonly selected: boolean;
  readonly onStartConnect: (fromNodeId: string, e: React.PointerEvent) => void;
  readonly onEndConnect: (toNodeId: string) => void;
}

export function ShapeNode({
  node,
  selected,
  onStartConnect,
  onEndConnect,
}: ShapeNodeProps): React.JSX.Element {
  const cameraZoom = useBoardStore((s) => s.camera.zoom);
  const moveNode = useBoardStore((s) => s.moveNode);
  const updateNode = useBoardStore((s) => s.updateNode);
  const deleteNode = useBoardStore((s) => s.deleteNode);
  const selectNode = useBoardStore((s) => s.selectNode);

  const [hovered, setHovered] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(node.label);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    moved: boolean;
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
    e.stopPropagation();
    selectNode(node.id);
    dragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      originX: node.x,
      originY: node.y,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const dx = (e.clientX - drag.startClientX) / (cameraZoom || 1);
    const dy = (e.clientY - drag.startClientY) / (cameraZoom || 1);
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) drag.moved = true;
    moveNode(node.id, Math.round(drag.originX + dx), Math.round(drag.originY + dy), false);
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
      const dx = (e.clientX - drag.startClientX) / (cameraZoom || 1);
      const dy = (e.clientY - drag.startClientY) / (cameraZoom || 1);
      moveNode(node.id, Math.round(drag.originX + dx), Math.round(drag.originY + dy), true);
    }
  };

  const strokeColor = selected ? 'var(--accent)' : 'var(--border-strong)';
  const strokeWidth = selected ? 2 : 1.5;

  return (
    <div
      data-node-id={node.id}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onDoubleClick={(e) => {
        e.stopPropagation();
        setEditing(true);
      }}
      style={{
        position: 'relative',
        width,
        height,
        cursor: editing ? 'text' : 'grab',
        userSelect: 'none',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {/* Crisp Vector Shape */}
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        style={{
          position: 'absolute',
          inset: 0,
          overflow: 'visible',
          filter: 'drop-shadow(0 3px 10px rgba(0,0,0,0.06))',
        }}
      >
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
            points={`${width / 2},2 ${width - 2},${height / 2} ${width / 2},${height - 2} 2,${height / 2}`}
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

      {/* Delete button on hover */}
      {(hovered || selected) && (
        <button
          type="button"
          title="Eliminar forma"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            deleteNode(node.id);
          }}
          style={{
            position: 'absolute',
            top: -10,
            right: -6,
            zIndex: 4,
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
            boxShadow: '0 2px 6px rgba(0,0,0,0.08)',
          }}
        >
          <Trash2 size={11} />
        </button>
      )}

      {/* Left Input Port */}
      <div
        data-port="in"
        data-port-node-id={node.id}
        title="Conectar entrada"
        onPointerUp={(e) => {
          e.stopPropagation();
          onEndConnect(node.id);
        }}
        style={{
          position: 'absolute',
          left: -7,
          top: '50%',
          transform: 'translateY(-50%)',
          width: 13,
          height: 13,
          borderRadius: '50%',
          background: 'var(--bg-card)',
          border: '2px solid var(--accent)',
          cursor: 'crosshair',
          zIndex: 5,
          opacity: hovered || selected ? 1 : 0.72,
        }}
      />

      {/* Right Output Port */}
      <div
        data-port="out"
        data-port-node-id={node.id}
        title="Arrastra para conectar"
        onPointerDown={(e) => {
          e.stopPropagation();
          onStartConnect(node.id, e);
        }}
        style={{
          position: 'absolute',
          right: -7,
          top: '50%',
          transform: 'translateY(-50%)',
          width: 13,
          height: 13,
          borderRadius: '50%',
          background: 'var(--accent)',
          border: '2px solid var(--bg-card)',
          cursor: 'crosshair',
          zIndex: 5,
          opacity: hovered || selected ? 1 : 0.8,
        }}
      />
    </div>
  );
}
