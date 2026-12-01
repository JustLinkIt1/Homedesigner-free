// Checks for a photographed plan's scale. Calibrating against one known length
// gives cm per px along that line; a second known length across the other axis
// tells us whether the photo is stretched (taken at an angle). If the two
// scales disagree by more than 2 %, one uniform scale can't be right and the
// plan should be straightened first (see homography.ts).
import type { Pt } from './homography';

/** Disagreement above which we suggest straightening the plan. */
export const STRAIGHTEN_THRESHOLD = 0.02;

/** cm per image px from a segment `pxLen` px long that is `realCm` in reality.
 *  NaN when either length is not positive. */
export function scaleFromSegment(pxLen: number, realCm: number): number {
  if (!(pxLen > 0) || !(realCm > 0) || !Number.isFinite(pxLen) || !Number.isFinite(realCm)) return NaN;
  return realCm / pxLen;
}

/** Relative difference of two scales, symmetric: |s1 - s2| / mean(s1, s2).
 *  NaN when either scale is not positive. */
export function scaleDisagreement(s1: number, s2: number): number {
  if (!(s1 > 0) || !(s2 > 0) || !Number.isFinite(s1) || !Number.isFinite(s2)) return NaN;
  return Math.abs(s1 - s2) / ((s1 + s2) / 2);
}

/** True when two scales disagree by more than STRAIGHTEN_THRESHOLD. */
export function needsStraighten(s1: number, s2: number): boolean {
  return scaleDisagreement(s1, s2) > STRAIGHTEN_THRESHOLD;
}

/** True when the lines through segments a and b meet at 60°..120° (inclusive),
 *  i.e. the two calibration lengths run along different axes. False when
 *  either segment has no length. */
export function roughlyPerpendicular(a: [Pt, Pt], b: [Pt, Pt]): boolean {
  const ax = a[1].x - a[0].x;
  const ay = a[1].y - a[0].y;
  const bx = b[1].x - b[0].x;
  const by = b[1].y - b[0].y;
  const la = Math.hypot(ax, ay);
  const lb = Math.hypot(bx, by);
  if (!(la > 0) || !(lb > 0)) return false;
  const cos = Math.max(-1, Math.min(1, (ax * bx + ay * by) / (la * lb)));
  const deg = (Math.acos(cos) * 180) / Math.PI;
  return deg >= 60 && deg <= 120;
}
