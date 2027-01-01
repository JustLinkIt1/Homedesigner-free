import type { FloorGeom, FurnitureItem, Point, Room, Wall, WallFaceFinish, WallFaceRange } from '../types';
import { placePiece, snapFurniture, type SnapResult } from './furnitureSnap';
import { boundsOf, pointInPolygon, polygonArea } from './geometry';
import { withFaceFinish } from './wallFaces';
import { cropPanels } from './wallPanels';

// Keep wall coordinates oriented start→end. Winding gives the inside even
// around a concave corner where the centroid may lie outside the room.
export function roomFaces(w: Wall, room: Room): WallFaceRange[] {
  const { points } = room;
  const dx = w.end.x - w.start.x, dy = w.end.y - w.start.y;
  const len = Math.hypot(dx, dy);
  if (len < 1) return [];
  const project = (p: Point) => ((p.x - w.start.x) * dx + (p.y - w.start.y) * dy) / (len * len);
  const gap = (p: Point) => Math.abs((p.y - w.start.y) * dx - (p.x - w.start.x) * dy) / len;
  const tol = w.thickness / 2 + 2;
  const winding = polygonArea(points);
  const result: WallFaceRange[] = [];
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length];
    if (gap(a) > tol || gap(b) > tol) return;
    const u = project(a), v = project(b);
    const start = Math.max(0, Math.min(u, v)), end = Math.min(1, Math.max(u, v));
    if ((end - start) * len < 1 || Math.abs(u - v) * len < 0.99 * Math.hypot(a.x - b.x, a.y - b.y)) return;
    result.push({ start, end, side: (v - u) * winding > 0 ? 1 : -1 });
  });
  const joined: WallFaceRange[] = [];
  for (const range of result.sort((a, b) => a.start - b.start)) {
    const last = joined[joined.length - 1];
    if (last && last.side === range.side && last.end >= range.start - 1e-6) last.end = Math.max(last.end, range.end);
    else joined.push(range);
  }
  return joined;
}

export function paintRoomFace(wall: Wall, room: Room, paint: string | Pick<WallFaceFinish, 'color' | 'texture'>, only?: (face: WallFaceRange) => boolean) {
  const finish = typeof paint === 'string' ? { color: paint } : paint;
  let next = wall;
  for (const face of roomFaces(wall, room)) if (!only || only(face)) next = { ...next, faceFinishes: withFaceFinish(next, face, finish) };
  return next;
}

export function isolateRoom(room: Room, source: Pick<FloorGeom, 'walls' | 'openings' | 'furniture'>): FloorGeom {
  const walls: Wall[] = [], openings: FloorGeom['openings'] = [];
  for (const wall of source.walls) {
    const at = (u: number) => ({
      x: wall.start.x + u * (wall.end.x - wall.start.x),
      y: wall.start.y + u * (wall.end.y - wall.start.y),
    });
    roomFaces(wall, room).forEach(({ start, end, side }, i) => {
      const id = wall.id + ':' + i;
      const local = (n: number) => Math.max(0, Math.min(1, (n - start) / (end - start)));
      const faceFinishes = wall.faceFinishes?.filter(f => f.side === side && f.end > start && f.start < end)
        .map(f => ({ ...f, start: local(f.start), end: local(f.end) }));
      walls.push({ ...wall, id, start: at(start), end: at(end), faceFinishes, panels: cropPanels(wall, { start, end, side }) });
      for (const o of source.openings) {
        if (o.wallId === wall.id && o.offset >= start && o.offset <= end)
          openings.push({ ...o, wallId: id, offset: local(o.offset) });
      }
    });
  }
  return { walls, openings, rooms: [room], background: null,
    furniture: source.furniture.filter(f => pointInPolygon(f.position, room.points)) };
}

type Piece = Pick<FurnitureItem, 'width' | 'depth' | 'rotation'> & Partial<Pick<FurnitureItem, 'id' | 'type' | 'elevation' | 'height'>>;
function extent(f: Piece) {
  const a = f.rotation * Math.PI / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
  return { x: (c * f.width + s * f.depth) / 2, y: (s * f.width + c * f.depth) / 2 };
}

// A conservative footprint for turned items. Test the edges as well as the
// corners so a piece cannot straddle the notch of an L-shaped room.
function fits(points: Point[], pos: Point, half: Point) {
  const x = Math.max(0, half.x - 0.01), y = Math.max(0, half.y - 0.01);
  if (!pointInPolygon(pos, points)) return false;
  for (const dx of [-x, x]) for (const dy of [-y, y]) {
    if (!pointInPolygon({ x: pos.x + dx, y: pos.y + dy }, points)) return false;
  }
  return !points.some((p, i) => {
    const q = points[(i + 1) % points.length];
    let lo = 0, hi = 1;
    for (const axis of ['x', 'y'] as const) {
      const d = q[axis] - p[axis], mid = pos[axis] - p[axis], r = axis === 'x' ? x : y;
      if (!d) { if (Math.abs(mid) >= r) return false; continue; }
      lo = Math.max(lo, mid / d - r / Math.abs(d));
      hi = Math.min(hi, mid / d + r / Math.abs(d));
    }
    return hi > lo;
  });
}

/**
 * The way a room faces: the direction most of its walls run in, as an angle in
 * degrees from the plan's own axes, within -45..45. 0 for a room drawn square
 * to the plan. A traced or imported home is rarely square to the plan, and its
 * furniture has to line up with its walls, not with the page.
 */
export function roomAngle(points: Point[]): number {
  // Walls at right angles to each other say the same thing about which way
  // the room faces, so angles are added up four-fold, weighted by wall length.
  let c = 0, s = 0, total = 0;
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 1) return;
    const at = 4 * Math.atan2(b.y - a.y, b.x - a.x);
    c += len * Math.cos(at); s += len * Math.sin(at); total += len;
  });
  // No direction in the lead (a round room, a hexagon): leave it to the plan.
  if (!total || Math.hypot(c, s) < 0.25 * total) return 0;
  const angle = Math.atan2(s, c) / 4 * 180 / Math.PI;
  // Kept to the room's real angle (only float noise is rounded off): the
  // planner turns the room back by it and then needs the walls dead square,
  // or a piece set against a wall pokes a hair out of the room and is refused.
  return Math.abs(angle) < 0.5 ? 0 : Math.round(angle * 1e6) / 1e6;
}

const turned = (p: Point, deg: number): Point => {
  const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
};
const wholeTurn = (deg: number) => Math.round((((deg % 360) + 360) % 360) * 1e6) / 1e6 % 360;

/**
 * The next angle for a piece when it is turned by `step` degrees (negative
 * turns it the other way). Steps are counted from the way the room faces, so
 * the first press squares a piece up with the walls and every press after
 * that keeps it on the room's own angles.
 */
export function turnInRoom(rotation: number, angle: number, step: number): number {
  const size = Math.abs(step);
  if (!size) return wholeTurn(rotation);
  const rel = (rotation - angle) / size;
  const next = step > 0 ? Math.floor(rel + 1e-6) + 1 : Math.ceil(rel - 1e-6) - 1;
  return wholeTurn(angle + next * size);
}

/**
 * Where a piece may stand near `raw`: snapped to the walls, the middle of the
 * room and the other pieces, and kept inside the room. In a room that is not
 * square to the plan all of that is worked out along the room's own walls.
 */
export function snapPiece(geom: FloorGeom, f: Piece, raw: Point): Point | null {
  const room = geom.rooms[0];
  const angle = roomAngle(room.points);
  if (!angle) return snapSquare(geom, f, raw);
  const local: FloorGeom = {
    ...geom,
    rooms: [{ ...room, points: room.points.map(p => turned(p, -angle)) }],
    walls: geom.walls.map(w => ({ ...w, start: turned(w.start, -angle), end: turned(w.end, -angle) })),
    furniture: geom.furniture.map(o => ({ ...o, position: turned(o.position, -angle), rotation: o.rotation - angle })),
  };
  const pos = snapSquare(local, { ...f, rotation: f.rotation - angle }, turned(raw, -angle));
  return pos && turned(pos, angle);
}

// Permit natural layers such as rugs, seating tucked under a table and
// objects on shelves. Keep bulky floor furniture out of other solid pieces.
const bulky = (item: Piece) => !item.elevation && (item.height ?? 0) >= 20 &&
  Math.min(item.width, item.depth) >= 35 &&
  /sofa|bed|wardrobe|bench|table|cabinet|dresser|desk$|fridge|bookcase|sideboard|island/.test(item.type ?? '');

/** What the piece's place in the room is measured in: the room turned square. */
function square(geom: FloorGeom) {
  const angle = roomAngle(geom.rooms[0].points);
  const points = geom.rooms[0].points.map(p => turned(p, -angle));
  const walls = geom.walls.map(w => ({ ...w, start: turned(w.start, -angle), end: turned(w.end, -angle) }));
  return { angle, points, walls };
}

/** `at` when the piece stands inside the room there, else the nearest place
 *  against the walls it was pushed into. Null: it does not fit there. */
function keepInside(geom: FloorGeom, f: Piece, at: Point): Point | null {
  const { angle, points, walls } = square(geom);
  const half = extent({ ...f, rotation: f.rotation - angle });
  const p = turned(at, -angle);
  if (fits(points, p, half)) return at;
  const { min, max } = boundsOf(points);
  const x = between(walls, min, max, half, 'x'), y = between(walls, min, max, half, 'y');
  if (x.low > x.high || y.low > y.high) return null;
  const q = { x: Math.max(x.low, Math.min(x.high, p.x)), y: Math.max(y.low, Math.min(y.high, p.y)) };
  return fits(points, q, half) ? turned(q, angle) : null;
}

/** Where a piece stands after it was turned or resized: where it stood, moved
 *  only as far as the walls make it. */
export const refitPiece = (geom: FloorGeom, f: Piece & Pick<FurnitureItem, 'position'>): Point | null =>
  keepInside(geom, f, f.position) ?? snapPiece(geom, f, f.position);

/**
 * Where a piece settles in the room, and which way it then faces. The rules are
 * the main plan's own (lib/furnitureSnap.ts), so a drag feels the same in both:
 * a chair goes to its table, a cupboard puts its back to the wall, edges and
 * centres line up, and in between the piece simply follows the finger. The
 * planner adds one thing: the piece stays inside this room. `fresh`: it is
 * being put down for the first time. `free`: no magnets (Alt).
 */
export function settlePiece(geom: FloorGeom, f: Piece & Pick<FurnitureItem, 'type' | 'position'>, raw: Point,
  { fresh = false, free = false, tol = 18 }: { fresh?: boolean; free?: boolean; tol?: number } = {}): SnapResult | null {
  const as: SnapResult = { position: raw, rotation: f.rotation, key: '', guides: [] };
  const to = free ? as : fresh ? { ...as, ...placePiece(f, raw, geom) } : snapFurniture(f, raw, geom, tol);
  const position = keepInside(geom, { ...f, rotation: to.rotation }, to.position);
  if (position && !(fresh && crowded(geom, { ...f, rotation: to.rotation }, position)))
    return position === to.position ? to : { ...to, position, guides: [] };
  const near = snapPiece(geom, f, raw);
  return near && { ...as, position: near };
}

/** A new big piece on top of another one: it goes beside it instead. */
function crowded(geom: FloorGeom, f: Piece, at: Point): boolean {
  if (!bulky(f)) return false;
  const angle = roomAngle(geom.rooms[0].points);
  const box = (p: Piece, pos: Point) => ({ at: turned(pos, -angle), half: extent({ ...p, rotation: p.rotation - angle }) });
  const me = box(f, at);
  return geom.furniture.some((o) => {
    if (o.id === f.id || !bulky(o)) return false;
    const other = box(o, o.position);
    return Math.abs(me.at.x - other.at.x) < me.half.x + other.half.x - 0.5 && Math.abs(me.at.y - other.at.y) < me.half.y + other.half.y - 0.5;
  });
}

/** How far a piece's centre may go along one axis, between the outer walls. */
function between(walls: Wall[], min: Point, max: Point, h: Point, k: 'x' | 'y') {
  let low = min[k] + h[k], high = max[k] - h[k];
  for (const w of walls) {
    const lean = Math.abs(w.start[k] - w.end[k]);
    if (leans(w, lean)) continue;
    const at = (w.start[k] + w.end[k]) / 2;
    const gap = h[k] + w.thickness / 2;
    if (Math.abs(at - min[k]) < 0.1 + lean / 2) low = Math.max(low, min[k] + gap);
    if (Math.abs(at - max[k]) < 0.1 + lean / 2) high = Math.min(high, max[k] - gap);
  }
  return { low, high };
}
// Walls that run across an axis. A traced wall is seldom dead true, so one a
// few degrees out still counts, taken at its middle.
const leans = (w: Wall, lean: number) => lean > 0.1 && lean > 0.05 * Math.hypot(w.end.x - w.start.x, w.end.y - w.start.y);

function snapSquare(geom: FloorGeom, f: Piece, raw: Point): Point | null {
  const points = geom.rooms[0].points;
  const { min, max } = boundsOf(points);
  const h = extent(f);
  const axis = (k: 'x' | 'y') => {
    const anchors = [(min[k] + max[k]) / 2];
    const { low, high } = between(geom.walls, min, max, h, k);
    for (const w of geom.walls) {
      if (leans(w, Math.abs(w.start[k] - w.end[k]))) continue;
      const at = (w.start[k] + w.end[k]) / 2;
      const gap = h[k] + w.thickness / 2;
      anchors.push(at - gap, at + gap);
    }
    for (const other of geom.furniture) {
      if (other.id === f.id) continue;
      const e = extent(other)[k], p = other.position[k];
      anchors.push(p, p + e + h[k], p - e - h[k], p + e - h[k], p - e + h[k]);
    }
    let chosen = Math.round(raw[k] / 5) * 5, distance = 10;
    for (const a of anchors) {
      const d = Math.abs(raw[k] - a);
      if (d < distance) { chosen = a; distance = d; }
    }
    return low > high ? NaN : Math.max(low, Math.min(high, chosen));
  };
  const pos = { x: axis('x'), y: axis('y') };
  if (!fits(points, pos, h)) return null;
  if (!bulky(f)) return pos;
  const solids = geom.furniture.filter(o => o.id !== f.id && bulky(o)).map(o => {
    const other = extent(o);
    return { x: o.position.x, y: o.position.y, w: h.x + other.x, d: h.y + other.y };
  });
  const conflicts = (p: Point) => solids.find(o => Math.abs(p.x - o.x) < o.w - 0.01 && Math.abs(p.y - o.y) < o.d - 0.01);
  const hit = conflicts(pos);
  if (!hit) return pos;
  // Try the closest free edge. Bound the work on a drag and avoid jumping
  // across a large piece when the user has nowhere to put the new item.
  const nearby = [
    { x: hit.x - hit.w, y: pos.y }, { x: hit.x + hit.w, y: pos.y },
    { x: pos.x, y: hit.y - hit.d }, { x: pos.x, y: hit.y + hit.d },
  ];
  const distance = (p: Point) => Math.hypot(p.x - pos.x, p.y - pos.y);
  return nearby.sort((a,b) => distance(a) - distance(b)).find(p =>
    distance(p) <= 90 && !conflicts(p) && fits(points, p, h)) ?? null;
}
