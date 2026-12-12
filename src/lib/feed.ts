// The Home tab's news. The feed is a small JSON file per language published
// with the web app (public/feed/v1/<lang>.json, so homedesignerapp.com/app/feed/v1/…),
// and the same file ships inside the app as the offline copy. News can change
// without an app release: the Android app asks the site first and falls back to
// its bundled copy.
//
// Everything in a feed file is treated as text. Bodies are a short list of
// blocks drawn with the app's own components (no HTML, no WebView), pictures
// may only come from the app or from homedesignerapp.com, and an action can
// only open one of a fixed set of places in the app.
import { Capacitor } from '@capacitor/core';
import { APP_VERSION } from './appInfo';

export type FeedKind = 'update' | 'ideas' | 'news' | 'tip';
export type PicKind = 'r3d' | 'plan' | 'ai';
export type FeedTarget = 'templates' | 'projects' | 'pro' | 'template:courtyard' | 'template:modern';

export type FeedBlock =
  | { p: string }
  | { h: string; icon?: string; n?: number }
  | { list: string[] }
  | { fig: { img: string; cap: string; kind: PicKind } }
  | { try: string; target?: FeedTarget }
  | { note: string }
  | { sign: string };

export interface FeedItem {
  id: string;
  type: FeedKind;
  /** ISO date; shown formatted on the device. */
  date: string;
  title: string;
  teaser: string;
  image: string;
  imageKind: PicKind;
  alt: string;
  action?: { label: string; target: FeedTarget };
  body: FeedBlock[];
}

export interface Feed {
  items: FeedItem[];
  /** The language the items are written in ('en' when the app's language has no file yet). */
  lang: string;
}

// The web app is served under /app/ on the site (scripts/assemble-web.mjs).
export const SITE = 'https://homedesignerapp.com/app/';
const CACHE_PREFIX = 'hd.feed.';
const MAX_AGE_MS = 6 * 60 * 60 * 1000;
const KINDS: FeedKind[] = ['update', 'ideas', 'news', 'tip'];
const PIC_KINDS: PicKind[] = ['r3d', 'plan', 'ai'];
const TARGETS: FeedTarget[] = ['templates', 'projects', 'pro', 'template:courtyard', 'template:modern'];

const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');

/** A picture path the app will show: one of its own files, or one on the site. */
function safeImage(v: unknown): string {
  const s = str(v, 300);
  if (/^https:\/\/homedesignerapp\.com\/[\w\-./]+\.(webp|jpg|jpeg|png)$/.test(s)) return s;
  if (/^[\w-]+(\/[\w\-.]+)+\.(webp|jpg|jpeg|png)$/.test(s) && !s.includes('..')) return s;
  return '';
}

/** Turn a feed picture path into a URL that works on the web and in the Android app. */
export function feedImageUrl(image: string): string {
  return /^https:\/\//.test(image) ? image : `${import.meta.env.BASE_URL}${image}`;
}

function versionAtLeast(have: string, need: string): boolean {
  const a = have.split(/[.-]/).map((n) => parseInt(n, 10));
  const b = need.split('.').map((n) => parseInt(n, 10));
  if (a.slice(0, 3).some((n) => !Number.isFinite(n)) || a.slice(0, 3).every((n) => n === 0)) return true; // dev build
  for (let i = 0; i < 3; i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  }
  return true;
}

function cleanBlock(raw: unknown): FeedBlock | null {
  if (!raw || typeof raw !== 'object') return null;
  const b = raw as Record<string, unknown>;
  if (typeof b.p === 'string') return { p: str(b.p, 2000) };
  if (typeof b.h === 'string') {
    return { h: str(b.h, 160), ...(typeof b.icon === 'string' ? { icon: str(b.icon, 24) } : {}), ...(typeof b.n === 'number' ? { n: Math.round(b.n) } : {}) };
  }
  if (Array.isArray(b.list)) return { list: b.list.map((x) => str(x, 600)).filter(Boolean).slice(0, 20) };
  if (b.fig && typeof b.fig === 'object') {
    const f = b.fig as Record<string, unknown>;
    const img = safeImage(f.img);
    const kind = PIC_KINDS.includes(f.kind as PicKind) ? (f.kind as PicKind) : 'r3d';
    return img ? { fig: { img, cap: str(f.cap, 200), kind } } : null;
  }
  if (typeof b.try === 'string') {
    return { try: str(b.try, 600), ...(TARGETS.includes(b.target as FeedTarget) ? { target: b.target as FeedTarget } : {}) };
  }
  if (typeof b.note === 'string') return { note: str(b.note, 600) };
  if (typeof b.sign === 'string') return { sign: str(b.sign, 120) };
  return null;
}

/** Keep only well-formed items this version can show, newest first. */
export function cleanFeed(raw: unknown, today = new Date().toISOString().slice(0, 10)): FeedItem[] {
  const list = raw && typeof raw === 'object' && Array.isArray((raw as { items?: unknown }).items)
    ? (raw as { items: unknown[] }).items
    : [];
  const items: FeedItem[] = [];
  for (const entry of list.slice(0, 30)) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    const id = str(e.id, 64);
    const date = str(e.date, 10);
    const title = str(e.title, 200);
    const image = safeImage(e.image);
    if (!id || !title || !image || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    if (!KINDS.includes(e.type as FeedKind)) continue; // a kind this version cannot draw
    if (typeof e.minVersion === 'string' && !versionAtLeast(APP_VERSION, e.minVersion)) continue;
    if (typeof e.expires === 'string' && e.expires < today) continue;
    const act = e.action as { label?: unknown; target?: unknown } | undefined;
    const action = act && TARGETS.includes(act.target as FeedTarget) && str(act.label, 60)
      ? { label: str(act.label, 60), target: act.target as FeedTarget }
      : undefined;
    const body = (Array.isArray(e.body) ? e.body : []).slice(0, 120).map(cleanBlock).filter((b): b is FeedBlock => !!b);
    items.push({
      id, date, title, image, action, body,
      type: e.type as FeedKind,
      teaser: str(e.teaser, 400),
      imageKind: PIC_KINDS.includes(e.imageKind as PicKind) ? (e.imageKind as PicKind) : 'r3d',
      alt: str(e.alt, 200),
    });
  }
  return items.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

interface Cached { at: number; lang: string; raw: unknown }

function readCache(lang: string): Cached | null {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + lang);
    const c = raw ? (JSON.parse(raw) as Cached) : null;
    return c && typeof c.at === 'number' ? c : null;
  } catch {
    return null;
  }
}

/** The last feed this device saw, without touching the network. */
export function cachedFeed(lang: string): Feed | null {
  const c = readCache(lang);
  if (!c) return null;
  const items = cleanFeed(c.raw);
  return items.length ? { items, lang: c.lang } : null;
}

export async function getJson(url: string): Promise<unknown | null> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const res = await fetch(url, { signal: ctl.signal, cache: 'no-cache', credentials: 'omit' });
    if (!res.ok) return null;
    return (await res.json()) as unknown;
  } catch {
    return null; // offline, blocked, or not JSON (a missing language file)
  } finally {
    clearTimeout(timer);
  }
}

/** Fetch the feed for a language. Uses the saved copy when it is under six
 *  hours old. Returns null when there is nothing to show (offline, first run). */
export async function loadFeed(lang: string, force = false): Promise<Feed | null> {
  const cached = readCache(lang);
  if (!force && cached && Date.now() - cached.at < MAX_AGE_MS) {
    const items = cleanFeed(cached.raw);
    if (items.length) return { items, lang: cached.lang };
  }
  // The Android app asks the site first, so news needs no app update, then its
  // own bundled copy. On the web the bundled copy is the site's file.
  const bases = Capacitor.isNativePlatform() ? [SITE, import.meta.env.BASE_URL] : [import.meta.env.BASE_URL];
  const langs = lang === 'en' ? ['en'] : [lang, 'en'];
  for (const base of bases) {
    for (const l of langs) {
      const raw = await getJson(`${base}feed/v1/${l}.json`);
      const items = cleanFeed(raw);
      if (!items.length) continue;
      try {
        localStorage.setItem(CACHE_PREFIX + lang, JSON.stringify({ at: Date.now(), lang: l, raw } satisfies Cached));
      } catch {
        // No room to cache: show it anyway.
      }
      return { items, lang: l };
    }
  }
  return cachedFeed(lang);
}
