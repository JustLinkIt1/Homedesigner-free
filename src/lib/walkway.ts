// Can you still walk through it? (The Boss, 29 Dec 2026: "build a flow checker,
// maybe it's better in code".) A person 44 cm wide (turned a little, as people do) is walked over a 10 cm grid
// from the doors: once through the empty storey and once with the furniture in.
// A room, a bed, a sofa or a cooker that can only be reached in the empty one is
// cut off by furniture. Pure geometry over one storey.
import { CATALOG_BY_TYPE } from '../data/furnitureCatalog';
import type { FurnitureItem, Point } from '../types';
import { pointInPolygon } from './geometry';
import type { FloorPlan } from './planCheck';

const CELL = 10;
const BODY = 22;
/** Room to stand in front of something and use it, from its edge. */
const STAND = 23;
/** A sofa is sat down on from the side of the coffee table. */
const STAND_SOFA = 12;
/** Past something knee-high you turn sideways. */
const PAST_LOW = 8;
const MAX_CELLS = 250_000;

type Use = 'front' | 'any' | 'bed' | null;
const useOf = (f: FurnitureItem): Use => {
  const e = CATALOG_BY_TYPE[f.type];
  if (!e || e.mountY != null || (f.elevation ?? 0) > 60) return null;
  const shape = e.shape as string;
  if (shape === 'bed') return 'bed';
  if (shape === 'bathtub' || shape === 'shower') return 'any';
  if (shape === 'table') return f.height >= 65 && !/console|patio|picnic/.test(f.type) ? 'any' : null;
  if (['sofa', 'fridge', 'stove', 'sink', 'toilet', 'washer', 'dishwasher', 'vanity'].includes(shape)) return 'front';
  return /wardrobe|dresser|chest_of_drawers|oven/.test(f.type) ? 'front' : null;
};
/** How much room a body needs beside a piece; null when it is not in the way. */
const roomBeside = (f: FurnitureItem): number | null => {
  const e = CATALOG_BY_TYPE[f.type];
  if (!e || e.mountY != null || f.height <= 3 || (f.elevation ?? 0) >= 150) return null;
  const shape = e.shape as string;
  if (/^stairs|^(pendant|ceiling_light|spotlight|led_strip|cove_light|rug|curtains|parasol|pergola)$/.test(shape) || /parasol|pergola/.test(f.type)) return null;
  if (shape === 'stool' || (shape === 'chair' && f.width <= 66)) return null; // a seat is pushed aside
  return shape === 'sofa' || (f.height <= 50 && shape !== 'bed') ? PAST_LOW : BODY;
};

export interface CutOff { rooms: string[]; furniture: string[] }

/** What the furniture cuts off from the rest of the storey. */
export function cutOff(plan: FloorPlan): CutOff {
  const none: CutOff = { rooms: [], furniture: [] };
  const indoor = plan.rooms.filter((r) => !r.outdoor && r.points.length >= 3);
  if (!indoor.length || !plan.furniture.length) return none;
  const xs = indoor.flatMap((r) => r.points.map((p) => p.x)), ys = indoor.flatMap((r) => r.points.map((p) => p.y));
  const x0 = Math.min(...xs), y0 = Math.min(...ys);
  const cols = Math.ceil((Math.max(...xs) - x0) / CELL) + 1, rows = Math.ceil((Math.max(...ys) - y0) / CELL) + 1;
  if (!(cols * rows <= MAX_CELLS)) return none;
  const at = (c: number, r: number): Point => ({ x: x0 + (c + 0.5) * CELL, y: y0 + (r + 0.5) * CELL });
  const cellOf = (p: Point) => { const c = Math.floor((p.x - x0) / CELL), r = Math.floor((p.y - y0) / CELL); return c < 0 || r < 0 || c >= cols || r >= rows ? -1 : r * cols + c; };

  /** Marks every cell whose middle is within `beside` of a turned box. */
  const stamp = (grid: Uint8Array, value: number, mid: Point, angle: number, halfW: number, halfD: number, beside: number, only?: number) => {
    const cos = Math.cos(angle), sin = Math.sin(angle), far = Math.hypot(halfW, halfD) + beside;
    const c0 = Math.max(0, Math.floor((mid.x - far - x0) / CELL)), c1 = Math.min(cols - 1, Math.ceil((mid.x + far - x0) / CELL));
    const r0 = Math.max(0, Math.floor((mid.y - far - y0) / CELL)), r1 = Math.min(rows - 1, Math.ceil((mid.y + far - y0) / CELL));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const p = at(c, r), dx = p.x - mid.x, dy = p.y - mid.y;
      const ox = Math.max(0, Math.abs(dx * cos + dy * sin) - halfW), oy = Math.max(0, Math.abs(-dx * sin + dy * cos) - halfD);
      const i = r * cols + c;
      if (ox * ox + oy * oy <= beside * beside && (only === undefined || grid[i] === only)) grid[i] = value;
    }
  };

  // 1 = floor to walk on.
  const empty = new Uint8Array(cols * rows);
  for (const room of indoor) {
    const rx = room.points.map((p) => p.x), ry = room.points.map((p) => p.y);
    const c0 = Math.max(0, Math.floor((Math.min(...rx) - x0) / CELL)), c1 = Math.min(cols - 1, Math.ceil((Math.max(...rx) - x0) / CELL));
    const r0 = Math.max(0, Math.floor((Math.min(...ry) - y0) / CELL)), r1 = Math.min(rows - 1, Math.ceil((Math.max(...ry) - y0) / CELL));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (!empty[r * cols + c] && pointInPolygon(at(c, r), room.points)) empty[r * cols + c] = 1;
  }
  const wallById = new Map(plan.walls.map((w) => [w.id, w]));
  for (const w of plan.walls) {
    if (w.kind === 'fence') continue;
    const dx = w.end.x - w.start.x, dy = w.end.y - w.start.y;
    stamp(empty, 0, { x: (w.start.x + w.end.x) / 2, y: (w.start.y + w.end.y) / 2 }, Math.atan2(dy, dx), Math.hypot(dx, dy) / 2, w.thickness / 2, BODY);
  }
  const doors: Point[] = [];
  for (const o of plan.openings) {
    const w = o.type === 'door' ? wallById.get(o.wallId) : undefined;
    if (!w) continue;
    const dx = w.end.x - w.start.x, dy = w.end.y - w.start.y;
    const mid = { x: w.start.x + dx * o.offset, y: w.start.y + dy * o.offset };
    stamp(empty, 1, mid, Math.atan2(dy, dx), Math.max(8, o.width / 2 - BODY), w.thickness / 2 + BODY + CELL, 0);
    doors.push(mid);
  }

  /** Everything connected to where most doors are. */
  const walk = (grid: Uint8Array): Uint8Array => {
    const label = new Int32Array(grid.length), sizes = [0];
    const stack: number[] = [];
    for (let s = 0; s < grid.length; s++) {
      if (!grid[s] || label[s]) continue;
      const id = sizes.length; let n = 0;
      label[s] = id; stack.push(s);
      while (stack.length) {
        const i = stack.pop()!; n++;
        const c = i % cols;
        for (const j of [c > 0 ? i - 1 : -1, c < cols - 1 ? i + 1 : -1, i - cols, i + cols]) if (j >= 0 && j < grid.length && grid[j] && !label[j]) { label[j] = id; stack.push(j); }
      }
      sizes.push(n);
    }
    const votes = sizes.map((n) => n / 1e9);
    for (const d of doors) { const i = cellOf(d); if (i >= 0 && label[i]) votes[label[i]]++; }
    const main = votes.indexOf(Math.max(...votes));
    return Uint8Array.from(label, (l) => (l && l === main ? 1 : 0));
  };
  const near = (reach: Uint8Array, p: Point) => {
    const i = cellOf(p);
    if (i < 0) return false;
    return [i, i - 1, i + 1, i - cols, i + cols].some((j) => reach[j] === 1);
  };
  const reachedRooms = (reach: Uint8Array) => {
    const cells = new Map(indoor.map((r) => [r.id, 0]));
    for (let i = 0; i < reach.length; i++) if (reach[i]) {
      const p = at(i % cols, Math.floor(i / cols));
      const room = indoor.find((r) => cells.get(r.id)! < 6 && pointInPolygon(p, r.points));
      if (room) cells.set(room.id, cells.get(room.id)! + 1);
    }
    return new Set([...cells].filter(([, n]) => n >= 4).map(([id]) => id));
  };

  const before = walk(empty);
  const full = empty.slice();
  for (const f of plan.furniture) {
    const beside = roomBeside(f);
    if (beside !== null) stamp(full, 0, f.position, (f.rotation * Math.PI) / 180, f.width / 2, f.depth / 2, beside);
  }
  const after = walk(full);
  const [had, has] = [reachedRooms(before), reachedRooms(after)];
  const places = (f: FurnitureItem, use: Use): Point[] => {
    const a = (f.rotation * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a), w = f.width / 2, d = f.depth / 2;
    const spots: [number, number][] = [];
    const stand = CATALOG_BY_TYPE[f.type]?.shape === 'sofa' ? STAND_SOFA : STAND;
    for (const k of [-0.7, 0, 0.7]) {
      spots.push([w * k, d + stand]); // in front, or the foot of a bed
      if (use !== 'front') spots.push([w + STAND, d * k], [-w - STAND, d * k]);
      if (use === 'any') spots.push([w * k, -d - STAND]);
    }
    return spots.map(([x, y]) => ({ x: f.position.x + x * cos - y * sin, y: f.position.y + x * sin + y * cos }));
  };
  return {
    rooms: indoor.filter((r) => had.has(r.id) && !has.has(r.id)).map((r) => r.id),
    furniture: plan.furniture.filter((f) => {
      const use = useOf(f);
      if (!use) return false;
      const room = indoor.find((r) => pointInPolygon(f.position, r.points));
      if (!room || !had.has(room.id)) return false; // outdoors, or a room without a way in anyway
      const spots = places(f, use);
      return !spots.some((p) => near(after, p));
    }).map((f) => f.id),
  };
}
