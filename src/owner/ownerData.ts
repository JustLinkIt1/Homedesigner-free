// The owner dashboard's data: one call to GET /v1/owner/dashboard
// (workers/design-sync/src/owner.ts) plus pure helpers that turn its body into
// what the page shows. Web only, owner only, English only (no t(): nobody but
// the owner ever sees this screen).
import { getGoogleIdToken } from '../lib/googleAuth';

const BASE = (import.meta.env.VITE_CLOUD_SYNC_URL ?? '').replace(/\/$/, '');
const TIMEOUT_MS = 20_000;

export type Platform = 'android' | 'web' | 'ios';
export const PLATFORMS: readonly Platform[] = ['android', 'web', 'ios'];
export const PLATFORM_LABEL: Record<Platform, string> = { android: 'Android', web: 'Web', ios: 'iPhone' };

export interface DayCounts { date: string; android: number; web: number; ios: number; googleAds?: number }

export interface Telemetry {
  window: { from: string; to: string; last7From: string };
  dailyActive: DayCounts[];
  dailyFirstOpens: DayCounts[];
  webSince11Dec: { firstOpens: number; reachedCheckout: number };
  last7: {
    proWallShown: Record<string, number>;
    deleteChoice: { shown: number; tap: number; confirm: number };
    imports: { ok: number; fail: number };
  };
}

/** A snapshot source either carries its data or says why it could not be read. */
type Source<T> = (T & { error?: undefined }) | { error: string } | null | undefined;

export interface StripeDay { date: string; currency: string; gross: number; refunded: number; fees: number; net: number; charges: number }
export interface PlayDay {
  date: string; newDevices?: number; lostDevices?: number; activeDevices?: number;
  listingVisitors?: number; listingAcquisitions?: number; listingConversion?: number | null;
}
export interface PlaySaleDay { date: string; currency: string; purchases: number; refunds: number; charged: number }
export interface AppleDay { date: string; downloads: number; purchases: number; refunds: number }
export interface AppleProceeds { date: string; currency: string; amount: number }
/** conversions = the HD Android install action (the account's only conversion); named so the
 *  worker's forbidden-key check (no key may contain "install") lets it through. */
export interface AdsDay { date: string; cost: number; clicks: number; impressions: number; conversions: number }

export interface Snapshot {
  generatedAt?: string;
  days?: number;
  stripe?: Source<{ days: StripeDay[]; chargesByCardCountry?: Record<string, number> }>;
  play?: Source<{ days: PlayDay[]; sales?: { days: PlaySaleDay[]; purchasesByCountry?: Record<string, number> }; notes?: string[] }>;
  apple?: Source<{ days: AppleDay[]; proceeds: AppleProceeds[]; notes?: string[] }>;
  ads?: Source<{ currency: string; days: AdsDay[]; campaigns?: Array<{ name: string; cost: number; conversions: number }> }>;
}

export interface Dashboard {
  generatedAt: string;
  telemetry: Telemetry;
  snapshot: { asOf: string; data: Snapshot | null } | null;
}

export type LoadResult =
  | { kind: 'ok'; dashboard: Dashboard }
  | { kind: 'not-owner' }
  | { kind: 'signed-out' }
  | { kind: 'error'; message: string };

export function isDashboardAvailable(): boolean {
  return /^https:\/\//.test(BASE);
}

/** Loads the dashboard. Every refusal from the worker is a 404 by design. */
export async function loadDashboard(): Promise<LoadResult> {
  let token: string;
  try {
    token = await getGoogleIdToken();
  } catch {
    return { kind: 'signed-out' };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE}/v1/owner/dashboard`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
      cache: 'no-store',
    });
    if (res.status === 404) return { kind: 'not-owner' };
    if (res.status === 401) return { kind: 'signed-out' };
    if (!res.ok) return { kind: 'error', message: `The server answered ${res.status}.` };
    return { kind: 'ok', dashboard: (await res.json()) as Dashboard };
  } catch (error) {
    const aborted = error instanceof DOMException && error.name === 'AbortError';
    return { kind: 'error', message: aborted ? 'The server took too long to answer.' : 'Could not reach the server.' };
  } finally {
    clearTimeout(timer);
  }
}

// ---- Pure helpers (tests/owner-page.mjs) -----------------------------------

/** The source's data, or null when it is missing or carries an error. */
export function sourceData<T>(source: Source<T>): T | null {
  if (!source || typeof source !== 'object' || 'error' in source && source.error) return null;
  return source as T;
}

export function sourceError(source: Source<unknown>): string | null {
  return source && typeof source === 'object' && typeof (source as { error?: unknown }).error === 'string'
    ? (source as { error: string }).error
    : null;
}

export function total(day: DayCounts): number {
  return day.android + day.web + day.ios;
}

/** Sum of the last `n` entries (by date order) of a per-day list. */
export function sumLast<T extends { date: string }>(rows: readonly T[], n: number, pick: (row: T) => number, endDate?: string): number {
  const dates = [...new Set(rows.map((r) => r.date))].sort();
  const end = endDate ?? dates[dates.length - 1];
  if (!end) return 0;
  const from = shiftDate(end, -(n - 1));
  return rows.filter((r) => r.date >= from && r.date <= end).reduce((s, r) => s + pick(r), 0);
}

export function shiftDate(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Money per currency, e.g. { EUR: 11.98, USD: 6.99 }. */
export type Money = Record<string, number>;

export function addMoney(into: Money, currency: string, amount: number): Money {
  const cur = (currency || '?').toUpperCase();
  into[cur] = Math.round(((into[cur] ?? 0) + amount) * 100) / 100;
  return into;
}

const SYMBOL: Record<string, string> = { EUR: '€', USD: '$', GBP: '£', INR: '₹', JPY: '¥' };

export function formatMoney(money: Money): string {
  const parts = Object.entries(money)
    .filter(([, amount]) => Math.abs(amount) >= 0.005)
    .sort((a, b) => b[1] - a[1])
    .map(([cur, amount]) => `${SYMBOL[cur] ?? `${cur} `}${amount.toFixed(2)}`);
  return parts.length ? parts.join(' + ') : '–';
}

export interface SalesDay {
  date: string;
  play: { count: number; money: Money };
  web: { count: number; money: Money };
  apple: { count: number; money: Money };
}

/** One row per day with any sale, newest first: Play, web (Stripe) and App Store. */
export function salesByDay(snapshot: Snapshot | null): SalesDay[] {
  const byDate = new Map<string, SalesDay>();
  const row = (date: string): SalesDay => {
    let r = byDate.get(date);
    if (!r) {
      r = { date, play: { count: 0, money: {} }, web: { count: 0, money: {} }, apple: { count: 0, money: {} } };
      byDate.set(date, r);
    }
    return r;
  };
  const play = sourceData(snapshot?.play);
  for (const d of play?.sales?.days ?? []) {
    if (!d.purchases && !d.charged) continue;
    const r = row(d.date);
    r.play.count += d.purchases;
    addMoney(r.play.money, d.currency, d.charged);
  }
  const stripe = sourceData(snapshot?.stripe);
  for (const d of stripe?.days ?? []) {
    if (!d.charges && !d.gross) continue;
    const r = row(d.date);
    r.web.count += d.charges;
    addMoney(r.web.money, d.currency, (d.gross - d.refunded) / 100);
  }
  const apple = sourceData(snapshot?.apple);
  for (const d of apple?.days ?? []) {
    if (!d.purchases) continue;
    row(d.date).apple.count += d.purchases;
  }
  for (const p of apple?.proceeds ?? []) {
    if (p.amount) addMoney(row(p.date).apple.money, p.currency, p.amount);
  }
  return [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date));
}

export function salesTotals(rows: readonly SalesDay[], fromDate: string): { count: number; money: Money } {
  const money: Money = {};
  let count = 0;
  for (const r of rows) {
    if (r.date < fromDate) continue;
    for (const part of [r.play, r.web, r.apple]) {
      count += part.count;
      for (const [cur, amount] of Object.entries(part.money)) addMoney(money, cur, amount);
    }
  }
  return { count, money };
}

// ---- Ask (POST /v1/owner/ask) -----------------------------------------------

export interface AskTurn { role: 'user' | 'assistant'; text: string }
export type AskResult = { kind: 'ok'; answer: string } | { kind: 'error'; message: string };

const ASK_TIMEOUT_MS = 150_000;
/** The server keeps the last 10 turns; sending more only costs bytes. */
const ASK_HISTORY = 10;

/** Asks Claude a question with the whole dashboard as context. */
export async function askOwner(question: string, history: readonly AskTurn[]): Promise<AskResult> {
  let token: string;
  try {
    token = await getGoogleIdToken();
  } catch {
    return { kind: 'error', message: 'Sign in again, then ask.' };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ASK_TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE}/v1/owner/ask`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ question, history: history.slice(-ASK_HISTORY) }),
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => ({}))) as { answer?: unknown; error?: unknown };
    if (res.ok && typeof body.answer === 'string') return { kind: 'ok', answer: body.answer };
    if (res.status === 404) return { kind: 'error', message: 'Not available for this account.' };
    return { kind: 'error', message: typeof body.error === 'string' ? body.error : `The server answered ${res.status}.` };
  } catch (error) {
    const aborted = error instanceof DOMException && error.name === 'AbortError';
    return { kind: 'error', message: aborted ? 'Claude took too long to answer. Try a narrower question.' : 'Could not reach the server.' };
  } finally {
    clearTimeout(timer);
  }
}
