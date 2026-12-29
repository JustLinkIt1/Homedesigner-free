// Part 57: plan-import width in feet for imperial users, and new US installs
// starting in imperial on their FIRST RUN only (saved settings untouched).
//
// Bundles the real designStore (as tests/settings-persist.mjs does), fakes
// localStorage, navigator and the time zone, and "reloads" the app by
// importing a fresh copy of the bundle.
//
//   node tests/units-region.mjs
import { build } from 'esbuild';
import { removeAtExit } from './temp-dir.mjs';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

let failures = 0;
let passes = 0;
const check = (name, ok, detail = '') => {
  if (ok) passes++;
  else { failures++; console.log(`FAIL  ${name}${detail ? ` -- ${detail}` : ''}`); }
};

const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
  clear: () => mem.clear(),
  key: (i) => [...mem.keys()][i] ?? null,
  get length() { return mem.size; },
};
const setDevice = (languages, timeZone) => {
  Object.defineProperty(globalThis, 'navigator', {
    value: { language: languages[0], languages }, configurable: true, writable: true,
  });
  const Real = Intl.DateTimeFormat;
  Intl.DateTimeFormat = function (...args) {
    const f = new Real(...args);
    return { ...f, format: f.format.bind(f), resolvedOptions: () => ({ ...f.resolvedOptions(), timeZone }) };
  };
  Intl.DateTimeFormat.supportedLocalesOf = Real.supportedLocalesOf;
  return () => { Intl.DateTimeFormat = Real; };
};

const SETTINGS = 'homedesigner.settings.v1';
const dir = mkdtempSync(join(tmpdir(), 'hdunits-'));
removeAtExit(dir);
try {
  const unitsOut = join(dir, 'units.mjs');
  const storeOut = join(dir, 'designStore.mjs');
  await build({ entryPoints: ['src/lib/units.ts'], bundle: true, format: 'esm', platform: 'node', outfile: unitsOut, logLevel: 'silent' });
  await build({ entryPoints: ['src/store/designStore.ts'], bundle: true, format: 'esm', platform: 'node', outfile: storeOut, logLevel: 'silent', define: { 'import.meta.env': '{}' } });
  const u = await import(pathToFileURL(unitsOut).href);
  let n = 0;
  const load = async () => (await import(`${pathToFileURL(storeOut).href}?r=${n++}`)).useDesign.getState();

  // --- what counts as US ----------------------------------------------------
  const us = [
    [['en-US'], 'America/Chicago', true],
    [['es-US', 'en'], 'America/Los_Angeles', true],
    [['en-US'], 'America/Indiana/Indianapolis', true],
    [['en-US'], 'Pacific/Honolulu', true],
    [['en-US'], 'America/Anchorage', true],
    [['en-US'], undefined, true], // no zone known: the locale decides
    [['en-US'], 'Europe/London', false], // en-US browser outside the US
    [['en-US'], 'Asia/Kolkata', false],
    [['en-US'], 'America/Toronto', false],
    [['en-US'], 'America/Puerto_Rico', false],
    [['en-GB'], 'America/New_York', false],
    [['en'], 'America/New_York', false], // no region
    [['de-DE', 'en-US'], 'America/New_York', false], // only the primary locale counts
    [['en-CA'], 'America/Detroit', false],
    [[], 'America/Chicago', false],
  ];
  for (const [langs, tz, want] of us) {
    check(`isUsDevice(${JSON.stringify(langs)}, ${tz}) = ${want}`, u.isUsDevice(langs, tz) === want);
  }
  check('regionOf zh-Hans-US', u.regionOf('zh-Hans-US') === 'US');
  check('regionOf en_US (Android-style underscore)', u.regionOf('en_US') === 'US');
  check('regionOf es-419', u.regionOf('es-419') === '419');
  check('regionOf fr', u.regionOf('fr') === null);

  // --- import width in feet ---------------------------------------------------
  check('imperial import width starts at 40 ft', Math.abs(u.initialImportWidthM('imperial') - 12.192) < 1e-9);
  check('metric import width still starts at 12 m', u.initialImportWidthM('metric') === 12);
  check('feet range 10-130 ≈ metric 3-40 m',
    Math.abs(u.metresFromFeet(u.IMPORT_WIDTH_FT.min) - 3.048) < 1e-9 && Math.abs(u.metresFromFeet(u.IMPORT_WIDTH_FT.max) - 39.624) < 1e-9);
  for (let ft = u.IMPORT_WIDTH_FT.min; ft <= u.IMPORT_WIDTH_FT.max; ft++) {
    if (u.feetFromMetres(u.metresFromFeet(ft)) !== ft) check(`feet round trip ${ft}`, false);
  }
  check('slider position after a metric value is the nearest foot', u.feetFromMetres(12) === 39);
  const dialog = readFileSync('src/components/ImportDialog.tsx', 'utf8');
  check('ImportDialog shows ft and converts to metres', dialog.includes('`${feetFromMetres(realWidthM)} ft`') && dialog.includes('setRealWidthM(imperial ? metresFromFeet(v) : v)'));
  check('ImportDialog uses the feet range when imperial', dialog.includes('const widthRange = imperial ? IMPORT_WIDTH_FT : IMPORT_WIDTH_M;'));
  check('scale is still computed from metres', dialog.includes('scale: (realWidthM * 100) / r.width'));

  // --- first run only ---------------------------------------------------------
  let restore = setDevice(['en-US'], 'America/Chicago');
  mem.clear();
  let s = await load();
  check('fresh US install starts imperial', s.units === 'imperial');
  check('the choice is saved at once', JSON.parse(mem.get(SETTINGS) ?? '{}').units === 'imperial');
  restore();
  restore = setDevice(['en-GB'], 'Europe/London');
  s = await load();
  check('second run keeps the saved choice even if the device changes', s.units === 'imperial');
  s.setUnits('metric');
  s = await load();
  check('switching to metric sticks', s.units === 'metric');
  restore();

  restore = setDevice(['en-US'], 'America/New_York');
  s = await load();
  check('saved metric is not flipped by a US device', s.units === 'metric');
  restore();

  restore = setDevice(['en-GB'], 'Europe/London');
  mem.clear();
  s = await load();
  check('fresh non-US install starts metric', s.units === 'metric');
  restore();

  restore = setDevice(['en-US'], 'Europe/Berlin');
  mem.clear();
  s = await load();
  check('fresh en-US browser in Berlin starts metric', s.units === 'metric');
  restore();

  // Old installs: no settings key (never touched a setting) but data present.
  for (const key of ['homedesigner.projects.index.v1', 'homedesigner.project.v1', 'homedesigner.project.abc123', 'homedesigner.lang.v1', 'hd-intro-first-played']) {
    restore = setDevice(['en-US'], 'America/Chicago');
    mem.clear();
    mem.set(key, key === 'hd-intro-first-played' ? '1' : '[]');
    s = await load();
    check(`old install with ${key} stays metric`, s.units === 'metric');
    check(`old install with ${key}: nothing written`, !mem.has(SETTINGS));
    restore();
  }

  // Grid/lock defaults on a fresh install are unchanged by the new write.
  restore = setDevice(['en-US'], 'America/Chicago');
  mem.clear();
  s = await load();
  check('fresh install: other defaults unchanged', s.showGrid === true && s.moveLock === false && s.sunTime === 15 && s.wallAngleLock === '45');
  restore();
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(failures ? `\nUNITS/REGION: ${failures} FAILED (${passes} passed)` : `\nUNITS/REGION: all ${passes} green`);
process.exit(failures ? 1 : 0);
