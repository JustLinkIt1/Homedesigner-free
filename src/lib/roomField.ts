// A small top-down map of one storey, used to shade its rooms (roomShade.ts).
//
// Phones run the 3D view without shadow maps or screen-space ambient occlusion,
// so an indoor wall met the ceiling and the next wall with no shade at all and
// the whole room read as one flat sheet. Everything needed to shade a room is
// in the plan, though: how far a spot is from the nearest wall (a 2D signed
// distance field, clamped) and how much window light reaches it, from where.
// This bakes both into one small texture on the CPU when the plan changes; the
// wall, floor and ceiling shaders then read it with a single texture fetch.
//
// Channels, 8 bits each:
//   R  distance to the nearest wall face, 0..FIELD_REACH metres
//   G  0 outdoors; inside a room 0.5 + 0.5 * how much daylight is there (0..1)
//   BA direction that daylight travels, as long as it is strong and one-sided
//      (between two windows it shrinks), stored as v * 0.5 + 0.5
// Pure plan data, so tests/room-field.mjs runs it in plain Node.
import { bayParts, isBay } from './bayWindow';
import { isFence, isHalfWall } from './fence';
import { pointInPolygon } from './geometry';
import { openingFloors } from './openingFloors';
import type { Opening, Room, Wall } from '../types';

const M = 0.01; // cm -> m
/** Distances are stored up to this many metres; further away is "in the open". */
export const FIELD_REACH = 1.2;
/** Metres kept round the building, so its outside walls have a field too. */
const MARGIN = FIELD_REACH + 0.2;
/** Field texel, metres. The distance is smooth, so this stays sharp filtered. */
const TEXEL = 0.08;
const MAX_SIDE = 320;
/** Daylight is worked out on this many times fewer texels a side: it only varies
 *  over a room, and each sample tests every wall between it and every window. */
const LIGHT_STEP = 3;
/** Irradiance (window m² over m²) at which a spot counts as half lit. */
const HALF_LIT = 0.055;

export interface RoomField {
  data: Uint8Array<ArrayBuffer>;
  width: number;
  height: number;
  /** World x/z (metres) of the texture's first corner, and its size in metres. */
  x: number;
  z: number;
  w: number;
  d: number;
}

interface Slab { ax: number; az: number; ux: number; uz: number; len: number; half: number }
interface Pane { x: number; z: number; ux: number; uz: number; nx: number; nz: number; w: number; area: number }

/** Openings people and light pass through at floor level. A bay is open to the
 *  floor as well: the room runs out into it. */
const isPassage = (o: Opening) => isBay(o) || (o.type === 'door' && o.sill <= 5);
const isGlazed = (o: Opening) => o.type === 'window' || o.style === 'sliding';

/** Wall pieces between passages, in metres. */
function slabs(walls: Wall[], openings: Opening[]): Slab[] {
  const out: Slab[] = [];
  for (const w of walls) {
    // A fence or a half wall does not close a room off from the ceiling light.
    if (isFence(w) || isHalfWall(w)) continue;
    const dx = (w.end.x - w.start.x) * M;
    const dz = (w.end.y - w.start.y) * M;
    const len = Math.hypot(dx, dz);
    if (len < 1e-3) continue;
    const ux = dx / len, uz = dz / len;
    const half = (w.thickness * M) / 2;
    const gaps = openings
      .filter((o) => o.wallId === w.id && isPassage(o))
      .map((o): [number, number] => [o.offset * len - (o.width * M) / 2, o.offset * len + (o.width * M) / 2])
      .sort((a, b) => a[0] - b[0]);
    // Walls run on by half a thickness, as they are drawn, so corners close.
    let from = -half;
    const piece = (a: number, b: number) => {
      if (b - a > 0.01) out.push({ ax: w.start.x * M + ux * a, az: w.start.y * M + uz * a, ux, uz, len: b - a, half });
    };
    for (const [a, b] of gaps) {
      piece(from, a);
      from = Math.max(from, b);
    }
    piece(from, len + half);
  }
  return out;
}

/** Windows and glass doors in outside walls, facing into their room. */
function panes(walls: Wall[], openings: Opening[], rooms: Room[]): Pane[] {
  const byId = new Map(walls.map((w) => [w.id, w]));
  const inRoom = (x: number, z: number) => rooms.some((r) => pointInPolygon({ x: x / M, y: z / M }, r.points));
  const out: Pane[] = [];
  for (const o of openings) {
    const w = byId.get(o.wallId);
    if (!w || !isGlazed(o)) continue;
    const dx = (w.end.x - w.start.x) * M;
    const dz = (w.end.y - w.start.y) * M;
    const len = Math.hypot(dx, dz);
    if (len < 1e-3) continue;
    const ux = dx / len, uz = dz / len;
    const x = w.start.x * M + dx * o.offset;
    const z = w.start.y * M + dz * o.offset;
    const step = (w.thickness * M) / 2 + 0.12;
    const left = inRoom(x - uz * step, z + ux * step);
    const right = inRoom(x + uz * step, z - ux * step);
    if (left === right) continue; // an inside window, or a wall with no room beside it
    const s = left ? 1 : -1;
    const off = (w.thickness * M) / 2 + 0.02;
    out.push({
      x: x - uz * s * off, z: z + ux * s * off, ux, uz, nx: -uz * s, nz: ux * s,
      w: o.width * M, area: o.width * M * Math.min(2.4, o.height * M),
    });
  }
  return out;
}

/** A room's daylight as a whole: the direction it travels (x, z) and how much of
 *  it there is (0..1), averaged over the room. `points` in plan cm. */
export function roomDaylight(f: RoomField, points: { x: number; y: number }[]): [number, number, number] {
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  let n = 0, dx = 0, dz = 0, lit = 0;
  for (let a = 1; a < 10; a++) {
    for (let b = 1; b < 10; b++) {
      const p = { x: x0 + ((x1 - x0) * a) / 10, y: y0 + ((y1 - y0) * b) / 10 };
      if (!pointInPolygon(p, points)) continue;
      const i = Math.floor(((p.x * M - f.x) / f.w) * f.width), j = Math.floor(((p.y * M - f.z) / f.d) * f.height);
      if (i < 0 || j < 0 || i >= f.width || j >= f.height) continue;
      const k = (j * f.width + i) * 4;
      dx += f.data[k + 2] / 127.5 - 1;
      dz += f.data[k + 3] / 127.5 - 1;
      lit += Math.max(0, f.data[k + 1] / 127.5 - 1);
      n++;
    }
  }
  return n ? [dx / n, dz / n, lit / n] : [0, 0, 0];
}

/** The way daylight travels at a spot (world metres): x, z, as long as it is
 *  strong and one-sided. */
export function daylightAt(f: RoomField, x: number, z: number): [number, number] {
  const i = Math.floor(((x - f.x) / f.w) * f.width), j = Math.floor(((z - f.z) / f.d) * f.height);
  if (i < 0 || j < 0 || i >= f.width || j >= f.height) return [0, 0];
  const k = (j * f.width + i) * 4;
  return [f.data[k + 2] / 127.5 - 1, f.data[k + 3] / 127.5 - 1];
}

/** Whether a spot (world metres) lies inside a room. */
export function inRoom(f: RoomField, x: number, z: number): boolean {
  const i = Math.floor(((x - f.x) / f.w) * f.width);
  const j = Math.floor(((z - f.z) / f.d) * f.height);
  return i >= 0 && j >= 0 && i < f.width && j < f.height && f.data[(j * f.width + i) * 4 + 1] > 100;
}

/** How far (metres, up to `max`) one can go from a spot in a direction before a
 *  wall is in the way. */
export function clearRun(f: RoomField, x: number, z: number, dx: number, dz: number, max: number): number {
  for (let t = 0; t < max; t += 0.08) {
    const i = Math.floor(((x + dx * t - f.x) / f.w) * f.width);
    const j = Math.floor(((z + dz * t - f.z) / f.d) * f.height);
    if (i < 0 || j < 0 || i >= f.width || j >= f.height) return max;
    if (f.data[(j * f.width + i) * 4] * (FIELD_REACH / 255) < 0.05) return Math.max(0, t - 0.08);
  }
  return max;
}

/** Whether the straight line between two spots is cut by a wall piece. */
function blocked(x0: number, z0: number, x1: number, z1: number, list: Slab[]): boolean {
  const rx = x1 - x0, rz = z1 - z0;
  for (const s of list) {
    const det = rx * s.uz - rz * s.ux;
    if (Math.abs(det) < 1e-9) continue;
    const qx = s.ax - x0, qz = s.az - z0;
    const t = (qx * s.uz - qz * s.ux) / det; // along the line
    if (t <= 0 || t >= 1) continue;
    const u = (qx * rz - qz * rx) / det; // along the wall
    if (u >= 0 && u <= s.len) return true;
  }
  return false;
}

/** The same items in the same order. The store hands out new arrays on every
 *  edit, but an item that did not change stays the same object. */
export const sameItems = <T>(a: readonly T[], b: readonly T[]): boolean =>
  a === b || (a.length === b.length && a.every((v, i) => v === b[i]));

let last: { walls: Wall[]; openings: Opening[]; rooms: Room[]; field: RoomField | null }[] = [];
/** The storey's map, or null when it has no walls to shade by. Kept for the last
 *  few storeys: the floor above asks for it too, to shade its underside. Moving
 *  a chair must not bake it again, so the walls, openings and rooms themselves
 *  are compared, not the lists they come in. */
export function roomField(walls: Wall[], openings: Opening[], rooms: Room[]): RoomField | null {
  const hit = last.find((e) => sameItems(e.walls, walls) && sameItems(e.openings, openings) && sameItems(e.rooms, rooms));
  if (hit) return hit.field;
  const field = bakeRoomField(walls, openings, rooms);
  last = [{ walls, openings, rooms, field }, ...last].slice(0, 6);
  return field;
}

export function bakeRoomField(walls: Wall[], openings: Opening[], allRooms: Room[]): RoomField | null {
  const list = slabs(walls, openings);
  if (!list.length) return null;
  const rooms = allRooms.filter((r) => !r.outdoor && r.points.length >= 3);
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const s of list) {
    for (const t of [0, s.len]) {
      const px = s.ax + s.ux * t, pz = s.az + s.uz * t;
      x0 = Math.min(x0, px); x1 = Math.max(x1, px); z0 = Math.min(z0, pz); z1 = Math.max(z1, pz);
    }
  }
  x0 -= MARGIN; z0 -= MARGIN; x1 += MARGIN; z1 += MARGIN;
  // The floor of a bay window and the strip under a doorway belong to no stored
  // room, but they are indoors all the same.
  const bays = bayParts(walls, openings, rooms).floors.map((f) => f.points);
  const indoors = [...rooms.map((r) => r.points), ...bays, ...openingFloors(walls, openings, rooms).map((f) => f.points)];
  const texel = Math.max(TEXEL, (x1 - x0) / MAX_SIDE, (z1 - z0) / MAX_SIDE);
  const width = Math.max(4, Math.ceil((x1 - x0) / texel));
  const height = Math.max(4, Math.ceil((z1 - z0) / texel));
  const at = (i: number, from: number) => from + (i + 0.5) * texel;

  // Distance to the nearest wall face: each piece only touches the texels in reach.
  const distance = new Float32Array(width * height).fill(FIELD_REACH);
  for (const s of list) {
    const ex = s.ax + s.ux * s.len, ez = s.az + s.uz * s.len;
    const pad = FIELD_REACH + s.half;
    const i0 = Math.max(0, Math.floor((Math.min(s.ax, ex) - pad - x0) / texel));
    const i1 = Math.min(width - 1, Math.ceil((Math.max(s.ax, ex) + pad - x0) / texel));
    const j0 = Math.max(0, Math.floor((Math.min(s.az, ez) - pad - z0) / texel));
    const j1 = Math.min(height - 1, Math.ceil((Math.max(s.az, ez) + pad - z0) / texel));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const px = at(i, x0) - s.ax, pz = at(j, z0) - s.az;
        const along = px * s.ux + pz * s.uz;
        const across = Math.max(0, Math.abs(pz * s.ux - px * s.uz) - s.half);
        const past = along < 0 ? -along : along > s.len ? along - s.len : 0;
        const d = past ? Math.hypot(past, across) : across;
        const k = j * width + i;
        if (d < distance[k]) distance[k] = d;
      }
    }
  }

  // Daylight, coarse: each window is three small emitters, so a door jamb casts
  // a soft edge rather than a line.
  const lw = Math.ceil(width / LIGHT_STEP) + 1;
  const lh = Math.ceil(height / LIGHT_STEP) + 1;
  const fx = new Float32Array(lw * lh), fz = new Float32Array(lw * lh), fl = new Float32Array(lw * lh);
  const known = new Uint8Array(lw * lh);
  const windows = panes(walls, openings, rooms);
  const lightAt = (i: number, from: number) => from + (i * LIGHT_STEP + 0.5) * texel;
  if (windows.length) {
    for (let j = 0; j < lh; j++) {
      for (let i = 0; i < lw; i++) {
        const px = lightAt(i, x0), pz = lightAt(j, z0);
        if (!rooms.some((r) => pointInPolygon({ x: px / M, y: pz / M }, r.points))) continue;
        const near = Math.min(height - 1, j * LIGHT_STEP) * width + Math.min(width - 1, i * LIGHT_STEP);
        if (distance[near] < 0.02) continue; // in the wall itself
        let vx = 0, vz = 0, sum = 0;
        for (const p of windows) {
          for (const o of [-0.33, 0, 0.33]) {
            const sx = p.x + p.ux * p.w * o, sz = p.z + p.uz * p.w * o;
            const dx = px - sx, dz = pz - sz;
            const cos = dx * p.nx + dz * p.nz;
            if (cos <= 0) continue;
            const r2 = dx * dx + dz * dz;
            const e = ((p.area / 3) * (cos / Math.sqrt(r2 + 1e-6))) / (Math.PI * r2 + p.area);
            if (e < 0.002 || blocked(sx, sz, px, pz, list)) continue;
            const l = Math.sqrt(r2) || 1;
            vx += (dx / l) * e; vz += (dz / l) * e; sum += e;
          }
        }
        const k = j * lw + i;
        fx[k] = vx / (sum + HALF_LIT);
        fz[k] = vz / (sum + HALF_LIT);
        fl[k] = sum / (sum + HALF_LIT);
        known[k] = 1;
      }
    }
    // Cells in a wall or outdoors take their neighbours' light, so nothing dark
    // bleeds into the floor beside a wall when the map is smoothed below.
    // One pass further where a bay runs out past the wall.
    for (let pass = 0; pass < (bays.length ? 3 : 2); pass++) {
      const seen = known.slice();
      for (let j = 0; j < lh; j++) {
        for (let i = 0; i < lw; i++) {
          const k = j * lw + i;
          if (seen[k]) continue;
          let n = 0, sx = 0, sz = 0, sl = 0;
          for (let b = Math.max(0, j - 1); b <= Math.min(lh - 1, j + 1); b++) {
            for (let a = Math.max(0, i - 1); a <= Math.min(lw - 1, i + 1); a++) {
              const q = b * lw + a;
              if (seen[q]) { n++; sx += fx[q]; sz += fz[q]; sl += fl[q]; }
            }
          }
          if (n) { fx[k] = sx / n; fz[k] = sz / n; fl[k] = sl / n; known[k] = 1; }
        }
      }
    }
  }

  const data = new Uint8Array(new ArrayBuffer(width * height * 4));
  const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
  const inside = new Uint8Array(width * height);
  // Row by row between the outline's crossings, rather than testing every texel.
  for (const pts of indoors) {
    for (let j = 0; j < height; j++) {
      const pz = at(j, z0) / M;
      const cuts: number[] = [];
      for (let n = 0, m = pts.length - 1; n < pts.length; m = n++) {
        const a = pts[n], b = pts[m];
        if (a.y > pz !== b.y > pz) cuts.push(((b.x - a.x) * (pz - a.y)) / (b.y - a.y) + a.x);
      }
      cuts.sort((a, b) => a - b);
      for (let n = 0; n + 1 < cuts.length; n += 2) {
        const i0 = Math.max(0, Math.ceil((cuts[n] * M - x0) / texel - 0.5));
        const i1 = Math.min(width - 1, Math.floor((cuts[n + 1] * M - x0) / texel - 0.5));
        for (let i = i0; i <= i1; i++) inside[j * width + i] = 1;
      }
    }
  }
  // Quadratic B-spline up from the coarse daylight: plain linear steps showed as
  // faint upright stripes on a pale wall.
  const spline = (g: number, n: number) => {
    const c = Math.round(g), t = g - c;
    const clamp = (v: number) => Math.max(0, Math.min(n - 1, v));
    return { at: [clamp(c - 1), clamp(c), clamp(c + 1)], w: [0.5 * (0.5 - t) ** 2, 0.75 - t * t, 0.5 * (0.5 + t) ** 2] };
  };
  const cols = Array.from({ length: width }, (_, i) => spline(i / LIGHT_STEP, lw));
  for (let j = 0; j < height; j++) {
    const v = spline(j / LIGHT_STEP, lh);
    for (let i = 0; i < width; i++) {
      const u = cols[i];
      const k = j * width + i;
      const mix = (f: Float32Array) => {
        let sum = 0;
        for (let b = 0; b < 3; b++) for (let a = 0; a < 3; a++) sum += f[v.at[b] * lw + u.at[a]] * v.w[b] * u.w[a];
        return sum;
      };
      data[k * 4] = byte(distance[k] / FIELD_REACH);
      if (!inside[k]) { data[k * 4 + 2] = data[k * 4 + 3] = 128; continue; }
      data[k * 4 + 1] = byte(0.5 + 0.5 * mix(fl));
      data[k * 4 + 2] = byte(mix(fx) * 0.5 + 0.5);
      data[k * 4 + 3] = byte(mix(fz) * 0.5 + 0.5);
    }
  }
  return { data, width, height, x: x0, z: z0, w: width * texel, d: height * texel };
}
