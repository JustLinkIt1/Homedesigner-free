// Web Pro wall: price first, payment second, account last.
//
// A signed-out web visitor sees the real plan ladder (read-only catalogue, see
// `loadSignedOutWebPlans` in pro.ts), picks a plan and taps Continue.
//
// Pay first (27 Dec 2026): the card form opens at once, with no account. The
// browser buys with its own purchase id (webPurchase.ts) and has Pro straight
// away. One question follows the payment: sign in with Google to keep Pro and
// use it on other devices. It can be skipped; whenever they do sign in, the
// purchase is tied to the account (WebRevenueCatProvider.identify).
//
// Sign-in first (the path before, kept for two cases): the browser cannot keep
// a purchase id, or Pro was on in it before, so the visitor most likely owns
// Pro on an account already. Google sign-in then starts first, and when it
// succeeds checkout opens for the chosen plan with no further tap, bound to
// `google:<sub>`. The anonymous catalogue id never reaches the purchase SDK.
import { Capacitor } from '@capacitor/core';
import { useAuthStore } from '../store/authStore';
import { useProStore } from '../store/proStore';
import { trackProCheckout } from './events';
import { takeNoAccountReason } from './googleAuth';
import { t } from './i18n';
import { browserClearsSiteData } from './platform';
import type { ProFeature, ProPlan, ProPlanID, ProTrigger } from './pro';
import { proSeen } from './proSeen';
import { confirmDialog, toast, useConfirm } from './ui';
import { canKeepWebPurchase, noteWebPurchase, readWebPurchase } from './webPurchase';

/**
 * The hosted web sign-in is a same-tab redirect to Google (googleAuth.ts), so
 * the code after `await signIn()` below never runs there: the page is gone. The
 * buyer came back to the editor with no sheet and had to find Pro again; 5 of
 * the first 11 never did. This note survives the trip, and `resumeCheckout`
 * picks the purchase up where it stopped. localStorage, not sessionStorage:
 * some mobile browsers return in another tab. Used once, for 10 minutes.
 */
const RESUME_KEY = 'homedesigner.checkout-resume.v1';
const RESUME_MAX_AGE_MS = 10 * 60_000;
/** Longest wait for the account before the buy button is given back. */
const RESUME_WAIT_MS = 30_000;
const PLAN_IDS: readonly ProPlanID[] = ['monthly', 'yearly', 'lifetime'];

interface CheckoutNote {
  /** Null: the plain sign-in button, where no plan had been chosen. */
  planID: ProPlanID | null;
  feature: ProFeature | null;
  trigger: ProTrigger | null;
  at: number;
  /** Left by "Try again" on a card form that did not load, not by sign-in. */
  again?: boolean;
}

function leaveCheckoutNote(planID: ProPlanID | null, again = false): void {
  if (Capacitor.isNativePlatform()) return;
  const { upsellFeature, upsellTrigger } = useProStore.getState();
  const note: CheckoutNote = { planID, feature: upsellFeature, trigger: upsellTrigger, at: Date.now(), again };
  try { localStorage.setItem(RESUME_KEY, JSON.stringify(note)); } catch { /* storage blocked: as before */ }
}

function clearCheckoutNote(): void {
  try { localStorage.removeItem(RESUME_KEY); } catch { /* storage blocked */ }
}

function takeCheckoutNote(): CheckoutNote | null {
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

interface WallPlanInput {
  native: boolean;
  /** Web build with a RevenueCat Web Billing key. */
  webBilling: boolean;
  signedIn: boolean;
  /** A signed-out Continue tap is mid-way through sign-in and checkout. */
  handoff: boolean;
  plans: ProPlan[];
  signedOutPlans: ProPlan[];
}

/** The plans the wall lists. Native and signed-in web use the account/store
 * ladder as before. Signed-out web (and the moment between sign-in and the
 * account ladder arriving, mid-handoff) uses the catalogue ladder, so the grid
 * does not vanish under the user's finger. */
export function wallPlans(i: WallPlanInput): ProPlan[] {
  if (i.native) return i.plans;
  if (!i.webBilling) return i.plans;
  if (i.signedIn && (i.plans.length > 0 || !i.handoff)) return i.plans;
  return i.signedOutPlans;
}

/** The price the web Pro entry buttons (toolbar, canvas chip, home screen)
 * show beside "Pro": the one plan the wall would sell, read from the same
 * ladder as the sheet. Null — the button stays the plain "Pro" — on Android and
 * iOS, without web billing, before the prices load (or when they cannot), and
 * when more than one plan is on sale, where one price would not tell the truth. */
export function entryPriceLabel(i: Omit<WallPlanInput, 'handoff'>): string | null {
  if (i.native || !i.webBilling) return null;
  const plans = wallPlans({ ...i, handoff: false });
  if (plans.length !== 1) return null;
  return plans[0].priceLabel?.trim() || null;
}

/** Signed-out web sheet that is selling plans: the under-button line shows. */
export function isSignedOutPlanWall(i: Pick<WallPlanInput, 'native' | 'webBilling' | 'signedIn'>): boolean {
  return !i.native && i.webBilling && !i.signedIn;
}

/** Whether a signed-out visitor in this browser is sold Pro without an account
 * ("pay first"). Not when the browser cannot keep its purchase id: Pro would be
 * gone with the tab. Not when Pro was on here before: that visitor most likely
 * owns Pro on their account, so they sign in first, as before, and are never
 * sold it a second time. And for the one-time plan only: a subscription bought
 * with no account would go on renewing after the browser lost its purchase id. */
export function canPayFirst(planID?: ProPlanID): boolean {
  if (Capacitor.isNativePlatform()) return false;
  if (planID !== undefined && planID !== 'lifetime') return false;
  if (proSeen()) return false;
  return canKeepWebPurchase();
}

/** Pro is on in this browser through a purchase made here without an account,
 * and no account has claimed it yet: clearing the browser's data would lose it. */
export function proInThisBrowserOnly(): boolean {
  if (Capacitor.isNativePlatform()) return false;
  if (useAuthStore.getState().account || !useProStore.getState().isPro) return false;
  const note = readWebPurchase();
  return !!note?.paidAt && !note.linked;
}

/** The buyer chose to sign in so that Pro is kept. On the hosted web this
 * leaves for Google; the purchase is tied to the account when they are back. */
export async function signInToKeepPro(): Promise<void> {
  trackProCheckout('keep_click');
  await useAuthStore.getState().signIn();
}

/** Right after a payment made without an account: one question, and "Maybe
 * later" is a full answer. Pro is already on either way. */
async function offerToKeepPro(): Promise<void> {
  noteWebPurchase({ remindedAt: Date.now() });
  const signIn = await confirmDialog(
    t('Save Pro to your Google account'),
    t('Pro is active in this browser only. If the browser data is cleared (private windows and Safari do this by themselves), Pro goes with it. Sign in with Google to keep it, and to use it on Android and other browsers.'),
    { confirmLabel: t('Sign in with Google'), cancelLabel: t('Maybe later') },
  );
  if (signIn) await signInToKeepPro();
}

/** The same, in a line that interrupts nothing. */
function remindLine(): void {
  noteWebPurchase({ remindedAt: Date.now() });
  toast.action(
    t('Pro is saved in this browser only. Sign in with Google to keep it.'),
    { label: t('Sign in'), onClick: () => { void signInToKeepPro(); } },
  );
}

/** The question when nothing else is being asked; otherwise the line. A dialog
 * opened over another one would leave the first without an answer. */
function askOrRemind(): void {
  if (useConfirm.getState().req) remindLine();
  else void offerToKeepPro();
}

const KEEP_REMINDER_MS = 24 * 60 * 60_000;

/** App start, once the session is known: a browser that has Pro only through
 * its own purchase is told so, with a way to sign in. At once when the buyer
 * was never asked (the payment was found on this visit: the tab was closed on
 * the last step of checkout), otherwise at most once a day. Where the browser
 * deletes a site's data by itself (Safari, iPhone, iPad) a line that fades is
 * not enough for something the buyer paid for: there the question is asked
 * again, as after the payment. */
export function remindToKeepPro(): void {
  if (!proInThisBrowserOnly()) return;
  const note = readWebPurchase();
  if (!note) return;
  if (note.remindedAt !== undefined && Date.now() - note.remindedAt < KEEP_REMINDER_MS) return;
  if (browserClearsSiteData()) askOrRemind();
  else remindLine();
}

/** A payment made in this browser was found only after the page had started
 * (watchOwnPurchase in proStore.ts). New to this browser: the question, as
 * after any payment made without an account. Known already: the usual
 * reminder, if one is due. */
export function ownPurchaseFound(firstSeen: boolean): void {
  if (!proInThisBrowserOnly()) return;
  if (firstSeen) askOrRemind();
  else remindToKeepPro();
}

/** "Try again" on a card form that did not load (cardFormWatch.ts). The page is
 * loaded afresh, which ends the old form for good, and `resumeCheckout` opens
 * the same sheet and one new form. */
export function tryCheckoutAgain(planID: ProPlanID): void {
  leaveCheckoutNote(planID, true);
  window.location.reload();
}

/** Pay first: the card form opens now. The store says "thank you" and closes
 * the sheet; then the one question about keeping Pro. A payment that is booked
 * only after the checkout has ended gets the same, a little later. */
async function payInThisBrowser(planID: ProPlanID, resumed: boolean): Promise<void> {
  await useProStore.getState().purchase(planID, {
    payFirst: true,
    resumed,
    onLatePayment: () => { if (proInThisBrowserOnly()) askOrRemind(); },
  });
  // After a reload the start-up look (watchOwnPurchase) can find the same payment
  // and have asked already: never over a question that is still open.
  if (proInThisBrowserOnly() && !(resumed && useConfirm.getState().req)) void offerToKeepPro();
}

/** The signed-out Continue tap. Resolves when checkout (or, on the sign-in
 * first path, sign-in and then checkout) has finished. Never throws. */
export async function continueWithPlan(planID: ProPlanID): Promise<void> {
  const pro = useProStore.getState();
  if (pro.checkoutHandoff) return;
  pro.setPendingPlan(planID);
  pro.setCheckoutHandoff(true);
  try {
    if (!useAuthStore.getState().account && canPayFirst(planID)) {
      await payInThisBrowser(planID, false);
      return;
    }
    if (!useAuthStore.getState().account) {
      trackProCheckout('signin_click');
      leaveCheckoutNote(planID);
      await useAuthStore.getState().signIn();
      // Still on this page, so nothing to pick up later.
      clearCheckoutNote();
      // Failed or closed sign-in: stay on the sheet, plan still chosen.
      if (!useAuthStore.getState().account) return;
      trackProCheckout('signin_ok');
      const now = useProStore.getState();
      // The account already owns Pro: the existing owned state (sheet gone,
      // Pro active, sign-in toast). Never open a checkout for it.
      if (now.isPro) { now.closeUpsell(); return; }
      // Ownership could not be read, so do not sell blind: the signed-in sheet
      // is showing and the user can tap Continue again.
      if (!useAuthStore.getState().purchasesLinked) return;
      // The visitor dismissed the sheet while Google was open.
      if (!now.upsellOpen) return;
    }
    await useProStore.getState().purchase(planID);
  } finally {
    useProStore.getState().setCheckoutHandoff(false);
  }
}

/** The plain "Sign in with Google" button shown when no prices could load, and
 * the "Already have Pro? Sign in" line under the plans. */
export async function signInFromWall(): Promise<void> {
  trackProCheckout('signin_click');
  leaveCheckoutNote(null);
  await useAuthStore.getState().signIn();
  clearCheckoutNote();
  if (useAuthStore.getState().account) trackProCheckout('signin_ok');
}

/** Back from Google without an account: which of the three fixed reasons. No
 * note of one means Google sent no answer, so the visitor turned back. */
function trackNoAccount(otherwise: 'turned_back' | 'not_valid'): void {
  const reason = takeNoAccountReason() ?? otherwise;
  if (reason === 'google_error') trackProCheckout('signin_google_error');
  else if (reason === 'not_valid') trackProCheckout('signin_not_valid');
  else trackProCheckout('signin_turned_back');
}

/**
 * App start: carry on a purchase that left for Google's sign-in page. The sheet
 * is back at once, for the same wall and plan, and checkout opens as soon as it
 * is known what the account owns (`purchasesLinked`; project sync may still be
 * running). `sessionRestored` settles when that can no longer happen. The same
 * rules as `continueWithPlan`: no checkout for an account that owns Pro,
 * when ownership is unknown, or once the visitor has closed the sheet. Someone
 * who turned back at Google gets the sheet and nothing else. Also picks up
 * after "Try again" on a card form that did not load. Never throws.
 */
export async function resumeCheckout(sessionRestored: Promise<unknown>): Promise<void> {
  if (Capacitor.isNativePlatform()) return;
  const note = takeCheckoutNote();
  if (!note || useProStore.getState().isPro) return;
  const pro = useProStore.getState();
  const showSheet = () => {
    pro.openUpsell(note.feature, note.trigger);
    pro.setPendingPlan(note.planID);
  };
  showSheet();
  if (!useAuthStore.getState().account) {
    if (!note.again) { trackNoAccount('turned_back'); return; }
    if (!note.planID || !canPayFirst(note.planID)) return;
    pro.setCheckoutHandoff(true);
    try { await payInThisBrowser(note.planID, true); } finally { useProStore.getState().setCheckoutHandoff(false); }
    return;
  }
  pro.setCheckoutHandoff(true);
  // The price stays on the sheet while the account's own plans load.
  void pro.loadSignedOutPlans();
  let closedByVisitor = false;
  const watch = useProStore.subscribe((s) => {
    if (!s.upsellOpen && useAuthStore.getState().account) closedByVisitor = true;
  });
  try {
    await ownershipKnown(sessionRestored);
    if (!useAuthStore.getState().account) {
      if (!note.again) trackNoAccount('not_valid');
      // Google's session check failed, which signs out and closes the sheet.
      if (!closedByVisitor) showSheet();
      return;
    }
    if (!note.again) trackProCheckout('signin_ok');
    const now = useProStore.getState();
    if (now.isPro) { now.closeUpsell(); return; }
    // Closing the sheet clears the plan, so another Pro sheet opened since then
    // is not taken for this one.
    if (!note.planID || !useAuthStore.getState().purchasesLinked || !now.upsellOpen || now.pendingPlanID !== note.planID) return;
    await now.purchase(note.planID, { resumed: note.again });
  } finally {
    watch();
    useProStore.getState().setCheckoutHandoff(false);
  }
}

function ownershipKnown(sessionRestored: Promise<unknown>): Promise<void> {
  return new Promise((resolve) => {
    const done = () => { clearTimeout(timer); stop(); resolve(); };
    const timer = setTimeout(done, RESUME_WAIT_MS);
    const stop = useAuthStore.subscribe((s) => { if (s.purchasesLinked) done(); });
    sessionRestored.then(done, done);
  });
}

/** The browser's Back button can bring this page back frozen as it was when it
 * left for Google, its buy button still waiting for an answer that will never
 * come. Load it fresh; the note then reopens the sheet. */
export function reloadIfReturnedFromSignIn(event: { persisted: boolean }): void {
  if (!event.persisted) return;
  if (!useAuthStore.getState().busy && !useProStore.getState().checkoutHandoff) return;
  window.location.reload();
}
