// The AI bar's view of a whole home: every storey in words, and an answer
// applied to all of them as one step.
//
// planChat.ts edits one storey. This file is the layer above it: which storey an
// edit is for, storeys added, copied, renamed or taken away, the roof, the size
// of the whole house, and storeys the assistant drew from scratch (rooms and
// openings worked out on the server, workers/design-sync/src/ai-assistant.ts).
//
// Pure (no DOM, no store), so it runs in node tests.
import { CATALOG_BY_TYPE } from '../data/furnitureCatalog';
import { storeyFromBlueprint, type BlueprintFloor } from './aiPlan';
import { boundsOf, pointInPolygon, uid } from './geometry';
import { applyPlanOps, describePlan, furnitureRefs, openingRefs, planOrigin, roomLabels, seated, type OpResult, type PlanOp } from './planChat';
import type { FloorPlan } from './planCheck';
import { DEFAULT_ROOF, roofFloorId, roofOf } from './roof';
import { isDiningTable, seatsAt } from './seating';
import { isStairs } from './stairs';
import { isFence, isHalfWall } from './fence';
import { exteriorFaces } from './exteriorFaces';
import { withFaceFinish } from './wallFaces';
import { HOME_STYLES } from '../data/homeStyles';
import { restyleStorey } from './restyle';
import type { FloorGeom, FloorInfo, FurnitureItem, Point, Roof, RoofType, Wall } from '../types';

export interface AiHome {
  floors: FloorInfo[];
  floorGeom: Record<string, FloorGeom>;
  activeFloorId: string;
}

/** One line of an answer: an edit to a storey, or to the home as a whole. */
export type HomeOp = Omit<PlanOp, 'op'> & {
  op: PlanOp['op'] | 'on_storey' | 'copy_storey' | 'remove_storey' | 'rename_storey' | 'resize_home' | 'set_roof' | 'home_style';
  storey?: string | null;
  where?: 'above' | 'below' | null;
};

/** A storey the assistant drew. Rooms count from the corner positions are measured from. */
export interface DrawnStorey { where: 'here' | 'above' | 'below'; name: string; furnished: boolean; floor: BlueprintFloor }

export interface HomeAnswer { ops: HomeOp[]; storeys: DrawnStorey[] }
/** What an account without Pro can look at, and keep only with Pro. */
export type NeedsPro = 'storey' | 'style';
export interface HomeResult { ok: boolean; message: string }

const STOREY_RISE = 282;
const MAX_STOREYS = 8;
const EMPTY: FloorGeom = { walls: [], rooms: [], furniture: [], openings: [], background: null };
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
const isEmpty = (g: FloorGeom) => !g.walls.length && !g.rooms.length;
const planOf = (g: FloorGeom): FloorPlan => ({ walls: g.walls, rooms: g.rooms, openings: g.openings, furniture: g.furniture });
const byHeight = (floors: FloorInfo[]) => [...floors].sort((a, b) => a.elevation - b.elevation);

/** Where positions are measured from: the corner of the storey on screen, or of the nearest one with something on it. */
export function homeOrigin(home: AiHome): Point {
  const here = home.floorGeom[home.activeFloorId];
  if (here && !isEmpty(here)) return planOrigin(here);
  const at = home.floors.find((f) => f.id === home.activeFloorId)?.elevation ?? 0;
  const near = home.floors.filter((f) => !isEmpty(home.floorGeom[f.id] ?? EMPTY)).sort((a, b) => Math.abs(a.elevation - at) - Math.abs(b.elevation - at))[0];
  return near ? planOrigin(home.floorGeom[near.id]) : { x: 0, y: 0 };
}

/** The floor a flight of stairs takes up, [left, top, right, bottom]. */
function footprint(f: FurnitureItem): [number, number, number, number] {
  const turned = Math.round(f.rotation / 90) % 2 !== 0;
  const hw = (turned ? f.depth : f.width) / 2, hd = (turned ? f.width : f.depth) / 2;
  return [f.position.x - hw, f.position.y - hd, f.position.x + hw, f.position.y + hd];
}

/** What the server needs to draw a storey that fits this home, in centimetres from the corner positions are measured from. */
export interface HomeFrame {
  width: number;
  depth: number;
  empty: boolean;
  /** Is the storey on screen the lowest one? It gets the front door. */
  ground: boolean;
  /** Stairs on the storey on screen, and on the one below it: where they come up. */
  stairsHere: [number, number, number, number][];
  stairsBelow: [number, number, number, number][];
}

export function homeFrame(home: AiHome): HomeFrame {
  const origin = homeOrigin(home);
  const here = home.floorGeom[home.activeFloorId] ?? EMPTY;
  const ordered = byHeight(home.floors);
  const below = ordered[ordered.findIndex((f) => f.id === home.activeFloorId) - 1];
  const size = isEmpty(here) ? Object.values(home.floorGeom).find((g) => !isEmpty(g)) : here;
  const box = size ? boundsOf([...size.walls.flatMap((w) => [w.start, w.end]), ...size.rooms.filter((r) => !r.outdoor).flatMap((r) => r.points)]) : null;
  const stairs = (g: FloorGeom | undefined) => (g?.furniture ?? []).filter(isStairs).slice(0, 4)
    .map((f) => footprint(f).map((v, i) => Math.round(v - (i % 2 ? origin.y : origin.x))) as [number, number, number, number]);
  return {
    width: box ? Math.round(box.max.x - box.min.x) : 0, depth: box ? Math.round(box.max.y - box.min.y) : 0, empty: isEmpty(here), ground: !below,
    stairsHere: stairs(here), stairsBelow: stairs(below && home.floorGeom[below.id]),
  };
}

// ---- describe ---------------------------------------------------------------------

/** The whole home in words: the storey on screen in full, the others in short. `max` characters at most. */
export function describeHome(home: AiHome, max: number): string | null {
  const origin = homeOrigin(home);
  const ordered = byHeight(home.floors);
  const active = ordered.findIndex((f) => f.id === home.activeFloorId);
  const roof = roofOf(home.floors);
  const title = ordered[active]?.name ?? 'This storey';
  const head = [
    `STOREYS, from the ground up: ${ordered.map((f) => `"${f.name}"${f.id === home.activeFloorId ? ' (on screen)' : ''}`).join(', ')}. Roof: ${roof ? roof.type : 'none'}.`,
  ];
  const cm = (v: number) => Math.round(v);
  const others = (brief: boolean) => ordered.filter((f) => f.id !== home.activeFloorId).map((f) => {
    const g = home.floorGeom[f.id] ?? EMPTY;
    if (isEmpty(g)) return `"${f.name}": empty.`;
    const labels = roomLabels(g);
    const rooms = g.rooms.map((r) => {
      const b = boundsOf(r.points);
      const items = brief ? [] : [...furnitureRefs(g)].filter(([, p]) => p.type !== 'ceiling_light' && pointInPolygon(p.position, r.points)).map(([ref]) => ref);
      return `${labels.get(r.id)} x ${cm(b.min.x - origin.x)}-${cm(b.max.x - origin.x)} y ${cm(b.min.y - origin.y)}-${cm(b.max.y - origin.y)}${items.length ? ` [${items.join(', ')}]` : ''}`;
    });
    return `"${f.name}": ${rooms.join('; ') || 'walls without rooms'}.`;
  });
  const here = planOf(home.floorGeom[home.activeFloorId] ?? EMPTY);
  // In full first; then the other storeys without furniture; then this one without positions.
  for (const [positions, brief] of [[true, false], [true, true], [false, true]] as const) {
    const rest = others(brief);
    const text = [...head, `ON SCREEN: ${describePlan(here, title, { positions })}`, ...(rest.length ? ['THE OTHER STOREYS, measured from the same corner:', ...rest] : [])].join('\n');
    if (text.length <= max) return text;
  }
  return null;
}

// ---- apply ------------------------------------------------------------------------

const ROOFS: Record<string, RoofType | null> = { gable: 'gable', hip: 'hip', shed: 'shed', flat: 'flat', none: null };

/** Each room's furniture keeps to its walls and its place when the room changes size. */
function resized(g: FloorGeom, origin: Point, fx: number, fy: number): FloorGeom {
  const at = (p: Point): Point => ({ x: origin.x + (p.x - origin.x) * fx, y: origin.y + (p.y - origin.y) * fy });
  const rooms = g.rooms.map((r) => ({ ...r, points: r.points.map(at) }));
  const furniture = g.furniture.map((f) => {
    const room = g.rooms.find((r) => pointInPolygon(f.position, r.points));
    if (!room) return { ...f, position: at(f.position) };
    const was = boundsOf(room.points), now = boundsOf(room.points.map(at));
    const box = footprint(f);
    const slide = (v: number, half: number, a0: number, a1: number, b0: number, b1: number) => {
      const free = a1 - a0 - 2 * half, room2 = b1 - b0 - 2 * half;
      return free <= 1 || room2 <= 1 ? (b0 + b1) / 2 : b0 + half + Math.max(0, Math.min(1, (v - a0 - half) / free)) * room2;
    };
    return { ...f, position: {
      x: slide(f.position.x, (box[2] - box[0]) / 2, was.min.x, was.max.x, now.min.x, now.max.x),
      y: slide(f.position.y, (box[3] - box[1]) / 2, was.min.y, was.max.y, now.min.y, now.max.y),
    } };
  });
  const out: FloorGeom = { ...g, rooms, furniture, walls: g.walls.map((w) => ({ ...w, start: at(w.start), end: at(w.end) })) };
  for (const table of g.furniture.filter(isDiningTable)) {
    const ids = new Set(seatsAt(g.furniture, table).map((s) => s.id));
    const seats = out.furniture.filter((f) => ids.has(f.id));
    if (seats.length) out.furniture = seated(planOf(out), table.id, seats);
  }
  return out;
}

/** What the copied storey is called: "Ground floor" above becomes "Upper floor" when that is free. */
function freeName(home: AiHome, wanted: string): string {
  const taken = new Set(home.floors.map((f) => norm(f.name)));
  if (!taken.has(norm(wanted))) return wanted;
  for (let n = 2; ; n++) if (!taken.has(norm(`${wanted} ${n}`))) return `${wanted} ${n}`;
}

/** Put a storey directly above or below another; what was there moves up or down. */
function insertStorey(home: AiHome, besideId: string, where: 'above' | 'below', name: string, geom: FloorGeom): string {
  const beside = home.floors.find((f) => f.id === besideId)!;
  const ordered = byHeight(home.floors);
  const next = ordered[ordered.indexOf(beside) + (where === 'above' ? 1 : -1)];
  const elevation = beside.elevation + (where === 'above' ? STOREY_RISE : -STOREY_RISE);
  const id = uid();
  const moved = next && Math.abs(next.elevation - elevation) < STOREY_RISE - 1
    ? home.floors.map((f) => (where === 'above' ? f.elevation > beside.elevation : f.elevation < beside.elevation)
      ? { ...f, elevation: f.elevation + (where === 'above' ? STOREY_RISE : -STOREY_RISE) } : f)
    : home.floors;
  const roof = roofOf(home.floors), wasTop = roofFloorId(home.floors);
  home.floors = [...moved, { id, name: freeName(home, name), elevation }];
  // The roof moves up with the house.
  const top = roofFloorId(home.floors);
  if (roof && top !== wasTop) home.floors = home.floors.map((f) => { const { roof: _old, ...rest } = f; return f.id === top ? { ...rest, roof } : rest; });
  const facade = beside.facade;
  if (facade) home.floors = home.floors.map((f) => (f.id === id ? { ...f, facade } : f));
  home.floorGeom = { ...home.floorGeom, [id]: geom };
  return id;
}

/** A drawn storey gets the outside walls of the one it stands on. */
function sameOutside(geom: FloorGeom, like: FloorGeom): FloorGeom {
  const votes = new Map<string, { finish: { color: string; texture?: Wall['texture'] }; length: number }>();
  const solid = (g: FloorGeom) => g.walls.filter((w) => !isFence(w) && !isHalfWall(w));
  for (const { wallId, face } of exteriorFaces(solid(like), like.rooms)) {
    const w = like.walls.find((x) => x.id === wallId)!;
    const own = w.faceFinishes?.find((x) => x.side === face.side && x.start <= 0.5 && x.end >= 0.5) ?? w;
    if (!own.color && !own.texture) continue; // plain: the app's own outside walls
    const finish = { color: own.color ?? '#ffffff', texture: own.texture };
    const key = JSON.stringify(finish), was = votes.get(key);
    votes.set(key, { finish, length: (was?.length ?? 0) + Math.hypot(w.end.x - w.start.x, w.end.y - w.start.y) });
  }
  const best = [...votes.values()].sort((a, b) => b.length - a.length)[0]?.finish;
  if (!best) return geom;
  const faces = exteriorFaces(solid(geom), geom.rooms);
  return { ...geom, walls: geom.walls.map((w) => faces.filter((f) => f.wallId === w.id).reduce((now, f) => ({ ...now, faceFinishes: withFaceFinish(now, f.face, best) }), w)) };
}

/** Nothing may stand where the stairs from below come up. */
function clearOfStairs(furniture: FurnitureItem[], below: FloorGeom | undefined): FurnitureItem[] {
  const holes = (below?.furniture ?? []).filter(isStairs).map(footprint);
  return furniture.filter((f) => CATALOG_BY_TYPE[f.type]?.mountY != null || !holes.some((h) => {
    const b = footprint(f);
    return Math.min(h[2], b[2]) - Math.max(h[0], b[0]) > 2 && Math.min(h[3], b[3]) - Math.max(h[1], b[1]) > 2;
  }));
}

/**
 * Apply a whole answer to a copy of the home. Lines run in order on the storey on
 * screen until `on_storey` names another; storeys that were drawn come after them.
 * `show` is the storey to have on screen afterwards: the one that changed.
 */
export function applyHome(input: AiHome, answer: HomeAnswer, options: { allowPro?: boolean } = {}): { home: AiHome; results: HomeResult[]; changed: boolean; needsPro: NeedsPro | null } {
  const home: AiHome = { floors: input.floors.map((f) => ({ ...f })), floorGeom: { ...input.floorGeom }, activeFloorId: input.activeFloorId };
  const origin = homeOrigin(input);
  const refs = new Map(Object.entries(input.floorGeom).map(([id, g]) => [id, { pieces: furnitureRefs(g), openings: openingRefs(g) }]));
  const results: HomeResult[] = [];
  const say = (ok: boolean, message: string) => results.push({ ok, message });
  let needsPro: NeedsPro | null = null;
  let at = home.activeFloorId;
  /** After on_storey storey=all: every storey gets the same lines. */
  let everywhere = false;
  let waiting: PlanOp[] = [];
  const touched: string[] = [];

  const find = (name: string | null | undefined): FloorInfo | null => {
    const want = norm(name ?? '');
    const found = home.floors.filter((f) => norm(f.name) === want);
    const loose = found.length ? found : want ? home.floors.filter((f) => norm(f.name).includes(want) || want.includes(norm(f.name))) : [];
    return loose.length === 1 ? loose[0] : null;
  };
  const unknown = (name: string | null | undefined) => say(false, `There is no storey called "${name ?? ''}". Storeys: ${home.floors.map((f) => f.name).join(', ')}.`);
  const flush = () => {
    if (!waiting.length) return;
    const ops = waiting;
    waiting = [];
    const run = (id: string) => {
      const g = home.floorGeom[id];
      const out = applyPlanOps(planOf(g), ops, { allowPro: options.allowPro, origin, refs: refs.get(id) });
      home.floorGeom = { ...home.floorGeom, [id]: { ...g, ...out.plan } };
      if (out.results.some((r: OpResult) => r.ok)) touched.push(id);
      return out.results;
    };
    if (!everywhere) { for (const r of run(at)) say(r.ok, r.message); return; }
    // A line for every storey counts as done when one of them had something to change.
    const all = byHeight(home.floors).filter((f) => !isEmpty(home.floorGeom[f.id])).flatMap((f) => run(f.id));
    for (const op of ops) {
      const mine = all.filter((r) => r.op === op), good = mine.filter((r) => r.ok);
      for (const r of good.length ? good : mine.slice(0, 1)) say(r.ok, r.message);
    }
  };

  for (const op of answer.ops.slice(0, 40)) {
    switch (op.op) {
      case 'on_storey': {
        flush();
        everywhere = /^(all|every|\*)/i.test((op.storey ?? '').trim()) && !find(op.storey);
        if (everywhere) break;
        const f = find(op.storey ?? op.name);
        if (f) at = f.id; else unknown(op.storey ?? op.name);
        break;
      }
      case 'rename_storey': {
        flush();
        const f = op.storey ? find(op.storey) : home.floors.find((x) => x.id === at) ?? null;
        const name = (op.name ?? '').trim().slice(0, 40);
        if (!f) { unknown(op.storey); break; }
        if (!name) { say(false, 'No new name was given.'); break; }
        home.floors = home.floors.map((x) => (x.id === f.id ? { ...x, name } : x));
        touched.push(f.id);
        say(true, `Renamed ${f.name} to ${name}.`);
        break;
      }
      case 'copy_storey': {
        flush();
        if (home.floors.length >= MAX_STOREYS) { say(false, `A home has at most ${MAX_STOREYS} storeys here.`); break; }
        const src = home.floorGeom[at];
        if (isEmpty(src)) { say(false, 'There is nothing on this storey to copy.'); break; }
        const where = op.where === 'below' ? 'below' : 'above';
        const ids = new Map(src.walls.map((w) => [w.id, uid()]));
        const copy: FloorGeom = {
          walls: src.walls.map((w) => ({ ...w, id: ids.get(w.id)! })),
          rooms: src.rooms.filter((r) => !r.outdoor).map((r) => ({ ...r, id: uid(), points: r.points.map((p) => ({ ...p })) })),
          // The front door and the garage door stay on the ground.
          openings: src.openings.filter((o) => !/^(front|garage)/.test(o.style ?? '')).map((o) => ({ ...o, id: uid(), wallId: ids.get(o.wallId) ?? o.wallId })),
          furniture: [], background: null,
        };
        const from = home.floors.find((f) => f.id === at)!.name;
        at = insertStorey(home, at, where, (op.name ?? '').trim().slice(0, 40) || (where === 'above' ? 'Upper floor' : 'Basement'), copy);
        touched.push(at);
        say(true, `Added ${home.floors.find((f) => f.id === at)!.name} with the walls and rooms of ${from}.`);
        break;
      }
      case 'remove_storey': {
        flush();
        const f = find(op.storey ?? op.name);
        if (!f) { unknown(op.storey ?? op.name); break; }
        if (home.floors.length < 2) { say(false, 'A home needs at least one storey.'); break; }
        const roof = roofOf(home.floors);
        home.floors = home.floors.filter((x) => x.id !== f.id);
        const top = roofFloorId(home.floors);
        if (roof) home.floors = home.floors.map((x) => (x.id === top ? { ...x, roof } : x));
        const geom = { ...home.floorGeom };
        delete geom[f.id];
        home.floorGeom = geom;
        const nearest = [...home.floors].sort((a, b) => Math.abs(a.elevation - f.elevation) - Math.abs(b.elevation - f.elevation))[0].id;
        if (at === f.id) at = nearest;
        if (home.activeFloorId === f.id) home.activeFloorId = nearest;
        touched.push(nearest);
        say(true, `Removed ${f.name}.`);
        break;
      }
      case 'resize_home': {
        flush();
        const frame = homeFrame({ ...home, activeFloorId: at });
        if (!frame.width || !frame.depth) { say(false, 'There is nothing to resize yet.'); break; }
        const fx = op.width ? op.width / frame.width : 1, fy = op.depth ? op.depth / frame.depth : 1;
        if (fx === 1 && fy === 1) { say(false, 'Give the new width and depth in centimetres.'); break; }
        if (Math.min(fx, fy) < 0.4 || Math.max(fx, fy) > 3) { say(false, 'That is too far from the size it has now.'); break; }
        home.floorGeom = Object.fromEntries(Object.entries(home.floorGeom).map(([id, g]) => [id, resized(g, origin, fx, fy)]));
        touched.push(at);
        say(true, `The house is now ${((frame.width * fx) / 100).toFixed(1)} x ${((frame.depth * fy) / 100).toFixed(1)} m.`);
        break;
      }
      case 'home_style': {
        flush();
        const style = HOME_STYLES.find((s) => s.id === norm(op.style ?? '').replace(/ /g, '-'));
        if (!style) { say(false, `Styles: ${HOME_STYLES.map((s) => s.id).join(', ')}.`); break; }
        if (!options.allowPro) needsPro = 'style';
        // The whole home, unless a storey was named.
        for (const f of home.floors) if (at === input.activeFloorId || f.id === at) { home.floorGeom = { ...home.floorGeom, [f.id]: restyleStorey(home.floorGeom[f.id], style) }; touched.push(f.id); }
        say(true, `The home is now in the ${style.name} style.`);
        break;
      }
      case 'set_roof': {
        flush();
        const type = ROOFS[norm(op.style ?? '')];
        if (type === undefined) { say(false, 'Roofs: gable, hip, shed, flat, none.'); break; }
        const old = roofOf(home.floors), top = roofFloorId(home.floors);
        const color = /^#[0-9a-f]{6}$/i.test(op.color ?? '') ? op.color! : undefined;
        home.floors = home.floors.map((f) => {
          const { roof: _old, ...rest } = f;
          return f.id === top && type ? { ...rest, roof: { ...(old ?? DEFAULT_ROOF), type, ...(color ? { color } : {}) } as Roof } : rest;
        });
        touched.push(at);
        say(true, type ? `Put a ${type} roof on the house.` : 'Took the roof off.');
        break;
      }
      default:
        waiting.push(op as PlanOp);
    }
  }
  flush();

  // Storeys drawn from scratch: "here" first, then upwards or downwards from it.
  const base = home.activeFloorId;
  let above = base, below = base;
  for (const [i, s] of answer.storeys.slice(0, 3).entries()) {
    if (s.where !== 'here' && home.floors.length >= MAX_STOREYS) { say(false, `A home has at most ${MAX_STOREYS} storeys here.`); continue; }
    // Its stairwell gets stairs when a storey drawn after it stands on top, and a cellar's always do.
    const stairs = s.where === 'below' || answer.storeys.slice(i + 1, 3).some((o) => o.where === 'above');
    const geom = storeyFromBlueprint(s.floor, { at: origin, allowPro: !!options.allowPro, furnished: s.furnished, stairs });
    const name = s.name.trim().slice(0, 40);
    if (s.where === 'here') {
      const old = home.floorGeom[base];
      home.floorGeom = { ...home.floorGeom, [base]: { ...geom, rooms: [...geom.rooms, ...old.rooms.filter((r) => r.outdoor)], background: old.background } };
      touched.push(base);
      say(true, `Drew ${home.floors.find((f) => f.id === base)!.name}: ${geom.rooms.length} rooms.`);
      continue;
    }
    if (s.where === 'above') {
      geom.furniture = clearOfStairs(geom.furniture, home.floorGeom[above]);
      above = insertStorey(home, above, 'above', name || 'Upper floor', sameOutside(geom, home.floorGeom[above]));
      touched.push(above);
    } else {
      below = insertStorey(home, below, 'below', name || 'Basement', geom);
      touched.push(below);
    }
    say(true, `Added ${home.floors[home.floors.length - 1].name}: ${geom.rooms.length} rooms.`);
  }

  const changed = results.some((r) => r.ok);
  if (!options.allowPro && home.floors.length > input.floors.length) needsPro = 'storey';
  // Show where it happened: a new storey first, else the last one that changed.
  const show = above !== base ? above : below !== base ? below : touched.includes(home.activeFloorId) ? home.activeFloorId : touched[touched.length - 1];
  if (show && home.floorGeom[show]) home.activeFloorId = show;
  return { home, results, changed, needsPro };
}

/**
 * The first answer and, when the app refused part of it, the second one on top. What the second
 * puts right is no longer worth a mention. A second answer that clears something away and then
 * does not get the new piece in is worse than none: the home stays as the first one left it.
 */
export function applyAnswers(home: AiHome, answers: Parameters<typeof applyHome>[1][], options: Parameters<typeof applyHome>[2]) {
  const step = (from: AiHome, answer: Parameters<typeof applyHome>[1]) => {
    const out = applyHome(from, answer, options);
    return { home: out.home, changed: out.changed, needsPro: out.needsPro, refused: out.results.filter((r) => !r.ok).map((r) => r.message) };
  };
  const pieces = (h: AiHome) => Object.values(h.floorGeom).reduce((n, g) => n + g.furniture.length, 0);
  const first = step(home, answers[0]);
  if (!answers[1]) return first;
  const second = step(first.home, answers[1]);
  if (second.refused.length && pieces(second.home) < pieces(first.home)) return first;
  return { ...second, changed: first.changed || second.changed, needsPro: first.needsPro ?? second.needsPro };
}
