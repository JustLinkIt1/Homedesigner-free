// The floor under a doorway (lib/openingFloors.ts). A room traced along the
// inside faces of its walls stops short of the opening, and the lawn showed
// through the house there. Pure module, bundled with esbuild and run in Node.
//
//   node tests/opening-floors.mjs
import { build } from 'esbuild';
import { removeAtExit } from './temp-dir.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = mkdtempSync(join(tmpdir(), 'hdopeningfloors-'));
removeAtExit(dir);
const bundle = async (src, name) => {
  const outfile = join(dir, name);
  await build({ entryPoints: [src], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent' });
  return import(pathToFileURL(outfile).href);
};

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : ` -- ${detail}`}`);
  if (!ok) failures++;
};

const P = (x, y) => ({ x, y });
const wall = (id, a, b, extra = {}) => ({ id, start: a, end: b, thickness: 30, height: 270, color: '#fff', ...extra });
const room = (id, pts, floorMaterial, extra = {}) => ({ id, name: id, points: pts, floorMaterial, color: '#eee', ...extra });
const opening = (id, wallId, offset, extra = {}) => ({ id, wallId, type: 'door', style: 'passage', offset, width: 100, height: 210, sill: 0, ...extra });
const box = (pts) => ({
  x0: Math.min(...pts.map((p) => p.x)), x1: Math.max(...pts.map((p) => p.x)),
  y0: Math.min(...pts.map((p) => p.y)), y1: Math.max(...pts.map((p) => p.y)),
});
const near = (a, b) => Math.abs(a - b) < 1e-6;

try {
  const { openingFloors } = await bundle('src/lib/openingFloors.ts', 'openingFloors.mjs');

  // Two rooms either side of a 30 cm wall at x = 400, both traced along the
  // inside faces of the walls (so neither reaches under the wall).
  const walls = [
    wall('top', P(0, 0), P(800, 0)),
    wall('right', P(800, 0), P(800, 400)),
    wall('bottom', P(800, 400), P(0, 400)),
    wall('left', P(0, 400), P(0, 0)),
    wall('mid', P(400, 0), P(400, 400)),
  ];
  const a = room('a', [P(15, 15), P(385, 15), P(385, 385), P(15, 385)], 'oak');
  const b = room('b', [P(415, 15), P(785, 15), P(785, 385), P(415, 385)], 'tile_grey');

  {
    const floors = openingFloors(walls, [opening('o1', 'mid', 0.5)], [a, b]);
    check('between two rooms: one patch per side', floors.length === 2, `got ${floors.length}`);
    const onA = floors.find((f) => f.room.id === 'a');
    const onB = floors.find((f) => f.room.id === 'b');
    check('each patch carries the floor of the room on its side', !!onA && !!onB);
    const ba = box(onA?.points ?? []), bb = box(onB?.points ?? []);
    check('the two meet on the wall centre line', near(ba.x1, 400) && near(bb.x0, 400), `${ba.x1} / ${bb.x0}`);
    check('each runs past the wall face into its room', ba.x0 < 385 && bb.x1 > 415, `${ba.x0} / ${bb.x1}`);
    check('as wide as the opening', near(ba.y0, 150) && near(ba.y1, 250), `${ba.y0}..${ba.y1}`);
    check('ids are derived from the opening', floors.every((f) => f.id.startsWith('o1:floor')));
  }

  {
    // An outside wall: the room's floor runs out to the outer face and stops.
    const floors = openingFloors(walls, [opening('o2', 'bottom', 0.25)], [a, b]);
    check('outside wall: one patch', floors.length === 1, `got ${floors.length}`);
    const bx = box(floors[0]?.points ?? []);
    check('outside wall: finished like the room inside', floors[0]?.room.id === 'b');
    check('outside wall: stops flush with the outer face', near(bx.y1, 415), `${bx.y1}`);
    check('outside wall: reaches into the room', bx.y0 < 385, `${bx.y0}`);
  }

  {
    // One room on both sides (a wall standing inside a single room).
    const big = room('big', [P(15, 15), P(785, 15), P(785, 385), P(15, 385)], 'walnut');
    const floors = openingFloors(walls, [opening('o3', 'mid', 0.5)], [big]);
    check('same room both sides: a single patch across the wall', floors.length === 1 && floors[0].room.id === 'big');
    const bx = box(floors[0]?.points ?? []);
    check('same room both sides: covers the whole wall thickness', bx.x0 < 385 && bx.x1 > 415, `${bx.x0}..${bx.x1}`);
  }

  check('a window with a sill gets no floor',
    openingFloors(walls, [opening('w', 'top', 0.5, { type: 'window', style: 'standard', sill: 90 })], [a, b]).length === 0);
  check('a french window (sill 0) does',
    openingFloors(walls, [opening('fw', 'top', 0.25, { type: 'window', style: 'french', sill: 0 })], [a, b]).length === 1);
  check('a bay window brings its own floor',
    openingFloors(walls, [opening('bay', 'top', 0.25, { type: 'window', style: 'bay', sill: 0 })], [a, b]).length === 0);
  check('a gate in a fence gets no floor',
    openingFloors([wall('f', P(400, 0), P(400, 400), { kind: 'fence' })], [opening('g', 'f', 0.5)], [a, b]).length === 0);
  check('no indoor room next to the opening: nothing',
    openingFloors(walls, [opening('o4', 'mid', 0.5)], [room('patio', a.points, 'paving', { outdoor: true })]).length === 0);
  check('an opening on a wall that is gone: nothing',
    openingFloors(walls, [opening('o5', 'missing', 0.5)], [a, b]).length === 0);

  {
    // An opening that overhangs the end of its wall is cut off at the wall end.
    const floors = openingFloors(walls, [opening('o6', 'mid', 0.05)], [a, b]);
    const ys = floors.flatMap((f) => f.points.map((p) => p.y));
    check('clipped to the wall it is in', Math.min(...ys) >= -1e-6, `${Math.min(...ys)}`);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log(failures ? `\n${failures} check(s) failed` : '\nopening floors: all checks passed');
process.exit(failures ? 1 : 0);
