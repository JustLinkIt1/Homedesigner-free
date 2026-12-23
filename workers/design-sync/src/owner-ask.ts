// Owner dashboard, "Ask": POST /v1/owner/ask.
//
// The owner types a question; Claude answers it with the whole dashboard
// (live usage from hd_events plus the latest sales/store/ads snapshot from the
// owner's PC) in its context, and recommends what to do. Same gate as the
// dashboard: anyone but the verified owner gets the unknown-route 404.
//
// Pure apart from the injected `ask` (ai-providers.ts claudeText), so the
// tests run it without the network.
import { boundedBytes, buildOwnerDashboard, requestIsOwner } from './owner';
import type { OwnerDeps } from './owner';

export const ASK_MAX_BODY = 48 * 1024;
export const ASK_MAX_QUESTION = 2000;
export const ASK_MAX_TURNS = 10;
export const ASK_MAX_TURN_CHARS = 6000;
/** Claude calls a UTC day may make (EXEC 16 Dec: about $4.50/day at most).
 *  Counted in R2 (owner/ask-count/<day>.json), no new table. A lost update
 *  between two parallel asks can let one extra through; the owner is one person. */
export const ASK_DAILY_CAP = 30;

export interface AskTurn { role: 'user' | 'assistant'; text: string }

export type OwnerAskFn = (system: string, messages: AskTurn[]) => Promise<string>;

export type OwnerAskResult = { status: number; body: Record<string, unknown> };

/** What Claude needs to know about the business to read the numbers right. */
const BRIEF = `You are the business analyst for HomeDesigner, a home-design app (2D floor plans + 3D) made by a solo, AI-assisted indie developer in Luxembourg (the owner, who is asking you). It runs on Android (Google Play, com.homedesigner.app), iPhone (App Store) and the web (homedesignerapp.com/app). It is free to start; Pro is a paid upgrade: Google Play billing on Android, Apple in-app purchase on iPhone, Stripe checkout on the web.

The owner's AI agent team (on Discord) does the work: EXEC decides and approves, Squid ships app releases and website changes, Mr. Clawford runs marketing and ads, Dr. ZoidClaw does research, Fishy does finance. Ad budget changes and anything public need the owner's yes. Paid ads today: a Google Ads app campaign for the Android app in the US at about EUR 10/day ("Wrong Wall" video), and Apple Search Ads at about USD 10/day; other campaigns in the data may be old, paused or tests.

How to read the data (JSON below):
- telemetry comes live from the app's own anonymous events. Days are UTC. Each device counts once per day. dailyActive = devices that opened the app; dailyFirstOpens = new devices, googleAds = new Android devices whose Play referrer was Google Ads. "web" counts only the web app; Android installs that came from the website's links count as Android. Events only exist since 22 Nov 2026, so there is no longer history.
- telemetry.last7.proWallShown counts how often the Pro screen was shown, by which locked feature; deleteChoice is the "delete a project to start a new one" path; imports are plan-image imports.
- webSince11Dec: web first opens since 11 Dec and how many of those reached Stripe checkout.
- snapshot (may be null or partly missing) is uploaded every few hours from the owner's PC: stripe = web payments (minor units, cents); play.days = Play installs/uninstalls and store listing visitors/conversion; play.sales = Play purchases (major units, as charged); apple = App Store; ads = Google Ads spend per day in the account currency, where conversions are Android installs. A source with {"error": ...} could not be read. Google Play and Apple reports run 1-2 days behind, so their latest days are incomplete or missing.
- The Android app does not log purchases in telemetry (on purpose); count Android sales from play.sales.

How to answer:
- Answer the question first, in plain words, for a busy owner reading on a phone. Keep it short: a few sentences or up to about 8 bullets ("- " lines). No headings, no tables, no bold.
- Use the actual numbers from the data and say which numbers you used. Never invent a number. If the data cannot answer, say what is missing and how to get it.
- Small numbers are noisy: say so when a conclusion rests on a handful of users or sales, and how long to wait before judging.
- End with concrete recommendations (what to do, who on the team would do it, and what result would show it worked). Do not recommend spending more without saying how much and why; budget changes are the owner's call.
- Do not claim anything about the app's features or the market that the data and this brief do not show; say when something is a guess.`;

export function ownerAskSystem(dashboard: Record<string, unknown>, todayIso: string): string {
  return `${BRIEF}\n\nToday is ${todayIso} (UTC).\n\nDashboard data:\n${JSON.stringify(dashboard)}`;
}

/** The question and recent conversation, cleaned; a string is a reason to refuse. */
export function parseAskBody(raw: unknown): { question: string; history: AskTurn[] } | string {
  if (!raw || typeof raw !== 'object') return 'Send a question.';
  const body = raw as { question?: unknown; history?: unknown };
  const question = typeof body.question === 'string' ? body.question.trim() : '';
  if (!question) return 'Send a question.';
  if (question.length > ASK_MAX_QUESTION) return `Keep the question under ${ASK_MAX_QUESTION} characters.`;
  const history: AskTurn[] = [];
  if (Array.isArray(body.history)) {
    for (const turn of body.history.slice(-ASK_MAX_TURNS)) {
      if (!turn || typeof turn !== 'object') continue;
      const { role, text } = turn as { role?: unknown; text?: unknown };
      if ((role !== 'user' && role !== 'assistant') || typeof text !== 'string' || !text.trim()) continue;
      history.push({ role, text: text.trim().slice(0, ASK_MAX_TURN_CHARS) });
    }
  }
  // The conversation must start with the owner and alternate.
  const turns: AskTurn[] = [];
  for (const turn of history) {
    if (turns.length === 0 && turn.role !== 'user') continue;
    if (turns.length && turns[turns.length - 1].role === turn.role) turns[turns.length - 1] = turn;
    else turns.push(turn);
  }
  if (turns.length && turns[turns.length - 1].role === 'user') turns.pop();
  return { question, history: turns };
}

/** null = not the owner (the route answers 404); otherwise the reply to send. */
export async function ownerAsk(
  request: Request,
  deps: OwnerDeps & { ask: OwnerAskFn | null },
): Promise<OwnerAskResult | null> {
  if (!(await requestIsOwner(request, deps))) return null;
  if (!deps.ask) return { status: 503, body: { error: 'Ask is not set up on the server (no Claude key).' } };
  const bytes = await boundedBytes(request, ASK_MAX_BODY);
  if (!bytes) return { status: 413, body: { error: 'That conversation is too long. Start a new one.' } };
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return { status: 400, body: { error: 'Send a question.' } };
  }
  const parsed = parseAskBody(raw);
  if (typeof parsed === 'string') return { status: 400, body: { error: parsed } };
  const now = deps.now ?? Date.now();
  const countKey = `owner/ask-count/${new Date(now).toISOString().slice(0, 10)}.json`;
  let used: number;
  try {
    const stored = await deps.bucket.get(countKey);
    const n = stored ? Number((JSON.parse(await stored.text()) as { n?: unknown }).n) : 0;
    used = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  } catch { used = 0; }
  if (used >= ASK_DAILY_CAP) {
    return { status: 429, body: { error: `That's the ${ASK_DAILY_CAP} questions for today. Ask again after midnight UTC.` } };
  }
  // Counted before Claude is called, so a failed call still counts.
  await deps.bucket.put(countKey, JSON.stringify({ n: used + 1 }));
  const dashboard = await buildOwnerDashboard(deps);
  const system = ownerAskSystem(dashboard, new Date(now).toISOString().slice(0, 16).replace('T', ' '));
  try {
    const answer = await deps.ask(system, [...parsed.history, { role: 'user', text: parsed.question }]);
    return { status: 200, body: { answer, dataAsOf: dashboard.generatedAt } };
  } catch (error) {
    return { status: 502, body: { error: error instanceof Error ? error.message : 'Claude could not answer. Try again.' } };
  }
}
