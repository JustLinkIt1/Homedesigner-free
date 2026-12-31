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
    stdin: { contents: "export * from './src/lib/furnitureSnap'; export { settlePiece } from './src/lib/roomPlanner'; export { CATALOG_BY_TYPE } from './src/data/furnitureCatalog';", resolveDir: process.cwd() },
    define: { 'import.meta.env.BASE_URL': '"/"' }, bundle: true, format: 'esm', platform: 'node', outfile,
  });
  const { snapFurniture, snapGroup, hangOnWall, copyOffset, wallPlace, placePiece, settlePiece, CATALOG_BY_TYPE } = await import(pathToFileURL(outfile).href);
  const item = (type, x, y, rotation = 0, id = type) => {
    const e = CATALOG_BY_TYPE[type];
    return { id, type, position: { x, y }, rotation, width: e.width, depth: e.depth, height: e.height };
  };
  const near = (r, x, y, rot) => Math.abs(r.position.x - x) < 0.01 && Math.abs(r.position.y - y) < 0.01
    && (rot === undefined || Math.abs(((r.rotation - rot + 540) % 360) - 180) < 0.01);
  const wall = (id, x1, y1, x2, y2) => ({ id, start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 10, height: 270, color: '#fff' });
  const walls = [wall('n', 0, 0, 600, 0), wall('e', 600, 0, 600, 500), wall('s', 600, 500, 0, 500), wall('w', 0, 500, 0, 0)];
  const go = (p, x, y, furniture = [], tol = 18) => snapFurniture(p, { x, y }, { walls, furniture }, tol);

  // --- putting a new piece down ---
  {
    const put = (type, x, y, furniture = [], more = {}, tapped) => placePiece({ ...item(type, x, y, 0, 'new'), ...more }, { x, y }, { walls, furniture, openings: [] }, tapped);
    const W = CATALOG_BY_TYPE.wardrobe;
    // --- a television and its couch ---
    {
      const looks = (r, o) => { const a = (r.rotation * Math.PI) / 180, x = o.position.x - r.position.x, y = o.position.y - r.position.y; return (-Math.sin(a) * x + Math.cos(a) * y) / Math.hypot(x, y); };
      const T = CATALOG_BY_TYPE.tv_stand, S = CATALOG_BY_TYPE.sofa, south = item('sofa', 300, 500 - 5 - S.depth / 2, 180, 's1'), west = item('sofa', 5 + S.depth / 2, 250, 270, 's2');
      let t = put('tv_stand', 300, 80, [south]);
      check('a TV goes to the wall opposite the couch and looks at it', near(t, 300, 5 + T.depth / 2, 0) && looks(t, south) > 0.99, t);
      t = put('tv_stand', 560, 60, [west]);
      check('in a corner it takes the wall that looks at the couch, not the nearest one', near(t, 595 - T.depth / 2, t.position.y, 90) && looks(t, west) > 0.8, t);
      t = put('tv_stand', 300, 200, [south]);
      check('in the open it turns to the couch', near(t, 300, 200, 0) && looks(t, south) > 0.99, t);
      t = put('tv_stand', 320, 250, [west]);
      check('a couch on another wall turns it another way', near(t, 320, 250, 90) && looks(t, west) > 0.99, t);
      t = put('tv_stand', 300, 80, [item('sofa', 300, 200, 180, 's3')]);
      check('in front of a couch that faces it: at the wall', near(t, 300, 5 + T.depth / 2, 0), t);
      t = put('tv_stand', 300, 440, [item('sofa', 300, 250, 180, 's4')]);
      check('behind the couch it only goes to its wall', near(t, 300, 495 - T.depth / 2, 180), t);
      t = placePiece({ ...item('tv_stand', 300, 200, 0, 'new') }, { x: 300, y: 200 }, { walls: [...walls, wall('m', 0, 300, 600, 300)], furniture: [south], openings: [] });
      check('a couch in the next room does not count', t === null || t.position.y < 200 || t.position.y > 250, t);
      t = put('sofa', 300, 300, [item('tv_stand', 300, 25, 0, 't1')]);
      check('a couch put down in front of a TV turns to it', near(t, 300, 300, 180), t);
      check('a TV without a couch goes to its wall as before', near(put('tv_stand', 300, 80), 300, 5 + T.depth / 2, 0));
      check('a tapped wall is the user\'s own choice', put('tv_stand', 300, 80, [west], {}, walls[0]).rotation === 0);
    }
    let p = put('wardrobe', 300, 70);
    check('a new wardrobe stands with its back on the wall', near(p, 300, 5 + W.depth / 2, 0), p);
    p = put('wardrobe', 540, 250);
    check('...and turns for a side wall', near(p, 595 - W.depth / 2, 250, 90), p);
    p = put('wardrobe', 300, 440);
    check('...and for the wall below', near(p, 300, 495 - W.depth / 2, 180), p);
    check('in the middle of the room it stays where it was put', put('wardrobe', 300, 250) === null);
    check('a sofa is only pulled by a wall close by', put('sofa', 300, 150) === null && put('sofa', 300, 70)?.rotation === 0);
    p = put('wardrobe', 40, 60);
    check('it does not go through the side wall', near(p, 5 + W.width / 2, 5 + W.depth / 2, 0) || near(p, 5 + W.depth / 2, 5 + W.width / 2, 270), p);
    const door = { id: 'd', wallId: 'n', type: 'door', offset: 0.5, width: 90, height: 210, sill: 0 };
    p = wallPlace(item('wardrobe', 300, 60), { x: 310, y: 60 }, { walls, furniture: [], openings: [door] });
    check('never in front of a door', Math.abs(p.position.x - 300) >= 45 + W.width / 2 - 1, p);
    const high = { id: 'w', wallId: 'n', type: 'window', offset: 0.5, width: 100, height: 110, sill: 90 };
    p = wallPlace(item('kitchen_base_cabinet', 300, 60), { x: 300, y: 60 }, { walls, furniture: [], openings: [high] });
    check('a low unit may stand under a window', near(p, 300, 35, 0), p);
    p = wallPlace(item('kitchen_larder', 300, 60), { x: 300, y: 60 }, { walls, furniture: [], openings: [high] });
    check('a tall one may not', Math.abs(p.position.x - 300) >= 50 + CATALOG_BY_TYPE.kitchen_larder.width / 2 - 1, p);
    const base = item('kitchen_base_cabinet', 300, 35, 0, 'a');
    p = put('kitchen_sink', 350, 50, [base]);
    check('a kitchen unit closes the gap to the one beside it', near(p, 300 + base.width / 2 + CATALOG_BY_TYPE.kitchen_sink.width / 2, 5 + CATALOG_BY_TYPE.kitchen_sink.depth / 2, 0), p);
    p = put('kitchen_sink', 310, 50, [base]);
    check('...and one put on top of another goes next to it', Math.abs(p.position.x - 300) >= (base.width + CATALOG_BY_TYPE.kitchen_sink.width) / 2 - 1, p);
    p = put('wall_cabinet', 312, 40, [base], { elevation: 120 });
    check('a wall cabinet lines up with the unit below', near(p, 300, 5 + CATALOG_BY_TYPE.wall_cabinet.depth / 2, 0), p);
    const C = CATALOG_BY_TYPE.kitchen_corner_cabinet;
    for (const [x, y, turn] of [[80, 80, 0], [520, 80, 90], [520, 420, 180], [80, 420, 270]]) {
      p = put('kitchen_corner_cabinet', x, y);
      const cx = x < 300 ? 5 + C.width / 2 : 595 - C.width / 2, cy = y < 250 ? 5 + C.width / 2 : 495 - C.width / 2;
      check(`a corner unit fits the corner at ${x}/${y}`, near(p, cx, cy, turn), p);
      const d = go(item('kitchen_corner_cabinet', 300, 250), cx + 6, cy + 6);
      check('...dragged there as well', near(d, cx, cy, turn), d);
    }
    const bed = item('bed_double', 300, 5 + CATALOG_BY_TYPE.bed_double.depth / 2, 0, 'bed');
    p = put('nightstand', 300 + bed.width / 2 + 45, 40, [bed]);
    check('a nightstand stands right beside the bed', near(p, 300 + bed.width / 2 + CATALOG_BY_TYPE.nightstand.width / 2, 5 + CATALOG_BY_TYPE.nightstand.depth / 2, 0), p);
    p = put('wardrobe', 300, 5, [], {}, walls[0]);
    check('tapping the wall itself works', near(p, 300, 5 + W.depth / 2, 0), p);
    const d = go(item('wardrobe', 300, 250, 90), 300, 5 + W.width / 2 + 20);
    check('dragging a cupboard close to a wall turns its back to it', near(d, 300, 5 + W.depth / 2, 0), d);
    // The room planner uses the same rules, but never leaves the room.
    const room = { id: 'r', name: 'Room', points: [{ x: 0, y: 0 }, { x: 600, y: 0 }, { x: 600, y: 500 }, { x: 0, y: 500 }] };
    const geom = { rooms: [room], walls, openings: [], furniture: [], background: null };
    p = settlePiece(geom, item('wardrobe', 540, 250, 0, 'new'), { x: 540, y: 250 }, { fresh: true });
    check('room planner: a new wardrobe turns to its wall', near(p, 595 - W.depth / 2, 250, 90), p);
    p = settlePiece(geom, item('coffee_table', 300, 250, 0, 'new'), { x: 300, y: 250 }, { fresh: true });
    check('room planner: a table in the open keeps its turn', p.rotation === 0 && Math.abs(p.position.x - 300) < 6, p);
    // Dragged, it lands exactly where the main plan puts it, wherever that is
    // inside the room: over the floor, along the walls, at the table.
    const about = [item('dining_table', 300, 250, 0, 'table'), item('sofa', 300, 440, 180, 'sofa'), item('bookshelf', 80, 20, 0, 'shelf')];
    const furnished = { ...geom, furniture: about };
    let differs = 0, tried = 0;
    for (const type of ['dining_chair', 'wardrobe', 'coffee_table', 'floor_lamp', 'sofa', 'rug']) for (const turn of [0, 90])
      for (let x = 90; x <= 510; x += 7) for (let y = 90; y <= 410; y += 7) {
        const one = item(type, 200, 150, turn, 'one');
        const main = snapFurniture(one, { x, y }, { walls, furniture: about }, 16), here = settlePiece(furnished, one, { x, y }, { tol: 16 });
        const half = Math.max(one.width, one.depth) / 2 + 5;
        const m = main.position; // clear of the walls or flush on one: inside either way
        if (main.key.includes('wall') || (m.x > half && m.x < 600 - half && m.y > half && m.y < 500 - half)) {
          tried++;
          if (!here || Math.abs(here.position.x - m.x) > 0.02 || Math.abs(here.position.y - m.y) > 0.02 || here.rotation !== main.rotation) differs++;
        }
      }
    check(`room planner: ${tried} drags land where the main plan puts them`, tried > 5000 && differs === 0, { tried, differs });
    p = settlePiece(geom, item('coffee_table', 300, 250), { x: 900, y: 250 });
    check('room planner: a piece dragged out of the room stops at the wall', Math.abs(p.position.x - (595 - CATALOG_BY_TYPE.coffee_table.width / 2)) < 0.02 && p.position.y === 250, p);
  }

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
