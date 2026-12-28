// Modelled barrel tiles: built from the roof covering alone, for every roof shape.
//
//   node tests/roof-tiles.mjs
import { build } from 'esbuild';
import { removeAtExit } from './temp-dir.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = mkdtempSync(join(tmpdir(), 'hdtiles-'));
removeAtExit(dir);
let roofs, tiles;
try {
  const bundle = async (entry, name) => {
    const outfile = join(dir, name);
    await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent' });
    return import(pathToFileURL(outfile).href);
  };
  roofs = await bundle('src/lib/roofGeometry.ts', 'roofs.mjs');
  tiles = await bundle('src/lib/roofTiles.ts', 'tiles.mjs');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
const { buildRoofGeometry } = roofs;
const { buildBarrelTiles, BARREL_TILE_HEIGHT } = tiles;

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : ` -- ${detail}`}`);
  if (!ok) failures++;
};

const rect = (w, d) => [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: d }, { x: 0, y: d }];
const ell = [{ x: 0, y: 0 }, { x: 1400, y: 0 }, { x: 1400, y: 500 }, { x: 600, y: 500 }, { x: 600, y: 1000 }, { x: 0, y: 1000 }];
const roof = (type, extra = {}) => ({ type, pitch: 28, overhang: 40, thickness: 18, covering: 'tile', coveringScaleCm: 100, color: '#b45f3c', ...extra });

/** The covering the 3D view tiles: the builder's own split, or every sky-facing triangle. */
const covering = (built) => built.parts?.covering ?? built.geometry;

const stats = (geo) => {
  const p = geo.getAttribute('position');
  const n = geo.getAttribute('normal');
  let bad = 0, flipped = 0, top = -Infinity;
  for (let i = 0; i < p.count; i += 3) {
    const ax = p.getX(i), ay = p.getY(i), az = p.getZ(i);
    const e1 = [p.getX(i + 1) - ax, p.getY(i + 1) - ay, p.getZ(i + 1) - az];
    const e2 = [p.getX(i + 2) - ax, p.getY(i + 2) - ay, p.getZ(i + 2) - az];
    const g = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    if (g[0] * n.getX(i) + g[1] * n.getY(i) + g[2] * n.getZ(i) < -1e-12) flipped++;
    for (let k = 0; k < 3; k++) {
      const v = [p.getX(i + k), p.getY(i + k), p.getZ(i + k), n.getX(i + k), n.getY(i + k), n.getZ(i + k)];
      if (v.some((x) => !Number.isFinite(x))) bad++;
      const l = Math.hypot(v[3], v[4], v[5]);
      if (Math.abs(l - 1) > 1e-3) bad++;
      top = Math.max(top, v[1]);
    }
  }
  return { triangles: p.count / 3, bad, flipped, top };
};

for (const [name, outline, r] of [
  ['gable', rect(1200, 800), roof('gable')],
  ['hip', rect(1500, 1000), roof('hip')],
  ['shed', rect(900, 600), roof('shed', { pitch: 14 })],
  ['gable over an L', ell, roof('gable')],
  ['hip over an L', ell, roof('hip')],
]) {
  const built = buildRoofGeometry(outline, outline, r, 2.6);
  check(`${name}: roof builds`, !!built);
  if (!built) continue;
  const geo = buildBarrelTiles(covering(built));
  check(`${name}: tiles build`, !!geo);
  if (!geo) continue;
  const s = stats(geo);
  console.log(`      ${s.triangles} triangles`);
  check(`${name}: every vertex and normal is sound`, s.bad === 0, `${s.bad} bad`);
  check(`${name}: every triangle faces its normal`, s.flipped === 0, `${s.flipped} flipped`);
  check(`${name}: within the triangle budget`, s.triangles > 500 && s.triangles <= 100000, `${s.triangles}`);
  // Tiles stand on the roof, not above it: nothing higher than the ridge plus a cap.
  const ridge = 2.6 + built.ridgeHeight;
  check(`${name}: nothing floats over the ridge`, s.top < ridge + 0.25, `top ${s.top.toFixed(2)} ridge ${ridge.toFixed(2)}`);
  check(`${name}: the ridge is capped`, name === 'shed' || s.top > ridge - 0.18 + 0.1, `top ${s.top.toFixed(2)} ridge ${ridge.toFixed(2)}`);
}

{
  const built = buildRoofGeometry(rect(1000, 800), rect(1000, 800), roof('flat'), 2.6);
  check('flat roof: no tiles, the painted covering stays', buildBarrelTiles(built.geometry) === null);
}
{
  // A big roof spends fewer facets per tile rather than more triangles.
  const built = buildRoofGeometry(rect(4000, 2500), rect(4000, 2500), roof('hip'), 2.6);
  const s = stats(buildBarrelTiles(covering(built)));
  console.log(`      ${s.triangles} triangles on a 40 x 25 m roof`);
  check('large roof stays near the budget', s.triangles < 220000, `${s.triangles}`);
}
check('tile height is a few centimetres', BARREL_TILE_HEIGHT > 0.05 && BARREL_TILE_HEIGHT < 0.15);

console.log(failures ? `\n${failures} FAILED` : '\nAll passed');
process.exit(failures ? 1 : 0);
