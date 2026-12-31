// Pieces with moving parts: a screen that rolls up, a sofa that folds out.
//
//   node tests/motion.mjs
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { removeAtExit } from './temp-dir.mjs';

const dir = mkdtempSync(join(tmpdir(), 'hd-motion-'));
removeAtExit(dir);
const outfile = join(dir, 'motion.mjs');
await build({
  stdin: { contents: `export * from './src/lib/motion'; export { movePiece } from './src/lib/usePieceMotion'; export { pickModel } from './src/lib/swapPick'; export { swapPiece, swapKind } from './src/lib/swap'; export { styleKind } from './src/lib/restyle';
    export { placePiece } from './src/lib/furnitureSnap'; export { cleanMotion } from './src/lib/remoteCatalog'; export { topPicture } from './src/lib/topPicture'; export { CATALOG_BY_TYPE } from './src/data/furnitureCatalog'; export { useDesign, planHooks } from './src/store/designStore';`, resolveDir: process.cwd() },
  define: { 'import.meta.env': '{"BASE_URL":"/"}' }, bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'error',
  loader: { '.png': 'dataurl', '.webp': 'dataurl', '.svg': 'dataurl' },
});
const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), key: () => null, length: 0 };
const m = await import(pathToFileURL(outfile).href);
const C = m.CATALOG_BY_TYPE;

// The online list: how a model moves comes with it, and nothing else gets in.
const at = 'https://models.test/catalog/v1/catalog.json';
const source = { name: 'x', url: 'https://homedesignerapp.com/', license: 'Original' };
const bed = { does: 'bed', seconds: 3.5, reach: 44, topUrl: 'https://models.test/m/open.webp', parts: [
  { node: 'Seat_slide', property: 'position.z', from: 0, to: 0.44, start: 0, end: 1.65 },
  { node: 'Back_hinge', property: 'rotation.x', from: 1.396, to: 0, start: 1.65, end: 3.5 },
] };
const entry = (type, shape, width, depth, height, motion, more) => ({ type, name: 'Thing', category: 'Living', width, depth, height, color: '#888888', shape, icon: 'x', ...more,
  model: { url: `https://models.test/m/${type}.glb`, fit: 'stretch', topUrl: 'https://models.test/m/top.webp', source, motion } });
const read = (motion) => m.cleanMotion(motion, new URL(at));
assert.deepEqual(read(bed), bed);
assert.equal(read({ does: 'fly', seconds: 3, clip: 'x' }), undefined, 'only what the app has a button for');
assert.equal(read({ does: 'screen', seconds: 3 }), undefined, 'nothing that moves');
assert.equal(read({ ...bed, parts: [{ ...bed.parts[0], property: 'scale.x' }] }), undefined);
assert.equal(read({ ...bed, topUrl: 'https://elsewhere.test/open.webp' }).topUrl, undefined);

C.sleeper = { ...entry('sleeper', 'sofa', 229, 107, 106, bed), cloud: true };
C.screen = { ...entry('screen', 'hung', 211, 14, 201, { does: 'screen', seconds: 3.5, clip: 'up' }, { back: true }), cloud: true };
const piece = (type, x, y, rotation = 0, more) => ({ id: `${type}-${x}-${y}`, type, name: type, position: { x, y }, rotation, width: C[type].width, depth: C[type].depth, height: C[type].height, color: '#888888', ...more });
const wall = (id, x1, y1, x2, y2) => ({ id, start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 12, height: 270, color: '#ffffff' });
const back = (f) => { const a = (f.rotation * Math.PI) / 180; return [f.position.x + Math.sin(a) * f.depth / 2, f.position.y - Math.cos(a) * f.depth / 2].map((v) => +v.toFixed(3)); };

// Open and shut again, turned any way, at any size: its back never leaves the wall.
for (const rotation of [0, 90, 180, 270, 33]) for (const k of [1, 1.3]) {
  const shut = piece('sleeper', 300, 200, rotation, { depth: 107 * k });
  const open = m.posed(shut, 1);
  assert.ok(Math.abs(open.depth - 151 * k) < 1e-3 && open.pose === 1);
  assert.deepEqual(back(open), back(shut));
  const again = m.posed(open, 0);
  assert.ok(!('pose' in again) && Math.abs(again.depth - shut.depth) < 1e-3 && Math.hypot(again.position.x - 300, again.position.y - 200) < 1e-3);
  // The seat comes forward first, then the back goes down: from halfway on it needs its whole room.
  assert.ok(Math.abs(m.posed(shut, 0.5).depth - 151 * k) < 1e-3);
  assert.ok(m.posed(shut, 0.2).depth > shut.depth && m.posed(shut, 0.2).depth < open.depth);
}
assert.equal(m.partAt(bed.parts[0], 0, 3.5), 0);
assert.equal(m.partAt(bed.parts[0], 1, 3.5), 0.44);
assert.equal(m.partAt(bed.parts[1], 0.4, 3.5), 1.396, 'the back waits for the seat');
assert.equal(m.partAt(bed.parts[1], 1, 3.5), 0);
const up = m.posed(piece('screen', 100, 13), 1);
assert.deepEqual([up.depth, up.position.x, up.position.y], [14, 100, 13], 'a screen takes no floor');
assert.equal(m.posed(piece('sofa', 0, 0), 1).pose, undefined, 'other pieces have nothing to move');
assert.equal(m.topPicture('sleeper', 1), bed.topUrl);
assert.equal(m.topPicture('sleeper'), 'https://models.test/m/top.webp');

// What stands in the way.
const sofa = piece('sleeper', 300, 60);
const table = piece('coffee_table', 300, 150), rug = piece('rug', 300, 150), beside = piece('coffee_table', 520, 150), lamp = piece('pendant', 300, 150);
assert.deepEqual(m.inTheWay(sofa, 1, [], [sofa, table, rug, beside, lamp]).pieces.map((f) => f.id), [table.id]);
assert.equal(m.inTheWay(sofa, 1, [wall('w', 0, 140, 600, 140)], []).wall, true);
assert.equal(m.inTheWay(sofa, 1, [wall('w', 0, 175, 600, 175), wall('b', 0, 0, 600, 0)], []).wall, false);
assert.deepEqual(m.inTheWay(m.posed(sofa, 1), 0, [wall('w', 0, 140, 600, 140)], [table]), { wall: false, pieces: [] }, 'folding up is always possible');

// In the plan: one step to undo, one piece at a time, kept by saving.
const st = () => m.useDesign.getState();
const two = piece('sleeper', 900, 60);
m.useDesign.setState({ walls: [], rooms: [], openings: [], furniture: [sofa, two], _past: [], _future: [] });
assert.equal(m.movePiece(sofa.id, 1), true);
assert.deepEqual(st().furniture.map((f) => f.pose), [1, undefined]);
assert.equal(st()._past.length, 1);
assert.equal(JSON.parse(JSON.stringify(st().furniture[0])).pose, 1);
st().undo();
assert.deepEqual(st().furniture[0], sofa);
m.useDesign.setState({ walls: [wall('w', 0, 140, 600, 140)] });
assert.equal(m.movePiece(sofa.id, 1), false, 'not through a wall');
assert.equal(st().furniture[0].pose, undefined);
// Playing with it is none of the free changes; moving the whole sofa is one.
m.useDesign.setState({ walls: [] });
let changes = 0;
m.planHooks.edited = () => { changes++; };
assert.ok(m.movePiece(sofa.id, 1) && m.movePiece(sofa.id, 0));
assert.equal(changes, 0);
st().updateFurniture(sofa.id, { position: { x: 310, y: 300 } });
assert.equal(changes, 1);
m.planHooks.edited = () => {};

// Another model in its place starts from the sofa, not from the bed; a bed someone opened stays through a style change.
const swapped = m.swapPiece(m.posed(sofa, 1), 'sofa', []);
assert.ok(!('pose' in swapped) && back(swapped)[1] === back(sofa)[1]);
assert.equal(m.styleKind(sofa), 'sofa');
assert.equal(m.styleKind(m.posed(sofa, 1)), null);
assert.equal(m.swapKind(C.screen), null);

// A move between two picks in the swap row stays.
m.useDesign.setState({ walls: [], furniture: [piece('sofa', 300, 300)], _past: [], _future: [] });
const id = st().furniture[0].id;
let mark = m.pickModel([id], 'sofa_leather', 'sofa', null);
st().updateFurniture(id, { position: { x: 500, y: 300 } });
mark = m.pickModel([id], 'sofa_leather', 'sofa', mark);
mark = m.pickModel([id], 'sofa_loveseat', 'sofa', mark);
assert.deepEqual([st().furniture[0].type, Math.round(st().furniture[0].position.x)], ['sofa_loveseat', 500]);
m.pickModel([id], 'sofa_bed', 'sofa', mark);
st().undo();
assert.equal(st().furniture[0].type, 'sofa_leather', 'the row is still one step');

// A new screen goes to the wall the couch looks at.
const walls = [wall('n', 0, 0, 600, 0), wall('s', 0, 500, 600, 500), wall('w', 0, 0, 0, 500), wall('e', 600, 0, 600, 500)];
const couch = piece('sofa', 300, 430, 180);
const hung = m.placePiece(piece('screen', 300, 60), { x: 300, y: 60 }, { walls, furniture: [couch], openings: [] });
assert.deepEqual([hung.rotation, Math.round(hung.position.y)], [0, 13]);

// On a walk.
const none = () => false, scr = piece('screen', 300, 13);
assert.equal(m.pieceInReach(3, 3, 0, -1, [scr, couch], none)?.id, scr.id, 'a screen is worked from the couch');
assert.equal(m.pieceInReach(3, 3, 0, 1, [scr], none), null, 'not behind your back');
assert.equal(m.pieceInReach(3, 3, 0, -1, [scr], () => true), null, 'not through a wall');
assert.equal(m.pieceInReach(3, 5, 0, -1, [sofa], none), null, 'a sofa from close by');
console.log('Pieces with moving parts: all good');
