// "Pay first, sign in after" on the website, server side.
//
//   * POST /v1/web/link: a signed-in account claims the purchase its browser
//     made before sign-in (RevenueCat customer `web:<32 hex>`);
//   * the Pro check (GET /v1/entitlement, isProSubject) then says yes for that
//     account for as long as RevenueCat says the claimed id owns Pro.
//
// Real worker handlers over SQLite; RevenueCat is a fake fetch. Nothing live.
//
//   node tests/web-link.mjs
import assert from 'node:assert/strict';
import { removeAtExit } from './temp-dir.mjs';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import ts from 'typescript';

const dir = mkdtempSync(join(process.cwd(), 'workers/design-sync/.web-link-'));
removeAtExit(dir);
const originalFetch = globalThis.fetch;
let checks = 0;
const check = (value, label) => { assert.ok(value, label); checks++; };
try {
  const indexSource = readFileSync('workers/design-sync/src/index.ts', 'utf8');
  // The design chat is off here, so the drawing code it brings along is not needed.
  writeFileSync(join(dir, 'drawing.mjs'), 'export const DESIGN_INPUT = { properties: {}, required: [] }, KITCHEN_INPUT = DESIGN_INPUT; export class PlanProblem extends Error {} export const draw = async () => { throw new PlanProblem("off"); };');
  for (const name of ['index', 'community', 'points', 'ai-features', 'ai-advisor', 'ai-providers', 'ai-plan', 'ai-chat', 'ai-assistant', 'stripe', 'apple', 'ai-render', 'entitlements', 'shared-plans', 'hd-events', 'play-refunds', 'email-consent', 'visitor-report', 'owner', 'owner-ask', 'design-chat', 'design-chat-limits']) {
    let source = readFileSync(`workers/design-sync/src/${name}.ts`, 'utf8');
    if (name === 'index') source += '\nexport { linkWebPurchaseRequest, entitlement, isProSubject };\n';
    const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText;
    writeFileSync(join(dir, `${name}.mjs`), compiled.replace(/from '(\.\/[a-z-]+)'/g, "from '$1.mjs'"));
  }
  const { linkWebPurchaseRequest, entitlement, isProSubject } = await import(pathToFileURL(join(dir, 'index.mjs')).href);

  const sql = new DatabaseSync(':memory:');
  for (const file of ['0003_play_purchases.sql', '0017_apple_purchases.sql', '0019_web_purchase_links.sql']) {
    sql.exec(readFileSync(`workers/design-sync/migrations/${file}`, 'utf8'));
  }
  // Like D1: a statement for a table that is not there fails when it runs.
  const dbOver = (database) => ({
    prepare(query) {
      let stmt = null;
      const get = () => (stmt ??= database.prepare(query));
      const bound = (args) => ({
        first: async () => get().get(...args) ?? null,
        all: async () => ({ results: get().all(...args) }),
        run: async () => ({ meta: { changes: get().run(...args).changes } }),
      });
      return { ...bound([]), bind: (...args) => bound(args) };
    },
  });
  const db = dbOver(sql);
  const env = { COMMUNITY: db, REVENUECAT_PROJECT_ID: 'test', REVENUECAT_SECRET_KEY: 'test-only' };

  // RevenueCat, faked: which customers own Pro, which have been refunded, and
  // whether the service answers at all. Every call is recorded.
  const PRO = 'entlf6de9c6c3d';
  const owns = new Set();
  let down = false;
  const downFor = new Set();
  const asked = [];
  globalThis.fetch = async (url, init) => {
    const address = String(url);
    const match = address.match(/^https:\/\/api\.revenuecat\.com\/v2\/projects\/test\/customers\/([^/]+)\/active_entitlements$/);
    if (!match) throw new Error(`Unexpected network request: ${address}`);
    assert.equal(init?.headers?.Authorization, 'Bearer test-only', 'the secret key authorises the read');
    const customer = decodeURIComponent(match[1]);
    asked.push(customer);
    if (down || downFor.has(customer)) return new Response('unavailable', { status: 503 });
    if (customer.endsWith(':unknown')) return new Response(null, { status: 404 });
    return Response.json({ object: 'list', items: owns.has(customer) ? [{ object: 'customer.active_entitlement', entitlement_id: PRO, expires_at: null }] : [] });
  };

  const id = (n) => `web:${String(n).padStart(32, '0')}`;
  const link = (subject, body, headers = {}) => linkWebPurchaseRequest(
    new Request('https://test.local/v1/web/link', { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) }), env, subject);
  const pro = async (subject) => {
    const response = await entitlement(new Request('https://test.local/v1/entitlement'), env, subject);
    return { status: response.status, ...(await response.json()) };
  };
  const rows = () => sql.prepare('SELECT web_customer_id, account_subject, had_pro FROM web_purchase_links ORDER BY web_customer_id').all();
  const answer = async (response) => ({ status: response.status, ...(await response.json()) });

  // ---- Only a browser purchase id may be claimed -------------------------------
  for (const bad of [undefined, null, 7, '', 'web:', 'google:12345', 'homedesignerapp-web-pricing', `web:${'g'.repeat(32)}`,
    `web:${'a'.repeat(31)}`, `web:${'a'.repeat(33)}`, `web:${'A'.repeat(32)}`, `web:${'a'.repeat(31)}/`, `$RCAnonymousID:${'a'.repeat(32)}`, ` ${id(1)}`]) {
    const r = await link('alice', { customerId: bad });
    check(r.status === 400, `refused as not a purchase id: ${JSON.stringify(bad)}`);
  }
  check((await link('alice', 'not json')).status === 400, 'a body that is not JSON is refused');
  check((await link('alice', '[]')).status === 400 && (await link('alice', 'null')).status === 400, 'a body without the id is refused');
  check((await link('alice', { customerId: id(1) }, { 'Content-Length': '5000' })).status === 413, 'an oversized body is refused');
  const huge = JSON.stringify({ customerId: id(1), pad: 'x'.repeat(5000) });
  const noHeader = new Request('https://test.local/v1/web/link', { method: 'POST', body: huge });
  check(noHeader.headers.get('Content-Length') === null && (await linkWebPurchaseRequest(noHeader, env, 'alice')).status === 413,
    'an oversized body with no length header is refused as well: the body itself is measured');
  check((await link('alice', JSON.stringify({ customerId: id(1), pad: 'x'.repeat(5000) }), { 'Content-Length': '20' })).status === 413,
    'and one whose header lies about its length');
  check((await linkWebPurchaseRequest(new Request('https://test.local/v1/web/link', { method: 'POST' }), env, 'alice')).status === 400, 'no body at all is refused');
  check(asked.length === 0 && rows().length === 0, 'none of these reached RevenueCat or the table');

  // ---- An id that never paid gives nothing and is not stored -------------------
  let r = await answer(await link('alice', { customerId: id(1) }));
  check(r.status === 200 && r.linked === false && r.hadPro === false, 'an unpaid id: not linked');
  check(rows().length === 0, 'and nothing is stored for it');
  check(asked.join() === id(1), 'only that id was asked about');
  check((await pro('alice')).isPro === false, 'the account is not Pro');
  r = await answer(await link('alice', { customerId: 'web:' + 'f'.repeat(24) + '00000000' }));
  check(r.linked === false, 'another unpaid id: the same');

  // ---- RevenueCat does not answer: unknown, never a link or a no ---------------
  down = true;
  r = await answer(await link('alice', { customerId: id(1) }));
  check(r.status === 502 && rows().length === 0, 'RevenueCat down: 502, nothing stored');
  down = false;

  // ---- A paid id is claimed by the first account that asks ---------------------
  owns.add(id(1));
  asked.length = 0;
  r = await answer(await link('alice', { customerId: id(1) }));
  check(r.status === 200 && r.linked === true && r.hadPro === false, 'paid id: linked, and the account had no Pro before');
  check(JSON.stringify(rows()) === JSON.stringify([{ web_customer_id: id(1), account_subject: 'alice', had_pro: 0 }]), 'one row: the id and its account');
  check(asked[0] === id(1) && asked.includes('google:alice'), 'the id was checked first, then what the account already owned');
  r = await pro('alice');
  check(r.status === 200 && r.isPro === true && r.source === 'web_billing', 'the account is Pro on any device now');
  check(await isProSubject(env, 'alice') === true, 'and for the AI features too');
  const before = sql.prepare('SELECT linked_at, last_verified_at FROM web_purchase_links').get();
  await new Promise((done) => setTimeout(done, 3));
  r = await answer(await link('alice', { customerId: id(1) }));
  check(r.linked === true && r.hadPro === false && rows().length === 1, 'asking again changes nothing (the browser asks on every start)');
  const after = sql.prepare('SELECT linked_at, last_verified_at FROM web_purchase_links').get();
  check(after.linked_at === before.linked_at && after.last_verified_at > before.last_verified_at, 'only the last check time moves');

  // ---- Another account cannot take it --------------------------------------------
  r = await answer(await link('bob', { customerId: id(1) }));
  check(r.status === 409 && rows()[0].account_subject === 'alice', 'a second account is refused and the row stays');
  check((await pro('bob')).isPro === false, 'the second account is not Pro');
  asked.length = 0;
  await link('bob', { customerId: id(1) });
  check(asked.length === 0, 'a refused claim does not even ask RevenueCat');

  // ---- A refund ends Pro for the account -----------------------------------------
  owns.delete(id(1));
  r = await pro('alice');
  check(r.status === 200 && r.isPro === false && r.source === null, 'refunded: the account is no longer Pro');
  r = await answer(await link('alice', { customerId: id(1) }));
  check(r.linked === false && rows().length === 1, 'and the claim says so, without dropping the row');
  owns.add(id(1));
  check((await pro('alice')).isPro === true, 'Pro again as soon as RevenueCat says so');

  // ---- RevenueCat down on the Pro check: unknown, not "no" ------------------------
  down = true;
  r = await pro('alice');
  check(r.status === 502, 'the Pro check answers 502 while RevenueCat is down');
  check(await isProSubject(env, 'alice') === false, 'points pricing treats unknown as list price, as before');
  down = false;

  // ---- Paid twice: the account already had Pro -----------------------------------
  owns.add('google:carol'); owns.add(id(2));
  r = await answer(await link('carol', { customerId: id(2) }));
  check(r.linked === true && r.hadPro === true, 'an account that owned Pro is told it had Pro before');
  check(rows().find((row) => row.web_customer_id === id(2)).had_pro === 1, 'and the row keeps that for the refund list');
  r = await answer(await link('carol', { customerId: id(2) }));
  check(r.hadPro === true, 'the same answer on every later start');
  owns.add(id(3));
  r = await answer(await link('alice', { customerId: id(3) }));
  check(r.linked === true && r.hadPro === true, 'a second browser purchase for an account that claimed one already: also flagged');
  sql.prepare("INSERT INTO play_purchases (purchase_token, product_id, status, account_subject, linked_at, last_verified_at) VALUES ('tok-dave-123456789012345', 'pro_lifetime', 'active', 'dave', 1, ?)").run(Date.now());
  owns.add(id(4));
  r = await answer(await link('dave', { customerId: id(4) }));
  check(r.hadPro === true, 'Pro from Google Play counts as "already had Pro" too');
  r = await pro('dave');
  check(r.isPro === true && r.source === 'google_play', 'and Google Play stays the first source named');

  // ---- "Already had Pro" cannot be read: nothing is stored as a guess --------------
  owns.add(id(5)); owns.add('google:gina');
  downFor.add('google:gina');
  r = await answer(await link('gina', { customerId: id(5) }));
  check(r.status === 502 && !rows().some((row) => row.web_customer_id === id(5)),
    'the purchase is paid but the account cannot be asked about: 502, and no row with a guessed flag');
  downFor.clear();
  r = await answer(await link('gina', { customerId: id(5) }));
  check(r.linked === true && r.hadPro === true && rows().find((row) => row.web_customer_id === id(5)).had_pro === 1,
    'the next start stores it with the true answer: this account had Pro');

  // ---- An account with many claimed ids: bounded reads -----------------------------
  for (let n = 10; n < 17; n++) {
    sql.prepare('INSERT INTO web_purchase_links (web_customer_id, account_subject, linked_at, last_verified_at) VALUES (?, ?, ?, ?)').run(id(n), 'erin', n, n);
  }
  asked.length = 0;
  check((await pro('erin')).isPro === false, 'seven claimed ids, none paid: not Pro');
  check(asked.length === 6 && asked[0] === 'google:erin' && asked[1] === id(16) && asked[5] === id(12), 'the account id plus the five newest ids are asked, no more');
  owns.add(id(13));
  check((await pro('erin')).isPro === true, 'one paid id among them is enough');

  // ---- Customers RevenueCat never saw -----------------------------------------------
  asked.length = 0;
  check((await pro('frank:unknown')).isPro === false && asked.join() === 'google:frank:unknown', 'a new account: one read, not Pro, no error');

  // ---- A database without the table (worker deployed before the migration, or a
  //      restore to an earlier time): every Pro check must still answer -------------
  const older = new DatabaseSync(':memory:');
  for (const file of ['0003_play_purchases.sql', '0017_apple_purchases.sql']) {
    older.exec(readFileSync(`workers/design-sync/migrations/${file}`, 'utf8'));
  }
  const oldEnv = { ...env, COMMUNITY: dbOver(older) };
  const proOld = async (subject) => {
    const response = await entitlement(new Request('https://test.local/v1/entitlement'), oldEnv, subject);
    return { status: response.status, ...(await response.json()) };
  };
  r = await proOld('henry');
  check(r.status === 200 && r.isPro === false, 'no table yet: an account without Pro gets a plain "no", not an error');
  check(await isProSubject(oldEnv, 'henry') === false, 'and so do the AI features');
  owns.add('google:henry');
  r = await proOld('henry');
  check(r.status === 200 && r.isPro === true && r.source === 'web_billing', 'and an account with Pro still gets its yes');
  down = true;
  check((await proOld('ida')).status === 502, 'a RevenueCat outage is still an outage there');
  down = false;
  let brokenAsked = false;
  const broken = { ...env, COMMUNITY: { prepare: (query) => (/web_purchase_links/.test(query)
    ? { bind: () => ({ all: async () => { brokenAsked = true; throw new Error('D1_ERROR: database is locked'); } }) }
    : db.prepare(query)) } };
  check((await (await entitlement(new Request('https://test.local/v1/entitlement'), broken, 'ida')).status) === 502 && brokenAsked,
    'and any other database error is not read as "no purchases"');

  // ---- Deleting the account keeps the claim, as the delete-account page promises ----
  const deleteAt = indexSource.indexOf("request.method === 'DELETE' && url.pathname === '/v1/account'");
  const deleteRoute = indexSource.slice(deleteAt, indexSource.indexOf('return json(request, { deleted: deletedObjects });', deleteAt));
  check(deleteAt > 0 && deleteRoute.length > 500 && deleteRoute.includes('UPDATE play_purchases SET account_subject = NULL'), 'the account-deletion route was found');
  check(!/web_purchase_links/.test(deleteRoute.replace(/^\s*\/\/.*$/gm, '')) && !/DELETE FROM web_purchase_links|UPDATE web_purchase_links SET account_subject/.test(indexSource),
    'no code removes a claim or hands it to another account: Pro bought on the web stays linked to the Google account');
  check(readFileSync('site/delete-account/index.html', 'utf8').replace(/\s+/g, ' ')
    .includes('Pro bought on the web stays linked to your Google account: deleting does not refund or cancel it, and signing in again with the same Google account brings it back.'),
    'which is what the delete-account page says');
  check(readFileSync('public/privacy.html', 'utf8').replace(/\s+/g, ' ').includes('the purchase stays linked to your Google account after deletion'), 'and the privacy page');

  // ---- Wiring and what must never happen ---------------------------------------------
  const authAt = indexSource.indexOf('const identity = await authenticate(request, env);');
  const routeAt = indexSource.indexOf("url.pathname === '/v1/web/link'");
  check(authAt > 0 && routeAt > authAt, 'the route sits behind the Google sign-in check');
  const handler = indexSource.slice(indexSource.indexOf('async function linkWebPurchaseRequest'), indexSource.indexOf('// --- App Store (iOS) purchases'));
  check(!/console\.(log|warn|error)/.test(handler), 'the purchase id is never logged');
  check(!/actions\/transfer|method: 'POST'/.test(indexSource.slice(indexSource.indexOf('async function revenueCatFetch'), indexSource.indexOf('async function proEntitlementIds'))),
    'the worker still only reads RevenueCat: nothing is moved or written there');
  const migration = readFileSync('workers/design-sync/migrations/0019_web_purchase_links.sql', 'utf8');
  check(/CREATE TABLE IF NOT EXISTS web_purchase_links/.test(migration), 'migration 0019 creates the table');
  check(/LEAVE this table/.test(migration) && !/drop the table/i.test(migration) && !/DROP TABLE/i.test(migration), 'and its way back keeps the table');

  console.log(`web-link: ${checks} checks passed`);
} finally {
  globalThis.fetch = originalFetch;
  rmSync(dir, { recursive: true, force: true });
}
