// Remembers in this browser that Pro was on here (website only, EXEC 26 Dec 2026).
//
// A web session ends by itself, and a paying customer who comes back later is then
// signed out and looks like anyone else. With this note the app can tell "not known"
// from "no Pro" before it asks them to buy again. It is never sent anywhere, holds
// no account or purchase, and goes when Pro has really ended or the browser's data
// is cleared. Read by the web Pro wall (canPayFirst in webCheckout.ts): a browser
// that had Pro before is asked to sign in first and is not sold Pro by card again.
import { Capacitor } from '@capacitor/core';
import { useAuthStore } from '../store/authStore';
import { useProStore } from '../store/proStore';

export const PRO_SEEN_KEY = 'homedesigner.proSeen.v1';

export function proSeen(): boolean {
  try { return localStorage.getItem(PRO_SEEN_KEY) === '1'; } catch { return false; }
}

function note(): void {
  try {
    if (useProStore.getState().isPro) {
      if (!proSeen()) localStorage.setItem(PRO_SEEN_KEY, '1');
      return;
    }
    // Signed in, the account's purchases were read, and there is no Pro: it has ended.
    const { account, ready, busy, purchasesLinked } = useAuthStore.getState();
    if (account && ready && !busy && purchasesLinked && proSeen()) localStorage.removeItem(PRO_SEEN_KEY);
  } catch { /* no storage: nothing is remembered */ }
}

/** Call once at start-up. */
export function initProSeen(): void {
  if (Capacitor.isNativePlatform()) return;
  note();
  useProStore.subscribe((state, prev) => { if (state.isPro !== prev.isPro) note(); });
  useAuthStore.subscribe(note);
}
