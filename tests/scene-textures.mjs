// The 3D scene's own pictures (lib/sceneTextures.ts) ship with the app and stay
// small enough for a phone.  node tests/scene-textures.mjs
import { readFileSync, statSync } from 'node:fs';

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : ` -- ${detail}`}`);
  if (!ok) failures++;
};
const src = readFileSync('src/lib/sceneTextures.ts', 'utf8');
const names = [...src.match(/const AVERAGE = \{([\s\S]*?)\}/)[1].matchAll(/^\s*(\w+):/gm)].map((m) => m[1]);
check('the code names five pictures', names.length === 5, names.join());
let total = 0;
for (const n of names) {
  const file = `public/textures/scene_${n}.webp`;
  let size = 0;
  try { size = statSync(file).size; } catch { /* missing */ }
  total += size;
  check(`${n} is in the app and under 120 KB`, size > 1000 && size < 120_000, `${size}`);
}
check('together under 350 KB', total < 350_000, `${total}`);
for (const t of ['tree', 'tree_small']) check(`${t} model under 450 KB`, statSync(`public/models/${t}.glb`).size < 450_000);
const remote = readFileSync('src/lib/remoteCatalog.ts', 'utf8');
check('the pink cloud rugs stay out', /BUNDLED_MODEL_WINS[\s\S]*?'rug', 'round_rug'[\s\S]*?\]\);/.test(remote));
if (failures) { console.error(`${failures} failed`); process.exit(1); }
