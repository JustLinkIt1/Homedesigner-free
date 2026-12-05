// The free "Replace my current project" exit on the projects:new and
// projects:import Pro walls (part 59, EXEC cycle 603). Kept out of the
// component so tests/project-replace.mjs can drive it headless.
import * as projects from './projects';
import { useDesign } from '../store/designStore';

/**
 * Reset the user's one own project to an empty design named `name`, in place:
 * no new project, so the free count stays at 1. Like AiPlanDialog's free
 * "Replace the current design" it loads the new content into that project's
 * id, here via the store's newProject, whose autosave is queued bound to this
 * id and so supersedes any queued write of the old plan to it (a queued write
 * for another project is flushed to that one first). The card is re-stamped
 * with the name and loses the old plan's thumbnail. Returns false, changing
 * nothing, when `id` is no longer the sole own project (the list can change
 * while the wall is open, e.g. a cloud sync).
 */
export function replaceSoleProject(id: string, name: string): boolean {
  if (projects.soleOwnProjectId() !== id) return false;
  projects.setActiveId(id);
  const design = useDesign.getState();
  design.newProject();
  design.setProjectName(name);
  projects.resetProjectCard(id, name);
  return true;
}
