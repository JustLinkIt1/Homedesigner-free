// The roof panel's per-wall parapet switch (customer C): which walls get a chip,
// what side they are called, and that a chip always matches a drawn stretch of parapet.
//   node tests/parapet-walls.mjs
import { build } from 'esbuild';
import { removeAtExit } from './temp-dir.mjs';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = mkdtempSync(join(tmpdir(), 'hdparapetwalls-'));
removeAtExit(dir);
let mod;
try {
  const entry = join(dir, 'entry.ts');
  writeFileSync(entry, `export * from ${JSON.stringify(join(process.cwd(), 'src/lib/parapetWalls.ts'))};
export { buildStoreyRoof, parapetEdgeWalls, parapetSegments, roofOutlines, roofParapetContext } from ${JSON.stringify(join(process.cwd(), 'src/lib/roofGeometry.ts'))};
export { formatLength } from ${JSON.stringify(join(process.cwd(), 'src/lib/units.ts'))};
export { roofEaveHeight } from ${JSON.stringify(join(process.cwd(), 'src/lib/ceilings.ts'))};`);
  const outfile = join(dir, 'pw.mjs');
  await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent' });
  mod = await import(pathToFileURL(outfile).href);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
const { parapetWalls, toggleParapetWall, buildStoreyRoof, parapetEdgeWalls, parapetSegments, roofOutlines, roofParapetContext, formatLength, roofEaveHeight } = mod;

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : ` -- ${detail}`}`);
  if (!ok) failures++;
};
const P = (x, y) => ({ x, y });
const wall = (id, ax, ay, bx, by, extra = {}) => ({ id, start: P(ax, ay), end: P(bx, by), thickness: 20, height: 270, color: '#fff', ...extra });
const ring = (tag, pts, extra = {}) => pts.map((p, i) => { const q = pts[(i + 1) % pts.length]; return wall(`${tag}${i}`, p.x, p.y, q.x, q.y, extra); });
const ROOF = { type: 'flat', pitch: 0, overhang: 15, thickness: 18, covering: 'tile', coveringScaleCm: 100, color: '#888', parapet: 94 };
const summary = (list) => list.map((w) => `${w.side}:${w.id}:${Math.round(w.length)}`).join(' ');

// Every chip is a wall with a drawn stretch of parapet, and every drawn stretch has its chip.
const agrees = (walls, roof) => {
  const o = roofOutlines(walls, roof.overhang, false);
  const ctx = roofParapetContext(walls);
  const owners = parapetEdgeWalls(o.wall, ctx);
  const drawn = new Set(parapetSegments(o.wall, roofEaveHeight(walls) * 0.01, ctx).map((s) => owners[s.edge]).filter(Boolean));
  const chips = new Set(parapetWalls(walls, roof).map((w) => w.id));
  return drawn.size === chips.size && [...drawn].every((id) => chips.has(id));
};

// ---- box: four chips, clockwise from north, wall lengths
const box = ring('b', [P(0, 0), P(800, 0), P(800, 600), P(0, 600)]);
check('box: N, E, S, W with their wall lengths', summary(parapetWalls(box, ROOF)) === 'North:b0:800 East:b1:600 South:b2:800 West:b3:600', summary(parapetWalls(box, ROOF)));
check('box: chips match the drawn parapet', agrees(box, ROOF));
const rev = ring('r', [P(0, 0), P(0, 600), P(800, 600), P(800, 0)]);
check('box drawn the other way round: same sides', parapetWalls(rev, ROOF).map((w) => w.side).join() === 'North,East,South,West', summary(parapetWalls(rev, ROOF)));

// ---- no chips where there is no parapet to switch
check('no roof: no chips', parapetWalls(box, null).length === 0);
check('flat roof without parapet: no chips', parapetWalls(box, { ...ROOF, parapet: 0 }).length === 0 && parapetWalls(box, { ...ROOF, parapet: undefined }).length === 0);
check('gable roof: no chips', parapetWalls(box, { ...ROOF, type: 'gable', pitch: 30 }).length === 0);
check('no walls: no chips', parapetWalls([], ROOF).length === 0);

// ---- L-shaped plan: two walls on the same side get one chip each, ordered along the side
const L = ring('l', [P(0, 0), P(800, 0), P(800, 300), P(400, 300), P(400, 600), P(0, 600)]);
const lw = parapetWalls(L, ROOF);
check('L: six chips, two East and two South', lw.length === 6 && lw.filter((w) => w.side === 'East').length === 2 && lw.filter((w) => w.side === 'South').length === 2, summary(lw));
check('L: same-side chips ordered top to bottom / left to right', summary(lw) === 'North:l0:800 East:l1:300 East:l3:300 South:l4:400 South:l2:400 West:l5:600', summary(lw));
check('L: chips match the drawn parapet', agrees(L, ROOF));

// ---- a taller wall on the roof storey covers an edge: no parapet there, so no chip
const tall = box.map((w) => (w.id === 'b1' ? { ...w, height: 400 } : w));
const tw = parapetWalls(tall, ROOF);
check('taller wall: its edge has no chip, the rest keep theirs', !tw.some((w) => w.id === 'b1') && tw.length === 3, summary(tw));
check('taller wall: chips match the drawn parapet', agrees(tall, ROOF));

// ---- two storeys: the roof storey is the upper one; its walls (smaller, set in) give the chips
const upper = ring('u', [P(100, 100), P(700, 100), P(700, 500), P(100, 500)]);
check('upper storey: four chips from the upper walls only', summary(parapetWalls(upper, ROOF)) === 'North:u0:600 East:u1:400 South:u2:600 West:u3:400', summary(parapetWalls(upper, ROOF)));
const built = buildStoreyRoof(upper, { ...ROOF, parapetOff: ['u1'] }, 2.7);
check('upper storey: switching a chip off removes that wall from the built parapet', built && built.built.infill && built.built.infill.getAttribute('position').count / 6 === 11);

// ---- the switch itself
check('toggle: off then on again leaves no field', toggleParapetWall(toggleParapetWall(undefined, 'b1', box), 'b1', box) === undefined);
check('toggle: adds an id', JSON.stringify(toggleParapetWall(undefined, 'b1', box)) === '["b1"]');
check('toggle: drops ids of walls no longer on the storey', JSON.stringify(toggleParapetWall(['gone', 'b2'], 'b1', box)) === '["b2","b1"]');

// ---- imperial: the chip length reads in feet and inches
check('imperial: an 8 m wall reads in feet/inches', /'/.test(formatLength(800, 'imperial')) && !/m$/.test(formatLength(800, 'imperial')), formatLength(800, 'imperial'));

if (failures) {
  console.error(`\n${failures} parapet-walls check(s) failed`);
  process.exit(1);
}
console.log('\nall parapet-walls checks passed');
