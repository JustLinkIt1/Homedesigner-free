// The design competition: the app hands out a starter home (walls, doors and
// windows, data/competitionPlan.ts), people finish and furnish it, and post a
// picture of the result in the community Showcase. The team picks a winner,
// who gets Pro Lifetime.
//
// Whether one is running, and until when, is a small file on the site
// (competition/v1.json), so a competition can be opened, extended or closed
// without an app update:
//   { "version": 1, "id": "c1", "active": true, "closes": "2027-01-31", "winner": "" }
// `closes` is the last day entries count (to the end of that day, UTC).
// `winner` is the winner's community handle, filled in after judging.
// Entries are forum threads, so there is nothing to upload from the app: the
// forum already has sign-in, pictures, reporting and moderation.
import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { COMMUNITY_URL } from './appInfo';
import { SITE, getJson } from './feed';

export interface Competition {
  id: string;
  /** Last day for entries, YYYY-MM-DD. */
  closes: string;
  /** Community handle of the winner, once there is one. */
  winner?: string;
}

/** Where a competition stands: taking entries, being judged, or decided. */
export type CompetitionStage = 'open' | 'judging' | 'won';

const CACHE_KEY = 'homedesigner.competition.v1';
const MAX_AGE_MS = 6 * 60 * 60 * 1000;
/** A finished competition leaves the Home screen this long after its last day. */
const SHOWN_AFTER_MS = 30 * 86400000;

/** The competition in a config file, or null when none is running or the file
 *  is not one we understand. */
export function cleanCompetition(raw: unknown): Competition | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.version !== 1 || r.active !== true) return null;
  if (typeof r.id !== 'string' || !/^[a-z0-9-]{1,24}$/.test(r.id)) return null;
  if (typeof r.closes !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(r.closes) || Number.isNaN(endOf(r.closes))) return null;
  const winner = typeof r.winner === 'string' && /^[A-Za-z0-9_.-]{1,40}$/.test(r.winner) ? r.winner : undefined;
  return { id: r.id, closes: r.closes, ...(winner ? { winner } : {}) };
}

/** The last millisecond of a YYYY-MM-DD day, UTC. */
function endOf(day: string): number {
  return Date.parse(`${day}T23:59:59.999Z`);
}

/** Where the competition stands at `now`, or null once it is old news. */
export function competitionStage(c: Competition, now = Date.now()): CompetitionStage | null {
  const end = endOf(c.closes);
  if (now > end + SHOWN_AFTER_MS) return null;
  if (c.winner) return 'won';
  return now <= end ? 'open' : 'judging';
}

/** Whole days left to enter, counting today: 1 on the last day, 0 when closed. */
export function competitionDaysLeft(c: Competition, now = Date.now()): number {
  return Math.max(0, Math.ceil((endOf(c.closes) - now) / 86400000));
}

/** The competition saved from the last look at the site, however old. */
export function cachedCompetition(): Competition | null {
  try {
    const saved = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null') as { raw?: unknown } | null;
    return cleanCompetition(saved?.raw);
  } catch {
    return null;
  }
}

/** Ask the site whether a competition is running. The apps ask the site first
 *  and fall back to the copy they shipped with; the web app's own copy is the
 *  site's. The answer is kept for six hours. */
export async function loadCompetition(force = false): Promise<Competition | null> {
  try {
    const saved = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null') as { at?: number; raw?: unknown } | null;
    if (!force && saved && typeof saved.at === 'number' && Date.now() - saved.at < MAX_AGE_MS) return cleanCompetition(saved.raw);
  } catch {
    // An unreadable saved copy: ask again.
  }
  const bases = Capacitor.isNativePlatform() ? [SITE, import.meta.env.BASE_URL] : [import.meta.env.BASE_URL];
  for (const base of bases) {
    const raw = await getJson(`${base}competition/v1.json`);
    if (!raw || typeof raw !== 'object') continue;
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), raw }));
    } catch {
      // No room to save it: use it anyway.
    }
    return cleanCompetition(raw);
  }
  return cachedCompetition();
}

/** Title the forum's new-post form starts with for an entry. */
export const COMPETITION_ENTRY_TITLE = 'Competition entry: ';

/** The forum page that starts an entry: a new Showcase post, title filled in. */
export function competitionEntryUrl(c: Competition): string {
  return `${COMMUNITY_URL}?compose=showcase&competition=${encodeURIComponent(c.id)}`;
}

/** The forum's Showcase, where the entries are. */
export function competitionEntriesUrl(): string {
  return `${COMMUNITY_URL}?category=showcase`;
}

/** Open a forum page: in the system browser from the apps, in place on the web. */
export async function openForumPage(url: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    try {
      await Browser.open({ url });
      return;
    } catch {
      // An older native shell without the Browser plugin: fall through.
    }
  }
  window.location.assign(url);
}

const PROJECT_KEY = 'homedesigner.competition.project.';

/** The project a person started this competition's home in, if they did. */
export function competitionProjectId(c: Competition): string | null {
  try {
    return localStorage.getItem(PROJECT_KEY + c.id);
  } catch {
    return null;
  }
}

export function rememberCompetitionProject(c: Competition, projectId: string): void {
  try {
    localStorage.setItem(PROJECT_KEY + c.id, projectId);
  } catch {
    // Private mode: a second start simply makes a second copy.
  }
}
