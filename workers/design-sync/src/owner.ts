// Owner dashboard: GET /v1/owner/dashboard and POST /v1/owner/snapshot.
//
// Business totals for the site owner only. The dashboard takes ?hours=24 for the
// last 24 hours or ?days=1..90 for whole UTC days (default 7). Both routes answer exactly like an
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
import { DAILY_BUDGET_USD } from './design-chat-limits';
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

/** The rows of the "what happened, by detail" query, sorted into what the page shows. */
function sortDetails(rows: DetailRow[]) {
  const proWallShown: Record<string, number> = {};
  const deleteChoice = { shown: 0, tap: 0, confirm: 0 };
  const imports = { ok: 0, fail: 0 };
  /** Failed buy attempts in the store apps by the store's code (and the reason or step where the app knows it). */
  const billingErrors: Record<string, number> = {};
  for (const row of rows) {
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
  return { proWallShown, deleteChoice, imports, billingErrors };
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

  const { proWallShown, deleteChoice, imports, billingErrors } = sortDetails(details.results ?? []);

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

// ---- The period on the owner's screen ------------------------------------------

/** The first day hd_events has rows for (22 Nov 2026), as a UTC day number. */
export const EVENTS_SINCE_DAY = 20779;
/** The website's pages count since the afternoon of VISITORS_SINCE_DAY (27 Dec 2026, 14:35 UTC): a comparison with a stretch that began earlier would show a rise nobody made. */
const SITE_SINCE_MS = Date.UTC(2026, 11, 27, 14, 35);
const HOUR_MS = 3_600_000;

/** One platform's counts. Devices, each counted once, except `sales`, which counts purchases. */
interface PeriodCounts { active: number; first_opens: number; pro_screen: number; buy_tap: number; buy_error: number; checkout: number; paid: number; link_ok: number; link_fail: number; double_pro: number; sales: number; refunded: number }
type PerPlatform<T> = Record<Platform, T>;
interface SiteCounts { page_views: number; arrivals: number; to_app: number }
interface SeriesBucket { at: string; active: PerPlatform<number>; first_opens: PerPlatform<number>; pro_screen: PerPlatform<number>; buy_tap: PerPlatform<number>; sales: PerPlatform<number>; google_ads: number; site: SiteCounts | null }
const perPlatform = <T>(make: () => T): PerPlatform<T> => ({ android: make(), web: make(), ios: make() });
const emptyCounts = (): PeriodCounts => ({ active: 0, first_opens: 0, pro_screen: 0, buy_tap: 0, buy_error: 0, checkout: 0, paid: 0, link_ok: 0, link_fail: 0, double_pro: 0, sales: 0, refunded: 0 });
const BUY_TAP_SQL = `(event = 'pro_buy_tap' OR (event = 'pro_wall_action' AND (detail = 'buy_tap' OR detail LIKE 'buy\\_tap:%' ESCAPE '\\')))`;

export interface OwnerRange {
  /** 24 = the last 24 hours up to this minute, in hours. Otherwise `days` counts. */
  hours?: number;
  /** UTC days, today included. */
  days?: number;
}

/** What the page asked for, held to what the server answers: 24 hours, or 1 to 90 days. */
export function ownerRange(range: OwnerRange): { hours: 24 | null; days: number } {
  if (range.hours === 24) return { hours: 24, days: 1 };
  const days = range.days;
  return { hours: null, days: typeof days === 'number' && Number.isFinite(days) && days >= 1 ? Math.min(OWNER_VISITOR_DAYS_MAX, Math.floor(days)) : OWNER_VISITOR_DAYS_DEFAULT };
}

/** A read whose table may be missing (a later migration) or down: null, so that the rest of the page still loads. */
async function orNull<T>(read: () => Promise<T>): Promise<T | null> {
  try { return await read(); } catch { return null; }
}

/**
 * Everything the page draws for the period on screen, straight from the
 * database: hour by hour for the last 24 hours (24 full hours that end now),
 * day by day (UTC) otherwise, and the same length of time just before it to
 * compare with. The period before ends as far into its last day as we are into
 * today, so half a day is never held against a whole one.
 *
 * `sales` counts purchases as they happen: Google Play and App Store ones when
 * the app hands them to this server, which checks them with the store, and
 * website ones when the checkout reports them. No amounts: those come with the
 * PC's upload. A store purchase can be missing here (an app that never got
 * through to the server), so the stores' own reports stay the last word.
 */
export async function ownerPeriod(db: D1Database, now: number, asked: OwnerRange) {
  const range = ownerRange(asked);
  const step = range.hours ? HOUR_MS : DAY_MS;
  const today = Math.floor(now / DAY_MS);
  const wanted = range.hours ? now - DAY_MS : (today - range.days + 1) * DAY_MS;
  const from = Math.max(wanted, EVENTS_SINCE_DAY * DAY_MS);
  const to = now + 1; // an event of this very millisecond counts
  const length = range.hours ? DAY_MS : range.days * DAY_MS;
  const beforeFrom = wanted - length;
  const beforeTo = range.hours ? wanted : to - length;
  const hasBefore = beforeFrom >= EVENTS_SINCE_DAY * DAY_MS;
  const siteHasBefore = beforeFrom >= SITE_SINCE_MS;
  const oldest = hasBefore ? beforeFrom : from;
  const day = (ms: number) => Math.floor(ms / DAY_MS);
  // An event of this very millisecond belongs to the last hour, not to a 25th one: a device counted in both would be there twice.
  const lastSlot = range.hours ? 23 : Math.floor((now - from) / DAY_MS);

  const counts = `COUNT(DISTINCT install) AS active,
    COUNT(DISTINCT CASE WHEN event = 'app_first_open' THEN install END) AS first_opens,
    COUNT(DISTINCT CASE WHEN event = 'app_first_open' AND source LIKE 'google-ads%' THEN install END) AS google_ads,
    COUNT(DISTINCT CASE WHEN event = 'pro_wall_shown' THEN install END) AS pro_screen,
    COUNT(DISTINCT CASE WHEN ${BUY_TAP_SQL} THEN install END) AS buy_tap`;
  const paidRow = `event = 'pro_checkout' AND detail = 'paid' AND ${WEB_SQL}`;
  const siteCols = `COUNT(CASE WHEN e.event = 'site_view' THEN 1 END) AS page_views,
    COUNT(CASE WHEN e.event = 'site_view' AND e.detail <> 'in' THEN 1 END) AS arrivals,
    COUNT(CASE WHEN e.event = 'site_cta' AND (e.detail = 'app' OR e.detail LIKE 'app:%') THEN 1 END) AS to_app`;
  const siteFrom = `FROM hd_site_events e WHERE e.day >= ? AND e.created_at >= ? AND e.created_at < ? AND e.event <> 'session_time'
    AND NOT EXISTS (SELECT 1 FROM hd_visitors b WHERE b.install = e.install AND (b.device = 'bot' OR b.auto = 1))`;
  type CountRow = { part: string; platform: Platform } & Partial<Record<keyof PeriodCounts | 'google_ads', number>>;
  type StoreRow = { at: number; refunded: number };

  const [series, totals, cohort, details, siteSeries, siteBefore, playSales, appleSales, rhythm, newest] = await Promise.all([
    db.prepare(`SELECT MIN(CAST((created_at - ?) / ? AS INTEGER), ?) AS slot, ${PLATFORM_SQL} AS platform, ${counts},
      COUNT(CASE WHEN ${paidRow} THEN 1 END) AS sales
      FROM hd_events WHERE day >= ? AND created_at >= ? AND created_at < ? AND ${NOT_DEV_SQL} GROUP BY slot, platform`)
      .bind(from, step, lastSlot, day(from), from, to).all<CountRow & { slot: number }>(),
    db.prepare(`SELECT CASE WHEN created_at >= ? THEN 'now' ELSE 'before' END AS part, ${PLATFORM_SQL} AS platform, ${counts},
      COUNT(DISTINCT CASE WHEN event = 'pro_wall_action' AND detail LIKE 'billing\\_error%' ESCAPE '\\' THEN install END) AS buy_error,
      COUNT(DISTINCT CASE WHEN event = 'pro_checkout' AND detail = 'checkout_open' THEN install END) AS checkout,
      COUNT(DISTINCT CASE WHEN event = 'pro_checkout' AND detail = 'paid' THEN install END) AS paid,
      COUNT(DISTINCT CASE WHEN event = 'pro_checkout' AND detail = 'link_ok' THEN install END) AS link_ok,
      COUNT(DISTINCT CASE WHEN event = 'pro_checkout' AND detail = 'link_fail' THEN install END) AS link_fail,
      COUNT(DISTINCT CASE WHEN event = 'pro_checkout' AND detail = 'double_pro' THEN install END) AS double_pro,
      COUNT(CASE WHEN ${paidRow} THEN 1 END) AS sales
      FROM hd_events WHERE day >= ? AND ((created_at >= ? AND created_at < ?) OR (created_at >= ? AND created_at < ?)) AND ${NOT_DEV_SQL}
      GROUP BY part, platform`)
      .bind(from, day(oldest), from, to, oldest, hasBefore ? beforeTo : oldest).all<CountRow>(),
    db.prepare(`SELECT f.platform AS platform, COUNT(DISTINCT f.install) AS first_opens,
      COUNT(DISTINCT CASE WHEN a.event = 'editor_opened' THEN a.install END) AS editor,
      COUNT(DISTINCT CASE WHEN a.event = 'view_3d_opened' THEN a.install END) AS saw_3d,
      COUNT(DISTINCT CASE WHEN a.event = 'pro_wall_shown' THEN a.install END) AS pro_screen,
      COUNT(DISTINCT CASE WHEN ${BUY_TAP_SQL.replace(/\b(event|detail)\b/g, 'a.$1')} THEN a.install END) AS buy_tap,
      COUNT(DISTINCT CASE WHEN a.event = 'pro_checkout' AND a.detail = 'checkout_open' THEN a.install END) AS checkout,
      COUNT(DISTINCT CASE WHEN a.event = 'pro_checkout' AND a.detail = 'paid' THEN a.install END) AS paid
      FROM (SELECT install, MIN(${PLATFORM_SQL}) AS platform FROM hd_events
        WHERE event = 'app_first_open' AND day >= ? AND created_at >= ? AND created_at < ? AND ${NOT_DEV_SQL} GROUP BY install) f
      LEFT JOIN hd_events a ON a.install = f.install AND a.day >= ? AND a.created_at >= ? AND a.created_at < ?
      GROUP BY f.platform`)
      .bind(day(from), from, to, day(from), from, to).all<FunnelRow>(),
    db.prepare(`SELECT event, detail, COUNT(*) AS n FROM hd_events
      WHERE day >= ? AND created_at >= ? AND created_at < ? AND ${NOT_DEV_SQL} AND (event = 'pro_wall_shown' OR event = 'import_result'
        OR (event = 'pro_wall_action' AND (detail LIKE 'delete\\_%' ESCAPE '\\' OR detail LIKE 'billing\\_error%' ESCAPE '\\')))
      GROUP BY event, detail`)
      .bind(day(from), from, to).all<DetailRow>(),
    orNull(() => db.prepare(`SELECT MIN(CAST((e.created_at - ?) / ? AS INTEGER), ?) AS slot, ${siteCols} ${siteFrom} GROUP BY slot`)
      .bind(from, step, lastSlot, day(from), from, to).all<SiteCounts & { slot: number }>()),
    siteHasBefore ? orNull(() => db.prepare(`SELECT ${siteCols} ${siteFrom}`).bind(day(beforeFrom), beforeFrom, beforeTo).first<SiteCounts>()) : null,
    orNull(() => db.prepare("SELECT purchased_at AS at, CASE WHEN status = 'revoked' THEN 1 ELSE 0 END AS refunded FROM play_purchases WHERE purchased_at >= ? AND purchased_at < ?")
      .bind(oldest, to).all<StoreRow>()),
    orNull(() => db.prepare("SELECT purchased_at AS at, CASE WHEN status = 'revoked' THEN 1 ELSE 0 END AS refunded FROM apple_purchases WHERE purchased_at >= ? AND purchased_at < ? AND COALESCE(environment, '') <> 'Sandbox'")
      .bind(oldest, to).all<StoreRow>()),
    // When people use the app: devices per hour of the week (UTC) over the last 28 days, each once per hour.
    db.prepare(`SELECT day % 7 AS weekday, hour, SUM(devices) AS n FROM (
        SELECT day, CAST((created_at % ?) / ? AS INTEGER) AS hour, COUNT(DISTINCT install) AS devices FROM hd_events
        WHERE day BETWEEN ? AND ? AND ${NOT_DEV_SQL} GROUP BY day, hour)
      GROUP BY weekday, hour`)
      .bind(DAY_MS, HOUR_MS, Math.max(EVENTS_SINCE_DAY, today - 28), today - 1).all<{ weekday: number; hour: number; n: number }>(),
    db.prepare('SELECT created_at AS at FROM hd_events ORDER BY id DESC LIMIT 1').first<{ at: number }>(),
  ]);

  const buckets: SeriesBucket[] = [];
  const zero = () => perPlatform(() => 0);
  for (let at = from; at < to - (range.hours ? 1 : 0); at += step) {
    // The site's own pages are counted since VISITORS_SINCE_DAY: before that there is no figure, which is not a 0.
    const counted = siteSeries !== null && at + step > VISITORS_SINCE_DAY * DAY_MS;
    buckets.push({
      at: new Date(at).toISOString(), active: zero(), first_opens: zero(), pro_screen: zero(), buy_tap: zero(), sales: zero(), google_ads: 0,
      site: counted ? { page_views: 0, arrivals: 0, to_app: 0 } : null,
    });
  }
  const bucketAt = (slot: number) => buckets[Math.min(Number(slot), buckets.length - 1)];
  for (const row of series.results ?? []) {
    const bucket = bucketAt(row.slot);
    if (!bucket || !(row.platform in bucket.active)) continue;
    for (const key of ['active', 'first_opens', 'pro_screen', 'buy_tap', 'sales'] as const) bucket[key][row.platform] += Number(row[key] ?? 0);
    bucket.google_ads += Number(row.google_ads ?? 0);
  }
  for (const row of siteSeries?.results ?? []) {
    const bucket = bucketAt(row.slot);
    if (!bucket?.site) continue;
    for (const key of ['page_views', 'arrivals', 'to_app'] as const) bucket.site[key] += Number(row[key] ?? 0);
  }

  const current = perPlatform(emptyCounts);
  const previous = perPlatform(emptyCounts);
  let googleAds = 0;
  for (const row of totals.results ?? []) {
    const into = row.part === 'now' ? current : previous;
    if (!(row.platform in into)) continue;
    for (const key of Object.keys(into[row.platform]) as Array<keyof PeriodCounts>) into[row.platform][key] += Number(row[key] ?? 0);
    if (row.part === 'now') googleAds += Number(row.google_ads ?? 0);
  }
  for (const [platform, rows] of [['android', playSales?.results], ['ios', appleSales?.results]] as const) {
    for (const row of rows ?? []) {
      const at = Number(row.at);
      const into = at >= from ? current : at < beforeTo ? previous : null;
      if (!into) continue;
      into[platform].sales += 1;
      into[platform].refunded += Number(row.refunded);
      if (at >= from) bucketAt(Math.floor((at - from) / step)).sales[platform] += 1;
    }
  }

  const site: SiteCounts | null = siteSeries ? { page_views: 0, arrivals: 0, to_app: 0 } : null;
  if (site) for (const bucket of buckets) for (const key of ['page_views', 'arrivals', 'to_app'] as const) site[key] += bucket.site?.[key] ?? 0;
  const newUsers = perPlatform(emptyFunnel);
  for (const row of cohort.results ?? []) {
    if (!(row.platform in newUsers)) continue;
    const funnel = newUsers[row.platform];
    for (const key of Object.keys(funnel) as Array<keyof FunnelCounts>) funnel[key] = Number(row[key] ?? 0);
  }
  /** Seven days of 24 hours; 0 = Thursday, because day 0 (1 Jan 1970) was one. */
  const week: number[] = Array.from({ length: 168 }, () => 0);
  for (const row of rhythm.results ?? []) week[Number(row.weekday) * 24 + Number(row.hour)] = Number(row.n);

  return {
    window: {
      hours: range.hours, days: range.days, unit: range.hours ? 'hour' : 'day', from: new Date(from).toISOString(), to: new Date(now).toISOString(),
      before: hasBefore ? { from: new Date(beforeFrom).toISOString(), to: new Date(beforeTo).toISOString() } : null,
      eventsSince: isoDay(EVENTS_SINCE_DAY), siteSince: isoDay(VISITORS_SINCE_DAY),
    },
    newestEventAt: newest ? new Date(Number(newest.at)).toISOString() : null,
    buckets,
    now: current,
    before: hasBefore ? previous : null,
    googleAds,
    site,
    siteBefore: siteBefore ? { page_views: Number(siteBefore.page_views), arrivals: Number(siteBefore.arrivals), to_app: Number(siteBefore.to_app) } : null,
    salesFrom: { android: playSales !== null, web: true, ios: appleSales !== null },
    newUsers,
    ...sortDetails(details.results ?? []),
    hoursOfWeek: week,
  };
}

type Cell = string | number | null;
export interface OwnerVisitors {
  /** hours = 24: the last 24 hours up to now, not whole days. */
  window: { from: string; to: string; days: number; hours?: 24 };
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
export async function ownerVisitors(db: D1Database, now: number, days: number = OWNER_VISITOR_DAYS_DEFAULT, hours?: number): Promise<OwnerVisitors | { error: string }> {
  const today = Math.floor(now / DAY_MS);
  const last24 = hours === 24;
  const span = last24 ? 1 : Number.isFinite(days) ? Math.max(1, Math.min(OWNER_VISITOR_DAYS_MAX, Math.floor(days))) : OWNER_VISITOR_DAYS_DEFAULT;
  const since = last24 ? Math.floor((now - DAY_MS) / DAY_MS) : today - span + 1;
  try {
    const sections = visitorSections(last24 ? { since, today, fromMs: now - DAY_MS } : { since, today });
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
    return { window: { from: isoDay(since), to: isoDay(today), days: span, ...(last24 ? { hours: 24 as const } : {}) }, collectedSince: isoDay(VISITORS_SINCE_DAY), tables, days: series };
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
  /** Period on the owner's screen, in days (default 7). */
  visitorDays?: number;
  /** 24 = the last 24 hours instead of whole days. */
  hours?: number;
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

/** The design chat (/app/?chat) in the period asked for: how far its visitors came, and what it cost. */
export async function ownerDesignChat(db: D1Database, now: number, asked: OwnerRange) {
  const since = now - (asked.hours ? asked.hours * 3_600_000 : (asked.days ?? 7) * DAY_MS);
  const day = Math.floor(since / DAY_MS);
  const did = (event: string, details: string) => `COUNT(DISTINCT CASE WHEN e.event = '${event}' AND e.detail IN (${details}) THEN e.install END)`;
  const [steps, messages] = await Promise.all([
    // Only what a browser did after it had opened the chat.
    db.prepare(`WITH chat AS (SELECT install, MIN(created_at) AS at FROM hd_events WHERE event = 'design_chat' AND day >= ? AND created_at >= ? AND ${NOT_DEV_SQL} GROUP BY install)
      SELECT COUNT(DISTINCT chat.install) AS opened, ${did('design_chat', "'sent'")} AS sent, ${did('design_chat', "'home', 'kitchen'")} AS designed,
        ${did('design_chat', "'to_app', 'export'")} AS toApp, COUNT(DISTINCT CASE WHEN e.event = 'pro_wall_shown' THEN e.install END) AS wall,
        ${did('pro_checkout', "'checkout_open'")} AS checkout, ${did('pro_checkout', "'paid'")} AS paid
      FROM chat LEFT JOIN hd_events e ON e.install = chat.install AND e.day >= ? AND e.created_at >= chat.at`).bind(day, since, day).first<Record<string, number>>(),
    db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(outcome = 'failed'), 0) AS failed, COALESCE(SUM(cost_usd), 0) AS cost FROM design_chat WHERE day >= ? AND created_at >= ?`)
      .bind(day, since).first<{ n: number; failed: number; cost: number }>(),
  ]);
  const count = (key: string) => Number(steps?.[key] ?? 0);
  return {
    opened: count('opened'), sent: count('sent'), designed: count('designed'), toApp: count('toApp'), wall: count('wall'), checkout: count('checkout'), paid: count('paid'),
    messages: Number(messages?.n ?? 0), failed: Number(messages?.failed ?? 0), costUsd: Math.round(Number(messages?.cost ?? 0) * 100) / 100,
    dailyLimitUsd: DAILY_BUDGET_USD,
  };
}

/** The dashboard body: live usage and website visitors from D1 plus the latest PC snapshot. */
export async function buildOwnerDashboard(deps: Pick<OwnerDeps, 'db' | 'bucket' | 'now' | 'visitorDays' | 'hours'>): Promise<Record<string, unknown>> {
  const now = deps.now ?? Date.now();
  const [telemetry, period, visitors, snapshot, designChat] = await Promise.all([
    ownerTelemetry(deps.db, now),
    // The page still loads without it: it then shows what the server sent before this block existed.
    orNull(() => ownerPeriod(deps.db, now, { hours: deps.hours, days: deps.visitorDays })),
    ownerVisitors(deps.db, now, deps.visitorDays, deps.hours),
    readOwnerSnapshot(deps.bucket),
    orNull(() => ownerDesignChat(deps.db, now, { hours: deps.hours, days: deps.visitorDays })),
  ]);
  return { generatedAt: new Date(now).toISOString(), telemetry, ...(period ? { period } : {}), ...(designChat ? { designChat } : {}), visitors, snapshot };
}

/**
 * The dashboard body, or null when the caller is not the owner (the route then
 * answers the unknown-route 404). `authenticate` is index.ts's Google ID-token
 * check; any throw from it is a non-owner.
 */
export async function ownerDashboard(request: Request, deps: OwnerDeps): Promise<Record<string, unknown> | null> {
  if (!(await requestIsOwner(request, deps))) return null;
  const query = new URL(request.url).searchParams;
  if (query.get('hours') === '24') return buildOwnerDashboard({ ...deps, hours: 24 });
  const asked = Number(query.get('days') ?? '');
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
