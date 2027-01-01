// "I want to be able to easily swap out a couch for a couch" (the Boss, 30 Dec
// 2026): what a placed piece can be changed for, and the change itself, in
// place. Pure functions; the picker is components/SwapPicker.
import { CATALOG_BY_TYPE, type CatalogEntry } from '../data/furnitureCatalog';
import type { FurnitureItem, Point, Wall } from '../types';
import { isWallPlaceable, topOf } from './furniturePlacement';
import { clearOfWalls, hasBack, isDesk, isSeat } from './furnitureSnap';
import { atRest } from './motion';
import { isKitchenUnit, swapTargets, swapUnit } from './kitchenUnits';

/** What a piece is to the person living with it: a sofa, a dining chair, a rug. Null: nothing to swap it for. */
export function swapKind(e: CatalogEntry | undefined): string | null {
  if (!e || e.opening || e.category === 'Stairs' || e.category === 'Shapes' || e.category === 'Electrical' || isKitchenUnit(e.type)) return null;
  const words = `${e.type} ${e.name} ${e.searchTerms?.[0] ?? ''}`.toLowerCase();
  const says = (r: RegExp) => r.test(words);
  switch (e.shape) {
    case 'sofa': return says(/bench|settle\b/) ? 'bench' : 'sofa';
    case 'ottoman': return says(/bench|window seat/) ? 'bench' : 'pouf';
    case 'chair':
      if (e.category === 'Office') return 'desk chair';
      if (says(/child/)) return null;
      return isSeat(e) && e.width <= 62 ? 'dining chair' : 'armchair';
    case 'table':
      if (isDesk(e)) return 'desk';
      if (e.height <= 60) return 'coffee table';
      return e.depth <= 45 ? 'console' : 'dining table';
    case 'side_table': return says(/coffee|activity/) ? 'coffee table' : 'bedside table';
    case 'lamp': return e.category === 'Outdoor' ? 'garden light' : 'floor lamp';
    case 'ext_bollard': case 'ext_uplight': return 'garden light';
    case 'desk_lamp': return 'table lamp';
    case 'pendant': case 'ceiling_light': return 'ceiling light';
    case 'hung': return e.category === 'Lighting' ? 'ceiling light' : null;
    case 'sconce': case 'ext_wall_light': return 'wall light';
    case 'plant': return e.category === 'Outdoor' ? 'garden plant' : e.height >= 85 ? 'floor plant' : 'small plant';
    case 'sink': case 'vanity': return e.category === 'Kitchen' ? null : 'basin';
    case 'bookshelf': return 'bookcase';
    case 'tv': return 'tv unit';
    case 'shelf': return isWallPlaceable(e) ? 'wall shelf' : 'bookcase';
    case 'box': break;
    default: return e.shape;
  }
  if (says(/wall panel/)) return 'wall panel';
  if (e.placement === 'surface') return 'table decor';
  if (says(/night ?stand|bedside/)) return 'bedside table';
  if (says(/dressing table/)) return 'dressing table';
  if (says(/wardrobe|armoire/)) return 'wardrobe';
  if (says(/bookcase/)) return 'bookcase';
  if (says(/fireplace|wood.?stove/)) return 'fireplace';
  if (says(/media (console|wall)|walnut.console/)) return 'tv unit';
  if (says(/divider/)) return 'room divider';
  if (e.category !== 'Outdoor' && says(/drawer|dresser|sideboard|credenza|chest\b|display.cabinet|wine.cabinet|\bcabinet$/)) return 'storage';
  return null;
}

/** What this piece can become, itself first, then the free ones (when `pro` is false), the nearest in size first. */
export function swapChoices(type: string, entries: readonly CatalogEntry[], pro: boolean): CatalogEntry[] {
  const own = CATALOG_BY_TYPE[type];
  if (!own) return [];
  if (isKitchenUnit(type)) {
    const units = swapTargets(type).map((u) => CATALOG_BY_TYPE[u.type]).filter((e): e is CatalogEntry => !!e);
    return units.length > 1 ? units : [];
  }
  const kind = swapKind(own);
  if (!kind) return [];
  const others = entries.filter((e) => e.type !== type && swapKind(e) === kind);
  if (!others.length) return [];
  const away = (e: CatalogEntry) => Math.abs(e.width - own.width) + Math.abs(e.depth - own.depth);
  const rank = (e: CatalogEntry) => (!pro && e.pro ? 10_000 : 0) + away(e);
  return [own, ...others.sort((a, b) => rank(a) - rank(b))];
}
export const canSwap = (type: string, entries: readonly CatalogEntry[]): boolean => swapChoices(type, entries, true).length > 1;

/** The same piece as another model: same place, same way round. A back stays on
 *  its wall and a chair keeps its front at the table; the rest keeps its middle. */
export function swapPiece(placed: FurnitureItem, type: string, walls: Wall[]): FurnitureItem {
  if (placed.type === type) return placed;
  const item = atRest(placed); // a sofa folded out goes back first
  if (isKitchenUnit(item.type)) return swapUnit(item, type) ?? item;
  const entry = CATALOG_BY_TYPE[type], old = CATALOG_BY_TYPE[item.type];
  if (!entry) return item;
  const next: FurnitureItem = {
    id: item.id, type, name: entry.name, position: item.position, rotation: item.rotation,
    width: entry.width, depth: entry.depth, height: entry.height, color: entry.color,
  };
  const hangs = isWallPlaceable(entry), hung = isWallPlaceable(old);
  if (hangs) next.elevation = hung && item.elevation != null && item.elevation !== old?.mountY ? item.elevation : entry.mountY ?? 110;
  else if (!hung && item.elevation != null) next.elevation = item.elevation;
  const a = (item.rotation * Math.PI) / 180, grow = (entry.depth - item.depth) / 2;
  const slide = (by: number): Point => ({ x: item.position.x - Math.sin(a) * by, y: item.position.y + Math.cos(a) * by });
  if (hasBack(item) || hasBack(next) || hangs) next.position = slide(grow);
  else if (isSeat(item) && isSeat(next)) next.position = slide(-grow);
  return { ...next, position: clearOfWalls(next, walls) };
}

/** What stands on a piece (a vase on the sideboard) goes with its new top. */
export function carryAlong(old: FurnitureItem, next: FurnitureItem, furniture: FurnitureItem[]): FurnitureItem[] {
  // Homes from before the tops were measured have the listed height.
  const tops = [topOf(old), (old.elevation ?? 0) + old.height];
  const a = (old.rotation * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  return furniture.map((f) => {
    const on = f.elevation;
    if (f.id === old.id || !on || !tops.some((top) => Math.abs(on - top) <= 1)) return f;
    const dx = f.position.x - old.position.x, dy = f.position.y - old.position.y;
    const x = dx * cos + dy * sin, y = -dx * sin + dy * cos;
    if (Math.abs(x) > old.width / 2 || Math.abs(y) > old.depth / 2) return f;
    const u = (x * next.width) / old.width, v = (y * next.depth) / old.depth;
    return { ...f, elevation: topOf(next), position: { x: next.position.x + u * cos - v * sin, y: next.position.y + u * sin + v * cos } };
  });
}
