import type { FloorGeom, FurnitureItem, Point } from '../types';
import { CATALOG_BY_TYPE } from '../data/furnitureCatalog';
import { polygonArea } from './geometry';
import { KITCHEN_UNIT_BY_TYPE, cornerFootprint } from './kitchenUnits';

export const isSocket = (type: string) => type === 'elec_socket' || type === 'elec_socket_double';
export const isUnit = (type: string) => !!KITCHEN_UNIT_BY_TYPE[type] || type === 'fridge';
export const baseHeight = (f: FurnitureItem) => f.elevation ?? CATALOG_BY_TYPE[f.type]?.mountY ?? 0;
const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;
const minus = (a: Point, b: Point) => ({ x: a.x - b.x, y: a.y - b.y });
const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x;
const length = (p: Point) => Math.hypot(p.x, p.y);
const normal = (u: Point) => ({ x: -u.y, y: u.x });
const axis = (degrees: number) => ({ x: Math.cos(degrees * Math.PI / 180), y: Math.sin(degrees * Math.PI / 180) });
export function at(origin: Point, u: Point, x: number, y = 0) {
  return { x: origin.x + x * u.x - y * u.y, y: origin.y + x * u.y + y * u.x };
}
export function footprint(f: FurnitureItem) {
  const x = f.width / 2, y = f.depth / 2;
  const points = f.type === 'kitchen_upper_corner' ? cornerFootprint(f.width, f.depth, 35, f.mirrored)
    : f.type === 'kitchen_corner_cabinet' ? cornerFootprint(f.width, f.depth, 60, f.mirrored)
    : [{ x: -x, y: -y }, { x, y: -y }, { x, y }, { x: -x, y }];
  return points.map(p => at(f.position, axis(f.rotation), p.x, p.y));
}

interface Position { item: FurnitureItem; x: number; bottom: number; code: string; returnArm?: boolean }
interface Cut { x: number; bottom: number; width: number; height: number; window: boolean }
export interface Face {
  start: Point; u: Point; width: number; height: number; id: string;
  cuts: Cut[]; pieces: Position[]; island: boolean;
}

// Clockwise in plan coordinates. Looking towards each wall from inside the
// room, +u is to the right, and +normal points towards the viewer.
export function kitchenFaces(geom: FloorGeom): Face[] {
  const points = [...geom.rooms[0].points];
  if (polygonArea(points) < 0) points.reverse();
  const edges = points.flatMap((p, i) => {
    const delta = minus(points[(i + 1) % points.length], p);
    const len = length(delta);
    if (len < 0.1) return [];
    const u = { x: delta.x / len, y: delta.y / len };
    const walls = geom.walls.filter(w => {
      const a = minus(w.start, p), b = minus(w.end, p);
      return Math.max(Math.abs(cross(u, a)), Math.abs(cross(u, b))) < 1 &&
        Math.min(dot(a, u), dot(b, u)) < len - 0.1 && Math.max(dot(a, u), dot(b, u)) > 0.1;
    });
    return [{ p: at(p, u, 0, (walls[0]?.thickness ?? 0) / 2), u, walls }];
  });
  // Mitre adjacent inside faces, including oblique corners.
  const inside = edges.map(({ p, u }, i) => {
    const prev = edges[(i + edges.length - 1) % edges.length];
    const det = cross(u, prev.u);
    return Math.abs(det) < 1e-5 ? p : at(p, u, cross(minus(prev.p, p), prev.u) / det);
  });
  const faces: Face[] = edges.map(({ u, walls }, i) => {
    const start = inside[i];
    const width = length(minus(inside[(i + 1) % edges.length], start));
    const cuts = walls.flatMap(w => geom.openings.filter(o => o.wallId === w.id).map(o => {
      const x = dot(minus(w.start, start), u) + o.offset * dot(minus(w.end, w.start), u);
      return { x, width: o.width, height: o.height, bottom: o.sill, window: o.type === 'window' };
    })).filter(o => o.x >= 0 && o.x <= width);
    return { start, u, width, height: walls[0]?.height ?? 0, cuts, pieces: [], island: false,
      id: i < 26 ? String.fromCharCode(65 + i) : 'W' + (i + 1) };
  });
  let number = 0, sockets = 0;
  const islands: Face[] = [];
  for (const item of geom.furniture) {
    const socket = isSocket(item.type);
    if (!socket && !isUnit(item.type)) continue;
    const u = axis(item.rotation);
    const back = at(item.position, u, 0, -item.depth / 2);
    let face: Face | undefined, nearest = Infinity;
    for (const f of faces) {
      const v = minus(back, f.start), x = dot(v, f.u);
      const gap = Math.abs(dot(v, normal(f.u)));
      if (x < -1 || x > f.width + 1 || (!socket && dot(u, f.u) < 0.99)) continue;
      const score = gap + (socket ? 5 * (1 - dot(u, f.u)) : 0);
      if (score < nearest) { nearest = score; face = f; }
    }
    // A free-standing row gets its own front, never a false wall offset.
    if (!socket && (!face || nearest > 15)) {
      face = islands.find(f => dot(f.u, u) > 0.999 && Math.abs(cross(u, minus(back, f.start))) < 1);
      if (!face) {
        face = { start: back, u, width: 0, height: 0, cuts: [], pieces: [], id: 'I' + (islands.length + 1), island: true };
        islands.push(face);
      }
    }
    if (!face) continue;
    const code = socket ? 'E' + ++sockets : String(++number).padStart(2, '0');
    face.pieces.push({ item, x: dot(minus(item.position, face.start), face.u), bottom: baseHeight(item), code });
    // Both arms carry the same number. Only the primary face owns the plan symbol.
    if (!face.island && (item.type==='kitchen_upper_corner' || item.type==='kitchen_corner_cabinet')) {
      const side = axis(item.rotation + (item.mirrored ? 90 : -90));
      const edge = at(item.position, side, 0, -item.width/2);
      const adjacent = faces.find(f => dot(f.u,side)>.99 && Math.abs(cross(f.u,minus(edge,f.start)))<2
        && Math.abs(dot(minus(edge,f.start),f.u)-f.width/2)<=f.width/2);
      if (adjacent) adjacent.pieces.push({ item, returnArm:true, code, bottom:baseHeight(item),
        x: dot(minus(item.position,adjacent.start),adjacent.u) });
    }
  }
  for (const face of islands) {
    const left = Math.min(...face.pieces.map(p => p.x - p.item.width / 2));
    face.start = at(face.start, face.u, left);
    for (const p of face.pieces) {
      p.x -= left;
      face.width = Math.max(face.width, p.x + p.item.width / 2);
      face.height = Math.max(face.height, p.bottom + p.item.height);
    }
  }
  return [...faces, ...islands].filter(f => f.width > 0 && f.height > 0);
}
