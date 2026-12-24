// Google Play refunds -> Pro. Once a day the Worker reads Play's voided
// purchases (refunds, chargebacks, cancellations) and switches the matching
// play_purchases rows off, so a refunded order stops unlocking Pro within 24 h.
//
// Kept free of the Worker's Env and of any runtime import so that
//   - tests/play-refunds.mjs can run the real SQL against node:sqlite, and
//   - scripts/refund-sync-dry-run.mjs can import this file directly (Node strips
//     the types), so the dry run plans with exactly the logic the cron applies.
// Only erasable TypeScript syntax belongs here for that reason (no enums, no
// parameter properties, no namespaces).
//
// Status vocabulary: play_purchases.status has CHECK (status IN ('active',
// 'revoked')) since migration 0003, so a voided row is stored as 'revoked' --
// the same state the verify path already writes when Play stops reporting a
// purchase as PURCHASED. A 'voided' value would need a table rebuild migration.

export const PLAY_VOIDED_PURCHASES_TYPE_INCLUDING_SUBSCRIPTIONS = 1;
/** How far back the daily sync looks. Three days so a missed or failed run is
 *  caught by the next two, and a row reactivated by a re-verify within that
 *  window is switched off again. */
export const REFUND_SYNC_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;
/** Play only keeps voided purchases for the past 30 days. */
export const PLAY_VOIDED_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_PAGES = 100;

/** The SELECT that decides Play Pro (`playEntitled` in index.ts). Exported so
 *  the tests run the same statement the Worker runs. Only 'active' rows grant
 *  Pro, whatever the product (pro_monthly, pro_yearly, pro_lifetime). */
export const PLAY_ENTITLED_ROWS_SQL =
  `SELECT purchase_token, product_id, account_subject, status, last_verified_at
     FROM play_purchases WHERE account_subject = ? AND status = 'active'`;

/** Switch off one voided purchase: by purchase_token, else (no row holds that
 *  token) by order_id. Only touches active rows, so it is idempotent: a second
 *  run changes nothing and does not move last_verified_at again.
 *  Binds: now, token, token, orderId, orderId, token. */
export const MARK_VOIDED_SQL =
  `UPDATE play_purchases SET status = 'revoked', last_verified_at = ?
    WHERE status = 'active'
      AND (
        (? IS NOT NULL AND purchase_token = ?)
        OR (? IS NOT NULL AND order_id = ?
            AND NOT EXISTS (SELECT 1 FROM play_purchases p WHERE p.purchase_token = ?))
      )`;

/** One entry of purchases.voidedpurchases.list. Numbers arrive as strings for
 *  the *Millis fields and as numbers for the enums. */
export interface VoidedPurchase {
  kind?: string;
  purchaseToken?: string;
  orderId?: string;
  purchaseTimeMillis?: string;
  voidedTimeMillis?: string;
  voidedSource?: number;
  voidedReason?: number;
  voidedQuantity?: number;
}

interface VoidedPurchasesPage {
  voidedPurchases?: VoidedPurchase[];
  tokenPagination?: { nextPageToken?: string };
}

/** Labels from the Voided Purchases API guide. Unknown codes print as numbers. */
export const VOIDED_SOURCE_LABELS: Readonly<Record<number, string>> = {
  0: 'user',
  1: 'developer',
  2: 'google',
};
export const VOIDED_REASON_LABELS: Readonly<Record<number, string>> = {
  0: 'other',
  1: 'remorse',
  2: 'not_received',
  3: 'defective',
  4: 'accidental_purchase',
  5: 'fraud',
  6: 'friendly_fraud',
  7: 'chargeback',
  8: 'unacknowledged_purchase',
};

export function voidedPurchasesUrl(packageName: string, startTime: number, pageToken?: string): string {
  const params = new URLSearchParams({
    startTime: String(Math.floor(startTime)),
    type: String(PLAY_VOIDED_PURCHASES_TYPE_INCLUDING_SUBSCRIPTIONS),
    maxResults: '1000',
  });
  if (pageToken) params.set('token', pageToken);
  return `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${packageName}`
    + `/purchases/voidedpurchases?${params}`;
}

/** Play only serves the last 30 days; clamp a longer request to one hour
 *  inside that so clock skew cannot push it over. */
export function clampVoidedStartTime(startTime: number, now: number): number {
  return Math.max(startTime, now - PLAY_VOIDED_MAX_AGE_MS + 60 * 60 * 1000);
}

type FetchLike = (url: string, init?: { headers?: Record<string, string> }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

/** Every voided purchase since `startTime`, following nextPageToken. Errors
 *  carry the HTTP status only, never a response body (it can echo tokens). */
export async function listVoidedPurchases(
  fetchFn: FetchLike,
  accessToken: string,
  packageName: string,
  startTime: number,
  now = Date.now(),
): Promise<VoidedPurchase[]> {
  const start = clampVoidedStartTime(startTime, now);
  const all: VoidedPurchase[] = [];
  const seen = new Set<string>();
  let pageToken: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const response = await fetchFn(voidedPurchasesUrl(packageName, start, pageToken), {
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
    });
    if (!response.ok) throw new Error(`Google Play voided purchases lookup failed (${response.status})`);
    const body = await response.json() as VoidedPurchasesPage;
    all.push(...(body.voidedPurchases ?? []));
    const next = body.tokenPagination?.nextPageToken;
    if (!next || seen.has(next)) return all;
    seen.add(next);
    pageToken = next;
  }
  throw new Error('Google Play voided purchases did not finish paging');
}

/** The subset of a play_purchases row the planner needs. */
export interface PlayPurchaseRowLite {
  purchase_token?: string | null;
  order_id?: string | null;
  product_id?: string | null;
  status: string;
}

export interface VoidMatch<Row extends PlayPurchaseRowLite> {
  voided: VoidedPurchase;
  matchedBy: 'purchase_token' | 'order_id' | null;
  rows: Row[];
}

/** Which rows each void hits: rows holding its purchase token, else rows with
 *  its order id. `tokenMatches` lets the dry run compare against a hashed or
 *  truncated export; the Worker compares exactly. Mirrors MARK_VOIDED_SQL. */
export function planVoidMarking<Row extends PlayPurchaseRowLite>(
  voids: VoidedPurchase[],
  rows: Row[],
  tokenMatches: (voidToken: string, row: Row) => boolean = (token, row) => row.purchase_token === token,
): VoidMatch<Row>[] {
  return voids.map((voided) => {
    const token = voided.purchaseToken;
    const byToken = token ? rows.filter((row) => tokenMatches(token, row)) : [];
    if (byToken.length > 0) return { voided, matchedBy: 'purchase_token', rows: byToken };
    const orderId = voided.orderId;
    const byOrder = orderId ? rows.filter((row) => row.order_id === orderId) : [];
    if (byOrder.length > 0) return { voided, matchedBy: 'order_id', rows: byOrder };
    return { voided, matchedBy: null, rows: [] };
  });
}

/** Minimal D1 surface, so tests can pass a node:sqlite adapter. */
export interface D1Like {
  prepare(sql: string): { bind(...values: unknown[]): D1StatementLike };
  batch(statements: D1StatementLike[]): Promise<Array<{ meta: { changes?: number } }>>;
}
type D1StatementLike = unknown;

export interface RefundSyncResult {
  voided: number;
  switchedOff: number;
}

/** Apply voids to play_purchases. Only 'active' rows change; nothing is
 *  deleted, so the receipt history (and account link) is kept. */
export async function markVoidedPlayPurchases(
  db: D1Like,
  voids: VoidedPurchase[],
  now = Date.now(),
): Promise<RefundSyncResult> {
  const usable = voids.filter((v) => v.purchaseToken || v.orderId);
  let switchedOff = 0;
  for (let i = 0; i < usable.length; i += 50) {
    const chunk = usable.slice(i, i + 50);
    const results = await db.batch(chunk.map((v) => {
      const token = v.purchaseToken ?? null;
      const orderId = v.orderId ?? null;
      return db.prepare(MARK_VOIDED_SQL).bind(now, token, token, orderId, orderId, token);
    }));
    for (const result of results) switchedOff += result.meta.changes ?? 0;
  }
  return { voided: voids.length, switchedOff };
}

/** The daily job: list the last `windowMs` of voids and switch them off. */
export async function syncPlayRefunds(
  db: D1Like,
  fetchFn: FetchLike,
  accessToken: string,
  packageName: string,
  now = Date.now(),
  windowMs = REFUND_SYNC_WINDOW_MS,
): Promise<RefundSyncResult> {
  const voids = await listVoidedPurchases(fetchFn, accessToken, packageName, now - windowMs, now);
  return markVoidedPlayPurchases(db, voids, now);
}
