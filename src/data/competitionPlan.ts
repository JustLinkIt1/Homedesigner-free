// The starter home of the design competition (lib/competition.ts): a 12 x 9 m
// single-storey house with its walls, doors and windows in place and nothing
// else. Entrants finish the rooms and furnish it. It is not in SAMPLES, so it
// only shows while a competition runs.
//
// Plan (cm, y down), outline 1200 x 900:
//   living 700 x 520 (top left) | bedroom 1 500 x 380 (top right)
//   kitchen 450 x 380 (bottom left), hall 250 x 380 beside it, front door south
//   bathroom 500 x 240 (right, middle) | bedroom 2 500 x 280 (bottom right)
import type { GeomSnapshot } from '../store/designStore';
import type { Opening, OpeningStyle, Room, Wall } from '../types';
import { DEFAULT_WALL_THICKNESS } from './furnitureCatalog';

export const COMPETITION_PLAN_NAME = 'Competition home';

type XY = [number, number];

export function buildCompetitionPlan(): GeomSnapshot {
  const walls: Wall[] = [];
  const openings: Opening[] = [];
  const wall = (id: string, a: XY, b: XY): string => {
    walls.push({ id: `cw_${id}`, start: { x: a[0], y: a[1] }, end: { x: b[0], y: b[1] }, thickness: DEFAULT_WALL_THICKNESS, height: 275, color: '#f1ece3' });
    return `cw_${id}`;
  };
  const hole = (wallId: string, type: 'door' | 'window', offset: number, width: number, height: number, sill: number, style?: OpeningStyle) => {
    openings.push({ id: `co_${openings.length}`, wallId, type, offset, width, height, sill, ...(style ? { style } : {}) });
  };
  const door = (wallId: string, offset: number, width = 90) => hole(wallId, 'door', offset, width, 210, 0);
  const passage = (wallId: string, offset: number, width: number) => hole(wallId, 'door', offset, width, 215, 0, 'passage');
  const windowAt = (wallId: string, offset: number, width: number, height = 130, sill = 90) => hole(wallId, 'window', offset, width, height, sill);

  // Outside walls, clockwise from the top left, cut where an inner wall meets them.
  const n1 = wall('n1', [0, 0], [700, 0]);
  const n2 = wall('n2', [700, 0], [1200, 0]);
  const e1 = wall('e1', [1200, 0], [1200, 380]);
  const e2 = wall('e2', [1200, 380], [1200, 620]);
  const e3 = wall('e3', [1200, 620], [1200, 900]);
  const s1 = wall('s1', [1200, 900], [700, 900]);
  const s2 = wall('s2', [700, 900], [450, 900]);
  const s3 = wall('s3', [450, 900], [0, 900]);
  const w1 = wall('w1', [0, 900], [0, 520]);
  const w2 = wall('w2', [0, 520], [0, 0]);
  // Inner walls.
  const i1 = wall('i1', [700, 0], [700, 380]); // living | bedroom 1
  wall('i2', [700, 380], [700, 520]); // living | bathroom
  const i3 = wall('i3', [700, 520], [700, 620]); // hall | bathroom
  const i4 = wall('i4', [700, 620], [700, 900]); // hall | bedroom 2
  const i5 = wall('i5', [0, 520], [450, 520]); // kitchen | living
  const i6 = wall('i6', [450, 520], [700, 520]); // hall | living
  const i7 = wall('i7', [450, 520], [450, 900]); // kitchen | hall
  wall('i8', [700, 380], [1200, 380]); // bedroom 1 | bathroom
  wall('i9', [700, 620], [1200, 620]); // bathroom | bedroom 2

  // Doors: the front door, one into every room, two open doorways off the living room.
  hole(s2, 'door', 0.5, 100, 210, 0);
  door(i1, 0.72);
  door(i3, 0.5, 80);
  door(i4, 0.3);
  door(i7, 0.6);
  passage(i5, 0.55, 220);
  passage(i6, 0.5, 120);
  // Windows.
  windowAt(n1, 0.28, 200, 150, 70);
  windowAt(n1, 0.74, 200, 150, 70);
  windowAt(w2, 0.5, 180, 150, 70);
  windowAt(w1, 0.5, 140);
  windowAt(s3, 0.5, 140);
  windowAt(n2, 0.5, 160);
  windowAt(e1, 0.5, 140);
  windowAt(e2, 0.5, 70, 80, 130);
  windowAt(e3, 0.5, 140);
  windowAt(s1, 0.5, 160);

  // Bare floors: picking them is part of the job.
  const room = (id: string, name: string, pts: XY[]): Room => ({
    id: `cr_${id}`, name, points: pts.map(([x, y]) => ({ x, y })), floorMaterial: 'concrete', color: '#c9c7c2', auto: false,
  });
  const rooms: Room[] = [
    room('living', 'Living Room', [[0, 0], [700, 0], [700, 520], [0, 520]]),
    room('kitchen', 'Kitchen', [[0, 520], [450, 520], [450, 900], [0, 900]]),
    room('hall', 'Hallway', [[450, 520], [700, 520], [700, 900], [450, 900]]),
    room('bed1', 'Bedroom', [[700, 0], [1200, 0], [1200, 380], [700, 380]]),
    room('bath', 'Bathroom', [[700, 380], [1200, 380], [1200, 620], [700, 620]]),
    room('bed2', 'Bedroom', [[700, 620], [1200, 620], [1200, 900], [700, 900]]),
  ];
  return { walls, rooms, furniture: [], openings, background: null, projectName: COMPETITION_PLAN_NAME };
}
