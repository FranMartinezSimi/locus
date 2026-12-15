import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Database, Download, HardDrive, X } from 'lucide-react';
import type { TKey } from '../../core/i18n';
import type { AppSettings, GridStyle, Language, ThemeId } from '../../domain/types';
import { isTauriDesktop } from '../../core/persistence/desktopSqlite';
import { useBoardStore } from '../../state/boardStore';
import { useT } from '../useT';

export interface SettingsModalProps {
  readonly open: boolean;
  readonly onClose: () => void;
}

const LANGUAGE_CHOICES: readonly {
  readonly id: Language;
  readonly label: string;
}[] = [
  { id: 'es', label: 'Español' },
  { id: 'en', label: 'English' },
];

const THEME_CHOICES: readonly {
  readonly id: ThemeId;
  readonly labelKey: TKey;
  readonly swatch: string;
}[] = [
  { id: 'white', labelKey: 'topbar.theme.white', swatch: '#FFFFFF' },
  { id: 'cream', labelKey: 'topbar.theme.cream', swatch: '#F5EEDB' },
  { id: 'dark', labelKey: 'topbar.theme.dark', swatch: '#1F2229' },
];

const GRID_CHOICES: readonly {
  readonly id: GridStyle;
  readonly labelKey: TKey;
}[] = [
  { id: 'grid', labelKey: 'settings.grid.grid' },
  { id: 'dots', labelKey: 'settings.grid.dots' },
  { id: 'none', labelKey: 'settings.grid.none' },
];

const DECIMAL_CHOICES: readonly AppSettings['decimals'][] = [2, 3, 4, 6];
const CONFIDENCE_CHOICES: readonly AppSettings['confidenceLevel'][] = [90, 95, 99];

function sanitizeBackupFilename(title: string): string {
  const cleaned = title
    .trim()
    .toLowerCase()
    .replace(/(\.locus|\.pizarra(\.json)?)$/i, '')
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${cleaned.length > 0 ? cleaned : 'locus-backup'}.locus`;
}

export function SettingsModal({ open, onClose }: SettingsModalProps) {
  const { lang, t } = useT();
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
              {t('settings.title')}
            </h2>
            <kbd className="pv-kbd">⌘,</kbd>
          </div>
          <button
            type="button"
            className="pv-icon-btn is-square"
            onClick={onClose}
            aria-label={lang === 'en' ? 'Close settings' : 'Cerrar configuración'}
            title={lang === 'en' ? 'Close (Esc)' : 'Cerrar (Esc)'}
          >
            <X size={15} />
          </button>
        </div>

        <div className="pv-modal-body">
          {/* 1. Appearance */}
          <section className="pv-settings-section">
            <h3 className="pv-settings-section-title">{t('settings.appearance')}</h3>

            <div className="pv-settings-row">
              <div className="pv-settings-row-info">
                <div className="pv-settings-row-label">{t('settings.language')}</div>
                <div className="pv-settings-row-desc">
                  {lang === 'en' ? 'Interface language' : 'Idioma de la interfaz'}
                </div>
              </div>
              <div className="pv-segmented" role="radiogroup" aria-label={t('settings.language')}>
                {LANGUAGE_CHOICES.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={settings.language === opt.id}
                    className={`pv-seg-btn${settings.language === opt.id ? ' is-active' : ''}`}
                    onClick={() => updateSettings({ language: opt.id })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="pv-settings-row">
              <div className="pv-settings-row-info">
                <div className="pv-settings-row-label">{t('settings.theme')}</div>
                <div className="pv-settings-row-desc">
                  {lang === 'en' ? 'Paper surface and contrast' : 'Superficie de papel y contraste'}
                </div>
              </div>
              <div className="pv-segmented" role="radiogroup" aria-label={t('settings.theme')}>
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
                    <span>{t(opt.labelKey)}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="pv-settings-row">
              <div className="pv-settings-row-info">
                <div className="pv-settings-row-label">{t('settings.gridStyle')}</div>
                <div className="pv-settings-row-desc">
                  {lang === 'en'
                    ? 'Visual pattern of the infinite plane'
                    : 'Patrón visual del plano infinito'}
                </div>
              </div>
              <div className="pv-segmented" role="radiogroup" aria-label={t('settings.gridStyle')}>
                {GRID_CHOICES.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={settings.gridStyle === opt.id}
                    className={`pv-seg-btn${settings.gridStyle === opt.id ? ' is-active' : ''}`}
                    onClick={() => updateSettings({ gridStyle: opt.id })}
                  >
                    {t(opt.labelKey)}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* 2. Math & Rigor */}
          <section className="pv-settings-section">
            <h3 className="pv-settings-section-title">{t('settings.math')}</h3>

            <div className="pv-settings-row">
              <div className="pv-settings-row-info">
                <div className="pv-settings-row-label">{t('settings.decimals')}</div>
                <div className="pv-settings-row-desc">
                  {lang === 'en'
                    ? 'Numeric precision in results'
                    : 'Precisión numérica en resultados'}
                </div>
              </div>
              <div className="pv-segmented" role="radiogroup" aria-label={t('settings.decimals')}>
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
                <div className="pv-settings-row-label">{t('settings.confidence')}</div>
                <div className="pv-settings-row-desc">
                  {lang === 'en'
                    ? 'Confidence bands in linear regression'
                    : 'Bandas de confianza en regresión lineal'}
                </div>
              </div>
              <div className="pv-segmented" role="radiogroup" aria-label={t('settings.confidence')}>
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
                <div className="pv-settings-row-label">{t('settings.stdMode')}</div>
                <div className="pv-settings-row-desc">
                  {lang === 'en'
                    ? 'Divisor used in statistical summaries'
                    : 'Divisor utilizado en resúmenes estadísticos'}
                </div>
              </div>
              <div
                className="pv-segmented"
                role="radiogroup"
                aria-label={t('settings.stdMode')}
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={settings.defaultStdMode === 'sample'}
                  className={`pv-seg-btn${settings.defaultStdMode === 'sample' ? ' is-active' : ''}`}
                  onClick={() => updateSettings({ defaultStdMode: 'sample' })}
                >
                  {t('settings.std.sample')}
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={settings.defaultStdMode === 'population'}
                  className={`pv-seg-btn${settings.defaultStdMode === 'population' ? ' is-active' : ''}`}
                  onClick={() => updateSettings({ defaultStdMode: 'population' })}
                >
                  {t('settings.std.population')}
                </button>
              </div>
            </div>
          </section>

          {/* 3. Ink & Tablet */}
          <section className="pv-settings-section">
            <h3 className="pv-settings-section-title">{t('settings.ink')}</h3>

            <div className="pv-settings-row">
              <div className="pv-settings-row-info">
                <div className="pv-settings-row-label">{t('settings.autoShapeDefault')}</div>
                <div className="pv-settings-row-desc">
                  {lang === 'en'
                    ? 'Converts clean strokes into lines, arrows, ellipses, or rectangles'
                    : 'Convierte trazos limpios en líneas, flechas, elipses o rectángulos'}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.autoShapeDefault}
                aria-label={t('settings.autoShapeDefault')}
                className={`pv-switch${settings.autoShapeDefault ? ' is-checked' : ''}`}
                onClick={() => updateSettings({ autoShapeDefault: !settings.autoShapeDefault })}
              >
                <span className="pv-switch-thumb" />
              </button>
            </div>
          </section>

          {/* 4. Locus & Storage */}
          <section className="pv-settings-section">
            <h3 className="pv-settings-section-title">{t('settings.storage')}</h3>

            <div className="pv-brand-card">
              <div className="pv-brand-header">
                <div className="pv-brand-title-row">
                  <span className="pv-brand-name">Locus</span>
                  <span className="pv-brand-version">{t('app.version')}</span>
                </div>
                <span className="pv-storage-badge">
                  {tauriDesktop ? <Database size={12} /> : <HardDrive size={12} />}
                  <span>
                    {tauriDesktop ? t('settings.storageSqlite') : t('settings.storageIdb')}
                  </span>
                </span>
              </div>
              <p className="pv-brand-tagline">{t('app.tagline')}</p>
              <div className="pv-brand-actions">
                <button
                  type="button"
                  className="pv-secondary-btn"
                  onClick={handleExportBackup}
                >
                  <Download size={13} />
                  <span>{t('settings.exportBackup')}</span>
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
