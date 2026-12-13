import galley from '../../tools/kitchen-layouts/render/galley-kitchen.json';
import corner from '../../tools/kitchen-layouts/render/l-shaped-kitchen.json';
import small from '../../tools/kitchen-layouts/render/small-kitchen.json';
import horseshoe from '../../tools/kitchen-layouts/render/u-shaped-kitchen.json';
import island from '../../tools/kitchen-layouts/render/kitchen-island.json';
import { CATALOG_BY_TYPE, DEFAULT_WALL_THICKNESS } from '../data/furnitureCatalog';
import { isBlueprint, type Blueprint } from './aiPlan';
import { uid } from './geometry';
import { decodeRoom, door } from './starterRoom';
import type { SharedPlan } from './sharedPlan';
import type { FurnitureItem } from '../types';

const kitchens = new Map([
  ['galley-kitchen', galley], ['l-shaped-kitchen', corner], ['small-kitchen', small],
  ['u-shaped-kitchen', horseshoe], ['kitchen-island', island],
]);
const includedFittings = new Set(['wall_cabinet', 'dishwasher', 'kitchen_fridge_tall', 'kitchen_upper_corner',
  'kitchen_wall_microwave', 'kitchen_oven_tower', 'kitchen_hob_induction']);

type Placement = Pick<FurnitureItem, 'type' | 'rotation'> & { x: number; y: number }
  & Partial<Pick<FurnitureItem, 'width' | 'depth' | 'height' | 'elevation' | 'underLight' | 'integratedHood' | 'color' | 'worktop' | 'mirrored'>>;
interface Starter { plan: SharedPlan; furniture: FurnitureItem[] }

// All furniture types come from the local presets. Never import arbitrary
// catalog items, project data, or asset references from a URL.
export function starterPlan(hash: string): Starter | null {
  if (hash.length > 300) return null;
  let plan: SharedPlan;
  let items: Placement[];
  if (hash.startsWith('#kitchen=')) {
    const kitchen = kitchens.get(hash.slice(9));
    if (!kitchen || !isBlueprint(kitchen)) return null;
    plan = { blueprint: kitchen, units: 'metric' };
    items = kitchen.furniture;
  } else {
    if (!hash.startsWith('#room=')) return null;
    const room = decodeRoom(hash.slice(6));
    if (!room) return null;
    // The editor draws walls on their centre lines. Keep their inner faces
    // aligned with the starter's usable floor and the furniture flush to them.
    const inset = DEFAULT_WALL_THICKNESS / 2;
    const w = room.width + 2*inset;
    const h = room.depth + 2*inset;
    const title = room.kind === 'bedroom' ? 'Bedroom' : 'Living room';
    const blueprint: Blueprint = {
      title, widthCm: w, depthCm: h, source: null, notes: '', furnished: true,
      floors: [{
        rooms: [{ id: 'room', type: room.kind, name: title, x: 0, y: 0, w, h }],
        openings: [{ kind: 'door', rooms: ['room'], x: inset + door.left + door.size/2,
          y: h, vertical: false, width: door.size }],
      }],
    };
    plan = { blueprint, units: room.imperial ? 'imperial' : 'metric' };
    items = room.pieces.map(p => ({ ...p, x: p.x + inset, y: p.y + inset }));
  }
  const furniture: FurnitureItem[] = [];
  for (const { type, x, y, rotation, width, depth, height, elevation, underLight, integratedHood, worktop, color, mirrored } of items) {
    const entry = CATALOG_BY_TYPE[type];
    // Only bundled examples include pre-installed Pro units. URL payloads
    // cannot supply these types or create additional catalog placements.
    if (!entry || (entry.pro && !(hash.startsWith('#kitchen=') && includedFittings.has(type)))) return null;
    furniture.push({ id: uid(), type, name: entry.name, position: { x, y }, rotation,
      ...(elevation != null ? { elevation } : {}), ...(underLight ? { underLight } : {}),
      ...(worktop ? { worktop } : {}),
      ...(integratedHood ? { integratedHood } : {}),
      ...(mirrored ? { mirrored } : {}),
      width: width ?? entry.width, depth: depth ?? entry.depth, height: height ?? entry.height, color: color ?? entry.color });
  }
  return { plan, furniture };
}
