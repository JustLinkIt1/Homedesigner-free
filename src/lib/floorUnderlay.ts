// "Show the floor below" (1.22.59): which walls sit directly underneath the
// floor being edited, so the 2D editor can show them as a faint underlay and
// let new walls snap onto them (stacking walls is the whole point of drawing an
// upper storey).
//
// Pure and read-only: this only READS `floors` / `floorGeom`. It never changes
// how floors are stored, saved or synced.

import type { FloorGeom, FloorInfo, Wall } from '../types';

/** Shared empty result, so "no floor below" is always the same reference. */
export const NO_UNDERLAY: readonly Wall[] = Object.freeze([]);

/**
 * Id of the floor directly below the active one: the floor with the highest
 * elevation strictly lower than the active floor's. Ties go to the floor that
 * comes first in `floors`. `null` when the active floor is unknown or is the
 * lowest one.
 */
export function floorBelowId(floors: readonly FloorInfo[], activeFloorId: string | null | undefined): string | null {
  const active = floors.find((f) => f.id === activeFloorId);
  if (!active) return null;
  let best: FloorInfo | null = null;
  for (const f of floors) {
    if (f.id === active.id || !(f.elevation < active.elevation)) continue;
    // Strict ">" keeps the earlier floor on an elevation tie.
    if (!best || f.elevation > best.elevation) best = f;
  }
  return best ? best.id : null;
}

/**
 * Walls of the floor directly below the active one, or `NO_UNDERLAY` when
 * there is none (lowest floor, single floor, missing geometry).
 *
 * Returns the stored walls array itself — no copy — so the result is
 * referentially stable for as long as that floor's geometry is unchanged
 * (safe to use straight from a zustand selector). Callers must treat it as
 * read-only.
 */
export function floorBelowWalls(
  floors: readonly FloorInfo[] | null | undefined,
  floorGeom: Readonly<Record<string, FloorGeom>> | null | undefined,
  activeFloorId: string | null | undefined,
): readonly Wall[] {
  if (!floors || !floorGeom) return NO_UNDERLAY;
  const id = floorBelowId(floors, activeFloorId);
  if (!id) return NO_UNDERLAY;
  const walls = floorGeom[id]?.walls;
  return walls && walls.length ? walls : NO_UNDERLAY;
}
