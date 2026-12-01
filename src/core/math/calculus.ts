// Pure numerical calculus routines (zero external dependencies).

/**
 * Central-difference numerical derivative: (f(x + h) - f(x - h)) / (2h).
 * Defaults to adaptive step h = 1e-5 * max(1, |x|) to balance truncation and round-off error.
 */
export function numericalDerivative(
  fn: (x: number) => number,
  x: number,
  h?: number,
): number {
  if (!Number.isFinite(x)) return Number.NaN;
  const step = h !== undefined ? h : 1e-5 * Math.max(1, Math.abs(x));
  if (!Number.isFinite(step) || step === 0) return Number.NaN;
  const fPlus = fn(x + step);
  const fMinus = fn(x - step);
  if (!Number.isFinite(fPlus) || !Number.isFinite(fMinus)) return Number.NaN;
  return (fPlus - fMinus) / (2 * step);
}

/**
 * Composite Simpson's 1/3 rule over [a, b].
 * Guarantees an even number of subintervals (default 200) and exact anti-symmetry when a > b.
 */
export function simpsonIntegral(
  fn: (x: number) => number,
  a: number,
  b: number,
  steps = 200,
): number {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return Number.NaN;
  if (a === b) return 0;

  const sign = a > b ? -1 : 1;
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);

  let n = Math.max(2, Math.floor(steps));
  if (n % 2 !== 0) n += 1;

  const h = (hi - lo) / n;
  const fLo = fn(lo);
  const fHi = fn(hi);
  if (!Number.isFinite(fLo) || !Number.isFinite(fHi)) return Number.NaN;

  let sumOdd = 0;
  let sumEven = 0;
  for (let i = 1; i < n; i++) {
    const fx = fn(lo + i * h);
    if (!Number.isFinite(fx)) return Number.NaN;
    if (i % 2 === 1) {
      sumOdd += fx;
    } else {
      sumEven += fx;
    }
  }

  return sign * (h / 3) * (fLo + fHi + 4 * sumOdd + 2 * sumEven);
}
