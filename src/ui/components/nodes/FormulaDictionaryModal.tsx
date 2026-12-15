import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, Plus, Search, X } from 'lucide-react';
import { FORMULA_CATALOG, type FormulaCategory, type FormulaDoc } from '../../../core/math';
import { useT } from '../../useT';

export interface FormulaDictionaryModalProps {
  readonly open: boolean;
  readonly nodeTitle: string;
  readonly activeColumn?: string;
  readonly secondColumn?: string;
  readonly onClose: () => void;
  readonly onInsert: (exampleLine: string) => void;
}

const CATEGORIES: readonly ('Todas' | FormulaCategory)[] = [
  'Todas',
  'Estadística',
  'Cálculo',
  'Distribuciones',
  'Matemática',
  'Constantes',
];

const CATEGORY_LABELS_EN: Readonly<Record<'Todas' | FormulaCategory, string>> = {
  Todas: 'All',
  Estadística: 'Statistics',
  Cálculo: 'Calculus',
  Distribuciones: 'Distributions',
  Matemática: 'Math',
  Constantes: 'Constants',
};

const HOW_IT_WORKS: Readonly<Record<string, string>> = {
  mean: 'Suma los valores finitos y divide por n. Omite automáticamente nulos/NaN y muestra n + cantidad omitida.',
  median: 'Ordena los valores finitos y toma el punto medio (o promedio de los dos centrales si n es par).',
  std: 'Calcula √[ Σ(xᵢ − x̄)² / (n − 1) ] con algoritmo de Welford. Requiere al menos 2 valores válidos.',
  stdPop: 'Calcula √[ Σ(xᵢ − μ)² / n ] asumiendo que los datos representan la población completa.',
  var: 'Varianza muestral s² = Σ(xᵢ − x̄)² / (n − 1) con corrección de Bessel.',
  varPop: 'Varianza poblacional σ² = Σ(xᵢ − μ)² / n sin corrección de Bessel.',
  min: 'Devuelve el menor número finito de la columna o lista.',
  max: 'Devuelve el mayor número finito de la columna o lista.',
  quantile: 'Ordena los datos y calcula el cuantil p ∈ [0, 1] mediante interpolación lineal entre posiciones adyacentes.',
  zscore: 'Transforma cada elemento en (xᵢ − x̄) / s para detectar outliers (típicamente |z| > 2.5 o 3).',
  corr: 'Mide la fuerza y dirección lineal entre pares válidos (xᵢ, yᵢ) con r = Cov(x, y) / (sₓ · sᵧ).',
  ols: 'Ajusta y = β₀ + β₁x por mínimos cuadrados, calcula R² y la banda IC 95% exacta con t_{0.975, n−2}. Al conectar a Gráfico dibuja recta + banda.',
  regresion: 'Idéntico a ols(x, y): ajusta recta OLS, calcula R² e intervalo de confianza al 95% exacto.',
  deriv: 'Aproxima f\'(x) usando diferencias centrales [f(x+h) − f(x−h)] / (2h). Puedes escribirla también como f\'(x).',
  integral: 'Integra f(x) en [a, b] por cuadratura compuesta de Simpson (alta precisión). Al conectar a Gráfico sombrea el área.',
  normal: 'Construye la densidad N(μ, σ). Si pasas un tercer argumento (umbral t), calcula P(X > t) y sombrea la cola en Gráfico.',
  sin: 'Evalúa seno en radianes. Ideal para definir curvas f(x) = a * sin(x) y graficarlas.',
  cos: 'Evalúa coseno en radianes.',
  tan: 'Evalúa tangente en radianes.',
  exp: 'Evalúa eˣ. Útil para curvas de decaimiento o densidad.',
  log: 'Logaritmo natural (base e). Si necesitas base 10 usa log10(x).',
  log10: 'Logaritmo decimal (base 10).',
  sqrt: 'Raíz cuadrada principal para valores x ≥ 0.',
  abs: 'Devuelve la magnitud sin signo |x|.',
  pow: 'Eleva la base x al exponente y (equivalente a x^y).',
  round: 'Redondea al entero más cercano o a n decimales.',
  det: 'Calcula el determinante de una matriz cuadrada escrita como [[a, b], [c, d]].',
  pi: 'Se reemplaza directamente por 3.141592653589793.',
  e: 'Se reemplaza directamente por 2.718281828459045.',
  tau: 'Se reemplaza directamente por 2π ≈ 6.283185307179586.',
  phi: 'Se reemplaza directamente por (1 + √5) / 2 ≈ 1.618033988749895.',
};

function adaptExample(doc: FormulaDoc, activeCol?: string, secondCol?: string): string {
  let ex = doc.example;
  if (activeCol && ex.includes('monto')) {
    ex = ex.replace(/\bmonto\b/g, activeCol);
  }
  if (secondCol && ex.includes('unidades')) {
    ex = ex.replace(/\bunidades\b/g, secondCol);
  }
  return ex;
}

export function FormulaDictionaryModal({
  open,
  nodeTitle,
  activeColumn,
  secondColumn,
  onClose,
  onInsert,
}: FormulaDictionaryModalProps): React.JSX.Element | null {
  const { lang, t } = useT();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'Todas' | FormulaCategory>('Todas');

  const categoryLabel = (cat: 'Todas' | FormulaCategory): string =>
    lang === 'en' ? CATEGORY_LABELS_EN[cat] : cat;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return FORMULA_CATALOG.filter((f) => {
      if (category !== 'Todas' && f.category !== category) return false;
      if (!q) return true;
      return (
        f.name.toLowerCase().includes(q) ||
        f.signature.toLowerCase().includes(q) ||
        f.description.toLowerCase().includes(q) ||
        (HOW_IT_WORKS[f.name]?.toLowerCase().includes(q) ?? false) ||
        (f.aliases?.some((a) => a.toLowerCase().includes(q)) ?? false)
      );
    });
  }, [query, category]);

  if (!open || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('math.dictTitle')}
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 120,
        background: 'rgba(0, 0, 0, 0.36)',
        backdropFilter: 'blur(4px)',
        WebkitBackdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
      }}
    >
      <div
        style={{
          width: 'min(640px, 92vw)',
          maxHeight: 'min(78vh, 660px)',
          background: 'var(--bg-card)',
          border: '1px solid var(--border-strong)',
          borderRadius: 14,
          boxShadow: '0 20px 56px rgba(0, 0, 0, 0.35)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          color: 'var(--text-primary)',
          fontFamily: 'var(--font-sans)',
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 16px',
            borderBottom: '1px solid var(--border-subtle)',
            background: 'var(--bg-subtle)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <BookOpen size={15} style={{ color: 'var(--accent)' }} />
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 600 }}>{t('math.dictTitle')}</div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                {t('math.dictSub')} «{nodeTitle}»
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar diccionario"
            style={{
              width: 26,
              height: 26,
              borderRadius: 7,
              border: '1px solid var(--border-subtle)',
              background: 'var(--bg-card)',
              color: 'var(--text-secondary)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <X size={14} />
          </button>
        </div>

        {/* Search + Category Pills */}
        <div
          style={{
            padding: '10px 16px',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <Search
              size={13}
              style={{ position: 'absolute', left: 10, color: 'var(--text-muted)', pointerEvents: 'none' }}
            />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('math.dictSearch')}
              style={{
                width: '100%',
                boxSizing: 'border-box',
                padding: '7px 10px 7px 30px',
                borderRadius: 8,
                border: '1px solid var(--border-strong)',
                background: 'var(--bg-subtle)',
                color: 'var(--text-primary)',
                fontSize: 12,
                fontFamily: 'var(--font-sans)',
              }}
            />
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
            {CATEGORIES.map((cat) => {
              const active = category === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  style={{
                    fontSize: 11,
                    fontWeight: active ? 600 : 500,
                    padding: '3px 9px',
                    borderRadius: 999,
                    border: active ? '1px solid var(--accent)' : '1px solid var(--border-subtle)',
                    background: active ? 'var(--bg-pill-accent)' : 'var(--bg-subtle)',
                    color: active ? 'var(--accent)' : 'var(--text-secondary)',
                    cursor: 'pointer',
                  }}
                >
                  {categoryLabel(cat)}
                </button>
              );
            })}
          </div>
        </div>

        {/* Formula List */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '10px 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          {filtered.map((doc) => {
            const adapted = adaptExample(doc, activeColumn, secondColumn);
            const how = HOW_IT_WORKS[doc.name] ?? doc.description;
            return (
              <div
                key={doc.name}
                style={{
                  padding: '9px 11px',
                  borderRadius: 10,
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--bg-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 5,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                    <code
                      style={{
                        fontFamily: 'var(--font-mono)',
                        fontSize: 12.5,
                        fontWeight: 600,
                        color: 'var(--accent)',
                      }}
                    >
                      {doc.signature}
                    </code>
                    <span
                      style={{
                        fontSize: 10,
                        padding: '1px 6px',
                        borderRadius: 999,
                        background: 'var(--bg-card)',
                        border: '1px solid var(--border-subtle)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      {categoryLabel(doc.category)}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      onInsert(adapted);
                      onClose();
                    }}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      fontSize: 11,
                      fontWeight: 500,
                      padding: '3px 9px',
                      borderRadius: 7,
                      border: '1px solid var(--accent)',
                      background: 'var(--bg-pill-accent)',
                      color: 'var(--accent)',
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                  >
                    <Plus size={11} />
                    {t('math.dictInsert')}
                  </button>
                </div>

                <div style={{ fontSize: 12, color: 'var(--text-primary)', lineHeight: 1.4 }}>
                  {doc.description}
                </div>

                <div style={{ fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                  <strong style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{t('math.dictHow')}</strong> {how}
                </div>

                <div
                  style={{
                    fontFamily: 'var(--font-mono)',
                    fontSize: 11,
                    color: 'var(--text-secondary)',
                    background: 'var(--bg-card)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 6,
                    padding: '4px 8px',
                  }}
                >
                  {adapted}
                </div>
              </div>
            );
          })}

          {filtered.length === 0 && (
            <div style={{ textAlign: 'center', padding: '24px 8px', color: 'var(--text-muted)', fontSize: 12 }}>
              {t('math.dictEmpty')} «{query}».
            </div>
          )}
        </div>

        {/* Footer scope note */}
        <div
          style={{
            padding: '8px 16px',
            borderTop: '1px solid var(--border-subtle)',
            background: 'var(--bg-subtle)',
            fontSize: 10.5,
            color: 'var(--text-muted)',
            display: 'flex',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <span>
            <strong>Tip:</strong> {t('math.dictTip')}
          </span>
          <span>{t('math.dictScope')}</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
