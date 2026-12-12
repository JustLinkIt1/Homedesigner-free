import type { Opening, Point, Wall } from '../types';
import type { PixelSegment } from './autoTrace';
import { segmentsToPlan } from './wallBuilder';

/**
 * A LiDAR room scan (Apple RoomPlan, iPhone/iPad Pro) turned into a plan.
 *
 * The native side (ios/App/App/RoomScanPlugin.swift) hands over every surface
 * RoomPlan found as plain numbers: its centre, the direction of its length,
 * and its width and height, in metres, in RoomPlan's world (y up, gravity
 * aligned, heading wherever the phone pointed when the scan started).
 *
 * Seen from above, x stays x and z becomes the plan's y. ARKit's z points
 * back at the viewer, so +z is "down the screen", which is how the 2D editor
 * draws +y: the plan is not mirrored.
 *
 * Walls go through `segmentsToPlan`, the same builder the photo and PDF
 * tracer uses, with a scale of 1 cm per unit. That closes the corners the
 * same way and puts the doors and windows ON their walls. The measured door
 * and window sizes and sill heights then replace the builder's defaults.
 */

/** One surface as the native plugin reports it (metres). */
export interface ScanSurface {
  /** Centre. */
  x: number;
  y: number;
  z: number;
  /** Direction of the surface's width, on the floor plane (need not be unit). */
  ax: number;
  az: number;
  /** Width along (ax, az), and height. */
  w: number;
  h: number;
  /** RoomPlan's identifier, and (iOS 17+) the wall a door or window is in. */
  id?: string;
  parent?: string;
}

export interface RoomScan {
  walls: ScanSurface[];
  doors: ScanSurface[];
  windows: ScanSurface[];
  /** Doorways with no door in them. */
  openings: ScanSurface[];
}

export interface ScanPlan {
  walls: Wall[];
  openings: Opening[];
  /** The wall height that was used (cm), the median of the scanned walls. */
  height: number;
}

type Kind = 'door' | 'window' | 'opening';

interface Hole {
  /** Centre on the plan (cm), and how high it sits. */
  at: Point;
  width: number;
  height: number;
  sill: number;
  kind: Kind;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Finite, sane numbers only: a scan is data from outside the app. */
function usable(s: ScanSurface): boolean {
  return [s.x, s.y, s.z, s.ax, s.az, s.w, s.h].every((v) => typeof v === 'number' && Number.isFinite(v))
    && Math.hypot(s.ax, s.az) > 1e-6 && s.w > 0 && s.w < 100 && s.h > 0 && s.h < 20;
}

/**
 * Turn a scan into walls and openings in plan centimetres, the plan centred on
 * the origin and turned so its longest wall runs along x.
 */
export function scanToPlan(scan: RoomScan, defaults: { thickness: number }): ScanPlan {
  const thickness = defaults.thickness;
  const walls = (scan.walls ?? []).filter(usable);
  if (walls.length === 0) return { walls: [], openings: [], height: 0 };

  // The floor is where the walls stand; a door's sill is measured from it.
  const floorY = Math.min(...walls.map((w) => w.y - w.h / 2));
  const heights = walls.map((w) => w.h * 100).sort((a, b) => a - b);
  const height = Math.round(clamp(heights[Math.floor(heights.length / 2)], 180, 600));

  // Turn the plan so the longest wall is level: the scan's heading is wherever
  // the phone happened to face, and a room drawn askew is hard to work with.
  const longest = walls.reduce((a, b) => (b.w > a.w ? b : a));
  const turn = -Math.atan2(longest.az, longest.ax);
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const rot = (x: number, y: number): Point => ({ x: x * cos - y * sin, y: x * sin + y * cos });

  // Plan coordinates (cm) of each wall, before it is moved out.
  const raw = walls.map((w) => {
    const c = rot(w.x * 100, w.z * 100);
    const d = rot(w.ax, w.az);
    const len = Math.hypot(d.x, d.y);
    return { w, c, ux: d.x / len, uy: d.y / len, half: (w.w * 100) / 2 };
  });

  // RoomPlan measures the inside face of each wall. The plan's walls are
  // centrelines, so each is moved half a thickness away from the middle of
  // the room: the room inside then measures what the scan measured.
  let mx = 0;
  let my = 0;
  let total = 0;
  for (const r of raw) {
    mx += r.c.x * r.half;
    my += r.c.y * r.half;
    total += r.half;
  }
  mx /= total;
  my /= total;
  const placed = raw.map((r) => {
    let nx = -r.uy;
    let ny = r.ux;
    if (nx * (r.c.x - mx) + ny * (r.c.y - my) < 0) {
      nx = -nx;
      ny = -ny;
    }
    const cx = r.c.x + (nx * thickness) / 2;
    const cy = r.c.y + (ny * thickness) / 2;
    return { ...r, a: { x: cx - r.ux * r.half, y: cy - r.uy * r.half }, b: { x: cx + r.ux * r.half, y: cy + r.uy * r.half } };
  });

  // Doors, windows and doorways, each found its wall.
  const holes: Hole[] = [];
  const segs: PixelSegment[] = placed.map((p) => ({ x1: p.a.x, y1: p.a.y, x2: p.b.x, y2: p.b.y, thickness, openings: [] }));
  /** The wall a point at `at` sits in: within 40 cm of its face and along it. */
  const nearestWall = (at: Point, parent?: string): { i: number; t: number } | null => {
    let hit: { i: number; t: number } | null = null;
    let bestD = 40;
    for (let k = 0; k < placed.length; k++) {
      const p = placed[k];
      if (parent && p.w.id !== parent) continue;
      const along = (at.x - p.c.x) * p.ux + (at.y - p.c.y) * p.uy;
      const off = Math.abs((at.x - p.c.x) * -p.uy + (at.y - p.c.y) * p.ux);
      if (Math.abs(along) > p.half + 10 || off > bestD) continue;
      hit = { i: k, t: along };
      bestD = off;
    }
    return hit;
  };
  const add = (list: ScanSurface[] | undefined, kind: Kind) => {
    for (const s of (list ?? []).filter(usable)) {
      const at = rot(s.x * 100, s.z * 100);
      const width = s.w * 100;
      const h = s.h * 100;
      const sill = kind === 'window' ? Math.max(0, (s.y - s.h / 2 - floorY) * 100) : 0;
      // The wall RoomPlan says it is in (iOS 17+), else the nearest one.
      let found = nearestWall(at, s.parent);
      if (!found && s.parent) found = nearestWall(at);
      if (!found) continue;
      const { i, t } = found;
      const len = placed[i].half * 2;
      const from = clamp((t + placed[i].half - width / 2) / len, 0, 1);
      const to = clamp((t + placed[i].half + width / 2) / len, 0, 1);
      if ((to - from) * len < 30) continue;
      segs[i].openings!.push({ from, to, kind: kind === 'window' ? 'window' : 'door' });
      const p = placed[i];
      const mid = (from + to) / 2;
      holes.push({ at: { x: p.a.x + (p.b.x - p.a.x) * mid, y: p.a.y + (p.b.y - p.a.y) * mid }, width, height: h, sill, kind });
    }
  };
  add(scan.doors, 'door');
  add(scan.windows, 'window');
  add(scan.openings, 'opening');

  const plan = segmentsToPlan(segs, 1, { x: 0, y: 0 }, { height, thickness });

  // Centre the plan on the origin, where the editor opens.
  const xs = plan.walls.flatMap((w) => [w.start.x, w.end.x]);
  const ys = plan.walls.flatMap((w) => [w.start.y, w.end.y]);
  const ox = xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : 0;
  const oy = ys.length ? (Math.min(...ys) + Math.max(...ys)) / 2 : 0;
  const round = (p: Point): Point => ({ x: Math.round((p.x - ox) * 10) / 10, y: Math.round((p.y - oy) * 10) / 10 });
  for (const w of plan.walls) {
    w.start = round(w.start);
    w.end = round(w.end);
  }

  // The measured sizes replace the builder's defaults. Each opening is matched
  // to the scanned one nearest to where it sits.
  const byId = new Map(plan.walls.map((w) => [w.id, w]));
  const used = new Set<Hole>();
  for (const o of plan.openings) {
    const w = byId.get(o.wallId);
    if (!w) continue;
    const at = { x: w.start.x + (w.end.x - w.start.x) * o.offset + ox, y: w.start.y + (w.end.y - w.start.y) * o.offset + oy };
    let best: Hole | null = null;
    let bestD = 60;
    for (const h of holes) {
      if (used.has(h)) continue;
      const d = Math.hypot(h.at.x - at.x, h.at.y - at.y);
      if (d < bestD) {
        best = h;
        bestD = d;
      }
    }
    if (!best) continue; // a gap the builder bridged itself: left a passage
    used.add(best);
    o.sill = Math.round(clamp(best.sill, 0, w.height - 30));
    o.height = Math.round(clamp(best.height, 30, w.height - o.sill));
    // A door RoomPlan saw is a door; an empty doorway stays a passage.
    if (best.kind === 'door') delete o.style;
  }

  return { walls: plan.walls, openings: plan.openings, height };
}

/** Rough check that a native reply looks like a scan, before it is used. */
export function isRoomScan(v: unknown): v is RoomScan {
  if (!v || typeof v !== 'object') return false;
  const r = v as Record<string, unknown>;
  return Array.isArray(r.walls);
}
