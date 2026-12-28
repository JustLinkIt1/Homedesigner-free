// Play refunds -> Pro off. A refunded or charged-back Google Play order must
// stop unlocking Pro within 24 h (EXEC, 22 Dec 2026). The daily cron reads
// purchases.voidedpurchases and switches matching play_purchases rows off.
//
// Everything here runs the real SQL from workers/design-sync/src/play-refunds.ts
// against the real play_purchases schema (migration 0003) in node:sqlite, and
// the real entitlement SELECT the Worker uses, so a wrong WHERE clause or a
// status the CHECK constraint rejects fails here rather than in production.
//
//   node tests/play-refunds.mjs
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { removeAtExit } from './temp-dir.mjs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { build } from 'esbuild';

const root = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'hdrefund-'));
removeAtExit(dir);
const out = join(dir, 'bundle.mjs');
// esbuild JS API rather than the bin shim, as in tests/entitlement.mjs.
await build({
  entryPoints: [join(root, 'workers/design-sync/src/play-refunds.ts')],
  bundle: true, format: 'esm', platform: 'node', outfile: out,
});
const mod = await import(pathToFileURL(out).href);
const entOut = join(dir, 'entitlements.mjs');
await build({
  entryPoints: [join(root, 'workers/design-sync/src/entitlements.ts')],
  bundle: true, format: 'esm', platform: 'node', outfile: entOut,
});
const entitlements = await import(pathToFileURL(entOut).href);

const {
  MARK_VOIDED_SQL, PLAY_ENTITLED_ROWS_SQL, REFUND_SYNC_WINDOW_MS, PLAY_VOIDED_MAX_AGE_MS,
  voidedPurchasesUrl, clampVoidedStartTime, listVoidedPurchases, planVoidMarking,
  markVoidedPlayPurchases, syncPlayRefunds,
} = mod;

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : ` - ${detail}`}`);
  if (!ok) failures += 1;
};

function freshDb() {
  const sql = new DatabaseSync(':memory:');
  sql.exec(readFileSync(join(root, 'workers/design-sync/migrations/0003_play_purchases.sql'), 'utf8'));
  const db = {
    prepare(query) {
      return {
        bind(...values) {
          return {
            run() {
              const r = sql.prepare(query).run(...values);
              return Promise.resolve({ meta: { changes: Number(r.changes) } });
            },
            all() { return Promise.resolve({ results: sql.prepare(query).all(...values) }); },
          };
        },
      };
    },
    // D1 batch is one transaction; atomicity is not what is under test.
    async batch(statements) {
      const results = [];
      for (const s of statements) results.push(await s.run());
      return results;
    },
  };
  const insert = sql.prepare(`INSERT INTO play_purchases
    (purchase_token, product_id, order_id, purchased_at, account_subject, linked_at, status, last_verified_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  return { sql, db, insert };
}

const T = (n) => `tok-${n}-`.padEnd(40, 'x');
const NOW = Date.UTC(2026, 11, 22, 3, 17);
const entitledRows = (db, subject) => db.prepare(PLAY_ENTITLED_ROWS_SQL).bind(subject).all().then((r) => r.results);
const row = (sql, token) => sql.prepare('SELECT * FROM play_purchases WHERE purchase_token = ?').get(token);

// --- Marking --------------------------------------------------------------
{
  const { sql, db, insert } = freshDb();
  insert.run(T(1), 'pro_lifetime', 'GPA.1111-1111-1111-11111', 1, 'alice', 2, 'active', 100);
  insert.run(T(2), 'pro_yearly', 'GPA.2222-2222-2222-22222', 1, 'bob', 2, 'active', 100);
  insert.run(T(3), 'pro_monthly', 'GPA.3333-3333-3333-33333', 1, 'carol', 2, 'active', 100);
  insert.run(T(4), 'pro_monthly', 'GPA.4444-4444-4444-44444', 1, 'dave', 2, 'active', 100);
  insert.run(T(5), 'pro_lifetime', 'GPA.5555-5555-5555-55555', 1, 'erin', 2, 'revoked', 100);

  check('before: lifetime buyer entitled', (await entitledRows(db, 'alice')).length === 1);
  check('before: subscriber entitled', (await entitledRows(db, 'bob')).length === 1);

  const voids = [
    { purchaseToken: T(1), orderId: 'GPA.1111-1111-1111-11111', voidedTimeMillis: String(NOW - 1000), voidedSource: 0, voidedReason: 1 },
    // subscription void, token matches
    { kind: 'androidpublisher#voidedPurchase', purchaseToken: T(2), orderId: 'GPA.2222-2222-2222-22222..1', voidedTimeMillis: String(NOW - 2000), voidedSource: 2, voidedReason: 7 },
    // token unknown to us (e.g. row stored before token rotation) -> order_id fallback
    { purchaseToken: T(99), orderId: 'GPA.3333-3333-3333-33333', voidedTimeMillis: String(NOW - 3000) },
    // already revoked row
    { purchaseToken: T(5), orderId: 'GPA.5555-5555-5555-55555' },
    // void for an order we never saw
    { purchaseToken: T(77), orderId: 'GPA.7777-7777-7777-77777' },
    // nothing to match on
    {},
  ];

  const plan = planVoidMarking(voids, sql.prepare('SELECT * FROM play_purchases').all());
  check('plan: lifetime matched by token', plan[0].matchedBy === 'purchase_token' && plan[0].rows[0].purchase_token === T(1));
  check('plan: unknown token falls back to order_id', plan[2].matchedBy === 'order_id' && plan[2].rows[0].purchase_token === T(3));
  check('plan: unknown order matches nothing', plan[4].matchedBy === null && plan[4].rows.length === 0);

  const first = await markVoidedPlayPurchases(db, voids, NOW);
  check('mark: switched off exactly the three active matches', first.switchedOff === 3, JSON.stringify(first));
  check('mark: counts every void read', first.voided === voids.length);
  check('mark: status is revoked (CHECK allows only active/revoked)', row(sql, T(1)).status === 'revoked');
  check('mark: last_verified_at moved to the sync time', row(sql, T(1)).last_verified_at === NOW);
  check('mark: row kept, account link kept', row(sql, T(1)).account_subject === 'alice' && row(sql, T(1)).order_id === 'GPA.1111-1111-1111-11111');
  check('mark: unrelated subscriber untouched', row(sql, T(4)).status === 'active' && row(sql, T(4)).last_verified_at === 100);
  check('mark: already-revoked row not rewritten', row(sql, T(5)).last_verified_at === 100);

  // --- Entitlement change -----------------------------------------------
  check('after: refunded lifetime loses Pro', (await entitledRows(db, 'alice')).length === 0);
  check('after: refunded yearly subscription loses Pro', (await entitledRows(db, 'bob')).length === 0);
  check('after: order-id-matched monthly loses Pro', (await entitledRows(db, 'carol')).length === 0);
  check('after: unrefunded subscriber keeps Pro', (await entitledRows(db, 'dave')).length === 1);

  const second = await markVoidedPlayPurchases(db, voids, NOW + 86_400_000);
  check('idempotent: re-running the same voids changes nothing', second.switchedOff === 0);
  check('idempotent: last_verified_at not moved by a re-run', row(sql, T(1)).last_verified_at === NOW);

  // A re-verify that wrongly reports the token active again would flip it back;
  // the next daily run (window 3 days) must switch it off again.
  sql.prepare(`UPDATE play_purchases SET status = 'active' WHERE purchase_token = ?`).run(T(2));
  const third = await markVoidedPlayPurchases(db, voids, NOW + 2 * 86_400_000);
  check('reapply: a reactivated voided row is switched off by the next run', third.switchedOff === 1 && row(sql, T(2)).status === 'revoked');

  // Order-id fallback must not fire when the token IS known: a different row
  // that happens to share the order id stays untouched.
  insert.run(T(6), 'pro_monthly', 'GPA.6666-6666-6666-66666', 1, 'fay', 2, 'revoked', 100);
  insert.run(T(7), 'pro_monthly', 'GPA.6666-6666-6666-66666', 1, 'gus', 2, 'active', 100);
  const fallback = await markVoidedPlayPurchases(db, [{ purchaseToken: T(6), orderId: 'GPA.6666-6666-6666-66666' }], NOW);
  check('token known -> order_id fallback skipped', fallback.switchedOff === 0 && row(sql, T(7)).status === 'active');

  let rejected = false;
  try { sql.prepare(`UPDATE play_purchases SET status = 'voided' WHERE purchase_token = ?`).run(T(4)); } catch { rejected = true; }
  check("schema: 'voided' is rejected by the CHECK constraint (why 'revoked' is used)", rejected);
  check('SQL: marking only touches active rows', /WHERE status = 'active'/.test(MARK_VOIDED_SQL));
}

// --- Paging and the request -----------------------------------------------
{
  const url = new URL(voidedPurchasesUrl('com.homedesigner.app', NOW - REFUND_SYNC_WINDOW_MS, 'PAGE2'));
  check('url: voidedpurchases endpoint for the app', url.pathname === '/androidpublisher/v3/applications/com.homedesigner.app/purchases/voidedpurchases');
  check('url: type=1 includes subscriptions', url.searchParams.get('type') === '1');
  check('url: startTime in ms', url.searchParams.get('startTime') === String(NOW - REFUND_SYNC_WINDOW_MS));
  check('url: continuation passed as token', url.searchParams.get('token') === 'PAGE2');
  check('window: daily sync looks back 3 days', REFUND_SYNC_WINDOW_MS === 3 * 86_400_000);
  check('clamp: start older than Play retention is pulled inside 30 days',
    clampVoidedStartTime(NOW - 90 * 86_400_000, NOW) > NOW - PLAY_VOIDED_MAX_AGE_MS);

  const pages = {
    '': { voidedPurchases: [{ purchaseToken: T(1) }, { purchaseToken: T(2) }], tokenPagination: { nextPageToken: 'P2' } },
    P2: { voidedPurchases: [{ purchaseToken: T(3) }], tokenPagination: { nextPageToken: 'P3' } },
    P3: { voidedPurchases: [] },
  };
  const calls = [];
  const fakeFetch = async (u, init) => {
    calls.push({ u, auth: init?.headers?.Authorization });
    const token = new URL(u).searchParams.get('token') ?? '';
    return { ok: true, status: 200, json: async () => pages[token] };
  };
  const listed = await listVoidedPurchases(fakeFetch, 'ACCESS', 'com.homedesigner.app', NOW - 1000, NOW);
  check('paging: follows nextPageToken to the end', listed.length === 3 && calls.length === 3);
  check('paging: bearer token sent', calls.every((c) => c.auth === 'Bearer ACCESS'));

  const loop = async () => ({ ok: true, status: 200, json: async () => ({ voidedPurchases: [{}], tokenPagination: { nextPageToken: 'SAME' } }) });
  const looped = await listVoidedPurchases(loop, 'A', 'com.homedesigner.app', NOW, NOW);
  check('paging: a repeated page token stops instead of looping', looped.length === 2);

  let message = '';
  try {
    await listVoidedPurchases(async () => ({ ok: false, status: 403, json: async () => ({ error: T(1) }) }), 'A', 'p', NOW, NOW);
  } catch (e) { message = e.message; }
  check('errors: HTTP failure throws with status only', message.includes('403') && !message.includes('tok-'));

  const { sql, db, insert } = freshDb();
  insert.run(T(1), 'pro_yearly', 'GPA.1', 1, 'alice', 2, 'active', 100);
  const synced = await syncPlayRefunds(db, fakeFetch, 'ACCESS', 'com.homedesigner.app', NOW);
  check('sync: end to end switches the voided subscriber off', synced.switchedOff === 1 && row(sql, T(1)).status === 'revoked');
  const sinceParam = Number(new URL(calls[calls.length - 3].u).searchParams.get('startTime'));
  check('sync: asks for the last 3 days', sinceParam === NOW - REFUND_SYNC_WINDOW_MS);
}

// --- Re-verify cannot report a refunded purchase as live -------------------
{
  const { activePlaySubscriptionProduct } = entitlements;
  const pro = new Set(['pro_yearly', 'pro_monthly']);
  const future = new Date(NOW + 30 * 86_400_000).toISOString();
  check('re-verify: revoked (refunded) subscription is not Pro',
    activePlaySubscriptionProduct({ subscriptionState: 'SUBSCRIPTION_STATE_EXPIRED', lineItems: [{ productId: 'pro_yearly', expiryTime: future }] }, pro, NOW) === null);
  const worker = readFileSync(join(root, 'workers/design-sync/src/index.ts'), 'utf8');
  check("re-verify: one-time Pro is live only when productsv2 says PURCHASED (refund -> CANCELLED)",
    worker.includes("purchase.purchaseStateContext?.purchaseState === 'PURCHASED' && productId !== null"));
  check('re-verify: an inactive answer writes revoked', worker.includes("UPDATE play_purchases SET status = 'revoked', last_verified_at = ? WHERE purchase_token = ?"));
  check('worker: entitlement uses the shared SELECT', worker.includes('prepare(PLAY_ENTITLED_ROWS_SQL)'));
  check('worker: scheduled handler runs the refund sync', /async scheduled\([\s\S]*?runPlayRefundSync\(env\)/.test(worker));
  const wrangler = readFileSync(join(root, 'workers/design-sync/wrangler.jsonc'), 'utf8');
  check('wrangler: a daily cron is configured', /"crons":\s*\[\s*"17 3 \* \* \*"\s*\]/.test(wrangler));
}

rmSync(dir, { recursive: true, force: true });
if (failures) {
  console.error(`\n${failures} play refund check(s) failed`);
  process.exit(1);
}
console.log('\nplay refunds: all checks passed');
