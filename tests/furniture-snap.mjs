// Where furniture settles while it is dragged: tables, walls, corners, groups.
//
//   node tests/furniture-snap.mjs
import { build } from 'esbuild';
import { removeAtExit } from './temp-dir.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

let fails = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : ` — ${JSON.stringify(detail)}`}`);
  if (!ok) fails++;
};
const dir = mkdtempSync(join(tmpdir(), 'hd-snap-'));
removeAtExit(dir);
try {
  const outfile = join(dir, 'snap.mjs');
  await build({
    stdin: { contents: "export * from './src/lib/furnitureSnap'; export { CATALOG_BY_TYPE } from './src/data/furnitureCatalog';", resolveDir: process.cwd() },
    define: { 'import.meta.env.BASE_URL': '"/"' }, bundle: true, format: 'esm', platform: 'node', outfile,
  });
  const { snapFurniture, snapGroup, hangOnWall, copyOffset, CATALOG_BY_TYPE } = await import(pathToFileURL(outfile).href);
  const item = (type, x, y, rotation = 0, id = type) => {
    const e = CATALOG_BY_TYPE[type];
    return { id, type, position: { x, y }, rotation, width: e.width, depth: e.depth, height: e.height };
  };
  const near = (r, x, y, rot) => Math.abs(r.position.x - x) < 0.01 && Math.abs(r.position.y - y) < 0.01
    && (rot === undefined || Math.abs(((r.rotation - rot + 540) % 360) - 180) < 0.01);
  const wall = (id, x1, y1, x2, y2) => ({ id, start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 10, height: 270, color: '#fff' });
  const walls = [wall('n', 0, 0, 600, 0), wall('e', 600, 0, 600, 500), wall('s', 600, 500, 0, 500), wall('w', 0, 500, 0, 0)];
  const go = (p, x, y, furniture = [], tol = 18) => snapFurniture(p, { x, y }, { walls, furniture }, tol);

  // --- chairs at a table ---
  const table = item('dining_table', 300, 250); // 160 x 90
  const chair = item('dining_chair', 100, 400);
  let r = go(chair, 262, 175, [table, chair]);
  check('chair above a table takes a place and faces it', near(r, 260, 190, 0), r);
  r = go(chair, 345, 325, [table, chair]);
  check('chair below a table turns to face up', near(r, 340, 310, 180), r);
  r = go(chair, 405, 255, [table, chair]);
  check('chair at the right-hand end faces left', near(r, 395, 250, 90), r);
  r = go(chair, 200, 245, [table, chair]);
  check('chair at the left-hand end faces right', near(r, 205, 250, 270), r);
  r = go(chair, 300, 155, [table, chair]);
  check('between two places it slides along the edge', near(r, 300, 190, 0), r);
  const sat = item('dining_chair', 260, 190, 0, 'sat');
  r = go(chair, 268, 180, [table, chair, sat]);
  check('a place that is taken does not pull', !near(r, 260, 190), r);
  r = go(chair, 300, 60, [table, chair]);
  check('a chair well away from the table is left alone', r.rotation === 0 && !r.key.startsWith('table'), r);
  const turned = { ...table, rotation: 30 };
  r = go(chair, 300 + 90 * Math.sin(Math.PI / 6), 250 - 90 * Math.cos(Math.PI / 6), [turned, chair]);
  check('chair follows a turned table', Math.abs(r.rotation - 30) < 0.01 && r.key.startsWith('table'), r);
  const round = item('round_dining_table', 300, 250); // 120
  r = go(chair, 385, 254, [round, chair]);
  check('chair at a round table faces its middle', near(r, 375, 250, 90), r);
  r = go(item('armchair', 100, 400), 300, 160, [table]);
  check('an armchair is not pulled to the table', !r.key.startsWith('table'), r);
  r = go(item('office_chair', 100, 400), 310, 320, [item('desk', 300, 250)]);
  check('a desk has one place, in the middle', near(r, 300, 305, 180), r);
  r = go(item('bar_stool', 100, 400), 300, 320, [item('island', 300, 250)]);
  check('a stool goes to an island', r.key.startsWith('table') && r.rotation === 180, r);

  // --- backs to walls ---
  const sofa = item('sofa', 300, 250); // 200 x 90
  r = go(sofa, 250, 62);
  check('sofa near the wall behind it sits flush', near(r, 250, 50, 0), r);
  r = go(sofa, 250, 30);
  check('sofa pushed into the wall comes back to its face', near(r, 250, 50, 0), r);
  r = go(sofa, 250, 100);
  check('sofa further out stays where it is', near(r, 250, 100, 0), r);
  r = go(sofa, 495, 250);
  check('sofa pushed against a side wall turns its back to it', near(r, 550, 250, 90), r);
  r = go(sofa, 480, 250);
  check('...but not before it touches', r.rotation === 0, r);
  r = go(sofa, 300, 452);
  check('sofa facing a wall turns round', near(r, 300, 450, 180), r);
  r = go(sofa, 112, 60);
  check('sofa slides into the corner', near(r, 105, 50, 0), r);
  r = go(item('sofa', 105, 250, 0), 107, 262);
  check('a side already against a wall does not swing round', near(r, 105, 262, 0), r);
  r = go(item('coffee_table', 300, 250), 300, 45);
  check('a coffee table goes flush without turning', near(r, 300, 35, 0), r);
  r = go(item('tree', 300, 250), 300, 45);
  check('a tree ignores walls', near(r, 300, 45), r);
  r = snapFurniture(sofa, { x: 252, y: 62 }, { walls: [wall('d', 0, 0, 100, 0)], furniture: [] }, 18);
  check('a wall that is not in front does nothing', near(r, 252, 62, 0), r);
  const slant = wall('d', 0, 300, 300, 0);
  r = snapFurniture(sofa, { x: 200, y: 200 }, { walls: [slant], furniture: [] }, 18);
  check('sofa backs onto a slanting wall', Math.abs(r.rotation - 315) < 0.01, r);
  const art = item('wall_art', 300, 0);
  r = go(art, 200, 20);
  check('a picture hangs on the face of the wall', near(r, 200, 5 + art.depth / 2, 0), r);
  r = go({ ...art, rotation: 180, position: { x: 300, y: 500 } }, 250, 500);
  check('a picture inside a wall keeps the side it faces', near(r, 250, 495 - art.depth / 2, 180), r);
  check('hanging picks the side that was tapped', near(hangOnWall(walls[0], { x: 200, y: 3 }, 4), 200, 7, 0));

  // --- neighbours ---
  const shelf = item('bookshelf', 200, 20, 0, 'a');
  const second = item('bookshelf', 400, 300, 0, 'b');
  r = go(second, 200 + shelf.width + 5, 24, [shelf]);
  check('two bookshelves stand side by side', near(r, 200 + shelf.width, 5 + shelf.depth / 2, 0), r);
  const rug = item('rug', 300, 250);
  r = go(item('coffee_table', 100, 100), 305, 253, [rug]);
  check('a coffee table centres on the rug, with guides', near(r, 300, 250) && r.guides.length === 2, r);
  r = snapFurniture(second, { x: 303, y: 252 }, { walls, furniture: [] }, 18, (p) => ({ x: Math.round(p.x / 10) * 10, y: Math.round(p.y / 10) * 10 }));
  check('with nothing near, the grid decides', near(r, 300, 250), r);

  // --- several at once ---
  const set = [table, sat, item('dining_chair', 340, 310, 180, 'c')];
  let g = snapGroup(set, { x: 0, y: -150 }, walls, 18);
  check('a group lands with its outermost piece on the wall', Math.abs(g.delta.y - -160) < 0.01 && g.delta.x === 0, g);
  g = snapGroup(set, { x: 40, y: 20 }, walls, 18);
  check('a group in the open moves exactly as dragged', g.delta.x === 40 && g.delta.y === 20, g);

  // --- copies ---
  let c = copyOffset([chair], [chair], walls);
  check('a copy lands beside its original', c.x === 55 && c.y === 0, c);
  c = copyOffset([item('dining_chair', 570, 250)], [], walls);
  check('...on the free side when a wall is close', c.x === -55 && c.y === 0, c);
  c = copyOffset([table], [table, item('wardrobe', 480, 250), item('wardrobe', 120, 250, 0, 'w2')], walls);
  check('...and clear of other furniture', c.x === 0 && c.y === 100, c);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(fails ? `${fails} FAILED` : 'Furniture snapping passed');
process.exit(fails ? 1 : 0);
