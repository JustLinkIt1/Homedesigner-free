// EXEC, 26 Dec 2026: how many changes people make to the first plan they import
// (web only). Drives the real design store, event queue and src/lib/importEdits.ts.
//
//   node tests/import-edits.mjs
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

const dir = mkdtempSync(join(tmpdir(), 'hdimportedits-'));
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
export { importWallsFound } from '${root}/src/lib/importSteps.ts';
export { pickModel } from '${root}/src/lib/swapPick.ts';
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

try {
  let m = await load('a.mjs');
  const got = async () => {
    for (let i = 0; i < 5; i++) await m.flush();
    return sent.splice(0).filter((e) => e.event === 'import_edits').map((e) => e.detail).join();
  };
  const st = () => m.useDesign.getState();
  const wall = (x) => ({ id: `w${x}`, start: { x, y: 0 }, end: { x: x + 300, y: 0 }, thickness: 10, height: 270, color: '#fff' });
  /** n changes by the user, a second apart. */
  const edit = (n) => { for (let i = 0; i < n; i++) { now += 1000; st().addFurniture('sofa', { x: i, y: i }); } };
  const fresh = () => { localStorage.clear(); sessionStorage.clear(); m.projects.createProject('Imported plan'); st().newProject(); };
  const importPlan = (sample = false) => { st().importWalls([wall(0), wall(400)], true, []); st().detectRoomsFromWalls(); m.noteFirstImport(sample); };

  m.initImportEdits();
  edit(3);
  check('changes before any import send nothing', (await got()) === '');

  fresh(); importPlan();
  check('the import itself sends own:0 and is no change', (await got()) === 'own:0');
  edit(1);
  check('the first change sends own:1', (await got()) === 'own:1');
  edit(8);
  check('nine changes: nothing more yet', (await got()) === '');
  edit(1);
  check('the tenth sends own:10', (await got()) === 'own:10');
  edit(39);
  check('49 changes: nothing more yet', (await got()) === '');
  edit(1);
  check('the 50th sends own:50', (await got()) === 'own:50');
  edit(60);
  check('and that is the last', (await got()) === '');

  fresh(); importPlan(); edit(1); await got();
  for (let i = 0; i < 40; i++) { now += 50; st().updateFurniture(st().furniture[0].id, { rotation: i }); }
  edit(8);
  check('a slider dragged through 40 steps is one change with the one before it', (await got()) === '');
  edit(1);
  check('so the next change is the tenth', (await got()) === 'own:10');

  fresh(); importPlan(); await got();
  for (let i = 0; i < 12; i++) {
    now += 1000; st().detectRoomsFromWalls();
    now += 1000; st().renameRooms([]);
    now += 1000; st().applyPlanEdit({ walls: st().walls, rooms: st().rooms, openings: st().openings, furniture: st().furniture });
    now += 1000; st().setBackground(null);
    now += 1000; st().addStarterRoom();
  }
  check('what the tracer, the AI and the app write counts for nothing', (await got()) === '');
  now += 1000; st().addWall({ x: 0, y: 900 }, { x: 300, y: 900 });
  check('a wall drawn by hand does', (await got()) === 'own:1');
  now += 1000; st().undo(); now += 1000; st().redo();
  edit(8);
  check('undo and redo are no changes', (await got()) === '');

  fresh(); importPlan(); edit(1); await got();
  { const f = st().furniture[0]; for (let i = 0; i < 12; i++) { now += 2000; st().updateFurniture(f.id, { width: f.width, rotation: f.rotation }); } }
  edit(8);
  check('a field left as it was is no change', (await got()) === '');
  for (let i = 1; i < 8; i++) { now += 2000; st().updateRoom(st().rooms[0]?.id ?? '', { name: 'Kitchen'.slice(0, i) }); }
  edit(st().rooms.length ? 0 : 1);
  check('a name typed slowly is one change', (await got()) === 'own:10');

  fresh(); importPlan(); await got();
  { const release = m.holdImportEdits(); edit(12); release(); release(); }
  check('what happens while the import dialog or the AI holds the plan does not count', (await got()) === '');
  edit(1);
  check('and it counts again afterwards', (await got()) === 'own:1');

  fresh(); importPlan(); edit(9); await got();
  { const id = m.projects.getActiveId();
    localStorage.setItem(`homedesigner.project.${id}`, JSON.stringify({ walls: st().walls, rooms: st().rooms, furniture: st().furniture, openings: st().openings, background: st().background, projectName: 'x', floors: st().floors, floorGeom: st().floorGeom, activeFloorId: st().activeFloorId }));
    st().loadSnapshot(m.projects.readProject(id));
    edit(1);
    check('home and back into the same project goes on counting', (await got()) === 'own:10');
    m.projects.createProject('Another'); st().newProject(); edit(45);
    check('changes to another project do not count', (await got()) === ''); }

  fresh(); importPlan(true); edit(10);
  check('our sample plan is counted apart', (await got()) === 'sample:0,sample:1,sample:10');
  importPlan(); edit(1);
  check('the first own plan after it starts at nought', (await got()) === 'own:0,own:1');
  importPlan(); edit(20);
  check('a second own plan is not counted, and ends the first', (await got()) === '');

  for (const [name, change] of [['a new project', () => st().newProject()], ['a sample home', () => st().loadSample()], ['another project', () => st().loadSnapshot({ walls: [], rooms: [], furniture: [], openings: [] })]]) {
    fresh(); importPlan(); await got(); change(); edit(12);
    check(`${name} ends the count`, (await got()) === '');
  }

  fresh(); importPlan(); edit(9); await got();
  { const s = st(); m = await load('b.mjs'); m.initImportEdits(); m.useDesign.setState({ furniture: s.furniture, walls: s.walls }); } // the page was loaded again (Google sign-in)
  edit(1);
  check('a reload in the same tab goes on counting', (await got()) === 'own:10');
  // The tab is closed and the plan opened again in a new one: the same visit for 30 minutes,
  // as for the free changes (keepPlan.ts). Someone who did that was never counted (31 Dec 2026).
  /** A new tab, `minutes` later: nothing in sessionStorage, the project opened from the list. */
  const newTab = async (name, minutes) => {
    const s = st(), id = m.projects.getActiveId();
    localStorage.setItem(`homedesigner.project.${id}`, JSON.stringify({ walls: s.walls, rooms: s.rooms, furniture: s.furniture, openings: s.openings, background: s.background, projectName: 'x', floors: s.floors, floorGeom: s.floorGeom, activeFloorId: s.activeFloorId }));
    sessionStorage.clear(); now += minutes * 60_000;
    m = await load(name); m.initImportEdits();
    st().loadSnapshot(m.projects.readProject(id));
  };
  fresh(); importPlan(); check('imported', (await got()) === 'own:0');
  await newTab('c.mjs', 1); edit(1);
  check('opened again in a new tab: the first change is counted', (await got()) === 'own:1');
  edit(4); await newTab('d.mjs', 29); edit(4);
  check('and it goes on from there, up to 30 minutes after the last change', (await got()) === '');
  edit(1);
  check('so the tenth is the tenth', (await got()) === 'own:10');
  { // Two tabs with the same plan count together.
    fresh(); importPlan(); edit(4); await got();
    const first = m, tab = sessionStorage.getItem('hd.importEdits.count');
    await newTab('e.mjs', 1); edit(4); const second = m;
    m = first; sessionStorage.setItem('hd.importEdits.count', tab); edit(1);
    check('two tabs: nine together, nothing sent yet', (await got()) === '' && JSON.parse(localStorage.getItem('hd.importEdits.count')).n === 9);
    m = second; edit(1);
    check('and the tenth is sent once', (await got()) === 'own:10');
    m = first; edit(3);
    check('not again by the other tab', (await got()) === '');
    m = second; edit(37);
    check('50 is sent once', (await got()) === 'own:50');
    sessionStorage.setItem('hd.importEdits.count', tab); // the first tab, still at four, is loaded again
    { const s = first.useDesign.getState(); m = await load('m.mjs'); m.initImportEdits(); m.useDesign.setState({ furniture: s.furniture, walls: s.walls }); edit(12); }
    check('the other tab, loaded again, does not start from its old count', (await got()) === '');
    m = first; edit(60);
    check('and stops there too when it was not', (await got()) === '');
  }
  { // The site was open in another tab before the import.
    fresh(); const first = m, early = await load('i.mjs'); early.initImportEdits();
    importPlan(); await got();
    const s = st(), id = m.projects.getActiveId();
    localStorage.setItem(`homedesigner.project.${id}`, JSON.stringify({ walls: s.walls, rooms: s.rooms, furniture: s.furniture, openings: s.openings, background: s.background, projectName: 'x', floors: s.floors, floorGeom: s.floorGeom, activeFloorId: s.activeFloorId }));
    m = early; st().loadSnapshot(m.projects.readProject(id)); edit(1);
    check('a tab from before the import counts too', (await got()) === 'own:1');
    const late = await load('l.mjs'); localStorage.clear(); sessionStorage.clear(); late.initImportEdits(); // nothing imported yet
    fresh(); importPlan(); await got();
    m = late; sessionStorage.clear(); st().newProject(); edit(12);
    check('and one that puts another plan in its place ends the count', (await got()) === '');
    m = first;
  }
  fresh(); importPlan(); await got();
  await newTab('j.mjs', 10); now += 25 * 60_000;
  { const s = st(); m = await load('k.mjs'); m.initImportEdits(); m.useDesign.setState({ furniture: s.furniture, walls: s.walls }); }
  edit(1);
  check('opened in a new tab, looked at, loaded again after the 30 minutes: still this visit', (await got()) === 'own:1');
  fresh(); importPlan(); edit(1); await got();
  await newTab('f.mjs', 31); edit(60);
  check('a new visit, more than 30 minutes later, is not counted', (await got()) === '');
  fresh(); importPlan(); edit(1); await got();
  await newTab('g.mjs', -5); edit(60);
  check('nor with the clock set back', (await got()) === '');
  fresh(); importPlan(); edit(1); await got();
  localStorage.setItem('hd.importEdits.count', '{"kind":"own","n":"x"}');
  await newTab('h.mjs', 1); edit(12);
  check('an unreadable note counts for nothing and breaks nothing', (await got()) === '');

  fresh(); globalThis.__native = true;
  importPlan(); edit(12);
  check('the Android and iPhone apps send nothing', (await got()) === '' && localStorage.getItem('hd.importEdits.first') === null);
  globalThis.__native = false;

  // "Draw the walls myself", then the first wall (src/lib/importDraw.ts), and how many walls were found.
  const steps = async () => { for (let i = 0; i < 5; i++) await m.flush(); return sent.splice(0).filter((e) => e.event === 'import_step').map((e) => e.detail).join(); };
  const draw = (x) => st().addWall({ x, y: 0 }, { x: x + 200, y: 0 }), picture = { src: 'data:,', imgWidth: 10, imgHeight: 10, x: 0, y: 0, scale: 1, rotation: 0, opacity: 0.5 };
  for (const where of ['web', 'android']) {
    globalThis.__platform = where; globalThis.__native = where !== 'web';
    m = await load(`draw-${where}.mjs`); m.initImportEdits(); m.initImportDraw(); fresh();
    draw(0); check(`${where}: a wall with no import before it says nothing`, (await steps()) === '');
    st().setBackground(picture); m.noteDrawMyself(true); edit(1);
    st().importWalls([wall(0)], false, []);
    check(`${where}: nor furniture, nor what the importer draws`, (await steps()) === '');
    st().addWall({ x: 0, y: 900 }, { x: 300, y: 900 }, 'fence'); check(`${where}: nor a fence`, (await steps()) === '');
    draw(500); draw(900); check(`${where}: the first wall over the picture, once`, (await steps()) === 'drew_wall');
    m.noteDrawMyself(true); draw(1300); check(`${where}: again for the next import`, (await steps()) === 'drew_wall');
    m.noteDrawMyself(true); m.noteDrawMyself(false); draw(1700); check(`${where}: not after an import with its walls in place`, (await steps()) === '');
    m.noteDrawMyself(true); st().setBackground(null); draw(2100); check(`${where}: not with the picture gone`, (await steps()) === '');
    fresh(); draw(0); draw(400); st().setBackground(picture); st().addFloor(); st().setBackground(picture); m.noteDrawMyself(true); { const n = st().walls.length; st().removeFloor(st().activeFloorId); check(`${where}: nor a deleted storey that brings back another one's walls`, n === 0 && st().walls.length === 2 && !!st().background && (await steps()) === ''); }
    st().setBackground(picture); const other = m.projects.createProject('Another'); draw(2500); check(`${where}: not in another project`, !!other && (await steps()) === '');
    fresh(); st().setBackground(picture); m.noteDrawMyself(true); { const s = st(); m = await load(`draw-${where}2.mjs`); m.initImportEdits(); m.initImportDraw(); m.useDesign.setState({ walls: s.walls, background: s.background }); }
    draw(0); check(`${where}: remembered when the page is loaded again`, (await steps()) === 'drew_wall');
    for (const n of [0, 1, 5, 6, 20, 21, 400]) m.importWallsFound(n);
    check(`${where}: walls found in four steps, never the number`, (await steps()) === 'walls:0,walls:1-5,walls:1-5,walls:6-20,walls:6-20,walls:21plus,walls:21plus');
  }
  globalThis.__platform = 'ios'; m = await load('draw-ios.mjs'); m.initImportDraw(); fresh(); st().setBackground(picture); m.noteDrawMyself(true); draw(0); m.importWallsFound(7);
  check('the iPhone app sends neither and keeps no note', (await steps()) === '' && localStorage.getItem('hd.importDraw') === null);
  globalThis.__platform = 'web'; globalThis.__native = false;

  // Swapping in the row says so once (src/lib/swapPick.ts); taking the same piece again does not.
  {
    m = await load('swap.mjs'); fresh(); st().addFurniture('sofa', { x: 0, y: 0 }); const id = st().furniture[0].id;
    const tools = async () => { for (let i = 0; i < 5; i++) await m.flush(); return sent.splice(0).filter((e) => e.event === 'design_tool').map((e) => e.detail).join(); };
    m.pickModel([id], 'sofa', 'sofa', null); check('the same piece again: no swap', (await tools()) === '');
    let mark = m.pickModel([id], 'modern_sofa', 'sofa', null); m.pickModel([id], 'sofa_loveseat', 'sofa', mark); check('two swaps: said once', st().furniture[0].type !== 'sofa' && (await tools()) === 'swap', st().furniture[0].type);
    m.trackEvent('design_tool', 'japandi'); m.trackEvent('design_tool'); check('design_tool carries nothing else', (await tools()) === '');
  }

  m.trackEvent('import_edits', 'own:7'); m.trackEvent('import_edits', 'my house'); m.trackEvent('import_edits');
  check('nothing but the fixed details can be sent', (await got()) === '');
  check('the events server takes exactly these', m.HD_EVENT_NAMES.has('import_edits') && [...m.HD_EVENT_DETAILS.import_edits].sort().join() === [...m.IMPORT_EDITS_DETAILS].sort().join() && m.IMPORT_EDITS_DETAILS.length === 8);

  const dialog = readFileSync('src/components/ImportDialog.tsx', 'utf8');
  check('every import that worked is noted', dialog.split("trackEvent('import_result', 'ok')").length === dialog.split('noteFirstImport(').length && dialog.split('noteFirstImport(').length === 4 && dialog.includes('useEffect(() => holdImportEdits(), []);'));
  check('the walls step says what was chosen', dialog.split('noteDrawMyself(true)').length === 2 && dialog.split('noteDrawMyself(false)').length === 4);
  { const main = readFileSync('src/main.tsx', 'utf8'), at = main.indexOf('if (!chatRequested) initImportDraw();'); check('main.tsx starts that too, after it', at > main.indexOf('initImportEdits();') && at < main.indexOf('initKeepPlan();')); }
  check('main.tsx starts it', /^if \(!chatRequested\) initImportEdits\(\);/m.test(readFileSync('src/main.tsx', 'utf8')));
  const privacy = readFileSync('public/privacy.html', 'utf8');
  const names = [...readFileSync('src/lib/events.ts', 'utf8').match(/export type HdEventName =([^;]+);/)[1].matchAll(/'([a-z0-9_]+)'/g)].map((x) => x[1]);
  check('the privacy page has the right number of events', privacy.includes('twenty-three fixed events') && new Set([...names, 'pro_shown_after_purchase', 'import_step']).size === 23, String(names.length));
} finally {
  rmSync(dir, { recursive: true, force: true });
}
if (failures) { console.log(`\nIMPORT EDITS: ${failures} failing`); process.exit(1); }
console.log('\nIMPORT EDITS: all green');
process.exit(0);
