// "Pro was on in this browser" (src/lib/proSeen.ts): website only, never sent.
//
//   node tests/pro-seen.mjs
import { build } from 'esbuild';
import { removeAtExit } from './temp-dir.mjs';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd().replaceAll('\\', '/');
const mem = new Map();
let blocked = false;
globalThis.localStorage = { getItem: (k) => { if (blocked) throw new Error('blocked'); return mem.has(k) ? mem.get(k) : null; }, setItem: (k, v) => { if (blocked) throw new Error('blocked'); mem.set(k, String(v)); }, removeItem: (k) => mem.delete(k), key: (i) => [...mem.keys()][i] ?? null, get length() { return mem.size; } };
globalThis.sessionStorage = globalThis.localStorage;
globalThis.window = { dispatchEvent() {}, addEventListener() {}, removeEventListener() {}, setTimeout, clearTimeout, location: { search: '' } };
globalThis.document = { addEventListener() {}, visibilityState: 'visible', documentElement: { lang: 'en', dataset: {} } };
globalThis.location = { search: '', pathname: '/app/', hostname: 'homedesignerapp.com', href: 'https://homedesignerapp.com/app/' };
globalThis.CustomEvent = class { constructor(t) { this.type = t; } };
const requests = [];
globalThis.fetch = async (u) => { requests.push(String(u)); return { ok: true, status: 200, json: async () => ({}), text: async () => '' }; };

const dir = mkdtempSync(join(tmpdir(), 'hdproseen-'));
removeAtExit(dir);
const core = join(dir, 'core.ts');
writeFileSync(core, `
import { Capacitor as real } from '${root}/node_modules/@capacitor/core/dist/index.js';
export * from '${root}/node_modules/@capacitor/core/dist/index.js';
export const Capacitor = new Proxy(real, { get: (t, k) => (k === 'isNativePlatform' ? () => (globalThis as any).__native === true : Reflect.get(t, k)) });
`);
const entry = join(dir, 'entry.ts');
writeFileSync(entry, `export { useProStore } from '${root}/src/store/proStore.ts';
export { useAuthStore } from '${root}/src/store/authStore.ts';
export * from '${root}/src/lib/proSeen.ts';`);
let n = 0;
const start = async (native = false) => {
  globalThis.__native = native;
  const outfile = join(dir, `${n++}.mjs`);
  await build({
    entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'error', external: ['@revenuecat/*'],
    define: { 'import.meta.env': '{"BASE_URL":"/","DEV":false,"PROD":true,"VITE_REVENUECAT_WEB_KEY":"rcb_test"}', __APP_VERSION__: '"0.0.0"' },
    plugins: [{ name: 'web', setup(b) { b.onResolve({ filter: /^@capacitor\/core$/ }, (a) => (a.importer === core ? undefined : { path: core })); } }],
  });
  const m = await import(pathToFileURL(outfile));
  m.initProSeen();
  return { ...m, pro: (isPro) => m.useProStore.setState({ isPro }), auth: (s) => m.useAuthStore.setState(s) };
};
let failures = 0;
const check = (name, ok) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); if (!ok) failures++; };
const account = { subject: '1', email: null, name: null, imageUrl: null };

try {
  let m = await start();
  m.auth({ account: null, ready: true });
  check('a visitor without Pro: nothing is stored', !mem.has(m.PRO_SEEN_KEY));
  m.auth({ account, ready: true, purchasesLinked: true });
  check('signed in without Pro: nothing is stored', !mem.has(m.PRO_SEEN_KEY));
  m.pro(true);
  check('Pro arrives: noted, as a bare 1', mem.get(m.PRO_SEEN_KEY) === '1' && m.proSeen());
  m.auth({ account: null }); m.pro(false);
  check('the session ends or they sign out: still noted', m.proSeen());
  m = await start();
  m.auth({ account: null, ready: true });
  check('and on the next visit', m.proSeen());
  m.auth({ account, ready: false, purchasesLinked: false }); m.auth({ ready: true });
  check('signed in, purchases not read yet: still noted', m.proSeen());
  m.auth({ busy: true, purchasesLinked: true }); check('while signing in: still noted', m.proSeen());
  m.auth({ busy: false });
  check('purchases read and Pro has ended: the note goes', !mem.has(m.PRO_SEEN_KEY));
  blocked = true; m.pro(true); m.pro(false);
  check('storage blocked: nothing breaks', !m.proSeen()); blocked = false;
  m = await start(true); m.pro(true);
  check('the Android and iPhone apps store nothing', !mem.has(m.PRO_SEEN_KEY));
  check('nothing was sent anywhere', requests.length === 0);
  const src = readFileSync('src/lib/proSeen.ts', 'utf8');
  check('no request or event in the file', !/fetch|trackEvent|events'/.test(src));
  check('main.tsx starts it', /^initProSeen\(\);/m.test(readFileSync('src/main.tsx', 'utf8')));
  check('the privacy page names it', readFileSync('public/privacy.html', 'utf8').replace(/\s+/g, ' ').includes('the browser also remembers that Pro was active in it'));
} finally {
  rmSync(dir, { recursive: true, force: true });
}
if (failures) { console.log(`\nPRO SEEN: ${failures} failing`); process.exit(1); }
console.log('\nPRO SEEN: all green');
process.exit(0);
