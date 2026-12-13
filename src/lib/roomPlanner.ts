import type { FloorGeom, FurnitureItem, Point, Room, Wall, WallFaceRange } from '../types';
import { boundsOf, pointInPolygon, polygonArea } from './geometry';
import { withFaceFinish } from './wallFaces';

// Keep wall coordinates oriented start→end. Winding gives the inside even
// around a concave corner where the centroid may lie outside the room.
function spans(w: Wall, room: Room): WallFaceRange[] {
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

export function paintRoomFace(wall: Wall, room: Room, color: string) {
  let next = wall;
  for (const face of spans(wall, room)) next = { ...next, faceFinishes: withFaceFinish(next, face, { color }) };
  return next;
}

export function isolateRoom(room: Room, source: Pick<FloorGeom, 'walls' | 'openings' | 'furniture'>): FloorGeom {
  const walls: Wall[] = [], openings: FloorGeom['openings'] = [];
  for (const wall of source.walls) {
    const at = (u: number) => ({
      x: wall.start.x + u * (wall.end.x - wall.start.x),
      y: wall.start.y + u * (wall.end.y - wall.start.y),
    });
    spans(wall, room).forEach(({ start, end, side }, i) => {
      const id = wall.id + ':' + i;
      const local = (n: number) => Math.max(0, Math.min(1, (n - start) / (end - start)));
      const faceFinishes = wall.faceFinishes?.filter(f => f.side === side && f.end > start && f.start < end)
        .map(f => ({ ...f, start: local(f.start), end: local(f.end) }));
      walls.push({ ...wall, id, start: at(start), end: at(end), faceFinishes });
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

export function snapPiece(geom: FloorGeom, f: Piece, raw: Point): Point | null {
  const points = geom.rooms[0].points;
  const { min, max } = boundsOf(points);
  const h = extent(f);
  const axis = (k: 'x' | 'y') => {
    const anchors = [(min[k] + max[k]) / 2];
    let low = min[k] + h[k], high = max[k] - h[k];
    for (const w of geom.walls) {
      if (Math.abs(w.start[k] - w.end[k]) > 0.1) continue;
      const gap = h[k] + w.thickness / 2;
      if (Math.abs(w.start[k] - min[k]) < 0.1) low = Math.max(low, min[k] + gap);
      if (Math.abs(w.start[k] - max[k]) < 0.1) high = Math.min(high, max[k] - gap);
      anchors.push(w.start[k] - gap, w.start[k] + gap);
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
  // Permit natural layers such as rugs, seating tucked under a table and
  // objects on shelves. Keep bulky floor furniture out of other solid pieces.
  const bulky = (item: Piece) => !item.elevation && (item.height ?? 0) >= 20 &&
    Math.min(item.width, item.depth) >= 35 &&
    /sofa|bed|wardrobe|bench|table|cabinet|dresser|desk$|fridge|bookcase|sideboard|island/.test(item.type ?? '');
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
