// `pro_shown_after_purchase` (HD 12314): how long after a completed Pro
// purchase the app first showed Pro.
//
// Start: the store reported the purchase complete (ProPurchaseOpts.onPurchased:
// Play returned PURCHASED, the web checkout returned the Pro entitlement, the
// App Store returned a purchased transaction), before the app's own server
// check. proStore.purchase also starts it when the provider resolves true, for
// a provider that does not call onPurchased.
// Shown: the first isPro false -> true flip in useProStore after that (the same
// set() that shows the "Pro unlocked" toast and closes the wall; also a resume
// or recheck that finds the purchase), with the page in view. A flip while the
// app is in the background counts when the app is next in view.
// Never: Pro had not shown PRO_SHOWN_NEVER_MS after the start, and the app was
// still running to notice.
//
// Nothing is kept across launches: a relaunch, a restore or a cached Pro on
// startup sends nothing. At most one event per app session.
import { Capacitor } from '@capacitor/core';
import { isIosApp } from './platform';
import { PRO_SHOWN_NEVER_MS, trackProShownAfterPurchase, type ProShownPlatform } from './events';

export function proShownPlatform(): ProShownPlatform {
  if (isIosApp()) return 'ios';
  return Capacitor.isNativePlatform() ? 'android' : 'web';
}

interface Watch {
  platform: ProShownPlatform;
  finishedAt: number;
  timer: ReturnType<typeof setTimeout> | null;
  /** isPro flipped, but the app was not in view yet. */
  waitingForView: boolean;
}

let watch: Watch | null = null;
let done = false;

const inView = (): boolean => typeof document === 'undefined' || document.visibilityState !== 'hidden';

function finish(ms: number | null): void {
  const w = watch;
  if (!w || done) return;
  done = true;
  watch = null;
  if (w.timer !== null) clearTimeout(w.timer);
  trackProShownAfterPurchase(w.platform, ms);
  if (w.waitingForView && typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
}

function onVisibility(): void {
  try {
    if (watch?.waitingForView && inView()) finish(Date.now() - watch.finishedAt);
  } catch {
    /* analytics must never break the app */
  }
}

/** The store reported a completed Pro purchase. `proOnScreen`: isPro is
 * already true (a resume found the purchase first), which counts as shown now.
 * Only the first call per app session starts anything. Never throws. */
export function notePurchaseFinished(proOnScreen: boolean, platform: ProShownPlatform = proShownPlatform()): void {
  try {
    if (watch || done) return;
    watch = { platform, finishedAt: Date.now(), timer: null, waitingForView: false };
    watch.timer = setTimeout(() => {
      try { finish(null); } catch { /* analytics must never break the app */ }
    }, PRO_SHOWN_NEVER_MS);
    if (proOnScreen) noteProShown();
  } catch {
    /* analytics must never break the purchase */
  }
}

/** isPro just flipped to true. Ends the watch if one is running. Never throws. */
export function noteProShown(): void {
  try {
    if (!watch || done || watch.waitingForView) return;
    if (inView()) {
      finish(Date.now() - watch.finishedAt);
      return;
    }
    watch.waitingForView = true;
    document.addEventListener('visibilitychange', onVisibility);
  } catch {
    /* analytics must never break the UI */
  }
}
