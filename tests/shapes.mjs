// User shapes (Draw shape tool, Block, Round block): a tester asked for 2D
// shapes extruded to a thickness and lifted off the floor, e.g. a roof slab
// over a terrace. These checks pin the outline maths in plain Node.
//
//   node tests/shapes.mjs
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { removeAtExit } from './temp-dir.mjs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const dir = mkdtempSync(join(tmpdir(), 'hdshape-'));
removeAtExit(dir);
const root = process.cwd().replaceAll('\\', '/');
const entry = join(process.cwd(), '.shapes-entry.tmp.ts');
writeFileSync(entry, `
export { shapeFromPoints, outlineCm, discCm, cleanOutline } from '${root}/src/lib/shapeOutline.ts';
export { CATALOG_BY_TYPE, catalogGroupFor, isUserShape, PUBLISHABLE_CATALOG_CATEGORIES, PUBLISHABLE_CATALOG_SHAPES } from '${root}/src/data/furnitureCatalog.ts';
export { isDragDrawTool } from '${root}/src/lib/drawGesture.ts';
export { TOOLS } from '${root}/src/data/tools.ts';
`);
const out = join(dir, 'bundle.mjs');
try {
  await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'silent' });
} finally {
  rmSync(entry, { force: true });
}
const {
  shapeFromPoints, outlineCm, discCm, cleanOutline,
  CATALOG_BY_TYPE, catalogGroupFor, isUserShape, PUBLISHABLE_CATALOG_CATEGORIES, PUBLISHABLE_CATALOG_SHAPES,
  isDragDrawTool, TOOLS,
} = await import(pathToFileURL(out).href);

let fails = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : ` — ${detail}`}`);
  if (!ok) fails++;
};
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

// An L-shaped outline 400 x 300 with its corner at (100, 50).
const L = [{ x: 100, y: 50 }, { x: 500, y: 50 }, { x: 500, y: 150 }, { x: 250, y: 150 }, { x: 250, y: 350 }, { x: 100, y: 350 }];
const s = shapeFromPoints(L);
check('a drawn L becomes a shape', !!s);
check('its size is the outline\'s bounding box', s && s.width === 400 && s.depth === 300, JSON.stringify(s && [s.width, s.depth]));
check('its position is the box centre', s && s.position.x === 300 && s.position.y === 200, JSON.stringify(s?.position));
check('the outline is stored in -0.5..0.5 of its size', s && s.outline.every((p) => p.x >= -0.5 && p.x <= 0.5 && p.y >= -0.5 && p.y <= 0.5));
const back = s && outlineCm(s.outline, s.width, s.depth).map((p) => ({ x: p.x + s.position.x, y: p.y + s.position.y }));
check('the stored outline gives back the drawn corners', back && back.length === L.length && back.every((p, i) => near(p.x, L[i].x, 0.05) && near(p.y, L[i].y, 0.05)), JSON.stringify(back));
const wide = s && outlineCm(s.outline, s.width * 2, s.depth);
check('resizing scales the outline with the item', wide && near(wide[1].x - wide[0].x, 800, 0.1));

check('a closing duplicate of the first corner is dropped', cleanOutline([...L, { ...L[0] }]).length === L.length);
check('a corner on a straight edge is dropped', cleanOutline([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }]).length === 4);
check('two corners make no shape', shapeFromPoints([{ x: 0, y: 0 }, { x: 100, y: 0 }]) === null);
check('three points on a line make no shape', shapeFromPoints([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 200, y: 0 }]) === null);
check('a sliver thinner than 10 cm makes no shape', shapeFromPoints([{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 5 }, { x: 0, y: 5 }]) === null);
check('a broken outline falls back to the rectangle', outlineCm([{ x: 0, y: 0 }, { x: NaN, y: 1 }, { x: 0.5, y: 0.5 }], 100, 100) === null && outlineCm(undefined, 100, 100) === null);
check('an outline outside -0.5..0.5 is clamped to the item', outlineCm([{ x: -3, y: -0.5 }, { x: 0.5, y: -0.5 }, { x: 0.5, y: 9 }], 100, 200).every((p) => Math.abs(p.x) <= 50 && Math.abs(p.y) <= 100));

const disc = discCm(200, 100);
check('the round block fills its width and depth', near(Math.max(...disc.map((p) => p.x)), 100) && near(Math.min(...disc.map((p) => p.y)), -50, 0.5));

check('Block and Round block are in the catalog under Shapes', CATALOG_BY_TYPE.shape_block?.category === 'Shapes' && CATALOG_BY_TYPE.shape_round?.category === 'Shapes');
check('shapes are free (no Pro lock)', !CATALOG_BY_TYPE.shape_block.pro && !CATALOG_BY_TYPE.shape_round.pro);
check('shapes browse as their own group', catalogGroupFor(CATALOG_BY_TYPE.shape_block) === 'Shapes');
check('isUserShape knows them, and nothing else', isUserShape('shape_round') && !isUserShape('sofa'));
check('shapes are not a Model Studio publishing target', !PUBLISHABLE_CATALOG_CATEGORIES.includes('Shapes') && !PUBLISHABLE_CATALOG_SHAPES.includes('slab') && !PUBLISHABLE_CATALOG_SHAPES.includes('disc'));
check('Draw shape is a build tool next to Draw room', TOOLS.findIndex((t) => t.id === 'shape') === TOOLS.findIndex((t) => t.id === 'room') + 1);
check('a finger drag draws with Draw shape instead of panning', isDragDrawTool('shape'));

rmSync(dir, { recursive: true, force: true });
console.log(fails ? `\nSHAPES: ${fails} FAILED` : '\nSHAPES: all green');
process.exit(fails ? 1 : 0);
