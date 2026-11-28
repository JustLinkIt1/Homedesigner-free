/**
 * The 2D editor's Stage size after a container measurement. A measurement with
 * no area (width or height under 1 px: the container is hidden or not laid out
 * yet) keeps the previous size, because a 0-size Konva Stage has a 0-size
 * buffer canvas and drawing a see-through filled+stroked shape through it
 * throws "drawImage … width or height of 0". Returns `prev` itself when nothing
 * changes, so React skips the re-render.
 */
export function nextStageSize(prev: { w: number; h: number }, w: number, h: number): { w: number; h: number } {
  if (!(w >= 1) || !(h >= 1)) return prev;
  if (prev.w === w && prev.h === h) return prev;
  return { w, h };
}
