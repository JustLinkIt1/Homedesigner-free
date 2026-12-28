// Pro sheet's preselected plan: Lifetime wherever it is on sale (HD 12314, R35
// rec 1); Yearly where it is not. A plan the buyer already picked always wins.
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

const src = readFileSync(join(root, 'src/components/ProUpsellModal.tsx'), 'utf8');
check(/defaultPlanID\(shownPlans, pendingPlanID\)/.test(src), 'ProUpsellModal preselects through defaultPlanID');
console.log(`DEFAULT PLAN: all green (${n} checks)`);
