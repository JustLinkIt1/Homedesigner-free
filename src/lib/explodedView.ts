// Exploded view (3D): the storeys lift apart and the roof lifts off the top
// one, so every floor can be seen into at once. Plain maths, no three.js, so
// it can be checked without a renderer (tests/exploded-view.mjs).
//
// Units: metres (the 3D scene's), except storey elevations, which are the
// plan's centimetres as stored on each floor.

/** How long lifting apart (or settling back) takes, in seconds. */
export const EXPLODE_SECONDS = 0.6;
/** Smallest and largest gap opened above each storey (m). */
export const EXPLODE_GAP_MIN = 2.5;
export const EXPLODE_GAP_MAX = 6;

/**
 * The gap opened above each storey (m), from the plan's shorter side (m).
 * The default camera looks down at about 37°, so a gap of ~0.45 of the plan's
 * depth shows well past the middle of the floor under it; small plans still
 * get room to look in, and big ones stop short of a skyscraper.
 */
export function explodeGap(shortSideM: number): number {
  const g = Number.isFinite(shortSideM) && shortSideM > 0 ? shortSideM * 0.45 : 0;
  return Math.min(EXPLODE_GAP_MAX, Math.max(EXPLODE_GAP_MIN, g));
}

/**
 * Extra lift (m) for each storey when fully exploded, in the order given: the
 * n-th distinct elevation from the bottom goes up n gaps. Storeys at the same
 * elevation move together, so a split level never tears apart.
 */
export function storeyOffsets(elevations: readonly number[], gap: number): number[] {
  const levels = [...new Set(elevations)].sort((a, b) => a - b);
  return elevations.map((e) => levels.indexOf(e) * gap);
}

/**
 * How much taller the stack gets when fully exploded (m): one gap between
 * each pair of storeys, and one more for the roof (and top ceilings) lifting
 * off the top storey. A single storey still opens one gap: its roof lifts off.
 */
export function explodedExtraHeight(elevations: readonly number[], gap: number): number {
  return elevations.length ? new Set(elevations).size * gap : 0;
}

/** Ease in and out (cubic): 0 → 0, 1 → 1, slow at both ends. */
export function easeInOut(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

/**
 * One frame of the lift's progress (0 = together, 1 = exploded) towards
 * `target`, `dt` seconds on. `instant` (low-power phones, progressive
 * renders) snaps straight there. A long frame never overshoots.
 */
export function explodeStep(progress: number, target: 0 | 1, dt: number, instant: boolean): number {
  if (instant) return target;
  const step = Math.max(0, dt) / EXPLODE_SECONDS;
  return target > progress ? Math.min(target, progress + step) : Math.max(target, progress - step);
}

/**
 * How far the camera backs off when fully exploded, as a fraction of its
 * distance: the stack grows by `extra` m, and the scene's framing radius grows
 * by 0.6 of the model's height (useDesignBounds), so the camera scales with it.
 */
export function explodedZoom(extra: number, radius: number): number {
  return radius > 0 ? (0.6 * Math.max(0, extra)) / radius : 0;
}

/** The `view_exploded` event detail for a project with `floors` storeys. */
export function explodedFloorsDetail(floors: number): string {
  const n = Math.max(1, Math.floor(floors) || 1);
  return n >= 5 ? 'floors:5plus' : `floors:${n}`;
}
