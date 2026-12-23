// A photographed, hand-drawn plan: outlined walls, dimension chains, notes, a
// shadow across the sheet, a slight tilt and a speckled table around it.
//
// Before 23 Dec 2026 such a photo came back as a hundred "walls": the shaded
// corner was read as ink, dimensions and handwriting were traced, and each
// outlined wall arrived twice. Runs in Node, no browser: node tests/photo-trace.mjs
import assert from 'node:assert/strict';
import { build } from 'esbuild';

const { outputFiles } = await build({
  stdin: {
    contents: `export { traceWallsAuto, traceWallsManual } from './src/lib/wallTrace.ts';
               export { cleanPhoto } from './src/lib/photoPlan.ts';`,
    resolveDir: process.cwd(),
  },
  bundle: true, write: false, format: 'esm', platform: 'node',
});
const TR = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));

let seed = 11;
const random = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);

const W = 1500;
const H = 1900;
const TILT = 0.03;
const turn = (x, y) => {
  const dx = x - W / 2;
  const dy = y - H / 2;
  return [W / 2 + dx * Math.cos(TILT) - dy * Math.sin(TILT), H / 2 + dx * Math.sin(TILT) + dy * Math.cos(TILT)];
};

/** Darkness 0-1 per pixel; lines are drawn on the sheet, then tilted with it. */
const ink = new Float32Array(W * H);
function pen(x1, y1, x2, y2, width) {
  const [ax, ay] = turn(x1, y1);
  const [bx, by] = turn(x2, y2);
  const l = Math.hypot(bx - ax, by - ay) || 1;
  for (let s = 0; s <= l; s += 0.5) {
    const cx = ax + ((bx - ax) * s) / l;
    const cy = ay + ((by - ay) * s) / l;
    for (let y = Math.floor(cy - width); y <= cy + width; y++) {
      for (let x = Math.floor(cx - width); x <= cx + width; x++) {
        const d = Math.hypot(x - cx, y - cy);
        const v = Math.max(0, Math.min(1, width / 2 + 0.5 - d));
        if (x >= 0 && y >= 0 && x < W && y < H) ink[y * W + x] = Math.max(ink[y * W + x], v);
      }
    }
  }
}
// The building: outside 24 px walls, one partition across, one down.
const WALL = 5;
const outer = [250, 350, 1250, 1500];
const wallLines = [];
function wall(x1, y1, x2, y2, t) {
  wallLines.push([x1, y1, x2, y2]);
  const h = t / 2;
  if (x1 === x2) for (const o of [-h, h]) pen(x1 + o, y1, x2 + o, y2, WALL);
  else for (const o of [-h, h]) pen(x1, y1 + o, x2, y2 + o, WALL);
}
const [L, T, R, B] = outer;
wall(L, T, R, T, 24);
wall(R, T, R, B, 24);
wall(L, B, R, B, 24);
wall(L, T, L, B, 24);
wall(L, 900, R, 900, 18);
wall(700, T, 700, 900, 18);
// Dimension chains with ticks, a dimension across the living room, stair treads.
for (const y of [200, 245]) pen(L, y, R, y, 2);
for (const x of [120, 165]) pen(x, T, x, B, 2);
for (const x of [L, 480, 700, 960, R]) pen(x, 185, x, 260, 2);
pen(L + 12, 1100, R - 12, 1100, 2);
pen(1000, 912, 1000, B - 12, 2);
for (let i = 0; i < 9; i++) pen(300, 950 + i * 16, 390, 950 + i * 16, 2);
// Handwriting: little strokes in rows, some of them bold.
for (const [x0, y0, n, w] of [[420, 1200, 12, 3], [780, 600, 9, 4], [330, 620, 8, 4], [600, 1620, 16, 6], [860, 1300, 10, 3]]) {
  for (let i = 0; i < n; i++) {
    let x = x0 + i * 24;
    let y = y0 + random() * 6;
    for (let k = 0; k < 4; k++) {
      const nx = x0 + i * 24 + random() * 16;
      const ny = y0 + random() * 24;
      pen(x, y, nx, ny, w);
      x = nx;
      y = ny;
    }
  }
}

function photograph() {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const onSheet = x > 60 + y * 0.03 && x < W - 50 && y > 70 && y < H - 60 - x * 0.02;
      const paper = onSheet ? 235 * (1 - 0.95 * ink[y * W + x]) : random() < 0.04 ? 70 : 175;
      // Falling light, and somebody's shadow over the top right corner.
      const light = (1 - 0.3 * (x / W) - 0.12 * (y / H)) * (1 - 0.42 / (1 + Math.exp((y * 1.4 - x + 500) / 70)));
      const v = paper * light + (random() - 0.5) * 14;
      data[i] = v * 0.98;
      data[i + 1] = v;
      data[i + 2] = v * 1.03;
      data[i + 3] = 255;
    }
  }
  return { data, width: W, height: H };
}

const covered = (source, target, tol) => {
  let all = 0;
  let hit = 0;
  for (const [x1, y1, x2, y2] of source) {
    const l = Math.hypot(x2 - x1, y2 - y1);
    for (let s = 0; s < l; s += 3) {
      const px = x1 + ((x2 - x1) * s) / l;
      const py = y1 + ((y2 - y1) * s) / l;
      all++;
      if (target.some(([a, b, u, v]) => {
        const m = Math.hypot(u - a, v - b);
        if (Math.abs(((x2 - x1) * (v - b) - (y2 - y1) * (u - a)) / (l * m)) > 0.15) return false;
        const t = Math.max(0, Math.min(1, ((px - a) * (u - a) + (py - b) * (v - b)) / (m * m)));
        return Math.hypot(px - a - (u - a) * t, py - b - (v - b) * t) <= tol;
      })) hit++;
    }
  }
  return (100 * hit) / all;
};

const photo = photograph();
assert.ok(TR.cleanPhoto(photo), 'a shaded photo is recognised as one');
const started = performance.now();
const segs = TR.traceWallsAuto(photo, { minLength: 50 });
const ms = performance.now() - started;
const found = segs.map((s) => [s.x1, s.y1, s.x2, s.y2]);
const truth = wallLines.map(([a, b, c, d]) => [...turn(a, b), ...turn(c, d)]);
const recall = covered(truth, found, 9);
const precision = covered(found, truth, 9);
console.log(`photo of an outlined plan: ${segs.length} walls, coverage ${recall.toFixed(1)}%, precision ${precision.toFixed(1)}%, ${Math.round(ms)} ms`);
assert.ok(recall >= 95, 'every wall of the house is found');
assert.ok(precision >= 93, 'dimensions, writing, treads and the table are not walls');
assert.ok(segs.length >= 6 && segs.length <= 9, 'an outlined wall comes back once, not once per line');
assert.ok(ms < 10000, 'and quickly');

// The slider works on the cleaned photo and never falls back to the raw one.
const few = TR.traceWallsManual(photo, 80, 50).length;
const usual = TR.traceWallsManual(photo, 150, 50).length;
assert.equal(usual, segs.length, 'the middle of the slider is where auto stands');
assert.ok(few <= usual, 'less sensitive never means more walls');
assert.ok(TR.traceWallsManual(photo, 220, 50).length >= usual, 'more sensitive never means fewer');

// A crease that rubs out a wall's face must not cost the half behind it.
const creased = { ...photo, data: photo.data.slice() };
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  if (Math.abs(y - 1080) < 22) creased.data.set([190, 190, 190], (y * W + x) * 4);
}
const mended = covered(truth, TR.traceWallsAuto(creased, { minLength: 50 }).map((s) => [s.x1, s.y1, s.x2, s.y2]), 9);
console.log(`with a crease across it: coverage ${mended.toFixed(1)}%`);
assert.ok(mended >= 90, 'both halves of a creased plan come back');

// A clean render of the same sheet is none of this code's business.
const flat = new Uint8ClampedArray(W * H * 4);
for (let i = 0; i < W * H; i++) flat.fill(Math.round(255 * (1 - ink[i])), i * 4, i * 4 + 3), (flat[i * 4 + 3] = 255);
assert.equal(TR.cleanPhoto({ data: flat, width: W, height: H }), null, 'a clean render is left to the general tracer');
// Nor is one with coloured rooms.
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  if (x > L && x < 700 && y > T && y < 900 && !ink[y * W + x]) flat.set([205, 225, 240], (y * W + x) * 4);
  if (x > L && x < R && y > 900 && y < B && !ink[y * W + x]) flat.set([240, 225, 200], (y * W + x) * 4);
}
assert.equal(TR.cleanPhoto({ data: flat, width: W, height: H }), null, 'coloured rooms do not make it a photo');
console.log('photo-trace: PASS');
