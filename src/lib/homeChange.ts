// What the AI bar changed on a storey, played back: walls slide to their new
// place, new ones grow, old ones shrink away, rooms stretch with them, and the
// furniture follows (planChangeAnimation.ts). The change is committed first;
// these are only pictures of it on the way there.
//
// Pure (no DOM, no store), so it runs in node tests.
import type { FloorGeom, Point, Room, Wall } from '../types';
import { changeTracks, frameAt, totalMs, type ChangeTrack } from './planChangeAnimation';

export type Geom = Pick<FloorGeom, 'walls' | 'rooms' | 'openings' | 'furniture'>;

export const WALL_MS = 700;
const MAX_WALLS_MS = 1500;

interface WallTrack { id: string; kind: 'move' | 'grow' | 'shrink'; from: Wall; to: Wall; start: number }
export interface HomeChange {
  walls: WallTrack[];
  pieces: ChangeTrack[];
  /** When the furniture starts. */
  pieceStart: number;
  /** Everything that is new or different: pieces, walls, rooms and openings. */
  ids: Set<string>;
  total: number;
  /** Nothing was here before. */
  fresh: boolean;
}

const same = (a: Point, b: Point) => Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5;
const lerp = (a: number, b: number, p: number) => a + (b - a) * p;
const between = (a: Point, b: Point, p: number): Point => ({ x: lerp(a.x, b.x, p), y: lerp(a.y, b.y, p) });
const ease = (p: number) => 1 - (1 - p) ** 3;
const at = (w: Wall, u: number): Point => between(w.start, w.end, u);

/** Where `inner` lies along `outer`, as shares of it, or null when it is not on the same line. */
function along(outer: Wall, inner: Wall): [number, number] | null {
  const dx = outer.end.x - outer.start.x, dy = outer.end.y - outer.start.y, l2 = dx * dx + dy * dy;
  if (l2 < 1) return null;
  const off = (p: Point) => Math.abs((p.x - outer.start.x) * dy - (p.y - outer.start.y) * dx) / Math.sqrt(l2);
  if (off(inner.start) > 3 || off(inner.end) > 3) return null;
  const u = (p: Point) => ((p.x - outer.start.x) * dx + (p.y - outer.start.y) * dy) / l2;
  const [a, b] = [u(inner.start), u(inner.end)];
  return [Math.min(a, b), Math.max(a, b)];
}

const sameRoom = (a: Room, b: Room) => a.name === b.name && a.floorMaterial === b.floorMaterial && a.points.length === b.points.length && a.points.every((p, i) => same(p, b.points[i]));

export function homeChange(before: Geom, after: Geom): HomeChange {
  const ids = new Set<string>();
  const was = new Map(before.walls.map((w) => [w.id, w])), now = new Set(after.walls.map((w) => w.id));
  const gone = before.walls.filter((w) => !now.has(w.id));
  const moves: WallTrack[] = [], grows: WallTrack[] = [], shrinks: WallTrack[] = [];
  for (const w of after.walls) {
    const old = was.get(w.id);
    if (!old) {
      // What is left of a wall that was cut stands where it stood.
      if (gone.some((g) => { const u = along(g, w); return u && u[0] > -0.02 && u[1] < 1.02; })) continue;
      grows.push({ id: w.id, kind: 'grow', from: w, to: w, start: 0 });
      ids.add(w.id);
    } else if (!same(old.start, w.start) || !same(old.end, w.end)) {
      moves.push({ id: w.id, kind: 'move', from: old, to: w, start: 0 });
      ids.add(w.id);
    } else if (old !== w && JSON.stringify([old.color, old.faceFinishes, old.height, old.thickness]) !== JSON.stringify([w.color, w.faceFinishes, w.height, w.thickness])) ids.add(w.id);
  }
  for (const g of gone) {
    let left: [number, number][] = [[0, 1]];
    for (const w of after.walls) {
      const u = along(g, w);
      if (u) left = left.flatMap(([a, b]) => (u[1] <= a || u[0] >= b ? [[a, b]] : [[a, u[0]], [u[1], b]]) as [number, number][]).filter(([a, b]) => b - a > 0.03);
    }
    left.forEach(([a, b], i) => { const w = { ...g, id: `gone-${g.id}-${i}`, start: at(g, a), end: at(g, b), faceFinishes: undefined, panels: undefined }; shrinks.push({ id: w.id, kind: 'shrink', from: w, to: w, start: 0 }); });
  }
  const gap = grows.length > 1 ? Math.min(90, (MAX_WALLS_MS - WALL_MS) / (grows.length - 1)) : 0;
  const later = shrinks.length ? 250 : 0;
  grows.forEach((g, i) => { g.start = Math.round(later + i * gap); });
  const walls = [...shrinks, ...moves, ...grows];

  const wasOpen = new Map(before.openings.map((o) => [o.id, o]));
  for (const o of after.openings) { const old = wasOpen.get(o.id); if (!old || (old !== o && !gone.some((g) => g.id === old.wallId) && (old.width !== o.width || old.style !== o.style || Math.abs(old.offset - o.offset) > 1e-3))) ids.add(o.id); }
  const wasRoom = new Map(before.rooms.map((r) => [r.id, r]));
  for (const r of after.rooms) { const old = wasRoom.get(r.id); if (!old || (old !== r && !sameRoom(old, r))) ids.add(r.id); }

  const pieces = changeTracks(before.furniture, after.furniture);
  for (const p of pieces) if (p.to) ids.add(p.id);
  // Furniture waits for walls that appear, and travels along with walls that move.
  const pieceStart = grows.length ? Math.max(...grows.map((g) => g.start)) + WALL_MS * 0.6 : shrinks.length ? WALL_MS * 0.6 : 0;
  const wallEnd = walls.length ? Math.max(...walls.map((w) => w.start)) + WALL_MS : 0;
  return { walls, pieces, pieceStart, ids, total: Math.max(wallEnd, pieces.length ? pieceStart + totalMs(pieces) : 0), fresh: !before.walls.length && !before.rooms.length };
}

/**
 * The storey `t` ms in. Lists in which nothing moves are the very lists of `after`.
 * `plain` leaves the walls out of it (a slow phone in 3D): they stand where they
 * end up, and only the furniture moves. `stay`: see frameAt.
 */
export function changeFrame(before: Geom, after: Geom, change: HomeChange, t: number, plain = false, stay = false): Geom {
  if (t >= change.total) return after;
  const furniture = frameAt(after.furniture, change.pieces, Math.max(0, t - change.pieceStart), stay);
  if (plain || !change.walls.length) return { ...after, furniture };
  const part = (tr: WallTrack) => ease(Math.max(0, Math.min(1, (t - tr.start) / WALL_MS)));
  const tracks = new Map(change.walls.map((w) => [w.id, w]));
  const hidden = new Set<string>();
  const walls = after.walls.flatMap((w) => {
    const tr = tracks.get(w.id);
    if (!tr) return [w];
    const p = part(tr);
    if (tr.kind === 'move') return [{ ...w, start: between(tr.from.start, w.start, p), end: between(tr.from.end, w.end, p) }];
    if (p < 1) hidden.add(w.id); // its doors and windows come when it stands
    return p > 0.02 ? [{ ...w, start: at(w, 0.5 - p / 2), end: at(w, 0.5 + p / 2) }] : [];
  });
  for (const tr of change.walls) {
    const p = tr.kind === 'shrink' ? part(tr) : 1;
    if (p < 0.98) walls.push({ ...tr.from, start: at(tr.from, p / 2), end: at(tr.from, 1 - p / 2) });
  }
  const move = change.walls.some((w) => w.kind === 'move') ? ease(Math.min(1, t / WALL_MS)) : 1;
  const old = new Map(before.rooms.map((r) => [r.id, r]));
  const rooms = after.rooms.map((r) => {
    const o = old.get(r.id);
    return move < 1 && o && o !== r && o.points.length === r.points.length ? { ...r, points: r.points.map((p, i) => between(o.points[i], p, move)) } : r;
  });
  return { walls, rooms, furniture, openings: hidden.size ? after.openings.filter((o) => !hidden.has(o.wallId)) : after.openings };
}
