// The engine behind "Ask AI to change the plan".
//
// Three things, all pure (no DOM, no three.js), so they run in node tests and
// could run headless for agents:
//
//   describePlan     one storey as short text an AI can read: rooms with sizes
//                    and neighbours, every door and window by a reference, the
//                    furniture in each room.
//   applyPlanOps     a small list of edit operations applied to that storey.
//                    Each one is validated; a bad one is refused with a reason
//                    the AI (or the user) can act on, and the rest still apply.
//   capabilityBrief  what the app can do, read straight from the catalogue and
//                    material lists, so the assistant's knowledge of the app
//                    cannot drift from the app.
//
// Anything the assistant is asked for that no operation can do goes back as an
// "unmet" entry, which the server logs for the team (see workers/design-sync
// ai-chat.ts): that list is how we learn what to build next.
//
// The idea of an AI editing a model as text and checking its own work with
// commands is text-to-cad's (github.com/earthtojake/text-to-cad, MIT). This is
// HomeDesigner's own implementation over its own plan model.
import { FURNITURE_CATALOG as CATALOG, CATALOG_BY_TYPE, FLOOR_BY_ID, FLOOR_MATERIALS, OUTDOOR_MATERIALS } from '../data/furnitureCatalog';
import { boundsOf, pointInPolygon, polygonArea, uid } from './geometry';
import { paintRoomFace, roomFaces } from './roomPlanner';
import { finishForFace } from './wallFaces';
import { detectRooms, interiorPoint } from './roomDetection';
import { cropPanels } from './wallPanels';
import { HOME_STYLES } from '../data/homeStyles';
import { exteriorFaces } from './exteriorFaces';
import { withFaceFinish } from './wallFaces';
import { carryAlong, swapPiece } from './swap';
import { hasFronts, hasWorktop, isKitchenUnit } from './kitchenUnits';
import { MATERIALS, MATERIAL_GROUPS, materialByWord, materialOfTexture, materialTexture, materialWord, worktopMaterials } from '../data/materials';
import { checkPlan, doorZones, FINDING_TEXT, standsInZone, type FloorPlan } from './planCheck';
import { canStand, makeRoom, tidyPlacement } from './placement';
import { chairsAround, isDiningTable, seatsAt } from './seating';
import { furnishFloor, type BlueprintOpening, type BlueprintRoom, type PlanRoomType } from './aiPlan';
import type { FurnitureItem, Opening, OpeningStyle, Point, Room, Wall } from '../types';

export type Side = 'north' | 'south' | 'east' | 'west';
export type Place = Side | 'centre';

/** One edit. Fields an operation does not use are left out (or null). */
export interface PlanOp {
  op:
    | 'add_furniture' | 'remove_furniture' | 'move_furniture' | 'rotate_furniture'
    | 'set_floor' | 'rename_room'
    | 'add_door' | 'add_window' | 'remove_opening' | 'resize_opening'
    | 'move_wall' | 'add_room'
    | 'place_furniture' | 'furnish_room' | 'chairs_around'
    | 'paint_walls' | 'join_rooms' | 'remove_room'
    | 'swap_furniture' | 'color_furniture' | 'paint_outside';
  /** Centimetres from the storey's north-west corner (see describePlan). */
  x?: number | null;
  y?: number | null;
  /** Room name as written in the description. */
  room?: string | null;
  /** Second room: the other side of a new door, or the room a new room goes beside. */
  room_b?: string | null;
  /** Catalogue type of a piece of furniture (e.g. "sofa"). */
  item?: string | null;
  /** Where in the room: against a wall, or the middle. */
  place?: Place | null;
  /** Which wall of the room. */
  side?: Side | null;
  /** A door or window reference from the description (e.g. "door 3"). */
  ref?: string | null;
  /** Centimetres. */
  width?: number | null;
  depth?: number | null;
  /** Centimetres to move a wall: positive pushes it outwards (room grows). */
  by?: number | null;
  /** Degrees, clockwise. */
  rotation?: number | null;
  /** New room name, or floor material id. */
  name?: string | null;
  material?: string | null;
  style?: string | null;
  /** A colour, as #rrggbb. */
  color?: string | null;
  /** The catalogue type a piece is swapped for. */
  to?: string | null;
  /** Rooms to leave alone when `room` is "all", separated by commas. */
  except?: string | null;
  /** How many to remove; 0 or missing means one, -1 means all. For chairs_around: how many chairs. */
  count?: number | null;
}

export interface OpResult { op: PlanOp; ok: boolean; message: string; /** The piece it placed. */ piece?: string; /** The table it set chairs around. */ table?: string }

const M2 = (cm2: number) => (cm2 / 10000).toFixed(1);
const m = (cm: number) => (cm / 100).toFixed(2).replace(/\.?0+$/, '');
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const SIDES: Side[] = ['north', 'east', 'south', 'west'];
/** Rotation that turns a piece's back to that wall (0 = back to the north wall). */
const BACK_TO: Record<Side, number> = { north: 0, east: 90, south: 180, west: 270 };

// ---- geometry over one storey ---------------------------------------------------

interface Edge { a: Point; b: Point; side: Side }

/** The four sides of a room's bounding box, as edges. */
function roomEdges(room: Room): Record<Side, Edge> {
  const { min, max } = boundsOf(room.points);
  return {
    north: { a: { x: min.x, y: min.y }, b: { x: max.x, y: min.y }, side: 'north' },
    south: { a: { x: min.x, y: max.y }, b: { x: max.x, y: max.y }, side: 'south' },
    west: { a: { x: min.x, y: min.y }, b: { x: min.x, y: max.y }, side: 'west' },
    east: { a: { x: max.x, y: min.y }, b: { x: max.x, y: max.y }, side: 'east' },
  };
}

const horizontal = (w: { start: Point; end: Point }) => Math.abs(w.start.y - w.end.y) <= 4;
const vertical = (w: { start: Point; end: Point }) => Math.abs(w.start.x - w.end.x) <= 4;

/** How much of an axis-aligned wall lies along one edge, as [from, to] along the edge's axis, or null. */
function overlapOnEdge(w: Wall, e: Edge): [number, number] | null {
  const tol = w.thickness / 2 + 8;
  if (e.side === 'north' || e.side === 'south') {
    if (!horizontal(w) || Math.abs(w.start.y - e.a.y) > tol) return null;
    const from = Math.max(Math.min(w.start.x, w.end.x), e.a.x);
    const to = Math.min(Math.max(w.start.x, w.end.x), e.b.x);
    return to - from > 20 ? [from, to] : null;
  }
  if (!vertical(w) || Math.abs(w.start.x - e.a.x) > tol) return null;
  const from = Math.max(Math.min(w.start.y, w.end.y), e.a.y);
  const to = Math.min(Math.max(w.start.y, w.end.y), e.b.y);
  return to - from > 20 ? [from, to] : null;
}

const structural = (w: Wall) => w.kind !== 'fence';

/** The wall carrying most of one side of a room, with the stretch of it on that side. */
function wallOnSide(plan: FloorPlan, room: Room, side: Side): { wall: Wall; span: [number, number] } | null {
  const edge = roomEdges(room)[side];
  let best: { wall: Wall; span: [number, number] } | null = null;
  for (const w of plan.walls.filter(structural)) {
    const span = overlapOnEdge(w, edge);
    if (span && (!best || span[1] - span[0] > best.span[1] - best.span[0])) best = { wall: w, span };
  }
  return best;
}

/** The side of `a` that `b` lies against, with the shared wall and the stretch both rooms touch. */
function sharedWall(plan: FloorPlan, a: Room, b: Room): { wall: Wall; span: [number, number]; side: Side } | null {
  const eb = roomEdges(b);
  const opposite: Record<Side, Side> = { north: 'south', south: 'north', east: 'west', west: 'east' };
  for (const side of SIDES) {
    const hit = wallOnSide(plan, a, side);
    if (!hit) continue;
    const other = overlapOnEdge(hit.wall, eb[opposite[side]]);
    if (!other) continue;
    const from = Math.max(hit.span[0], other[0]);
    const to = Math.min(hit.span[1], other[1]);
    if (to - from > 60) return { wall: hit.wall, span: [from, to], side };
  }
  return null;
}

const roomOf = (plan: FloorPlan, p: Point): Room | null =>
  plan.rooms.find((r) => !r.outdoor && pointInPolygon(p, r.points))
  ?? plan.rooms.find((r) => pointInPolygon(p, r.points)) ?? null;

/** Position of an opening's centre in plan space. */
function openingPoint(plan: FloorPlan, o: Opening): Point | null {
  const w = plan.walls.find((x) => x.id === o.wallId);
  if (!w) return null;
  return { x: w.start.x + (w.end.x - w.start.x) * o.offset, y: w.start.y + (w.end.y - w.start.y) * o.offset };
}

/** The rooms either side of an opening (one of them may be "outside"). */
function openingRooms(plan: FloorPlan, o: Opening): string[] {
  const w = plan.walls.find((x) => x.id === o.wallId);
  const p = openingPoint(plan, o);
  if (!w || !p) return [];
  const len = Math.hypot(w.end.x - w.start.x, w.end.y - w.start.y) || 1;
  const nx = -(w.end.y - w.start.y) / len, ny = (w.end.x - w.start.x) / len;
  const reach = w.thickness / 2 + 25;
  const names = [1, -1].map((s) => roomOf(plan, { x: p.x + nx * reach * s, y: p.y + ny * reach * s })?.name ?? 'outside');
  return names[0] === names[1] ? [names[0]] : names;
}

// ---- references ------------------------------------------------------------------

/** "sofa 1", "dining_chair 3": every piece by its catalogue type and a number, in plan order. */
export function furnitureRefs(plan: FloorPlan): Map<string, FurnitureItem> {
  const refs = new Map<string, FurnitureItem>();
  const count = new Map<string, number>();
  for (const f of plan.furniture) {
    const n = (count.get(f.type) ?? 0) + 1;
    count.set(f.type, n);
    refs.set(`${f.type} ${n}`, f);
  }
  return refs;
}

/** The storey's north-west corner: the origin of every position the assistant reads and writes. */
export function planOrigin(plan: FloorPlan): Point {
  const all = [...plan.walls.flatMap((w) => [w.start, w.end]), ...plan.rooms.flatMap((r) => r.points)];
  return all.length ? boundsOf(all).min : { x: 0, y: 0 };
}

/** Which way a piece faces: its front is opposite its back (rotation 0 = back to the north wall). */
const facing = (rotation: number): string => {
  const r = ((Math.round(rotation) % 360) + 360) % 360;
  return r === 0 ? 'S' : r === 90 ? 'W' : r === 180 ? 'N' : r === 270 ? 'E' : `r${r}`;
};

/** "door 1", "window 4": stable for as long as the plan's openings keep their order. */
export function openingRefs(plan: FloorPlan): Map<string, Opening> {
  const refs = new Map<string, Opening>();
  let d = 0, w = 0;
  for (const o of plan.openings) refs.set(o.type === 'door' ? `door ${++d}` : `window ${++w}`, o);
  return refs;
}

/** What each room is called towards the assistant: where several share a name, "Bedroom #2". */
export function roomLabels(plan: FloorPlan): Map<string, string> {
  const seen = new Map<string, number>();
  const shared = (r: Room) => plan.rooms.filter((o) => norm(o.name) === norm(r.name)).length > 1;
  return new Map(plan.rooms.map((r) => {
    const n = (seen.get(norm(r.name)) ?? 0) + 1;
    seen.set(norm(r.name), n);
    return [r.id, shared(r) ? `${r.name.trim() || 'Room'} #${n}` : r.name];
  }));
}

function findRoom(plan: FloorPlan, name: string | null | undefined): Room | string {
  if (!name) return 'No room was named.';
  const want = norm(name);
  const labels = roomLabels(plan);
  const labelled = plan.rooms.filter((r) => norm(labels.get(r.id)!) === want);
  if (labelled.length === 1) return labelled[0];
  const exact = plan.rooms.filter((r) => norm(r.name) === want);
  if (exact.length === 1) return exact[0];
  const loose = exact.length ? exact : plan.rooms.filter((r) => norm(r.name).includes(want) || want.includes(norm(r.name)));
  if (loose.length === 1) return loose[0];
  if (loose.length > 1) return `"${name}" matches more than one room (${loose.map((r) => r.name).join(', ')}). Rename one first or use the exact name.`;
  return `There is no room called "${name}". Rooms: ${plan.rooms.map((r) => r.name).join(', ')}.`;
}

// ---- describe ---------------------------------------------------------------------

/**
 * One storey in words. Compass: north is the top of the plan (smaller y), west
 * is the left (smaller x). Positions are metres from the storey's north-west corner.
 */
export function describePlan(plan: FloorPlan, title = 'This storey', options: { positions?: boolean } = {}): string {
  const positions = options.positions !== false;
  if (plan.rooms.length === 0 && plan.walls.length === 0) return `${title}: empty. No walls or rooms yet.`;
  const all = [...plan.walls.flatMap((w) => [w.start, w.end]), ...plan.rooms.flatMap((r) => r.points)];
  const { min, max } = boundsOf(all);
  const lines: string[] = [];
  lines.push(`${title}: ${m(max.x - min.x)} m wide (west to east) by ${m(max.y - min.y)} m deep (north to south). North is the top of the plan.`);
  lines.push(positions
    ? 'Positions are cm from the north-west corner: x runs east, y runs south. A piece is listed as "type number [width x depth @ centre x,y, facing]".'
    : 'Positions are cm from the north-west corner: x runs east, y runs south. This storey is large, so furniture is listed without positions.');
  const refs = openingRefs(plan);
  const refOf = new Map([...refs].map(([ref, o]) => [o.id, ref]));
  const pieceRef = new Map([...furnitureRefs(plan)].map(([ref, f]) => [f.id, ref]));
  const cm = (v: number) => Math.round(v);
  const labels = roomLabels(plan);
  const inRoom = new Map<string, FurnitureItem[]>();
  for (const f of plan.furniture) {
    const r = roomOf(plan, f.position);
    const key = r?.id ?? '';
    inRoom.set(key, [...(inRoom.get(key) ?? []), f]);
  }
  // Ceiling lights only by count: they are many, never in the way, and rarely asked about.
  const listItems = (items: FurnitureItem[]) => {
    if (!positions) return items.map((f) => pieceRef.get(f.id)).join(', ');
    const lights = items.filter((f) => f.type === 'ceiling_light').length;
    return [
      ...items.filter((f) => f.type !== 'ceiling_light').map((f) => {
        const size = CATALOG_BY_TYPE[f.type]?.mountY != null ? '' : `${cm(f.width)}x${cm(f.depth)}`;
        return `${pieceRef.get(f.id)} [${size}@${cm(f.position.x - min.x)},${cm(f.position.y - min.y)} ${facing(f.rotation)}]`;
      }),
      ...(lights ? [`${lights} ceiling_light`] : []),
    ].join(', ');
  };
  lines.push('Rooms:');
  for (const r of plan.rooms) {
    const b = boundsOf(r.points);
    const floor = (r.texture ? materialOfTexture(r.texture.src)?.name ?? 'own picture' : undefined) ?? FLOOR_BY_ID[r.floorMaterial]?.name ?? (r.floorMaterial || 'plain colour');
    // Only finishes with a pattern are named: they are few, and what people refer to ("the same wallpaper").
    const walls = [...new Set(plan.walls.flatMap((w) => (structural(w) ? roomFaces(w, r).map((f) => materialOfTexture(finishForFace(w, f)?.texture?.src)?.name) : [])).filter(Boolean))];
    const neighbours = SIDES.map((side) => {
      const others = plan.rooms.filter((o) => o.id !== r.id && sharedWall(plan, r, o)?.side === side).map((o) => labels.get(o.id)!);
      return others.length ? `${side}: ${others.join(' and ')}` : null;
    }).filter(Boolean);
    const openings = plan.openings
      .filter((o) => openingRooms(plan, o).includes(r.name))
      .map((o) => {
        const others = openingRooms(plan, o).filter((n) => n !== r.name);
        // Which wall a window is in decides where "by the window" is.
        const at = positions && o.type === 'window' ? openingPoint(plan, o) : null;
        return `${refOf.get(o.id)} (${o.style && o.style !== 'single' && o.style !== 'standard' ? `${o.style} ` : ''}${m(o.width)} m${others.length ? `, to ${others[0]}` : ''}${at ? ` @${cm(at.x - min.x)},${cm(at.y - min.y)}` : ''})`;
      });
    const items = inRoom.get(r.id) ?? [];
    lines.push(
      `- ${labels.get(r.id)}${r.outdoor ? ' (outdoor)' : ''}: ${m(b.max.x - b.min.x)} x ${m(b.max.y - b.min.y)} m, ${M2(polygonArea(r.points))} m2, ` +
      `x ${cm(b.min.x - min.x)}-${cm(b.max.x - min.x)}, y ${cm(b.min.y - min.y)}-${cm(b.max.y - min.y)}; floor ${floor}.${walls.length ? ` Walls: ${walls.join(', ')}.` : ''}` +
      (neighbours.length ? ` Beside it: ${neighbours.join('; ')}.` : '') +
      (openings.length ? ` Openings: ${openings.join(', ')}.` : r.outdoor ? '' : ' No doors or windows.') +
      (items.length ? ` Furniture: ${listItems(items)}.` : ''),
    );
  }
  const loose = inRoom.get('') ?? [];
  if (loose.length) lines.push(`Not in any room: ${listItems(loose)}.`);
  const findings = checkPlan(plan);
  if (findings.length) {
    lines.push('Problems found by Check plan:');
    for (const f of findings.slice(0, 8)) {
      const what = f.target.kind === 'room' ? plan.rooms.find((x) => x.id === f.target.id)?.name
        : f.target.kind === 'furniture' ? plan.furniture.find((x) => x.id === f.target.id)?.type
        : f.target.kind === 'opening' ? refOf.get(f.target.id) : 'a wall';
      lines.push(`- ${what ?? 'something'} ${FINDING_TEXT[f.code]}`);
    }
  }
  return lines.join('\n');
}

// ---- apply ---------------------------------------------------------------------------

const DOOR_STYLES: OpeningStyle[] = ['single', 'double', 'sliding', 'pocket', 'bifold', 'passage', 'arch', 'front', 'front_glazed', 'front_modern', 'front_spanish', 'garage'];
const WINDOW_STYLES: OpeningStyle[] = ['standard', 'french', 'casement', 'sliding'];

const footprint = (f: Pick<FurnitureItem, 'position' | 'rotation' | 'width' | 'depth'>): [number, number, number, number] => {
  const turned = Math.round(f.rotation / 90) % 2 !== 0;
  const hw = (turned ? f.depth : f.width) / 2, hd = (turned ? f.width : f.depth) / 2;
  return [f.position.x - hw, f.position.y - hd, f.position.x + hw, f.position.y + hd];
};
const overlap = (a: [number, number, number, number], b: [number, number, number, number], gap = 2) =>
  Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > gap && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > gap;

/** A free spot for a piece in a room: against the named wall, or in the middle. Null when the room is full there. */
function placeIn(plan: FloorPlan, room: Room, size: { width: number; depth: number }, place: Place, wallMounted: boolean, skipId?: string): { position: Point; rotation: number } | null {
  const b = boundsOf(room.points);
  const others = plan.furniture.filter((f) => f.id !== skipId && !CATALOG_BY_TYPE[f.type]?.mountY).map(footprint);
  const inset = 8; // half a typical wall, so a piece sits on the wall's face
  const fits = (position: Point, rotation: number) => {
    const fp = footprint({ position, rotation, width: size.width, depth: size.depth });
    const corners: Point[] = [{ x: fp[0] + 1, y: fp[1] + 1 }, { x: fp[2] - 1, y: fp[1] + 1 }, { x: fp[2] - 1, y: fp[3] - 1 }, { x: fp[0] + 1, y: fp[3] - 1 }];
    if (!wallMounted && !corners.every((c) => pointInPolygon(c, room.points))) return false;
    return wallMounted || !others.some((o) => overlap(fp, o));
  };
  if (place === 'centre') {
    const c = { x: (b.min.x + b.max.x) / 2, y: (b.min.y + b.max.y) / 2 };
    for (let ring = 0; ring <= 6; ring++) {
      for (const [dx, dy] of ring === 0 ? [[0, 0]] : [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        const position = { x: c.x + dx * ring * 40, y: c.y + dy * ring * 40 };
        if (fits(position, 0)) return { position, rotation: 0 };
      }
    }
    return null;
  }
  const rotation = BACK_TO[place];
  const along = place === 'north' || place === 'south';
  const half = (along ? size.width : size.width) / 2; // the piece's width runs along the wall either way
  const back = size.depth / 2 + (wallMounted ? 0 : inset);
  const lo = (along ? b.min.x : b.min.y) + half + inset, hi = (along ? b.max.x : b.max.y) - half - inset;
  if (hi < lo) return null;
  const mid = (lo + hi) / 2;
  for (let step = 0; step <= 40; step++) {
    for (const sign of step === 0 ? [1] : [1, -1]) {
      const t = mid + sign * step * 20;
      if (t < lo - 0.5 || t > hi + 0.5) continue;
      const position = place === 'north' ? { x: t, y: b.min.y + back }
        : place === 'south' ? { x: t, y: b.max.y - back }
        : place === 'west' ? { x: b.min.x + back, y: t }
        : { x: b.max.x - back, y: t };
      if (fits(position, rotation)) return { position, rotation };
    }
  }
  return null;
}

/**
 * Where on a wall an opening of `width` can go: the middle of the given stretch
 * if it is free, otherwise the nearest free place either side. Returns the
 * distance of its centre from the wall's start, or null when nothing is free.
 * 'none' means the stretch is too short for it at all. A door also keeps clear of
 * furniture standing where it would open (the same 55 cm Check plan asks for).
 */
function freeCentre(plan: FloorPlan, wall: Wall, span: [number, number], width: number, door = false): number | null | 'none' {
  const len = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
  const along = horizontal(wall) ? (v: number) => Math.abs(v - wall.start.x) : (v: number) => Math.abs(v - wall.start.y);
  const taken = plan.openings.filter((o) => o.wallId === wall.id).map((o) => [o.offset * len - o.width / 2 - 10, o.offset * len + o.width / 2 + 10]);
  const lo = Math.min(along(span[0]), along(span[1])) + width / 2 + 12;
  const hi = Math.max(along(span[0]), along(span[1])) - width / 2 - 12;
  if (hi < lo) return 'none';
  const mid = (lo + hi) / 2;
  const standing = door ? plan.furniture.filter((f) => CATALOG_BY_TYPE[f.type]?.mountY == null).map(footprint) : [];
  const ux = (wall.end.x - wall.start.x) / (len || 1), uy = (wall.end.y - wall.start.y) / (len || 1);
  const blocked = (c: number) => {
    const x = wall.start.x + ux * c, y = wall.start.y + uy * c;
    const zone: [number, number, number, number] = horizontal(wall)
      ? [x - width / 2, y - 55, x + width / 2, y + 55]
      : [x - 55, y - width / 2, x + 55, y + width / 2];
    return standing.some((fp) => overlap(zone, fp, 1));
  };
  for (let step = 0; step <= 80; step++) {
    for (const sign of step === 0 ? [1] : [1, -1]) {
      const c = mid + sign * step * 10;
      if (c < lo || c > hi) continue;
      if (!taken.some(([a, b]) => c + width / 2 > a && c - width / 2 < b) && !blocked(c)) return c;
    }
  }
  return null;
}

/** The stretches of an axis-aligned wall that run along a room's outline, along the wall's own axis. */
function spansOf(w: Wall, points: Point[]): [number, number][] {
  const flat = horizontal(w);
  if (!flat && !vertical(w)) return [];
  const at = flat ? w.start.y : w.start.x;
  const [lo, hi] = flat ? [Math.min(w.start.x, w.end.x), Math.max(w.start.x, w.end.x)] : [Math.min(w.start.y, w.end.y), Math.max(w.start.y, w.end.y)];
  const tol = w.thickness / 2 + 8;
  return points.flatMap((p, i) => {
    const q = points[(i + 1) % points.length];
    const [pa, qa, pt, qt] = flat ? [p.y, q.y, p.x, q.x] : [p.x, q.x, p.y, q.y];
    if (Math.abs(pa - at) > tol || Math.abs(qa - at) > tol) return [];
    const from = Math.max(lo, Math.min(pt, qt)), to = Math.min(hi, Math.max(pt, qt));
    return to - from > 10 ? [[from, to] as [number, number]] : [];
  });
}

/** What is left of a stretch once the others are taken out of it. */
function without(span: [number, number], others: [number, number][]): [number, number][] {
  return others.reduce<[number, number][]>((left, [a, b]) => left.flatMap(([from, to]) => (b <= from || a >= to ? [[from, to]] : [[from, a], [b, to]]) as [number, number][]).filter(([from, to]) => to - from > 1), [span]);
}

/** The plan's walls and openings with stretches of one wall taken out. Doors and windows in them go; the rest stay where they are. */
function cutWall(plan: FloorPlan, wall: Wall, spans: [number, number][]): Pick<FloorPlan, 'walls' | 'openings'> {
  const flat = horizontal(wall);
  const [s, e] = flat ? [wall.start.x, wall.end.x] : [wall.start.y, wall.end.y];
  const whole: [number, number] = [Math.min(s, e), Math.max(s, e)];
  const pieces = without(whole, spans).filter(([a, b]) => b - a > 15).map(([a, b]) => {
    // As shares of the old wall, in its own direction.
    const [start, end] = s <= e ? [(a - s) / (e - s), (b - s) / (e - s)] : [(b - s) / (e - s), (a - s) / (e - s)];
    const point = (u: number): Point => ({ x: wall.start.x + u * (wall.end.x - wall.start.x), y: wall.start.y + u * (wall.end.y - wall.start.y) });
    const local = (u: number) => Math.max(0, Math.min(1, (u - start) / (end - start)));
    const range = <T extends { start: number; end: number }>(f: T): T => ({ ...f, start: local(f.start), end: local(f.end) });
    const made: Wall = { ...wall, id: uid(), start: point(start), end: point(end) };
    if (wall.faceFinishes) made.faceFinishes = wall.faceFinishes.filter((f) => f.end > start && f.start < end).map(range);
    if (wall.panels) made.panels = ([1, -1] as const).flatMap((side) => cropPanels(wall, { start, end, side }) ?? []);
    return { start, end, local, made };
  });
  return {
    walls: plan.walls.flatMap((w) => (w.id === wall.id ? pieces.map((p) => p.made) : [w])),
    openings: plan.openings.flatMap((o) => {
      if (o.wallId !== wall.id) return [o];
      const half = o.width / 2 / Math.max(1, whole[1] - whole[0]);
      const home = pieces.find((p) => o.offset - half >= p.start - 1e-6 && o.offset + half <= p.end + 1e-6);
      return home ? [{ ...o, wallId: home.made.id, offset: home.local(o.offset) }] : [];
    }),
  };
}

/** The outline of two rooms once the wall between them is gone, or null when that is not one closed room. */
function joined(walls: Wall[], a: Room, b: Room): Point[] | null {
  const inA = interiorPoint(a.points), inB = interiorPoint(b.points);
  return detectRooms(walls.filter(structural)).find((poly) => pointInPolygon(inA, poly) && pointInPolygon(inB, poly)) ?? null;
}

/** The rooms an operation is for: one, several separated by commas, or "all" indoor ones but for `except`. */
function roomsFor(plan: FloorPlan, op: PlanOp): Room[] | string {
  const named = (text: string | null | undefined) => {
    const whole = findRoom(plan, text);
    return typeof whole !== 'string' || !text?.includes(',') ? [whole] : text.split(',').map((part) => findRoom(plan, part.trim()));
  };
  let list: (Room | string)[];
  if (/^(all|everywhere|\*)$/i.test((op.room ?? '').trim())) {
    const not = op.except ? named(op.except) : [];
    list = plan.rooms.filter((r) => !r.outdoor && !not.includes(r));
    if (!list.length) return 'There are no rooms here.';
  } else list = named(op.room);
  return list.find((r): r is string => typeof r === 'string') ?? (list as Room[]);
}

/** Which side of its room a stretch of wall is on. */
function faceSide(w: Wall, r: Room, f: { start: number; end: number }): Side {
  const u = (f.start + f.end) / 2, dx = w.end.x - w.start.x, dy = w.end.y - w.start.y, len = Math.hypot(dx, dy) || 1;
  const mid = { x: w.start.x + u * dx, y: w.start.y + u * dy }, off = w.thickness / 2 + 6;
  const inside = pointInPolygon({ x: mid.x - (dy / len) * off, y: mid.y + (dx / len) * off }, r.points) ? 1 : -1;
  const out = { x: (dy / len) * inside, y: (-dx / len) * inside };
  return Math.abs(out.x) > Math.abs(out.y) ? (out.x > 0 ? 'east' : 'west') : out.y > 0 ? 'south' : 'north';
}

/** The pieces an operation is for: a reference, or every piece of a type in the rooms named (all of them when none is). */
function piecesFor(plan: FloorPlan, refs: Map<string, FurnitureItem>, op: PlanOp): FurnitureItem[] | string {
  const one = /\d$/.test((op.item ?? '').trim()) ? findPiece(plan, refs, op.item, null) : null;
  if (one) return [one];
  const type = resolveItem(op.item);
  if (!type) return `"${op.item}" is not in the catalogue.`;
  const rooms = op.room && !/^all$/i.test(op.room.trim()) ? roomsFor(plan, op) : null;
  if (typeof rooms === 'string') return rooms;
  const found = plan.furniture.filter((f) => f.type === type && (!rooms || rooms.some((r) => pointInPolygon(f.position, r.points))));
  return found.length ? found : `There is no ${CATALOG_BY_TYPE[type].name} here.`;
}

/** Furniture of one type standing in a room. */
const itemsIn = (plan: FloorPlan, room: Room | null, type: string) =>
  plan.furniture.filter((f) => f.type === type && (!room || pointInPolygon(f.position, room.points)));

/** Pieces that never collide with anything: rugs, ceiling lights, wall-mounted
 *  units, and what stands over other things (a parasol over a table). */
const OVERHEAD = new Set(['ceiling_light', 'parasol', 'pergola']);
const passThrough = (type: string) => {
  const e = CATALOG_BY_TYPE[type];
  return !e || e.mountY != null || e.height <= 3 || OVERHEAD.has(type);
};
const a = (name: string) => (/^[aeiou]/i.test(name) ? `an ${name}` : `a ${name}`);

/**
 * The free spot nearest to `want` for a piece in `room`, within 80 cm. Pieces
 * may touch or tuck in by up to 10 cm (a chair under a table edge), not more.
 * A spot that leaves every door clear wins over a nearer one that does not: the
 * model is told to keep doors free and still misses some (29 Dec: 5 of 6 homes).
 */
function nearestFree(plan: FloorPlan, room: Room, piece: { type: string; width: number; depth: number }, want: Point, rotation: number, skipId?: string, lifted?: ReadonlySet<string>): Point | null {
  const others = passThrough(piece.type) ? []
    : plan.furniture.filter((f) => f.id !== skipId && !lifted?.has(f.id) && !passThrough(f.type)).map(footprint);
  const fits = (position: Point) => {
    const fp = footprint({ position, rotation, width: piece.width, depth: piece.depth });
    const corners: Point[] = [{ x: fp[0] + 2, y: fp[1] + 2 }, { x: fp[2] - 2, y: fp[1] + 2 }, { x: fp[2] - 2, y: fp[3] - 2 }, { x: fp[0] + 2, y: fp[3] - 2 }];
    return corners.every((c) => pointInPolygon(c, room.points)) && !others.some((o) => overlap(fp, o, 10));
  };
  const zones = doorZones(plan);
  let blocksADoor: Point | null = null;
  for (let ring = 0; ring <= 8; ring++) {
    const steps = ring === 0 ? [[0, 0]] : [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
    for (const [dx, dy] of steps) {
      const position = { x: want.x + dx * ring * 10, y: want.y + dy * ring * 10 };
      if (!fits(position)) continue;
      if (!zones.some((z) => standsInZone(z, { ...piece, position, rotation }))) return position;
      blocksADoor ??= position;
    }
  }
  return blocksADoor;
}

/** A piece by its reference ("sofa 2") or, failing that, the first of a type in a room. */
function findPiece(plan: FloorPlan, pieces: Map<string, FurnitureItem>, item: string | null | undefined, room: Room | null): FurnitureItem | null {
  if (!item) return null;
  const byRef = pieces.get(norm(item).replace(/^([a-z_ ]+?) (\d+)$/, (_, t: string, n: string) => `${t.replace(/ /g, '_')} ${n}`));
  if (byRef) return plan.furniture.find((f) => f.id === byRef.id) ?? null;
  const type = resolveItem(item);
  return type ? itemsIn(plan, room, type)[0] ?? null : null;
}

export const ROOM_TYPES: PlanRoomType[] = ['living', 'open_living', 'kitchen', 'dining', 'bedroom', 'bathroom', 'toilet', 'hallway', 'office', 'utility', 'storage', 'playroom'];
const ROOM_LABEL: Partial<Record<PlanRoomType, string>> = {
  living: 'living room', open_living: 'open-plan living room', dining: 'dining room', utility: 'utility room', storage: 'storage room',
};
const roomLabel = (type: PlanRoomType) => ROOM_LABEL[type] ?? type;
/** A room type from the model, or guessed from the room's name. */
export function roomTypeOf(style: string | null | undefined, name: string): PlanRoomType | null {
  const want = norm(style ?? '').replace(/ /g, '_');
  if ((ROOM_TYPES as string[]).includes(want)) return want as PlanRoomType;
  const n = norm(name);
  const guess: [RegExp, PlanRoomType][] = [
    [/bed|nursery|guest/, 'bedroom'], [/bath|shower|en.?suite/, 'bathroom'], [/wc|toilet|powder/, 'toilet'],
    [/kitchen/, 'kitchen'], [/dining/, 'dining'], [/living|lounge|family|sitting/, 'living'], [/office|study/, 'office'],
    [/hall|entry|foyer|landing|corridor/, 'hallway'], [/utility|laundry/, 'utility'], [/store|storage|pantry|closet/, 'storage'], [/play/, 'playroom'],
  ];
  return guess.find(([re]) => re.test(n))?.[1] ?? null;
}

/** The app's own furnisher (the one the AI planner uses) run on one rectangular room. */
function furnishOne(plan: FloorPlan, room: Room, type: PlanRoomType, allowPro: boolean): FurnitureItem[] | string {
  const b = boundsOf(room.points);
  if (Math.abs(polygonArea(room.points) - (b.max.x - b.min.x) * (b.max.y - b.min.y)) > 0.05 * polygonArea(room.points)) {
    return `${room.name} is not rectangular; place pieces one by one instead.`;
  }
  const br: BlueprintRoom = { id: room.id, type, name: room.name, x: b.min.x, y: b.min.y, w: b.max.x - b.min.x, h: b.max.y - b.min.y };
  const openings: BlueprintOpening[] = [];
  const edges = roomEdges(room);
  for (const o of plan.openings) {
    const p = openingPoint(plan, o);
    const w = plan.walls.find((x) => x.id === o.wallId);
    if (!p || !w) continue;
    for (const side of SIDES) {
      const e = edges[side];
      const vert = side === 'east' || side === 'west';
      if (vert !== vertical(w) || overlapOnEdge(w, e) == null) continue;
      const along = vert ? p.y : p.x;
      if (along < (vert ? b.min.y : b.min.x) || along > (vert ? b.max.y : b.max.x)) continue;
      openings.push({
        kind: o.type === 'door' ? 'door' : 'window', vertical: vert, width: o.width, rooms: [room.id],
        x: vert ? e.a.x : p.x, y: vert ? p.y : e.a.y,
      });
    }
  }
  return furnishFloor({ rooms: [br], openings }, allowPro);
}

function resolveItem(type: string | null | undefined): string | null {
  if (!type) return null;
  const want = norm(type).replace(/ /g, '_');
  if (CATALOG_BY_TYPE[want] && !CATALOG_BY_TYPE[want].opening) return want;
  const byName = CATALOG.find((e) => !e.opening && norm(e.name) === norm(type));
  return byName?.type ?? null;
}

export interface ApplyOptions {
  /** May Pro catalogue items be placed? (Rendering placed ones is never gated.) */
  allowPro?: boolean;
  /** Where positions are measured from, when it is not this storey's own corner. */
  origin?: Point;
  /** What "sofa 2" and "door 1" meant when the plan was described, when some of the answer has been applied since. */
  refs?: { pieces: Map<string, FurnitureItem>; openings: Map<string, Opening> };
}

/**
 * Apply the operations in order to a copy of the storey. Every operation
 * reports what it did or why it was refused; a refusal does not stop the rest.
 */
export function applyPlanOps(input: FloorPlan, ops: PlanOp[], options: ApplyOptions = {}): { plan: FloorPlan; results: OpResult[] } {
  // First with re-arranged pieces lifted (see applyOps). If any lifted piece's own
  // move was refused, another piece may now stand on its old spot: throw that
  // attempt away and apply the answer the plain way, which can stop halfway but
  // never puts one piece inside another (build-manager review of part 52).
  const lifted = applyOps(input, ops, options, true);
  const out = lifted.allLanded ? lifted.out : applyOps(input, ops, options, false).out;
  if (!out.results.some((r) => r.ok && r.piece)) return out;
  // Every piece it placed is measured again, and corrected (lib/placement.ts).
  const tidied = tidyPlacement({ ...input, walls: out.plan.walls, rooms: out.plan.rooms, openings: out.plan.openings }, out.plan);
  const refused = new Map([
    ...tidied.left.map((f) => [f.id, `There is no good place for ${a(f.name)} there, so it was left out.`] as const),
    ...tidied.returned.map((f) => [f.id, `There is no good place for the ${f.name} there, so it stayed where it was.`] as const),
  ]);
  // Where the check moved a table, its chairs follow.
  let corrected = tidied.plan;
  // A new table that found no place takes the chairs set around it along.
  const gone = new Set(tidied.left.map((f) => f.id));
  const orphans = new Set(tidied.left.filter(isDiningTable).flatMap((table) => seatsAt(out.plan.furniture, table)).map((s) => s.id).filter((id) => !input.furniture.some((f) => f.id === id)));
  if (orphans.size) corrected = { ...corrected, furniture: corrected.furniture.filter((f) => !orphans.has(f.id)) };
  for (const table of out.plan.furniture.filter(isDiningTable)) {
    const now = corrected.furniture.find((f) => f.id === table.id);
    if (!now || (Math.hypot(now.position.x - table.position.x, now.position.y - table.position.y) < 1 && now.rotation === table.rotation)) continue;
    const ids = new Set(seatsAt(out.plan.furniture, table).map((s) => s.id));
    const seats = corrected.furniture.filter((f) => ids.has(f.id));
    if (seats.length) corrected = { ...corrected, furniture: seated(corrected, now.id, seats) };
  }
  return { plan: corrected, results: out.results.flatMap((r) => (r.table && gone.has(r.table) ? (r.ok ? [{ ...r, ok: false, message: 'Its chairs were left out too.' }] : []) : [r])).map((r) => (r.piece && refused.has(r.piece) ? { ...r, ok: false, message: refused.get(r.piece)! } : r)) };
}

/** A table that moved takes its chairs along: the same chairs, set around it again. */
export function seated(plan: FloorPlan, tableId: string, seats: FurnitureItem[]): FurnitureItem[] {
  const rest = { ...plan, furniture: plan.furniture.filter((f) => !seats.some((s) => s.id === f.id)) };
  const set = chairsAround(rest, tableId, seats.length, seats[0].type).furniture;
  let next = 0;
  const known = new Set(rest.furniture.map((f) => f.id));
  return set.map((f) => { if (known.has(f.id)) return f; const was = seats[next++]; return { ...was, position: f.position, rotation: f.rotation }; });
}

function applyOps(input: FloorPlan, ops: PlanOp[], options: ApplyOptions, lift: boolean): { out: { plan: FloorPlan; results: OpResult[] }; allLanded: boolean } {
  /** Wall faces given a finish of their own by this answer. */
  const accents = new Set<string>();
  const plan: FloorPlan = {
    walls: input.walls.map((w) => ({ ...w, start: { ...w.start }, end: { ...w.end } })),
    rooms: input.rooms.map((r) => ({ ...r, points: r.points.map((p) => ({ ...p })) })),
    openings: input.openings.map((o) => ({ ...o })),
    furniture: input.furniture.map((f) => ({ ...f, position: { ...f.position } })),
  };
  // References are read once, from the plan the description was made from.
  const refs = options.refs?.openings ?? openingRefs(input);
  const pieces = options.refs?.pieces ?? furnitureRefs(input);
  const origin = options.origin ?? planOrigin(input);
  const results: OpResult[] = [];
  const done = (op: PlanOp, message: string, piece?: string) => results.push({ op, ok: true, message, ...(piece ? { piece } : {}) });
  const refuse = (op: PlanOp, message: string, table?: string) => results.push({ op, ok: false, message, ...(table ? { table } : {}) });

  // A re-arrangement moves several existing pieces one after another. Until its
  // own place_furniture runs, a piece that is about to move must not block the
  // others: otherwise the table cannot go where the chairs stand now, the chairs
  // move anyway, and the room ends up half re-arranged (replay of a real ask,
  // part 52). Each piece is "lifted" until its own operation has run.
  const lifted = new Set<string>();
  for (const op of lift ? ops.slice(0, 40) : []) {
    if (op.op !== 'place_furniture' || !/\d$/.test((op.item ?? '').trim())) continue;
    const moving = findPiece(plan, pieces, op.item, null);
    if (moving) lifted.add(moving.id);
  }
  const liftedAtStart = [...lifted];
  const landed = new Set<string>();

  for (const op of ops.slice(0, 40)) {
    switch (op.op) {
      case 'add_furniture': {
        const type = resolveItem(op.item);
        if (!type) { refuse(op, `"${op.item}" is not in the catalogue.`); break; }
        const entry = CATALOG_BY_TYPE[type];
        if (entry.pro && !options.allowPro) { refuse(op, `${entry.name} is a Pro item.`); break; }
        const room = findRoom(plan, op.room);
        if (typeof room === 'string') { refuse(op, room); break; }
        const size = { width: entry.width, depth: entry.depth };
        const wallMounted = entry.mountY != null;
        const wanted: Place[] = op.place ? [op.place] : wallMounted ? [...SIDES] : ['centre', ...SIDES];
        let spot: { position: Point; rotation: number } | null = null;
        for (const place of wanted) { spot = placeIn(plan, room, size, place, wallMounted); if (spot) break; }
        if (!spot) { refuse(op, `There is no free space for a ${entry.name} ${op.place ? `on the ${op.place} side of` : 'in'} ${room.name}.`); break; }
        plan.furniture.push({
          id: uid(), type, name: entry.name, position: spot.position,
          rotation: op.rotation != null ? ((op.rotation % 360) + 360) % 360 : spot.rotation,
          width: entry.width, depth: entry.depth, height: entry.height, color: entry.color,
        });
        done(op, `Added a ${entry.name} to ${room.name}.`);
        break;
      }
      case 'remove_furniture': {
        const room = op.room ? findRoom(plan, op.room) : null;
        if (typeof room === 'string') { refuse(op, room); break; }
        const byRef = /\d$/.test((op.item ?? '').trim()) ? findPiece(plan, pieces, op.item, room) : null;
        if (byRef) {
          plan.furniture = plan.furniture.filter((f) => f.id !== byRef.id);
          done(op, `Removed the ${byRef.name}${room ? ` from ${room.name}` : ''}.`);
          break;
        }
        const type = resolveItem(op.item);
        if (!type) { refuse(op, `"${op.item}" is not in the catalogue.`); break; }
        const found = itemsIn(plan, room, type);
        if (found.length === 0) { refuse(op, `There is no ${CATALOG_BY_TYPE[type].name}${room ? ` in ${room.name}` : ''}.`); break; }
        const gone = new Set((op.count === -1 ? found : found.slice(0, Math.max(1, op.count ?? 1))).map((f) => f.id));
        plan.furniture = plan.furniture.filter((f) => !gone.has(f.id));
        done(op, `Removed ${gone.size} ${CATALOG_BY_TYPE[type].name}${room ? ` from ${room.name}` : ''}.`);
        break;
      }
      case 'move_furniture':
      case 'rotate_furniture': {
        const byRef = /\d$/.test((op.item ?? '').trim()) ? findPiece(plan, pieces, op.item, null) : null;
        const type = byRef?.type ?? resolveItem(op.item);
        if (!type) { refuse(op, `"${op.item}" is not in the catalogue.`); break; }
        const room = byRef && !op.room ? (roomOf(plan, byRef.position) ?? 'That piece is not in a room.') : findRoom(plan, op.room);
        if (typeof room === 'string') { refuse(op, room); break; }
        const item = byRef ?? itemsIn(plan, room, type)[0];
        if (!item) { refuse(op, `There is no ${CATALOG_BY_TYPE[type]?.name ?? type} in ${room.name}.`); break; }
        if (op.op === 'rotate_furniture') {
          if (op.rotation == null) { refuse(op, 'No angle was given.'); break; }
          item.rotation = (((item.rotation + op.rotation) % 360) + 360) % 360;
          done(op, `Turned the ${item.name} in ${room.name} by ${op.rotation} degrees.`);
          break;
        }
        const target = op.room_b ? findRoom(plan, op.room_b) : room;
        if (typeof target === 'string') { refuse(op, target); break; }
        const spot = placeIn(plan, target, item, op.place ?? 'centre', CATALOG_BY_TYPE[type]?.mountY != null, item.id);
        if (!spot) { refuse(op, `There is no free space for the ${item.name} ${op.place ? `on the ${op.place} side of` : 'in'} ${target.name}.`); break; }
        item.position = spot.position;
        item.rotation = spot.rotation;
        done(op, `Moved the ${item.name} to ${op.place ? `the ${op.place} side of ` : ''}${target.name}.`);
        break;
      }
      case 'set_floor': {
        const list0 = roomsFor(plan, op);
        if (typeof list0 === 'string') { refuse(op, list0); break; }
        const room = list0[0];
        const want = norm(op.material ?? '').replace(/ /g, '_');
        const list = room.outdoor ? OUTDOOR_MATERIALS : FLOOR_MATERIALS;
        const mat = list.find((x) => x.id === want) ?? list.find((x) => norm(x.name) === norm(op.material ?? ''));
        // Not one of the basic floors: one of the textured ones, the same that the Flooring list offers.
        const laid = mat || room.outdoor ? undefined : materialByWord(op.material);
        if (!mat && (!laid || laid.target === 'wall')) { refuse(op, laid ? `${laid.name} is a wall finish, not a floor.` : `"${op.material}" is not a floor for ${room.outdoor ? 'an outdoor area' : 'a room'}. Choices: ${list.map((x) => x.id).join(', ')}${room.outdoor ? '' : ', or a finish from the list'}.`); break; }
        for (const r of list0) if (!!r.outdoor === !!room.outdoor) {
          if (mat) { r.floorMaterial = mat.id; r.color = mat.color; delete r.texture; }
          else { r.floorMaterial = ''; r.color = laid!.color; r.texture = materialTexture(laid!); }
        }
        const name = (mat ?? laid!).name;
        done(op, list0.length > 1 ? `${list0.length} rooms now have ${a(name)} floor.` : `${room.name} now has ${a(name)} floor.`);
        break;
      }
      case 'rename_room': {
        const room = findRoom(plan, op.room);
        if (typeof room === 'string') { refuse(op, room); break; }
        const name = (op.name ?? '').trim().slice(0, 40);
        if (!name) { refuse(op, 'No new name was given.'); break; }
        const old = room.name;
        room.name = name;
        done(op, `Renamed ${old} to ${name}.`);
        break;
      }
      case 'add_door':
      case 'add_window': {
        const door = op.op === 'add_door';
        const room = findRoom(plan, op.room);
        if (typeof room === 'string') { refuse(op, room); break; }
        let host: { wall: Wall; span: [number, number] } | null;
        let where: string;
        if (op.room_b) {
          const other = findRoom(plan, op.room_b);
          if (typeof other === 'string') { refuse(op, other); break; }
          host = sharedWall(plan, room, other);
          if (!host) { refuse(op, `${room.name} and ${other.name} do not share a wall.`); break; }
          where = `between ${room.name} and ${other.name}`;
        } else {
          if (!op.side) { refuse(op, 'Say which wall: north, south, east or west, or name the room on the other side.'); break; }
          host = wallOnSide(plan, room, op.side);
          if (!host) { refuse(op, `${room.name} has no wall on its ${op.side} side.`); break; }
          where = `on the ${op.side} wall of ${room.name}`;
        }
        const styles = door ? DOOR_STYLES : WINDOW_STYLES;
        const style = op.style && styles.includes(op.style as OpeningStyle) ? (op.style as OpeningStyle) : undefined;
        if (op.style && !style) { refuse(op, `"${op.style}" is not a ${door ? 'door' : 'window'} style. Choices: ${styles.join(', ')}.`); break; }
        const width = Math.round(Math.max(door ? 60 : 40, Math.min(600, op.width ?? (door ? (style === 'sliding' || style === 'double' ? 180 : 90) : 120))));
        const { wall, span } = host;
        const len = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
        const at = freeCentre(plan, wall, span, width, door);
        if (at === 'none') { refuse(op, `A ${m(width)} m ${door ? 'door' : 'window'} does not fit ${where}.`); break; }
        if (at == null) { refuse(op, `There is no free stretch of wall ${where} for a ${m(width)} m ${door ? 'door' : 'window'}.`); break; }
        plan.openings.push({
          id: uid(), wallId: wall.id, type: door ? 'door' : 'window', ...(style ? { style } : {}),
          offset: at / len, width, height: door ? 210 : style === 'french' ? 210 : 120, sill: door || style === 'french' ? 0 : 90,
        });
        done(op, `Added a ${m(width)} m ${style ? `${style} ` : ''}${door ? 'door' : 'window'} ${where}.`);
        break;
      }
      case 'remove_opening':
      case 'resize_opening': {
        const target = op.ref ? refs.get(norm(op.ref)) : undefined;
        const live = target && plan.openings.find((o) => o.id === target.id);
        if (!live) { refuse(op, `There is no "${op.ref}". Use a reference from the description, such as "door 2".`); break; }
        if (op.op === 'remove_opening') {
          plan.openings = plan.openings.filter((o) => o.id !== live.id);
          done(op, `Removed ${op.ref}.`);
          break;
        }
        const wall = plan.walls.find((w) => w.id === live.wallId);
        const len = wall ? Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y) : 0;
        const width = Math.round(op.width ?? 0);
        if (!wall || width < 40 || width > 600) { refuse(op, 'Give a width between 40 and 600 cm.'); break; }
        const c = live.offset * len;
        if (c - width / 2 < 5 || c + width / 2 > len - 5) { refuse(op, `${op.ref} cannot be ${m(width)} m wide where it is: it would run past the end of its wall.`); break; }
        const clash = plan.openings.some((o) => o.id !== live.id && o.wallId === wall.id
          && Math.min(c + width / 2, o.offset * len + o.width / 2) - Math.max(c - width / 2, o.offset * len - o.width / 2) > -8);
        if (clash) { refuse(op, `${op.ref} cannot be ${m(width)} m wide: it would run into the opening next to it.`); break; }
        live.width = width;
        done(op, `${op.ref} is now ${m(width)} m wide.`);
        break;
      }
      case 'move_wall': {
        const room = findRoom(plan, op.room);
        if (typeof room === 'string') { refuse(op, room); break; }
        if (!op.side || !op.by) { refuse(op, 'Say which wall (north, south, east or west) and how far in centimetres.'); break; }
        const by = Math.round(Math.max(-600, Math.min(600, op.by)));
        const hit = wallOnSide(plan, room, op.side);
        if (!hit) { refuse(op, `${room.name} has no wall on its ${op.side} side.`); break; }
        const b = boundsOf(room.points);
        const horiz = op.side === 'north' || op.side === 'south';
        const line = op.side === 'north' ? b.min.y : op.side === 'south' ? b.max.y : op.side === 'west' ? b.min.x : b.max.x;
        const outward = op.side === 'north' || op.side === 'west' ? -1 : 1;
        const shift = by * outward;
        const size = horiz ? b.max.y - b.min.y : b.max.x - b.min.x;
        if (size + by < 120) { refuse(op, `${room.name} would be under 1.2 m ${horiz ? 'deep' : 'wide'}.`); break; }
        // The whole straight line moves: every wall end and room corner on it. A wall
        // moved only over one room's length would leave a jog with no wall across it.
        const on = (p: Point) => Math.abs((horiz ? p.y : p.x) - line) <= 6;
        const squeezed = plan.rooms.filter((r) => r.id !== room.id && r.points.some(on)).find((r) => {
          const rb = boundsOf(r.points);
          const rsize = horiz ? rb.max.y - rb.min.y : rb.max.x - rb.min.x;
          const grows = Math.abs((horiz ? (outward < 0 ? rb.max.y : rb.min.y) : (outward < 0 ? rb.max.x : rb.min.x)) - line) > 6;
          return !r.outdoor && !grows && rsize - by < 120;
        });
        if (squeezed) { refuse(op, `That would leave ${squeezed.name} under 1.2 m ${horiz ? 'deep' : 'wide'}.`); break; }
        const move = (p: Point) => { if (on(p)) { if (horiz) p.y += shift; else p.x += shift; } };
        // Furniture standing against that wall goes with it.
        for (const f of plan.furniture) {
          const d = (horiz ? f.position.y : f.position.x) - line;
          if (Math.abs(d) <= (f.rotation % 180 === 0 ? (horiz ? f.depth : f.width) : (horiz ? f.width : f.depth)) / 2 + 30) {
            if (horiz) f.position.y += shift; else f.position.x += shift;
          }
        }
        for (const w of plan.walls) { move(w.start); move(w.end); }
        for (const r of plan.rooms) r.points.forEach(move);
        done(op, `Moved the ${op.side} wall of ${room.name} ${m(Math.abs(by))} m ${by > 0 ? 'out' : 'in'}. ${room.name} is now ${m(size + by)} m ${horiz ? 'deep' : 'wide'}.`);
        break;
      }
      case 'add_room': {
        const beside = findRoom(plan, op.room_b ?? op.room);
        if (typeof beside === 'string') { refuse(op, beside); break; }
        const name = (op.name ?? '').trim().slice(0, 40);
        if (!name || !op.side) { refuse(op, 'A new room needs a name and the side of the existing room it goes on.'); break; }
        if (plan.rooms.some((r) => norm(r.name) === norm(name))) { refuse(op, `There is already a room called ${name}.`); break; }
        const hit = wallOnSide(plan, beside, op.side);
        if (!hit) { refuse(op, `${beside.name} has no wall on its ${op.side} side to build against.`); break; }
        const b = boundsOf(beside.points);
        const horiz = op.side === 'north' || op.side === 'south';
        const sideLen = horiz ? b.max.x - b.min.x : b.max.y - b.min.y;
        const width = Math.round(Math.max(120, Math.min(1500, op.width ?? sideLen)));
        const depth = Math.round(Math.max(120, Math.min(1500, op.depth ?? 300)));
        const from = (horiz ? b.min.x : b.min.y);
        const x0 = horiz ? from : op.side === 'west' ? b.min.x - depth : b.max.x;
        const y0 = horiz ? (op.side === 'north' ? b.min.y - depth : b.max.y) : from;
        const x1 = x0 + (horiz ? width : depth), y1 = y0 + (horiz ? depth : width);
        const box: [number, number, number, number] = [x0, y0, x1, y1];
        const blocked = plan.rooms.find((r) => !r.outdoor && (() => { const rb = boundsOf(r.points); return overlap(box, [rb.min.x, rb.min.y, rb.max.x, rb.max.y], 10); })());
        if (blocked) { refuse(op, `There is no room for it there: ${blocked.name} is in the way.`); break; }
        const like = hit.wall;
        const wall = (a: Point, c: Point): Wall => ({ id: uid(), start: a, end: c, thickness: like.thickness, height: like.height, color: like.color });
        // Three new walls; the fourth is the wall the room is built against.
        const corners: Record<Side, [Point, Point, Point, Point]> = {
          north: [{ x: x0, y: y1 }, { x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }],
          south: [{ x: x0, y: y0 }, { x: x0, y: y1 }, { x: x1, y: y1 }, { x: x1, y: y0 }],
          west: [{ x: x1, y: y0 }, { x: x0, y: y0 }, { x: x0, y: y1 }, { x: x1, y: y1 }],
          east: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }],
        };
        const [c0, c1, c2, c3] = corners[op.side];
        plan.walls.push(wall({ ...c0 }, { ...c1 }), wall({ ...c1 }, { ...c2 }), wall({ ...c2 }, { ...c3 }));
        // The shared side needs a wall for its whole length: the old one may be shorter than the new room.
        const covered = overlapOnEdge(like, { a: horiz ? { x: x0, y: op.side === 'north' ? y1 : y0 } : { x: op.side === 'west' ? x1 : x0, y: y0 }, b: horiz ? { x: x1, y: op.side === 'north' ? y1 : y0 } : { x: op.side === 'west' ? x1 : x0, y: y1 }, side: op.side });
        if (!covered || covered[1] - covered[0] < (horiz ? width : width) - 8) plan.walls.push(wall({ ...c3 }, { ...c0 }));
        const floor = op.material && FLOOR_MATERIALS.some((x) => x.id === op.material) ? op.material : beside.outdoor ? 'oak' : beside.floorMaterial;
        const room: Room = { id: uid(), name, points: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], floorMaterial: floor, color: beside.color };
        plan.rooms.push(room);
        // A way in, so the new room is not sealed.
        const shared = sharedWall(plan, room, beside);
        let way = '';
        if (shared && !beside.outdoor) {
          const at = freeCentre(plan, shared.wall, shared.span, 90, true);
          if (typeof at === 'number') {
            const len = Math.hypot(shared.wall.end.x - shared.wall.start.x, shared.wall.end.y - shared.wall.start.y);
            plan.openings.push({ id: uid(), wallId: shared.wall.id, type: 'door', offset: at / len, width: 90, height: 210, sill: 0 });
            way = ` It has a door to ${beside.name}.`;
          } else way = ` It has no door yet: furniture or other openings take up the wall between it and ${beside.name}.`;
        }
        done(op, `Added ${name}, ${m(horiz ? width : depth)} x ${m(horiz ? depth : width)} m, on the ${op.side} side of ${beside.name}.${way}`);
        break;
      }
      case 'paint_walls': {
        const list = roomsFor(plan, op);
        if (typeof list === 'string') { refuse(op, list); break; }
        const color = (op.color ?? '').trim().toLowerCase();
        const laid = op.material ? materialByWord(op.material) : undefined;
        if (op.material && (!laid || laid.target === 'floor')) { refuse(op, laid ? `${laid.name} is a floor, not a wall finish.` : `"${op.material}" is not a wall finish.`); break; }
        if (!laid && !/^#[0-9a-f]{6}$/.test(color)) { refuse(op, 'Give the colour as #rrggbb.'); break; }
        if (list[0].outdoor) { refuse(op, `${list[0].name} is outdoors and has no walls to paint.`); break; }
        const finish = laid ? { color: laid.color, texture: materialTexture(laid) } : color;
        let faces = 0;
        for (const r of list) plan.walls = plan.walls.map((w) => {
          if (!structural(w)) return w;
          // An accent wall asked for in the same breath stays, whichever of the two came first.
          const key = (f: { side: number; start: number }) => `${w.id}|${f.side}|${f.start}`;
          const next = paintRoomFace(w, r, finish, (f) => (op.side ? faceSide(w, r, f) === op.side : !accents.has(key(f))));
          if (op.side) for (const f of roomFaces(w, r)) if (faceSide(w, r, f) === op.side) accents.add(key(f));
          if (next !== w) faces++;
          return next;
        });
        if (!faces) { refuse(op, `${list[0].name} has no wall on its ${op.side ?? ''} side.`); break; }
        const which = op.side ? `the ${op.side} wall` : 'the walls';
        const where = list.length > 1 ? `${list.length} rooms` : list[0].name;
        done(op, laid ? `Put ${laid.name} on ${which} of ${where}.` : `Painted ${which} of ${where}.`);
        break;
      }
      case 'paint_outside': {
        const color = (op.color ?? '').trim().toLowerCase();
        if (!/^#[0-9a-f]{6}$/.test(color)) { refuse(op, 'Give the colour as #rrggbb.'); break; }
        const faces = exteriorFaces(plan.walls.filter(structural), plan.rooms);
        if (!faces.length) { refuse(op, 'There are no outside walls to paint yet.'); break; }
        plan.walls = plan.walls.map((w) => faces.filter((f) => f.wallId === w.id).reduce((now, f) => ({ ...now, faceFinishes: withFaceFinish(now, f.face, { color }) }), w));
        done(op, 'Painted the outside walls.');
        break;
      }
      case 'swap_furniture': {
        const type = resolveItem(op.to);
        if (!type) { refuse(op, `"${op.to}" is not in the catalogue.`); break; }
        const entry = CATALOG_BY_TYPE[type];
        if (entry.pro && !options.allowPro) { refuse(op, `${entry.name} is a Pro item.`); break; }
        const found = piecesFor(plan, pieces, op);
        if (typeof found === 'string') { refuse(op, found); break; }
        let swapped = 0;
        for (const id of found.map((f) => f.id)) {
          const old = plan.furniture.find((f) => f.id === id);
          if (!old || old.type === type) continue;
          const next = swapPiece(old, type, plan.walls);
          const rest = { ...plan, furniture: plan.furniture.filter((f) => f.id !== id) };
          // Too big for the old spot: the nearest place where it does stand, with the small things out of its way.
          const made = !canStand(rest, next) && canStand(rest, old) ? makeRoom(rest, next) : undefined;
          if (made === null) continue;
          const stands = made?.find((f) => f.id === id) ?? next, moved = new Map(made?.map((f) => [f.id, f]));
          plan.furniture = carryAlong(old, stands, plan.furniture.map((f) => moved.get(f.id) ?? f)).map((f) => (f.id === id ? stands : f));
          swapped++;
        }
        if (!swapped) { refuse(op, `There is no room for ${a(entry.name)} in place of the ${found[0].name}.`); break; }
        done(op, `Swapped ${swapped > 1 ? `${swapped} pieces` : `the ${found[0].name}`} for ${a(entry.name)}.`);
        break;
      }
      case 'color_furniture': {
        const color = (op.color ?? '').trim().toLowerCase();
        const top = op.material ? worktopMaterials().find((x) => x.id === norm(op.material!).replace(/ /g, '_')) : undefined;
        if (op.material && !top) { refuse(op, `"${op.material}" is not a worktop. Choices: ${worktopMaterials().map((x) => x.id).join(', ')}.`); break; }
        if (!top && !/^#[0-9a-f]{6}$/.test(color)) { refuse(op, 'Give the colour as #rrggbb.'); break; }
        const units = norm(op.item ?? '') === 'kitchen';
        const found = units ? plan.furniture.filter((f) => isKitchenUnit(f.type)) : piecesFor(plan, pieces, op);
        if (typeof found === 'string') { refuse(op, found); break; }
        if (!found.length) { refuse(op, 'There is no fitted kitchen here.'); break; }
        const ids = new Set(found.map((f) => f.id));
        plan.furniture = plan.furniture.map((f) => (!ids.has(f.id) ? f : isKitchenUnit(f.type)
          ? { ...f, ...(hasFronts(f.type) && !top ? { color } : {}), ...(hasWorktop(f.type) && top ? { worktop: top.id } : {}) }
          : { ...f, color, tinted: true }));
        done(op, top ? 'Changed the worktop.' : units ? 'Painted the kitchen fronts.' : `Changed the colour of ${found.length > 1 ? `${found.length} pieces` : `the ${found[0].name}`}.`);
        break;
      }
      case 'join_rooms': {
        const one = findRoom(plan, op.room);
        if (typeof one === 'string') { refuse(op, one); break; }
        const two = findRoom(plan, op.room_b);
        if (typeof two === 'string') { refuse(op, two); break; }
        const shared = one.id === two.id ? null : sharedWall(plan, one, two);
        if (!shared) { refuse(op, `${one.name} and ${two.name} do not share a wall.`); break; }
        const cut = cutWall(plan, shared.wall, [shared.span]);
        const points = joined(cut.walls, one, two);
        if (!points) { refuse(op, `Taking out the wall between ${one.name} and ${two.name} does not give one room.`); break; }
        const were = `${one.name} and ${two.name}`;
        plan.walls = cut.walls;
        plan.openings = cut.openings;
        one.points = points;
        if ((op.name ?? '').trim()) one.name = op.name!.trim().slice(0, 40);
        plan.rooms = plan.rooms.filter((r) => r.id !== two.id);
        done(op, `Took out the wall between ${were}: one room of ${M2(Math.abs(polygonArea(points)))} m2.`);
        break;
      }
      case 'remove_room': {
        const room = findRoom(plan, op.room);
        if (typeof room === 'string') { refuse(op, room); break; }
        const rest = plan.rooms.filter((r) => r.id !== room.id);
        if (!room.outdoor) {
          const indoor = rest.filter((r) => !r.outdoor);
          for (const w of plan.walls.filter(structural)) {
            const mine = spansOf(w, room.points);
            if (!mine.length) continue;
            const kept = indoor.flatMap((r) => spansOf(w, r.points));
            const gone = mine.flatMap((span) => without(span, kept)).filter(([a, b]) => b - a > 10);
            if (!gone.length) continue;
            const cut = cutWall(plan, w, gone);
            plan.walls = cut.walls;
            plan.openings = cut.openings;
          }
        }
        plan.rooms = rest;
        plan.furniture = plan.furniture.filter((f) => !pointInPolygon(f.position, room.points));
        done(op, `Removed ${room.name}.`);
        break;
      }
      case 'place_furniture': {
        if (op.x == null || op.y == null) { refuse(op, 'No position was given.'); break; }
        const want = { x: origin.x + op.x, y: origin.y + op.y };
        // "dining_table" with chairs set around "dining_table 1" in the same answer
        // is that table, moved: not a second one beside it.
        const meant = /\d$/.test((op.item ?? '').trim()) ? op.item
          : ops.find((o) => o.op === 'chairs_around' && (o.item ?? '').trim().replace(/ \d+$/, '') === (op.item ?? '').trim() && /\d$/.test((o.item ?? '').trim()))?.item;
        const existing = meant ? findPiece(plan, pieces, meant, null) : null;
        const type = existing?.type ?? resolveItem(op.item);
        if (!type) { refuse(op, `"${op.item}" is not in the catalogue.`); break; }
        const entry = CATALOG_BY_TYPE[type];
        if (!existing && entry?.pro && !options.allowPro) { refuse(op, `${entry.name} is a Pro item.`); break; }
        const room = roomOf(plan, want);
        if (!room) { refuse(op, `${op.x},${op.y} is not inside a room.`); break; }
        const rotation = op.rotation != null ? ((Math.round(op.rotation) % 360) + 360) % 360 : existing?.rotation ?? 0;
        const piece = existing ?? { type, width: entry.width, depth: entry.depth };
        if (existing) lifted.delete(existing.id);
        const spot = nearestFree(plan, room, piece, want, rotation, existing?.id, lifted);
        if (!spot) { refuse(op, `There is no free space for ${a(entry?.name ?? type)} near ${op.x},${op.y} in ${room.name}.`); break; }
        if (existing) {
          const seats = isDiningTable(existing) ? seatsAt(plan.furniture, existing) : [];
          existing.position = spot;
          existing.rotation = rotation;
          landed.add(existing.id);
          if (seats.length) plan.furniture = seated(plan, existing.id, seats);
          done(op, `Moved the ${existing.name}${seats.length ? ' and its chairs' : ''} in ${room.name}.`, existing.id);
        } else {
          const id = uid();
          plan.furniture.push({
            id, type, name: entry.name, position: spot, rotation,
            width: entry.width, depth: entry.depth, height: entry.height, color: entry.color,
          });
          done(op, `Added ${a(entry.name)} to ${room.name}.`, id);
        }
        break;
      }
      case 'chairs_around': {
        const byRef = /\d$/.test((op.item ?? '').trim()) ? findPiece(plan, pieces, op.item, null) : null;
        const tables = plan.furniture.filter(isDiningTable);
        // A table placed in this same answer has no reference yet: it is the last one.
        const table = byRef && isDiningTable(byRef) ? byRef : tables[tables.length - 1];
        if (!table) { refuse(op, 'There is no table to put chairs around.'); break; }
        const set = chairsAround(plan, table.id, op.count ?? 4, undefined, !input.furniture.some((f) => f.id === table.id));
        if (op.count !== 0 && set.placed === 0) { refuse(op, `There is no room for chairs around the ${table.name}.`); break; }
        plan.furniture = set.furniture;
        done(op, `Set ${set.placed} chairs around the ${table.name}.${set.atDoor ? ` ${set.atDoor} of them where a door swings open: there is no other place in this room.` : ''}`);
        results[results.length - 1].table = table.id;
        if (set.placed < (op.count ?? 4)) refuse(op, `Only ${set.placed} chairs fit around the ${table.name} here.`, table.id);
        break;
      }
      case 'furnish_room': {
        const room = findRoom(plan, op.room);
        if (typeof room === 'string') { refuse(op, room); break; }
        const type = roomTypeOf(op.style, room.name);
        if (!type) { refuse(op, `Say what kind of room ${room.name} is (${ROOM_TYPES.join(', ')}).`); break; }
        const items = furnishOne(plan, room, type, !!options.allowPro);
        if (typeof items === 'string') { refuse(op, items); break; }
        if (items.length === 0) { refuse(op, `${room.name} is too small to furnish as ${a(roomLabel(type))}.`); break; }
        const before = plan.furniture.filter((f) => pointInPolygon(f.position, room.points)).length;
        plan.furniture = [...plan.furniture.filter((f) => !pointInPolygon(f.position, room.points)), ...items];
        done(op, `Furnished ${room.name} as ${a(roomLabel(type))}: ${items.length} pieces${before ? `, replacing ${before}` : ''}.`);
        break;
      }
      default:
        refuse(op, `"${String((op as { op?: unknown }).op)}" is not something I can do to a plan.`);
    }
  }
  // Every lifted piece must have landed by its own operation (or been cleared away
  // by furnish_room); otherwise the lifting may have let another piece onto it.
  const allLanded = liftedAtStart.every((id) => landed.has(id) || !plan.furniture.some((f) => f.id === id));
  return { out: { plan, results }, allLanded };
}

// ---- what the app can do ----------------------------------------------------------------

/** Features outside plan editing that people ask a chat box about, and where each one lives. */
const APP_FEATURES = [
  'Draw walls, half walls, fences and rooms by hand in the 2D editor; type an exact wall length by tapping its measurement.',
  '3D view, dollhouse view and first-person walk mode; time of day and a Lights switch.',
  'Several storeys with straight, L, U and spiral stairs; roofs (flat, gable, hip, shed) with roof windows.',
  'Import a photo or PDF of a plan to trace over, with a scale check and straightening.',
  'Kitchen builder: runs of base, wall and tall units with worktops.',
  'Export: PDF with a door and window schedule, DXF, and images; Photo mode for a rendered picture.',
  '2D drawing aids: dimensions, door and window tags, a Textures switch for a line drawing, Check plan.',
  'AI tools (points): design a whole plan from a brief, designer review, voice tour, room names, colour scheme, listing description, AI render.',
  'Share a plan by link; community gallery.',
];

/** What the AI bar changes itself, so the list does not tell it to send people elsewhere. */
const BAR_DOES = /^(Several storeys|AI tools)/;

/** Every textured floor and wall finish by its English name: that says more about it than its file name. */
function finishList(): string {
  const mark = { floor: '', wall: '^', both: '+' };
  return ['FINISHES, all free, none needs Pro (a material for set_floor; + also for paint_walls; ^ only for paint_walls):',
    ...MATERIAL_GROUPS.map((g) => `${g}: ${MATERIALS.filter((x) => x.group === g).map((x) => materialWord(x) + mark[x.target]).join(',')}`)].join('\n');
}

/** Everything the assistant may use or mention, generated from the app's own data. The AI bar changes
 *  storeys, paint and roofs itself (`home`); the older one-storey chat only says where they are. */
export function capabilityBrief(home = false): string {
  // Lists are packed with a bare comma: the server caps this text (MAX_CHAT_CAPABILITY_CHARS)
  // and the catalogue keeps growing.
  const groups = new Map<string, string[]>();
  for (const e of CATALOG) {
    if (e.opening) continue;
    groups.set(e.category, [...(groups.get(e.category) ?? []), e.pro ? `${e.type}*` : e.type]);
  }
  return [
    'FURNITURE (the "item" of add_furniture; * needs Pro):',
    ...[...groups].map(([category, types]) => `${category}: ${types.join(',')}`),
    `FLOORS for rooms: ${FLOOR_MATERIALS.map((x) => x.id).join(',')}`,
    `FLOORS for outdoor areas: ${OUTDOOR_MATERIALS.map((x) => x.id).join(',')}`,
    `DOOR STYLES: ${DOOR_STYLES.join(',')}`,
    `WINDOW STYLES: ${WINDOW_STYLES.join(',')}`,
    `ROOM TYPES (the "style" of furnish_room): ${ROOM_TYPES.join(',')}`,
    ...(home ? [finishList()] : []),
    ...(home ? [`WORKTOPS: ${worktopMaterials().map((x) => x.id).join(',')}`, `HOME STYLES: ${HOME_STYLES.map((s) => s.id).join(',')}`] : []),
    // Kept short: every catalogue addition eats into the server's cap on this text.
    'THE APP ALSO DOES (not yours to do; say where they are):',
    ...APP_FEATURES.filter((f) => !home || !BAR_DOES.test(f)).map((f) => `- ${f}`),
  ].join('\n');
}
