import { Capacitor } from '@capacitor/core';

/** The Android app (Google Play). `Capacitor.isNativePlatform()` used to mean
 *  this, until the iOS app arrived: anything that talks to Google Play, the
 *  Play install referrer or Play's in-app update must check this instead. */
export const isAndroidApp = (): boolean => Capacitor.getPlatform() === 'android';

/** The iOS app (App Store). */
export const isIosApp = (): boolean => Capacitor.getPlatform() === 'ios';

/** The iPhone and iPad app on a screen wide enough for the desktop layout
 *  (sideways, or the 13-inch iPad upright): the Properties panel stands next to the plan all the time. The same
 *  limits are at the end of index.css (`:root.ios-app`). */
export const IOS_WIDE = '(min-width: 881px)';
export const propsBesidePlan = (): boolean => isIosApp() && window.matchMedia(IOS_WIDE).matches;

/**
 * Whether the import window's walls step looks the way phones have it: "Trace n walls" as the
 * only button, "Draw the walls myself" as a link, and then the picture framed on the canvas.
 * The Android app, and the website and the iPhone app in a phone-sized window (index.css changes to the narrow
 * layout at the same 599 px), and on a phone held sideways: a touch screen no taller than 480 px.
 * A small tablet held sideways is taller, so tablets and the iPad keep the two buttons.
 */
export function isPhoneWallsStep(): boolean {
  if (isAndroidApp()) return true;
  return typeof window !== 'undefined' && !!window.matchMedia
    && window.matchMedia('(max-width: 599px), (pointer: coarse) and (max-height: 480px)').matches;
}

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
