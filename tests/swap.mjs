// Swapping a placed piece for another of its kind, chairs that take a place at a
// table, and choosing a table together with its chairs. No browser.
//
//   node tests/swap.mjs
import { build } from 'esbuild';
import { removeAtExit } from './temp-dir.mjs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

let fails = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : ` — ${JSON.stringify(detail)}`}`);
  if (!ok) fails++;
};
const dir = mkdtempSync(join(tmpdir(), 'hd-swap-'));
removeAtExit(dir);
const outfile = join(dir, 'swap.mjs');
await build({
  stdin: { contents: "export * from './src/lib/swap'; export * from './src/lib/furnitureSnap'; export * from './src/lib/seating'; export * from './src/lib/furniturePlacement'; export { CATALOG_BY_TYPE, FURNITURE_CATALOG } from './src/data/furnitureCatalog'; export { useDesign, planHooks } from './src/store/designStore';", resolveDir: process.cwd() },
  define: { 'import.meta.env': '{"BASE_URL":"/"}' }, bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'error', loader: { '.png': 'dataurl', '.webp': 'dataurl', '.svg': 'dataurl' },
});
const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), key: () => null, length: 0 };
const m = await import(pathToFileURL(outfile).href);
const { CATALOG_BY_TYPE: C, FURNITURE_CATALOG: ALL, swapChoices, swapKind, swapPiece, seatPlace, seatsAt, seatsFor, isDiningTable, isRoundTable, snapFurniture, useDesign } = m;
// Pieces from the online list, as the app registers them.
const cloud = (type, shape, category, width, depth, height, term) => (C[type] = { type, name: type, category, shape, width, depth, height, color: '#888888', icon: 'x', searchTerms: [term], cloud: true });
cloud('letter_bureau', 'table', 'Office', 116, 62, 103, 'desk');
cloud('hideaway_study', 'table', 'Living', 170, 65, 238, 'desk');
cloud('petal_bistro', 'table', 'Dining', 86, 86, 74, 'bistro table');
cloud('diningtable', 'table', 'Dining', 185, 152, 69, 'dining table');
cloud('harbour_task', 'chair', 'Office', 68, 72, 109, 'office chair');
const entries = [...ALL, ...Object.values(C).filter((e) => e.cloud)];
const item = (type, x, y, rotation = 0, id = type) => { const e = C[type]; return { id, type, name: e.name, position: { x, y }, rotation, width: e.width, depth: e.depth, height: e.height, color: e.color }; };
const wall = (id, x1, y1, x2, y2) => ({ id, start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 10, height: 270, color: '#fff' });
const walls = [wall('n', 0, 0, 700, 0), wall('e', 700, 0, 700, 600), wall('s', 700, 600, 0, 600), wall('w', 0, 600, 0, 0)];
const types = (t, pro = true) => swapChoices(t, entries, pro).map((e) => e.type);
const near = (p, x, y) => Math.abs(p.x - x) < 0.6 && Math.abs(p.y - y) < 0.6;

// --- what can be swapped for what ---
check('a sofa can become any other sofa, itself first', types('sofa')[0] === 'sofa' && types('sofa').includes('sofa_leather') && types('sofa').every((t) => C[t].shape === 'sofa'), types('sofa'));
check('a dining chair is offered dining chairs, no armchairs or stools', types('dining_chair').includes('rush_chair') && !types('dining_chair').some((t) => /arm|lounge|stool|office/.test(t)), types('dining_chair'));
check('a desk is not offered as a dining table', types('desk').includes('letter_bureau') && types('desk').includes('hideaway_study') && !types('dining_table').some((t) => /desk|bureau|study/.test(t)), types('desk'));
check('a kitchen unit keeps its own family', types('kitchen_base_cabinet').length > 2 && types('kitchen_base_cabinet').every((t) => !/wall|upper|tower|tall/.test(t)), types('kitchen_base_cabinet'));
check('stairs, doors, shapes and sockets have nothing to swap', ['stairs', 'door', 'shape_block', 'elec_socket'].every((t) => types(t).length === 0));
const free = swapChoices('sofa', entries, false).slice(1).map((e) => !!e.pro);
check('without Pro the free ones come first', free.indexOf(true) === -1 || !free.slice(free.indexOf(true)).includes(false), free);
const odd = ALL.filter((e) => { const k = swapKind(e); return k && e.category === 'Openings'; });
check('no door or window has a kind', odd.length === 0);

// --- the change itself ---
let s = swapPiece(item('sofa', 300, 5 + 45), 'sofa_leather', walls);
check('a sofa on a wall keeps its back on the wall', near(s.position, 300, 5 + 95 / 2) && s.type === 'sofa_leather' && s.width === 210, s);
s = swapPiece(item('sofa', 5 + 100, 5 + 45), 'sofa_sectional_l', walls);
check('a wider sofa in a corner does not go through the side wall', near(s.position, 5 + 140, 5 + 85), s.position);
s = swapPiece({ ...item('sofa', 655, 300, 90) }, 'modern_sofa', walls);
check('turned pieces too', s.rotation === 90 && near(s.position, 695 - 46, 300), s.position);
s = swapPiece(item('coffee_table', 300, 300), 'round_coffee_table', walls);
check('a coffee table keeps its middle', near(s.position, 300, 300));
s = swapPiece({ ...item('sofa', 300, 300), tinted: true, resized: true, width: 333 }, 'modern_sofa', walls);
check('the new model comes in its own size and colour', s.width === 200 && !s.tinted && !s.resized && s.color === C.modern_sofa.color && s.id === 'sofa', s);

// --- chairs take a place ---
const table = item('dining_table', 350, 300); // 160 x 90
const chair = (x, y, id = 'new') => item('dining_chair', x, y, 0, id);
let p = seatPlace(chair(330, 190), { x: 330, y: 190 }, [table]);
check('a chair put down above the table takes a place and faces it', p && near(p.position, 310, 240) && p.rotation === 0, p);
p = seatPlace(chair(350, 310), { x: 350, y: 310 }, [table]);
check('a chair put down on the table goes to its side', p && p.position.y === 360 && p.rotation === 180, p);
const sat = [table];
for (let i = 0; i < 6; i++) { const q = seatPlace(chair(350, 220), { x: 350, y: 220 }, sat); if (q) sat.push({ ...chair(0, 0, `c${i}`), ...q }); }
const gaps = sat.slice(1).flatMap((a, i, l) => l.slice(i + 1).map((b) => Math.hypot(a.position.x - b.position.x, a.position.y - b.position.y)));
check('six chairs put down at one spot fill six different places', sat.length === 7 && Math.min(...gaps) > 45, { n: sat.length, gap: Math.min(...gaps) });
check('a chair far from the table stays where it is put', seatPlace(chair(100, 550), { x: 100, y: 550 }, [table]) === null);
check('a sofa is not seated', seatPlace(item('sofa', 330, 190), { x: 330, y: 190 }, [table]) === null);
const bistro = item('petal_bistro', 350, 300);
check('a scalloped bistro table counts as round', isRoundTable(bistro) && isDiningTable(bistro) && seatsFor(bistro) === 4, seatsFor(bistro));
const ring = [bistro];
for (let i = 0; i < 4; i++) { const q = seatPlace(chair(350, 230), { x: 350, y: 230 }, ring); if (q) ring.push({ ...chair(0, 0, `r${i}`), ...q }); }
check('four chairs go around it, all facing the middle', ring.length === 5 && ring.slice(1).every((c) => { const a = (c.rotation * Math.PI) / 180; return Math.abs(-Math.sin(a) * 1 * (350 - c.position.x) + Math.cos(a) * (300 - c.position.y) - Math.hypot(350 - c.position.x, 300 - c.position.y)) < 0.01; }), ring.slice(1).map((c) => [c.position, c.rotation]));
check('desks and sets with their own chairs are no dining tables', !isDiningTable(item('letter_bureau', 0, 0)) && !isDiningTable(item('diningtable', 0, 0)) && !isDiningTable(item('desk', 0, 0)));
const r = snapFurniture(item('harbour_task', 0, 0), { x: 352, y: 385 }, { walls, furniture: [item('letter_bureau', 350, 300)] }, 16);
check('a wide office chair goes to the middle of a desk', r.key.startsWith('table') && Math.abs(r.position.x - 350) < 1 && r.rotation === 180, r);

// --- in the store: one step to undo, chairs come along ---
const rooms = [{ id: 'r', name: 'Dining', points: [{ x: 0, y: 0 }, { x: 700, y: 0 }, { x: 700, y: 600 }, { x: 0, y: 600 }], floorMaterial: 'oak', color: '#d9c3a0' }];
const st = () => useDesign.getState();
const load = (furniture) => useDesign.setState({ walls, rooms, openings: [], furniture, floorGeom: { [st().activeFloorId]: { walls, rooms, openings: [], furniture, background: null } }, _past: [], _future: [], selection: { kind: null, id: null }, selectedIds: [], tool: 'select', multiPick: false });
load([table, item('sofa', 200, 550, 180)]);
st().setChairs('dining_table', 4);
let steps = st()._past.length;
let counted = 0;
m.planHooks.edited = () => { counted += 1; };
st().swapFurniture(['sofa'], 'modern_sofa');
st().swapFurniture(['sofa'], 'sofa_leather', true);
st().swapFurniture(['sofa'], 'sofa_bed', true);
check('trying three sofas counts as one of the free changes', counted === 1, counted);
check('trying three sofas is one step to undo', st()._past.length === steps + 1 && st().furniture.find((f) => f.id === 'sofa').type === 'sofa_bed');
st().undo();
check('and undo brings the first one back', st().furniture.find((f) => f.id === 'sofa').type === 'sofa');
st().swapFurniture(['sofa'], 'modern_sofa'); st().swapFurniture(['sofa'], 'sofa', true);
check('back to the original leaves nothing to undo', st()._past.length === steps && st().furniture.find((f) => f.id === 'sofa').type === 'sofa');
st().swapFurniture(['dining_table'], 'round_dining_table');
const now = st().furniture.find((f) => f.id === 'dining_table');
check('another table keeps its four chairs around it', now.type === 'round_dining_table' && seatsAt(st().furniture, now).length === 4 && st().furniture.length === 6, st().furniture.map((f) => f.type));
const ids = seatsAt(st().furniture, now).map((f) => f.id);
st().swapFurniture(ids, 'rush_chair');
check('all chairs at a table in one go', st().furniture.filter((f) => f.type === 'rush_chair').length === 4);
load([item('sideboard', 350, 30), { ...item('table_lamp', 390, 30), elevation: C.sideboard.height }, { ...item('table_lamp', 100, 300, 0, 'far'), elevation: C.sideboard.height }]);
st().swapFurniture(['sideboard'], 'dresser');
const lamp = st().furniture.find((f) => f.id === 'table_lamp'), chest = st().furniture.find((f) => f.id === 'sideboard');
check('a lamp on a sideboard stands on the new one', lamp.elevation === m.topOf(chest) && lamp.elevation === 104.4 && Math.abs(lamp.position.x - chest.position.x) <= chest.width / 2 && st().furniture.find((f) => f.id === 'far').position.x === 100, lamp);
check('a vase under a hanging lamp stands on the table', m.supportElevationAt({ x: 350, y: 300 }, [table, item('woven_pendant', 350, 300)]) === 68.7);
check('...and at the listed height on one stretched by hand', m.supportElevationAt({ x: 350, y: 300 }, [{ ...table, resized: true, height: 90 }]) === 90);
load([table]); st().setChairs('dining_table', 4); st().swapFurniture(['dining_table'], 'round_dining_table'); st().swapFurniture(seatsAt(st().furniture, st().furniture.find((f) => f.id === 'dining_table')).map((f) => f.id), 'rush_chair');
ids.splice(0, 9, ...st().furniture.filter((f) => f.type === 'rush_chair').map((f) => f.id));
st().setMultiPick(true); st().toggleSelected('dining_table');
check('choosing several: the table brings its chairs', st().selectedIds.length === 5 && st().selection.id === 'dining_table', st().selectedIds);
st().toggleSelected(ids[0]);
check('and one chair can be left out again', st().selectedIds.length === 4 && !st().selectedIds.includes(ids[0]));
st().clearSelection(); st().toggleSelected('dining_table');
check('Shift and click still takes just the one', st().selectedIds.length === 1);
console.log(fails ? `${fails} failed` : 'Swapping and seating passed');
process.exit(fails ? 1 : 0);
