export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Rect extends Point, Size {}

/** Screen position of the world origin (x, y) and the zoom factor. */
export interface Viewport {
  x: number;
  y: number;
  scale: number;
}

export const FIT_PADDING = 48;

const MIN_SCALE = 0.4;
const MAX_SCALE = 2;

function clampScale(scale: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));
}

export function screenToWorld(viewport: Viewport, point: Point): Point {
  return {
    x: (point.x - viewport.x) / viewport.scale,
    y: (point.y - viewport.y) / viewport.scale,
  };
}

export function worldToScreen(viewport: Viewport, point: Point): Point {
  return {
    x: point.x * viewport.scale + viewport.x,
    y: point.y * viewport.scale + viewport.y,
  };
}

/** Zooms by `factor` keeping the world position under the screen `point` fixed. */
export function zoomAt(viewport: Viewport, point: Point, factor: number): Viewport {
  const scale = clampScale(viewport.scale * factor);
  const ratio = scale / viewport.scale;
  return {
    x: point.x - (point.x - viewport.x) * ratio,
    y: point.y - (point.y - viewport.y) * ratio,
    scale,
  };
}

/** Centres all rects in `size`, zooming out (never in past 1x) so they fit. */
export function fitToBounds(rects: readonly Rect[], size: Size, padding: number): Viewport {
  if (rects.length === 0) return { x: 0, y: 0, scale: 1 };
  const minX = Math.min(...rects.map((r) => r.x));
  const minY = Math.min(...rects.map((r) => r.y));
  const maxX = Math.max(...rects.map((r) => r.x + r.width));
  const maxY = Math.max(...rects.map((r) => r.y + r.height));
  const boundsW = Math.max(1, maxX - minX);
  const boundsH = Math.max(1, maxY - minY);
  const availW = Math.max(1, size.width - padding * 2);
  const availH = Math.max(1, size.height - padding * 2);
  const scale = clampScale(Math.min(1, availW / boundsW, availH / boundsH));
  return {
    x: (size.width - boundsW * scale) / 2 - minX * scale,
    y: (size.height - boundsH * scale) / 2 - minY * scale,
    scale,
  };
}

/**
 * Connection point of a node: the right edge (output) by default or the left
 * edge (input). `rowOffset` is the distance from the node top; it defaults to
 * the vertical centre.
 */
export function portPoint(
  rect: Rect,
  rowOffset?: number,
  side: "right" | "left" = "right",
): Point {
  return {
    x: side === "right" ? rect.x + rect.width : rect.x,
    y: rect.y + (rowOffset ?? rect.height / 2),
  };
}

function controlOffset(from: Point, to: Point): number {
  return Math.max(40, Math.abs(to.x - from.x) / 2);
}

/** Cubic bezier leaving `from` rightwards and entering `to` from the left. */
export function arrowPath(from: Point, to: Point): string {
  const dx = controlOffset(from, to);
  return `M ${from.x} ${from.y} C ${from.x + dx} ${from.y}, ${to.x - dx} ${to.y}, ${to.x} ${to.y}`;
}

/** Point at t = 0.5 of the curve produced by `arrowPath`. */
export function arrowMidpoint(from: Point, to: Point): Point {
  const dx = controlOffset(from, to);
  return {
    x: (from.x + 3 * (from.x + dx) + 3 * (to.x - dx) + to.x) / 8,
    y: (from.y + 3 * from.y + 3 * to.y + to.y) / 8,
  };
}

/**
 * Smallest pan that brings the world `rect` fully inside `size` (with
 * `margin`). Returns the same viewport when it is already visible; a rect
 * larger than the view is aligned to its top-left.
 */
export function panToReveal(
  viewport: Viewport,
  rect: Rect,
  size: Size,
  margin = 24,
): Viewport {
  const left = rect.x * viewport.scale + viewport.x;
  const top = rect.y * viewport.scale + viewport.y;
  const right = left + rect.width * viewport.scale;
  const bottom = top + rect.height * viewport.scale;

  const shift = (start: number, end: number, extent: number): number => {
    if (end - start > extent - margin * 2 || start < margin) return margin - start;
    if (end > extent - margin) return extent - margin - end;
    return 0;
  };

  const dx = shift(left, right, size.width);
  const dy = shift(top, bottom, size.height);
  if (dx === 0 && dy === 0) return viewport;
  return { ...viewport, x: viewport.x + dx, y: viewport.y + dy };
}
