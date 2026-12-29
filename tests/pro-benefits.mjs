// Pro sheet "Everything in Pro" order (EXEC decision, HD 12314; replaces the
// export-first order of EXEC cycle 646/650 and the cycle 651 AI plan exception):
// "Unlimited floors & projects" first on every wall, then the bullet that
// matches the wall, then the rest in list order. The Android app (classic, HD
// 12320) keeps the 1.23.13 order: export first, and the AI plan exception.
//
//   node tests/pro-benefits.mjs
import assert from 'node:assert/strict';
import { removeAtExit } from './temp-dir.mjs';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'hdbenefits-'));
removeAtExit(dir);
const out = join(dir, 'b.mjs');
await build({ entryPoints: [join(root, 'src/lib/proBenefits.ts')], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error' });
const { orderBenefits } = await import(pathToFileURL(out).href);

let n = 0;
const check = (ok, name) => { assert.ok(ok, name); n++; };

// The list as ProUpsellModal builds it: CORE_BENEFITS, then the 1.22.86 AI plans
// line (only when the server names the bundle), then voice tours (when offered).
const src = readFileSync(join(root, 'src/components/ProUpsellModal.tsx'), 'utf8');
const core = [...src.slice(src.indexOf('const CORE_BENEFITS'), src.indexOf('];', src.indexOf('const CORE_BENEFITS')))
  .matchAll(/label: '([^']+)'(?:, legacy: '[^']+')?(?:, feature: '([^']+)')?/g)].map((m) => ({ label: m[1], feature: m[2] }));
check(core.length === 5 && core[4].feature === 'pdfExport', 'CORE_BENEFITS read from the component (5, export last)');
const AI = { label: '{plans} AI plans included', feature: 'aiPlans' };
const VOICE = { label: 'AI voice tours of your home' };
const full = [...core, AI, VOICE];
const order = (feature, list = full) => orderBenefits(list, feature).map((b) => b.feature ?? b.label);

const FIRST = 'projects'; // "Unlimited floors & projects" (today "Unlimited projects and floors")
const EXPORT = 'pdfExport';
const PHOTOS = 'Sharper, higher-resolution photos';
// "Unlimited floors & projects" first on every wall, export no longer forced first.
for (const f of [null, 'projects', 'multiFloor', 'catalog', 'cleanExport', 'pdfExport', 'aiRender', 'voiceTour', 'aiPlans']) {
  check(order(f)[0] === FIRST, `unlimited floors & projects first on the ${f ?? 'no-feature'} wall`);
  check(order(f).length === full.length && new Set(order(f)).size === full.length, `${f ?? 'no-feature'}: nothing dropped or repeated`);
}
check(core[0].label === 'Unlimited projects and floors' && core[0].feature === FIRST && /legacy: 'Unlimited floors & projects', feature: 'projects'/.test(src),
  'the first bullet is the projects line, "Unlimited floors & projects" in its legacy wording');
// List order (no matched bullet): projects, catalog, clean export, photos, export, AI plans, voice tours.
const LIST = [FIRST, 'catalog', 'cleanExport', PHOTOS, EXPORT, 'aiPlans', VOICE.label];
check(order(null).join() === LIST.join(), 'no-feature wall (3D exit, direct): list order, projects first, export 5th');
check(order('projects').join() === LIST.join(), 'new project wall: projects once, then list order');
check(order('multiFloor').join() === LIST.join(), 'multi-floor wall: its bullet is projects, already first');
check(order('aiRender').join() === LIST.join(), 'AI render wall has no bullet of its own: list order');
// The matched bullet second, the rest in list order.
check(order('pdfExport').join() === [FIRST, EXPORT, 'catalog', 'cleanExport', PHOTOS, 'aiPlans', VOICE.label].join(), 'export wall: projects, export, then the rest');
check(order('catalog').join() === [FIRST, 'catalog', 'cleanExport', PHOTOS, EXPORT, 'aiPlans', VOICE.label].join(), 'catalog wall: projects, catalog, then the rest');
check(order('cleanExport')[1] === 'cleanExport', 'clean export wall: watermark-free second');
check(order('voiceTour')[1] === VOICE.label, 'voice tour wall: voice tours second');
// The cycle 651 AI plan exception is gone with export-first: the AI plans line is 2nd, as the matched bullet.
check(order('aiPlans').join() === [FIRST, 'aiPlans', 'catalog', 'cleanExport', PHOTOS, EXPORT, VOICE.label].join(),
  'AI plan wall: projects 1st, "N AI plans included" 2nd, then list order');
// Without the server's bundle the AI plans line is simply absent.
check(!order('aiPlans', [...core, VOICE]).includes('aiPlans') && order('aiPlans', [...core, VOICE])[0] === FIRST, 'no bundle: no AI plans line, projects still first');
// Export is no longer pinned first anywhere except where it is the matched bullet (2nd).
check([null, 'projects', 'catalog', 'aiPlans', 'voiceTour'].every((f) => order(f)[0] !== EXPORT && order(f)[1] !== EXPORT), 'export is not pinned to the top any more');
// Android (classic): the 1.23.13 order, export first on every wall but the AI plan one.
const android = (feature, list = full) => orderBenefits(list, feature, true).map((b) => b.feature ?? b.label);
for (const f of [null, 'projects', 'multiFloor', 'catalog', 'cleanExport', 'pdfExport', 'aiRender', 'voiceTour']) {
  check(android(f)[0] === EXPORT, `Android: export first on the ${f ?? 'no-feature'} wall`);
  check(android(f).length === full.length && new Set(android(f)).size === full.length, `Android, ${f ?? 'no-feature'}: nothing dropped or repeated`);
}
const REST = [EXPORT, FIRST, 'catalog', 'cleanExport', PHOTOS, 'aiPlans', VOICE.label];
for (const f of [null, 'projects', 'multiFloor', 'pdfExport', 'aiRender']) check(android(f).join() === REST.join(), `Android, ${f ?? 'no-feature'} wall: export, projects, then list order`);
check(android('catalog')[1] === 'catalog', 'Android, catalog wall: catalog second');
check(android('cleanExport')[1] === 'cleanExport', 'Android, clean export wall: watermark-free second');
check(android('voiceTour')[1] === VOICE.label, 'Android, voice tour wall: voice tours second');
check(android('aiPlans').join() === ['aiPlans', EXPORT, FIRST, 'catalog', 'cleanExport', PHOTOS, VOICE.label].join(),
  'Android, AI plan wall: "N AI plans included" 1st, export 2nd, then list order');
check(android('aiPlans', [...core, VOICE])[0] === EXPORT, 'Android, no bundle: export first on the AI plan wall');
// The component uses the helper, and no new string is added.
check(/orderBenefits\(benefitList, feature, classic\)/.test(src), 'ProUpsellModal orders the list with orderBenefits');
console.log(`PRO BENEFITS: all green (${n} checks)`);
