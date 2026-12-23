// Doors and windows on a photographed, hand-drawn plan: a window between two
// jambs, a door with its swing, a pair of doors under a lintel that is drawn
// in, a garage door in line with a thin partition, and a door standing open in
// line with a wall that stops before it.
//
// Before 23 Dec 2026 such a plan came in with every wall closed. Runs in Node,
// no browser: node tests/photo-openings.mjs
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { sheet } from './photo-sheet.mjs';

const { outputFiles } = await build({
  stdin: {
    contents: `export { traceWallsAuto } from './src/lib/wallTrace.ts';
               export { segmentsToPlan } from './src/lib/wallBuilder.ts';`,
    resolveDir: process.cwd(),
  },
  bundle: true, write: false, format: 'esm', platform: 'node',
});
const TR = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));

const { pen, turn, photograph } = sheet(1500, 1900, 0.03);
const HEAVY = 5;
const LIGHT = 2;

/** Both faces of a wall, from corner to corner of its centreline, broken at
 *  `gaps` with a jamb on either side. */
function wall(x1, y1, x2, y2, gaps = [], t = 24) {
  const l = Math.hypot(x2 - x1, y2 - y1);
  const ux = (x2 - x1) / l;
  const uy = (y2 - y1) / l;
  const at = (s, o) => [x1 + ux * s - uy * o, y1 + uy * s + ux * o];
  let from = -t / 2;
  for (const [a, b] of [...gaps, [l + t / 2, null]]) {
    for (const o of [-t / 2, t / 2]) pen(...at(from, o), ...at(a, o), HEAVY);
    if (b === null) break;
    for (const s of [a, b]) pen(...at(s, -t / 2), ...at(s, t / 2), HEAVY);
    from = b;
  }
}
/** A leaf standing open at right angles, and the quarter circle it sweeps. */
function door(hx, hy, [lx, ly], [cx, cy], r) {
  pen(hx, hy, hx + lx * r, hy + ly * r, HEAVY - 1);
  for (let a = 0; a < 90; a += 3) {
    const p = (d) => {
      const c = Math.cos((d * Math.PI) / 180);
      const s = Math.sin((d * Math.PI) / 180);
      return [hx + r * (lx * c + cx * s), hy + r * (ly * c + cy * s)];
    };
    pen(...p(a), ...p(a + 3), LIGHT);
  }
}

// The house: a window in the top wall, the front door in the left one.
wall(250, 350, 1100, 350, [[150, 310]]);
for (const y of [338, 350, 362]) pen(400, y, 560, y, LIGHT);
wall(250, 350, 250, 1500, [[250, 345]]);
door(262, 600, [1, 0], [0, 1], 95);
wall(1100, 350, 1100, 1000);
wall(800, 1000, 1100, 1000);
// A pair of doors in the wall across it, the lintel drawn over them in pale pen.
wall(250, 1000, 800, 1000, [[250, 410]]);
for (const y of [988, 1012]) pen(500, y, 660, y, LIGHT);
door(500, 988, [0, -1], [1, 0], 80);
door(660, 988, [0, -1], [-1, 0], 80);
// The garage: its door is two fine lines from pier to corner, in line with a
// thin partition of the house above.
pen(797, 760, 797, 1000, HEAVY);
pen(803, 760, 803, 1000, HEAVY);
pen(803, 760, 1090, 760, HEAVY);
for (const x of [797, 803]) pen(x, 1040, x, 1460, HEAVY - 1);
for (const [y, h] of [[1000, 40], [1460, 40]]) for (const x of [788, 812]) pen(x, y, x, y + h, HEAVY);
for (const y of [1040, 1460]) pen(788, y, 812, y, HEAVY);
// Its back door stands open in line with a partition that turns off before it.
wall(250, 1500, 800, 1500, [[160, 250]]);
door(500, 1488, [0, -1], [-1, 0], 90);
pen(500, 1012, 500, 1340, HEAVY);
pen(500, 1340, 560, 1340, HEAVY);
pen(560, 1340, 560, 1488, HEAVY);
// Two dimension chains.
for (const y of [200, 245]) pen(250, y, 1100, y, LIGHT);
for (const x of [250, 400, 560, 1100]) pen(x, 185, x, 260, LIGHT);

const segs = TR.traceWallsAuto(photograph(), { minLength: 50 });
const seen = segs.flatMap((s) => (s.openings ?? []).map((o) => {
  const at = (t) => [s.x1 + (s.x2 - s.x1) * t, s.y1 + (s.y2 - s.y1) * t];
  const ends = [at(o.from), at(o.to)];
  // Which way the leaf opens, back in the sheet's own directions.
  const l = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
  const n = [(-(s.y2 - s.y1) / l) * (o.side ?? 0), ((s.x2 - s.x1) / l) * (o.side ?? 0)];
  return { ...o, ends, opens: n.map((v) => Math.round(v) + 0), hingeAt: o.hinge === 'to' ? ends[1] : ends[0] };
}));
const near = (p, q, tol) => Math.hypot(p[0] - q[0], p[1] - q[1]) <= tol;
/** The opening drawn from a to b, whichever way round it was found. */
function opening(name, a, b, tol = 14) {
  const [p, q] = [turn(...a), turn(...b)];
  const hit = seen.find((o) => (near(o.ends[0], p, tol) && near(o.ends[1], q, tol)) || (near(o.ends[0], q, tol) && near(o.ends[1], p, tol)));
  assert.ok(hit, `${name} is found where it is drawn; found: ${JSON.stringify(seen.map((o) => [o.kind, o.leaf, ...o.ends.flat().map(Math.round)]))}`);
  return hit;
}

assert.equal(opening('the window', [400, 350], [560, 350]).kind, 'window');

const front = opening('the front door', [250, 600], [250, 695]);
assert.equal(front.kind, 'door');
assert.equal(front.leaf, 'single');
assert.deepEqual(front.opens, [1, 0], 'it opens into the house');
assert.ok(near(front.hingeAt, turn(250, 600), 14), 'and hangs on the side it is drawn on');

const pair = opening('the pair of doors', [500, 1000], [660, 1000]);
assert.equal(pair.leaf, 'double', 'two leaves that meet are one door');
assert.deepEqual(pair.opens, [0, -1]);

const garage = opening('the garage door', [800, 1040], [800, 1460], 30);
assert.equal(garage.leaf, 'wide', 'fine lines from pier to corner are a garage door, not glass');

const back = opening('the back door', [410, 1500], [500, 1500]);
assert.deepEqual(back.opens, [0, -1]);
const wallAt = (x, y) => {
  const [px, py] = turn(x, y);
  return segs.some((s) => {
    const l = Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
    const t = ((px - s.x1) * (s.x2 - s.x1) + (py - s.y1) * (s.y2 - s.y1)) / l;
    const off = Math.abs((px - s.x1) * (s.y2 - s.y1) - (py - s.y1) * (s.x2 - s.x1)) / l;
    return t > 0 && t < l && off < 10;
  });
};
assert.ok(wallAt(500, 1200), 'the partition is a wall');
assert.ok(!wallAt(500, 1440), 'the door standing open in line with it is not');
assert.ok(wallAt(530, 1340) && wallAt(560, 1420), 'and the short piece round the corner is');
assert.equal(seen.length, 5, `nothing else is an opening: ${JSON.stringify(seen.map((o) => [o.kind, o.leaf, ...o.ends.flat().map(Math.round)]))}`);

// In the plan each comes out as something the app can draw.
const plan = TR.segmentsToPlan(segs, 1, { x: 0, y: 0 }, { height: 270, thickness: 10 });
const styles = plan.openings.map((o) => (o.type === 'window' ? 'window' : o.style ?? 'single')).sort();
assert.deepEqual(styles, ['double', 'garage', 'single', 'single', 'window']);
console.log(`doors and windows of an outlined plan: ${styles.join(', ')}; ${segs.length} walls`);
console.log('photo-openings: PASS');
