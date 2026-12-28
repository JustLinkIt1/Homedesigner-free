// 1.22.69: the height handle in the 3D view (lib/heightHandle.ts).
//
// Which objects get a handle, and how a finger drag becomes a height above
// the floor. Pure, so it is bundled with esbuild and run in plain Node (same
// approach as tests/typed-length.mjs). The wiring is checked at source level.
//
//   node tests/height-handle.mjs
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { removeAtExit } from './temp-dir.mjs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = process.cwd();
const sourceRoot = root.replaceAll(String.fromCharCode(92), '/');
const dir = mkdtempSync(join(tmpdir(), 'hdheight-'));
removeAtExit(dir);
const entry = join(root, '.height-handle-entry.tmp.ts');
writeFileSync(entry, [
  `export * from '${sourceRoot}/src/lib/heightHandle.ts';`,
  `export { CATALOG_BY_TYPE } from '${sourceRoot}/src/data/furnitureCatalog.ts';`,
  '',
].join('\n'));
const out = join(dir, 'bundle.mjs');
try {
  await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'silent' });
} finally {
  rmSync(entry, { force: true });
}
const {
  HEIGHT_STEP_CM, MAX_CM_PER_PX, baseElevation, liftable, maxElevation, clampElevation, cmPerPixel, dragElevation,
  CATALOG_BY_TYPE,
} = await import(pathToFileURL(out).href);

let fails = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : ` — ${detail}`}`);
  if (!ok) fails++;
};
const item = (type, extra = {}) => {
  const e = CATALOG_BY_TYPE[type];
  if (!e) throw new Error(`no catalog entry: ${type}`);
  return { id: type, type, x: 0, y: 0, rotation: 0, width: e.width, depth: e.depth, height: e.height, color: e.color, ...extra };
};

// Which objects get a handle.
for (const type of ['mirror', 'wall_art', 'ac_split']) check(`${type} gets a height handle`, liftable(item(type)));
for (const type of ['sofa', 'rug', 'bed_double', 'dining_table']) {
  if (CATALOG_BY_TYPE[type]) check(`${type} does not`, !liftable(item(type)));
}
check('a sofa that was lifted by hand keeps its handle', liftable(item('sofa', { elevation: 40 })));
check('an unknown type gets none', !liftable({ ...item('sofa'), type: 'nope' }));
const ceilingType = Object.keys(CATALOG_BY_TYPE).find((k) => ['pendant', 'ceiling_light', 'spotlight'].includes(CATALOG_BY_TYPE[k].shape));
if (ceilingType) {
  check(`${ceilingType} hangs from the ceiling: no handle`, !liftable(item(ceilingType)));
  check(`${ceilingType} with a set height: handle`, liftable(item(ceilingType, { elevation: 180 })));
}
const openingType = Object.keys(CATALOG_BY_TYPE).find((k) => CATALOG_BY_TYPE[k].opening);
if (openingType) check(`${openingType} (an opening) gets none`, !liftable(item(openingType, { elevation: 90 })));

// Where the base is.
check('mirror starts on the floor', baseElevation(item('mirror')) === 0);
check('wall art starts at its mount height', baseElevation(item('wall_art')) === CATALOG_BY_TYPE.wall_art.mountY);
check('a set height wins over the mount height', baseElevation(item('wall_art', { elevation: 35 })) === 35);
check('a set height of 0 is kept', baseElevation(item('wall_art', { elevation: 0 })) === 0);

// Limits: the top stays under the ceiling, the base on the floor.
const mirror = item('mirror'); // 120 tall
check('max height leaves room for the object', maxElevation(mirror, 270) === 150);
check('an object taller than the room stays on the floor', maxElevation(mirror, 100) === 0);
check('clamp: below the floor', clampElevation(-30, mirror, 270) === 0);
check('clamp: through the ceiling', clampElevation(400, mirror, 270) === 150);

// The drag.
check('step is 5 cm', HEIGHT_STEP_CM === 5);
check('close up, level view: the object follows the finger', cmPerPixel(0.005, 1) === 0.5);
check('looking down: the same travel counts for more', cmPerPixel(0.002, 0.5) === 0.4);
check('near top-down is capped', Math.abs(cmPerPixel(0.001, 0.01) - 0.1 / 0.35) < 1e-9);
check('far away: never more than the cap per pixel', cmPerPixel(0.1, 1) === MAX_CM_PER_PX && MAX_CM_PER_PX <= 1);
check('far away: one step is several pixels wide', HEIGHT_STEP_CM / cmPerPixel(0.1, 0.4) >= 5);
check('drag up 43 px at 1 cm/px lands on 45', dragElevation(0, 43, 1, mirror, 270) === 45);
check('drag down from 90 by 38 px lands on 50', dragElevation(90, -38, 1, mirror, 270) === 50);
check('a 2 px slip does not move it', dragElevation(90, 2, 1, mirror, 270) === 90);
check('drag stops at the ceiling', dragElevation(90, 500, 1, mirror, 270) === 150);
check('drag stops at the floor', dragElevation(90, -500, 1, mirror, 270) === 0);
check('every result is a multiple of the step', [7, 19, 33, 61, 88].every((dy) => dragElevation(0, dy, 0.7, mirror, 270) % HEIGHT_STEP_CM === 0));

// Wiring: one undo step per drag, and phones get the strip instead of the popover.
const scene = readFileSync(join(root, 'src/components/Viewer3D/Scene3D.tsx'), 'utf8');
const app = readFileSync(join(root, 'src/App.tsx'), 'utf8');
const css = readFileSync(join(root, 'src/index.css'), 'utf8');
check('Scene3D renders the handle', /<HeightHandle3D\s*\/>/.test(scene));
check('the drag previews without history', /previewFurniture\(/.test(scene));
check('the drag commits with updateFurniture', /updateFurniture\([^)]*elevation/.test(scene));
check('App renders the material strip for a wall or room', /<MobileMaterialStrip\s*\/>/.test(app) && /selection\.kind === 'wall' \|\| selection\.kind === 'room'/.test(app));
check('the strip is hidden unless the phone layout shows it', /\.mobile-material-strip\s*\{\s*display:\s*none/.test(css));
check('the height is shown away from the finger while dragging', /height-readout/.test(scene) && /\.height-readout\s*\{/.test(css));
check('the handle does not scroll the page under the finger', /\.height-handle[^}]*touch-action:\s*none/.test(css));

rmSync(dir, { recursive: true, force: true });
console.log(fails ? `\n${fails} FAILED` : '\nall passed');
process.exit(fails ? 1 : 0);
