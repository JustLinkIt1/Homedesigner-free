// Pro entitlement plumbing. This is the ONLY file that knows how purchases
// happen; everything else consumes useProStore / requirePro(). Android talks
// directly to Google Play Billing for `pro_lifetime`; the web keeps RevenueCat
// Web Billing backed by Stripe. The sync Worker unifies both account grants.
// Builds without a Web Billing key retain the old Play Store link.
import { Capacitor } from '@capacitor/core';
import { useProStore } from '../store/proStore';
import { APP_VERSION, playStoreUrl } from './appInfo';
import { getCloudProEntitlement, linkApplePurchases, linkPlayPurchases, linkWebPurchase, verifyApplePurchase, verifyPlayPurchase, WebPurchaseTakenError } from './cloudSync';
import {
  APPLE_PRO_PLANS, AppStoreBilling, isOwnedPro, ownedAppleProTransactions,
  type AppStoreProduct, type AppStoreTransaction,
} from './appStoreBilling';
import { isIosApp } from './platform';
import { watchCardForm } from './cardFormWatch';
import { t } from './i18n';
import { ensureWebPurchaseId, isWebPurchaseId, noteWebPurchase, readWebPurchase, webPurchaseId } from './webPurchase';
import { playUnavailableReason, trackProCheckout } from './events';
import { markPlayTries, playFailureStage, playTries } from './playFailure';
import type { StoreAnswer } from './buyWait';
import { PlayPlanLoader, TAP_WAIT_MS, WaitError, type BuyReadiness, type Waited } from './playPlanLoader';
import {
  PlayBilling,
  PLAY_PRO_PLANS,
  PLAY_PRO_PRODUCT_ID,
  isCompletedProPurchase,
  isPendingProPurchase,
  ownedProPurchases,
  type PlayProduct,
  type PlayPurchase,
} from './playBilling';

export type ProFeature = 'multiFloor' | 'pdfExport' | 'catalog' | 'projects' | 'aiRender' | 'cleanExport' | 'voiceTour' | 'aiPlans';
/** Which specific wall opened the Pro sheet (a finer cut than ProFeature). Picks
 * the headline and blurb in ProUpsellModal, and is what a future
 * `pro_wall_shown` event should report. */
export type ProTrigger =
  | 'projects:new' | 'projects:import' | 'projects:sample' | 'projects:duplicate'
  | 'multiFloor:add' | 'multiFloor:clone' | 'multiFloor:aiPlan'
  | 'pdfExport:pdf' | 'pdfExport:dxf' | 'pdfExport:ifc'
  | 'catalog:item' | 'catalog:opening' | 'catalog:appliance' | 'catalog:uppers' | 'catalog:corner' | 'catalog:style'
  | 'cleanExport:saved' | 'cleanExport:render'
  /** AI plan dialog, balance below one plan: the "Pro includes N AI plans" card (1.22.86). */
  | 'aiPlans:short'
  /** An imported plan that is not saved without Pro (lib/keepPlan.ts, website, off by default): after 10
   * changes, once it is on the canvas, from the line in the editor, or opened after that visit. */
  | 'keepPlan:edits' | 'keepPlan:shown' | 'keepPlan:bar' | 'keepPlan:locked'
  /** First exit from 3D (lib/exit3dWall.ts): opened with no feature, so the generic Pro pitch. */
  | '3d_exit'
  /** The Pro button of a home screen news article (1.22.95): opened with no feature, so the
   * generic Pro pitch, exactly as before it had a trigger. Only names the wall in events. */
  | 'feed';
export type ProPlanID = 'monthly' | 'yearly' | 'lifetime';

export interface ProPlan {
  id: ProPlanID;
  label: string;
  priceLabel: string;
  /** The undiscounted list price, present ONLY when a discount is actually
   *  applied to `priceLabel`. Rendered struck through beside the live price. */
  originalPriceLabel?: string;
  /** Exact web price data for truthful comparisons. Absent on native plans. */
  priceMicros?: number;
  currency?: string;
}

export function withTimeout<T>(promise: Promise<T>, ms: number, msg: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error(msg)), ms)),
  ]);
}

/**
 * Every native call goes through Google Play Billing, and Play Billing can sit
 * FOREVER when its service connection cannot be established — a sideloaded
 * build, wedged Play Services, no Play account on the device. The plugin
 * surfaces that as a promise that never settles, not as an error, so an
 * unguarded `await` is an unbounded hang with no way out.
 *
 * Reported on 1.22.0: "hit the buy subscription button and it hangs." The buy
 * button renders a spinner while `busy`, and `busy` only clears in a `finally`
 * — so a promise that never settles leaves the sheet spinning forever with
 * Restore disabled beside it.
 *
 * Read-shaped calls get a short bound; anything that opens the Play sheet gets
 * a long one, because a human is typing a password into it.
 */
export const STORE_TIMEOUT_MS = 12_000;
export const PURCHASE_TIMEOUT_MS = 180_000;
/** Sentinel: a purchase that ran out of time is NOT a purchase that failed. */
const PURCHASE_TIMEOUT = 'homedesigner:purchase-timeout';

/** An Error with a short machine `code`, the same shape a Capacitor plugin
 * rejection has. The `pro_wall_action` event (src/lib/events.ts
 * billingErrorDetail) reads only the code, never the message. */
function codedError(message: string, code: string): Error & { code: string } {
  return Object.assign(new Error(message), { code });
}

/** The store is holding the payment for a step outside the app (Google Play:
 * approve AutoPay in a UPI/bank app; App Store: Ask to Buy). Not a failure. */
export function isPendingPurchaseError(err: unknown): boolean {
  return errorCode(err) === 'PURCHASE_PENDING';
}

/** Android only: does Play hold a Pro purchase whose payment is still waiting
 * for the buyer's approval? False on any other platform or when Play can't be
 * read, so a failed read never shows a reminder. */
export async function hasPendingPlayProPurchase(): Promise<boolean> {
  if (Capacitor.getPlatform() !== 'android') return false;
  try {
    const { purchases } = await withTimeout(PlayBilling.getPurchases(), STORE_TIMEOUT_MS, 'getPurchases timed out');
    return purchases.some(isPendingProPurchase);
  } catch {
    return false;
  }
}

/** The `code` of a thrown purchase error as a string ('' when it has none). */
function errorCode(err: unknown): string {
  const raw = err !== null && typeof err === 'object' ? (err as { code?: unknown }).code : undefined;
  return typeof raw === 'string' || typeof raw === 'number' ? String(raw).trim() : '';
}

/** Play response codes that mean "could not reach Play just now": -3
 * SERVICE_TIMEOUT, -1 SERVICE_DISCONNECTED, 2 SERVICE_UNAVAILABLE and 12
 * NETWORK_ERROR. Google's guidance for each is to try again. */
const TRANSIENT_PLAY_CODES: ReadonlySet<string> = new Set(['-3', '-1', '2', '12']);

/** True for a failed store call that is worth trying again: one of the Play
 * codes above, or a product lookup of ours that ran out of time. */
export function isTransientPlayError(err: unknown): boolean {
  const code = errorCode(err);
  return TRANSIENT_PLAY_CODES.has(code) || code === 'STORE_TIMEOUT';
}

// playFailureStage lives in ./playFailure (1.23.11) so events.ts can read the
// stage too; it is re-exported here for the existing callers and tests.
export { playFailureStage, type PlayFailureStage } from './playFailure';

/** How a `PlayBilling.purchase(...)` call settled, after any retries. */
export type PlaySheetOutcome = { status: 'fulfilled' } | { status: 'rejected'; reason: unknown };

/** Rejection codes that only exist once the Play purchase sheet was shown:
 * the user closed it (USER_CANCELED, Play code 1), Play answered from the
 * sheet with a pending payment, or Play answered OK without the purchase
 * (PlayBillingPlugin onPurchasesUpdated). */
const SHEET_CODES: ReadonlySet<string> = new Set(['USER_CANCELED', '1', 'PURCHASE_PENDING', 'PURCHASE_MISSING']);

/**
 * Did a Play purchase call reach the Google Play purchase sheet? True when the
 * call resolved, or rejected with one of SHEET_CODES or at the 'purchase' stage
 * (Play answered the open sheet with an error). False for a failure to connect,
 * look the product up or launch the flow, another purchase in progress, no
 * product or offer, and a sheet Play never answered (the PURCHASE_TIMEOUT
 * sentinel or the plugin's PURCHASE_TIMEOUT reset), even if a purchase is later
 * found owned.
 *
 * Measurement only (pro_wall_action `sheet:<wall>`, ai_points `pack_sheet`):
 * true is returned alike for a purchase, a cancel, a pending payment and an
 * error, so the event it drives can never say what happened on the sheet. Play
 * Purchase history is not declared on Data safety (docs/PLAY_POLICY_COMPLIANCE.md 3.5).
 */
export function reachedPlaySheet(outcome: PlaySheetOutcome): boolean {
  if (outcome.status === 'fulfilled') return true;
  const err = outcome.reason;
  if (err instanceof Error && err.message === PURCHASE_TIMEOUT) return false;
  const stage = playFailureStage(err);
  if (stage === 'purchase') return true;
  if (stage !== null) return false; // connect, query or launch: no sheet yet
  return SHEET_CODES.has(errorCode(err));
}

/** Call `onSheet` when `outcome` reached the Play sheet. A measurement callback
 * that throws must never change how the purchase ends. */
export function notePlaySheet(outcome: PlaySheetOutcome, onSheet: (() => void) | undefined): void {
  if (!onSheet || !reachedPlaySheet(outcome)) return;
  try { onSheet(); } catch { /* measurement only */ }
}

/** What a failed purchase means for the buyer, for the message they are shown
 * (src/store/proStore.ts): 'network' = Play could not be reached, 'unavailable'
 * = Play billing is off for this device or account (code 3), 'outdated' = the
 * Play Store app is too old for the call (code -2). Null: say what the error
 * itself says. */
export function playFailureKind(err: unknown): 'network' | 'unavailable' | 'outdated' | null {
  if (isTransientPlayError(err)) return 'network';
  const code = errorCode(err);
  if (code === '3') return 'unavailable';
  if (code === '-2') return 'outdated';
  return null;
}

/** A buy tap's tries before the Play sheet (1.23.13): three in all, the 2nd
 * after 0.5 s and the 3rd after 1.5 s, each after a fresh Play connection.
 *
 * 1.23.11 tried up to five times in 11 s, but on the same BillingClient, and
 * live pro_wall_action still showed buy taps ending in billing_error:-1:query
 * (SERVICE_DISCONNECTED at the product lookup) with no sheet: every retry hit
 * the same dead service connection. On older builds, every buyer who got
 * billing_error:12, 3:empty or store_timeout and tapped again by hand got the
 * sheet. So the tap now reconnects (PlayBilling.reconnect) and tries again
 * itself, fewer times but each try on a new connection.
 *
 * Since 1.23.17 these are the tries of the purchase call only. The plan's
 * lookup comes before them and is the loader's (src/lib/playPlanLoader.ts):
 * a phone that needed 5 s for it could never pass the 4 s it had here. A tap
 * waits at most TAP_WAIT_MS for its plan, and no further try of the purchase
 * call starts later than that after the tap (PLAY_RETRY_BUDGET_MS is the
 * default for other callers). Each reconnect gets PLAY_RECONNECT_TIMEOUT_MS.
 * The Pro wall stays open and busy ("Connecting to Google Play…",
 * ProPurchaseOpts.onRetrying) throughout. */
export const PLAY_MAX_TRIES = 3;
export const PLAY_RETRY_DELAYS_MS: readonly number[] = [500, 1500];
export const PLAY_RETRY_BUDGET_MS = 6_000;
export const PLAY_RECONNECT_TIMEOUT_MS = 2_000;

/** A failed buy-tap try that may be repeated (1.23.13): it failed before any
 * Play sheet existed, in a way Play's own guidance says to try again.
 * - -1 SERVICE_DISCONNECTED, 12 NETWORK_ERROR, 2 SERVICE_UNAVAILABLE, -3
 *   SERVICE_TIMEOUT, and 3 BILLING_UNAVAILABLE with no message from Play
 *   (3:empty, a fresh connection that had not settled), each only at the
 *   connect, product query or sheet launch step;
 * - STORE_TIMEOUT: the app's own timer on the product lookup ran out.
 * Never a cancel (code 1), never anything from the open sheet ('purchase'
 * step), never a sheet that did not answer (PURCHASE_TIMEOUT), never a code 3
 * that says why (signed out, country, blocked...): none of those clear by
 * trying again, and a sheet that may have opened is never repeated. */
export function isRetryableBeforeSheet(err: unknown): boolean {
  const code = errorCode(err);
  if (code === 'STORE_TIMEOUT') return true;
  const stage = playFailureStage(err);
  if (stage !== 'connect' && stage !== 'query' && stage !== 'launch') return false;
  if (TRANSIENT_PLAY_CODES.has(code)) return true;
  return code === '3' && playUnavailableReason(err instanceof Error ? err.message : '') === 'empty';
}

/** How runPlayTries ended well: the try's value, how many tries it took, and
 * (when that was more than one) the error that the last repeat followed. */
export interface PlayTriesResult<T> {
  value: T;
  tries: number;
  retriedAfter: unknown;
}

/**
 * Run a buy tap's try (lookup, then the purchase call) and repeat it while it
 * fails before the Play sheet in a way isRetryableBeforeSheet accepts: at most
 * PLAY_MAX_TRIES in all, waiting PLAY_RETRY_DELAYS_MS and then reconnecting
 * before each repeat, and never starting one after PLAY_RETRY_BUDGET_MS. The
 * error that ends it is thrown once, marked with the try count (markPlayTries)
 * for the billing_error event.
 *
 * `onRescued(retriedAfter, tries)` is called when a repeated try reached the
 * Play sheet: it resolved, or failed from the open sheet (a cancel included).
 * Measurement only, like onSheet; a callback that throws changes nothing.
 * A reconnect that fails or throws is ignored: the next try reports its own
 * failure.
 */
export async function runPlayTries<T>(
  attempt: (tryNumber: number) => Promise<T>,
  opts: {
    delays?: readonly number[];
    maxTries?: number;
    budgetMs?: number;
    sleep?: (ms: number) => Promise<void>;
    now?: () => number;
    /** When the tap's budget started (default: now). */
    started?: number;
    /** Called before each wait for another try (never for the first try). */
    onRetry?: () => void;
    /** Replace the Play connection before a repeated try. */
    reconnect?: () => Promise<unknown>;
    onRescued?: (retriedAfter: unknown, tries: number) => void;
  } = {},
): Promise<PlayTriesResult<T>> {
  const delays = opts.delays ?? PLAY_RETRY_DELAYS_MS;
  const maxTries = opts.maxTries ?? PLAY_MAX_TRIES;
  const budgetMs = opts.budgetMs ?? PLAY_RETRY_BUDGET_MS;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const now = opts.now ?? Date.now;
  const started = opts.started ?? now();
  const rescued = (retriedAfter: unknown, tries: number): void => {
    if (tries < 2) return;
    try { opts.onRescued?.(retriedAfter, tries); } catch { /* measurement only */ }
  };
  let retriedAfter: unknown = null;
  for (let tries = 1; ; tries += 1) {
    try {
      const value = await attempt(tries);
      rescued(retriedAfter, tries);
      return { value, tries, retriedAfter };
    } catch (err) {
      const delay = delays[tries - 1];
      if (tries >= maxTries || delay === undefined || !isRetryableBeforeSheet(err) || now() - started + delay > budgetMs) {
        if (reachedPlaySheet({ status: 'rejected', reason: err })) rescued(retriedAfter, tries);
        throw markPlayTries(err, tries);
      }
      retriedAfter = err;
      try { opts.onRetry?.(); } catch { /* UI feedback only */ }
      await sleep(delay);
      if (opts.reconnect) {
        try { await opts.reconnect(); } catch { /* the next try says what failed */ }
      }
    }
  }
}

export interface ProPurchaseOpts {
  /** Android (DirectPlayProvider) only: called at most once, when this attempt
   * reached the Google Play purchase sheet (reachedPlaySheet), before the
   * outcome is handled; the same for a purchase, a cancel, a pending payment
   * or an error. Carries nothing. The web provider never calls it. */
  onSheet?: () => void;
  /** Web only: the buyer has no account and buys in this browser, with the
   * browser's own purchase id ("pay first", webCheckout.ts). Only the
   * signed-out wall sets it. Without it the web provider sells to a signed-in
   * account and to nobody else: a page can show a remembered account before
   * its session is confirmed, and that visitor may own Pro already. */
  payFirst?: boolean;
  /** Web only: called at most once, when the payment of this attempt turns up
   * after the attempt had already ended without one (the checkout stopped
   * waiting, or was closed, while the payment was still being booked). */
  onLatePayment?: () => void;
  /** Web only: the card form had not loaded and the visitor pressed "Try again"
   * in our message over it (cardFormWatch.ts). */
  onTryAgain?: () => void;
  /** Android (DirectPlayProvider) only: called when a failed try before the
   * Play sheet is about to be repeated (runPlayTries), so the button can say
   * "Connecting to Google Play…". May be called more than once; carries
   * nothing. The web provider never calls it. */
  onRetrying?: () => void;
  /** Android (DirectPlayProvider) only, 1.23.13: called at most once, when a
   * repeated try (the 2nd or 3rd) reached the Play sheet, with the error the
   * repeat followed and the number of tries. Measurement only (the
   * billing_retry_ok event); it says nothing about what happened on the sheet. */
  onRetryOk?: (retriedAfter: unknown, tries: number) => void;
  /** Android (DirectPlayProvider) only, 1.23.17: asked right before the plugin
   * is told to open the Play sheet. True when the buyer has closed the Pro
   * screen, or the tap was given up, while its plan was still loading: then no
   * sheet may open. */
  isGivenUp?: () => boolean;
  /** HD 12314, every provider: called at most once, the moment the store
   * reports this purchase complete (Play PURCHASED, the web checkout's Pro
   * entitlement, an App Store purchased transaction), before the app's own
   * server check. Starts the pro_shown_after_purchase clock (src/lib/proShown.ts).
   * Carries nothing. Must never change how the purchase ends. */
  onPurchased?: () => void;
}

/** Call `opts.onPurchased`; a callback that throws must never change how the
 * purchase ends. */
function notePurchased(opts: ProPurchaseOpts): void {
  try { opts.onPurchased?.(); } catch { /* measurement only */ }
}

export interface ProProvider {
  init(): Promise<void>;
  /** Resolve the CURRENT entitlement. Reject (throw) on transport errors —
   *  never resolve false just because the network is down. */
  isEntitled(): Promise<boolean>;
  getPrice(): Promise<string | null>;
  getPlans(): Promise<ProPlan[]>;
  /** Web only: the price ladder for a visitor who has not signed in. READ-ONLY
   *  catalogue data. It never configures the purchase SDK and can never buy. */
  getSignedOutPlans?(): Promise<ProPlan[]>;
  /** Android only (1.23.17): the Pro screen is open. Looks the plans up now and
   *  again while any failed, and hands over the list each time it changes.
   *  Returns what to call when the screen closes. */
  watchPlans?(onPlans: (plans: ProPlan[]) => void): () => void;
  /** Android only (1.23.17): what a buy tap finds, for the buy_ready event. */
  buyReadiness?(planID?: ProPlanID): BuyReadiness;
  /** Android only: can Google Play be reached for this plan now? For a buy tap
   *  that is waiting for the store (src/lib/buyWait.ts). Never rejects. */
  askStore?(planID: ProPlanID): Promise<StoreAnswer>;
  /** Returns true if the user completed the purchase. */
  purchase(planID?: ProPlanID, opts?: ProPurchaseOpts): Promise<boolean>;
  /** Returns true if a previous purchase was restored. */
  restore(): Promise<boolean>;
  /** Push the store account's purchases up and re-read ownership, without any
   *  user interaction. This is how a Play promo code — redeemed OUTSIDE the app,
   *  in the Play Store — becomes visible to us. Optional: only the native
   *  provider has an out-of-app redemption path. */
  sync?(): Promise<boolean>;
  /** Switch RevenueCat from an anonymous customer to a stable account. */
  identify(appUserID: string, email: string | null, displayName: string | null): Promise<boolean>;
  /** Return to a fresh anonymous RevenueCat customer on account sign-out. */
  disconnect(): Promise<boolean>;
  /** Web only: what the last identify() found out about the purchase this
   *  browser made before sign-in. Read once, then null. */
  takeAccountNews?(): ProAccountNews | null;
  /** Web only, at app start with Pro still off: look again for a payment made
   *  in this browser that the first look could not see yet. `found` runs once
   *  if it turns up; `firstSeen` is false for a payment this browser knew of
   *  already. Does nothing when there is no reason to look again. */
  watchOwnPurchase?(found: (firstSeen: boolean) => void): void;
  /** Web only: this browser started a checkout without an account, and the last
   *  time RevenueCat was asked about it there was no answer: it may be paid. */
  ownPurchaseUnknown?(): boolean;
  /** Web only: a card form was opened here without an account a short while ago,
   *  and no payment has been booked for it (yet). */
  ownPurchasePending?(): boolean;
}

/** Web "pay first": said to the buyer once, right after they sign in. */
export interface ProAccountNews {
  /** The browser's own purchase is now tied to the signed-in account. */
  saved: boolean;
  /** That account already owned Pro before: they may have paid twice. */
  paidTwice: boolean;
  /** The purchase is tied to a different account than the one signed in. */
  otherAccount: boolean;
}

/** RevenueCat public SDK key (Android). Safe to embed — this is the client-
 *  facing key, not the secret API key. */
// Sentinel used only by the disabled legacy provider below. The Android SDK
// dependency has been removed; web billing uses its separate web SDK.
const REVENUECAT_ANDROID_KEY = '';
/** RevenueCat public Web Billing SDK key. Like the Android SDK key, this is a
 * public application identifier rather than a secret. */
const REVENUECAT_WEB_KEY = (import.meta.env.VITE_REVENUECAT_WEB_KEY ?? '').trim();
/** Preferred entitlement identifier. Kept resilient below: any active
 *  entitlement counts as Pro, so a dashboard rename can't lock buyers out. */
const ENTITLEMENT_ID = 'Pro';
/** The Google Play products this app SELLS, one per plan, cheapest first.
 *  Android checkout must be handed a package backed by one of THESE and nothing
 *  else — see `playPackage()`.
 *
 *  `pro_unlock` is deliberately absent. It is the original $6.99 lifetime
 *  unlock, and it still grants the `Pro` entitlement — every past buyer and
 *  every redeemed community promo code keeps working, because entitlement is
 *  what `isEntitled()`/`restore()` read, not this list. But Google will not
 *  reprice a product with a live promotion attached, and the community
 *  campaign's 497 codes run to Aug 2027, so the sellable lifetime product is
 *  `pro_lifetime` and `pro_unlock` survives for redemptions only. Play product
 *  ids can never be renamed, reused or deleted — only deactivated. */
const PLAY_PLAN_PRODUCTS: ReadonlyArray<{ id: ProPlanID; label: string; productID: string }> = [
  { id: 'monthly', label: 'Monthly', productID: 'pro_monthly' },
  { id: 'yearly', label: 'Yearly', productID: 'pro_yearly' },
  { id: 'lifetime', label: 'Lifetime', productID: 'pro_lifetime' },
];

/** True only when the customer holds the product's configured Pro entitlement.
 * Other RevenueCat entitlements must not silently unlock this app. */
function hasProEntitlement(customerInfo: any): boolean {
  const active = customerInfo?.entitlements?.active ?? {};
  return active[ENTITLEMENT_ID] !== undefined;
}

/** First purchasable package across ALL offerings, preferring the current one.
 *  Guards against the wrong offering being marked "current" in the dashboard:
 *  if current has no packages at all, we scan the rest.
 *
 *  WEB ONLY — last resort when no named plan package matches. Never use this on
 *  Android: position tells you nothing about which store owns the product, and
 *  buying a non-Play product hangs the sheet forever. Use `playPackage()`. */
function firstAvailablePackage(offerings: any): any | null {
  const pools: any[] = [];
  if (offerings?.current) pools.push(offerings.current);
  for (const off of Object.values(offerings?.all ?? {})) pools.push(off);
  for (const off of pools) {
    const pkg = (off as any)?.availablePackages?.[0];
    if (pkg) return pkg;
  }
  return null;
}

/**
 * The package Google Play can actually sell, chosen by product identifier
 * rather than by position.
 *
 * A RevenueCat package holds one product PER app, so a single offering can
 * carry a Play product, a Web Billing product and a Test Store product side by
 * side. Taking `availablePackages[0]` therefore says nothing about which store
 * the product belongs to, and this project's CURRENT offering (`default`) is
 * populated entirely with non-Play products — the Play `pro_unlock` lives in a
 * different, non-current offering. `firstAvailablePackage` only skips offerings
 * that are EMPTY, so a current offering full of products Play cannot sell walks
 * straight past it.
 *
 * Handing `purchasePackage` one of those is not an error the SDK reports: Play
 * is asked to open a sheet for a product it has never heard of, so no sheet
 * appears and the promise never settles. That is indistinguishable from "the
 * button hangs" — reported on 1.22.4 and again on 1.22.6 as "clicking on the
 * 'unlock pro' button hangs for a long time, then a message reads 'still
 * waiting for the play store'", with no purchase ever reaching RevenueCat.
 *
 * Returning null when the Play product is absent is deliberate: "Pro upgrade is
 * not available right now" is a far better outcome than a spinner that cannot
 * end, and it can never charge for the wrong thing.
 *
 * Selecting by id rather than by `offering.monthly`/`.annual`/`.lifetime` is the
 * same argument: those accessors report the package SLOT, which says nothing
 * about which store owns the product sitting in it.
 */
function playPackageForProduct(offerings: any, productID: string): any | null {
  for (const off of offeringPools(offerings)) {
    for (const pkg of (off as any)?.availablePackages ?? []) {
      const id: unknown = pkg?.product?.identifier;
      // Play appends the purchase option / base plan to a product id
      // (`pro_unlock:prounlock`, `pro_yearly:pro-yearly`).
      if (typeof id !== 'string' || !(id === productID || id.startsWith(`${productID}:`))) continue;
      // A matching id is not sufficient. RevenueCat derives a one-time
      // product's price from Play's BACKWARDS-COMPATIBLE purchase option alone
      // — `ProductDetails.getOneTimePurchaseOfferDetails()`, the singular
      // accessor; the `...List()` one that carries purchase options and
      // discount offers is never read by the SDK we ship. When Play has
      // nothing to report through it (a new purchase option that has not
      // propagated, one unavailable in this country, or one the legacy
      // accessor cannot express) the package still arrives — just priceless.
      //
      // Handing THAT to `purchasePackage` reproduces the exact hang this
      // function exists to prevent: Play opens no sheet and the promise never
      // settles. `getPlans` already declines to advertise a priceless product,
      // so checkout has to decline to buy one too. Otherwise the two disagree
      // about what is sellable, and the disagreement reaches the user as a
      // three-minute spinner instead of a sentence they can act on.
      if (typeof pkg?.product?.priceString !== 'string' || pkg.product.priceString === '') continue;
      return pkg;
    }
  }
  return null;
}

/**
 * Why checkout found nothing, in a sentence a user can paste to support.
 *
 * "Pro upgrade is not available right now" is honest but inert: it is identical
 * whether the store returned nothing at all, returned only products this app
 * does not sell, or returned the right product priceless. Those have completely
 * different fixes, and the difference lives in data no user can reach and — with
 * device logs off the table for anyone but us — that nobody can retrieve after
 * the fact. Reported by multiple users at once, which is exactly when a
 * self-reporting error is worth more than a tidy one.
 *
 * Deliberately short and free of raw dumps: enough to name the cause, not a
 * stack trace pasted into a review.
 */
export function describeMissingProduct(offerings: any, planID?: ProPlanID): string {
  const base = 'Pro upgrade is not available right now.';
  const products: string[] = [];
  let priceless = 0;
  for (const off of offeringPools(offerings)) {
    for (const pkg of (off as any)?.availablePackages ?? []) {
      const id = pkg?.product?.identifier;
      if (typeof id !== 'string') continue;
      products.push(id);
      if (!pkg?.product?.priceString) priceless += 1;
    }
  }
  if (products.length === 0) {
    return `${base} The store returned no products for this account or country. Please try again later.`;
  }
  const wanted = planID
    ? PLAY_PLAN_PRODUCTS.filter((p) => p.id === planID).map((p) => p.productID)
    : PLAY_PLAN_PRODUCTS.map((p) => p.productID);
  const matched = products.some((id) => wanted.some((w) => id === w || id.startsWith(`${w}:`)));
  if (matched && priceless > 0) {
    return `${base} The store listed it without a price, so it cannot be sold here yet. Please try again later.`;
  }
  return `${base} The store is offering ${products.length} product(s), none of them the one this app sells. `
    + 'This is a store configuration problem — please report it.';
}

export function playPackage(offerings: any, planID?: ProPlanID): any | null {
  // With no plan named, prefer the best-value end of the ladder — lifetime, then
  // yearly, then monthly — so a build whose subscriptions are not live yet still
  // sells the one-time unlock rather than nothing.
  const wanted = planID
    ? PLAY_PLAN_PRODUCTS.filter((plan) => plan.id === planID)
    : [...PLAY_PLAN_PRODUCTS].reverse();
  for (const plan of wanted) {
    const pkg = playPackageForProduct(offerings, plan.productID);
    if (pkg) return pkg;
  }
  // Deliberately NO "just take whatever the offering hands us" fallback, which
  // is what RevenueCat's sample app does and looks like the obvious
  // simplification. Tried, and it reintroduces the 1.22.7 hang: Web Billing
  // products carry a priceString too (`pro_monthly_web` at $64.99 in the
  // fixtures), so neither presence nor price distinguishes them from a Play
  // product, and `purchasePackage` on one opens no sheet and never settles.
  // Selecting by product id is the only signal that does.
  return null;
}

/** Select a priced Google Play product returned by RevenueCat's direct product
 * API. Android checkout deliberately does not route through offerings: on the
 * affected Play build BillingClient returned this product, while RevenueCat's
 * paywall/workflow readiness step threw resolving `ui_config` and the package
 * purchase path never reached BillingClient. */
export function playStoreProduct(products: any[], planID?: ProPlanID): any | null {
  const wanted = planID
    ? PLAY_PLAN_PRODUCTS.filter((plan) => plan.id === planID)
    : [...PLAY_PLAN_PRODUCTS].reverse();
  for (const plan of wanted) {
    const product = products.find((candidate) => {
      const id: unknown = candidate?.identifier;
      return typeof id === 'string'
        && (id === plan.productID || id.startsWith(`${plan.productID}:`))
        && typeof candidate?.priceString === 'string'
        && candidate.priceString !== '';
    });
    if (product) return product;
  }
  return null;
}

function describeMissingStoreProduct(products: any[], planID?: ProPlanID): string {
  const base = 'Pro upgrade is not available right now.';
  if (products.length === 0) {
    return `${base} Google Play returned no products for this account or country. Please try again later.`;
  }
  const wanted = planID
    ? PLAY_PLAN_PRODUCTS.filter((plan) => plan.id === planID).map((plan) => plan.productID)
    : PLAY_PLAN_PRODUCTS.map((plan) => plan.productID);
  const matched = products.some((product) => {
    const id: unknown = product?.identifier;
    return typeof id === 'string'
      && wanted.some((candidate) => id === candidate || id.startsWith(`${candidate}:`));
  });
  if (matched) {
    return `${base} Google Play listed it without a price, so it cannot be sold here yet. Please try again later.`;
  }
  return `${base} Google Play returned ${products.length} product(s), none of them the one this app sells. `
    + 'Please report this store configuration problem.';
}

const WEB_PLAN_DEFINITIONS: Array<{
  id: ProPlanID;
  label: string;
  packageKey: 'monthly' | 'annual' | 'lifetime';
}> = [
  { id: 'monthly', label: 'Monthly', packageKey: 'monthly' },
  { id: 'yearly', label: 'Yearly', packageKey: 'annual' },
  { id: 'lifetime', label: 'Lifetime', packageKey: 'lifetime' },
];

function offeringPools(offerings: any): any[] {
  const pools: any[] = [];
  if (offerings?.current) pools.push(offerings.current);
  for (const offering of Object.values(offerings?.all ?? {})) {
    if (offering !== offerings?.current) pools.push(offering);
  }
  return pools;
}

function webPackageForPlan(offerings: any, planID: ProPlanID): any | null {
  const definition = WEB_PLAN_DEFINITIONS.find((plan) => plan.id === planID);
  if (!definition) return null;
  for (const offering of offeringPools(offerings)) {
    const pkg = offering?.[definition.packageKey];
    if (pkg) return pkg;
  }
  return null;
}

export function webPlansFromOfferings(offerings: any): ProPlan[] {
  return WEB_PLAN_DEFINITIONS.flatMap((definition) => {
    const pkg = webPackageForPlan(offerings, definition.id);
    const price = pkg?.webBillingProduct?.price;
    const priceLabel = price?.formattedPrice;
    if (!priceLabel) return [];
    const micros = typeof price.amountMicros === 'number' ? price.amountMicros : undefined;
    const currency = typeof price.currency === 'string' ? price.currency : undefined;

    return [{
      id: definition.id,
      label: definition.label,
      priceLabel,
      priceMicros: micros,
      currency,
    }];
  });
}

/** A support or campaign link can pre-apply a RevenueCat Web Discount while
 * the checkout also keeps its promo-code field visible for codes shared by DM.
 * RevenueCat validates eligibility and product scope; the client only forwards
 * the opaque customer-facing code. */
function initialWebDiscountCode(): string | undefined {
  const code = new URLSearchParams(window.location.search).get('discount_code')?.trim();
  return code || undefined;
}

/**
 * A pasteable description of what the STORE returned, for diagnosing "I can't
 * buy" reports from users whose devices we will never attach a cable to.
 *
 * Deliberately safe to hand to a stranger, because it will be: a diagnostics
 * affordance is discoverable no matter how it is hidden, and obscurity is not a
 * security control. Safety here comes from CONTENT, not from where the button
 * lives. So this reports store CONFIGURATION only:
 *
 *   included — offering/package/product identifiers, price strings, currency,
 *     product type, app version, platform. Every one of these is already public
 *     in the Play listing or already rendered on the paywall.
 *   EXCLUDED — any auth token (a leaked Google ID token is replayable against
 *     the sync Worker until it expires), the account email, the Google subject,
 *     and the RevenueCat app user ID derived from it. People paste diagnostics
 *     into public forums.
 *
 * It grants an attacker nothing: purchases are verified server-side by Play and
 * RevenueCat, so knowing a product id buys no entitlement.
 */
export async function collectStoreDiagnostics(): Promise<string> {
  const lines: string[] = [
    `app ${APP_VERSION}`,
    `platform ${Capacitor.isNativePlatform() ? 'android' : 'web'}`,
  ];
  try {
    const provider = getProProvider();
    await provider.init();
    const plans = await provider.getPlans();
    lines.push(`plans ${plans.length ? plans.map((p) => `${p.id}=${p.priceLabel}`).join(' ') : '(none)'}`);
  } catch (err) {
    lines.push(`plans FAILED: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (Capacitor.isNativePlatform()) {
    try {
      await withTimeout(PlayBilling.connect(), STORE_TIMEOUT_MS, 'connect timed out');
      const { product } = await withTimeout(
        PlayBilling.getProduct({ productId: PLAY_PRO_PRODUCT_ID }),
        STORE_TIMEOUT_MS,
        'getProduct timed out',
      );
      lines.push(`product ${product
        ? `${product.identifier}@${product.priceString || 'NO PRICE'}/${product.currencyCode || '?'}`
        : '(none)'}`);
      const purchases = await withTimeout(ownedProPurchases(), STORE_TIMEOUT_MS, 'getPurchases timed out');
      lines.push(`owned ${purchases.length}`);
    } catch (err) {
      lines.push(`billing FAILED: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return lines.join('\n');
}

export function isWebBillingConfigured(): boolean {
  return REVENUECAT_WEB_KEY.startsWith('rcb_') || REVENUECAT_WEB_KEY.startsWith('strp_');
}

/** Resolve desktop Pro from either billing surface. Android/lifetime purchases
 * can exist on the verified cloud customer without appearing in Web Billing. */
export async function resolveWebEntitlement(
  webCheck: () => Promise<boolean>,
  cloudCheck: () => Promise<boolean> = getCloudProEntitlement,
): Promise<boolean> {
  try {
    if (await webCheck()) return true;
  } catch {
    // Web Billing unavailable: the verified account check is still valid.
  }
  return cloudCheck();
}

// DEAD CODE, retained deliberately by the 1.22.23 Play Billing switch. Nothing
// constructs this: Android now uses PlayBillingProvider and the RevenueCat
// Android SDK dependency is gone from the native graph, so this class cannot
// run even if something did. Suppressed rather than deleted because removing
// ~250 lines that a previous session chose to keep is that session's call, not
// a lint fix. If it is not coming back, delete it — it references an SDK the
// app no longer ships.
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- retained legacy provider, see above
class RevenueCatProvider implements ProProvider {
  private configured = false;
  private configuring: Promise<void> | null = null;

  private async sdk(): Promise<any> {
    // A build without the key must never reach the native SDK: RevenueCat
    // throws IllegalArgumentException on a blank key, and Capacitor rethrows
    // plugin exceptions as fatal RuntimeExceptions — i.e. the app crashes on
    // launch. Rejecting here keeps the cached entitlement and disables
    // purchasing gracefully instead.
    if (!REVENUECAT_ANDROID_KEY) {
      throw new Error('Billing is not available in this build (no RevenueCat key).');
    }
    const Purchases: any = null;
    const LOG_LEVEL: any = null;
    if (!this.configured) {
      this.configuring ??= withTimeout(
        // Log level BEFORE configure(), or the configure/BillingClient handshake
        // is the one part that never reaches logcat — and that handshake is
        // exactly what goes quiet when the Play sheet never opens. A purchase
        // that hangs produces no error, no callback and no sheet, so the SDK's
        // own log is the only witness to where it stopped. RevenueCat writes to
        // logcat only (never to the UI, never off-device), so this is invisible
        // to users and costs them nothing.
        Purchases.setLogLevel({ level: LOG_LEVEL.VERBOSE })
          .catch(() => { /* logging is diagnostic; never block configure on it */ })
          .then(() => Purchases.configure({ apiKey: REVENUECAT_ANDROID_KEY })),
        8000,
        'Could not connect to the store. Check your connection and try again.',
      ).then(() => { this.configured = true; }).finally(() => { this.configuring = null; });
      await this.configuring;
    }
    return Purchases;
  }

  async init(): Promise<void> {
    await this.sdk();
  }

  async isEntitled(): Promise<boolean> {
    const Purchases = await this.sdk();
    const { customerInfo } = await withTimeout<any>(
      Purchases.getCustomerInfo(), STORE_TIMEOUT_MS, 'Timed out reading your purchases');
    return hasProEntitlement(customerInfo);
  }

  private async getPlayProducts(): Promise<any[]> {
    const Purchases = await this.sdk();
    const PRODUCT_CATEGORY = { NON_SUBSCRIPTION: 'NON_SUBSCRIPTION' };
    const result = await withTimeout<any>(Purchases.getProducts({
      productIdentifiers: PLAY_PLAN_PRODUCTS.map((plan) => plan.productID),
      type: PRODUCT_CATEGORY.NON_SUBSCRIPTION,
    }), STORE_TIMEOUT_MS, 'Timed out loading Google Play products');
    return result.products ?? [];
  }

  async getPrice(): Promise<string | null> {
    const product = playStoreProduct(await this.getPlayProducts());
    return product?.priceString ?? null;
  }

  async getPlans(): Promise<ProPlan[]> {
    // Only plans Play can actually sell are offered. A plan whose product is
    // missing (not yet live, or unavailable in this country) is left out rather
    // than shown and then failing at checkout.
    const products = await this.getPlayProducts();
    return PLAY_PLAN_PRODUCTS.flatMap(({ id, label }) => {
      const product = playStoreProduct(products, id);
      if (!product?.priceString) return [];
      return [{
        id,
        label,
        priceLabel: product.priceString,
        // Play reports a plain number plus a currency code; the upsell's
        // yearly-saving maths compares micros within one currency.
        priceMicros: typeof product.price === 'number' ? Math.round(product.price * 1_000_000) : undefined,
        currency: typeof product.currencyCode === 'string' ? product.currencyCode : undefined,
      }];
    });
  }

  async purchase(planID?: ProPlanID): Promise<boolean> {
    const Purchases = await this.sdk();
    const products = await this.getPlayProducts();
    // This is the ground truth the dashboard cannot give us: what Play returned
    // to this device, country and account. A missing product is missing in Play,
    // not in an offering selector.
    const product = playStoreProduct(products, planID);
    if (!product) throw new Error(describeMissingStoreProduct(products, planID));
    // Breadcrumb for "it spins and no Play sheet ever appears". Capacitor
    // mirrors console.* into logcat, so this lands beside RevenueCat's own
    // VERBOSE lines and answers the question the SDK's silence cannot: which
    // product did we actually hand over? `console.warn`, not `.log`: the lint
    // gate allows only warn/error.
    console.warn('[pro] purchaseStoreProduct', JSON.stringify({
      planID: planID ?? '(default)',
      productID: product?.identifier,
      price: product?.priceString,
      productCategory: product?.productCategory,
      productType: product?.productType,
    }));
    let customerInfo;
    try {
      ({ customerInfo } = await withTimeout<any>(
        // `purchaseStoreProduct` resolves the already-validated product by Play
        // id/category. It does not repeat RevenueCat's package/offering lookup.
        Purchases.purchaseStoreProduct({ product }), PURCHASE_TIMEOUT_MS, PURCHASE_TIMEOUT));
    } catch (err) {
      if (!(err instanceof Error) || err.message !== PURCHASE_TIMEOUT) throw err;
      // Running out of time is not the same as failing. Play may still have
      // taken the money on its own schedule, and `Promise.race` only stops us
      // WAITING — it cannot cancel the transaction. So ask the store what it
      // actually believes before telling the user anything: reporting a
      // completed purchase as a failure is the one outcome worth avoiding.
      if (await this.sync().catch(() => false)) return true;
      // `err` is the sentinel withTimeout() threw a line above; anything else was
      // already rethrown. The real Play error never arrives (its promise is still
      // pending), so there is no upstream cause to attach — and Error.cause would
      // need lib ES2022, which this project deliberately does not use.
      // eslint-disable-next-line preserve-caught-error -- no upstream cause exists
      throw new Error("The Play Store didn't answer. If you were charged, tap Restore purchase.");
    }
    // purchaseStoreProduct resolving (not throwing) means Play charged the user, so
    // the transaction itself succeeded. If the entitlement is missing from
    // customerInfo (product not attached to an entitlement in the RevenueCat
    // dashboard), falling through to `false` would silently swallow a PAID
    // purchase — treat any owned product as success instead.
    if (hasProEntitlement(customerInfo)) return true;
    const owned: string[] = customerInfo?.allPurchasedProductIdentifiers ?? [];
    return owned.length > 0;
  }

  async restore(): Promise<boolean> {
    const Purchases = await this.sdk();
    const { customerInfo } = await withTimeout<any>(
      Purchases.restorePurchases(), PURCHASE_TIMEOUT_MS, 'The Play Store took too long. Try again in a moment.');
    return hasProEntitlement(customerInfo);
  }

  async sync(): Promise<boolean> {
    // Google grants a promo-code redemption to the PLAY ACCOUNT, not to the
    // app: the user leaves, redeems in the Play Store (or via a redeem link),
    // and comes back. Play Billing's guidance is to query purchases when the
    // app resumes; syncPurchases() is RevenueCat's equivalent — it uploads the
    // device's Play purchases; the recomputed customer is then read back.
    const Purchases = await this.sdk();
    await withTimeout(Purchases.syncPurchases(), STORE_TIMEOUT_MS, 'Timed out syncing your purchases');
    const { customerInfo } = await withTimeout<any>(
      Purchases.getCustomerInfo(), STORE_TIMEOUT_MS, 'Timed out reading your purchases');
    return hasProEntitlement(customerInfo)
      || (customerInfo?.allPurchasedProductIdentifiers?.length ?? 0) > 0;
  }

  async identify(appUserID: string, email: string | null, displayName: string | null): Promise<boolean> {
    const Purchases = await this.sdk();
    const { customerInfo } = await withTimeout<any>(
      Purchases.logIn({ appUserID }), STORE_TIMEOUT_MS, 'Timed out linking your account');
    await withTimeout(Promise.all([
      Purchases.setEmail({ email }),
      Purchases.setDisplayName({ displayName }),
    ]), STORE_TIMEOUT_MS, 'Timed out linking your account');
    const ownsPro = (info: typeof customerInfo) =>
      hasProEntitlement(info) || (info.allPurchasedProductIdentifiers?.length ?? 0) > 0;
    if (ownsPro(customerInfo)) return true;

    // Account linking was added after the first Pro sales. Those customers
    // purchased under a RevenueCat anonymous ID, so logIn() alone may leave
    // the new Google ID empty. Re-sync the current Play account once while
    // linking; RevenueCat aliases an anonymous owner to this identified ID
    // under the project's "Transfer to new App User ID" policy.
    await withTimeout(Purchases.syncPurchases(), STORE_TIMEOUT_MS, 'Timed out syncing your purchases');
    const { customerInfo: migrated } = await withTimeout<any>(
      Purchases.getCustomerInfo(), STORE_TIMEOUT_MS, 'Timed out reading your purchases');
    return ownsPro(migrated);
  }

  async disconnect(): Promise<boolean> {
    const Purchases = await this.sdk();
    const { customerInfo } = await withTimeout<any>(
      Purchases.logOut(), STORE_TIMEOUT_MS, 'Timed out signing out of the store');
    return hasProEntitlement(customerInfo);
  }
}

const PLAN_LABELS: Record<ProPlanID, string> = { monthly: 'Monthly', yearly: 'Yearly', lifetime: 'Lifetime' };

/** Turn what Play returned for each rung of `PLAY_PRO_PLANS` (same order, null
 * where Play returned nothing) into the plans the paywall may show. A product
 * without a price is not for sale to this buyer, so it is left out rather than
 * listed with a blank where the price goes. */
export function playPlansFromProducts(products: ReadonlyArray<PlayProduct | null | undefined>): ProPlan[] {
  const plans: ProPlan[] = [];
  PLAY_PRO_PLANS.forEach((plan, index) => {
    const product = products[index];
    if (!product?.priceString) return;
    plans.push({
      id: plan.id,
      label: PLAN_LABELS[plan.id],
      priceLabel: product.priceString,
      priceMicros: product.priceAmountMicros,
      currency: product.currencyCode,
    });
  });
  return plans;
}

/** A tap that ended because its Pro screen was closed (or it was given up)
 * before any sheet: says "cancel", so nothing is shown and no error is sent. */
const purchaseGivenUp = (): Error => codedError('Purchase cancelled before Google Play opened.', 'GIVEN_UP');

/** Direct Google Play Billing provider. RevenueCat is deliberately absent from
 * this path: the native plugin queries and launches the exact Play product,
 * while the Worker verifies/acknowledges receipts and links them to Google. */
class DirectPlayProvider implements ProProvider {
  private accountLinked = false;
  private readingOwned = 0;

  /** Every lookup of a plan goes through here (src/lib/playPlanLoader.ts). A
   * subscription and a one-time product live in different namespaces, so each
   * is asked for by its type, and on its own: a subscription Play withholds in
   * one country must not take the lifetime unlock down with it. */
  private readonly loader = new PlayPlanLoader<ProPlanID>({
    ids: PLAY_PRO_PLANS.map((plan) => plan.id),
    lookup: async (id) => {
      const plan = PLAY_PRO_PLANS.find((entry) => entry.id === id)!;
      // The loader's own timer (LOADER_LOOKUP_MS) decides when to try again; this
      // longer one only lets a slow answer still count.
      return (await withTimeout(
        PlayBilling.getProduct({ productId: plan.productId, productType: plan.productType }),
        5 * STORE_TIMEOUT_MS,
        'Timed out loading the Google Play product.',
      )).product;
    },
    reconnect: () => withTimeout(PlayBilling.reconnect(), PLAY_RECONNECT_TIMEOUT_MS, 'Play reconnect timed out'),
    retryable: isRetryableBeforeSheet,
    offline: () => typeof navigator !== 'undefined' && navigator.onLine === false,
    inUse: () => this.readingOwned > 0,
  });

  async init(): Promise<void> {
    await withTimeout(
      PlayBilling.connect(), STORE_TIMEOUT_MS,
      'Could not connect to Google Play. Check your connection and try again.',
    );
  }

  private async owned(): Promise<PlayPurchase[]> {
    this.readingOwned += 1;
    try {
      return await withTimeout(
        ownedProPurchases(), STORE_TIMEOUT_MS,
        'Timed out reading Google Play purchases.',
      );
    } finally {
      this.readingOwned -= 1;
    }
  }

  private async verifyOwned(purchases: PlayPurchase[]): Promise<void> {
    if (this.accountLinked) {
      await linkPlayPurchases(purchases.map((purchase) => purchase.purchaseToken)).catch((error) => {
        console.warn('[pro] Play account linking deferred', error);
      });
      return;
    }
    await Promise.all(purchases.map((purchase) =>
      verifyPlayPurchase(purchase.purchaseToken).catch((error) => {
        // Play itself returned PURCHASED. Keep the buyer unlocked if the Worker
        // is temporarily offline; resume/sign-in retries verification and ack.
        console.warn('[pro] Play verification deferred', error);
      })));
  }

  async isEntitled(): Promise<boolean> {
    const purchases = await this.owned();
    if (purchases.length > 0) {
      await this.verifyOwned(purchases);
      return true;
    }
    return this.accountLinked ? getCloudProEntitlement() : false;
  }

  async getPrice(): Promise<string | null> {
    return (await this.getPlans()).find((plan) => plan.id === 'lifetime')?.priceLabel ?? null;
  }

  /** Every plan Play will actually sell this buyer, in ladder order. A plan
   * whose lookup failed keeps its last known price; it only goes when Play
   * answers that it is not sold here. */
  async getPlans(): Promise<ProPlan[]> {
    await this.loader.load();
    return playPlansFromProducts(this.loader.products());
  }

  watchPlans(onPlans: (plans: ProPlan[]) => void): () => void {
    const online = (): void => this.loader.online();
    this.loader.open(() => onPlans(playPlansFromProducts(this.loader.products())));
    if (typeof window !== 'undefined') window.addEventListener?.('online', online);
    return () => {
      if (typeof window !== 'undefined') window.removeEventListener?.('online', online);
      this.loader.close(purchaseGivenUp());
    };
  }

  buyReadiness(planID?: ProPlanID): BuyReadiness {
    return this.loader.readiness(planID ?? 'lifetime');
  }

  askStore(planID: ProPlanID): Promise<StoreAnswer> { return this.loader.ask(planID); }

  async purchase(planID?: ProPlanID, opts: ProPurchaseOpts = {}): Promise<boolean> {
    // No plan named means the single-button sheet, which sells the lifetime unlock.
    const plan = PLAY_PRO_PLANS.find((entry) => entry.id === (planID ?? 'lifetime'));
    if (!plan) throw codedError('That plan is not sold on Google Play.', 'PLAN_NOT_SOLD');
    const started = Date.now();
    // First the plan's details (1.23.17): at hand, or from the lookups that began
    // when the Pro screen opened. The tap waits for those, up to TAP_WAIT_MS.
    let loaded: Waited;
    try {
      loaded = await this.loader.waitFor(plan.id, opts.onRetrying);
    } catch (error) {
      if (!(error instanceof WaitError)) throw error;
      throw markPlayTries(error.reason, Math.min(PLAY_MAX_TRIES, Math.max(1, error.failures)));
    }
    if (!loaded.product) {
      throw codedError('Google Play did not return the Pro product for this account and country.', 'PRODUCT_NOT_FOUND');
    }
    // Lookups that failed while the tap waited, and then the sheet: a rescue, told once.
    let rescueTold = false;
    const tellRescue = (retriedAfter: unknown, tries: number): void => {
      if (rescueTold) return;
      rescueTold = true;
      try { opts.onRetryOk?.(retriedAfter, tries); } catch { /* measurement only */ }
    };
    const tellLoadRescue = (outcome: PlaySheetOutcome): void => {
      if (loaded.failures > 0 && reachedPlaySheet(outcome)) tellRescue(loaded.lastError, Math.min(PLAY_MAX_TRIES, loaded.failures + 1));
    };
    // Then the purchase call: up to PLAY_MAX_TRIES of it (1.23.13), with a fresh
    // Play connection before each repeat.
    let purchase: PlayPurchase | null;
    try {
      ({ value: purchase } = await runPlayTries(async () => {
        if (opts.isGivenUp?.()) throw purchaseGivenUp();
        console.warn('[pro] direct launchBillingFlow', JSON.stringify({
          productID: loaded.product?.identifier,
          price: loaded.product?.priceString,
          hasOfferToken: !!loaded.product?.offerToken,
        }));
        // The plugin connects, uses the product details it cached (1.23.11; it
        // looks them up only when it has none younger than 30 min) and only then
        // opens the sheet. A failure in those first steps is tried again; a
        // failure from the open sheet never is (isRetryableBeforeSheet), and the
        // plugin refuses a second purchase call while one is open.
        this.loader.hold(true);
        try {
          const { purchase: bought } = await withTimeout(
            PlayBilling.purchase({ productId: plan.productId, productType: plan.productType }),
            PURCHASE_TIMEOUT_MS,
            PURCHASE_TIMEOUT,
          );
          return bought;
        } finally {
          this.loader.hold(false);
        }
      }, {
        started,
        budgetMs: TAP_WAIT_MS,
        onRetry: opts.onRetrying,
        reconnect: () => this.loader.reconnect(),
        onRescued: tellRescue,
      }));
    } catch (error) {
      tellLoadRescue({ status: 'rejected', reason: error });
      notePlaySheet({ status: 'rejected', reason: error }, opts.onSheet);
      if (!(error instanceof Error) || error.message !== PURCHASE_TIMEOUT) throw error;
      await PlayBilling.resetPurchaseFlow().catch(() => {});
      const owned = await this.owned().catch(() => []);
      if (owned.length > 0) {
        notePurchased(opts);
        await this.verifyOwned(owned);
        return true;
      }
      // `error` is the sentinel withTimeout() threw above; anything else was
      // already rethrown a line up. The real Play outcome never arrives — its
      // promise is still pending — so there is no upstream cause to attach, and
      // Error.cause would need lib ES2022, which this project does not use.
      throw markPlayTries(
        codedError("The Play Store didn't answer. You were not charged; if that is wrong, tap Restore purchase.", 'PURCHASE_TIMEOUT'),
        playTries(error) ?? 1,
      );
    }
    // Every path through the catch above throws or returns: Play resolved.
    tellLoadRescue({ status: 'fulfilled' });
    notePlaySheet({ status: 'fulfilled' }, opts.onSheet);

    if (purchase?.purchaseState === 2) {
      throw codedError('Payment is pending in Google Play. Pro will unlock when payment completes.', 'PURCHASE_PENDING');
    }
    if (!isCompletedProPurchase(purchase)) return false;
    notePurchased(opts);
    await this.verifyOwned([purchase]);
    return true;
  }

  async restore(): Promise<boolean> {
    const purchases = await this.owned();
    if (purchases.length > 0) {
      await this.verifyOwned(purchases);
      return true;
    }
    return this.accountLinked ? getCloudProEntitlement() : false;
  }

  async sync(): Promise<boolean> {
    return this.restore();
  }

  async identify(_appUserID: string, _email: string | null, _displayName: string | null): Promise<boolean> {
    this.accountLinked = true;
    const purchases = await this.owned();
    const playPro = purchases.length > 0
      ? await linkPlayPurchases(purchases.map((purchase) => purchase.purchaseToken))
      : false;
    // The Worker ORs linked Play receipts with the existing RevenueCat
    // Web-Billing entitlement, so a Stripe purchase unlocks this Android app.
    return playPro || await getCloudProEntitlement();
  }

  async disconnect(): Promise<boolean> {
    this.accountLinked = false;
    return (await this.owned()).length > 0;
  }
}

/** The customer id a SIGNED-IN web purchase is made for: `google:<sub>`, the id
 * Android and the sync Worker use too. Signed out, the only id that may buy is
 * this browser's own `web:<32 hex>` purchase id (webPurchase.ts). Anything else
 * (the anonymous catalogue id below, an empty string) must never reach the
 * purchase SDK. */
export function isGoogleCustomerId(appUserID: string | null | undefined): appUserID is string {
  return typeof appUserID === 'string' && /^google:.+/.test(appUserID);
}

/** A single fixed placeholder customer id, used ONLY to read the public price
 * catalogue signed out. It is the same one the /buy page uses. It is never
 * passed to the purchase SDK, so it can neither buy nor own an entitlement. */
const WEB_PRICING_USER = 'homedesignerapp-web-pricing';
const RC_API = 'https://api.revenuecat.com';
const SIGNED_OUT_PLAN_PACKAGES: Record<string, ProPlanID> = {
  $rc_monthly: 'monthly',
  $rc_annual: 'yearly',
  $rc_lifetime: 'lifetime',
};

function catalogPrice(details: any): { amount_micros: number; currency: string } | null {
  if (!details) return null;
  if (details.current_price) return details.current_price;
  const options = details.purchase_options ?? {};
  const chosen = options[details.default_purchase_option_id] ?? options.base_option ?? options[Object.keys(options)[0]];
  return chosen?.base_price ?? null;
}

function formatCatalogPrice(price: { amount_micros: number; currency: string }): string {
  const amount = price.amount_micros / 1e6;
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: price.currency,
      minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    }).format(amount);
  } catch {
    return `${price.currency} ${amount.toFixed(2)}`;
  }
}

/** The offering /buy and checkout sell from: the current one, else the first. */
function catalogueOffering(offeringsResponse: any): any | undefined {
  const list: any[] = offeringsResponse?.offerings ?? [];
  return list.find((o) => o?.identifier === offeringsResponse?.current_offering_id) ?? list[0];
}

/** Plans from RevenueCat's public catalogue (the same two REST reads the /buy
 * page makes). `productsByID` maps a package's platform product id to that
 * product's `/products?id=` response. A rung without a price is left out. */
export function webPlansFromCatalogue(offeringsResponse: any, productsByID: Record<string, any>): ProPlan[] {
  const packages: any[] = catalogueOffering(offeringsResponse)?.packages ?? [];
  const plans: ProPlan[] = [];
  for (const definition of WEB_PLAN_DEFINITIONS) {
    const pkg = packages.find((p) => SIGNED_OUT_PLAN_PACKAGES[p?.identifier] === definition.id);
    if (!pkg) continue;
    const price = catalogPrice(productsByID[pkg.platform_product_identifier]?.product_details?.[0]);
    if (!price || typeof price.amount_micros !== 'number' || !price.currency) continue;
    plans.push({
      id: definition.id,
      label: definition.label,
      priceLabel: formatCatalogPrice(price),
      priceMicros: price.amount_micros,
      currency: price.currency,
    });
  }
  return plans;
}

/** Load the signed-out ladder with plain public GETs, like /buy: no SDK, so no
 * customer is configured. Rejects on failure so the caller falls back. */
export async function loadSignedOutWebPlans(
  fetchImpl: typeof fetch = (...args) => fetch(...args),
  timeoutMs = 8000,
): Promise<ProPlan[]> {
  const headers = { Authorization: `Bearer ${REVENUECAT_WEB_KEY}`, 'X-Platform': 'web' };
  const getJSON = async (url: string): Promise<any> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(url, { headers, signal: controller.signal });
      if (!response.ok) throw new Error(`catalogue ${response.status}`);
      return await response.json();
    } finally {
      clearTimeout(timer);
    }
  };
  const offerings = await getJSON(`${RC_API}/v1/subscribers/${WEB_PRICING_USER}/offerings`);
  const ids = new Set<string>();
  for (const pkg of catalogueOffering(offerings)?.packages ?? []) {
    if (SIGNED_OUT_PLAN_PACKAGES[pkg?.identifier] && typeof pkg.platform_product_identifier === 'string') {
      ids.add(pkg.platform_product_identifier);
    }
  }
  const productsByID: Record<string, any> = {};
  await Promise.all([...ids].map(async (id) => {
    try {
      productsByID[id] = await getJSON(
        `${RC_API}/rcbilling/v1/subscribers/${WEB_PRICING_USER}/products?id=${encodeURIComponent(id)}`);
    } catch { /* that rung is simply not listed */ }
  }));
  return webPlansFromCatalogue(offerings, productsByID);
}

/** Whether RevenueCat's customer record (the body of GET /v1/subscribers/<id>)
 * holds Pro right now. The rule the purchase SDK applies to the same record: a
 * one-time purchase never ends, a subscription ends at its expiry. */
export function subscriberHasPro(body: any, nowMs?: number): boolean {
  const entitlement = body?.subscriber?.entitlements?.[ENTITLEMENT_ID];
  if (!entitlement || typeof entitlement !== 'object') return false;
  if (entitlement.expires_date == null) return true;
  const end = Date.parse(entitlement.expires_date);
  const now = nowMs ?? (typeof body.request_date_ms === 'number' ? body.request_date_ms : Date.now());
  return Number.isFinite(end) && end > now;
}

/** Ask RevenueCat whether a browser's own purchase id owns Pro, with one plain
 * public GET (the read the purchase SDK makes for its customer). Rejects when
 * the answer could not be read: "unknown" is never "no". The id goes to
 * RevenueCat only: here in the address of this read, and from the purchase SDK
 * (its own API calls and checkout analytics) once a card form is opened. */
export async function loadWebPurchasePro(
  id: string,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
  timeoutMs = 8000,
): Promise<boolean> {
  if (!isWebPurchaseId(id)) return false;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(`${RC_API}/v1/subscribers/${encodeURIComponent(id)}`, {
      headers: { Authorization: `Bearer ${REVENUECAT_WEB_KEY}`, 'X-Platform': 'web' },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`Purchase check failed (${response.status}).`);
    return subscriberHasPro(await response.json());
  } finally {
    clearTimeout(timer);
  }
}

/** How long a "this browser's purchase owns Pro" answer is reused. Within a
 * visit a yes only turns into a no by a refund. A no is never reused, so a
 * payment shows on the very next look. */
const OWN_PRO_FRESH_MS = 5 * 60_000;

/** When a checkout ends without a payment being seen, the card may still have
 * been charged: RevenueCat's checkout stops waiting about ten seconds after
 * the card step, and a payment can be booked later than that. So the payment
 * is looked for again this long (ms) after the checkout ended. Exported so a
 * test can shorten it. */
export const LATE_PAYMENT_CHECKS_MS: number[] = [5_000, 15_000, 40_000, 90_000];

/** A card form opened in this browser less than this long ago (ms) may still
 * have a payment on its way: the buyer approved it in their bank's app, and the
 * browser loaded the page again before RevenueCat had booked it. */
const RECENT_CHECKOUT_MS = 30 * 60_000;

/** Desktop RevenueCat Web Billing provider.
 *
 * Signed in, it uses the same stable `google:<subject>` customer ID as Android
 * and the sync Worker, so a single entitlement follows the customer across
 * platforms.
 *
 * Signed out ("pay first, sign in after"), the browser buys with its own
 * `web:<32 hex>` purchase id (webPurchase.ts) and has Pro for as long as
 * RevenueCat says that id owns it. The purchase is never moved: when the buyer
 * signs in, the sync Worker is told which account the id belongs to, and the
 * browser keeps its id and its Pro whatever the Worker answers. */
export class WebRevenueCatProvider implements ProProvider {
  private purchases: import('@revenuecat/purchases-js').Purchases | null = null;
  /** The signed-in account's customer id (`google:<sub>`), or null signed out. */
  private appUserID: string | null = null;
  private email: string | null = null;
  /** When this browser's own purchase was last seen to own Pro. */
  private ownSeen: { id: string; at: number } | null = null;
  /** The last question about this browser's own purchase got no answer. */
  private ownUnanswered = false;
  /** The signed-in buyer whose payment this page has counted as a sale. */
  private accountPaidFor: string | null = null;
  private news: ProAccountNews | null = null;
  private linkFailTold = false;
  /** Stops the look-out for a payment that was booked late (see purchase). */
  private lateWatch: (() => void) | null = null;

  private async sdk(appUserID: string | null = this.appUserID) {
    if (!isWebBillingConfigured()) {
      throw new Error('Desktop billing is not configured yet.');
    }
    // Two kinds of customer may reach the purchase SDK: a signed-in
    // `google:<sub>`, or this browser's own `web:` purchase id. The anonymous
    // catalogue id (or any other string) never does.
    if (!isGoogleCustomerId(appUserID) && !isWebPurchaseId(appUserID)) {
      throw new Error('Sign in with Google before buying Pro.');
    }
    if (!this.purchases) {
      const { Purchases } = await import('@revenuecat/purchases-js');
      this.purchases = Purchases.configure({
        apiKey: REVENUECAT_WEB_KEY,
        appUserId: appUserID,
      });
    } else if (this.purchases.getAppUserId() !== appUserID) {
      await this.purchases.changeUser(appUserID);
    }
    return this.purchases;
  }

  async init(): Promise<void> {}

  /** The payment for this browser's own purchase id is known to have gone
   * through. Counted as a sale once, however it was found out. */
  private ownPaid(id: string): void {
    this.ownSeen = { id, at: Date.now() };
    if (readWebPurchase()?.paidAt) return;
    noteWebPurchase({ paidAt: Date.now() });
    trackProCheckout('paid');
  }

  /** The same for a signed-in buyer: one sale per account on this page, whether
   * the checkout reported it, a later look found it, or both did. */
  private accountPaid(buyer: string): void {
    if (this.accountPaidFor === buyer) return;
    this.accountPaidFor = buyer;
    trackProCheckout('paid');
  }

  /** Pro from the purchase this browser made before sign-in. False when it
   * never started one. Rejects when RevenueCat could not be asked. */
  private async ownPro(): Promise<boolean> {
    if (!isWebBillingConfigured()) return false;
    const id = webPurchaseId();
    if (!id) return false;
    const seen = this.ownSeen;
    if (seen && seen.id === id && Date.now() - seen.at < OWN_PRO_FRESH_MS) return true;
    let pro: boolean;
    try {
      pro = await loadWebPurchasePro(id);
    } catch (error) {
      this.ownUnanswered = true;
      throw error;
    }
    this.ownUnanswered = false;
    // A payment this page never saw finish (tab closed on the last step, or
    // the SDK stopped waiting) is found here, on the next look.
    if (pro) this.ownPaid(id);
    else this.ownSeen = null;
    return pro;
  }

  /** Pro from the signed-in account: Web Billing for `google:<sub>`, or what
   * the sync Worker knows (Play, App Store, a claimed browser purchase). */
  private accountPro(): Promise<boolean> {
    return resolveWebEntitlement(async () => {
      if (!isWebBillingConfigured()) return false;
      const customerInfo = await (await this.sdk()).getCustomerInfo();
      return hasProEntitlement(customerInfo);
    });
  }

  async isEntitled(): Promise<boolean> {
    if (!this.appUserID) return this.ownPro();
    // Signed in: the account's Pro, or this browser's own purchase. Both are
    // asked. One failing must not hide the other's yes, and a question that
    // got no answer is "unknown" (a throw), never "no".
    const [account, own] = await Promise.allSettled([this.accountPro(), this.ownPro()]);
    if (account.status === 'fulfilled' && account.value) return true;
    if (own.status === 'fulfilled' && own.value) return true;
    if (account.status === 'rejected') throw account.reason;
    if (own.status === 'rejected') throw own.reason;
    return false;
  }

  async getPrice(): Promise<string | null> {
    if (!this.appUserID || !isWebBillingConfigured()) return null;
    const offerings = await (await this.sdk()).getOfferings();
    const plans = webPlansFromOfferings(offerings);
    return plans.find((plan) => plan.id === 'lifetime')?.priceLabel ?? plans[0]?.priceLabel ?? null;
  }

  async getPlans(): Promise<ProPlan[]> {
    if (!this.appUserID || !isWebBillingConfigured()) return [];
    const offerings = await (await this.sdk()).getOfferings();
    return webPlansFromOfferings(offerings);
  }

  async getSignedOutPlans(): Promise<ProPlan[]> {
    if (!isWebBillingConfigured()) return [];
    return loadSignedOutWebPlans();
  }

  async purchase(planID?: ProPlanID, opts: ProPurchaseOpts = {}): Promise<boolean> {
    // Keep older/unconfigured deployments useful until the Web Billing
    // provider and public key are enabled in RevenueCat.
    if (!isWebBillingConfigured()) {
      window.open(playStoreUrl('pro-wall'), '_blank', 'noopener');
      return false;
    }
    // Signed in, the account buys. Signed out, this browser buys with its own
    // purchase id, and only when the caller says so (the signed-out wall's
    // "pay first" tap). Any other buy button that gets here with no account is
    // refused, as it always was: the page may be showing a remembered account
    // whose session is not confirmed yet, and that visitor may own Pro.
    const guest = !this.appUserID;
    if (guest && !opts.payFirst) throw new Error('Sign in with Google before buying Pro.');
    // The id is saved BEFORE the card form opens: whatever happens to this
    // page afterwards, the id that was charged is here on the next visit.
    const kept = webPurchaseId();
    const buyer = this.appUserID ?? kept ?? ensureWebPurchaseId();
    if (!buyer) throw new Error('Sign in with Google before buying Pro.');
    // An id from an earlier visit may own Pro already (a payment this browser
    // never saw finish). Never open a second checkout while it does, signed in
    // or not, and never sell while that cannot be asked.
    if (kept) {
      let owned: boolean;
      try {
        owned = await this.ownPro();
      } catch {
        throw new Error(t('Could not check whether this browser already has Pro. Nothing new was charged. Check your connection and try again.'));
      }
      if (owned) return true;
    }
    const purchases = await this.sdk(buyer);
    const offerings = await withTimeout(
      purchases.getOfferings(),
      10000,
      'Timed out loading the Pro offer. Check your connection and try again.',
    );
    const pkg = planID
      ? webPackageForPlan(offerings, planID)
      : webPackageForPlan(offerings, 'lifetime') ?? firstAvailablePackage(offerings);
    if (!pkg) throw new Error('Pro upgrade is not available right now. Please try again later.');
    // One SDK instance serves sign-in, sign-out and checkout, and each of them
    // switches its customer. If that happened while the offer was loading, the
    // card form would charge someone other than the buyer checked above.
    const sameBuyer = guest ? !this.appUserID : this.appUserID === buyer;
    if (!sameBuyer || purchases.getAppUserId() !== buyer) {
      throw new Error('Your sign-in changed while the checkout was opening. Please try again.');
    }
    // A card form is about to open for this browser's own id. If the page is
    // loaded again before its payment is booked, the next start does not stop
    // at one look (watchOwnPurchase).
    if (guest) noteWebPurchase({ openedAt: Date.now() });
    // The checkout sheet mounts inside purchases.purchase(). Funnel events
    // carry the stage only: no plan, price, id or account (see events.ts).
    trackProCheckout('checkout_open');
    const form = watchCardForm(() => opts.onTryAgain?.());
    let result;
    try {
      result = await purchases.purchase({
        rcPackage: pkg,
        // Signed out there is no email to pass: the card form asks for one,
        // and the receipt goes there.
        customerEmail: this.email ?? undefined,
        // Signed out, the app's own "keep Pro" question follows the payment at
        // once. RevenueCat's closing page would hold this code back until its
        // Continue button is pressed, and a tab closed there never runs it.
        ...(guest ? { skipSuccessPage: true } : {}),
        // The checkout follows the app's language (<html lang>, set by i18n.ts); RevenueCat falls back
        // to defaultLocale for languages it doesn't have. Checked in en/de/es/fr/pt, EXEC 28c/29.
        selectedLocale: document.documentElement.lang || 'en',
        defaultLocale: 'en',
        showDiscountCodeField: true,
        discountCode: initialWebDiscountCode(),
      });
      form.stop();
    } catch (err) {
      form.stop();
      // The SDK can report a failure or a closed sheet although the card was
      // charged: it stops waiting about ten seconds after the payment step,
      // and Back on its last pages counts as a cancel. Ask RevenueCat before
      // believing it.
      if (await this.paidAnyway(guest, buyer, purchases)) {
        // Paid: an earlier attempt's look-out has nothing left to find.
        this.lateWatch?.();
        return true;
      }
      // "Not there yet" is not "not paid": the payment can be booked after the
      // checkout gave up waiting for it. Keep looking for a while.
      this.watchForLatePayment(guest, buyer, purchases, opts.onLatePayment);
      // purchases-js reports a closed sheet as ErrorCode.UserCancelledError (1).
      const e = err as { errorCode?: unknown; message?: unknown } | null;
      if (e?.errorCode === 1 || /cancel/i.test(String(e?.message ?? ''))) {
        trackProCheckout('cancel');
        throw err;
      }
      // Any other ending. The SDK's own text is written for developers, and
      // the one thing this buyer has to know is not in it.
      throw Object.assign(
        new Error(t('The checkout ended with an error. If your card was charged, Pro switches on here within a minute. If it stays off, try again then.')),
        { cause: err },
      );
    }
    const paid = hasProEntitlement(result.customerInfo);
    if (paid) {
      notePurchased(opts);
      // Paid: an earlier attempt's look-out has nothing left to find.
      this.lateWatch?.();
      if (guest) this.ownPaid(buyer);
      else this.accountPaid(buyer);
    }
    return paid;
  }

  /** A checkout ended with no payment to be seen, and the card may have been
   * charged all the same. Ask again a few times; when the payment turns up,
   * `found` runs once (the store switches Pro on, as after any purchase).
   * A browser's own purchase stays the browser's, so it is looked for whether
   * or not the buyer has signed in since. An account's purchase is looked for
   * only while that account is still the one signed in. One look-out at a
   * time: a later attempt that also ends unpaid replaces it, and one that ends
   * paid stops it. A browser's own purchase needs no SDK customer to be
   * looked for (`purchases` null: the look-out started with the page). */
  private watchForLatePayment(
    guest: boolean,
    buyer: string,
    purchases: import('@revenuecat/purchases-js').Purchases | null,
    found?: () => void,
  ): void {
    this.lateWatch?.();
    let over = false;
    const same = (): boolean => (guest
      ? webPurchaseId() === buyer
      : !!purchases && this.appUserID === buyer && purchases.getAppUserId() === buyer);
    const look = async (): Promise<void> => {
      if (over) return;
      if (!same()) { stop(); return; }
      const paid = await this.paidAnyway(guest, buyer, purchases);
      if (over || !paid) return;
      if (!same()) { stop(); return; }
      stop();
      // The buyer signed in while the payment was still being booked: the
      // account is told about the purchase now, not on the next start.
      if (guest && this.appUserID) void this.linkOwnPurchase();
      found?.();
    };
    const timers = LATE_PAYMENT_CHECKS_MS.map((delay) => setTimeout(() => { void look(); }, delay));
    const stop = (): void => {
      over = true;
      for (const timer of timers) clearTimeout(timer);
      if (this.lateWatch === stop) this.lateWatch = null;
    };
    this.lateWatch = stop;
  }

  /** After a checkout that ended in an error or a cancel: did the payment go
   * through all the same? Never throws; "could not ask" is "no" here, and the
   * next look (isEntitled) asks again. */
  private async paidAnyway(guest: boolean, buyer: string, purchases: import('@revenuecat/purchases-js').Purchases | null): Promise<boolean> {
    try {
      if (guest) return await this.ownPro();
      if (!purchases) return false;
      const paid = hasProEntitlement(await purchases.getCustomerInfo());
      if (paid) this.accountPaid(buyer);
      return paid;
    } catch {
      return false;
    }
  }

  ownPurchaseUnknown(): boolean {
    return this.ownUnanswered;
  }

  ownPurchasePending(): boolean {
    const note = readWebPurchase();
    return !!note && !note.paidAt && note.openedAt !== undefined && Date.now() - note.openedAt < RECENT_CHECKOUT_MS;
  }

  /** App start, once the session is known, with Pro still off: this browser
   * holds a purchase id, and the one look at start may simply have come too
   * early. It did when RevenueCat gave no answer at all, and when a card form
   * was opened here a short while ago and its payment is not booked yet (the
   * buyer approved it in their bank's app, and the browser loaded the page
   * again). Then the payment is looked for again, as after a checkout that
   * ended unpaid, and `found` runs once when it turns up; `firstSeen` says
   * whether this browser learns of the payment only now. A plain "no" stands
   * for an id with no recent card form, and for one that was paid before (a
   * refund). */
  watchOwnPurchase(found: (firstSeen: boolean) => void): void {
    if (!isWebBillingConfigured()) return;
    const note = readWebPurchase();
    if (!note) return;
    if (!this.ownUnanswered && !this.ownPurchasePending()) return;
    const knew = !!note.paidAt;
    this.watchForLatePayment(true, note.id, null, () => found(!knew));
  }

  async restore(): Promise<boolean> {
    return this.isEntitled();
  }

  async identify(appUserID: string, email: string | null, displayName: string | null): Promise<boolean> {
    if (!isGoogleCustomerId(appUserID)) throw new Error('Sign in with Google before buying Pro.');
    this.appUserID = appUserID;
    this.email = email;
    if (isWebBillingConfigured()) {
      // Metadata failure must not prevent the verified entitlement check.
      try {
        const purchases = await this.sdk(appUserID);
        const attributes: Record<string, string> = {};
        if (email) attributes.$email = email;
        if (displayName) attributes.$displayName = displayName;
        if (Object.keys(attributes).length) await purchases.setAttributes(attributes);
      } catch {
        /* fall through */
      }
    }
    await this.linkOwnPurchase();
    return this.isEntitled();
  }

  /** Tell the sync Worker which account this browser's own purchase belongs
   * to, so Pro follows the account to Android and other browsers. Asked on
   * every sign-in and start (the Worker answers the same each time). The
   * browser keeps its id and its Pro whatever the answer is, so nothing here
   * may throw or take Pro away. */
  private async linkOwnPurchase(): Promise<void> {
    const note = readWebPurchase();
    if (!note) return;
    try {
      const { linked, hadPro } = await linkWebPurchase(note.id);
      // No payment under this id (yet): nothing to say.
      if (!linked) return;
      const saved = !note.linked;
      if (saved) {
        noteWebPurchase({ linked: true });
        trackProCheckout('link_ok');
      }
      const paidTwice = hadPro && !note.twiceTold;
      if (saved || paidTwice) this.news = { saved, paidTwice, otherAccount: false };
    } catch (error) {
      if (error instanceof WebPurchaseTakenError) {
        if (!note.otherTold) {
          noteWebPurchase({ otherTold: true });
          trackProCheckout('link_other');
          this.news = { saved: false, paidTwice: false, otherAccount: true };
        }
      } else if (!this.linkFailTold) {
        this.linkFailTold = true;
        trackProCheckout('link_fail');
      }
    }
  }

  takeAccountNews(): ProAccountNews | null {
    const news = this.news;
    this.news = null;
    // Marked only now, when the buyer is really being told.
    if (news?.paidTwice) {
      noteWebPurchase({ twiceTold: true });
      trackProCheckout('double_pro');
    }
    return news;
  }

  async disconnect(): Promise<boolean> {
    // A Google-linked entitlement belongs to the account being disconnected.
    this.appUserID = null;
    this.email = null;
    this.news = null;
    // Retain the SDK instance so a later account can switch with changeUser(),
    // but signed-out code can no longer query or buy as the previous customer.
    // The purchase this browser made itself stays with the browser, as a Play
    // purchase stays with the phone. If RevenueCat cannot be asked right now,
    // what this page last knew about it stands: "could not ask" is never "no".
    return this.ownPro().catch(() => {
      const id = webPurchaseId();
      return !!id && this.ownSeen?.id === id;
    });
  }
}

/** Plans the App Store will sell this buyer, in ladder order. */
export function applePlansFromProducts(products: ReadonlyArray<AppStoreProduct>): ProPlan[] {
  const plans: ProPlan[] = [];
  for (const plan of APPLE_PRO_PLANS) {
    const product = products.find((entry) => entry.identifier === plan.productId);
    if (!product?.priceString) continue;
    plans.push({
      id: plan.id,
      label: PLAN_LABELS[plan.id],
      priceLabel: product.priceString,
      priceMicros: Number.isFinite(product.price) ? Math.round(product.price * 1_000_000) : undefined,
      currency: product.currencyCode,
    });
  }
  return plans;
}

/** App Store (StoreKit 2) provider: the iOS twin of DirectPlayProvider.
 * StoreKit verifies each transaction's signature on the device before the
 * plugin returns it, so an owned entitlement unlocks Pro at once. The Worker
 * then confirms the transaction id with Apple (record, refunds, and linking
 * to an account for cross-platform Pro). */
class AppleStoreProvider implements ProProvider {
  private accountLinked = false;
  private listening = false;

  async init(): Promise<void> {
    if (this.listening) return;
    this.listening = true;
    // Renewals, refunds, Ask to Buy approvals and purchases from another
    // device. Pro transactions are finished once seen; the entitlement itself
    // comes from currentEntitlements, which finishing does not change.
    await AppStoreBilling.addListener('transactionUpdated', (transaction) => {
      if (!(APPLE_PRO_PLANS as ReadonlyArray<{ productId: string }>).some((plan) => plan.productId === transaction.productId)) return;
      void this.verifyOwned([transaction]).finally(() => {
        void AppStoreBilling.finish({ transactionId: transaction.transactionId }).catch(() => {});
        void useProStore.getState().refresh().catch(() => {});
      });
    }).catch((error) => {
      this.listening = false;
      console.warn('[pro] App Store listener failed', error);
    });
  }

  private async owned(): Promise<AppStoreTransaction[]> {
    return withTimeout(ownedAppleProTransactions(), STORE_TIMEOUT_MS, 'Timed out reading App Store purchases.');
  }

  private async verifyOwned(transactions: AppStoreTransaction[]): Promise<void> {
    if (this.accountLinked) {
      await linkApplePurchases(transactions.map((entry) => entry.transactionId)).catch((error) => {
        console.warn('[pro] App Store account linking deferred', error);
      });
      return;
    }
    await Promise.all(transactions.map((entry) =>
      verifyApplePurchase(entry.transactionId).catch((error) => {
        // StoreKit already verified it on the device; the Worker record can wait.
        console.warn('[pro] App Store verification deferred', error);
      })));
  }

  async isEntitled(): Promise<boolean> {
    const owned = await this.owned();
    if (owned.length > 0) {
      void this.verifyOwned(owned);
      return true;
    }
    return this.accountLinked ? getCloudProEntitlement() : false;
  }

  private async products(): Promise<AppStoreProduct[]> {
    const { products } = await withTimeout(
      AppStoreBilling.getProducts({ productIds: APPLE_PRO_PLANS.map((plan) => plan.productId) }),
      STORE_TIMEOUT_MS,
      'Timed out loading App Store products.',
    );
    return products;
  }

  async getPrice(): Promise<string | null> {
    const lifetime = (await this.products()).find((product) => product.identifier === 'pro_lifetime');
    return lifetime?.priceString ?? null;
  }

  async getPlans(): Promise<ProPlan[]> {
    return applePlansFromProducts(await this.products());
  }

  async purchase(planID?: ProPlanID, opts: ProPurchaseOpts = {}): Promise<boolean> {
    const plan = APPLE_PRO_PLANS.find((entry) => entry.id === (planID ?? 'lifetime'));
    if (!plan) throw codedError('That plan is not sold in the App Store.', 'PLAN_NOT_SOLD');
    let result;
    try {
      result = await withTimeout(AppStoreBilling.purchase({ productId: plan.productId }), PURCHASE_TIMEOUT_MS, PURCHASE_TIMEOUT);
    } catch (error) {
      opts.onSheet?.();
      if (!(error instanceof Error) || error.message !== PURCHASE_TIMEOUT) throw error;
      const owned = await this.owned().catch(() => []);
      if (owned.length > 0) {
        notePurchased(opts);
        return true;
      }
      throw codedError("The App Store didn't answer. You were not charged; if that is wrong, tap Restore purchase.", 'PURCHASE_TIMEOUT');
    }
    opts.onSheet?.();
    if (result.status === 'pending') {
      throw codedError('The purchase is waiting for approval. Pro will unlock when it is approved.', 'PURCHASE_PENDING');
    }
    if (result.status !== 'purchased' || !isOwnedPro(result.transaction)) return false;
    const transaction = result.transaction;
    notePurchased(opts);
    await this.verifyOwned([transaction]);
    await AppStoreBilling.finish({ transactionId: transaction.transactionId }).catch(() => {});
    return true;
  }

  async restore(): Promise<boolean> {
    // Apple's review checks for this: a visible restore that asks the App
    // Store to sync, not just a re-read of what the device already has.
    await withTimeout(AppStoreBilling.sync(), PURCHASE_TIMEOUT_MS, 'The App Store took too long. Try again in a moment.');
    return this.sync();
  }

  async sync(): Promise<boolean> {
    const owned = await this.owned();
    if (owned.length > 0) {
      await this.verifyOwned(owned);
      return true;
    }
    return this.accountLinked ? getCloudProEntitlement() : false;
  }

  async identify(_appUserID: string, _email: string | null, _displayName: string | null): Promise<boolean> {
    this.accountLinked = true;
    const owned = await this.owned();
    const applePro = owned.length > 0 ? await linkApplePurchases(owned.map((entry) => entry.transactionId)) : false;
    return applePro || await getCloudProEntitlement();
  }

  async disconnect(): Promise<boolean> {
    this.accountLinked = false;
    return (await this.owned()).length > 0;
  }
}

let provider: ProProvider | null = null;

export function getProProvider(): ProProvider {
  if (!provider) {
    provider = isIosApp()
      ? new AppleStoreProvider()
      : Capacitor.isNativePlatform() ? new DirectPlayProvider() : new WebRevenueCatProvider();
  }
  return provider;
}

/** Test seam: inject a fake provider (Playwright/unit tests). */
export function setProProvider(p: ProProvider): void {
  provider = p;
}

/** The wall's free delete exit. `openFirst` (1.23.10) opens that same project in
 *  the editor instead, untouched, so the user can save a picture before deleting. */
export type ReplaceExit = (() => void) & { openFirst?: () => void };

/**
 * One-line feature gate. Returns true when the user may proceed; otherwise
 * opens the upsell for `feature` and returns false. `trigger` (optional) names
 * the exact wall for its copy and analytics. `onReplace` (optional) is the
 * wall's free "Replace my current project" exit (projects:new / projects:import
 * only); the sheet calls it after its own confirm step. Reads the store
 * synchronously so call sites need no async plumbing.
 */
export function requirePro(feature: ProFeature, trigger?: ProTrigger, onReplace?: ReplaceExit): boolean {
  const st = useProStore.getState();
  if (st.isPro) return true;
  st.openUpsell(feature, trigger, onReplace);
  return false;
}
