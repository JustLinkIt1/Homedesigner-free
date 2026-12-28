// Exploded view (3D): the storey offsets, the gap, the easing and the step
// that drives the lift, and the event detail. Plain maths, checked without a
// renderer (src/lib/explodedView.ts):
//
//   * each storey lifts by its rank among the distinct elevations times one
//     gap, so 1 to 4 floors open evenly and a split level moves as one;
//   * the stack grows by one gap per level, the top one being the roof lifting
//     off (a single storey still opens: its roof lifts);
//   * the lift takes EXPLODE_SECONDS, eased, never overshoots, and snaps at
//     once on the low-power path;
//   * view_exploded carries only floors:1..4 or floors:5plus.
//
//   node tests/exploded-view.mjs
import { build } from 'esbuild';
import { removeAtExit } from './temp-dir.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = mkdtempSync(join(tmpdir(), 'hdexplode-'));
removeAtExit(dir);
let ex;
try {
  const outfile = join(dir, 'exploded.mjs');
  await build({ entryPoints: ['src/lib/explodedView.ts'], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent' });
  ex = await import(pathToFileURL(outfile).href);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
const {
  EXPLODE_SECONDS, EXPLODE_GAP_MIN, EXPLODE_GAP_MAX, explodeGap, storeyOffsets, explodedExtraHeight,
  easeInOut, explodeStep, explodedZoom, explodedFloorsDetail,
} = ex;

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : ` -- ${detail}`}`);
  if (!ok) failures++;
};
const near = (a, b) => Math.abs(a - b) < 1e-9;
const same = (a, b) => a.length === b.length && a.every((v, i) => near(v, b[i]));

// ---- storey offsets ----------------------------------------------------------
{
  const g = 3;
  check('offsets: 1 floor stays put', same(storeyOffsets([0], g), [0]));
  check('offsets: 2 floors -> 0, 1 gap', same(storeyOffsets([0, 280], g), [0, 3]));
  check('offsets: 3 floors -> 0, 1, 2 gaps', same(storeyOffsets([0, 280, 560], g), [0, 3, 6]));
  check('offsets: 4 floors -> 0..3 gaps', same(storeyOffsets([0, 280, 560, 840], g), [0, 3, 6, 9]));
  const shuffled = storeyOffsets([560, 0, 840, 280], g);
  check('offsets: follow elevation, not list order', same(shuffled, [6, 0, 9, 3]), String(shuffled));
  const split = storeyOffsets([0, 140, 140, 400], g);
  check('offsets: storeys at one elevation move together', same(split, [0, 3, 3, 6]), String(split));
  const basement = storeyOffsets([-280, 0, 280], g);
  check('offsets: a basement stays at the bottom of the stack', same(basement, [0, 3, 6]), String(basement));
  check('offsets: no storeys -> none', storeyOffsets([], g).length === 0);
  // Every pair of neighbours opens by exactly one gap: none left behind.
  const four = storeyOffsets([0, 280, 560, 840], g);
  check('offsets: each neighbour pair opens one gap', four.slice(1).every((o, i) => near(o - four[i], g)));
}

// ---- stack height ---------------------------------------------------------------
{
  check('extra: 1 floor -> one gap (the roof lifts off)', near(explodedExtraHeight([0], 4), 4));
  check('extra: 2 floors -> two gaps', near(explodedExtraHeight([0, 280], 4), 8));
  check('extra: 4 floors -> four gaps', near(explodedExtraHeight([0, 280, 560, 840], 4), 16));
  check('extra: split level counts once', near(explodedExtraHeight([0, 140, 140], 4), 8));
  check('extra: nothing drawn -> 0', explodedExtraHeight([], 4) === 0);
  const top = storeyOffsets([0, 280, 560], 4).at(-1);
  check('extra: = top storey offset + its roof gap', near(explodedExtraHeight([0, 280, 560], 4), top + 4));
}

// ---- gap ----------------------------------------------------------------------------
{
  check('gap: small plan -> the minimum', explodeGap(4) === EXPLODE_GAP_MIN);
  check('gap: 9 m deep plan -> 0.45 of it', near(explodeGap(9), 4.05), String(explodeGap(9)));
  check('gap: huge plan -> capped', explodeGap(80) === EXPLODE_GAP_MAX);
  check('gap: nonsense -> the minimum', explodeGap(NaN) === EXPLODE_GAP_MIN && explodeGap(-3) === EXPLODE_GAP_MIN && explodeGap(0) === EXPLODE_GAP_MIN);
  // A storey is ~2.7 m: the gap is never thinner than a usable look-in.
  check('gap: at least 2.5 m everywhere', [0, 1, 5, 10, 20].every((s) => explodeGap(s) >= 2.5));
}

// ---- easing and stepping -------------------------------------------------------------
{
  check('ease: ends fixed', easeInOut(0) === 0 && easeInOut(1) === 1);
  check('ease: half way is half', near(easeInOut(0.5), 0.5));
  check('ease: clamps outside 0..1', easeInOut(-1) === 0 && easeInOut(2) === 1);
  let rising = true;
  for (let t = 0.05; t <= 1; t += 0.05) if (easeInOut(t) < easeInOut(t - 0.05)) rising = false;
  check('ease: never goes backwards', rising);
  check('ease: slow start, slow end', easeInOut(0.1) < 0.1 && easeInOut(0.9) > 0.9);

  check('duration: about 0.6 s', EXPLODE_SECONDS >= 0.5 && EXPLODE_SECONDS <= 0.7);
  // 60 fps from together to exploded: done in EXPLODE_SECONDS, not before.
  let p = 0, frames = 0;
  while (p < 1 && frames < 1000) { p = explodeStep(p, 1, 1 / 60, false); frames++; }
  check('step: opens in ~0.6 s at 60 fps', Math.abs(frames - EXPLODE_SECONDS * 60) <= 1, String(frames));
  p = 1; frames = 0;
  while (p > 0 && frames < 1000) { p = explodeStep(p, 0, 1 / 60, false); frames++; }
  check('step: settles back in the same time', Math.abs(frames - EXPLODE_SECONDS * 60) <= 1, String(frames));
  check('step: a long frame does not overshoot', explodeStep(0.9, 1, 5, false) === 1 && explodeStep(0.1, 0, 5, false) === 0);
  check('step: low power snaps at once', explodeStep(0, 1, 1 / 60, true) === 1 && explodeStep(0.7, 0, 1 / 60, true) === 0);
  check('step: at the target it stays', explodeStep(1, 1, 1 / 60, false) === 1 && explodeStep(0, 0, 1 / 60, false) === 0);
  check('step: negative dt does not move it', explodeStep(0.4, 1, -1, false) === 0.4);
  check('step: reverses mid-way', explodeStep(0.5, 0, 0.06, false) < 0.5);
}

// ---- camera ------------------------------------------------------------------------------
{
  check('zoom: nothing extra -> no zoom', explodedZoom(0, 12) === 0);
  check('zoom: grows with the stack', explodedZoom(8, 12) > explodedZoom(4, 12));
  check('zoom: 0.6 of the extra height over the radius', near(explodedZoom(8, 12), 0.4));
  check('zoom: no radius -> no zoom', explodedZoom(8, 0) === 0);
}

// ---- event detail ----------------------------------------------------------------------------
{
  check('detail: 1..4 floors named', [1, 2, 3, 4].every((n) => explodedFloorsDetail(n) === `floors:${n}`));
  check('detail: 5 and more -> floors:5plus', explodedFloorsDetail(5) === 'floors:5plus' && explodedFloorsDetail(12) === 'floors:5plus');
  check('detail: 0 or nonsense -> floors:1', explodedFloorsDetail(0) === 'floors:1' && explodedFloorsDetail(NaN) === 'floors:1');
}

console.log(failures === 0 ? '\nEXPLODED VIEW: all green' : `\nEXPLODED VIEW: ${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
