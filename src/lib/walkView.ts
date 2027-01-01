import { boundsOf, pointInPolygon, polygonArea, polygonVisualCenter } from './geometry';
import type { FurnitureItem, Opening, Point, Room, Wall } from '../types';
import type { WalkWallSegment } from './walkNavigation';

// All positions and distances in this file are metres except plan polygons (cm).
export const EYE_HEIGHT = 1.58;
export const WALK_SPEED = 1.55;
export const PLAYER_RADIUS = 0.26;

/** Where the next walk begins (the biggest room when empty), with the camera in
 *  hand or not, and what to do when it is over (App). */
export const walkStart: { roomId?: string; camera?: boolean; back?: () => void } = {};

export function firstRoom(rooms: Room[]) {
  let best: Room | undefined;
  let area = 0;
  for (const room of rooms) {
    const size = Math.abs(polygonArea(room.points));
    if (room.points.length < 3 || !size) continue;
    if (!best || (best.outdoor && !room.outdoor) ||
        (!!best.outdoor === !!room.outdoor && size > area)) {
      best = room;
      area = size;
    }
  }
  return best;
}

/** Oriented footprints for choosing a clear view and avoiding solid furniture.
 * Keep stair triggers, rugs, ceiling lights and wall decorations passable. */
export function walkObstacles(items: FurnitureItem[]) {
  return items.filter(f => (f.elevation || 0) < 140 && f.height > 22 &&
    !/stair|rug|carpet|ceiling|pendant|chandelier|curtain|wall_art|pillow/.test(f.type)
  ).map(f => {
    const angle = f.rotation * Math.PI / 180;
    return {
      x: f.position.x / 100, z: f.position.y / 100, cos: Math.cos(angle), sin: Math.sin(angle),
      w: f.width / 200, d: f.depth / 200,
      solid: f.height + (f.elevation || 0) >= 110 && Math.min(f.width, f.depth) >= 30,
    };
  });
}
type Obstacle = ReturnType<typeof walkObstacles>[number];

function gap(x: number, z: number, f: Obstacle) {
  const dx = x - f.x, dz = z - f.z;
  return Math.max(Math.abs(dx * f.cos + dz * f.sin) - f.w, Math.abs(dz * f.cos - dx * f.sin) - f.d);
}

/** Slide along cabinets instead of entering them. A crowded or imported plan
 * can start inside a footprint, so always allow movement out of it. */
export function slideFurniture(x: number, z: number, nx: number, nz: number, objects: Obstacle[]) {
  for (const f of objects) {
    if (!f.solid || Math.abs(nx - f.x) + Math.abs(nz - f.z) > 2 * (f.w + f.d + 0.4)) continue;
    const clearance = gap(nx, nz, f);
    if (clearance >= 0.16 || clearance >= gap(x, z, f)) continue;
    const u = (nx - f.x) * f.cos + (nz - f.z) * f.sin;
    const v = (nz - f.z) * f.cos - (nx - f.x) * f.sin;
    const across = Math.abs(u) - f.w >= Math.abs(v) - f.d;
    const push = (Math.min(0.16, gap(x, z, f)) - clearance) * Math.sign(across ? u : v);
    nx += push * (across ? f.cos : -f.sin);
    nz += push * (across ? f.sin : f.cos);
  }
  return [nx, nz];
}

/** Pick a view across the room, with clear foreground and space to walk.
 * A fixed candidate count keeps this off the hot path, even on large plans. */
export function roomView(room: Room, walls: WalkWallSegment[], objects: Obstacle[], plan: Wall[], openings: Opening[]) {
  const { min, max } = boundsOf(room.points);
  const c = polygonVisualCenter(room.points, 20);
  const cx = c.x / 100, cz = c.y / 100;
  const span = Math.hypot(max.x - min.x, max.y - min.y) / 100;
  const candidates: Point[] = [c];
  const byId = new Map(plan.map(w => [w.id, w]));
  const doors: (Point & { width: number })[] = [];
  for (const o of openings) {
    const w = byId.get(o.wallId);
    if (!w || o.type !== 'door') continue;
    const x = w.start.x + (w.end.x - w.start.x) * o.offset;
    const y = w.start.y + (w.end.y - w.start.y) * o.offset;
    if (x >= min.x - 20 && x <= max.x + 20 && y >= min.y - 20 && y <= max.y + 20) doors.push({ x, y, width: o.width });
  }
  for (let i = 1; i < 10; i++) {
    for (let j = 1; j < 10; j++) {
      candidates.push({ x: min.x + (max.x - min.x) * i / 10, y: min.y + (max.y - min.y) * j / 10 });
    }
  }
  let best = -Infinity;
  let x = cx, z = cz;
  for (const p of candidates) {
    if (!pointInPolygon(p, room.points)) continue;
    const px = p.x / 100, pz = p.y / 100;
    const dx = cx - px, dz = cz - pz;
    const reach = Math.hypot(dx, dz);
    let space = 1.2;
    let blocked = false;
    for (const w of walls) {
      const vx = w.bx - w.ax, vz = w.bz - w.az;
      const t = Math.max(0, Math.min(1, ((px - w.ax) * vx + (pz - w.az) * vz) / (vx * vx + vz * vz || 1)));
      space = Math.min(space, Math.hypot(px - w.ax - t * vx, pz - w.az - t * vz) - w.pad);
      // Reject views through an interior wall in a divided or concave room.
      const det = dx * vz - dz * vx;
      if (Math.abs(det) < 1e-8) continue;
      const a = ((w.ax - px) * vz - (w.az - pz) * vx) / det;
      const b = ((w.ax - px) * dz - (w.az - pz) * dx) / det;
      if (a > 0 && a < 1 && b >= 0 && b <= 1) blocked = true;
    }
    const wallGap = space;
    let foreground = 1;
    for (const f of objects) {
      space = Math.min(space, gap(px, pz, f));
      const k = Math.min(1, 1.25 / (reach || 1));
      const ahead = gap(px + dx * k, pz + dz * k, f);
      foreground = Math.min(foreground, ahead);
      if (f.solid && ahead < 0) blocked = true;
    }
    // Prefer a natural entrance, about a stride in from the door.
    let entry = 0;
    for (const d of doors) {
      if (Math.hypot(d.x - p.x, d.y - p.y) < 120) entry = Math.max(entry, Math.min(2.6, d.width / 80));
    }
    const score = Math.min(space, 0.72) + 0.48 * Math.min(foreground, 0.8)
      + 4 * reach / (span || 1) + entry - (blocked ? 4 : 0)
      - Math.max(0, PLAYER_RADIUS + 0.08 - space) * 24 - (wallGap < PLAYER_RADIUS ? 20 : 0);
    if (score > best) { best = score; x = px; z = pz; }
  }
  return { x, z, yaw: Math.atan2(x - cx, z - cz), pitch: -Math.atan2(0.66, Math.max(2, Math.hypot(cx - x, cz - z))) };
}

export function walkFov(aspect: number) {
  return Math.max(58, Math.min(84, 2 * Math.atan(0.79 / aspect) * 180 / Math.PI));
}

/** Velocity follows the thumb, with a shorter stop than start. */
export function approachVelocity(value: number, target: number, dt: number) {
  const next = target + (value - target) * Math.exp(-dt * (target ? 9 : 15));
  return !target && Math.abs(next) < 0.012 ? 0 : next;
}
