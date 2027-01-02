// The walls of an import that was finished with "Draw the walls myself" (EXEC, 2 Jan 2027).
//
// On 1 and 2 January five of five who chose that had 6 or more walls found, drew none and
// left with a bare picture, and the only way back to the tracing was to import the file
// again. So the walls that were found wait here, and the 2D plan offers the import
// window's own button (components/TraceLater.tsx): same file, page and settings, placed on
// the picture as it lies now (the scale or the angle may have been put right meanwhile).
//
// It is the same import: nothing is counted or held a second time. It is over with the
// first wall, when it is closed, and with the page: after a reload there is no button,
// never one that does nothing.
import { create } from 'zustand';
import { syncAutoRooms } from './autoRooms';
import { importStep } from './importSteps';
import { holdImportEdits } from './importEdits';
import { noteBeforeTrace } from './keepPlan';
import { getActiveId, isEmptyDesign } from './projects';
import { useDesign } from '../store/designStore';
import type { BackgroundPlan, Opening, Point, Wall } from '../types';

/** Fewer than this and the tracing is not worth offering again. */
export const TRACE_LATER_MIN = 6;

export interface LaterPlan { walls: Wall[]; openings: Opening[] }
interface Waiting {
  /** As the import window's button said it. */
  count: number;
  project: string;
  floor: string;
  /** The picture the walls were found in: another page, another file or a straightened one is not it. */
  src: string;
  /** The walls for a picture of this scale with its corner here. */
  make: (cmPerPx: number, origin: Point) => LaterPlan;
  /** What the import window does once its walls are on the canvas. `bare`: nothing had been added to the picture before. */
  done: (bare: boolean) => void;
}

/** `placed` goes up with every plan placed from here: App.tsx then points to 3D as after the import window. */
export const useTraceLater = create<{ waiting: Waiting | null; placed: number }>(() => ({ waiting: null, placed: 0 }));

let unwatch = (): void => {};
export const forgetTraceLater = (): void => {
  unwatch();
  if (useTraceLater.getState().waiting) useTraceLater.setState({ waiting: null });
};

/** The import window was left with the picture alone. */
export function offerTraceLater(found: Pick<Waiting, 'count' | 'make' | 'done'>): void {
  const { background, walls, activeFloorId } = useDesign.getState(), project = getActiveId();
  forgetTraceLater();
  if (found.count < TRACE_LATER_MIN || !background || walls.length > 0 || !project) return;
  const waiting: Waiting = { ...found, project, floor: activeFloorId, src: background.src };
  useTraceLater.setState({ waiting });
  // Also a wall drawn in 3D, where the button is not on the screen.
  unwatch = useDesign.subscribe((plan) => { if (traceLaterState(waiting, plan, getActiveId()) === 'over') forgetTraceLater(); });
}

interface Plan { walls: readonly Wall[]; activeFloorId: string; background: BackgroundPlan | null }
/** `over`: there will be no button any more. `hidden`: not on this storey, or not with this picture. */
export function traceLaterState(waiting: Pick<Waiting, 'project' | 'floor' | 'src'>, plan: Plan, project: string | null): 'shown' | 'hidden' | 'over' {
  if (project !== waiting.project || (plan.activeFloorId === waiting.floor && plan.walls.length > 0)) return 'over';
  return plan.activeFloorId === waiting.floor && plan.background?.src === waiting.src ? 'shown' : 'hidden';
}

/** Turned with the picture, around its top-left corner, as the canvas turns it. */
function turned(walls: Wall[], { x, y, rotation }: BackgroundPlan): Wall[] {
  if (!rotation) return walls;
  const a = (rotation * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  const turn = (p: Point): Point => ({ x: x + (p.x - x) * cos - (p.y - y) * sin, y: y + (p.x - x) * sin + (p.y - y) * cos });
  return walls.map((wall) => ({ ...wall, start: turn(wall.start), end: turn(wall.end) }));
}

/** The button: the walls and the rooms they close, as one step that Undo takes off again. False if nothing was placed. */
export function traceNow(): boolean {
  const { waiting } = useTraceLater.getState();
  if (!waiting) return false;
  useDesign.getState().settledDesign(); // a style being tried ends here, as with every change
  const plan = useDesign.getState(), { background } = plan;
  if (!background || traceLaterState(waiting, plan, getActiveId()) !== 'shown') return false;
  importStep('later:tap');
  const free = holdImportEdits();
  try {
    const found = waiting.make(background.scale, { x: background.x, y: background.y });
    if (found.walls.length === 0) throw new Error('no walls to place');
    const walls = turned(found.walls, background), bare = isEmptyDesign(plan, { underlayOk: true });
    noteBeforeTrace(plan);
    plan.applyPlanEdit({ walls, openings: found.openings, rooms: syncAutoRooms(plan.rooms, walls).rooms, furniture: plan.furniture });
    importStep('later:ok');
    waiting.done(bare);
    useTraceLater.setState(({ placed }) => ({ placed: placed + 1 }));
    return true;
  } catch (error) {
    console.error(error);
    importStep('later:fail');
    return false;
  } finally {
    forgetTraceLater();
    free();
  }
}
