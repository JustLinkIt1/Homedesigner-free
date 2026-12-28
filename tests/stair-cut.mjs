// Where a stair and its rail are cut (lib/stairCut.ts), shared by the 3D view
// and the IFC export.
//
//   * stairHoleCut is the stairwell-hole test DesignScene's roomShape used
//     inline; checked here against a copy of that old expression.
//   * stairCapY: eave under a roof, slab underside when the storey above cut no
//     hole, undefined when a hole was cut (the bundled samples' stairwells).
//
//   * clipGeometryBelowY (row 18b): the path tracer ignores clipping planes,
//     so traced Photo cuts the stair's geometry; stairPostHeight for the post.
//
//   node tests/stair-cut.mjs
import assert from 'node:assert/strict';
import { removeAtExit } from './temp-dir.mjs';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = process.cwd();
const rootImport = root.replaceAll('\\', '/');
const dir = mkdtempSync(join(tmpdir(), 'hdstaircut-'));
removeAtExit(dir);
const entry = join(root, '.staircut-entry.tmp.ts');
writeFileSync(entry, `
export { SAMPLES } from '${rootImport}/src/data/samples.ts';
export * from '${rootImport}/src/lib/stairCut.ts';
export { stairOpeningPoints } from '${rootImport}/src/lib/walkNavigation.ts';
export { pointInPolygon, polygonArea } from '${rootImport}/src/lib/geometry.ts';
export { offsetPolygon } from '${rootImport}/src/lib/polygonOffset.ts';
export { isStairs, stairPlan, stairFitHeight, fitStairToStorey, STAIR_FIT_CM, STAIR_POST_CM } from '${rootImport}/src/lib/stairs.ts';
export { stairBodyParts, stairBodyGeometry, STAIR_WAIST_CM } from '${rootImport}/src/lib/stairBody.ts';
export * as THREE from 'three';
`);
const out = join(dir, 'bundle.mjs');
try {
  await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'silent', define: { 'import.meta.env.BASE_URL': '"/"' } });
} finally {
  rmSync(entry, { force: true });
}
const { THREE, clipGeometryBelowY, stairPostHeight, SAMPLES, SLAB_T, stairHoleCut, stairHoleCutAbove, stairHoleRooms, stairHoleSpillRooms, stairCapY, stairOpeningPoints, pointInPolygon, isStairs, polygonArea, offsetPolygon, canopyOutline, CANOPY_OVERHANG_CM, roomOutlineCut, stairPlan, stairFitHeight, fitStairToStorey, STAIR_FIT_CM, STAIR_POST_CM, stairBodyParts, stairBodyGeometry, STAIR_WAIST_CM } = await import(pathToFileURL(out).href);

let checks = 0;
const check = (v, label) => { assert.ok(v, label); checks++; };
const eq = (a, b, label) => { assert.equal(a, b, `${label}: got ${a}, expected ${b}`); checks++; };
const near = (a, b, eps = 1e-9) => a != null && Math.abs(a - b) <= eps;

const P = (x, y) => ({ x, y });
const box = (x0, y0, x1, y1) => [P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1)];
const wallsOf = (pts, height = 270) => pts.map((p, i) => ({ id: `w${i}`, start: p, end: pts[(i + 1) % pts.length], thickness: 20, height, color: '#fff' }));
const stair = (x, y, extra = {}) => ({ id: 's', type: 'stairs', name: 'Stairs', position: P(x, y), rotation: 0, width: 90, depth: 280, height: 280, color: '#fff', railing: 'both', ...extra });
const FLAT = { type: 'flat', pitch: 0, overhang: 15, thickness: 18, parapet: 94, covering: 'tile', coveringScaleCm: 100, color: '#888' };

// ---- stairHoleCut: a room is cut wherever the footprint reaches into it ---------
{
  // Until 1.23.2 only a footprint wholly inside the room was cut.
  const whole = (s, room) => stairOpeningPoints(s).every((point) => pointInPolygon(point, room.points));
  const touches = (s, room) => {
    const fp = stairOpeningPoints(s);
    return fp.some((p) => pointInPolygon(p, room.points)) || room.points.some((p) => pointInPolygon(p, fp));
  };
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const rooms = [
    { points: box(0, 0, 400, 500) },
    { points: [P(0, 0), P(600, 0), P(600, 300), P(300, 300), P(300, 600), P(0, 600)] },
    { points: [P(100, 0), P(500, 100), P(400, 500), P(0, 400)] },
  ];
  let total = 0, cut = 0, notch = 0;
  for (let i = 0; i < 3000; i++) {
    const s = stair(rnd() * 900 - 150, rnd() * 900 - 150, { rotation: Math.floor(rnd() * 8) * 45 + (rnd() < 0.2 ? rnd() * 90 : 0), width: 60 + rnd() * 200, depth: 60 + rnd() * 300, type: ['stairs', 'stairs_l', 'stairs_u', 'stairs_spiral'][i % 4] });
    for (const room of rooms) {
      const a = stairHoleCut(s, room);
      if (whole(s, room)) assert.ok(a, `a footprint wholly inside the room is cut: ${JSON.stringify(s)}`);
      if (a && !whole(s, room)) notch++;
      // A corner inside the other shape means real overlap unless it only
      // grazes the edge; no corner inside either way can still be a crossing,
      // so only the one-way claim is checked.
      if (!a) assert.ok(!whole(s, room), 'an uncut room never holds the whole footprint');
      void touches;
      total++;
      if (a) cut++;
    }
  }
  checks++;
  check(cut > 100 && cut < total - 100, `random cases cover both outcomes (${cut} cut of ${total})`);
  check(notch > 100, `random cases include footprints across a room edge (${notch})`);
  check(!stairHoleCut(stair(2000, 2000), rooms[0]), 'a stair nowhere near the room: not cut');
  check(!stairHoleCut(stair(200, 300), { points: [P(0, 0), P(1, 1)] }), 'a degenerate room: not cut');
}

// ---- a stair lands on the storey above (1.23.2) ---------------------------------
{
  check(stairFitHeight({ height: 300 }, 282) === 282, 'fit: a 300 stair under a 282 storey is drawn 282');
  check(stairFitHeight({ height: 280 }, 282) === 282, 'fit: the catalogue 280 stair reaches 282');
  check(stairFitHeight({ height: 282 }, 282) === 282, 'fit: already right');
  check(stairFitHeight({ height: 54 }, 282) === 54, 'fit: three porch steps keep their height');
  check(stairFitHeight({ height: 141 }, 282) === 141, 'fit: a half-height stair keeps its height');
  check(stairFitHeight({ height: 300 }, undefined) === 300, 'fit: no storey above, own height');
  check(stairFitHeight({ height: 200, elevation: 100 }, 282) === 182, 'fit: a lifted stair reaches the floor from where it starts');
  check(stairFitHeight({ height: 300, elevation: 100 }, 282) === 300, 'fit: a lifted stair far off keeps its height');
  check(stairFitHeight({ height: 282 + STAIR_FIT_CM + 1 }, 282) === 282 + STAIR_FIT_CM + 1, 'fit: outside the tolerance, own height');
  const s = stair(0, 0, { height: 300 });
  const fitted = fitStairToStorey(s, 282);
  check(fitted !== s && fitted.height === 282 && s.height === 300 && fitted.id === s.id, 'fit: a new item, the original untouched');
  const right = stair(0, 0, { height: 282 });
  check(fitStairToStorey(right, 282) === right, 'fit: nothing to change, the same object');
  const sofa = { ...stair(0, 0), type: 'sofa', height: 290 };
  check(fitStairToStorey(sofa, 282) === sofa, 'fit: only stairs');
}

// ---- the concrete under the steps (1.23.2) --------------------------------------
{
  const bounds = (geo) => { geo.computeBoundingBox(); return geo.boundingBox; };
  // Signed volume: positive and equal to the solids' volume only when every
  // triangle faces outward.
  const volume = (geo) => {
    const p = geo.getAttribute('position');
    let v = 0;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (let i = 0; i < p.count; i += 3) {
      a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
      v += a.dot(b.clone().cross(c)) / 6;
    }
    return v;
  };
  const partVolume = (parts) => parts.reduce((sum, part) => sum + Math.abs(polygonArea(part.profile.map(([x, y]) => P(x, y)))) * (part.c1 - part.c0), 0) / 1e6;

  const straight = stairPlan('stairs', 100, 250, 282);
  check(straight.flights.length === 1 && straight.posts.length === 0, 'straight stair: one run, no post');
  const sParts = stairBodyParts(straight);
  check(sParts.length === 1, 'straight stair: one slab under the run');
  const sGeo = stairBodyGeometry(straight);
  const sb = bounds(sGeo);
  check(sb.min.y >= -1e-6 && sb.max.y <= 2.82 + 1e-6, `straight stair: the slab stays between the base and the top (${sb.min.y}..${sb.max.y})`);
  check(sb.min.x > -0.5 && sb.max.x < 0.5 && near(sb.min.z, -1.25, 1e-6) && near(sb.max.z, 1.25, 1e-6), 'straight stair: inside the footprint, the whole run long');
  check(near(sb.max.y, 2.82, 1e-6), 'straight stair: the slab runs up to the top step');
  check(near(volume(sGeo), partVolume(sParts), 1e-6) && volume(sGeo) > 0.3, `straight stair: closed, facing outward (${volume(sGeo)} m3)`);
  // The slab hangs below the steps by the waist, measured straight down.
  const drop = sParts[0].profile.find(([s, y]) => s === 125 && y < 281);
  check(drop && near(drop[1], 282 - straight.rise - STAIR_WAIST_CM, 1e-9), 'straight stair: the underside is a waist below the steps');

  for (const mirrored of [false, true]) {
    const label = mirrored ? 'mirrored L stair' : 'L stair';
    const plan = stairPlan('stairs_l', 240, 300, 282, mirrored);
    check(plan.flights.length === 2 && plan.posts.length === 2, `${label}: two runs, two posts`);
    const parts = stairBodyParts(plan);
    check(parts.length === 5, `${label}: two slabs, the landing and two posts (${parts.length})`);
    const landing = plan.treads.find((t) => t.landing);
    const under = (landing.level - 1) * plan.rise - STAIR_WAIST_CM;
    const posts = parts.filter((part) => part.profile.every(([, y]) => y === 0 || y === under) && part.c1 - part.c0 === STAIR_POST_CM);
    check(posts.length === 2, `${label}: both posts run from the base to the underside of the landing`);
    const lx = landing.poly.map((p) => p.x), ly = landing.poly.map((p) => p.y);
    check(plan.posts.every((p) => p.x > Math.min(...lx) && p.x < Math.max(...lx) && p.y > Math.min(...ly) && p.y < Math.max(...ly)), `${label}: posts stand under the landing`);
    const geo = stairBodyGeometry(plan);
    const b = bounds(geo);
    check(b.min.x >= -1.2 - 1e-6 && b.max.x <= 1.2 + 1e-6 && b.min.z >= -1.5 - 1e-6 && b.max.z <= 1.5 + 1e-6 && b.min.y >= -1e-6 && b.max.y <= 2.82, `${label}: inside the footprint`);
    check(near(volume(geo), partVolume(parts), 1e-6), `${label}: closed, facing outward`);
    // Every run's slab sits under its own steps: its span across is the run's.
    plan.flights.forEach((f, i) => {
      const steps = plan.treads.filter((t) => !t.landing && t.level >= f.firstLevel && t.level < f.firstLevel + f.count);
      const across = steps.flatMap((t) => t.poly.map((p) => (f.axis === 'y' ? p.x : p.y)));
      check(parts[i].axis === f.axis && parts[i].c0 > Math.min(...across) && parts[i].c1 < Math.max(...across) && parts[i].c1 - parts[i].c0 > Math.max(...across) - Math.min(...across) - 1, `${label}: slab ${i} under its run`);
    });
  }
  const u = stairPlan('stairs_u', 220, 290, 282);
  check(stairBodyParts(u).length === 5 && near(volume(stairBodyGeometry(u)), partVolume(stairBodyParts(u)), 1e-6), 'U stair: two slabs, the landing and two posts, closed');
  // 1.23.4: the posts can be switched off (a landing that rests on a wall).
  // The slabs and the landing stay exactly as they were.
  for (const [name, plan] of [['L stair', stairPlan('stairs_l', 240, 300, 282)], ['U stair', u]]) {
    const on = stairBodyParts(plan);
    const off = stairBodyParts(plan, false);
    check(off.length === 3 && off.every((part) => part.c1 - part.c0 !== STAIR_POST_CM), `${name}, supports off: two slabs and the landing, no posts (${off.length})`);
    check(JSON.stringify(off) === JSON.stringify(on.filter((part) => part.c1 - part.c0 !== STAIR_POST_CM)), `${name}, supports off: the rest is unchanged`);
    check(near(volume(stairBodyGeometry(plan, false)), partVolume(off), 1e-6) && volume(stairBodyGeometry(plan, false)) < volume(stairBodyGeometry(plan)), `${name}, supports off: closed, less concrete`);
    check(JSON.stringify(stairBodyParts(plan, true)) === JSON.stringify(on), `${name}: supports on is the default`);
  }
  const spiral = stairPlan('stairs_spiral', 160, 160, 282);
  check(spiral.flights.length === 0 && stairBodyGeometry(spiral) === null, 'spiral stair: hangs off its post, no slab');
  const low = stairPlan('stairs_l', 240, 300, 60);
  check(stairBodyParts(low).every((part) => part.c1 - part.c0 !== STAIR_POST_CM), 'a low L stair: no posts under a landing near the ground');
}

// ---- stairCapY ------------------------------------------------------------------
const ground = box(0, 0, 800, 600);
{
  // Top storey under a flat roof: the eave (walls 270 → 2.7 m).
  const s = stair(200, 300);
  check(near(stairCapY(s, { walls: wallsOf(ground), roof: FLAT }), 2.7), 'top storey under a flat roof: cut at the eave');
  // Roof eave follows roofEaveHeight, not the tallest wall.
  const walls = wallsOf(ground);
  walls[0].height = 400;
  check(near(stairCapY(s, { walls, roof: FLAT }), 2.7), 'top storey: eave from roofEaveHeight, not the one tall wall');
  // No roof and nothing above: open terrace, no cut.
  check(stairCapY(s, { walls: wallsOf(ground) }) === undefined, 'top storey without a roof: no cut');
}
{
  // Storey above, room holds the whole footprint: hole cut, no clip.
  const s = stair(200, 300);
  const roomsAbove = [{ points: ground }];
  check(stairHoleCutAbove(s, roomsAbove), 'whole footprint in a room above: hole cut');
  check(stairCapY(s, { walls: wallsOf(ground), riseTo: 290, roomsAbove }) === undefined, 'hole cut: no clip');
  check(stairCapY(s, { walls: wallsOf(ground), roof: FLAT, riseTo: 290, roomsAbove }) === undefined, 'hole cut: no clip, even on a roof-carrying storey');
}
{
  // Footprint crosses a room line above (two rooms split at y = 300): both
  // rooms are cut open for it (1.23.2), so the stair is no longer stopped
  // under the slab.
  const s = stair(200, 300);
  const roomsAbove = [{ points: box(0, 0, 800, 300) }, { points: box(0, 300, 800, 600) }];
  check(stairHoleCutAbove(s, roomsAbove), 'footprint across a room line above: cut');
  check(stairHoleRooms(s, roomsAbove).length === 2, 'footprint across a room line above: both rooms cut');
  check(stairCapY(s, { walls: wallsOf(ground), riseTo: 290, roomsAbove }) === undefined, 'across a room line: no clip');
  check(SLAB_T === 0.22, 'slab is 22 cm');
  // The two rooms' outlines with the footprint cut out: a notch in each.
  const fpArea = 90 * 280;
  const cutArea = roomsAbove.reduce((sum, r) => sum + roomOutlineCut(r, [s]).reduce((a, part) =>
    a + Math.abs(polygonArea(part.outer)) - part.holes.reduce((h, ring) => h + Math.abs(polygonArea(ring)), 0), 0), 0);
  check(near(cutArea, 800 * 600 - fpArea, 1e-6), `notches: the two rooms lose exactly the footprint (${cutArea})`);
  check(roomsAbove.every((r) => roomOutlineCut(r, [s]).every((part) => part.holes.length === 0)), 'across a room line: notches, not holes');
  const inside = roomOutlineCut({ points: ground }, [s]);
  check(inside.length === 1 && inside[0].holes.length === 1, 'wholly inside one room: one hole');
  const none = roomOutlineCut({ points: ground }, [stair(5000, 5000)]);
  check(none.length === 1 && none[0].holes.length === 0 && none[0].outer.length === ground.length, 'stair elsewhere: the outline itself');
}
{
  // An outside stair whose top end reaches under the edge of the storey above
  // (the tester's case): the room is notched and the stair comes up through.
  const s = stair(200, -100); // y -240..40, the room starts at y 0
  const roomsAbove = [{ points: ground }];
  check(stairHoleCutAbove(s, roomsAbove), 'outside stair reaching under the storey above: cut');
  check(stairCapY(s, { walls: wallsOf(ground), riseTo: 282, roomsAbove }) === undefined, 'outside stair: not stopped under the slab');
  const parts = roomOutlineCut(roomsAbove[0], [s]);
  const area = parts.reduce((a, part) => a + Math.abs(polygonArea(part.outer)), 0);
  check(parts.length === 1 && parts[0].holes.length === 0 && near(area, Math.abs(polygonArea(ground)) - 90 * 40, 1e-6), `outside stair: a 90 x 40 notch (${area})`);
}
{
  // Overlapping rooms above: the stair lies whole inside A and partly inside
  // B. Both are cut (1.23.2); there are no spill rooms any more.
  const s = stair(400, 450, { rotation: 90, width: 100, depth: 300 });
  const A = { id: 'A', points: ground };
  const B = { id: 'B', points: box(450, 350, 800, 600) };
  for (const rooms of [[A, B], [B, A]]) {
    const order = rooms.map((r) => r.id).join('');
    const cut = stairHoleRooms(s, rooms);
    check(cut.length === 2 && cut[0] === rooms[0] && cut[1] === rooms[1], `overlap ${order}: both rooms cut, in order`);
    check(stairHoleSpillRooms(s, rooms).length === 0, `overlap ${order}: no spill rooms`);
    check(stairHoleCutAbove(s, rooms) && stairCapY(s, { walls: wallsOf(ground), riseTo: 290, roomsAbove: rooms }) === undefined, `overlap ${order}: stair not clipped`);
  }
  // Adjacent rooms, stair touching the shared edge: only the room it is in.
  const t = stair(200, 150, { width: 100, depth: 300 }); // y 0..300, touching y = 300
  const adj = [{ points: box(0, 0, 800, 300) }, { points: box(0, 300, 800, 600) }];
  check(stairHoleRooms(t, adj).length === 1 && stairHoleRooms(t, adj)[0] === adj[0], 'stair on the shared edge: only its own room is cut');
}
{
  // Nothing above the stair at all (upper storey is elsewhere), storey carries a roof: eave.
  const s = stair(100, 150);
  const roomsAbove = [{ points: box(400, 0, 800, 600) }];
  check(near(stairCapY(s, { walls: wallsOf(ground), roof: FLAT, riseTo: 290, roomsAbove }), 2.7), 'no room above the stair: falls back to the roof eave');
  check(stairCapY(s, { walls: wallsOf(ground), riseTo: 290, roomsAbove }) === undefined, 'no room above, no roof: no cut');
}

// ---- samples: a normal stairwell is never clipped ------------------------------
let sampleStairs = 0;
for (const sample of SAMPLES) {
  const built = sample.build();
  if (!built.floors) continue;
  const ordered = [...built.floors].sort((a, b) => a.elevation - b.elevation);
  ordered.forEach((f, i) => {
    const g = built.floorGeom[f.id];
    const next = ordered[i + 1];
    if (!next) return;
    for (const s of g.furniture.filter(isStairs)) {
      const y = stairCapY(s, { walls: g.walls, roof: f.roof, riseTo: next.elevation - f.elevation, roomsAbove: built.floorGeom[next.id].rooms });
      check(y === undefined, `${sample.id}: stair ${s.id} on ${f.name} sits in a stairwell, no clip (got ${y})`);
      check(stairHoleSpillRooms(s, built.floorGeom[next.id].rooms.filter((r) => !r.outdoor && r.points.length >= 3)).length === 0, `${sample.id}: stair ${s.id}: no overlapping-room spill`);
      sampleStairs++;
    }
  });
}
check(sampleStairs >= 2, `samples have stairwell stairs (${sampleStairs})`);

// ---- clipGeometryBelowY / stairPostHeight (row 18b) ---------------------------
{
  const v3 = (a, i) => new THREE.Vector3().fromBufferAttribute(a, i);
  const maxY = (g) => { const p = g.getAttribute('position'); let m = -Infinity; for (let i = 0; i < p.count; i++) m = Math.max(m, p.getY(i)); return m; };
  const minY = (g) => { const p = g.getAttribute('position'); let m = Infinity; for (let i = 0; i < p.count; i++) m = Math.min(m, p.getY(i)); return m; };
  const tris = (g) => { const idx = g.getIndex(); const p = g.getAttribute('position'); const n = idx ? idx.count : p.count; const at = (i) => (idx ? idx.getX(i) : i); const out = []; for (let i = 0; i + 2 < n; i += 3) out.push([at(i), at(i + 1), at(i + 2)]); return out; };
  const area = (g) => { const p = g.getAttribute('position'); return tris(g).reduce((s, [a, b, c]) => s + new THREE.Vector3().subVectors(v3(p, b), v3(p, a)).cross(new THREE.Vector3().subVectors(v3(p, c), v3(p, a))).length() / 2, 0); };
  const snapshot = (g) => JSON.stringify({ a: Object.fromEntries(Object.entries(g.attributes).map(([k, v]) => [k, Array.from(v.array)])), i: g.index ? Array.from(g.index.array) : null });

  // A box 1 x 2 x 1 (y -1..1) crossing y = 0.3, indexed and non-indexed.
  for (const [label, make] of [['indexed', () => new THREE.BoxGeometry(1, 2, 1)], ['non-indexed', () => new THREE.BoxGeometry(1, 2, 1).toNonIndexed()]]) {
    const box = make();
    const before = snapshot(box);
    const cut = clipGeometryBelowY(box, 0.3);
    check(cut && cut !== box, `${label} box: a new geometry`);
    check(snapshot(box) === before, `${label} box: input not mutated`);
    check(maxY(cut) === Math.fround(0.3), `${label} box: max y is the plane (${maxY(cut)})`);
    check(near(minY(cut), -1, 1e-6), `${label} box: bottom kept`);
    // Open box: bottom face 1 + four sides 1 x 1.3; the top (y = 1) is gone.
    check(near(area(cut), 1 + 4 * 1.3, 1e-5), `${label} box: area 6.2 (${area(cut)})`);
    check(cut.getAttribute('position').count % 3 === 0 && !cut.getIndex(), `${label} box: whole triangles, non-indexed`);
    const n = cut.getAttribute('normal');
    const uv = cut.getAttribute('uv');
    const p = cut.getAttribute('position');
    check(n && uv && n.count === p.count && uv.count === p.count, `${label} box: normals and uvs kept`);
    let sides = 0;
    for (let i = 0; i < p.count; i++) {
      check(near(v3(n, i).length(), 1, 1e-6), `${label} box: unit normal`);
      // +x face of BoxGeometry: v runs 0 at y = -1 to 1 at y = 1.
      if (n.getX(i) > 0.99) { check(near(uv.getY(i), (p.getY(i) + 1) / 2, 1e-6), `${label} box: uv interpolated at y ${p.getY(i)}`); sides++; }
    }
    check(sides >= 6, `${label} box: +x face present (${sides} vertices)`);
    // Winding kept: each triangle's face normal agrees with its vertex normal.
    for (const [a, b, c] of tris(cut)) {
      const fn = new THREE.Vector3().subVectors(v3(p, b), v3(p, a)).cross(new THREE.Vector3().subVectors(v3(p, c), v3(p, a)));
      check(fn.length() < 1e-9 || fn.dot(v3(n, a)) > 0, `${label} box: winding kept`);
    }
  }

  // Wholly below (touching the plane counts as below): the same object, untouched.
  {
    const box = new THREE.BoxGeometry(1, 2, 1);
    const before = snapshot(box);
    check(clipGeometryBelowY(box, 5) === box, 'below the plane: geometry returned as is');
    check(clipGeometryBelowY(box, 1) === box, 'top exactly on the plane: geometry returned as is');
    check(snapshot(box) === before, 'below the plane: not mutated');
  }
  // Wholly above: nothing.
  {
    const box = new THREE.BoxGeometry(1, 2, 1);
    const before = snapshot(box);
    check(clipGeometryBelowY(box, -1.5) === null, 'above the plane: null');
    check(clipGeometryBelowY(new THREE.BufferGeometry(), 0) === null, 'empty geometry: null');
    check(snapshot(box) === before, 'above the plane: not mutated');
  }

  // Single triangles: one corner above -> a quad (2 triangles); two above -> 1.
  {
    const tri = (pts) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts.flat(), 3)); return g; };
    const one = clipGeometryBelowY(tri([[0, 0, 0], [1, 0, 0], [0, 1, 0]]), 0.5);
    check(one.getAttribute('position').count === 6, 'one corner above: two triangles');
    check(near(area(one), 0.375, 1e-6), `one corner above: area 0.5 - 0.125 (${area(one)})`);
    const two = clipGeometryBelowY(tri([[0, 0, 0], [1, 1, 0], [0, 1, 0]]), 0.5);
    check(two.getAttribute('position').count === 3, 'two corners above: one triangle');
    check(near(area(two), 0.125, 1e-6), `two corners above: area 0.125 (${area(two)})`);
    check(maxY(one) <= 0.5 && maxY(two) <= 0.5, 'triangles: nothing above the plane');
    // Without normals or uvs only position comes out.
    check(Object.keys(one.attributes).join() === 'position', 'triangles: only the attributes given');
  }

  // A cylinder (the shape of a rail post) through the plane: every vertex at or below it.
  {
    const cyl = new THREE.CylinderGeometry(0.05, 0.05, 3, 12);
    cyl.translate(0, 1.5, 0);
    const cut = clipGeometryBelowY(cyl, 2.2);
    check(maxY(cut) <= Math.fround(2.2) && near(maxY(cut), 2.2, 1e-6), 'cylinder: cut at 2.2');
    // 12-sided prism: side = perimeter x 2.2, bottom = the 12-gon (the top is cut off).
    const side = 12 * 2 * 0.05 * Math.sin(Math.PI / 12) * 2.2;
    const bottom = 6 * 0.05 ** 2 * Math.sin(Math.PI / 6);
    check(near(area(cut), side + bottom, 1e-5), `cylinder: side + bottom area (${area(cut)})`);
  }

  check(stairPostHeight(3.7, undefined) === 3.7, 'post: no cut, full height');
  check(stairPostHeight(3.7, 2.7) === 2.7, 'post: cut at the eave');
  check(stairPostHeight(3.7, 5) === 3.7, 'post: cut above the post');
  check(stairPostHeight(3.7, -0.2) === 0, 'post: cut below the floor, no post');
}

// ---- canopyOutline (HD B1) --------------------------------------------------------
{
  check(CANOPY_OVERHANG_CM === 15, 'canopy overhang is 15 cm');
  const room = { points: box(0, 0, 400, 300) };
  const wide = offsetPolygon(room.points, 15);
  const W = Math.abs(polygonArea(wide));
  check(near(W, 430 * 330, 1e-6), `widened canopy is 430 x 330 (${W})`);
  const area = (parts) => parts.reduce((a, p) => a + Math.abs(polygonArea(p.outer)) - p.holes.reduce((h, r) => h + Math.abs(polygonArea(r)), 0), 0);
  const covers = (parts, p) => parts.some((q) => pointInPolygon(p, q.outer) && !q.holes.some((h) => pointInPolygon(p, h)));
  // Area of the footprint (convex) inside the convex canopy, by a clip written
  // here independently: Sutherland-Hodgman of the footprint against the box.
  const clipBox = (poly, x0, y0, x1, y1) => {
    let r = poly;
    for (const [inside, cut] of [
      [(p) => p.x >= x0, (a, b) => ({ x: x0, y: a.y + (b.y - a.y) * (x0 - a.x) / (b.x - a.x) })],
      [(p) => p.x <= x1, (a, b) => ({ x: x1, y: a.y + (b.y - a.y) * (x1 - a.x) / (b.x - a.x) })],
      [(p) => p.y >= y0, (a, b) => ({ x: a.x + (b.x - a.x) * (y0 - a.y) / (b.y - a.y), y: y0 })],
      [(p) => p.y <= y1, (a, b) => ({ x: a.x + (b.x - a.x) * (y1 - a.y) / (b.y - a.y), y: y1 })],
    ]) {
      const next = [];
      r.forEach((p, i) => { const q = r[(i + 1) % r.length]; if (inside(p)) next.push(p); if (inside(p) !== inside(q)) next.push(cut(p, q)); });
      r = next;
    }
    return r.length >= 3 ? Math.abs(polygonArea(r)) : 0;
  };
  const inBox = (s) => clipBox(stairOpeningPoints(s), -15, -15, 415, 315);

  // No stair, or one outside / only touching the edge: unchanged, the same points.
  for (const [label, stairs] of [['no stair', []], ['far stair', [stair(900, 900)]], ['stair touching the edge', [stair(415 + 45, 150, { depth: 200 })]]]) {
    const parts = canopyOutline(room, stairs);
    check(parts.length === 1 && parts[0].holes.length === 0 && JSON.stringify(parts[0].outer) === JSON.stringify(wide), `canopy ${label}: unchanged`);
  }
  // Hole: footprint 90 x 200 wholly inside.
  {
    const s = stair(200, 150, { depth: 200 });
    const parts = canopyOutline(room, [s]);
    check(parts.length === 1 && parts[0].holes.length === 1, 'canopy hole: one piece, one hole');
    check(near(area(parts), W - 90 * 200, 1e-6), `canopy hole: area = canopy - footprint (${area(parts)})`);
    check(near(Math.abs(polygonArea(parts[0].outer)), W, 1e-6), 'canopy hole: outer ring unchanged');
    check(!covers(parts, P(200, 150)) && covers(parts, P(100, 150)) && covers(parts, P(300, 150)), 'canopy hole: open at the stair, solid beside it');
    check(polygonArea(parts[0].outer) > 0 && polygonArea(parts[0].holes[0]) < 0, 'canopy hole: outer CCW, hole CW');
  }
  // Notch: footprint x 355..445 across the 415 edge.
  {
    const s = stair(400, 150, { depth: 200 });
    const parts = canopyOutline(room, [s]);
    check(parts.length === 1 && parts[0].holes.length === 0, 'canopy notch: one piece, no hole');
    check(near(area(parts), W - 60 * 200, 1e-6), `canopy notch: area = canopy - overlap (${area(parts)})`);
    check(!covers(parts, P(380, 150)) && covers(parts, P(405, 20)) && covers(parts, P(405, 280)) && covers(parts, P(300, 150)), 'canopy notch: open at the stair, solid round it');
  }
  // A stair right across: two pieces.
  {
    const parts = canopyOutline(room, [stair(200, 150, { depth: 400 })]);
    eq(parts.length, 2, 'canopy split: two pieces');
    check(near(area(parts), W - 90 * 330, 1e-6), `canopy split: area (${area(parts)})`);
  }
  // Full cover: nothing left.
  eq(canopyOutline(room, [stair(200, 150, { width: 600, depth: 500 })]).length, 0, 'canopy full cover: empty');
  // Rotated stairs: a hole and a notch, against the independent clip.
  {
    const sIn = stair(200, 150, { rotation: 37, width: 80, depth: 180 });
    const parts = canopyOutline(room, [sIn]);
    check(parts.length === 1 && parts[0].holes.length === 1, 'canopy rotated hole: one hole');
    check(near(area(parts), W - 80 * 180, 1e-4), `canopy rotated hole: area (${area(parts)})`);
    const fp = stairOpeningPoints(sIn);
    check(fp.every((p) => parts[0].holes[0].some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 1e-6)), 'canopy rotated hole: hole corners are the footprint corners');
    for (const rot of [30, 45, 120, 211]) {
      const s = stair(410, 300, { rotation: rot, width: 90, depth: 200 });
      const ps = canopyOutline(room, [s]);
      const cut = inBox(s);
      check(cut > 1 && ps.length >= 1 && ps.every((p) => p.holes.length === 0), `canopy rotated notch ${rot}: notched, no hole`);
      check(near(area(ps), W - cut, 1e-4), `canopy rotated notch ${rot}: area = canopy - overlap (${area(ps).toFixed(3)} vs ${(W - cut).toFixed(3)})`);
      check(!covers(ps, s.position), `canopy rotated notch ${rot}: open at the stair centre`);
    }
  }
  // Two stairs (a hole and a notch) and an L-shaped room.
  {
    const parts = canopyOutline(room, [stair(150, 150, { depth: 200 }), stair(400, 150, { depth: 200 })]);
    check(parts.length === 1 && parts[0].holes.length === 1 && near(area(parts), W - 90 * 200 - 60 * 200, 1e-6), 'canopy two stairs: hole + notch');
    const L = { points: [P(0, 0), P(600, 0), P(600, 300), P(300, 300), P(300, 600), P(0, 600)] };
    const wl = Math.abs(polygonArea(offsetPolygon(L.points, 15)));
    const pl = canopyOutline(L, [stair(150, 450, { depth: 200 })]);
    check(pl.length === 1 && pl[0].holes.length === 1 && near(area(pl), wl - 90 * 200, 1e-6), 'canopy L room: hole');
  }
  // Random stairs: never throws, area never grows, never below canopy - footprint.
  {
    let seed = 11;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    let n = 0;
    for (let i = 0; i < 400; i++) {
      const s = stair(rnd() * 600 - 100, rnd() * 500 - 100, { rotation: rnd() * 360, width: 40 + rnd() * 200, depth: 40 + rnd() * 300 });
      const a = area(canopyOutline(room, [s]));
      const cut = inBox(s);
      assert.ok(Math.abs(a - (W - cut)) < 1e-3 * W, `random canopy ${i}: area ${a} vs ${W - cut}`);
      n++;
    }
    checks++;
    check(n === 400, 'random canopy cuts match the independent clip');
  }
  // Fast: 2000 cut outlines well under a second.
  {
    const t0 = performance.now();
    for (let i = 0; i < 2000; i++) canopyOutline(room, [stair(400, 150 + (i % 50), { rotation: i % 90, depth: 200 })]);
    const ms = performance.now() - t0;
    check(ms < 1000, `canopy: 2000 cuts in ${ms.toFixed(0)} ms`);
  }
}

console.log(`stair-cut: ${checks} checks passed`);
rmSync(dir, { recursive: true, force: true });
