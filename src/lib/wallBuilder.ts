import type { Opening, Point, Wall } from '../types';
import type { PixelOpening, PixelSegment } from './autoTrace';
import { OPENING_DEFAULTS } from './dxfOpenings';
import { dist, uid } from './geometry';

/**
 * Convert detected pixel segments into walls in plan space (cm).
 * `cmPerPx` calibrates the image to real-world size; `origin` places the plan.
 */
export function segmentsToWalls(
  segs: PixelSegment[],
  cmPerPx: number,
  origin: Point,
  defaults: { height: number; thickness: number },
): Wall[] {
  return segmentsToPlan(segs, cmPerPx, origin, defaults).walls;
}

/**
 * The same, with the doors and windows the tracer found as breaks in a wall.
 * Each is an opening ON the wall that was drawn through it, so the room behind
 * it closes and the way in stays open.
 */
export function segmentsToPlan(
  segs: PixelSegment[],
  cmPerPx: number,
  origin: Point,
  defaults: { height: number; thickness: number },
): { walls: Wall[]; openings: Opening[] } {
  // How far a wall may be run on to reach the wall it is heading for. A wall
  // that stops at a doorway leaves a door-sized gap to the next wall, and a
  // room only closes if that is crossed; what is crossed becomes an opening.
  const reach = Math.max(90 / cmPerPx, 45);
  const joined = joinSegments(segs, reach);
  const walls: Wall[] = [];
  const openings: Opening[] = [];
  const toPlan = (x: number, y: number): Point => ({ x: origin.x + x * cmPerPx, y: origin.y + y * cmPerPx });
  for (const s of joined) {
    const start = toPlan(s.x1, s.y1);
    const end = toPlan(s.x2, s.y2);
    const length = dist(start, end);
    if (length < 15) continue;
    const wall: Wall = {
      id: uid(),
      start,
      end,
      // Use detected band thickness when it looks sane, else default.
      thickness: clamp(s.thickness * cmPerPx, 6, 40) || defaults.thickness,
      height: defaults.height,
      color: '#ece6db',
    };
    walls.push(wall);
    for (const o of s.holes) {
      const a = dist(start, toPlan(o.ax, o.ay));
      const b = dist(start, toPlan(o.bx, o.by));
      // Kept clear of the wall's ends: an opening cannot run into a corner.
      const from = Math.max(5, Math.min(a, b));
      const to = Math.min(length - 5, Math.max(a, b));
      if (to - from < 30) continue;
      // Too narrow to walk through, and nothing but a gap to say it is a door.
      if (o.kind === 'door' && !o.leaf && to - from < 45) continue;
      const kind = OPENING_DEFAULTS[o.kind];
      openings.push({
        id: uid(),
        wallId: wall.id,
        type: o.kind,
        // A break in the ink says there is a way through, not what hangs in
        // it: a plain passage, which the user can turn into any door.
        // A drawn swing says which door it is, and which way it opens.
        ...(o.kind !== 'door' ? {}
          : o.leaf === 'double' ? { style: 'double' as const, flipSwing: o.side === 1 }
          : o.leaf === 'wide' ? { style: to - from >= 180 ? 'garage' as const : 'passage' as const }
          : o.leaf ? { flipHinge: o.hinge === 'to', flipSwing: o.side === 1 }
          : { style: 'passage' as const }),
        offset: (from + to) / 2 / length,
        width: to - from,
        height: Math.min(kind.height, Math.max(60, defaults.height - kind.sill - 10)),
        sill: kind.sill,
      });
    }
  }
  return { walls, openings };
}

/** One line of the import preview, in source-image pixels. */
export interface PlanLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
  kind: 'wall' | 'door' | 'window';
}

/** A traced plan as lines to lay over its picture: the walls, then what is in them. */
export function planLines(plan: { walls: Wall[]; openings: Opening[] }, cmPerPx: number): PlanLine[] {
  const line = (w: Wall, from: number, to: number, kind: PlanLine['kind']): PlanLine => ({
    x1: (w.start.x + (w.end.x - w.start.x) * from) / cmPerPx,
    y1: (w.start.y + (w.end.y - w.start.y) * from) / cmPerPx,
    x2: (w.start.x + (w.end.x - w.start.x) * to) / cmPerPx,
    y2: (w.start.y + (w.end.y - w.start.y) * to) / cmPerPx,
    width: w.thickness / cmPerPx,
    kind,
  });
  const byId = new Map(plan.walls.map((w) => [w.id, w]));
  return [
    ...plan.walls.map((w) => line(w, 0, 1, 'wall')),
    ...plan.openings.flatMap((o) => {
      const w = byId.get(o.wallId);
      if (!w) return [];
      const half = o.width / 2 / dist(w.start, w.end);
      return [line(w, o.offset - half, o.offset + half, o.type)];
    }),
  ];
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

interface Joined {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  thickness: number;
  /** Openings as two points on the wall's line, so they survive its ends moving. */
  holes: ({ ax: number; ay: number; bx: number; by: number } & Omit<PixelOpening, 'from' | 'to'>)[];
}

/**
 * Close the corners of traced walls without bending any of them.
 *
 * This used to pull every wall end within 90 cm (45 px at the least) onto the
 * average of all the ends around it, then onto the nearest point of any wall.
 * A traced end is a few pixels from its corner, and next to it sit the ends of
 * whatever else was traced there - one stray stroke is enough. The average is
 * then somewhere in the room, the wall is dragged to it by ONE end, and a
 * straight exterior wall comes out as a diagonal. Several strokes ending in
 * the same two averages became copies of the same wall.
 *
 * Here an end only ever moves ALONG ITS OWN WALL, to where the wall's line
 * crosses the line of a wall it is not parallel to (the rule `wallJoin.ts`
 * applies to measured drawings). A wall gets longer or shorter and keeps its
 * direction, so a straight wall stays straight and an angled one keeps its
 * angle. Two walls of a corner are both sent to the same crossing point.
 *
 * How far an end may move is measured in wall thicknesses, the one length a
 * plan of unknown scale carries: a centreline stops about half a wall short
 * of the centreline it meets. Beyond that, up to `reach`, a wall may still be
 * run on to the wall it is heading for, and the stretch it crosses is recorded
 * as a doorway instead of being quietly walled up.
 *
 * Coordinates are source-image pixels throughout.
 */
export function joinSegments(segs: PixelSegment[], reach: number): Joined[] {
  const walls: Joined[] = [];
  for (const s of segs) {
    const len = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
    if (len < 1e-6) continue;
    walls.push({
      x1: s.x1,
      y1: s.y1,
      x2: s.x2,
      y2: s.y2,
      thickness: s.thickness,
      holes: (s.openings ?? []).map((o) => ({
        ax: s.x1 + (s.x2 - s.x1) * o.from,
        ay: s.y1 + (s.y2 - s.y1) * o.from,
        bx: s.x1 + (s.x2 - s.x1) * o.to,
        by: s.y1 + (s.y2 - s.y1) * o.to,
        kind: o.kind,
        leaf: o.leaf,
        hinge: o.hinge,
        side: o.side,
      })),
    });
  }
  const kept = dropDuplicates(walls);

  type Move = { wall: Joined; end: 1 | 2; x: number; y: number; hole?: Joined['holes'][number] };
  const moves: Move[] = [];
  for (const w of kept) {
    for (const end of [1, 2] as const) {
      const move = endTarget(w, end, kept, reach);
      if (move) moves.push({ wall: w, end, ...move });
    }
  }
  // Applied together, from the traced geometry: an end moves along its own
  // line, so no move changes where any other line crosses.
  for (const m of moves) {
    if (m.end === 1) {
      m.wall.x1 = m.x;
      m.wall.y1 = m.y;
    } else {
      m.wall.x2 = m.x;
      m.wall.y2 = m.y;
    }
    if (m.hole && !m.wall.holes.some((h) => holesMeet(h, m.hole!))) m.wall.holes.push(m.hole);
  }
  return kept.filter((w) => Math.hypot(w.x2 - w.x1, w.y2 - w.y1) > 1e-6);
}

/** Do two openings of one wall lie on each other? */
function holesMeet(a: Joined['holes'][number], b: Joined['holes'][number]): boolean {
  const l = Math.hypot(b.bx - b.ax, b.by - b.ay) || 1;
  const at = (x: number, y: number) => ((x - b.ax) * (b.bx - b.ax) + (y - b.ay) * (b.by - b.ay)) / l;
  const p = at(a.ax, a.ay);
  const q = at(a.bx, a.by);
  return Math.min(l, Math.max(p, q)) - Math.max(0, Math.min(p, q)) > 1;
}

/** Where one end of `w` goes to meet another wall, or null to leave it. */
function endTarget(
  w: Joined,
  end: 1 | 2,
  walls: Joined[],
  reach: number,
): { x: number; y: number; hole?: Joined['holes'][number] } | null {
  const ex = end === 1 ? w.x1 : w.x2;
  const ey = end === 1 ? w.y1 : w.y2;
  const fx = end === 1 ? w.x2 : w.x1;
  const fy = end === 1 ? w.y2 : w.y1;
  const wl = Math.hypot(ex - fx, ey - fy);
  // Unit vector pointing out of the wall at this end.
  const ux = (ex - fx) / wl;
  const uy = (ey - fy) / wl;

  let near: { m: number; cost: number } | null = null; // a junction
  let far: { m: number; other: Joined; sin: number } | null = null; // across an opening
  for (const v of walls) {
    if (v === w) continue;
    const vl = Math.hypot(v.x2 - v.x1, v.y2 - v.y1);
    const vx = (v.x2 - v.x1) / vl;
    const vy = (v.y2 - v.y1) / vl;
    const cross = ux * vy - uy * vx;
    // Walls within ~20 degrees of parallel have no useful crossing point.
    if (Math.abs(cross) < 0.34) continue;
    // How far along this wall's line (from its end, outwards) the other's line is.
    const m = ((v.x1 - ex) * vy - (v.y1 - ey) * vx) / cross;
    const px = ex + ux * m;
    const py = ey + uy * m;
    // A centreline stops half the other wall's thickness short of the other
    // centreline, and the tracer runs an end up to half its own past it. As
    // much again is allowed for what stands in the corner - a flue or a column
    // drawn as dark as the walls cuts both of them short by its own width.
    const slack = w.thickness + v.thickness + 2;
    // The crossing must be on the other wall, or just past its end (an
    // L-corner, where both walls stop short of the shared point).
    const tv = (px - v.x1) * vx + (py - v.y1) * vy;
    if (tv < -slack || tv > vl + slack) continue;
    // Never swallow the wall itself.
    if (m < -(wl - 1)) continue;
    if (Math.abs(m) <= slack) {
      // The nearest crossing - counting how far past the other wall's end it
      // lies, so the wall that is really at this corner is preferred to a
      // stray stroke that merely points at it.
      const cost = Math.abs(m) + Math.max(0, -tv, tv - vl);
      if (!near || cost < near.cost) near = { m, cost };
    } else if (m > 0 && m <= Math.min(reach, wl) && tv >= 0 && tv <= vl && Math.abs(cross) >= 0.94) {
      if (!far || m < far.m) far = { m, other: v, sin: Math.abs(cross) };
    }
  }
  if (near) return { x: ex + ux * near.m, y: ey + uy * near.m };
  if (!far) return null;
  // Run on across the gap, when the wall heads squarely for the other one and
  // the gap is no longer than the wall itself: a wall that ends at a doorway
  // in the corner of a room, not a stub pointing at a wall across the room.
  // What lies between this end and the other wall's near face is the opening.
  const x = ex + ux * far.m;
  const y = ey + uy * far.m;
  const open = far.m - far.other.thickness / 2 / far.sin;
  const hole =
    open >= Math.max(1.5 * w.thickness, 4)
      ? { ax: ex, ay: ey, bx: ex + ux * open, by: ey + uy * open, kind: 'door' as const }
      : undefined;
  return { x, y, hole };
}

/**
 * Drop a wall that lies along a longer one: nearly parallel to it, inside its
 * length, and so close that their bodies touch. Two walls are never drawn
 * that way; it is two traces of one wall, or the edge of something standing
 * against it, and the longer is the better evidence.
 */
function dropDuplicates(walls: Joined[]): Joined[] {
  const byLength = [...walls].sort(
    (a, b) => Math.hypot(b.x2 - b.x1, b.y2 - b.y1) - Math.hypot(a.x2 - a.x1, a.y2 - a.y1),
  );
  const kept: Joined[] = [];
  for (const w of byLength) {
    const wl = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
    const covered = kept.some((k) => {
      const kl = Math.hypot(k.x2 - k.x1, k.y2 - k.y1);
      const cross = ((w.x2 - w.x1) * (k.y2 - k.y1) - (w.y2 - w.y1) * (k.x2 - k.x1)) / (wl * kl);
      if (Math.abs(cross) > 0.1) return false; // more than ~6 degrees apart
      const tol = (w.thickness + k.thickness) / 2 + 1;
      return offSegment(w.x1, w.y1, k) <= tol && offSegment(w.x2, w.y2, k) <= tol;
    });
    if (!covered) kept.push(w);
  }
  return kept;
}

/** Distance from a point to a segment (clamped to its extent). */
function offSegment(px: number, py: number, s: Joined): number {
  const dx = s.x2 - s.x1;
  const dy = s.y2 - s.y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 < 1e-9 ? 0 : ((px - s.x1) * dx + (py - s.y1) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (s.x1 + t * dx), py - (s.y1 + t * dy));
}
