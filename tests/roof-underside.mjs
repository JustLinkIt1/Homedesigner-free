// The roof's lower face must not hang below the ceiling inside a room
// (lib/roofUnderside.ts).  node tests/roof-underside.mjs
import { build } from 'esbuild';
import { removeAtExit } from './temp-dir.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = mkdtempSync(join(tmpdir(), 'hdroofunder-'));
removeAtExit(dir);
let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : ` -- ${detail}`}`);
  if (!ok) failures++;
};
try {
  const outfile = join(dir, 'm.mjs');
  await build({ stdin: { contents: "export * from './src/lib/roofUnderside.ts'; export * from './src/lib/roofGeometry.ts'; export * as THREE from 'three';", resolveDir: resolve('.') }, bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent' });
  const { cutOverRooms, roomsUnderRoof, buildStoreyRoof, THREE } = await import(pathToFileURL(outfile).href);
  const P = (x, y) => ({ x, y });
  const c = [P(0, 0), P(800, 0), P(800, 600), P(0, 600)];
  const walls = c.map((p, i) => ({ id: `w${i}`, start: p, end: c[(i + 1) % 4], thickness: 20, height: 270, color: '#fff' }));
  const rooms = [{ id: 'r', name: 'r', points: c, floorMaterial: 'oak', color: '#eee' }];
  const roofBase = { pitch: 30, overhang: 60, thickness: 18, covering: 'tile', coveringScaleCm: 100, color: '#844' };
  const under = (geo, x, z) => {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    m.updateMatrixWorld();
    return new THREE.Raycaster(new THREE.Vector3(x, 1, z), new THREE.Vector3(0, 1, 0)).intersectObject(m).map((h) => h.point.y)[0];
  };
  for (const type of ['hip', 'gable', 'flat', 'shed']) {
    const built = buildStoreyRoof(walls, { ...roofBase, type }, 2.7)?.built;
    const trim = built.parts ? built.parts.trim : built.geometry;
    const out = cutOverRooms(trim, rooms);
    const y = under(out, 4.03, 3.07);
    check(`${type}: nothing hangs under the ceiling in the room`, y === undefined || y >= 2.7, `${y}`);
    check(`${type}: the eaves keep their underside`, under(out, 4.03, 6.35) !== undefined);
  }
  // A lounge built 80 cm taller than the bedroom beside it.
  const box = (x0, x1, height, id) => [P(x0, 0), P(x1, 0), P(x1, 600), P(x0, 600)].map((p, i, q) => ({ id: `${id}${i}`, start: p, end: q[(i + 1) % 4], thickness: 20, height, color: '#fff' }));
  const tall = { id: 'tall', name: 'tall', points: [P(0, 0), P(400, 0), P(400, 600), P(0, 600)], floorMaterial: 'oak', color: '#eee' };
  const low = { ...tall, id: 'low', points: [P(420, 0), P(900, 0), P(900, 600), P(420, 600)] };
  const kept = roomsUnderRoof([tall, low, { ...low, id: 'deck', outdoor: true }], [...box(0, 400, 350, 'a'), ...box(420, 900, 270, 'b')], 270).map((r) => r.id).join();
  check('a room taller than the roof keeps the underside as its lid', kept === 'low', kept);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 2, 0, 8, 2, 0, 0, 2, 6], 3));
  check('no rooms: the very same geometry', cutOverRooms(geo, []) === geo);
  const wallFace = new THREE.BufferGeometry();
  wallFace.setAttribute('position', new THREE.Float32BufferAttribute([1, 2, 1, 5, 2, 1, 1, 3, 1], 3));
  check('an upright fascia is left alone', cutOverRooms(wallFace, rooms) === wallFace);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
if (failures) { console.error(`${failures} failed`); process.exit(1); }
