// Fits a kitchen into a room: real units along the walls, the sink under the
// window, the hob away from it, tall units at the outer ends, corner units where
// two runs meet, wall units clear of windows and hob, and an island or a table
// where there is room to walk round it.
//
// Used twice with the same result: by the assistant plugin's server, which has
// to say what it fitted, and by its window, where people change the kitchen.
// Pure: no three.js, no DOM, no store.
import { CATALOG_BY_TYPE, DEFAULT_WALL_THICKNESS } from '../data/furnitureCatalog';
import type { FurnitureItem } from '../types';
import type { BlueprintFloor, BlueprintRoom } from './aiPlan';
import { isKitchenUnit, KITCHEN_UNIT_BY_TYPE, worktopId } from './kitchenUnits';
import { uid } from './geometry';

export const KITCHEN_LAYOUTS = ['straight', 'galley', 'l_shape', 'u_shape'] as const;
export const KITCHEN_WORKTOPS = [
  'quartz_white', 'marble_calacatta', 'marble_nero', 'granite_black', 'slate_dark', 'travertine', 'terrazzo_slab',
  'concrete_smooth', 'butcher_block_oak', 'walnut_slab', 'dark_wooden_planks', 'steel_brushed',
] as const;
export type KitchenLayout = (typeof KITCHEN_LAYOUTS)[number];

/** Everything about a kitchen that can be chosen. */
export interface KitchenSpec {
  layout: KitchenLayout;
  middle: 'island' | 'table' | 'none';
  fronts: string;
  upper_fronts?: string;
  island_fronts?: string;
  worktop: string;
  handles: 'bar' | 'none';
  wall_units: 'cabinets' | 'shelves' | 'none';
  lights: boolean;
  hob: 'induction' | 'gas';
  oven: 'under_hob' | 'tower';
  fridge: 'integrated' | 'freestanding';
  dishwasher: boolean;
  larder: boolean;
}
export const DEFAULT_KITCHEN: Omit<KitchenSpec, 'layout'> = {
  middle: 'none', fronts: '#e9e6df', worktop: 'quartz_white', handles: 'bar', wall_units: 'cabinets', lights: true,
  hob: 'induction', oven: 'under_hob', fridge: 'integrated', dishwasher: true, larder: false,
};

type Side = 'N' | 'E' | 'S' | 'W';
interface Box { x0: number; y0: number; x1: number; y1: number }
interface Gap { side: Side; from: number; to: number; window: boolean; reach: number }
type Corner = { a: Side; b: Side };
/** A straight stretch of units, between corner units where it has them. */
interface Run { side: Side; from: number; to: number; cornerFrom: boolean; cornerTo: boolean }
interface Slot { type: string; from: number; to: number }

const ROTATION: Record<Side, number> = { N: 0, E: 90, S: 180, W: 270 };
const NEXT: Record<Side, [Side, Side]> = { N: ['W', 'E'], S: ['W', 'E'], W: ['N', 'S'], E: ['N', 'S'] };
const FACING: Record<Side, Side> = { N: 'S', S: 'N', E: 'W', W: 'E' };
const DEPTH = 60;
const CORNER = 90;
/** Longest stretch of units along one wall: a hall-sized room is not filled up. */
const LONGEST = 480;
const TALL = new Set(['kitchen_fridge_tall', 'kitchen_oven_tower', 'kitchen_larder', 'fridge']);
const HOBS = new Set(['stove', 'kitchen_range_gas', 'kitchen_hob_induction', 'kitchen_hob_gas']);

export interface FittedKitchen { layout: KitchenLayout; items: FurnitureItem[]; units: { wall: Side | 'middle' | 'corner'; names: string[] }[]; worktopCm: number;
  /** Set when the shape asked for did not fit and another one stands there. */
  instead?: string; remarks: string[] }
/** The room is too small for a sink, a hob and a fridge. */
export class KitchenProblem extends Error {}

const LAYOUT_NAME: Record<KitchenLayout, string> = { straight: 'straight', galley: 'galley', l_shape: 'L-shaped', u_shape: 'U-shaped' };
/** What to try when the shape asked for does not fit. */
const INSTEAD: Record<KitchenLayout, KitchenLayout[]> = {
  u_shape: ['l_shape', 'galley', 'straight'], l_shape: ['straight', 'galley'], galley: ['l_shape', 'straight'], straight: ['l_shape', 'galley'],
};

class Fitter {
  readonly inner: Box;
  readonly gaps: Gap[] = [];
  readonly items: FurnitureItem[] = [];
  constructor(private readonly room: Box, openings: BlueprintFloor['openings'], id: string, private readonly spec: KitchenSpec, private readonly noWall: Side[]) {
    const t = DEFAULT_WALL_THICKNESS / 2;
    this.inner = { x0: room.x0 + t, y0: room.y0 + t, x1: room.x1 - t, y1: room.y1 - t };
    for (const o of openings) {
      if (!o.rooms.includes(id)) continue;
      const side: Side | null = o.vertical ? (Math.abs(o.x - room.x0) < 1 ? 'W' : Math.abs(o.x - room.x1) < 1 ? 'E' : null)
        : (Math.abs(o.y - room.y0) < 1 ? 'N' : Math.abs(o.y - room.y1) < 1 ? 'S' : null);
      if (!side) continue;
      const window = o.kind === 'window' || o.kind === 'small_window' || o.kind === 'bay';
      const at = o.vertical ? o.y : o.x;
      const half = o.width / 2 + (window ? 4 : 8);
      this.gaps.push({ side, from: at - half, to: at + half, window, reach: window ? 0 : o.kind === 'open' ? 75 : 95 });
    }
  }

  span(side: Side): [number, number] { return side === 'N' || side === 'S' ? [this.inner.x0, this.inner.x1] : [this.inner.y0, this.inner.y1]; }

  /** Stretches of a wall where units can stand: no door in it, none opening across it. */
  free(side: Side): [number, number][] {
    if (this.noWall.includes(side)) return [];
    let free: [number, number][] = [this.span(side)];
    const cut = (from: number, to: number) => {
      free = free.flatMap(([a, b]) => (to <= a || from >= b ? [[a, b]] : [[a, from], [to, b]]) as [number, number][]).filter(([a, b]) => b - a > 1);
    };
    for (const g of this.gaps) {
      if (g.window) continue;
      if (g.side === side) { cut(g.from, g.to); continue; }
      if (g.side === FACING[side]) continue;
      const near = side === 'N' || side === 'W' ? g.from < (side === 'N' ? this.inner.y0 : this.inner.x0) + DEPTH + 4
        : g.to > (side === 'S' ? this.inner.y1 : this.inner.x1) - DEPTH - 4;
      if (!near) continue;
      const [a, b] = this.span(side);
      if (g.side === 'W' || g.side === 'N') cut(a - 1, a + g.reach); else cut(b - g.reach, b + 1);
    }
    return free;
  }

  windowOn(side: Side, from: number, to: number) { return this.gaps.filter((g) => g.window && g.side === side && g.from < to && g.to > from); }

  /** Every way this shape can stand in the room. */
  shapes(layout: KitchenLayout): { runs: Run[]; corners: Corner[] }[] {
    const { inner } = this;
    const sides: Side[] = ['N', 'W', 'E', 'S'];
    const across = (side: Side) => (side === 'N' || side === 'S' ? inner.y1 - inner.y0 : inner.x1 - inner.x0);
    const best = (side: Side) => this.free(side).sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))[0];
    const single = (side: Side): Run | null => {
      const seg = best(side);
      if (!seg || seg[1] - seg[0] < 60 || across(side) < DEPTH + 75) return null;
      let [from, to] = seg;
      if (to - from > LONGEST) {
        const w = this.windowOn(side, from, to)[0];
        const mid = w ? (w.from + w.to) / 2 : from;
        from = Math.max(from, Math.min(to - LONGEST, mid - LONGEST / 2));
        to = from + LONGEST;
      }
      return { side, from, to, cornerFrom: false, cornerTo: false };
    };
    /** The run on `side` that starts at the corner with `other`. */
    const leg = (side: Side, other: Side): [number, number] | null => {
      const [a, b] = this.span(side);
      const low = other === 'N' || other === 'W';
      const seg = this.free(side).find(([from, to]) => (low ? from <= a + 0.5 : to >= b - 0.5));
      if (!seg || seg[1] - seg[0] < CORNER + 30) return null;
      return low ? [seg[0], Math.min(seg[1], seg[0] + LONGEST)] : [Math.max(seg[0], seg[1] - LONGEST), seg[1]];
    };
    if (layout === 'straight') return sides.map(single).filter((r): r is Run => !!r).map((r) => ({ runs: [r], corners: [] }));
    if (layout === 'galley') {
      return ([['W', 'E'], ['N', 'S']] as [Side, Side][]).flatMap(([a, b]) => {
        const [ra, rb] = [single(a), single(b)];
        return ra && rb && across(a) >= DEPTH * 2 + 95 && Math.min(ra.to - ra.from, rb.to - rb.from) >= 120 ? [{ runs: [ra, rb], corners: [] }] : [];
      });
    }
    const out: { runs: Run[]; corners: Corner[] }[] = [];
    const trim = (side: Side, seg: [number, number], ends: Side[]): Run => {
      const cornerFrom = ends.some((e) => e === 'N' || e === 'W');
      const cornerTo = ends.some((e) => e === 'S' || e === 'E');
      return { side, from: seg[0] + (cornerFrom ? CORNER : 0), to: seg[1] - (cornerTo ? CORNER : 0), cornerFrom, cornerTo };
    };
    if (layout === 'l_shape') {
      for (const back of ['N', 'S'] as Side[]) for (const other of ['W', 'E'] as Side[]) {
        const [a, b] = [leg(back, other), leg(other, back)];
        if (a && b && across(back) >= CORNER + 60 && across(other) >= CORNER + 60) out.push({ runs: [trim(back, a, [other]), trim(other, b, [back])], corners: [{ a: back, b: other }] });
      }
      return out;
    }
    for (const back of sides) {
      const [lo, hi] = NEXT[back];
      const [a, b] = [leg(back, lo), leg(back, hi)];
      const [sa, sb] = this.span(back);
      if (!a || !b || a[0] > sa + 0.5 || this.free(back).every(([f, t]) => f > sa + 0.5 || t < sb - 0.5)) continue;
      const [l, h] = [leg(lo, back), leg(hi, back)];
      if (!l || !h || sb - sa < DEPTH * 2 + 95 || sb - sa > LONGEST + 120) continue;
      out.push({ runs: [trim(back, [sa, sb], [lo, hi]), trim(lo, l, [back]), trim(hi, h, [back])], corners: [{ a: back, b: lo }, { a: back, b: hi }] });
    }
    return out;
  }

  /** Point `depth` out from a wall at `along`. */
  at(side: Side, along: number, out: number): { x: number; y: number } {
    const { inner } = this;
    return side === 'N' ? { x: along, y: inner.y0 + out } : side === 'S' ? { x: along, y: inner.y1 - out }
      : side === 'W' ? { x: inner.x0 + out, y: along } : { x: inner.x1 - out, y: along };
  }

  put(type: string, position: { x: number; y: number }, rotation: number, patch: Partial<FurnitureItem> = {}): FurnitureItem {
    const e = CATALOG_BY_TYPE[type];
    const u = KITCHEN_UNIT_BY_TYPE[type];
    const { spec } = this;
    const own = u?.fronts ? (u.family === 'wall' ? spec.upper_fronts : u.kind === 'island' ? spec.island_fronts : undefined) ?? spec.fronts : e.color;
    const item: FurnitureItem = {
      id: uid(), type, name: e.name, position, rotation, width: e.width, depth: e.depth, height: e.height, color: own,
      ...(u?.worktop ? { worktop: spec.worktop } : {}), ...(u?.fronts && spec.handles === 'none' ? { handles: 'none' as const } : {}), ...patch,
    };
    this.items.push(item);
    return item;
  }

  wallItem(type: string, side: Side, from: number, to: number, patch: Partial<FurnitureItem> = {}) {
    const depth = patch.depth ?? CATALOG_BY_TYPE[type].depth;
    return this.put(type, this.at(side, (from + to) / 2, depth / 2), ROTATION[side], { width: to - from, ...patch });
  }
}

interface Wanted { sink: number; dishwasher: number; hob: string; tall: string[] }
interface Laid { cost: number; slots: Slot[][] }
const widthOf = (type: string) => CATALOG_BY_TYPE[type].width;

/** Where the units of one shape go. Tries every sensible order and keeps the
 *  one a kitchen planner would like best; null when they do not fit. */
function lay(fit: Fitter, runs: Run[], want: Wanted): Laid | null {
  const tallWidth = want.tall.reduce((sum, type) => sum + widthOf(type), 0);
  const middle = (g: Gap) => (g.from + g.to) / 2;
  const windows = runs.map((r) => fit.windowOn(r.side, r.from, r.to));
  const anyWindow = windows.some((w) => w.length);
  let best: Laid | null = null;
  const ends = runs.flatMap((r, i) => [...(r.cornerFrom ? [] : [{ i, low: true }]), ...(r.cornerTo ? [] : [{ i, low: false }])]);
  for (const tall of ends) {
    const tr = runs[tall.i];
    const tallFrom = tall.low ? tr.from : tr.to - tallWidth;
    if (tallWidth > tr.to - tr.from || fit.windowOn(tr.side, tallFrom, tallFrom + tallWidth).length) continue;
    // What is left of each run once the tall units stand at their end.
    const left = runs.map((r, i) => (i !== tall.i ? { from: r.from, to: r.to } : tall.low ? { from: r.from + tallWidth, to: r.to } : { from: r.from, to: r.to - tallWidth }));
    for (let s = 0; s < runs.length; s += 1) for (let h = 0; h < runs.length; h += 1) for (const dishFirst of want.dishwasher ? [false, true] : [false]) {
      const wet = want.sink + want.dishwasher;
      const hob = widthOf(want.hob);
      const okGap = (g: number) => g < 0.5 || g >= 29.5;
      const steps = (from: number, to: number, width: number) => {
        const last = to - width;
        if (last < from - 0.5) return [];
        const list = [from, Math.max(from, last)];
        for (let v = from + 30; v < last; v += to - from > 300 ? 15 : 10) list.push(v);
        return list;
      };
      const landing = (from: number, to: number, i: number) => {
        const atCorner = (low: boolean) => (low ? runs[i].cornerFrom : runs[i].cornerTo);
        return [(from - left[i].from) >= 29 || (from - left[i].from < 1 && atCorner(true)), (left[i].to - to) >= 29 || (left[i].to - to < 1 && atCorner(false))].filter(Boolean).length;
      };
      for (const a of steps(left[s].from, left[s].to, wet)) {
        const sinkMid = a + (dishFirst ? want.dishwasher : 0) + want.sink / 2;
        let base = Math.min(140, ...windows[s].map((g) => Math.abs(middle(g) - sinkMid)));
        if (!windows[s].length) base = anyWindow ? 170 : 20;
        base += (2 - landing(a, a + wet, s)) * 12;
        for (const b of steps(left[h].from, left[h].to, hob)) {
          let cost = base + (2 - landing(b, b + hob, h)) * 55;
          if (h === s) {
            const between = b >= a ? b - (a + wet) : a - (b + hob);
            if (between < -0.5 || !okGap(between)) continue;
            cost += (runs.length > 1 ? 60 : 0) + (between < 59 ? 90 - between : between > 200 ? (between - 200) / 3 : 0);
          }
          if (fit.windowOn(runs[h].side, b, b + hob).length) cost += 220;
          const edge = (i: number, spots: [number, number][]) => {
            let at = left[i].from; let bad = 0;
            for (const [f, t] of [...spots].sort((p, q) => p[0] - q[0])) { if (!okGap(f - at)) bad += 1; at = t; }
            return bad + (okGap(left[i].to - at) ? 0 : 1);
          };
          const spotsOf = (i: number): [number, number][] => [...(i === s ? [[a, a + wet] as [number, number]] : []), ...(i === h ? [[b, b + hob] as [number, number]] : [])];
          cost += runs.reduce((sum, _, i) => sum + edge(i, spotsOf(i)) * 45, 0);
          if (windows[tall.i].length) cost += 8;
          // The walk between sink, hob and fridge.
          const [p, q, r] = [fit.at(runs[s].side, sinkMid, DEPTH), fit.at(runs[h].side, b + hob / 2, DEPTH), fit.at(tr.side, tallFrom + tallWidth / 2, DEPTH)];
          const walk = Math.hypot(p.x - q.x, p.y - q.y) + Math.hypot(q.x - r.x, q.y - r.y) + Math.hypot(r.x - p.x, r.y - p.y);
          cost += Math.max(0, walk - 600) / 5;
          if (best && best.cost <= cost) continue;
          const slots: Slot[][] = runs.map((_, i) => {
            const fixed: Slot[] = [];
            if (i === s) {
              const d = dishFirst ? a : a + want.sink;
              if (want.dishwasher) fixed.push({ type: 'dishwasher', from: d, to: d + want.dishwasher });
              const k = dishFirst ? a + want.dishwasher : a;
              fixed.push({ type: 'kitchen_sink', from: k, to: k + want.sink });
            }
            if (i === h) fixed.push({ type: want.hob, from: b, to: b + hob });
            if (i === tall.i) {
              let at = tallFrom;
              // The fridge stands outermost, where people reach it without crossing the cook.
              for (const type of tall.low ? want.tall : [...want.tall].reverse()) { fixed.push({ type, from: at, to: at + widthOf(type) }); at += widthOf(type); }
            }
            fixed.sort((x, y) => x.from - y.from);
            const all: Slot[] = [];
            const fill = (from: number, to: number, byHob: boolean) => {
              const room = to - from;
              if (room < 8) return;
              const n = Math.max(1, Math.round(room / 60));
              for (let k = 0; k < n; k += 1) all.push({ type: byHob && room >= 30 && (n === 1 || k === 0 || k === n - 1) ? 'kitchen_drawer_cabinet' : 'kitchen_base_cabinet', from: from + (room * k) / n, to: from + (room * (k + 1)) / n });
            };
            let at = runs[i].from; let before = '';
            for (const f of fixed) { fill(at, f.from, HOBS.has(before) || HOBS.has(f.type)); all.push(f); at = f.to; before = f.type; }
            fill(at, runs[i].to, HOBS.has(before));
            return all;
          });
          best = { cost, slots };
        }
      }
    }
  }
  return best;
}

/** Wall units over one run: in line with the units below, clear of the hob, windows and tall units. */
function overhead(fit: Fitter, run: Run, slots: Slot[], spec: KitchenSpec, corners: { from: boolean; to: boolean }, remarks: string[]) {
  const hood = slots.find((s) => HOBS.has(s.type));
  if (hood) {
    // Nothing hangs in front of a window, not even over the hob.
    if (fit.windowOn(run.side, hood.from, hood.to).length) remarks.push('There is no hood: the hob stands under the window.');
    else if (spec.wall_units === 'cabinets') fit.wallItem('wall_cabinet', run.side, hood.from, hood.to, { height: 40, elevation: 165, integratedHood: true, ...(spec.lights ? { underLight: true } : {}) });
    else fit.wallItem('kitchen_hood', run.side, hood.from, hood.to);
  }
  if (spec.wall_units === 'none') return;
  let pieces: [number, number][] = slots.filter((s) => !TALL.has(s.type) && s !== hood).map((s) => [s.from, s.to]);
  if (corners.from) pieces.unshift([run.from - 30, run.from]);
  if (corners.to) pieces.push([run.to, run.to + 30]);
  for (const w of fit.windowOn(run.side, run.from - 30, run.to + 30)) {
    pieces = pieces.flatMap(([a, b]) => (w.to <= a || w.from >= b ? [[a, b]] : [[a, w.from], [w.to, b]]) as [number, number][]);
  }
  // Slivers join the unit beside them.
  const merged: [number, number][] = [];
  for (const [a, b] of pieces.filter(([x, y]) => y - x > 1)) {
    const last = merged[merged.length - 1];
    if (last && a - last[1] < 1 && (b - a < 35 || last[1] - last[0] < 35) && b - last[0] <= 100) last[1] = b;
    else merged.push([a, b]);
  }
  for (const [a, b] of merged) {
    if (b - a < 28) continue;
    if (spec.wall_units === 'shelves') fit.wallItem('kitchen_open_shelf', run.side, a, b, { elevation: 140 });
    else fit.wallItem('wall_cabinet', run.side, a, b, { elevation: 145, ...(spec.lights ? { underLight: true } : {}) });
  }
}

/** An island or a table in the space that is left, or false when nobody could walk round it. */
function centrepiece(fit: Fitter, sides: Side[], main: Side, kind: 'island' | 'table'): boolean {
  const { inner } = fit;
  const aisle = kind === 'island' ? 100 : 85;
  const edge = (side: Side) => (sides.includes(side) ? DEPTH + aisle : kind === 'island' ? 80 : 12);
  const alongX = main === 'N' || main === 'S';
  const seat = 45;
  const doors = fit.gaps.filter((g) => !g.window).map((g): Box => {
    const [p, q] = [fit.at(g.side, g.from, 0), fit.at(g.side, g.to, g.reach)];
    return { x0: Math.min(p.x, q.x), x1: Math.max(p.x, q.x), y0: Math.min(p.y, q.y), y1: Math.max(p.y, q.y) };
  });
  for (const lengthways of [alongX, !alongX]) for (const length of kind === 'island' ? [240, 210, 180, 150, 120] : [160]) for (const seated of kind === 'island' ? [true, false] : [true]) {
    // The footprint with its seats; the island's seats are on the side away from the cook.
    const deep = 90 + (kind === 'table' ? 2 * 62 : seated ? seat : 0);
    const [w, d] = lengthways ? [length, deep] : [deep, length];
    const area: Box = { x0: inner.x0 + edge('W') + w / 2, x1: inner.x1 - edge('E') - w / 2, y0: inner.y0 + edge('N') + d / 2, y1: inner.y1 - edge('S') - d / 2 };
    if (area.x1 < area.x0 - 0.5 || area.y1 < area.y0 - 0.5) continue;
    const from = (x: number, y: number) => (main === 'N' ? y - d / 2 - inner.y0 : main === 'S' ? inner.y1 - y - d / 2 : main === 'W' ? x - w / 2 - inner.x0 : inner.x1 - x - w / 2) - DEPTH;
    let best: { x: number; y: number; cost: number } | null = null;
    for (let x = area.x0; x <= area.x1 + 0.6; x += 10) for (let y = area.y0; y <= area.y1 + 0.6; y += 10) {
      if (doors.some((b) => x - w / 2 < b.x1 && x + w / 2 > b.x0 && y - d / 2 < b.y1 && y + d / 2 > b.y0)) continue;
      const off = alongX ? x - (inner.x0 + inner.x1) / 2 : y - (inner.y0 + inner.y1) / 2;
      const cost = (kind === 'island' ? Math.abs(from(x, y) - 110) : -from(x, y) / 4) + Math.abs(off) / 3;
      if (!best || cost < best.cost) best = { x, y, cost };
    }
    if (!best) continue;
    const { x, y } = best;
    // Out from the cook, in plan.
    const out = lengthways ? { x: 0, y: main === 'S' ? -1 : 1 } : { x: main === 'E' ? -1 : 1, y: 0 };
    const along = lengthways ? { x: 1, y: 0 } : { x: 0, y: 1 };
    const back = lengthways ? (out.y > 0 ? 180 : 0) : (out.x > 0 ? 90 : 270);
    if (kind === 'island') {
      const c = seated ? { x: x - (out.x * seat) / 2, y: y - (out.y * seat) / 2 } : { x, y };
      fit.put('island', c, back, { width: length });
      if (seated) {
        const n = Math.max(2, Math.floor(length / 62));
        for (let i = 0; i < n; i += 1) {
          const t = (i - (n - 1) / 2) * Math.min(65, (length - 20) / n);
          fit.put('bar_stool', { x: c.x + along.x * t + out.x * 62, y: c.y + along.y * t + out.y * 62 }, back);
        }
      }
    } else {
      fit.put('dining_table', { x, y }, lengthways ? 0 : 90);
      for (const side of [-1, 1]) for (const t of [-40, 40]) {
        fit.put('dining_chair', { x: x + along.x * t + (lengthways ? 0 : side * 73), y: y + along.y * t + (lengthways ? side * 73 : 0) }, lengthways ? (side < 0 ? 0 : 180) : side < 0 ? 270 : 90);
      }
    }
    return true;
  }
  return false;
}

/** The shape that suits a room when none was asked for. */
export function usualLayout(widthCm: number, depthCm: number): KitchenLayout {
  const [short, long] = [Math.min(widthCm, depthCm), Math.max(widthCm, depthCm)];
  if (short < 215) return 'straight';
  if (short < 270 && long > 300) return 'galley';
  return short >= 300 && short <= 380 && long >= 330 ? 'u_shape' : 'l_shape';
}

function fitInto(room: Box, openings: BlueprintFloor['openings'], id: string, spec: KitchenSpec, noWall: Side[]): FittedKitchen {
  const remarks: string[] = [];
  const hobUnder = spec.hob === 'gas' ? 'kitchen_range_gas' : 'stove';
  const hobOnly = spec.hob === 'gas' ? 'kitchen_hob_gas' : 'kitchen_hob_induction';
  const fridge = spec.fridge === 'integrated' ? 'kitchen_fridge_tall' : 'fridge';
  const full = { hob: spec.oven === 'tower' ? hobOnly : hobUnder, tall: [fridge, ...(spec.larder ? ['kitchen_larder'] : []), ...(spec.oven === 'tower' ? ['kitchen_oven_tower'] : [])] };
  const slim = { hob: hobUnder, tall: [fridge] };
  const extras = [full, ...(full.tall.length > 1 ? [slim] : [])];
  const tries: Wanted[] = extras.flatMap((e) => (spec.dishwasher ? [60, 45, 0] : [0]).flatMap((dishwasher) => [80, 60].map((sink) => ({ ...e, sink, dishwasher }))));

  let found: { fit: Fitter; runs: Run[]; corners: Corner[]; laid: Laid; want: Wanted; layout: KitchenLayout } | null = null;
  for (const layout of [spec.layout, ...INSTEAD[spec.layout]]) {
    // A shape is only given up when nothing at all fits into it.
    for (const want of tries) {
      const fit = new Fitter(room, openings, id, spec, noWall);
      for (const { runs, corners } of fit.shapes(layout)) {
        const laid = lay(fit, runs, want);
        if (laid && (!found || laid.cost < found.laid.cost)) found = { fit, runs, corners, laid, want, layout };
      }
      if (found) break;
    }
    if (found) break;
  }
  if (!found) throw new KitchenProblem('There is no wall long enough for a fridge, a sink and a hob side by side (about 1.8 metres without a door).');
  const { fit, runs, corners, laid, want, layout } = found;
  const instead = layout === spec.layout ? undefined : `${spec.layout === 'l_shape' ? 'An' : 'A'} ${LAYOUT_NAME[spec.layout]} kitchen does not fit this room with its doors, so it is ${LAYOUT_NAME[layout]}.`;
  if (spec.dishwasher && !want.dishwasher) remarks.push('There was no room left for a dishwasher.');
  else if (spec.dishwasher && want.dishwasher < 60) remarks.push('The dishwasher is a slim one, 45 cm wide.');
  if (want.tall.length < full.tall.length) remarks.push(`There was no room for ${[...(spec.larder ? ['a larder'] : []), ...(spec.oven === 'tower' ? ['an oven tower'] : [])].join(' or ')}${spec.oven === 'tower' ? ': the oven is under the hob' : ''}.`);

  const units: FittedKitchen['units'] = [];
  runs.forEach((run, i) => {
    for (const s of laid.slots[i]) fit.wallItem(s.type, run.side, s.from, s.to);
    units.push({ wall: run.side, names: laid.slots[i].filter((s) => s.to - s.from >= 20).map((s) => `${CATALOG_BY_TYPE[s.type].name} ${Math.round(s.to - s.from)} cm`) });
  });
  // Corner units: the back wall is N or S for them; which side they lean on is their hand.
  const upperAt = new Map<Corner, boolean>();
  for (const c of corners) {
    const back = c.a === 'N' || c.a === 'S' ? c.a : c.b;
    const lean = back === c.a ? c.b : c.a;
    const mirrored = back === 'N' ? lean === 'E' : lean === 'W';
    const [x0, x1] = [fit.inner.x0, fit.inner.x1];
    const place = (type: string, size: number, patch: Partial<FurnitureItem> = {}) => fit.put(type, { x: lean === 'W' ? x0 + size / 2 : x1 - size / 2, y: back === 'N' ? fit.inner.y0 + size / 2 : fit.inner.y1 - size / 2 }, back === 'N' ? 0 : 180, { ...(mirrored ? { mirrored: true } : {}), ...patch });
    place('kitchen_corner_cabinet', CORNER);
    units.push({ wall: 'corner', names: [`${CATALOG_BY_TYPE.kitchen_corner_cabinet.name} ${CORNER} x ${CORNER} cm`] });
    const near = (side: Side, toward: Side): [number, number] => { const [a, b] = fit.span(side); return toward === 'N' || toward === 'W' ? [a, a + 60] : [b - 60, b]; };
    const clear = [[back, lean], [lean, back]].every(([side, toward]) => !fit.windowOn(side as Side, ...near(side as Side, toward as Side)).length);
    upperAt.set(c, clear && spec.wall_units === 'cabinets');
    if (upperAt.get(c)) place('kitchen_upper_corner', 60, { elevation: 145, ...(spec.lights ? { underLight: true } : {}) });
  }
  const cornerAbove = (run: Run, low: boolean) => corners.some((c) => {
    const other = c.a === run.side ? c.b : c.b === run.side ? c.a : null;
    return !!other && !!upperAt.get(c) && (other === 'N' || other === 'W') === low;
  });
  runs.forEach((run, i) => overhead(fit, run, laid.slots[i], spec, { from: run.cornerFrom && cornerAbove(run, true), to: run.cornerTo && cornerAbove(run, false) }, remarks));

  if (spec.middle !== 'none') {
    const ok = centrepiece(fit, runs.map((r) => r.side), runs[0].side, spec.middle);
    if (ok) units.push({ wall: 'middle', names: fit.items.filter((f) => f.type === 'island' || f.type === 'dining_table').map((f) => `${f.name} ${Math.round(f.width)} x ${f.depth} cm`) });
    else remarks.push(spec.middle === 'island' ? 'There is no island: it needs about 1 metre of free floor on every side.' : 'There is no table: the free floor is too small for one.');
  }
  const w = fit.inner.x1 - fit.inner.x0, d = fit.inner.y1 - fit.inner.y0;
  for (const share of Math.max(w, d) >= 450 ? [0.3, 0.7] : [0.5]) fit.put('ceiling_light', { x: fit.inner.x0 + (w >= d ? share : 0.5) * w, y: fit.inner.y0 + (w >= d ? 0.5 : share) * d }, 0);
  const worktopCm = laid.slots.flat().filter((s) => !TALL.has(s.type)).reduce((sum, s) => sum + s.to - s.from, 0) + corners.length * 2 * CORNER;
  return { layout, items: fit.items, units, worktopCm: Math.round(worktopCm), ...(instead ? { instead } : {}), remarks };
}

/**
 * A fitted kitchen for one room of a plan. In an open living space it takes the
 * end where the usual kitchen stands, and an island may reach into the room.
 */
export function fitKitchen(floor: BlueprintFloor, room: BlueprintRoom, spec: KitchenSpec): FittedKitchen {
  const box: Box = { x0: room.x, y0: room.y, x1: room.x + room.w, y1: room.y + room.h };
  if (room.type !== 'open_living') return fitInto(box, floor.openings, room.id, spec, []);
  const wide = room.w >= room.h;
  const long = wide ? room.w : room.h;
  const reach = Math.max(Math.min(long, 220), Math.min(spec.middle === 'island' ? 460 : 340, long * (spec.middle === 'island' ? 0.55 : 0.4)));
  const end: Box = wide ? { ...box, x1: room.x + reach } : { ...box, y1: room.y + reach };
  return fitInto(end, floor.openings, room.id, spec, [wide ? 'E' : 'S']);
}

const inRoom = (f: FurnitureItem, room: BlueprintRoom) => f.position.x > room.x && f.position.x < room.x + room.w && f.position.y > room.y && f.position.y < room.y + room.h;
/** The kitchen units standing in a room. */
export const kitchenUnitsIn = (furniture: FurnitureItem[], room: BlueprintRoom) => furniture.filter((f) => inRoom(f, room) && isKitchenUnit(f.type));

/** Reads a kitchen back from what stands in the room, however it came to stand there. */
export function readKitchen(furniture: FurnitureItem[], room: BlueprintRoom): KitchenSpec {
  const here = furniture.filter((f) => inRoom(f, room));
  const has = (...types: string[]) => here.some((f) => types.includes(f.type));
  const units = here.filter((f) => isKitchenUnit(f.type));
  const base = units.filter((f) => KITCHEN_UNIT_BY_TYPE[f.type].family === 'base' && f.type !== 'island');
  const doors = base.find((f) => f.type === 'kitchen_base_cabinet' || f.type === 'counter') ?? base[0];
  const above = units.filter((f) => ['wall_cabinet', 'kitchen_wall_microwave', 'kitchen_upper_corner'].includes(f.type));
  const shelves = has('kitchen_open_shelf', 'kitchen_open_niche');
  const island = here.find((f) => f.type === 'island');
  const facing = new Set(base.filter((f) => f.type !== 'kitchen_corner_cabinet').map((f) => ((Math.round(f.rotation / 90) % 4) + 4) % 4));
  const layout: KitchenLayout = !base.length ? usualLayout(room.w, room.h) : facing.size >= 3 ? 'u_shape'
    : facing.size === 2 ? (([...facing].reduce((sum, v) => sum + v, 0) % 2) === 0 ? 'galley' : 'l_shape') : 'straight';
  const fronts = doors?.color ?? DEFAULT_KITCHEN.fronts;
  return {
    layout, middle: island ? 'island' : room.type !== 'open_living' && has('dining_table', 'round_dining_table') ? 'table' : 'none',
    fronts, ...(above[0] && above[0].color !== fronts ? { upper_fronts: above[0].color } : {}), ...(island && island.color !== fronts ? { island_fronts: island.color } : {}),
    worktop: worktopId(doors ?? {}), handles: doors?.handles ?? 'bar',
    wall_units: above.some((f) => !f.integratedHood) ? 'cabinets' : shelves ? 'shelves' : base.length ? 'none' : 'cabinets',
    lights: above.length ? above.some((f) => f.underLight) : true,
    hob: has('kitchen_range_gas', 'kitchen_hob_gas') ? 'gas' : 'induction', oven: has('kitchen_oven_tower') ? 'tower' : 'under_hob',
    fridge: has('fridge') ? 'freestanding' : 'integrated', dishwasher: has('dishwasher'), larder: has('kitchen_larder'),
  };
}

const DINING = new Set(['dining_table', 'dining_chair', 'round_dining_table', 'wooden_dining_chair']);
const OLD = new Set(['bar_stool', 'fridge', 'cabinets']);
/** Hangs from the ceiling or lies flat: units may stand under or on it. */
const NO_BODY = new Set(['ceiling_light', 'pendant', 'spotlight']);
const footprint = (f: FurnitureItem): Box => {
  const turned = Math.abs(Math.round(f.rotation / 90)) % 2 === 1;
  const [w, d] = turned ? [f.depth, f.width] : [f.width, f.depth];
  return { x0: f.position.x - w / 2, x1: f.position.x + w / 2, y0: f.position.y - d / 2, y1: f.position.y + d / 2 };
};

export interface ReplacedKitchen { furniture: FurnitureItem[]; fitted: FittedKitchen; remarks: string[] }
/**
 * The furniture of a floor with a new kitchen in one room. What else stands in
 * the room stays, unless the new kitchen needs its place.
 */
export function replaceKitchen(floor: BlueprintFloor, room: BlueprintRoom, furniture: FurnitureItem[], asked: KitchenSpec): ReplacedKitchen {
  const open = room.type === 'open_living';
  const mine = (f: FurnitureItem) => inRoom(f, room) && (isKitchenUnit(f.type) || OLD.has(f.type) || (!open && (DINING.has(f.type) || f.type === 'ceiling_light')));
  const stays = furniture.filter((f) => !mine(f));
  // An open living space has its own dining table: it is not given a second one.
  const seated = open && stays.some((f) => inRoom(f, room) && f.type.includes('dining_table'));
  const fitted = fitKitchen(floor, room, seated && asked.middle === 'table' ? { ...asked, middle: 'none' } : asked);
  const items = open ? fitted.items.filter((f) => f.type !== 'ceiling_light') : fitted.items;
  const bodies = items.filter((f) => !NO_BODY.has(f.type) && KITCHEN_UNIT_BY_TYPE[f.type]?.family !== 'wall').map(footprint);
  const inTheWay = (f: FurnitureItem) => {
    if (!inRoom(f, room) || NO_BODY.has(f.type) || f.height < 5) return false;
    const a = footprint(f);
    return bodies.some((b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 4 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 4);
  };
  const gone = new Set(stays.filter(inTheWay));
  // Chairs go with their table.
  if ([...gone].some((f) => DINING.has(f.type))) for (const f of stays) if (inRoom(f, room) && DINING.has(f.type)) gone.add(f);
  const names = [...new Set([...gone].map((f) => f.name.toLowerCase()))];
  return {
    furniture: [...stays.filter((f) => !gone.has(f)), ...items], fitted,
    remarks: [...fitted.remarks, ...(names.length ? [`Taken out to make room for the kitchen: ${names.join(', ')}.`] : [])],
  };
}
