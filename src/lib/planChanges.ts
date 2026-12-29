// What someone changed by hand in the assistant's window, carried in the link
// (lib/planLink.ts) so that it is still there when the plan opens in the app.
//
// The plan itself rebuilds the walls, doors and rooms in a fixed order, so a
// change only names a position in that order. Reading is strict, because a link
// is input from outside: free catalogue pieces and kitchen units, library
// materials and sane numbers only. Anything else drops the whole set, and the plan opens as drawn.
import { CATALOG_BY_TYPE } from '../data/furnitureCatalog';
import { MATERIAL_BY_ID, materialUrl } from '../data/materials';
import type { MaybeFloored } from '../store/designStore';
import type { CustomTexture, FloorGeom, FurnitureItem, WallFaceFinish } from '../types';
import { uid } from './geometry';
import { hasWorktop, isKitchenUnit } from './kitchenUnits';

type Piece = [type: string, x: number, y: number, rotation: number, width: number, depth: number, height: number, elevation: number, color: string, flags: number, worktop?: string];
type Face = [start: number, end: number, side: number, color: string, material: string];
type Finish = [index: number, color: string, floor: string, material: string];
export type FloorChanges = [pieces: Piece[], floors: Finish[], walls: [index: number, faces: Face[]][]];

const HEX = /^#[0-9a-f]{6}$/i;
const MAX_PIECES = 250;
/** A fitted kitchen arrives whole, as the ready-made ones on the site do
 *  (lib/starterPlan.ts), built-in appliances included. No other Pro piece does. */
const MAX_FITTED = 90;
const fitted = (type: string) => isKitchenUnit(type) || type === 'bar_stool';
const round = (n: number, digits = 1) => Number(n.toFixed(digits));

const materialOf = (texture?: CustomTexture): string => /textures\/([a-z0-9_]+)\.webp/.exec(texture?.src ?? '')?.[1] ?? '';
const textureOf = (id: string): CustomTexture | undefined => {
  const m = MATERIAL_BY_ID[id];
  return m && { src: materialUrl(m.id), scaleCm: m.scaleCm, roughness: m.roughness, metalness: m.metalness };
};

/** The changes between the plan as drawn and as it is now; null when none. */
export function planChanges(drawn: FloorGeom[], now: FloorGeom[]): FloorChanges[] | null {
  if (drawn.every((geom, i) => geom.furniture === now[i].furniture && geom.rooms === now[i].rooms && geom.walls === now[i].walls)) return null;
  return drawn.map((before, i) => {
    const after = now[i];
    return [
      after.furniture.slice(0, MAX_PIECES).map((f): Piece => [
        f.type, round(f.position.x), round(f.position.y), round(f.rotation), round(f.width), round(f.depth), round(f.height), round(f.elevation ?? 0),
        f.color, (f.tinted ? 1 : 0) + (f.resized ? 2 : 0) + (f.mirrored ? 4 : 0) + (f.handles === 'none' ? 8 : 0) + (f.underLight ? 16 : 0) + (f.integratedHood ? 32 : 0),
        ...(f.worktop && hasWorktop(f.type) ? [f.worktop] as [string] : [] as []),
      ]),
      before.rooms.flatMap((room, at): Finish[] => {
        const same = after.rooms.find((r) => r.id === room.id);
        return same && same !== room ? [[at, same.color, same.floorMaterial, materialOf(same.texture)]] : [];
      }),
      before.walls.flatMap((wall, at): [number, Face[]][] => {
        const same = after.walls.find((w) => w.id === wall.id);
        return same && same.faceFinishes !== wall.faceFinishes
          ? [[at, (same.faceFinishes ?? []).map((f): Face => [round(f.start, 5), round(f.end, 5), f.side, f.color, materialOf(f.texture)])]] : [];
      }),
    ];
  });
}

const num = (v: unknown, low: number, high: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= low && v <= high;
const hex = (v: unknown): v is string => typeof v === 'string' && HEX.test(v);
const known = (id: unknown): id is string => id === '' || (typeof id === 'string' && Object.prototype.hasOwnProperty.call(MATERIAL_BY_ID, id));

function piece(value: unknown): FurnitureItem | null {
  if (!Array.isArray(value)) return null;
  const [type, x, y, rotation, width, depth, height, elevation, color, flags, worktop] = value as unknown[];
  const entry = typeof type === 'string' && Object.prototype.hasOwnProperty.call(CATALOG_BY_TYPE, type) ? CATALOG_BY_TYPE[type] : undefined;
  if (!entry || (entry.pro && !fitted(type as string)) || entry.opening) return null;
  if (![x, y].every((v) => num(v, -5000, 11000)) || !num(rotation, -3600, 3600) || ![width, depth, height].every((v) => num(v, 1, 1500))
    || !num(elevation, 0, 1000) || !hex(color) || !num(flags, 0, 63)) return null;
  if (worktop !== undefined && (!known(worktop) || !MATERIAL_BY_ID[worktop]?.worktop || !hasWorktop(type as string))) return null;
  return {
    id: uid(), type: type as string, name: entry.name, position: { x: x as number, y: y as number }, rotation,
    width: width as number, depth: depth as number, height: height as number, color,
    ...(elevation ? { elevation } : {}), ...(flags & 1 ? { tinted: true } : {}), ...(flags & 2 ? { resized: true } : {}), ...(flags & 4 ? { mirrored: true } : {}),
    ...(flags & 8 ? { handles: 'none' as const } : {}), ...(flags & 16 ? { underLight: true } : {}), ...(flags & 32 ? { integratedHood: true } : {}), ...(worktop ? { worktop: worktop as string } : {}),
  };
}

function changedFloor(geom: FloorGeom, value: unknown): FloorGeom | null {
  if (!Array.isArray(value) || value.length !== 3 || !value.every(Array.isArray)) return null;
  const [pieces, floors, faces] = value as unknown[][];
  if (pieces.length > MAX_PIECES || floors.length > geom.rooms.length || faces.length > geom.walls.length) return null;
  const furniture = pieces.map(piece);
  if (furniture.some((f) => !f) || furniture.filter((f) => CATALOG_BY_TYPE[f!.type].pro).length > MAX_FITTED) return null;
  const rooms = geom.rooms.slice();
  for (const entry of floors) {
    if (!Array.isArray(entry)) return null;
    const [at, color, floorMaterial, material] = entry as unknown[];
    if (!num(at, 0, rooms.length - 1) || !Number.isInteger(at) || !hex(color) || typeof floorMaterial !== 'string' || !/^[a-z0-9_]{0,40}$/.test(floorMaterial) || !known(material)) return null;
    rooms[at] = { ...rooms[at], color, floorMaterial, texture: textureOf(material) };
  }
  const walls = geom.walls.slice();
  for (const entry of faces) {
    if (!Array.isArray(entry) || !num(entry[0], 0, walls.length - 1) || !Number.isInteger(entry[0]) || !Array.isArray(entry[1]) || entry[1].length > 60) return null;
    const list: WallFaceFinish[] = [];
    for (const face of entry[1] as unknown[]) {
      if (!Array.isArray(face)) return null;
      const [start, end, side, color, material] = face as unknown[];
      if (!num(start, 0, 1) || !num(end, start, 1) || (side !== 1 && side !== -1) || !hex(color) || !known(material)) return null;
      list.push({ start, end, side, color, texture: textureOf(material) });
    }
    walls[entry[0]] = { ...walls[entry[0]], faceFinishes: list };
  }
  return { ...geom, furniture: furniture as FurnitureItem[], rooms, walls };
}

/** The snapshot with the changes in it, or the snapshot as it was. */
export function withPlanChanges(snap: MaybeFloored, changes: unknown): MaybeFloored {
  if (!Array.isArray(changes) || !snap.floors || !snap.floorGeom || changes.length !== snap.floors.length) return snap;
  const floorGeom: Record<string, FloorGeom> = {};
  for (const [i, floor] of snap.floors.entries()) {
    const geom = changedFloor(snap.floorGeom[floor.id], changes[i]);
    if (!geom) return snap;
    floorGeom[floor.id] = geom;
  }
  return { ...snap, ...floorGeom[snap.activeFloorId ?? snap.floors[0].id], floorGeom };
}
