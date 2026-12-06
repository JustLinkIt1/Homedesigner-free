import * as THREE from 'three';

/**
 * Barrel roof tiles as real geometry.
 *
 * The painted tile covering is a flat picture: from the garden a clay roof read
 * as an orange sheet. A Spanish roof is recognised by its relief: rows of
 * half-round cover tiles with shadowed pans between them, each course standing
 * a little over the one below, and a run of round caps along every ridge and
 * hip. This builds exactly that over whatever covering the roof builder made.
 *
 * It works from the covering triangles alone, so it follows every roof shape
 * the builder knows (gable, hip, shed, and the L and T roofs made of several)
 * without knowing which one it was handed. Each roof plane is cut into strips
 * across the slope (the tile profile) and courses up it, clipped to the plane.
 *
 * Vertex colours are multipliers (per-tile tone, shade in the pans), so the
 * roof colour stays a material property and changing it rebuilds nothing.
 */

const PITCH = 0.21; // centre to centre across the slope, m
const COURSE = 0.45; // exposed length of one tile, m
const PAN = 0.24; // share of the pitch the pan shows
const RISE = 0.062; // crown of a cover tile over the pan, m
const STEP = 0.024; // how far a course stands over the one below, m
const BED = 0.012; // pans over the deck, m

/** How proud of the deck the tile field stands at most, for things set into it. */
export const BARREL_TILE_HEIGHT = BED + RISE + STEP;

interface Pt { u: number; v: number; tag: number }
interface Tri {
  a: THREE.Vector3; b: THREE.Vector3; c: THREE.Vector3;
  n: THREE.Vector3; plane: number;
  minX: number; maxX: number; minZ: number; maxZ: number;
}
interface Plane {
  n: THREE.Vector3; t: THREE.Vector3; bt: THREE.Vector3; d: number;
  tris: Tri[]; u0: number; u1: number; v0: number;
}
interface Edge { a: THREE.Vector3; b: THREE.Vector3; plane: number; inside: THREE.Vector3 }

const EPS = 1e-6;
const TAG_CUT = -1; // an edge made by clipping: nothing to close
const TAG_RISER = -2; // the low end of a course

/** Sutherland-Hodgman against one line, carrying each edge's tag through. */
function clip(poly: Pt[], axis: 'u' | 'v', limit: number, above: boolean, cutTag: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const da = above ? a[axis] - limit : limit - a[axis];
    const db = above ? b[axis] - limit : limit - b[axis];
    const ina = da >= -EPS;
    const inb = db >= -EPS;
    if (ina) out.push(a);
    if (ina !== inb) {
      const k = da / (da - db);
      out.push({ u: a.u + (b.u - a.u) * k, v: a.v + (b.v - a.v) * k, tag: ina ? cutTag : a.tag });
    }
  }
  return out;
}

function area(poly: Pt[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    s += a.u * b.v - b.u * a.v;
  }
  return Math.abs(s) / 2;
}

/** A repeatable 0..1 from two whole numbers: the same tile is the same tone every build. */
function hash(i: number, j: number, k = 0): number {
  let h = (Math.imul(i | 0, 374761393) + Math.imul(j | 0, 668265263) + Math.imul(k | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Height of triangle `f` over plan point (x, z), or null when it is not over it. */
function heightAt(f: Tri, x: number, z: number): number | null {
  if (x < f.minX || x > f.maxX || z < f.minZ || z > f.maxZ) return null;
  const det = (f.b.z - f.c.z) * (f.a.x - f.c.x) + (f.c.x - f.b.x) * (f.a.z - f.c.z);
  if (Math.abs(det) < 1e-9) return null;
  const l1 = ((f.b.z - f.c.z) * (x - f.c.x) + (f.c.x - f.b.x) * (z - f.c.z)) / det;
  const l2 = ((f.c.z - f.a.z) * (x - f.c.x) + (f.a.x - f.c.x) * (z - f.c.z)) / det;
  const l3 = 1 - l1 - l2;
  if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) return null;
  return l1 * f.a.y + l2 * f.b.y + l3 * f.c.y;
}

class Mesh {
  p: number[] = [];
  n: number[] = [];
  c: number[] = [];
  private e1 = new THREE.Vector3();
  private e2 = new THREE.Vector3();
  /** One triangle, wound to face its normal whatever order it was given in. */
  tri(
    a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3,
    na: THREE.Vector3, nb: THREE.Vector3, nc: THREE.Vector3,
    col: readonly [number, number, number],
  ) {
    this.e1.subVectors(b, a);
    this.e2.subVectors(c, a);
    const flip = this.e1.cross(this.e2).dot(na) < 0;
    const q = flip ? c : b;
    const r = flip ? b : c;
    const nq = flip ? nc : nb;
    const nr = flip ? nb : nc;
    this.p.push(a.x, a.y, a.z, q.x, q.y, q.z, r.x, r.y, r.z);
    this.n.push(na.x, na.y, na.z, nq.x, nq.y, nq.z, nr.x, nr.y, nr.z);
    this.c.push(col[0], col[1], col[2], col[0], col[1], col[2], col[0], col[1], col[2]);
  }
  quad(
    a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3,
    na: THREE.Vector3, nb: THREE.Vector3, nc: THREE.Vector3, nd: THREE.Vector3,
    col: readonly [number, number, number],
  ) {
    this.tri(a, b, c, na, nb, nc, col);
    this.tri(a, c, d, na, nc, nd, col);
  }
  get triangles() {
    return this.p.length / 9;
  }
}

/** The tone of one tile: clay is never one colour, and neither is weathered concrete. */
function tone(i: number, j: number, k: number, shade: number): [number, number, number] {
  const light = 0.84 + hash(i, j, k) * 0.22;
  const weather = (hash(j, i, k + 7) - 0.6) * 0.16; // a little cooler or warmer
  const odd = hash(i * 3 + 1, j * 5 + 2, k) > 0.9 ? 0.84 : 1; // the odd darker tile
  const s = shade * light * odd;
  return [s, s * (1 + weather * 0.6), s * (1 + weather)];
}

export interface BarrelTileOptions {
  /** Size of the tiles against the standard ones (1 = 21 cm across). */
  scale?: number;
  /** Most triangles to spend. The profile is drawn with fewer facets to stay under it. */
  budget?: number;
  /** How far the roof oversails its walls, m. Under that much of another roof's
   *  edge a slope is still in the open air, and keeps its tiles. */
  overhang?: number;
}

/**
 * Tiles for a roof covering. `covering` is the sky-facing part of the roof as
 * the builder made it (triangles, world metres). Returns null when there is no
 * pitched plane to tile, and the caller keeps the painted covering.
 */
export function buildBarrelTiles(covering: THREE.BufferGeometry, opts: BarrelTileOptions = {}): THREE.BufferGeometry | null {
  const k = Math.max(0.8, Math.min(2.5, opts.scale ?? 1));
  const pitch = PITCH * k;
  const course = COURSE * k;
  const rise = RISE * k;
  const step = STEP * k;
  const bed = BED;
  const budget = opts.budget ?? 60000;

  const src = covering.index ? covering.toNonIndexed() : covering;
  const pos = src.getAttribute('position');
  const up = new THREE.Vector3(0, 1, 0);

  // ---- the roof's planes ------------------------------------------------
  const planes: Plane[] = [];
  const byKey = new Map<string, number>();
  const tris: Tri[] = [];
  let slopeArea = 0;
  for (let i = 0; i + 2 < pos.count; i += 3) {
    const a = new THREE.Vector3().fromBufferAttribute(pos, i);
    const b = new THREE.Vector3().fromBufferAttribute(pos, i + 1);
    const c = new THREE.Vector3().fromBufferAttribute(pos, i + 2);
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    const twice = n.length();
    if (twice < 1e-6) continue;
    n.divideScalar(twice);
    if (n.y < 0) n.negate();
    // Level (a flat roof, a soffit) or upright (a fascia): not something tiles lie on.
    if (n.y > 0.995 || n.y < 0.3) continue;
    const d = n.dot(a);
    const key = `${Math.round(n.x * 200)}|${Math.round(n.y * 200)}|${Math.round(n.z * 200)}|${Math.round(d * 100)}`;
    let index = byKey.get(key);
    if (index === undefined) {
      const t = new THREE.Vector3().crossVectors(up, n).normalize();
      const bt = new THREE.Vector3().crossVectors(n, t).normalize(); // up the slope
      index = planes.length;
      planes.push({ n: n.clone(), t, bt, d, tris: [], u0: Infinity, u1: -Infinity, v0: Infinity });
      byKey.set(key, index);
    }
    const tri: Tri = {
      a, b, c, n, plane: index,
      minX: Math.min(a.x, b.x, c.x), maxX: Math.max(a.x, b.x, c.x),
      minZ: Math.min(a.z, b.z, c.z), maxZ: Math.max(a.z, b.z, c.z),
    };
    const P = planes[index];
    P.tris.push(tri);
    for (const q of [a, b, c]) {
      const u = q.dot(P.t);
      P.u0 = Math.min(P.u0, u);
      P.u1 = Math.max(P.u1, u);
      P.v0 = Math.min(P.v0, q.dot(P.bt));
    }
    tris.push(tri);
    slopeArea += twice / 2;
  }
  if (src !== covering) src.dispose();
  // Handed the whole slab rather than its top, the underside comes along too:
  // a face with the same slope lying just under another is a soffit, not roofing.
  const under = new Set<Tri>();
  for (const f of tris) {
    const x = (f.a.x + f.b.x + f.c.x) / 3, y = (f.a.y + f.b.y + f.c.y) / 3, z = (f.a.z + f.b.z + f.c.z) / 3;
    for (const g of tris) {
      if (g.plane === f.plane || g.n.dot(f.n) < 0.999) continue;
      const top = heightAt(g, x, z);
      if (top !== null && top > y + 1e-3 && top < y + 0.8) {
        under.add(f);
        break;
      }
    }
  }
  if (under.size) {
    for (const P of planes) P.tris = P.tris.filter((f) => !under.has(f));
    for (let i = tris.length - 1; i >= 0; i--) {
      if (!under.has(tris[i])) continue;
      const f = tris[i];
      slopeArea -= new THREE.Vector3().subVectors(f.b, f.a).cross(new THREE.Vector3().subVectors(f.c, f.a)).length() / 2;
      tris.splice(i, 1);
    }
  }
  if (!tris.length) return null;

  // Facets across one cover tile: as round as the budget allows.
  const perSquareMetre = (facets: number) => ((facets + 1) * 2 + facets * 2) / (pitch * course);
  let facets = 5;
  while (facets > 2 && slopeArea * perSquareMetre(facets) > budget) facets--;

  // Edges of a plane that no second triangle of it shares are its outline.
  const q = (p: THREE.Vector3) => `${Math.round(p.x * 200)},${Math.round(p.y * 200)},${Math.round(p.z * 200)}`;
  const edgeKey = (a: THREE.Vector3, b: THREE.Vector3) => {
    const ka = q(a), kb = q(b);
    return ka < kb ? `${ka}/${kb}` : `${kb}/${ka}`;
  };
  const shared = planes.map((P) => {
    const count = new Map<string, number>();
    for (const f of P.tris) {
      for (const [a, b] of [[f.a, f.b], [f.b, f.c], [f.c, f.a]] as const) {
        const key = edgeKey(a, b);
        count.set(key, (count.get(key) ?? 0) + 1);
      }
    }
    return count;
  });
  const outlines: [THREE.Vector3, THREE.Vector3][][] = planes.map((P, i) => {
    const list: [THREE.Vector3, THREE.Vector3][] = [];
    for (const f of P.tris) {
      for (const [a, b] of [[f.a, f.b], [f.b, f.c], [f.c, f.a]] as const) {
        if (shared[i].get(edgeKey(a, b)) === 1) list.push([a, b]);
      }
    }
    return list;
  });
  /** How far a plan point is in from the outline of a plane, m. */
  const inFrom = (plane: number, x: number, z: number): number => {
    let best = Infinity;
    for (const [a, b] of outlines[plane]) {
      const ex = b.x - a.x, ez = b.z - a.z;
      const l2 = ex * ex + ez * ez;
      const s = l2 > 1e-12 ? Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / l2)) : 0;
      best = Math.min(best, Math.hypot(x - a.x - ex * s, z - a.z - ez * s));
    }
    return best;
  };

  /**
   * Is this point of one plane buried under another part of the roof? Where
   * two roofs run through each other the lower one carries on inside the
   * higher, and tiles there are never seen. Under the higher roof's eaves and
   * verges it is still outdoors, so only well in from that roof's edge counts.
   */
  const clearOf = (opts.overhang ?? 0.6) + 0.15;
  const buried = (p: THREE.Vector3, ...own: number[]): boolean => {
    for (const f of tris) {
      if (own.includes(f.plane)) continue;
      const y = heightAt(f, p.x, p.z);
      if (y !== null && y > p.y + 0.12 && inFrom(f.plane, p.x, p.z) > clearOf) return true;
    }
    return false;
  };

  const out = new Mesh();
  const edges: Edge[] = [];
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), D = new THREE.Vector3();
  const NA = new THREE.Vector3(), NB = new THREE.Vector3();
  const probe = new THREE.Vector3();

  planes.forEach((P, planeIndex) => {
    const { n, t, bt, d } = P;
    const at = (u: number, v: number, h: number, into: THREE.Vector3) =>
      into.set(0, 0, 0).addScaledVector(t, u).addScaledVector(bt, v).addScaledVector(n, d + h);

    // Whole tiles across the plane: a sliver of a tile at each verge looks cut.
    const columns = Math.max(1, Math.round((P.u1 - P.u0) / pitch));
    const w = (P.u1 - P.u0) / columns;
    const pan = w * PAN;
    const radius = (w - pan) / 2;
    // The profile of one column: where each strip starts, how high, which way it faces.
    const xs: number[] = [0, pan];
    const hs: number[] = [0, 0];
    const tilt: [number, number][] = [[0, 1], [0, 1]]; // (along t, along n)
    for (let s = 1; s <= facets; s++) {
      const th = (s / facets) * Math.PI;
      xs.push(pan + radius * (1 - Math.cos(th)));
      hs.push(rise * Math.sin(th));
    }
    const arc = (s: number): [number, number] => {
      const th = (s / facets) * Math.PI;
      const x = -rise * Math.cos(th);
      const y = radius * Math.sin(th);
      const l = Math.hypot(x, y) || 1;
      return [x / l, y / l];
    };

    const count = shared[planeIndex];

    const done = new Set<string>();
    for (const f of P.tris) {
      const corners = [f.a, f.b, f.c];
      const outline = corners.map((a, i) => count.get(edgeKey(a, corners[(i + 1) % 3])) === 1);
      const centre = new THREE.Vector3().add(f.a).add(f.b).add(f.c).divideScalar(3);
      corners.forEach((a, i) => {
        if (outline[i]) edges.push({ a, b: corners[(i + 1) % 3], plane: planeIndex, inside: centre });
      });
      const base: Pt[] = corners.map((p, i) => ({ u: p.dot(t), v: p.dot(bt), tag: i }));
      const cu = (base[0].u + base[1].u + base[2].u) / 3;
      const cv = (base[0].v + base[1].v + base[2].v) / 3;
      const uLo = Math.min(base[0].u, base[1].u, base[2].u);
      const uHi = Math.max(base[0].u, base[1].u, base[2].u);
      const first = Math.max(0, Math.floor((uLo - P.u0) / w - 1e-6));
      const last = Math.min(columns - 1, Math.floor((uHi - P.u0) / w - 1e-6));
      for (let col = first; col <= last; col++) {
        const x0 = P.u0 + col * w;
        for (let s = 0; s < xs.length - 1; s++) {
          const a0 = x0 + xs[s];
          const a1 = x0 + xs[s + 1];
          if (a1 < uLo - EPS || a0 > uHi + EPS || a1 - a0 < 1e-5) continue;
          let strip = clip(base, 'u', a0, true, TAG_CUT);
          if (strip.length < 3) continue;
          strip = clip(strip, 'u', a1, false, TAG_CUT);
          if (strip.length < 3) continue;
          const cover = s > 0;
          const hL = hs[s], hR = hs[s + 1];
          const [txL, nyL] = cover ? arc(s - 1) : tilt[0];
          const [txR, nyR] = cover ? arc(s) : tilt[1];
          let vLo = Infinity, vHi = -Infinity;
          for (const p of strip) {
            vLo = Math.min(vLo, p.v);
            vHi = Math.max(vHi, p.v);
          }
          const r0 = Math.max(0, Math.floor((vLo - P.v0) / course - 1e-6));
          const r1 = Math.floor((vHi - P.v0) / course - 1e-6);
          for (let row = r0; row <= r1; row++) {
            const b0 = P.v0 + row * course;
            const b1 = b0 + course;
            let cell = clip(strip, 'v', b0, true, TAG_RISER);
            if (cell.length < 3) continue;
            cell = clip(cell, 'v', b1, false, TAG_CUT);
            if (cell.length < 3 || area(cell) < 1e-7) continue;
            // Two triangles of one plane can lie over each other where two roofs
            // share a slope; a whole cell is only worth drawing once.
            const whole = cell.length === 4 && Math.abs(area(cell) - (a1 - a0) * course) < 1e-7;
            if (whole) {
              const id = `${col}:${s}:${row}`;
              if (done.has(id)) continue;
              done.add(id);
            }
            let mu = 0, mv = 0;
            for (const p of cell) {
              mu += p.u;
              mv += p.v;
            }
            at(mu / cell.length, mv / cell.length, 0, probe);
            if (buried(probe, planeIndex)) continue;

            const height = (p: Pt) => {
              const f = (p.u - a0) / (a1 - a0);
              return bed + hL + (hR - hL) * f + step * (1 - (p.v - b0) / course);
            };
            const facing = (p: Pt, into: THREE.Vector3) => {
              const f = (p.u - a0) / (a1 - a0);
              return into.set(0, 0, 0)
                .addScaledVector(t, txL + (txR - txL) * f)
                .addScaledVector(n, nyL + (nyR - nyL) * f)
                .normalize();
            };
            const shade = cover ? 0.82 + 0.18 * Math.sin(((s - 0.5) / facets) * Math.PI) : 0.6;
            const colour = tone(col, row, planeIndex, shade);
            // the tile's own face
            const p0 = cell[0];
            const n0 = facing(p0, new THREE.Vector3());
            const v0 = at(p0.u, p0.v, height(p0), new THREE.Vector3());
            for (let i = 1; i + 1 < cell.length; i++) {
              at(cell[i].u, cell[i].v, height(cell[i]), A);
              at(cell[i + 1].u, cell[i + 1].v, height(cell[i + 1]), B);
              out.tri(v0, A, B, n0, facing(cell[i], NA), facing(cell[i + 1], NB), colour);
            }
            // its edges: the end of the course, and the edge of the roof
            for (let i = 0; i < cell.length; i++) {
              const p = cell[i];
              const r = cell[(i + 1) % cell.length];
              if (p.tag === TAG_CUT) continue;
              if (Math.hypot(r.u - p.u, r.v - p.v) < 1e-5) continue;
              let drop: (x: Pt) => number;
              let face: THREE.Vector3;
              let dark: number;
              if (p.tag === TAG_RISER) {
                if (!cover) continue;
                drop = (x) => height(x) - step - 0.004;
                face = NA.copy(bt).negate();
                dark = 0.52;
              } else {
                if (!outline[p.tag]) continue;
                drop = () => 0;
                // out of the plane's edge, away from the triangle
                const eu = r.u - p.u, ev = r.v - p.v;
                let ox = ev, oy = -eu;
                if (ox * (cu - p.u) + oy * (cv - p.v) > 0) {
                  ox = -ox;
                  oy = -oy;
                }
                face = NA.set(0, 0, 0).addScaledVector(t, ox).addScaledVector(bt, oy).normalize();
                dark = cover ? 0.42 : 0.5;
              }
              at(p.u, p.v, height(p), A);
              at(r.u, r.v, height(r), B);
              at(r.u, r.v, drop(r), C);
              at(p.u, p.v, drop(p), D);
              out.quad(A, B, C, D, face, face, face, face, tone(col, row, planeIndex, dark));
            }
          }
        }
      }
    }
  });

  // ---- ridge and hip caps -----------------------------------------------
  // Where the outlines of two planes run along each other and the roof falls
  // away on both sides, a run of round caps closes the joint.
  const runs = new Set<string>();
  const dir = new THREE.Vector3();
  const rel = new THREE.Vector3();
  const capR = 0.142 * k;
  const capLen = 0.42 * k;
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i];
    dir.subVectors(e.b, e.a);
    const len = dir.length();
    if (len < 0.05) continue;
    dir.divideScalar(len);
    for (let j = i + 1; j < edges.length; j++) {
      const g = edges[j];
      if (g.plane === e.plane) continue;
      const off = (p: THREE.Vector3) => {
        rel.subVectors(p, e.a);
        const s = rel.dot(dir);
        return [s, rel.addScaledVector(dir, -s).length()] as const;
      };
      const [s0, d0] = off(g.a);
      const [s1, d1] = off(g.b);
      if (d0 > 0.02 || d1 > 0.02) continue;
      const lo = Math.max(0, Math.min(s0, s1));
      const hi = Math.min(len, Math.max(s0, s1));
      if (hi - lo < 0.08) continue;
      const nA = planes[e.plane].n;
      const nB = planes[g.plane].n;
      const mid = new THREE.Vector3().copy(e.a).addScaledVector(dir, (lo + hi) / 2);
      // A valley has each plane rising over the other; a ridge has it falling away.
      if (rel.subVectors(e.inside, mid).dot(nB) > -1e-3) continue;
      if (rel.subVectors(g.inside, mid).dot(nA) > -1e-3) continue;
      let p0 = new THREE.Vector3().copy(e.a).addScaledVector(dir, lo);
      let p1 = new THREE.Vector3().copy(e.a).addScaledVector(dir, hi);
      if (p0.y > p1.y + 1e-4) [p0, p1] = [p1, p0]; // caps lap uphill, like the tiles
      const key = [p0, p1].map((p) => `${Math.round(p.x * 50)},${Math.round(p.y * 50)},${Math.round(p.z * 50)}`).join('/');
      if (runs.has(key)) continue;
      runs.add(key);

      const axis = new THREE.Vector3().subVectors(p1, p0);
      const length = axis.length();
      axis.divideScalar(length);
      const crown = new THREE.Vector3().addVectors(nA, nB);
      crown.addScaledVector(axis, -crown.dot(axis)).normalize();
      const side = new THREE.Vector3().crossVectors(axis, crown).normalize();
      const pieces = Math.max(1, Math.round(length / capLen));
      const each = length / pieces;
      const SEG = 6;
      const SWEEP = (105 * Math.PI) / 180;
      const ring = (s: number, r: number, f: number, into: THREE.Vector3, normal?: THREE.Vector3) => {
        const ang = -SWEEP + (2 * SWEEP * f) / SEG;
        const cx = Math.cos(ang), sx = Math.sin(ang);
        normal?.set(0, 0, 0).addScaledVector(crown, cx).addScaledVector(side, sx);
        return into.copy(p0).addScaledVector(axis, s).addScaledVector(crown, 0.012 + r * cx).addScaledVector(side, r * sx);
      };
      const back = new THREE.Vector3().copy(axis).negate();
      for (let m = 0; m < pieces; m++) {
        const sA = m * each;
        const sB = sA + each;
        probe.copy(p0).addScaledVector(axis, (sA + sB) / 2);
        if (buried(probe, e.plane, g.plane)) continue;
        const big = capR;
        const small = capR * 0.84;
        const colour = tone(m, runs.size, 91, 0.98);
        const lip = tone(m, runs.size, 91, 0.5);
        const NC = new THREE.Vector3(), ND = new THREE.Vector3();
        for (let f = 0; f < SEG; f++) {
          ring(sA, big, f, A, NA);
          ring(sA, big, f + 1, B, NB);
          ring(sB, small, f + 1, C, NC);
          ring(sB, small, f, D, ND);
          out.quad(A, B, C, D, NA, NB, NC, ND, colour);
          // the thick end of the cap, standing over the one below (or closing the run)
          ring(sA, big, f, A);
          ring(sA, big, f + 1, B);
          if (m === 0) {
            C.copy(p0).addScaledVector(axis, sA);
            out.tri(A, B, C, back, back, back, lip);
          } else {
            ring(sA, small, f + 1, C);
            ring(sA, small, f, D);
            out.quad(A, B, C, D, back, back, back, back, lip);
          }
          if (m === pieces - 1) {
            ring(sB, small, f, A);
            ring(sB, small, f + 1, B);
            C.copy(p0).addScaledVector(axis, sB);
            out.tri(A, B, C, axis, axis, axis, lip);
          }
        }
      }
    }
  }

  if (!out.triangles) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(out.p, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(out.n, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(out.c, 3));
  geo.computeBoundingSphere();
  return geo;
}
