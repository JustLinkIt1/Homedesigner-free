// The AI assistant's whole-home engine (src/lib/aiHome.ts), one room's style
// (src/lib/restyle.ts) and the pictures on the way there (src/lib/homeChange.ts).
//
//   node tests/ai-home.mjs
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';

const out = new URL('./.ai-home.tmp.mjs', import.meta.url);
const { outputFiles } = await build({
  stdin: {
    contents: "export * from './aiHome'; export * from './homeChange'; export { assistantOf } from './aiTalk'; export { restyleRoom } from './restyle'; export { HOME_STYLES } from '../data/homeStyles'; export { SAMPLES } from '../data/samples'; export { pointInPolygon, polygonArea } from './geometry';",
    resolveDir: 'src/lib', loader: 'ts',
  },
  bundle: true, format: 'esm', platform: 'node', write: false, define: { 'import.meta.env': '{"BASE_URL":"/"}', __APP_VERSION__: '"test"' },
});
writeFileSync(out, outputFiles[0].text);
const A = await import(out.href).finally(() => rmSync(out, { force: true }));

let passed = 0;
const check = (name, run) => { run(); passed += 1; console.log(`ok - ${name}`); };
const geomOf = (s) => ({ walls: s.walls, rooms: s.rooms, openings: s.openings, furniture: s.furniture, background: null });
const samples = A.SAMPLES.map((s) => s.build());
const withFloors = samples.filter((s) => s.floorGeom && s.floors?.length);
const one = withFloors.find((s) => s.floors.length === 1) ?? samples.find((s) => s.rooms?.length > 4);
const home = () => structuredClone(one.floorGeom
  ? { floors: one.floors, floorGeom: one.floorGeom, activeFloorId: one.activeFloorId }
  : { floors: [{ id: 'g', name: 'Ground floor', elevation: 0, wallHeight: 270 }], floorGeom: { g: geomOf(one) }, activeFloorId: 'g' });
const here = (h) => h.floorGeom[h.activeFloorId];
const run = (h, ops, o = {}) => A.applyHome(h, { ops, storeys: [] }, { allowPro: true, ...o });

check('the home that goes in is never changed', () => {
  const h = home(), before = JSON.stringify(h);
  run(h, [{ op: 'copy_storey', where: 'above', name: 'Upper floor' }, { op: 'home_style', style: 'art-deco' }, { op: 'remove_storey', storey: h.floors[0].name }]);
  assert.equal(JSON.stringify(h), before);
});
check('a copied storey stands on top, with its own ids and no front door', () => {
  const h = home(), { home: next, changed } = run(h, [{ op: 'copy_storey', where: 'above', name: 'First floor' }]);
  assert.ok(changed); assert.equal(next.floors.length, h.floors.length + 1);
  const up = next.floors.find((f) => f.name === 'First floor'), base = h.floors.find((f) => f.id === h.activeFloorId);
  assert.ok(up.elevation > base.elevation);
  const ids = new Set(here(h).walls.map((w) => w.id));
  assert.ok(next.floorGeom[up.id].walls.length && next.floorGeom[up.id].walls.every((w) => !ids.has(w.id)));
  assert.ok(next.floorGeom[up.id].openings.every((o) => !/^(front|garage)/.test(o.style ?? '') && next.floorGeom[up.id].walls.some((w) => w.id === o.wallId)));
});
check('storeys are renamed and taken away, but never the last one', () => {
  const two = run(home(), [{ op: 'copy_storey', where: 'above', name: 'First floor' }]).home;
  const named = run(two, [{ op: 'rename_storey', storey: 'First floor', name: 'Attic' }]).home;
  assert.ok(named.floors.some((f) => f.name === 'Attic'));
  assert.equal(run(named, [{ op: 'remove_storey', storey: 'Attic' }]).home.floors.length, named.floors.length - 1);
  const h = home(); const last = run({ ...h, floors: [h.floors[0]], floorGeom: { [h.floors[0].id]: h.floorGeom[h.floors[0].id] }, activeFloorId: h.floors[0].id }, [{ op: 'remove_storey', storey: h.floors[0].name }]);
  assert.equal(last.changed, false); assert.equal(last.results[0].ok, false);
});
check('a storey that does not exist is refused by name, and nothing changes', () => {
  const r = run(home(), [{ op: 'remove_storey', storey: 'Wine cellar' }]);
  assert.equal(r.changed, false); assert.match(r.results[0].message, /Wine cellar/);
});
check('a bigger sofa finds its place, and a failed second try never takes the old one away', () => {
  const room = { id: 'r', name: 'Living room', color: '#ccc', points: [{ x: 0, y: 0 }, { x: 530, y: 0 }, { x: 530, y: 360 }, { x: 0, y: 360 }] };
  const wall = (id, a, b) => ({ id, start: a, end: b, thickness: 10, height: 270, color: '#fff' });
  const P = room.points, walls = P.map((p, i) => wall(`w${i}`, p, P[(i + 1) % 4]));
  const piece = (id, type, x, y, rotation, width, depth) => ({ id, type, name: type, position: { x, y }, rotation, width, depth, height: 80, color: '#888' });
  const h = { floors: [{ id: 'g', name: 'Ground floor', elevation: 0, wallHeight: 270 }], activeFloorId: 'g', floorGeom: { g: { walls, rooms: [room], openings: [], background: null,
    furniture: [piece('s', 'sofa', 130, 307, 180, 200, 90), piece('c', 'coffee_table', 130, 190, 0, 110, 60), piece('p', 'plant', 30, 200, 0, 40, 40)] } } };
  const swap = { ops: [{ op: 'swap_furniture', item: 'sofa', to: 'sofa_sectional_l' }], storeys: [] }, r = A.applyAnswers(h, [swap], { allowPro: true });
  assert.deepEqual(r.refused, []); const f = here(r.home).furniture, s = f.find((x) => x.id === 's');
  assert.equal(s.type, 'sofa_sectional_l'); assert.equal(f.length, 3);
  const box = (x) => [x.position.x - x.width / 2, x.position.y - x.depth / 2, x.position.x + x.width / 2, x.position.y + x.depth / 2], b = box(s);
  assert.ok(b[0] >= 0 && b[1] >= 0 && b[2] <= 530 && b[3] <= 360, `${b}`);
  for (const o of f) if (o !== s) { const c = box(o); assert.ok(c[0] >= b[2] - 12 || c[2] <= b[0] + 12 || c[1] >= b[3] - 12 || c[3] <= b[1] + 12, o.id); }
  const bad = { ops: [{ op: 'remove_furniture', item: 'sofa' }, { op: 'remove_storey', storey: 'Wine cellar' }], storeys: [] };
  const kept = A.applyAnswers(h, [{ ops: [{ op: 'remove_storey', storey: 'Wine cellar' }], storeys: [] }, bad], { allowPro: true });
  assert.equal(here(kept.home).furniture.length, 3); assert.equal(kept.refused.length, 1);
});
check('a home from a chat is greeted with the right name, by the link the plugin really sends', () => {
  assert.deepEqual(['chatgpt-plugin', 'chatgpt', 'claude', 'gemini', 'web-chat', 'reddit', null].map(A.assistantOf), ['ChatGPT', 'ChatGPT', 'Claude', 'Gemini', null, null, null]);
});
check('the whole house is resized', () => {
  const h = home(), f = A.homeFrame(h), r = run(h, [{ op: 'resize_home', width: Math.round(f.width * 1.2), depth: null }]);
  const g = A.homeFrame(r.home); assert.ok(Math.abs(g.width - f.width * 1.2) < 4, `${g.width}`); assert.ok(Math.abs(g.depth - f.depth) < 4);
  assert.equal(run(h, [{ op: 'resize_home', width: 20, depth: 20 }]).changed, false);
});
check('without Pro an extra storey and a style are only tried', () => {
  assert.equal(run(home(), [{ op: 'copy_storey', where: 'above' }], { allowPro: false }).needsPro, 'storey');
  assert.equal(run(home(), [{ op: 'home_style', style: A.HOME_STYLES[0].id }], { allowPro: false }).needsPro, 'style');
  assert.equal(run(home(), [{ op: 'rename_storey', name: 'Level 0' }], { allowPro: false }).needsPro, null);
});
check('the home in words names every storey, and stays within its length', () => {
  const two = run(home(), [{ op: 'copy_storey', where: 'above', name: 'First floor' }]).home, text = A.describeHome(two, 7000);
  assert.ok(text && text.length <= 7000); for (const f of two.floors) assert.ok(text.includes(f.name), f.name);
  assert.equal(A.describeHome(two, 200), null);
});

check('a style for one room leaves every other room alone', () => {
  const h = home(), g = here(h);
  const room = g.rooms.filter((r) => !r.outdoor).sort((a, b) => Math.abs(A.polygonArea(b.points)) - Math.abs(A.polygonArea(a.points)))[0];
  for (const style of A.HOME_STYLES) {
    const next = A.restyleRoom(g, room, style);
    assert.deepEqual(next.rooms.filter((r) => r.id !== room.id), g.rooms.filter((r) => r.id !== room.id), style.id);
    const outside = (x) => x.furniture.filter((f) => !A.pointInPolygon(f.position, room.points));
    assert.deepEqual(outside(next), outside(g), style.id);
    assert.deepEqual(next.openings, g.openings);
    assert.ok(next.walls.every((w, i) => w.start === g.walls[i].start || JSON.stringify([w.start, w.end]) === JSON.stringify([g.walls[i].start, g.walls[i].end])));
  }
});

check('the pictures on the way end exactly at the new plan', () => {
  const g = geomOf({ ...here(home()) });
  const next = structuredClone(g); next.walls[0].end.x += 60; next.furniture = next.furniture.slice(1).map((f, i) => (i ? f : { ...f, position: { x: f.position.x + 80, y: f.position.y } }));
  const c = A.homeChange(g, next); assert.ok(c.total > 0 && c.ids.size >= 1);
  const end = A.changeFrame(g, next, c, c.total + 1);
  assert.deepEqual(end.walls, next.walls); assert.deepEqual(end.furniture.map((f) => f.id).sort(), next.furniture.map((f) => f.id).sort());
  const half = A.changeFrame(g, next, c, c.pieceStart / 2 || 200).walls[0];
  assert.ok(half.end.x >= g.walls[0].end.x - 0.01 && half.end.x <= next.walls[0].end.x + 0.01);
  for (let t = 0; t <= c.total; t += 97) for (const w of A.changeFrame(g, next, c, t).walls) assert.ok([w.start.x, w.start.y, w.end.x, w.end.y].every(Number.isFinite));
});
check('nothing changed, nothing to play', () => { const g = geomOf(here(home())); assert.equal(A.homeChange(g, structuredClone(g)).ids.size, 0); });
console.log(`AI home: ${passed} checks passed`);
