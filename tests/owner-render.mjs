// Owner dashboard page: every tab draws, whatever is missing.
//
// The page is the only way the owner sees these numbers, and a throw while
// drawing leaves a blank screen. So each of the seven tabs is drawn here from
// a full body and from every body that can really arrive: no upload from the
// PC yet, the old tool's upload, sources that failed, a body from the server
// before this release, visitor tables that could not be read, a first day
// without any events, and figures Google has not filled in.
//
// For each one: no throw, no React warning, something on the page, and no
// "NaN", "undefined", "Infinity" or "[object Object]" in what is drawn.
// All figures are made up. Pure Node: the files are transpiled with
// typescript and drawn to a string with react-dom/server.
//
//   node tests/owner-render.mjs
//
// To draw a real body as well, for example one written by
// tools/owner-preview.mjs, before a release:
//
//   OWNER_RENDER_BODY=owner-demo.json.local node tests/owner-render.mjs
import assert from 'node:assert/strict';
import { removeAtExit } from './temp-dir.mjs';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

// Inside the repo, so that "react" resolves from its node_modules.
const dir = mkdtempSync(join(process.cwd(), 'tests', '.owner-render-'));
removeAtExit(dir);
let checks = 0;
const check = (value, label) => { assert.ok(value, label); checks++; };
const realError = console.error;
try {
  const options = { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022, jsx: ts.JsxEmit.ReactJSX } };
  for (const file of ['ownerData.ts', 'OwnerCharts.tsx', 'OwnerVisuals.tsx', 'OwnerPanels.tsx', 'OwnerDashboard.tsx']) {
    const src = readFileSync(`src/owner/${file}`, 'utf8')
      .replace("import { getGoogleIdToken } from '../lib/googleAuth';", 'const getGoogleIdToken = async () => "t";')
      .replace("import { useAuthStore } from '../store/authStore';", 'const useAuthStore = () => null;')
      .replace("import './owner.css';", '')
      .replace(/import\.meta\.env\.VITE_CLOUD_SYNC_URL/g, '"https://sync.example"')
      .replace(/import\.meta\.env\.DEV/g, 'false')
      .replace(/from '\.\/(\w+)'/g, "from './$1.mjs'");
    check(!src.includes('import.meta') && !src.includes("from '../"), `${file}: nothing of the app left to stub`);
    writeFileSync(join(dir, file.replace(/\.tsx?$/, '.mjs')), ts.transpileModule(src, options).outputText);
  }
  const { createElement } = await import('react');
  const { renderToString } = await import('react-dom/server');
  const { RANGES, TABS } = await import(pathToFileURL(join(dir, 'ownerData.mjs')).href);
  const { OwnerDashboardContent } = await import(pathToFileURL(join(dir, 'OwnerDashboard.mjs')).href);

  // ---- a full body, with made-up figures ----------------------------------
  const day = (i) => new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10);
  const days = (count, make) => Array.from({ length: count }, (_, i) => make(day(i), i));
  const funnel = (first) => ({ first_opens: first, editor: Math.round(first * 0.8), saw_3d: Math.round(first * 0.5), pro_screen: Math.round(first * 0.3), buy_tap: Math.round(first * 0.03), checkout: 2, paid: 1 });
  const buying = (screen, tap, error) => ({ pro_screen: screen, buy_tap: tap, buy_error: error, checkout: 2, paid: 1, link_ok: 1, link_fail: 0, double_pro: 0 });
  const onSite = (key, names) => names.map((name, i) => ({ [key]: name, page_views: 12 - i, arrivals: 8 - i, stayed_30s: 4, to_app: 3, to_store: 1, to_buy: 0 }));
  const inApp = (key, names) => names.map((name, i) => ({ [key]: name, browsers: 9 - i, editor: 6, saw_3d: 4, stayed_3min: 2, pro_screen: 2, buy_tap: 1, paid: 0 }));
  const storeDays = (count) => days(count, (date, i) => ({ date, activeDevices: 1000 - i, listingAcquisitions: 20, listingConversion: 0.2, listingVisitors: 100, lostDevices: 6, lostUsers: 7, newDevices: 9, newUsers: 8, ...(i % 2 ? { ratingAll: 4.6 } : {}) }));
  const storeSales = { unit: 'units of the currency', days: [{ date: day(20), currency: 'EUR', purchases: 1, refunds: 0, charged: 5.99 }, { date: day(22), currency: 'USD', purchases: 2, refunds: 1, charged: 6.99 }], purchasesByCountry: { DE: 1, US: 2 } };
  const vitalDays = (anr28, crash28) => days(28, (date, i) => ({ date, anr: 0.001, anr7: 0.002, anr28, crash: 0.002, crash7: 0.003, crash28, users: 40 + i }));

  const telemetry = {
    window: { from: day(14), to: day(27), last7From: day(21) },
    dailyActive: days(14, (date, i) => ({ date: day(14 + i), android: 30 + i, web: 20 + i, ios: 5 })),
    dailyFirstOpens: days(14, (date, i) => ({ date: day(14 + i), android: 10 + i, web: 12, ios: 2, googleAds: 1 })),
    webSince11Dec: { firstOpens: 400, reachedCheckout: 5 },
    last7: {
      proWallShown: { '3d_exit': 40, direct: 30, 'projects:import': 25, 'keepplan:shown': 3 },
      deleteChoice: { shown: 50, tap: 20, confirm: 15 },
      imports: { ok: 90, fail: 6 },
      newUsers: { android: funnel(200), web: funnel(240), ios: funnel(30) },
      buying: { android: buying(60, 9, 4), web: buying(40, 5, 0), ios: buying(12, 3, 1) },
      billingErrors: { 2: 3, '12:query:t3': 2, '3:other': 1, apple_not_allowed: 1, a_name_this_page_does_not_know: 1 },
      refusedEvents: { detail: 3, name: 1, parse: 2 },
    },
  };
  const visitors = {
    window: { from: day(21), to: day(27), days: 7 },
    collectedSince: day(20),
    tables: {
      totals: [{ site_page_views: 60, arrivals_on_the_site: 40, new_web_app_browsers: 25, crawlers_and_automated: 7 }],
      sources: [{ came_from: 'ref:search.example', arrivals: 20 }, { came_from: 'direct', arrivals: 15 }, { came_from: 'assistant.example', arrivals: 5 }],
      pages: [{ page: '/', page_views: 30, stayed_10s: 20, stayed_1min: 9, to_app: 12, to_store: 3, to_buy_page: 1, pay_tap: 0 }, { page: '/a-topic/', page_views: 30, stayed_10s: 18, stayed_1min: 6, to_app: 9, to_store: 1, to_buy_page: 0, pay_tap: 0 }],
      site_countries: onSite('country', ['DE', 'US', 'ZZ']),
      site_devices: onSite('device', ['desktop/windows', 'mobile/android']),
      site_browsers: onSite('browser', ['chrome', 'safari']),
      site_languages: onSite('language', ['de', 'en']),
      landing: Array.from({ length: 14 }, (_, i) => ({ arrived_on: i ? `/page-${i}/` : '(not recorded)', first_opens: 30 - i, editor: 20, saw_3d: 10, stayed_3min: 5, pro_screen: 4, buy_tap: 1, paid: 0 })),
      app_countries: inApp('country', ['FR', 'IN', 'BR']),
      app_devices: inApp('device', ['desktop/mac', 'tablet/ios']),
      app_browsers: inApp('browser', ['firefox', 'edge']),
      app_languages: inApp('language', ['fr', 'pt']),
      app_time: [{ on_screen_for: 's10', browsers: 20 }, { on_screen_for: 'm1', browsers: 12 }, { on_screen_for: 'm3', browsers: 6 }],
      not_people: [{ kind: 'crawler or script', ids: 7, app_events: 0 }],
    },
    days: days(7, (date, i) => ({ date: day(21 + i), page_views: 5 + i, arrivals: 3 + i, to_app: 2 })),
  };
  const data = {
    days: 30,
    expectedEveryHours: 24,
    generatedAt: `${day(27)}T04:30:00Z`,
    stripe: { unit: 'minor units of the currency', days: [{ date: day(23), currency: 'eur', gross: 599, refunded: 0, fees: 32, net: 567, charges: 1 }, { date: day(25), currency: 'usd', gross: 699, refunded: 699, fees: 0, net: 0, charges: 1 }], chargesByCardCountry: { DE: 1, US: 1 } },
    play: { days: storeDays(27), notes: ['One note from the store report.'], sales: storeSales },
    ads: { currency: 'EUR', unit: 'units of the currency', campaigns: [{ name: 'A campaign', cost: 12.5, conversions: 20 }], days: days(16, (date, i) => ({ date, clicks: 9 + i, conversions: 2, cost: 1.5, impressions: 300 })) },
    search: {
      site: 'site.example', unit: 'clicks and times shown', finalDay: day(25),
      days: days(26, (date, i) => ({ date, clicks: 10 + i, impressions: 900 + i, position: 30.5, aiClicks: 2, aiImpressions: 40 })),
      freshDays: [{ date: day(26), clicks: 9, impressions: 500 }, { date: day(27), clicks: 1, impressions: 60 }],
      total: { clicks: 590, impressions: 24000, position: 30.5 }, before: { clicks: 200, impressions: 9000, position: 35.5 },
      ai: { clicks: 50, impressions: 1000, position: null }, aiBefore: { clicks: 0, impressions: 0, position: null },
      queries: [{ query: 'an example search', clicks: 20, impressions: 900, position: 12.5 }, { query: 'another one', clicks: 0, impressions: 300, position: 44 }],
      pages: [{ page: '/', clicks: 40, impressions: 2000, position: 15.5 }, { page: '/a-topic/', clicks: 1, impressions: 1500, position: 61.2 }],
      chances: [{ page: '/a-topic/', clicks: 1, impressions: 1500, position: 61.2 }],
      countries: [{ country: 'IND', clicks: 10, impressions: 400, position: 20.5 }, { country: 'zzz', clicks: 1, impressions: 30, position: 50 }, { country: 'QQQ', clicks: 0, impressions: 9, position: 70 }],
    },
    vitals: {
      unit: 'share of daily users', limits: { anr: 0.0047, crash: 0.0109 },
      apps: {
        homedesigner: { package: 'app.example.one', days: vitalDays(0.006, 0.004), versions: [], notes: [] },
        battlecrew: { package: 'app.example.two', days: vitalDays(0.001, 0.006), versions: [{ version: '12', date: day(27), anr: 0, crash: 0.001, users: 30 }], notes: ['A note from Google.'] },
      },
    },
    battlecrew: {
      game: {
        unit: 'players', readAt: `${day(27)}T04:29:00Z`, today: day(27),
        test: {
          since: day(18), players: 500, testPhonesLeftOut: 20, neverStartedABattle: 30, day1: { cohort: 400, returned: 100 },
          minutesMedian: 6.5, minutesAvg: 9.5, sessionsAvgFirstDay: 1.5, sawAd: 50, sawAdFirstDay: 30, adsShown: 200, adsRewarded: 10, wonABattle: 300,
          levels: [{ level: 1, started: 450, finished: 350 }, { level: 2, started: 300, finished: 200 }, { level: 3, started: 0, finished: 0 }],
          days: days(9, (date, i) => ({ date: day(18 + i), players: i === 3 ? 12 : 60, day1Cohort: i === 3 ? 12 : 60, day1Returned: 9, day1Final: i < 8, minutesAvg: 8.5, finished1: 40, finished2: 22, adsAvg: 0.5, br: 40, us: 8 })),
          phases: [
            { name: 'Phase 1', from: day(18), until: day(22), players: 252, br: 200, us: 30, day1: { cohort: 252, returned: 45 }, finished1: 168, finished2: 92, minutesAvg: 8.5, adsAvg: 0.5 },
            { name: 'Phase 2', from: day(26), players: 90, br: 80, us: 8, day1: { cohort: 0, returned: 0 }, finished1: 60, finished2: 33, minutesAvg: null, adsAvg: null },
          ],
          countries: [{ country: 'BR', players: 300, day1Cohort: 250, day1Returned: 60, minutesAvg: 7.5 }, { country: 'US', players: 40, day1Cohort: 0, day1Returned: 0, minutesAvg: 3.5 }],
          active: days(9, (date, i) => ({ date: day(18 + i), active: 40 + i, minutesAvg: 3.5, adsAvg: 0.5 })),
        },
        all: { players90d: 3000, new7d: 400, activeToday: 20, active7d: 450 },
        firstVersions: [{ version: '1.2.3', players: 8, day1Cohort: 4, day1Returned: 0 }, { version: '1.2.2', players: 90, day1Cohort: 80, day1Returned: 12 }],
        modes7d: { bridgeRuns: 100, scrambleFlights: 90 },
        purchases: { times: 2, players: 2, players7d: 1 },
      },
      play: { days: storeDays(27), notes: [], sales: storeSales },
    },
    notes: {
      updated: day(27),
      watch: [{ date: day(27), level: 'warn', text: 'One thing to keep an eye on.' }, { date: day(26), level: 'info', text: 'One thing to know.' }],
      publisherTest: { name: 'A publisher', portal: 'https://example.com/portal', status: 'The test is running.', resultsExpected: '2 January 2027', targets: { day1: 0.4, minutesMedian: 12 } },
    },
  };
  // The period on screen (owner.ts ownerPeriod): 24 hours in hours, or days.
  const each = (make) => ({ android: make(3), web: make(2), ios: make(1) });
  const counts = (k) => ({ active: 30 * k, first_opens: 20 * k, pro_screen: 9 * k, buy_tap: 3 * k, buy_error: k, checkout: 2, paid: 1, link_ok: 1, link_fail: 0, double_pro: 0, sales: k, refunded: k === 3 ? 1 : 0 });
  const period = (hours, length) => ({
    window: { hours: hours ? 24 : null, days: length, unit: hours ? 'hour' : 'day', from: `${day(26)}T12:00:00.000Z`, to: `${day(27)}T12:00:00.000Z`, before: { from: `${day(25)}T12:00:00.000Z`, to: `${day(26)}T12:00:00.000Z` }, eventsSince: day(0), siteSince: day(20) },
    newestEventAt: `${day(27)}T11:58:00.000Z`,
    buckets: Array.from({ length: hours ? 24 : length }, (_, i) => ({
      at: new Date(Date.UTC(2026, 10, 27, 12) + i * (hours ? 3_600_000 : 86_400_000)).toISOString(),
      active: each((k) => k + (i % 5)), first_opens: each((k) => k), pro_screen: each(() => i % 3), buy_tap: each(() => 0), sales: each((k) => (i === 4 && k === 2 ? 1 : 0)), google_ads: i % 2,
      site: i < 6 ? null : { page_views: i, arrivals: i - 2, to_app: 1 },
    })),
    now: each(counts), before: each((k) => counts(4 - k)), googleAds: 4, site: { page_views: 90, arrivals: 70, to_app: 30 }, siteBefore: { page_views: 60, arrivals: 50, to_app: 31 },
    salesFrom: { android: true, web: true, ios: true }, newUsers: { android: funnel(60), web: funnel(40), ios: funnel(20) },
    proWallShown: { '3d_exit': 12, direct: 5, 'a:place_nobody_named': 2 }, deleteChoice: { shown: 9, tap: 4, confirm: 3 }, imports: { ok: 20, fail: 2 }, billingErrors: { 2: 3, '12:query:t3': 2 },
    hoursOfWeek: Array.from({ length: 168 }, (_, i) => (i * 7) % 40),
  });
  const full = { period: period(true, 1), generatedAt: `${day(27)}T12:00:00Z`, telemetry, visitors, snapshot: { asOf: `${day(27)}T04:30:05Z`, data } };

  // ---- the same body with things missing ----------------------------------
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const withData = (change) => { const body = clone(full); change(body.snapshot.data, body); return body; };
  const failed = { error: 'the source did not answer' };
  const oldUpload = () => ({ days: 30, generatedAt: data.generatedAt, stripe: clone(data.stripe), play: clone(data.play), ads: clone(data.ads) });
  // Every list empty and every count 0: the first day, before anything happened.
  const emptied = (value) => Array.isArray(value) ? []
    : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, emptied(inner)]))
      : typeof value === 'number' ? 0 : value;

  const bodies = {
    'everything there': full,
    'no upload from the PC yet': { ...clone(full), snapshot: null },
    "the old tool's upload": { ...clone(full), snapshot: { asOf: full.snapshot.asOf, data: oldUpload() } },
    'an upload without a time': { ...clone(full), snapshot: { asOf: '', data: clone(data) } },
    'every source failed on the PC': withData((d) => { for (const key of ['stripe', 'play', 'ads', 'apple', 'search', 'vitals', 'battlecrew', 'notes']) d[key] = failed; }),
    'every source is null': withData((d) => { for (const key of ['stripe', 'play', 'ads', 'apple', 'search', 'vitals', 'battlecrew', 'notes']) d[key] = null; }),
    'both apps failed in the vitals, the game numbers failed': withData((d) => { d.vitals.apps.homedesigner = failed; d.vitals.apps.battlecrew = failed; d.battlecrew.game = failed; }),
    "one app missing in the vitals, the game's store report failed": withData((d) => { delete d.vitals.apps.battlecrew; delete d.vitals.limits; d.battlecrew.play = failed; }),
    'notes without a publisher test, and a test without targets': withData((d) => { d.notes = { watch: [] }; }),
    "an upload without the publisher's phases": withData((d) => { delete d.battlecrew.game.test.phases; }),
    'one phase, just begun': withData((d) => { d.battlecrew.game.test.phases = [{ name: 'Phase 1', from: day(27), players: 0, br: 0, us: 0, day1: { cohort: 0, returned: 0 }, finished1: 0, finished2: 0 }]; }),
    'a publisher test without targets': withData((d) => { d.notes.publisherTest = { name: 'A publisher' }; }),
    // The notes file is written by hand on the PC. Whatever is in it, the page stays.
    'a notes file with one note outside a list': withData((d) => { d.notes = { updated: 7, watch: { level: 'warn', text: 'A note that is not in a list.' }, publisherTest: 'A publisher' }; }),
    'notes whose fields are the wrong kind': withData((d) => {
      d.notes = {
        updated: { when: 'today' },
        watch: [null, 5, 'a bare line', { text: 7 }, { text: '   ' }, [], { text: 'This one is fine.', level: 3, date: {} }],
        publisherTest: { name: {}, portal: ['https://example.com'], status: 4, resultsExpected: null, targets: { day1: '40%', minutesMedian: {} } },
      };
    }),
    'notes that are a line of text': withData((d) => { d.notes = 'see the file on the PC'; }),
    'notes that are a list': withData((d) => { d.notes = [{ level: 'warn', text: 'A list where an object belongs.' }]; }),
    'a publisher test whose targets are a word': withData((d) => { d.notes.publisherTest = { name: 'A publisher', targets: 'high' }; }),
    'ads that paused for some days': withData((d) => { d.ads.days = d.ads.days.filter((_, i) => i % 3 !== 1); }),
    'the game report names one country and leaves the rest in one row': withData((d) => {
      d.battlecrew.game.test.countries = [{ country: 'BR', players: 300, day1Cohort: 250, day1Returned: 60, minutesAvg: 7.5 }, { country: 'other', players: 40 }];
    }),
    'a body from the server before this release': { generatedAt: full.generatedAt, telemetry: { ...clone(telemetry), last7: { proWallShown: { direct: 3 }, deleteChoice: { shown: 5, tap: 2, confirm: 1 }, imports: { ok: 9, fail: 1 } } }, snapshot: { asOf: full.snapshot.asOf, data: oldUpload() } },
    'the server does not send the period yet': (() => { const body = clone(full); delete body.period; return body; })(),
    'a period of 90 days': { ...clone(full), period: period(false, 90) },
    'a period with nothing to compare, and sources it could not read': (() => {
      const body = clone(full);
      Object.assign(body.period, { before: null, site: null, siteBefore: null, newestEventAt: null, salesFrom: { android: false, web: true, ios: false } });
      body.period.window.before = null;
      for (const bucket of body.period.buckets) bucket.site = null;
      return body;
    })(),
    'the visitor tables could not be read': { ...clone(full), visitors: { error: 'no such table: hd_visitors' } },
    'visitor tables with some of them missing': (() => { const body = clone(full); for (const key of ['totals', 'landing', 'app_time', 'site_countries']) delete body.visitors.tables[key]; delete body.visitors.days; return body; })(),
    'nothing has happened yet': emptied(full),
    'figures Google has not filled in': withData((d) => {
      for (const app of Object.values(d.vitals.apps)) for (const row of app.days) Object.assign(row, { anr: null, anr7: null, anr28: null, crash: null, crash7: null, crash28: null, users: null });
      for (const row of d.play.days) delete row.ratingAll;
      for (const row of d.search.days) row.position = null;
      Object.assign(d.search.total, { position: null });
      Object.assign(d.search.before, { clicks: 0, impressions: 0, position: null });
      Object.assign(d.battlecrew.game.test, { minutesMedian: null, minutesAvg: null, sessionsAvgFirstDay: null, day1: { cohort: 0, returned: 0 } });
      for (const row of d.battlecrew.game.test.days) Object.assign(row, { day1Cohort: 0, day1Returned: 0, minutesAvg: null, adsAvg: null });
    }),
  };

  if (process.env.OWNER_RENDER_BODY) bodies['the body in the file given'] = JSON.parse(readFileSync(process.env.OWNER_RENDER_BODY, 'utf8'));

  // ---- draw every tab from every body --------------------------------------
  const warnings = [];
  console.error = (...args) => { warnings.push(args.map(String).join(' ').slice(0, 300)); };
  globalThis.window = { location: { search: '?owner', pathname: '/app/', hash: '' }, history: { replaceState() {} } };
  const sizes = {};
  const texts = {};
  // Every fault is collected, so that one run shows all of them.
  const faults = [];
  const expect = (value, label) => { if (value) checks++; else faults.push(label); };
  const drawings = Object.entries(bodies).flatMap(([name, body]) => [
    [name, body, body.period?.window?.days === 90 ? RANGES[3] : RANGES[0]],
    ...(name === 'everything there' ? RANGES.slice(1).map((r) => [`everything there, ${r.label}`, { ...body, period: period(false, r.days) }, r]) : []),
  ]);
  for (const [name, body, range] of drawings) {
    for (const { id, label } of TABS) {
      const where = `${label} tab, ${name}`;
      window.location.search = `?owner&tab=${id}`;
      warnings.length = 0;
      let html = '';
      try {
        html = renderToString(createElement(OwnerDashboardContent, { dashboard: body, range }));
      } catch (error) {
        faults.push(`${where}: drawing threw: ${String(error?.stack ?? error).split('\n').slice(0, 2).join(' ')}`);
        (sizes[id] ??= []).push(0);
        continue;
      }
      expect(warnings.length === 0, `${where}: React warned: ${warnings[0]}`);
      expect(html.includes(`aria-labelledby="od-tab-${id}"`) && html.includes(`id="od-tab-${id}" class="od-tab" aria-selected="true"`), `${where}: the tab asked for is not the open one`);
      const panel = html.slice(html.indexOf('role="tabpanel"'));
      const text = panel.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
      expect(text.length > 80, `${where}: next to nothing is written on the page (${text.length} characters)`);
      const wrong = panel.match(/NaN|undefined|Infinity|\[object Object\]|\bnull\b/);
      expect(!wrong, `${where}: "${wrong?.[0]}" is drawn: …${panel.slice(Math.max(0, (wrong?.index ?? 0) - 160), (wrong?.index ?? 0) + 40)}`);
      (sizes[id] ??= []).push(text.length);
      (texts[name] ??= {})[id] = text.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    }
  }
  assert.equal(faults.length, 0, `${faults.length} faults:\n${faults.join('\n')}`);

  // ---- what a few of these bodies must say, and must not ---------------------
  const said = (name, tab) => texts[name][tab];
  check(said('everything there', 'today').includes('Keep an eye on this.') || said('everything there', 'today').includes('Team note'), 'Today: the team notes of a good file are on the page');
  for (const name of ['a notes file with one note outside a list', 'notes that are a line of text', 'notes that are a list']) {
    check(!/not in a list|see the file|where an object belongs/.test(said(name, 'today')) && !said(name, 'today').includes('Also kept by the team'), `Today, ${name}: nothing of it is shown`);
    check(said(name, 'battlecrew').includes('Publisher test') && said(name, 'battlecrew').includes("come from the team's notes file"), `Battle Crew, ${name}: the publisher card says where its text would come from`);
  }
  check(said('notes whose fields are the wrong kind', 'today').includes('This one is fine.') && !said('notes whose fields are the wrong kind', 'today').includes('a bare line'),
    'Today: of a notes list with slips in it, the readable note is kept and nothing else');
  check(!said('notes whose fields are the wrong kind', 'battlecrew').includes('Open their portal') && !said('notes whose fields are the wrong kind', 'battlecrew').includes('40%'),
    'Battle Crew: a portal that is not a link and targets that are not numbers are left out');
  // 16 days of ads, every third one switched off: the newest 7 days WITH spend are 7 * 1.5 = 10.50 and 7 * 2 = 14
  // installs, 0.75 each. (The last 7 calendar days hold only 5 of them.)
  for (const name of ['everything there', 'ads that paused for some days']) {
    check(/Google Ads, newest 7 days with spend €10\.50 14 installs · €0\.75 each/.test(said(name, 'sales')), `Sales & ads, ${name}: the ads tile adds up the newest seven days that have spend (${/Google Ads, newest 7 days with spend.{0,60}/.exec(said(name, 'sales'))?.[0]})`);
  }
  const phased = said('everything there', 'battlecrew');
  check(phased.includes('New players in Phase 2 90') && phased.includes('No next day is over yet · Phase 1: 17.9%') && phased.includes('60 of 90 · Phase 1: 67%') && phased.includes('Phase by phase') && phased.includes('The whole test, all phases'),
    `Battle Crew: the newest phase by itself, beside the one before (${/New players in Phase 2.{0,420}/.exec(phased)?.[0]})`);
  check(!said("an upload without the publisher's phases", 'battlecrew').includes('Phase') && said("an upload without the publisher's phases", 'battlecrew').includes('New players per day'), 'Battle Crew: an older upload without phases is drawn as before');
  const rest = said('the game report names one country and leaves the rest in one row', 'battlecrew');
  check(/Other countries 40 (?!·)/.test(rest) && rest.includes('how many of them came back is not in it'), `Battle Crew: the row for everybody else has players only (${/Other countries.{0,30}/.exec(rest)?.[0]})`);
  check(said('everything there', 'visitors').includes('Who uses the web app') && said('everything there', 'visitors').includes('new or returning'), 'Visitors: the who-tables say whom they count');
  check(said('everything there', 'usage').includes('The check that ties a payment to the account failed') && said('everything there', 'usage').includes('by itself it does not say that somebody paid'),
    'App usage: the purchase-check row is named for what it is');
  check(/Clicks from Google, newest full day 35 /.test(said('everything there', 'today')) && !/newest full day 35/.test(said('every source is null', 'today')), 'Overview: the uploaded figures are drawn when they are there');
  // The time filter, the live mark and the dates of everything that is not live.
  const now24 = said('everything there', 'today');
  check(/People in the app 180 /.test(now24) && now24.includes('the 24 h before') && now24.includes('Live'), `Overview: the period's own figure with its comparison (${/People in the app.{0,60}/.exec(now24)?.[0]})`);
  check(now24.includes('How fresh each number is') && now24.includes('counted up to') && /Up to \S+ \S+/.test(now24), 'Overview: how old each number is');
  check(said('the server does not send the period yet', 'today').includes('one release behind') && said('the server does not send the period yet', 'usage').includes('Active users per day'), 'an older server: said, and the old charts stay');
  check(!/the 24 h before/.test(said('a period with nothing to compare, and sources it could not read', 'today').replace(/newest.*/, '')) && said('a period with nothing to compare, and sources it could not read', 'today').includes('Android and iPhone could not be read'),
    'nothing to compare: no comparison, and a source that could not be read is named');
  check(said('everything there, 7 days', 'search').includes('newest 7 days') && said('everything there', 'search').includes('no last-24-hours figure'), 'Search: the period in finished days, and why there is no last 24 hours');
  check(said('everything there', 'usage').includes('Leaving 3D') && said('everything there', 'usage').includes('a:place_nobody_named'), 'App usage: codes in plain words, an unknown one as it is');
  // A full body draws far more than an empty one, on every tab: the data does reach the page.
  const drawn = drawings.map(([name]) => name);
  for (const { id, label } of TABS) {
    const fullSize = sizes[id][drawn.indexOf('everything there')];
    const bareSize = sizes[id][drawn.indexOf('every source is null')];
    if (id !== 'visitors' && id !== 'usage' && id !== 'today') check(fullSize > bareSize * 1.5, `${label} tab: the upload's figures are drawn (${fullSize} against ${bareSize} characters without them)`);
  }
  const visitorsFull = sizes.visitors[drawn.indexOf('everything there')];
  check(visitorsFull > sizes.visitors[drawn.indexOf('the visitor tables could not be read')] * 1.5, 'Visitors tab: the tables are drawn');
  console.error = realError;
  console.log(`owner render: ${checks} checks passed (${drawn.length} drawings on ${TABS.length} tabs)`);
} finally {
  console.error = realError;
  rmSync(dir, { recursive: true, force: true });
}
