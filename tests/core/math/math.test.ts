import { describe, expect, it } from 'vitest';
import type { ColumnTable, DistributionValue, FunctionValue, IntegralValue, RegressionValue, ScalarValue, VectorValue } from '../../../src/domain/types';
import {
  corr,
  erf,
  evaluateMathLines,
  filterFinite,
  mean,
  median,
  normalCdf,
  normalPdf,
  numericalDerivative,
  olsRegression,
  predictWithCI,
  quantile,
  simpsonIntegral,
  stdPop,
  stdSample,
  studentTCrit,
  varPop,
  varSample,
  zscore,
} from '../../../src/core/math';
import type { EvalContext } from '../../../src/core/math';

describe('stats.ts', () => {
  describe('filterFinite', () => {
    it('filters out NaN, Infinity, and -Infinity while counting omitted nulls', () => {
      const input = new Float64Array([1, Number.NaN, 2, Number.POSITIVE_INFINITY, 3, Number.NEGATIVE_INFINITY]);
      const result = filterFinite(input);
      expect(result.valid).toEqual([1, 2, 3]);
      expect(result.omittedNulls).toBe(3);
    });

    it('handles empty arrays cleanly', () => {
      const result = filterFinite([]);
      expect(result.valid).toEqual([]);
      expect(result.omittedNulls).toBe(0);
    });
  });

  describe('descriptive statistics', () => {
    const data = [10, 20, 30, 40, 50];
    const dataWithNulls = new Float64Array([10, Number.NaN, 20, 30, Number.NaN, 40, 50]);

    it('computes mean accurately and omits NaN', () => {
      expect(mean(data)).toBeCloseTo(30, 12);
      expect(mean(dataWithNulls)).toBeCloseTo(30, 12);
      expect(Number.isNaN(mean([]))).toBe(true);
    });

    it('distinguishes stdSample (n-1) vs stdPop (n) and varSample vs varPop', () => {
      // Deviations from 30: -20, -10, 0, 10, 20 -> sum of squares = 1000
      expect(varSample(data)).toBeCloseTo(250, 12);
      expect(stdSample(data)).toBeCloseTo(Math.sqrt(250), 12);
      expect(varPop(data)).toBeCloseTo(200, 12);
      expect(stdPop(data)).toBeCloseTo(Math.sqrt(200), 12);

      expect(stdSample(dataWithNulls)).toBeCloseTo(Math.sqrt(250), 12);
      expect(stdPop(dataWithNulls)).toBeCloseTo(Math.sqrt(200), 12);

      // Single element: sample variance undefined (NaN), population variance is 0
      expect(Number.isNaN(varSample([42]))).toBe(true);
      expect(Number.isNaN(stdSample([42]))).toBe(true);
      expect(varPop([42])).toBe(0);
      expect(stdPop([42])).toBe(0);
    });

    it('maintains numerical stability on large-offset datasets', () => {
      const offset = 1e9;
      const shifted = [offset + 1, offset + 2, offset + 3];
      expect(varSample(shifted)).toBeCloseTo(1, 10);
      expect(stdSample(shifted)).toBeCloseTo(1, 10);
    });

    it('computes median and R-7 linear interpolation quantiles', () => {
      const unsorted = [40, 10, 50, 20, 30];
      expect(median(unsorted)).toBe(30);
      expect(quantile(unsorted, 0)).toBe(10);
      expect(quantile(unsorted, 0.25)).toBe(20);
      expect(quantile(unsorted, 0.5)).toBe(30);
      expect(quantile(unsorted, 0.75)).toBe(40);
      expect(quantile(unsorted, 1)).toBe(50);

      // Even-length R-7 check: [10, 20, 30, 40], p=0.25 -> h = 0.75 -> 10 + 0.75*(20-10) = 17.5
      expect(quantile([10, 20, 30, 40], 0.25)).toBeCloseTo(17.5, 12);
      expect(median([10, 20, 30, 40])).toBeCloseTo(25, 12);
      expect(Number.isNaN(quantile([10, 20], -0.1))).toBe(true);
      expect(Number.isNaN(quantile([10, 20], 1.1))).toBe(true);
    });

    it('computes zscore using stdSample and preserves NaN positions', () => {
      const z = zscore(dataWithNulls);
      expect(z).toBeInstanceOf(Float64Array);
      expect(z.length).toBe(dataWithNulls.length);
      expect(Number.isNaN(z[1])).toBe(true);
      expect(Number.isNaN(z[4])).toBe(true);
      expect(mean(z)).toBeCloseTo(0, 12);
      expect(stdSample(z)).toBeCloseTo(1, 12);
    });

    it('computes pairwise Pearson correlation omitting NaN pairs', () => {
      const x = new Float64Array([1, 2, Number.NaN, 4, 5, 6]);
      const y = new Float64Array([2, 4, 99, Number.NaN, 10, 12]);
      const r = corr(x, y);
      expect(r.value).toBeCloseTo(1, 12);
      expect(r.n).toBe(4);
      expect(r.omittedNulls).toBe(2);

      const neg = corr([1, 2, 3, 4], [8, 6, 4, 2]);
      expect(neg.value).toBeCloseTo(-1, 12);
      expect(neg.n).toBe(4);
      expect(neg.omittedNulls).toBe(0);
    });
  });

  describe('studentTCrit', () => {
    it('matches exact textbook two-tailed t_{1-alpha/2, df} values to < 1e-5', () => {
      // Standard 95% CI (alpha = 0.05 -> 97.5th percentile)
      expect(studentTCrit(1)).toBeCloseTo(12.7062047, 5);
      expect(studentTCrit(2)).toBeCloseTo(4.3026527, 5);
      expect(studentTCrit(5)).toBeCloseTo(2.5705818, 5);
      expect(studentTCrit(10)).toBeCloseTo(2.2281389, 5);
      expect(studentTCrit(30)).toBeCloseTo(2.0422725, 5);
      expect(studentTCrit(100)).toBeCloseTo(1.9839715, 5);
      expect(studentTCrit(1000)).toBeCloseTo(1.9623391, 5);
      expect(studentTCrit(Number.POSITIVE_INFINITY)).toBeCloseTo(1.959964, 5);

      // 99% CI (alpha = 0.01)
      expect(studentTCrit(10, 0.01)).toBeCloseTo(3.1692727, 5);
      expect(Number.isNaN(studentTCrit(0))).toBe(true);
      expect(Number.isNaN(studentTCrit(10, 0))).toBe(true);
      expect(Number.isNaN(studentTCrit(10, 1))).toBe(true);
    });
  });

  describe('normalPdf, normalCdf, and erf', () => {
    it('computes erf and standard normal PDF/CDF accurately', () => {
      expect(erf(0)).toBeCloseTo(0, 7);
      expect(erf(1)).toBeCloseTo(0.84270079, 6);
      expect(erf(-1)).toBeCloseTo(-0.84270079, 6);

      expect(normalPdf(0)).toBeCloseTo(1 / Math.sqrt(2 * Math.PI), 12);
      expect(normalCdf(0)).toBeCloseTo(0.5, 7);
      expect(normalCdf(1.9599639845)).toBeCloseTo(0.975, 6);
      expect(normalCdf(-1)).toBeCloseTo(0.15865525, 6);
      expect(normalCdf(115, 100, 15)).toBeCloseTo(0.84134475, 6);
    });
  });

  describe('olsRegression', () => {
    it('computes exact OLS parameters, R², residual SE, tCrit95, and 95% CI band', () => {
      // Known dataset with non-zero residuals + 1 NaN pair
      const x = new Float64Array([1, 2, 3, 4, 5, Number.NaN, 6]);
      const y = new Float64Array([2.1, 3.9, 6.2, 7.8, 10.1, 50, 12.2]);
      const reg = olsRegression(x, y, 'horas', 'puntaje');

      expect(reg.kind).toBe('regression');
      expect(reg.n).toBe(6);
      expect(reg.nullCount).toBe(1);
      expect(reg.xMean).toBeCloseTo(3.5, 12);
      expect(reg.sxx).toBeCloseTo(17.5, 12);
      expect(reg.tCritical).toBeCloseTo(studentTCrit(4, 0.05), 6);
      expect(reg.slope).toBeCloseTo(2.02, 12);
      expect(reg.intercept).toBeCloseTo(-0.02, 12);
      expect(reg.r2).toBeGreaterThan(0.998);
      expect(reg.sErr).toBeGreaterThan(0);

      // Confidence band is narrowest at xMean and symmetric around xMean
      const hwCenter = reg.ci95HalfWidth(reg.xMean);
      const hwLeft = reg.ci95HalfWidth(reg.xMean - 2);
      const hwRight = reg.ci95HalfWidth(reg.xMean + 2);
      expect(hwCenter).toBeGreaterThan(0);
      expect(hwLeft).toBeGreaterThan(hwCenter);
      expect(hwLeft).toBeCloseTo(hwRight, 12);

      // predictWithCI helper matches predict ± ci95HalfWidth
      const p = predictWithCI(reg, 4);
      expect(p.y).toBeCloseTo(reg.predict(4), 12);
      expect(p.ciLow).toBeCloseTo(p.y - reg.ci95HalfWidth(4), 12);
      expect(p.ciHigh).toBeCloseTo(p.y + reg.ci95HalfWidth(4), 12);
    });

    it('throws when fewer than 3 valid pairs or zero variance in x', () => {
      expect(() =>
        olsRegression(new Float64Array([1, 2]), new Float64Array([3, 4]), 'x', 'y'),
      ).toThrow();
      expect(() =>
        olsRegression(new Float64Array([5, 5, 5, 5]), new Float64Array([1, 2, 3, 4]), 'x', 'y'),
      ).toThrow();
    });
  });
});

describe('calculus.ts', () => {
  it('computes accurate central-difference numerical derivatives', () => {
    expect(numericalDerivative((x) => x * x, 3)).toBeCloseTo(6, 7);
    expect(numericalDerivative((x) => Math.sin(x), 0)).toBeCloseTo(1, 9);
    expect(numericalDerivative((x) => Math.exp(x), 1)).toBeCloseTo(Math.E, 7);
    // Large x with adaptive step h = 1e-5 * max(1, |x|)
    expect(numericalDerivative((x) => 3 * x + 7, 1e6)).toBeCloseTo(3, 5);
  });

  it('computes composite Simpson integral with exact sign for reversed bounds', () => {
    // Exact for polynomials up to degree 3
    expect(simpsonIntegral((x) => x * x, 0, 1)).toBeCloseTo(1 / 3, 12);
    expect(simpsonIntegral((x) => x * x, 1, 0)).toBeCloseTo(-1 / 3, 12);
    expect(simpsonIntegral((x) => Math.sin(x), 0, Math.PI)).toBeCloseTo(2, 8);
    expect(simpsonIntegral((x) => x * x, 2, 2)).toBe(0);
  });
});

describe('evaluator.ts', () => {
  const emptyCtx: EvalContext = { tables: [], upstreamSymbols: [] };

  const makeTable = (
    name: string,
    cols: Record<string, number[]>,
  ): ColumnTable => {
    const entries = Object.entries(cols);
    const rowCount = entries.length > 0 ? entries[0][1].length : 0;
    return {
      name,
      rowCount,
      columns: entries.map(([colName, arr]) => {
        const values = new Float64Array(arr);
        let nullCount = 0;
        for (const v of values) {
          if (!Number.isFinite(v)) nullCount++;
        }
        return { name: colName, type: 'number' as const, values, nullCount };
      }),
    };
  };

  it('evaluates scalars, chained assignments, vectors, and generates LaTeX', () => {
    const bundle = evaluateMathLines(
      [
        'a = 1.5',
        'total = a * 2 + 3',
        'v = [10, 20, 30, 40, 50]',
        'm = mean(v)',
        's = std(v)',
        'sp = stdPop(v)',
        'vr = var(v)',
        'med = median(v)',
        'q25 = quantile(v, 0.25)',
        'z = zscore(v)',
      ],
      emptyCtx,
    );

    expect(bundle.hasError).toBe(false);
    expect((bundle.values['a'] as ScalarValue).value).toBe(1.5);
    expect((bundle.values['total'] as ScalarValue).value).toBe(6);
    expect((bundle.values['v'] as VectorValue).values).toEqual([10, 20, 30, 40, 50]);
    expect((bundle.values['m'] as ScalarValue).value).toBeCloseTo(30, 12);
    expect((bundle.values['m'] as ScalarValue).sampleSize).toBe(5);
    expect((bundle.values['m'] as ScalarValue).nullCount).toBe(0);
    expect((bundle.values['s'] as ScalarValue).value).toBeCloseTo(Math.sqrt(250), 10);
    expect((bundle.values['sp'] as ScalarValue).value).toBeCloseTo(Math.sqrt(200), 10);
    expect((bundle.values['vr'] as ScalarValue).value).toBeCloseTo(250, 10);
    expect((bundle.values['med'] as ScalarValue).value).toBe(30);
    expect((bundle.values['q25'] as ScalarValue).value).toBe(20);
    expect((bundle.values['z'] as VectorValue).kind).toBe('vector');
    expect(bundle.lines.every((l) => l.latex.length > 0)).toBe(true);
  });

  it('evaluates functions, prime derivatives f\'(x), deriv(f, x), and definite integrals', () => {
    const bundle = evaluateMathLines(
      [
        'a = 1',
        'f(x) = a * x^2',
        'val = f(3)',
        'df(x) = f\'(x)',
        'slope1 = df(3)',
        'slope2 = f\'(3)',
        'slope3 = deriv(f, 3)',
        'area = integral(f, 0, 1)',
      ],
      emptyCtx,
    );

    expect(bundle.hasError).toBe(false);
    const fVal = bundle.values['f'] as FunctionValue;
    expect(fVal.kind).toBe('function');
    expect(fVal.fn(4)).toBeCloseTo(16, 12);
    expect(fVal.derivativeFn?.(4)).toBeCloseTo(8, 6);

    expect((bundle.values['val'] as ScalarValue).value).toBeCloseTo(9, 12);
    expect((bundle.values['slope1'] as ScalarValue).value).toBeCloseTo(6, 6);
    expect((bundle.values['slope2'] as ScalarValue).value).toBeCloseTo(6, 6);
    expect((bundle.values['slope3'] as ScalarValue).value).toBeCloseTo(6, 6);

    const areaVal = bundle.values['area'] as IntegralValue;
    expect(areaVal.kind).toBe('integral');
    expect(areaVal.a).toBe(0);
    expect(areaVal.b).toBe(1);
    expect(areaVal.area).toBeCloseTo(1 / 3, 10);
    expect(areaVal.fn(2)).toBeCloseTo(4, 12);
  });

  it('evaluates normal distributions with optional tail threshold', () => {
    const bundle = evaluateMathLines(
      [
        'd1 = normal(0, 1)',
        'd2 = normal(100, 15, 130)',
      ],
      emptyCtx,
    );

    expect(bundle.hasError).toBe(false);
    const d1 = bundle.values['d1'] as DistributionValue;
    expect(d1.kind).toBe('distribution');
    expect(d1.mean).toBe(0);
    expect(d1.std).toBe(1);
    expect(d1.pdf(0)).toBeCloseTo(normalPdf(0, 0, 1), 12);
    expect(d1.tailAbove).toBeUndefined();

    const d2 = bundle.values['d2'] as DistributionValue;
    expect(d2.tailAbove).toBe(130);
    expect(d2.tailProbability).toBeCloseTo(1 - normalCdf(130, 100, 15), 6);
  });

  it('evaluates OLS regression and column stats with NaN tracking', () => {
    const table = makeTable('datos', {
      x: [1, 2, 3, Number.NaN, 4, 5],
      y: [2, 4, 6, 99, 8, 10],
    });
    const ctx: EvalContext = {
      tables: [{ alias: 'datos', table }],
      upstreamSymbols: [],
    };

    const bundle = evaluateMathLines(
      [
        'mx = mean(x)',
        'r = corr(x, y)',
        'reg = ols(x, y)',
        'reg2 = regresion(x, y)',
      ],
      ctx,
    );

    expect(bundle.hasError).toBe(false);
    const mx = bundle.values['mx'] as ScalarValue;
    expect(mx.value).toBeCloseTo(3, 12);
    expect(mx.sampleSize).toBe(5);
    expect(mx.nullCount).toBe(1);

    const r = bundle.values['r'] as ScalarValue;
    expect(r.value).toBeCloseTo(1, 12);
    expect(r.sampleSize).toBe(5);
    expect(r.nullCount).toBe(1);

    const reg = bundle.values['reg'] as RegressionValue;
    expect(reg.kind).toBe('regression');
    expect(reg.slope).toBeCloseTo(2, 10);
    expect(reg.intercept).toBeCloseTo(0, 10);
    expect(reg.n).toBe(5);
    expect(reg.nullCount).toBe(1);

    const reg2 = bundle.values['reg2'] as RegressionValue;
    expect(reg2.kind).toBe('regression');
    expect(reg2.slope).toBeCloseTo(2, 10);
  });

  it('handles multi-input scoping: direct unique names, collision errors, and qualified resolution', () => {
    const ventas = makeTable('ventas', {
      monto: [100, 200, 300],
      unidades: [1, 2, 3],
    });
    const costos = makeTable('costos', {
      monto: [50, 60, 70],
    });

    const ctx: EvalContext = {
      tables: [
        { alias: 'ventas', table: ventas },
        { alias: 'costos', table: costos },
      ],
      upstreamSymbols: [
        {
          alias: 'n1',
          symbols: {
            tasa: { kind: 'scalar', name: 'tasa', value: 0.19 },
            unico: { kind: 'scalar', name: 'unico', value: 42 },
          },
        },
        {
          alias: 'n2',
          symbols: {
            tasa: { kind: 'scalar', name: 'tasa', value: 0.1 },
          },
        },
      ],
    };

    const bundle = evaluateMathLines(
      [
        'u = mean(unidades)',
        'ok_unico = unico * 2',
        'bad_col = mean(monto)',
        'bad_sym = tasa * 100',
        'v_mean = mean(ventas.monto)',
        'c_mean = mean(costos.monto)',
        't1 = n1.tasa * 100',
        't2 = n2.tasa * 100',
      ],
      ctx,
    );

    expect(bundle.hasError).toBe(true);
    expect((bundle.values['u'] as ScalarValue).value).toBeCloseTo(2, 12);
    expect((bundle.values['ok_unico'] as ScalarValue).value).toBe(84);

    // Collisions produce clear errors listing qualified names
    const badColLine = bundle.lines.find((l) => l.source === 'bad_col = mean(monto)');
    expect(badColLine?.error).toBeDefined();
    expect(badColLine?.error).toContain('ventas.monto');
    expect(badColLine?.error).toContain('costos.monto');

    const badSymLine = bundle.lines.find((l) => l.source === 'bad_sym = tasa * 100');
    expect(badSymLine?.error).toBeDefined();
    expect(badSymLine?.error).toContain('n1.tasa');
    expect(badSymLine?.error).toContain('n2.tasa');

    // Qualified names resolve cleanly
    expect((bundle.values['v_mean'] as ScalarValue).value).toBeCloseTo(200, 12);
    expect((bundle.values['c_mean'] as ScalarValue).value).toBeCloseTo(60, 12);
    expect((bundle.values['t1'] as ScalarValue).value).toBeCloseTo(19, 12);
    expect((bundle.values['t2'] as ScalarValue).value).toBeCloseTo(10, 12);
  });

  it('supports nested arithmetic with stats/integrals, standalone calls, and clean prime LaTeX', () => {
    const bundle = evaluateMathLines(
      [
        'v = [10, 20, 30, 40, 50]',
        'cv = std(v) / mean(v)',
        'f(x) = x^2',
        'df(x) = f\'(x)',
        'doubleArea = 2 * integral(f, 0, 1)',
        'integral(f, 0, 1)',
        '2 + 3',
      ],
      emptyCtx,
    );

    expect(bundle.hasError).toBe(false);
    expect((bundle.values['cv'] as ScalarValue).value).toBeCloseTo(Math.sqrt(250) / 30, 10);
    expect((bundle.values['doubleArea'] as ScalarValue).value).toBeCloseTo(2 / 3, 10);

    const dfLine = bundle.lines.find((l) => l.name === 'df');
    expect(dfLine?.latex).toContain("f'");
    expect(dfLine?.latex).not.toContain('__deriv');

    const standaloneIntegral = bundle.values['integral_f'] as IntegralValue;
    expect(standaloneIntegral.kind).toBe('integral');
    expect(standaloneIntegral.area).toBeCloseTo(1 / 3, 10);

    const lastLine = bundle.lines[bundle.lines.length - 1];
    expect((lastLine.value as ScalarValue).value).toBe(5);
  });
});
