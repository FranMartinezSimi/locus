// Single source of truth for Pizarra Viva's supported math/stats catalog,
// autocomplete suggestions, and helpful typo/alias hints.

export type FormulaCategory =
  | 'Estadística'
  | 'Cálculo'
  | 'Distribuciones'
  | 'Matemática'
  | 'Constantes';

export interface FormulaDoc {
  readonly name: string;
  readonly signature: string;
  readonly category: FormulaCategory;
  readonly description: string;
  readonly example: string;
  readonly insertText: string;
  /** Offset from end of insertText to place caret (e.g. -1 puts caret inside `()`) */
  readonly caretOffset: number;
  readonly aliases?: readonly string[];
}

export const FORMULA_CATALOG: readonly FormulaDoc[] = [
  // Estadística
  {
    name: 'mean',
    signature: 'mean(x)',
    category: 'Estadística',
    description: 'Promedio aritmético (omite nulos con reporte explícito).',
    example: 'prom = mean(monto)',
    insertText: 'mean()',
    caretOffset: -1,
    aliases: ['avg', 'average', 'promedio', 'media'],
  },
  {
    name: 'median',
    signature: 'median(x)',
    category: 'Estadística',
    description: 'Mediana (percentil 50, robusta frente a outliers).',
    example: 'med = median(monto)',
    insertText: 'median()',
    caretOffset: -1,
    aliases: ['mediana'],
  },
  {
    name: 'std',
    signature: 'std(x)',
    category: 'Estadística',
    description: 'Desviación estándar muestral s (divisor n - 1, corrección de Bessel).',
    example: 's = std(monto)',
    insertText: 'std()',
    caretOffset: -1,
    aliases: ['stdev', 'sd', 'desv', 'stdSample'],
  },
  {
    name: 'stdPop',
    signature: 'stdPop(x)',
    category: 'Estadística',
    description: 'Desviación estándar poblacional σ (divisor n).',
    example: 'sigma = stdPop(monto)',
    insertText: 'stdPop()',
    caretOffset: -1,
    aliases: ['stdevp', 'sigma'],
  },
  {
    name: 'var',
    signature: 'var(x)',
    category: 'Estadística',
    description: 'Varianza muestral s² (divisor n - 1).',
    example: 'v = var(monto)',
    insertText: 'var()',
    caretOffset: -1,
    aliases: ['variance', 'varianza'],
  },
  {
    name: 'varPop',
    signature: 'varPop(x)',
    category: 'Estadística',
    description: 'Varianza poblacional σ² (divisor n).',
    example: 'vp = varPop(monto)',
    insertText: 'varPop()',
    caretOffset: -1,
  },
  {
    name: 'min',
    signature: 'min(x)',
    category: 'Estadística',
    description: 'Valor mínimo de una columna, vector o lista de números.',
    example: 'minimo = min(monto)',
    insertText: 'min()',
    caretOffset: -1,
    aliases: ['minimo', 'mínimo'],
  },
  {
    name: 'max',
    signature: 'max(x)',
    category: 'Estadística',
    description: 'Valor máximo de una columna, vector o lista de números.',
    example: 'maximo = max(monto)',
    insertText: 'max()',
    caretOffset: -1,
    aliases: ['maximo', 'máximo'],
  },
  {
    name: 'quantile',
    signature: 'quantile(x, p)',
    category: 'Estadística',
    description: 'Cuantil p ∈ [0, 1] por interpolación lineal (ej. 0.9 para P90).',
    example: 'p90 = quantile(monto, 0.9)',
    insertText: 'quantile(, 0.9)',
    caretOffset: -6,
    aliases: ['percentile', 'percentil', 'cuantil'],
  },
  {
    name: 'zscore',
    signature: 'zscore(x)',
    category: 'Estadística',
    description: 'Vector de puntajes estandarizados (x - μ) / s.',
    example: 'z = zscore(monto)',
    insertText: 'zscore()',
    caretOffset: -1,
  },
  {
    name: 'corr',
    signature: 'corr(x, y)',
    category: 'Estadística',
    description: 'Coeficiente de correlación lineal de Pearson r ∈ [-1, 1].',
    example: 'r = corr(unidades, monto)',
    insertText: 'corr(, )',
    caretOffset: -3,
    aliases: ['correlacion', 'correlation'],
  },
  {
    name: 'ols',
    signature: 'ols(x, y)',
    category: 'Estadística',
    description: 'Regresión lineal OLS con R² y banda IC 95% exacta (t de Student).',
    example: 'reg = ols(unidades, monto)',
    insertText: 'ols(, )',
    caretOffset: -3,
    aliases: ['linreg', 'lm', 'fit'],
  },
  {
    name: 'regresion',
    signature: 'regresion(x, y)',
    category: 'Estadística',
    description: 'Alias en español de ols(x, y) para regresión lineal.',
    example: 'reg = regresion(unidades, monto)',
    insertText: 'regresion(, )',
    caretOffset: -3,
  },

  // Cálculo
  {
    name: 'deriv',
    signature: "deriv(f, x)  o  f'(x)",
    category: 'Cálculo',
    description: 'Derivada numérica por diferencias centrales. Acepta notación prima f\'(x).',
    example: "df(x) = f'(x)",
    insertText: 'deriv(, )',
    caretOffset: -3,
    aliases: ['derivative', 'derivada', 'diff'],
  },
  {
    name: 'integral',
    signature: 'integral(f, a, b)',
    category: 'Cálculo',
    description: 'Integral definida (Simpson compuesto). Al conectar a Gráfico sombrea el área.',
    example: 'area = integral(f, 0, 4)',
    insertText: 'integral(f, 0, 4)',
    caretOffset: 0,
    aliases: ['integrate', 'int', 'area'],
  },

  // Distribuciones
  {
    name: 'normal',
    signature: 'normal(mu, sigma, umbral?)',
    category: 'Distribuciones',
    description: 'Distribución Normal N(μ, σ). Con umbral opcional calcula y sombrea P(X > umbral).',
    example: 'dist = normal(48.2, 6.4, 55)',
    insertText: 'normal(0, 1, 1.5)',
    caretOffset: 0,
    aliases: ['norm', 'gauss', 'gaussian'],
  },

  // Matemática científica
  {
    name: 'sin',
    signature: 'sin(x)',
    category: 'Matemática',
    description: 'Seno (x en radianes). También cos, tan, asin, acos, atan, sinh, cosh, tanh.',
    example: 'f(x) = sin(x)',
    insertText: 'sin()',
    caretOffset: -1,
    aliases: ['sen'],
  },
  {
    name: 'cos',
    signature: 'cos(x)',
    category: 'Matemática',
    description: 'Coseno (x en radianes).',
    example: 'f(x) = cos(x)',
    insertText: 'cos()',
    caretOffset: -1,
  },
  {
    name: 'tan',
    signature: 'tan(x)',
    category: 'Matemática',
    description: 'Tangente (x en radianes).',
    example: 'f(x) = tan(x)',
    insertText: 'tan()',
    caretOffset: -1,
  },
  {
    name: 'exp',
    signature: 'exp(x)',
    category: 'Matemática',
    description: 'Exponencial natural e^x.',
    example: 'f(x) = exp(-x^2)',
    insertText: 'exp()',
    caretOffset: -1,
  },
  {
    name: 'log',
    signature: 'log(x)',
    category: 'Matemática',
    description: 'Logaritmo natural ln(x). Para base 10 o 2 usa log10(x) o log2(x).',
    example: 'y = log(monto)',
    insertText: 'log()',
    caretOffset: -1,
    aliases: ['ln'],
  },
  {
    name: 'log10',
    signature: 'log10(x)',
    category: 'Matemática',
    description: 'Logaritmo en base 10.',
    example: 'y = log10(monto)',
    insertText: 'log10()',
    caretOffset: -1,
  },
  {
    name: 'sqrt',
    signature: 'sqrt(x)',
    category: 'Matemática',
    description: 'Raíz cuadrada √x.',
    example: 'r = sqrt(var(monto))',
    insertText: 'sqrt()',
    caretOffset: -1,
    aliases: ['raiz'],
  },
  {
    name: 'abs',
    signature: 'abs(x)',
    category: 'Matemática',
    description: 'Valor absoluto |x|.',
    example: 'd = abs(x - 10)',
    insertText: 'abs()',
    caretOffset: -1,
  },
  {
    name: 'pow',
    signature: 'pow(x, y)  o  x^y',
    category: 'Matemática',
    description: 'Potencia x elevado a y.',
    example: 'y = pow(x, 3)',
    insertText: 'pow(, )',
    caretOffset: -3,
  },
  {
    name: 'round',
    signature: 'round(x, n?)',
    category: 'Matemática',
    description: 'Redondea al entero o a n decimales (también floor, ceil).',
    example: 'r = round(prom, 2)',
    insertText: 'round()',
    caretOffset: -1,
  },
  {
    name: 'det',
    signature: 'det(M)',
    category: 'Matemática',
    description: 'Determinante de una matriz (también inv, transpose, dot).',
    example: 'd = det([[1, 2], [3, 4]])',
    insertText: 'det([[1, 2], [3, 4]])',
    caretOffset: 0,
  },

  // Constantes
  {
    name: 'pi',
    signature: 'pi',
    category: 'Constantes',
    description: 'Constante π ≈ 3.14159265.',
    example: 'area = pi * r^2',
    insertText: 'pi',
    caretOffset: 0,
  },
  {
    name: 'e',
    signature: 'e',
    category: 'Constantes',
    description: 'Número de Euler e ≈ 2.71828183.',
    example: 'y = e^(-x)',
    insertText: 'e',
    caretOffset: 0,
  },
  {
    name: 'tau',
    signature: 'tau',
    category: 'Constantes',
    description: 'Constante τ = 2π ≈ 6.2831853.',
    example: 'rad = tau / 4',
    insertText: 'tau',
    caretOffset: 0,
  },
  {
    name: 'phi',
    signature: 'phi',
    category: 'Constantes',
    description: 'Razón áurea φ ≈ 1.61803399.',
    example: 'ratio = phi',
    insertText: 'phi',
    caretOffset: 0,
  },
];

export interface AutocompleteItem {
  readonly kind: 'column' | 'variable' | 'formula';
  readonly label: string;
  readonly detail: string;
  readonly insertText: string;
  readonly caretOffset: number;
  readonly badge: string;
}

export function buildAutocompleteSuggestions(
  prefix: string,
  columns: readonly { readonly refExpr: string; readonly label: string }[],
  localVars: readonly string[],
): AutocompleteItem[] {
  const q = prefix.trim().toLowerCase();
  if (!q) return [];

  const results: AutocompleteItem[] = [];
  const seen = new Set<string>();

  for (const col of columns) {
    if (col.refExpr.toLowerCase().includes(q) || col.label.toLowerCase().includes(q)) {
      if (!seen.has(`col:${col.refExpr}`)) {
        seen.add(`col:${col.refExpr}`);
        results.push({
          kind: 'column',
          label: col.refExpr,
          detail: `Columna · ${col.label}`,
          insertText: col.refExpr,
          caretOffset: 0,
          badge: 'col',
        });
      }
    }
  }

  for (const v of localVars) {
    if (v.toLowerCase().startsWith(q) && !seen.has(`var:${v}`)) {
      seen.add(`var:${v}`);
      results.push({
        kind: 'variable',
        label: v,
        detail: 'Variable definida en este nodo',
        insertText: v,
        caretOffset: 0,
        badge: 'var',
      });
    }
  }

  for (const fn of FORMULA_CATALOG) {
    const matchName = fn.name.toLowerCase().startsWith(q);
    const matchAlias = fn.aliases?.some((a) => a.toLowerCase().startsWith(q)) ?? false;
    if (matchName || matchAlias) {
      results.push({
        kind: 'formula',
        label: fn.signature,
        detail: fn.description,
        insertText: fn.insertText,
        caretOffset: fn.caretOffset,
        badge: fn.category === 'Constantes' ? 'const' : 'fx',
      });
    }
  }

  return results.slice(0, 8);
}

/** Suggests the closest valid formula name when a user types an unknown alias or typo (e.g. avg -> mean, ln -> log). */
export function suggestFormulaHint(unknownName: string): string | null {
  const q = unknownName.trim().toLowerCase();
  if (!q) return null;

  for (const fn of FORMULA_CATALOG) {
    if (fn.aliases?.some((a) => a.toLowerCase() === q)) {
      return fn.name;
    }
  }

  // Simple Levenshtein distance <= 2
  let best: { name: string; dist: number } | null = null;
  for (const fn of FORMULA_CATALOG) {
    const target = fn.name.toLowerCase();
    const d = levenshtein(q, target);
    if (d <= 2 && (!best || d < best.dist)) {
      best = { name: fn.name, dist: d };
    }
  }
  return best?.name ?? null;
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i += 1) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const tmp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = tmp;
    }
  }
  return dp[n];
}
