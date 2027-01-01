// A change of the AI bar that only Pro can keep, while its owner is buying Pro.
// The card payment on the website can leave the page, so the home on trial is put
// aside as the page goes, and is there again when they come back. It is good for the
// plan as it was left: the first change after that, and it is forgotten.
import { AI_TRY, useDesign, type DesignSnapshot } from '../store/designStore';
import type { AiHome } from './aiHome';
import { homeNow } from './homeNow';

const KEY = 'homedesigner.aiTry.v1';

/** `plan` is the plan the try was made on, as it is saved. Only on that plan may the try be put back. */
interface Kept { project: string | null; home: AiHome; plan: string }

/** A plan to compare with: every storey with all that stands in it. Without the picture under it, which can be large. */
function planOf(d: Pick<DesignSnapshot, 'floors' | 'floorGeom' | 'activeFloorId' | 'walls' | 'rooms' | 'furniture' | 'openings'>): string {
  return JSON.stringify(d.floors.map((f) => {
    const g = f.id === d.activeFloorId ? d : d.floorGeom[f.id];
    return [f, g?.walls, g?.rooms, g?.furniture, g?.openings];
  }));
}

/** Call as the page is left: what is on trial now, or nothing. */
export function keepTry(project: string | null): void {
  try {
    const trying = useDesign.getState().styleTry;
    // None on screen: the one that still waits goes on waiting, over a second way out as well.
    const kept: Kept | null = trying?.id === AI_TRY ? { project, home: homeNow(), plan: planOf(trying.base) } : waiting.kept;
    if (kept) sessionStorage.setItem(KEY, JSON.stringify(kept));
    else sessionStorage.removeItem(KEY);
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

/** Pro is here: the waiting home of this project, if the plan is still the one it was tried on.
 *  Another plan can have come in its place without a step to undo: a file, an AI plan, another tab. */
export function takeTry(project: string | null): AiHome | null {
  const kept = waiting.kept;
  waiting.kept = null;
  const now = useDesign.getState();
  if (!kept || kept.project !== project || now.styleTry || kept.plan !== planOf(now) || !kept.home?.floorGeom?.[kept.home.activeFloorId]) return null;
  // The picture under the plan is not compared, so it stays the one that is there now.
  const picture = (id: string) => (id === now.activeFloorId ? now.background : now.floorGeom[id]?.background ?? null);
  const floorGeom = Object.fromEntries(Object.entries(kept.home.floorGeom).map(([id, g]) => [id, now.floors.some((f) => f.id === id) ? { ...g, background: picture(id) } : g]));
  return { ...kept.home, floorGeom };
}
