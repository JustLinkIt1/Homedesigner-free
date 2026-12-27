// A Buy tap that could not reach Google Play, waiting for it to come back
// (Android). The buyer sees a note with a box to tick on the Pro screen; while
// the app is open it asks Play again now and then, and when Play answers it
// opens Google's own payment window, where the buyer confirms as always. This
// module never buys anything: it keeps the wish and asks "is the store there?".
import type { ProPlanID } from './pro';

/** 'yes': Play sells the plan now. 'no': still not reachable. 'stop': Play
 * answered, but asking again cannot help (not sold here, billing blocked). */
export type StoreAnswer = 'yes' | 'no' | 'stop';

const WISH_KEY = 'homedesigner.buyWish.v1';
/** A wish older than this is forgotten: the buyer has moved on. */
export const WISH_MAX_AGE_MS = 3 * 24 * 60 * 60_000;
/** Pauses between tries; the last repeats. */
export const STORE_ASK_DELAYS_MS: readonly number[] = [5_000, 10_000, 20_000, 30_000];
/** Tries end this long after the last sign of life (start, online, app in front). */
export const STORE_ASK_WINDOW_MS = 10 * 60_000;
/** Pause after the phone reports a connection or the app comes back, so Play has one too. */
export const STORE_SETTLE_MS = 1_500;

const PLANS: readonly string[] = ['monthly', 'yearly', 'lifetime'];

/** Remember the plan for the next app start: the plan and the time, nothing else. */
export function saveWish(planID: ProPlanID): void {
  try { localStorage.setItem(WISH_KEY, JSON.stringify({ planID, at: Date.now() })); } catch { /* storage full or off */ }
}
export function clearWish(): void {
  try { localStorage.removeItem(WISH_KEY); } catch { /* storage off */ }
}
/** The remembered plan, or null when there is none, or it is old or unreadable. */
export function readWish(): ProPlanID | null {
  try {
    const wish = JSON.parse(localStorage.getItem(WISH_KEY) ?? 'null') as { planID?: unknown; at?: unknown } | null;
    if (!wish) return null;
    const age = typeof wish.at === 'number' ? Date.now() - wish.at : -1;
    if (age >= 0 && age <= WISH_MAX_AGE_MS && PLANS.includes(String(wish.planID))) return wish.planID as ProPlanID;
  } catch { /* unreadable: forget it */ }
  clearWish();
  return null;
}

const hidden = (): boolean => typeof document !== 'undefined' && document.visibilityState === 'hidden';

/** Ask until the store answers, then call `answered` once, with the app in
 * front. Never asks while the app is in the background. Returns how to stop. */
export function watchStore(ask: () => Promise<StoreAnswer>, answered: (answer: 'yes' | 'stop') => void): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  let asking = false;
  let tries = 0;
  let until = Date.now() + STORE_ASK_WINDOW_MS;

  const plan = (ms: number): void => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { timer = null; void go(); }, ms);
  };
  const next = (): void => {
    if (!stopped && Date.now() < until) plan(STORE_ASK_DELAYS_MS[Math.min(tries++, STORE_ASK_DELAYS_MS.length - 1)]);
  };
  const go = async (): Promise<void> => {
    if (stopped || asking || hidden()) return; // coming back to the app wakes it
    asking = true;
    const answer = await ask().catch((): StoreAnswer => 'no');
    asking = false;
    if (stopped || hidden()) return;
    if (answer === 'no') { if (!timer) next(); return; }
    stop();
    answered(answer);
  };
  const wake = (): void => {
    if (stopped || hidden()) return;
    until = Date.now() + STORE_ASK_WINDOW_MS;
    tries = 0;
    plan(STORE_SETTLE_MS);
  };
  const stop = (): void => {
    stopped = true;
    if (timer) clearTimeout(timer);
    if (typeof window !== 'undefined') window.removeEventListener?.('online', wake);
    if (typeof document !== 'undefined') document.removeEventListener?.('visibilitychange', wake);
  };
  if (typeof window !== 'undefined') window.addEventListener?.('online', wake);
  if (typeof document !== 'undefined') document.addEventListener?.('visibilitychange', wake);
  next();
  return stop;
}
