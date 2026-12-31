import { CATALOG_BY_TYPE } from '../data/furnitureCatalog';
import type { FurnitureItem, Opening, Point, Wall } from '../types';
import { isWallPlaceable } from './furniturePlacement';
import { KITCHEN_UNIT_BY_TYPE } from './kitchenUnits';

/**
 * Where a piece settles while it is being dragged, shared by the 2D plan and
 * the 3D view so both feel the same:
 *
 *  - a dining chair or a stool goes to the nearest place at a table and turns
 *    to face it;
 *  - a piece with a back (sofa, bed, wardrobe, desk...) sits flush on the face
 *    of the wall and turns its back to it when it is pushed against it, and
 *    slides into the corner when a second wall is near;
 *  - otherwise edges and centres line up with the furniture around it.
 *
 * Everything is worked out from where the finger or mouse has the piece
 * (`raw`), never from the last snapped place, so nothing sticks or flickers.
 * Plan space in cm, y down; at rotation 0 the back of every catalogue piece is
 * its -y side.
 */
type Piece = Pick<FurnitureItem, 'type' | 'position' | 'rotation' | 'width' | 'depth'>
  & Partial<Pick<FurnitureItem, 'id' | 'height' | 'elevation' | 'mirrored'>>;

export interface SnapGuide { from: Point; to: Point }
export interface SnapResult {
  position: Point;
  rotation: number;
  /** Changes when the piece settles somewhere new: the cue for a haptic tick. */
  key: string;
  guides: SnapGuide[];
}

const EPS = 1e-6;
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
const plus = (a: Point, b: Point, k = 1): Point => ({ x: a.x + b.x * k, y: a.y + b.y * k });
const minus = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const norm = (deg: number) => { const r = ((deg % 360) + 360) % 360; return r > 359.999 ? 0 : r; };
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/** Local +x and +y of a turned piece, in plan space. */
const axesOf = (deg: number): [Point, Point] => {
  const a = (deg * Math.PI) / 180;
  return [{ x: Math.cos(a), y: Math.sin(a) }, { x: -Math.sin(a), y: Math.cos(a) }];
};
/** How far a turned piece reaches from its centre along `dir`. */
const reach = (f: Pick<Piece, 'width' | 'depth'>, deg: number, dir: Point) => {
  const [u, v] = axesOf(deg);
  return (Math.abs(dot(u, dir)) * f.width + Math.abs(dot(v, dir)) * f.depth) / 2;
};
/** The turn that puts a piece's back towards `dir`. */
const backTo = (dir: Point) => norm((Math.atan2(dir.x, -dir.y) * 180) / Math.PI);
const sameTurn = (a: number, b: number) => { const d = norm(a - b); return d < 1 || d > 359; };
const squareTo = (a: number, b: number) => { const d = norm(a - b) % 90; return d < 1 || d > 89; };

const shapeOf = (f: Pick<Piece, 'type'>) => CATALOG_BY_TYPE[f.type]?.shape ?? 'box';
const CEILING = new Set(['pendant', 'ceiling_light', 'hung', 'spotlight', 'cove_light']);
/** Canopies, drawn shapes and ceiling pieces pass freely over walls. */
const IGNORES_WALLS = new Set([...CEILING, 'led_strip', 'tree', 'parasol', 'slab', 'disc']);
/** ...but a projection screen hangs from the ceiling with its back to a wall. */
const ignoresWalls = (f: Pick<Piece, 'type'>) => IGNORES_WALLS.has(shapeOf(f)) && !CATALOG_BY_TYPE[f.type]?.back;
const BACK_SHAPES = new Set([
  'sofa', 'bed', 'crib', 'tv', 'fridge', 'toilet', 'bathtub', 'bookshelf', 'shelf', 'showcase', 'shoe_rack', 'mirror',
  'curtains', 'stove', 'sink', 'cabinets', 'counter', 'dishwasher', 'oven', 'microwave', 'hood', 'washer', 'vanity',
  'kitchen_corner', 'kitchen_upper_corner', 'shower', 'exhaust_fan', 'ac_split', 'ac_outdoor', 'radiator', 'sconce', 'wall_art', 'ext_wall_light',
  'elec_socket', 'elec_socket_double', 'elec_switch', 'elec_data', 'elec_light', 'elec_panel',
]);
const BACK_TYPES = new Set([
  'desk', 'metal_desk', 'console', 'walnut_console', 'sideboard', 'chest_of_drawers', 'dresser', 'dressing_table',
  'nightstand', 'wardrobe', 'wine_cabinet', 'display_cabinet', 'fireplace_modern', 'piano_upright', 'wood_stove',
  'filing_cabinet', 'outdoor_bin', 'three_drawer_chest', 'wide_drawer_chest', 'six_drawer_dresser', 'low_media_console',
  'classic_fireplace',
]);
const ISLANDS = new Set(['island', 'shaker_island']);
export const hasBack = (f: Pick<Piece, 'type'>) => !ISLANDS.has(f.type) && (!!CATALOG_BY_TYPE[f.type]?.back || BACK_TYPES.has(f.type) || BACK_SHAPES.has(shapeOf(f)));

const CORNERS = new Set(['kitchen_corner_cabinet', 'kitchen_upper_corner']);
/** The kitchen family a unit belongs to; an island stands free. */
const unitOf = (f: Pick<Piece, 'type'>) => (ISLANDS.has(f.type) ? undefined : KITCHEN_UNIT_BY_TYPE[f.type]?.family);
/** Often stands in the open as well: only a wall close by pulls it. */
const MAY_STAND_FREE = new Set(['sofa', 'bed', 'crib', 'bathtub', 'chair', 'table', 'ottoman']);
/** Cupboards, chests, appliances, kitchen units: they belong at a wall. */
export const wantsWall = (f: Pick<Piece, 'type'>) =>
  hasBack(f) && !MAY_STAND_FREE.has(shapeOf(f)) && CATALOG_BY_TYPE[f.type]?.category !== 'Outdoor';

/** Dining, desk and garden chairs and stools. Armchairs are not pulled to tables. */
export const isSeat = (f: Pick<Piece, 'type' | 'width'>) =>
  (shapeOf(f) === 'stool' || (shapeOf(f) === 'chair' && f.type !== 'rocking_chair'))
  && f.width <= (CATALOG_BY_TYPE[f.type]?.category === 'Office' ? 72 : 66);
/** One person works at it: a desk, a drafting or a sewing table. */
export const isDesk = (f: Pick<Piece, 'type'>) => {
  const e = CATALOG_BY_TYPE[f.type];
  return /desk/.test(f.type) || (e?.shape === 'table' && (e.category === 'Office' || e.searchTerms?.[0] === 'desk'));
};
/** Tables with a round (or eight-sided) top whose name does not say so. */
const ROUND_TOPS = new Set(['petal_bistro', 'azure_mosaic', 'fan_croupier']);
export const isRoundTable = (f: Pick<Piece, 'type'>) => f.type.startsWith('round') || ROUND_TOPS.has(f.type);
/** Drawn with their own chairs or benches around them. */
const OWN_SEATS = new Set(['patio_table', 'picnic_table', 'dining6seatchairs', 'diningtable']);
/** A table (or, for stools, an island) people sit at. Sets that already carry
 *  their own seats, and low coffee tables, are not. */
export const seatsPeople = (table: Piece, seat: Piece) => {
  if (ISLANDS.has(table.type)) return shapeOf(seat) === 'stool';
  const h = table.height ?? CATALOG_BY_TYPE[table.type]?.height ?? 0;
  return shapeOf(table) === 'table' && h >= 65 && h <= 115 && Math.min(table.width, table.depth) >= 50
    && !OWN_SEATS.has(table.type);
};

/** The place at a table for a chair held at `raw`, or null when none is near. */
function atTable(seat: Piece, raw: Point, others: Piece[], tol: number): SnapResult | null {
  const pull = Math.max(50, tol);
  let best: (SnapResult & { off: number }) | null = null;
  for (const table of others) {
    if (!seatsPeople(table, seat)) continue;
    const tuck = Math.min(10, seat.depth * 0.2);
    const out = seat.depth / 2 - tuck;
    const taken = (p: Point) => others.some((o) => isSeat(o) && Math.hypot(o.position.x - p.x, o.position.y - p.y) < seat.width * 0.7);
    const rel = minus(raw, table.position);
    if (isRoundTable(table)) {
      const r = Math.hypot(rel.x, rel.y);
      const R = Math.min(table.width, table.depth) / 2;
      if (r < 1 || r > R + seat.depth / 2 + pull) continue;
      // Eighths of the circle (quarters of a small one) hold it gently; anywhere
      // between them is fine too, but never on top of a chair that is there.
      let a = (Math.atan2(rel.y, rel.x) * 180) / Math.PI - table.rotation;
      const part = R <= 50 ? 90 : 45;
      const spot = (deg: number) => {
        const q = ((deg + table.rotation) * Math.PI) / 180;
        return plus(table.position, { x: Math.cos(q), y: Math.sin(q) }, R + out);
      };
      const free = Array.from({ length: 360 / part }, (_, i) => Math.round(a / part) * part + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * part)
        .filter((deg) => !taken(spot(deg))).sort((p, q) => Math.abs(p - a) - Math.abs(q - a))[0];
      if (free !== undefined && (Math.abs(a - free) < 10 || taken(spot(a)))) a = free;
      else if (taken(spot(a))) continue;
      const position = spot(a);
      const off = Math.abs(r - R - out);
      if (best && best.off <= off) continue;
      best = { position, rotation: backTo(minus(position, table.position)), key: `table:${table.id}:${Math.round(a / 45)}`, guides: [], off };
      continue;
    }
    const [u, v] = axesOf(table.rotation);
    const x = dot(rel, u), y = dot(rel, v);
    const sides: [Point, Point, number, number, number, number][] = [
      // outward, along, half depth to the edge, side length, distance out, place along
      [{ x: -v.x, y: -v.y }, u, table.depth / 2, table.width, -y, x],
      [v, u, table.depth / 2, table.width, y, x],
      [u, v, table.width / 2, table.depth, x, y],
      [{ x: -u.x, y: -u.y }, v, table.width / 2, table.depth, -x, y],
    ];
    sides.forEach(([n, along, half, length, away, at], side) => {
      const off = Math.abs(away - half - out);
      if (away < 0 || away > half + seat.depth / 2 + pull || Math.abs(at) > length / 2 + 10 || (best && best.off <= off)) return;
      const place = (s: number) => plus(plus(table.position, n, half + out), along, s);
      // About 60 cm of table for each person; a desk has one place, its middle.
      const count = isDesk(table) ? 1 : Math.max(1, Math.floor(length / 60));
      let s = clamp(Math.round(at), -Math.max(0, (length - seat.width) / 2), Math.max(0, (length - seat.width) / 2));
      // The places pull firmly; only right between two of them a chair stays where it is held.
      const full = taken(place(s));
      let slot = -1, near = full ? Infinity : clamp((length / count) * 0.4, 16, 32);
      for (let i = 0; i < count; i++) {
        const c = ((i + 0.5) / count - 0.5) * length;
        if (Math.abs(at - c) < near && !taken(place(c))) { near = Math.abs(at - c); s = c; slot = i; }
      }
      if (slot < 0 && full) return; // this side is full
      best = { position: place(s), rotation: backTo(n), key: `table:${table.id}:${side}:${slot}`, guides: [], off };
    });
  }
  return best && { position: best.position, rotation: best.rotation, key: best.key, guides: [] };
}

/** Where a chair that is put down on or near a table goes: the nearest place at
 *  it that is still free, facing the table. Null when no table is near or it is full. */
export function seatPlace(seat: Piece, raw: Point, furniture: Piece[]): Pick<SnapResult, 'position' | 'rotation'> | null {
  if (!isSeat(seat)) return null;
  const others = furniture.filter((f) => !seat.id || f.id !== seat.id);
  const tuck = Math.min(10, seat.depth * 0.2), out = seat.depth / 2 - tuck;
  let best: { position: Point; rotation: number; off: number } | null = null;
  for (const table of others) {
    if (!seatsPeople(table, seat)) continue;
    const [u, v] = axesOf(table.rotation), rel = minus(raw, table.position);
    if (Math.abs(dot(rel, u)) > table.width / 2 + 100 || Math.abs(dot(rel, v)) > table.depth / 2 + 100) continue;
    const offer = (n: Point, half: number, along: Point, s: number) => {
      const position = plus(plus(table.position, n, half + out), along, s);
      const off = Math.hypot(position.x - raw.x, position.y - raw.y);
      if (best && best.off <= off) return;
      if (others.some((o) => isSeat(o) && Math.hypot(o.position.x - position.x, o.position.y - position.y) < seat.width * 0.9)) return;
      best = { position, rotation: backTo(n), off };
    };
    if (isRoundTable(table)) {
      const R = Math.min(table.width, table.depth) / 2, part = R <= 50 ? 90 : 45;
      for (let deg = 0; deg < 360; deg += part) offer(axesOf(deg + table.rotation)[0], R, u, 0);
      continue;
    }
    const sides: [Point, Point, number, number][] = [
      [{ x: -v.x, y: -v.y }, u, table.depth / 2, table.width], [v, u, table.depth / 2, table.width],
      [u, v, table.width / 2, table.depth], [{ x: -u.x, y: -u.y }, v, table.width / 2, table.depth],
    ];
    sides.forEach(([n, along, half, length], side) => {
      if (isDesk(table) && side !== 1) return; // you sit in front of a desk
      const count = isDesk(table) ? 1 : Math.max(1, Math.floor(length / 60));
      for (let i = 0; i < count; i++) offer(n, half, along, ((i + 0.5) / count - 0.5) * length);
    });
  }
  return best && { position: (best as { position: Point }).position, rotation: (best as { rotation: number }).rotation };
}

/** A piece whose size changed where it stood, moved out of the walls: its back flush on the wall behind it. */
export function clearOfWalls(piece: Piece, walls: Wall[]): Point {
  const wall = hasBack(piece) ? atWall(piece, piece.position, walls, 6) : null;
  return wall && sameTurn(wall.rotation, piece.rotation) ? wall.position : piece.position;
}

/** The turn that puts a corner unit's back to `back` and its short side to `side`. */
function cornerTurn(piece: Piece, back: Point, side: Point): number {
  for (const [b, s] of [[back, side], [side, back]]) {
    const [u] = axesOf(backTo(b));
    if (dot(u, s) * (piece.mirrored ? 1 : -1) > 0.7) return backTo(b);
  }
  return backTo(back);
}

/** From the floor to the top, in cm: what a piece takes up of the height. */
const tall = (f: Piece): [number, number] => {
  const e = CATALOG_BY_TYPE[f.type];
  const base = f.elevation || (isWallPlaceable(e) ? e?.mountY ?? 110 : CEILING.has(shapeOf(f)) ? Math.max(0, 260 - (f.height ?? 0)) : 0);
  return [base, base + (f.height ?? e?.height ?? 0)];
};
const meets = (a: [number, number], b: [number, number]) => a[0] < b[1] - 1 && b[0] < a[1] - 1;

/**
 * Where a new piece with a back goes when it is put down near a wall: its back
 * flush on the wall, in the nearest stretch that is free of other furniture,
 * walls, doors and (for tall pieces) windows. It closes small gaps, so kitchen
 * units stand side by side and a nightstand touches the bed; wall units line up
 * with the units below them, and a corner unit goes into the corner. Null when
 * no wall is near enough to be meant.
 */
export function wallPlace(
  piece: Piece, raw: Point, scene: { walls: Wall[]; furniture: Piece[]; openings?: Opening[] }, tapped?: Wall,
): Pick<SnapResult, 'position' | 'rotation'> | null {
  if (!hasBack(piece) || ignoresWalls(piece)) return null;
  const family = unitOf(piece), height = tall(piece);
  const near = piece.depth / 2 + (wantsWall(piece) ? 90 : 35);
  const faces = (tapped ? [tapped] : scene.walls)
    .map((w) => faceFrom(w, raw)).filter((f): f is Face => !!f && f.d <= near && f.s > -20 && f.s < f.len + 20 && f.wall.height > height[0])
    .sort((a, b) => a.d - b.d);
  if (!faces.length) return null;
  const others = scene.furniture.filter((o) => o.id !== piece.id && !LAYERLESS(o));

  if (CORNERS.has(piece.type)) {
    let best: { position: Point; rotation: number; off: number } | null = null;
    for (const a of faces) for (const wall of scene.walls) {
      const b = faceFrom(wall, raw);
      if (!b || wall === a.wall || Math.abs(dot(a.n, b.n)) > 0.05) continue;
      const rotation = cornerTurn(piece, a.n, b.n);
      const into = a.d - reach(piece, rotation, a.n), aside = b.d - reach(piece, rotation, b.n);
      const position = plus(plus(raw, a.n, into), b.n, aside);
      const off = Math.hypot(into, aside);
      if (off > 150 || (best && best.off <= off) || !infront(faceFrom(a.wall, position) ?? a, 5) || !infront(faceFrom(wall, position) ?? b, 5)) continue;
      const full = others.some((o) => meets(height, tall(o)) && [a.n, a.t].every((axis) =>
        Math.abs(dot(minus(o.position, position), axis)) < reach(o, o.rotation, axis) + reach(piece, rotation, axis) - 2));
      if (!full) best = { position, rotation, off };
    }
    if (best) return best;
  }

  let fallback: Pick<SnapResult, 'position' | 'rotation'> | null = null;
  for (const face of faces) {
    const { n, t, wall } = face;
    const rotation = backTo(n), half = piece.width / 2;
    const foot = plus(wall.start, n, -wall.thickness / 2); // where the face starts
    const stand = (s: number) => ({ position: plus(plus(foot, t, s), n, -piece.depth / 2), rotation });
    const at = clamp(face.s, 0, face.len);
    fallback ??= stand(at);
    // What is in the way in the strip along the wall, as stretches of it.
    const taken: [number, number][] = [];
    const strip = (points: Point[], pad = 0) => {
      const rel = points.map((p) => minus(p, foot));
      const out = rel.map((p) => -dot(p, n)), along = rel.map((p) => dot(p, t));
      if (Math.max(...out) > 1 && Math.min(...out) < piece.depth - 1) taken.push([Math.min(...along) - pad, Math.max(...along) + pad]);
    };
    for (const o of others) {
      if (!meets(height, tall(o))) continue;
      const [u, v] = axesOf(o.rotation);
      strip([[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([i, j]) => plus(plus(o.position, u, (i * o.width) / 2), v, (j * o.depth) / 2)));
    }
    for (const w of scene.walls) {
      if (w === wall || w.height <= height[0]) continue;
      const e = minus(w.end, w.start), len = Math.hypot(e.x, e.y);
      if (len < 1 || Math.abs(dot(e, t)) > len * 0.98) continue; // the same wall going on
      // Only the part of it that stands in the strip.
      const a = -dot(minus(w.start, foot), n), b = -dot(minus(w.end, foot), n);
      const cut = (d: number) => plus(w.start, e, clamp((d - a) / (b - a), 0, 1));
      strip([cut(0), cut(piece.depth)], w.thickness / 2 / Math.max(0.2, Math.abs(dot(e, n)) / len));
    }
    for (const o of scene.openings ?? []) {
      if (o.wallId !== wall.id || !meets(height, [o.sill, o.sill + o.height])) continue;
      taken.push([o.offset * face.len - o.width / 2, o.offset * face.len + o.width / 2]);
    }
    const free = (s: number) => s >= 0 && s <= face.len && taken.every(([a, b]) => s + half <= a + 0.5 || s - half >= b - 0.5);
    const ends = taken.flatMap(([a, b]) => [a - half, b + half]).filter(free);
    const closest = (list: number[], within: number) => list.filter((s) => Math.abs(s - at) <= within)
      .sort((a, b) => Math.abs(a - at) - Math.abs(b - at))[0];
    if (family === 'wall' || family === 'base') {
      const pair = others.filter((o) => unitOf(o) === (family === 'wall' ? 'base' : 'wall') && sameTurn(o.rotation, rotation)
        && Math.abs(-dot(minus(o.position, foot), n) - o.depth / 2) < 8).map((o) => dot(minus(o.position, foot), t));
      const over = closest(pair.filter(free), half);
      if (over !== undefined) return stand(over);
    }
    const pull = family ? 45 : /night|bedside/.test(piece.type) ? 35 : 15;
    const s = closest(ends, pull) ?? (free(at) ? at : closest(ends, Math.max(120, piece.width * 1.5)));
    if (s !== undefined) return stand(s);
  }
  return fallback;
}

const front = (rotation: number): Point => { const a = (rotation * Math.PI) / 180; return { x: -Math.sin(a), y: Math.cos(a) }; };
/** Does a wall stand between two points? Half walls and fences can be looked over. */
const wallBetween = (a: Point, b: Point, walls: Wall[]) => walls.some((w) => {
  if (w.height < 150) return false;
  const side = (p: Point, q: Point, r: Point) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return side(a, b, w.start) * side(a, b, w.end) < 0 && side(w.start, w.end, a) * side(w.start, w.end, b) < 0;
});

/** A television, or a screen for a projector. */
const isScreen = (f: Piece) => shapeOf(f) === 'tv' || CATALOG_BY_TYPE[f.type]?.model?.motion?.does === 'screen';
/**
 * "TVs should by default face towards a couch" (the Boss, 31 Dec 2026). A new
 * television goes to the wall close by that looks at the nearest couch, or
 * stands facing it where there is no such wall; a couch put down in the open
 * turns to the television in the same way. Null when there is nothing to face.
 */
function facePlace(piece: Piece, raw: Point, scene: { walls: Wall[]; furniture: Piece[]; openings?: Opening[] }): Pick<SnapResult, 'position' | 'rotation'> | null {
  const tv = isScreen(piece), couch = shapeOf(piece) === 'sofa';
  if (!tv && !couch) return null;
  const away = (o: Piece) => Math.hypot(o.position.x - raw.x, o.position.y - raw.y);
  const other = scene.furniture.filter((o) => o.id !== piece.id && (tv ? shapeOf(o) === 'sofa' : isScreen(o)) && away(o) > 60 && away(o) <= 700 && !wallBetween(raw, o.position, scene.walls))
    .sort((a, b) => away(a) - away(b))[0];
  if (!other) return null;
  const d = away(other), to = { x: (other.position.x - raw.x) / d, y: (other.position.y - raw.y) / d };
  if (dot(front(other.rotation), to) > -0.35) return null; // beside it or behind it
  const near = piece.depth / 2 + (tv ? 90 : 35);
  const walls = scene.walls.map((w) => faceFrom(w, raw)).filter((f): f is Face => !!f && f.d <= near && f.s > -20 && f.s < f.len + 20 && -dot(f.n, to) > 0.5)
    .sort((a, b) => dot(a.n, to) - dot(b.n, to));
  for (const f of walls) {
    const at = wallPlace(piece, raw, scene, f.wall);
    if (at) return at;
  }
  // In the open: square to the other one, on the side that looks at it most.
  const rotation = [180, 90, 270].map((q) => (other.rotation + q) % 360).sort((a, b) => dot(front(b), to) - dot(front(a), to))[0];
  return { position: raw, rotation };
}

/** Where a new piece goes when it is put down at `raw`: a chair at its table, a
 *  television opposite the couch, a cupboard against its wall. Null: right where
 *  it was put. */
export const placePiece = (piece: Piece, raw: Point, scene: { walls: Wall[]; furniture: Piece[]; openings?: Opening[] }, tapped?: Wall) =>
  (tapped ? null : seatPlace(piece, raw, scene.furniture) ?? facePlace(piece, raw, scene)) ?? wallPlace(piece, raw, scene, tapped);

interface Face { wall: Wall; n: Point; t: Point; d: number; s: number; len: number }
/** The face of a wall that a point looks at: `n` points from the point to it. */
function faceFrom(wall: Wall, p: Point, side?: number): Face | null {
  const e = minus(wall.end, wall.start);
  const len = Math.hypot(e.x, e.y);
  if (len < 1) return null;
  const t = { x: e.x / len, y: e.y / len };
  const rel = minus(p, wall.start);
  const signed = rel.x * -t.y + rel.y * t.x;
  const k = side ?? (signed >= 0 ? 1 : -1);
  return { wall, t, n: { x: t.y * k, y: -t.x * k }, d: signed * k - wall.thickness / 2, s: dot(rel, t), len };
}
/** Does the piece stand in front of this stretch of wall, not past its end? */
const infront = (f: Face, half: number) => {
  const pad = f.wall.thickness / 2;
  return Math.min(f.len + pad, f.s + half) - Math.max(-pad, f.s - half) >= Math.min(20, half);
};

function atWall(piece: Piece, raw: Point, walls: Wall[], tol: number): (SnapResult & { free: Point | null }) | null {
  if (ignoresWalls(piece)) return null;
  const back = hasBack(piece);
  const mounted = isWallPlaceable(CATALOG_BY_TYPE[piece.type]);
  const eager = wantsWall(piece);
  if (eager) tol = clamp(tol * 2.5, 30, 40);
  const [, front] = axesOf(piece.rotation);
  type Hit = { face: Face; rotation: number; gap: number; rank: number };
  const hits: Hit[] = [];
  for (const wall of walls) {
    // Something hung on a wall may have its centre inside the wall: the way it
    // faces then says which side it is on.
    let face = faceFrom(wall, raw);
    if (!face) continue;
    if (mounted && face.d < 0 && Math.abs(dot(front, face.t)) < 0.05) {
      const along = face.t.x * front.y - face.t.y * front.x; // +1: faces the wall's +normal side
      face = faceFrom(wall, raw, along > 0 ? 1 : -1)!;
    }
    const wanted = backTo(face.n);
    const backed = back && sameTurn(piece.rotation, wanted);
    const gap = face.d - reach(piece, piece.rotation, face.n);
    if (!infront(face, reach(piece, piece.rotation, face.t))) continue;
    const deep = -(gap - face.d) + EPS;
    if (backed) {
      if (gap <= tol && gap >= -deep - wall.thickness) hits.push({ face, rotation: wanted, gap: face.d - piece.depth / 2, rank: 0 });
      continue;
    }
    // A side it stood against when it was picked up stays against that wall: a
    // bed placed along a wall must not swing round on the next small move.
    const home = faceFrom(wall, piece.position);
    const settled = !mounted && !!home && Math.abs(home.d - reach(piece, piece.rotation, home.n)) <= 3;
    if (back && !settled && gap <= (mounted || eager ? tol : 5)) hits.push({ face, rotation: wanted, gap: face.d - piece.depth / 2, rank: 1 });
    else if (Math.abs(gap) <= tol) hits.push({ face, rotation: piece.rotation, gap, rank: 2 });
  }
  if (!hits.length) return null;
  hits.sort((a, b) => a.rank - b.rank || a.face.d - b.face.d);
  const first = hits[0];
  const { n, t } = first.face;
  let position = plus(raw, n, first.gap);
  let key = `wall:${first.face.wall.id}`;
  let free: Point | null = t;
  let rotation = first.rotation;
  if (!mounted || unitOf(piece)) {
    let corner: { move: number; id: string; n: Point } | null = null;
    for (const wall of walls) {
      const face = faceFrom(wall, position);
      if (!face || wall === first.face.wall) continue;
      const lean = dot(t, face.n);
      if (Math.abs(lean) < 0.5) continue;
      const gap = face.d - reach(piece, first.rotation, face.n);
      if (gap > tol || gap < -(back ? reach(piece, first.rotation, face.n) : tol) || !infront(face, reach(piece, first.rotation, face.t))) continue;
      const move = gap / lean;
      if (!corner || Math.abs(move) < Math.abs(corner.move)) corner = { move, id: wall.id, n: face.n };
    }
    if (corner) {
      position = plus(position, t, corner.move);
      key += `+${corner.id}`;
      free = null;
      if (CORNERS.has(piece.type)) rotation = cornerTurn(piece, n, corner.n);
    }
  }
  return { position, rotation, key, guides: [], free: free && squareTo(first.rotation, backTo(n)) ? free : null };
}

const LAYERLESS = (f: Piece) => shapeOf(f) === 'rug' || CEILING.has(shapeOf(f));

/** The order pieces are drawn and picked in on a plan: rugs lie under everything
 *  else, whenever they were added, so a table on a rug can be taken hold of. */
export const rugsFirst = <T extends Pick<Piece, 'type'>>(furniture: T[]): T[] => {
  const rug = (f: T) => CATALOG_BY_TYPE[f.type]?.shape === 'rug';
  return furniture.some(rug) ? [...furniture.filter(rug), ...furniture.filter((f) => !rug(f))] : furniture;
};

/** Slide along `axis` so an edge or the centre lines up with a neighbour. */
function lineUp(piece: Piece, at: Point, rotation: number, axis: Point, others: Piece[], tol: number) {
  const perp = { x: -axis.y, y: axis.x };
  const mA = reach(piece, rotation, axis), mB = reach(piece, rotation, perp);
  let best: { move: number; cost: number; id: string; guide: SnapGuide } | null = null;
  const family = unitOf(piece);
  for (const o of others) {
    if (!squareTo(o.rotation, rotation)) continue;
    // Wall units line up with the units under them.
    const above = !!family && !!unitOf(o) && family !== unitOf(o) && (family === 'wall' || unitOf(o) === 'wall');
    if (!above && (o.elevation ?? 0) > 0 !== (piece.elevation ?? 0) > 0) continue;
    if (!above && isWallPlaceable(CATALOG_BY_TYPE[o.type]) !== isWallPlaceable(CATALOG_BY_TYPE[piece.type])) continue;
    const rel = minus(o.position, at);
    const a = dot(rel, axis), b = dot(rel, perp);
    const hA = reach(o, o.rotation, axis), hB = reach(o, o.rotation, perp);
    const loose = above || LAYERLESS(piece) || LAYERLESS(o);
    const beside = Math.abs(b) - mB - hB; // < 0: they overlap across the axis
    if (beside > 250) continue;
    const consider = (move: number, weight: number, id: string, line: number) => {
      const cost = Math.abs(move) * weight;
      if (Math.abs(move) > tol || (best && best.cost <= cost)) return;
      const from = plus(plus(at, axis, line), perp, b > 0 ? -mB : mB);
      const to = plus(plus(at, axis, line), perp, b + (b > 0 ? hB : -hB));
      best = { move, cost, id: `${o.id}:${id}`, guide: { from, to } };
    };
    if (!loose && beside < -1) {
      const k = a > 0 ? 1 : -1;
      consider(a - k * (mA + hA), 1, 'side', a - k * hA);
    }
    consider(a, 1.3, 'centre', a);
    if ((!loose || above) && beside < 120) {
      consider(a + hA - mA, 1.6, 'end', a + hA);
      consider(a - hA + mA, 1.6, 'start', a - hA);
    }
  }
  return best as { move: number; cost: number; id: string; guide: SnapGuide } | null;
}

/** Where one dragged piece settles. `tol` is the magnet's reach in cm. */
export function snapFurniture(
  piece: Piece,
  raw: Point,
  scene: { walls: Wall[]; furniture: Piece[] },
  tol: number,
  grid: (p: Point) => Point = (p) => p,
): SnapResult {
  const others = scene.furniture.filter((f) => f.id !== piece.id);
  // Something standing on a desk or a shelf only follows the pointer.
  const raised = (piece.elevation ?? 0) > 0 && !isWallPlaceable(CATALOG_BY_TYPE[piece.type]);
  if (raised) return { position: grid(raw), rotation: piece.rotation, key: '', guides: [] };
  if (isSeat(piece)) {
    const seat = atTable(piece, raw, others, tol);
    if (seat) return seat;
  }
  const wall = atWall(piece, raw, scene.walls, tol);
  const rotation = wall?.rotation ?? piece.rotation;
  let position = wall ? wall.position : grid(raw);
  let key = wall?.key ?? '';
  const guides: SnapGuide[] = [];
  if (IGNORES_WALLS.has(shapeOf(piece)) && !CEILING.has(shapeOf(piece))) return { position, rotation, key, guides };
  const axes = wall ? (wall.free ? [wall.free] : []) : axesOf(rotation);
  const start = wall ? position : raw;
  for (const axis of axes) {
    const hit = lineUp(piece, start, rotation, axis, others, tol * (unitOf(piece) ? 1.5 : 0.6));
    if (!hit) continue;
    // Set this axis exactly, whatever the grid did to it.
    position = plus(position, axis, dot(minus(start, position), axis) + hit.move);
    key += `|${hit.id}`;
    guides.push(hit.guide);
  }
  return { position, rotation, key, guides };
}

/** How far several pieces move together: `delta` as dragged, nudged so the
 *  outermost one lands flush on a wall. The arrangement itself never changes. */
export function snapGroup(
  pieces: Piece[], delta: Point, walls: Wall[], tol: number, grid: (p: Point) => Point = (p) => p,
): { delta: Point; key: string } {
  const solid = pieces.filter((p) => !IGNORES_WALLS.has(shapeOf(p)) && shapeOf(p) !== 'rug');
  const settle = (from: Point, only?: Point) => {
    let best: { move: Point; size: number; id: string; n: Point } | null = null;
    for (const wall of walls) {
      let gap = Infinity, n: Point | null = null, mixed = false;
      for (const p of solid) {
        const face = faceFrom(wall, plus(p.position, from));
        if (!face || !infront(face, reach(p, p.rotation, face.t))) continue;
        if (n && dot(n, face.n) < 0) mixed = true;
        n = face.n;
        gap = Math.min(gap, face.d - reach(p, p.rotation, face.n));
      }
      if (!n || mixed || Math.abs(gap) > tol) continue;
      const along = only ? dot(only, n) : 1;
      if (Math.abs(along) < 0.5) continue;
      const move = only ? plus({ x: 0, y: 0 }, only, gap / along) : plus({ x: 0, y: 0 }, n, gap);
      const size = Math.hypot(move.x, move.y);
      if (!best || size < best.size) best = { move, size, id: wall.id, n };
    }
    return best;
  };
  const first = settle(delta);
  if (!first) return { delta: grid(delta), key: '' };
  const once = plus(delta, first.move);
  const second = settle(once, { x: -first.n.y, y: first.n.x });
  return second && second.id !== first.id
    ? { delta: plus(once, second.move), key: `${first.id}+${second.id}` }
    : { delta: once, key: first.id };
}

/** Hang something on the wall face nearest to `p`, its back to the wall. */
export function hangOnWall(wall: Wall, p: Point, depth: number): { position: Point; rotation: number } {
  const face = faceFrom(wall, p)!;
  const s = clamp(face.s, 0, face.len);
  const foot = plus(wall.start, face.t, s);
  return { position: plus(foot, face.n, -(wall.thickness + depth) / 2), rotation: backTo(face.n) };
}

/** How far to put a copy from its original: right beside it (or the group) on
 *  whichever side is free, so the copy is seen and can be picked up. */
export function copyOffset(pieces: Piece[], furniture: Piece[], walls: Wall[]): Point {
  const box = (f: Piece, by: Point = { x: 0, y: 0 }) => {
    const x = reach(f, f.rotation, { x: 1, y: 0 }), y = reach(f, f.rotation, { x: 0, y: 1 });
    return { l: f.position.x + by.x - x, r: f.position.x + by.x + x, t: f.position.y + by.y - y, b: f.position.y + by.y + y };
  };
  if (!pieces.length) return { x: 30, y: 30 };
  const boxes = pieces.map((p) => box(p));
  const w = Math.max(...boxes.map((b) => b.r)) - Math.min(...boxes.map((b) => b.l)) + 10;
  const h = Math.max(...boxes.map((b) => b.b)) - Math.min(...boxes.map((b) => b.t)) + 10;
  const solids = furniture.filter((f) => !LAYERLESS(f)).map((f) => box(f));
  const free = (by: Point) => pieces.every((p) => {
    const m = box(p, by);
    if (solids.some((s) => m.l < s.r - 1 && m.r > s.l + 1 && m.t < s.b - 1 && m.b > s.t + 1)) return false;
    // Not through a wall: neither standing in it nor carried across it.
    const to = plus(p.position, by);
    return walls.every((wall) => {
      const a = faceFrom(wall, p.position), b = faceFrom(wall, to);
      if (!a || !b) return true;
      const inPlace = b.d < reach(p, p.rotation, b.n) - 1 && infront(b, reach(p, p.rotation, b.t));
      const crossed = dot(a.n, b.n) < 0 && infront(b, reach(p, p.rotation, b.t));
      return !inPlace && !crossed;
    });
  });
  const tries = [{ x: w, y: 0 }, { x: -w, y: 0 }, { x: 0, y: h }, { x: 0, y: -h }];
  return tries.find(free) ?? { x: 30, y: 30 };
}
