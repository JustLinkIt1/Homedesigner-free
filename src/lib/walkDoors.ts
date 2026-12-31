// "On walk through mode I should be able to walk up to a door and open or close
// it" (the Boss, 31 Dec 2026). Which doors can, how each one stands at the
// start of a walk, and which one is within reach. The plan itself never
// changes: a door goes back to how it is drawn when the walk ends.
import { create } from 'zustand';
import type { Opening, Room, Wall } from '../types';
import { exteriorSideAt } from './exteriorFaces';
import type { WalkWallSegment } from './walkNavigation';

const M = 0.01;
/** How far a door can be reached from (m), and a door you stand in stays as it is. */
const REACH = 2.1;
/** A leaf's own half thickness, with its handle (m). */
const LEAF_PAD = 0.04;

export interface WalkDoor extends WalkWallSegment {
  id: string;
  /** How the 3D view draws it before anyone touches it. */
  open: boolean;
}

/** A passage or an arch has no leaf; a window is not a door. */
export const hasLeaf = (o: Opening): boolean => o.type === 'door' && o.sill <= 1 && o.style !== 'passage' && o.style !== 'arch';

/** Indoor doors are drawn standing open, front, back and garage doors shut. */
export const drawnOpen = (o: Opening, exterior: boolean): boolean => {
  if (o.style === 'pocket' || o.style === 'bifold' || o.style === 'sliding') return true;
  return !exterior && (!o.style || o.style === 'single' || o.style === 'double');
};

export function walkDoors(walls: Wall[], openings: Opening[], rooms: Room[]): WalkDoor[] {
  const byId = new Map(walls.map((w) => [w.id, w]));
  return openings.flatMap((o) => {
    const wall = byId.get(o.wallId);
    if (!wall || !hasLeaf(o)) return [];
    const dx = wall.end.x - wall.start.x, dy = wall.end.y - wall.start.y;
    const len = Math.hypot(dx, dy);
    if (len < 1) return [];
    const at = (along: number) => ({ x: (wall.start.x + (dx / len) * along) * M, z: (wall.start.y + (dy / len) * along) * M });
    const a = at(o.offset * len - o.width / 2), b = at(o.offset * len + o.width / 2);
    return [{ id: o.id, ax: a.x, az: a.z, bx: b.x, bz: b.z, pad: LEAF_PAD, open: drawnOpen(o, exteriorSideAt(wall, rooms, o.offset) !== null) }];
  });
}

const nearest = (x: number, z: number, s: WalkWallSegment) => {
  const dx = s.bx - s.ax, dz = s.bz - s.az;
  const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1e-9)));
  return { x: s.ax + dx * t, z: s.az + dz * t };
};
export const crosses = (x: number, z: number, px: number, pz: number, s: WalkWallSegment) => {
  const side = (ax: number, az: number, bx: number, bz: number, cx: number, cz: number) => (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
  return side(x, z, px, pz, s.ax, s.az) * side(x, z, px, pz, s.bx, s.bz) < 0
    && side(s.ax, s.az, s.bx, s.bz, x, z) * side(s.ax, s.az, s.bx, s.bz, px, pz) < 0;
};

/** The door in front of the walker, in reach and not behind a wall. (fx, fz)
 *  is where they look, `clear` how close a leaf may shut beside them. */
export function doorInReach(x: number, z: number, fx: number, fz: number, doors: WalkDoor[], solids: WalkWallSegment[], isOpen: (d: WalkDoor) => boolean, clear: number): WalkDoor | null {
  let best: WalkDoor | null = null, score = Infinity;
  const fl = Math.hypot(fx, fz) || 1;
  for (const d of doors) {
    const p = nearest(x, z, d);
    const away = Math.hypot(p.x - x, p.z - z);
    if (away > REACH || (isOpen(d) && away < clear + d.pad)) continue;
    const mx = (d.ax + d.bx) / 2, mz = (d.az + d.bz) / 2, far = Math.hypot(mx - x, mz - z) || 1e-6;
    const facing = ((mx - x) * fx + (mz - z) * fz) / (far * fl);
    if (facing < 0.5) continue;
    if (solids.some((s) => crosses(x, z, mx, mz, s))) continue;
    const s = away + (1 - facing) * 1.5;
    if (s < score) { score = s; best = d; }
  }
  return best;
}

interface WalkDoorState {
  /** Doors someone opened or shut on this walk; the rest stand as drawn. */
  moved: Record<string, boolean>;
  /** `act`: a piece of furniture with moving parts (lib/motion), which moves itself. */
  near: { id: string; open: boolean; act?: () => void } | null;
  toggle: () => void;
  reset: () => void;
}
export const useWalkDoors = create<WalkDoorState>((set, get) => ({
  moved: {},
  near: null,
  toggle: () => {
    const { near, moved } = get();
    if (near?.act) near.act();
    else if (near) set({ moved: { ...moved, [near.id]: !near.open }, near: { ...near, open: !near.open } });
  },
  reset: () => set({ moved: {}, near: null }),
}));
