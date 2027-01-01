// Drives the AI bar's change animation in the running app: frames from
// homeChange.ts written through the store's previewGeom, and the glow.
import { CATALOG_BY_TYPE } from '../data/furnitureCatalog';
import { useDesign } from '../store/designStore';
import type { Point } from '../types';
import type { AiHome } from './aiHome';
import { GLOW_FADE_MS, glowFor, heldView, stopGlow, useChangeGlow, type Spark } from './changeGlow';
import { boundsOf } from './geometry';
import { changeFrame, homeChange, WALL_MS, type Geom } from './homeChange';
import { activeTier } from './perfTier';
import { orbitFocus } from './renderBridge';

/** The light stays on this long after everything stands. */
const AFTERGLOW_MS = 1400;
const MAX_SPARKS = 24;
const NOTHING: Geom = { walls: [], rooms: [], openings: [], furniture: [] };

const shines = (type: string) => {
  const e = CATALOG_BY_TYPE[type];
  return e?.category === 'Lighting' || /lamp|light|sconce|pendant|chandelier|lantern|candle|fire|stove/.test(`${type} ${e?.shape ?? ''}`);
};
/** The lamps in the 3D picture: in the dollhouse, those of the storey on screen and the ones below it. */
function lamps(home: AiHome, dollhouse: boolean): Map<string, string> {
  const top = home.floors.find((f) => f.id === home.activeFloorId)?.elevation ?? 0;
  const shown = home.floors.filter((f) => f.id === home.activeFloorId || (!f.hidden && (!dollhouse || f.elevation <= top)));
  return new Map(shown.flatMap((f) => (home.floorGeom[f.id]?.furniture ?? []).filter((p) => shines(p.type)).map((p) => [p.id, p.type] as const)));
}

/**
 * Put a change on screen (`commit` writes it to the store) and play it: walls and
 * furniture go from `before` to `after` on the storey that is shown. The edit is
 * committed first; this only shows frames, and the store knows where they lead
 * (`playing`): whatever saves, undoes or changes storey puts the finished plan in
 * place first, and the playing stops there. Returns a way to end it early.
 */
export function playChange(before: AiHome, after: AiHome, commit: () => void): () => void {
  const in3d = heldView.shown && !useDesign.getState().walkMode;
  // Another number of lamps gives every material in the 3D view a new shader, and
  // the picture would stand still while they are made. New lamps therefore start
  // dark and are lit at the end; where that is not enough, the old picture stays up
  // until the new view is ready (Scene3D), and the change plays then.
  let wait = false, lightLater = false;
  if (in3d && useDesign.getState().lightsOn) {
    const { dollhouse } = useDesign.getState();
    const was = lamps(before, dollhouse), now = lamps(after, dollhouse);
    const here = new Set((before.floorGeom[after.activeFloorId]?.furniture ?? []).map((f) => f.id)), there = new Set(after.floorGeom[after.activeFloorId].furniture.map((f) => f.id));
    const added = [...now.keys()].filter((id) => !was.has(id)), gone = [...was.keys()].filter((id) => !now.has(id));
    wait = added.some((id) => !there.has(id) || here.has(id)) || gone.some((id) => !here.has(id) || there.has(id)) || [...now].some(([id, type]) => was.has(id) && was.get(id) !== type);
    lightLater = !wait && added.length + gone.length > 0;
    if (wait) { heldView.ready = false; useDesign.setState((s) => ({ lampView: s.lampView + 1 })); }
    if (lightLater) useChangeGlow.setState({ dark: new Set(added) });
  }
  commit();

  const store = useDesign.getState();
  const goal: Geom = { walls: store.walls, rooms: store.rooms, openings: store.openings, furniture: store.furniture };
  const from = before.floorGeom[after.activeFloorId] ?? NOTHING;
  const change = homeChange(from, goal);
  const reduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const floor = store.activeFloorId;
  const mine = () => useDesign.getState().playing === goal;
  const light = () => {
    if (!lightLater) return;
    lightLater = false;
    // First the picture is held, then the lamps come on behind it.
    if (heldView.shown) useDesign.setState((s) => ({ lampView: s.lampView + 1 }));
    useChangeGlow.setState({ dark: new Set() });
  };
  if (reduced || !change.total) { if (change.ids.size) glowFor(change.ids, AFTERGLOW_MS + 800); light(); return stopGlow; }

  const tier = activeTier();
  // In 3D a new wall rises as it is, without being built again for every frame.
  const rising = new Map(in3d ? change.walls.filter((w) => w.kind === 'grow').map((w) => [w.id, w.start] as const) : []);
  let plain = in3d && (tier === 'low' || !change.walls.some((w) => w.kind === 'move'));
  const elevation = store.floors.find((f) => f.id === floor)?.elevation ?? 0;
  const spots: Spark[] = [
    ...change.pieces.flatMap((p) => (p.to ? [{ at: p.to.position, elevation: elevation + (p.to.elevation ?? 0), delay: change.pieceStart + p.start + 250 }] : [])),
    ...change.walls.filter((w) => w.kind === 'grow').map((w) => ({ at: { x: (w.to.start.x + w.to.end.x) / 2, y: (w.to.start.y + w.to.end.y) / 2 }, elevation, delay: w.start + 300 })),
  ];
  const every = Math.max(1, Math.ceil(spots.length / MAX_SPARKS));

  let raf = 0, guard = 0, lamp = 0, stopped = false, t0 = 0, last = 0, slow = 0, drawn = 0;
  const show = (t: number) => useDesign.getState().previewGeom(changeFrame(from, goal, change, t, plain, in3d));
  // A hand on the plan ends it: what is dragged must be where it belongs. Looking around in 3D may go on, and so may typing the next wish.
  const touched = (e: Event) => {
    const at = e.target instanceof Element ? e.target : null;
    if (at?.closest('.ai-bar') || (in3d && e.type === 'pointerdown' && at?.tagName === 'CANVAS')) return;
    finish();
  };
  const stop = () => {
    stopped = true; cancelAnimationFrame(raf); clearTimeout(guard);
    window.removeEventListener('pointerdown', touched, true); window.removeEventListener('keydown', touched, true);
  };
  const finish = () => { if (stopped) return; stop(); if (mine()) useDesign.getState().settlePreview(); lamp = window.setTimeout(light, AFTERGLOW_MS + GLOW_FADE_MS); };
  const frame = () => {
    if (stopped) return;
    // Undo, a new edit or another storey: the customer has moved on.
    if (!mine()) { stop(); light(); stopGlow(); return; }
    const now = performance.now(), t = now - t0;
    if (t >= change.total) { finish(); return; }
    // Walls that move are built anew for every frame in 3D. Where that is too much, they go straight to their place.
    if (in3d && !plain && drawn++ > 1 && t < WALL_MS && now - last > 70 && ++slow >= 2) plain = true;
    last = now;
    show(t);
    raf = requestAnimationFrame(frame);
  };
  const start = () => {
    t0 = last = performance.now();
    glowFor(change.ids, change.total + AFTERGLOW_MS, { rising, sparks: !in3d || tier === 'low' ? [] : spots.filter((_, i) => i % every === 0) });
    // Frames pause while the page is hidden; never leave the old layout on show.
    guard = window.setTimeout(finish, change.total + 1500);
    // In 3D, turn the camera to where it happens, unless that is most of the house or one room is all there is.
    if (in3d && !heldView.room) {
      const points: Point[] = [...change.pieces.flatMap((p) => [p.from?.position, p.to?.position]), ...change.walls.flatMap((w) => [w.to.start, w.to.end])].filter((p): p is Point => !!p);
      if (points.length) {
        const spot = boundsOf(points), house = boundsOf(goal.walls.flatMap((w) => [w.start, w.end]).concat(points));
        const wide = (b: typeof spot) => Math.hypot(b.max.x - b.min.x, b.max.y - b.min.y);
        if (wide(spot) < wide(house) * 0.65) orbitFocus.current?.((spot.min.x + spot.max.x) / 200, (spot.min.y + spot.max.y) / 200);
      }
    }
    show(0);
    raf = requestAnimationFrame(frame);
  };
  useDesign.getState().startPlaying(goal);
  window.addEventListener('pointerdown', touched, true);
  window.addEventListener('keydown', touched, true);
  if (!wait) start();
  else {
    const asked = performance.now();
    const ready = () => {
      if (stopped) return;
      if (!mine()) { stop(); light(); return; }
      if (!heldView.ready && performance.now() - asked < 30_000) { raf = requestAnimationFrame(ready); return; }
      start();
    };
    ready();
  }
  return () => { finish(); clearTimeout(lamp); stopGlow(); light(); };
}
