// Light falls from above. The 3D view's fill once came mostly from below: a
// chair's front was brighter than its seat and every room looked odd without it
// being plain why (daylightRig).  node tests/light-balance.mjs
import { build } from 'esbuild';
import { removeAtExit } from './temp-dir.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
const dir = mkdtempSync(join(tmpdir(), 'hdlight-'));
removeAtExit(dir);
let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : ` -- ${detail}`}`);
  if (!ok) failures++;
};
try {
  const outfile = join(dir, 'm.mjs');
  await build({
    stdin: { contents: "export { daylightRig } from './src/components/Viewer3D/daylightRig.tsx'; export { sunModel } from './src/lib/sun.ts';", resolveDir: resolve('.'), loader: 'ts' },
    bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent', jsx: 'automatic',
    banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
    define: { 'import.meta.env': '{"BASE_URL":"/","DEV":false}', __APP_VERSION__: '"test"' },
  });
  const { daylightRig, sunModel } = await import(pathToFileURL(outfile).href);
  for (const hour of [10, 13, 15]) {
    for (const shadowed of [true, false]) {
      const rig = daylightRig(sunModel(hour), false, true, shadowed);
      const above = rig.hemi * rig.hemiSky, below = rig.hemi * rig.hemiGround.r;
      check(`in a room at ${hour}:00, shadows ${shadowed ? 'on' : 'off'}: more light from above than below`, above > below * 1.2, `${above.toFixed(2)} / ${below.toFixed(2)}`);
      check(`  and the windows light it from their side`, rig.windowKey > 1);
    }
  }
  check('no window light outdoors', daylightRig(sunModel(13), true).windowKey === 0);
  check('nor in a room at night', daylightRig(sunModel(23), false, true, true).windowKey === 0);
  const rgb = (h) => sunModel(h).sunColor.match(/\d+/g).map(Number);
  check('mid-afternoon sun is close to white', rgb(15)[2] > 200, rgb(15).join());
  check('sunset is still amber', rgb(17.9)[2] < 130, rgb(17.9).join());
} finally {
  rmSync(dir, { recursive: true, force: true });
}
if (failures) { console.error(`${failures} failed`); process.exit(1); }
process.exit(0);
