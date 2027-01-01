// Pieces with moving parts: a projection screen that rolls up, a sofa that
// folds out into a bed. "Both can be paused, reversed and moved by hand" (the
// Boss, 31 Dec 2026). How a model moves comes with it in the catalogue
// (model.motion); how a placed one stands is saved with it (`pose`: 0 as it is
// put down, 1 the other end). Pure functions; the button is usePieceMotion.
import { CATALOG_BY_TYPE, type ModelMotion } from '../data/furnitureCatalog';
import type { FurnitureItem, Point, Wall } from '../types';

type Posed = Pick<FurnitureItem, 'type' | 'pose'>;
export const motionOf = (type: string): ModelMotion | undefined => CATALOG_BY_TYPE[type]?.model?.motion;
export const poseOf = (f: Posed): number => {
  const p = f.pose;
  return typeof p === 'number' && p > 0 && motionOf(f.type) ? Math.min(1, p) : 0;
};
/** Nearer to its other end: a screen rolled up, a sofa made into a bed. */
export const isMoved = (f: Posed): boolean => poseOf(f) > 0.5;

const smooth = (t: number, a: number, b: number) => { const x = Math.max(0, Math.min(1, (t - a) / (b - a || 1))); return x * x * (3 - 2 * x); };
/** Where one part stands at `pose`. */
export const partAt = (part: NonNullable<ModelMotion['parts']>[number], pose: number, seconds: number): number =>
  part.from + (part.to - part.from) * smooth(pose * seconds, part.start, part.end);

/** How far (cm) the catalogue piece reaches further forward at `pose`. */
const longer = (m: ModelMotion | undefined, pose: number): number => {
  if (!m?.reach) return 0;
  const slide = m.parts?.find((p) => p.property === 'position.z' && p.to !== p.from);
  return m.reach * (slide ? (partAt(slide, pose, m.seconds) - slide.from) / (slide.to - slide.from) : pose);
};
const tidy = (n: number) => Math.round(n * 1e6) / 1e6;
const front = (f: Pick<FurnitureItem, 'rotation'>): Point => { const a = (f.rotation * Math.PI) / 180; return { x: -Math.sin(a), y: Math.cos(a) }; };

/** The piece at another pose: its back stays where it is, its front comes forward by what folds out. */
export function posed(f: FurnitureItem, pose: number): FurnitureItem {
  const m = motionOf(f.type), entry = CATALOG_BY_TYPE[f.type];
  if (!m || !entry) return f;
  const to = Math.max(0, Math.min(1, pose));
  const depth = tidy((f.depth * (entry.depth + longer(m, to))) / (entry.depth + longer(m, poseOf(f))));
  const n = front(f), by = (depth - f.depth) / 2;
  const { pose: _, ...rest } = f;
  return { ...rest, depth, position: { x: tidy(f.position.x + n.x * by), y: tidy(f.position.y + n.y * by) }, ...(to > 0 ? { pose: to } : {}) };
}
/** The piece as it was put down. */
export const atRest = (f: FurnitureItem): FurnitureItem => (poseOf(f) ? posed(f, 0) : f);

/** The piece with moving parts in front of a walker, and not behind a wall. In metres; (fx, fz) is where they look. */
export function pieceInReach(x: number, z: number, fx: number, fz: number, pieces: FurnitureItem[], hidden: (px: number, pz: number) => boolean): FurnitureItem | null {
  let best: FurnitureItem | null = null, score = Infinity;
  const fl = Math.hypot(fx, fz) || 1;
  for (const f of pieces) {
    const px = f.position.x / 100, pz = f.position.y / 100, far = Math.hypot(px - x, pz - z);
    if (far > (motionOf(f.type)?.does === 'screen' ? 4.5 : 2.8)) continue;
    const facing = far < 0.6 ? 1 : ((px - x) * fx + (pz - z) * fz) / (far * fl);
    // Just in front of it: a screen has its middle inside the wall's own padding.
    const n = front(f), to = f.depth / 200 + 0.12, side = Math.sign((x - px) * n.x + (z - pz) * n.y) || 1;
    if (facing < 0.75 || hidden(px + n.x * to * side, pz + n.y * to * side)) continue;
    const s = far + (1 - facing) * 3;
    if (s < score) { score = s; best = f; }
  }
  return best;
}

interface Slab { c: Point; u: Point; w: number; d: number }
const slab = (c: Point, rotation: number, w: number, d: number): Slab => { const a = (rotation * Math.PI) / 180; return { c, u: { x: Math.cos(a), y: Math.sin(a) }, w: w / 2, d: d / 2 }; };
/** Do two turned rectangles share ground? */
function meet(a: Slab, b: Slab): boolean {
  const reach = (s: Slab, n: Point) => Math.abs(s.u.x * n.x + s.u.y * n.y) * s.w + Math.abs(-s.u.y * n.x + s.u.x * n.y) * s.d;
  return [a, b].every((s) => [s.u, { x: -s.u.y, y: s.u.x }].every((n) =>
    Math.abs((a.c.x - b.c.x) * n.x + (a.c.y - b.c.y) * n.y) < reach(a, n) + reach(b, n)));
}
const FLAT = new Set(['rug', 'curtains', 'pendant', 'ceiling_light', 'spotlight', 'cove_light', 'hung', 'led_strip']);

/** What stands where a piece folds out to: a wall, other furniture, or nothing. */
export function inTheWay(f: FurnitureItem, pose: number, walls: Wall[], furniture: FurnitureItem[]): { wall: boolean; pieces: FurnitureItem[] } {
  const next = posed(f, pose), grown = next.depth - f.depth;
  if (grown <= 2) return { wall: false, pieces: [] };
  const n = front(f), out = f.depth / 2 + grown / 2;
  const ground = slab({ x: f.position.x + n.x * out, y: f.position.y + n.y * out }, f.rotation, f.width - 6, grown - 2);
  return {
    wall: walls.some((w) => {
      const dx = w.end.x - w.start.x, dy = w.end.y - w.start.y, len = Math.hypot(dx, dy);
      return len > 1 && meet(ground, slab({ x: (w.start.x + w.end.x) / 2, y: (w.start.y + w.end.y) / 2 }, (Math.atan2(dy, dx) * 180) / Math.PI, len, w.thickness));
    }),
    pieces: furniture.filter((o) => o.id !== f.id && (o.elevation ?? CATALOG_BY_TYPE[o.type]?.mountY ?? 0) < 45 && o.height > 6
      && !FLAT.has(CATALOG_BY_TYPE[o.type]?.shape ?? 'box') && meet(ground, slab(o.position, o.rotation, o.width, o.depth))),
  };
}
