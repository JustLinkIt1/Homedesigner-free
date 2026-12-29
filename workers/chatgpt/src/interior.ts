/**
 * Beds, sofas, floors and wall colours, as the assistant asks for them.
 *
 * The rooms are furnished here with the app's own furnisher, and the result
 * travels as "changes" to the plan (src/lib/planChanges.ts): the window and the
 * app both read those already. Furnishing here rather than in the window means
 * the answer can say what really stands in each room, so that the assistant
 * does not pass off a suggestion as something that was done.
 */
import { CATALOG_BY_TYPE } from '../../../src/data/furnitureCatalog';
import { MATERIAL_BY_ID, materialUrl } from '../../../src/data/materials';
import { blueprintToSnapshot, furnishFloor, type PieceSwaps } from '../../../src/lib/aiPlan';
import { planChanges, type FloorChanges } from '../../../src/lib/planChanges';
import { paintRoomFace } from '../../../src/lib/roomPlanner';
import type { FloorGeom } from '../../../src/types';
import type { PlanRoomType } from '../../design-sync/src/ai-plan';
import { kitchenLine, readSpec, withKitchen, type KitchenSaid } from './kitchen';
import { PlanProblem, type Drawn } from './plan';

/** For each choice, the pieces to try in order. Where the first does not fit, the
 *  next one stands there instead, and the answer says so (PIECE has the words). */
const BEDS: Record<string, PieceSwaps> = {
  low_oak: { bed_double: ['bed_platform_oak'], bed_single: ['bed_single_upholstered', 'bed_single'] },
  upholstered: { bed_double: ['bed_king_upholstered', 'bed_platform_oak'], bed_single: ['bed_single_upholstered', 'bed_single'] },
  four_poster: { bed_double: ['bed_double'], bed_single: ['bed_single_upholstered', 'bed_single'] },
};
const SOFAS: Record<string, PieceSwaps> = {
  grey_three_seat: { sofa: ['sofa_three_seat', 'sofa'] }, grey_two_seat: { sofa: ['sofa'] },
  green_loveseat: { sofa: ['sofa_loveseat'] }, tan_leather: { sofa: ['sofa_leather', 'sofa'] },
};
const PIECE: Record<string, string> = {
  bed_platform_oak: 'low oak platform bed', bed_king_upholstered: 'wide upholstered bed', bed_single_upholstered: 'low upholstered single bed',
  bed_single: 'plain single bed', bed_double: 'high-post double bed',
  sofa_three_seat: 'grey three-seat sofa', sofa: 'grey two-seat sofa', sofa_loveseat: 'small green sofa', sofa_leather: 'tan leather sofa',
};
const FLOORS: Record<string, string> = {
  light_wood: 'laminate_floor_02', oak: 'wood_floor', walnut: 'laminate_floor_03', herringbone: 'herringbone_parquet', dark_wood: 'dark_wooden_planks',
  cream_tile: 'floor_tiles_06', stone_tile: 'floor_tiles_02', terracotta: 'brown_floor_tiles', white_marble: 'marble_01', terrazzo: 'terrazzo_tiles', concrete: 'concrete_floor_worn_02',
};
export const CHOICES = { beds: Object.keys(BEDS), sofa: Object.keys(SOFAS), floor: Object.keys(FLOORS) };

/** A floor for the whole home goes into the dry rooms; wet rooms keep their tiles unless named. */
const DRY = new Set<PlanRoomType>(['living', 'open_living', 'dining', 'bedroom', 'hallway', 'office', 'playroom', 'stairwell']);
const UNPAINTED = new Set<PlanRoomType>(['garage', 'storage']);

interface Look { beds?: string; sofa?: string; floor?: string; walls?: string }
const KEYS = ['beds', 'sofa', 'floor', 'walls'] as const;

function readLook(value: unknown, where: string): Look {
  const row = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const look: Look = {};
  for (const key of KEYS) {
    const asked = row[key];
    if (asked === undefined || asked === null || asked === '') continue;
    const ok = typeof asked === 'string' && (key === 'walls' ? /^#[0-9a-f]{6}$/i.test(asked) : CHOICES[key].includes(asked));
    if (!ok) throw new PlanProblem(`${where}: ${key} must be ${key === 'walls' ? 'a colour like #f3efe6' : `one of ${CHOICES[key as 'beds'].join(', ')}`}.`);
    look[key] = asked as string;
  }
  return look;
}

export interface RoomLook { furniture: string[]; floor: string; walls: string }
export interface Dressed { changes: FloorChanges[] | null; rooms: Map<string, RoomLook>; done: string[]; remarks: string[]; kitchen?: KitchenSaid }

const counted = (names: string[]) => [...new Set(names)].map((name) => {
  const n = names.filter((other) => other === name).length;
  return n > 1 ? `${n} x ${name}` : name;
});

const listed = (furniture: { type: string }[]) => counted(furniture.filter((f) => f.type !== 'ceiling_light').map((f) => CATALOG_BY_TYPE[f.type].name));

/** `kitchen` is what was asked for a fitted kitchen; nothing means none was asked for. */
export function dress({ plan }: Drawn, wanted: unknown, kitchen?: unknown): Dressed {
  const input = (wanted && typeof wanted === 'object' ? wanted : {}) as Record<string, unknown>;
  const whole = readLook(input, 'interior');
  const remarks: string[] = [];
  const own = new Map<string, Look>();
  const known = new Map(plan.floors.flatMap((f) => f.rooms).map((r) => [r.id, r]));
  for (const entry of Array.isArray(input.rooms) ? input.rooms.slice(0, 60) : []) {
    const id = String((entry as Record<string, unknown> | null)?.room);
    if (!known.has(id)) { remarks.push(`Nothing was changed in "${id.slice(0, 20)}": there is no room with that id.`); continue; }
    own.set(id, readLook(entry, `interior for ${id}`));
  }

  const snap = blueprintToSnapshot(plan, { allowPro: false });
  const drawn = snap.floors!.map((f) => snap.floorGeom![f.id]);
  const rooms = new Map<string, RoomLook>();
  const looks = new Map<string, Look>();
  const placed = new Map<string, string[]>();
  const now = drawn.map((geom, level): FloorGeom => {
    const { rooms: planned } = plan.floors[level];
    for (const room of planned) {
      const mine = own.get(room.id) ?? {};
      looks.set(room.id, {
        beds: mine.beds ?? whole.beds ?? 'low_oak', sofa: mine.sofa ?? whole.sofa ?? 'grey_two_seat',
        floor: mine.floor ?? (DRY.has(room.type) ? whole.floor : undefined), walls: mine.walls ?? (UNPAINTED.has(room.type) ? undefined : whole.walls),
      });
    }
    const swaps = (id: string): PieceSwaps => ({ ...BEDS[looks.get(id)!.beds!], ...SOFAS[looks.get(id)!.sofa!] });
    const upstairs = level < plan.floors.length - 1;
    const perRoom = planned.map((room) => (plan.furnished ? furnishFloor({ ...plan.floors[level], rooms: [room] }, false, upstairs, swaps(room.id)) : []));
    let { walls } = geom;
    const finished = geom.rooms.map((room, i) => {
      const { id } = planned[i];
      const look = looks.get(id)!;
      placed.set(id, perRoom[i].map((f) => f.type).filter((type) => type in PIECE));
      if (look.walls) walls = walls.map((wall) => paintRoomFace(wall, room, look.walls!));
      rooms.set(id, {
        furniture: listed(perRoom[i]),
        floor: look.floor ?? 'standard', walls: look.walls ?? 'standard',
      });
      if (!look.floor) return room;
      const m = MATERIAL_BY_ID[FLOORS[look.floor]];
      return { ...room, color: m.color, floorMaterial: '', texture: { src: materialUrl(m.id), scaleCm: m.scaleCm, roughness: m.roughness, metalness: m.metalness } };
    });
    return { ...geom, furniture: perRoom.flat(), rooms: finished, walls };
  });

  // What was asked for and did not happen is said, room by room.
  if (!plan.furnished && (whole.beds || whole.sofa)) remarks.push('The home is drawn without furniture, so the bed and sofa styles changed nothing.');
  for (const [id, stands] of placed) {
    const { name } = known.get(id)!;
    for (const [key, choices, kind] of [['beds', BEDS, 'bed'], ['sofa', SOFAS, 'sofa']] as const) {
      const asked = own.get(id)?.[key] ?? whole[key];
      if (!asked) continue;
      const there = stands.find((type) => type.startsWith(kind));
      if (!there) { if (own.get(id)?.[key]) remarks.push(`${name} has no ${kind}, so the ${kind} style changed nothing there.`); }
      else if (!Object.values(choices[asked]).some((tries) => tries[0] === there)) remarks.push(`${name} got a ${PIECE[there]}: the ${kind} asked for does not fit there.`);
    }
  }
  const done = counted([...placed.values()].flat().map((type) => PIECE[type]));
  const floors = [...new Set([...looks.values()].flatMap((l) => (l.floor ? [l.floor.replace('_', ' ')] : [])))];
  const colours = [...new Set([...looks.values()].flatMap((l) => (l.walls ? [l.walls] : [])))];
  if (floors.length) done.push(`new floors (${floors.join(', ')})`);
  if (colours.length) done.push(`walls painted ${colours.join(', ')}`);
  let said: KitchenSaid | undefined;
  if (kitchen && typeof kitchen === 'object') {
    const asked = readSpec(kitchen);
    const wish = (kitchen as Record<string, unknown>).room;
    const every = plan.floors.flatMap((f, level) => f.rooms.map((room) => ({ room, level })));
    const at = wish === undefined || wish === '' ? every.find((r) => r.room.type === 'kitchen') ?? every.find((r) => r.room.type === 'open_living') : every.find((r) => r.room.id === wish);
    if (!at) remarks.push('No kitchen was fitted: there is no kitchen or open living room with that id.');
    else if (!plan.furnished) remarks.push('No kitchen was fitted: the home is drawn without furniture.');
    else {
      const fitted = withKitchen(plan, at.level, at.room.id, now[at.level].furniture, asked);
      now[at.level] = { ...now[at.level], furniture: fitted.furniture };
      const { x, y, w, h } = at.room;
      rooms.get(at.room.id)!.furniture = listed(fitted.furniture.filter((f) => f.position.x > x && f.position.x < x + w && f.position.y > y && f.position.y < y + h));
      said = fitted.said;
      done.push(kitchenLine(said));
      remarks.push(...fitted.remarks);
    }
  }
  return { changes: planChanges(drawn, now), rooms, done, remarks, kitchen: said };
}
