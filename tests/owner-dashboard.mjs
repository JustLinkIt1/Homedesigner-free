// Owner dashboard routes (workers/design-sync/src/owner.ts) against the real
// hd_events migration in SQLite, with real signed Google-style ID tokens from a
// local key pair standing in for Google's JWKS.
//
//   node tests/owner-dashboard.mjs
import assert from 'node:assert/strict';
import { removeAtExit } from './temp-dir.mjs';
import { createHmac } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import ts from 'typescript';

const dir = mkdtempSync(join(process.cwd(), 'workers/design-sync/.owner-'));
removeAtExit(dir);
let checks = 0;
const check = (value, label) => { assert.ok(value, label); checks++; };
const transpile = (name) => {
  const src = readFileSync(`workers/design-sync/src/${name}.ts`, 'utf8').replace(/from '\.\/(\w[\w-]*)'/g, "from './$1.mjs'");
  writeFileSync(join(dir, `${name}.mjs`), ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText);
};
try {
  transpile('stripe');
  transpile('visitor-report');
  transpile('design-chat-limits');
  transpile('owner');
  transpile('owner-ask');
  const owner = await import(pathToFileURL(join(dir, 'owner.mjs')).href);
  const ownerAskMod = await import(pathToFileURL(join(dir, 'owner-ask.mjs')).href);
  // jose resolves from workers/design-sync/node_modules, the same copy the Worker bundles.
  const { generateKeyPair, SignJWT, jwtVerify } = await import(pathToFileURL(join(process.cwd(), 'workers/design-sync/node_modules/jose/dist/webapi/index.js')).href);

  const AUD = 'test-client.apps.googleusercontent.com';
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const { privateKey: strangerKey } = await generateKeyPair('RS256');
  const token = (claims, key = privateKey) => new SignJWT(claims).setProtectedHeader({ alg: 'RS256' })
    .setIssuer('https://accounts.google.com').setAudience(AUD).setSubject('1234567890').setIssuedAt().setExpirationTime('1h').sign(key);
  // Mirrors index.ts authenticate(), with the local public key instead of Google's JWKS.
  const authenticate = async (request) => {
    const header = request.headers.get('Authorization') ?? '';
    if (!header.startsWith('Bearer ')) throw new Error('Unauthorized');
    const { payload } = await jwtVerify(header.slice(7), publicKey, { audience: AUD, issuer: ['https://accounts.google.com', 'accounts.google.com'] });
    if (!payload.sub) throw new Error('Unauthorized');
    return { subject: payload.sub, email: typeof payload.email === 'string' ? payload.email : null, emailVerified: payload.email_verified === true };
  };

  const sql = new DatabaseSync(':memory:');
  sql.exec(readFileSync('workers/design-sync/migrations/0010_hd_events.sql', 'utf8'));
  /** Every statement the owner code runs, with its bound values (checked against the preview tool's guard at the end). */
  const sent = [];
  const db = {
    prepare(query) {
      const stmt = sql.prepare(query);
      const bound = (args) => ({
        first: async () => { sent.push({ query, args }); return stmt.get(...args) ?? null; },
        all: async () => { sent.push({ query, args }); return { results: stmt.all(...args) }; },
      });
      return { bind: (...args) => bound(args), ...bound([]) };
    },
  };
  const store = new Map();
  const bucket = {
    async get(key) { return store.has(key) ? { text: async () => store.get(key) } : null; },
    async put(key, value) { store.set(key, value); },
  };

  const NOW = Date.UTC(2026, 11, 16, 12);
  const DAY = 86_400_000;
  const today = Math.floor(NOW / DAY);
  const ins = sql.prepare('INSERT INTO hd_events (install, event, detail, app_version, source, day, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const add = (n, event, detail, source, at) => ins.run(id(n), event, detail, '1.23.10', source, Math.floor(at / DAY), at);
  add(1, 'app_first_open', null, 'google-play', NOW - 1000);
  add(1, 'pro_wall_shown', 'projects:new', 'google-play', NOW - 900);
  add(2, 'app_first_open', null, 'google-ads:campaign1', NOW - 800);
  add(3, 'app_first_open', null, 'web', NOW - 700);
  add(3, 'pro_checkout', 'checkout_open', 'web', NOW - 600);
  add(4, 'app_first_open', null, 'website:hero', NOW - DAY);
  add(5, 'editor_opened', null, 'ios', NOW - 2 * DAY);
  add(6, 'app_first_open', null, 'seo:blog', Date.UTC(2026, 11, 10, 12)); // before the web funnel window
  add(7, 'editor_opened', null, 'google-play', NOW - 20 * DAY); // outside 14 days
  add(8, 'app_first_open', null, 'web-dev', NOW - 650); // local development: never counted
  add(1, 'pro_wall_action', 'delete_shown:projects:new', 'google-play', NOW - 500);
  add(1, 'pro_wall_action', 'delete_tap:projects:new', 'google-play', NOW - 400);
  add(1, 'pro_wall_action', 'delete_confirm:projects:import', 'google-play', NOW - 300);
  add(1, 'pro_wall_action', 'buy_tap', 'google-play', NOW - 300);
  add(2, 'import_result', 'ok', 'google-play', NOW - 200);
  add(2, 'import_result', 'fail_heic', 'google-play', NOW - 100);
  add(2, 'import_result', 'fail', 'google-play', NOW - 10 * DAY); // outside 7 days

  const OWNER = 'Owner@Example.com';
  const OWNER_EMAILS = ' someone@else.org , owner@example.com ';
  const dash = (headers = {}, ...emails) => owner.ownerDashboard(
    new Request('https://x/v1/owner/dashboard', { headers }), { authenticate, ownerEmails: emails.length ? emails[0] : OWNER_EMAILS, db, bucket, now: NOW });
  const bearer = async (claims, key) => ({ Authorization: `Bearer ${await token(claims, key)}` });

  // --- Dashboard: default deny.
  check(await dash() === null, '(a) no token: not found');
  check(await dash({ Authorization: 'Bearer nonsense' }) === null, 'garbage token: not found');
  check(await dash(await bearer({ email: 'stranger@example.com', email_verified: true })) === null, '(b) valid token, email not in OWNER_EMAILS: not found');
  check(await dash(await bearer({ email: OWNER, email_verified: false })) === null, '(c) owner email, email_verified false: not found');
  check(await dash(await bearer({ email: OWNER, email_verified: 'true' })) === null, 'email_verified as a string: not found');
  check(await dash(await bearer({ email: OWNER })) === null, 'email_verified missing: not found');
  check(await dash(await bearer({ email: OWNER, email_verified: true }, strangerKey)) === null, 'owner claims signed by another key: not found');
  check(await dash(await bearer({ email: OWNER, email_verified: true }), undefined) === null, 'OWNER_EMAILS unset: nobody');
  check(await dash(await bearer({ email: OWNER, email_verified: true }), '  ') === null, 'OWNER_EMAILS empty: nobody');
  check(await dash(await bearer({ email: 'owner@example.com.evil', email_verified: true })) === null, 'suffixed email: not found');
  check(!owner.isOwner({ email: '', emailVerified: true }, ','), 'empty email never matches an empty list entry');

  // --- Dashboard: the verified owner.
  let body = await dash(await bearer({ email: OWNER, email_verified: true }));
  check(body && typeof body === 'object', 'verified owner: 200 body');
  const t = body.telemetry;
  check(t.dailyActive.length === 14 && t.dailyFirstOpens.length === 14, '14 UTC days');
  const last = t.dailyActive[13];
  check(last.date === '2026-12-16' && last.android === 2 && last.web === 1 && last.ios === 0, 'today actives split android/web/ios');
  check(t.dailyActive[11].ios === 1 && t.dailyActive.reduce((s, d) => s + d.android + d.web + d.ios, 0) === 7, 'iPhone counted, 20-day-old row excluded');
  const fo = t.dailyFirstOpens[13];
  check(fo.android === 2 && fo.web === 1 && fo.googleAds === 1, 'first opens by platform with google-ads count');
  check(t.webSince11Dec.firstOpens === 1 && t.webSince11Dec.reachedCheckout === 1, 'web first opens since 11 Dec and checkout openers');
  const yesterday = t.dailyFirstOpens[12];
  check(yesterday.android === 1 && yesterday.web === 0, "a 'website:*' source is an Android install from a site link, not a web user");
  check(t.last7.proWallShown['projects:new'] === 1, 'pro walls by detail');
  check(t.last7.deleteChoice.shown === 1 && t.last7.deleteChoice.tap === 1 && t.last7.deleteChoice.confirm === 1, 'delete shown/tap/confirm');
  check(t.last7.imports.ok === 1 && t.last7.imports.fail === 1, 'imports ok/fail, last 7 days only');
  check(body.snapshot === null, 'no snapshot yet');

  // --- New devices' funnel and the buying steps. Every count is worked out by hand from the rows above.
  const nu = t.last7.newUsers;
  check(nu.android.first_opens === 4 && nu.android.pro_screen === 1 && nu.android.buy_tap === 1 && nu.android.editor === 0 && nu.android.paid === 0,
    'new Android devices of the last 7 days (two from the website\'s links) and how far they got');
  check(nu.web.first_opens === 1 && nu.web.checkout === 1 && nu.web.buy_tap === 0 && nu.ios.first_opens === 0,
    'new web devices; an iPhone without a first open is not a new device; local development left out');
  const buying = t.last7.buying;
  check(buying.android.pro_screen === 1 && buying.android.buy_tap === 1 && buying.android.buy_error === 0
    && buying.web.checkout === 1 && buying.web.paid === 0 && buying.web.pro_screen === 0 && buying.ios.pro_screen === 0, 'buying steps of the last 7 days by platform');
  check(JSON.stringify(t.last7.billingErrors) === '{}', 'no failed buy attempts yet');
  // The refusals table and the visitor tables came with later migrations: without them the page still loads.
  check(t.last7.refusedEvents === null, 'no refusals table: null, not an error');
  check(typeof body.visitors.error === 'string' && /not in the database yet/.test(body.visitors.error), 'no visitor tables: the dashboard still answers, and says so');

  // --- Snapshot upload.
  const SECRET = 'x'.repeat(40);
  const sign = (tsS, raw, secret = SECRET) => createHmac('sha256', secret).update(`${tsS}.${raw}`).digest('hex');
  const nowS = Math.floor(NOW / 1000);
  const upload = (raw, headers, secret = SECRET) => owner.ownerSnapshotUpload(
    new Request('https://x/v1/owner/snapshot', { method: 'POST', body: raw, headers }), { secret, bucket, now: NOW });
  // What the PC tool sends since the search, app health and game sources were added (key names as the tool writes them).
  const snapNew = JSON.stringify({
    generatedAt: '2026-12-16T11:00:00Z', days: 30, expectedEveryHours: 24,
    play: { days: [{ date: '2026-12-15', newDevices: 12, lostDevices: 3, activeDevices: 2200, ratingDay: 5, ratingAll: 4.612 }] },
    search: { site: 'homedesignerapp.com', finalDay: '2026-12-14', days: [{ date: '2026-12-14', clicks: 7, impressions: 500, position: 30.5, aiClicks: 1, aiImpressions: 20 }],
      freshDays: [], total: { clicks: 100, impressions: 9000, position: 30.5 }, before: { clicks: 50, impressions: 4000, position: 35.5 }, ai: { clicks: 10, impressions: 300, position: null },
      aiBefore: { clicks: 2, impressions: 100, position: null }, queries: [{ query: 'an example search', clicks: 20, impressions: 900, position: 12.5 }],
      pages: [{ page: '/', clicks: 40, impressions: 2000, position: 15.5 }], chances: [], countries: [{ country: 'IND', clicks: 10, impressions: 400, position: 20.5 }] },
    vitals: { limits: { anr: 0.0047, crash: 0.0109 }, apps: { homedesigner: { package: 'com.homedesigner.app', days: [{ date: '2026-12-14', anr: 0, anr7: 0, anr28: 0.003, crash: 0, crash7: 0, crash28: 0.004, users: 100 }], versions: [], notes: [] },
      battlecrew: { error: 'anrRateMetricSet answered 500' } } },
    battlecrew: { game: { readAt: '2026-12-16T10:59:00Z', today: '2026-12-16', test: { since: '2026-12-10', players: 500, testPhonesLeftOut: 20, neverStartedABattle: 30, day1: { cohort: 400, returned: 100 },
      minutesMedian: 6.5, minutesAvg: 9.5, sawAd: 50, adsShown: 200, adsRewarded: 10, wonABattle: 300, levels: [{ level: 1, started: 450, finished: 350 }],
      days: [{ date: '2026-12-15', players: 30, day1Cohort: 30, day1Returned: 0, day1Final: false, minutesAvg: 2.5, finished1: 12, finished2: 6, adsAvg: 0, br: 15, us: 7 }],
      countries: [{ country: 'BR', players: 300, day1Cohort: 250, day1Returned: 60, minutesAvg: 7.5 }], active: [{ date: '2026-12-15', active: 40, minutesAvg: 3.5, adsAvg: 0.5 }] },
      all: { players90d: 3000, new7d: 400, activeToday: 20, active7d: 450 }, firstVersions: [{ version: '1.2.3', players: 8, day1Cohort: 4, day1Returned: 0 }],
      modes7d: { bridgeRuns: 100, scrambleFlights: 90 }, purchases: { times: 2, players: 2, players7d: 1 } }, play: { days: [], sales: { days: [] }, notes: [] } },
    notes: { updated: '2026-12-16', watch: [{ date: '2026-12-16', level: 'info', text: 'One line the team keeps for the owner.' }],
      publisherTest: { name: 'A publisher', portal: 'https://example.com/portal', status: 'running', targets: { day1: 0.4, minutesMedian: 12 } } },
  });
  const snap = JSON.stringify({ stripe: { days: [{ date: '2026-12-15', currency: 'usd', gross: 1299, fees: 68, net: 1231, charges: 1 }], byCardCountry: { US: 1 } }, play: { days: [{ date: '2026-12-15', newDevices: 12, lostDevices: 3 }] }, ads: null });
  const good = (raw = snap, tsS = nowS) => ({ 'x-owner-ts': String(tsS), 'x-owner-signature': sign(tsS, raw) });

  check(await upload(snap, {}) === false, 'missing signature: not found');
  check(await upload(snap, { 'x-owner-ts': String(nowS), 'x-owner-signature': 'ab'.repeat(32) }) === false, 'bad signature: not found');
  check(await upload(snap, { 'x-owner-ts': String(nowS), 'x-owner-signature': sign(nowS, snap, 'y'.repeat(40)) }) === false, 'signed with another secret: not found');
  check(await upload(snap, { 'x-owner-ts': String(nowS + 1), 'x-owner-signature': sign(nowS, snap) }) === false, 'ts not covered by the MAC: not found');
  check(await upload(snap + ' ', good(snap)) === false, 'body changed after signing: not found');
  check(await upload(snap, good(snap, nowS - 601)) === false, 'stale ts (>10 min): not found');
  check(await upload(snap, good(snap, nowS + 601)) === false, 'future ts (>10 min): not found');
  check(await upload(snap, good(), '') === false, 'secret unset: not found');
  check(await upload(snap, good(snap), 'short') === false, 'short secret: not found');
  const big = JSON.stringify({ pad: 'z'.repeat(70 * 1024) });
  check(await upload(big, good(big)) === false, 'over 64 KB: not found');
  check(await upload('[1,2]', good('[1,2]')) === false, 'array body: not found');
  check(await upload('{nope', good('{nope')) === false, 'invalid JSON: not found');
  const leaky = JSON.stringify({ play: { recentOrders: [{ orderId: 'GPA.1' }] } });
  check(await upload(leaky, good(leaky)) === false, 'order/buyer-looking keys refused');
  check(store.size === 0, 'nothing stored by any refused upload');
  check(await upload(snapNew, { 'x-owner-ts': String(nowS), 'x-owner-signature': sign(nowS, snapNew) }) === true, 'the search, app health, game and notes blocks pass the key rules');
  for (const key of ['installs', 'newInstalls', 'orders', 'buyerCountry', 'customer']) {
    const bad = JSON.stringify({ battlecrew: { game: { test: { days: [{ [key]: 1 }] } } } });
    check(await upload(bad, { 'x-owner-ts': String(nowS), 'x-owner-signature': sign(nowS, bad) }) === false, `a key named ${key} is refused wherever it sits`);
  }
  store.clear();

  check(await upload(snap, good()) === true, 'good signature: stored');
  check(await upload(snap, good(snap, nowS - 590)) === true, 'ts within 10 min: stored');
  body = await dash(await bearer({ email: OWNER, email_verified: true }));
  check(body.snapshot && body.snapshot.asOf === new Date((nowS - 590) * 1000).toISOString(), 'dashboard returns the snapshot with asOf');
  check(body.snapshot.data.stripe.days[0].net === 1231 && body.snapshot.data.ads === null, 'snapshot data round-trips');

  // --- Website visitors, failed buy attempts and refused events, once their tables exist.
  for (const m of ['0014_event_refusals', '0018_hd_events_landing_path', '0020_site_visitors']) sql.exec(readFileSync(`workers/design-sync/migrations/${m}.sql`, 'utf8'));
  const LATER = Date.UTC(2026, 11, 29, 12); // two days after the visitor tables started to fill
  const D2 = Math.floor(LATER / DAY);
  const who = sql.prepare('INSERT INTO hd_visitors (install, day, created_at, country, device, os, browser, lang, auto, kept) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const siteIns = sql.prepare('INSERT INTO hd_site_events (install, event, detail, path, day, created_at) VALUES (?, ?, ?, ?, ?, ?)');
  const visit = (n, kept, country, device, os, browser, lang, day) => who.run(id(n), day, day * DAY + 1000, country, device, os, browser, lang, 0, kept);
  const siteEv = (n, event, detail, path, day) => siteIns.run(id(n), event, detail, path, day, day * DAY + 2000);
  visit(20, 0, 'BR', 'mobile', 'android', 'chrome', 'pt', D2); // a page view that came from Google and went on to the app
  siteEv(20, 'site_view', 'ref:google.com', '/room-planner/', D2);
  siteEv(20, 'site_stay', 's10', '/room-planner/', D2);
  siteEv(20, 'site_cta', 'app', '/room-planner/', D2);
  visit(21, 0, 'DE', 'desktop', 'windows', 'firefox', 'de', D2 - 1); // a move between our own pages, then the checkout button
  siteEv(21, 'site_view', 'in', '/buy/', D2 - 1);
  siteEv(21, 'site_cta', 'pay', '/buy/', D2 - 1);
  visit(22, 0, 'US', 'bot', 'other', 'other', 'en', D2); // a crawler
  siteEv(22, 'site_view', 'direct', '/', D2);
  visit(23, 0, 'FR', 'desktop', 'macos', 'safari', 'fr', D2 - 5); // five days ago
  siteEv(23, 'site_view', 'direct', '/', D2 - 5);
  visit(24, 1, 'FR', 'desktop', 'macos', 'safari', 'fr', D2); // a web app browser: arrived, drew, paid, and the payment could not be tied to the account
  sql.prepare('INSERT INTO hd_events (install, event, detail, app_version, source, landing_path, day, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id(24), 'app_first_open', 'ref:google.com', '1.23.19', 'web', '/room-planner/', D2, LATER - 5000);
  add(24, 'editor_opened', null, 'web', LATER - 4000);
  add(24, 'pro_checkout', 'paid', 'web', LATER - 2500);
  add(24, 'pro_checkout', 'link_fail', 'web', LATER - 2000);
  siteEv(24, 'session_time', 's10', null, D2);
  siteEv(24, 'session_time', 'm1', null, D2);
  add(30, 'pro_wall_action', 'buy_tap:projects:new', 'google-play', LATER - 3500); // two Android devices whose buy attempt failed
  add(30, 'pro_wall_action', 'billing_error:3:blocked', 'google-play', LATER - 3400);
  add(30, 'pro_wall_action', 'billing_error:3:blocked', 'google-play', LATER - 3300);
  add(31, 'pro_wall_action', 'billing_error:12', 'google-play', LATER - 3000);
  const refuse = sql.prepare('INSERT INTO hd_event_refusals (day, reason, n) VALUES (?, ?, ?)');
  refuse.run(D2, 'name', 3);
  refuse.run(D2 - 1, 'cap', 2);
  refuse.run(D2 - 10, 'name', 50); // older than 7 days
  const dashAt = async (query = '') => owner.ownerDashboard(
    new Request(`https://x/v1/owner/dashboard${query}`, { headers: await bearer({ email: OWNER, email_verified: true }) }),
    { authenticate, ownerEmails: OWNER_EMAILS, db, bucket, now: LATER });
  body = await dashAt('?days=3');
  const v = body.visitors;
  check(v.window.from === '2026-12-27' && v.window.to === '2026-12-29' && v.window.days === 3 && v.collectedSince === '2026-12-27', '?days=3: the last three UTC days, today included');
  check(JSON.stringify(v.tables.totals) === '[{"site_page_views":2,"arrivals_on_the_site":1,"new_web_app_browsers":1,"crawlers_and_automated":1}]', 'visitors: people only, the period only');
  check(JSON.stringify(v.days) === JSON.stringify([
    { date: '2026-12-27', page_views: 0, arrivals: 0, to_app: 0 },
    { date: '2026-12-28', page_views: 1, arrivals: 0, to_app: 0 },
    { date: '2026-12-29', page_views: 1, arrivals: 1, to_app: 1 },
  ]), 'visitors: page views per day, a day without any included');
  check(JSON.stringify(v.tables.sources) === '[{"came_from":"ref:google.com","arrivals":1}]', 'visitors: where arrivals came from, without moves between our own pages');
  const page = (path) => v.tables.pages.find((r) => r.page === path) ?? {};
  check(v.tables.pages.length === 2 && page('/room-planner/').to_app === 1 && page('/room-planner/').stayed_10s === 1 && page('/buy/').pay_tap === 1 && page('/buy/').to_app === 0,
    'visitors: pages with time on the page and taps; the crawler\'s page is not there');
  check(JSON.stringify(v.tables.landing) === '[{"arrived_on":"/room-planner/","first_opens":1,"editor":1,"saw_3d":0,"stayed_3min":0,"pro_screen":0,"buy_tap":0,"paid":1}]', 'visitors: what web app browsers did, by the page they arrived on');
  check(JSON.stringify(v.tables.app_time) === '[{"on_screen_for":"s10","browsers":1},{"on_screen_for":"m1","browsers":1}]', 'visitors: time in the web app');
  check(JSON.stringify(v.tables.not_people) === '[{"kind":"crawler or script","ids":1,"app_events":0}]', 'visitors: who was left out');
  check(!('site_days' in v.tables) && Object.keys(v.tables).length === 14, 'visitors: fourteen tables; the per-day one became the series');
  const wide = await dashAt();
  check(wide.visitors.window.days === 7 && wide.visitors.tables.totals[0].site_page_views === 3 && wide.visitors.days.length === 3,
    'no ?days: 7 days (the page view of five days ago is in), and the series starts on the day collection began');
  const span = async (query) => (await dashAt(query)).visitors.window.days;
  check(await span('?days=0') === 7 && await span('?days=abc') === 7 && await span('?days=-3') === 7 && await span('?days=500') === 90 && await span('?days=2.9') === 2,
    '?days is held to 1..90 whole days; anything else is the default');
  const week = body.telemetry.last7;
  check(week.billingErrors['3:blocked'] === 2 && week.billingErrors['12'] === 1 && Object.keys(week.billingErrors).length === 2, 'failed Android buy attempts by Google\'s code');
  check(week.buying.android.buy_error === 2 && week.buying.android.buy_tap === 1 && week.buying.android.pro_screen === 0, 'buying: devices with a failed attempt, devices that tapped Buy');
  check(week.buying.web.paid === 1 && week.buying.web.link_fail === 1 && week.buying.web.link_ok === 0 && week.buying.web.double_pro === 0, 'buying on the web: a payment that could not be tied to the account shows');
  check(week.newUsers.web.first_opens === 1 && week.newUsers.web.editor === 1 && week.newUsers.web.paid === 1 && week.newUsers.android.first_opens === 0, 'new devices: the 16 Dec rows are older than 7 days by now');
  check(week.refusedEvents.name === 3 && week.refusedEvents.cap === 2 && Object.keys(week.refusedEvents).length === 2, 'refused event batches of the last 7 days, by reason');
  const down = await owner.ownerVisitors({ prepare() { throw new Error('D1 is down'); } }, LATER, 7);
  check(down.error === 'The visitor tables could not be read.', 'visitors: a failed read is an error value, never an exception (an exception would turn the page into a 404)');
  check((await owner.ownerVisitors(db, LATER, Number.NaN)).window.days === 7, 'visitors: a period that is not a number is the default');

  // --- Payload: no install/email/order field anywhere in the response.
  const keys = [];
  const walk = (v) => { if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { keys.push(k); walk(x); } };
  walk(body);
  check(keys.length > 150 && !keys.some((k) => /install|email|order/i.test(k)), 'no install/email/order field in the response, visitor tables included');
  check(!JSON.stringify(body).includes('00000000-0000-4000'), 'no install id value in the response');
  check(!JSON.stringify(body).toLowerCase().includes('owner@example.com'), 'no email value in the response');

  // --- Wiring in index.ts: matched before authenticate(), one 404 for every failure.
  const index = readFileSync('workers/design-sync/src/index.ts', 'utf8');
  const route = index.indexOf("url.pathname === '/v1/owner/dashboard' || url.pathname === '/v1/owner/snapshot'");
  const gate = index.indexOf('const identity = await authenticate(request, env);');
  check(route > 0 && route < gate, 'owner routes sit before the authenticated block');
  const block = index.slice(route, index.indexOf('// A shared plan is opened', route));
  check(block.includes("const notFound = () => json(request, { error: 'Not found' }, 404);"), 'same 404 body as an unknown route');
  check(!/\b40[13]\b|429|503|Unauthorized|Forbidden/.test(block.replace(/404/g, '')), 'no other status or auth hint from the owner routes');
  check(index.includes("return json(request, { error: 'Not found' }, 404);"), 'unknown-route 404 unchanged');

  // --- Ask: same gate, the dashboard reaches Claude, input limits.
  const askCalls = [];
  const fakeAsk = async (system, messages) => { askCalls.push({ system, messages }); return 'Raise nothing yet.'; };
  const ask = async (headers, payload, opts = {}) => ownerAskMod.ownerAsk(
    new Request('https://x/v1/owner/ask', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: typeof payload === 'string' ? payload : JSON.stringify(payload) }),
    { authenticate, ownerEmails: OWNER_EMAILS, db, bucket, now: NOW, ask: fakeAsk, ...opts });
  const ownerHeaders = await bearer({ email: OWNER, email_verified: true });
  check(await ask({}, { question: 'hi' }) === null, 'ask: no token is not found');
  check(await ask(await bearer({ email: 'stranger@example.com', email_verified: true }), { question: 'hi' }) === null, 'ask: stranger is not found');
  check(await ask(await bearer({ email: OWNER, email_verified: false }), { question: 'hi' }) === null, 'ask: unverified owner email is not found');
  check(askCalls.length === 0, 'ask: Claude is never called for a non-owner');
  let ar = await ask(ownerHeaders, { question: '  How are ads doing?  ', history: [
    { role: 'assistant', text: 'dropped: a conversation starts with the owner' },
    { role: 'user', text: 'First question' }, { role: 'assistant', text: 'First answer' },
    { role: 'user', text: 'dropped: unanswered' }, { role: 'robot', text: 'dropped: bad role' },
  ] });
  check(ar.status === 200 && ar.body.answer === 'Raise nothing yet.', 'ask: owner gets the answer');
  const call = askCalls[0];
  check(call.messages.map((m) => m.role).join() === 'user,assistant,user' && call.messages[2].text === 'How are ads doing?', 'ask: history cleaned, alternating, question last');
  check(call.system.includes('"dailyActive"') && call.system.includes('HomeDesigner') && call.system.includes('2026-12-16'), 'ask: dashboard data and date in the system prompt');
  check(call.system.includes('"visitors"') && call.system.includes('PAGE VIEWS, never people') && call.system.includes('snapshot.vitals') && call.system.includes('snapshot.battlecrew'),
    'ask: the visitor tables reach Claude, and the brief says how to read the new blocks');
  check(!/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-/.test(call.system), 'ask: no install id reaches Claude');
  ar = await ask(ownerHeaders, { question: 'x'.repeat(2001) });
  check(ar.status === 400 && askCalls.length === 1, 'ask: over-long question refused before Claude');
  ar = await ask(ownerHeaders, { question: '   ' });
  check(ar.status === 400, 'ask: empty question refused');
  ar = await ask(ownerHeaders, 'not json');
  check(ar.status === 400, 'ask: bad body refused');
  ar = await ask(ownerHeaders, { question: 'x', history: [{ role: 'user', text: 'y'.repeat(60_000) }] });
  check(ar.status === 413, 'ask: oversized body refused');
  ar = await ask(ownerHeaders, { question: 'hi' }, { ask: null });
  check(ar.status === 503, 'ask: no Claude key is a clear 503 for the owner');
  ar = await ask(ownerHeaders, { question: 'hi' }, { ask: async () => { throw new Error('Claude is busy right now.'); } });
  check(ar.status === 502 && ar.body.error === 'Claude is busy right now.', 'ask: Claude failure message reaches the owner');
  // The visitor period on screen goes with the question, so the answer reads the tables the owner sees.
  const askedWindow = async (days) => {
    const answer = await ask(ownerHeaders, days === undefined ? { question: 'Who visited?' } : { question: 'Who visited?', days });
    const found = /"visitors":\{"window":(\{[^}]*\})/.exec(askCalls[askCalls.length - 1].system);
    return answer.status === 200 && found ? JSON.parse(found[1]) : null;
  };
  check(JSON.stringify(await askedWindow(3)) === '{"from":"2026-12-14","to":"2026-12-16","days":3}', 'ask: days 3 gives Claude the three-day visitor tables');
  check(JSON.stringify(await askedWindow(28)) === '{"from":"2026-11-19","to":"2026-12-16","days":28}', 'ask: days 28 gives the 28-day tables');
  check((await askedWindow(undefined)).days === 7 && (await askedWindow('28')).days === 7 && (await askedWindow(0)).days === 7 && (await askedWindow(null)).days === 7,
    'ask: no period, or one that is not a number of days: the usual 7');
  check((await askedWindow(500)).days === 90 && (await askedWindow(2.9)).days === 2, 'ask: the period is held to 1..90 whole days, as for the page');
  {
    const day = new Date(NOW).toISOString().slice(0, 10);
    const before = askCalls.length;
    store.set(`owner/ask-count/${day}.json`, JSON.stringify({ n: 29 }));
    ar = await ask(ownerHeaders, { question: 'thirtieth' });
    check(ar.status === 200 && askCalls.length === before + 1, 'ask: the 30th question of the day is answered');
    ar = await ask(ownerHeaders, { question: 'thirty-first' });
    check(ar.status === 429 && askCalls.length === before + 1, 'ask: the 31st question of the day is refused with 429, Claude not called');
    check(await ask(await bearer({ email: 'stranger@example.com', email_verified: true }), { question: 'hi' }) === null, 'ask: a stranger still gets 404 when the cap is hit');
    ar = await ask(ownerHeaders, { question: 'next day' }, { now: NOW + 86_400_000 });
    check(ar.status === 200, 'ask: the cap resets the next UTC day');
    store.set(`owner/ask-count/${day}.json`, 'garbage');
    ar = await ask(ownerHeaders, { question: 'bad counter' });
    check(ar.status === 200, 'ask: an unreadable counter does not lock the owner out');
  }

  // ---- tools/owner-preview.mjs: the two things it adds to the worker's own code ----
  const preview = await import(pathToFileURL(join(process.cwd(), 'tools/owner-preview.mjs')).href);
  check(preview.inline("SELECT a FROM t WHERE x = ? AND y = '?' AND z = ?;", [5, "it's"]) === "SELECT a FROM t WHERE x = 5 AND y = '?' AND z = 'it''s'",
    'bound values go in by position; a ? inside quoted text stays text');
  check(preview.inline("SELECT 'a''?' , ?", [1.5]) === "SELECT 'a''?' , 1.5" && preview.inline('SELECT 1') === 'SELECT 1', 'a doubled quote inside text; no values');
  for (const [sql, args] of [['SELECT ?', []], ['SELECT 1', [1]], ['SELECT ?', [null]], ['SELECT ?', [Number.NaN]], ['SELECT ?', [{}]], ['SELECT ?, ?', [1]]]) {
    let threw = false;
    try { preview.inline(sql, args); } catch { threw = true; }
    check(threw, `refuses to bind ${JSON.stringify(args)} into "${sql}"`);
  }
  const bound = new DatabaseSync(':memory:');
  bound.exec("CREATE TABLE t (a INTEGER, b TEXT); INSERT INTO t VALUES (1, 'x'), (2, 'it''s'), (3, '?')");
  const viaInline = bound.prepare(preview.inline('SELECT a FROM t WHERE b = ? OR a = ? ORDER BY a', ["it's", 3])).all().map((r) => r.a).join();
  const viaBind = bound.prepare('SELECT a FROM t WHERE b = ? OR a = ? ORDER BY a').all("it's", 3).map((r) => r.a).join();
  check(viaInline === '2,3' && viaInline === viaBind, 'the inlined statement finds the same rows as the bound one');
  bound.close();
  for (const sql of ['SELECT 1', ' with x as (select 1) select * from x', "SELECT ';DROP TABLE t' AS a", 'SELECT created, updated FROM t']) {
    check(preview.readOnly(sql) === true, `reads pass: ${sql}`);
  }
  for (const sql of ['SELECT 1; DELETE FROM t', 'DELETE FROM t', 'UPDATE t SET a = 1', 'INSERT INTO t VALUES (1)', 'INSERT OR REPLACE INTO t VALUES (1)', 'WITH x AS (SELECT 1) DELETE FROM t',
    'WITH x AS (SELECT 1) UPDATE t SET a = 1', 'PRAGMA table_info(t)', 'DROP TABLE t', 'CREATE TABLE u (a)', '']) {
    check(preview.readOnly(sql) === false, `writes are refused: ${sql}`);
  }
  // Ways to hide a write from a check that reads words: a comment in the middle of one, a name in quotes or
  // brackets, and a quote mark inside a quoted name, which turns the rest of the statement into "text".
  for (const sql of [
    'WITH x AS (SELECT 1) DELETE/**/FROM t', 'WITH x AS (SELECT 1) INSERT/* */INTO t VALUES (1)', 'WITH x AS (SELECT 1) REPLACE/**/INTO t VALUES (1)',
    'WITH x AS (SELECT 1) UPDATE "t" SET a = 1', 'WITH x AS (SELECT 1) UPDATE [t] SET a = 1', 'WITH x AS (SELECT 1) UPDATE `t` SET a = 1', 'WITH x AS (SELECT 1) UPDATE main.t SET a = 1',
    'WITH x AS (SELECT 1) UPDATE OR IGNORE t SET a = 1', 'WITH x AS (SELECT 1) DELETE\nFROM t', 'WITH x AS (SELECT 1) REPLACE INTO t VALUES (1)', 'WITH x AS (SELECT 1) INSERT\tINTO t VALUES (1)',
    `SELECT "a'" FROM t; DELETE FROM t -- '`, "SELECT [a'] FROM t; DELETE FROM t WHERE b = ''", "SELECT `a'` FROM t; DROP TABLE t -- '", "SELECT 1 -- '\n; DELETE FROM t -- '",
    "SELECT 1 /* ' */; DELETE FROM t /* ' */", "SELECT 'never ends", "SELECT 'a' || 'b", 'SELECT 1 -- only a comment', 'select 1 /* only a comment */', 'SELECT "a" FROM t', undefined, null, 5,
  ]) {
    check(preview.readOnly(sql) === false, `refused: ${String(sql).replace(/\s+/g, ' ')}`);
  }
  for (const sql of ["SELECT replace(b, 'x', 'y') AS updated, a AS created_at FROM t WHERE b <> 'DELETE FROM t' AND b <> '--' AND b <> '/* */' AND b <> '\"[`'",
    "SELECT 'it''s' AS a, '' AS b, '''' AS c", 'SELECT delete_choice, drop_off, insert_count FROM t']) {
    check(preview.readOnly(sql) === true, `reads pass: ${sql}`);
  }
  // --- The period on screen: the last 24 hours up to now, or whole UTC days. Its own database, made-up rows.
  {
    const P_NOW = Date.UTC(2026, 11, 29, 12, 30);
    const HOUR = 3_600_000;
    const pSql = new DatabaseSync(':memory:');
    pSql.exec(readFileSync('workers/design-sync/migrations/0010_hd_events.sql', 'utf8'));
    const pDb = {
      prepare(query) {
        const stmt = pSql.prepare(query);
        const bound = (args) => ({
          first: async () => { sent.push({ query, args }); return stmt.get(...args) ?? null; },
          all: async () => { sent.push({ query, args }); return { results: stmt.all(...args) }; },
        });
        return { bind: (...args) => bound(args), ...bound([]) };
      },
    };
    const pIns = pSql.prepare('INSERT INTO hd_events (install, event, detail, app_version, source, day, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
    const put = (n, event, detail, source, at) => pIns.run(id(n), event, detail, '1.23.10', source, Math.floor(at / DAY), at);
    put(1, 'app_first_open', null, 'google-play', P_NOW - DAY); // exactly 24 hours ago: the first moment that counts
    put(2, 'app_first_open', null, 'google-play', P_NOW - DAY - 1); // a millisecond earlier: the day before
    put(2, 'pro_wall_shown', 'direct', 'google-play', P_NOW - 30 * HOUR);
    put(3, 'app_first_open', null, 'google-ads:c', P_NOW - 2 * HOUR - 1);
    put(3, 'editor_opened', null, 'google-ads:c', P_NOW - 2 * HOUR + 1);
    put(3, 'pro_wall_shown', '3d_exit', 'google-ads:c', P_NOW - HOUR);
    put(3, 'pro_wall_shown', '3d_exit', 'google-ads:c', P_NOW - HOUR + 5);
    put(4, 'editor_opened', null, 'web', P_NOW); // this very millisecond
    put(4, 'pro_checkout', 'checkout_open', 'web', P_NOW - 10);
    put(4, 'pro_checkout', 'paid', 'web', P_NOW - 5);
    put(5, 'editor_opened', null, 'web-dev', P_NOW - 5); // local development: never counted
    put(6, 'editor_opened', null, 'ios', P_NOW - 47 * HOUR);
    put(6, 'editor_opened', null, 'ios', P_NOW - 49 * HOUR); // before the day before
    put(7, 'editor_opened', null, 'google-play', Date.UTC(2026, 11, 24, 15)); // a Thursday, 15:00 UTC
    put(8, 'editor_opened', null, 'google-play', Date.UTC(2026, 11, 17, 15, 59)); // the Thursday before
    put(4, 'editor_opened', null, 'web', P_NOW); // the newest row

    let p = await owner.ownerPeriod(pDb, P_NOW, { hours: 24 });
    check(p.window.hours === 24 && p.window.unit === 'hour' && p.buckets.length === 24 && p.window.from === '2026-12-28T12:30:00.000Z' && p.window.to === '2026-12-29T12:30:00.000Z', '24 hours: 24 full hours that end now');
    check(p.window.before.from === '2026-12-27T12:30:00.000Z' && p.window.before.to === p.window.from, 'compared with the 24 hours before');
    check(p.now.android.active === 2 && p.now.android.first_opens === 2 && p.now.web.active === 1 && p.now.ios.active === 0, 'the edge of the day belongs to it, the millisecond before does not, local development never');
    check(p.before.android.active === 1 && p.before.android.first_opens === 1 && p.before.android.pro_screen === 1 && p.before.ios.active === 1, 'the day before: its own devices, nothing older');
    check(p.googleAds === 1 && p.now.android.pro_screen === 1 && p.proWallShown['3d_exit'] === 2, 'a device is counted once, a screen each time it was shown');
    check(p.buckets[0].active.android === 1 && p.buckets[21].first_opens.android === 1 && p.buckets[21].google_ads === 1 && p.buckets[22].active.android === 1 && p.buckets[23].pro_screen.android === 1 && p.buckets[23].active.web === 1,
      'each event in its own hour, this very millisecond in the last one');
    check(p.newUsers.android.first_opens === 2 && p.newUsers.android.editor === 1 && p.newUsers.android.pro_screen === 1 && p.newUsers.web.first_opens === 0, 'how far the new devices got');
    check(p.now.web.sales === 1 && p.now.web.paid === 1 && p.now.web.checkout === 1 && p.buckets[23].sales.web === 1, 'a website sale the moment the checkout reports it');
    check(p.newestEventAt === '2026-12-29T12:30:00.000Z', 'the time of the newest event');
    check(p.salesFrom.android === false && p.salesFrom.ios === false && p.salesFrom.web === true && p.now.android.sales === 0, 'no purchase tables: said, not shown as a plain 0');
    check(p.site === null && p.siteBefore === null && p.buckets.every((b) => b.site === null), 'no visitor tables: no figure, not a 0');
    check(p.hoursOfWeek.length === 168 && p.hoursOfWeek[15] === 2, 'hour of the week: both Thursdays at 15:00 UTC together (slot 15)');
    check(p.hoursOfWeek.reduce((a, b) => a + b, 0) === 2 + 2 + 1 + 2, 'hours of the week: a device once an hour, today left out');

    // The purchase and visitor tables, as the later migrations make them.
    for (const file of ['0003_play_purchases', '0017_apple_purchases', '0018_hd_events_landing_path', '0020_site_visitors']) pSql.exec(readFileSync(`workers/design-sync/migrations/${file}.sql`, 'utf8'));
    const play = (n, at, status) => pSql.prepare('INSERT INTO play_purchases (purchase_token, product_id, purchased_at, status, last_verified_at) VALUES (?, ?, ?, ?, ?)').run(`t${n}`, 'p', at, status, at);
    const apple = (n, at, environment) => pSql.prepare("INSERT INTO apple_purchases (original_transaction_id, transaction_id, product_id, purchased_at, environment, status, last_verified_at) VALUES (?, ?, 'p', ?, ?, 'active', ?)").run(`o${n}`, `t${n}`, at, environment, at);
    play(1, P_NOW - 3 * HOUR, 'active');
    play(2, P_NOW - 3 * HOUR + 1, 'revoked');
    play(3, P_NOW - 25 * HOUR, 'active');
    play(4, P_NOW - 72 * HOUR, 'active');
    apple(1, P_NOW - HOUR / 2, 'Production');
    apple(2, P_NOW - HOUR / 2, 'Sandbox');
    apple(3, P_NOW - HOUR / 2, null);
    p = await owner.ownerPeriod(pDb, P_NOW, { hours: 24 });
    check(p.now.android.sales === 2 && p.now.android.refunded === 1 && p.before.android.sales === 1 && p.buckets[21].sales.android === 2, 'Google Play sales in their hour, the refunded one named, the older one in the day before');
    check(p.now.ios.sales === 2 && p.salesFrom.ios === true, "App Store sales without Apple's test purchases");
    check(p.site.page_views === 0 && p.siteBefore === null && p.buckets[0].site.page_views === 0, 'visitor tables there but empty: 0 since they started, no comparison with a time before that');
    check((await owner.ownerPeriod(pDb, P_NOW + 2 * HOUR, { hours: 24 })).siteBefore === null && (await owner.ownerPeriod(pDb, P_NOW + 2.5 * HOUR, { hours: 24 })).siteBefore.page_views === 0,
      'website pages are compared only once the whole day before was counted (from 27 Dec, 14:35 UTC)');
    check(!/"(t1|o1)"|purchase_token|transaction/.test(JSON.stringify(p)), 'no purchase is named in the answer');

    // Whole UTC days: 7 days end today, and the 7 before are cut at the same time of day.
    p = await owner.ownerPeriod(pDb, P_NOW, { days: 7 });
    check(p.window.hours === null && p.window.unit === 'day' && p.buckets.length === 7 && p.buckets[0].at === '2026-12-23T00:00:00.000Z' && p.buckets[6].at === '2026-12-29T00:00:00.000Z', '7 days: seven UTC days, today the last');
    check(p.window.before.from === '2026-12-16T00:00:00.000Z' && p.window.before.to.startsWith('2026-12-22T12:30:00'), 'the 7 days before stop at the same time of day');
    check(p.now.android.active === 4 && p.before.android.active === 1 && p.buckets[1].active.android === 1 && p.now.android.sales === 4, 'devices and sales of seven days');
    p = await owner.ownerPeriod(pDb, P_NOW, { days: 90 });
    check(p.window.from === '2026-11-22T00:00:00.000Z' && p.buckets.length === 38 && p.before === null && p.window.before === null, '90 days: from the first day that was counted, with nothing to compare');

    // The address and the question box.
    const ask = async (search) => owner.ownerDashboard(new Request(`https://x/v1/owner/dashboard${search}`, { headers: await bearer({ email: OWNER, email_verified: true }) }), { authenticate, ownerEmails: OWNER_EMAILS, db: pDb, bucket, now: P_NOW });
    const byHours = await ask('?hours=24');
    check(byHours.period.window.hours === 24 && byHours.visitors.window.hours === 24 && byHours.generatedAt === '2026-12-29T12:30:00.000Z', '?hours=24: the last 24 hours, for the visitor tables too, with the time it was read');
    check((await ask('?days=28')).period.window.days === 28 && (await ask('?hours=5')).period.window.hours === null && (await ask('')).period.window.hours === null, 'days as before; any other number of hours is not a period');
    check(!/"[^"]*(install|email|order|buyer|customer)[^"]*":/i.test(JSON.stringify(byHours.period)), 'no key of the period names a person');
    check(ownerAskMod.parseAskBody({ question: 'How is today?', hours: 24 }).hours === 24 && ownerAskMod.parseAskBody({ question: 'How is today?', hours: 5 }).hours === undefined, 'the question box sends the same period');
    pSql.close();
  }

  // Every statement the worker's owner code sent in this whole run, as the preview tool would send it.
  const statements = new Map(sent.map(({ query, args }) => [preview.inline(query, args), true]));
  const refusedReal = [...statements.keys()].filter((text) => !preview.readOnly(text));
  check(statements.size >= 22 && refusedReal.length === 0, `all ${statements.size} different statements of the owner code pass the guard (refused: ${refusedReal.map((text) => text.slice(0, 90)).join(' | ')})`);

  console.log(`owner dashboard: ${checks} checks passed`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
