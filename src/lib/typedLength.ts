// Type-a-length while drawing a wall chain, and the Measure tool's card flow.
//
// Kept out of Canvas2D so both can be tested in plain Node (tests/geometry.mjs).
// Nothing here stores anything: a typed length only decides WHERE the next
// draft point goes, and the draft point is then appended exactly like a tapped
// one. Walls and wall points are stored the same way as before.

import type { Point } from '../types';
import { ANGLE_LOCK_RAD, lockToAngle, type WallAngleLock } from './snapping';
import type { Units } from './units';

/** A pointer this close (cm) to the last draft point says nothing about
 *  direction: on touch the finger has lifted ON the point it just placed. */
export const TYPED_DIR_MIN_CM = 1;

/**
 * Parse what was typed into the length field (keyboard digits or the touch
 * field) into centimetres. `null` for anything that is not a positive number.
 * A decimal comma is accepted: the soft keyboard of a German or French tablet
 * with `inputmode="decimal"` offers "," and parseFloat("2,5") would read 2.
 */
export function parseTypedLength(raw: string, units: Units): number | null {
  const val = parseFloat(raw.trim().replace(',', '.'));
  if (!Number.isFinite(val) || !(val > 0)) return null;
  return units === 'imperial' ? val * 30.48 : val * 100;
}

/**
 * Which way the typed length runs from the last draft point, as a unit vector.
 *
 * 1. `target` (the live cursor, already through the canvas snaps and the wall
 *    angle lock, exactly what the keyboard path has always used) when it is
 *    more than `TYPED_DIR_MIN_CM` from the last point.
 * 2. Otherwise continue the previous segment (`before` → `last`), through the
 *    same wall angle lock (`lockToAngle`, default tolerance) so a '90' setting
 *    still yields a right angle.
 * 3. Otherwise +x, which lies on every lock axis.
 */
export function typedLengthDirection(o: {
  last: Point;
  before: Point | null;
  target: Point | null;
  lock: WallAngleLock;
}): Point {
  const { last, before, target, lock } = o;
  if (target) {
    const dx = target.x - last.x;
    const dy = target.y - last.y;
    const d = Math.hypot(dx, dy);
    if (d > TYPED_DIR_MIN_CM) return { x: dx / d, y: dy / d };
  }
  if (before) {
    const dx = last.x - before.x;
    const dy = last.y - before.y;
    const d = Math.hypot(dx, dy);
    if (d > TYPED_DIR_MIN_CM) {
      // Probe 100 cm ahead (lockToAngle ignores anything under 1 cm).
      const probe = { x: last.x + (dx / d) * 100, y: last.y + (dy / d) * 100 };
      const locked = lockToAngle(last, probe, undefined, ANGLE_LOCK_RAD, lock);
      const lx = locked.x - last.x;
      const ly = locked.y - last.y;
      const ld = Math.hypot(lx, ly) || 1;
      return { x: lx / ld, y: ly / ld };
    }
  }
  return { x: 1, y: 0 };
}

/** The next draft point `lenCm` from `last` along unit direction `dir`. */
export function typedLengthPoint(last: Point, dir: Point, lenCm: number): Point {
  return { x: last.x + dir.x * lenCm, y: last.y + dir.y * lenCm };
}

/**
 * One call for both input paths (keyboard digits + Enter, touch Length field +
 * Enter): the point to append, or `null` when nothing should be placed (empty
 * draft, or the text is not a positive length).
 */
export function resolveTypedLength(o: {
  raw: string;
  units: Units;
  draft: Point[];
  target: Point | null;
  lock: WallAngleLock;
}): Point | null {
  const lenCm = parseTypedLength(o.raw, o.units);
  if (lenCm === null || o.draft.length === 0) return null;
  const last = o.draft[o.draft.length - 1];
  const before = o.draft.length > 1 ? o.draft[o.draft.length - 2] : null;
  const dir = typedLengthDirection({ last, before, target: o.target, lock: o.lock });
  return typedLengthPoint(last, dir, lenCm);
}

// ---------------------------------------------------------------------------
// Measure tool flow.
//
//   idle --tap--> placing --tap--> result --setScale--> calibrate
//                                    |                      |
//                                 dismiss               dismiss / scaled
//                                    v                      v
//                                  idle                   idle
//
// A tap while a card is open starts a new measurement (as it always has).
// The scale-calibration card is no longer opened by the second tap: someone
// drawing from scratch only wanted a distance.

export type MeasurePhase = 'idle' | 'placing' | 'result' | 'calibrate';

export interface MeasureState {
  phase: MeasurePhase;
  /** First point, while waiting for the second tap. */
  a: Point | null;
  /** The frozen A-B span in 'result' and 'calibrate'. */
  seg: { a: Point; b: Point } | null;
}

export type MeasureAction =
  | { type: 'tap'; p: Point }
  | { type: 'setScale' }
  | { type: 'dismiss' }
  | { type: 'reset' };

export const MEASURE_IDLE: MeasureState = { phase: 'idle', a: null, seg: null };

export function measureReducer(st: MeasureState, act: MeasureAction): MeasureState {
  switch (act.type) {
    case 'tap':
      if (st.phase === 'placing' && st.a) return { phase: 'result', a: null, seg: { a: st.a, b: act.p } };
      return { phase: 'placing', a: act.p, seg: null };
    case 'setScale':
      return st.phase === 'result' && st.seg ? { ...st, phase: 'calibrate' } : st;
    case 'dismiss':
    case 'reset':
      return st.phase === 'idle' ? st : MEASURE_IDLE;
  }
}
