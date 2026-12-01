import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Database, Download, HardDrive, X } from 'lucide-react';
import type { AppSettings, GridStyle, ThemeId } from '../../domain/types';
import { isTauriDesktop } from '../../core/persistence/desktopSqlite';
import { useBoardStore } from '../../state/boardStore';

export interface SettingsModalProps {
  readonly open: boolean;
  readonly onClose: () => void;
}

const THEME_CHOICES: readonly {
  readonly id: ThemeId;
  readonly label: string;
  readonly swatch: string;
}[] = [
  { id: 'white', label: 'Papel Blanco', swatch: '#FFFFFF' },
  { id: 'cream', label: 'Papel Crema', swatch: '#F5EEDB' },
  { id: 'dark', label: 'Oscuro', swatch: '#1F2229' },
];

const GRID_CHOICES: readonly {
  readonly id: GridStyle;
  readonly label: string;
}[] = [
  { id: 'grid', label: 'Cuadrícula fina' },
  { id: 'dots', label: 'Puntos' },
  { id: 'none', label: 'Papel liso' },
];

const DECIMAL_CHOICES: readonly AppSettings['decimals'][] = [2, 3, 4, 6];
const CONFIDENCE_CHOICES: readonly AppSettings['confidenceLevel'][] = [90, 95, 99];

function sanitizeBackupFilename(title: string): string {
  const cleaned = title
    .trim()
    .toLowerCase()
    .replace(/\.pizarra(\.json)?$/i, '')
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${cleaned.length > 0 ? cleaned : 'locus-respaldo'}.pizarra.json`;
}

export function SettingsModal({ open, onClose }: SettingsModalProps) {
  const theme = useBoardStore((s) => s.doc.theme);
  const title = useBoardStore((s) => s.doc.title);
  const settings = useBoardStore((s) => s.settings);
  const setTheme = useBoardStore((s) => s.setTheme);
  const updateSettings = useBoardStore((s) => s.updateSettings);
  const exportDocument = useBoardStore((s) => s.exportDocument);

  useEffect(() => {
    if (!open) {
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  const tauriDesktop = isTauriDesktop();

  const handleExportBackup = () => {
    const json = exportDocument();
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = sanitizeBackupFilename(title);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return createPortal(
    <div
      className="pv-modal-backdrop"
      role="presentation"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className="pv-modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="locus-settings-title"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="pv-modal-header">
          <div className="pv-modal-title-group">
            <h2 id="locus-settings-title" className="pv-modal-title">
              Configuración
            </h2>
            <kbd className="pv-kbd">⌘,</kbd>
          </div>
          <button
            type="button"
            className="pv-icon-btn is-square"
            onClick={onClose}
            aria-label="Cerrar configuración"
            title="Cerrar (Esc)"
          >
            <X size={15} />
          </button>
        </div>

        <div className="pv-modal-body">
          {/* 1. Apariencia */}
          <section className="pv-settings-section">
            <h3 className="pv-settings-section-title">Apariencia</h3>

            <div className="pv-settings-row">
              <div className="pv-settings-row-info">
                <div className="pv-settings-row-label">Tema</div>
                <div className="pv-settings-row-desc">Superficie de papel y contraste</div>
              </div>
              <div className="pv-segmented" role="radiogroup" aria-label="Tema">
                {THEME_CHOICES.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={theme === opt.id}
                    className={`pv-seg-btn${theme === opt.id ? ' is-active' : ''}`}
                    onClick={() => setTheme(opt.id)}
                  >
                    <span
                      className="pv-settings-swatch"
                      style={{ backgroundColor: opt.swatch }}
                      aria-hidden="true"
                    />
                    <span>{opt.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="pv-settings-row">
              <div className="pv-settings-row-info">
                <div className="pv-settings-row-label">Fondo de lienzo</div>
                <div className="pv-settings-row-desc">Patrón visual del plano infinito</div>
              </div>
              <div className="pv-segmented" role="radiogroup" aria-label="Fondo de lienzo">
                {GRID_CHOICES.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={settings.gridStyle === opt.id}
                    className={`pv-seg-btn${settings.gridStyle === opt.id ? ' is-active' : ''}`}
                    onClick={() => updateSettings({ gridStyle: opt.id })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* 2. Matemática y Rigor */}
          <section className="pv-settings-section">
            <h3 className="pv-settings-section-title">Matemática y Rigor</h3>

            <div className="pv-settings-row">
              <div className="pv-settings-row-info">
                <div className="pv-settings-row-label">Decimales por defecto</div>
                <div className="pv-settings-row-desc">Precisión numérica en resultados</div>
              </div>
              <div className="pv-segmented" role="radiogroup" aria-label="Decimales por defecto">
                {DECIMAL_CHOICES.map((dec) => (
                  <button
                    key={dec}
                    type="button"
                    role="radio"
                    aria-checked={settings.decimals === dec}
                    className={`pv-seg-btn pv-mono-num${settings.decimals === dec ? ' is-active' : ''}`}
                    onClick={() => updateSettings({ decimals: dec })}
                  >
                    {dec}
                  </button>
                ))}
              </div>
            </div>

            <div className="pv-settings-row">
              <div className="pv-settings-row-info">
                <div className="pv-settings-row-label">Nivel de confianza OLS</div>
                <div className="pv-settings-row-desc">Bandas de confianza en regresión lineal</div>
              </div>
              <div className="pv-segmented" role="radiogroup" aria-label="Nivel de confianza OLS">
                {CONFIDENCE_CHOICES.map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    role="radio"
                    aria-checked={settings.confidenceLevel === lvl}
                    className={`pv-seg-btn pv-mono-num${settings.confidenceLevel === lvl ? ' is-active' : ''}`}
                    onClick={() => updateSettings({ confidenceLevel: lvl })}
                  >
                    {lvl}%
                  </button>
                ))}
              </div>
            </div>

            <div className="pv-settings-row">
              <div className="pv-settings-row-info">
                <div className="pv-settings-row-label">Desviación estándar por defecto</div>
                <div className="pv-settings-row-desc">Divisor utilizado en resúmenes estadísticos</div>
              </div>
              <div
                className="pv-segmented"
                role="radiogroup"
                aria-label="Desviación estándar por defecto"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={settings.defaultStdMode === 'sample'}
                  className={`pv-seg-btn${settings.defaultStdMode === 'sample' ? ' is-active' : ''}`}
                  onClick={() => updateSettings({ defaultStdMode: 'sample' })}
                >
                  Muestral (n−1)
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={settings.defaultStdMode === 'population'}
                  className={`pv-seg-btn${settings.defaultStdMode === 'population' ? ' is-active' : ''}`}
                  onClick={() => updateSettings({ defaultStdMode: 'population' })}
                >
                  Poblacional (n)
                </button>
              </div>
            </div>
          </section>

          {/* 3. Tinta y Tableta */}
          <section className="pv-settings-section">
            <h3 className="pv-settings-section-title">Tinta y Tableta</h3>

            <div className="pv-settings-row">
              <div className="pv-settings-row-info">
                <div className="pv-settings-row-label">Auto-forma activada por defecto</div>
                <div className="pv-settings-row-desc">
                  Convierte trazos limpios en líneas, flechas, elipses o rectángulos
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.autoShapeDefault}
                aria-label="Auto-forma activada por defecto"
                className={`pv-switch${settings.autoShapeDefault ? ' is-checked' : ''}`}
                onClick={() => updateSettings({ autoShapeDefault: !settings.autoShapeDefault })}
              >
                <span className="pv-switch-thumb" />
              </button>
            </div>
          </section>

          {/* 4. Locus y Almacenamiento */}
          <section className="pv-settings-section">
            <h3 className="pv-settings-section-title">Locus y Almacenamiento</h3>

            <div className="pv-brand-card">
              <div className="pv-brand-header">
                <div className="pv-brand-title-row">
                  <span className="pv-brand-name">Locus</span>
                  <span className="pv-brand-version">v0.1.0</span>
                </div>
                <span className="pv-storage-badge">
                  {tauriDesktop ? <Database size={12} /> : <HardDrive size={12} />}
                  <span>{tauriDesktop ? 'SQLite nativo' : 'IndexedDB local'}</span>
                </span>
              </div>
              <p className="pv-brand-tagline">
                El plano silencioso donde datos y matemáticas piensan juntos
              </p>
              <div className="pv-brand-actions">
                <button
                  type="button"
                  className="pv-secondary-btn"
                  onClick={handleExportBackup}
                >
                  <Download size={13} />
                  <span>Exportar respaldo (.pizarra.json)</span>
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>,
    document.body,
  );
}
