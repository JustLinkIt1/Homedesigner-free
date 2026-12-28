// App Store purchase checks (workers/design-sync/src/apple.ts) against a fake
// App Store Server API: the Worker must believe Apple, never the device.
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { removeAtExit } from './temp-dir.mjs';
import { build } from 'esbuild';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { generateKeyPairSync } from 'node:crypto';

const root = process.cwd();
const rootImport = root.replaceAll('\\', '/');
const dir = mkdtempSync(join(tmpdir(), 'hdapple-'));
removeAtExit(dir);
const entry = join(root, '.apple-entry.tmp.ts');
writeFileSync(entry, `export * from '${rootImport}/workers/design-sync/src/apple.ts';\n`);
const out = join(dir, 'bundle.mjs');
let mod;
try {
  await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: out });
  mod = await import(pathToFileURL(out).href);
} finally {
  rmSync(entry, { force: true });
}
const { verifyAppleTransaction, validTransactionId, readTransactionInfo, appleConfigured, APPLE_BUNDLE_ID } = mod;

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : ` — ${detail}`}`);
  if (!ok) failures += 1;
};

// A throwaway P-256 key, generated per run: the fake Apple only checks that a
// bearer token is sent; signing with it proves the JWT path works end to end.
const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const env = {
  APPLE_IAP_KEY_ID: 'TESTKEY123',
  APPLE_IAP_ISSUER_ID: '00000000-0000-0000-0000-000000000000',
  APPLE_IAP_PRIVATE_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }),
};

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jws = (payload) => `${b64({ alg: 'ES256' })}.${b64(payload)}.sig`;
const NOW = Date.UTC(2026, 11, 9, 12);
const DAY = 86_400_000;
const tx = (over) => ({
  transactionId: '2000000001', originalTransactionId: '2000000001', productId: 'pro_lifetime',
  bundleId: APPLE_BUNDLE_ID, purchaseDate: NOW - DAY, type: 'Non-Consumable', environment: 'Production', ...over,
});

let routes = {};
let calls = [];
globalThis.fetch = async (url, init) => {
  calls.push({ url: String(url), auth: init?.headers?.Authorization ?? '' });
  const hit = routes[String(url)];
  if (!hit) return new Response('{}', { status: 404 });
  return new Response(JSON.stringify(hit), { status: 200 });
};
const PROD = 'https://api.storekit.itunes.apple.com/inApps/v1';
const SANDBOX = 'https://api.storekit-sandbox.itunes.apple.com/inApps/v1';

check('configured only with all three secrets', appleConfigured(env) && !appleConfigured({ ...env, APPLE_IAP_PRIVATE_KEY: '' }));
check('transaction ids are decimal strings', validTransactionId('2000000001') && !validTransactionId('abc') && !validTransactionId(12) && !validTransactionId('1'.repeat(31)));
check('readTransactionInfo reads a JWS payload', readTransactionInfo(jws(tx({})))?.productId === 'pro_lifetime');
check('readTransactionInfo rejects junk', readTransactionInfo('nope') === null && readTransactionInfo(42) === null);

routes = { [`${PROD}/transactions/2000000001`]: { signedTransactionInfo: jws(tx({})) } };
calls = [];
let r = await verifyAppleTransaction(env, '2000000001', undefined, NOW);
check('lifetime purchase is active', r.active && r.productId === 'pro_lifetime' && r.environment === 'Production', JSON.stringify(r));
check('asks Apple with a bearer JWT', calls[0]?.auth.startsWith('Bearer ey'), calls[0]?.auth.slice(0, 12));

routes = { [`${PROD}/transactions/2000000001`]: { signedTransactionInfo: jws(tx({ revocationDate: NOW - 1000 })) } };
r = await verifyAppleTransaction(env, '2000000001', undefined, NOW);
check('refunded lifetime is not active', !r.active && r.originalTransactionId === '2000000001');

routes = { [`${PROD}/transactions/2000000001`]: { signedTransactionInfo: jws(tx({ bundleId: 'com.other.app' })) } };
r = await verifyAppleTransaction(env, '2000000001', undefined, NOW);
check('another app\'s transaction is refused', !r.active && r.productId === null);

routes = { [`${PROD}/transactions/2000000001`]: { signedTransactionInfo: jws(tx({ productId: 'points_2000' })) } };
r = await verifyAppleTransaction(env, '2000000001', undefined, NOW);
check('a non-Pro product does not unlock Pro', !r.active);

routes = { [`${SANDBOX}/transactions/2000000001`]: { signedTransactionInfo: jws(tx({ environment: 'Sandbox' })) } };
calls = [];
r = await verifyAppleTransaction(env, '2000000001', undefined, NOW);
check('TestFlight / App Review sandbox purchases are found', r.active && r.environment === 'Sandbox' && calls.length === 2);

routes = {};
r = await verifyAppleTransaction(env, '2000000001', undefined, NOW);
check('unknown transaction is inactive, not an error', !r.active && r.productId === null);

const sub = (over) => tx({ productId: 'pro_monthly', type: 'Auto-Renewable Subscription', expiresDate: NOW + 20 * DAY, ...over });
const subStatus = (status, latest) => ({ data: [{ subscriptionGroupIdentifier: 'g', lastTransactions: [{ originalTransactionId: '2000000001', status, signedTransactionInfo: jws(latest) }] }] });
routes = {
  [`${PROD}/transactions/2000000001`]: { signedTransactionInfo: jws(sub({ expiresDate: NOW - 10 * DAY })) },
  [`${PROD}/subscriptions/2000000001`]: subStatus(1, sub({ transactionId: '2000000009', expiresDate: NOW + 20 * DAY })),
};
r = await verifyAppleTransaction(env, '2000000001', undefined, NOW);
check('renewed subscription is active even from an old transaction', r.active && r.transactionId === '2000000009' && r.expiresAt === NOW + 20 * DAY, JSON.stringify(r));

routes[`${PROD}/subscriptions/2000000001`] = subStatus(2, sub({ expiresDate: NOW - DAY }));
r = await verifyAppleTransaction(env, '2000000001', undefined, NOW);
check('expired subscription is not active', !r.active);

routes[`${PROD}/subscriptions/2000000001`] = subStatus(4, sub({ expiresDate: NOW - DAY }));
r = await verifyAppleTransaction(env, '2000000001', undefined, NOW);
check('billing grace period keeps Pro', r.active);

routes[`${PROD}/subscriptions/2000000001`] = subStatus(5, sub({}));
r = await verifyAppleTransaction(env, '2000000001', undefined, NOW);
check('revoked subscription (family sharing / refund) is not active', !r.active);

rmSync(dir, { recursive: true, force: true });
if (failures) { console.log(`APPLE BILLING: ${failures} failed`); process.exit(1); }
console.log('APPLE BILLING: all green');
