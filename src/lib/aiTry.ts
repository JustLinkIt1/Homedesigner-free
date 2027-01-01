// A change of the AI bar that only Pro can keep, while its owner is buying Pro.
// The card payment on the website leaves the page, so the home waits in this tab
// and is put in place when they come back with Pro.
import type { AiHome } from './aiHome';

const KEY = 'homedesigner.aiTry.v1';

export function keepTry(project: string | null, home: AiHome): void {
  try { sessionStorage.setItem(KEY, JSON.stringify({ project, home })); } catch { /* too big for the tab: they ask once more */ }
}

/** The home that was waiting for this project, once. */
export function takeTry(project: string | null): AiHome | null {
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as { project: string | null; home: AiHome } | null;
    sessionStorage.removeItem(KEY);
    return kept && kept.project === project && kept.home?.floorGeom?.[kept.home.activeFloorId] ? kept.home : null;
  } catch { return null; }
}
