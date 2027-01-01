// Bridges UI buttons (outside the R3F <Canvas>) to capture functions that must
// run inside the Canvas (where gl / scene / camera live). A component inside the
// Canvas registers its callback here; toolbar buttons invoke it.

type CaptureFn = (scale?: number) => Promise<void> | void;

/** Renders and saves the 3D picture; resolves true only when it was saved. */
export const sceneCapture: { current: ((scale?: number) => Promise<boolean>) | null } = { current: null };
export const photoCapture: { current: CaptureFn | null } = { current: null };
// AI starts from the current camera, without saving a file or adding a watermark.
export const sceneSnapshot: { current: (() => string) | null } = { current: null };
// Whether that camera is inside the rooms or looking at the house from outside.
export const sceneView: { current: (() => 'interior' | 'exterior') | null } = { current: null };

// 2D plan export: Canvas2D registers a function returning a framed PNG data URL
// of the whole design (grid hidden) plus its raster scale (image px per plan
// cm — lets the PDF export print a true scale bar), or null if empty.
export interface PlanShot {
  url: string;
  pxPerCm: number;
}
/** `houseOnly` frames walls and rooms; otherwise every piece of furniture is in the picture too. */
type PlanCaptureFn = (houseOnly?: boolean) => PlanShot | null;
export const planCapture: { current: PlanCaptureFn | null } = { current: null };

// 3D zoom: a component inside the Canvas registers a dolly function so the
// on-screen +/- buttons can zoom the OrbitControls camera. `factor` < 1 zooms
// in (closer to target), > 1 zooms out.
type ZoomFn = (factor: number) => void;
export const orbitZoom: { current: ZoomFn | null } = { current: null };

// 3D focus anchor (IKEA-style): re-target the orbit camera on a world point
// (metres) so pinch/wheel zoom dives into that spot. Registered by ZoomBridge,
// invoked on double-tapping a floor.
type FocusFn = (x: number, z: number) => void;
export const orbitFocus: { current: FocusFn | null } = { current: null };

// "Watch your plan build itself": the 3D toolbar's replay button. Registered
// by Scene3D while the 3D view is open.
export const buildReplay: { current: (() => void) | null } = { current: null };
