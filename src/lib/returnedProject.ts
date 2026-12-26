import { useDesign, type MaybeFloored } from '../store/designStore';
import * as projects from './projects';

/** Puts the project an interrupted import belonged to on the canvas (src/lib/importReturn.ts).
 *  False: that project is gone and a new one is not free, so nothing is opened:
 *  the file must never land in another plan. */
export function projectForReturnedImport(id: string): boolean {
  const known = id !== '' && projects.listProjects().some((p) => p.id === id);
  if (known) {
    const saved = projects.readProject(id) as MaybeFloored | null;
    // At start-up the open project is on the canvas already.
    if (saved && projects.getActiveId() === id) return true;
    projects.setActiveId(id);
    if (saved) {
      useDesign.getState().loadSnapshot(saved);
    } else { // listed, but still empty and never written
      const name = projects.listProjects().find((p) => p.id === id)?.name;
      useDesign.getState().newProject();
      if (name) useDesign.getState().setProjectName(name);
    }
    return true;
  }
  // Android stopped the app before the new, still empty project was written.
  if (projects.nextProjectNeedsPro()) return false;
  projects.createProject('Imported plan');
  useDesign.getState().newProject();
  useDesign.getState().setProjectName('Imported plan');
  return true;
}
