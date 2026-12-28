// "Show the floor below" (1.22.59), logic half: which walls are under the
// active floor, and that new walls snap onto them a notch below the active
// floor's own geometry. Pure modules, bundled with esbuild and run in Node.
//
//   node tests/floor-underlay.mjs
import { build } from 'esbuild';
import { removeAtExit } from './temp-dir.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = mkdtempSync(join(tmpdir(), 'hdunderlay-'));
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

const wall = (id, x1, y1, x2, y2) => ({ id, start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 20, height: 270 });
const geom = (walls) => ({ walls, rooms: [], furniture: [], openings: [], background: null });

try {
  const { floorBelowWalls, floorBelowId, NO_UNDERLAY } = await bundle('src/lib/floorUnderlay.ts', 'floorUnderlay.mjs');
  const { buildSnapElements, nearestSnap, UNDERLAY_PRIORITY_DROP } = await bundle('src/lib/snapping.ts', 'snapping.mjs');

  // --- floorBelowWalls -----------------------------------------------------
  // Unordered elevations: attic(560) listed first, ground(0) last.
  const floors = [
    { id: 'attic', name: 'Attic', elevation: 560 },
    { id: 'first', name: 'First', elevation: 280 },
    { id: 'ground', name: 'Ground', elevation: 0 },
  ];
  const gWalls = [wall('g1', 0, 0, 400, 0), wall('g2', 400, 0, 400, 300)];
  const fWalls = [wall('f1', 0, 0, 300, 0)];
  const aWalls = [wall('a1', 0, 0, 100, 0)];
  const floorGeom = { ground: geom(gWalls), first: geom(fWalls), attic: geom(aWalls) };
  const before = JSON.stringify({ floors, floorGeom });

  check('first floor -> ground walls', floorBelowWalls(floors, floorGeom, 'first') === gWalls);
  check('attic -> first-floor walls (not ground)', floorBelowWalls(floors, floorGeom, 'attic') === fWalls);
  check('lowest floor -> []', floorBelowWalls(floors, floorGeom, 'ground').length === 0);
  check('single floor -> []', floorBelowWalls([floors[2]], { ground: geom(gWalls) }, 'ground').length === 0);
  check('missing geom for floor below -> []', floorBelowWalls(floors, { attic: geom(aWalls), ground: geom(gWalls) }, 'attic').length === 0);
  check('unknown active floor -> []', floorBelowWalls(floors, floorGeom, 'nope').length === 0);
  check('null inputs -> []', floorBelowWalls(null, null, null).length === 0);
  check('empty result is one shared reference', floorBelowWalls(floors, floorGeom, 'ground') === NO_UNDERLAY
    && floorBelowWalls([], {}, 'x') === NO_UNDERLAY);
  check('stable reference on repeat call', floorBelowWalls(floors, floorGeom, 'attic') === floorBelowWalls(floors, floorGeom, 'attic'));
  check('inputs not mutated', JSON.stringify({ floors, floorGeom }) === before);

  // Elevation tie below the active floor: the one earlier in `floors` wins.
  const tie = [
    { id: 'top', name: 'Top', elevation: 300 },
    { id: 'mezzA', name: 'A', elevation: 150 },
    { id: 'mezzB', name: 'B', elevation: 150 },
    { id: 'base', name: 'Base', elevation: 0 },
  ];
  check('tie -> earlier floor in list', floorBelowId(tie, 'top') === 'mezzA');
  check('equal elevation is not "below"', floorBelowId(tie, 'mezzA') === 'base');

  // --- snapping with an underlay -------------------------------------------
  // Underlay: one wall (0,0)-(400,0). Active floor: empty unless stated.
  const under = [wall('u1', 0, 0, 400, 0)];
  const R = 14;
  const snapAt = (p, walls = [], underlay = under, guides = true) =>
    nearestSnap(buildSnapElements({ walls, draft: [], prev: null, radius: R, guides, underlay }), p);

  let s = snapAt({ x: 405, y: 6 });
  check('snaps to underlay corner', s && s.kind === 'point' && s.point.x === 400 && s.point.y === 0, JSON.stringify(s));
  s = snapAt({ x: 203, y: 5 });
  check('snaps to underlay midpoint', s && s.kind === 'midpoint' && s.point.x === 200 && s.point.y === 0, JSON.stringify(s));
  s = snapAt({ x: 100, y: 6 }, [], under, false);
  check('snaps onto underlay wall line (segment)', s && s.kind === 'segment' && s.point.x === 100 && s.point.y === 0, JSON.stringify(s));
  s = snapAt({ x: 100, y: 6 });
  check('with guides: lands on the underlay wall line', s && Math.abs(s.point.y) < 1e-9 && s.point.x === 100, JSON.stringify(s));
  s = snapAt({ x: 600, y: 5 });
  check('underlay extension guide', s && s.kind === 'guide' && Math.abs(s.point.y) < 1e-9, JSON.stringify(s));
  s = snapAt({ x: 405, y: 200 });
  check('underlay vertical axis guide through its corner', s && s.kind === 'guide' && Math.abs(s.point.x - 400) < 1e-9, JSON.stringify(s));
  check('no underlay -> nothing to snap to', snapAt({ x: 405, y: 6 }, [], []) === null);
  check('existing callers (no underlay field) unchanged',
    nearestSnap(buildSnapElements({ walls: under, draft: [], prev: null, radius: R, guides: true }), { x: 405, y: 6 })?.point.x === 400);

  // Active floor beats the underlay: equally near points, active one wins.
  const active = [wall('a', 410, 0, 410, 300)]; // its start (410,0) is 5 from p, as is underlay (400,0)
  s = snapAt({ x: 405, y: 0 }, active);
  check('active-floor corner beats equally near underlay corner', s && s.kind === 'point' && s.point.x === 410, JSON.stringify(s));
  // ...even when the underlay one is a little nearer (priority, not distance).
  s = snapAt({ x: 404, y: 0 }, active);
  check('active corner wins even when underlay corner is nearer', s && s.point.x === 410, JSON.stringify(s));
  // But an underlay corner still beats an active-floor midpoint.
  const activeMid = [wall('m', 390, -100, 390, 100)]; // midpoint (390,0)
  s = snapAt({ x: 396, y: 0 }, activeMid, under, false);
  check('underlay corner beats active midpoint', s && s.kind === 'point' && s.point.x === 400, JSON.stringify(s));
  check('priority drop is "slight" (below one kind step)', UNDERLAY_PRIORITY_DROP > 0 && UNDERLAY_PRIORITY_DROP < 1);
  check('underlay walls not mutated by snapping', JSON.stringify(under) === JSON.stringify([wall('u1', 0, 0, 400, 0)]));
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(failures ? `\nFLOOR UNDERLAY: ${failures} failure(s)` : '\nFLOOR UNDERLAY: all green');
process.exit(failures ? 1 : 0);
