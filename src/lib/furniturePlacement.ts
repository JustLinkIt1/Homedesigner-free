import type { CatalogEntry } from '../data/furnitureCatalog';
import { CATALOG_BY_TYPE } from '../data/furnitureCatalog';
import type { FurnitureItem, Point } from '../types';

/** Small décor is safe to place on a supporting object even when an older
 * manifest does not yet carry the explicit placement hint. */
export function isSurfacePlaceable(entry?: CatalogEntry): boolean {
  if (!entry) return false;
  if (entry.placement === 'surface') return true;
  return (
    entry.category === 'Decor' &&
    entry.width <= 90 && entry.depth <= 90 && entry.height <= 80 &&
    entry.shape !== 'rug'
  ) || entry.shape === 'desk_lamp' || entry.shape === 'monitor';
}

export function isWallPlaceable(entry?: CatalogEntry): boolean {
  if (!entry) return false;
  return entry.placement === 'wall' || entry.mountY != null || /wall[ _-]?mount/i.test(`${entry.type} ${entry.name}`);
}

/** Nothing stands on these: on the floor flat, or hanging from the ceiling (a bowl
 *  put on a dining table landed on the lamp above it). */
const CARRIES_NOTHING = new Set(['rug', 'pendant', 'ceiling_light', 'spotlight', 'hung']);

/** Where the top of these models really is, in cm (measured): they keep their own
 *  proportions, so the listed height is not where a vase stands. It sank 11 cm
 *  into the round dining table and floated 6 cm over the standard one. */
const MODEL_TOP: Record<string, number> = {
  dining_table: 68.7, round_dining_table: 86.2, patio_table: 72.3, picnic_table: 71.8,
  round_coffee_table: 34, tea_table: 35.8, side_table: 45.1, tall_side_table: 83.3, nightstand: 51.8,
  dresser: 104.4, sideboard: 86.2, chest_of_drawers: 42.9, three_drawer_chest: 41.2, wide_drawer_chest: 45.6, six_drawer_dresser: 57.8,
  low_media_console: 52.5, tv_stand: 46, ottoman: 49, filing_cabinet: 107.3, front_load_washer: 72.2,
};

/** The height at which something stands on this piece. Stretched by hand, a model fills its listed size. */
export const topOf = (item: FurnitureItem): number =>
  (item.elevation ?? CATALOG_BY_TYPE[item.type]?.mountY ?? 0) + ((!item.resized && MODEL_TOP[item.type]) || item.height);

/** Highest object top beneath a plan point. Rotation is respected, so a lamp
 * dropped on a turned sideboard still lands on the sideboard rather than the
 * floor. */
export function supportElevationAt(point: Point, furniture: FurnitureItem[], excludeId?: string): number {
  let top = 0;
  for (const item of furniture) {
    if (item.id === excludeId || item.height < 15) continue;
    const entry = CATALOG_BY_TYPE[item.type];
    if (entry && CARRIES_NOTHING.has(entry.shape)) continue;
    const angle = (item.rotation * Math.PI) / 180;
    const dx = point.x - item.position.x;
    const dy = point.y - item.position.y;
    const localX = dx * Math.cos(angle) + dy * Math.sin(angle);
    const localY = -dx * Math.sin(angle) + dy * Math.cos(angle);
    if (Math.abs(localX) > item.width / 2 || Math.abs(localY) > item.depth / 2) continue;
    top = Math.max(top, topOf(item));
  }
  return top;
}
