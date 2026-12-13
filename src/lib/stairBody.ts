// The concrete under a stair: what makes it one piece instead of a row of
// steps hanging in the air.
//
// The treads (Furniture3D StairMesh) are each one rise thick, so on their own
// every step and the landing float. This adds, in the same local frame:
//   - a sloped slab (the "waist") under each straight run, STAIR_WAIST_CM
//     thick below the steps, cut off at the stair's own base;
//   - the same thickness under each landing;
//   - a post under each landing down to the base (StairPlan.posts).
// A spiral stair hangs its treads off the central post and gets none of this.
//
// Frame: metres, x = plan x, z = plan y, y up from the stair's base (the frame
// the treads are built in).
import * as THREE from 'three';
import { STAIR_POST_CM, type StairPlan } from './stairs';

const M = 0.01;

/** Concrete below the underside of the steps (cm, measured straight down). */
export const STAIR_WAIST_CM = 12;

/** The waist is drawn this much (cm) narrower than the steps on each side, so
 *  its faces never fight the tread faces they would otherwise share. */
const SIDE_INSET_CM = 0.3;

/** A post shorter than this (cm) is left out: the landing is nearly on the ground. */
const MIN_POST_CM = 25;

type P2 = [number, number];

/** Clip a polygon in (s, y) to y >= 0. */
function clipAboveZero(poly: P2[]): P2[] {
  const out: P2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    if (a[1] >= 0) out.push(a);
    if ((a[1] >= 0) !== (b[1] >= 0)) {
      const t = a[1] / (a[1] - b[1]);
      out.push([a[0] + (b[0] - a[0]) * t, 0]);
    }
  }
  return out;
}

/** Triangles (flat xyz list, metres) of a convex prism: `profile` in (s, y) cm,
 *  pushed across c0..c1. `axis` is the plan axis s runs along. */
function prism(axis: 'x' | 'y', profile: P2[], c0: number, c1: number, out: number[]): void {
  if (profile.length < 3 || c1 - c0 <= 0) return;
  const at = (p: P2, c: number): THREE.Vector3 =>
    (axis === 'y' ? new THREE.Vector3(c * M, p[1] * M, p[0] * M) : new THREE.Vector3(p[0] * M, p[1] * M, c * M));
  const centre = new THREE.Vector3();
  for (const p of profile) centre.add(at(p, (c0 + c1) / 2));
  centre.multiplyScalar(1 / profile.length);
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const mid = new THREE.Vector3();
  // The solid is convex, so a face looks outward when it faces away from the middle.
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
    ab.subVectors(b, a);
    ac.subVectors(c, a);
    const n = ab.cross(ac);
    if (n.lengthSq() < 1e-14) return;
    mid.copy(a).add(b).add(c).multiplyScalar(1 / 3).sub(centre);
    const [p, q, r] = n.dot(mid) >= 0 ? [a, b, c] : [a, c, b];
    out.push(p.x, p.y, p.z, q.x, q.y, q.z, r.x, r.y, r.z);
  };
  for (let i = 1; i + 1 < profile.length; i++) {
    tri(at(profile[0], c0), at(profile[i], c0), at(profile[i + 1], c0));
    tri(at(profile[0], c1), at(profile[i], c1), at(profile[i + 1], c1));
  }
  for (let i = 0; i < profile.length; i++) {
    const a = profile[i];
    const b = profile[(i + 1) % profile.length];
    tri(at(a, c0), at(b, c0), at(b, c1));
    tri(at(a, c0), at(b, c1), at(a, c1));
  }
}

/**
 * The parts of the stair's concrete, as convex prisms in cm:
 * `axis`, a profile in (distance along that plan axis, height) and the span
 * across. Exposed for the tests; `stairBodyGeometry` turns them into a mesh.
 */
export function stairBodyParts(plan: StairPlan, supports = true): { axis: 'x' | 'y'; profile: P2[]; c0: number; c1: number }[] {
  if (plan.post || !plan.flights.length) return [];
  const rise = plan.rise;
  const drop = rise + STAIR_WAIST_CM;
  const parts: { axis: 'x' | 'y'; profile: P2[]; c0: number; c1: number }[] = [];
  for (const f of plan.flights) {
    if (f.count < 1) continue;
    // The top edge runs through the low corner of every step (inside the
    // steps), the bottom edge the same line one rise and a waist lower.
    const y0 = (f.firstLevel - 1) * rise;
    const y1 = y0 + f.count * rise;
    const profile = clipAboveZero([[f.from, y0], [f.to, y1], [f.to, y1 - drop], [f.from, y0 - drop]]);
    if (profile.length < 3) continue;
    const lo = Math.min(f.c0, f.c1) + SIDE_INSET_CM;
    const hi = Math.max(f.c0, f.c1) - SIDE_INSET_CM;
    parts.push({ axis: f.axis, profile, c0: lo, c1: hi });
  }
  const half = STAIR_POST_CM / 2;
  for (const tread of plan.treads) {
    if (!tread.landing) continue;
    const xs = tread.poly.map((p) => p.x);
    const ys = tread.poly.map((p) => p.y);
    const x0 = Math.min(...xs);
    const x1 = Math.max(...xs);
    const yA = Math.min(...ys);
    const yB = Math.max(...ys);
    const top = (tread.level - 1) * rise;
    const bottom = Math.max(0, top - STAIR_WAIST_CM);
    if (top - bottom > 0.5) {
      parts.push({ axis: 'x', profile: [[x0, bottom], [x1, bottom], [x1, top], [x0, top]], c0: yA, c1: yB });
    }
    if (!supports || bottom < MIN_POST_CM) continue;
    for (const post of plan.posts) {
      if (post.x < x0 || post.x > x1 || post.y < yA || post.y > yB) continue;
      parts.push({
        axis: 'x',
        profile: [[post.x - half, 0], [post.x + half, 0], [post.x + half, bottom], [post.x - half, bottom]],
        c0: post.y - half,
        c1: post.y + half,
      });
    }
  }
  return parts;
}

/** The stair's concrete as one flat-shaded mesh geometry (metres), or null
 *  when the stair has none (a spiral). */
export function stairBodyGeometry(plan: StairPlan, supports = true): THREE.BufferGeometry | null {
  const parts = stairBodyParts(plan, supports);
  if (!parts.length) return null;
  const positions: number[] = [];
  for (const part of parts) prism(part.axis, part.profile, part.c0, part.c1, positions);
  if (!positions.length) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}
