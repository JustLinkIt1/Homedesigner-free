import type { Roof, Wall } from '../types';
import { roofEaveHeight } from './ceilings';
import { structuralWalls } from './fence';
import { parapetEdgeWalls, parapetSegments, roofOutlines, roofParapetContext } from './roofGeometry';

/** Which way a wall faces on the plan. North is the top of the 2D plan, as in planChat. */
export type ParapetSide = 'North' | 'East' | 'South' | 'West';

/** One wall the roof panel can switch the parapet off on. */
export interface ParapetWall {
  /** The wall's id: what `Roof.parapetOff` stores. */
  id: string;
  side: ParapetSide;
  /** Length of the wall, cm. */
  length: number;
}

const ORDER: ParapetSide[] = ['North', 'East', 'South', 'West'];

/**
 * The walls that carry a stretch of a flat roof's parapet, for the roof
 * panel's per-wall switch: the same outline, context and edge-to-wall test the
 * 3D roof is built with (`buildStoreyRoof`), with nothing switched off, so a
 * wall that is off still gets its switch. An edge a taller wall already
 * blocks, or one that stands on no wall, has no parapet to switch and is left
 * out. Sorted clockwise from north, then left to right / top to bottom.
 */
export function parapetWalls(walls: Wall[], roof: Roof | null, aboveWalls?: Wall[], riseTo?: number): ParapetWall[] {
  if (!roof || roof.type !== 'flat' || !((roof.parapet ?? 0) > 0)) return [];
  const outline = roofOutlines(structuralWalls(walls), roof.overhang, false)?.wall;
  if (!outline || outline.length < 3) return [];
  const ctx = roofParapetContext(walls, aboveWalls, riseTo);
  const ids = parapetEdgeWalls(outline, ctx);
  const live = new Set(parapetSegments(outline, roofEaveHeight(walls) * 0.01, ctx).map((s) => s.edge));
  const n = outline.length;
  const turn = outline.reduce((s, p, i) => {
    const q = outline[(i + 1) % n];
    return s + p.x * q.y - q.x * p.y;
  }, 0) >= 0 ? 1 : -1;
  const byId = new Map(walls.map((w) => [w.id, w]));
  const found = new Map<string, ParapetWall & { at: number }>();
  outline.forEach((p, i) => {
    const id = ids[i];
    const w = id ? byId.get(id) : undefined;
    if (!id || !w || !live.has(i) || found.has(id)) return;
    const q = outline[(i + 1) % n];
    // Outward normal of the edge; plan y grows down the screen, so -y is north.
    const out = { x: (q.y - p.y) * turn, y: -(q.x - p.x) * turn };
    const side: ParapetSide = Math.abs(out.x) > Math.abs(out.y) ? (out.x > 0 ? 'East' : 'West') : out.y < 0 ? 'North' : 'South';
    const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    found.set(id, {
      id,
      side,
      length: Math.hypot(w.end.x - w.start.x, w.end.y - w.start.y),
      at: side === 'North' || side === 'South' ? mid.x : mid.y,
    });
  });
  return [...found.values()]
    .sort((a, b) => ORDER.indexOf(a.side) - ORDER.indexOf(b.side) || a.at - b.at)
    .map(({ at: _at, ...w }) => w);
}

/**
 * `Roof.parapetOff` after flipping one wall: ids of walls still on the storey
 * only, and undefined once every wall is back on (the field is never required).
 */
export function toggleParapetWall(off: readonly string[] | undefined, id: string, walls: Wall[]): string[] | undefined {
  const here = new Set(walls.map((w) => w.id));
  const next = new Set((off ?? []).filter((x) => here.has(x)));
  if (!next.delete(id)) next.add(id);
  return next.size ? [...next] : undefined;
}
