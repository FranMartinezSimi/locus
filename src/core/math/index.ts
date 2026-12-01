export {
  corr,
  erf,
  filterFinite,
  mean,
  median,
  normalCdf,
  normalPdf,
  olsRegression,
  predictWithCI,
  quantile,
  stdPop,
  stdSample,
  studentTCrit,
  varPop,
  varSample,
  zscore,
} from './stats';
export type {
  CorrelationResult,
  FiniteFilterResult,
  NumericArray,
  PredictionWithCI,
} from './stats';

export { numericalDerivative, simpsonIntegral } from './calculus';

export { evaluateMathLines } from './evaluator';
export type { EvalContext, MathBundleValue } from './evaluator';

export {
  FORMULA_CATALOG,
  buildAutocompleteSuggestions,
  suggestFormulaHint,
} from './catalog';
export type { AutocompleteItem, FormulaCategory, FormulaDoc } from './catalog';
