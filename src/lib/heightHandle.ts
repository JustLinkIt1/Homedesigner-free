// The height handle in the 3D view: which objects get one, and how a drag on it
// turns into a height above the floor.
//
// A wall mirror, a picture, a shelf, an AC unit: these belong at a height, and
// in 3D the only move was a slide across the floor. The height was a number in
// the Edit sheet (the Boss, 5 Dec 2026: "I couldn't move the mirror easily to
// the height I wanted it"). Pure, so tests/height-handle.mjs runs it in node.
import { CATALOG_BY_TYPE } from '../data/furnitureCatalog';
import { isWallPlaceable } from './furniturePlacement';
import type { FurnitureItem } from '../types';

/** A drag settles on multiples of this (cm). */
export const HEIGHT_STEP_CM = 5;
/** Thinner than this (cm) an object is something that hangs on a wall. */
const WALL_HUNG_DEPTH_CM = 15;
/**
 * The most one pixel of finger travel may be worth (cm). Seen from far away a
 * pixel at the object is 10 cm or more, and the 5 cm step would be half a
 * pixel wide: the object then moves slower than the finger instead, so floor
 * to ceiling is still a comfortable drag.
 */
export const MAX_CM_PER_PX = 0.75;
const CEILING = new Set(['pendant', 'ceiling_light', 'spotlight', 'elec_light', 'hung']);

/** Where an object's base is now, in cm above its storey's floor. */
export function baseElevation(item: FurnitureItem): number {
  return item.elevation ?? CATALOG_BY_TYPE[item.type]?.mountY ?? 0;
}

/**
 * Whether the object gets a height handle: it is made for a wall, it already
 * sits above the floor, or it is thin enough that it can only be hanging on
 * one (mirrors, pictures, radiators, a TV). A sofa does not: lifting it by
 * accident is worse than typing a height the rare time one is wanted.
 */
export function liftable(item: FurnitureItem): boolean {
  const entry = CATALOG_BY_TYPE[item.type];
  if (!entry || entry.opening) return false;
  // Ceiling fixtures hang from the ceiling until a height is set by hand.
  if (CEILING.has(entry.shape ?? '')) return item.elevation != null;
  if (isWallPlaceable(entry) || entry.mountY != null) return true;
  if ((item.elevation ?? 0) > 0) return true;
  return Math.min(item.width, item.depth) <= WALL_HUNG_DEPTH_CM && item.height > WALL_HUNG_DEPTH_CM;
}

/** The highest the base may go: the object's top stays under the ceiling. */
export function maxElevation(item: FurnitureItem, ceilingCm: number): number {
  return Math.max(0, Math.floor(ceilingCm - item.height));
}

export function clampElevation(cm: number, item: FurnitureItem, ceilingCm: number): number {
  return Math.max(0, Math.min(maxElevation(item, ceilingCm), cm));
}

/**
 * How many cm one screen pixel is worth at the object, for a vertical drag.
 * `metresPerPx` is the size of a pixel at the object's distance; looking down
 * at it foreshortens height by the cosine of the camera's pitch, so the same
 * finger travel must count for more. Capped twice: a near top-down view does
 * not turn a small slip into a metre, and a far-away camera does not either.
 */
export function cmPerPixel(metresPerPx: number, pitchCos: number): number {
  const cm = (metresPerPx * 100) / Math.max(0.35, Math.min(1, pitchCos));
  return Math.min(MAX_CM_PER_PX, cm);
}

/** The height a drag has reached: `dyPx` is how far the finger went up. */
export function dragElevation(
  startCm: number,
  dyPx: number,
  cmPerPx: number,
  item: FurnitureItem,
  ceilingCm: number,
): number {
  const raw = startCm + dyPx * cmPerPx;
  const stepped = Math.round(raw / HEIGHT_STEP_CM) * HEIGHT_STEP_CM;
  return clampElevation(stepped, item, ceilingCm);
}
