// What the AI bar has just changed, for the parts of the screen that light it up:
// the glow round walls and furniture (SelectionGlow, ChangeGlow2D), new walls
// rising in 3D, and the sparks.
import { create } from 'zustand';
import type { Point } from '../types';

export interface Spark { at: Point; elevation: number; /** ms after `since` */ delay: number }
interface ChangeGlow {
  ids: ReadonlySet<string>;
  /** New walls that rise from the ground in 3D: ms after `since`. */
  rising: ReadonlyMap<string, number>;
  sparks: readonly Spark[];
  since: number;
  /** New lamps that do not shine yet: another number of lights means new shaders, which would hold the picture still. */
  dark: ReadonlySet<string>;
  /** On its way out. */
  fading: boolean;
}
const NOTHING: ChangeGlow = { ids: new Set(), rising: new Map(), sparks: [], since: 0, dark: new Set(), fading: false };
/** Scene3D says when a view it held back is ready to be drawn. */
export const heldView = { ready: true, /** The 3D view is on screen. */ shown: false, /** And shows one room only (Room planner). */ room: false };
export const useChangeGlow = create<ChangeGlow>(() => NOTHING);
export const GLOW_FADE_MS = 700;

let timer = 0;
/** Light these up for `ms`, then let the light go. */
export function glowFor(ids: ReadonlySet<string>, ms: number, more: Partial<Pick<ChangeGlow, 'rising' | 'sparks'>> = {}): void {
  window.clearTimeout(timer);
  useChangeGlow.setState({ ...NOTHING, dark: useChangeGlow.getState().dark, ...more, ids, since: performance.now() });
  timer = window.setTimeout(() => {
    useChangeGlow.setState({ fading: true });
    timer = window.setTimeout(() => useChangeGlow.setState({ ...NOTHING, dark: useChangeGlow.getState().dark }), GLOW_FADE_MS);
  }, ms);
}
export function stopGlow(): void {
  window.clearTimeout(timer);
  const { ids, dark } = useChangeGlow.getState();
  if (ids.size || dark.size) useChangeGlow.setState(NOTHING);
}
