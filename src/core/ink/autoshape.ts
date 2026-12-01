import type { AutoShapeGeometry, InkPoint, Point2D } from '../../domain/types';

interface BoundingBox {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly width: number;
  readonly height: number;
  readonly diagonal: number;
}

const MIN_LINE_LENGTH_PX = 18;
const MAX_LINE_DEVIATION_RATIO = 0.12;
const MAX_LINE_PATH_TO_CHORD_RATIO = 1.25;
const MIN_CLOSED_DIAGONAL_PX = 24;
const MIN_CLOSED_DIMENSION_PX = 12;
const MAX_CLOSURE_GAP_RATIO = 0.32;
const MAX_SHAPE_RMS_ERROR = 0.22;

function computeBoundingBox(points: readonly InkPoint[]): BoundingBox {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  const width = maxX - minX;
  const height = maxY - minY;
  return {
    minX,
    maxX,
    minY,
    maxY,
    width,
    height,
    diagonal: Math.hypot(width, height),
  };
}

function computePathLength(points: readonly InkPoint[], from = 0, to = points.length - 1): number {
  let total = 0;
  for (let i = from; i < to; i++) {
    total += Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
  }
  return total;
}

function perpendicularDistanceToLine(p: Point2D, start: Point2D, end: Point2D): number {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) {
    return Math.hypot(p.x - start.x, p.y - start.y);
  }
  return Math.abs(dy * p.x - dx * p.y + end.x * start.y - end.y * start.x) / len;
}

function maxDeviationFromLine(
  points: readonly InkPoint[],
  startIdx: number,
  endIdx: number,
): number {
  const start = points[startIdx];
  const end = points[endIdx];
  let maxDist = 0;
  for (let i = startIdx + 1; i < endIdx; i++) {
    const dist = perpendicularDistanceToLine(points[i], start, end);
    if (dist > maxDist) {
      maxDist = dist;
    }
  }
  return maxDist;
}

function detectSingleStrokeArrow(points: readonly InkPoint[]): AutoShapeGeometry | null {
  if (points.length < 6) {
    return null;
  }

  const start = points[0];
  let tipIdx = 0;
  let maxDistSq = 0;
  for (let i = 1; i < points.length; i++) {
    const dx = points[i].x - start.x;
    const dy = points[i].y - start.y;
    const distSq = dx * dx + dy * dy;
    if (distSq > maxDistSq) {
      maxDistSq = distSq;
      tipIdx = i;
    }
  }

  const minTipIdx = Math.floor(points.length * 0.65);
  if (tipIdx < minTipIdx || tipIdx >= points.length - 1) {
    return null;
  }

  const tip = points[tipIdx];
  const last = points[points.length - 1];
  const shaftLength = Math.hypot(tip.x - start.x, tip.y - start.y);
  if (shaftLength < 24) {
    return null;
  }

  const shaftDeviation = maxDeviationFromLine(points, 0, tipIdx);
  const shaftPathLen = computePathLength(points, 0, tipIdx);
  if (
    shaftDeviation >= shaftLength * MAX_LINE_DEVIATION_RATIO ||
    shaftPathLen > shaftLength * MAX_LINE_PATH_TO_CHORD_RATIO
  ) {
    return null;
  }

  const headDx = last.x - tip.x;
  const headDy = last.y - tip.y;
  const headLen = Math.hypot(headDx, headDy);
  if (headLen < shaftLength * 0.08 || headLen > shaftLength * 0.45) {
    return null;
  }

  const shaftUx = (tip.x - start.x) / shaftLength;
  const shaftUy = (tip.y - start.y) / shaftLength;
  const headUx = headDx / headLen;
  const headUy = headDy / headLen;
  const dot = shaftUx * headUx + shaftUy * headUy;

  // Arrowhead hook turns back sharply against the shaft direction
  if (dot < -0.25) {
    return {
      kind: 'arrow',
      start: { x: start.x, y: start.y },
      end: { x: tip.x, y: tip.y },
    };
  }

  return null;
}

function countVisitedOctants(points: readonly InkPoint[], cx: number, cy: number): number {
  let mask = 0;
  for (const p of points) {
    const angle = Math.atan2(p.y - cy, p.x - cx);
    const normalized = angle < 0 ? angle + Math.PI * 2 : angle;
    const octant = Math.min(7, Math.floor((normalized / (Math.PI * 2)) * 8));
    mask |= 1 << octant;
  }
  let count = 0;
  for (let bit = 0; bit < 8; bit++) {
    if ((mask & (1 << bit)) !== 0) {
      count++;
    }
  }
  return count;
}

function computeEllipseRmsError(
  points: readonly InkPoint[],
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  scale: number,
): number {
  let sumSq = 0;
  for (const p of points) {
    const dx = p.x - cx;
    const dy = p.y - cy;
    const normRadius = Math.hypot(dx / rx, dy / ry);
    let dist: number;
    if (normRadius === 0) {
      dist = Math.min(rx, ry);
    } else {
      const bx = cx + dx / normRadius;
      const by = cy + dy / normRadius;
      dist = Math.hypot(p.x - bx, p.y - by);
    }
    const normalized = dist / scale;
    sumSq += normalized * normalized;
  }
  return Math.sqrt(sumSq / points.length);
}

function computeRectRmsError(
  points: readonly InkPoint[],
  bbox: BoundingBox,
  scale: number,
): number {
  let sumSq = 0;
  for (const p of points) {
    const dist = Math.min(
      Math.abs(p.x - bbox.minX),
      Math.abs(bbox.maxX - p.x),
      Math.abs(p.y - bbox.minY),
      Math.abs(bbox.maxY - p.y),
    );
    const normalized = dist / scale;
    sumSq += normalized * normalized;
  }
  return Math.sqrt(sumSq / points.length);
}

/**
 * Deterministic geometric heuristic to recognize clean shapes (`line`, `arrow`,
 * `ellipse`, `rect`) from a freehand stroke. Returns `null` when the stroke does
 * not clearly match any geometric primitive (e.g., handwriting or free scribbles).
 */
export function recognizeAutoShape(
  points: readonly InkPoint[],
  forceArrow = false,
): AutoShapeGeometry | null {
  if (points.length < 2) {
    return null;
  }

  const start: Point2D = { x: points[0].x, y: points[0].y };
  const end: Point2D = { x: points[points.length - 1].x, y: points[points.length - 1].y };

  if (forceArrow) {
    return { kind: 'arrow', start, end };
  }

  const bbox = computeBoundingBox(points);
  const pathLength = computePathLength(points);
  const chordLength = Math.hypot(end.x - start.x, end.y - start.y);

  if (pathLength < MIN_LINE_LENGTH_PX && bbox.diagonal < MIN_LINE_LENGTH_PX) {
    return null;
  }

  // 1. Straight line check
  if (chordLength > MIN_LINE_LENGTH_PX) {
    const maxPerp = maxDeviationFromLine(points, 0, points.length - 1);
    if (
      maxPerp < chordLength * MAX_LINE_DEVIATION_RATIO &&
      pathLength <= chordLength * MAX_LINE_PATH_TO_CHORD_RATIO
    ) {
      return { kind: 'line', start, end };
    }

    // Check for a single-stroke arrow (straight shaft + small tip hook)
    const singleStrokeArrow = detectSingleStrokeArrow(points);
    if (singleStrokeArrow) {
      return singleStrokeArrow;
    }
  }

  // 2. Closed shape check (ellipse vs rectangle)
  const isClosed =
    bbox.diagonal >= MIN_CLOSED_DIAGONAL_PX &&
    bbox.width >= MIN_CLOSED_DIMENSION_PX &&
    bbox.height >= MIN_CLOSED_DIMENSION_PX &&
    pathLength >= bbox.diagonal * 1.8 &&
    chordLength < bbox.diagonal * MAX_CLOSURE_GAP_RATIO;

  if (!isClosed) {
    return null;
  }

  const cx = (bbox.minX + bbox.maxX) / 2;
  const cy = (bbox.minY + bbox.maxY) / 2;
  const rx = bbox.width / 2;
  const ry = bbox.height / 2;

  if (countVisitedOctants(points, cx, cy) < 6) {
    return null;
  }

  const scale = (rx + ry) / 2;
  const ellipseError = computeEllipseRmsError(points, cx, cy, rx, ry, scale);
  const rectError = computeRectRmsError(points, bbox, scale);

  if (ellipseError <= rectError && ellipseError < MAX_SHAPE_RMS_ERROR) {
    return { kind: 'ellipse', cx, cy, rx, ry };
  }

  if (rectError < MAX_SHAPE_RMS_ERROR) {
    return {
      kind: 'rect',
      x: bbox.minX,
      y: bbox.minY,
      width: bbox.width,
      height: bbox.height,
    };
  }

  return null;
}
