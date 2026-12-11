import { Capacitor } from '@capacitor/core';

/** The Android app (Google Play). `Capacitor.isNativePlatform()` used to mean
 *  this, until the iOS app arrived: anything that talks to Google Play, the
 *  Play install referrer or Play's in-app update must check this instead. */
export const isAndroidApp = (): boolean => Capacitor.getPlatform() === 'android';

/** The iOS app (App Store). */
export const isIosApp = (): boolean => Capacitor.getPlatform() === 'ios';

/**
 * Accounts and everything that needs one (AI tools, AI points, cloud sync,
 * community posting) run on Google sign-in. The first iOS release ships
 * without accounts: Apple requires Sign in with Apple next to Google, and
 * Apple's identity token lasts ten minutes, so it needs a server session
 * first. Until then the iOS app hides sign-in and the AI entry points.
 */
export const accountsAvailable = (): boolean => !isIosApp();
