// Owner dashboard page helpers (src/owner/ownerData.ts): sales per day across
// Google Play, Stripe and the App Store, money formatting, 7-day sums, and the
// "a failed source is no data" rule. Pure Node: the file is transpiled with
// typescript and its one browser import (Google sign-in) is stubbed out.
//
//   node tests/owner-page.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const dir = mkdtempSync(join(tmpdir(), 'owner-page-'));
let checks = 0;
const check = (value, label) => { assert.ok(value, label); checks++; };
try {
  const src = readFileSync('src/owner/ownerData.ts', 'utf8')
    .replace("import { getGoogleIdToken } from '../lib/googleAuth';", 'const getGoogleIdToken = async () => "t";')
    .replace(/import\.meta\.env\.VITE_CLOUD_SYNC_URL/g, '"https://sync.example"');
  check(!src.includes("from '../"), 'no other app import left to stub');
  writeFileSync(join(dir, 'ownerData.mjs'), ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText);
  const od = await import(pathToFileURL(join(dir, 'ownerData.mjs')).href);

  const snapshot = {
    days: 30,
    stripe: { days: [
      { date: '2026-12-14', currency: 'eur', gross: 599, refunded: 0, fees: 0, net: 0, charges: 1 },
      { date: '2026-12-14', currency: 'usd', gross: 0, refunded: 0, fees: 39, net: 560, charges: 0 }, // settlement row only
      { date: '2026-12-06', currency: 'usd', gross: 1499, refunded: 1499, fees: 0, net: 0, charges: 1 },
    ] },
    play: { days: [], sales: { days: [
      { date: '2026-12-14', currency: 'USD', purchases: 2, refunds: 0, charged: 13.98 },
      { date: '2026-12-10', currency: 'EUR', purchases: 0, refunds: 1, charged: 0 },
    ] } },
    apple: { error: 'no vendor number' },
    ads: null,
  };
  const rows = od.salesByDay(snapshot);
  check(rows.map((r) => r.date).join() === '2026-12-14,2026-12-06', 'newest first, refund-only and settlement-only days left out');
  const d14 = rows[0];
  check(d14.play.count === 2 && d14.play.money.USD === 13.98, 'Play purchases and charged amount');
  check(d14.web.count === 1 && d14.web.money.EUR === 5.99 && !('USD' in d14.web.money), 'Stripe gross in the charge currency, cents to units');
  check(rows[1].web.count === 1 && rows[1].web.money.USD === 0, 'a fully refunded charge counts as 0 money');
  check(d14.apple.count === 0, 'an App Store source with an error adds nothing');

  check(od.sourceData(snapshot.apple) === null && od.sourceError(snapshot.apple) === 'no vendor number', 'error source: no data, error shown');
  check(od.sourceData(null) === null && od.sourceError(null) === null, 'missing source');
  check(od.sourceData(snapshot.play) === snapshot.play, 'good source passes through');

  const week = od.salesTotals(rows, '2026-12-10');
  check(week.count === 3 && week.money.USD === 13.98 && week.money.EUR === 5.99, '7-day totals from a start date');
  check(od.formatMoney(week.money) === '$13.98 + €5.99', 'money per currency, biggest first');
  check(od.formatMoney({}) === '–' && od.formatMoney({ USD: 0 }) === '–', 'no money is a dash');
  check(od.formatMoney({ BRL: 4.5 }) === 'BRL 4.50', 'unknown currency shows its code');

  const days = Array.from({ length: 14 }, (_, i) => ({ date: od.shiftDate('2026-12-03', i), android: i, web: 1, ios: 0 }));
  check(days[13].date === '2026-12-16' && od.shiftDate('2026-12-31', 1) === '2027-01-01', 'UTC date steps across a year');
  check(od.sumLast(days, 7, (d) => d.android) === 7 + 8 + 9 + 10 + 11 + 12 + 13, 'last 7 days sum');
  check(od.sumLast([], 7, () => 1) === 0, 'empty list sums to 0');
  check(od.total(days[2]) === 3, 'total across platforms');
  check(od.isDashboardAvailable(), 'https server address counts as available');

  console.log(`owner page: ${checks} checks passed`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
