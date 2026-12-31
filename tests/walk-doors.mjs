// Doors on a walk: how each one stands at first, what is solid, which one is in
// reach, and that the front door models come apart into a frame and a leaf.
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { removeAtExit } from './temp-dir.mjs';

const dir = mkdtempSync(join(tmpdir(), 'hd-doors-'));
removeAtExit(dir);
const outfile = join(dir, 'doors.mjs');
await build({
  stdin: { contents: `export * from './src/lib/walkDoors'; export { buildWalkWallSegments } from './src/lib/walkNavigation';
    export { splitGeometry } from './src/components/Viewer3D/DoorMotion'; export * as THREE from 'three';`, resolveDir: process.cwd() },
  define: { 'import.meta.env': '{"BASE_URL":"/"}' }, bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'error',
  loader: { '.png': 'dataurl', '.webp': 'dataurl', '.svg': 'dataurl' },
});
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { walkDoors, doorInReach, hasLeaf, drawnOpen, useWalkDoors, buildWalkWallSegments, splitGeometry, THREE } = await import(pathToFileURL(outfile).href);

const wall = (id, x1, y1, x2, y2) => ({ id, start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 12, height: 270, color: '#fff' });
const walls = [wall('n', 0, 0, 800, 0), wall('m', 0, 400, 800, 400), wall('s', 0, 800, 800, 800), wall('w', 0, 0, 0, 800), wall('e', 800, 0, 800, 800)];
const room = (id, y1, y2) => ({ id, name: id, points: [{ x: 0, y: y1 }, { x: 800, y: y1 }, { x: 800, y: y2 }, { x: 0, y: y2 }] });
const rooms = [room('a', 0, 400), room('b', 400, 800)];
const door = (id, wallId, x, style, more) => ({ id, wallId, type: 'door', style, offset: x / 800, width: 90, height: 210, sill: 0, ...more });
const openings = [door('in', 'm', 200), door('arch', 'm', 500, 'arch'), door('front', 'n', 200, 'front'), door('back', 'n', 600), { ...door('win', 's', 400), type: 'window', sill: 90 }];

const doors = walkDoors(walls, openings, rooms);
assert.deepEqual(doors.map((d) => [d.id, d.open]), [['in', true], ['front', false], ['back', false]], 'arches and windows have no leaf; outside doors start shut');
assert.ok(!hasLeaf(openings[1]) && !hasLeaf(openings[4]));
assert.ok(drawnOpen({ style: 'sliding' }, true) && !drawnOpen({ style: 'garage' }, true) && !drawnOpen({ style: 'double' }, true) && drawnOpen({ style: 'double' }, false));
assert.deepEqual([doors[0].ax, doors[0].bx, doors[0].az].map((v) => +v.toFixed(3)), [1.55, 2.45, 4]);

const solids = buildWalkWallSegments(walls, openings);
const isOpen = (d) => useWalkDoors.getState().moved[d.id] ?? d.open;
const reach = (x, z, fx, fz) => doorInReach(x, z, fx, fz, doors, solids, isOpen, 0.26)?.id ?? null;
assert.equal(reach(2, 5.5, 0, -1), 'in', 'in front of it');
assert.equal(reach(2, 5.5, 0, 1), null, 'not behind your back');
assert.equal(reach(2, 6.5, 0, -1), null, 'not from across the room');
assert.equal(reach(2, 4.1, 0, -1), null, 'not while standing in the doorway');
assert.equal(reach(5, 1.2, -1, -0.4), null, 'not from far along the wall');
assert.equal(reach(6.2, 1.5, 0, -1), 'back');
const closeBy = [...doors, { id: 'next', ax: 1.6, bx: 2.4, az: 3.2, bz: 3.2, pad: 0.04, open: true }];
assert.equal(doorInReach(5, 4.6, 0, -1, closeBy.map((d) => ({ ...d, ax: d.ax + 1.2, bx: d.bx + 1.2 })).slice(3), solids, isOpen, 0.26), null, 'not through a wall');

const store = useWalkDoors.getState();
store.toggle();
assert.deepEqual(useWalkDoors.getState().moved, {}, 'nothing in reach, nothing moves');
useWalkDoors.setState({ near: { id: 'in', open: true } });
store.toggle();
assert.deepEqual([useWalkDoors.getState().moved.in, useWalkDoors.getState().near.open], [false, false]);
store.toggle();
assert.equal(useWalkDoors.getState().moved.in, true);
store.reset();
assert.deepEqual(useWalkDoors.getState().moved, {}, 'the end of the walk puts every door back');

// The models: the frame stays, a whole leaf swings, and no triangle is lost.
for (const file of ['front_panel', 'front_glazed', 'front_modern', 'front_spanish']) {
  const b = readFileSync(`public/models/doors/${file}.glb`);
  const n = b.readUInt32LE(12), json = JSON.parse(b.subarray(20, 20 + n)), bin = b.subarray(28 + n);
  const read = (i) => {
    const a = json.accessors[i], v = json.bufferViews[a.bufferView], size = { SCALAR: 1, VEC3: 3 }[a.type];
    const T = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array }[a.componentType];
    assert.ok(T && (!v.byteStride || v.byteStride === size * T.BYTES_PER_ELEMENT), `${file}: plain buffers`);
    const at = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    return { array: new T(b.buffer.slice(bin.byteOffset + at, bin.byteOffset + at + a.count * size * T.BYTES_PER_ELEMENT)), size };
  };
  const still = new THREE.Box3(), swings = new THREE.Box3();
  for (const prim of json.meshes[0].primitives) {
    const g = new THREE.BufferGeometry(), p = read(prim.attributes.POSITION), i = read(prim.indices);
    g.setAttribute('position', new THREE.BufferAttribute(p.array, 3));
    g.setIndex(new THREE.BufferAttribute(i.array, 1));
    const parts = splitGeometry(g, new THREE.Matrix4());
    assert.equal(parts.reduce((sum, q) => sum + (q?.index.count ?? 0), 0), i.array.length, `${file}: every triangle is in one of the two`);
    parts.forEach((q, k) => {
      if (!q) return;
      const used = new THREE.Vector3(), at = q.getAttribute('position');
      for (const j of q.index.array) (k ? swings : still).expandByPoint(used.fromBufferAttribute(at, j));
    });
  }
  const leaf = swings.getSize(new THREE.Vector3());
  assert.ok(leaf.x > 0.7 && leaf.x < 0.82 && leaf.y > 1.9 && leaf.y < 2.05, `${file}: a whole leaf swings (${leaf.x.toFixed(2)} x ${leaf.y.toFixed(2)})`);
  assert.ok(still.min.x < -0.44 && still.max.x > 0.44 && still.max.y > 2.09, `${file}: the frame stays`);
}
console.log('Doors on a walk passed');
