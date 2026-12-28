import type { BackgroundPlan, Point } from '../types';

/** The four corners of the plan picture on the canvas, in plan units (cm). The
 *  canvas turns the picture around its top-left corner. */
export function backgroundCorners(bg: Pick<BackgroundPlan, 'x' | 'y' | 'imgWidth' | 'imgHeight' | 'scale' | 'rotation'>): Point[] {
  const a = (bg.rotation * Math.PI) / 180;
  const w = bg.imgWidth * bg.scale;
  const h = bg.imgHeight * bg.scale;
  return [[0, 0], [w, 0], [w, h], [0, h]].map(([x, y]) => ({
    x: bg.x + x * Math.cos(a) - y * Math.sin(a),
    y: bg.y + x * Math.sin(a) + y * Math.cos(a),
  }));
}
