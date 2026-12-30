// Pro sheet's preselected plan: Lifetime wherever it is on sale (HD 12314, R35
// rec 1); Yearly where it is not. The Android app (classic, HD 12320) keeps the
// 1.23.13 rule: Yearly, but Lifetime for rupee prices. A picked plan always wins.
//
//   node tests/default-plan.mjs
import assert from 'node:assert/strict';
import { removeAtExit } from './temp-dir.mjs';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'hddefaultplan-'));
removeAtExit(dir);
const out = join(dir, 'b.mjs');
await build({ entryPoints: [join(root, 'src/lib/defaultPlan.ts')], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error' });
const { defaultPlanID } = await import(pathToFileURL(out).href);

let n = 0;
const check = (ok, name) => { assert.ok(ok, name); n++; };
const ladder = (currency) => ['monthly', 'yearly', 'lifetime'].map((id) => ({ id, currency }));

check(defaultPlanID(ladder('INR')) === 'lifetime', 'rupee prices: Lifetime is preselected (no mandate)');
check(defaultPlanID(ladder('inr')) === 'lifetime', 'currency code case does not matter');
for (const c of ['EUR', 'USD', 'GBP', 'PKR', 'AUD', undefined]) check(defaultPlanID(ladder(c)) === 'lifetime', `${c ?? 'no currency'}: Lifetime is preselected (12314)`);
check(defaultPlanID([{ id: 'lifetime', currency: 'EUR' }, { id: 'monthly', currency: 'EUR' }, { id: 'yearly', currency: 'EUR' }]) === 'lifetime', 'Lifetime wins whatever the order the store lists the plans in');
check(defaultPlanID([{ id: 'monthly', currency: 'EUR' }, { id: 'yearly', currency: 'EUR' }]) === 'yearly', 'no Lifetime on sale: Yearly, as before 12314');
check(defaultPlanID(ladder('INR'), 'monthly') === 'monthly', 'a plan the buyer picked wins over the rupee default');
check(defaultPlanID(ladder('EUR'), 'lifetime') === 'lifetime', 'a picked plan wins elsewhere too');
check(defaultPlanID(ladder('INR'), 'yearly') === 'yearly', 'a picked Yearly is kept in rupees');
check(defaultPlanID([{ id: 'monthly', currency: 'INR' }, { id: 'yearly', currency: 'INR' }]) === 'yearly', 'rupees without Lifetime on sale: Yearly');
check(defaultPlanID([{ id: 'monthly', currency: 'EUR' }]) === 'monthly', 'one plan: that plan');
check(defaultPlanID([]) === null, 'no plans: nothing selected');
check(defaultPlanID(ladder('EUR'), 'lifetime-gone' ) === 'lifetime', 'an unknown picked plan falls back to the default');
check(defaultPlanID(ladder('EUR'), 'yearly') === 'yearly', 'a picked Yearly is kept');

// Android (classic): the 1.23.13 rule.
const android = (plans, picked) => defaultPlanID(plans, picked, true);
const only = (currency, ...ids) => ids.map((id) => ({ id, currency }));
for (const c of ['INR', 'inr']) check(android(ladder(c)) === 'lifetime', `Android, ${c}: Lifetime is preselected`);
for (const c of ['EUR', 'USD', 'GBP', 'PKR', 'AUD', undefined]) check(android(ladder(c)) === 'yearly', `Android, ${c ?? 'no currency'}: Yearly is preselected`);
check(android(only('EUR', 'lifetime', 'monthly', 'yearly')) === 'yearly', 'Android: Yearly whatever the order the store lists the plans in');
check(android(only('INR', 'monthly', 'yearly')) === 'yearly', 'Android, rupees without Lifetime on sale: Yearly');
check(android(only('EUR', 'monthly', 'lifetime')) === 'lifetime', 'Android without Yearly on sale: Lifetime');
check(android(only('EUR', 'monthly')) === 'monthly', 'Android, one plan: that plan');
check(android([]) === null, 'Android, no plans: nothing selected');
for (const c of ['EUR', 'INR']) for (const id of ['monthly', 'yearly', 'lifetime']) check(android(ladder(c), id) === id, `Android, ${c}: a picked ${id} wins`);
check(android(ladder('EUR'), 'lifetime-gone') === 'yearly', 'Android: an unknown picked plan falls back to the default');

const src = readFileSync(join(root, 'src/components/ProUpsellModal.tsx'), 'utf8');
// Android only, and the sheet's other Android differences hang on the same flag.
const screen = readFileSync(join(root, 'src/lib/proScreen.ts'), 'utf8');
check(/Capacitor\.isNativePlatform\(\) && Capacitor\.getPlatform\(\) === 'android'/.test(screen), 'the 1.23.13 screen is for the native Android app only');
check(/const classic = classicProScreen\(\);/.test(src), 'ProUpsellModal asks lib/proScreen.ts');
check(/\{classic\s*\? <p className="pro-benefits-title">\{t\('Everything in Pro'\)\}<\/p>\s*: <p className="pro-benefits-title pro-free-line">\{shown\(freeLine\)[^?]*\? t\(freeLine\) : t\('Everything in Pro'\)\}<\/p>\}/.test(src),
  "heading: 'Everything in Pro' on Android, the free line on web and iPhone");
check(/data-autofocus=\{selectedPlanID === plan\.id \? '' : undefined\}/.test(src), 'the screen opens with focus on the preselected plan, so no other plan has a ring');
check(/className=\{`pro-upsell\$\{classic \? ' pro-classic' : ''\}\$\{keepPlanOn\(\) \? ' keep-on' : ''\}`\}/.test(src), 'the 1.23.13 spacing class is set on Android only');
check(/defaultPlanID\(shownPlans, pendingPlanID, classic\)/.test(src), 'ProUpsellModal preselects through defaultPlanID');
console.log(`DEFAULT PLAN: all green (${n} checks)`);
