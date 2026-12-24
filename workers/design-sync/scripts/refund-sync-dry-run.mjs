#!/usr/bin/env node
// Dry run of the daily Play refund sync. Reads Google Play's voided purchases
// and a local JSON export of play_purchases, and prints what the cron WOULD
// switch off. Writes nothing anywhere: no D1, no Play mutation.
//
//   node workers/design-sync/scripts/refund-sync-dry-run.mjs \
//     --sa C:\Users\User\.secrets\homedesigner-play-sa.json \
//     --rows play-purchases.json [--days 90]
//
// Needs Node >= 23.6 (imports the Worker's TypeScript planner directly, so the
// dry run matches exactly like the cron does).
//
// --rows: an array of rows, or the output of
//   npx wrangler d1 execute homedesigner-community --remote --json --command
//     "SELECT order_id, product_id, status, substr(purchase_token, 1, 24) AS purchase_token_prefix FROM play_purchases"
// Accepted token columns (first one present wins):
//   purchase_token_sha256  hex SHA-256 of the full token
//   purchase_token_prefix  leading characters of the token (>= 12)
//   purchase_token         full token, a 64-hex SHA-256, or a prefix (>= 12)
// Leave account_subject out of the export; it is never needed or printed.
//
// Output never contains purchase tokens, account ids or the service-account
// key. Play keeps voided purchases for 30 days only, so --days above 30 is
// clamped to Play's retention.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { importPKCS8, SignJWT } from 'jose';
import {
  PLAY_VOIDED_MAX_AGE_MS, VOIDED_REASON_LABELS, VOIDED_SOURCE_LABELS,
  listVoidedPurchases, planVoidMarking,
} from '../src/play-refunds.ts';

const PACKAGE = 'com.homedesigner.app';
const DAY = 24 * 60 * 60 * 1000;

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

function fail(message) {
  console.error(`refund dry run: ${message}`);
  process.exit(1);
}

const saPath = arg('sa', 'C:\\Users\\User\\.secrets\\homedesigner-play-sa.json');
const rowsPath = arg('rows');
const days = Number(arg('days', '90'));
if (!rowsPath) fail('pass --rows <play_purchases export .json>');
if (!Number.isFinite(days) || days <= 0) fail('--days must be a positive number');

function loadRows(path) {
  let parsed;
  try { parsed = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')); } catch { fail('could not read --rows as JSON'); }
  // wrangler d1 execute --json: [{ results: [...], success, meta }]
  if (Array.isArray(parsed) && parsed.length > 0 && parsed.every((p) => p && Array.isArray(p.results))) {
    parsed = parsed.flatMap((p) => p.results);
  } else if (parsed && Array.isArray(parsed.results)) {
    parsed = parsed.results;
  }
  if (!Array.isArray(parsed)) fail('--rows must be an array of play_purchases rows');
  return parsed.map((r) => {
    const sha = r.purchase_token_sha256 ?? (/^[0-9a-f]{64}$/i.test(r.purchase_token ?? '') ? r.purchase_token : null);
    const prefix = r.purchase_token_prefix ?? (!sha ? r.purchase_token : null);
    return {
      order_id: r.order_id ?? null,
      product_id: r.product_id ?? null,
      status: String(r.status ?? 'unknown'),
      tokenSha: sha ? String(sha).toLowerCase() : null,
      tokenPrefix: prefix ? String(prefix) : null,
    };
  });
}

function tokenMatches(voidToken, row) {
  if (row.tokenSha) return createHash('sha256').update(voidToken).digest('hex') === row.tokenSha;
  if (row.tokenPrefix) {
    if (row.tokenPrefix === voidToken) return true;
    return row.tokenPrefix.length >= 12 && voidToken.startsWith(row.tokenPrefix);
  }
  return false;
}

async function accessToken(path) {
  let sa;
  try { sa = JSON.parse(readFileSync(path, 'utf8')); } catch { fail('could not read the service-account JSON'); }
  if (!sa?.client_email || !sa?.private_key) fail('service-account JSON is incomplete');
  const tokenUri = sa.token_uri || 'https://oauth2.googleapis.com/token';
  const now = Math.floor(Date.now() / 1000);
  let assertion;
  try {
    const key = await importPKCS8(sa.private_key, 'RS256');
    assertion = await new SignJWT({ scope: 'https://www.googleapis.com/auth/androidpublisher' })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
      .setIssuer(sa.client_email).setAudience(tokenUri)
      .setIssuedAt(now).setExpirationTime(now + 3600)
      .sign(key);
  } catch { fail('could not sign with the service-account key'); }
  const response = await fetch(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  });
  if (!response.ok) fail(`Google rejected the service account (${response.status})`);
  const body = await response.json();
  if (!body.access_token) fail('Google returned no access token');
  return body.access_token;
}

const label = (labels, code) => (code === undefined || code === null
  ? 'n/a' : `${code} ${labels[code] ?? 'unknown'}`);
const iso = (ms) => (ms && Number.isFinite(Number(ms)) ? new Date(Number(ms)).toISOString() : 'n/a');

const rows = loadRows(rowsPath);
const now = Date.now();
const requested = now - days * DAY;
if (days * DAY > PLAY_VOIDED_MAX_AGE_MS) {
  console.log(`note: asked for ${days} days; Play keeps voided purchases for 30 days, so this covers the last 30.`);
}
const token = await accessToken(saPath);
let voids;
try {
  voids = await listVoidedPurchases(fetch, token, PACKAGE, requested, now);
} catch (error) {
  fail(error instanceof Error ? error.message : 'voided purchases lookup failed');
}
voids.sort((a, b) => Number(b.voidedTimeMillis ?? 0) - Number(a.voidedTimeMillis ?? 0));

const plan = planVoidMarking(voids, rows, tokenMatches);
let wouldSwitch = 0;
console.log(`play_purchases rows loaded: ${rows.length}; voided purchases from Play: ${voids.length}\n`);
for (const { voided, matchedBy, rows: hits } of plan) {
  const head = [
    `order ${voided.orderId ?? 'n/a'}`,
    `voided ${iso(voided.voidedTimeMillis)}`,
    `source ${label(VOIDED_SOURCE_LABELS, voided.voidedSource)}`,
    `reason ${label(VOIDED_REASON_LABELS, voided.voidedReason)}`,
  ];
  if (hits.length === 0) {
    console.log(`${head.join(' | ')} | product n/a | would switch off: no (no matching row)`);
    continue;
  }
  for (const hit of hits) {
    const yes = hit.status === 'active';
    if (yes) wouldSwitch += 1;
    console.log(`${head.join(' | ')} | product ${hit.product_id ?? 'n/a'} | matched by ${matchedBy}`
      + ` | would switch off: ${yes ? 'yes' : 'no'} (status now ${hit.status})`);
  }
}
console.log(`\nwould switch off ${wouldSwitch} row(s). Dry run: nothing was written.`);
