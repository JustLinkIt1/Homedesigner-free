// Google Play's in-app review card, asked for after something went well.
// The rules live in reviewPolicy.ts; this file only connects them to the
// device: Play on Android, the App Store on iOS (1.22.97). On the web build both functions do nothing.
import { Capacitor } from '@capacitor/core';
import { createImportMoment, createOwnPlanMoment, createReviewPrompt, legacyReviewState, reviewPlatformSupported } from './reviewPolicy';
import { cachedCompetition, competitionProjectId } from './competition';
import { coverOf } from './path';
import { getActiveId, isSample } from './projects';
import { useConfirm } from './ui';
import { useDesign } from '../store/designStore';
import { useProStore } from '../store/proStore';
import { usePointsStore } from '../store/pointsStore';

const STATE_KEY = 'homedesigner.review.v2';
/** Written by earlier builds: the time of the last request and nothing else. */
const LEGACY_KEY = 'homedesigner.review.lastRequestedAt.v1';

const dialogOpen = () =>
  useProStore.getState().upsellOpen || usePointsStore.getState().walletOpen || useConfirm.getState().req !== null;

const prompt = createReviewPrompt({
  // `android` is the policy's name for "a store review card exists here": Play or the App Store.
  android: () => reviewPlatformSupported(Capacitor.isNativePlatform(), Capacitor.getPlatform()),
  now: () => Date.now(),
  read: () => localStorage.getItem(STATE_KEY) ?? legacyReviewState(localStorage.getItem(LEGACY_KEY)),
  write: (value) => {
    localStorage.setItem(STATE_KEY, value);
    localStorage.removeItem(LEGACY_KEY);
  },
  dialogOpen,
  launch: async () => {
    const { AppReview } = await import('@capawesome/capacitor-app-review');
    await AppReview.requestReview();
  },
});

/** The store's review card was asked for during this launch (Android and iOS), for
 * anything but the user's own plan: the Pro screen on leaving 3D then waits. */
export function reviewAskedThisSession(): boolean {
  return prompt.holdsBackProScreen();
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

const ownPlanMoment = createOwnPlanMoment({
  // Any other dialog counts as well: this moment waits for the next 3D view.
  dialogOpen: () => dialogOpen() || !!document.querySelector('[aria-modal="true"]'),
  onMoment: () => { void prompt.moment(false); },
});

/** Walls on every storey; the active one is mirrored in floorGeom. */
const planWalls = () => Object.values(useDesign.getState().floorGeom).flatMap((floor) => floor.walls);

/** Started from a sample, showcase or competition home, also after it was edited. */
function startedFromTemplate(): boolean {
  const id = getActiveId();
  if (!id) return false;
  const competition = cachedCompetition();
  return isSample(id) || coverOf(id) !== null || (!!competition && competitionProjectId(competition) === id);
}

/** Runs a drawing action and remembers the walls it added as the user's own. */
export function noteWallsDrawn(draw: () => void): void {
  const before = new Set(useDesign.getState().walls.map((wall) => wall.id));
  draw();
  ownPlanMoment.drew(useDesign.getState().walls.filter((wall) => !before.has(wall.id)).map((wall) => wall.id));
}

/** The user put an AI plan on the canvas (call it after the plan is loaded).
 * It counts as a good moment once 3D has drawn it. */
export function noteAiPlanApplied(): void {
  ownPlanMoment.aiApplied(planWalls().map((wall) => wall.id));
}

/** The 3D view has drawn its first frame. Counts a waiting import, once, or
 * else the user's own plan (an AI plan, or 4+ walls they drew). */
export function noteRendered3D(): void {
  if (importMoment.rendered3D()) return;
  ownPlanMoment.rendered3D(() => ({ walls: planWalls(), fromTemplate: startedFromTemplate() }));
}
