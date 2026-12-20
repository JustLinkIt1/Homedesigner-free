// Second offer wiring (web only): when to look the offer up, when to show it,
// and what its two buttons do. The rules and the pure parts are in
// ./secondOffer.ts; this file only reads the stores and calls the provider.
import { Capacitor } from '@capacitor/core';
import { useProStore } from '../store/proStore';
import { useAuthStore } from '../store/authStore';
import { getProProvider, isWebBillingConfigured, withTimeout } from './pro';
import { trackProCheckout } from './events';
import {
  SECOND_OFFER_ENABLED, SECOND_OFFER_OFFERING_ID, hasShownSecondOffer, markSecondOfferShown,
  secondOfferEligible, shouldShowSecondOffer, trackSecondOffer,
  type SecondOfferGate, type SecondOfferPlan,
} from './secondOffer';

/** How long a close waits for an offer lookup still in flight. Past this the
 *  Pro screen simply closes, as it always did. */
export const SECOND_OFFER_LOOKUP_MS = 4_000;

let lookup: Promise<SecondOfferPlan | null> | null = null;
let lookupSignedIn: boolean | null = null;

function currentGate(): SecondOfferGate {
  const pro = useProStore.getState();
  return {
    enabled: SECOND_OFFER_ENABLED,
    native: Capacitor.isNativePlatform(),
    webBilling: isWebBillingConfigured(),
    isPro: pro.isPro,
    alreadyShown: hasShownSecondOffer(),
    busy: pro.busy || pro.checkoutHandoff,
  };
}

/** Start reading the offer's price while the Pro screen is open, so closing it
 *  does not wait on the network. A no-op unless the offer could be shown. */
export function prefetchSecondOffer(): void {
  if (!secondOfferEligible({ ...currentGate(), busy: false })) return;
  const signedIn = !!useAuthStore.getState().account;
  if (lookup && lookupSignedIn === signedIn) return;
  lookupSignedIn = signedIn;
  const provider = getProProvider();
  const run: Promise<SecondOfferPlan | null> = (provider.getSecondOffer ? provider.getSecondOffer() : Promise.resolve(null))
    .catch(() => {
      // Offline or RevenueCat down: no offer this time, and the next open retries.
      if (lookup === run) lookup = null;
      return null;
    });
  lookup = run;
}

/**
 * The Pro screen was closed without buying (X, backdrop, Escape, "Maybe
 * later"). Shows the second offer when every rule holds, else does nothing.
 * Resolves true when it was shown. `onSecondOffer` is the route that opens it
 * (by default SecondOfferModal, through the Pro store).
 */
export async function onProScreenClosed(
  from: string,
  onSecondOffer: (plan: SecondOfferPlan, from: string) => void = (plan, wall) => useProStore.getState().openSecondOffer(plan, wall),
): Promise<boolean> {
  if (!secondOfferEligible(currentGate())) return false;
  prefetchSecondOffer();
  let plan: SecondOfferPlan | null;
  try {
    plan = lookup ? await withTimeout(lookup, SECOND_OFFER_LOOKUP_MS, 'offer lookup timed out') : null;
  } catch {
    plan = null;
  }
  // While the price was read the user may have bought Pro, reopened the Pro
  // screen, or been shown the offer already: check everything again.
  const pro = useProStore.getState();
  if (pro.upsellOpen || pro.secondOffer) return false;
  if (!plan || !shouldShowSecondOffer({ ...currentGate(), plan })) return false;
  // Persist first: if "shown" cannot be stored, "only once" cannot be kept.
  if (!markSecondOfferShown()) return false;
  trackSecondOffer('offer_shown', from);
  // Only the offer's own price reaches the UI.
  onSecondOffer({ priceLabel: plan.priceLabel }, from);
  return true;
}

/** "No thanks", the X, the backdrop or Escape on the offer. It never comes back. */
export function dismissSecondOffer(): void {
  const pro = useProStore.getState();
  if (!pro.secondOffer) return;
  trackSecondOffer('offer_dismiss', pro.secondOffer.from);
  pro.closeSecondOffer();
}

/**
 * The offer's buy button. The same web purchase path as the normal Lifetime
 * (signed out: Google sign-in first, as webCheckout.continueWithPlan does),
 * but for the offer offering's own Lifetime package. Never throws.
 */
export async function buySecondOffer(): Promise<void> {
  const pro = useProStore.getState();
  const offer = pro.secondOffer;
  if (!offer || pro.busy || pro.checkoutHandoff || Capacitor.isNativePlatform()) return;
  trackSecondOffer('offer_buy_tap', offer.from);
  pro.setCheckoutHandoff(true);
  try {
    if (!useAuthStore.getState().account) {
      trackProCheckout('signin_click');
      await useAuthStore.getState().signIn();
      if (!useAuthStore.getState().account) return;
      trackProCheckout('signin_ok');
      const now = useProStore.getState();
      // The account already owns Pro: no checkout, the offer just goes.
      if (now.isPro) { now.closeSecondOffer(); return; }
      // Ownership could not be read: do not sell blind; the offer stays up.
      if (!useAuthStore.getState().purchasesLinked) return;
      // The offer was dismissed while Google was open.
      if (now.secondOffer !== offer) return;
    }
    await useProStore.getState().purchase('lifetime', { offering: SECOND_OFFER_OFFERING_ID });
  } finally {
    useProStore.getState().setCheckoutHandoff(false);
  }
}

/** Test seam: forget a cached lookup. */
export function resetSecondOfferLookup(): void {
  lookup = null;
  lookupSignedIn = null;
}
