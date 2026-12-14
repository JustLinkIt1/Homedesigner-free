import { create } from 'zustand';
import {
  appleSignInAvailable,
  hasGoogleSession,
  isGoogleSignInConfigured,
  revenueCatUserId,
  signInWithApple,
  signInWithGoogle,
  signOutFromGoogle,
  type GoogleAccount,
} from '../lib/googleAuth';
import { toast } from '../lib/ui';
import { t } from '../lib/i18n';
import { useProStore } from './proStore';
import { startProjectSync, syncProjects, deleteCloudAccount } from '../lib/cloudSync';
import { forgetEmailConsentAccount, setEmailConsentAccount, startEmailOptinCheck } from './emailConsentStore';

const ACCOUNT_CACHE_KEY = 'homedesigner.google-account.v1';
let stopProjectSync: (() => void) | null = null;

/** Account work that runs WITHOUT a human in the loop. */
const SYNC_TIMEOUT_MS = 20_000;
/** Sign-in opens Google's account picker and waits for a person to choose an
 *  account and possibly type a password. Cutting that short is its own bug, so
 *  it gets the same minutes-long bound the Play sheet gets in `lib/pro.ts`. */
const INTERACTIVE_TIMEOUT_MS = 180_000;

/**
 * A backstop so `busy` can never strand. Every `busy` flag here already clears
 * in a `finally`, which is worthless if the awaited promise never settles —
 * and `Promise.allSettled` does not settle while any member is pending.
 *
 * That is what shipped: a stalled request left `busy` true forever, and the Pro
 * sheet spins its primary button (and DISABLES it) while any auth work is busy.
 * The user then cannot buy anything, having pressed nothing. The underlying
 * unbounded `fetch` is fixed in `lib/cloudSync.ts`; this bounds the store too,
 * because sign-in and RevenueCat linking go through dependencies whose hangs we
 * do not control, and a stuck spinner must never be one library away again.
 */
/** Which half of the account handshake failed, and why. `undefined` means the
 *  pair never settled at all — it hit the bound above. */
function describeAccountFailure(
  purchases: PromiseSettledResult<void> | undefined,
  plans: PromiseSettledResult<number> | undefined,
): string {
  const why = (r: PromiseSettledResult<unknown> | undefined) => {
    if (!r) return 'timed out';
    if (r.status === 'rejected') {
      return r.reason instanceof Error ? r.reason.message : String(r.reason ?? 'failed');
    }
    return null;
  };
  const purchaseWhy = why(purchases);
  const planWhy = why(plans);
  if (purchaseWhy && planWhy) return `Signed in, but Pro access and plan sync both failed: ${purchaseWhy}`;
  if (purchaseWhy) return `Signed in, but Pro access didn't link: ${purchaseWhy}`;
  if (planWhy) return `Signed in, but plan sync didn't finish: ${planWhy}`;
  return t("Signed in, but cloud sync couldn't finish. We'll retry when you're online.");
}

function bounded<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([
    promise,
    // Resolve null rather than reject: a timeout here means "could not finish",
    // never "failed" — it must not discard a valid account or entitlement.
    new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
  ]);
}

async function syncAccountData(): Promise<number> {
  stopProjectSync?.();
  stopProjectSync = startProjectSync();
  return syncProjects();
}

function readAccount(): GoogleAccount | null {
  try {
    const value = JSON.parse(localStorage.getItem(ACCOUNT_CACHE_KEY) ?? 'null') as Partial<GoogleAccount> | null;
    if (!value || typeof value.subject !== 'string' || !value.subject) return null;
    return {
      subject: value.subject,
      email: typeof value.email === 'string' ? value.email : null,
      name: typeof value.name === 'string' ? value.name : null,
      imageUrl: typeof value.imageUrl === 'string' ? value.imageUrl : null,
    };
  } catch {
    return null;
  }
}

function writeAccount(account: GoogleAccount | null): void {
  try {
    if (account) localStorage.setItem(ACCOUNT_CACHE_KEY, JSON.stringify(account));
    else localStorage.removeItem(ACCOUNT_CACHE_KEY);
  } catch {
    /* profile cache only */
  }
}

async function linkPurchases(account: GoogleAccount): Promise<void> {
  await useProStore.getState().linkAccount({
    appUserID: revenueCatUserId(account),
    email: account.email,
    displayName: account.name,
  });
}

interface AuthState {
  account: GoogleAccount | null;
  configured: boolean;
  ready: boolean;
  busy: boolean;
  restoreSession: () => Promise<void>;
  /** True when the LAST sign-in also linked the account's purchases, so whether
   *  it already owns Pro is known. The signed-out checkout waits on it. */
  purchasesLinked: boolean;
  /** Without a provider: Google everywhere except the iPhone app, which opens
   *  the chooser (Apple and Google) instead. */
  signIn: (provider?: 'google' | 'apple') => Promise<void>;
  /** iPhone app: the "Sign in" sheet with both buttons is showing. */
  chooserOpen: boolean;
  closeChooser: () => void;
  signOut: () => Promise<void>;
  /** Deletes the account's cloud data on the server, then signs out here. */
  deleteAccount: () => Promise<boolean>;
  syncNow: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  account: readAccount(),
  configured: isGoogleSignInConfigured(),
  ready: false,
  busy: false,
  purchasesLinked: false,
  chooserOpen: false,
  closeChooser: () => set({ chooserOpen: false }),

  restoreSession: async () => {
    const cached = readAccount();
    if (!get().configured || !cached) {
      set({ account: cached, ready: true });
      return;
    }
    try {
      const active = await hasGoogleSession();
      if (!active) {
        stopProjectSync?.();
        stopProjectSync = null;
        writeAccount(null);
        set({ account: null, ready: true });
        setEmailConsentAccount(null);
        void useProStore.getState().unlinkAccount().catch(() => {});
        return;
      }
      set({ account: cached });
      // The hosted web sign-in is a page redirect, so it completes HERE, not in
      // signIn(). The check is once per account and costs nothing once asked.
      startEmailOptinCheck(cached.subject);
      // Bounded like the rest: this one gates `ready`, and a startup that never
      // becomes ready is the same class of stuck UI.
      await bounded(Promise.allSettled([linkPurchases(cached), syncAccountData()]), SYNC_TIMEOUT_MS);
    } catch {
      // Offline startup must not discard a valid cached account or entitlement.
      set({ account: cached });
    } finally {
      set({ ready: true });
    }
  },

  signIn: async (provider) => {
    if (get().busy || !get().configured) return;
    if (!provider && appleSignInAvailable()) {
      set({ chooserOpen: true });
      return;
    }
    const incomplete = provider === 'apple' ? t('Sign-in did not complete.') : t('Google Sign-In did not complete.');
    set({ busy: true, purchasesLinked: false, chooserOpen: false });
    try {
      const account = await bounded(provider === 'apple' ? signInWithApple() : signInWithGoogle(), INTERACTIVE_TIMEOUT_MS);
      // Null means the picker never came back. Fail the sign-in rather than
      // writing a null account over a perfectly good cached one.
      if (!account) throw new Error(incomplete);
      writeAccount(account);
      set({ account, ready: true });
      // Email opt-in card: fire-and-forget, once per account, never awaited,
      // so it can neither block nor fail sign-in.
      startEmailOptinCheck(account.subject);
      const settled = await bounded(
        Promise.allSettled([linkPurchases(account), syncAccountData()]), SYNC_TIMEOUT_MS);
      const purchases = settled?.[0];
      const plans = settled?.[1];
      set({ purchasesLinked: purchases?.status === 'fulfilled' });
      if (purchases?.status === 'fulfilled' && plans?.status === 'fulfilled') {
        const imported = plans.value;
        toast.success(imported
          ? t('Signed in — your plans and Pro access are synced.')
          : t('Signed in — plans and Pro access will sync across devices.'));
      } else {
        // Name WHICH half failed. These two have very different consequences —
        // a failed project sync is cosmetic and retries itself, while failed
        // purchase linking means RevenueCat never learned who this customer is,
        // which affects the plan list and checkout. One shared "cloud sync
        // couldn't finish" for both sent debugging at the wrong subsystem.
        toast.info(describeAccountFailure(purchases, plans));
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (!/cancel/i.test(message)) toast.error(message || incomplete);
    } finally {
      set({ busy: false });
    }
  },

  signOut: async () => {
    if (get().busy || !get().account) return;
    set({ busy: true });
    // Stop cloud writes and clear the visible account immediately. Provider
    // cleanup is best-effort: offline RevenueCat/Google calls must never trap a
    // user in a signed-in UI on a shared desktop or phone.
    stopProjectSync?.();
    stopProjectSync = null;
    writeAccount(null);
    set({ account: null, ready: true });
    setEmailConsentAccount(null);
    const cleanup = await Promise.race([
      Promise.allSettled([
        useProStore.getState().unlinkAccount(),
        signOutFromGoogle(),
      ]),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 8000)),
    ]);
    try {
      if (cleanup?.every((result) => result.status === 'fulfilled')) {
        toast.success(t('Signed out. Designs remain saved on this device.'));
      } else {
        toast.info(t('Signed out on this device. Online account cleanup will retry next time.'));
      }
    } finally {
      set({ busy: false });
    }
  },

  deleteAccount: async () => {
    if (get().busy || !get().account) return false;
    set({ busy: true });
    // Nothing may re-upload while (or after) the server erases the account.
    stopProjectSync?.();
    stopProjectSync = null;
    try {
      await deleteCloudAccount();
    } catch {
      // Still signed in, so keep syncing as before.
      stopProjectSync = startProjectSync();
      toast.error(t("Couldn't delete your account. Try again when you're online."));
      set({ busy: false });
      return false;
    }
    const deletedSubject = get().account?.subject;
    writeAccount(null);
    set({ account: null, ready: true });
    if (deletedSubject) forgetEmailConsentAccount(deletedSubject);
    else setEmailConsentAccount(null);
    await Promise.race([
      Promise.allSettled([
        useProStore.getState().unlinkAccount(),
        signOutFromGoogle(),
      ]),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 8000)),
    ]);
    toast.success(t('Account deleted. Plans saved on this device are still here.'));
    set({ busy: false });
    return true;
  },

  syncNow: async () => {
    const account = get().account;
    if (get().busy || !account) return;
    set({ busy: true });
    try {
      const settled = await bounded(
        Promise.allSettled([linkPurchases(account), syncAccountData()]), SYNC_TIMEOUT_MS);
      if (settled?.[0].status === 'fulfilled' && settled[1].status === 'fulfilled') {
        toast.success(t('Sync complete — plans and Pro access are up to date.'));
      } else {
        toast.error(describeAccountFailure(settled?.[0], settled?.[1]));
      }
    } finally {
      set({ busy: false });
    }
  },
}));
