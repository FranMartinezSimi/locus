// Math expression evaluator with multi-input scoping, calculus, statistics, and LaTeX output.
// Pure functions, strict TypeScript (zero `any`), zero React/DOM dependencies.

import { all, create } from 'mathjs';
import type { MathNode } from 'mathjs';
import type {
  ColumnTable,
  ComputedValue,
  DistributionValue,
  FunctionValue,
  IntegralValue,
  MathLineResult,
  ScalarValue,
  VectorValue,
} from '../../domain/types';
import { numericalDerivative, simpsonIntegral } from './calculus';
import { suggestFormulaHint } from './catalog';
import {
  corr,
  filterFinite,
  mean,
  median,
  normalCdf,
  normalPdf,
  olsRegression,
  quantile,
  stdPop,
  stdSample,
  varPop,
  varSample,
  zscore,
} from './stats';
import type { NumericArray } from './stats';

const math = create(all);

export interface EvalContext {
  readonly tables: ReadonlyArray<{ readonly alias: string; readonly table: ColumnTable }>;
  readonly upstreamSymbols: ReadonlyArray<{
    readonly alias: string;
    readonly symbols: Readonly<Record<string, ComputedValue>>;
  }>;
}

export interface MathBundleValue {
  readonly lines: readonly MathLineResult[];
  readonly values: Readonly<Record<string, ComputedValue>>;
  readonly hasError: boolean;
  readonly firstError?: string;
}

// ---------------------------------------------------------------------------
// Internal AST Type Guards (strict, zero `any`)
// ---------------------------------------------------------------------------

interface SymbolNodeLike {
  readonly isSymbolNode: true;
  readonly name: string;
}

interface ConstantNodeLike {
  readonly isConstantNode: true;
  readonly value: unknown;
}

interface IndexNodeLike {
  readonly isIndexNode: true;
  readonly dimensions: readonly MathNode[];
}

interface AccessorNodeLike {
  readonly isAccessorNode: true;
  readonly object: MathNode;
  readonly index: IndexNodeLike;
}

interface FunctionNodeLike {
  readonly isFunctionNode: true;
  readonly fn: MathNode;
  readonly args: readonly MathNode[];
}

interface MatrixLike {
  toArray(): unknown;
}

function isSymbolNode(node: unknown): node is SymbolNodeLike {
  return typeof node === 'object' && node !== null && (node as { isSymbolNode?: boolean }).isSymbolNode === true;
}

function isConstantNode(node: unknown): node is ConstantNodeLike {
  return typeof node === 'object' && node !== null && (node as { isConstantNode?: boolean }).isConstantNode === true;
}

function isAccessorNode(node: unknown): node is AccessorNodeLike {
  return typeof node === 'object' && node !== null && (node as { isAccessorNode?: boolean }).isAccessorNode === true;
}

function isFunctionNode(node: unknown): node is FunctionNodeLike {
  return typeof node === 'object' && node !== null && (node as { isFunctionNode?: boolean }).isFunctionNode === true;
}

function isMatrixLike(val: unknown): val is MatrixLike {
  return typeof val === 'object' && val !== null && typeof (val as { toArray?: unknown }).toArray === 'function';
}

// ---------------------------------------------------------------------------
// Upstream Registry & Scoping
// ---------------------------------------------------------------------------

interface ColumnBinding {
  readonly kind: 'column';
  readonly name: string;
  readonly values: Float64Array;
  readonly nullCount: number;
}

type UpstreamEntry = ComputedValue | ColumnBinding;

interface UpstreamRegistry {
  readonly qualified: ReadonlyMap<string, ReadonlyMap<string, UpstreamEntry>>;
  readonly bareProviders: ReadonlyMap<string, ReadonlyArray<{ readonly alias: string; readonly entry: UpstreamEntry }>>;
}

function buildUpstreamRegistry(ctx: EvalContext): UpstreamRegistry {
  const qualified = new Map<string, Map<string, UpstreamEntry>>();
  const bareProviders = new Map<string, Array<{ alias: string; entry: UpstreamEntry }>>();

  const register = (alias: string, name: string, entry: UpstreamEntry): void => {
    let bucket = qualified.get(alias);
    if (!bucket) {
      bucket = new Map<string, UpstreamEntry>();
      qualified.set(alias, bucket);
    }
    bucket.set(name, entry);

    let list = bareProviders.get(name);
    if (!list) {
      list = [];
      bareProviders.set(name, list);
    }
    if (!list.some((item) => item.alias === alias)) {
      list.push({ alias, entry });
    }
  };

  for (const { alias, table } of ctx.tables) {
    for (const col of table.columns) {
      if (col.type === 'number') {
        register(alias, col.name, {
          kind: 'column',
          name: col.name,
          values: col.values,
          nullCount: col.nullCount,
        });
      }
    }
  }

  for (const { alias, symbols } of ctx.upstreamSymbols) {
    for (const [name, sym] of Object.entries(symbols)) {
      register(alias, name, sym);
    }
  }

  return { qualified, bareProviders };
}

function upstreamEntryToScopeValue(entry: UpstreamEntry): unknown {
  switch (entry.kind) {
    case 'column':
      return entry.values;
    case 'scalar':
      return entry.value;
    case 'vector':
      return entry.values;
    case 'function':
      return entry.fn;
    case 'integral':
      return entry.area;
    case 'regression':
      return entry.predict;
    case 'distribution':
      return entry.pdf;
    case 'table':
      return undefined;
  }
}

function toNumericArray(val: unknown, label: string): NumericArray {
  if (val instanceof Float64Array) return val;
  if (Array.isArray(val)) {
    const nums: number[] = [];
    for (const item of val) {
      if (typeof item === 'number') {
        nums.push(item);
      } else {
        throw new Error(`Se esperaba un vector numérico en "${label}"`);
      }
    }
    return nums;
  }
  if (isMatrixLike(val)) {
    const arr = val.toArray();
    return toNumericArray(arr, label);
  }
  throw new Error(`"${label}" no es una columna ni vector numérico`);
}

function toNumber(val: unknown, label: string): number {
  if (typeof val === 'number') return val;
  throw new Error(`Se esperaba un valor numérico en "${label}"`);
}

function toCallable(val: unknown, label: string): (x: number) => number {
  if (typeof val === 'function') {
    return val as (x: number) => number;
  }
  throw new Error(`"${label}" no es una función evaluable`);
}

// ---------------------------------------------------------------------------
// Prime Derivative Preprocessor & LaTeX Formatting
// ---------------------------------------------------------------------------

/**
 * Rewrites prime derivative notation `f'(expr)` into `__deriv(f, expr)`
 * while preserving balanced parentheses inside `expr`.
 */
function preprocessPrimeDerivative(source: string): string {
  let result = '';
  let i = 0;

  while (i < source.length) {
    const ch = source[i];
    if (/[a-zA-Z_]/.test(ch)) {
      const start = i;
      while (i < source.length && /[a-zA-Z0-9_]/.test(source[i])) {
        i += 1;
      }
      const ident = source.slice(start, i);
      if (source[i] === "'" && source[i + 1] === '(') {
        // Scan balanced parentheses
        let depth = 1;
        let j = i + 2;
        while (j < source.length && depth > 0) {
          if (source[j] === '(') depth += 1;
          else if (source[j] === ')') depth -= 1;
          j += 1;
        }
        if (depth === 0) {
          const inner = source.slice(i + 2, j - 1);
          const processedInner = preprocessPrimeDerivative(inner);
          result += `__deriv(${ident}, ${processedInner})`;
          i = j;
          continue;
        }
      }
      result += ident;
    } else {
      result += ch;
      i += 1;
    }
  }

  return result;
}

function escapeLatexFallback(text: string): string {
  return text.replace(/\\/g, '\\backslash ').replace(/_/g, '\\_');
}

function exprToLatex(expr: string): string {
  try {
    const preprocessed = preprocessPrimeDerivative(expr);
    const node = math.parse(preprocessed);
    const toTexWithCustom = (n: MathNode): string =>
      n.toTex({
        handler: (child: MathNode): string | undefined => {
          if (isFunctionNode(child) && isSymbolNode(child.fn) && child.fn.name === '__deriv' && child.args.length === 2) {
            const fnTex = toTexWithCustom(child.args[0]);
            const argTex = toTexWithCustom(child.args[1]);
            return `${fnTex}'\\left(${argTex}\\right)`;
          }
          return undefined;
        },
      });
    return toTexWithCustom(node);
  } catch {
    return escapeLatexFallback(expr);
  }
}

function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  if (Math.abs(n) >= 1e6 || (Math.abs(n) > 0 && Math.abs(n) < 1e-4)) {
    return n.toExponential(4);
  }
  return Number(n.toFixed(6)).toString();
}

// ---------------------------------------------------------------------------
// AST Ambiguity & Qualification Validator
// ---------------------------------------------------------------------------

const RESERVED_BUILTINS = new Set<string>([
  'mean',
  'median',
  'std',
  'stdPop',
  'var',
  'varPop',
  'quantile',
  'corr',
  'zscore',
  'ols',
  'regresion',
  'integral',
  'normal',
  'deriv',
  '__deriv',
  'pi',
  'e',
  'tau',
  'phi',
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'sinh',
  'cosh',
  'tanh',
  'exp',
  'log',
  'log10',
  'log2',
  'sqrt',
  'cbrt',
  'abs',
  'ceil',
  'floor',
  'round',
  'min',
  'max',
  'pow',
  'sign',
]);

function validateAstScoping(
  node: MathNode,
  registry: UpstreamRegistry,
  localNames: ReadonlySet<string>,
  boundNames: ReadonlySet<string>,
): void {
  const visit = (n: MathNode): void => {
    if (isAccessorNode(n)) {
      if (isSymbolNode(n.object)) {
        const alias = n.object.name;
        const bucket = registry.qualified.get(alias);
        if (bucket) {
          const firstDim = n.index.dimensions[0];
          if (isConstantNode(firstDim) && typeof firstDim.value === 'string') {
            const prop = firstDim.value;
            if (!bucket.has(prop)) {
              throw new Error(`"${prop}" no existe en la entrada "${alias}"`);
            }
            return;
          }
        }
      }
      visit(n.object);
      for (const dim of n.index.dimensions) {
        visit(dim);
      }
      return;
    }

    if (isFunctionNode(n)) {
      if (!isSymbolNode(n.fn) || !RESERVED_BUILTINS.has(n.fn.name)) {
        visit(n.fn);
      }
      for (const arg of n.args) {
        visit(arg);
      }
      return;
    }

    if (isSymbolNode(n)) {
      const name = n.name;
      if (boundNames.has(name) || localNames.has(name) || RESERVED_BUILTINS.has(name)) {
        return;
      }
      const providers = registry.bareProviders.get(name);
      if (providers && providers.length > 1) {
        const options = providers.map((p) => `${p.alias}.${name}`).join(', ');
        throw new Error(
          `Nombre ambiguo "${name}": existe en múltiples entradas. Usa una forma cualificada: ${options}`,
        );
      }
      return;
    }

    n.forEach((child: MathNode) => {
      visit(child);
    });
  };

  visit(node);
}

// ---------------------------------------------------------------------------
// Scope Builder for mathjs Evaluation
// ---------------------------------------------------------------------------

function buildEvalScope(
  registry: UpstreamRegistry,
  localValues: ReadonlyMap<string, ComputedValue>,
): Record<string, unknown> {
  const scope: Record<string, unknown> = {
    mean: (x: unknown): number => mean(toNumericArray(x, 'mean')),
    median: (x: unknown): number => median(toNumericArray(x, 'median')),
    std: (x: unknown): number => stdSample(toNumericArray(x, 'std')),
    stdPop: (x: unknown): number => stdPop(toNumericArray(x, 'stdPop')),
    var: (x: unknown): number => varSample(toNumericArray(x, 'var')),
    varPop: (x: unknown): number => varPop(toNumericArray(x, 'varPop')),
    quantile: (x: unknown, p: unknown): number =>
      quantile(toNumericArray(x, 'quantile'), toNumber(p, 'p')),
    corr: (x: unknown, y: unknown): number =>
      corr(toNumericArray(x, 'corr.x'), toNumericArray(y, 'corr.y')).value,
    zscore: (x: unknown): Float64Array => zscore(toNumericArray(x, 'zscore')),
    deriv: (fn: unknown, x: unknown): number =>
      numericalDerivative(toCallable(fn, 'deriv'), toNumber(x, 'x')),
    __deriv: (fn: unknown, x: unknown): number =>
      numericalDerivative(toCallable(fn, 'deriv'), toNumber(x, 'x')),
    integral: (fn: unknown, a: unknown, b: unknown): number =>
      simpsonIntegral(toCallable(fn, 'integral'), toNumber(a, 'a'), toNumber(b, 'b')),
  };

  // Unambiguous bare upstream entries
  for (const [name, providers] of registry.bareProviders.entries()) {
    if (providers.length === 1) {
      const val = upstreamEntryToScopeValue(providers[0].entry);
      if (val !== undefined) {
        scope[name] = val;
      }
    }
  }

  // Qualified namespaces: alias.member
  for (const [alias, bucket] of registry.qualified.entries()) {
    const ns: Record<string, unknown> = {};
    for (const [member, entry] of bucket.entries()) {
      const val = upstreamEntryToScopeValue(entry);
      if (val !== undefined) {
        ns[member] = val;
      }
    }
    scope[alias] = ns;
  }

  // Local definitions override bare upstream symbols
  for (const [name, val] of localValues.entries()) {
    const mapped = upstreamEntryToScopeValue(val);
    if (mapped !== undefined) {
      scope[name] = mapped;
    }
  }

  return scope;
}

// ---------------------------------------------------------------------------
// Line Evaluators
// ---------------------------------------------------------------------------

const FUNC_DEF_RE = /^([a-zA-Z_]\w*)\s*\(\s*([a-zA-Z_]\w*)\s*\)\s*=\s*(.+)$/;
const ASSIGN_RE = /^([a-zA-Z_]\w*)\s*=\s*(.+)$/;

function evalSpecialCall(
  fnName: string,
  args: readonly MathNode[],
  targetName: string | undefined,
  scope: Record<string, unknown>,
  rawLine: string,
): ComputedValue | undefined {
  const evalArg = (arg: MathNode): unknown => arg.compile().evaluate(scope);

  if (fnName === 'ols' || fnName === 'regresion') {
    if (args.length !== 2) {
      throw new Error(`${fnName}(x, y) requiere exactamente 2 argumentos`);
    }
    const xLabel = args[0].toString();
    const yLabel = args[1].toString();
    const xArr = toNumericArray(evalArg(args[0]), xLabel);
    const yArr = toNumericArray(evalArg(args[1]), yLabel);
    return olsRegression(xArr, yArr, xLabel, yLabel, targetName ?? 'ols');
  }

  if (fnName === 'integral') {
    if (args.length !== 3) {
      throw new Error('integral(f, a, b) requiere exactamente 3 argumentos');
    }
    const fnLabel = args[0].toString();
    const fn = toCallable(evalArg(args[0]), fnLabel);
    const a = toNumber(evalArg(args[1]), 'a');
    const b = toNumber(evalArg(args[2]), 'b');
    const area = simpsonIntegral(fn, a, b);
    const integralVal: IntegralValue = {
      kind: 'integral',
      name: targetName ?? `integral_${fnLabel}`,
      fnName: fnLabel,
      a,
      b,
      area,
      fn,
      latex: `\\int_{${formatNumber(a)}}^{${formatNumber(b)}} ${escapeLatexFallback(fnLabel)}(x)\\,dx = ${formatNumber(area)}`,
    };
    return integralVal;
  }

  if (fnName === 'normal') {
    if (args.length !== 2 && args.length !== 3) {
      throw new Error('normal(mean, std[, threshold]) requiere 2 o 3 argumentos');
    }
    const mu = toNumber(evalArg(args[0]), 'mean');
    const sigma = toNumber(evalArg(args[1]), 'std');
    if (!Number.isFinite(sigma) || sigma <= 0) {
      throw new Error('La desviación estándar de normal(mean, std) debe ser > 0');
    }
    const threshold = args.length === 3 ? toNumber(evalArg(args[2]), 'threshold') : undefined;
    const tailProb = threshold !== undefined ? 1 - normalCdf(threshold, mu, sigma) : undefined;
    const pdf = (x: number): number => normalPdf(x, mu, sigma);
    const latex =
      threshold !== undefined && tailProb !== undefined
        ? `\\mathcal{N}(${formatNumber(mu)}, ${formatNumber(sigma)}^2),\\; P(X > ${formatNumber(threshold)}) = ${tailProb.toFixed(4)}`
        : `\\mathcal{N}(${formatNumber(mu)}, ${formatNumber(sigma)}^2)`;

    const distVal: DistributionValue = {
      kind: 'distribution',
      name: targetName ?? 'normal',
      mean: mu,
      std: sigma,
      ...(threshold !== undefined ? { tailAbove: threshold, tailProbability: tailProb } : {}),
      pdf,
      latex,
    };
    return distVal;
  }

  if (fnName === 'zscore') {
    if (args.length !== 1) {
      throw new Error('zscore(col) requiere exactamente 1 argumento');
    }
    const arr = toNumericArray(evalArg(args[0]), args[0].toString());
    const z = zscore(arr);
    const { omittedNulls } = filterFinite(z);
    const vecVal: VectorValue = {
      kind: 'vector',
      name: targetName ?? 'zscore',
      values: Array.from(z),
      nullCount: omittedNulls,
    };
    return vecVal;
  }

  if (fnName === 'corr') {
    if (args.length !== 2) {
      throw new Error('corr(x, y) requiere exactamente 2 argumentos');
    }
    const xArr = toNumericArray(evalArg(args[0]), args[0].toString());
    const yArr = toNumericArray(evalArg(args[1]), args[1].toString());
    const res = corr(xArr, yArr);
    const scalar: ScalarValue = {
      kind: 'scalar',
      name: targetName ?? '',
      value: res.value,
      sampleSize: res.n,
      nullCount: res.omittedNulls,
    };
    return scalar;
  }

  if (
    fnName === 'mean' ||
    fnName === 'median' ||
    fnName === 'std' ||
    fnName === 'stdPop' ||
    fnName === 'var' ||
    fnName === 'varPop'
  ) {
    if (args.length !== 1) {
      throw new Error(`${fnName}(col) requiere exactamente 1 argumento`);
    }
    const arr = toNumericArray(evalArg(args[0]), args[0].toString());
    const { valid, omittedNulls } = filterFinite(arr);
    let value: number;
    switch (fnName) {
      case 'mean':
        value = mean(arr);
        break;
      case 'median':
        value = median(arr);
        break;
      case 'std':
        value = stdSample(arr);
        break;
      case 'stdPop':
        value = stdPop(arr);
        break;
      case 'var':
        value = varSample(arr);
        break;
      case 'varPop':
        value = varPop(arr);
        break;
    }
    const scalar: ScalarValue = {
      kind: 'scalar',
      name: targetName ?? '',
      value,
      sampleSize: valid.length,
      nullCount: omittedNulls,
    };
    return scalar;
  }

  if (fnName === 'quantile') {
    if (args.length !== 2) {
      throw new Error('quantile(col, p) requiere exactamente 2 argumentos');
    }
    const arr = toNumericArray(evalArg(args[0]), args[0].toString());
    const p = toNumber(evalArg(args[1]), 'p');
    const { valid, omittedNulls } = filterFinite(arr);
    const scalar: ScalarValue = {
      kind: 'scalar',
      name: targetName ?? '',
      value: quantile(arr, p),
      sampleSize: valid.length,
      nullCount: omittedNulls,
    };
    return scalar;
  }

  void rawLine;
  return undefined;
}

function formatComputedValue(val: ComputedValue): string {
  switch (val.kind) {
    case 'scalar':
      return formatNumber(val.value);
    case 'vector':
      return `[${val.values.slice(0, 4).map(formatNumber).join(', ')}${val.values.length > 4 ? ', …' : ''}] (n=${val.values.length})`;
    case 'function':
      return `${val.name}(x)`;
    case 'regression':
      return `y = ${formatNumber(val.slope)}x ${val.intercept >= 0 ? '+' : '-'} ${formatNumber(Math.abs(val.intercept))} (R²=${val.r2.toFixed(4)})`;
    case 'integral':
      return `∫ = ${formatNumber(val.area)}`;
    case 'distribution':
      return val.tailProbability !== undefined
        ? `N(${formatNumber(val.mean)}, ${formatNumber(val.std)}) | P(X>${formatNumber(val.tailAbove ?? 0)})=${val.tailProbability.toFixed(4)}`
        : `N(${formatNumber(val.mean)}, ${formatNumber(val.std)})`;
    case 'table':
      return val.label;
  }
}

// ---------------------------------------------------------------------------
// Public Entrypoint
// ---------------------------------------------------------------------------

export function evaluateMathLines(
  lines: readonly string[],
  ctx: EvalContext,
): MathBundleValue {
  const registry = buildUpstreamRegistry(ctx);
  const localValues = new Map<string, ComputedValue>();
  const localNames = new Set<string>();
  const results: MathLineResult[] = [];
  let hasError = false;
  let firstError: string | undefined;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (trimmed.length === 0 || trimmed.startsWith('//') || trimmed.startsWith('#')) {
      continue;
    }

    try {
      // 1. Function definition: f(x) = expr
      const fnMatch = FUNC_DEF_RE.exec(trimmed);
      if (fnMatch) {
        const [, fnName, paramName, bodyRaw] = fnMatch;
        const bodyTrimmed = bodyRaw.trim();
        const preprocessedBody = preprocessPrimeDerivative(bodyTrimmed);
        const bodyAst = math.parse(preprocessedBody);
        validateAstScoping(bodyAst, registry, localNames, new Set([paramName]));

        const capturedScope = buildEvalScope(registry, localValues);
        const compiled = bodyAst.compile();

        const fn = (x: number): number => {
          try {
            const out: unknown = compiled.evaluate({ ...capturedScope, [paramName]: x });
            return typeof out === 'number' ? out : Number.NaN;
          } catch {
            return Number.NaN;
          }
        };
        const derivativeFn = (x: number): number => numericalDerivative(fn, x);
        const latex = `${escapeLatexFallback(fnName)}(${escapeLatexFallback(paramName)}) = ${exprToLatex(bodyTrimmed)}`;

        const fnVal: FunctionValue = {
          kind: 'function',
          name: fnName,
          expression: bodyTrimmed,
          latex,
          fn,
          derivativeFn,
        };

        localValues.set(fnName, fnVal);
        localNames.add(fnName);
        results.push({
          source: rawLine,
          latex,
          name: fnName,
          formattedResult: formatComputedValue(fnVal),
          value: fnVal,
        });
        continue;
      }

      // 2. Assignment or standalone expression
      const assignMatch = ASSIGN_RE.exec(trimmed);
      const targetName = assignMatch ? assignMatch[1] : undefined;
      const rhsRaw = assignMatch ? assignMatch[2].trim() : trimmed;
      const preprocessedRhs = preprocessPrimeDerivative(rhsRaw);
      const rhsAst = math.parse(preprocessedRhs);

      validateAstScoping(rhsAst, registry, localNames, new Set());
      const scope = buildEvalScope(registry, localValues);

      let computed: ComputedValue | undefined;

      // Check top-level special DSL call (ols, integral, normal, stats, zscore)
      if (isFunctionNode(rhsAst) && isSymbolNode(rhsAst.fn)) {
        computed = evalSpecialCall(rhsAst.fn.name, rhsAst.args, targetName, scope, rawLine);
      }

      if (!computed) {
        const rawResult: unknown = rhsAst.compile().evaluate(scope);
        if (typeof rawResult === 'number') {
          computed = {
            kind: 'scalar',
            name: targetName ?? '',
            value: rawResult,
          };
        } else if (rawResult instanceof Float64Array || Array.isArray(rawResult) || isMatrixLike(rawResult)) {
          const arr = toNumericArray(rawResult, targetName ?? rhsRaw);
          const { omittedNulls } = filterFinite(arr);
          computed = {
            kind: 'vector',
            name: targetName ?? 'v',
            values: Array.from(arr),
            nullCount: omittedNulls,
          };
        } else {
          throw new Error(`Resultado no soportado para "${trimmed}"`);
        }
      }

      if (targetName) {
        localValues.set(targetName, computed);
        localNames.add(targetName);
      } else if (
        computed.kind === 'regression' ||
        computed.kind === 'integral' ||
        computed.kind === 'distribution'
      ) {
        localValues.set(computed.name, computed);
      }

      const latex = targetName
        ? `${escapeLatexFallback(targetName)} = ${exprToLatex(rhsRaw)}`
        : computed.kind === 'regression' ||
            computed.kind === 'integral' ||
            computed.kind === 'distribution'
          ? computed.latex
          : exprToLatex(rhsRaw);

      results.push({
        source: rawLine,
        latex,
        ...(targetName ? { name: targetName } : {}),
        formattedResult: formatComputedValue(computed),
        value: computed,
      });
    } catch (err: unknown) {
      const rawMessage = err instanceof Error ? err.message : String(err);
      const undefMatch = /Undefined (?:function|symbol)\s+([a-zA-Z_][a-zA-Z0-9_]*)/i.exec(rawMessage);
      let message = rawMessage;
      if (undefMatch) {
        const hint = suggestFormulaHint(undefMatch[1]);
        message = hint
          ? `Función o símbolo desconocido "${undefMatch[1]}". ¿Quisiste decir "${hint}"?`
          : `Función o símbolo desconocido "${undefMatch[1]}". Abre el glosario (fx) para ver las fórmulas disponibles.`;
      }
      hasError = true;
      if (firstError === undefined) {
        firstError = message;
      }
      results.push({
        source: rawLine,
        latex: exprToLatex(trimmed),
        error: message,
      });
    }
  }

  const valuesRecord: Record<string, ComputedValue> = {};
  for (const [k, v] of localValues.entries()) {
    valuesRecord[k] = v;
  }

  return {
    lines: results,
    values: valuesRecord,
    hasError,
    ...(firstError !== undefined ? { firstError } : {}),
  };
}
