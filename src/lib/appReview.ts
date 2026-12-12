// Google Play's in-app review card, asked for after something went well.
// The rules live in reviewPolicy.ts; this file only connects them to the
// device: Play on Android, the App Store on iOS (1.22.97). On the web build both functions do nothing.
import { Capacitor } from '@capacitor/core';
import { createImportMoment, createReviewPrompt, legacyReviewState, reviewPlatformSupported } from './reviewPolicy';
import { useConfirm } from './ui';
import { useProStore } from '../store/proStore';
import { usePointsStore } from '../store/pointsStore';

const STATE_KEY = 'homedesigner.review.v2';
/** Written by earlier builds: the time of the last request and nothing else. */
const LEGACY_KEY = 'homedesigner.review.lastRequestedAt.v1';

const prompt = createReviewPrompt({
  // `android` is the policy's name for "a store review card exists here": Play or the App Store.
  android: () => reviewPlatformSupported(Capacitor.isNativePlatform(), Capacitor.getPlatform()),
  now: () => Date.now(),
  read: () => localStorage.getItem(STATE_KEY) ?? legacyReviewState(localStorage.getItem(LEGACY_KEY)),
  write: (value) => {
    localStorage.setItem(STATE_KEY, value);
    localStorage.removeItem(LEGACY_KEY);
  },
  dialogOpen: () =>
    useProStore.getState().upsellOpen || usePointsStore.getState().walletOpen || useConfirm.getState().req !== null,
  launch: async () => {
    const { AppReview } = await import('@capawesome/capacitor-app-review');
    await AppReview.requestReview();
  },
});

/** The store's review card was asked for during this launch (Android and iOS). */
export function reviewAskedThisSession(): boolean {
  return prompt.askedThisSession();
}

/** The app was opened or came back to the foreground. */
export function noteAppOpened(): void {
  prompt.opened();
}

/**
 * Something just went well for the user: a file they exported was saved, an
 * AI render finished. Call it right there and nowhere else: not at launch,
 * not after an error or a cancelled action. It returns at once and never
 * throws; Play may or may not show its card, and the app shows nothing itself.
 */
export function notePositiveMoment(): void {
  void prompt.moment();
}

const importMoment = createImportMoment(() => notePositiveMoment());

/** An import just succeeded. It counts as a good moment once 3D has drawn it. */
export function noteImportDone(): void {
  importMoment.imported();
}

/**
 * A sample or template is being opened, or the first-3D auto-open is about
 * to show a project that was not just imported. Its first 3D frame must never
 * count as a moment, so drop any import still waiting for one.
 */
export function noteNotAnImport(): void {
  importMoment.discard();
}

/** The 3D view has drawn its first frame. Counts a waiting import, once. */
export function noteRendered3D(): void {
  importMoment.rendered3D();
}
