// "Paint the walls green" draws the design again from the start. What was moved,
// added or painted by hand in between must still be there afterwards, as long as
// the rooms and the furniture it was changed from are the same.
import type { FloorGeom, FurnitureItem, Room, Wall } from '../types';
import { blueprintToSnapshot } from '../lib/aiPlan';
import { planChanges, withPlanChanges } from '../lib/planChanges';
import { packPlan, unpackPlan } from '../lib/planLink';
import { parseSharedPlan } from '../lib/sharedPlan';

const near = (a: number, b: number) => Math.abs(a - b) < 1;
const sameTurn = (a: number, b: number) => { const d = (((a - b) % 360) + 360) % 360; return d < 1 || d > 359; };
const samePiece = (a: FurnitureItem, b: FurnitureItem) =>
  a.type === b.type && near(a.position.x, b.position.x) && near(a.position.y, b.position.y) && sameTurn(a.rotation, b.rotation) && a.color === b.color && a.worktop === b.worktop;
const samePieces = (a: FurnitureItem[], b: FurnitureItem[]) => a.length === b.length && a.every((f, i) => samePiece(f, b[i]));
const sameWalls = (a: Wall[], b: Wall[]) =>
  a.length === b.length && a.every((w, i) => near(w.start.x, b[i].start.x) && near(w.start.y, b[i].start.y) && near(w.end.x, b[i].end.x) && near(w.end.y, b[i].end.y));
const floorOf = (r: Room) => JSON.stringify([r.color, r.floorMaterial, r.texture?.src ?? '']);
const paintOf = (w: Wall) => JSON.stringify((w.faceFinishes ?? []).map((f) => [f.start.toFixed(3), f.end.toFixed(3), f.side, f.color, f.texture?.src ?? '']));

/** A plan as the window draws it: bare, and with everything chosen in it. */
async function drawn(packed: string) {
  const raw = await unpackPlan(packed);
  const shared = parseSharedPlan(raw);
  if (!raw || !shared) return null;
  const bare = blueprintToSnapshot(shared.blueprint, { allowPro: false });
  const chosen = withPlanChanges(bare, raw.changes);
  const floors = (snap: typeof bare): FloorGeom[] => snap.floors!.map((f) => snap.floorGeom![f.id]);
  return { blueprint: shared.blueprint, units: raw.units, bare: floors(bare), full: floors(chosen) };
}

/** The new floor with the hand changes in it; null when it is not clear where they belong. */
export function mergeFloor(was: FloorGeom, is: FloorGeom, fresh: FloorGeom): FloorGeom | null {
  if (!sameWalls(was.walls, is.walls) || !sameWalls(was.walls, fresh.walls) || was.rooms.length !== is.rooms.length || was.rooms.length !== fresh.rooms.length
    || !samePieces(was.furniture, fresh.furniture)) return null;
  // Changed here and not by the new design: keep it. Changed by both: the new design wins.
  const own = (a: string, b: string, c: string) => a !== b && a === c;
  return {
    ...fresh,
    furniture: is.furniture,
    rooms: fresh.rooms.map((r, i) => {
      const mine = is.rooms[i];
      return own(floorOf(was.rooms[i]), floorOf(mine), floorOf(r)) ? { ...r, color: mine.color, floorMaterial: mine.floorMaterial, texture: mine.texture } : r;
    }),
    walls: fresh.walls.map((w, i) => (own(paintOf(was.walls[i]), paintOf(is.walls[i]), paintOf(w)) ? { ...w, faceFinishes: is.walls[i].faceFinishes } : w)),
  };
}

const touched = (was: FloorGeom, is: FloorGeom) => !samePieces(was.furniture, is.furniture)
  || was.rooms.some((r, i) => !is.rooms[i] || floorOf(r) !== floorOf(is.rooms[i])) || was.walls.some((w, i) => !is.walls[i] || paintOf(w) !== paintOf(is.walls[i]));

/**
 * `original` is the design as it was answered, `now` how it stands on screen and
 * `next` the new answer. Gives the design to show, and whether changes were lost.
 */
export async function carryOver(original: string, now: FloorGeom[], next: string): Promise<{ packed: string; lost: boolean }> {
  try {
    const [was, fresh] = await Promise.all([drawn(original), drawn(next)]);
    if (!was || !fresh || !was.full.some((g, i) => now[i] && touched(g, now[i]))) return { packed: next, lost: false };
    if (was.full.length !== fresh.full.length || was.full.length !== now.length) return { packed: next, lost: true };
    const merged = fresh.full.map((g, i) => mergeFloor(was.full[i], now[i], g));
    if (merged.some((g) => !g)) return { packed: next, lost: true };
    const packed = await packPlan({ blueprint: fresh.blueprint, units: fresh.units, changes: planChanges(fresh.bare, merged as FloorGeom[]) ?? undefined });
    return { packed, lost: false };
  } catch { return { packed: next, lost: true }; }
}
