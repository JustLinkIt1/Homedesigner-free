// What the AI chat changed, played back so the customer sees it happen.
//
// The edit is committed first (one undo step, saved), then the furniture is
// shown frame by frame from where it was to where it is now: moved pieces
// slide and turn, new ones grow in, removed ones shrink away. One piece after
// another, so a re-arrangement reads as a sequence rather than a jump.
//
// Pure (no DOM, no store): `changeTracks` and `frameAt` run in node tests; the
// dialog drives them with requestAnimationFrame and the store's previewFurniture.
import type { FurnitureItem } from '../types';

export interface ChangeTrack {
  id: string;
  from: FurnitureItem | null;
  to: FurnitureItem | null;
  /** ms from the start of the animation. */
  start: number;
}

/** How long one piece takes. */
export const PIECE_MS = 560;
/** The whole animation never runs longer than this, however many pieces moved. */
export const MAX_TOTAL_MS = 3200;

const moved = (a: FurnitureItem, b: FurnitureItem) =>
  Math.abs(a.position.x - b.position.x) > 0.5 || Math.abs(a.position.y - b.position.y) > 0.5
  || Math.abs(a.rotation - b.rotation) > 0.5 || a.width !== b.width || a.depth !== b.depth;

/** Every piece that changed, in the order they are played: removed, then moved, then added. */
export function changeTracks(before: FurnitureItem[], after: FurnitureItem[]): ChangeTrack[] {
  const was = new Map(before.map((f) => [f.id, f]));
  const now = new Map(after.map((f) => [f.id, f]));
  const removed = before.filter((f) => !now.has(f.id)).map((f) => ({ id: f.id, from: f, to: null }));
  const shifted = after.filter((f) => was.has(f.id) && moved(was.get(f.id)!, f)).map((f) => ({ id: f.id, from: was.get(f.id)!, to: f }));
  const added = after.filter((f) => !was.has(f.id)).map((f) => ({ id: f.id, from: null, to: f }));
  const all = [...removed, ...shifted, ...added];
  const gap = all.length > 1 ? Math.min(140, (MAX_TOTAL_MS - PIECE_MS) / (all.length - 1)) : 0;
  return all.map((t, i) => ({ ...t, start: Math.round(i * gap) }));
}

export const totalMs = (tracks: ChangeTrack[]): number =>
  tracks.length ? Math.max(...tracks.map((t) => t.start)) + PIECE_MS : 0;

const ease = (p: number) => 1 - (1 - p) ** 3;
/** Overshoots a little, so a new piece "pops" into place. */
const pop = (p: number) => { const c = 1.7; return 1 + (c + 1) * (p - 1) ** 3 + c * (p - 1) ** 2; };
const lerp = (a: number, b: number, p: number) => a + (b - a) * p;
const turn = (a: number, b: number, p: number) => {
  const d = ((((b - a) % 360) + 540) % 360) - 180;
  return (((a + d * p) % 360) + 360) % 360;
};
const sized = (f: FurnitureItem, s: number): FurnitureItem =>
  ({ ...f, width: Math.max(1, f.width * s), depth: Math.max(1, f.depth * s), height: Math.max(1, f.height * s) });

/**
 * The furniture to show `t` ms in. Unchanged pieces are the very objects of
 * `after`, so nothing that did not change is re-rendered. At t >= totalMs this
 * returns `after` itself. `stay` keeps pieces that go, or have yet to come, in
 * the list at next to no size, so the number of lamps does not change on the way.
 */
export function frameAt(after: FurnitureItem[], tracks: ChangeTrack[], t: number, stay = false): FurnitureItem[] {
  if (t >= totalMs(tracks)) return after;
  const byId = new Map(tracks.map((tr) => [tr.id, tr]));
  const out: FurnitureItem[] = [];
  for (const f of after) {
    const tr = byId.get(f.id);
    if (!tr) { out.push(f); continue; }
    const p = Math.max(0, Math.min(1, (t - tr.start) / PIECE_MS));
    if (!tr.from) {
      if (p > 0 || stay) out.push(sized(f, Math.max(0.05, pop(p))));
      continue;
    }
    const e = ease(p);
    out.push({
      ...f,
      position: { x: lerp(tr.from.position.x, f.position.x, e), y: lerp(tr.from.position.y, f.position.y, e) },
      rotation: turn(tr.from.rotation, f.rotation, e),
      width: lerp(tr.from.width, f.width, e), depth: lerp(tr.from.depth, f.depth, e),
    });
  }
  for (const tr of tracks) {
    if (tr.to || !tr.from) continue;
    const p = Math.max(0, Math.min(1, (t - tr.start) / PIECE_MS));
    if (p < 1 || stay) out.push(sized(tr.from, 1 - ease(p) * (stay ? 0.99 : 0.95)));
  }
  return out;
}
