// Where the 2D plan's annotations may sit so they do not print over each other:
// room names keep out of the dimension lines around the building, door and
// window tags keep off room names, and wall lengths keep off both.
//
// Everything is in plan centimetres. Screen sizes are passed in already divided
// by the zoom, the same way DimensionsLayer's px() does it.
import { boundsOf, pointInPolygon } from '../../lib/geometry';
import type { Point, Wall } from '../../types';

export interface Box { x0: number; y0: number; x1: number; y1: number }

export const boxAround = (cx: number, cy: number, w: number, h: number): Box => ({
  x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2,
});

/** True when the two boxes overlap by more than `slack` in both directions. */
export const boxesOverlap = (a: Box, b: Box, slack = 0): boolean =>
  Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > slack && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > slack;

export const hitsAny = (box: Box, others: readonly Box[], slack = 0): boolean =>
  others.some((o) => boxesOverlap(box, o, slack));

/** The bounding box of a w x h plate turned by `deg` about its centre. */
export function turnedBox(cx: number, cy: number, w: number, h: number, deg: number): Box {
  const r = (deg * Math.PI) / 180;
  const c = Math.abs(Math.cos(r)), s = Math.abs(Math.sin(r));
  return boxAround(cx, cy, w * c + h * s, w * s + h * c);
}

// Dimension line placement, screen px. DimensionsLayer draws from these.
export const CHAIN_GAP = 24; // running dimensions, from the outermost wall
export const CHAIN_TICK = 5;
export const CHAIN_FS = 11;
export const OVERALL_GAP = 48; // overall figure, outside the running dimensions
export const OVERALL_TICK = 7;
export const OVERALL_FS = 13;
/** A running-dimension segment shorter than this on screen carries no figure. */
export const CHAIN_MIN_SEGMENT = 38;

const isStructural = (w: Wall) => w.kind !== 'fence';

/**
 * Where the running dimensions break on each side of the building: every wall
 * end lying on that side. `outer` also takes in railings and fences, which the
 * lines must sit outside of.
 */
export function chainStops(walls: readonly Wall[]) {
  const solid = walls.filter(isStructural);
  if (solid.length === 0) return null;
  const pts = solid.flatMap((w) => [w.start, w.end]);
  const { min, max } = boundsOf(pts);
  if (max.x - min.x < 1 || max.y - min.y < 1) return null;
  const tol = 6;
  // Positions along a side: every wall end lying on it, merged within 3 cm.
  const stops = (onSide: (p: Point) => boolean, along: (p: Point) => number, lo: number, hi: number) => {
    const raw = [lo, hi, ...pts.filter(onSide).map(along)].sort((a, b) => a - b);
    const out: number[] = [];
    for (const v of raw) if (out.length === 0 || v - out[out.length - 1] > 3) out.push(v);
    return out;
  };
  const outer = boundsOf(walls.flatMap((w) => [w.start, w.end]));
  return {
    min, max, outer,
    top: stops((p) => Math.abs(p.y - min.y) <= tol, (p) => p.x, min.x, max.x),
    bottom: stops((p) => Math.abs(p.y - max.y) <= tol, (p) => p.x, min.x, max.x),
    left: stops((p) => Math.abs(p.x - min.x) <= tol, (p) => p.y, min.y, max.y),
    right: stops((p) => Math.abs(p.x - max.x) <= tol, (p) => p.y, min.y, max.y),
  };
}

/** Top and left are left to the overall figure unless a cross wall breaks them up. */
export const chainShown = (stops: number[], always: boolean) => stops.length >= (always ? 2 : 3);

/**
 * What the dimension layer prints around the building: the lines (with their
 * ticks) and the figures. A room name should clear both; when it cannot, it may
 * sit over a line but never over a figure.
 */
export function dimensionObstacles(walls: readonly Wall[], zoom: number): { lines: Box[]; figures: Box[] } {
  const lines: Box[] = [];
  const figures: Box[] = [];
  const c = zoom > 0 ? chainStops(walls) : null;
  if (!c) return { lines, figures };
  const px = (n: number) => n / zoom;
  const { outer } = c;
  // A strip along one side: `line` is its position across, a..b its extent along.
  const strip = (horizontal: boolean, line0: number, line1: number, a: number, b: number): Box =>
    horizontal ? { x0: a, y0: line0, x1: b, y1: line1 } : { x0: line0, y0: a, x1: line1, y1: b };
  const chain = (stops: number[], horizontal: boolean, outward: 1 | -1, always: boolean) => {
    if (!chainShown(stops, always)) return;
    const line = (horizontal ? (outward < 0 ? outer.min.y : outer.max.y) : (outward < 0 ? outer.min.x : outer.max.x)) + outward * px(CHAIN_GAP);
    const t = px(CHAIN_TICK + 1);
    lines.push(strip(horizontal, line - t, line + t, stops[0] - t, stops[stops.length - 1] + t));
    for (let i = 1; i < stops.length; i++) {
      const a = stops[i - 1], b = stops[i];
      if ((b - a) * zoom < CHAIN_MIN_SEGMENT) continue;
      const mid = (a + b) / 2;
      const near = line + outward * px(2), far = line + outward * px(CHAIN_FS + 5);
      figures.push(strip(horizontal, Math.min(near, far), Math.max(near, far), mid - px(26), mid + px(26)));
    }
  };
  chain(c.top, true, -1, false);
  chain(c.bottom, true, 1, true);
  chain(c.left, false, -1, false);
  chain(c.right, false, 1, true);
  // Overall width (top) and height (left).
  const t = px(OVERALL_TICK + 1);
  const topY = outer.min.y - px(OVERALL_GAP);
  const leftX = outer.min.x - px(OVERALL_GAP);
  lines.push({ x0: outer.min.x - t, y0: topY - t, x1: outer.max.x + t, y1: topY + t });
  lines.push({ x0: leftX - t, y0: outer.min.y - t, x1: leftX + t, y1: outer.max.y + t });
  const midX = (outer.min.x + outer.max.x) / 2, midY = (outer.min.y + outer.max.y) / 2;
  figures.push({ x0: midX - px(32), y0: topY - px(OVERALL_FS + 10), x1: midX + px(32), y1: topY - px(6) });
  figures.push({ x0: leftX - px(OVERALL_FS + 10), y0: midY - px(32), x1: leftX - px(6), y1: midY + px(32) });
  return { lines, figures };
}

/**
 * A centre for a room's name plate that is clear of `avoid`, as near the usual
 * centre as possible and still wholly inside the room. Returns the usual centre
 * when it is already clear, and null when the room has no clear spot big enough.
 */
export function clearLabelCentre(room: readonly Point[], centre: Point, w: number, h: number, avoid: readonly Box[]): Point | null {
  if (avoid.length === 0 || !hitsAny(boxAround(centre.x, centre.y, w, h), avoid)) return centre;
  const poly = room as Point[];
  const { min, max } = boundsOf(poly);
  const inside = (c: Point): boolean => {
    const hw = w / 2, hh = h / 2;
    // Corners and edge middles: enough to keep the plate out of a notch.
    for (const dx of [-hw, 0, hw]) for (const dy of [-hh, 0, hh]) {
      if (!pointInPolygon({ x: c.x + dx, y: c.y + dy }, poly)) return false;
    }
    return true;
  };
  const STEPS = 24;
  let best: Point | null = null;
  let bestD = Infinity;
  for (let i = 0; i <= STEPS; i++) {
    for (let j = 0; j <= STEPS; j++) {
      const c = {
        x: min.x + w / 2 + ((max.x - min.x - w) * i) / STEPS,
        y: min.y + h / 2 + ((max.y - min.y - h) * j) / STEPS,
      };
      const d = (c.x - centre.x) ** 2 + (c.y - centre.y) ** 2;
      if (d >= bestD) continue;
      if (hitsAny(boxAround(c.x, c.y, w, h), avoid) || !inside(c)) continue;
      best = c;
      bestD = d;
    }
  }
  return best;
}
