import { Capacitor } from '@capacitor/core';
import { markIntroPlayed, shouldPlayIntro } from './introPref';

// Whether the logo intro plays on this start, and from where. In the store apps
// the clip is a file on the device. On the website it has to be downloaded, and
// it used to be shown while that happened: a black screen with only "Skip" on
// it, for up to seven seconds on a slow phone. Now the loading screen stays up
// while the clip is fetched, for a moment at most, and without the clip in hand
// the app simply opens.

/** Set once the intro is over in this tab (survives a reload). */
export const INTRO_SESSION_KEY = 'hd-intro-seen';
/** The page took longer than this to get here: a slow line, go straight to the app. */
const SLOW_START_MS = 2500;
/** The longest the loading screen waits for the clip. */
const CLIP_WAIT_MS = 800;

const FILE = `${import.meta.env.BASE_URL}intro.mp4`;
let clip: string | null = null;

function introDue(): boolean {
  if (typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  if (!shouldPlayIntro()) return false;
  try {
    return !sessionStorage.getItem(INTRO_SESSION_KEY);
  } catch {
    return true; // private mode — just show it this once
  }
}

/** Get the clip, or decide to do without. Never rejects; main.tsx renders after it. */
export async function prepareIntro(): Promise<void> {
  if (!introDue()) return;
  if (Capacitor.isNativePlatform()) {
    clip = FILE;
    return;
  }
  if (performance.now() < SLOW_START_MS) {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), CLIP_WAIT_MS);
    try {
      const res = await fetch(FILE, { signal: stop.signal });
      if (res.ok) clip = URL.createObjectURL(await res.blob());
    } catch {
      /* too slow or offline: no intro */
    } finally {
      clearTimeout(timer);
    }
  }
  // Its one automatic play is used up, so no later visit waits for it either.
  if (!clip) markIntroPlayed();
}

/** The clip to play now, or null to go straight to the app. */
export const introClip = (): string | null => (introDue() ? clip : null);
