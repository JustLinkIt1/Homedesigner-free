import { Capacitor } from '@capacitor/core';

/** The Android app (Google Play). `Capacitor.isNativePlatform()` used to mean
 *  this, until the iOS app arrived: anything that talks to Google Play, the
 *  Play install referrer or Play's in-app update must check this instead. */
export const isAndroidApp = (): boolean => Capacitor.getPlatform() === 'android';

/** The iOS app (App Store). */
export const isIosApp = (): boolean => Capacitor.getPlatform() === 'ios';

/** The iPhone and iPad app held sideways and wide enough for the desktop
 *  layout: the Properties panel stands next to the plan all the time. The same
 *  limits are at the end of index.css (`:root.ios-app`). */
export const IOS_SIDEWAYS = '(min-width: 881px) and (orientation: landscape)';
export const propsBesidePlan = (): boolean => isIosApp() && window.matchMedia(IOS_SIDEWAYS).matches;

/**
 * Accounts and everything that needs one (AI tools, AI points, cloud sync,
 * community posting) run on Google sign-in. The first iOS release ships
 * without accounts: Apple requires Sign in with Apple next to Google, and
 * Apple's identity token lasts ten minutes, so it needs a server session
 * first. Until then the iOS app hides sign-in and the AI entry points.
 */
export const accountsAvailable = (): boolean => !isIosApp();

/**
 * Safari on the Mac, and every browser on iPhone and iPad (they all run on
 * Apple's WebKit), delete a website's saved data by themselves after seven days
 * of use without a visit to the site. What a web page keeps there, such as a
 * purchase made without signing in, does not last in these browsers.
 */
export function browserClearsSiteData(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const appleMobile = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints || 0) > 1);
  const safari = /Safari\//.test(ua) && !/Chrome\/|Chromium\/|Edg\/|OPR\/|Android/.test(ua);
  return appleMobile || safari;
}
