// A note that lets a web checkout go on after the page has been loaded again.
// Written before leaving, read once by `resumeCheckout` (webCheckout.ts).
import { Capacitor } from '@capacitor/core';
import type { ProFeature, ProPlanID, ProTrigger } from './pro';

/**
 * The hosted web sign-in is a same-tab redirect to Google (googleAuth.ts), so
 * the code after `await signIn()` in webCheckout.ts never runs there: the page is gone. The
 * buyer came back to the editor with no sheet and had to find Pro again; 5 of
 * the first 11 never did. This note survives the trip, and `resumeCheckout`
 * picks the purchase up where it stopped. localStorage, not sessionStorage:
 * some mobile browsers return in another tab. Used once, for 10 minutes.
 */
const RESUME_KEY = 'homedesigner.checkout-resume.v1';
const RESUME_MAX_AGE_MS = 10 * 60_000;
const PLAN_IDS: readonly ProPlanID[] = ['monthly', 'yearly', 'lifetime'];

export interface CheckoutNote {
  /** Null: the plain sign-in button, where no plan had been chosen. */
  planID: ProPlanID | null;
  feature: ProFeature | null;
  trigger: ProTrigger | null;
  at: number;
  /** Left by "Try again" on a card form that did not load, not by sign-in. */
  again?: boolean;
}

export function leaveCheckoutNote(what: Omit<CheckoutNote, 'at'>): void {
  if (Capacitor.isNativePlatform()) return;
  const note: CheckoutNote = { ...what, at: Date.now() };
  try { localStorage.setItem(RESUME_KEY, JSON.stringify(note)); } catch { /* storage blocked: as before */ }
}

/** "Try again" on a card form that did not load (cardFormWatch.ts). The page is
 * loaded afresh, which ends the old form for good, and `resumeCheckout` opens
 * the same sheet and one new form. */
export function tryCheckoutAgain(what: Omit<CheckoutNote, 'at' | 'again'>): void {
  leaveCheckoutNote({ ...what, again: true });
  window.location.reload();
}

export function clearCheckoutNote(): void {
  try { localStorage.removeItem(RESUME_KEY); } catch { /* storage blocked */ }
}

export function takeCheckoutNote(): CheckoutNote | null {
  try {
    const raw = localStorage.getItem(RESUME_KEY);
    if (!raw) return null;
    localStorage.removeItem(RESUME_KEY);
    const note = JSON.parse(raw) as Partial<CheckoutNote>;
    const age = Date.now() - Number(note.at);
    if (!(age >= 0 && age <= RESUME_MAX_AGE_MS)) return null;
    return {
      planID: PLAN_IDS.find((id) => id === note.planID) ?? null,
      feature: note.feature ?? null,
      trigger: note.trigger ?? null,
      at: Number(note.at),
      again: note.again === true,
    };
  } catch {
    return null;
  }
}
