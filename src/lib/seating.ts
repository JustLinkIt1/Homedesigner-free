// "Make sure it's easy to place chairs around a dining table" (the Boss, 29 Dec
// 2026): one tap, or one line from the assistant, sets the whole table.
import { CATALOG_BY_TYPE } from '../data/furnitureCatalog';
import type { FurnitureItem, Point } from '../types';
import { isSeat, seatsPeople } from './furnitureSnap';
import { uid } from './geometry';
import { canStand } from './placement';
import type { FloorPlan } from './planCheck';

/** A table people sit around: not a desk, a coffee table or an island. */
export const isDiningTable = (f: FurnitureItem): boolean =>
  !/desk/.test(f.type) && !/island/.test(f.type) && seatsPeople(f, { type: 'dining_chair', position: f.position, rotation: 0, width: 45, depth: 50 });
export const isRound = (f: Pick<FurnitureItem, 'type'>) => f.type.startsWith('round');

/** About 60 cm of table for each person. */
export function seatsFor(table: FurnitureItem): number {
  if (isRound(table)) return Math.max(2, Math.floor((Math.PI * Math.min(table.width, table.depth)) / 60));
  const ends = table.depth >= 70 ? 2 : 0;
  return 2 * Math.max(1, Math.floor(table.width / 60)) + ends;
}

/** Where `count` chairs go, in the order they fill up: the long sides first, then the ends. */
function places(table: FurnitureItem, count: number, depth: number): { position: Point; rotation: number }[] {
  const a = (table.rotation * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  // Pulled out 5 cm, the way chairs stand at a table that is not in use.
  const put = (x: number, y: number, turn: number) => ({
    position: { x: table.position.x + x * cos - y * sin, y: table.position.y + x * sin + y * cos }, rotation: (((table.rotation + turn) % 360) + 360) % 360,
  });
  const out = depth / 2 + 5;
  if (isRound(table)) {
    const r = Math.min(table.width, table.depth) / 2 + out;
    return Array.from({ length: count }, (_, i) => { const deg = (360 / count) * i; const q = (deg * Math.PI) / 180; return put(Math.sin(q) * r, -Math.cos(q) * r, deg); });
  }
  const perSide = Math.max(1, Math.floor(table.width / 60));
  const ends = count > 2 * perSide || (count > 4 && count % 4 === 2 && table.depth >= 70) ? Math.min(2, Math.max(count - 2 * perSide, 2)) : 0;
  const long = count - ends, back = Math.min(perSide, Math.ceil(long / 2)), front = Math.min(perSide, long - back);
  const row = (n: number, side: 1 | -1) => Array.from({ length: n }, (_, i) => put(((i + 0.5) / n - 0.5) * table.width, side * (table.depth / 2 + out), side < 0 ? 0 : 180));
  return [...row(back, -1), ...row(front, 1), ...(ends ? [put(-table.width / 2 - out, 0, 270), put(table.width / 2 + out, 0, 90)] : [])];
}

/** The seats that belong to this table and to no nearer one. */
export function seatsAt(furniture: FurnitureItem[], table: FurnitureItem): FurnitureItem[] {
  const tables = furniture.filter(isDiningTable);
  const off = (t: FurnitureItem, s: FurnitureItem) => {
    const a = (-t.rotation * Math.PI) / 180, dx = s.position.x - t.position.x, dy = s.position.y - t.position.y;
    const x = Math.abs(dx * Math.cos(a) - dy * Math.sin(a)) - t.width / 2, y = Math.abs(dx * Math.sin(a) + dy * Math.cos(a)) - t.depth / 2;
    return Math.hypot(Math.max(0, x), Math.max(0, y));
  };
  return furniture.filter((s) => isSeat(s) && off(table, s) <= 55 && !tables.some((t) => t !== table && off(t, s) < off(table, s)));
}

/** Where a table may be moved to, the nearest first: up to 80 cm, in steps of 10. */
const SHIFTS = Array.from({ length: 17 * 17 }, (_, i) => [(i % 17 - 8) * 10, (Math.floor(i / 17) - 8) * 10])
  .filter(([x, y]) => (x || y) && Math.hypot(x, y) <= 80).sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]));

/**
 * The furniture with exactly `count` chairs set around the table, in place of
 * those that stand there. They keep the kind of chair already there. A place
 * against a wall, in a doorway or inside another piece stays empty. Places no
 * door knocks against come first; `atDoor` counts the chairs where one does.
 * `mayShift` lets the table itself move a little when that seats more of them:
 * for a table the assistant has just put down, never for one a person placed.
 */
export function chairsAround(plan: FloorPlan, tableId: string, count: number, type?: string, mayShift = false): { furniture: FurnitureItem[]; placed: number; atDoor: number } {
  const table = plan.furniture.find((f) => f.id === tableId);
  if (!table) return { furniture: plan.furniture, placed: 0, atDoor: 0 };
  const now = seatsAt(plan.furniture, table);
  const model = type ? undefined : now[0];
  const entry = CATALOG_BY_TYPE[type ?? model?.type ?? 'dining_chair'] ?? CATALOG_BY_TYPE.dining_chair;
  const wanted = Math.max(0, Math.min(Math.round(count), seatsFor(table)));
  const depth = model?.depth ?? entry.depth;
  const make = (spot: { position: Point; rotation: number }): FurnitureItem => ({
    ...(model ?? { type: entry.type, name: entry.name, width: entry.width, depth: entry.depth, height: entry.height, color: entry.color }),
    id: uid(), position: spot.position, rotation: spot.rotation,
  });
  const others = plan.furniture.filter((f) => !now.includes(f) && f !== table);
  // Places that are taken by a wall are made up for elsewhere at the table.
  const fill = (at: FurnitureItem, swings: boolean, added: FurnitureItem[]) => {
    for (const spot of [...places(at, wanted, depth), ...places(at, seatsFor(at), depth)]) {
      if (added.length >= wanted) break;
      const chair = make(spot);
      if (added.some((c) => Math.hypot(c.position.x - spot.position.x, c.position.y - spot.position.y) < chair.width * 0.95)) continue;
      if (canStand({ ...plan, furniture: [...others, at, ...added] }, chair, swings)) added.push(chair);
    }
    return added;
  };
  let stands = table, added = wanted > 0 ? fill(table, true, []) : [];
  if (mayShift && added.length < wanted) {
    for (const [dx, dy] of SHIFTS) {
      const at = { ...table, position: { x: table.position.x + dx, y: table.position.y + dy } };
      if (!canStand({ ...plan, furniture: others }, at, true)) continue;
      const seats = fill(at, true, []);
      if (seats.length > added.length) { stands = at; added = seats; }
      if (added.length === wanted) break;
    }
  }
  const clear = added.length;
  if (clear < wanted) fill(stands, false, added);
  return { furniture: [...plan.furniture.filter((f) => !now.includes(f)).map((f) => (f === table ? stands : f)), ...added], placed: added.length, atDoor: added.length - clear };
}
