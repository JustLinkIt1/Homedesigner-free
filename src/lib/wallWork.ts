// Walls that come out and walls that are to be built (`Wall.work`), and the home
// before and after that work. The plan itself always holds every wall; what is on
// screen or on paper is a selection of them.
import type { FloorGeom, Opening, Wall } from '../types';

export type WallWork = NonNullable<Wall['work']>;
/** Everything with its marks, the home as it stands now, or as it will be. */
export type WorkView = 'all' | 'before' | 'after';

/** The colours building plans use: yellow comes out, red is new, and what stays keeps its own. */
export const WORK_COLOR: Record<WallWork, string> = { remove: '#eab308', new: '#d0392b' };
export const WORK_LABEL: Record<WallWork | 'keep', string> = { remove: 'Comes out', new: 'New wall', keep: 'Stays' };
export const WORK_VIEWS: { id: WorkView; label: string }[] = [
  { id: 'all', label: 'Marked' },
  { id: 'before', label: 'Before' },
  { id: 'after', label: 'After' },
];

const marked = (w: Wall) => w.work === 'remove' || w.work === 'new';
export const hasWork = (walls: readonly Wall[] | undefined) => !!walls?.some(marked);
export const anyWork = (floorGeom: Readonly<Record<string, FloorGeom>>) => Object.values(floorGeom).some((g) => hasWork(g?.walls));

// Every answer is remembered by what it was worked out from: the views ask on every
// change of the store, and a list that is new each time would draw the home again.
const plain = new WeakMap<Wall, Wall>();
const unmarked = (w: Wall): Wall => {
  if (!marked(w)) return w;
  let p = plain.get(w);
  if (!p) plain.set(w, (p = { ...w, work: undefined }));
  return p;
};
function remembered<K extends object, V>(make: (from: K, view: WorkView) => V) {
  const kept = { before: new WeakMap<K, V>(), after: new WeakMap<K, V>() };
  return (from: K, view: WorkView): V | null => {
    if (view === 'all') return null;
    let out = kept[view].get(from);
    if (out === undefined) kept[view].set(from, (out = make(from, view)));
    return out;
  };
}
const walls = remembered<Wall[], Wall[]>((list, view) =>
  (hasWork(list) ? list.filter((w) => w.work !== (view === 'before' ? 'new' : 'remove')).map(unmarked) : list));
const floors = remembered<Record<string, FloorGeom>, Record<string, FloorGeom>>((floorGeom, view) =>
  (anyWork(floorGeom) ? Object.fromEntries(Object.entries(floorGeom).map(([id, g]) => [id, shownGeom(g, view)])) : floorGeom));
const geoms = remembered<FloorGeom, FloorGeom>((g, view) => {
  if (!hasWork(g?.walls)) return g;
  const left = shownWalls(g.walls, view), ids = new Set(left.map((w) => w.id));
  return { ...g, walls: left, openings: g.openings.filter((o: Opening) => ids.has(o.wallId)) };
});

/** The walls of this view. Before and after show them as what they are, without marks. */
export const shownWalls = (list: Wall[], view: WorkView): Wall[] => walls(list, view) ?? list;
export function shownGeom(g: FloorGeom, view: WorkView): FloorGeom { return geoms(g, view) ?? g; }
export const shownFloors = (floorGeom: Record<string, FloorGeom>, view: WorkView): Record<string, FloorGeom> => floors(floorGeom, view) ?? floorGeom;

/** Walking goes through the home as it will be: a wall that comes out is no longer in the way. */
export const viewNow = (s: { workView: WorkView; walkMode: boolean }): WorkView => (s.walkMode && s.workView === 'all' ? 'after' : s.workView);

/** A new wall in the 3D view with its marks: one colour all over. */
const tints = new WeakMap<Wall, Wall>();
export function newWallPaint(w: Wall): Wall {
  let t = tints.get(w);
  if (!t) tints.set(w, (t = { ...w, color: WORK_COLOR.new, texture: undefined, faceFinishes: undefined, panels: undefined }));
  return t;
}

/** Centimetres of wall that come out, and that are new. */
export function workLengths(floorGeom: Readonly<Record<string, FloorGeom>>): Record<WallWork, number> {
  const sum = { remove: 0, new: 0 };
  for (const g of Object.values(floorGeom)) for (const w of g?.walls ?? []) {
    if (w.work === 'remove' || w.work === 'new') sum[w.work] += Math.hypot(w.end.x - w.start.x, w.end.y - w.start.y);
  }
  return sum;
}
