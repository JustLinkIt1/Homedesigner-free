// Drives the AI chat's change animation in the running app: frames from
// planChangeAnimation.ts written through the store's previewFurniture.
import { changeTracks, frameAt, totalMs } from './planChangeAnimation';
import { useDesign } from '../store/designStore';
import { orbitFocus } from './renderBridge';
import type { FurnitureItem } from '../types';

/**
 * Play the change: pieces slide, turn, grow in or shrink away, one after
 * another. The edit is already committed; this only shows frames. Stops (and
 * leaves the committed plan alone) the moment anything else changes the plan.
 */
export function playChange(before: FurnitureItem[], after: FurnitureItem[], onDone: () => void): () => void {
  const tracks = changeTracks(before, after);
  const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (tracks.length === 0 || reduced) { onDone(); return () => undefined; }
  const store = useDesign.getState();
  const past = store._past;
  const floor = store.activeFloorId;
  const total = totalMs(tracks);
  const t0 = performance.now();
  let raf = 0;
  let stopped = false;
  // Frames pause while the page is hidden; never leave the old layout on show.
  const guard = setTimeout(() => finish(), total + 1500);
  const stop = () => { stopped = true; cancelAnimationFrame(raf); clearTimeout(guard); };
  const finish = () => {
    if (stopped) return;
    stop();
    const now = useDesign.getState();
    if (now._past === past && now.activeFloorId === floor) now.previewFurniture(after);
    onDone();
  };
  const step = () => {
    if (stopped) return;
    const now = useDesign.getState();
    // Undo, a new edit or another storey: the customer has moved on.
    if (now._past !== past || now.activeFloorId !== floor) { stop(); onDone(); return; }
    const t = performance.now() - t0;
    now.previewFurniture(frameAt(after, tracks, t));
    if (t >= total) { stop(); onDone(); return; }
    raf = requestAnimationFrame(step);
  };
  // In 3D, turn the camera to where the change happens (the middle of every
  // piece's old and new place) and move in a little, as a tap on the floor does.
  if (store.view === '3d') {
    const spots = tracks.flatMap((tr) => [tr.from?.position, tr.to?.position]).filter((p): p is { x: number; y: number } => !!p);
    const cx = spots.reduce((n, p) => n + p.x, 0) / spots.length;
    const cy = spots.reduce((n, p) => n + p.y, 0) / spots.length;
    orbitFocus.current?.(cx / 100, cy / 100);
  }
  // Start from the old layout so the first frame is not the finished one.
  store.previewFurniture(frameAt(after, tracks, 0));
  raf = requestAnimationFrame(step);
  return () => {
    if (stopped) return;
    stop();
    const now = useDesign.getState();
    if (now._past === past && now.activeFloorId === floor) now.previewFurniture(after);
  };
}
