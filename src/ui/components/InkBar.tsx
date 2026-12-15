import { Eraser, Trash2 } from 'lucide-react';
import type { TKey } from '../../core/i18n';
import type { InkColor, InkMode, InkWidth } from '../../domain/types';
import { useBoardStore } from '../../state/boardStore';
import { useT } from '../useT';

const INK_MODES: readonly { readonly id: InkMode; readonly labelKey: TKey }[] = [
  { id: 'smooth', labelKey: 'ink.smooth' },
  { id: 'autoshape', labelKey: 'ink.autoshape' },
  { id: 'highlighter', labelKey: 'ink.highlighter' },
];

const INK_SIZES: readonly {
  readonly size: InkWidth;
  readonly dotPx: number;
  readonly labelEs: string;
  readonly labelEn: string;
}[] = [
  { size: 2, dotPx: 5, labelEs: 'Fino (2px)', labelEn: 'Fine (2px)' },
  { size: 4, dotPx: 8, labelEs: 'Medio (4px)', labelEn: 'Medium (4px)' },
  { size: 7, dotPx: 12, labelEs: 'Grueso (7px)', labelEn: 'Bold (7px)' },
];

const INK_COLORS: readonly {
  readonly color: InkColor;
  readonly labelEs: string;
  readonly labelEn: string;
}[] = [
  { color: '#27272A', labelEs: 'Grafito', labelEn: 'Graphite' },
  { color: '#E4E4E7', labelEs: 'Tinta clara', labelEn: 'Light ink' },
  { color: '#2563EB', labelEs: 'Azul tinta', labelEn: 'Ink blue' },
  { color: '#DC2626', labelEs: 'Rojo corrección', labelEn: 'Correction red' },
  { color: '#D97706', labelEs: 'Ámbar', labelEn: 'Amber' },
];

export function InkBar() {
  const { lang, t } = useT();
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
      aria-label={t('settings.ink')}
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
                {t(m.labelKey)}
              </button>
            ))}
          </div>

          <span className="pv-divider-v" aria-hidden="true" />
        </>
      )}

      {!isEraser && (
        <>
          <div
            className="pv-ink-dots"
            role="group"
            aria-label={lang === 'en' ? 'Stroke width' : 'Grosor de tinta'}
          >
            {INK_SIZES.map((s) => {
              const label = lang === 'en' ? s.labelEn : s.labelEs;
              return (
                <button
                  key={s.size}
                  type="button"
                  className={`pv-size-btn${inkSize === s.size ? ' is-active' : ''}`}
                  title={label}
                  aria-label={label}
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
              );
            })}
          </div>

          <span className="pv-divider-v" aria-hidden="true" />

          <div
            className="pv-ink-dots"
            role="group"
            aria-label={lang === 'en' ? 'Ink color' : 'Color de tinta'}
          >
            {INK_COLORS.map((c) => {
              const label = lang === 'en' ? c.labelEn : c.labelEs;
              return (
                <button
                  key={c.color}
                  type="button"
                  className={`pv-color-dot${inkColor === c.color ? ' is-active' : ''}`}
                  style={{ backgroundColor: c.color }}
                  title={label}
                  aria-label={label}
                  onClick={() => setInkColor(c.color)}
                />
              );
            })}
          </div>

          <span className="pv-divider-v" aria-hidden="true" />
        </>
      )}

      <button
        type="button"
        className={`pv-icon-btn${isEraser ? ' is-active' : ''}`}
        onClick={() => setActiveTool(isEraser ? 'pen' : 'eraser')}
        title={`${t('ink.eraser')} (E)`}
        aria-pressed={isEraser}
      >
        <Eraser size={13} />
        <span>{t('ink.eraser')}</span>
      </button>

      <button
        type="button"
        className="pv-icon-btn"
        disabled={strokeCount === 0}
        onClick={clearStrokes}
        title={t('ink.clear')}
      >
        <Trash2 size={13} />
        <span>{t('ink.clear')}</span>
      </button>
    </div>
  );
}
