// Owner dashboard: GET /v1/owner/dashboard and POST /v1/owner/snapshot.
//
// Business totals for the site owner only. The dashboard takes ?days=1..90 for
// the period of its website-visitor tables (default 7). Both routes answer exactly like an
// unknown route (the caller's 404) on every failure, so nobody else can tell
// they exist:
//  - the dashboard needs a Google ID token that verifies (index.ts
//    authenticate(), passed in), a verified email, and that email in the
//    OWNER_EMAILS secret (comma-separated; unset or empty means nobody);
//  - the snapshot upload needs an HMAC-SHA256 over `${ts}.${rawBody}` keyed by
//    OWNER_SNAPSHOT_SECRET, with ts (unix seconds) within 10 minutes.
//
// Totals only, in both directions: never an install id, email, order id or
// anything about a buyer. The snapshot is refused if any key looks like one.
// It is stored as one object in the existing R2 bucket (no table, no
// migration); deleting the object withdraws it.
//
// Self-contained apart from the shared constant-time compare, so tests run it
// against the real hd_events migration without standing up a Worker.
import { timingSafeEqual } from './stripe';
import { VISITORS_SINCE_DAY, visitorSections } from './visitor-report';

export interface OwnerIdentity {
  email: string | null;
  emailVerified: boolean;
}

/** The R2 object holding the latest uploaded sales snapshot. */
export const OWNER_SNAPSHOT_KEY = 'owner/snapshot.json';
export const OWNER_SNAPSHOT_MAX_BYTES = 64 * 1024;
export const OWNER_SNAPSHOT_SKEW_S = 600;
/** Web first opens are counted from the day the web funnel events shipped. */
export const WEB_FUNNEL_SINCE_MS = Date.UTC(2026, 11, 11);
/** Keys a snapshot may never carry (buyer data, ids). */
const FORBIDDEN_KEY = /install|email|order|buyer|customer/i;

const DAY_MS = 86_400_000;

/** Platform of an event row, from the session `source` the app sent
 *  (src/lib/events.ts readSource): the web always sends 'web' (its landing tag
 *  rides on app_first_open's detail), iOS sends 'ios', and Android sends its Play
 *  install referrer, which includes the site's own links ('website:*', 'seo:*'):
 *  those are Android installs that came from the website, not web users.
 *  Local development ('web-dev') is left out of every count. */
const PLATFORM_SQL = `CASE WHEN source = 'ios' THEN 'ios' WHEN source = 'web' THEN 'web' ELSE 'android' END`;
const WEB_SQL = `(source = 'web')`;
const NOT_DEV_SQL = `(source IS NULL OR source <> 'web-dev')`;

/** True only for a verified email listed in OWNER_EMAILS. Default deny. */
export function isOwner(identity: OwnerIdentity | null, ownerEmails: string | undefined): boolean {
  if (!identity || identity.emailVerified !== true || typeof identity.email !== 'string') return false;
  const email = identity.email.trim().toLowerCase();
  if (!email) return false;
  const allowed = (ownerEmails ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
  return allowed.includes(email);
}

type Platform = 'android' | 'web' | 'ios';
interface DayRow { day: number; platform: Platform; n: number; ads?: number }
interface DetailRow { event: string; detail: string | null; n: number }
interface FunnelCounts { first_opens: number; editor: number; saw_3d: number; pro_screen: number; buy_tap: number; checkout: number; paid: number }
interface FunnelRow extends FunnelCounts { platform: Platform }
const emptyFunnel = (): FunnelCounts => ({ first_opens: 0, editor: 0, saw_3d: 0, pro_screen: 0, buy_tap: 0, checkout: 0, paid: 0 });
interface BuyingCounts { pro_screen: number; buy_tap: number; buy_error: number; checkout: number; paid: number; link_ok: number; link_fail: number; double_pro: number }
interface BuyingRow extends BuyingCounts { platform: Platform }
const emptyBuying = (): BuyingCounts => ({ pro_screen: 0, buy_tap: 0, buy_error: 0, checkout: 0, paid: 0, link_ok: 0, link_fail: 0, double_pro: 0 });

function isoDay(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

function dailySeries(rows: DayRow[], firstDay: number, lastDay: number, withAds: boolean) {
  const out: Array<Record<string, string | number>> = [];
  for (let day = firstDay; day <= lastDay; day += 1) {
    const entry: Record<string, string | number> = { date: isoDay(day), android: 0, web: 0, ios: 0 };
    if (withAds) entry.googleAds = 0;
    out.push(entry);
  }
  for (const row of rows) {
    const entry = out[row.day - firstDay];
    if (!entry) continue;
    entry[row.platform] = Number(entry[row.platform] ?? 0) + Number(row.n);
    if (withAds) entry.googleAds = Number(entry.googleAds) + Number(row.ads ?? 0);
  }
  return out;
}

/** Live telemetry totals from hd_events: a handful of GROUP BY queries, day and created_at bounded. */
export async function ownerTelemetry(db: D1Database, now: number) {
  const today = Math.floor(now / DAY_MS);
  const firstDay = today - 13;
  const since14 = firstDay * DAY_MS;
  const weekDay = today - 6;
  const since7 = weekDay * DAY_MS;
  const funnelDay = Math.floor(WEB_FUNNEL_SINCE_MS / DAY_MS);

  const [actives, firstOpens, funnel, details, cohort, refused, buyers] = await Promise.all([
    db.prepare(`SELECT day, ${PLATFORM_SQL} AS platform, COUNT(DISTINCT install) AS n
      FROM hd_events WHERE day >= ? AND created_at >= ? AND ${NOT_DEV_SQL} GROUP BY day, platform`)
      .bind(firstDay, since14).all<DayRow>(),
    db.prepare(`SELECT day, ${PLATFORM_SQL} AS platform, COUNT(DISTINCT install) AS n,
      COUNT(DISTINCT CASE WHEN source LIKE 'google-ads%' THEN install END) AS ads
      FROM hd_events WHERE event = 'app_first_open' AND day >= ? AND created_at >= ? AND ${NOT_DEV_SQL}
      GROUP BY day, platform`)
      .bind(firstDay, since14).all<DayRow>(),
    db.prepare(`SELECT COUNT(DISTINCT f.install) AS opens, COUNT(DISTINCT c.install) AS checkouts
      FROM hd_events f LEFT JOIN hd_events c ON c.install = f.install AND c.event = 'pro_checkout'
        AND c.detail = 'checkout_open' AND c.day >= ? AND c.created_at >= ?
      WHERE f.event = 'app_first_open' AND f.day >= ? AND f.created_at >= ? AND ${WEB_SQL.replace(/source/g, 'f.source')}`)
      .bind(funnelDay, WEB_FUNNEL_SINCE_MS, funnelDay, WEB_FUNNEL_SINCE_MS).first<{ opens: number; checkouts: number }>(),
    db.prepare(`SELECT event, detail, COUNT(*) AS n FROM hd_events
      WHERE day >= ? AND created_at >= ? AND (event = 'pro_wall_shown' OR event = 'import_result'
        OR (event = 'pro_wall_action' AND (detail LIKE 'delete\\_%' ESCAPE '\\' OR detail LIKE 'billing\\_error%' ESCAPE '\\')))
      GROUP BY event, detail`)
      .bind(weekDay, since7).all<DetailRow>(),
    // How far the devices that first opened the app in the last 7 days have got.
    db.prepare(`SELECT f.platform AS platform, COUNT(DISTINCT f.install) AS first_opens,
      COUNT(DISTINCT CASE WHEN a.event = 'editor_opened' THEN a.install END) AS editor,
      COUNT(DISTINCT CASE WHEN a.event = 'view_3d_opened' THEN a.install END) AS saw_3d,
      COUNT(DISTINCT CASE WHEN a.event = 'pro_wall_shown' THEN a.install END) AS pro_screen,
      COUNT(DISTINCT CASE WHEN a.event = 'pro_buy_tap' OR (a.event = 'pro_wall_action'
        AND (a.detail = 'buy_tap' OR a.detail LIKE 'buy\\_tap:%' ESCAPE '\\')) THEN a.install END) AS buy_tap,
      COUNT(DISTINCT CASE WHEN a.event = 'pro_checkout' AND a.detail = 'checkout_open' THEN a.install END) AS checkout,
      COUNT(DISTINCT CASE WHEN a.event = 'pro_checkout' AND a.detail = 'paid' THEN a.install END) AS paid
      FROM (SELECT install, MIN(${PLATFORM_SQL}) AS platform FROM hd_events
        WHERE event = 'app_first_open' AND day >= ? AND created_at >= ? AND ${NOT_DEV_SQL} GROUP BY install) f
      LEFT JOIN hd_events a ON a.install = f.install AND a.day >= ? AND a.created_at >= ?
      GROUP BY f.platform`)
      .bind(weekDay, since7, weekDay, since7).all<FunnelRow>(),
    // Event batches the server refused (hd-events.ts countRefusal). The table
    // came with a later migration than hd_events, so its absence is not an error.
    // Wrapped whole: a missing table may fail when the query is prepared or when it runs.
    (async () => {
      try {
        return await db.prepare('SELECT reason, SUM(n) AS n FROM hd_event_refusals WHERE day >= ? GROUP BY reason')
          .bind(weekDay).all<{ reason: string; n: number }>();
      } catch {
        return null;
      }
    })(),
    // The buying steps of the last 7 days, every device (not only new ones).
    // "paid" exists on the web only: the store apps do not log purchases here.
    db.prepare(`SELECT ${PLATFORM_SQL} AS platform,
      COUNT(DISTINCT CASE WHEN event = 'pro_wall_shown' THEN install END) AS pro_screen,
      COUNT(DISTINCT CASE WHEN event = 'pro_buy_tap' OR (event = 'pro_wall_action'
        AND (detail = 'buy_tap' OR detail LIKE 'buy\\_tap:%' ESCAPE '\\')) THEN install END) AS buy_tap,
      COUNT(DISTINCT CASE WHEN event = 'pro_wall_action' AND detail LIKE 'billing\\_error%' ESCAPE '\\' THEN install END) AS buy_error,
      COUNT(DISTINCT CASE WHEN event = 'pro_checkout' AND detail = 'checkout_open' THEN install END) AS checkout,
      COUNT(DISTINCT CASE WHEN event = 'pro_checkout' AND detail = 'paid' THEN install END) AS paid,
      COUNT(DISTINCT CASE WHEN event = 'pro_checkout' AND detail = 'link_ok' THEN install END) AS link_ok,
      COUNT(DISTINCT CASE WHEN event = 'pro_checkout' AND detail = 'link_fail' THEN install END) AS link_fail,
      COUNT(DISTINCT CASE WHEN event = 'pro_checkout' AND detail = 'double_pro' THEN install END) AS double_pro
      FROM hd_events WHERE day >= ? AND created_at >= ? AND ${NOT_DEV_SQL}
        AND event IN ('pro_wall_shown', 'pro_buy_tap', 'pro_wall_action', 'pro_checkout')
      GROUP BY platform`)
      .bind(weekDay, since7).all<BuyingRow>(),
  ]);

  const proWallShown: Record<string, number> = {};
  const deleteChoice = { shown: 0, tap: 0, confirm: 0 };
  const imports = { ok: 0, fail: 0 };
  /** Failed Android buy attempts by Google's code (and the reason or step where the app knows it). */
  const billingErrors: Record<string, number> = {};
  for (const row of details.results ?? []) {
    const n = Number(row.n);
    const detail = row.detail ?? '(none)';
    if (row.event === 'pro_wall_shown') proWallShown[detail] = (proWallShown[detail] ?? 0) + n;
    else if (row.event === 'import_result') {
      if (detail === 'ok') imports.ok += n;
      else if (detail.startsWith('fail')) imports.fail += n;
    } else if (row.event === 'pro_wall_action') {
      const stage = detail.split(':')[0];
      if (stage === 'delete_shown') deleteChoice.shown += n;
      else if (stage === 'delete_tap') deleteChoice.tap += n;
      else if (stage === 'delete_confirm') deleteChoice.confirm += n;
      else if (stage === 'billing_error') {
        const code = detail.slice('billing_error:'.length) || 'other';
        billingErrors[code] = (billingErrors[code] ?? 0) + n;
      }
    }
  }

  const newUsers7 = { android: emptyFunnel(), web: emptyFunnel(), ios: emptyFunnel() };
  for (const row of cohort.results ?? []) {
    if (!(row.platform in newUsers7)) continue;
    newUsers7[row.platform] = {
      first_opens: Number(row.first_opens), editor: Number(row.editor), saw_3d: Number(row.saw_3d), pro_screen: Number(row.pro_screen),
      buy_tap: Number(row.buy_tap), checkout: Number(row.checkout), paid: Number(row.paid),
    };
  }
  const buying = { android: emptyBuying(), web: emptyBuying(), ios: emptyBuying() };
  for (const row of buyers.results ?? []) {
    if (!(row.platform in buying)) continue;
    const counts = emptyBuying();
    for (const key of Object.keys(counts) as Array<keyof BuyingCounts>) counts[key] = Number(row[key] ?? 0);
    buying[row.platform] = counts;
  }
  const refusedEvents: Record<string, number> | null = refused
    ? Object.fromEntries((refused.results ?? []).map((row) => [String(row.reason), Number(row.n)]))
    : null;

  return {
    window: { from: isoDay(firstDay), to: isoDay(today), last7From: isoDay(weekDay) },
    dailyActive: dailySeries(actives.results ?? [], firstDay, today, false),
    dailyFirstOpens: dailySeries(firstOpens.results ?? [], firstDay, today, true),
    webSince11Dec: { firstOpens: Number(funnel?.opens ?? 0), reachedCheckout: Number(funnel?.checkouts ?? 0) },
    last7: { proWallShown, deleteChoice, imports, newUsers: newUsers7, buying, billingErrors, refusedEvents },
  };
}

type Cell = string | number | null;
export interface OwnerVisitors {
  window: { from: string; to: string; days: number };
  /** The day the visitor tables started to fill. */
  collectedSince: string;
  /** One list of rows per table of visitor-report.ts, by its key. */
  tables: Record<string, Array<Record<string, Cell>>>;
  /** Site page views per UTC day of the window, days without any included. */
  days: Array<{ date: string; page_views: number; arrivals: number; to_app: number }>;
}

export const OWNER_VISITOR_DAYS_DEFAULT = 7;
export const OWNER_VISITOR_DAYS_MAX = 90;

/**
 * Who visits the website and what they do there, for the last `days` UTC days
 * (today included): the tables of visitor-report.ts. Counts only. Never
 * throws: a failed read (the tables are not there yet, D1 is down) becomes
 * { error }, so it cannot turn the owner's dashboard into a 404.
 */
export async function ownerVisitors(db: D1Database, now: number, days: number = OWNER_VISITOR_DAYS_DEFAULT): Promise<OwnerVisitors | { error: string }> {
  const today = Math.floor(now / DAY_MS);
  const span = Number.isFinite(days) ? Math.max(1, Math.min(OWNER_VISITOR_DAYS_MAX, Math.floor(days))) : OWNER_VISITOR_DAYS_DEFAULT;
  const since = today - span + 1;
  try {
    const sections = visitorSections({ since, today });
    const results = await Promise.all(sections.map((section) => db.prepare(section.sql).all<Record<string, Cell>>()));
    const tables: OwnerVisitors['tables'] = {};
    sections.forEach((section, i) => { tables[section.key] = results[i].results ?? []; });
    const perDay = new Map((tables.site_days ?? []).map((row) => [Number(row.day), row]));
    delete tables.site_days;
    const series: OwnerVisitors['days'] = [];
    for (let day = Math.max(since, VISITORS_SINCE_DAY); day <= today; day += 1) {
      const row = perDay.get(day);
      series.push({ date: isoDay(day), page_views: Number(row?.page_views ?? 0), arrivals: Number(row?.arrivals ?? 0), to_app: Number(row?.to_app ?? 0) });
    }
    return { window: { from: isoDay(since), to: isoDay(today), days: span }, collectedSince: isoDay(VISITORS_SINCE_DAY), tables, days: series };
  } catch (error) {
    const text = error instanceof Error ? error.message : '';
    return { error: /no such table/i.test(text) ? 'The visitor tables are not in the database yet.' : 'The visitor tables could not be read.' };
  }
}

export async function readOwnerSnapshot(bucket: R2Bucket): Promise<{ asOf: string; data: unknown } | null> {
  const object = await bucket.get(OWNER_SNAPSHOT_KEY);
  if (!object) return null;
  try {
    const parsed = JSON.parse(await object.text()) as { asOf?: unknown; data?: unknown };
    return typeof parsed.asOf === 'string' ? { asOf: parsed.asOf, data: parsed.data ?? null } : null;
  } catch {
    return null;
  }
}

export interface OwnerDeps {
  authenticate: (request: Request) => Promise<OwnerIdentity>;
  ownerEmails: string | undefined;
  db: D1Database;
  bucket: R2Bucket;
  now?: number;
  /** Period of the website-visitor tables, in days (default 7). */
  visitorDays?: number;
}

/** True only for a verified Google token whose verified email is in OWNER_EMAILS. */
export async function requestIsOwner(request: Request, deps: Pick<OwnerDeps, 'authenticate' | 'ownerEmails'>): Promise<boolean> {
  // No owners configured: skip token verification entirely.
  if (!(deps.ownerEmails ?? '').trim()) return false;
  let identity: OwnerIdentity;
  try {
    identity = await deps.authenticate(request);
  } catch {
    return false;
  }
  return isOwner(identity, deps.ownerEmails);
}

/** The dashboard body: live usage and website visitors from D1 plus the latest PC snapshot. */
export async function buildOwnerDashboard(deps: Pick<OwnerDeps, 'db' | 'bucket' | 'now' | 'visitorDays'>): Promise<Record<string, unknown>> {
  const now = deps.now ?? Date.now();
  const [telemetry, visitors, snapshot] = await Promise.all([
    ownerTelemetry(deps.db, now),
    ownerVisitors(deps.db, now, deps.visitorDays),
    readOwnerSnapshot(deps.bucket),
  ]);
  return { generatedAt: new Date(now).toISOString(), telemetry, visitors, snapshot };
}

/**
 * The dashboard body, or null when the caller is not the owner (the route then
 * answers the unknown-route 404). `authenticate` is index.ts's Google ID-token
 * check; any throw from it is a non-owner.
 */
export async function ownerDashboard(request: Request, deps: OwnerDeps): Promise<Record<string, unknown> | null> {
  if (!(await requestIsOwner(request, deps))) return null;
  const asked = Number(new URL(request.url).searchParams.get('days') ?? '');
  return buildOwnerDashboard(Number.isFinite(asked) && asked >= 1 ? { ...deps, visitorDays: asked } : deps);
}

async function hmacHex(secret: string, message: Uint8Array<ArrayBuffer>): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, message);
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Reads at most `max` bytes; null if the body is larger. */
export async function boundedBytes(request: Request, max: number): Promise<Uint8Array | null> {
  const declared = Number(request.headers.get('Content-Length') ?? '0');
  if (Number.isFinite(declared) && declared > max) return null;
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.byteLength; }
  return out;
}

function hasForbiddenKey(value: unknown, depth = 0): boolean {
  if (depth > 12) return true;
  if (Array.isArray(value)) return value.some((item) => hasForbiddenKey(item, depth + 1));
  if (value && typeof value === 'object') {
    return Object.entries(value).some(([key, item]) => FORBIDDEN_KEY.test(key) || hasForbiddenKey(item, depth + 1));
  }
  return false;
}

/**
 * Stores an uploaded snapshot. Returns true when stored; false on any failure
 * (the route then answers the unknown-route 404, whatever went wrong).
 */
export async function ownerSnapshotUpload(
  request: Request,
  deps: { secret: string | undefined; bucket: R2Bucket; now?: number },
): Promise<boolean> {
  const secret = deps.secret ?? '';
  if (secret.length < 32) return false;
  const tsHeader = request.headers.get('x-owner-ts') ?? '';
  const signature = (request.headers.get('x-owner-signature') ?? '').trim().toLowerCase();
  if (!/^\d{9,11}$/.test(tsHeader) || !/^[0-9a-f]{64}$/.test(signature)) return false;
  const now = deps.now ?? Date.now();
  const ts = Number(tsHeader);
  if (Math.abs(Math.floor(now / 1000) - ts) > OWNER_SNAPSHOT_SKEW_S) return false;
  const body = await boundedBytes(request, OWNER_SNAPSHOT_MAX_BYTES);
  if (!body) return false;
  const prefix = new TextEncoder().encode(`${tsHeader}.`);
  const message = new Uint8Array(prefix.byteLength + body.byteLength);
  message.set(prefix, 0);
  message.set(body, prefix.byteLength);
  if (!timingSafeEqual(signature, await hmacHex(secret, message))) return false;
  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder().decode(body));
  } catch {
    return false;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data) || hasForbiddenKey(data)) return false;
  await deps.bucket.put(OWNER_SNAPSHOT_KEY, JSON.stringify({ asOf: new Date(ts * 1000).toISOString(), data }), {
    httpMetadata: { contentType: 'application/json' },
  });
  return true;
}
