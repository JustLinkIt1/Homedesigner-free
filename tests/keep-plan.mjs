// The Boss, 26 Dec 2026: "you can import your house, make changes but you can't save
// without pro" (website, off by default). Drives the real design, project, account and Pro stores.
//
//   node tests/keep-plan.mjs
import { build } from 'esbuild';
import { removeAtExit } from './temp-dir.mjs';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd().replaceAll('\\', '/');
const storage = () => {
  const mem = new Map();
  return { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { if (globalThis.__full === k || (globalThis.__full === 'any' && k.startsWith('homedesigner.project.'))) throw new Error('full'); mem.set(k, String(v)); }, removeItem: (k) => mem.delete(k), key: (i) => [...mem.keys()][i] ?? null, get length() { return mem.size; }, clear: () => mem.clear() };
};
globalThis.localStorage = storage();
globalThis.sessionStorage = storage();
let modal = false;
const handlers = {};
const heard = [];
globalThis.window = { dispatchEvent: (e) => { heard.push(e.type); }, addEventListener: (t, f) => { (handlers[t] ??= []).push(f); }, removeEventListener() {}, setTimeout, clearTimeout, location: { search: '' } };
globalThis.document = { addEventListener() {}, visibilityState: 'visible', hidden: false, documentElement: { lang: 'en', dataset: {} }, querySelector: (q) => (q.includes('aria-modal') ? (modal ? {} : null) : {}) };
globalThis.location = { search: '', pathname: '/app/', hostname: 'homedesignerapp.com', href: 'https://homedesignerapp.com/app/' };
globalThis.CustomEvent = class { constructor(t) { this.type = t; } };
/** What the account server answers: true or false for Pro, or 'down'. */
let server = false;
/** What RevenueCat answers about this browser's own purchase: true or false for Pro, or 'down'. */
let paidHere = false;
globalThis.fetch = async (url) => {
  if (String(url).includes('/v1/subscribers/')) return paidHere === 'down' ? { ok: false, status: 503, json: async () => ({}) } : { ok: true, status: 200, json: async () => ({ subscriber: { entitlements: paidHere ? { Pro: { expires_date: null } } : {} } }) };
  if (String(url).endsWith('/v1/entitlement')) return server === 'down' ? { ok: false, status: 502, json: async () => ({}) } : { ok: true, status: 200, json: async () => ({ isPro: server }) };
  if (String(url).endsWith('/v1/sync')) return { ok: true, status: 200, json: async () => ({ projects: [], tombstones: [] }) };
  return { ok: true, status: 202, json: async () => ({}), text: async () => '' };
};
let now = Date.now();
Date.now = () => now;
const DAY = 86_400_000;
const MIN = 60_000;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const dir = mkdtempSync(join(tmpdir(), 'hdkeepplan-'));
removeAtExit(dir);
const core = join(dir, 'core.ts');
writeFileSync(core, `
import { Capacitor as real } from '${root}/node_modules/@capacitor/core/dist/index.js';
export * from '${root}/node_modules/@capacitor/core/dist/index.js';
export const Capacitor = new Proxy(real, { get: (t, k) => (k === 'isNativePlatform' ? () => (globalThis as any).__native === true : k === 'getPlatform' ? () => ((globalThis as any).__native ? 'android' : 'web') : Reflect.get(t, k)) });
`);
// Google itself, for a page that is loaded again while signed in.
const google = join(dir, 'google.ts');
writeFileSync(google, `
export const isGoogleSignInConfigured = () => true;
export const finishStrandedGooglePopup = () => false;
export const signInWithGoogle = async () => { throw new Error('cancelled'); };
export const hasGoogleSession = async () => (globalThis as any).__session === true;
export const signOutFromGoogle = async () => {};
export const getGoogleIdToken = async () => 'token';
export const revenueCatUserId = (a: any) => 'google:' + a.subject;
`);
const entry = join(dir, 'entry.ts');
writeFileSync(entry, `export { useDesign, planHooks } from '${root}/src/store/designStore.ts';
export { useProStore } from '${root}/src/store/proStore.ts';
export { useAuthStore } from '${root}/src/store/authStore.ts';
export * as projects from '${root}/src/lib/projects.ts';
export { replaceSoleProject, reuseEmptyProject } from '${root}/src/lib/projectReplace.ts';
export { initImportEdits, holdImportEdits, noteFirstImport } from '${root}/src/lib/importEdits.ts';
export * as keep from '${root}/src/lib/keepPlan.ts';
export { useDraw, drawBridge } from '${root}/src/lib/ui.ts';
export { initProSeen } from '${root}/src/lib/proSeen.ts';
export { exportProject, openProjectFile } from '${root}/src/lib/projectIO.ts';
export { HELD_KEY, KEPT_KEY, readHeld, readKept, keepOffSync, heldFromSync } from '${root}/src/lib/heldPlans.ts';`);
let n = 0;
/** A fresh start of the site, built with the switch at `mode`. */
const start = async (mode, { native = false, account = null, reload = false } = {}) => {
  globalThis.__native = native;
  const outfile = join(dir, `${n++}.mjs`);
  await build({
    entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'error', external: ['@revenuecat/*'],
    define: { 'import.meta.env': JSON.stringify({ BASE_URL: '/', DEV: false, PROD: true, VITE_REVENUECAT_WEB_KEY: 'rcb_test', ...(reload ? { VITE_CLOUD_SYNC_URL: 'https://sync.example.test' } : {}), ...(mode === undefined ? {} : { VITE_KEEP_PLAN: mode }) }), __APP_VERSION__: '"0.0.0"' },
    plugins: [{ name: 'web', setup(b) { b.onResolve({ filter: /^@capacitor\/core$/ }, (a) => (a.importer === core ? undefined : { path: core })); if (reload) b.onResolve({ filter: /\/googleAuth$/ }, () => ({ path: google })); } }],
  });
  const m = { ...(await import(pathToFileURL(outfile))) };
  if (!reload) m.useAuthStore.setState({ account, ready: true, purchasesLinked: account !== null });
  m.initImportEdits();
  m.initProSeen();
  m.keep.initKeepPlan();
  m.st = () => m.useDesign.getState();
  m.id = () => m.projects.getActiveId();
  m.held = () => m.readHeld()[m.id()];
  m.wall = () => (m.useProStore.getState().upsellOpen ? m.useProStore.getState().upsellTrigger : null);
  m.close = () => m.useProStore.getState().closeUpsell();
  m.edit = (k) => { for (let i = 0; i < k; i++) { now += 1000; m.st().addFurniture('sofa', { x: i * 10, y: i }); } };
  m.fresh = (name = 'Imported plan') => { m.projects.createProject(name); m.st().newProject(); m.st().setProjectName(name); };
  m.load = (sample = false) => { // what ImportDialog does
    const release = m.holdImportEdits();
    const would = m.keep.wouldHoldImport(m.st());
    m.st().setBackground({ src: 'data:,', imgWidth: 1, imgHeight: 1, x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 });
    m.st().importWalls([wall(0), wall(400)], true, []); m.st().detectRoomsFromWalls();
    m.noteFirstImport(sample); m.keep.noteImportToHold(would, sample);
    release();
    return would;
  };
  m.save = async () => { await wait(700); };
  return m;
};
/** The tab was closed and the site is opened again, `later` after that. */
const nextVisit = async (mode, later = DAY, opts) => { await wait(700); sessionStorage.clear(); now += later; return start(mode, opts); };
const wall = (x) => ({ id: `w${x}`, start: { x, y: 0 }, end: { x: x + 300, y: 0 }, thickness: 10, height: 270, color: '#fff' });
/** The saves of the visit before land first, as they would have. */
const wipe = async () => { await wait(700); localStorage.clear(); sessionStorage.clear(); modal = false; };
let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : ` -- ${detail}`}`);
  if (!ok) failures++;
};
const ASK = 1400;

try {
  // 1. Off is today's app.
  for (const mode of [undefined, 'off', 'on', '']) {
    await wipe();
    const m = await start(mode);
    m.fresh(); const would = m.load(); m.edit(12); await m.save(); await wait(ASK);
    const held = localStorage.getItem(m.HELD_KEY);
    check(`switch ${mode === undefined ? 'not set' : `"${mode}"`}: no line, nothing held, no Pro screen, syncs as today`, !would && held === null && m.wall() === null && m.projects.getCloudState().projects.length === 1 && Object.keys(m.keep.useHeldPlans.getState().held).length === 0);
  }
  { // Switched off again after a test: whatever was held opens and syncs as if there had been none.
    await wipe();
    let m = await start('edits'); m.fresh(); m.load(); await m.save(); const id = m.id();
    check('(on: that plan is held and not in the cloud copy)', !!m.held() && m.projects.getCloudState().projects.length === 0);
    now += 30 * DAY; m = await start('off');
    check('switched off again: an old held plan opens, its note is gone, and it syncs once the account has answered', localStorage.getItem(m.HELD_KEY) === null && m.keep.mayOpenProject(id) && m.wall() === null && (m.projects.applyCloudState({ projects: [], tombstones: [] }), localStorage.getItem(m.KEPT_KEY) === null) && m.projects.getCloudState().projects.length === 1 && Object.keys(m.keep.useHeldPlans.getState().held).length === 0);
  }

  // 2. On, after 10 changes.
  await wipe();
  let m = await start('edits');
  m.fresh();
  check('the line shows before the import', m.keep.wouldHoldImport(m.st()));
  m.load(); await wait(ASK);
  check('the plan is held, open, and no Pro screen opens yet', m.held()?.edits === 0 && m.wall() === null && m.keep.heldState(m.held()).state === 'free');
  m.edit(9); await wait(ASK);
  check('9 changes: nothing yet', m.held().edits === 9 && m.wall() === null);
  modal = true; m.edit(1); await wait(ASK);
  check('10 changes, but another window is open: it waits', m.wall() === null);
  modal = false; await wait(ASK);
  check('then the Pro screen opens', m.wall() === 'keepPlan:edits' && m.held().asked);
  check('the ten free changes are used: the plan is locked, own drawings are not', m.keep.heldState(m.held()).state === 'locked' && m.keep.changesLeft(m.held()) === 0 && !m.keep.drawingNeedsPro());
  m.close(); check('it needs Pro to open, also in the same visit, and is not told twice', !m.keep.mayOpenProject(m.id()) && m.wall() === 'keepPlan:locked' && !m.keep.takeLockedNotice()); m.close();
  { m.useProStore.setState({ isPro: true }); check('Pro opens it again, with every change', m.keep.mayOpenProject(m.id()) && !m.held() && m.st().furniture.length === 10); }

  // An upload beside a project of their own (the homepage's upload box).
  await wipe(); m = await start('edits'); m.fresh('Untitled home'); m.edit(2); await m.save();
  { const own = m.id();
    check('with a home of their own, another upload may be tried', m.projects.nextProjectNeedsPro() && m.keep.mayTryImport());
    m.fresh(); check('it is held before anything is in it', m.keep.holdExtraImport() && m.held().extra === true);
    check('closed without a plan: it goes again, their own home stays', m.keep.dropUnusedImport() && m.projects.listProjects().map((p) => p.id).join() === own && Object.keys(m.readHeld()).length === 0);
    m.fresh(); m.keep.holdExtraImport(); const id = m.id(); m.load(); await m.save();
    check('with a plan it stays, held', !m.keep.dropUnusedImport() && m.held()?.extra === true);
    m.projects.setActiveId(own); check('their own home is never dropped by it', !m.keep.dropUnusedImport()); m.projects.setActiveId(id);
    while (m.st().walls.length) m.st().undo(); m.edit(1);
    check('undone and drawn over: no second free drawing', m.held()?.extra === true);
    m.edit(12); await wait(ASK); check('it asks after the free changes too', m.wall() === 'keepPlan:edits'); m.close();
    check('and their own home still opens', m.keep.mayOpenProject(own) && m.projects.readProject(own).furniture.length === 2); }
  await wipe(); m = await start('edits', { native: true }); m.fresh(); check('never in the apps', !m.keep.mayTryImport() && !m.keep.holdExtraImport());
  await wipe(); m = await start('off'); m.fresh(); check('nor with the switch off', !m.keep.mayTryImport() && !m.keep.holdExtraImport());

  // `import_edits` (importEdits.ts) and the free changes count the same, also when the plan
  // is left and opened again in a new tab (31 Dec 2026: someone used all ten and was not counted).
  await wipe(); m = await start('edits'); m.fresh(); m.load();
  { const id = m.id(), both = () => [m.readHeld()[id].edits, JSON.parse(localStorage.getItem('hd.importEdits.count')).n].join();
    const reopen = async (minutes) => { m = await nextVisit('edits', minutes * MIN); const open = m.keep.mayOpenProject(id); m.st().loadSnapshot(m.projects.readProject(id)); return open; };
    check('left right after the import and opened again in a new tab', await reopen(1) && both() === '0,0');
    m.edit(4); check('four changes: both say four', both() === '4,4', both());
    check('left again, back after 29 minutes', await reopen(29)); m.edit(6);
    check('six more: both say ten', both() === '10,10', both()); }

  // The visit, with changes left.
  await wipe(); m = await start('edits'); m.fresh(); m.load(); m.edit(4);
  await m.save();
  check('saved in the same place and shape as every project', JSON.parse(localStorage.getItem(`homedesigner.project.${m.id()}`)).furniture.length === 4);
  { const id = m.id(), at = m.held().at;
    m = await start('edits');
    check('a reload or crash keeps the plan and its count', m.st().furniture.length === 4 && m.readHeld()[id].at === at && m.readHeld()[id].edits === 4 && m.keep.mayOpenProject(id));
    now += 9 * DAY; m = await start('edits');
    check('the same tab stays the same visit, however long it is open', m.keep.mayOpenProject(id) && m.keep.heldState(m.readHeld()[id]).state === 'free' && !m.keep.takeLockedNotice());
    m.edit(1); await m.save(); m.load();
    check('importing again into it changes nothing about that', m.readHeld()[id].at === at && m.readHeld()[id].edits >= 4);
    // The 30 minutes: from the last change, not from the import.
    now += 3 * DAY; m.edit(1); m = await nextVisit('edits', 29 * MIN);
    check('tab closed, back 29 minutes after the last change: still open', m.keep.mayOpenProject(id) && m.wall() === null && !m.keep.takeLockedNotice());
    now += 5 * MIN;
    check('and from then on it is this visit', m.keep.mayOpenProject(id) && m.keep.heldState(m.readHeld()[id]).state === 'free');
    m = await nextVisit('edits', 31 * MIN);
    check('back on the home screen it is said once: locked, not lost', m.keep.takeLockedNotice() && !m.keep.takeLockedNotice());
    check('back after more than 30 minutes: needs Pro to open, and nothing is deleted', !m.keep.mayOpenProject(id) && m.wall() === 'keepPlan:locked' && m.projects.readProject(id).walls.length === 2 && m.projects.listProjects().length === 1);
    check('the Pro screen has said it: no second message', !m.keep.takeLockedNotice());
    now -= 2 * DAY; check('a clock set back does not open it', m.keep.heldState(m.readHeld()[id]).state === 'locked'); now += 2 * DAY;
    m.close(); heard.length = 0;
    check('an own drawing may be started beside a locked plan; another import asks for Pro as today', !m.keep.drawingNeedsPro() && m.projects.nextProjectNeedsPro());
    { const locked = m.id(); m.fresh('Untitled home'); m.edit(3); await m.save();
      check('one drawing, not two; the locked plan is as it was', m.keep.drawingNeedsPro() && m.projects.readProject(locked).walls.length === 2 && !m.held());
      m.projects.deleteProject(m.id()); m.projects.setActiveId(locked); m.st().loadSnapshot(m.projects.readProject(locked)); }
    m.useProStore.setState({ isPro: true });
    check('Pro, even then: kept for good, opens, and may sync', m.keep.mayOpenProject(id) && localStorage.getItem(m.HELD_KEY) === null && heard.includes('project-local-change'));
    m.projects.applyCloudState({ projects: [], tombstones: [] });
    check('and goes up once the account has answered', m.projects.getCloudState().projects.length === 1);
    m.useProStore.setState({ isPro: false }); now += 60 * DAY;
    check('Pro ends later: a kept plan stays kept', m.keep.mayOpenProject(id) && m.wall() === null); }

  // The account's own copy: the empty project went up before the plan was in it.
  await wipe(); m = await start('edits', { account: { subject: '1' } }); m.fresh(); await m.save();
  { const id = m.id(), empty = m.projects.getCloudState().projects[0];
    check('(an empty new project syncs as today)', empty?.id === id);
    const done = m.keepOffSync(id);
    check('while the plan is being imported nothing of it goes up', m.projects.getCloudState().projects.length === 0);
    m.load(); done(); await m.save();
    m.projects.applyCloudState({ projects: [{ ...empty, updatedAt: now + DAY }], tombstones: [] });
    check('a newer empty copy from another device does not replace it', m.projects.readProject(id).walls.length === 2);
    m.projects.applyCloudState({ projects: [], tombstones: [{ id, updatedAt: now + DAY }] });
    check('nor does deleting that copy there delete it', m.projects.readProject(id)?.walls.length === 2 && !!m.held());
    now += 5000; m.edit(1); await m.save();
    check('and it can still be saved', m.projects.readProject(id).furniture.length === 1);
    now += 2 * DAY; m.useProStore.setState({ isPro: true });
    check('Pro: it waits until the account has said what it has', m.projects.getCloudState().projects.length === 0);
    m.projects.applyCloudState({ projects: [{ ...empty, updatedAt: now - DAY }], tombstones: [{ id, updatedAt: now - DAY }] });
    check('Pro: it becomes the newest copy', m.projects.getCloudState().projects[0]?.updatedAt === now && m.projects.getCloudState().projects[0].snapshot.walls.length === 2);
    m.useAuthStore.setState({ account: null }); m.useProStore.setState({ isPro: false }); m.fresh();
    check('Pro was on here and the session has ended: counts as Pro', !m.load() && !m.held());
    m.useAuthStore.setState({ account: { subject: '1' }, purchasesLinked: true }); m.useAuthStore.setState({ account: null, purchasesLinked: false }); m.fresh();
    check('signed in again and Pro has really ended: held as for anyone', m.load() && !!m.held()); }

  // Sign-in to pay leaves the page and comes back.
  await wipe(); m = await start('edits'); m.fresh(); m.load(); m.edit(10); await wait(ASK); await m.save();
  { const id = m.id();
    m = await start('edits', { account: { subject: '1', email: null, name: null, imageUrl: null } });
    m.useAuthStore.setState({ purchasesLinked: false });
    check('back from Google, account not read yet: counts as Pro, still held', m.keep.surelyNotPro() === false && !!m.readHeld()[id] && m.keep.mayOpenProject(id));
    m.useAuthStore.setState({ purchasesLinked: true });
    check('signed in without Pro: held as before, not uploaded', !!m.readHeld()[id] && m.projects.getCloudState().projects.length === 0);
    m.projects.applyCloudState({ projects: [], tombstones: [] });
    check('a sync from the account leaves it alone', !!m.projects.readProject(id) && !!m.readHeld()[id]);
    m.useProStore.setState({ isPro: true });
    check('paid in the same visit: kept', localStorage.getItem(m.HELD_KEY) === null && !!m.projects.readProject(id)); }

  // 3. On, as soon as the plan is shown.
  await wipe(); m = await start('shown'); m.fresh(); m.load();
  check('shown: a moment to see the plan first', m.wall() === null);
  await wait(ASK);
  check('shown: then the Pro screen opens, once', m.wall() === 'keepPlan:shown');
  m.close(); m.edit(15); await wait(ASK);
  check('shown: not again after 15 changes', m.wall() === null);
  await wipe(); m = await start('shown'); m.fresh(); m.load(); await m.save();
  { const id = m.id(); m.useAuthStore.setState({ ready: false }); m = await start('shown'); m.keep.mayOpenProject(id); await wait(ASK);
    check('shown: page closed before it could open: opens on coming back', m.wall() === 'keepPlan:shown'); }

  // 4. Never touched.
  await wipe(); m = await start('off'); m.fresh('Old home'); m.load(); m.edit(3); await m.save();
  { const id = m.id(), before = localStorage.getItem(`homedesigner.project.${id}`);
    m = await start('edits');
    check('a project from before: no line, not held, byte for byte the same', !m.keep.wouldHoldImport(m.st()) && !m.held() && localStorage.getItem(`homedesigner.project.${id}`) === before);
    m.load(); m.edit(20); await wait(ASK); m = await nextVisit('edits', 40 * DAY);
    check('not even when another plan is imported into it', !m.held() && m.wall() === null && m.keep.mayOpenProject(id) && m.projects.getCloudState().projects.length === 1); }
  await wipe(); m = await start('edits'); m.fresh('Untitled home'); m.edit(20); await wait(ASK);
  check('an own drawing', !m.held() && m.wall() === null);
  await wipe(); m = await start('edits'); m.fresh(); m.load(true); m.edit(20); await wait(ASK);
  check('our sample plan', !m.held() && m.wall() === null);
  await wipe(); m = await start('edits'); m.projects.createProject('Courtyard', { sample: true }); m.st().loadSample(); m.edit(12); await wait(ASK);
  check('a template (its own wall is another matter)', !m.held() && !String(m.wall()).startsWith('keepPlan'));
  await wipe(); m = await start('edits'); m.useProStore.setState({ isPro: true }); m.fresh(); m.load(); m.edit(12); await wait(ASK);
  check('someone with Pro', !m.held() && m.wall() === null);
  for (const [what, state] of [['signed in, purchases not read', { account: { subject: '1' }, purchasesLinked: false }], ['session not checked yet', { ready: false }], ['signing in right now', { busy: true }]]) {
    await wipe(); m = await start('edits'); m.useAuthStore.setState(state); m.fresh(); const would = m.load(); m.edit(12); await wait(ASK);
    check(`Pro not known (${what}) counts as Pro`, !would && !m.held() && m.wall() === null);
  }
  await wipe(); m = await start('edits'); m.fresh();
  { m.useAuthStore.setState({ ready: false }); const would = m.keep.wouldHoldImport(m.st()); m.useAuthStore.setState({ ready: true }); m.keep.noteImportToHold(would, false);
    check('the line was not shown before the import: not held', !m.held()); }
  for (const mode of ['edits', 'shown']) {
    await wipe(); m = await start(mode, { native: true }); m.fresh(); const would = m.load(); m.edit(12); await wait(ASK);
    check(`Android and iPhone, even when built with "${mode}"`, !would && !m.held() && m.wall() === null && m.keep.mayOpenProject(m.id()));
  }

  await wipe(); m = await start('edits'); m.fresh(); m.load(); m.edit(9); m.useDraw.setState({ active: true }); m.edit(1); await wait(ASK);
  check('a wall is being drawn: the Pro screen waits', m.wall() === null);
  m.drawBridge.drafting3D = true; m.useDraw.setState({ active: false }); await wait(ASK);
  check('one being drawn in 3D: it waits', m.wall() === null);
  handlers.pointerdown.forEach((f) => f()); m.drawBridge.drafting3D = false; await wait(ASK);
  check('something being dragged: it waits', m.wall() === null);
  handlers.pointerup.forEach((f) => f()); await wait(ASK);
  check('and opens afterwards', m.wall() === 'keepPlan:edits');

  await wipe(); m = await start('off'); m.fresh();
  check('switch off: starting another drawing asks for Pro exactly as before', m.keep.drawingNeedsPro() === m.projects.nextProjectNeedsPro() && m.keep.drawingNeedsPro() && !m.keep.isLockedPlan(m.id()) && !m.keep.takeLockedNotice());
  await wipe(); m = await start('edits'); m.fresh('Untitled home'); await m.save(); m = await start('edits');
  check('an empty project from before does not count as existing work', m.load() && !!m.held());

  // Signed in and the page is loaded again: the real restoreSession, not signIn.
  const reloaded = async (pro) => { // as App.tsx starts: refresh, then the session
    server = pro; globalThis.__session = true;
    localStorage.setItem('homedesigner.google-account.v1', JSON.stringify({ subject: '1', email: null, name: null, imageUrl: null }));
    const x = await start('edits', { reload: true });
    x.before = x.keep.surelyNotPro();
    await x.useProStore.getState().refresh(); await x.useAuthStore.getState().restoreSession();
    return x;
  };
  await wipe(); m = await start('edits'); m.fresh(); m.load(); await m.save();
  { const id = m.id(), at = m.held().at;
    m = await reloaded(false);
    check('signed in without Pro, page loaded again: counts as Pro only until the account is read', !m.before && m.keep.surelyNotPro() && m.useAuthStore.getState().account?.subject === '1');
    check('the plan is still held, and open', m.readHeld()[id]?.at === at && m.keep.mayOpenProject(id));
    m.edit(10); await wait(ASK);
    check('and the Pro screen still comes after 10 changes', m.wall() === 'keepPlan:edits'); m.close(); await m.save();
    sessionStorage.clear(); now += DAY; m = await start('edits', { account: { subject: '1' } }); m.useAuthStore.setState({ purchasesLinked: false });
    check('the next visit, opened before we know about Pro: it opens', m.keep.mayOpenProject(id) && m.wall() === null);
    m.edit(1);
    m.useAuthStore.setState({ purchasesLinked: true });
    check('and once we know there is none it is locked, a change made meanwhile or not', !m.keep.mayOpenProject(id) && m.wall() === 'keepPlan:locked'); m.close(); await m.save();
    sessionStorage.clear(); now += DAY; m = await reloaded(false);
    check('a later visit: locked for them too', !m.keep.mayOpenProject(id) && m.wall() === 'keepPlan:locked'); m.close();
    m.fresh('Imported plan'); check('and a new import after a reload is held', m.load() && !!m.held()); await m.save();
    m = await reloaded('down');
    check('the account server does not answer: counts as Pro, nothing is lost', !m.keep.surelyNotPro() && m.keep.mayOpenProject(id) && !!m.readHeld()[id]);
    m = await reloaded(true);
    check('signed in with Pro, page loaded again: every plan is kept', m.useProStore.getState().isPro && Object.keys(m.readHeld()).length === 0 && m.keep.mayOpenProject(id)); }

  // 5. The project is used for something else.
  await wipe(); m = await start('edits'); m.fresh(); m.load();
  while (m.st().walls.length) m.st().undo();
  m.st().redo(); while (m.st()._future.length) m.st().redo(); now += 1000; m.edit(1);
  check('undo and redo of the import: still held', m.st().walls.length === 2 && !!m.held());
  while (m.st().walls.length) m.st().undo();
  now += 1000; m.st().addWall({ x: 0, y: 0 }, { x: 300, y: 0 });
  check('import undone and drawn by hand instead: an own drawing', !m.held());
  // The walls placed later, from the button on the plan (lib/traceLater.ts), with a sofa put on the picture before.
  await wipe(); m = await start('edits'); m.fresh();
  { const would = m.keep.wouldHoldImport(m.st()); m.st().setBackground({ src: 'data:,', imgWidth: 10, imgHeight: 10, x: 0, y: 0, scale: 1, rotation: 0, opacity: 0.5 }); m.edit(1);
    m.keep.noteBeforeTrace(m.st()); m.st().importWalls([0, 400].map((x) => ({ id: `l${x}`, start: { x, y: 0 }, end: { x: x + 300, y: 0 }, thickness: 10, height: 270, color: '#fff' })), false, []); m.keep.noteImportToHold(would, false);
    check('walls traced later: held like any import', would && !!m.held());
    m.st().undo(); now += 1000; m.st().addWall({ x: 0, y: 0 }, { x: 300, y: 0 });
    check('  undone and drawn by hand, with the sofa still there: an own drawing', m.st().furniture.length === 1 && m.st().walls.length === 1 && !m.held()); }
  await wipe(); m = await start('edits'); m.fresh(); m.load(); await m.save();
  { const id = m.id();
    check('"delete and start new" in place', m.replaceSoleProject(id, 'Untitled home') && !m.readHeld()[id]);
    m.edit(20); await wait(ASK); m = await nextVisit('edits', 9 * DAY);
    check('the drawing made there is free', m.wall() === null && m.keep.mayOpenProject(id)); }
  await wipe(); m = await start('edits'); m.fresh(); m.load(); await m.save();
  { const id = m.id(); m.st().loadSnapshot(m.projects.readProject(id));
    check('home and back into the same plan: still held', !!m.readHeld()[id]);
    m.st().loadSnapshot({ walls: [wall(9)], rooms: [], furniture: [], openings: [] });
    check('another plan opened over it: that one is not held', !m.readHeld()[id]); }
  await wipe(); m = await start('edits'); m.fresh(); m.load(); await m.save();
  { const id = m.id(); m.fresh('Untitled home');
    check('a second project leaves the first one held and is itself free', !!m.readHeld()[id] && !m.held());
    m.projects.deleteProject(id); m = await start('edits');
    check('a deleted project leaves no note behind', localStorage.getItem(m.HELD_KEY) === null); }
  await wipe(); m = await start('edits'); m.fresh(); globalThis.__full = m.HELD_KEY; m.load(); globalThis.__full = null; m.edit(12); await wait(ASK);
  check('the note cannot be saved: the plan is simply free', !m.held() && m.wall() === null);
  await wipe(); localStorage.setItem('homedesigner.heldPlans.v1', '{"x":{"at":"soon"},"y":null'); m = await start('edits');
  check('a damaged note is ignored', Object.keys(m.readHeld()).length === 0);

  // 6. Project files carry the time of the import, and follow the same rule.
  { const click = [];
    document.body = { appendChild() {}, removeChild() {} };
    document.createElement = (tag) => { const el = { tag, style: {}, click() { click.push(el); }, remove() {}, setAttribute() {} }; return el; };
    const save = async (x) => { await x.exportProject({ ...JSON.parse(JSON.stringify({ walls: x.st().walls, rooms: x.st().rooms, furniture: x.st().furniture, openings: x.st().openings, background: null, projectName: x.st().projectName, floors: x.st().floors, floorGeom: x.st().floorGeom, activeFloorId: x.st().activeFloorId })) }, x.keep.heldSince(x.id())); return JSON.parse(decodeURIComponent(click.at(-1).href.split(',').slice(1).join(','))); };
    const read = async (x, file) => { const p = x.openProjectFile(); const el = click.at(-1); el.files = [{ text: async () => JSON.stringify(file) }]; await el.onchange(); return p; };
    await wipe(); m = await start('edits'); m.fresh(); m.load(); m.edit(4); const at = m.held().at, id = m.id();
    const file = await save(m);
    check('a held plan: its file has the import date', file.heldSince === at && file.walls.length === 2);
    now += 2 * DAY; let snap = await read(m, file);
    m.projects.createProject('x'); m.st().loadSnapshot(snap); m.keep.noteOpenedFile(snap.heldSince);
    check('opened from the projects screen: the same held plan, same count, open in this visit', m.held()?.at === at && m.held().edits === 4 && m.id() !== id && m.keep.mayOpenProject(m.id()));
    m.edit(1); m.st().loadSnapshot(snap); m.keep.noteOpenedFile(snap.heldSince);
    check('opened again inside the editor after a change: still held', m.held()?.at === at);
    m = await nextVisit('edits');
    check('the locked plan is found in the list, not added again', m.keep.lockedCopyOf(at) !== null && m.keep.lockedCopyOf(at + 1) === null);
    check('in the next visit the file meets the lock', m.keep.isLockedFile(snap.heldSince) && !m.keep.mayOpenProject(m.id()) && m.wall() === 'keepPlan:locked'); m.close();
    { const list = localStorage.getItem(m.HELD_KEY); localStorage.removeItem(m.HELD_KEY); // another browser, minutes later
      check('and in another browser at once', m.keep.isLockedFile(snap.heldSince));
      m.projects.createProject('elsewhere'); m.st().loadSnapshot(snap); m.keep.noteOpenedFile(snap.heldSince);
      check('there it is added as a locked plan, without a second message', m.keep.heldState(m.held())?.state === 'locked' && !m.keep.takeLockedNotice() && !m.keep.mayOpenProject(m.id())); m.close();
      localStorage.setItem(m.HELD_KEY, list); }
    m = await start('edits'); m.fresh('Untitled home'); m.edit(2);
    { const own = await save(m); check('an own drawing: no date in its file', !('heldSince' in own)); snap = await read(m, own); m.st().loadSnapshot(snap); m.keep.noteOpenedFile(snap.heldSince); check('and it opens free', !m.held() && !m.keep.isLockedFile(snap.heldSince)); }
    { const old = { ...file }; delete old.heldSince; snap = await read(m, old); m.projects.createProject('y'); m.st().loadSnapshot(snap); m.keep.noteOpenedFile(snap.heldSince); const y = m.id(); m = await nextVisit('edits', 30 * DAY); check('a file from before: free for good', !m.readHeld()[y] && m.keep.mayOpenProject(y)); }
    for (const [what, since] of [['text', 'soon'], ['nothing', null], ['no number', NaN]]) { snap = await read(m, { ...file, heldSince: since }); check(`a damaged date (${what}) opens free, no error`, snap.heldSince === undefined && snap.walls.length === 2); }
    snap = await read(m, { ...file, heldSince: now + 90 * DAY }); m.projects.createProject('z'); m.st().loadSnapshot(snap); m.keep.noteOpenedFile(snap.heldSince);
    check('a date in the future does not open it', m.keep.isLockedFile(now + 90 * DAY) && !m.keep.mayOpenProject(m.id())); m.close();
    m.useProStore.setState({ isPro: true });
    check('with Pro: no date goes in, and a dated file opens as a kept plan', !('heldSince' in (await save(m))) && (m.keep.noteOpenedFile(at), !m.held()) && !m.keep.isLockedFile(at));
    await wipe(); m = await start('off'); m.fresh(); m.load(); snap = await read(m, file); m.st().loadSnapshot(snap); m.keep.noteOpenedFile(snap.heldSince);
    check('switch off: files are as they always were', !('heldSince' in (await save(m))) && !m.held() && !m.keep.isLockedFile(at)); }

  // Drawn in on another device since the import: Pro keeps both plans, also when it
  // comes before this browser has heard of that drawing (paid first, signed in after).
  await wipe(); m = await start('edits', { account: { subject: '1' } }); m.fresh(); await m.save();
  { const id = m.id(), first = m.projects.getCloudState().projects[0]; m.load(); await m.save();
    const theirs = { ...first, updatedAt: now + DAY, snapshot: { ...m.projects.readProject(id), walls: [wall(0), wall(400), wall(800)] } };
    now += 2 * DAY; m.useProStore.setState({ isPro: true }); m.edit(1); await m.save(); m.edit(1);
    globalThis.__full = 'any'; m.projects.applyCloudState({ projects: [theirs], tombstones: [] }); globalThis.__full = undefined;
    check('no room to move it: nothing is changed or sent, it waits', m.id() === id && m.projects.readProject(id).walls.length === 2 && m.projects.getCloudState().projects.length === 0);
    m.edit(1); heard.length = 0; m.projects.applyCloudState({ projects: [theirs], tombstones: [] });
    const up = m.projects.getCloudState().projects, own = m.id();
    check('Pro: the plan gets its own place, with its last change, and is the open one', own !== id && heard.includes('projects-updated') && up.length === 2 && up.some((p) => p.id === own && p.snapshot.walls.length === 2 && p.snapshot.furniture.length === 3) && up.some((p) => p.id === id && p.updatedAt === theirs.updatedAt && p.snapshot.walls.length === 3));
    m.edit(1); await m.save();
    m.projects.applyCloudState({ projects: [theirs, ...m.projects.getCloudState().projects], tombstones: [] });
    check('and the other drawing is still there beside it', m.projects.listProjects().length === 2 && m.projects.readProject(id).walls.length === 3 && m.projects.readProject(own).furniture.length === 4 && m.projects.getCloudState().tombstones.length === 0); }

  // Two devices on one account. `server` is what the account holds, merged as the Worker
  // does it (workers/design-sync/src/index.ts, sync): the newest wins.
  const cloud = (projects = [], tombstones = []) => {
    const p = new Map(projects.map((x) => [x.id, x])), d = new Map(tombstones.map((x) => [x.id, x]));
    const merge = (s) => {
      for (const x of s.projects) if (!(p.get(x.id)?.updatedAt >= x.updatedAt) && !(d.get(x.id)?.updatedAt >= x.updatedAt)) { p.set(x.id, structuredClone(x)); d.delete(x.id); }
      for (const x of s.tombstones) if (!(d.get(x.id)?.updatedAt >= x.updatedAt) && !(p.get(x.id)?.updatedAt > x.updatedAt)) { d.set(x.id, x); p.delete(x.id); }
      return structuredClone({ projects: [...p.values()], tombstones: [...d.values()] });
    };
    return { p, d, sync: (x) => x.projects.applyCloudState(merge(x.projects.getCloudState())), merge };
  };
  /** An imported plan in a project the account knows, and what the other device did there after it. */
  const two = async (other) => {
    await wipe(); const x = await start('shown', { account: { subject: '1' } }); x.fresh(); await x.save();
    const c = cloud(); c.sync(x); const id = x.id(), empty = structuredClone(c.p.get(id));
    now += 1000; x.load(); await x.save(); now += DAY;
    if (other === 'drawn') c.merge({ projects: [{ ...empty, updatedAt: now, snapshot: { ...x.projects.readProject(id), walls: [wall(0), wall(400), wall(800)] } }], tombstones: [] });
    if (other === 'touched') c.merge({ projects: [{ ...empty, updatedAt: now }], tombstones: [] });
    now += 1000; return { x, c, id };
  };
  const walls3 = (x, id) => x.projects.readProject(id)?.walls.length === 3;
  for (const pro of [false, true]) {
    const who = pro ? 'kept by Pro, not synced yet' : 'locked';
    { const { x, c, id } = await two('drawn'); if (pro) x.useProStore.setState({ isPro: true });
      x.projects.deleteProject(id); for (const f of handlers['projects-updated']) f(); check(`${who}, deleted: gone from this device`, !x.projects.readProject(id) && !(id in x.readHeld()) && !(id in x.keep.useHeldPlans.getState().held));
      now += 1000; c.sync(x); check(`${who}, deleted: the other device's drawing is still in the account, and comes here`, c.p.get(id)?.snapshot.walls.length === 3 && walls3(x, id) && !(id in x.readKept()));
      x.projects.setActiveId(id); x.st().loadSnapshot(x.projects.readProject(id)); now += 5000; x.edit(1); await x.save();
      check(`${who}, deleted: that drawing can be changed and saved`, x.projects.readProject(id).furniture.length === 1);
      now += 1000; x.projects.deleteProject(id); now += 1000; c.sync(x); check(`${who}: deleting that one too is an ordinary deletion`, !c.p.has(id) && !x.projects.readProject(id)); }
    for (const other of ['nothing', 'touched']) {
      const { x, c, id } = await two(other); if (pro) x.useProStore.setState({ isPro: true });
      x.projects.deleteProject(id); now += 1000; c.sync(x); now += 1000; c.sync(x);
      check(`${who}, deleted, ${other === 'nothing' ? 'an old' : 'a newer'} empty copy in the account: it does not come back`, !c.p.has(id) && x.projects.listProjects().length === 0); }
  }
  { // The other device drew offline before the deletion here, and comes online after it.
    const { x, c, id } = await two('touched'); const offline = now; now += DAY; x.projects.deleteProject(id); c.sync(x); now += 1000; c.sync(x);
    c.merge({ projects: [{ id, name: 'B', updatedAt: offline, snapshot: { ...c.p.get(id)?.snapshot, projectName: 'B', walls: [wall(0), wall(400), wall(800)], rooms: [], furniture: [], openings: [] } }], tombstones: [] }); c.sync(x);
    check('deleted here after they drew offline: their drawing still gets into the account', c.p.get(id)?.snapshot.walls.length === 3 && walls3(x, id)); }
  { // Deleted and started new, then a second import into the same project, before any sync.
    const { x, c, id } = await two('drawn'); x.replaceSoleProject(id, 'Imported plan'); now += 1000; x.load(); await x.save(); c.sync(x);
    check('a new import where a replaced plan still waits: held, not uploaded', !!x.readHeld()[id] && x.id() === id && c.p.size === 1 && c.p.get(id).snapshot.walls.length === 3);
    x.useProStore.setState({ isPro: true }); c.sync(x); now += 1000; c.sync(x);
    check('and with Pro both are there', c.p.size === 2 && walls3(x, id) && x.projects.readProject(x.id()).walls.length === 2); }
  { // Deleted while a sync was on its way.
    const { x, c, id } = await two('nothing'); const answer = c.merge(x.projects.getCloudState());
    x.projects.deleteProject(id); x.projects.applyCloudState(answer); c.sync(x);
    check('deleted while a sync was on its way: it stays deleted', !c.p.has(id) && x.projects.listProjects().length === 0); }
  { // The wall's "Delete ... and start a new one" keeps the project's id.
    const { x, c, id } = await two('drawn');
    x.replaceSoleProject(id, 'Mine'); now += 5000; x.st().addWall({ x: 0, y: 0 }, { x: 300, y: 0 }); await x.save(); c.sync(x); now += 1000; c.sync(x);
    const own = x.id();
    check('"delete and start new": the new drawing and the other device\'s are both there', own !== id && walls3(x, id) && x.projects.readProject(own).walls.length === 1 && c.p.size === 2 && c.p.get(id).snapshot.walls.length === 3); }

  // Switched off with plans held, or kept by Pro and not synced yet.
  for (const pro of [false, true]) {
    const who = pro ? 'a customer\'s plan' : 'a held plan';
    { const { x, c, id } = await two('drawn'); if (pro) x.useProStore.setState({ isPro: true }); await x.save();
      const off = await start('off', { account: { subject: '1' } });
      check(`switched off, ${who}: it opens, nothing is locked`, off.keep.mayOpenProject(id) && localStorage.getItem(off.HELD_KEY) === null && Object.keys(off.keep.useHeldPlans.getState().held).length === 0);
      c.sync(off); now += 1000; c.sync(off); const own = off.id();
      check(`switched off, ${who}: it and the other device's drawing both stay`, own !== id && off.projects.readProject(own).walls.length === 2 && walls3(off, id) && c.p.size === 2 && localStorage.getItem(off.KEPT_KEY) === null); }
    { const { x, c, id } = await two('nothing'); if (pro) x.useProStore.setState({ isPro: true }); await x.save();
      const off = await start('off', { account: { subject: '1' } }); c.sync(off); now += 1000; c.sync(off);
      check(`switched off, ${who}, nothing drawn elsewhere: it goes up as it is`, c.p.size === 1 && c.p.get(id).snapshot.walls.length === 2); }
  }
  { const { x, c, id } = await two('drawn'); await x.save();
    globalThis.__full = x.KEPT_KEY; let off = await start('off', { account: { subject: '1' } }); c.sync(off); globalThis.__full = null;
    check('switched off, no room for the note: nothing changes, not here and not there', off.projects.readProject(id).walls.length === 2 && c.p.get(id).snapshot.walls.length === 3 && off.keep.mayOpenProject(id));
    off = await start('off', { account: { subject: '1' } }); c.sync(off); check('and at the next start both stay', off.projects.listProjects().length === 2 && walls3(off, id)); }

  // The plan gets an id of its own: no room at each step, and a second tab.
  for (const [what, key] of [['the project list', 'homedesigner.projects.index.v1'], ['the open project', 'homedesigner.activeProject.v1']]) {
    const { x, c, id } = await two('drawn'); x.useProStore.setState({ isPro: true });
    const files = () => Object.keys(Object.fromEntries([...Array(localStorage.length)].map((_, i) => [localStorage.key(i), 1]))).filter((k) => /^homedesigner\.project\.(?!v1$)/.test(k)).length;
    globalThis.__full = key; c.sync(x); globalThis.__full = null;
    check(`no room to write ${what}: our plan is untouched, in the list, and waits`, x.id() === id && x.projects.readProject(id).walls.length === 2 && x.projects.listProjects().length === 1 && x.projects.listProjects()[0].id === id && files() === 1 && id in x.readKept());
    c.sync(x); check('with room again: both are there', x.projects.listProjects().length === 2 && walls3(x, id) && x.projects.readProject(x.id()).walls.length === 2); }
  { const { x, c, id } = await two('touched'); x.useProStore.setState({ isPro: true });
    globalThis.__full = 'homedesigner.projects.index.v1'; c.sync(x); globalThis.__full = null;
    check('no room to write the project list: a newer empty copy does not replace our plan', x.projects.readProject(id).walls.length === 2 && id in x.readKept());
    c.sync(x); now += 1000; c.sync(x); check('with room again: ours is the newest copy', c.p.get(id).snapshot.walls.length === 2); }
  { const { x, c, id } = await two('drawn'); x.useProStore.setState({ isPro: true });
    const tab = await start('shown', { account: { subject: '1' } }); tab.useProStore.setState({ isPro: true });
    now += 5000; tab.edit(1); now += 100; c.sync(x); const own = x.id();
    await tab.save();
    check('a second tab with a change still to be saved: it is saved to our plan, not over the other drawing', own !== id && x.projects.readProject(own).furniture.length === 1 && walls3(x, id) && x.projects.readProject(id).furniture.length === 0);
    now += 5000; tab.edit(1); await tab.save(); c.sync(tab); now += 1000; c.sync(tab);
    check('and that tab goes on in our plan', tab.id() === own && c.p.get(own).snapshot.furniture.length === 2 && c.p.get(id).snapshot.walls.length === 3 && c.p.size === 2); }

  // 7. Import into our sample.
  await wipe(); m = await start('edits'); m.fresh(); m.load(true); await m.save(); m = await start('edits');
  check('our sample as it came: importing their own plan into it counts', m.load() && !!m.held());
  await wipe(); m = await start('edits'); m.fresh(); m.load(true); m.edit(1); await m.save();
  check('our sample after one change of theirs: it does not', !m.load() && !m.held());
  await wipe(); m = await start('edits'); m.projects.createProject('Courtyard', { sample: true }); m.st().loadSample(); await m.save();
  { const would = m.load(); await m.save();
    check('an untouched template: it counts, and nothing calls it a free project', would && !!m.held() && m.wall() === null);
    const id = m.id(); while (m.st()._past.length && m.st().walls.some((w) => w.id === 'w0' || w.id === 'w400')) m.st().undo();
    now += 5000; m.edit(2);
    check('the import undone and the template furnished instead: an own drawing', m.st().walls.length > 2 && !m.held()); m = await nextVisit('edits');
    check('which opens the next day', m.keep.mayOpenProject(id) && m.wall() === null); }
  await wipe(); m = await start('edits'); m.fresh('Untitled home'); m.edit(3); m.load(true);
  check('our sample imported beside their own furniture: that project stays theirs', !m.load() && !m.held());
  await wipe(); m = await start('edits'); m.projects.createProject('Competition', { sample: true }); localStorage.setItem('homedesigner.competition.project.x', m.id()); m.st().loadSample(); await m.save();
  check('the competition home never counts', !m.load() && !m.held());
  await wipe(); m = await start('edits'); m.projects.createProject('Courtyard', { sample: true }); m.st().loadSample(); await m.save(); m.edit(1); await m.save();
  check('a template they changed: it does not', !m.load() && !m.held());

  // "Start with a room".
  const room = async () => { await wipe(); const x = await start('edits'); x.fresh('Untitled home'); x.st().addStarterRoom(); x.keep.noteStarterRoom(); return x; };
  m = await room(); await m.save(); m = await start('edits');
  check('"Start with a room", untouched: importing into it is a new plan', m.st().walls.length >= 4 && m.keep.wouldHoldImport(m.st()) && m.load() && !!m.held());
  m = await room(); await m.save();
  { const id = m.id(), walls = m.st().walls.length; m.load(); check('(held, and undone back to the room)', !!m.held());
    while (m.st()._past.length && m.st().walls.length !== walls) m.st().undo();
    now += 5000; m.st().addWall({ x: 0, y: 0 }, { x: 300, y: 0 }); m.edit(2);
    check('the import undone and drawn on by hand: an own drawing', !m.held()); m = await nextVisit('edits');
    check('it opens the next day', m.keep.mayOpenProject(id) && m.wall() === null); }
  // A shared plan link waits until we know about Pro.
  await wipe(); m = await start('edits', { account: { subject: '1' } }); m.useAuthStore.setState({ purchasesLinked: false });
  { let known = false; const p = m.keep.proKnown().then(() => { known = true; }); await wait(20); const early = known; m.useAuthStore.setState({ purchasesLinked: true }); await p;
    const off = await start('off'); off.useAuthStore.setState({ ready: false }); await off.keep.proKnown();
    check('proKnown: waits for the account, not at all while off', !early && known); }
  m = await room(); m.edit(1); await m.save();
  check('after one change of theirs: it stays saved as today', !m.load() && !m.held());
  await wipe(); m = await start('off'); m.fresh(); m.st().addStarterRoom(); m.keep.noteStarterRoom();
  check('switch off: no note about the room', localStorage.getItem('homedesigner.keepPlan.samples.v1') === null);

  // Paid without signing in (claude/hd-web-pay-first): Pro without an account.
  await wipe(); m = await start('edits'); m.fresh(); m.load(); await m.save();
  { const id = m.id(); m.useProStore.setState({ isPro: true });
    check('paid without an account: the held plan is kept at once', m.useAuthStore.getState().account === null && !m.readHeld()[id]);
    m.fresh('Second'); check('and the next import is never held', !m.keep.wouldHoldImport(m.st()) && !m.load() && !m.held()); await m.save();
    m = await nextVisit('edits', 60 * DAY);
    check('nor is anything locked later, before Pro is read again', !m.keep.surelyNotPro() && m.keep.mayOpenProject(id) && !m.keep.takeLockedNotice()); }

  // The same, but the payment service is down, or the payment was booked after the page had gone.
  await wipe(); m = await start('edits'); m.fresh(); m.load(); await m.save();
  { const id = m.id(), begin = async () => { const x = await start('edits', { reload: true }); await x.useProStore.getState().refresh(); await x.useAuthStore.getState().restoreSession(); return x; };
    localStorage.setItem('homedesigner.web-purchase.v1', JSON.stringify({ id: `web:${'a'.repeat(32)}`, at: now, openedAt: now }));
    globalThis.__session = false; sessionStorage.clear(); now += DAY;
    paidHere = 'down'; m = await begin();
    check('a checkout was started here and RevenueCat does not answer: counts as Pro, not locked', !m.keep.surelyNotPro() && m.keep.mayOpenProject(id) && !m.keep.takeLockedNotice() && !!m.readHeld()[id]);
    paidHere = false; m = await begin();
    check('it answers that nothing was paid: locked as for anyone', m.keep.surelyNotPro() && !m.keep.mayOpenProject(id) && m.wall() === 'keepPlan:locked'); m.close();
    paidHere = true; m = await begin();
    check('it finds the payment later: Pro, and the locked plan is kept and opens', m.useProStore.getState().isPro && m.useAuthStore.getState().account === null && !m.readHeld()[id] && m.keep.mayOpenProject(id));
    // Paid just now and not booked yet: the page was loaded again, and RevenueCat still says no.
    m.useProStore.setState({ isPro: false }); localStorage.removeItem('homedesigner.proSeen.v1');
    localStorage.setItem(m.HELD_KEY, JSON.stringify({ [id]: { at: now - DAY, edits: 0, asked: true, told: false, last: now - DAY } }));
    for (const k of [...Array(localStorage.length)].map((_, i) => localStorage.key(i))) if (/pro|entitle/i.test(k) && !/project|web-purchase/i.test(k)) localStorage.removeItem(k);
    localStorage.setItem('homedesigner.web-purchase.v1', JSON.stringify({ id: `web:${'b'.repeat(32)}`, at: now, openedAt: now }));
    sessionStorage.clear(); paidHere = false; now += MIN; m = await begin();
    check('paid, not booked yet: we know of no Pro, but the plan opens and nothing says locked', m.keep.surelyNotPro() && m.keep.visitIsOver(id) && !m.keep.isLockedPlan(id) && !m.keep.takeLockedNotice() && !m.keep.isLockedFile(m.readHeld()[id].at) && m.keep.mayOpenProject(id) && m.wall() === null);
    check('a new import is held all the same', m.keep.wouldHoldImport({ walls: [] }));
    now += 5000; m.edit(3); m.load(); await m.save();
    now += 30 * MIN;
    check('no payment after half an hour: locked again, whatever was changed or imported meanwhile', m.keep.isLockedPlan(id) && !m.keep.mayOpenProject(id) && m.wall() === 'keepPlan:locked'); m.close();
    localStorage.setItem('homedesigner.web-purchase.v1', JSON.stringify({ id: `web:${'b'.repeat(32)}`, at: now, openedAt: now }));
    paidHere = true; m = await begin(); check('booked: Pro, and the plan is kept', m.useProStore.getState().isPro && !m.readHeld()[id] && m.keep.mayOpenProject(id));
    paidHere = 'down'; now += 60 * DAY; m = await begin();
    check('and stays open when RevenueCat is down another day', m.keep.mayOpenProject(id) && !m.keep.wouldHoldImport({ walls: [] })); paidHere = false; }

  // The Google session ran out; and a sign-in whose purchases take longer than 20 s to read.
  await wipe(); m = await start('edits'); m.fresh(); m.load(); await m.save();
  { const id = m.id();
    server = false; globalThis.__session = false;
    localStorage.setItem('homedesigner.google-account.v1', JSON.stringify({ subject: '1', email: null, name: null, imageUrl: null }));
    m = await start('edits', { reload: true });
    await m.useProStore.getState().refresh(); await m.useAuthStore.getState().restoreSession(); await wait(50);
    check('session expired, never had Pro: signed out, the plan is held and open', m.useAuthStore.getState().account === null && m.keep.surelyNotPro() && !!m.readHeld()[id] && m.keep.mayOpenProject(id));
    localStorage.setItem('homedesigner.proSeen.v1', '1');
    localStorage.setItem('homedesigner.google-account.v1', JSON.stringify({ subject: '1', email: null, name: null, imageUrl: null }));
    sessionStorage.clear(); now += DAY; m = await start('edits', { reload: true });
    await m.useProStore.getState().refresh(); await m.useAuthStore.getState().restoreSession(); await wait(50);
    check('session expired, Pro was on here: counts as Pro, not locked', m.useAuthStore.getState().account === null && !m.keep.surelyNotPro() && m.keep.mayOpenProject(id));
    localStorage.removeItem('homedesigner.proSeen.v1');
    globalThis.__session = true; localStorage.setItem('homedesigner.google-account.v1', JSON.stringify({ subject: '1', email: null, name: null, imageUrl: null }));
    const real = globalThis.fetch, timer = globalThis.setTimeout;
    let answer; globalThis.fetch = (url, o) => (String(url).endsWith('/v1/entitlement') ? new Promise((r) => { answer = () => r({ ok: true, status: 200, json: async () => ({ isPro: true }) }); }) : real(url, o));
    globalThis.setTimeout = (f, ms, ...a) => timer(f, ms === 20_000 ? 60 : ms, ...a);
    m = await start('edits', { reload: true }); await m.useAuthStore.getState().restoreSession();
    globalThis.setTimeout = timer; globalThis.fetch = real;
    check('purchases not read within 20 s: ready, but counts as Pro, nothing is locked', m.useAuthStore.getState().ready && !m.keep.surelyNotPro() && m.keep.mayOpenProject(id));
    answer?.(); await wait(50);
    check('they arrive late with Pro: the plan is kept', m.useProStore.getState().isPro && !m.readHeld()[id]); }

  // Words.
  { const words = readFileSync('src/lib/keepPlanWords.ts', 'utf8').split('export type KeepPlanTrigger')[1];
    check('no date, "trial", "free for" or 7 days in any text', !/\{date\}|\btrial\b|free for|7 (free )?days/i.test(words));
    const long = readFileSync('src/components/SettingsDialog.tsx', 'utf8').match(/t\('(Delete your account\?[^']*)'\)/)[1];
    const bad = readdirSync('src/locales').filter((f) => /^..\.ts$/.test(f)).filter((f) => { const s = readFileSync(`src/locales/${f}`, 'utf8'); const v = (k) => { const i = s.indexOf(`'${k}': '`); return i < 0 ? null : s.slice(i + k.length + 5).match(/^(?:\\'|[^'])*/)[0]; }; const old = v('Plans saved on this device stay on this device.'); return !old || !v(long)?.includes(old); });
    check('the account question: its old sentence is found in all 12 languages', bad.length === 0, bad.join()); }

  // One place switches it on: .env.production, with `shown`.
  check('switched on in .env.production, after a few changes of their own (the Boss, 30 Dec 2026)', readFileSync('.env.production', 'utf8').includes('VITE_KEEP_PLAN=edits'));
  const files = ['.env', 'package.json', 'vite.config.ts', ...readdirSync('.github/workflows').map((f) => `.github/workflows/${f}`)];
  check('nothing else in this repo sets VITE_KEEP_PLAN', files.every((f) => { try { return !readFileSync(f, 'utf8').includes('VITE_KEEP_PLAN'); } catch { return true; } }));
  { const texts = ['src/components/ErrorBoundary.tsx', 'src/store/authStore.ts'].map((f) => readFileSync(f, 'utf8')).join();
    check('the crash, signed-out and account-deleted texts ask keepPlanOn (website only), not the build setting', !texts.includes('KEEP_PLAN_MODE') && texts.split('keepPlanOn() ?').length === 4);
    m = await start('edits', { native: true }); check('which is off in an app built with the switch on', !m.keep.keepPlanOn()); }
  const app = readFileSync('src/App.tsx', 'utf8');
  check('every way into the editor is checked, again once Pro is known', app.includes("if (screen === 'editor' && id && !mayOpenProject(id)) setScreen('projects');\n  }, [screen, notPro]);".replaceAll('\n', app.includes('\r\n') ? '\r\n' : '\n')) && readFileSync('src/components/ProjectsScreen.tsx', 'utf8').includes('if (!mayOpenProject(id)) return;'));
  check('every import tells it', readFileSync('src/components/ImportDialog.tsx', 'utf8').split('noteImportToHold(keepNeedsPro, isSample.current);').length === 4);
} catch (e) { failures++; console.log('FATAL', e); } finally {
  rmSync(dir, { recursive: true, force: true });
}
if (failures) { console.log(`\nKEEP PLAN: ${failures} failing`); process.exit(1); }
console.log('\nKEEP PLAN: all green');
process.exit(0);
