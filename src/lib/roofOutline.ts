import { orientedBox, boxFillRatio, offsetPolygon, offsetPolygonMerged } from './polygonOffset';
import { detectBuildingOutline } from './roomDetection';
import { decompose, rectilinear, squareOutline } from './roofRects';
import { structuralWalls } from './fence';
import type { Point, Roof, Wall } from '../types';

// The plan half of roofGeometry.ts: outlines and parapet runs, no three, so the
// 2D editor's panels can use it without downloading the 3D engine.
const M = 0.01; // cm -> m, matching DesignScene

/**
 * The two plan outlines a roof needs. `detectBuildingOutline` runs along wall
 * CENTRElines, so both are offsets of it:
 *  - `eave` — pushed out by half a wall plus the overhang; the roof edge.
 *  - `wall` — pushed out by half a wall; the outer wall face, where the gable
 *    and shed end infill has to sit so it lines up with the walls below.
 * Returns null when the walls don't enclose anything.
 *
 * `square` straightens walls that are a centimetre or two out of square, which
 * a pitched roof needs. A flat or shed roof follows the walls exactly as drawn.
 *
 * `merge` is for a flat roof: its eaves reach the full overhang even where the
 * walls jog, closing over jogs narrower than the eaves (offsetPolygonMerged).
 */
export function roofOutlines(walls: Wall[], overhang: number, square = true, merge = false): { eave: Point[]; wall: Point[] } | null {
  const drawn = detectBuildingOutline(walls);
  if (!drawn || drawn.length < 3) return null;
  const outline = (square && squareOutline(drawn)) || drawn;
  const half = (walls.reduce((m, w) => Math.max(m, w.thickness), 0) || 10) / 2;
  return {
    eave: (merge ? offsetPolygonMerged : offsetPolygon)(outline, half + Math.max(0, overhang)),
    wall: offsetPolygon(outline, half),
  };
}

/** Just the roof edge — for callers that only need to test the shape. */
export function roofFootprint(walls: Wall[], overhang: number, square = true): Point[] | null {
  return roofOutlines(walls, overhang, square)?.eave ?? null;
}

/** True when a pitched roof over this footprint would visibly float. */
export function roofNeedsFallback(outline: Point[]): boolean {
  return boxFillRatio(outline) < 0.82;
}

/** The outline in the frame of its own bounding box: u along it, v across. */
function localOutline(outline: Point[]): Point[] {
  const { theta, center } = orientedBox(outline);
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  return outline.map((p) => ({
    x: (p.x - center.x) * cos + (p.y - center.y) * sin,
    y: -(p.x - center.x) * sin + (p.y - center.y) * cos,
  }));
}

/** True when a gable roof can follow this outline block by block. */
export function roofFollowsOutline(outline: Point[]): boolean {
  const local = localOutline(outline);
  return rectilinear(local) && !!decompose(local);
}

/** The roof type actually used, after the rectangularity check. */
export function effectiveRoofType(roof: Roof, outline: Point[]): Roof['type'] {
  if (roof.type === 'flat' || roof.type === 'shed') return roof.type;
  if (!roofNeedsFallback(outline)) return roof.type;
  // A square-cornered outline takes a pitched roof however far it is from a
  // plain rectangle: the roof is built in blocks.
  return roofFollowsOutline(outline) ? roof.type : 'flat';
}

/** Parapet thickness, cm. */
const PARAPET_THICK = 15;

/** A wall that holds the roof up: where one outline edge really sits. */
export interface ParapetCarrier { start: Point; end: Point; thickness: number; id?: string }

/**
 * A wall that already stands where a parapet would go and rises past the
 * parapet's foot, so the parapet has to stop at its face. `top` is metres above
 * the storey origin, like `eaveY`. The roof sits on the height most of its
 * storey's walls are built to, so those never qualify; a taller wall on the
 * same storey, or the storey above, does.
 */
export interface ParapetBlocker extends ParapetCarrier { top: number }

/** What the roof builder knows about the walls round the parapet. */
export interface ParapetContext {
  /** The roof storey's walls, to fit the parapet to each wall's own thickness. */
  carriers?: ParapetCarrier[];
  /** Half the thickest wall, cm: how far `wallOutline` sits out from the centrelines. */
  half?: number;
  /** Taller walls the parapet must not run into. */
  blockers?: ParapetBlocker[];
  /** Outline edges that get no parapet. */
  skipEdges?: ReadonlySet<number>;
  /** Carrier walls (by id) whose edge gets no parapet: the roof panel's per-edge switch. */
  skipWalls?: ReadonlySet<string>;
}

/**
 * The carrier wall each outline edge stands on (its id), or undefined: the
 * parallel carrier within 6 cm of the edge's centreline that overlaps it most.
 * Same test the parapet uses to stand each edge on its own wall.
 */
export function parapetEdgeWalls(wall: Point[], ctx: ParapetContext = {}): (string | undefined)[] {
  const n = wall.length;
  if (n < 3) return [];
  const area = wall.reduce((s, p, i) => {
    const q = wall[(i + 1) % n];
    return s + p.x * q.y - q.x * p.y;
  }, 0);
  const turn = area >= 0 ? 1 : -1;
  const half = ctx.half ?? 0;
  return wall.map((p, i) => {
    const q = wall[(i + 1) % n];
    const len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    const u = { x: (q.x - p.x) / len, y: (q.y - p.y) / len };
    const nIn = { x: -u.y * turn, y: u.x * turn };
    let bestLap = 0;
    let bestId: string | undefined;
    for (const w of ctx.carriers ?? []) {
      if (!w.id) continue;
      const wl = Math.hypot(w.end.x - w.start.x, w.end.y - w.start.y);
      if (wl < 1) continue;
      if (Math.abs(((w.end.x - w.start.x) / wl) * u.x + ((w.end.y - w.start.y) / wl) * u.y) < 0.999) continue;
      const off = (w.start.x - p.x) * nIn.x + (w.start.y - p.y) * nIn.y - half;
      if (Math.abs(off) > 6) continue;
      const a = (w.start.x - p.x) * u.x + (w.start.y - p.y) * u.y;
      const b = (w.end.x - p.x) * u.x + (w.end.y - p.y) * u.y;
      const lap = Math.min(Math.max(a, b), len) - Math.max(Math.min(a, b), 0);
      if (lap > bestLap) { bestLap = lap; bestId = w.id; }
    }
    return bestLap > 0 ? bestId : undefined;
  });
}

/**
 * One run of parapet along one outline edge. The edge index is stable, so a
 * per-edge on/off option only has to filter on `edge`.
 */
export interface ParapetSegment {
  /** Index of the outline edge (wall[edge] -> wall[edge + 1]). */
  edge: number;
  /** Where along the edge it runs, cm from the edge's outer start corner. */
  s0: number;
  s1: number;
  /** Outer (wall side) and inner corners at each end, plan cm. */
  outer0: Point;
  outer1: Point;
  inner0: Point;
  inner1: Point;
  /** True where the run was cut short by a wall (needs an end cap) rather than ending in a corner. */
  cut0: boolean;
  cut1: boolean;
}

const lineHit = (p: Point, d: Point, q: Point, e: Point): Point | null => {
  const den = d.x * e.y - d.y * e.x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((q.x - p.x) * e.y - (q.y - p.y) * e.x) / den;
  return { x: p.x + d.x * t, y: p.y + d.y * t };
};

type SD = { s: number; d: number };

/** The part of a convex polygon (s along, d across) with 0 <= d <= max. */
function clipBand(poly: SD[], max: number): SD[] {
  const clip = (pts: SD[], keep: (p: SD) => boolean, at: number) => {
    const out: SD[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const ka = keep(a);
      const kb = keep(b);
      if (ka) out.push(a);
      if (ka !== kb) {
        const t = (at - a.d) / (b.d - a.d);
        out.push({ s: a.s + (b.s - a.s) * t, d: at });
      }
    }
    return out;
  };
  return clip(clip(poly, (p) => p.d >= 0, 0), (p) => p.d <= max, max);
}

/**
 * The parapet, edge by edge.
 *
 * Each outline edge gets a run of wall `PARAPET_THICK` thick along its outer
 * line. A run is cut wherever one of `ctx.blockers` stands in its footprint
 * (the cut ends square, on the blocker's face), and an edge sitting on a wall
 * thinner than the thickest is pulled in to that wall's face. Unblocked edges
 * keep their mitred corners, so a plain house still gets one closed ring.
 */
export function parapetSegments(wall: Point[], y0: number, ctx: ParapetContext = {}): ParapetSegment[] {
  const n = wall.length;
  if (n < 3) return [];
  const area = wall.reduce((s, p, i) => {
    const q = wall[(i + 1) % n];
    return s + p.x * q.y - q.x * p.y;
  }, 0);
  const turn = area >= 0 ? 1 : -1; // which way is inward
  const dirs = wall.map((p, i) => {
    const q = wall[(i + 1) % n];
    const l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    return { x: (q.x - p.x) / l, y: (q.y - p.y) / l };
  });
  const inward = dirs.map((u) => ({ x: -u.y * turn, y: u.x * turn }));

  // How far each edge sits inside the thickest wall's face: the wall under it
  // may be thinner, and the parapet should stand on that wall, not hang out.
  const half = ctx.half ?? 0;
  const pull = wall.map((p, i) => {
    const carriers = ctx.carriers;
    if (!carriers?.length || !half) return 0;
    const q = wall[(i + 1) % n];
    const u = dirs[i];
    const nIn = inward[i];
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    let best = 0;
    for (const w of carriers) {
      const wl = Math.hypot(w.end.x - w.start.x, w.end.y - w.start.y);
      if (wl < 1) continue;
      const wx = (w.end.x - w.start.x) / wl;
      const wy = (w.end.y - w.start.y) / wl;
      if (Math.abs(wx * u.x + wy * u.y) < 0.999) continue; // not parallel
      // Distance from the edge's centreline (the edge pulled in by `half`) to the wall's.
      const off = (w.start.x - p.x) * nIn.x + (w.start.y - p.y) * nIn.y - half;
      if (Math.abs(off) > 6) continue;
      const a = (w.start.x - p.x) * u.x + (w.start.y - p.y) * u.y;
      const b = (w.end.x - p.x) * u.x + (w.end.y - p.y) * u.y;
      const lap = Math.min(Math.max(a, b), len) - Math.max(Math.min(a, b), 0);
      if (lap < Math.min(len * 0.5, 40)) continue;
      best = Math.max(best, w.thickness);
    }
    return best > 0 ? Math.max(0, half - best / 2) : 0;
  });

  // Each edge's outer line, pulled in where its wall is thin, then the corner
  // where neighbouring lines meet (`inset` further in for the inner face).
  const lineP = wall.map((p, i) => ({ x: p.x + inward[i].x * pull[i], y: p.y + inward[i].y * pull[i] }));
  const corner = (i: number, inset: number): Point => {
    const h = (i - 1 + n) % n;
    const a = { x: lineP[h].x + inward[h].x * inset, y: lineP[h].y + inward[h].y * inset };
    const b = { x: lineP[i].x + inward[i].x * inset, y: lineP[i].y + inward[i].y * inset };
    const along = 1 + inward[h].x * inward[i].x + inward[h].y * inward[i].y;
    // A hairpin corner would send the mitre off to infinity; cap it.
    const hit = along > 0.35 ? lineHit(a, dirs[h], b, dirs[i]) : null;
    if (hit) return hit;
    const k = (Math.max(pull[h], pull[i]) + inset) / Math.max(along, 0.35);
    return { x: wall[i].x + (inward[h].x + inward[i].x) * k, y: wall[i].y + (inward[h].y + inward[i].y) * k };
  };
  const outerAt = wall.map((_, i) => corner(i, 0));
  const innerAt = wall.map((_, i) => corner(i, PARAPET_THICK));

  const blockers = (ctx.blockers ?? []).filter((b) => b.top > y0 + 0.02);
  const out: ParapetSegment[] = [];
  const edgeWall = ctx.skipWalls?.size ? parapetEdgeWalls(wall, ctx) : [];
  const isOff = (k: number): boolean => {
    if (ctx.skipEdges?.has(k)) return true;
    const owner = edgeWall[k];
    return owner !== undefined && !!ctx.skipWalls?.has(owner);
  };
  for (let i = 0; i < n; i++) {
    if (isOff(i)) continue;
    // Next to a switched-off edge there is no run to mitre into: end square, with a cap.
    const openStart = isOff((i - 1 + n) % n);
    const openEnd = isOff((i + 1) % n);
    const j = (i + 1) % n;
    const o0 = outerAt[i];
    const o1 = outerAt[j];
    const u = dirs[i];
    const nIn = inward[i];
    const len = (o1.x - o0.x) * u.x + (o1.y - o0.y) * u.y;
    if (len < 1) continue;
    // Stretches of this edge that a blocker stands in, as [from, to] along it.
    const blocked: [number, number][] = [];
    for (const b of blockers) {
      const wl = Math.hypot(b.end.x - b.start.x, b.end.y - b.start.y);
      if (wl < 1) continue;
      const bn = { x: -(b.end.y - b.start.y) / wl, y: (b.end.x - b.start.x) / wl };
      const h = b.thickness / 2;
      const part = clipBand(
        [
          { x: b.start.x + bn.x * h, y: b.start.y + bn.y * h },
          { x: b.end.x + bn.x * h, y: b.end.y + bn.y * h },
          { x: b.end.x - bn.x * h, y: b.end.y - bn.y * h },
          { x: b.start.x - bn.x * h, y: b.start.y - bn.y * h },
        ].map((c) => ({
          s: (c.x - o0.x) * u.x + (c.y - o0.y) * u.y,
          d: (c.x - o0.x) * nIn.x + (c.y - o0.y) * nIn.y,
        })),
        PARAPET_THICK,
      );
      if (part.length < 3) continue;
      let a2 = 0;
      for (let k = 0; k < part.length; k++) {
        const p = part[k];
        const q = part[(k + 1) % part.length];
        a2 += p.s * q.d - q.s * p.d;
      }
      if (Math.abs(a2) / 2 < 1) continue; // only touching
      blocked.push([Math.min(...part.map((p) => p.s)), Math.max(...part.map((p) => p.s))]);
    }
    blocked.sort((p, q) => p[0] - q[0]);
    const runs: [number, number][] = [];
    let from = 0;
    for (const [b0, b1] of blocked) {
      if (b0 > from) runs.push([from, Math.min(b0, len)]);
      from = Math.max(from, b1);
    }
    if (from < len) runs.push([from, len]);
    for (const [s0, s1] of runs) {
      if (s1 - s0 < 2) continue;
      const cut0 = s0 > 1e-6 || openStart;
      const cut1 = s1 < len - 1e-6 || openEnd;
      const at = (s: number): Point => ({ x: o0.x + u.x * s, y: o0.y + u.y * s });
      const pa = cut0 ? at(s0) : o0;
      const pb = cut1 ? at(s1) : o1;
      const in0 = cut0 ? { x: pa.x + nIn.x * PARAPET_THICK, y: pa.y + nIn.y * PARAPET_THICK } : innerAt[i];
      const in1 = cut1 ? { x: pb.x + nIn.x * PARAPET_THICK, y: pb.y + nIn.y * PARAPET_THICK } : innerAt[j];
      // A stub between a corner and a wall standing just past it, shorter than
      // the corner's mitre: its inner face would run backwards, a twisted
      // sliver poking into that wall. The wall's own corner covers it; drop it.
      if ((in1.x - in0.x) * u.x + (in1.y - in0.y) * u.y < 1) continue;
      out.push({
        edge: i,
        s0,
        s1,
        outer0: pa,
        outer1: pb,
        inner0: in0,
        inner1: in1,
        cut0,
        cut1,
      });
    }
  }
  return out;
}

/**
 * The walls round a storey's parapet, as both the 3D view and the IFC export
 * see them: the storey's own walls carry it (each edge stands on its own
 * wall's face), and any wall on its line that rises past the parapet's foot
 * stops it, whether on this storey or the one above (`riseTo` cm up).
 */
export function roofParapetContext(walls: Wall[], aboveWalls?: Wall[], riseTo?: number, off?: readonly string[]): ParapetContext {
  const structural = structuralWalls(walls);
  const asBlocker = (w: Wall, base: number): ParapetBlocker => ({ start: w.start, end: w.end, thickness: w.thickness, top: base + w.height * M });
  return {
    carriers: structural,
    half: (structural.reduce((m, w) => Math.max(m, w.thickness), 0) || 10) / 2,
    blockers: [
      ...structural.map((w) => asBlocker(w, 0)),
      ...structuralWalls(aboveWalls ?? []).map((w) => asBlocker(w, (riseTo ?? 0) * M)),
    ],
    ...(off?.length ? { skipWalls: new Set(off) } : {}),
  };
}
