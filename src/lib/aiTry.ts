// A change of the AI bar that only Pro can keep, while its owner is buying Pro.
// The card payment on the website can leave the page, so the home on trial is put
// aside as the page goes, and is there again when they come back. It is good for the
// plan as it was left: the first change after that, and it is forgotten.
import { AI_TRY, useDesign } from '../store/designStore';
import type { AiHome } from './aiHome';
import { homeNow } from './homeNow';

const KEY = 'homedesigner.aiTry.v1';

interface Kept { project: string | null; home: AiHome }

/** Call as the page is left: what is on trial now, or nothing. */
export function keepTry(project: string | null): void {
  try {
    if (useDesign.getState().styleTry?.id !== AI_TRY) { sessionStorage.removeItem(KEY); return; }
    sessionStorage.setItem(KEY, JSON.stringify({ project, home: homeNow() } satisfies Kept));
  } catch { /* too big for the tab: they ask once more */ }
}

/** The home that was waiting, read once as the app starts. */
const waiting: { kept: Kept | null } = { kept: null };
try {
  waiting.kept = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Kept | null;
  sessionStorage.removeItem(KEY);
} catch { /* nothing waits */ }

// Anything done to a plan since, even if it was closed and opened again after that: the new work counts, not the old try.
const stopWatching = useDesign.subscribe((s) => { if (s._past.length) { waiting.kept = null; stopWatching(); } });

/** Pro is here: the waiting home of this project, if nothing was done to the plan since. */
export function takeTry(project: string | null): AiHome | null {
  const kept = waiting.kept;
  waiting.kept = null;
  return kept && kept.project === project && !useDesign.getState().styleTry && kept.home?.floorGeom?.[kept.home.activeFloorId] ? kept.home : null;
}
