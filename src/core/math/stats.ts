// Rigorous computational statistics & probability distributions.
// Pure functions, zero DOM/React dependencies, TypeScript strict.

import type { Point2D, RegressionValue } from '../../domain/types';

export type NumericArray = Float64Array | readonly number[];

export interface FiniteFilterResult {
  readonly valid: readonly number[];
  readonly omittedNulls: number;
}

export interface CorrelationResult {
  readonly value: number;
  readonly n: number;
  readonly omittedNulls: number;
}

export interface PredictionWithCI {
  readonly y: number;
  readonly ciLow: number;
  readonly ciHigh: number;
}

export function filterFinite(arr: NumericArray): FiniteFilterResult {
  const valid: number[] = [];
  let omittedNulls = 0;
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    if (Number.isFinite(v)) {
      valid.push(v);
    } else {
      omittedNulls += 1;
    }
  }
  return { valid, omittedNulls };
}

function meanOfValid(valid: readonly number[]): number {
  let sum = 0;
  for (let i = 0; i < valid.length; i++) {
    sum += valid[i];
  }
  return sum / valid.length;
}

/**
 * Compensated two-pass sum of squared deviations (Chan-Golub-LeVeque 1983).
 * Prevents catastrophic cancellation on datasets with large offsets.
 */
function sumSquaredDeviations(valid: readonly number[], avg: number): number {
  let sumSq = 0;
  let sumDev = 0;
  for (let i = 0; i < valid.length; i++) {
    const d = valid[i] - avg;
    sumSq += d * d;
    sumDev += d;
  }
  return Math.max(0, sumSq - (sumDev * sumDev) / valid.length);
}

export function mean(arr: NumericArray): number {
  const { valid } = filterFinite(arr);
  if (valid.length === 0) return Number.NaN;
  return meanOfValid(valid);
}

export function quantile(arr: NumericArray, p: number): number {
  if (!Number.isFinite(p) || p < 0 || p > 1) return Number.NaN;
  const { valid } = filterFinite(arr);
  const n = valid.length;
  if (n === 0) return Number.NaN;
  if (n === 1) return valid[0];

  const sorted = [...valid].sort((a, b) => a - b);
  // R-7 linear interpolation: h = p * (n - 1)
  const h = p * (n - 1);
  const lo = Math.floor(h);
  const hi = Math.ceil(h);
  const frac = h - lo;
  return sorted[lo] + frac * (sorted[hi] - sorted[lo]);
}

export function median(arr: NumericArray): number {
  return quantile(arr, 0.5);
}

/** Sample variance with Bessel's correction (divisor n - 1). */
export function varSample(arr: NumericArray): number {
  const { valid } = filterFinite(arr);
  if (valid.length < 2) return Number.NaN;
  const avg = meanOfValid(valid);
  return sumSquaredDeviations(valid, avg) / (valid.length - 1);
}

/** Sample standard deviation (divisor n - 1). */
export function stdSample(arr: NumericArray): number {
  return Math.sqrt(varSample(arr));
}

/** Population variance (divisor n). */
export function varPop(arr: NumericArray): number {
  const { valid } = filterFinite(arr);
  if (valid.length === 0) return Number.NaN;
  const avg = meanOfValid(valid);
  return sumSquaredDeviations(valid, avg) / valid.length;
}

/** Population standard deviation (divisor n). */
export function stdPop(arr: NumericArray): number {
  return Math.sqrt(varPop(arr));
}

/** Standard scores using sample mean and sample standard deviation (n - 1). */
export function zscore(arr: NumericArray): Float64Array {
  const out = new Float64Array(arr.length);
  const { valid } = filterFinite(arr);
  if (valid.length < 2) {
    out.fill(Number.NaN);
    return out;
  }
  const avg = meanOfValid(valid);
  const sd = Math.sqrt(sumSquaredDeviations(valid, avg) / (valid.length - 1));
  if (!Number.isFinite(sd) || sd === 0) {
    out.fill(Number.NaN);
    return out;
  }
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    out[i] = Number.isFinite(v) ? (v - avg) / sd : Number.NaN;
  }
  return out;
}

/** Pairwise Pearson correlation omitting pairs where either coordinate is non-finite. */
export function corr(x: NumericArray, y: NumericArray): CorrelationResult {
  const len = Math.max(x.length, y.length);
  const xs: number[] = [];
  const ys: number[] = [];
  let omittedNulls = 0;

  for (let i = 0; i < len; i++) {
    const xi = i < x.length ? x[i] : Number.NaN;
    const yi = i < y.length ? y[i] : Number.NaN;
    if (Number.isFinite(xi) && Number.isFinite(yi)) {
      xs.push(xi);
      ys.push(yi);
    } else {
      omittedNulls += 1;
    }
  }

  const n = xs.length;
  if (n < 2) {
    return { value: Number.NaN, n, omittedNulls };
  }

  const xMean = meanOfValid(xs);
  const yMean = meanOfValid(ys);
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - xMean;
    const dy = ys[i] - yMean;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }

  if (sxx === 0 || syy === 0) {
    return { value: Number.NaN, n, omittedNulls };
  }

  const r = Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy)));
  return { value: r, n, omittedNulls };
}

// ---------------------------------------------------------------------------
// Normal Distribution & Error Function
// ---------------------------------------------------------------------------

/** Error function erf(x) using Abramowitz & Stegun 7.1.26 (max error < 1.5e-7). */
export function erf(x: number): number {
  if (!Number.isFinite(x)) {
    return x > 0 ? 1 : x < 0 ? -1 : Number.NaN;
  }
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const poly =
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t +
      0.254829592) *
      t) *
    Math.exp(-ax * ax);
  return sign * (1 - poly);
}

export function normalPdf(x: number, mu = 0, sigma = 1): number {
  if (!Number.isFinite(x) || !Number.isFinite(mu) || !Number.isFinite(sigma) || sigma <= 0) {
    return Number.NaN;
  }
  const z = (x - mu) / sigma;
  return Math.exp(-0.5 * z * z) / (sigma * Math.sqrt(2 * Math.PI));
}

export function normalCdf(x: number, mu = 0, sigma = 1): number {
  if (!Number.isFinite(x) || !Number.isFinite(mu) || !Number.isFinite(sigma) || sigma <= 0) {
    return Number.NaN;
  }
  return 0.5 * (1 + erf((x - mu) / (sigma * Math.SQRT2)));
}

// ---------------------------------------------------------------------------
// Exact Student-t Critical Value via Regularized Incomplete Beta Function
// ---------------------------------------------------------------------------

const LANCZOS_COEFFS = [
  0.99999999999980993,
  676.5203681218851,
  -1259.1392167224028,
  771.32342877765313,
  -176.61502916214059,
  12.507343278686905,
  -0.13857109526572012,
  9.9843695780195716e-6,
  1.5056327351493116e-7,
] as const;

function logGamma(z: number): number {
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  }
  const shifted = z - 1;
  let sum = LANCZOS_COEFFS[0];
  for (let i = 1; i < LANCZOS_COEFFS.length; i++) {
    sum += LANCZOS_COEFFS[i] / (shifted + i);
  }
  const t = shifted + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (shifted + 0.5) * Math.log(t) - t + Math.log(sum);
}

/** Modified Lentz continued fraction for regularized incomplete beta I_x(a, b). */
function betaContinuedFraction(a: number, b: number, x: number): number {
  const maxIter = 200;
  const eps = 3e-12;
  const fpMin = 1e-30;

  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;

  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < fpMin) d = fpMin;
  d = 1 / d;
  let h = d;

  for (let m = 1; m <= maxIter; m++) {
    const m2 = 2 * m;
    // Even step
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = 1 + aa / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    h *= d * c;

    // Odd step
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < fpMin) d = fpMin;
    c = 1 + aa / c;
    if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    const delta = d * c;
    h *= delta;

    if (Math.abs(delta - 1) < eps) break;
  }

  return h;
}

/** Regularized incomplete beta function I_x(a, b). */
function regularizedIncompleteBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;

  const bt = Math.exp(
    logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x),
  );

  if (x < (a + 1) / (a + b + 2)) {
    return (bt * betaContinuedFraction(a, b, x)) / a;
  }
  return 1 - (bt * betaContinuedFraction(b, a, 1 - x)) / b;
}

/** Two-tailed Student-t p-value: P(|T_df| >= t) for t >= 0. */
function studentTTwoTailP(t: number, df: number): number {
  const x = df / (df + t * t);
  return regularizedIncompleteBeta(x, df / 2, 0.5);
}

/** Two-tailed standard normal critical value z_{1 - alpha/2} via bisection. */
function normalTwoTailCrit(alpha: number): number {
  let lo = 0;
  let hi = 1;
  while (2 * (1 - normalCdf(hi)) > alpha) {
    hi *= 2;
  }
  for (let i = 0; i < 80; i++) {
    const mid = 0.5 * (lo + hi);
    if (2 * (1 - normalCdf(mid)) > alpha) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return 0.5 * (lo + hi);
}

/**
 * Exact Student-t critical value t_{1 - alpha/2, df} (default alpha = 0.05 for 95% CI).
 * Accuracy better than 1e-10 for finite df >= 1, and ~1e-7 at df = Infinity.
 */
export function studentTCrit(df: number, alpha = 0.05): number {
  if (!Number.isFinite(alpha) || alpha <= 0 || alpha >= 1) return Number.NaN;
  if (Number.isNaN(df) || df <= 0) return Number.NaN;
  if (!Number.isFinite(df) || df > 1e8) {
    return normalTwoTailCrit(alpha);
  }

  let lo = 0;
  let hi = 1;
  while (studentTTwoTailP(hi, df) > alpha) {
    hi *= 2;
  }

  for (let i = 0; i < 80; i++) {
    const mid = 0.5 * (lo + hi);
    if (studentTTwoTailP(mid, df) > alpha) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  return 0.5 * (lo + hi);
}

// ---------------------------------------------------------------------------
// Ordinary Least Squares (OLS) Linear Regression with Exact 95% CI
// ---------------------------------------------------------------------------

function formatCoeff(v: number): string {
  if (!Number.isFinite(v)) return 'NaN';
  if (Math.abs(v) >= 1e4 || (Math.abs(v) > 0 && Math.abs(v) < 1e-3)) {
    return v.toExponential(3);
  }
  return Number(v.toFixed(4)).toString();
}

export function olsRegression(
  x: NumericArray,
  y: NumericArray,
  xName: string,
  yName: string,
  name = 'ols',
): RegressionValue {
  const len = Math.max(x.length, y.length);
  const points: Point2D[] = [];
  let nullCount = 0;

  for (let i = 0; i < len; i++) {
    const xi = i < x.length ? x[i] : Number.NaN;
    const yi = i < y.length ? y[i] : Number.NaN;
    if (Number.isFinite(xi) && Number.isFinite(yi)) {
      points.push({ x: xi, y: yi });
    } else {
      nullCount += 1;
    }
  }

  const n = points.length;
  if (n < 3) {
    throw new Error(
      `Regresión OLS requiere al menos 3 pares válidos (${xName}, ${yName}); encontrados: ${n}`,
    );
  }

  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i++) {
    sumX += points[i].x;
    sumY += points[i].y;
  }
  const xMean = sumX / n;
  const yMean = sumY / n;

  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const dx = points[i].x - xMean;
    const dy = points[i].y - yMean;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }

  if (sxx === 0) {
    throw new Error(
      `Varianza nula en "${xName}": no es posible ajustar una regresión lineal`,
    );
  }

  const slope = sxy / sxx;
  const intercept = yMean - slope * xMean;

  let sse = 0;
  for (let i = 0; i < n; i++) {
    const resid = points[i].y - (intercept + slope * points[i].x);
    sse += resid * resid;
  }

  const r2 = syy === 0 ? 1 : Math.max(0, Math.min(1, 1 - sse / syy));
  const sErr = Math.sqrt(sse / (n - 2));
  const tCritical = studentTCrit(n - 2, 0.05);

  const predict = (x0: number): number => intercept + slope * x0;
  const ci95HalfWidth = (x0: number): number => {
    const dx = x0 - xMean;
    return tCritical * sErr * Math.sqrt(1 / n + (dx * dx) / sxx);
  };

  const signStr = intercept >= 0 ? '+' : '-';
  const latex = `\\hat{y} = ${formatCoeff(slope)}x ${signStr} ${formatCoeff(Math.abs(intercept))} \\quad (R^2 = ${r2.toFixed(4)})`;

  return {
    kind: 'regression',
    name,
    xLabel: xName,
    yLabel: yName,
    slope,
    intercept,
    r2,
    n,
    nullCount,
    tCritical,
    sErr,
    xMean,
    sxx,
    predict,
    ci95HalfWidth,
    points,
    latex,
  };
}

export function predictWithCI(reg: RegressionValue, x0: number): PredictionWithCI {
  const y = reg.predict(x0);
  const half = reg.ci95HalfWidth(x0);
  return { y, ciLow: y - half, ciHigh: y + half };
}
