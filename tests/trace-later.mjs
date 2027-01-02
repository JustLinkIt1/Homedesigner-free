// The walls of an import finished with "Draw the walls myself" are one tap away on the plan
// (EXEC, 2 Jan 2027). Drives the real design store and src/lib/traceLater.ts.
//
//   node tests/trace-later.mjs
import { build } from 'esbuild';
import { removeAtExit } from './temp-dir.mjs';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd().replaceAll('\\', '/');
const storage = () => {
  const mem = new Map();
  return { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), key: (i) => [...mem.keys()][i] ?? null, get length() { return mem.size; }, clear: () => mem.clear() };
};
globalThis.localStorage = storage();
globalThis.sessionStorage = storage();
globalThis.window = { dispatchEvent() {}, addEventListener() {}, removeEventListener() {}, setTimeout, clearTimeout };
globalThis.document = { addEventListener() {}, visibilityState: 'visible', documentElement: { lang: 'en' } };
globalThis.location = { search: '', pathname: '/app/', hostname: 'homedesignerapp.com', href: 'https://homedesignerapp.com/app/' };
globalThis.CustomEvent = class { constructor(t) { this.type = t; } };
const sent = [];
globalThis.fetch = async (url, init) => {
  if (String(url).includes('/v1/events')) sent.push(...JSON.parse(init.body).events);
  return { ok: true, status: 202, json: async () => ({}), text: async () => '' };
};
// A clock the test moves by hand.
let now = Date.now();
Date.now = () => now;

const dir = mkdtempSync(join(tmpdir(), 'hdtracelater-'));
removeAtExit(dir);
const core = join(dir, 'core.ts');
writeFileSync(core, `
import { Capacitor as real } from '${root}/node_modules/@capacitor/core/dist/index.js';
export * from '${root}/node_modules/@capacitor/core/dist/index.js';
export const Capacitor = new Proxy(real, { get: (t, k) => (k === 'isNativePlatform' ? () => (globalThis as any).__native === true : k === 'getPlatform' ? () => (globalThis as any).__platform ?? 'web' : Reflect.get(t, k)) });
`);
const entry = join(dir, 'entry.ts');
writeFileSync(entry, `export { useDesign, planHooks } from '${root}/src/store/designStore.ts';
export * as projects from '${root}/src/lib/projects.ts';
export { noteFirstImport, initImportEdits, holdImportEdits } from '${root}/src/lib/importEdits.ts';
export { noteDrawMyself, initImportDraw } from '${root}/src/lib/importDraw.ts';
export { TRACE_LATER_MIN, offerTraceLater, traceLaterState, traceNow, forgetTraceLater, useTraceLater } from '${root}/src/lib/traceLater.ts';
export { segmentsToPlan } from '${root}/src/lib/wallBuilder.ts';
export { flush, trackEvent, IMPORT_EDITS_DETAILS } from '${root}/src/lib/events.ts';
export { HD_EVENT_NAMES, HD_EVENT_DETAILS } from '${root}/workers/design-sync/src/hd-events.ts';`);
const load = async (name) => {
  const outfile = join(dir, name);
  await build({
    entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'error',
    define: { 'import.meta.env': '{"BASE_URL":"/","DEV":false,"PROD":true,"VITE_CLOUD_SYNC_URL":"https://sync.example.test"}', __APP_VERSION__: '"0.0.0"' },
    plugins: [{ name: 'web', setup(b) { b.onResolve({ filter: /^@capacitor\/core$/ }, (a) => (a.importer === core ? undefined : { path: core })); b.onResolve({ filter: /\?url$/ }, (a) => ({ path: a.path, namespace: 'url' })); b.onLoad({ filter: /./, namespace: 'url' }, () => ({ contents: 'export default ""' })); } }],
  });
  return import(pathToFileURL(outfile));
};

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : ` -- ${detail}`}`);
  if (!ok) failures++;
};
// A 1000 x 600 px picture with a house of two rooms (the outline in six pieces and one wall between).
const seg = (x1, y1, x2, y2) => ({ x1, y1, x2, y2, thickness: 8 });
const segs = [seg(100, 100, 500, 100), seg(500, 100, 900, 100), seg(900, 100, 900, 500), seg(900, 500, 500, 500), seg(500, 500, 100, 500), seg(100, 500, 100, 100), seg(500, 100, 500, 500)];
const defaults = { height: 270, thickness: 10 };
const picture = { src: 'data:image/png;base64,AAAA', imgWidth: 1000, imgHeight: 600, x: 0, y: 0, scale: 1, rotation: 0, opacity: 0.5 };
const near = (a, b) => Math.abs(a - b) < 0.5;
const box = (walls) => { const p = walls.flatMap((w) => [w.start, w.end]); return [Math.min(...p.map((q) => q.x)), Math.min(...p.map((q) => q.y)), Math.max(...p.map((q) => q.x)), Math.max(...p.map((q) => q.y))]; };
const same = (a, b) => a.every((v, i) => near(v, b[i]));

try {
  const m = await load('a.mjs');
  const st = () => m.useDesign.getState();
  const said = async () => { for (let i = 0; i < 5; i++) await m.flush(); return sent.splice(0).filter((e) => e.event === 'import_step').map((e) => e.detail).join(); };
  let done = 0, wasBare = null;
  const offer = (count = 7, lines = segs) => m.offerTraceLater({ count, make: (cm, at) => m.segmentsToPlan(lines, cm, at, defaults), done: (bare) => { done++; wasBare = bare; } });
  const fresh = (bg = picture) => { localStorage.clear(); sessionStorage.clear(); m.forgetTraceLater(); m.projects.createProject('Imported plan'); st().newProject(); if (bg) st().setBackground(bg); done = 0; };
  const state = () => { const { waiting } = m.useTraceLater.getState(); return waiting ? m.traceLaterState(waiting, st(), m.projects.getActiveId()) : 'none'; };

  fresh(); offer(5); check('five walls found: no button', state() === 'none', state());
  offer(6); check('six: a button', state() === 'shown' && m.TRACE_LATER_MIN === 6, state());
  offer(0); check('a later import without walls takes it away again', state() === 'none', state());
  fresh(null); offer(); check('no picture: no button', state() === 'none', state());
  fresh(); st().addWall({ x: 0, y: 0 }, { x: 200, y: 0 }); offer(); check('walls there already: no button', state() === 'none', state());

  // What the import window makes of the same lines, to compare with.
  fresh(); { const p = m.segmentsToPlan(segs, 1, { x: 0, y: 0 }, defaults); st().importWalls(p.walls, true, p.openings); st().detectRoomsFromWalls(); }
  const want = { walls: st().walls.length, rooms: st().rooms.length, openings: st().openings.length, box: box(st().walls), corners: JSON.stringify(st().rooms.map((r) => r.points)) };
  check('(the comparison has two rooms)', want.rooms === 2, JSON.stringify(want));

  await said(); fresh(); st().addFurniture('sofa', { x: 300, y: 300 }); offer();
  const before = { bg: JSON.stringify(st().background), sofa: st().furniture[0].id };
  const ok = m.traceNow();
  check('the button: the walls, rooms and openings the import window makes', ok && st().walls.length === want.walls && st().rooms.length === want.rooms && st().openings.length === want.openings && same(box(st().walls), want.box) && JSON.stringify(st().rooms.map((r) => r.points)) === want.corners);
  check('  what stood there stays, and so does the picture', st().furniture[0]?.id === before.sofa && JSON.stringify(st().background) === before.bg);
  check('  what the import window does afterwards, once, knowing of the sofa', done === 1 && wasBare === false && m.useTraceLater.getState().placed === 1, String(done));
  check('  said: tapped, placed', (await said()) === 'later:tap,later:ok');
  check('  no button any more, and a second tap does nothing', state() === 'none' && m.traceNow() === false && st().walls.length === want.walls && done === 1);
  st().undo();
  check('  Undo: the walls and rooms go in one step, the picture and the sofa stay', st().walls.length === 0 && st().rooms.length === 0 && st().openings.length === 0 && JSON.stringify(st().background) === before.bg && st().furniture[0]?.id === before.sofa && state() === 'none');
  st().redo(); check('  Redo: there again', st().walls.length === want.walls && st().rooms.length === want.rooms);

  // The picture was put right in between: the walls lie on it as it is now.
  fresh(); offer(); st().updateBackground({ scale: 2, x: 50, y: -30 }); m.traceNow();
  check('nothing added to the picture: said so', wasBare === true);
  check('moved and rescaled: the walls lie on the picture', same(box(st().walls), [want.box[0] * 2 + 50, want.box[1] * 2 - 30, want.box[2] * 2 + 50, want.box[3] * 2 - 30]), box(st().walls).join());
  fresh(); offer(); st().updateBackground({ x: 10, y: 20, rotation: 90 }); m.traceNow();
  check('turned by 90 degrees: with it, around its corner', same(box(st().walls), [10 - want.box[3], 20 + want.box[0], 10 - want.box[1], 20 + want.box[2]]) && st().rooms.length === 2, box(st().walls).join());

  fresh(); offer(); st().addWall({ x: 0, y: 0 }, { x: 200, y: 0 });
  check('over with the first wall drawn by hand', state() === 'none', state());
  st().undo(); check('  also when that wall is undone', state() === 'none' && st().walls.length === 0, state());
  fresh(); offer(); st().setBackground(null); const gone = state(); st().undo();
  check('picture taken away: hidden; brought back: there again', gone === 'hidden' && state() === 'shown', `${gone},${state()}`);
  st().setBackground({ ...picture, src: 'data:image/png;base64,BBBB' }); check('another picture: hidden, and a tap does nothing', state() === 'hidden' && !m.traceNow() && st().walls.length === 0, state());
  fresh(); offer(); const ground = st().activeFloorId; st().addFloor(); const up = state(); st().setActiveFloor(ground);
  check('only on the storey of the picture', up === 'hidden' && state() === 'shown', `${up},${state()}`);
  fresh(); offer(); m.projects.createProject('Another'); check('another project: over, and a tap puts nothing in it', state() !== 'shown' && !m.traceNow() && st().walls.length === 0, state());
  fresh(); offer(); m.forgetTraceLater(); check('closed: gone', state() === 'none' && !m.traceNow());
  await said(); fresh(); offer(7, []);
  const error = console.error; console.error = () => {}; const placed = m.traceNow(); console.error = error;
  check('nothing to place: says so, changes nothing, and is gone', !placed && st().walls.length === 0 && done === 0 && state() === 'none' && (await said()) === 'later:fail'); // the tap was said before: once a visit

  const again = await load('b.mjs'); check('after a reload there is no button', again.useTraceLater.getState().waiting === null);
  const allowed = m.HD_EVENT_DETAILS.import_step;
  if (allowed) check('the server takes the names', ['shown', 'tap', 'ok', 'fail', 'close'].every((n) => allowed.has(`later:${n}`)));
} catch (error) {
  console.error(error);
  failures++;
}
if (failures) { console.error(`${failures} failed`); process.exit(1); }
console.log('trace later: all good');
process.exit(0);
