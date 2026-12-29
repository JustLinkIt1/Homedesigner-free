/**
 * From what the assistant writes to exact geometry.
 *
 * Two ways in, because people arrive with two different things:
 * - an idea ("a two-bedroom cottage"): the assistant divides a rectangle into
 *   rows and columns, and the app's own plan builder (design-sync/ai-plan.ts)
 *   turns that into walls that cannot overlap or leave gaps;
 * - a plan they already have: the assistant reads each room's place and size
 *   off the drawing, and `measuredPlan` below straightens those readings into
 *   rooms that share walls.
 *
 * Pure: no network, no storage.
 */
import {
  clashes, compilePlan, doorBetween, doorRun, GRID, MIN_SIDE, NO_WINDOW, PLAN_ROOM_TYPES, PUBLIC_ORDER, sharedWall, SMALL_WINDOW,
  type Blueprint, type BlueprintFloor, type BlueprintOpening, type BlueprintRoom, type PlanRoomType,
} from '../../design-sync/src/ai-plan';

export type Units = 'metric' | 'imperial';
type AnyPlan = Omit<Blueprint, 'source'> & { source: Blueprint['source'] | null };
export interface Drawn { plan: AnyPlan; units: Units; remarks: string[] }

/** Something the assistant can fix by sending a corrected plan. */
export class PlanProblem extends Error {}
const problem = (message: string) => new PlanProblem(message);

export const unitsOf = (value: unknown): Units => (value === 'imperial' ? 'imperial' : 'metric');

// ------------------------------------------------------------ a plan from an idea

export function designedPlan(input: Record<string, unknown>): Drawn {
  const width = Number(input.width_m);
  const depth = Number(input.depth_m);
  if (!(width >= 3 && width <= 40 && depth >= 3 && depth <= 40)) throw problem('width_m and depth_m must each be between 3 and 40 metres.');
  const storeys = Array.isArray(input.floors) ? input.floors.length : 0;
  if (storeys < 1 || storeys > 3) throw problem('Give one, two or three floors.');
  try {
    const plan = compilePlan(input, {
      storeys, bedrooms: 0, bathrooms: 1, areaSqm: width * depth * storeys,
      furnished: input.furnished !== false, garage: false, wishes: '',
    }, true);
    return { plan, units: unitsOf(input.units), remarks: [] };
  } catch (error) {
    // compilePlan's own message is written for people who paid for a plan.
    // Its cause says what is wrong with this one.
    let cause: unknown = error;
    while (cause instanceof Error && cause.cause !== undefined) cause = cause.cause;
    throw problem(`This layout does not work: ${cause instanceof Error ? cause.message : String(cause)}.`);
  }
}

// ------------------------------------------------------ a plan someone already has

/** Two readings closer than this are the same wall. Plans are often read as
 *  inside sizes, which leaves the thickness of a wall between neighbours. */
const SAME_WALL_CM = 32;
const SMALLEST_SIDE = 60;
const MAX_ROOMS = 30;
type Side = 'top' | 'bottom' | 'left' | 'right';
const SIDES: Side[] = ['bottom', 'left', 'right', 'top'];

function straighten(values: number[]): (value: number) => number {
  const sorted = [...new Set(values)].sort((a, b) => a - b);
  const groups: number[][] = [];
  for (const value of sorted) {
    const group = groups[groups.length - 1];
    if (group && value - group[0] <= SAME_WALL_CM) group.push(value);
    else groups.push([value]);
  }
  const at = new Map<number, number>();
  for (const group of groups) {
    const middle = Math.round((group[0] + group[group.length - 1]) / 2 / GRID) * GRID;
    for (const value of group) at.set(value, middle);
  }
  return (value) => at.get(value)!;
}

export const finite = (value: unknown, name: string, low: number, high: number): number => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < low || value > high) {
    throw problem(`${name} must be a number of metres between ${low} and ${high}.`);
  }
  return value;
};

/** The stretches of one side of a room that no other room touches. */
function openRuns(room: BlueprintRoom, side: Side, rooms: BlueprintRoom[]): [number, number][] {
  const vertical = side === 'left' || side === 'right';
  const at = side === 'left' ? room.x : side === 'right' ? room.x + room.w : side === 'top' ? room.y : room.y + room.h;
  let runs: [number, number][] = [vertical ? [room.y, room.y + room.h] : [room.x, room.x + room.w]];
  for (const other of rooms) {
    if (other === room) continue;
    const touches = vertical ? other.x === at || other.x + other.w === at : other.y === at || other.y + other.h === at;
    if (!touches) continue;
    const [from, to] = vertical ? [other.y, other.y + other.h] : [other.x, other.x + other.w];
    runs = runs.flatMap(([a, b]) => (to <= a || from >= b ? [[a, b]] : [[a, from], [to, b]]) as [number, number][])
      .filter(([a, b]) => b - a >= 60);
  }
  return runs;
}

const longest = (runs: [number, number][]) => runs.reduce<[number, number] | null>((best, run) => (!best || run[1] - run[0] > best[1] - best[0] ? run : best), null);

function outsideOpening(room: BlueprintRoom, side: Side, centre: number, width: number, kind: BlueprintOpening['kind']): BlueprintOpening {
  const vertical = side === 'left' || side === 'right';
  const along = Math.round(centre / GRID) * GRID;
  const at = side === 'left' ? room.x : side === 'right' ? room.x + room.w : side === 'top' ? room.y : room.y + room.h;
  return { kind, vertical, width, rooms: [room.id], x: vertical ? at : along, y: vertical ? along : at };
}

function windowsOn(room: BlueprintRoom, side: Side, rooms: BlueprintRoom[], openings: BlueprintOpening[]): boolean {
  const run = longest(openRuns(room, side, rooms));
  if (!run) return false;
  const length = run[1] - run[0];
  const small = SMALL_WINDOW.has(room.type);
  const tries = small ? [{ at: [0.5], size: 60 }, { at: [0.25], size: 60 }] : [
    ...(length >= 520 ? [{ at: [0.28, 0.72], size: 140 }] : []),
    { at: [0.5], size: Math.min(180, Math.floor((length - 100) / 10) * 10) },
    { at: [0.3], size: 100 }, { at: [0.7], size: 100 }, { at: [0.5], size: 60 },
  ];
  for (const { at, size } of tries) {
    if (size < 60) continue;
    const centres = at.map((share) => run[0] + length * share);
    if (centres.some((c) => c - size / 2 < run[0] + 20 || c + size / 2 > run[1] - 20)) continue;
    const made = centres.map((c) => outsideOpening(room, side, c, size, small ? 'small_window' : 'window'));
    if (made.some((o) => clashes(o, openings))) continue;
    openings.push(...made);
    return true;
  }
  return false;
}

interface RoomIn { id: string; type: PlanRoomType; name: string; x: number; y: number; r: number; b: number }

function readRooms(value: unknown, level: number, ids: Set<string>): RoomIn[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_ROOMS) throw problem(`Floor ${level + 1} needs between 1 and ${MAX_ROOMS} rooms.`);
  return value.map((entry) => {
    const row = (entry ?? {}) as Record<string, unknown>;
    if (typeof row.id !== 'string' || !/^[a-z0-9_]{1,12}$/.test(row.id)) throw problem('Every room needs an id of up to 12 small letters, digits or underscores.');
    if (ids.has(row.id)) throw problem(`The room id ${row.id} is used twice.`);
    ids.add(row.id);
    const type = row.type as PlanRoomType;
    if (!PLAN_ROOM_TYPES.includes(type)) throw problem(`Room ${row.id} has an unknown type. Use one of: ${PLAN_ROOM_TYPES.join(', ')}.`);
    // eslint-disable-next-line no-control-regex
    const name = (typeof row.name === 'string' ? row.name : '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 30) || type.replace('_', ' ');
    const x = finite(row.x, `x of ${row.id}`, -60, 60) * 100;
    const y = finite(row.y, `y of ${row.id}`, -60, 60) * 100;
    return {
      id: row.id, type, name, x, y,
      r: x + finite(row.width, `width of ${row.id}`, 0.6, 40) * 100,
      b: y + finite(row.depth, `depth of ${row.id}`, 0.6, 40) * 100,
    };
  });
}

function connect(rooms: BlueprintRoom[], wanted: unknown, start: BlueprintRoom, openings: BlueprintOpening[], remarks: string[]): void {
  const byId = new Map(rooms.map((room) => [room.id, room]));
  const links = new Map(rooms.map((room) => [room.id, new Set<string>()]));
  const link = (a: BlueprintRoom, b: BlueprintRoom, kind: 'door' | 'open'): boolean => {
    if (links.get(a.id)!.has(b.id)) return true;
    const door = doorBetween(a, b, kind);
    if (!door) return false;
    openings.push(door);
    links.get(a.id)!.add(b.id);
    links.get(b.id)!.add(a.id);
    return true;
  };
  for (const entry of Array.isArray(wanted) ? wanted.slice(0, 80) : []) {
    const door = (entry ?? {}) as Record<string, unknown>;
    const a = byId.get(String(door.a));
    const b = byId.get(String(door.b));
    if (!a || !b || a === b) continue;
    if (!link(a, b, door.kind === 'open' ? 'open' : 'door')) remarks.push(`No door between ${a.name} and ${b.name}: they do not share enough wall.`);
  }
  // Nothing may be sealed off. Where the drawing's doors leave a room out of
  // reach, it is joined to the most public room beside it, and that is said.
  const reached = new Set([start.id]);
  const spread = () => {
    const queue = [...reached];
    while (queue.length) for (const next of links.get(queue.pop()!)!) if (!reached.has(next)) { reached.add(next); queue.push(next); }
  };
  spread();
  for (let guard = 0; guard < rooms.length; guard += 1) {
    let best: { from: BlueprintRoom; to: BlueprintRoom; score: number } | null = null;
    for (const to of rooms) {
      if (reached.has(to.id) || to.type === 'garage') continue;
      for (const from of rooms) {
        if (!reached.has(from.id) || from.type === 'garage') continue;
        const wall = sharedWall(from, to);
        if (!wall || wall.to - wall.from < doorRun(90)) continue;
        const score = PUBLIC_ORDER.indexOf(from.type) * 10_000 - (wall.to - wall.from);
        if (!best || score < best.score) best = { from, to, score };
      }
    }
    if (!best || !link(best.from, best.to, 'door')) break;
    remarks.push(`Added a door between ${best.from.name} and ${best.to.name}, because nothing led there.`);
    spread();
  }
  for (const room of rooms) if (!reached.has(room.id) && room.type !== 'garage') remarks.push(`${room.name} has no way in: check where it touches the other rooms.`);
}

export function measuredPlan(input: Record<string, unknown>): Drawn {
  if (!Array.isArray(input.floors) || input.floors.length < 1 || input.floors.length > 3) throw problem('Give one, two or three floors.');
  const remarks: string[] = [];
  const ids = new Set<string>();
  const read = input.floors.map((floor, level) => readRooms((floor as Record<string, unknown> | null)?.rooms, level, ids));
  // One grid for the whole house, so that upper walls stand on lower ones.
  const everyRoom = read.flat();
  const sx = straighten(everyRoom.flatMap((r) => [r.x, r.r]));
  const sy = straighten(everyRoom.flatMap((r) => [r.y, r.b]));
  const left = Math.min(...everyRoom.map((r) => sx(r.x)));
  const top = Math.min(...everyRoom.map((r) => sy(r.y)));
  const widthCm = Math.max(...everyRoom.map((r) => sx(r.r))) - left;
  const depthCm = Math.max(...everyRoom.map((r) => sy(r.b))) - top;
  if (widthCm < 150 || depthCm < 150 || widthCm > 6000 || depthCm > 6000) throw problem('The whole plan must be between 1.5 and 60 metres each way. Check the scale.');

  const floors: BlueprintFloor[] = read.map((list, level) => {
    const source = input.floors as Record<string, unknown>[];
    const rooms: BlueprintRoom[] = list.map((r) => ({
      id: r.id, type: r.type, name: r.name, x: sx(r.x) - left, y: sy(r.y) - top, w: sx(r.r) - sx(r.x), h: sy(r.b) - sy(r.y),
    }));
    for (const room of rooms) {
      if (Math.min(room.w, room.h) < SMALLEST_SIDE) throw problem(`${room.name} (${room.id}) is less than 0.6 m wide. Check its size.`);
      if (Math.min(room.w, room.h) < MIN_SIDE[room.type] * 0.6) remarks.push(`${room.name} looks very small for a ${room.type.replace('_', ' ')}. Check the scale of the drawing.`);
    }
    for (let i = 0; i < rooms.length; i += 1) {
      for (let j = i + 1; j < rooms.length; j += 1) {
        const [a, b] = [rooms[i], rooms[j]];
        const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        if (w > 0 && h > 0) throw problem(`${a.name} (${a.id}) and ${b.name} (${b.id}) overlap by ${(w / 100).toFixed(2)} x ${(h / 100).toFixed(2)} m. Correct their positions. Split an L-shaped room into two rooms joined by an "open" door.`);
      }
    }
    const openings: BlueprintOpening[] = [];
    const rank = (room: BlueprintRoom) => PUBLIC_ORDER.indexOf(room.type);
    let start: BlueprintRoom;
    if (level === 0) {
      const wayIn = (input.entrance ?? {}) as Record<string, unknown>;
      const fits = (room: BlueprintRoom) => SIDES
        .map((side) => ({ side, run: longest(openRuns(room, side, rooms)) }))
        .filter((option) => option.run && option.run[1] - option.run[0] >= doorRun(90));
      const named = rooms.find((room) => room.id === wayIn.room && fits(room).length > 0);
      if (typeof wayIn.room === 'string' && !named) remarks.push('The front door was moved: the room given for it has no free outside wall.');
      const found = named ?? rooms.filter((room) => room.type !== 'garage' && fits(room).length > 0).sort((a, b) => rank(a) - rank(b))[0];
      if (!found) throw problem('No room on the ground floor has an outside wall for the front door.');
      start = found;
      const options = fits(start);
      const chosen = options.find((option) => option.side === wayIn.side) ?? options[0];
      openings.push(outsideOpening(start, chosen.side, (chosen.run![0] + chosen.run![1]) / 2, 90, 'entrance'));
      for (const garage of rooms.filter((room) => room.type === 'garage')) {
        const wall = SIDES.map((side) => ({ side, run: longest(openRuns(garage, side, rooms)) })).find((o) => o.run && o.run[1] - o.run[0] >= 270);
        if (!wall) { remarks.push(`${garage.name} has no outside wall wide enough for a garage door.`); continue; }
        const door = outsideOpening(garage, wall.side, (wall.run![0] + wall.run![1]) / 2, 240, 'garage');
        if (!clashes(door, openings)) openings.push(door);
      }
    } else {
      start = rooms.find((room) => room.type === 'stairwell') ?? [...rooms].sort((a, b) => rank(a) - rank(b))[0];
    }
    connect(rooms, source[level].doors, start, openings, remarks);

    const listed = Array.isArray(source[level].windows) ? (source[level].windows as Record<string, unknown>[]).slice(0, 80) : [];
    if (listed.length) {
      for (const entry of listed) {
        const room = rooms.find((r) => r.id === entry?.room);
        if (!room || !SIDES.includes(entry.side as Side)) continue;
        if (!windowsOn(room, entry.side as Side, rooms, openings)) remarks.push(`No window on the ${String(entry.side)} side of ${room.name}: there is no free outside wall there.`);
      }
    } else {
      for (const room of rooms) {
        if (NO_WINDOW.has(room.type)) continue;
        const wantedSides = room.type === 'living' || room.type === 'open_living' ? 2 : 1;
        const sides = SIDES.map((side) => ({ side, run: longest(openRuns(room, side, rooms)) })).filter((o) => o.run)
          .sort((a, b) => (b.run![1] - b.run![0]) - (a.run![1] - a.run![0]));
        for (const { side } of sides.slice(0, wantedSides)) windowsOn(room, side, rooms, openings);
      }
      remarks.push('No windows were given for one floor, so they were placed on its outside walls.');
    }
    return { rooms, openings };
  });

  // eslint-disable-next-line no-control-regex
  const title = (typeof input.title === 'string' ? input.title : '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 50) || 'Floor plan';
  return {
    plan: { title, notes: '', widthCm, depthCm, furnished: input.furnished !== false, floors, source: null },
    units: unitsOf(input.units), remarks: [...new Set(remarks)].slice(0, 12),
  };
}

// ---------------------------------------------------------------- what is said back

const round = (value: number, digits = 1) => Number(value.toFixed(digits));

/** What the assistant needs to talk about the plan and to change it later. */
export function describe({ plan, units, remarks }: Drawn, looks: ReadonlyMap<string, { furniture: string[]; floor: string; walls: string }>, kitchen?: object) {
  const metric = units === 'metric';
  const area = (cm2: number) => (metric ? round(cm2 / 10_000) : Math.round(cm2 / 929.0304));
  const length = (cm: number) => (metric ? round(cm / 100, 2) : round(cm / 30.48));
  return {
    title: plan.title,
    units: metric ? 'metres and square metres' : 'feet and square feet',
    outside_width: length(plan.widthCm),
    outside_depth: length(plan.depthCm),
    total_area: area(plan.floors.reduce((sum, f) => sum + f.rooms.reduce((s, r) => s + r.w * r.h, 0), 0)),
    floors: plan.floors.map((floor) => ({
      rooms: floor.rooms.map((r) => ({ id: r.id, name: r.name, type: r.type, width: length(r.w), depth: length(r.h), area: area(r.w * r.h), ...looks.get(r.id)! })),
    })),
    ...(kitchen ? { kitchen } : {}),
    remarks,
  };
}
