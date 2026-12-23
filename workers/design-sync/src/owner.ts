// Owner dashboard: GET /v1/owner/dashboard and POST /v1/owner/snapshot.
//
// Business totals for the site owner only. Both routes answer exactly like an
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

/** Live telemetry totals from hd_events: four GROUP BY queries, day and created_at bounded. */
export async function ownerTelemetry(db: D1Database, now: number) {
  const today = Math.floor(now / DAY_MS);
  const firstDay = today - 13;
  const since14 = firstDay * DAY_MS;
  const weekDay = today - 6;
  const since7 = weekDay * DAY_MS;
  const funnelDay = Math.floor(WEB_FUNNEL_SINCE_MS / DAY_MS);

  const [actives, firstOpens, funnel, details] = await Promise.all([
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
        OR (event = 'pro_wall_action' AND detail LIKE 'delete\\_%' ESCAPE '\\'))
      GROUP BY event, detail`)
      .bind(weekDay, since7).all<DetailRow>(),
  ]);

  const proWallShown: Record<string, number> = {};
  const deleteChoice = { shown: 0, tap: 0, confirm: 0 };
  const imports = { ok: 0, fail: 0 };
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
    }
  }

  return {
    window: { from: isoDay(firstDay), to: isoDay(today), last7From: isoDay(weekDay) },
    dailyActive: dailySeries(actives.results ?? [], firstDay, today, false),
    dailyFirstOpens: dailySeries(firstOpens.results ?? [], firstDay, today, true),
    webSince11Dec: { firstOpens: Number(funnel?.opens ?? 0), reachedCheckout: Number(funnel?.checkouts ?? 0) },
    last7: { proWallShown, deleteChoice, imports },
  };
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

/** The dashboard body: live usage from hd_events plus the latest PC snapshot. */
export async function buildOwnerDashboard(deps: Pick<OwnerDeps, 'db' | 'bucket' | 'now'>): Promise<Record<string, unknown>> {
  const now = deps.now ?? Date.now();
  const [telemetry, snapshot] = await Promise.all([ownerTelemetry(deps.db, now), readOwnerSnapshot(deps.bucket)]);
  return { generatedAt: new Date(now).toISOString(), telemetry, snapshot };
}

/**
 * The dashboard body, or null when the caller is not the owner (the route then
 * answers the unknown-route 404). `authenticate` is index.ts's Google ID-token
 * check; any throw from it is a non-owner.
 */
export async function ownerDashboard(request: Request, deps: OwnerDeps): Promise<Record<string, unknown> | null> {
  if (!(await requestIsOwner(request, deps))) return null;
  return buildOwnerDashboard(deps);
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
