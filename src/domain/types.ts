// Pure domain model for Pizarra Viva.
// Zero dependencies on React, DOM, or persistence.
// Follows Uncle Bob's Type System Discipline: make illegal states impossible.

export type ThemeId = 'white' | 'cream' | 'dark';

export type ToolMode = 'select' | 'pen' | 'arrow' | 'eraser';

export type InkMode = 'smooth' | 'autoshape' | 'highlighter';

export type InkColor = '#27272A' | '#E4E4E7' | '#2563EB' | '#DC2626' | '#D97706';

export type InkWidth = 2 | 4 | 7;

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

export interface InkPoint {
  readonly x: number;
  readonly y: number;
  readonly pressure: number;
}

export type AutoShapeGeometry =
  | { readonly kind: 'line'; readonly start: Point2D; readonly end: Point2D }
  | { readonly kind: 'arrow'; readonly start: Point2D; readonly end: Point2D }
  | {
      readonly kind: 'ellipse';
      readonly cx: number;
      readonly cy: number;
      readonly rx: number;
      readonly ry: number;
    }
  | {
      readonly kind: 'rect';
      readonly x: number;
      readonly y: number;
      readonly width: number;
      readonly height: number;
    };

export interface InkStroke {
  readonly id: string;
  readonly mode: InkMode;
  readonly color: InkColor;
  readonly width: InkWidth;
  readonly points: readonly InkPoint[];
  readonly pointerType: 'mouse' | 'pen' | 'touch';
  readonly autoShape?: AutoShapeGeometry;
  readonly label?: string;
}

// ---------------------------------------------------------------------------
// Columnar Data Structures (Float64Array for numerical performance)
// ---------------------------------------------------------------------------

export type ColumnType = 'number' | 'string';

export interface NumericColumn {
  readonly name: string;
  readonly type: 'number';
  readonly values: Float64Array; // NaN represents missing/null
  readonly nullCount: number;
}

export interface StringColumn {
  readonly name: string;
  readonly type: 'string';
  readonly values: readonly (string | null)[];
  readonly nullCount: number;
}

export type DataColumn = NumericColumn | StringColumn;

export interface ColumnStats {
  readonly count: number; // valid non-null count
  readonly nullCount: number;
  readonly min: number;
  readonly max: number;
  readonly mean: number;
  readonly median: number;
  readonly stdSample: number; // divisor n - 1
  readonly stdPop: number; // divisor n
}

export interface ColumnTable {
  readonly name: string;
  readonly rowCount: number;
  readonly columns: readonly DataColumn[];
  readonly sourceRowIndices?: readonly number[]; // maps sampled/filtered rows back to original indices
}

// ---------------------------------------------------------------------------
// Typed Values Flowing Through DAG Edges
// ---------------------------------------------------------------------------

export interface TableValue {
  readonly kind: 'table';
  readonly table: ColumnTable;
  readonly label: string;
}

export interface ScalarValue {
  readonly kind: 'scalar';
  readonly name: string;
  readonly value: number;
  readonly nullCount?: number;
  readonly sampleSize?: number;
  readonly unit?: string;
}

export interface VectorValue {
  readonly kind: 'vector';
  readonly name: string;
  readonly values: readonly number[];
  readonly nullCount: number;
}

export interface FunctionValue {
  readonly kind: 'function';
  readonly name: string;
  readonly expression: string;
  readonly latex: string;
  readonly fn: (x: number) => number;
  readonly derivativeFn?: (x: number) => number;
}

export interface RegressionValue {
  readonly kind: 'regression';
  readonly name: string;
  readonly xLabel: string;
  readonly yLabel: string;
  readonly slope: number;
  readonly intercept: number;
  readonly r2: number;
  readonly n: number;
  readonly nullCount: number;
  readonly tCritical: number; // exact t_{0.975, n-2}
  readonly sErr: number; // residual standard error
  readonly xMean: number;
  readonly sxx: number;
  readonly predict: (x: number) => number;
  readonly ci95HalfWidth: (x: number) => number; // 95% CI for mean E[Y|x]
  readonly points: readonly Point2D[];
  readonly latex: string;
}

export interface IntegralValue {
  readonly kind: 'integral';
  readonly name: string;
  readonly fnName: string;
  readonly a: number;
  readonly b: number;
  readonly area: number;
  readonly fn: (x: number) => number;
  readonly latex: string;
}

export interface DistributionValue {
  readonly kind: 'distribution';
  readonly name: string;
  readonly mean: number;
  readonly std: number;
  readonly tailAbove?: number; // e.g. shade P(X > threshold)
  readonly tailProbability?: number;
  readonly pdf: (x: number) => number;
  readonly latex: string;
}

export type ComputedValue =
  | TableValue
  | ScalarValue
  | VectorValue
  | FunctionValue
  | RegressionValue
  | IntegralValue
  | DistributionValue;

// ---------------------------------------------------------------------------
// The 5 Node Types (Discriminated Union)
// ---------------------------------------------------------------------------

export type SamplingConfig =
  | { readonly mode: 'all' }
  | { readonly mode: 'random'; readonly count: number; readonly seed: number }
  | { readonly mode: 'range'; readonly start: number; readonly end: number };

export interface BaseNode {
  readonly id: string;
  readonly title: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height?: number;
}

export interface DatasetNodeData extends BaseNode {
  readonly type: 'dataset';
  readonly rawText: string; // original CSV/TSV/JSON payload for persistence
  readonly format: 'csv' | 'tsv' | 'json';
  readonly sampling: SamplingConfig;
  readonly selectedColumn?: string;
}

export type TransformOp =
  | { readonly kind: 'filter'; readonly expression: string }
  | { readonly kind: 'sample'; readonly count: number; readonly seed: number }
  | { readonly kind: 'addColumn'; readonly columnName: string; readonly expression: string }
  | {
      readonly kind: 'groupBy';
      readonly groupColumn: string;
      readonly valueColumn: string;
      readonly agg: 'mean' | 'sum' | 'count' | 'median' | 'min' | 'max';
    };

export interface TransformNodeData extends BaseNode {
  readonly type: 'transform';
  readonly op: TransformOp;
}

export interface MathSliderConfig {
  readonly varName: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly enabled: boolean;
}

export interface MathNodeData extends BaseNode {
  readonly type: 'math';
  readonly expressions: string; // newline-separated expressions
  readonly sliders: readonly MathSliderConfig[];
}

export type PlotType = 'curve' | 'scatter' | 'distribution' | 'bar' | 'boxplot';

export interface PlotNodeData extends BaseNode {
  readonly type: 'plot';
  readonly plotType: PlotType;
  readonly xColumn?: string;
  readonly yColumn?: string;
  readonly domain: readonly [number, number];
  readonly showConfidenceBand: boolean;
  readonly showDerivative: boolean;
  readonly tangentAtVar?: string; // e.g. 'x0' for gradient tangent line
}

export type NoteColor = 'default' | 'yellow' | 'blue' | 'green' | 'pink' | 'purple';

export interface NoteNodeData extends BaseNode {
  readonly type: 'note';
  readonly content: string; // Markdown + KaTeX + HTML + Mermaid
  readonly color?: NoteColor;
}

export type ShapeKind =
  | 'rect'
  | 'ellipse'
  | 'diamond'
  | 'pill'
  | 'cylinder'
  | 'text'
  | 'zone';

export interface ShapeNodeData extends BaseNode {
  readonly type: 'shape';
  readonly shapeKind: ShapeKind;
  readonly label: string;
  readonly accent?: string;
}

export type GridStyle = 'grid' | 'dots' | 'none';
export type Language = 'es' | 'en';

export interface AppSettings {
  readonly language: Language;
  readonly gridStyle: GridStyle;
  readonly decimals: 2 | 3 | 4 | 6;
  readonly confidenceLevel: 90 | 95 | 99;
  readonly defaultStdMode: 'sample' | 'population';
  readonly autoShapeDefault: boolean;
}

export type BoardNode =
  | DatasetNodeData
  | TransformNodeData
  | MathNodeData
  | PlotNodeData
  | NoteNodeData
  | ShapeNodeData;

export interface BoardEdge {
  readonly id: string;
  readonly source: string;
  readonly target: string;
  readonly label?: string;
}

// ---------------------------------------------------------------------------
// DAG Evaluation Output
// ---------------------------------------------------------------------------

export interface MathLineResult {
  readonly source: string;
  readonly latex: string;
  readonly name?: string;
  readonly formattedResult?: string;
  readonly value?: ComputedValue;
  readonly error?: string;
}

export interface NodeEvalResult {
  readonly nodeId: string;
  readonly status: 'ok' | 'error' | 'cycle';
  readonly error?: string;
  readonly table?: ColumnTable;
  readonly fullTable?: ColumnTable; // for DatasetNode to display total vs sampled
  readonly values: Readonly<Record<string, ComputedValue>>;
  readonly mathLines?: readonly MathLineResult[];
  readonly edgeLabel?: string; // e.g. "500 filas", "R² = 0.96", "f(x)"
}

export interface LiveVariableEntry {
  readonly nodeId: string;
  readonly nodeTitle: string;
  readonly name: string;
  readonly formatted: string;
  readonly value: ComputedValue;
}

export interface EvalSnapshot {
  readonly order: readonly string[];
  readonly cycleNodeIds: readonly string[];
  readonly results: Readonly<Record<string, NodeEvalResult>>;
  readonly liveVariables: readonly LiveVariableEntry[];
}

// ---------------------------------------------------------------------------
// Board Document & Viewport
// ---------------------------------------------------------------------------

export interface Viewport {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

export interface BoardDocument {
  readonly schema?: 'locus/1';
  readonly version: 1;
  readonly title: string;
  readonly theme: ThemeId;
  readonly nodes: readonly BoardNode[];
  readonly edges: readonly BoardEdge[];
  readonly strokes: readonly InkStroke[];
}
