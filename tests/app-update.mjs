// The "Version x is available" banner: what its button asks the phone to do.
// iPhone and iPad: our App Store page. Android: Google Play's own update.
//   node tests/app-update.mjs
import { build } from 'esbuild';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { removeAtExit } from './temp-dir.mjs';

const dir = mkdtempSync(join(tmpdir(), 'hd-update-')); removeAtExit(dir);
let failures = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` -- ${extra}`}`); if (!ok) failures += 1; };
const stubs = {
  '@capacitor/core': 'export const Capacitor = { getPlatform: () => globalThis.platform, isNativePlatform: () => globalThis.platform !== "web" }; export const registerPlugin = () => ({});',
  '@capawesome/capacitor-app-update': `
    const call = (name) => async (o) => { globalThis.calls.push([name, o ?? null]); return name === 'getAppUpdateInfo' ? globalThis.info : { code: 0 }; };
    export const AppUpdate = Object.fromEntries(['getAppUpdateInfo', 'openAppStore', 'startFlexibleUpdate', 'completeFlexibleUpdate'].map((n) => [n, call(n)]));
    export const AppUpdateAvailability = { UPDATE_AVAILABLE: 2 }; export const FlexibleUpdateInstallStatus = {};`,
};
const { outputFiles } = await build({
  entryPoints: ['src/lib/appUpdate.ts'], bundle: true, format: 'esm', platform: 'node', write: false,
  define: { 'import.meta.env': '{}', __APP_VERSION__: '"1.23.31"' },
  plugins: [{ name: 'stubs', setup(b) {
    b.onResolve({ filter: /^@cap(acitor|awesome)\// }, (a) => ({ path: a.path, namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, (a) => ({ contents: stubs[a.path] ?? 'export default {};', loader: 'js' }));
  } }],
});
globalThis.localStorage = { getItem: () => null, setItem: () => {} };
const load = async (platform) => {
  globalThis.platform = platform; globalThis.calls = [];
  const f = join(dir, `${platform}.mjs`); writeFileSync(f, outputFiles[0].text);
  return import(pathToFileURL(f).href);
};

let m = await load('ios');
globalThis.info = { updateAvailability: 1, availableVersionName: '1.23.25' };
await m.checkForUpdate();
check('iPhone: no banner when the store has nothing newer', m.useAppUpdate.getState().available === false);
globalThis.info = { updateAvailability: 2, availableVersionName: '1.23.27' };
await m.checkForUpdate();
check('iPhone: a banner for a newer version', m.useAppUpdate.getState().available && m.useAppUpdate.getState().version === '1.23.27');
globalThis.calls = [];
await m.applyUpdate();
check('iPhone: the button opens our App Store page, by its number', JSON.stringify(globalThis.calls) === '[["openAppStore",{"appId":"6845379900"}]]', JSON.stringify(globalThis.calls));

m = await load('android');
await m.applyUpdate();
check("Android: the button still starts Google Play's update", globalThis.calls.map((c) => c[0]).join() === 'startFlexibleUpdate,completeFlexibleUpdate', JSON.stringify(globalThis.calls));
globalThis.calls = [];
await m.openStoreListing();
check('Android: the store page is asked for as before, with nothing extra', JSON.stringify(globalThis.calls) === '[["openAppStore",null]]', JSON.stringify(globalThis.calls));
process.exit(failures ? 1 : 0);
