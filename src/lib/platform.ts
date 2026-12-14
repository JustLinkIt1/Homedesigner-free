import { Capacitor } from '@capacitor/core';

/** The Android app (Google Play). `Capacitor.isNativePlatform()` used to mean
 *  this, until the iOS app arrived: anything that talks to Google Play, the
 *  Play install referrer or Play's in-app update must check this instead. */
export const isAndroidApp = (): boolean => Capacitor.getPlatform() === 'android';

/** The iOS app (App Store). */
export const isIosApp = (): boolean => Capacitor.getPlatform() === 'ios';

/**
 * Whether the app may mention that Pro or points can also be bought somewhere
 * else ("Bought on web? Sign in…"). Apple forbids pointing at other ways to
 * pay from inside an iOS app; signing in still carries a purchase made
 * elsewhere over, it just is not advertised there.
 */
export const mayMentionOtherStores = (): boolean => !isIosApp();

/**
 * Sign-in (Google everywhere, plus Sign in with Apple in the iOS app) and
 * everything that needs it: AI tools, points, cloud sync of plans, community
 * posting. Since iOS 1.1 the iPhone/iPad app has accounts too, on a 30-day
 * server session (src/lib/iosSession.ts), so plans move between web, Android
 * and iOS with the same account.
 */
export const accountsAvailable = (): boolean => true;
