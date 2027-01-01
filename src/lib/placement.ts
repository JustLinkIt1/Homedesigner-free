// The last look at what the assistant put down. It gives good ideas and rough
// numbers (the Boss, 29 Dec 2026: "it needs to check its placement"), so every
// piece it placed is measured here: inside the room and out of the walls, doors
// clear, nothing inside anything else, a back that nearly touches a wall set
// against it. What does not hold is slid to the nearest place where it does, or
// put back where it stood, or, when it is new, left out. Pure geometry, no AI.
import { CATALOG_BY_TYPE } from '../data/furnitureCatalog';
import type { FurnitureItem, Point, Room, Wall } from '../types';
import { pointInPolygon } from './geometry';
import { doorSwings, doorZones, footprint, overlaps, standsInZone, type FloorPlan } from './planCheck';
import { cutOff } from './walkway';

/** Hung up, flat on the floor or overhead: never in the way of anything. */
const OVERHEAD = new Set(['ceiling_light', 'parasol', 'pergola']);
export const passThrough = (type: string): boolean => {
  const e = CATALOG_BY_TYPE[type];
  return !e || e.mountY != null || e.height <= 3 || OVERHEAD.has(type);
};

const isSeat = (type: string) => /chair|stool/.test(type) && !/lounge|armchair/.test(type);
const isTop = (type: string) => /table|desk|island/.test(type) && !/coffee|side_table/.test(type);
/** What a small piece belongs to, so it comes along when that has to move. */
const LEADERS: [follower: RegExp, leader: RegExp, reach: number][] = [
  [/chair|stool/, /dining|desk|island|table_round/, 110],
  [/nightstand/, /^bed/, 170],
  [/coffee_table|side_table|rug|floor_lamp|ottoman/, /sofa/, 230],
];

const TOUCH = 2; // cm two pieces may share: drawn sizes are rounded
const TUCK = 28; // cm a seat may slide under its table
const NEAR_WALL = 22; // cm: a back this close was meant to touch the wall
const FAR = 300; // cm a piece may be slid
const MAX_TRIES = 40; // places tried to open up a way through
const ASIDE = 120; // cm a piece may be slid only to let a door swing
const SEAT_FAR = 60; // a seat further than this no longer belongs to its table

type Spot = Pick<FurnitureItem, 'type' | 'position' | 'rotation' | 'width' | 'depth' | 'elevation'>;
const shrunk = (f: Spot, by: number) => footprint({ ...f, width: Math.max(1, f.width - 2 * by), depth: Math.max(1, f.depth - 2 * by) });
const distance = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y);

function clash(a: Spot, b: Spot): boolean {
  // Too far apart to touch, whatever way they are turned: most pairs, and the cheapest question.
  if (distance(a.position, b.position) > (Math.hypot(a.width, a.depth) + Math.hypot(b.width, b.depth)) / 2 + 1) return false;
  if (passThrough(a.type) || passThrough(b.type)) return false;
  const under = (isSeat(a.type) && isTop(b.type)) || (isSeat(b.type) && isTop(a.type));
  if (!under) return overlaps(shrunk(a, TOUCH / 2), shrunk(b, TOUCH / 2));
  // The seat gives way by its tuck; the table keeps its size.
  const [seat, top] = isSeat(a.type) ? [a, b] : [b, a];
  const box = shrunk(seat, Math.min(TUCK, seat.depth / 2 - 2, seat.width / 2 - 2));
  return overlaps(box, footprint(top));
}

/** How far a point is inside a wall's thickness (0 when it is clear of it). */
function inWall(p: Point, w: Wall): number {
  const dx = w.end.x - w.start.x, dy = w.end.y - w.start.y, l2 = dx * dx + dy * dy;
  if (!l2) return 0;
  const t = ((p.x - w.start.x) * dx + (p.y - w.start.y) * dy) / l2;
  if (t < 0 || t > 1) return 0;
  return Math.max(0, w.thickness / 2 - distance(p, { x: w.start.x + t * dx, y: w.start.y + t * dy }));
}

class Floor {
  readonly zones: Point[][];
  readonly solid: Wall[];
  /** `swings`: keep out of the way of the door leaves too, not only of the doorways. */
  constructor(readonly plan: FloorPlan, swings = false) {
    this.zones = swings ? [...doorZones(plan), ...doorSwings(plan)] : doorZones(plan);
    this.solid = plan.walls.filter((w) => w.kind !== 'fence');
  }
  roomAt(p: Point): Room | undefined { return this.plan.rooms.find((r) => pointInPolygon(p, r.points)); }
  inside(f: Spot, room: Room): boolean {
    const corners = shrunk(f, 1);
    return corners.every((c) => pointInPolygon(c, room.points) && !this.solid.some((w) => inWall(c, w) > 0.5));
  }
  good(f: Spot, room: Room, others: Spot[]): boolean {
    return this.inside(f, room) && (passThrough(f.type) || (!this.zones.some((z) => standsInZone(z, f)) && !others.some((o) => clash(f, o))));
  }
  /** Centimetres from the back of a piece to the wall behind it. */
  behind(f: Spot): number {
    const r = (f.rotation * Math.PI) / 180, away = { x: Math.sin(r), y: -Math.cos(r) };
    const back = { x: f.position.x + away.x * f.depth / 2, y: f.position.y + away.y * f.depth / 2 };
    let best = Infinity;
    for (const w of this.solid) {
      const dx = w.end.x - w.start.x, dy = w.end.y - w.start.y, len = Math.hypot(dx, dy);
      if (!len) continue;
      const nx = -dy / len, ny = dx / len, facing = away.x * nx + away.y * ny;
      if (Math.abs(facing) < 0.99) continue; // only a wall the piece stands parallel to
      const t = ((back.x - w.start.x) * dx + (back.y - w.start.y) * dy) / (len * len);
      if (t < 0 || t > 1) continue;
      const gap = ((w.start.x - back.x) * nx + (w.start.y - back.y) * ny) * Math.sign(facing) - w.thickness / 2;
      if (gap > -w.thickness && gap < best) best = gap;
    }
    return best;
  }
  flush(f: FurnitureItem, room: Room, others: Spot[]): FurnitureItem {
    const gap = this.behind(f);
    if (passThrough(f.type) || isSeat(f.type) || Math.abs(gap) < 0.5 || gap > NEAR_WALL) return f;
    const r = (f.rotation * Math.PI) / 180;
    const closer = { ...f, position: { x: f.position.x + Math.sin(r) * gap, y: f.position.y - Math.cos(r) * gap } };
    return this.good(closer, room, others) ? closer : f;
  }
  /** The nearest good place (one along the same wall counts as nearer), or the nearest of them that `also` accepts. */
  slide(f: FurnitureItem, room: Room, others: Spot[], far: number, also?: (at: FurnitureItem) => boolean): FurnitureItem | null {
    const walled = Math.abs(this.behind(f)) <= NEAR_WALL && !isSeat(f.type);
    let best: FurnitureItem | null = null, least = Infinity;
    const good: { at: FurnitureItem; cost: number }[] = [];
    const step = also ? 20 : far > 100 ? 10 : 5;
    for (let dx = -far; dx <= far; dx += step) for (let dy = -far; dy <= far; dy += step) {
      const away = Math.hypot(dx, dy);
      if (away > far || away >= least) continue;
      const at = { ...f, position: { x: f.position.x + dx, y: f.position.y + dy } };
      if (this.roomAt(at.position) !== room) continue;
      const set = walled ? this.flush(at, room, others) : at;
      const cost = away + (walled && Math.abs(this.behind(set)) > 1 ? 120 : 0);
      if (cost >= least || !this.good(set, room, others)) continue;
      if (also) good.push({ at: set, cost }); else { best = set; least = cost; }
    }
    if (!also) return best;
    return good.sort((a, b) => a.cost - b.cost).slice(0, MAX_TRIES).find(({ at }) => also(at))?.at ?? null;
  }
}

/** Could this piece stand here: in a room, out of the walls and doorways, clear of the rest? With `swings`, also where no door knocks against it. */
export function canStand(plan: FloorPlan, f: FurnitureItem, swings = false): boolean {
  const floor = new Floor(plan, swings);
  const room = floor.roomAt(f.position);
  return !!room && floor.good(f, room, plan.furniture.filter((g) => g.id !== f.id));
}

/** What is carried a little further without a thought when something bigger comes in. */
const LIGHT = new Set(['coffee_table', 'side_table', 'floor_lamp', 'plant', 'ottoman']);

/**
 * `f` in a place where it can stand, in the same room and facing the same way: the nearest
 * free one, or else one that only light pieces are in the way of, and those step aside.
 * Returns the furniture with `f` in it, or null when there is no such place.
 */
export function makeRoom(plan: FloorPlan, f: FurnitureItem, far = 300): FurnitureItem[] | null {
  const floor = new Floor(plan), room = floor.roomAt(f.position);
  if (!room) return null;
  const rest = plan.furniture.filter((g) => g.id !== f.id);
  const free = floor.slide(f, room, rest, far);
  if (free) return [...rest, free];
  const light = (g: FurnitureItem) => LIGHT.has(g.type) && !g.elevation && floor.roomAt(g.position) === room;
  const at = floor.slide(f, room, rest.filter((g) => !light(g)), far);
  if (!at) return null;
  let all = [...rest, at];
  for (const g of rest.filter((x) => light(x) && clash(x, at))) {
    const aside = floor.slide(g, room, all.filter((x) => x.id !== g.id), far);
    if (!aside) return null;
    all = all.map((x) => (x.id === g.id ? aside : x));
  }
  return all;
}

/** How long openWays may look for a way through, in ms. It runs on the page itself after an AI
 * answer, and in a full home it could take seconds on a phone; then the plan stays as far as it got. */
export const waysBudget = { ms: 150 };
const clock = () => (typeof performance === 'undefined' ? Date.now() : performance.now());

export interface Tidied { plan: FloorPlan; slid: string[]; returned: FurnitureItem[]; left: FurnitureItem[] }

/** Checks and corrects every piece that is new or was moved since `before`. */
export function tidyPlacement(before: FloorPlan, after: FloorPlan): Tidied {
  const old = new Map(before.furniture.map((f) => [f.id, f]));
  const touched = after.furniture.filter((f) => {
    const was = old.get(f.id);
    return !was || was.position.x !== f.position.x || was.position.y !== f.position.y || was.rotation !== f.rotation;
  });
  const floor = new Floor(after), roomy = new Floor(after, true);
  const wanted = new Map(touched.map((f) => [f.id, f]));
  const done: FurnitureItem[] = after.furniture.filter((f) => !wanted.has(f.id));
  const final = new Map<string, FurnitureItem | null>(done.map((f) => [f.id, f]));
  const out: Tidied = { plan: after, slid: [], returned: [], left: [] };
  const size = (f: FurnitureItem) => f.width * f.depth;
  // Fitted runs and big pieces choose first, what belongs to them follows.
  const rank = (f: FurnitureItem) => (passThrough(f.type) ? 3 : LEADERS.some(([small]) => small.test(f.type) && !isTop(f.type)) ? 2 : 1);
  for (const f of [...touched].sort((a, b) => rank(a) - rank(b) || size(b) - size(a))) {
    const room = floor.roomAt(f.position);
    if (!room || CATALOG_BY_TYPE[f.type]?.shape?.startsWith('stairs')) { done.push(f); final.set(f.id, f); continue; }
    // Its table, bed or sofa was slid: go along by the same way.
    let start = f;
    for (const [small, big, reach] of LEADERS) {
      if (!small.test(f.type)) continue;
      const lead = touched.filter((g) => g !== f && big.test(g.type) && distance(g.position, f.position) <= reach)
        .sort((a, b) => distance(a.position, f.position) - distance(b.position, f.position))[0];
      const now = lead && final.get(lead.id);
      if (now) start = { ...f, position: { x: f.position.x + now.position.x - lead.position.x, y: f.position.y + now.position.y - lead.position.y } };
      break;
    }
    const others = done.filter((g) => distance(g.position, start.position) < FAR + 400);
    // Clear of the door leaves where that is possible nearby; a chair stays at its table.
    let set: FurnitureItem | null = roomy.good(start, room, others) ? roomy.flush(start, room, others)
      : isSeat(f.type) ? null : roomy.slide(start, room, others, ASIDE);
    set ??= floor.good(start, room, others) ? floor.flush(start, room, others)
      : floor.slide(start, room, others, isSeat(f.type) ? SEAT_FAR : FAR);
    if (!set) {
      const was = old.get(f.id);
      if (was) { set = { ...f, position: was.position, rotation: was.rotation }; out.returned.push(set); } else out.left.push(f);
    } else if (distance(set.position, f.position) > 1) out.slid.push(f.id);
    if (set) done.push(set);
    final.set(f.id, set);
  }
  out.plan = { ...after, furniture: after.furniture.flatMap((f) => final.get(f.id) ?? []) };
  openWays(before, out, wanted, old, floor);
  return out;
}

/** Slides (or puts back, or leaves out) what cuts a room or a piece off that
 *  could be reached before. */
function openWays(before: FloorPlan, out: Tidied, wanted: Map<string, FurnitureItem>, old: Map<string, FurnitureItem>, floor: Floor): void {
  const end = clock() + waysBudget.ms;
  const late = () => clock() > end;
  const was = cutOff(before);
  const known = new Set([...was.rooms, ...was.furniture]);
  // A closed-off room is worse than a wardrobe that is hard to open.
  const trouble = (furniture: FurnitureItem[]) => {
    const now = cutOff({ ...out.plan, furniture });
    return now.rooms.filter((id) => !known.has(id)).length * 10 + now.furniture.filter((id) => !known.has(id)).length;
  };
  let level = trouble(out.plan.furniture);
  for (let round = 0; round < 6 && level > 0 && !late(); round++) {
    const { furniture } = out.plan;
    const without = (id: string) => furniture.filter((f) => f.id !== id);
    // Which of the pieces just placed is in the way? The one whose absence helps most; of equals the smallest.
    const culprit = furniture.filter((f) => wanted.has(f.id) && !passThrough(f.type) && !isSeat(f.type))
      .map((f) => ({ f, left: late() ? level : trouble(without(f.id)) })).filter(({ left }) => left < level)
      .sort((a, b) => a.left - b.left || a.f.width * a.f.depth - b.f.width * b.f.depth)[0];
    if (!culprit || late()) return;
    const { f } = culprit;
    const room = floor.roomAt(f.position);
    const rest = without(f.id);
    const swap = (at: FurnitureItem) => furniture.map((g) => (g.id === f.id ? at : g));
    const moved = room && floor.slide(f, room, rest, FAR, (at) => !late() && trouble(swap(at)) < level);
    if (!moved && late()) return; // not looked everywhere: nothing is put back or left out for that
    const back = old.get(f.id);
    if (moved) { out.plan = { ...out.plan, furniture: swap(moved) }; if (!out.slid.includes(f.id)) out.slid.push(f.id); }
    else if (back) {
      const home = { ...f, position: back.position, rotation: back.rotation };
      const homeRoom = floor.roomAt(home.position);
      if (!homeRoom || !floor.good(home, homeRoom, rest)) return;
      out.plan = { ...out.plan, furniture: swap(home) }; out.returned.push(home);
    } else { out.plan = { ...out.plan, furniture: rest }; out.left.push(f); }
    const next = trouble(out.plan.furniture);
    if (next >= level) return;
    level = next;
  }
}

/** What is still wrong with a storey's furniture: for tests and measurements. */
export function placementProblems(plan: FloorPlan): { walls: string[]; doors: string[]; clashes: string[] } {
  const floor = new Floor(plan);
  const indoor = plan.furniture.filter((f) => { const r = floor.roomAt(f.position); return r && !r.outdoor && !CATALOG_BY_TYPE[f.type]?.shape?.startsWith('stairs'); });
  return {
    walls: indoor.filter((f) => !passThrough(f.type) && !floor.inside(f, floor.roomAt(f.position)!)).map((f) => f.type),
    doors: indoor.filter((f) => !passThrough(f.type) && floor.zones.some((z) => standsInZone(z, f))).map((f) => f.type),
    clashes: indoor.flatMap((f, i) => indoor.slice(i + 1).filter((g) => clash(f, g)).map((g) => `${f.type}+${g.type}`)),
  };
}
