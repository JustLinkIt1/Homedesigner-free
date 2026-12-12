// User shapes (catalog category 'Shapes'): a drawn outline becomes a furniture
// item whose `outline` is stored in -0.5..0.5 of its own width/depth. That way
// moving, rotating and the resize handles need no special case. Pure, so it is
// tested in plain Node (tests/shapes.mjs).
import type { Point } from '../types';

/** Smallest side a drawn shape may have, in cm. */
export const MIN_SHAPE_CM = 10;
/** Points closer than this (cm) to the previous one are the same corner. */
const SAME_POINT_CM = 1;
/** Corners of the round block's outline (2D and 3D). */
export const DISC_SEGMENTS = 48;

/** Twice the signed area (shoelace); positive when counter-clockwise in plan. */
function signedArea2(points: Point[]): number {
  let a = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const q = points[(i + 1) % points.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a;
}

/** Corner points with repeats, a closing duplicate of the first point and
 *  straight-through points removed. */
export function cleanOutline(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) > SAME_POINT_CM) out.push({ x: p.x, y: p.y });
  }
  while (out.length > 2 && Math.hypot(out[0].x - out[out.length - 1].x, out[0].y - out[out.length - 1].y) <= SAME_POINT_CM) out.pop();
  // Drop corners that lie on the line between their neighbours.
  let changed = true;
  while (changed && out.length > 3) {
    changed = false;
    for (let i = 0; i < out.length; i++) {
      const a = out[(i + out.length - 1) % out.length];
      const b = out[i];
      const c = out[(i + 1) % out.length];
      const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
      const len = Math.hypot(c.x - a.x, c.y - a.y) || 1;
      if (Math.abs(cross) / len < 0.5) { out.splice(i, 1); changed = true; break; }
    }
  }
  return out;
}

/**
 * The item a drawn outline becomes: its centre, size and normalized outline.
 * Null when the points do not make a shape (fewer than 3 corners, no area, or
 * thinner than MIN_SHAPE_CM).
 */
export function shapeFromPoints(points: Point[]): { position: Point; width: number; depth: number; outline: Point[] } | null {
  const pts = cleanOutline(points);
  if (pts.length < 3) return null;
  if (Math.abs(signedArea2(pts)) / 2 < MIN_SHAPE_CM * MIN_SHAPE_CM) return null;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const width = maxX - minX;
  const depth = maxY - minY;
  if (width < MIN_SHAPE_CM || depth < MIN_SHAPE_CM) return null;
  const position = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
  const round = (v: number) => Math.round(v * 10000) / 10000;
  const outline = pts.map((p) => ({ x: round((p.x - position.x) / width), y: round((p.y - position.y) / depth) }));
  return { position, width: Math.round(width * 10) / 10, depth: Math.round(depth * 10) / 10, outline };
}

/** A stored outline in the item's local cm (centre at 0,0), or null when it is
 *  missing or unusable, so callers fall back to the plain rectangle. */
export function outlineCm(outline: Point[] | undefined, width: number, depth: number): Point[] | null {
  if (!Array.isArray(outline) || outline.length < 3) return null;
  const pts: Point[] = [];
  for (const p of outline) {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
    pts.push({ x: Math.max(-0.5, Math.min(0.5, p.x)) * width, y: Math.max(-0.5, Math.min(0.5, p.y)) * depth });
  }
  return pts;
}

/** The round block's outline in local cm: an ellipse filling width x depth. */
export function discCm(width: number, depth: number, segments = DISC_SEGMENTS): Point[] {
  const pts: Point[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push({ x: (Math.cos(a) * width) / 2, y: (Math.sin(a) * depth) / 2 });
  }
  return pts;
}
