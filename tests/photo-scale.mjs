// Photo-plan scale fix (1.22.61), logic half: the homography used to
// straighten a keystoned phone photo, the pixel warp, and the two-length scale
// check. Pure modules, bundled with esbuild and run in Node.
//
//   node tests/photo-scale.mjs
import { build } from 'esbuild';
import { removeAtExit } from './temp-dir.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = mkdtempSync(join(tmpdir(), 'hdphotoscale-'));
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
const throws = (fn) => { try { fn(); return false; } catch { return true; } };
const P = (x, y) => ({ x, y });

try {
  const H = await bundle('src/lib/homography.ts', 'homography.mjs');
  const S = await bundle('src/lib/scaleCheck.ts', 'scaleCheck.mjs');
  const { MAX_TRACE_SIDE } = await bundle('src/lib/imageSize.ts', 'imageSize.mjs');

  // --- solveHomography / apply / invert -----------------------------------
  const unit = [P(0, 0), P(1, 0), P(1, 1), P(0, 1)];
  const I = H.solveHomography(unit, unit);
  const idErr = Math.max(...I.map((v, i) => Math.abs(v - [1, 0, 0, 0, 1, 0, 0, 0, 1][i])));
  check('identity quad gives the identity matrix', idErr < 1e-12, `max err ${idErr}`);

  // A real perspective: a 400 x 300 rectangle seen at an angle.
  const rect = [P(0, 0), P(400, 0), P(400, 300), P(0, 300)];
  const quad = [P(112.3, 87.1), P(905.4, 141.9), P(1010.2, 802.6), P(41.7, 690.5)];
  const Hm = H.solveHomography(rect, quad);
  check('h33 is 1', Hm[8] === 1);
  check('perspective terms non-zero (a real keystone)', Math.abs(Hm[6]) > 1e-6 || Math.abs(Hm[7]) > 1e-6);
  const Hinv = H.invertHomography(Hm);
  let rt = 0;
  for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) {
    const p = P(i * 40 - 37, j * 30 + 11);
    const q = H.applyHomography(Hinv, H.applyHomography(Hm, p));
    rt = Math.max(rt, Math.hypot(q.x - p.x, q.y - p.y));
  }
  check('apply then invert round-trips (err < 1e-6)', rt < 1e-6, `max err ${rt}`);

  // A keystoned square (wider at the bottom) maps onto the rectangle corners.
  const keystone = [P(300, 100), P(700, 100), P(900, 700), P(100, 700)];
  const toRect = H.solveHomography(keystone, rect);
  let cornerErr = 0;
  keystone.forEach((p, i) => {
    const q = H.applyHomography(toRect, p);
    cornerErr = Math.max(cornerErr, Math.hypot(q.x - rect[i].x, q.y - rect[i].y));
  });
  check('keystoned quad maps exactly to the rectangle corners', cornerErr < 1e-9, `max err ${cornerErr}`);
  // Its centre-line midpoint should NOT be the naive midpoint (perspective).
  const mid = H.applyHomography(toRect, P(500, 400));
  check('keystone mapping is projective, not affine', Math.abs(mid.y - 150) > 1, `y=${mid.y}`);

  check('degenerate: collinear source throws', throws(() => H.solveHomography([P(0, 0), P(1, 1), P(2, 2), P(0, 5)], rect)));
  check('degenerate: repeated point throws', throws(() => H.solveHomography([P(0, 0), P(0, 0), P(4, 3), P(0, 3)], rect)));
  check('degenerate: collinear destination throws', throws(() => H.solveHomography(rect, [P(0, 0), P(1, 0), P(2, 0), P(3, 0)])));
  check('degenerate: NaN throws', throws(() => H.solveHomography([P(0, 0), P(NaN, 0), P(4, 3), P(0, 3)], rect)));
  check('singular matrix cannot be inverted', throws(() => H.invertHomography([1, 2, 3, 2, 4, 6, 0, 0, 1])));

  // --- rectifiedSize ------------------------------------------------------
  const r1 = H.rectifiedSize(800, 400, 4000, 4000 * 3000);
  check('rectifiedSize keeps the real aspect ratio', Math.abs(r1.w / r1.h - 2) < 1e-3, `${r1.w}x${r1.h}`);
  check('rectifiedSize longest side <= maxSidePx', Math.max(r1.w, r1.h) <= 4000, `${r1.w}x${r1.h}`);
  check('rectifiedSize pixels <= original pixel count', r1.w * r1.h <= 4000 * 3000, `${r1.w * r1.h}`);
  const r2 = H.rectifiedSize(500, 500, MAX_TRACE_SIDE, 1200 * 900);
  check('small original caps the warp at its pixel count', r2.w * r2.h <= 1200 * 900 && r2.w === r2.h, `${r2.w}x${r2.h}`);
  check('cmPerPx reproduces both real sizes within 1 px',
    Math.abs(r1.w * r1.cmPerPx - 800) <= r1.cmPerPx && Math.abs(r1.h * r1.cmPerPx - 400) <= r1.cmPerPx);
  check('rectifiedSize default cap is the importer cap (MAX_TRACE_SIDE)', Math.max(H.rectifiedSize(1000, 300).w, 0) === MAX_TRACE_SIDE);
  check('rectifiedSize rejects zero size', throws(() => H.rectifiedSize(0, 300, 4000)));

  // --- warpToRect on a synthetic checkerboard -----------------------------
  // A 4x4 checker of 50 px cells (200 x 200 cm board at 1 cm/px) is drawn into
  // a 600 x 500 "photo" through a known perspective, then straightened back.
  const cells = 4, cell = 50, board = cells * cell;
  const boardRect = [P(0, 0), P(board, 0), P(board, board), P(0, board)];
  const photoQuad = [P(160, 60), P(470, 90), P(560, 440), P(40, 400)];
  const toBoard = H.invertHomography(H.solveHomography(boardRect, photoQuad));
  const sw = 600, sh = 500;
  const data = new Uint8ClampedArray(sw * sh * 4);
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
    const b = H.applyHomography(toBoard, P(x + 0.5, y + 0.5));
    const inside = b.x >= 0 && b.y >= 0 && b.x < board && b.y < board;
    const v = !inside ? 128 : ((Math.floor(b.x / cell) + Math.floor(b.y / cell)) % 2 ? 0 : 255);
    const o = (y * sw + x) * 4;
    data[o] = data[o + 1] = data[o + 2] = v;
    data[o + 3] = 255;
  }
  const out = H.warpToRect({ data, width: sw, height: sh }, photoQuad, board, board);
  check('warpToRect output has outW*outH RGBA pixels', out.length === board * board * 4);
  const px = (x, y) => out[(y * board + x) * 4];
  // Sample every cell's centre: colour must alternate like a straight grid.
  let wrongCells = 0;
  for (let cy = 0; cy < cells; cy++) for (let cx = 0; cx < cells; cx++) {
    const v = px(cx * cell + cell / 2, cy * cell + cell / 2);
    const want = (cx + cy) % 2 ? 0 : 255;
    if (Math.abs(v - want) > 10) wrongCells++;
  }
  check('warped checker: every cell centre has the right colour', wrongCells === 0, `${wrongCells} wrong`);
  // Straight grid lines: along each row, the black/white edge must sit at the
  // same x (cell boundary) for every y, within 1.5 px.
  let worstEdge = 0;
  for (let y = 5; y < board - 5; y += 7) for (let k = 1; k < cells; k++) {
    const x0 = k * cell;
    let edge = -1;
    for (let x = x0 - 8; x < x0 + 8; x++) {
      if ((px(x, y) > 127) !== (px(x + 1, y) > 127)) { edge = x + 1; break; }
    }
    worstEdge = Math.max(worstEdge, edge < 0 ? 99 : Math.abs(edge - x0));
  }
  check('warped checker: vertical grid lines are straight and in place (<= 1.5 px)', worstEdge <= 1.5, `worst ${worstEdge}px`);
  let worstH = 0;
  for (let x = 5; x < board - 5; x += 7) for (let k = 1; k < cells; k++) {
    const y0 = k * cell;
    let edge = -1;
    for (let y = y0 - 8; y < y0 + 8; y++) {
      if ((px(x, y) > 127) !== (px(x, y + 1) > 127)) { edge = y + 1; break; }
    }
    worstH = Math.max(worstH, edge < 0 ? 99 : Math.abs(edge - y0));
  }
  check('warped checker: horizontal grid lines are straight and in place (<= 1.5 px)', worstH <= 1.5, `worst ${worstH}px`);

  // --- scaleCheck ---------------------------------------------------------
  check('scaleFromSegment = realCm / pxLen', S.scaleFromSegment(200, 500) === 2.5);
  check('scaleFromSegment rejects zero length', Number.isNaN(S.scaleFromSegment(0, 500)));
  const base = S.scaleFromSegment(400, 1000);
  check('1.9% disagreement: no straighten warning', !S.needsStraighten(base, base * 1.019));
  check('2.1% disagreement: straighten warning', S.needsStraighten(base, base * 1.021));
  check('disagreement is symmetric', S.scaleDisagreement(2, 2.1) === S.scaleDisagreement(2.1, 2)
    && S.needsStraighten(base * 1.021, base) && !S.needsStraighten(base * 1.019, base));
  check('equal scales disagree by 0', S.scaleDisagreement(3, 3) === 0);
  const seg = (deg) => [P(0, 0), P(Math.cos((deg * Math.PI) / 180) * 100, Math.sin((deg * Math.PI) / 180) * 100)];
  const xAxis = [P(10, 10), P(310, 10)];
  check('89° counts as perpendicular', S.roughlyPerpendicular(xAxis, seg(89)));
  check('45° does not', !S.roughlyPerpendicular(xAxis, seg(45)));
  check('120.5° does not', !S.roughlyPerpendicular(xAxis, seg(120.5)));
  check('perpendicular check ignores segment direction', S.roughlyPerpendicular(xAxis, seg(-89)) && S.roughlyPerpendicular([xAxis[1], xAxis[0]], seg(91)));
  check('zero-length segment is not perpendicular', !S.roughlyPerpendicular(xAxis, [P(1, 1), P(1, 1)]));
} catch (err) {
  console.error(err);
  failures++;
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log(failures ? `\n${failures} failure(s)` : '\nall photo-scale checks passed');
process.exit(failures ? 1 : 0);
