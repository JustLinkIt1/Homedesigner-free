// Pro sheet "Everything in Pro" order (EXEC cycle 646/650, option B of
// drafts/hd-pro-bullets-export-first-2026-12-08.md): plan export first, then
// the bullet that matches the wall, then the rest in list order.
//
//   node tests/pro-benefits.mjs
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'hdbenefits-'));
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

const EXPORT = 'pdfExport';
// Export first on every wall.
for (const f of [null, 'projects', 'multiFloor', 'catalog', 'cleanExport', 'pdfExport', 'aiRender', 'voiceTour']) {
  check(order(f)[0] === EXPORT, `export first on the ${f ?? 'no-feature'} wall`);
  check(order(f).length === full.length, `${f ?? 'no-feature'}: nothing dropped or repeated`);
}
// The matched bullet second, the rest in list order.
check(order('projects').join() === [EXPORT, 'projects', 'catalog', 'cleanExport', 'Sharper, higher-resolution photos', 'aiPlans', VOICE.label].join(), 'new project wall: export, projects, then the rest');
check(order('multiFloor')[1] === 'projects', 'multi-floor wall: projects second');
check(order('catalog')[1] === 'catalog', 'catalog wall: catalog second');
check(order('cleanExport')[1] === 'cleanExport', 'clean export wall: watermark-free second');
check(order('aiPlans').join() === ['aiPlans', EXPORT, 'projects', 'catalog', 'cleanExport', 'Sharper, higher-resolution photos', VOICE.label].join(),
  'AI plan wall (exception, EXEC cycle 651): "N AI plans included" 1st, export 2nd, then list order');
check(order('aiPlans').length === full.length, 'AI plan wall: nothing dropped or repeated');
check(order('voiceTour')[1] === VOICE.label, 'voice tour wall: voice tours second');
check(order('pdfExport').join() === [EXPORT, 'projects', 'catalog', 'cleanExport', 'Sharper, higher-resolution photos', 'aiPlans', VOICE.label].join(), 'export wall: export once, then list order');
check(order(null).join() === order('pdfExport').join(), 'no-feature wall (3D exit, direct): same as the export wall');
check(order('aiRender')[1] === 'projects', 'AI render wall has no bullet of its own: list order after export');
// Without the server's bundle the AI plans line is simply absent.
check(!order('aiPlans', [...core, VOICE]).includes('aiPlans') && order('aiPlans', [...core, VOICE])[0] === EXPORT, 'no bundle: no AI plans line, export still first');
// The component uses the helper, and no new string is added.
check(/orderBenefits\(benefitList, feature\)/.test(src), 'ProUpsellModal orders the list with orderBenefits');
console.log(`PRO BENEFITS: all green (${n} checks)`);
