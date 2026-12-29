// Walking space (lib/walkway.ts), the check after every AI placement
// (lib/placement.ts) and chairs around a table (lib/seating.ts). No browser.
//
//   node tests/flow-and-seating.mjs
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { removeAtExit } from './temp-dir.mjs';

const dir = mkdtempSync(join(tmpdir(), 'hd-flow-')); removeAtExit(dir);
const { outputFiles } = await build({
  stdin: { contents: "export * from './src/lib/walkway'; export * from './src/lib/placement'; export * from './src/lib/seating'; export { checkPlan } from './src/lib/planCheck'; export { applyPlanOps, describePlan } from './src/lib/planChat'; export { CATALOG_BY_TYPE } from './src/data/furnitureCatalog'; export { SAMPLES } from './src/data/samples';", resolveDir: process.cwd(), loader: 'ts' },
  bundle: true, format: 'esm', platform: 'node', write: false, define: { 'import.meta.env': '{"BASE_URL":"/"}' },
});
const file = join(dir, 'flow.mjs'); writeFileSync(file, outputFiles[0].text);
const { waysBudget, cutOff, tidyPlacement, chairsAround, seatsAt, seatsFor, isDiningTable, checkPlan, applyPlanOps, describePlan, CATALOG_BY_TYPE, SAMPLES } = await import(pathToFileURL(file).href);

// The checks below are about what it finds, not how fast: no time limit on a slow machine.
const phoneBudget = waysBudget.ms; waysBudget.ms = Infinity;
let passed = 0;
const check = (name, run) => { run(); passed++; console.log(`ok - ${name}`); };
const item = (type, x, y, rotation = 0, id = type) => {
  const e = CATALOG_BY_TYPE[type]; assert.ok(e, type);
  return { id, type, name: e.name, position: { x, y }, rotation, width: e.width, depth: e.depth, height: e.height, color: e.color };
};
const wall = (id, x1, y1, x2, y2) => ({ id, start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 10, height: 270, color: '#fff' });
const room = (id, name, x0, y0, x1, y1) => ({ id, name, points: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }] });
const door = (id, wallId, offset) => ({ id, wallId, offset, type: 'door', width: 90, height: 205, sillHeight: 0 });
// Two rooms, 5 x 4 m and 4 x 4 m, with a door between them and one to the outside.
const home = (...furniture) => ({
  walls: [wall('n', 0, 0, 900, 0), wall('e', 900, 0, 900, 400), wall('s', 900, 400, 0, 400), wall('w', 0, 400, 0, 0), wall('m', 500, 0, 500, 400)],
  rooms: [room('a', 'Living', 0, 0, 500, 400), room('b', 'Bedroom', 500, 0, 900, 400)],
  openings: [door('front', 's', 0.8), door('inner', 'm', 0.5)], furniture,
});
const turned = (f) => Math.abs(((f % 360) + 360) % 360);

check('an empty home and a sensibly furnished one are free to walk through', () => {
  assert.deepEqual(cutOff(home()), { rooms: [], furniture: [] });
  assert.deepEqual(cutOff(home(item('sofa', 250, 55), item('bed_double', 780, 110))), { rooms: [], furniture: [] });
});
check('a row of furniture across a room cuts off the room behind it, and Check plan says so', () => {
  const p = home(item('bookshelf', 640, 60, 90, 'b1'), item('bookshelf', 640, 160, 90, 'b2'), item('bookshelf', 640, 250, 90, 'b3'), item('bookshelf', 640, 345, 90, 'b4'), item('bed_double', 790, 110));
  const cut = cutOff(p);
  assert.ok(cut.furniture.includes('bed_double'), JSON.stringify(cut));
  assert.ok(checkPlan(p).some((f) => f.code === 'no_way_to' && f.target.id === 'bed_double'));
});
check('rugs, lamps on the ceiling and chairs are never in the way', () => {
  const p = home(item('rug', 560, 200), item('pendant', 560, 200), item('dining_chair', 560, 200));
  assert.deepEqual(cutOff(p), { rooms: [], furniture: [] });
});
check('every bundled sample can be walked through', () => {
  for (const s of SAMPLES) {
    const d = s.build ? s.build() : s.data ?? s;
    for (const g of Object.values(d.floorGeom ?? { x: d })) if (g.rooms) assert.deepEqual(cutOff(g), { rooms: [], furniture: [] }, s.id);
  }
});
check('a piece placed in front of the only way through is moved aside', () => {
  const before = home(), wrong = item('wardrobe', 545, 200, 90);
  const { plan, slid } = tidyPlacement(before, { ...before, furniture: [wrong] });
  assert.deepEqual(cutOff(plan), { rooms: [], furniture: [] });
  assert.equal(checkPlan(plan).length, 0); assert.deepEqual(slid, ['wardrobe']);
});
check('six chairs stand evenly around a table and face it', () => {
  const table = item('dining_table', 250, 200, 0, 't');
  const { furniture, placed } = chairsAround(home(table), 't', 6);
  const chairs = furniture.filter((f) => f.id !== 't');
  assert.equal(placed, 6); assert.equal(chairs.length, 6);
  const at = (x, y) => chairs.filter((c) => Math.sign(Math.round(c.position.x - 250)) === x && Math.sign(Math.round(c.position.y - 200)) === y);
  assert.equal(chairs.filter((c) => c.position.y < 155).length, 2); assert.equal(chairs.filter((c) => c.position.y > 245).length, 2);
  assert.equal(at(-1, 0).length, 1); assert.equal(at(1, 0).length, 1);
  assert.ok(chairs.filter((c) => c.position.y < 155).every((c) => turned(c.rotation) === 0));
  assert.ok(chairs.filter((c) => c.position.y > 245).every((c) => turned(c.rotation) === 180));
});
check('a turned table and a round one get theirs too', () => {
  for (const [table, n] of [[item('dining_table', 250, 200, 90, 't'), 4], [item('round_dining_table', 250, 200, 0, 't'), 5]]) {
    const { furniture, placed } = chairsAround(home(table), 't', n);
    assert.equal(placed, n);
    const chairs = furniture.filter((f) => f.id !== 't');
    assert.equal(seatsAt(furniture, table).length, n);
    for (const c of chairs) { // its front (+y when not turned) looks at the table
      const a = (c.rotation * Math.PI) / 180, dx = table.position.x - c.position.x, dy = table.position.y - c.position.y;
      assert.ok(-Math.sin(a) * dx + Math.cos(a) * dy > 0);
    }
  }
});
check('a table against the wall gets its chairs on the free sides', () => {
  const table = item('dining_table', 250, 51, 0, 't');
  const { furniture, placed } = chairsAround(home(table), 't', 4);
  assert.ok(placed >= 3); assert.ok(furniture.every((f) => f.position.y > 5));
});
check('asking again changes the number instead of piling chairs up, and keeps their kind', () => {
  const table = item('dining_table', 250, 200, 0, 't');
  let plan = home(table, item('wooden_dining_chair', 250, 128, 0, 'mine'));
  plan = { ...plan, furniture: chairsAround(plan, 't', 6).furniture };
  assert.equal(plan.furniture.length, 7); assert.ok(plan.furniture.slice(1).every((f) => f.type === 'wooden_dining_chair'));
  assert.equal(chairsAround(plan, 't', 2).furniture.length, 3); assert.equal(chairsAround(plan, 't', 0).furniture.length, 1);
  assert.equal(chairsAround(plan, 't', 40).placed, seatsFor(table));
});
check('desks, coffee tables and islands are not dining tables', () => {
  for (const type of ['desk', 'coffee_table', 'side_table', 'island']) assert.equal(isDiningTable(item(type, 0, 0)), false, type);
});
check('the assistant sets a new table with chairs in one answer', () => {
  const { plan, results } = applyPlanOps(home(), [{ op: 'place_furniture', item: 'dining_table', x: 250, y: 200 }, { op: 'chairs_around', count: 6 }], { allowPro: false });
  assert.ok(results.every((r) => r.ok), JSON.stringify(results)); assert.equal(plan.furniture.filter((f) => f.type === 'dining_chair').length, 6);
});
check('and says so when there is no table', () => {
  const { results } = applyPlanOps(home(), [{ op: 'chairs_around', count: 4 }], { allowPro: false });
  assert.equal(results[0].ok, false);
});
check('a table that moves takes its chairs along, and the same chairs', () => {
  const plan = home(item('dining_table', 150, 120, 0, 't'));
  plan.furniture = chairsAround(plan, 't', 4).furniture;
  const ids = plan.furniture.filter((f) => f.type === 'dining_chair').map((f) => f.id).sort();
  for (const ops of [[{ op: 'place_furniture', item: 'dining_table 1', x: 330, y: 270, rotation: 90 }], [{ op: 'place_furniture', item: 'dining_table 1', x: 330, y: 270 }, { op: 'chairs_around', item: 'dining_table 1', count: 4 }]]) {
    const { plan: next } = applyPlanOps(plan, ops, { allowPro: false });
    const table = next.furniture.find((f) => f.id === 't'), chairs = next.furniture.filter((f) => f.type === 'dining_chair');
    assert.ok(table.position.x > 250, 'the table moved');
    assert.equal(chairs.length, 4);
    assert.equal(seatsAt(next.furniture, table).length, 4);
    if (ops.length === 1) assert.deepEqual(chairs.map((f) => f.id).sort(), ids);
  }
});
check('the assistant is told where each window is', () => {
  const plan = home(); plan.openings.push({ id: 'w', wallId: plan.walls[0].id, offset: 0.3, type: 'window', width: 120, height: 120, sillHeight: 90 });
  assert.match(describePlan(plan), /window 1 \(1\.2 m[^@)]* @\d+,\d+\)/);
});
check('in a small bedroom both the bed and the wardrobe can be used', () => {
  for (const [w, d] of [[300, 320], [320, 340], [390, 340], [330, 300], [350, 350]]) {
    const plan = { walls: [wall('n', 0, 0, w, 0), wall('e', w, 0, w, d), wall('s', w, d, 0, d), wall('o', 0, d, 0, 0)], rooms: [room('r', 'Bedroom', 0, 0, w, d)], openings: [door('d', 's', 0.8)], furniture: [] };
    const { plan: next } = applyPlanOps(plan, [{ op: 'furnish_room', room: 'Bedroom', style: 'bedroom' }], { allowPro: false });
    const types = next.furniture.map((f) => f.type);
    assert.ok(types.some((t) => t.startsWith('bed_')) && types.some((t) => /wardrobe/.test(t)), `${w}x${d}: ${types}`);
    assert.deepEqual(cutOff(next), { rooms: [], furniture: [] }, `${w}x${d}`);
  }
});
check('"dining_table" beside chairs for "dining_table 1" is that table, not a second one', () => {
  const plan = home(item('dining_table', 150, 120, 0, 't'));
  const { plan: next } = applyPlanOps(plan, [{ op: 'place_furniture', item: 'dining_table', x: 250, y: 200 }, { op: 'chairs_around', item: 'dining_table 1', count: 6 }], { allowPro: false });
  assert.equal(next.furniture.filter(isDiningTable).length, 1);
  assert.equal(next.furniture.filter((f) => f.type === 'dining_chair').length, 6);
});
check('fewer chairs than asked for is said, never passed over', () => {
  const plan = home(item('dining_table', 250, 200, 0, 't'));
  const { results } = applyPlanOps(plan, [{ op: 'chairs_around', item: 'dining_table 1', count: 12 }], { allowPro: false });
  assert.ok(results.some((r) => r.ok) && results.some((r) => !r.ok && /^Only \d+ chairs fit/.test(r.message)));
});
// A living room with an opening in every wall, as in the first home the public chat drew (29 Dec 2026).
const open = (id, wallId, offset, width = 150) => ({ ...door(id, wallId, offset), width, style: 'passage' });
const crossing = (...furniture) => ({
  walls: [wall('n', 0, 0, 430, 0), wall('e', 430, 0, 430, 340), wall('s', 430, 340, 0, 340), wall('w', 0, 340, 0, 0)], rooms: [room('r', 'Living room', 0, 0, 430, 340)],
  openings: [open('a', 'n', 0.5), open('b', 'e', 0.5), open('c', 'w', 0.5), { ...door('front', 's', 0.5), flipSwing: true }], furniture,
});
check('a living room with an opening in every wall still gets a sofa, and you can walk past it', () => {
  const { plan } = applyPlanOps(crossing(), [{ op: 'furnish_room', room: 'Living room', style: 'living' }], { allowPro: false });
  assert.ok(plan.furniture.some((f) => /^sofa/.test(f.type)), plan.furniture.map((f) => f.type).join());
  assert.deepEqual(cutOff(plan), { rooms: [], furniture: [] }); assert.equal(checkPlan(plan).length, 0);
});
// The side a door opens to: the south wall runs east to west, so its flipped leaf sweeps north, into the room.
const knocked = (p) => p.furniture.filter((f) => f.type === 'dining_chair' && Math.abs(f.position.x - 400) < 45 + 20 && f.position.y > 400 - 95 - 20);
const inward = () => { const p = home(); p.openings[0] = { ...p.openings[0], offset: 500 / 900, flipSwing: true }; p.openings.pop(); return p; };
check('a new table moves a little so that no chair stands where the front door swings', () => {
  const { plan, results } = applyPlanOps(inward(), [{ op: 'place_furniture', item: 'dining_table', x: 380, y: 230 }, { op: 'chairs_around', count: 6 }], { allowPro: false });
  assert.equal(plan.furniture.filter((f) => f.type === 'dining_chair').length, 6); assert.ok(results.every((r) => r.ok));
  assert.deepEqual(knocked(plan), []);
});
check('a table a person placed stays where it is when chairs are set', () => {
  const p = inward(); p.furniture = [item('dining_table', 380, 230, 0, 't')];
  const { furniture } = chairsAround(p, 't', 6);
  assert.deepEqual(furniture.find((f) => f.id === 't').position, { x: 380, y: 230 });
});
check('a new table that finds no place leaves no chairs behind, and says so once', () => {
  const p = home(); p.rooms = [room('r', 'Hall', 0, 0, 120, 400)]; p.walls[4] = wall('m', 120, 0, 120, 400); p.openings = [door('front', 's', 840 / 900)];
  const { plan, results } = applyPlanOps(p, [{ op: 'place_furniture', item: 'dining_table', x: 60, y: 200 }, { op: 'chairs_around', count: 4 }], { allowPro: false });
  assert.equal(plan.furniture.length, 0, plan.furniture.map((f) => f.type).join()); assert.ok(results.every((r) => !r.ok));
});
check('a dining room and an office are furnished with their chairs', () => {
  const plan = { walls: [wall('n', 0, 0, 400, 0), wall('e', 400, 0, 400, 380), wall('s', 400, 380, 0, 380), wall('o', 0, 380, 0, 0)], rooms: [room('r', 'Room', 0, 0, 400, 380)], openings: [door('d', 's', 0.85)], furniture: [] };
  for (const [style, chair, least] of [['dining', 'dining_chair', 4], ['office', 'office_chair', 1]]) {
    const { plan: next } = applyPlanOps(plan, [{ op: 'furnish_room', room: 'Room', style }], { allowPro: false });
    assert.ok(next.furniture.filter((f) => f.type === chair).length >= least, `${style}: ${next.furniture.map((f) => f.type)}`);
  }
});
check('a full home never holds the page up: the search for a way through stops in time', () => {
  waysBudget.ms = phoneBudget;
  assert.ok(phoneBudget <= 150);
  let tried = 0, worst = 0;
  for (const s of SAMPLES) {
    const d = s.build();
    for (const r of (d.rooms ?? []).slice(0, 4)) {
      const cx = r.points.reduce((n, p) => n + p.x, 0) / r.points.length, cy = r.points.reduce((n, p) => n + p.y, 0) / r.points.length;
      const extra = Array.from({ length: 20 }, (_, i) => item(i % 2 ? 'wardrobe' : 'bookshelf', cx + (i % 5) * 30 - 60, cy + Math.floor(i / 5) * 30 - 45, (i % 4) * 90, `x${i}`));
      const plan = { walls: d.walls, rooms: d.rooms, openings: d.openings ?? [], furniture: d.furniture ?? [] };
      const t = performance.now(); tidyPlacement(plan, { ...plan, furniture: [...plan.furniture, ...extra] }); worst = Math.max(worst, performance.now() - t);
      tried++;
    }
  }
  console.log(`   ${tried} rooms, longest ${Math.round(worst)} ms`);
  assert.ok(tried > 0 && worst < 4000, `longest ${worst} ms`);
});
console.log(`flow and seating: ${passed} checks passed`);
