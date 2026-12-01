import { Eraser, Trash2 } from 'lucide-react';
import type { InkColor, InkMode, InkWidth } from '../../domain/types';
import { useBoardStore } from '../../state/boardStore';

const INK_MODES: readonly { readonly id: InkMode; readonly label: string }[] = [
  { id: 'smooth', label: 'Tinta suave' },
  { id: 'autoshape', label: 'Auto-forma' },
  { id: 'highlighter', label: 'Resaltador' },
];

const INK_SIZES: readonly { readonly size: InkWidth; readonly dotPx: number; readonly label: string }[] = [
  { size: 2, dotPx: 5, label: 'Fino (2px)' },
  { size: 4, dotPx: 8, label: 'Medio (4px)' },
  { size: 7, dotPx: 12, label: 'Grueso (7px)' },
];

const INK_COLORS: readonly { readonly color: InkColor; readonly label: string }[] = [
  { color: '#27272A', label: 'Grafito' },
  { color: '#E4E4E7', label: 'Tinta clara' },
  { color: '#2563EB', label: 'Azul tinta' },
  { color: '#DC2626', label: 'Rojo corrección' },
  { color: '#D97706', label: 'Ámbar' },
];

export function InkBar() {
  const activeTool = useBoardStore((s) => s.activeTool);
  const inkMode = useBoardStore((s) => s.inkMode);
  const inkSize = useBoardStore((s) => s.inkSize);
  const inkColor = useBoardStore((s) => s.inkColor);
  const strokeCount = useBoardStore((s) => s.doc.strokes.length);

  const setActiveTool = useBoardStore((s) => s.setActiveTool);
  const setInkMode = useBoardStore((s) => s.setInkMode);
  const setInkSize = useBoardStore((s) => s.setInkSize);
  const setInkColor = useBoardStore((s) => s.setInkColor);
  const clearStrokes = useBoardStore((s) => s.clearStrokes);

  if (activeTool !== 'pen' && activeTool !== 'arrow' && activeTool !== 'eraser') {
    return null;
  }

  const isPen = activeTool === 'pen';
  const isEraser = activeTool === 'eraser';

  return (
    <div
      className="pv-inkbar"
      role="toolbar"
      aria-label="Tinta Inteligente"
      onPointerDown={(e) => e.stopPropagation()}
    >
      {isPen && (
        <>
          <div className="pv-ink-modes">
            {INK_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                className={`pv-ink-mode-btn${inkMode === m.id ? ' is-active' : ''}`}
                onClick={() => setInkMode(m.id)}
              >
                {m.label}
              </button>
            ))}
          </div>

          <span className="pv-divider-v" aria-hidden="true" />
        </>
      )}

      {!isEraser && (
        <>
          <div className="pv-ink-dots" role="group" aria-label="Grosor de tinta">
            {INK_SIZES.map((s) => (
              <button
                key={s.size}
                type="button"
                className={`pv-size-btn${inkSize === s.size ? ' is-active' : ''}`}
                title={s.label}
                aria-label={s.label}
                onClick={() => setInkSize(s.size)}
              >
                <span
                  style={{
                    width: `${s.dotPx}px`,
                    height: `${s.dotPx}px`,
                    borderRadius: '50%',
                    backgroundColor: 'var(--text-primary)',
                    display: 'block',
                  }}
                />
              </button>
            ))}
          </div>

          <span className="pv-divider-v" aria-hidden="true" />

          <div className="pv-ink-dots" role="group" aria-label="Color de tinta">
            {INK_COLORS.map((c) => (
              <button
                key={c.color}
                type="button"
                className={`pv-color-dot${inkColor === c.color ? ' is-active' : ''}`}
                style={{ backgroundColor: c.color }}
                title={c.label}
                aria-label={c.label}
                onClick={() => setInkColor(c.color)}
              />
            ))}
          </div>

          <span className="pv-divider-v" aria-hidden="true" />
        </>
      )}

      <button
        type="button"
        className={`pv-icon-btn${isEraser ? ' is-active' : ''}`}
        onClick={() => setActiveTool(isEraser ? 'pen' : 'eraser')}
        title="Borrador (E)"
        aria-pressed={isEraser}
      >
        <Eraser size={13} />
        <span>Borrador</span>
      </button>

      <button
        type="button"
        className="pv-icon-btn"
        disabled={strokeCount === 0}
        onClick={clearStrokes}
        title="Limpiar todos los trazos"
      >
        <Trash2 size={13} />
        <span>Limpiar</span>
      </button>
    </div>
  );
}
