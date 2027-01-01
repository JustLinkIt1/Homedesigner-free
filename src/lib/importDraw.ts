// Did someone who chose to draw the walls themselves draw one? (EXEC, 1 Jan 2027)
//
// "Draw the walls myself" puts the plan picture on the canvas and nothing else. With
// that choice this browser remembers the project it was made in, and the first wall the
// person adds over the picture sends `import_step` `drew_wall`, once per import. Never
// the wall, its size or the plan. What the app, the importer or the AI draws does not
// count. The note goes away with that wall, or with the next import that is finished.
// Android and the website; the iPhone app sends no import_step, so it keeps no note.
import { Capacitor } from '@capacitor/core';
import { trackEvent } from './events';
import { importEditsHeld } from './importEdits';
import { getActiveId } from './projects';
import { planHooks } from '../store/designStore';

const KEY = 'hd.importDraw';
/** The project waiting for its first wall; '' for none. */
let waiting = '';

function note(project: string): void {
  waiting = project;
  try {
    if (project) localStorage.setItem(KEY, project);
    else localStorage.removeItem(KEY);
  } catch { /* no storage: it lasts as long as the page */ }
}

/** An import was finished: by hand from here on (`true`), or with its walls in place. */
export function noteDrawMyself(byHand: boolean): void {
  if (Capacitor.getPlatform() === 'ios') return;
  note((byHand && getActiveId()) || '');
}

/** Call once at start-up, after initImportEdits (which sets the hook on the web). */
export function initImportDraw(): void {
  if (Capacitor.getPlatform() === 'ios') return;
  try { waiting = localStorage.getItem(KEY) ?? ''; } catch { /* no storage */ }
  const before = planHooks.edited;
  planHooks.edited = (prev, next) => {
    before(prev, next);
    try {
      if (!waiting || next.walls.length <= prev.walls.length || !next.background || importEditsHeld() || getActiveId() !== waiting) return;
      // A storey deleted brings the walls of another one; a fence is no wall of the plan.
      if (next.activeFloorId !== prev.activeFloorId || next.walls[next.walls.length - 1].kind === 'fence') return;
      note('');
      trackEvent('import_step', 'drew_wall');
    } catch { /* counting must never get in the way of an edit */ }
  };
}
