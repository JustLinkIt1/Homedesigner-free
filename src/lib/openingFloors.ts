// The floor under a doorway.
//
// A room's floor is drawn inside the room's own outline. Rooms found from the
// walls run to each wall's centre line, so two of them meet under a door. A
// room the user drew or traced along the inside faces of its walls stops
// short of that, and the strip under every opening had no floor at all: in 3D
// the lawn showed through the house wherever a wall was opened up.
//
// These patches cover that strip. They are DERIVED from the openings (like a
// bay's floor in lib/bayWindow.ts), never stored, and each takes the finish of
// the room on its own side of the wall, split down the wall's centre line: the
// same rule the automatic rooms already follow. Pure plan data, so
// tests/opening-floors.mjs can run it in plain Node.
import { isBay } from './bayWindow';
import { isFence } from './fence';
import { pointInPolygon } from './geometry';
import type { Opening, Point, Room, Wall } from '../types';

export interface OpeningFloor {
  /** Derived id, never stored. */
  id: string;
  /** The patch, a quad in plan space (cm). */
  points: Point[];
  /** The room whose floor finish the patch carries. */
  room: Room;
}

/** How far past the wall's face to look for the room on that side (cm): a
 *  traced room is rarely flush with the wall. */
const REACH = [5, 20, 40];
/** How far a patch runs past the wall's face into its room (cm), so no sliver
 *  of lawn is left between the two. */
const LAP = 3;

const NONE: OpeningFloor[] = [];

/** Floor patches for every opening of one storey that comes down to the floor. */
export function openingFloors(walls: Wall[], openings: Opening[], rooms: Room[]): OpeningFloor[] {
  const indoor = rooms.filter((r) => !r.outdoor && r.points.length >= 3);
  if (!indoor.length || !openings.length) return NONE;
  const byId = new Map(walls.map((w) => [w.id, w]));
  const out: OpeningFloor[] = [];
  for (const o of openings) {
    // A window with a sill has wall under it; a bay brings its own floor.
    if (o.sill > 0 || isBay(o)) continue;
    const wall = byId.get(o.wallId);
    if (!wall || isFence(wall)) continue;
    const dx = wall.end.x - wall.start.x;
    const dy = wall.end.y - wall.start.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;
    const ux = dx / len, uy = dy / len;
    const nx = -uy, ny = ux; // the wall's left normal: side +1
    const centre = o.offset * len;
    const from = Math.max(0, centre - o.width / 2);
    const to = Math.min(len, centre + o.width / 2);
    if (to - from < 1) continue;
    const half = wall.thickness / 2;
    const at = (along: number, across: number): Point => ({
      x: wall.start.x + ux * along + nx * across,
      y: wall.start.y + uy * along + ny * across,
    });
    const roomOn = (side: 1 | -1): Room | null => {
      for (const reach of REACH) {
        const probe = at(centre, side * (half + reach));
        const room = indoor.find((r) => pointInPolygon(probe, r.points));
        if (room) return room;
      }
      return null;
    };
    const left = roomOn(1);
    const right = roomOn(-1);
    if (!left && !right) continue;
    // Across the wall: out to the face, and a little into a room that is there.
    const edge = (side: 1 | -1, room: Room | null) => side * (half + (room ? LAP : 0));
    const quad = (a: number, b: number): Point[] => [at(from, a), at(to, a), at(to, b), at(from, b)];
    if (left && right && left.id !== right.id) {
      out.push({ id: `${o.id}:floor:l`, points: quad(0, edge(1, left)), room: left });
      out.push({ id: `${o.id}:floor:r`, points: quad(edge(-1, right), 0), room: right });
    } else {
      out.push({ id: `${o.id}:floor`, points: quad(edge(-1, right), edge(1, left)), room: (left ?? right) as Room });
    }
  }
  return out.length ? out : NONE;
}
