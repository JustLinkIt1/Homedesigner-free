// The underside of a roof, without the part that is inside the house.
//
// A roof is a slab: its lower face is the boarding under the eaves. That face
// ran on across the whole building, a roof's thickness below the wall tops, so
// indoors on the top storey it covered the real ceiling. Rooms looked 18 cm
// lower than drawn and the top of every hanging lamp, its ceiling rose with it,
// was cut off. This cuts the lower face away over the rooms.
import * as THREE from 'three';
import polygonClipping, { type MultiPolygon, type Ring } from 'polygon-clipping';
import { roomCeilingHeights } from './ceilings';
import type { Room, Wall } from '../types';

const M = 0.01; // cm -> m

/** The indoor rooms whose ceiling is at or under the roof, which starts `eave` cm
 *  up. A room built taller than the rest has its ceiling above the slab, so the
 *  slab's lower face is what closes it and has to stay. */
export function roomsUnderRoof(rooms: Room[], walls: Wall[], eave: number): Room[] {
  const heights = roomCeilingHeights(rooms, walls);
  return rooms.filter((r) => !r.outdoor && (heights.get(r.id) ?? 0) <= eave + 2);
}

/** `trim` (metres, y up) with its level and sloping faces removed over the
 *  indoor rooms (plan cm). Upright faces, the fascia, are kept as they are.
 *  Returns the same geometry when there is nothing to cut. */
export function cutOverRooms(trim: THREE.BufferGeometry, rooms: Room[]): THREE.BufferGeometry {
  const holes: MultiPolygon = rooms
    .filter((r) => !r.outdoor && r.points.length >= 3)
    .map((r) => [r.points.map((p): [number, number] => [p.x * M, p.y * M])]);
  if (!holes.length) return trim;
  const src = trim.index ? trim.toNonIndexed() : trim;
  const pos = src.getAttribute('position');
  const uv = src.getAttribute('uv');
  const outP: number[] = [], outU: number[] = [];
  const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const n = new THREE.Vector3(), e = new THREE.Vector3();
  let cut = false;
  for (let i = 0; i + 2 < pos.count; i += 3) {
    v.forEach((p, k) => p.fromBufferAttribute(pos, i + k));
    const keep = () => {
      for (let k = 0; k < 3; k++) {
        outP.push(v[k].x, v[k].y, v[k].z);
        if (uv) outU.push(uv.getX(i + k), uv.getY(i + k));
      }
    };
    n.subVectors(v[1], v[0]).cross(e.subVectors(v[2], v[0])).normalize();
    if (!(Math.abs(n.y) > 0.25)) { keep(); continue; }
    const ring: Ring = v.map((p): [number, number] => [p.x, p.z]);
    let left: MultiPolygon;
    try { left = polygonClipping.difference([ring], ...holes); } catch { keep(); continue; }
    cut = true;
    const [a, b, c] = v;
    const det = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
    if (Math.abs(det) < 1e-9) { keep(); continue; }
    for (const poly of left) {
      // Rings come back closed; the triangulator wants them open.
      const open = poly.map((r) => r.slice(0, -1).map(([x, z]) => new THREE.Vector2(x, z)));
      if (!open.length || open[0].length < 3) continue;
      const flat = open.flat();
      for (const t of THREE.ShapeUtils.triangulateShape(open[0], open.slice(1))) {
        for (const k of t) {
          const { x, y: z } = flat[k];
          const l1 = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / det;
          const l2 = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / det;
          const l3 = 1 - l1 - l2;
          outP.push(x, l1 * a.y + l2 * b.y + l3 * c.y, z);
          if (uv) outU.push(l1 * uv.getX(i) + l2 * uv.getX(i + 1) + l3 * uv.getX(i + 2), l1 * uv.getY(i) + l2 * uv.getY(i + 1) + l3 * uv.getY(i + 2));
        }
      }
    }
  }
  if (src !== trim) src.dispose();
  if (!cut) return trim;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(outP, 3));
  if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(outU, 2));
  g.computeVertexNormals();
  return g;
}
