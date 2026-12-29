// Owner dashboard page helpers (src/owner/ownerData.ts): sales per day across
// Google Play, Stripe and the App Store, money formatting, 7-day sums, the
// "a failed source is no data" rule, and the "needs a look" list with every one
// of its rules (expected values worked out by hand). Pure Node: the file is
// transpiled with typescript and its one browser import (Google sign-in) is
// stubbed out.
//
//   node tests/owner-page.mjs
import assert from 'node:assert/strict';
import { removeAtExit } from './temp-dir.mjs';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const dir = mkdtempSync(join(tmpdir(), 'owner-page-'));
removeAtExit(dir);
let checks = 0;
const check = (value, label) => { assert.ok(value, label); checks++; };
try {
  const src = readFileSync('src/owner/ownerData.ts', 'utf8')
    .replace("import { getGoogleIdToken } from '../lib/googleAuth';", 'const getGoogleIdToken = async () => "t";')
    .replace(/import\.meta\.env\.VITE_CLOUD_SYNC_URL/g, '"https://sync.example"')
    .replace(/import\.meta\.env\.DEV/g, 'false');
  check(!src.includes('import.meta'), 'no build-time value left to stub');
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
  const adRows = [{ date: '2026-12-17', cost: 4 }, { date: '2026-12-10', cost: 1 }, { date: '2026-12-16', cost: 3 }, { date: '2026-12-09', cost: 9 }];
  check(od.newestRows(adRows, 3).map((r) => r.cost).join() === '1,3,4' && od.sumLast(adRows, 3, (r) => r.cost) === 7, 'the newest rows whatever the gap between them (the last three calendar days hold only two)');
  check(od.newestRows(adRows, 7).length === 4 && od.newestRows([], 7).length === 0 && adRows[0].cost === 4, 'fewer rows than asked for, none at all, and the list itself is left alone');
  check(od.ratingShown(4.496) === 4.5 && od.ratingShown(4.4949) === 4.49 && od.ratingShown(4.383) === 4.38 && od.ratingShown(5) === 5, 'a rating as the page prints it');
  check(od.total(days[2]) === 3, 'total across platforms');
  check(od.isDashboardAvailable(), 'https server address counts as available');

  // ---- Loading: the visitor period goes to the worker as ?days=N; the local preview switch is off in a build ----
  check(od.isDemo() === false, 'no local preview outside the dev server');
  const asked = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    asked.push({ url: String(url), cache: init?.cache, auth: init?.headers?.Authorization });
    return { ok: true, status: asked.length === 3 ? 404 : 200, json: async () => ({ generatedAt: 'x' }) };
  };
  try {
    const first = await od.loadDashboard();
    const second = await od.loadDashboard(od.rangeOf('28d'));
    const third = await od.loadDashboard(od.rangeOf('90d'));
    check(asked[0].url === 'https://sync.example/v1/owner/dashboard?hours=24' && asked[0].auth === 'Bearer t', 'nothing chosen: the last 24 hours, with the sign-in token');
    check(asked[1].url === 'https://sync.example/v1/owner/dashboard?days=28', 'the period travels as ?days=28');
    check(asked[2].url === 'https://sync.example/v1/owner/dashboard?days=90', '90 days too');
    check(asked.every((a) => a.cache === 'no-store'), 'never an answer the browser kept from last time');
    check(first.kind === 'ok' && second.kind === 'ok' && third.kind === 'not-owner', 'a 404 is "not the owner"');
  } finally {
    globalThis.fetch = realFetch;
  }

  // ---- The period, comparisons and ages ----
  check(od.RANGES.map((r) => r.id).join() === '24h,7d,28d,90d' && od.rangeOf(null).id === '24h' && od.rangeOf('nonsense').id === '24h' && od.rangeOf('7d').days === 7, 'four periods, 24 hours unless one is asked for');
  check(od.compare(120, 100).text === '20% over' && od.compare(80, 100).direction === 'down' && od.compare(80, 100).text === '20% under', 'a change in percent');
  check(od.compare(5, 12).text === 'down from 12 in' && od.compare(30, 0).text === 'up from 0 in' && od.compare(0, 0).direction === 'same', 'small numbers: the number before, never a percentage');
  check(od.compare(1001, 1000).text === 'under 1% from', 'a change that rounds to nothing is not called 0%');
  const T = Date.UTC(2026, 11, 28, 12);
  const agoOf = (minutes) => od.agoText(new Date(T - minutes * 60_000).toISOString(), T);
  check(agoOf(0) === 'just now' && agoOf(5) === '5 min ago' && agoOf(130) === '2 h ago' && agoOf(47 * 60) === '47 h ago' && agoOf(49 * 60) === '2 days ago', 'how long ago');
  check(agoOf(-3) === 'just now' && od.agoText('', T) === '', 'a clock that runs behind, and no time at all');
  const utcWeek = Array.from({ length: 168 }, (_, i) => (i === 0 ? 7 : i === 95 ? 3 : 0)); // Thursday 00:00 and Sunday 23:00, UTC
  check(od.localWeek(utcWeek, 0)[3][0] === 7 && od.localWeek(utcWeek, 0)[6][23] === 3, 'the week starts on Monday');
  check(od.localWeek(utcWeek, 60)[3][1] === 7 && od.localWeek(utcWeek, 60)[0][0] === 3 && od.localWeek(utcWeek, -300)[2][19] === 7, 'moved to the reader\'s clock, over the end of the week as well');
  const four = ['2026-12-03', '2026-12-01', '2026-12-04', '2026-12-02'].map((date) => ({ date }));
  check(od.newestAndBefore(four, 1).now[0].date === '2026-12-04' && od.newestAndBefore(four, 1).before[0].date === '2026-12-03', 'the newest day and the one before');
  check(od.newestAndBefore(four, 3).now.length === 3 && od.newestAndBefore(four, 3).before === null && od.newestAndBefore(null, 3).now.length === 0, 'nothing to compare where the days before are not all there');
  check(od.proPlaceText('projects:new') === 'Start another project' && od.proPlaceText('a:new_place') === 'a:new_place', 'codes in plain words, an unknown one as it is');

  // ---- How old each number is ----
  const uploaded = { generatedAt: '2026-12-28T12:00:00Z', period: {}, snapshot: { asOf: '2026-12-28T04:30:00Z', data: {
    expectedEveryHours: 24, stripe: { days: [] }, play: { days: [{ date: '2026-12-25', newUsers: 3 }, { date: '2026-12-26', activeDevices: 5 }] }, ads: { error: 'no answer' }, search: { days: [], finalDay: '2026-12-26' },
  } } };
  const fresh = (what, nowMs = T, body = uploaded) => od.freshness(body, nowMs).find((f) => f.what.startsWith(what));
  check(fresh('People').live && fresh('Number of sales').live && !fresh('Number of sales', T, { ...uploaded, period: undefined }), 'live numbers are called live, sales only where the server sends them');
  check(fresh('Google Play').day === '2026-12-25' && fresh('Google Play').at === '2026-12-28T04:30:00Z' && !fresh('Google Play').late, 'store figures: the newest day that has installs, and when they were fetched');
  check(fresh('Google Ads').failed === true && fresh('Google search').day === '2026-12-26' && fresh('Freezes').late === true && fresh('Freezes').at === null, 'a source that failed, and one that never came, say so');
  check(fresh('Google Play', T + 48 * 3_600_000).late === true, 'an upload that is overdue is called late');
  check(od.freshness({ ...uploaded, snapshot: null }, T).filter((f) => !f.live).every((f) => f.at === null && f.day === null && f.late), 'no upload at all: no made-up time');

  // ---- Small helpers ----
  check(od.pct(48, 640, 1) === '7.5%' && od.pct(1, 300) === '0%' && od.pct(1, 300, 1) === '0.3%' && od.pct(3, 0) === '–', 'a part of a whole, a dash without a whole');
  check(od.ratePct(0.0071) === '0.71%' && od.ratePct(0) === '0.00%' && od.ratePct(null) === '–' && od.ratePct(undefined) === '–', 'rates as percentages');
  check(od.latest([{ date: '2026-12-20', v: 1 }, { date: '2026-12-23' }, { date: '2026-12-22', v: 3 }], (r) => r.v).date === '2026-12-22', 'newest row that has the figure');
  check(od.latest([], (r) => r.v) === null && od.latest(undefined, (r) => r.v) === null && od.latest([{ date: '2026-12-20' }], (r) => r.v) === null, 'no row has it');
  check(od.playInstalls({ date: 'd', newUsers: 7, newDevices: 9 }) === 7 && od.playInstalls({ date: 'd', newDevices: 9 }) === 9 && od.playInstalls({ date: 'd' }) === undefined, "installs: Google's per-user figure first");
  check(od.playUninstalls({ date: 'd', lostUsers: 52, lostDevices: 0 }) === 52 && od.playUninstalls({ date: 'd', lostDevices: 4 }) === 4, 'uninstalls: per-user figure first (the per-device one is always 0)');

  const vApp = { days: [
    { date: '2026-12-24', anr28: 0.006, crash28: 0.005, anr7: 0.001, crash7: 0, users: 10 },
    { date: '2026-12-25', anr28: 0.0071, crash28: null, users: 20 },
  ] };
  const vNow = od.vitalsNow(vApp);
  check(vNow.date === '2026-12-25' && vNow.anr28 === 0.0071 && vNow.crash28 === 0.005 && vNow.anr7 === null && vNow.crash7 === 0 && vNow.users === 20,
    'each figure from the newest day that has it');
  check(od.vitalsNow(null) === null && od.vitalsNow({ days: [] }) === null && od.vitalsNow({ days: [{ date: '2026-12-25', users: 5 }] }) === null, 'no 28-day figure: nothing to judge');

  const at = (d, h, m = 0) => Date.UTC(2026, 11, d, h, m);
  const UP = '2026-12-27T04:30:00Z';
  check(od.snapshotAge(UP, 24, at(27, 16, 30)).hours === 12 && od.snapshotAge(UP, 24, at(27, 16, 30)).stale === false, 'daily upload, 12 hours old: on time');
  check(od.snapshotAge(UP, 24, at(28, 17, 30)).stale === false && od.snapshotAge(UP, 24, at(28, 17, 31)).stale === true, 'daily upload is late after 37 hours (a day and a half, plus one)');
  check(od.snapshotAge(UP, 3, at(27, 10, 0)).stale === false && od.snapshotAge(UP, 3, at(27, 10, 1)).stale === true, 'three-hourly upload is late after 5.5 hours');
  check(od.snapshotAge(UP, undefined, at(27, 16, 30)).every === 24 && od.snapshotAge(UP, 0, at(27, 16, 30)).every === 24, 'no period given: once a day');
  check(od.snapshotAge(null, 24, at(27, 16)) === null && od.snapshotAge('not a date', 24, at(27, 16)) === null, 'no upload, or an unreadable time');
  check(od.snapshotAge(UP, 24, at(27, 1)).hours === 0, 'a clock that runs behind is 0 hours, never negative');

  const playDays = Array.from({ length: 9 }, (_, i) => ({ date: od.shiftDate('2026-12-15', i), newUsers: (i + 1) * 10, lostUsers: 100, activeDevices: 2000 - (i + 1) * 10 }));
  const storeWeek = od.playWeek([...playDays, { date: '2026-12-24' }]);
  check(storeWeek.days === 7 && storeWeek.installs === 30 + 40 + 50 + 60 + 70 + 80 + 90 && storeWeek.uninstalls === 700 && storeWeek.activeFirst === 1970 && storeWeek.activeLast === 1910,
    'newest seven days that have figures; a day without them is skipped');
  const fallback = od.playWeek([{ date: '2026-12-01', newDevices: 5, lostDevices: 2 }]);
  check(fallback.days === 1 && fallback.installs === 5 && fallback.uninstalls === 2 && fallback.activeFirst === null, 'older uploads: per-device figures');
  check(od.playWeek([]) === null && od.playWeek(undefined) === null && od.playWeek([{ date: '2026-12-01' }]) === null, 'no store figures');

  check(od.TABS.length === 7 && new Set(od.TABS.map((tab) => tab.id)).size === 7 && od.TABS[0].id === 'today', 'seven tabs, Today first');

  // Country codes: Google Search Console writes three letters, the visitor tables two.
  check(od.regionCode('IND') === 'IN' && od.regionCode('usa') === 'US' && od.regionCode('DEU') === 'DE' && od.regionCode('GBR') === 'GB' && od.regionCode('CHE') === 'CH' && od.regionCode('XKK') === 'XK',
    'three-letter codes to two letters');
  check(od.regionCode('br') === 'BR' && od.regionCode(' FR ') === 'FR', 'two-letter codes pass through, in capitals');
  check(od.regionCode('ZZZ') === null && od.regionCode('other') === null && od.regionCode('') === null && od.regionCode(null) === null && od.regionCode('B1') === null, 'anything else is no country');

  // Buying errors in plain words; a name this page does not know stays as the app sent it.
  check(od.billingErrorText('2') === 'Google Play could not be reached' && od.billingErrorText('other') === 'Another error', 'a plain code and a plain name');
  check(od.billingErrorText('12:query:t3') === 'No network, while looking up the product, after 3 tries', 'code, step and tries');
  check(od.billingErrorText('-1:query:t1') === 'Lost the link to Google Play, while looking up the product, after 1 try', 'one try');
  check(od.billingErrorText('3:other') === 'Buying is not possible on that phone: another reason', 'code 3 with its reason');
  check(od.billingErrorText('3:empty:connect:t2') === 'Buying is not possible on that phone: Play gave no reason, while connecting to the store, after 2 tries', 'reason, step and tries');
  check(od.billingErrorText('store_timeout:launch') === 'The store did not answer in time, while opening the payment sheet' && od.billingErrorText('timeout:t2') === 'The payment sheet never answered, after 2 tries', 'names with a step or tries');
  check(od.billingErrorText('apple_not_allowed') === 'App Store: purchases are not allowed on that device', 'an iPhone name');
  for (const strange of ['mystery', 'mystery:query', '3:weird', '12:other', '2:query:query', '2:t9', 'toString', '', '3:empty:blocked']) {
    check(od.billingErrorText(strange) === strange, `"${strange}" stays as it is`);
  }

  // ---- What needs a look: one rule at a time ----
  const NOW = at(27, 16);
  const dash = ({ last7 = {}, data = {}, snapshot } = {}) => ({
    generatedAt: '2026-12-27T16:00:00Z',
    telemetry: {
      window: { from: '2026-12-14', to: '2026-12-27', last7From: '2026-12-21' }, dailyActive: [], dailyFirstOpens: [],
      webSince11Dec: { firstOpens: 0, reachedCheckout: 0 },
      last7: { proWallShown: {}, deleteChoice: { shown: 0, tap: 0, confirm: 0 }, imports: { ok: 0, fail: 0 }, ...last7 },
    },
    snapshot: snapshot === undefined ? { asOf: UP, data: { expectedEveryHours: 24, ...data } } : snapshot,
  });
  const look = (opts) => od.attentionItems(dash(opts), NOW);
  const only = (opts) => { const items = look(opts); check(items.length === 1, `exactly one item (${items.length})`); return items[0]; };
  const tabs = new Set(od.TABS.map((tab) => tab.id));
  check(look().length === 0, 'a quiet dashboard raises nothing');

  let item = only({ snapshot: null });
  check(item.level === 'warn' && item.area === 'PC upload' && item.text.startsWith('No upload from the PC yet'), 'no upload at all');
  item = only({ snapshot: { asOf: '2026-12-25T04:30:00Z', data: { expectedEveryHours: 24 } } });
  check(item.level === 'warn' && item.text.includes('60 hours old') && item.text.includes('every 24'), 'a late upload (59.5 hours, shown as 60)');
  check(look({ snapshot: { asOf: '2026-12-27T09:00:00Z', data: { expectedEveryHours: 3 } } })[0].text.includes('7 hours old (it should come every 3)'), 'late against a three-hour schedule');

  item = only({ data: { stripe: { error: 'x' }, vitals: { apps: { homedesigner: { error: 'no access' } } }, battlecrew: { game: { error: 'pull failed' }, play: { days: [] } }, notes: { error: 'bad json' } } });
  check(item.level === 'warn' && item.text === "Could not be read on the PC this time: Stripe, HomeDesigner vitals, Battle Crew's own numbers, the team's notes.", 'sources that failed, by name');

  const vit = (hd, bc, limits) => ({ vitals: { ...(limits ? { limits } : {}), apps: { ...(hd ? { homedesigner: { days: [{ date: '2026-12-25', ...hd }] } } : {}), ...(bc ? { battlecrew: { days: [{ date: '2026-12-25', ...bc }] } } : {}) } } });
  item = only({ data: vit({ anr28: 0.0071, crash28: 0.006 }) });
  check(item.level === 'bad' && item.tab === 'health' && item.text.includes('HomeDesigner') && item.text.includes('freezes 0.71% (line 0.47%)') && !item.text.includes('crashes'), "freezes above Google's line, crashes under it");
  item = only({ data: vit({ anr28: 0.006, crash28: 0.02 }) });
  check(item.level === 'bad' && item.text.includes('freezes 0.60% (line 0.47%), crashes 2.00% (line 1.09%)'), 'both above');
  item = only({ data: vit({ anr28: 0.0047, crash28: 0.0109 }) });
  check(item.level === 'good' && item.text.includes('both under'), 'exactly on the line is not above it');
  item = only({ data: vit(null, { anr28: 0.003, crash28: 0.006 }) });
  check(item.level === 'warn' && item.text.includes('Battle Crew') && item.text.includes("above the team's own 0.50% line"), "Battle Crew: under Google's lines, above the team's");
  item = only({ data: vit({ anr28: 0.006, crash28: 0.006 }) });
  check(item.level === 'bad', "the team's 0.5% line is for Battle Crew only: HomeDesigner is judged by Google's");
  item = only({ data: vit(null, { anr28: 0, crash28: 0 }) });
  check(item.level === 'good' && item.text.includes('freezes 0.00%, crashes 0.00%'), 'Battle Crew at zero');
  item = only({ data: vit({ anr28: 0.0071, crash28: 0.006 }, null, { anr: 0.01, crash: 0.02 }) });
  check(item.level === 'good', "the upload's own limits are used when it carries them");
  check(look({ data: vit({ anr28: null, crash28: null }) }).length === 0 && look({ data: vit({ anr28: 0.001 }) }).length === 0, 'half a figure is neither good nor bad');

  const none = { pro_screen: 0, buy_tap: 0, buy_error: 0, checkout: 0, paid: 0, link_ok: 0, link_fail: 0, double_pro: 0 };
  const buying = (parts) => ({ last7: { buying: { android: { ...none, ...parts.android }, web: { ...none, ...parts.web }, ios: { ...none, ...parts.ios } } } });
  item = only(buying({ web: { double_pro: 1 } }));
  check(item.level === 'bad' && item.area === 'Website sales' && item.text.startsWith('1 account that already had Pro paid again'), 'paid twice: a refund is probably due');
  item = only(buying({ web: { link_fail: 2 } }));
  check(item.level === 'info' && item.area === 'Website sales' && item.tab === 'usage'
    && item.text.startsWith('2 browsers on the website failed the check that ties a purchase to the signed-in account') && item.text.includes('No payment was logged'),
  'the purchase check failed in days without a payment: a note, and it does not say that anybody paid');
  item = only(buying({ web: { link_fail: 1, paid: 2 } }));
  check(item.level === 'warn' && item.text.startsWith('1 browser on the website could not have a purchase tied to the signed-in account') && item.text.includes('2 browsers paid in those days'),
    'the purchase check failed in days with a payment: worth a look');
  item = only(buying({ android: { buy_error: 11, buy_tap: 20 } }));
  check(item.level === 'warn' && item.area === 'Buying' && item.tab === 'usage' && item.text === 'Android: 11 devices hit an error while buying in the last 7 days; 20 devices tapped buy.', 'buying errors on Android');
  check(only(buying({ ios: { buy_error: 1, buy_tap: 8 } })).level === 'info', 'one device: a note');
  check(only(buying({ android: { buy_error: 2, buy_tap: 4 } })).level === 'info', 'half of those who tapped, but only two devices: a note');
  check(only(buying({ android: { buy_error: 3, buy_tap: 13 } })).level === 'info' && only(buying({ android: { buy_error: 3, buy_tap: 12 } })).level === 'warn', 'three devices: a warning from a quarter of those who tapped');
  check(look(buying({ web: { buy_error: 9, buy_tap: 9 } })).length === 0, 'the website reports no store errors');

  const searchDays = (clicks) => ({ search: { days: clicks.map((c, i) => ({ date: od.shiftDate('2026-12-20', i), clicks: c, impressions: 100, position: 40, aiClicks: 0, aiImpressions: 0 })) } });
  item = only({ data: searchDays([30, 20, 9, 3, 0]) });
  check(item.level === 'warn' && item.tab === 'search' && item.text.includes('(9, 3, 0)'), 'under 10 clicks a day for three days running');
  check(look({ data: searchDays([1, 1, 9, 10, 2]) }).length === 0 && look({ data: searchDays([3, 4]) }).length === 0, 'one day at 10, or fewer than three days: nothing');

  item = only({ data: { play: { days: [{ date: '2026-12-20', ratingAll: 4.5 }, { date: '2026-12-23', ratingAll: 4.383 }, { date: '2026-12-24' }] } } });
  check(item.level === 'warn' && item.tab === 'sales' && item.text === "HomeDesigner's Google Play rating is 4.38; the team's own line is 4.5.", 'rating under the line (newest day that has one)');
  check(look({ data: { play: { days: [{ date: '2026-12-23', ratingAll: 4.5 }] } } }).length === 0, 'exactly 4.5 is fine');
  check(look({ data: { play: { days: [{ date: '2026-12-23', ratingAll: 4.496 }] } } }).length === 0, 'a rating the page prints as 4.50 is not under the 4.5 line');
  check(only({ data: { play: { days: [{ date: '2026-12-23', ratingAll: 4.4949 }] } } }).text.includes('rating is 4.49;'), 'one that prints as 4.49 is');

  const installs = [30, 31, 32, 33, 34, 30, 30];
  const uninstalls = [47, 48, 48, 48, 48, 48, 48];
  const storeDays = installs.map((v, i) => ({ date: od.shiftDate('2026-12-17', i), newUsers: v, lostUsers: uninstalls[i], lostDevices: 0, activeDevices: i === 0 ? 3100 : i === 6 ? 2990 : 3050 }));
  item = only({ data: { play: { days: storeDays } } });
  check(item.level === 'warn' && item.text === 'HomeDesigner on Android: 335 uninstalls against 220 installs in the newest 7 days Google has reported. Phones with the app: 3,100 to 2,990.', 'more uninstalls than installs');
  check(look({ data: { play: { days: storeDays.map((d) => ({ ...d, lostUsers: d.newUsers })) } } }).length === 0, 'as many uninstalls as installs: nothing');

  item = only({ last7: { refusedEvents: { name: 3, detail: 5, parse: 2 } } });
  check(item.level === 'info' && item.area === 'Tracking' && item.text.startsWith('The server refused 8 batches of app events in 7 days'), 'unknown names and details are counted, parse errors are not');
  check(only({ last7: { refusedEvents: { name: 1 } } }).text.startsWith('The server refused 1 batch of'), 'one batch');
  check(look({ last7: { refusedEvents: { parse: 4 } } }).length === 0 && look({ last7: { refusedEvents: null } }).length === 0, 'only parse errors, or not counted: nothing');

  const game = (cohort, returned, minutesMedian) => ({ game: { readAt: 'x', today: '2026-12-27', test: { since: '2026-12-19', players: 900, day1: { cohort, returned }, minutesMedian, levels: [], days: [], countries: [], active: [] } }, play: { days: [] } });
  const targets = { publisherTest: { name: 'The publisher', targets: { day1: 0.4, minutesMedian: 12 } } };
  let items = look({ data: { battlecrew: game(640, 48, 2.5), notes: targets } });
  check(items.length === 2 && items.every((x) => x.level === 'warn' && x.tab === 'battlecrew' && x.area === 'Battle Crew'), 'both publisher targets missed');
  check(items[0].text === "7.5% of new players came back the next day (48 of 640); the publisher's target is 40%.", 'day-1 return against the target');
  check(items[1].text === "Half of the new players play 2.5 minutes or less on their first day; the publisher's target is 12.", 'first-day minutes against the target');
  items = look({ data: { battlecrew: game(100, 40, 12), notes: targets } });
  check(items.length === 2 && items.every((x) => x.level === 'good'), 'exactly on target counts as reached');
  item = only({ data: { battlecrew: game(640, 48, 2.5) } });
  check(item.level === 'info' && item.text === '7.5% of new players came back the next day (48 of 640).', 'no targets in the notes: the figure alone, and no judgement');
  check(look({ data: { battlecrew: game(0, 0, null), notes: targets } }).length === 0, 'nobody whose next day is over yet: nothing');

  item = only({ data: { notes: { watch: [{ level: 'warn', text: 'A' }, { level: 'info', text: 'B' }, { level: 'warn', text: 5 }, null] } } });
  check(item.level === 'warn' && item.area === 'Team note' && item.text === 'A' && item.tab === 'today', 'only the team notes marked as warnings, and only readable ones');

  // The notes file is written by hand: a slip in it may cost the notes, never the page.
  const noted = (notes) => od.notesOf({ notes });
  check(noted(undefined) === null && noted({ error: 'bad json' }) === null && noted('text') === null && noted([1]) === null && noted(7) === null && od.notesOf(null) === null && od.notesOf(undefined) === null,
    'no notes, notes that failed on the PC, or something that is not an object: none');
  check(JSON.stringify(noted({ watch: { level: 'warn', text: 'one note, not in a list' }, publisherTest: 'A publisher', updated: 5 })) === '{"watch":[]}', 'a note outside a list, a test that is only a name, a date that is a number');
  check(JSON.stringify(noted({
    updated: ' 2026-11-27 ',
    watch: [{ level: 'warn', text: ' A ', date: '2026-11-27' }, { level: 'loud', text: 'B', date: 7 }, { text: 5 }, { text: '  ' }, null, 'C', [1]],
    publisherTest: { name: 'P', portal: 7, status: '', resultsExpected: '2 January', targets: { day1: '35%', minutesMedian: 12, extra: 1 } },
  })) === '{"watch":[{"level":"warn","text":"A","date":"2026-11-27"},{"level":"info","text":"B"}],"updated":"2026-11-27","publisherTest":{"name":"P","resultsExpected":"2 January","targets":{"minutesMedian":12}}}',
  'only text and numbers get through, each where it belongs; an unknown level is a plain note');
  check(JSON.stringify(noted({ publisherTest: { targets: 'high' } })) === '{"watch":[],"publisherTest":{}}' && JSON.stringify(noted({ publisherTest: { targets: { day1: Number.NaN, minutesMedian: null } } }).publisherTest) === '{}',
    'targets that are not numbers are no targets');
  check(look({ data: { notes: { watch: { level: 'warn', text: 'one note, not in a list' } } } }).length === 0 && look({ data: { notes: { watch: 7, publisherTest: [1] } } }).length === 0
    && look({ data: { notes: 'text' } }).length === 0, 'mis-shaped notes raise nothing and break nothing');
  item = only({ data: { battlecrew: game(640, 48, 2.5), notes: { publisherTest: { targets: { day1: '40%', minutesMedian: 'twelve' } } } } });
  check(item.level === 'info' && item.text === '7.5% of new players came back the next day (48 of 640).', 'targets that are not numbers: the figure without a verdict');

  // ---- Everything at once: worst first, the order inside a level kept, every item points at a real tab ----
  items = look({
    last7: { refusedEvents: { name: 3 }, ...buying({ web: { double_pro: 1, link_fail: 1, paid: 1 }, android: { buy_error: 11, buy_tap: 20 } }).last7 },
    data: { ...vit({ anr28: 0.0071, crash28: 0.006 }, { anr28: 0, crash28: 0 }), ...searchDays([1, 2, 3]), battlecrew: game(640, 48, 2.5), notes: { ...targets, watch: [{ level: 'warn', text: 'A' }] } },
  });
  check(items.map((x) => x.level).join() === 'bad,bad,warn,warn,warn,warn,warn,warn,info,good', `worst first (${items.map((x) => x.level).join()})`);
  check(items.map((x) => x.area).join() === 'App health,Website sales,Website sales,Buying,Search,Battle Crew,Battle Crew,Team note,Tracking,App health', 'the order of the rules is kept inside a level');
  check(items.every((x) => tabs.has(x.tab) && x.text.length > 0 && x.area.length > 0), 'every item names its area and opens a real tab');

  // The owner's own visit is not web-app use: the app's event tracking does not start on this page, so reading the
  // numbers adds no first open, no time on screen and no visitor row to them.
  const boot = readFileSync('src/main.tsx', 'utf8');
  check(/\n\s*if \(!ownerRequested\) initEvents\(\);/.test(boot) && (boot.match(/initEvents\(\)/g) ?? []).length === 1 && boot.indexOf('const ownerRequested') < boot.indexOf('initEvents()'),
    'the event tracking starts on every page but the owner page');

  // iPhone sales our server was not told about come from Apple's daily report.
  const bucket = (at, ios) => ({ at, sales: { android: 1, web: 0, ios } });
  const board = (window, buckets, ios) => ({
    period: { window, buckets, now: { android: { sales: 2 }, ios: { sales: ios } }, before: { android: { sales: 1 }, ios: { sales: 0 } } },
    snapshot: { asOf: '', data: { apple: { proceeds: [], days: [
      { date: '2025-03-01', downloads: 1, purchases: 4, refunds: 0 }, { date: '2025-03-03', downloads: 1, purchases: 2, refunds: 0 }, { date: '2025-03-04', downloads: 1, purchases: 1, refunds: 0 }] } } },
  });
  const byDay = { unit: 'day', from: '2025-03-03T00:00:00.000Z', to: '2025-03-04T09:00:00.000Z', before: { from: '2025-03-01T00:00:00.000Z', to: '2025-03-02T09:00:00.000Z' } };
  const filled = od.withAppleReport(board(byDay, [bucket('2025-03-03T00:00:00.000Z', 0), bucket('2025-03-04T00:00:00.000Z', 3)], 3)).period;
  check(filled.buckets.map((b) => b.sales.ios).join() === '2,3' && filled.now.ios.sales === 5, 'days: the larger of our count and Apple\'s, never both added up');
  check(filled.before.ios.sales === 4 && filled.now.android.sales === 2 && filled.buckets[0].sales.android === 1, 'days: the time before too, and nothing else changes');
  const byHour = { unit: 'hour', from: '2025-03-03T10:00:00.000Z', to: '2025-03-04T10:00:00.000Z', before: null };
  const hourly = od.withAppleReport(board(byHour, [bucket('2025-03-03T10:00:00.000Z', 0)], 0)).period;
  check(hourly.now.ios.sales === 0 && hourly.appleByDay.map((d) => `${d.date} ${d.purchases}`).join() === '2025-03-03 2,2025-03-04 1', '24 hours: said by day, not put into an hour');
  const without = { period: { window: byDay }, snapshot: { asOf: '', data: { apple: { error: 'x' } } } };
  check(od.withAppleReport(without) === without && od.withAppleReport({ snapshot: null }).snapshot === null, 'no report from Apple: nothing changes');

  console.log(`owner page: ${checks} checks passed`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
