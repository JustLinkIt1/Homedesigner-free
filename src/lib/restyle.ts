// The whole home in another style (data/homeStyles.ts): every storey's walls,
// floors, kitchen fronts and furniture, each piece in the place of the old one.
// Pure functions; the store tries it on (tryHomeStyle) and the picker is
// components/StylePicker.
import { CATALOG_BY_TYPE } from '../data/furnitureCatalog';
import { HOME_STYLE_BY_ID, type HomeStyle } from '../data/homeStyles';
import { MATERIAL_BY_ID, materialUrl } from '../data/materials';
import type { CustomTexture, FloorGeom, FurnitureItem, Room, Wall } from '../types';
import { isWallPlaceable } from './furniturePlacement';
import { pointInPolygon, polygonArea } from './geometry';
import { hasFronts, hasWorktop, isKitchenUnit } from './kitchenUnits';
import { canStand } from './placement';
import { roomFaces } from './roomPlanner';
import { chairsAround, isDiningTable, isRound, seatsAt } from './seating';
import { carryAlong, swapKind, swapPiece } from './swap';
import { withFaceFinish } from './wallFaces';

/** Made for one purpose, or for a child: these stay whatever the style. */
const STAYS = new Set(['bunk_bed', 'tree_loft', 'crib', 'lunar_nook', 'story_front', 'cloud_table', 'drinks_cart', 'vine_cellar', 'wine_cabinet',
  'fan_croupier', 'ebony_draughts', 'atelier_sew', 'paper_draft', 'studio_lift', 'rug_arcade', 'padded_headwall', 'cocoon_sun',
  // Table and chairs in one model.
  'dining6seatchairs', 'diningtable', 'patio_table', 'picnic_table']);
const HAS_TV = new Set(['tv_stand', 'tv_media_unit']);
const CORNERS = new Set(['sofa_sectional_l', 'sectional_sofa', 'modern_wide_sofa']);

/** From the garden shelf of the catalogue, and at home indoors too. */
const INDOORS = new Set(['bench', 'teak_table', 'rope_chair']);

/** The list in a style a piece looks in: swapKind, told apart where a home would notice. */
export function styleKind(f: Pick<FurnitureItem, 'type' | 'width' | 'depth' | 'pose'>): string | null {
  if (f.pose) return null; // folded out: it stays, with the room it takes
  const e = CATALOG_BY_TYPE[f.type];
  if (!e || STAYS.has(f.type) || isKitchenUnit(f.type) || (e.category === 'Outdoor' && !INDOORS.has(f.type)) || /^(outdoor|patio|ext)_/.test(f.type)) return null;
  const kind = swapKind(e);
  switch (kind) {
    case 'sofa': return CORNERS.has(f.type) ? 'corner sofa' : kind;
    case 'bed': return Math.min(f.width, f.depth) < 125 ? 'single bed' : kind;
    case 'tv unit': return f.type === 'wallmounttv' ? null : HAS_TV.has(f.type) ? 'tv' : kind;
    case 'dining table': return Math.abs(f.width - f.depth) < 15 ? 'round table' : kind;
    case 'rug': return Math.abs(f.width - f.depth) < 25 ? 'round rug' : kind;
    case 'mirror': return isWallPlaceable(e) ? kind : 'floor mirror';
    case 'basin': return f.width > 100 ? 'double basin' : kind;
    default: return kind;
  }
}

/** These take the size of what was there: a curtain fits its window, a rug its seats. */
const KEEPS_SIZE = new Set(['curtains', 'rug', 'round rug', 'wall panel']);
const PLAIN = new Set(['rug', 'round_rug', 'woven_rug', 'bordered_rug', 'round_woven_rug', 'curtains', 'double_curtains', 'single_curtain']);
/** Not a wall-long wardrobe where a small one stood. */
const fits = (kind: string, f: FurnitureItem, e: { width: number; depth: number }) =>
  KEEPS_SIZE.has(kind) || kind.endsWith('lamp') || kind.endsWith('light') || (e.width <= f.width * 1.4 + 15 && e.depth <= f.depth * 1.4 + 20);
/** Lies flat or hangs: nothing on the floor is in its way. */
const FREE = new Set(['curtains', 'rug', 'round rug', 'wall panel', 'wall_art', 'mirror', 'ceiling light', 'wall light', 'table lamp']);

const texture = (id: string | undefined): CustomTexture | undefined => {
  const m = id ? MATERIAL_BY_ID[id] : undefined;
  return m && { src: materialUrl(m.id), scaleCm: m.scaleCm, roughness: m.roughness, metalness: m.metalness };
};

type Use = 'wet' | 'kitchen' | 'bedroom' | 'living' | 'other';
/** What a room is used for: by what stands in it, then by its name. */
export function roomUse(room: Room, furniture: FurnitureItem[]): Use {
  const here = furniture.filter((f) => pointInPolygon(f.position, room.points));
  const kinds = new Set(here.map((f) => swapKind(CATALOG_BY_TYPE[f.type]) ?? ''));
  const name = room.name.toLowerCase();
  const units = here.filter((f) => isKitchenUnit(f.type) || /^(stove|counter|island|kitchen_)/.test(f.type)).length;
  if (kinds.has('bed')) return 'bedroom';
  if (kinds.has('sofa')) return 'living';
  if (kinds.has('toilet') || kinds.has('bathtub') || kinds.has('shower') || /bath|shower|toilet|\bwc\b|en.?suite|powder/.test(name)) return 'wet';
  if (units >= 3 || /kitchen/.test(name)) return 'kitchen';
  if (/bed ?room|nursery|guest/.test(name)) return 'bedroom';
  if (/living|lounge|sitting|great room|family/.test(name)) return 'living';
  return 'other';
}

/** Walls and floors. Outdoor faces, tiles and panels somebody fitted stay. */
function finishes(geom: FloorGeom, style: HomeStyle): Pick<FloorGeom, 'walls' | 'rooms'> {
  let walls = geom.walls;
  const rooms = geom.rooms.map((room): Room => {
    if (room.outdoor || room.points.length < 3) return room;
    const use = roomUse(room, geom.furniture);
    const faces = walls.flatMap((w) => roomFaces(w, room).map((face) => ({ id: w.id, face, len: (face.end - face.start) * Math.hypot(w.end.x - w.start.x, w.end.y - w.start.y) })));
    const accent = use === 'living' || use === 'bedroom' ? accentFace(faces, geom, room, use) : null;
    walls = walls.map((w): Wall => {
      let next = w;
      for (const f of faces) {
        if (f.id !== w.id) continue;
        const now = w.faceFinishes?.find((x) => x.side === f.face.side && x.start <= f.face.start + 1e-3 && x.end >= f.face.end - 1e-3);
        if (use === 'wet' && now?.texture && !/paper_/.test(now.texture.src)) continue; // a tiled bathroom wall
        const finish = f === accent ? { color: style.accent.color, texture: texture(style.accent.material) } : { color: style.wall, texture: undefined };
        next = { ...next, faceFinishes: withFaceFinish(next, f.face, finish) };
      }
      return next;
    });
    const floor = use === 'wet' ? style.wetFloor : (use === 'kitchen' && style.kitchenFloor) || style.floor;
    return { ...room, texture: texture(floor), color: use === 'wet' ? MATERIAL_BY_ID[floor]?.color ?? room.color : style.plan };
  });
  return { walls, rooms };
}

/** One wall to paper: behind the bed or the sofa, else the longest without a window. */
function accentFace<T extends { id: string; face: { start: number; end: number }; len: number }>(faces: T[], geom: FloorGeom, room: Room, use: Use): T | null {
  const lead = geom.furniture.find((f) => pointInPolygon(f.position, room.points) && swapKind(CATALOG_BY_TYPE[f.type]) === (use === 'bedroom' ? 'bed' : 'sofa'));
  const score = (f: T) => {
    const w = geom.walls.find((x) => x.id === f.id)!;
    const holes = geom.openings.filter((o) => o.wallId === w.id && o.offset > f.face.start && o.offset < f.face.end).reduce((s, o) => s + o.width, 0);
    let near = 0;
    if (lead) {
      const len = Math.hypot(w.end.x - w.start.x, w.end.y - w.start.y) || 1;
      const off = Math.abs((w.end.x - w.start.x) * (lead.position.y - w.start.y) - (w.end.y - w.start.y) * (lead.position.x - w.start.x)) / len;
      const a = (lead.rotation * Math.PI) / 180, back = { x: lead.position.x + Math.sin(a) * lead.depth * 0.5, y: lead.position.y - Math.cos(a) * lead.depth * 0.5 };
      const offBack = Math.abs((w.end.x - w.start.x) * (back.y - w.start.y) - (w.end.y - w.start.y) * (back.x - w.start.x)) / len;
      if (offBack < off && offBack < 75) near = 400;
    }
    return f.len - holes * 1.5 + near;
  };
  const best = [...faces].sort((a, b) => score(b) - score(a))[0];
  return best && best.len > 150 ? best : null;
}

type Box = [number, number, number, number, number, number];
const box = (f: FurnitureItem): Box => {
  const a = (f.rotation * Math.PI) / 180, cos = Math.abs(Math.cos(a)), sin = Math.abs(Math.sin(a));
  const w = (cos * f.width + sin * f.depth) / 2, d = (sin * f.width + cos * f.depth) / 2;
  const base = f.elevation ?? (isWallPlaceable(CATALOG_BY_TYPE[f.type]) ? CATALOG_BY_TYPE[f.type]?.mountY ?? 110 : 0);
  return [f.position.x - w, f.position.x + w, f.position.y - d, f.position.y + d, base, base + f.height];
};
/** On the floor to walk around: no rug, curtain or lamp from the ceiling. */
const SOFT = /^(rug|round rug|curtains|ceiling light)$/;
const solid = (f: FurnitureItem) => f.height > 8 && !SOFT.test(styleKind(f) ?? '');
/** How deep (cm) a piece stands in other pieces, and in walls. */
function clash(f: FurnitureItem, furniture: FurnitureItem[], walls: Wall[]): { pieces: number; walls: number } {
  const a = box(f);
  const deep = (b: Box) => {
    const x = Math.min(a[1], b[1]) - Math.max(a[0], b[0]), y = Math.min(a[3], b[3]) - Math.max(a[2], b[2]), z = Math.min(a[5], b[5]) - Math.max(a[4], b[4]);
    return x > 1 && y > 1 && z > 3 ? Math.min(x, y) : 0;
  };
  let pieces = 0, inWalls = 0;
  for (const o of furniture) if (o.id !== f.id && solid(o)) pieces += deep(box(o));
  for (const w of walls) {
    if (Math.abs(w.start.x - w.end.x) > 1 && Math.abs(w.start.y - w.end.y) > 1) continue; // a slanting wall: canStand looks after it
    const t = w.thickness / 2;
    inWalls += deep([Math.min(w.start.x, w.end.x) - t, Math.max(w.start.x, w.end.x) + t, Math.min(w.start.y, w.end.y) - t, Math.max(w.start.y, w.end.y) + t, 0, w.height]);
  }
  return { pieces, walls: inWalls };
}
/** No deeper than before, but for 3 cm. */
const noWorse = (now: ReturnType<typeof clash>, was: ReturnType<typeof clash>) => now.pieces <= was.pieces + 3 && now.walls <= was.walls + 3;

function furnish(geom: FloorGeom, style: HomeStyle): FurnitureItem[] {
  let all = geom.furniture;
  const plan = () => ({ walls: geom.walls, rooms: geom.rooms, openings: geom.openings, furniture: all });
  const roomOf = (f: FurnitureItem) => geom.rooms.findIndex((r) => pointInPolygon(f.position, r.points));
  const outdoors = (f: FurnitureItem) => { const r = geom.rooms[roomOf(f)]; return !!r?.outdoor || (!r && geom.rooms.length > 0); };

  /** Models for this piece, the best first: the list's order, unless the size is far off. */
  const choices = (f: FurnitureItem, kind: string): string[] => {
    const hangs = isWallPlaceable(CATALOG_BY_TYPE[f.type]);
    const near = (type: string) => { const e = CATALOG_BY_TYPE[type]; return Math.abs(e.width - f.width) + Math.abs(e.depth - f.depth); };
    const list = (style.pieces[kind] ?? []).filter((type) => { const e = CATALOG_BY_TYPE[type]; return !!e && (type === f.type || (isWallPlaceable(e) === hangs && fits(kind, f, e))); });
    const cost = (type: string) => list.indexOf(type) * 30 + (KEEPS_SIZE.has(kind) ? 0 : near(type) * 0.6);
    return [...list].sort((a, b) => cost(a) - cost(b));
  };
  /** No deeper in a wall or another piece than the old one was. */
  const free = (old: FurnitureItem, next: FurnitureItem) => noWorse(clash(next, all, geom.walls), clash(old, geom.furniture, geom.walls));
  /** It stands where the old one stood, and no door knocks against it that did not before. */
  const stands = (old: FurnitureItem, next: FurnitureItem) => {
    const was = { ...plan(), furniture: geom.furniture };
    if (!free(old, next)) return false;
    return (canStand(plan(), next) || !canStand(was, old)) && (canStand(plan(), next, true) || !canStand(was, old, true));
  };
  /** Where the new piece stands: in the old one's place, else up to 40 cm along its wall, else (a little) in the door's way as before. */
  const place = (old: FurnitureItem, next: FurnitureItem): FurnitureItem | null => {
    if (stands(old, next)) return next;
    const a = (next.rotation * Math.PI) / 180;
    for (const by of [10, -10, 20, -20, 30, -30, 40, -40]) {
      const slid = { ...next, position: { x: next.position.x + Math.cos(a) * by, y: next.position.y + Math.sin(a) * by } };
      if (stands(old, slid)) return slid;
    }
    return next.width <= old.width + 25 && canStand(plan(), next) && free(old, next) ? next : null;
  };
  const dress = (f: FurnitureItem, type: string, kind: string): FurnitureItem => {
    let next = f.type === type ? f : swapPiece(f, type, geom.walls);
    if (KEEPS_SIZE.has(kind) && next !== f) next = { ...next, position: f.position, width: f.width, depth: kind.endsWith('rug') ? f.depth : next.depth, height: kind === 'curtains' ? f.height : next.height, resized: true, ...(f.elevation != null ? { elevation: f.elevation } : {}) };
    if (PLAIN.has(type)) next = { ...next, color: kind === 'curtains' ? style.curtain : style.rug, tinted: true };
    else if (next === f && f.tinted) next = { ...f, tinted: undefined, color: CATALOG_BY_TYPE[type].color };
    return next;
  };
  const put = (old: FurnitureItem, next: FurnitureItem) => { all = carryAlong(old, next, all).map((f) => (f.id === old.id ? next : f)); };

  // Tables first: their chairs go with them, and all of them must find a place.
  for (const { id } of all.filter((f) => isDiningTable(f) && !outdoors(f))) {
    const table = all.find((f) => f.id === id);
    const kind = table && styleKind(table);
    if (!table || !kind) continue;
    const start = all, seats = seatsAt(all, table);
    for (const type of choices(table, kind)) {
      if (type === table.type) break;
      const next = dress(table, type, kind);
      all = start;
      if (seats.length) all = all.filter((f) => !seats.includes(f));
      if (!canStand({ ...plan(), furniture: all }, next) && canStand({ ...plan(), furniture: start.filter((f) => !seats.includes(f)) }, table)) { all = start; continue; }
      if (!noWorse(clash(next, all, geom.walls), clash(table, start.filter((f) => !seats.includes(f)), geom.walls))) { all = start; continue; }
      put(table, next);
      if (!seats.length) break;
      all = [...all, ...seats.map((f) => ({ ...f, position: next.position }))];
      const set = chairsAround(plan(), id, seats.length);
      if (set.placed >= seats.length && (isRound(next) || next.width >= table.width * 0.7)) { all = set.furniture; break; }
      all = start;
    }
  }

  // The rest, alike pieces of a room together: two nightstands stay a pair.
  const groups = new Map<string, FurnitureItem[]>();
  for (const f of all) {
    const kind = isDiningTable(f) || outdoors(f) ? null : styleKind(f);
    if (kind) groups.set(`${kind}|${f.type}|${Math.round(f.width / 10)}|${kind === 'dining chair' ? '' : roomOf(f)}`, [...(groups.get(`${kind}|${f.type}|${Math.round(f.width / 10)}|${kind === 'dining chair' ? '' : roomOf(f)}`) ?? []), f]);
  }
  const wallTaken = new Set<string>();
  for (const [key, group] of [...groups].sort((a, b) => b[1][0].width * b[1][0].depth - a[1][0].width * a[1][0].depth)) {
    const kind = key.split('|')[0];
    const start = all;
    let list = choices(group[0], kind);
    // Pictures: another one for each, as long as there are enough.
    if (kind === 'wall_art') list = [...list.filter((t) => !wallTaken.has(t)), ...list.filter((t) => wallTaken.has(t))];
    for (const type of list) {
      all = start;
      const good = group.every((old) => {
        const now = all.find((f) => f.id === old.id)!;
        const next = dress(now, type, kind);
        const at = next.type === now.type || FREE.has(kind) ? next : place(old, next);
        if (at) put(now, at);
        return !!at;
      });
      if (good) { wallTaken.add(type); break; }
      all = start;
    }
  }
  return all.map((f) => (isKitchenUnit(f.type) ? { ...f, ...(hasFronts(f.type) ? { color: style.fronts } : {}), ...(hasWorktop(f.type) ? { worktop: style.worktop } : {}) } : f));
}

export function restyleStorey(geom: FloorGeom, style: HomeStyle): FloorGeom {
  return { ...geom, ...finishes(geom, style), furniture: furnish(geom, style) };
}

/** One room in the style: its own walls, floor and furniture; the rest of the storey stays. */
export function restyleRoom(geom: FloorGeom, room: Room, style: HomeStyle): FloorGeom {
  const all = restyleStorey(geom, style);
  const inside = (f: FurnitureItem) => pointInPolygon(f.position, room.points);
  return {
    ...geom,
    rooms: geom.rooms.map((r) => (r.id === room.id ? all.rooms.find((x) => x.id === r.id) ?? r : r)),
    walls: geom.walls.map((w) => {
      const done = all.walls.find((x) => x.id === w.id);
      let next = w;
      for (const face of done ? roomFaces(w, room) : []) {
        const finish = done!.faceFinishes?.find((x) => x.side === face.side && x.start <= face.start + 1e-3 && x.end >= face.end - 1e-3);
        if (finish) next = { ...next, faceFinishes: withFaceFinish(next, face, { color: finish.color, texture: finish.texture }) };
      }
      return next;
    }),
    furniture: [...geom.furniture.filter((f) => !inside(f)), ...all.furniture.filter(inside)],
  };
}

/** Every storey in the style; an unknown style leaves the home alone. */
export function restyleHome(floors: Record<string, FloorGeom>, styleId: string): Record<string, FloorGeom> {
  const style = HOME_STYLE_BY_ID[styleId];
  if (!style) return floors;
  return Object.fromEntries(Object.entries(floors).map(([id, geom]) => [id, restyleStorey(geom, style)]));
}

/** Is there anything here a style could change? */
export const canRestyle = (rooms: Room[], furniture: FurnitureItem[]): boolean =>
  rooms.some((r) => !r.outdoor && Math.abs(polygonArea(r.points)) > 20_000) && furniture.some((f) => styleKind(f) !== null);
