import { Capacitor } from '@capacitor/core';

/**
 * Does this build show the Pro screen of 1.23.13? Only the Android app does
 * (HD 12320): Yearly preselected (Lifetime in rupees), "Everything in Pro" over
 * the list, plan export first, the roomier phone spacing, and the buy
 * button in a strip that stays at the bottom of the sheet (index.css, .pro-buybar).
 * The web and the iPhone app keep the HD 12314 screen.
 */
export const classicProScreen = (): boolean =>
  Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
