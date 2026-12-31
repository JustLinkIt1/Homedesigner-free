// "Check plan": finds the mistakes a builder would spot on a drawing. Pure
// geometry over one storey (no three.js, no DOM), so node tests can run it.
//
// The idea of a single check that returns findings a person can act on comes
// from Pascal Editor's verify_scene (github.com/pascalorg/editor, MIT). This is
// HomeDesigner's own implementation over its own plan model.
import { CATALOG_BY_TYPE, type Shape3D } from '../data/furnitureCatalog';
import type { FurnitureItem, Opening, Point, Room, Wall } from '../types';
import { cutOff } from './walkway';

export type FindingCode =
  | 'door_blocked'
  | 'room_no_door'
  | 'opening_overlap'
  | 'opening_past_wall'
  | 'door_narrow'
  | 'wall_gap'
  | 'room_cut_off'
  | 'no_way_to';

export interface Finding {
  code: FindingCode;
  /** What to select so the user can see and fix it. */
  target: { kind: 'furniture' | 'opening' | 'room' | 'wall'; id: string };
}

/** English message per finding, used as an i18n key after the item's name. */
export const FINDING_TEXT: Record<FindingCode, string> = {
  door_blocked: 'blocks a door',
  room_no_door: 'has no door',
  opening_overlap: 'overlaps another opening',
  opening_past_wall: 'runs past the end of its wall',
  door_narrow: 'is narrower than 60 cm',
  wall_gap: 'stops just short of another wall',
  room_cut_off: 'cannot be walked into: furniture is in the way',
  no_way_to: 'has no free space to get to it',
};

/** Clear floor a doorway needs on each side, measured from the middle of the wall, cm. */
export const DOOR_CLEARANCE = 55;
const NARROW_DOOR = 60;

// Things that are not in the way of a door: overhead, flat on the floor, or on the wall.
const NOT_AN_OBSTACLE = new Set<Shape3D>([
  'pendant', 'ceiling_light', 'spotlight', 'led_strip', 'cove_light', 'elec_light',
  'rug', 'curtains', 'wall_art', 'mirror', 'sconce',
] as Shape3D[]);
/** Built to be walked under. */
const WALK_UNDER = new Set(['pergola', 'parasol']);
/** A hob or a sink set into one of these is reached from its edge. */
const HOLDS_UNITS = /^(counter|island|shaker_island)$/;

const segDist = (p: Point, a: Point, b: Point): number => {
  const vx = b.x - a.x, vy = b.y - a.y;
  const l2 = vx * vx + vy * vy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / l2));
  return Math.hypot(p.x - (a.x + t * vx), p.y - (a.y + t * vy));
};

export const footprint = (f: Pick<FurnitureItem, 'position' | 'rotation' | 'width' | 'depth'>): Point[] => {
  const r = (f.rotation * Math.PI) / 180;
  const c = Math.cos(r), s = Math.sin(r);
  const hw = f.width / 2, hd = f.depth / 2;
  return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([x, y]) => ({
    x: f.position.x + x * c - y * s,
    y: f.position.y + x * s + y * c,
  }));
};

/** Separating-axis test for two convex polygons; touching edges do not count. */
export function overlaps(a: Point[], b: Point[]): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length];
      const nx = -(q.y - p.y), ny = q.x - p.x;
      let aMin = Infinity, aMax = -Infinity, bMin = Infinity, bMax = -Infinity;
      for (const v of a) { const d = v.x * nx + v.y * ny; aMin = Math.min(aMin, d); aMax = Math.max(aMax, d); }
      for (const v of b) { const d = v.x * nx + v.y * ny; bMin = Math.min(bMin, d); bMax = Math.max(bMax, d); }
      const len = Math.hypot(nx, ny) || 1;
      if (aMax - bMin <= len * 1 || bMax - aMin <= len * 1) return false; // 1 cm of grace
    }
  }
  return true;
}

export interface FloorPlan {
  walls: Wall[];
  rooms: Room[];
  openings: Opening[];
  furniture: FurnitureItem[];
}

/** The clear floor every door needs, both sides of its wall, as four corners each. */
export function doorZones(plan: Pick<FloorPlan, 'walls' | 'openings'>): Point[][] {
  const wallById = new Map(plan.walls.map((w) => [w.id, w]));
  const zones: Point[][] = [];
  for (const o of plan.openings) {
    const w = o.type === 'door' ? wallById.get(o.wallId) : undefined;
    if (!w) continue;
    const dx = w.end.x - w.start.x, dy = w.end.y - w.start.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
    const cx = w.start.x + dx * o.offset, cy = w.start.y + dy * o.offset;
    const hw = o.width / 2, reach = DOOR_CLEARANCE;
    zones.push([[-hw, -reach], [hw, -reach], [hw, reach], [-hw, reach]].map(([a, c]) => ({
      x: cx + ux * a + nx * c,
      y: cy + uy * a + ny * c,
    })));
  }
  return zones;
}

/** Doors without a leaf that swings into the room. */
const NO_LEAF = /passage|arch|sliding|pocket|garage|bifold|shutter/;

/** The floor each hinged door sweeps over, on the side it opens to. A piece there
 *  is not in the way of walking through, but the door knocks against it. */
export function doorSwings(plan: Pick<FloorPlan, 'walls' | 'openings'>): Point[][] {
  return plan.openings.flatMap((o) => {
    const w = o.type === 'door' && !NO_LEAF.test(o.style ?? '') ? plan.walls.find((v) => v.id === o.wallId) : undefined;
    if (!w) return [];
    const dx = w.end.x - w.start.x, dy = w.end.y - w.start.y, len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len, side = o.flipSwing ? 1 : -1; // as the plan symbol and the 3D leaf
    const cx = w.start.x + dx * o.offset, cy = w.start.y + dy * o.offset;
    const hw = o.width / 2, reach = w.thickness / 2 + (o.style === 'double' ? hw : o.width);
    return [[[-hw, 0], [hw, 0], [hw, reach], [-hw, reach]].map(([a, c]) => ({ x: cx + ux * a - uy * c * side, y: cy + uy * a + ux * c * side }))];
  });
}

/** Is this piece in the way of that door? */
export function standsInZone(zone: Point[], f: Pick<FurnitureItem, 'type' | 'position' | 'rotation' | 'width' | 'depth' | 'elevation'>): boolean {
  const entry = CATALOG_BY_TYPE[f.type];
  const shape = (entry?.shape ?? 'box') as Shape3D;
  // Stairs meet doors by design, and anything hung on a wall is out of the way.
  if (NOT_AN_OBSTACLE.has(shape) || WALK_UNDER.has(f.type) || entry?.mountY != null || String(shape).startsWith('stairs')) return false;
  // A shape lifted above door height (a roof slab, a canopy) is overhead.
  if (entry?.category === 'Shapes' && (f.elevation ?? 0) >= 200) return false;
  return overlaps(zone, footprint(f));
}

/** Every finding on one storey, in the order a person would fix them. */
export function checkPlan(plan: FloorPlan): Finding[] {
  const out: Finding[] = [];
  const solid = plan.walls.filter((w) => w.kind !== 'fence');
  const wallById = new Map(plan.walls.map((w) => [w.id, w]));

  // --- Openings that do not fit their wall, or sit on top of each other.
  const spans = new Map<string, { o: Opening; from: number; to: number }[]>();
  for (const o of plan.openings) {
    const w = wallById.get(o.wallId);
    if (!w) continue;
    const len = Math.hypot(w.end.x - w.start.x, w.end.y - w.start.y);
    const mid = o.offset * len;
    const from = mid - o.width / 2, to = mid + o.width / 2;
    if (from < -1 || to > len + 1) out.push({ code: 'opening_past_wall', target: { kind: 'opening', id: o.id } });
    const list = spans.get(w.id) ?? [];
    if (list.some((s) => Math.min(to, s.to) - Math.max(from, s.from) > 2)) {
      out.push({ code: 'opening_overlap', target: { kind: 'opening', id: o.id } });
    }
    list.push({ o, from, to });
    spans.set(w.id, list);
    if (o.type === 'door' && o.width < NARROW_DOOR) out.push({ code: 'door_narrow', target: { kind: 'opening', id: o.id } });
  }

  // --- Furniture standing in the space a door needs.
  const blocking = new Set<string>();
  for (const zone of doorZones(plan)) {
    for (const f of plan.furniture) {
      if (blocking.has(f.id) || !standsInZone(zone, f)) continue;
      blocking.add(f.id);
      out.push({ code: 'door_blocked', target: { kind: 'furniture', id: f.id } });
    }
  }

  // --- What the furniture closes off (lib/walkway.ts).
  const closed = cutOff(plan);
  for (const id of closed.rooms) out.push({ code: 'room_cut_off', target: { kind: 'room', id } });
  const setIn = (id: string) => {
    const f = plan.furniture.find((x) => x.id === id);
    return !!f && plan.furniture.some((h) => h.id !== id && HOLDS_UNITS.test(h.type) && !closed.furniture.includes(h.id) && overlaps(footprint(h), footprint({ ...f, width: 10, depth: 10 })));
  };
  for (const id of closed.furniture) if (!blocking.has(id) && !setIn(id)) out.push({ code: 'no_way_to', target: { kind: 'furniture', id } });

  // --- Rooms nobody can get into: every side walled, and no door on any of them.
  const doorPoints = plan.openings
    .filter((o) => o.type === 'door')
    .map((o) => {
      const w = wallById.get(o.wallId);
      return w ? { x: w.start.x + (w.end.x - w.start.x) * o.offset, y: w.start.y + (w.end.y - w.start.y) * o.offset, t: w.thickness } : null;
    })
    .filter((p): p is { x: number; y: number; t: number } => !!p);
  for (const r of plan.rooms) {
    if (r.outdoor || r.points.length < 3) continue;
    let reachable = false;
    for (let i = 0; i < r.points.length && !reachable; i++) {
      const a = r.points[i], b = r.points[(i + 1) % r.points.length];
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      // An edge with no wall on it is an open side (open-plan), so the room is reachable.
      if (!solid.some((w) => segDist(mid, w.start, w.end) < w.thickness / 2 + 6)) reachable = true;
      else if (doorPoints.some((p) => segDist(p, a, b) < p.t / 2 + 8)) reachable = true;
    }
    if (!reachable) out.push({ code: 'room_no_door', target: { kind: 'room', id: r.id } });
  }

  // --- Wall ends that stop a few centimetres short of the wall they were meant to meet.
  for (const w of solid) {
    for (const end of [w.start, w.end]) {
      let nearest = Infinity;
      let face = 0;
      for (const other of solid) {
        if (other.id === w.id) continue;
        const d = segDist(end, other.start, other.end);
        if (d < nearest) { nearest = d; face = other.thickness / 2; }
      }
      // Meeting on the centre line (0) or on the face (half the thickness) is a
      // joint; a little beyond that is a miss.
      if (nearest > face + 2 && nearest < 25) {
        out.push({ code: 'wall_gap', target: { kind: 'wall', id: w.id } });
        break;
      }
    }
  }
  return out;
}
