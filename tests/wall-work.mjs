// Renovation: walls marked to come out or to be built, the home before and after,
// and what the CAD files say about them. No browser.
//
//   node tests/wall-work.mjs
import { build } from 'esbuild';
import { removeAtExit } from './temp-dir.mjs';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

let fails = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : ` — ${JSON.stringify(detail)}`}`);
  if (!ok) fails++;
};
const dir = mkdtempSync(join(tmpdir(), 'hd-work-'));
removeAtExit(dir);
const outfile = join(dir, 'work.mjs');
await build({
  stdin: { contents: "export * from './src/lib/wallWork'; export { useDesign } from './src/store/designStore'; export { buildDxf, LAYERS } from './src/lib/dxfExport'; export { importDxf } from './src/lib/dxfImport'; export { buildIfc } from './src/lib/ifcExport';", resolveDir: process.cwd(), loader: 'ts' },
  define: { 'import.meta.env': '{"BASE_URL":"/"}' }, bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'error', loader: { '.png': 'dataurl', '.webp': 'dataurl', '.svg': 'dataurl', '.jpg': 'dataurl' },
});
const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), key: () => null, length: 0 };
const m = await import(pathToFileURL(outfile).href);
const { useDesign, shownWalls, shownGeom, shownFloors, hasWork, anyWork, workLengths, viewNow, newWallPaint, buildDxf, LAYERS, importDxf, buildIfc } = m;

const wall = (id, x1, y1, x2, y2, more = {}) => ({ id, start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 12, height: 260, color: '#eee', ...more });
const geom = () => ({
  walls: [wall('n', 0, 0, 800, 0), wall('e', 800, 0, 800, 500), wall('s', 800, 500, 0, 500), wall('w', 0, 500, 0, 0),
    wall('old', 300, 0, 300, 500, { work: 'remove' }), wall('new', 500, 0, 500, 400, { work: 'new' })],
  rooms: [], furniture: [], background: null,
  openings: [{ id: 'd1', wallId: 'old', type: 'door', offset: 0.5, width: 80, height: 205, sill: 0 }, { id: 'd2', wallId: 'n', type: 'window', offset: 0.5, width: 120, height: 120, sill: 90 }],
});

// --- before and after ---
const g = geom(), ids = (v) => shownWalls(g.walls, v).map((w) => w.id).join(' ');
check('before: without the new wall', ids('before') === 'n e s w old', ids('before'));
check('after: without the wall that comes out', ids('after') === 'n e s w new', ids('after'));
check('marked: every wall', shownWalls(g.walls, 'all') === g.walls);
check('before and after carry no marks', !hasWork(shownWalls(g.walls, 'before')) && !hasWork(shownWalls(g.walls, 'after')) && hasWork(g.walls));
check('the same answer each time, so nothing is drawn again', shownWalls(g.walls, 'after') === shownWalls(g.walls, 'after') && shownGeom(g, 'before') === shownGeom(g, 'before'));
check('a wall that stays is the same wall in every view', shownWalls(g.walls, 'after')[0] === g.walls[0]);
check('the door goes with its wall', shownGeom(g, 'after').openings.map((o) => o.id).join() === 'd2' && shownGeom(g, 'before').openings.length === 2);
const plain = { a: { ...geom(), walls: geom().walls.slice(0, 4) } };
check('a plan without marks is handed back as it is', shownFloors(plain, 'after') === plain && shownFloors(plain, 'before') === plain && !anyWork(plain));
const two = { a: g, b: plain.a };
check('storeys without marks are not copied', shownFloors(two, 'after').b === plain.a && shownFloors(two, 'after').a !== g);
check('lengths', workLengths(two).remove === 500 && workLengths(two).new === 400, workLengths(two));
check('walking goes through the finished home', viewNow({ workView: 'all', walkMode: true }) === 'after' && viewNow({ workView: 'before', walkMode: true }) === 'before' && viewNow({ workView: 'all', walkMode: false }) === 'all');
check('a new wall is one colour all over', (() => { const p = newWallPaint({ ...g.walls[5], texture: 'x', panels: [{}], faceFinishes: [{}] }); return p.color === '#d0392b' && !p.texture && !p.panels && !p.faceFinishes; })());

// --- in the store ---
const st = () => useDesign.getState(), work = (id) => st().walls.find((w) => w.id === id)?.work;
const load = () => st().loadSnapshot({ projectName: 'Test', ...geom(), walls: geom().walls.slice(0, 5).map(({ work: _w, ...w }) => w), floors: [{ id: 'f', name: 'Ground floor', elevation: 0 }], floorGeom: {}, activeFloorId: 'f' });
load();
st().addWall({ x: 100, y: 0 }, { x: 100, y: 200 });
check('a wall drawn in a plan without marks has none', st().walls.at(-1).work === undefined, st().walls.at(-1));
load();
const steps = st()._past.length;
st().markWall('old', 'remove');
check('marked, as one step', work('old') === 'remove' && st()._past.length === steps + 1);
st().markWall('old', 'remove');
check('the same mark again is no step', st()._past.length === steps + 1);
check('the storey that is kept has the mark too', anyWork(st().floorGeom));
st().undo(); check('undo takes the mark off', work('old') === undefined);
st().redo(); check('redo puts it back', work('old') === 'remove');
st().addWall({ x: 500, y: 0 }, { x: 500, y: 400 });
check('a wall drawn in a marked plan is new', st().walls.at(-1).work === 'new', st().walls.at(-1));
st().setWorkView('before');
st().addWall({ x: 650, y: 0 }, { x: 650, y: 400 });
check('drawn while looking at how it was: it stood there already', st().walls.at(-1).work === undefined);
st().setWorkView('after'); st().markWall('n', 'new');
check('a mark brings the marks back on show', st().workView === 'all' && work('n') === 'new');
st().markWall('n', 'keep'); check('stays: no mark left', work('n') === undefined);
const saved = JSON.parse(JSON.stringify(st().settledDesign()));
st().setWorkView('after'); st().loadSnapshot(saved);
check('saved and opened again: the marks are there, all on show', work('old') === 'remove' && st().workView === 'all');

// --- CAD files ---
const floors = [{ id: 'f', name: 'Ground floor', elevation: 0 }];
const dxf = buildDxf({ projectName: 'T', floors, geom: { f: geom() } });
check('DXF: a layer each for what comes out and what is new', dxf.includes(`L00-${LAYERS.demolished}`) && dxf.includes(`L00-${LAYERS.newWall}`));
const without = buildDxf({ projectName: 'T', floors, geom: { f: plain.a } });
check('DXF: no such layers on anything in a plan without marks', without.split('\n').every((l, i, a) => a[i - 1]?.trim() !== '8' || !/DEMOL|WALL-NEW/.test(l)));
const back = importDxf(dxf, { wallHeight: 260, wallThickness: 12, excludeDemolished: true });
const at = (x) => back.storeys[0].walls.some((w) => Math.abs(w.start.x - w.end.x) < 2 && Math.abs(Math.abs(w.start.x - Math.min(...back.storeys[0].walls.flatMap((v) => [v.start.x, v.end.x]))) - x) < 8);
check('DXF read back: the new wall is there, the one that comes out is not', at(500) && !at(300), back.storeys[0].walls.map((w) => [w.start, w.end]));
const big = buildDxf({ projectName: 'T', floors, geom: { f: { ...geom(), furniture: Array.from({ length: 4000 }, (_, i) => ({ id: `p${i}`, type: 'sofa', name: 'Sofa', position: { x: i, y: 50 }, rotation: 0, width: 200, depth: 90, height: 80, color: '#888' })) } } });
check('DXF of a very large home', big.trimEnd().endsWith('EOF'));
const ifc = buildIfc({ projectName: 'T', floors, geom: { f: geom() } });
const text = ifc;
check('IFC: the status of both walls', /IFCLABEL\('DEMOLISH'\)/.test(text) && /IFCLABEL\('NEW'\)/.test(text) && (text.match(/Pset_WallCommon/g) ?? []).length === 2);

// --- the buttons are there, in every language ---
const words = ['Mark walls', 'Comes out', 'New wall', 'Stays', 'Marked', 'Before', 'After', 'Tap a wall to mark it', 'Renovation', 'Walls that come out', 'New walls'];
const missing = ['de', 'es', 'fr', 'it', 'ja', 'ko', 'nl', 'pl', 'pt', 'ru', 'tr', 'zh'].flatMap((l) => { const s = readFileSync(`src/locales/${l}.ts`, 'utf8'); return words.filter((w) => !s.includes(`'${w}': `)).map((w) => `${l}: ${w}`); });
check('all twelve languages', missing.length === 0, missing);

console.log(fails ? `${fails} FAILED` : 'All wall work checks passed');
process.exit(fails ? 1 : 0);
