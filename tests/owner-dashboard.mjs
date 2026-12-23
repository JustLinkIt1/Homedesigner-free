// Owner dashboard routes (workers/design-sync/src/owner.ts) against the real
// hd_events migration in SQLite, with real signed Google-style ID tokens from a
// local key pair standing in for Google's JWKS.
//
//   node tests/owner-dashboard.mjs
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import ts from 'typescript';

const dir = mkdtempSync(join(process.cwd(), 'workers/design-sync/.owner-'));
let checks = 0;
const check = (value, label) => { assert.ok(value, label); checks++; };
const transpile = (name) => {
  const src = readFileSync(`workers/design-sync/src/${name}.ts`, 'utf8').replace(/from '\.\/(\w[\w-]*)'/g, "from './$1.mjs'");
  writeFileSync(join(dir, `${name}.mjs`), ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText);
};
try {
  transpile('stripe');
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
  const db = {
    prepare(query) {
      const stmt = sql.prepare(query);
      const bound = (args) => ({
        first: async () => stmt.get(...args) ?? null,
        all: async () => ({ results: stmt.all(...args) }),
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

  // --- Snapshot upload.
  const SECRET = 'x'.repeat(40);
  const sign = (tsS, raw, secret = SECRET) => createHmac('sha256', secret).update(`${tsS}.${raw}`).digest('hex');
  const nowS = Math.floor(NOW / 1000);
  const upload = (raw, headers, secret = SECRET) => owner.ownerSnapshotUpload(
    new Request('https://x/v1/owner/snapshot', { method: 'POST', body: raw, headers }), { secret, bucket, now: NOW });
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

  check(await upload(snap, good()) === true, 'good signature: stored');
  check(await upload(snap, good(snap, nowS - 590)) === true, 'ts within 10 min: stored');
  body = await dash(await bearer({ email: OWNER, email_verified: true }));
  check(body.snapshot && body.snapshot.asOf === new Date((nowS - 590) * 1000).toISOString(), 'dashboard returns the snapshot with asOf');
  check(body.snapshot.data.stripe.days[0].net === 1231 && body.snapshot.data.ads === null, 'snapshot data round-trips');

  // --- Payload: no install/email/order field anywhere in the response.
  const keys = [];
  const walk = (v) => { if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { keys.push(k); walk(x); } };
  walk(body);
  check(keys.length > 20 && !keys.some((k) => /install|email|order/i.test(k)), 'no install/email/order field in the response');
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

  console.log(`owner dashboard: ${checks} checks passed`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
