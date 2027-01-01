// 1.23.18 (EXEC, 26 Dec 2026): the Android app says how far an import got, and an
// import goes on when Android had closed the app behind the file window.
//
//   node tests/import-steps.mjs
import { build } from 'esbuild';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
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
globalThis.location = { search: '', pathname: '/', hostname: 'localhost', href: 'https://localhost/' };
globalThis.CustomEvent = class { constructor(t) { this.type = t; } };
const sent = [];
let content = null; // what the app's own file address answers
globalThis.fetch = async (url, init) => {
  if (String(url).includes('/v1/events')) { sent.push(...JSON.parse(init.body).events); return { ok: true, status: 202, json: async () => ({}) }; }
  if (String(url).startsWith('https://localhost/_capacitor_file_/')) return content instanceof Blob ? { ok: true, status: 200, blob: async () => content } : { ok: false, status: 404 };
  return { ok: true, status: 200, json: async () => ({}), text: async () => '' };
};

const dir = mkdtempSync(join(tmpdir(), 'hdimportsteps-'));
const core = join(dir, 'core.ts');
writeFileSync(core, `
const g = globalThis as any;
export const Capacitor = { getPlatform: () => g.__platform, isNativePlatform: () => g.__platform !== 'web', isPluginAvailable: () => false,
  convertFileSrc: (u: string) => u.replace('file://', 'https://localhost/_capacitor_file_') };
export const registerPlugin = (name: string) => new Proxy({}, { get: (_t, m: string) => (o: unknown) => (g.__plugin?.[name]?.[m] ? g.__plugin[name][m](o) : Promise.reject(new Error('missing'))) });
export const CapacitorHttp = {}; export class WebPlugin {}
`);
const entry = join(dir, 'entry.ts');
writeFileSync(entry, `export * from '${root}/src/lib/importSteps.ts';
export * from '${root}/src/lib/importReturn.ts';
export { projectForReturnedImport } from '${root}/src/lib/returnedProject.ts';
export * as projects from '${root}/src/lib/projects.ts';
export { useDesign } from '${root}/src/store/designStore.ts';
export { backgroundCorners } from '${root}/src/lib/backgroundCorners.ts';
export { flush, trackEvent, IMPORT_STEP_DETAILS } from '${root}/src/lib/events.ts';
export { HD_EVENT_NAMES, HD_EVENT_DETAILS } from '${root}/workers/design-sync/src/hd-events.ts';`);
let n = 0;
/** A fresh start of the app. */
const load = async (platform, plugin) => {
  globalThis.__platform = platform; globalThis.__plugin = plugin ? { ReturnedFile: plugin } : {};
  const outfile = join(dir, `${n++}.mjs`);
  await build({
    entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'error',
    define: { 'import.meta.env': '{"BASE_URL":"/","DEV":false,"PROD":true,"VITE_CLOUD_SYNC_URL":"https://sync.example.test"}', __APP_VERSION__: '"0.0.0"' },
    plugins: [{ name: 'stubs', setup(b) {
      b.onResolve({ filter: /^@capacitor\/core$/ }, () => ({ path: core }));
      b.onResolve({ filter: /^pdfjs-dist/ }, () => ({ path: 'pdfjs', namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export default ""; export const GlobalWorkerOptions = {}; export const getDocument = () => {};' }));
    } }],
  });
  return import(pathToFileURL(outfile));
};

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : ` -- ${detail}`}`);
  if (!ok) failures++;
};
const quiet = console.error; console.error = () => {};

try {
  let m = await load('android');
  const got = async () => { for (let i = 0; i < 5; i++) await m.flush(); return sent.splice(0).filter((e) => e.event === 'import_step').map((e) => e.detail).join(); };
  const file = (name, type = '', size = 9) => ({ name, type, size });
  const err = (name) => Object.assign(new Error('raw library text'), { name });

  m.importStep('open'); m.importStep('file_window'); m.importStep('file_window'); m.importStep('plan.pdf');
  check('the Android app sends each fixed step once per session, and nothing else', (await got()) === 'open,file_window');
  check('client and server have the same details', m.HD_EVENT_NAMES.has('import_step') && [...m.HD_EVENT_DETAILS.import_step].sort().join() === [...m.IMPORT_STEP_DETAILS].sort().join() && new Set(m.IMPORT_STEP_DETAILS).size === 40);

  const kinds = [['a.PDF', '', 'pdf'], ['document', 'application/pdf', 'pdf'], ['a.dxf', 'image/vnd.dxf', 'dxf'], ['a.dwg', '', 'dwg'], ['a.heic', 'image/heic', 'heic'], ['a.jpg', '', 'image'], ['1000012', 'image/jpeg', 'image'], ['a.docx', 'application/msword', 'other']];
  check('each kind of file has its word', kinds.every(([f, t, k]) => m.importFileKind(file(f, t)) === k));
  const fails = [
    [file('a.pdf'), err('PasswordException'), 'password'], [file('a.pdf'), err('InvalidPDFException'), 'pdf'], [file('a.pdf'), err('NotReadableError'), 'no_access'],
    [file('a.jpg', '', 0), {}, 'empty_file'], [file('a.dwg'), err(m.DWG_CONVERT_ERROR), 'dwg_convert'], [file('a.dwg'), err('TypeError'), 'dwg'], [file('a.dxf'), err('Error'), 'dxf'],
    [file('a.heic'), new Event('error'), 'heic'], [file('a.png'), new Event('error'), 'image'], [file('a.txt'), new Event('error'), 'other'], [file('a.txt'), undefined, 'other'],
  ];
  check('each failure has its fixed reason', fails.every(([f, e, r]) => m.importFailure(f, e) === `fail:${r}`));
  check('and the server takes every one', [...fails.map((f) => `fail:${f[2]}`), ...kinds.map((k) => `file:${k[2]}`)].every((d) => m.HD_EVENT_DETAILS.import_step.has(d)));

  for (const platform of ['web', 'ios']) {
    let asked = 0;
    m = await load(platform, { take: async () => { asked++; return { returned: true, project: 'x' }; }, expect: async () => { asked++; } });
    m.importStep('open'); m.expectImportFile('x');
    // The website logs its steps since 28 Dec 2026, the iPhone app does not.
    check(`${platform} sends ${platform === 'web' ? 'its' : 'no'} steps and asks for no returned file`, (await got()) === (platform === 'web' ? 'open' : '') && (await m.takeReturnedImport()) === null && asked === 0);
  }

  m = await load('android');
  check('no plugin: an ordinary start', (await m.takeReturnedImport()) === null);
  m = await load('android', { take: async () => ({ returned: false }) });
  check('nothing kept: an ordinary start', (await m.takeReturnedImport()) === null);
  m = await load('android', { take: async () => ({ returned: true, project: 'p1', file: false }) });
  { const r = await m.takeReturnedImport(); check('came back without a file', r.project === 'p1' && !r.read); }
  content = new Blob(['%PDF-1.4']);
  let calls = 0, reads = 0;
  const kept = { take: async () => (++calls < 3 ? { returned: false, pending: true } : { returned: true, project: 'p1', file: true }), read: async () => { reads++; return { path: 'file:///cache/returned-import', name: 'plan.pdf', type: 'application/pdf' }; } };
  m = await load('android', kept);
  { const r = await m.takeReturnedImport(); await m.takeReturnedImport();
    check('waits while the file window is still in front; then answers before the file is read', calls === 3 && reads === 0 && r.project === 'p1');
    const f = await r.read();
    check('the file: its bytes, name and type', f.name === 'plan.pdf' && f.type === 'application/pdf' && (await f.text()) === '%PDF-1.4'); }
  for (const [what, read] of [['the phone gives no path', async () => ({})], ['the copy is gone', async () => ({ path: 'file:///cache/x' })], ['the plugin throws', async () => { throw new Error('x'); }]]) {
    content = null;
    m = await load('android', { take: async () => ({ returned: true, project: 'p1', file: true }), read });
    check(`a file that cannot be read any more (${what}) gives null`, (await (await m.takeReturnedImport()).read()) === null);
  }

  // The right project, and never another one.
  const wall = { id: 'w', start: { x: 0, y: 0 }, end: { x: 300, y: 0 }, thickness: 10, height: 270, color: '#fff' };
  const save = (id, walls) => localStorage.setItem(`homedesigner.project.${id}`, JSON.stringify({ walls, rooms: [], furniture: [], openings: [], background: null, projectName: id }));
  localStorage.clear(); m = await load('android');
  const a = m.projects.createProject('A'); save(a, [wall]);
  const b = m.projects.createProject('B'); save(b, []);
  check('the project of the import is opened, whichever was open', m.projectForReturnedImport(a) && m.projects.getActiveId() === a && m.useDesign.getState().walls.length === 1);
  check('a project that is gone: nothing is opened for someone who would need Pro', !m.projectForReturnedImport('gone') && m.projects.getActiveId() === a && m.projects.listProjects().length === 2);
  { localStorage.setItem('homedesigner.projects.index.v1', JSON.stringify([{ id: 'e', name: 'Imported plan', updatedAt: 1 }, ...m.projects.listProjects()]));
    check('a listed project that was never written opens empty under its own name', m.projectForReturnedImport('e') && m.useDesign.getState().walls.length === 0 && m.useDesign.getState().projectName === 'Imported plan'); }
  localStorage.clear(); m = await load('android');
  check('the new project was not written yet: it is made again', m.projectForReturnedImport('gone') && m.projects.listProjects().map((p) => p.name).join() === 'Imported plan' && m.useDesign.getState().walls.length === 0);

  const dialog = readFileSync('src/components/ImportDialog.tsx', 'utf8');
  check('every import that worked ends its steps', dialog.split("trackEvent('import_result', 'ok')").length === 4 && dialog.split("importStep('result'); finished.current = true;").length === 4);
  check('the new words hang on the installed app, not on the browser', dialog.includes('const phone = isAndroidApp();') && dialog.includes('{phone ? (') && !/userAgent[^\n]*phone/.test(dialog));
  // The second choice of the walls step (28 Dec 2026): on Android a link that cannot be read as tracing.
  {
    const start = dialog.indexOf("className={phoneWalls ? 'import-draw-self' : 'btn'}");
    const choice = dialog.slice(start, dialog.indexOf('</button>', start));
    check('phones: "Draw the walls myself" as a link; desktop and iPhone app: "Use as tracing background" as a button (who counts as a phone: tests/import-walls-step.mjs)',
      start > 0 && choice.includes("{phoneWalls ? t('Draw the walls myself') : t('Use as tracing background')}")
      && dialog.split("t('Draw the walls myself')").length === 2 && dialog.split("t('Use as tracing background')").length === 2);
    check("that choice still sends 'background' and does what it did",
      choice.includes("onClick={() => { finished.current = true; importStep('background'); noteDrawMyself(true); recalibrate(); offerScaleCheck(); if (phoneWalls && isBare(useDesign.getState())) s.requestFit(); onClose(); }}"));
    const { backgroundCorners } = m;
    const c = (rotation) => backgroundCorners({ x: 10, y: 20, imgWidth: 200, imgHeight: 100, scale: 2, rotation }).map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).join(' ');
    check('the picture alone is framed: its four corners, also turned', c(0) === '10,20 410,20 410,220 10,220' && c(90) === '10,20 10,420 -190,420 -190,20', `${c(0)} | ${c(90)}`);
    const canvas = readFileSync('src/components/Editor2D/Canvas2D.tsx', 'utf8');
    check('only on phones, and only when nothing is drawn yet', /if \(pts\.length === 0 && background && isPhoneWallsStep\(\)\) \{\s*pts\.push\(\.\.\.backgroundCorners\(background\)\);\s*lastFit\.current\.picture = true;/.test(canvas));
    check('the keyboard over a length field does not move the view once a wall is drawn or being drawn', canvas.includes('if (f.picture && (draft.length > 0 || walls.length + rooms.length + furniture.length > 0)) return;'));
    check('the link has no button look and is 44 px high', /\.import-draw-self \{[^}]*height: 44px;[^}]*background: none;/.test(readFileSync('src/index.css', 'utf8')));
    const langs = ['de', 'es', 'fr', 'it', 'ja', 'ko', 'nl', 'pl', 'pt', 'ru', 'tr', 'zh'];
    const words = langs.map((l) => readFileSync(`src/locales/${l}.ts`, 'utf8').match(/'Draw the walls myself': '([^']+)'/)?.[1]);
    check('the link has its own words in all 13 languages', readdirSync('src/locales').length === langs.length + 1
      && words.every(Boolean) && new Set([...words, 'Draw the walls myself']).size === 13, words.join(' | '));
  }
  check('the same file can be chosen twice', dialog.includes("e.target.value = '';"));
  const main = readFileSync('android/app/src/main/java/com/homedesigner/app/MainActivity.java', 'utf8');
  check('the Android side is registered', main.includes('registerPlugin(ReturnedFilePlugin.class);') && main.indexOf('registerPlugin(ReturnedFilePlugin.class)') < main.indexOf('super.onCreate('));
} finally {
  console.error = quiet;
  rmSync(dir, { recursive: true, force: true });
}
if (failures) { console.log(`\nIMPORT STEPS: ${failures} failing`); process.exit(1); }
console.log('\nIMPORT STEPS: all green');
process.exit(0);
