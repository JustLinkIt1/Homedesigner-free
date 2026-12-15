import { useEffect, useMemo } from 'react';
import { Capacitor } from '@capacitor/core';
import { isWebBillingConfigured } from '../lib/pro';
import { entryPriceLabel } from '../lib/webCheckout';
import { useAuthStore } from '../store/authStore';
import { useProStore } from '../store/proStore';

// One catalogue request per page load from the entry buttons, however many of
// them mount, and none at all if it fails: `loadSignedOutPlans` itself retries
// after a failure, which is right for the sheet but not for a button label.
let entryLoadStarted = false;

/** Web only: the formatted price to show on a Pro entry button ("Pro · €5.99"),
 * or null for today's plain "Pro" button (native, no price loaded, or several
 * plans on sale). Starts the signed-out price load once, after first paint;
 * never blocks render. Signed-in visitors already get `plans` from refresh(). */
export function useProEntryPrice(): string | null {
  const native = Capacitor.isNativePlatform();
  const webBilling = !native && isWebBillingConfigured();
  const signedIn = useAuthStore((s) => !!s.account);
  const plans = useProStore((s) => s.plans);
  const signedOutPlans = useProStore((s) => s.signedOutPlans);

  useEffect(() => {
    if (!webBilling || signedIn || entryLoadStarted) return;
    entryLoadStarted = true;
    let fired = false;
    const timer = window.setTimeout(() => {
      fired = true;
      void useProStore.getState().loadSignedOutPlans();
    }, 800);
    // Unmounted before the timer fired: let the next button start it instead.
    return () => {
      if (fired) return;
      window.clearTimeout(timer);
      entryLoadStarted = false;
    };
  }, [webBilling, signedIn]);

  return useMemo(
    () => entryPriceLabel({ native, webBilling, signedIn, plans, signedOutPlans }),
    [native, webBilling, signedIn, plans, signedOutPlans],
  );
}
