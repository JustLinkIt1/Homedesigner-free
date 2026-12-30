// Pro entitlement state. Deliberately separate from useDesign: design
// snapshots feed undo/persist, and entitlement must never ride along.
import { create } from 'zustand';
import { Capacitor } from '@capacitor/core';
import { getProProvider, hasPendingPlayProPurchase, isPendingPurchaseError, isRetryableBeforeSheet, playFailureKind, STORE_TIMEOUT_MS, type ProAccountNews, type ProFeature, type ProTrigger, type ProPlan, type ProPlanID, type ReplaceExit } from '../lib/pro';
import {
  isValidReferralCode,
  markReferralRedeemed,
  isReferralRedeemed,
} from '../lib/referral';
import { clearWish, readWish, saveWish, watchStore, type StoreAnswer } from '../lib/buyWait';
import { toast, useConfirm, useToasts } from '../lib/ui';
import { t } from '../lib/i18n';
import { SUPPORT_EMAIL } from '../lib/appInfo';
import { tryCheckoutAgain } from '../lib/checkoutNote';
import { billingErrorDetail, billingRetryOkDetail, trackProWallAction, trackProWallBuyTap, trackProWallSheet } from '../lib/events';
import { PlayBilling } from '../lib/playBilling';
import { notePurchaseFinished, noteProShown } from '../lib/proShown';

const PRO_CACHE_KEY = 'homedesigner.pro.v1';

/** How long a web checkout's own error message stays (ms). It says what became
 *  of the buyer's money in up to three sentences, and one of them asks the
 *  buyer to wait before trying again: an ordinary toast is gone before that
 *  can be read. As long as a notice (ui.ts). */
const WEB_CHECKOUT_ERROR_MS = 12_000;

/** Resume fires on every screen unlock, so the promo-code re-check is rate
 *  limited. Redemption takes a trip to the Play Store, so a minute is nowhere
 *  near the user's perception of "instant". */
const RECHECK_INTERVAL_MS = 60_000;
let lastRecheck = 0;
let signedOutLoad: Promise<void> | null = null;

/** How long a resume waits for an in-flight Play call to settle on its own
 *  before deciding it was stranded. Long enough not to race a purchase that is
 *  about to succeed, short enough that a stuck button frees in a blink rather
 *  than at the provider's minutes-long timeout. */
const SETTLE_GRACE_MS = 2_500;

const readCache = (): boolean => {
  // Browser storage is user-editable and must never be an entitlement source.
  // Android keeps this offline fallback for previously verified Play purchases.
  if (!Capacitor.isNativePlatform()) return false;
  try {
    return localStorage.getItem(PRO_CACHE_KEY) === '1';
  } catch {
    return false;
  }
};

const writeCache = (isPro: boolean) => {
  if (!Capacitor.isNativePlatform()) {
    try { localStorage.removeItem(PRO_CACHE_KEY); } catch { /* cache cleanup only */ }
    return;
  }
  try {
    localStorage.setItem(PRO_CACHE_KEY, isPro ? '1' : '0');
  } catch {
    /* cache only */
  }
  // Mirror to native Preferences: it survives WebView storage clears.
  import('@capacitor/preferences')
    .then(({ Preferences }) => Preferences.set({ key: PRO_CACHE_KEY, value: isPro ? '1' : '0' }))
    .catch(() => {});
};

interface BuyWait { planID: ProPlanID; auto: boolean; back: boolean; earlier: boolean; opens: number }

interface ProState {
  isPro: boolean;
  priceLabel: string | null;
  plans: ProPlan[];
  /** Web only: the price ladder shown to a visitor who has not signed in
   *  (read-only catalogue data, see `loadSignedOutWebPlans`). Empty until it
   *  loads, and stays empty if it cannot, which is the old sign-in-only wall. */
  signedOutPlans: ProPlan[];
  /** The plan the visitor chose before signing in. Survives a failed or
   *  closed sign-in so the sheet still shows it chosen. */
  pendingPlanID: ProPlanID | null;
  /** True from the signed-out Continue tap until sign-in and checkout have
   *  both finished, so the sheet does not flicker between its two layouts. */
  checkoutHandoff: boolean;
  busy: boolean;
  /** Android only (1.23.11): true while a buy tap's first try to reach Google
   *  Play failed and the provider is trying again before any Play sheet, so
   *  the button can say "Connecting to Google Play…". Only ever true while
   *  `busy` is. */
  connecting: boolean;
  upsellFeature: ProFeature | null;
  /** Which specific wall opened the sheet (null for a direct open or a wall
   *  with no trigger key). Read it for a pro_wall_shown event. */
  upsellTrigger: ProTrigger | null;
  /** Whether the Pro sheet is showing. Separate from `upsellFeature` because
   *  the sheet can also be opened directly — from the /buy landing page — with
   *  no feature to frame it, in which case it shows the plain Pro pitch. */
  upsellOpen: boolean;
  /** Part 59 (EXEC cycle 603): when set, the wall also offers a free "Replace my
   *  current project" exit that runs this after the user confirms. Only the
   *  projects:new and projects:import walls set it. */
  upsellReplace: ReplaceExit | null;
  /** Android: a buy tap that could not reach Google Play. `auto`: the buyer's
   *  box, open the payment window when Play is back. `back`: Play answered and
   *  the buyer taps again. `earlier`: left from an earlier app start. `opens`:
   *  windows the app has tried to open by itself since the box was ticked. */
  buyWait: BuyWait | null;
  /** The buyer chose another plan on the Pro screen: the wait is for that one now. */
  setBuyWaitPlan: (planID: ProPlanID) => void;
  setBuyWaitAuto: (auto: boolean) => void;
  /** App start: a purchase left waiting last time is offered once, when Play answers. */
  offerWaitingBuy: () => void;
  refresh: () => Promise<void>;
  /** Web only. Loads (once per page, retried after a failure) the signed-out
   *  price ladder. Never throws; leaves `signedOutPlans` empty on failure. */
  loadSignedOutPlans: () => Promise<void>;
  setPendingPlan: (planID: ProPlanID | null) => void;
  setCheckoutHandoff: (active: boolean) => void;
  /** Silent re-check for an entitlement granted outside the app (Play promo
   *  code). Resolves true only when it flipped a non-Pro user to Pro. */
  recheck: () => Promise<boolean>;
  /** Resolve a purchase/restore that the Play sheet never reported back on, and
   *  free the button. Called on resume — the only moment we can tell. Resolves
   *  true only when it flipped a non-Pro user to Pro. */
  settleStranded: () => Promise<boolean>;
  /** `resumed` is set only by the app itself, when it reopens a checkout that
   *  failed for lack of a connection: it is the same buy tap, so it is not
   *  counted as a second one. */
  /** `payFirst` (web only): the signed-out wall sells Pro to this browser with
   *  no account; no other caller sets it. `onLatePayment` (web only): runs
   *  after Pro was switched on by a payment that was booked only after the
   *  checkout had ended. */
  purchase: (planID?: ProPlanID, opts?: { resumed?: boolean; payFirst?: boolean; onLatePayment?: () => void }) => Promise<void>;
  restore: () => Promise<void>;
  linkAccount: (account: { appUserID: string; email: string | null; displayName: string | null }) => Promise<void>;
  unlinkAccount: () => Promise<void>;
  /** Web only, at app start once the session is known: a payment made in this
   *  browser that the first look could not see (it was booked a little late,
   *  or RevenueCat gave no answer) is looked for again, and Pro switches on
   *  without a reload when it turns up. `then` runs after that, with whether
   *  this browser learns of the payment only now. */
  watchOwnPurchase: (then?: (firstSeen: boolean) => void) => void;
  redeemCode: (code: string) => boolean;
  /** Omit the feature for a direct "buy Pro" entry with no feature framing. */
  openUpsell: (f?: ProFeature | null, trigger?: ProTrigger | null, onReplace?: ReplaceExit | null) => void;
  closeUpsell: () => void;
}

/**
 * What to tell a buyer whose purchase failed, or null to show the error's own
 * text. Until 1.22.83 every Play failure showed Play's raw English text
 * ("Product query failed (Play 12 ...)"), which says neither what went wrong
 * nor what to do, and nearly nobody tapped again after it.
 */
export function purchaseFailureMessage(err: unknown, willResume: boolean): string | null {
  switch (playFailureKind(err)) {
    case 'network':
      return willResume
        ? t('You’re offline. Connect to the internet and the Google Play checkout will open by itself.')
        : t('Couldn’t reach Google Play. Check your connection and tap again. You were not charged.');
    case 'unavailable':
      return t('Google Play can’t take purchases on this device right now. Open the Play Store, check that you’re signed in and that it’s up to date, then try again.');
    case 'outdated':
      return t('Your Play Store app is too old for this purchase. Update the Play Store, then try again.');
    default:
      return null;
  }
}

/**
 * 1.23.15: code -2 stops the buyer until the Play Store app is updated, and the
 * toast above gave no way to do it: 1 of the first 2 buyers on 1.23.14 ended
 * there. Play has no link to its own update, so the dialog names the steps
 * (support.google.com/googleplay/answer/15747876) and opens the Play Store.
 */
function askToUpdatePlayStore(): void {
  void useConfirm.getState()
    .ask({
      title: t('Update the Play Store to buy Pro'),
      message: t('Your Play Store app is probably too old for this purchase. You were not charged.'),
      // The menu words are the ones Google Play shows, in each language.
      steps: [
        t('Open the Play Store and tap your profile picture at the top right.'),
        t('Tap Settings → About → Update Play Store.'),
        t('Once it has updated, come back here and try again.'),
      ],
      confirmLabel: t('Open Play Store'),
      danger: false,
    })
    .then(async (ok) => {
      if (ok !== true) return;
      trackProWallAction('open_play_store');
      const { opened } = await PlayBilling.openPlayStore();
      if (!opened) throw new Error('not opened');
    })
    .catch(() => toast.error(t('Couldn’t open the Play Store. Please open it yourself.')));
}

/**
 * The store is holding a Pro payment for the buyer's approval outside the app.
 * On Google Play this is mostly India: a subscription needs a UPI AutoPay or
 * card e-mandate approved in the buyer's UPI or bank app, and an order nobody
 * approves stays "pending" in Play Console and is cancelled, uncharged, a few
 * days later (12 Dec 2026: ₹230 monthly orders on 11 and 12 Dec). Buyers were
 * only told "Payment is pending", in English, as an error toast, so they
 * never learned there was a step left. Say what the step is, in a dialog that
 * stays until it is closed.
 */
export function pendingPaymentNotice(platform: string): { title: string; message: string } {
  if (platform === 'ios') {
    return {
      title: t('Waiting for approval'),
      message: t('The purchase is waiting for approval. Pro will unlock when it is approved.'),
    };
  }
  return {
    title: t('Approve your payment to get Pro'),
    message: t('Google Play is waiting for you to approve this payment. If you were asked to set up AutoPay, open your UPI or bank app and approve the request there. Pro unlocks as soon as the payment goes through. Orders that are not approved are cancelled after a few days and you are not charged.'),
  };
}

let pendingNoticeOpen = false;
let pendingReminderShown = false;

function showPendingPaymentNotice(): void {
  if (pendingNoticeOpen) return;
  pendingNoticeOpen = true;
  const { title, message } = pendingPaymentNotice(Capacitor.getPlatform());
  void useConfirm.getState()
    .ask({ title, message, confirmLabel: t('OK'), danger: false, notice: true })
    .finally(() => { pendingNoticeOpen = false; });
}

/** Web "pay first": said once, right after sign-in, about the purchase this
 * browser made before anyone signed in. A second payment is money, so it gets
 * a dialog that has to be read; the rest is a line. */
function tellAccountNews(news: ProAccountNews): void {
  if (news.paidTwice) {
    void useConfirm.getState().ask({
      title: t('This Google account already had Pro'),
      message: t('This account already had Pro. If you paid twice by mistake, write to {email} and we will refund the extra payment.').replace('{email}', SUPPORT_EMAIL),
      confirmLabel: t('OK'),
      danger: false,
      notice: true,
    });
  } else if (news.saved) {
    toast.success(t('Pro is saved to your Google account. Sign in on Android or another browser to use it there.'));
  } else if (news.otherAccount) {
    toast.notice(t('Pro in this browser belongs to another Google account. It stays active here.'));
  }
}

/** On app start or resume, while Play still holds an unapproved Pro payment:
 * remind the buyer once per app session. Android only; silent on any error. */
async function remindPendingPayment(): Promise<void> {
  if (pendingReminderShown) return;
  if (!(await hasPendingPlayProPurchase())) return;
  if (useProStore.getState().isPro || pendingReminderShown) return;
  pendingReminderShown = true;
  endBuyWait(); // the first payment is still open: never offer a second one
  showPendingPaymentNotice();
}

/** How long a checkout that failed offline waits for the connection to return. */
export const RESUME_WINDOW_MS = 5 * 60_000;
/** Pause after the device reports a connection, so Play has one too. */
const RESUME_SETTLE_MS = 1_500;
let cancelResume: (() => void) | null = null;
/** Counts buy taps, so one given up for another never opens a sheet. */
let lastTap = 0;
/** The last tap whose button settleStranded freed. */
let givenUpTap = 0;

/**
 * A buyer tapped buy with no connection. Open the checkout for them when the
 * connection returns, once, and only while the Pro sheet they tapped it on is
 * still open: half of the first 18 Play billing errors came from people who
 * were offline at that moment, and none of them came back to tap again.
 */
function resumeWhenOnline(planID: ProPlanID | undefined): void {
  cancelResume?.();
  if (typeof window === 'undefined') return;
  const expires = Date.now() + RESUME_WINDOW_MS;
  const stop = () => {
    window.removeEventListener('online', onOnline);
    if (cancelResume === stop) cancelResume = null;
  };
  function onOnline() {
    stop();
    window.setTimeout(() => {
      const state = useProStore.getState();
      if (Date.now() > expires || state.busy || state.isPro || !state.upsellOpen) return;
      void state.purchase(planID, { resumed: true });
    }, RESUME_SETTLE_MS);
  }
  window.addEventListener('online', onOnline);
  cancelResume = stop;
}

// ---- Waiting for Google Play (Android, src/lib/buyWait.ts) ----
let stopStoreWatch: (() => void) | null = null;
/** Windows the app may try to open by itself for one tick of the box. */
const AUTO_OPENS = 2;
const OFFER_TTL = 12_000;
/** Is a sign-in running? It may bring Pro, so nothing opens meanwhile (set by authStore). */
let signingIn = (): boolean => false;
export function setSigningIn(check: () => boolean): void { signingIn = check; }

function endBuyWait(): void {
  stopStoreWatch?.();
  stopStoreWatch = null;
  clearWish();
  if (useProStore.getState().buyWait) useProStore.setState({ buyWait: null });
}

/** Can the waiting purchase go on? Play sells the plan, and the buyer neither
 * owns Pro already nor has a payment waiting for approval. */
async function askStore(): Promise<StoreAnswer> {
  const provider = getProProvider();
  const { buyWait, busy } = useProStore.getState();
  if (!buyWait || !provider.askStore || busy || signingIn()) return 'no';
  const answer = await provider.askStore(buyWait.planID);
  if (answer !== 'yes') return answer;
  if (await provider.isEntitled()) { // throws when it cannot be read: asked again later
    if (!useProStore.getState().isPro) {
      useProStore.setState({ isPro: true, upsellFeature: null, upsellTrigger: null }); // ends the wait
      writeCache(true);
      toast.success(t('Pro unlocked — thank you!'));
    }
    return 'no';
  }
  if (await hasPendingPlayProPurchase()) { endBuyWait(); void remindPendingPayment(); return 'no'; }
  // A tap, a sign-in or another plan while we asked: ask again.
  const now = useProStore.getState();
  return now.busy || signingIn() || now.buyWait?.planID !== buyWait.planID ? 'no' : 'yes';
}

function askUntilBack(): void {
  stopStoreWatch?.();
  stopStoreWatch = getProProvider().askStore ? watchStore(askStore, storeIsBack) : null;
}

/** Google Play could not be reached for this tap: show the note and keep
 * asking. `before`: the wait that was on when it began; `byApp`: the app opened it. */
function waitForStore(planID: ProPlanID, offline: boolean, before: BuyWait | null, byApp: boolean): void {
  const opens = before && byApp ? before.opens + 1 : 0;
  // With no connection at all the app has always reopened the checkout by
  // itself, so there the box starts ticked. Otherwise the buyer ticks it. Never
  // ticked unseen: with the Pro screen closed there is no box to untick.
  const auto = before ? before.auto && opens < AUTO_OPENS : offline && useProStore.getState().upsellOpen;
  if (!auto && !useProStore.getState().upsellOpen) return; // nobody asked, nothing to show
  // `pendingPlanID` too: when the window opens the wait is over, and the screen
  // must not fall back to a plan from an earlier offer.
  useProStore.setState({ buyWait: { planID, auto, back: false, earlier: false, opens }, pendingPlanID: planID });
  if (auto) saveWish(planID);
  if (!before) trackProWallAction('buy_wait:shown');
  askUntilBack();
}

function storeIsBack(answer: 'yes' | 'stop'): void {
  stopStoreWatch = null;
  const { buyWait, isPro, upsellOpen, purchase } = useProStore.getState();
  if (!buyWait || isPro) { endBuyWait(); return; }
  if (upsellOpen) {
    // A wish from an earlier start opens nothing by itself either.
    if (!buyWait.auto || buyWait.earlier) {
      if (answer === 'stop') { endBuyWait(); return; } // not "back": the next tap says why
      clearWish();
      useProStore.setState({ buyWait: { ...buyWait, auto: false, back: true } });
      return;
    }
    if (useConfirm.getState().req) { askUntilBack(); return; } // another question first
    trackProWallAction('buy_wait:open');
    // The wait ends as the window opens: the screen keeps showing this plan.
    useProStore.getState().setPendingPlan(buyWait.planID);
    // Also when Play now refuses ('stop'): the purchase says why.
    void purchase(buyWait.planID, { resumed: true });
    return;
  }
  // The Pro screen is closed: never a payment window over the plan, only an offer.
  if (answer === 'stop' || !buyWait.auto) { endBuyWait(); return; }
  const message = t('Google Play is back. You can finish your purchase now.');
  const label = t('Continue to Google Play');
  if (!buyWait.earlier) {
    useProStore.setState({ buyWait: { ...buyWait, back: true } }); // what the Pro screen says if it is opened now
    trackProWallAction('buy_wait:offer');
    useToasts.getState().push(message, 'info', { label, onClick: takeOffer, tone: 'pro' }, OFFER_TTL);
    return;
  }
  if (useConfirm.getState().req) { askUntilBack(); return; } // another question first
  trackProWallAction('buy_wait:offer');
  void useConfirm.getState()
    .ask({ title: t('Finish getting Pro?'), message, confirmLabel: label, danger: false })
    .then((ok) => { if (ok === true) takeOffer(); else endBuyWait(); });
}

/** The buyer tapped the offer: the Pro screen on their plan, and Google's window. */
function takeOffer(): void {
  const { buyWait, isPro, busy, openUpsell, setPendingPlan, purchase } = useProStore.getState();
  if (!buyWait || isPro || busy) return;
  trackProWallAction('buy_wait:offer_tap');
  setPendingPlan(buyWait.planID);
  openUpsell();
  void purchase(buyWait.planID, { resumed: true });
}

/** Android: the plan the Pro screen has to show as chosen, if one is named: the
 * one a tap is waiting for, else the one of an accepted offer. */
export const namedPlan = (s: Pick<ProState, 'buyWait' | 'pendingPlanID'>): ProPlanID | null =>
  (s.buyWait && !s.buyWait.earlier ? s.buyWait.planID : s.pendingPlanID);

export const useProStore = create<ProState>((set, get) => ({
  // Seeded synchronously so gates work instantly and offline. A redeemed
  // referral code counts even if the entitlement cache was clobbered.
  isPro: readCache() || isReferralRedeemed(),
  priceLabel: null,
  plans: [],
  signedOutPlans: [],
  pendingPlanID: null,
  checkoutHandoff: false,
  busy: false,
  connecting: false,
  upsellFeature: null,
  upsellTrigger: null,
  upsellOpen: false,
  upsellReplace: null,
  buyWait: null,

  setBuyWaitAuto: (auto) => {
    const { buyWait } = get();
    if (!buyWait || buyWait.auto === auto) return;
    trackProWallAction(auto ? 'buy_wait:tick' : 'buy_wait:untick');
    set({ buyWait: { ...buyWait, auto, opens: 0 } });
    if (auto) { saveWish(buyWait.planID); askUntilBack(); } else clearWish(); // the asking may have run out
  },

  setBuyWaitPlan: (planID) => {
    const { buyWait } = get();
    if (!buyWait || buyWait.planID === planID) return;
    set({ buyWait: { ...buyWait, planID } });
    if (buyWait.auto) saveWish(planID);
  },

  offerWaitingBuy: () => {
    if (get().buyWait || !getProProvider().askStore) return;
    const planID = readWish();
    if (!planID) return;
    if (get().isPro) { clearWish(); return; }
    set({ buyWait: { planID, auto: true, back: false, earlier: true, opens: 0 } });
    askUntilBack();
  },

  refresh: async () => {
    const provider = getProProvider();
    // Native Preferences may hold an entitlement the WebView cache lost.
    if (Capacitor.isNativePlatform() && !get().isPro) {
      try {
        const { Preferences } = await import('@capacitor/preferences');
        const { value } = await Preferences.get({ key: PRO_CACHE_KEY });
        if (value === '1') set({ isPro: true });
      } catch {
        /* preferences unavailable */
      }
    }
    try {
      await provider.init();
      // Direct Billing queries Play ownership. A redeemed referral code remains
      // a local grandfathered grant and is never allowed to revoke that result.
      // A redeemed referral code is a grant in its own right: RevenueCat
      // knows nothing about it, so it must never be able to revoke it.
      const entitled = (await provider.isEntitled()) || isReferralRedeemed();
      // Only a SUCCESSFUL response may change the flag — a network error must
      // never lock a paying user out of what they bought.
      set({ isPro: entitled });
      writeCache(entitled);
      if (!entitled) void remindPendingPayment();
    } catch {
      /* keep cached entitlement */
    }
    try {
      const price = await provider.getPrice();
      if (price) set({ priceLabel: price });
    } catch {
      /* price is cosmetic */
    }
    try {
      showPlans(await provider.getPlans());
    } catch {
      /* plan choices are cosmetic until checkout */
    }
  },

  loadSignedOutPlans: async () => {
    if (Capacitor.isNativePlatform() || get().signedOutPlans.length > 0) return;
    const run = signedOutLoad ?? (async () => {
      try {
        const provider = getProProvider();
        const loaded = provider.getSignedOutPlans ? await provider.getSignedOutPlans() : [];
        set({ signedOutPlans: loaded });
      } catch {
        /* no prices signed out: the wall keeps its plain sign-in button */
      }
    })();
    signedOutLoad = run;
    try { await run; } finally { if (signedOutLoad === run) signedOutLoad = null; }
  },

  setPendingPlan: (planID) => set({ pendingPlanID: planID }),
  setCheckoutHandoff: (active) => set({ checkoutHandoff: active }),

  recheck: async () => {
    // Nothing to find: a Pro user is already Pro, and this must never be able
    // to take Pro away — a flaky read on resume revoking a paid unlock would be
    // far worse than a promo code taking one more resume to appear.
    if (get().isPro) return false;
    const now = Date.now();
    if (now - lastRecheck < RECHECK_INTERVAL_MS) return false;
    lastRecheck = now;
    const provider = getProProvider();
    try {
      await provider.init();
      // Query Play directly on resume so pending purchases and promo redemptions
      // become visible without relying on a stale SDK customer cache.
      const entitled = await provider.isEntitled();
      if (!entitled) {
        void remindPendingPayment();
        return false;
      }
      set({ isPro: true, upsellFeature: null, upsellTrigger: null });
      writeCache(true);
      return true;
    } catch {
      // Offline or store unavailable — try again on the next resume.
      lastRecheck = 0;
      return false;
    }
  },

  settleStranded: async () => {
    if (!get().busy) return false;
    // Coming back to the foreground is ALSO what a normal, successful purchase
    // looks like a moment before its promise resolves. Give the in-flight call
    // a beat to land on its own rather than racing it.
    await new Promise((r) => setTimeout(r, SETTLE_GRACE_MS));
    if (!get().busy) return false;
    // Still waiting, with the sheet gone and the user back in the app. Play
    // never delivered a result: Android can destroy the host Activity behind
    // the billing sheet (testers frequently have "Don't keep activities" on),
    // and a PENDING purchase — one whose payment needs a further step — never
    // calls back at all. Either way the answer now lives with the store, not
    // with a callback that is not coming. Ask it, then release the UI.
    let unlocked = false;
    try {
      const provider = getProProvider();
      const entitled = provider.sync ? await provider.sync() : await provider.isEntitled();
      if (entitled && !get().isPro) {
        set({ isPro: true, upsellFeature: null, upsellTrigger: null });
        writeCache(true);
        unlocked = true;
      }
    } catch {
      // Offline or store unreachable. Freeing the button is still right: a
      // spinner the user cannot dismiss is worse than one they can retry.
    }
    givenUpTap = lastTap; // whatever still waits for its plan is given up with the button
    set({ busy: false, connecting: false });
    // The usual reason a sheet never answers: Play is holding the payment for
    // approval in the buyer's UPI or bank app. Tell them now, while they are
    // still here, not only on the next app start.
    if (!unlocked && !get().isPro && (await hasPendingPlayProPurchase())) {
      pendingReminderShown = true;
      showPendingPaymentNotice();
    }
    return unlocked;
  },

  purchase: async (planID, opts = {}) => {
    if (get().busy) return;
    set({ busy: true });
    // A new attempt replaces any checkout that was waiting for a connection.
    cancelResume?.();
    // The wait ends here, before any window can open, so nothing that happens to
    // the window or the app can bring it back; only a new miss starts it again.
    const waited = get().buyWait;
    endBuyWait();
    // Android only (a no-op on web): one buy tap and the wall it came from
    // (as pro_wall_shown names it), no plan, product or price (part 58).
    const { upsellTrigger, upsellFeature } = get();
    if (!opts.resumed) trackProWallBuyTap(upsellTrigger ?? upsellFeature ?? 'direct');
    if (!opts.resumed) {
      // Android only (1.23.17): were the plan's details there already?
      const ready = getProProvider().buyReadiness?.(planID);
      if (ready) trackProWallAction(`buy_ready:${ready}`);
    }
    // The Pro screen this tap came from; closing it, or freeing the button, ends
    // the tap until the Play sheet is open.
    const onScreen = get().upsellOpen;
    const tap = ++lastTap;
    // What the app opens by itself never opens over another app.
    const away = () => !!opts.resumed && typeof document !== 'undefined' && document.visibilityState === 'hidden';
    // The Play sheet normally appears in well under a second. When Play Billing
    // cannot reach its service it appears never — and the provider's bound is
    // deliberately minutes long, because cutting a real purchase short is the
    // worse failure. That leaves a silent spinner in between, which is exactly
    // what "it hangs" felt like to the tester. Say something instead: the sheet
    // is still the only thing that can finish this, but the user now knows the
    // app is waiting on Play rather than broken, and "Maybe later" stays live.
    //
    // MUST stay above the provider's STORE_TIMEOUT_MS (12s), which bounds the
    // getOfferings() call that runs BEFORE any sheet exists. At 12s the two
    // raced, so a store lookup that simply timed out announced itself as "still
    // waiting for the Play Store" — telling the user (and three debugging
    // sessions) that Play was holding a sheet open when Play had never been
    // asked for one. This toast may only appear once a sheet is genuinely the
    // thing being waited on; anything earlier reports its own failure.
    // Android and iPhone only: on the web `busy` covers the whole time a buyer
    // types their card into the checkout, where this line would be wrong.
    const slow = setTimeout(() => {
      if (get().busy && Capacitor.isNativePlatform()) toast.info(t('Still waiting for the Play Store…'));
    }, STORE_TIMEOUT_MS + 8_000);
    try {
      // Android only: this attempt reached the Play sheet, on the same wall as
      // the buy tap; a resumed checkout's sheet is a real sheet, so it counts.
      // The provider calls this alike for a purchase, a cancel, a pending
      // payment or an error, so it says nothing about the outcome (1.22.85).
      const ok = await getProProvider().purchase(planID, {
        onSheet: () => trackProWallSheet(upsellTrigger ?? upsellFeature ?? 'direct'),
        isGivenUp: () => tap !== lastTap || tap <= givenUpTap || !get().busy || get().isPro || away() || (onScreen && !get().upsellOpen),
        // The plan is still loading (1.23.17), or a try before the sheet failed
        // and is being repeated (1.23.11).
        onRetrying: () => { if (get().busy && tap === lastTap) set({ connecting: true }); },
        // A repeated try reached the sheet (1.23.13): count the rescue.
        onRetryOk: (retriedAfter, tries) => {
          const rescued = billingRetryOkDetail(retriedAfter, tries);
          if (rescued) trackProWallAction(rescued);
        },
        // The store reported the purchase complete (HD 12314): start the
        // pro_shown_after_purchase clock, before the server check.
        onPurchased: () => notePurchaseFinished(get().isPro),
        payFirst: opts.payFirst,
        // Web only: the payment was booked after the checkout had already
        // ended, and the provider found it a little later. The same as a
        // purchase that came back paid.
        onLatePayment: () => {
          if (get().isPro) return;
          set({ isPro: true, upsellFeature: null, upsellTrigger: null });
          writeCache(true);
          toast.success(t('Pro unlocked — thank you!'));
          opts.onLatePayment?.();
        },
        onTryAgain: () => tryCheckoutAgain({ planID: planID ?? 'lifetime', feature: upsellFeature, trigger: upsellTrigger }),
      });
      if (ok) {
        // A provider that did not call onPurchased: start it now (a no-op if it did).
        notePurchaseFinished(get().isPro);
        // `settleStranded` may already have found this purchase on resume and
        // announced it. Setting the flag again is harmless; congratulating the
        // user twice for one payment is not.
        const alreadyKnown = get().isPro;
        set({ isPro: true, upsellFeature: null, upsellTrigger: null });
        writeCache(true);
        if (!alreadyKnown) toast.success(t('Pro unlocked — thank you!'));
      } else if (Capacitor.isNativePlatform()) {
        // The provider resolved false without throwing: the flow ended without a
        // confirmed transaction (e.g. sheet dismissed in a way that isn't
        // reported as a cancel error). Never leave the user with zero feedback —
        // and if they WERE charged, Restore is the recovery path. (Web's mock
        // provider intentionally returns false after opening the Play listing.)
        toast.info("Purchase didn't complete. If you were charged, use Restore purchase.");
      }
    } catch (err) {
      if (isPendingPurchaseError(err)) {
        // Not a failure: the store is waiting for the buyer's approval.
        pendingReminderShown = true;
        showPendingPaymentNotice();
        return;
      }
      // Android only: the Play response code of a failed purchase. A cancel or
      // a pending payment gives null and sends nothing.
      const detail = billingErrorDetail(err);
      if (detail) trackProWallAction(detail);
      // A newer tap has the screen: no message over it.
      if (tap !== lastTap) return;
      const msg = err instanceof Error ? err.message : '';
      const offlineNow = typeof navigator !== 'undefined' && navigator.onLine === false;
      const canAsk = !!getProProvider().askStore;
      // Google Play could not be reached and no payment window was opened: wait
      // for it, with the note on the Pro screen instead of a message that goes.
      if (canAsk && playFailureKind(err) === 'network' && isRetryableBeforeSheet(err)) {
        waitForStore(planID ?? 'lifetime', offlineNow, waited?.earlier && !opts.resumed ? null : waited, !!opts.resumed);
        if (!get().upsellOpen) toast.error(purchaseFailureMessage(err, false)!);
        return;
      }
      // Given up before any window (the app went to the background, the screen
      // was closed): what the buyer ticked still holds.
      if ((err as { code?: unknown } | null)?.code === 'GIVEN_UP' && opts.resumed && waited?.auto && !get().isPro) {
        set({ buyWait: { ...waited, back: false, earlier: false } });
        saveWish(waited.planID);
        askUntilBack();
      }
      if (!/cancel/i.test(msg)) {
        // No connection at all: reopen the checkout when it comes back. Not
        // after a resumed attempt, so one tap can open at most two checkouts.
        const willResume = offlineNow && !canAsk && !opts.resumed && Capacitor.isNativePlatform() && playFailureKind(err) === 'network';
        // Play's codes only mean something on Android; the web checkout keeps
        // its own error text.
        if (Capacitor.getPlatform() === 'android' && playFailureKind(err) === 'outdated') {
          askToUpdatePlayStore();
          return;
        }
        const friendly = Capacitor.isNativePlatform() ? purchaseFailureMessage(err, willResume) : null;
        const text = friendly ?? (msg || 'Purchase did not complete. You were not charged.');
        if (Capacitor.isNativePlatform()) toast.error(text);
        else useToasts.getState().push(text, 'error', undefined, WEB_CHECKOUT_ERROR_MS);
        if (willResume) resumeWhenOnline(planID);
      }
    } finally {
      clearTimeout(slow);
      // Given up for a newer tap (settleStranded freed the button): the button is that one's now.
      if (tap === lastTap && tap > givenUpTap) set({ busy: false, connecting: false });
    }
  },

  restore: async () => {
    if (get().busy) return;
    set({ busy: true });
    try {
      const ok = await getProProvider().restore();
      if (ok) {
        set({ isPro: true, upsellFeature: null, upsellTrigger: null });
        writeCache(true);
        toast.success('Pro purchase restored.');
      } else {
        toast.info('No previous Pro purchase found for this account.');
      }
    } catch {
      toast.error("Couldn't reach the store — try again when you're online.");
    } finally {
      set({ busy: false });
    }
  },

  linkAccount: async ({ appUserID, email, displayName }) => {
    const provider = getProProvider();
    await provider.init();
    const entitled = (await provider.identify(appUserID, email, displayName)) || isReferralRedeemed();
    // Web: what signing in did to a purchase this browser made before sign-in.
    const news = provider.takeAccountNews?.() ?? null;
    const priceLabel = await provider.getPrice().catch(() => null);
    const plans = await provider.getPlans().catch(() => []);
    set({ isPro: entitled, plans, ...(priceLabel ? { priceLabel } : {}) });
    writeCache(entitled);
    if (news) tellAccountNews(news);
  },

  unlinkAccount: async () => {
    const provider = getProProvider();
    let entitled = isReferralRedeemed();
    // Clear account-derived state before touching the network so sign-out is
    // immediate and cannot leave another person's Pro badge or prices visible.
    set({ isPro: entitled, plans: [], priceLabel: null, upsellFeature: null, upsellTrigger: null, upsellOpen: false, upsellReplace: null });
    writeCache(entitled);
    try {
      await provider.init();
      entitled = (await provider.disconnect()) || entitled;
    } finally {
      // A device-owned Play purchase remains valid after account sign-out.
      set({ isPro: entitled, plans: [], priceLabel: null, upsellFeature: null, upsellTrigger: null, upsellOpen: false, upsellReplace: null });
      writeCache(entitled);
    }
  },

  watchOwnPurchase: (then) => {
    if (Capacitor.isNativePlatform() || get().isPro) return;
    getProProvider().watchOwnPurchase?.((firstSeen) => {
      if (get().isPro) return;
      set({ isPro: true, upsellFeature: null, upsellTrigger: null });
      writeCache(true);
      // Thanked when the payment is news to this browser. A purchase it knew
      // of already simply comes back.
      if (firstSeen) toast.success(t('Pro unlocked — thank you!'));
      then?.(firstSeen);
    });
  },

  redeemCode: (code: string) => {
    if (!isValidReferralCode(code)) return false;
    markReferralRedeemed(code);
    set({ isPro: true, upsellFeature: null, upsellTrigger: null });
    writeCache(true);
    toast.success('Pro unlocked with your referral code!');
    return true;
  },

  openUpsell: (f = null, trigger = null, onReplace = null) => set({ upsellFeature: f, upsellTrigger: trigger, upsellOpen: true, upsellReplace: onReplace }),
  closeUpsell: () => {
    cancelResume?.();
    // With the box ticked the wait goes on and is offered when Play is back,
    // unless the note already said that it is.
    const { buyWait } = get();
    if (buyWait && (!buyWait.auto || buyWait.back)) endBuyWait();
    set({ upsellFeature: null, upsellTrigger: null, upsellOpen: false, pendingPlanID: null, upsellReplace: null });
  },
}));

// HD 12314: the first isPro false -> true flip after a completed purchase is
// when Pro shows (the "Pro unlocked" toast and the closed wall come with the
// same set()). noteProShown does nothing unless a purchase started the clock.
useProStore.subscribe((state, prev) => {
  if (state.isPro && !prev.isPro) noteProShown();
});
// Pro from anywhere (bought, restored, a code) ends a waiting purchase.
useProStore.subscribe((state, prev) => {
  if (state.isPro && !prev.isPro) endBuyWait();
});

/** Plans that arrived while a purchase was running: shown once it is over, so
 * the button and the chosen plan never change under a waiting tap. */
let heldPlans: ProPlan[] | null = null;
function showPlans(plans: ProPlan[]): void {
  if (useProStore.getState().busy) { heldPlans = plans; return; }
  heldPlans = null;
  useProStore.setState({ plans });
}

// Android (1.23.17): while the Pro screen is open its plans are looked up, and
// again if that fails (src/lib/playPlanLoader.ts).
let stopWatching: (() => void) | null = null;
useProStore.subscribe((state, prev) => {
  if (!state.busy && prev.busy && heldPlans) showPlans(heldPlans);
  const open = state.upsellOpen && !state.isPro;
  if (open === (prev.upsellOpen && !prev.isPro)) return;
  stopWatching?.();
  stopWatching = open ? getProProvider().watchPlans?.(showPlans) ?? null : null;
});
