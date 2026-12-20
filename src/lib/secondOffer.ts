// Second offer (web only): a one-time Lifetime offer shown when a user closes
// the Pro screen without buying (EXEC, 20 Dec 2026; copy in
// shared/drafts/hd-second-offer-2026-12-20.md).
//
// Two switches must BOTH be on for it to appear:
//   1. the build flag VITE_SECOND_OFFER=1 (off unless set), and
//   2. a RevenueCat offering with the id SECOND_OFFER_OFFERING_ID (default
//      `second_offer`, override with VITE_SECOND_OFFER_OFFERING) that holds a
//      Lifetime package with a price, at run time.
// The price is never written in code: it is the offer package's own
// formatted price. No offering, no package or no price -> no offer.
//
// Rules this file keeps (EU price rules; see the draft):
//   * once per install, persisted the moment it is shown, bought or not;
//   * never for Pro users, never on Android/iOS, never after a purchase;
//   * the plan it hands the UI carries ONLY the offer's own price: no list
//     price, no originalPriceLabel, nothing to strike through or badge.
//
// The pure parts (gates, storage, plan extraction) take their inputs as
// arguments so tests/second-offer.mjs can drive them without a browser.
import { trackEvent, PRO_WALL_FROM } from './events';

const truthy = (v: unknown) => /^(1|true|on|yes)$/i.test(String(v ?? '').trim());

/** Build flag. Off unless the build sets VITE_SECOND_OFFER=1 (or true/on/yes). */
export const SECOND_OFFER_ENABLED: boolean = truthy(import.meta.env.VITE_SECOND_OFFER);

/** RevenueCat offering identifier that holds the offer's Lifetime package. */
export const SECOND_OFFER_OFFERING_ID: string =
  String(import.meta.env.VITE_SECOND_OFFER_OFFERING ?? '').trim() || 'second_offer';

/** localStorage key, same `homedesigner.<name>.v1` convention as the rest of the app. */
export const SECOND_OFFER_SHOWN_KEY = 'homedesigner.secondOffer.shown.v1';

/** What the UI gets. Deliberately NOT a ProPlan: there is no label, no
 *  originalPriceLabel and no comparison data, so nothing can render a "was"
 *  price or a saving next to it. */
export interface SecondOfferPlan {
  /** The offer's own localized price string, straight from RevenueCat. */
  priceLabel: string;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

const defaultStorage = (): StorageLike | null => {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
};

/** True when this install has already been shown the offer. When storage
 *  cannot be read it answers true: "only once" must never be broken. */
export function hasShownSecondOffer(storage: StorageLike | null = defaultStorage()): boolean {
  if (!storage) return true;
  try { return storage.getItem(SECOND_OFFER_SHOWN_KEY) !== null; } catch { return true; }
}

/** Persist "shown" for this install. Returns false when it could not be
 *  written, in which case the offer must not be shown. */
export function markSecondOfferShown(storage: StorageLike | null = defaultStorage(), now = Date.now()): boolean {
  if (!storage) return false;
  try {
    storage.setItem(SECOND_OFFER_SHOWN_KEY, String(now));
    return storage.getItem(SECOND_OFFER_SHOWN_KEY) !== null;
  } catch {
    return false;
  }
}

export interface SecondOfferGate {
  /** SECOND_OFFER_ENABLED (the build flag). */
  enabled: boolean;
  /** Capacitor.isNativePlatform(): Android/iOS never get the offer. */
  native: boolean;
  /** isWebBillingConfigured(): the web billing path pro.ts uses. */
  webBilling: boolean;
  isPro: boolean;
  alreadyShown: boolean;
  /** A purchase or sign-in-to-checkout is in flight on the Pro screen. */
  busy?: boolean;
}

/** Everything that can be decided before the offering is read. */
export function secondOfferEligible(g: SecondOfferGate): boolean {
  return g.enabled && !g.native && g.webBilling && !g.isPro && !g.alreadyShown && !g.busy;
}

/** The full decision: eligible AND the offer package exists with a price. */
export function shouldShowSecondOffer(g: SecondOfferGate & { plan: SecondOfferPlan | null | undefined }): boolean {
  return secondOfferEligible(g) && !!g.plan?.priceLabel?.trim();
}

const isLifetime = (pkg: any) => pkg?.packageType === '$rc_lifetime' || pkg?.identifier === '$rc_lifetime';

/** The offer's Lifetime package from a purchases-js `Offerings` object, or
 *  null. Only the named offering is read; never the current one. */
export function secondOfferPackage(offerings: any, offeringId: string = SECOND_OFFER_OFFERING_ID): any | null {
  const offering = offerings?.all?.[offeringId];
  if (!offering || (offering.identifier !== undefined && offering.identifier !== offeringId)) return null;
  const pkg = offering.lifetime ?? (offering.availablePackages ?? []).find(isLifetime) ?? null;
  return pkg?.webBillingProduct ? pkg : null;
}

/** The offer plan from purchases-js offerings (signed-in web), or null. */
export function secondOfferPlanFromOfferings(offerings: any, offeringId: string = SECOND_OFFER_OFFERING_ID): SecondOfferPlan | null {
  const label = secondOfferPackage(offerings, offeringId)?.webBillingProduct?.price?.formattedPrice;
  return typeof label === 'string' && label.trim() ? { priceLabel: label.trim() } : null;
}

/** The value pro_wall_shown carries (trigger ?? feature ?? 'direct'), as an event suffix. */
function wallSlug(from: string): string {
  return (PRO_WALL_FROM as readonly string[]).includes(from) ? from : 'other';
}

export const SECOND_OFFER_STAGES = ['offer_shown', 'offer_buy_tap', 'offer_dismiss'] as const;
export type SecondOfferStage = typeof SECOND_OFFER_STAGES[number];

/** `pro_wall_action` `<stage>:<wall>`, the same shape as later:/close:/delete_*. */
export function trackSecondOffer(stage: SecondOfferStage, from: string): void {
  trackEvent('pro_wall_action', `${stage}:${wallSlug(from)}`);
}
