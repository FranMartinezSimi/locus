import { getStroke, type StrokeOptions } from 'perfect-freehand';
import type { AutoShapeGeometry, InkPoint, InkStroke, Point2D } from '../../domain/types';

export interface StrokePathOptions {
  readonly size: number;
  readonly isPen: boolean;
  readonly isHighlighter: boolean;
}

function formatCoord(value: number): string {
  return Number(value.toFixed(2)).toString();
}

function polygonToSmoothSvgPath(outline: readonly number[][]): string {
  if (outline.length === 0) {
    return '';
  }

  if (outline.length === 1) {
    const [x, y] = outline[0];
    return `M ${formatCoord(x)} ${formatCoord(y)} Z`;
  }

  const len = outline.length;
  const first = outline[0];
  const second = outline[1];
  const parts: string[] = [
    `M ${formatCoord(first[0])} ${formatCoord(first[1])}`,
    `Q ${formatCoord(first[0])} ${formatCoord(first[1])} ${formatCoord((first[0] + second[0]) / 2)} ${formatCoord((first[1] + second[1]) / 2)}`,
  ];

  for (let i = 1; i < len; i++) {
    const curr = outline[i];
    const next = outline[(i + 1) % len];
    const midX = (curr[0] + next[0]) / 2;
    const midY = (curr[1] + next[1]) / 2;
    parts.push(
      `Q ${formatCoord(curr[0])} ${formatCoord(curr[1])} ${formatCoord(midX)} ${formatCoord(midY)}`,
    );
  }

  parts.push('Z');
  return parts.join(' ');
}

function buildFreehandOptions(options: StrokePathOptions): StrokeOptions {
  if (options.isHighlighter) {
    return {
      size: options.size * 3.2,
      thinning: 0,
      smoothing: 0.7,
      streamline: 0.6,
      simulatePressure: false,
      start: { taper: 0, cap: true },
      end: { taper: 0, cap: true },
    };
  }

  if (options.isPen) {
    return {
      size: options.size,
      thinning: 0.55,
      smoothing: 0.5,
      streamline: 0.45,
      simulatePressure: false,
    };
  }

  return {
    size: options.size,
    thinning: 0.45,
    smoothing: 0.65,
    streamline: 0.55,
    simulatePressure: true,
  };
}

/**
 * Generates a closed smooth SVG path (`M ... Q ... Z`) from pointer ink points
 * using `perfect-freehand`. Uses real hardware pressure for stylus (`isPen: true`)
 * and velocity-simulated pressure for mouse/trackpad (`isPen: false`).
 */
export function getStrokeSvgPath(
  points: readonly InkPoint[],
  options: StrokePathOptions,
): string {
  if (points.length === 0) {
    return '';
  }

  const input: [number, number, number][] = points.map((p) => [p.x, p.y, p.pressure]);
  const outline = getStroke(input, buildFreehandOptions(options));
  return polygonToSmoothSvgPath(outline);
}

function distancePointToSegment(p: Point2D, a: Point2D, b: Point2D): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    return Math.hypot(p.x - a.x, p.y - a.y);
  }
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  const projX = a.x + t * dx;
  const projY = a.y + t * dy;
  return Math.hypot(p.x - projX, p.y - projY);
}

function hitTestAutoShape(
  shape: AutoShapeGeometry,
  worldPoint: Point2D,
  threshold: number,
): boolean {
  switch (shape.kind) {
    case 'line':
    case 'arrow':
      return distancePointToSegment(worldPoint, shape.start, shape.end) <= threshold;

    case 'rect': {
      const topLeft: Point2D = { x: shape.x, y: shape.y };
      const topRight: Point2D = { x: shape.x + shape.width, y: shape.y };
      const bottomRight: Point2D = { x: shape.x + shape.width, y: shape.y + shape.height };
      const bottomLeft: Point2D = { x: shape.x, y: shape.y + shape.height };
      return (
        distancePointToSegment(worldPoint, topLeft, topRight) <= threshold ||
        distancePointToSegment(worldPoint, topRight, bottomRight) <= threshold ||
        distancePointToSegment(worldPoint, bottomRight, bottomLeft) <= threshold ||
        distancePointToSegment(worldPoint, bottomLeft, topLeft) <= threshold
      );
    }

    case 'ellipse': {
      if (shape.rx <= 0 || shape.ry <= 0) {
        return Math.hypot(worldPoint.x - shape.cx, worldPoint.y - shape.cy) <= threshold;
      }
      const dx = worldPoint.x - shape.cx;
      const dy = worldPoint.y - shape.cy;
      const normDist = Math.hypot(dx / shape.rx, dy / shape.ry);
      if (normDist === 0) {
        return Math.min(shape.rx, shape.ry) <= threshold;
      }
      const borderX = shape.cx + dx / normDist;
      const borderY = shape.cy + dy / normDist;
      return Math.hypot(worldPoint.x - borderX, worldPoint.y - borderY) <= threshold;
    }
  }
}

/**
 * Tests whether a world-space point hits a freehand ink stroke or an AutoShape.
 */
export function hitTestStroke(
  stroke: InkStroke,
  worldPoint: Point2D,
  tolerance = 8,
): boolean {
  const widthFactor = stroke.mode === 'highlighter' ? 2.5 : 1.5;
  const threshold = Math.max(tolerance, stroke.width * widthFactor);

  if (stroke.autoShape) {
    return hitTestAutoShape(stroke.autoShape, worldPoint, threshold);
  }

  const pts = stroke.points;
  if (pts.length === 0) {
    return false;
  }

  if (pts.length === 1) {
    return Math.hypot(worldPoint.x - pts[0].x, worldPoint.y - pts[0].y) <= threshold;
  }

  // Fast bounding-box rejection
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  if (
    worldPoint.x < minX - threshold ||
    worldPoint.x > maxX + threshold ||
    worldPoint.y < minY - threshold ||
    worldPoint.y > maxY + threshold
  ) {
    return false;
  }

  for (let i = 0; i < pts.length - 1; i++) {
    if (distancePointToSegment(worldPoint, pts[i], pts[i + 1]) <= threshold) {
      return true;
    }
  }

  return false;
}
