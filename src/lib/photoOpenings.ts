// Doors and windows of an outlined plan, read from how they are drawn.
//
// A break in a wall's lines is not enough to go by: draughtsmen close the
// outline across an opening with a sill, glass or a threshold. What does tell:
//   - a door is a leaf with a quarter circle from its free end to the wall;
//   - a window is a stretch between two jambs (short lines square across the
//     wall) where the masonry stops and glass lines or a sill take over.
import { lineAngle, type Stroke } from './strokeTrace';
import type { PixelOpening } from './autoTrace';

/** The cleaned photo: how dark each px is, 0 paper - 1 black. */
export interface Ink {
  dark: Float32Array;
  w: number;
  h: number;
}

type Line = { x1: number; y1: number; x2: number; y2: number };
type Wall = Line & { thickness: number; faces: boolean; openings: PixelOpening[] };

/** A door found by its swing: hinge, the end of the open leaf, and the point
 *  of the wall the leaf closes on. */
export interface Swing {
  hx: number;
  hy: number;
  /** Unit vector hinge -> tip of the open leaf. */
  lx: number;
  ly: number;
  /** Unit vector hinge -> closed end. */
  cx: number;
  cy: number;
  r: number;
  score: number;
}

const len = (s: Line) => Math.hypot(s.x2 - s.x1, s.y2 - s.y1);

function sampler(ink: Ink) {
  const { dark, w, h } = ink;
  return (x: number, y: number) => {
    const a = Math.floor(x);
    const b = Math.floor(y);
    if (a < 0 || b < 0 || a >= w - 1 || b >= h - 1) return 0;
    const t = x - a;
    const u = y - b;
    const j = b * w + a;
    return (dark[j] * (1 - t) + dark[j + 1] * t) * (1 - u) + (dark[j + w] * (1 - t) + dark[j + w + 1] * t) * u;
  };
}

/** Is there ink at a point? The same as asking the sampler for more than 0.3,
 *  but bare paper, most of any sheet, costs one look. */
function inked(ink: Ink) {
  const { dark, w, h } = ink;
  const some = new Uint8Array(w * h);
  for (let y = 0; y < h - 1; y++) {
    for (let j = y * w; j < y * w + w - 1; j++) {
      if (dark[j] > 0.3 || dark[j + 1] > 0.3 || dark[j + w] > 0.3 || dark[j + w + 1] > 0.3) some[j] = 1;
    }
  }
  const at = sampler(ink);
  return (x: number, y: number) => {
    const a = Math.floor(x);
    const b = Math.floor(y);
    return a >= 0 && b >= 0 && a < w && b < h && some[b * w + a] === 1 && at(x, y) > 0.3;
  };
}

/** How much of a quarter circle is drawn, 0-1. Ink that carries on inside and
 *  outside the circle is a line crossing it, or hatching, and does not count.
 *  Gives up, with 0, once it cannot come to more than `need`: nearly every
 *  circle tried on a sheet is not one. */
function arcDrawn(at: (x: number, y: number) => boolean, hx: number, hy: number, from: number, turn: number, r: number, slack: number, need: number): number {
  const step = Math.max(0.03, 2.5 / r);
  const n = Math.floor(1.26 / step) + 1;
  let score = 0;
  let left = n;
  // All over the arc rather than along it, to give up sooner.
  for (let first = 0; first < 4; first++) {
    for (let i = first; i < n; i += 4) {
      const a = from + turn * (0.16 + i * step);
      const c = Math.cos(a);
      const d = Math.sin(a);
      let on = false;
      for (let k = r - slack; k <= r + slack && !on; k++) on = at(hx + c * k, hy + d * k);
      const p = r - slack;
      const q = r + slack;
      const inner = at(hx + c * (p - 5), hy + d * (p - 5)) || at(hx + c * (p - 7), hy + d * (p - 7));
      const outer = at(hx + c * (q + 5), hy + d * (q + 5)) || at(hx + c * (q + 7), hy + d * (q + 7));
      if (on && !(inner && outer)) score++;
      if (inner) score -= 0.35;
      if (outer) score -= 0.35;
      left--;
      if (score + left <= need * n) return 0;
    }
  }
  return score / n;
}

/** Every door swing on the sheet, best first, one per door. */
export function findSwings(strokes: Stroke[], ink: Ink): Swing[] {
  const side = Math.max(ink.w, ink.h);
  const at = inked(ink);
  const least = 0.024 * side;
  const most = 0.12 * side;
  const found: Swing[] = [];
  // Three looks along the circle rule most readings out.
  const promising = (hx: number, hy: number, from: number, turn: number, r: number) => {
    let hit = 0;
    for (const a of [0.45, 0.8, 1.15]) {
      const c = Math.cos(from + turn * a);
      const d = Math.sin(from + turn * a);
      for (let k = -4; k <= 4; k++) if (at(hx + c * (r + k), hy + d * (r + k))) { hit++; break; }
    }
    return hit >= 2;
  };
  for (const s of strokes) {
    const l = len(s);
    if (l < 0.8 * least) continue;
    for (const [hx, hy, fx, fy] of [[s.x1, s.y1, s.x2, s.y2], [s.x2, s.y2, s.x1, s.y1]]) {
      const lx = (fx - hx) / l;
      const ly = (fy - hy) / l;
      const from = Math.atan2(ly, lx);
      for (const turn of [1, -1]) {
        const swing = (hinges: [number, number, number][]): Swing | null => {
          let best = { score: 0, r: 0, hx, hy };
          for (const [x, y, r] of hinges) {
            if (!promising(x, y, from, turn, r)) continue;
            const score = arcDrawn(at, x, y, from, turn, r, 3, Math.max(best.score, 0.449));
            if (score > best.score) best = { score, r, hx: x, hy: y };
          }
          if (best.score < 0.45) return null;
          const { r: r0, hx: x0, hy: y0 } = best;
          for (let dx = -6; dx <= 6; dx += 2) {
            for (let dy = -6; dy <= 6; dy += 2) {
              for (let r = r0 - 6; r <= r0 + 6; r += 2) {
                const moved = 0.004 * Math.hypot(dx, dy);
                const score = arcDrawn(at, x0 + dx, y0 + dy, from, turn, r, 2, Math.max(best.score, 0.799) + moved) - moved;
                if (score > best.score) best = { score, r, hx: x0 + dx, hy: y0 + dy };
              }
            }
          }
          if (best.score < 0.8) return null;
          // The leaf itself: a circle with nothing standing in it is a basin.
          let leaf = 0;
          for (let k = 1; k <= 20; k++) {
            const x = best.hx + (lx * best.r * k) / 21;
            const y = best.hy + (ly * best.r * k) / 21;
            if ([0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6].some((o) => at(x - ly * o, y + lx * o))) leaf++;
          }
          return leaf < 15 ? null : {
            hx: best.hx, hy: best.hy, lx, ly,
            cx: Math.cos(from + (turn * Math.PI) / 2), cy: Math.sin(from + (turn * Math.PI) / 2),
            r: best.r, score: best.score,
          };
        };
        const atEnd: [number, number, number][] = [];
        for (let r = least; r <= Math.min(most, 1.15 * l + 4); r += 2) atEnd.push([hx, hy, r]);
        // The leaf is often drawn in one line with the jamb or the wall it hangs
        // on: then only its free end is an end of the line.
        const within: [number, number, number][] = [];
        for (let r = least; r <= Math.min(most, l - 6); r += 2) within.push([fx - lx * r, fy - ly * r, r]);
        const hit = swing(atEnd) ?? swing(within);
        if (hit) found.push(hit);
      }
    }
  }
  return found.sort((a, b) => b.score - a.score);
}

/** The lines of a sheet without the doors standing open on it. A leaf is a line
 *  that ends where a swing starts, and it is no wall as far back as the hinge. */
export function withoutLeaves(strokes: Stroke[], swings: Swing[]): Stroke[] {
  const out = [...strokes];
  for (const d of swings) {
    const near: { i: number; at: number; rest: Stroke | null }[] = [];
    out.forEach((s, i) => {
      const l = len(s);
      const ux = (s.x2 - s.x1) / l;
      const uy = (s.y2 - s.y1) / l;
      const way = ux * d.lx + uy * d.ly;
      if (Math.abs(way) < 0.985) return;
      const off = (r: number) => (d.hx + d.lx * r - s.x1) * -uy + (d.hy + d.ly * r - s.y1) * ux;
      const wide = Math.max(Math.abs(off(0)), Math.abs(off(d.r)));
      if (wide > (l < 1.5 * d.r ? 0.22 * d.r : Math.max(5, 0.1 * d.r))) return;
      const along = (r: number) => (d.hx + d.lx * r - s.x1) * ux + (d.hy + d.ly * r - s.y1) * uy;
      if (Math.abs(way > 0 ? l - along(d.r) : along(d.r)) > 0.22 * d.r) return;
      const rest = way > 0 ? along(0) : l - along(0);
      if (rest < -0.22 * d.r) return;
      // The little that crosses the wall itself is the jamb.
      near.push({
        i, at: -off(d.r / 2) * (d.cx * -uy + d.cy * ux),
        rest: rest < 0.6 * d.r ? null
          : way > 0 ? { ...s, x2: s.x1 + ux * rest, y2: s.y1 + uy * rest }
          : { ...s, x1: s.x2 - ux * rest, y1: s.y2 - uy * rest },
      });
    });
    // Folded back against a wall the leaf lies in front of it, towards the way
    // it shuts; the lines behind it are the wall's.
    const front = Math.max(...near.map((e) => e.at));
    for (const e of near.filter((n) => front - n.at <= 5).sort((a, b) => b.i - a.i)) {
      out.splice(e.i, 1, ...(e.rest ? [e.rest] : []));
    }
  }
  return out;
}

const overlap = (a: { from: number; to: number }, b: { from: number; to: number }) =>
  Math.min(a.to, b.to) - Math.max(a.from, b.from);

/** Hang each door on the wall its leaf closes on. A wall that stops at the
 *  hinge is carried on across the doorway. */
function hangDoors(walls: Wall[], swings: Swing[], side: number, strips: Map<Wall, Strip>): void {
  const hung: { wall: Wall; door: PixelOpening; swing: Swing }[] = [];
  // Round again after a wall has been carried on: the second leaf of a pair
  // hangs where the first one ends.
  const left = [...swings];
  for (let i = 0; i < left.length; i++) {
    const d = left[i];
    let best: { wall: Wall; lo: number; hi: number; off: number; hingeAt: number } | null = null;
    for (const b of walls) {
      const l = len(b);
      const ux = (b.x2 - b.x1) / l;
      const uy = (b.y2 - b.y1) / l;
      if (Math.abs(ux * d.cy - uy * d.cx) > 0.2) continue;
      const hingeAt = (d.hx - b.x1) * ux + (d.hy - b.y1) * uy;
      const shut = hingeAt + (ux * d.cx + uy * d.cy) * d.r;
      const off = Math.max(
        Math.abs((d.hx - b.x1) * -uy + (d.hy - b.y1) * ux),
        Math.abs((d.hx + d.cx * d.r - b.x1) * -uy + (d.hy + d.cy * d.r - b.y1) * ux),
      );
      if (off > b.thickness / 2 + 0.012 * side) continue;
      const lo = Math.min(hingeAt, shut);
      const hi = Math.max(hingeAt, shut);
      // On the wall, or starting where it stops.
      if (lo > l + 0.35 * d.r || hi < -0.35 * d.r) continue;
      // The leaf shuts across a doorway, never against a wall drawn whole there
      // (that is the same quarter circle read the other way round). A twin of
      // a leaf already hung may: the lintel over a pair is often drawn in.
      const twin = hung.some((o) => o.wall === b && o.swing.lx * d.lx + o.swing.ly * d.ly > 0.95 &&
        o.swing.cx * d.cx + o.swing.cy * d.cy < -0.95 && Math.abs(o.swing.r - d.r) < 0.25 * d.r &&
        Math.hypot(o.swing.hx + o.swing.cx * o.swing.r - d.hx - d.cx * d.r, o.swing.hy + o.swing.cy * o.swing.r - d.hy - d.cy * d.r) < 0.25 * d.r);
      const strip = strips.get(b);
      if (strip && !twin) {
        let whole = 0;
        for (let k = 0; k < 20; k++) if (strip.solid(lo + ((hi - lo) * (k + 0.5)) / 20)) whole++;
        if (whole > 9) continue;
      }
      if (!best || off < best.off) best = { wall: b, lo, hi, off, hingeAt };
    }
    if (!best) continue;
    const b = best.wall;
    const l = len(b);
    const jamb = (s: number) => {
      const all = strips.get(b)?.jambs ?? [];
      const e = all.reduce((m, v) => (Math.abs(v - s) < Math.abs(m - s) ? v : m), Infinity);
      return Math.abs(e - s) < 0.22 * d.r ? e : s;
    };
    const lo = jamb(best.lo);
    const hi = jamb(best.hi);
    const now = { from: lo / l, to: hi / l };
    if (hung.some((o) => o.wall === b && overlap(o.door, now) > 0.2 * (now.to - now.from))) continue;
    const ux = (b.x2 - b.x1) / l;
    const uy = (b.y2 - b.y1) / l;
    const door: PixelOpening = {
      ...now, kind: 'door', leaf: 'single',
      hinge: Math.abs(best.hingeAt - lo) < Math.abs(best.hingeAt - hi) ? 'from' : 'to',
      side: d.lx * -uy + d.ly * ux > 0 ? 1 : -1,
    };
    b.openings = b.openings.filter((o) => overlap(o, now) <= 0.3 * Math.min(o.to - o.from, now.to - now.from));
    b.openings.push(door);
    if (lo < 0 || hi > l) {
      const back = Math.min(0, lo);
      stretch(b, back, Math.max(l, hi));
      const strip = strips.get(b);
      if (strip) moveStrip(strip, back);
    }
    // Where the wall goes on beyond the doorway it is one wall.
    for (const o of [...walls]) if (o !== b && !hung.some((e) => e.wall === o) && carriesOn(b, o)) {
      swallow(b, o);
      walls.splice(walls.indexOf(o), 1);
      strips.delete(b);
    }
    hung.push({ wall: b, door, swing: d });
    left.splice(i, 1);
    i = -1;
  }
  for (const { wall, swing } of hung) for (const o of walls) if (o !== wall) stopBeforeLeaf(o, swing, side);
  // Two leaves that meet are one pair of doors.
  for (const { wall: b, door: p } of hung) {
    if (!b.openings.includes(p) || p.hinge !== 'from') continue;
    const q = b.openings.find((o) => o.leaf === 'single' && o.hinge === 'to' && o.side === p.side &&
      Math.abs(o.from - p.to) < 0.3 * (p.to - p.from));
    if (!q) continue;
    b.openings = b.openings.filter((o) => o !== q && (o === p || overlap(o, { from: p.from, to: q.to }) <= 0));
    p.to = q.to;
    p.leaf = 'double';
    delete p.hinge;
  }
}

/** Move a wall's ends to `lo` and `hi` px along it, openings staying put. */
export function stretch(b: Wall, lo: number, hi: number): void {
  const l = len(b);
  const ux = (b.x2 - b.x1) / l;
  const uy = (b.y2 - b.y1) / l;
  for (const o of b.openings) {
    o.from = (o.from * l - lo) / (hi - lo);
    o.to = (o.to * l - lo) / (hi - lo);
  }
  const { x1, y1 } = b;
  b.x1 = x1 + ux * lo;
  b.y1 = y1 + uy * lo;
  b.x2 = x1 + ux * hi;
  b.y2 = y1 + uy * hi;
}

const spot = (b: Line, x: number, y: number) => {
  const l = len(b);
  const ux = (b.x2 - b.x1) / l;
  const uy = (b.y2 - b.y1) / l;
  return { s: (x - b.x1) * ux + (y - b.y1) * uy, off: Math.abs((x - b.x1) * -uy + (y - b.y1) * ux) };
};

/** A door standing open in line with a partition looks like its last stretch,
 *  after a break. The partition ends at the break. */
function stopBeforeLeaf(o: Wall, d: Swing, side: number): void {
  const l = len(o);
  if (lineAngle(Math.atan2(o.y2 - o.y1, o.x2 - o.x1), Math.atan2(d.ly, d.lx)) > 0.15) return;
  const hinge = spot(o, d.hx, d.hy);
  const tip = spot(o, d.hx + d.lx * d.r, d.hy + d.ly * d.r);
  const near = o.thickness / 2 + 0.012 * side;
  if (hinge.off > near || tip.off > near) return;
  const last = tip.s < hinge.s;
  if (last ? hinge.s < l - 0.35 * d.r : hinge.s > 0.35 * d.r) return;
  const leaf = { from: Math.min(hinge.s, tip.s) / l, to: Math.max(hinge.s, tip.s) / l };
  const gap = o.openings.find((e) => !e.leaf && overlap(e, leaf) > 0.6 * (leaf.to - leaf.from));
  if (!gap || (last ? gap.from : 1 - gap.to) * l < 0.01 * side) return;
  o.openings = o.openings.filter((e) => e !== gap && (last ? e.to <= gap.from : e.from >= gap.to));
  if (last) stretch(o, 0, gap.from * l);
  else stretch(o, gap.to * l, l);
}

/** Does `o` lie on the same line as `b`, running into it? */
function carriesOn(b: Wall, o: Wall): boolean {
  if (lineAngle(Math.atan2(b.y2 - b.y1, b.x2 - b.x1), Math.atan2(o.y2 - o.y1, o.x2 - o.x1)) > 0.1) return false;
  const p = spot(b, o.x1, o.y1);
  const q = spot(b, o.x2, o.y2);
  const near = (b.thickness + o.thickness) / 2 + 3;
  return p.off <= near && q.off <= near && Math.min(p.s, q.s) < len(b) + 2 && Math.max(p.s, q.s) > -2;
}

/** Take a wall that carries on from `b` into it, openings and all. */
function swallow(b: Wall, o: Wall): void {
  const p = spot(b, o.x1, o.y1).s;
  const q = spot(b, o.x2, o.y2).s;
  const theirs = o.openings.map((e) => ({ e, from: p + (q - p) * e.from, to: p + (q - p) * e.to }));
  const lo = Math.min(0, p, q);
  const hi = Math.max(len(b), p, q);
  stretch(b, lo, hi);
  for (const { e, from, to } of theirs) {
    const now = { from: (Math.min(from, to) - lo) / (hi - lo), to: (Math.max(from, to) - lo) / (hi - lo) };
    if (!b.openings.some((k) => overlap(k, now) > 0)) b.openings.push({ ...e, ...now });
  }
}

/** Runs of true, [from, to) */
function runs(on: ArrayLike<number>): [number, number][] {
  const out: [number, number][] = [];
  let from = -1;
  for (let i = 0; i <= on.length; i++) {
    if (i < on.length && on[i]) {
      if (from < 0) from = i;
    } else if (from >= 0) {
      out.push([from, i]);
      from = -1;
    }
  }
  return out;
}

/** The thickness masonry is drawn at on this sheet, face to face: the one most
 *  metres of heavy double line agree on. */
function masonryWidth(strokes: Stroke[], heavy: number, side: number): number {
  const hist = new Float64Array(Math.ceil(0.03 * side) + 3);
  const bold = strokes.filter((s) => s.weight >= heavy && len(s) >= 0.02 * side);
  for (let i = 0; i < bold.length; i++) {
    for (let j = 0; j < bold.length; j++) {
      const a = bold[i];
      const b = bold[j];
      if (i === j || len(a) < len(b)) continue;
      const l = len(a);
      const ux = (a.x2 - a.x1) / l;
      const uy = (a.y2 - a.y1) / l;
      if (lineAngle(Math.atan2(uy, ux), Math.atan2(b.y2 - b.y1, b.x2 - b.x1)) > 0.06) continue;
      const p = (b.x1 - a.x1) * ux + (b.y1 - a.y1) * uy;
      const q = (b.x2 - a.x1) * ux + (b.y2 - a.y1) * uy;
      const shared = Math.min(l, Math.max(p, q)) - Math.max(0, Math.min(p, q));
      const sep = Math.abs(((b.x1 + b.x2) / 2 - a.x1) * -uy + ((b.y1 + b.y2) / 2 - a.y1) * ux);
      if (shared < 1.5 * sep || sep < 0.005 * side || sep >= 0.03 * side) continue;
      hist[Math.round(sep)] += shared;
    }
  }
  let best = 0;
  let at = 0;
  for (let k = 2; k < hist.length - 2; k++) {
    const v = hist[k - 2] / 2 + hist[k - 1] + hist[k] + hist[k + 1] + hist[k + 2] / 2;
    if (v > best) {
      best = v;
      at = k;
    }
  }
  return at;
}

interface Strip {
  /** `fine`: what is drawn along the opening is much narrower than the wall. */
  openings: { from: number; to: number; kind: 'door' | 'window'; fine: boolean }[];
  /** Is the wall drawn whole, both faces, at this px along it? */
  solid: (s: number) => boolean;
  /** Where the masonry stops or starts, px along the wall. */
  jambs: number[];
}

/** The wall now starts `lo` px further on. */
function moveStrip(strip: Strip, lo: number): void {
  const { solid } = strip;
  strip.solid = (s) => solid(s + lo);
  strip.jambs = strip.jambs.map((s) => s - lo);
}

/** One wall unrolled into a straight strip, and the openings seen in it, in px
 *  along the wall. The strip runs a little past both ends: a wall often stops
 *  at a window that belongs to it. */
function readStrip(b: Wall, ink: Ink, masonry: number, side: number): Strip | null {
  const l = Math.floor(len(b));
  const least = Math.round(0.018 * side);
  if (l < 2 * least) return null;
  const at = sampler(ink);
  const ux = (b.x2 - b.x1) / len(b);
  const uy = (b.y2 - b.y1) / len(b);
  const past = Math.round(0.06 * side);
  const n = l + 2 * past;
  const reach = Math.ceil(b.thickness / 2 + 0.9 * masonry);
  const rows = 2 * reach + 1;
  const px = new Uint8Array(rows * n);
  const tone = new Float32Array(rows * n);
  for (let s = 0; s < n; s++) {
    for (let k = 0; k < rows; k++) {
      const o = k - reach;
      const v = at(b.x1 + ux * (s - past) - uy * o, b.y1 + uy * (s - past) + ux * o);
      tone[k * n + s] = v;
      if (v > 0.3) px[k * n + s] = 1;
    }
  }
  // Is there ink here or a px to either side, and how much: read very often.
  const near = new Uint8Array(rows * n);
  const black = new Float32Array(rows * n);
  for (let k = 0; k < rows; k++) {
    for (let s = 0; s < n; s++) {
      const j = k * n + s;
      near[j] = px[j] | (k > 0 ? px[j - n] : 0) | (k < rows - 1 ? px[j + n] : 0);
      if (k > 0 && k < rows - 1) black[j] = tone[j - n] + tone[j] + tone[j + n];
    }
  }
  const line = (k: number, s: number) => k >= 0 && k < rows && near[k * n + s] === 1;

  // The two faces: the pair a wall's thickness apart that is drawn furthest and
  // blackest (glass and sills are drawn paler). On a sheet photographed at an
  // angle they drift evenly across the strip, by `lean` px over the wall.
  const drift = (lean: number, s: number) => Math.round((lean * (s - past - l / 2)) / l);
  const drawn = (a: number, c: number, lean: number) => {
    let score = 0;
    for (let s = past; s < past + l; s++) {
      const d = lean ? drift(lean, s) : 0;
      if (a + d < 0 || c + d >= rows) continue;
      const i = (a + d) * n + s;
      const j = (c + d) * n + s;
      if (near[i] && near[j]) score += Math.min(black[i], black[j]);
    }
    return score;
  };
  let pair = { score: 0, a: 0, c: 0, lean: 0 };
  const tryPair = (a: number, c: number, lean: number) => {
    const score = drawn(a, c, lean);
    if (score > pair.score) pair = { score, a, c, lean };
  };
  const lo = Math.max(3, Math.round(0.8 * masonry));
  const hi = Math.round(1.2 * masonry);
  for (let a = 1; a < rows - 1; a++) for (let c = a + lo; c <= Math.min(rows - 2, a + hi); c++) tryPair(a, c, 0);
  const { a: a0, c: c0 } = pair;
  for (let lean = -8; lean <= 8; lean++) {
    for (let a = a0 - 2; a <= a0 + 2; a++) for (let c = Math.max(a + lo, c0 - 2); c <= Math.min(a + hi, c0 + 2); c++) tryPair(a, c, lean);
  }
  const gap = pair.c - pair.a;
  if (pair.score < 0.2 * l) return null;
  const shift = new Int8Array(n);
  for (let s = 0; s < n; s++) shift[s] = drift(pair.lean, s);
  const solid = new Uint8Array(n);
  for (let s = 0; s < n; s++) solid[s] = line(pair.a + shift[s], s) && line(pair.c + shift[s], s) ? 1 : 0;
  // A line crossing the wall marks both faces for its own width only.
  for (const [p, q] of runs(solid)) if (q - p < 9) solid.fill(0, p, q);

  // Square across from face to face: a jamb.
  const jamb = new Uint8Array(n);
  const bar = new Uint8Array(n);
  for (let s = 0; s < n; s++) {
    let hit = 0;
    for (let k = 0; k <= gap; k++) {
      const j = (pair.a + shift[s] + k) * n + s;
      if (px[j] || (s > 0 && px[j - 1]) || (s < n - 1 && px[j + 1])) hit++;
    }
    if (hit >= 0.85 * (gap + 1)) jamb[s] = 1;
    if (hit >= 0.7 * (gap + 1)) bar[s] = 1;
  }
  const hasJamb = (s: number) => {
    for (let k = Math.max(0, s - 8); k <= Math.min(n - 1, s + 8); k++) if (jamb[k]) return true;
    return false;
  };
  const inside = (p: number, q: number) => p >= past - 10 && q <= past + l + 10;
  const found: { from: number; to: number; glass?: boolean }[] = [];
  // Short lines square across the wall, close together: a sill or a blind.
  const bars = runs(bar).filter(([p, q]) => q - p <= 8).map(([p, q]) => (p + q) / 2);
  for (let i = 0; i < bars.length; ) {
    let j = i + 1;
    while (j < bars.length && bars[j] - bars[j - 1] <= masonry) j++;
    if (j - i >= 4 && bars[j - 1] - bars[i] >= least) found.push({ from: bars[i], to: bars[j - 1], glass: true });
    i = j;
  }
  // A pane down the middle of a wall whose faces run on.
  for (let k = Math.ceil(0.28 * gap); k <= gap - Math.ceil(0.28 * gap); k++) {
    const pane = new Uint8Array(n);
    for (let s = 0; s < n; s++) pane[s] = line(pair.a + shift[s] + k, s) && solid[s] ? 1 : 0;
    for (const [p, q] of runs(pane)) {
      if (q - p >= least && q - p < 0.8 * l && inside(p, q) && hasJamb(p) && hasJamb(q)) found.push({ from: p, to: q, glass: true });
    }
  }
  // Glass set against one of the faces: one more line close beside it, nearer
  // than a lining would be.
  for (const [face, out] of [[pair.a, -1], [pair.c, 1]]) {
    const pane = new Uint8Array(n);
    for (let s = 0; s < n; s++) {
      for (let d = 5; d <= 0.5 * masonry; d++) if (line(face + shift[s] + out * d, s)) pane[s] = 1;
    }
    // Specks out, then the posts between two panes closed.
    for (const [p, q] of runs(pane)) if (q - p < 12) pane.fill(0, p, q);
    let from = -1;
    let to = -1;
    const close = () => {
      if (from >= 0 && to - from >= least && to - from < 0.8 * l && inside(from, to) && hasJamb(from) && hasJamb(to)) found.push({ from, to, glass: true });
    };
    for (const [p, q] of runs(pane)) {
      if (from >= 0 && p - to <= 12) to = q;
      else {
        close();
        from = p;
        to = q;
      }
    }
    close();
  }
  // The masonry stops at a jamb and starts again at another.
  const stops = new Uint8Array(n);
  for (let s = 0; s < n; s++) stops[s] = solid[s] ? 0 : 1;
  for (const [p, q] of runs(stops)) {
    if (!inside(p, q) || q - p < least) continue;
    if (hasJamb(p) && hasJamb(q)) found.push({ from: p, to: q });
  }
  // Or a face goes on in the light pen from one jamb to the next: the edge of
  // a sill or a threshold.
  for (const face of [pair.a, pair.c]) {
    const pen = new Float32Array(n);
    for (let s = 0; s < n; s++) {
      const k = face + shift[s];
      for (let d = -1; d <= 1; d++) if (k + d >= 0 && k + d < rows) pen[s] += tone[(k + d) * n + s];
    }
    const usual = pen.slice(past, past + l).sort()[Math.floor(0.7 * l)];
    const pale = new Uint8Array(n);
    for (let s = 5; s < n - 5; s++) {
      pale[s] = pen.slice(s - 5, s + 6).sort()[5] < 0.72 * usual ? 1 : 0;
    }
    for (const [p, q] of runs(pale)) {
      if (inside(p, q) && q - p >= least && hasJamb(p) && hasJamb(q)) found.push({ from: p, to: q });
    }
  }
  found.sort((m, o) => m.from - o.from);
  const merged: typeof found = [];
  for (const f of found) {
    const last = merged[merged.length - 1];
    if (last && f.from <= last.to + 3) {
      last.to = Math.max(last.to, f.to);
      last.glass ||= f.glass;
    } else merged.push({ ...f });
  }
  for (const o of merged) solid.fill(0, Math.round(o.from), Math.round(o.to));
  return {
    solid: (s) => {
      const i = Math.round(s) + past;
      return i >= 0 && i < n && solid[i] === 1;
    },
    jambs: merged.flatMap((o) => [o.from - past, o.to - past]),
    openings: merged
      // Past the wall's end only what carries straight on from it.
      .filter((o) => o.to > past - 10 && o.from < past + l + 10)
      .map((o) => {
        // Anything drawn along the opening is glass or a sill; a doorway is bare.
        let first = rows;
        let last = -1;
        for (let k = 0; k < rows; k++) {
          let hit = 0;
          for (let s = Math.ceil(o.from); s < o.to; s++) if (line(k, s)) hit++;
          if (hit < 0.6 * (o.to - o.from)) continue;
          first = Math.min(first, k);
          last = k;
        }
        return {
          from: o.from - past, to: o.to - past,
          kind: o.glass || last >= 0 ? 'window' as const : 'door' as const,
          fine: last - first < 0.6 * masonry,
        };
      }),
  };
}

/** Is one side of this wall open country? Looks both ways from the middle of
 *  the stretch for any other wall. */
function outside(b: Wall, from: number, to: number, walls: Wall[]): boolean {
  const l = len(b);
  const ux = (b.x2 - b.x1) / l;
  const uy = (b.y2 - b.y1) / l;
  const seen = { left: 0, right: 0 };
  // Three looks: one may slip out through a gap or graze a corner.
  for (const share of [0.25, 0.5, 0.75]) {
    const x = b.x1 + ux * (from + (to - from) * share);
    const y = b.y1 + uy * (from + (to - from) * share);
    let left = false;
    let right = false;
    for (const o of walls) {
      if (o === b) continue;
      const m = len(o);
      const vx = (o.x2 - o.x1) / m;
      const vy = (o.y2 - o.y1) / m;
      const cross = -uy * vy - ux * vx;
      if (Math.abs(cross) < 0.05) continue;
      // x + n*t meets o at o.p1 + v*s, n = (-uy, ux)
      const t = ((o.x1 - x) * vy - (o.y1 - y) * vx) / cross;
      const s = ((o.x1 - x) * ux + (o.y1 - y) * uy) / cross;
      if (s < -10 || s > m + 10 || Math.abs(t) < b.thickness / 2 + 2) continue;
      if (t > 0) left = true;
      else right = true;
    }
    if (left) seen.left++;
    if (right) seen.right++;
  }
  return seen.left <= 1 || seen.right <= 1;
}

/** Where other walls meet or cross this one, px along it. */
export function junctions(b: Line, walls: Wall[], near: number): number[] {
  const l = len(b);
  const ux = (b.x2 - b.x1) / l;
  const uy = (b.y2 - b.y1) / l;
  const out: number[] = [];
  for (const o of walls) {
    if (o === b) continue;
    const m = len(o);
    const vx = (o.x2 - o.x1) / m;
    const vy = (o.y2 - o.y1) / m;
    const cross = ux * vy - uy * vx;
    if (Math.abs(cross) < 0.2) continue;
    const s = ((o.x1 - b.x1) * vy - (o.y1 - b.y1) * vx) / cross;
    const t = ((o.x1 - b.x1) * uy - (o.y1 - b.y1) * ux) / cross;
    if (t >= -near && t <= m + near && s >= -near && s <= l + near) out.push(s);
  }
  return out;
}

/** How long this wall is between the walls that meet it on either side of `at`. */
function bay(b: Wall, at: number, walls: Wall[], side: number): number {
  const all = junctions(b, walls, b.thickness / 2 + 0.012 * side);
  return Math.min(len(b), ...all.filter((s) => s > at)) - Math.max(0, ...all.filter((s) => s <= at));
}

/** Does this line lie where a door swings? Then it is writing, or a tread. */
export function inSwing(s: Line, swings: Swing[]): boolean {
  const x = (s.x1 + s.x2) / 2;
  const y = (s.y1 + s.y2) / 2;
  return swings.some((d) => {
    const p = ((x - d.hx) * d.lx + (y - d.hy) * d.ly) / d.r;
    const q = ((x - d.hx) * d.cx + (y - d.hy) * d.cy) / d.r;
    return p > 0.12 && q > 0.12 && Math.hypot(p, q) < 0.9 && len(s) < 1.2 * d.r;
  });
}

/** Does a door shut in line with this line, right where it ends? Then it is the
 *  wall that door is in, however light the hand that drew it. */
export function meetsDoor(s: Line, swings: Swing[]): boolean {
  const l = len(s);
  return swings.some((d) => {
    if (l < 0.5 * d.r || Math.abs((s.x2 - s.x1) * d.cy - (s.y2 - s.y1) * d.cx) > 0.15 * l) return false;
    // Away from the doorway on either side of it: from the hinge, or from where it shuts.
    return [[d.hx, d.hy, -1], [d.hx + d.cx * d.r, d.hy + d.cy * d.r, 1]].some(([x, y, way]) =>
      [[s.x1, s.y1, s.x2, s.y2], [s.x2, s.y2, s.x1, s.y1]].some(([ex, ey, fx, fy]) =>
        Math.hypot(ex - x, ey - y) < 0.35 * d.r && ((fx - x) * d.cx + (fy - y) * d.cy) * way > 0));
  });
}

/** Put the plan's doors and windows on its walls, in place of the plain breaks
 *  noted while the walls were joined up. */
export function placeOpenings(walls: Wall[], strokes: Stroke[], ink: Ink, swings: Swing[], heavy: number): void {
  const side = Math.max(ink.w, ink.h);
  const masonry = masonryWidth(strokes, heavy, side);
  const strips = new Map<Wall, Strip>();
  const glass: { wall: Wall; x1: number; y1: number; x2: number; y2: number }[] = [];
  if (masonry > 0) {
    for (const b of walls) {
      const strip = b.faces ? readStrip(b, ink, masonry, side) : null;
      if (strip) strips.set(b, strip);
    }
    for (const [b, strip] of strips) {
      const seen = strip.openings.filter((o) => o.kind === 'door' || outside(b, o.from, o.to, walls));
      if (!seen.length) continue;
      const l = len(b);
      const ux = (b.x2 - b.x1) / l;
      const uy = (b.y2 - b.y1) / l;
      for (const o of seen) {
        if (o.kind === 'window') {
          glass.push({ wall: b, x1: b.x1 + ux * o.from, y1: b.y1 + uy * o.from, x2: b.x1 + ux * o.to, y2: b.y1 + uy * o.to });
        }
      }
      // An outside wall that is hardly there from one corner to the next, a fine
      // line or two, is a garage door or a shutter.
      const mine = seen.map((o): PixelOpening => (
        o.fine && o.to - o.from >= Math.max(0.6 * bay(b, (o.from + o.to) / 2, walls, side), 0.1 * side) && outside(b, o.from, o.to, walls)
          ? { from: o.from / l, to: o.to / l, kind: 'door', leaf: 'wide' }
          : { from: o.from / l, to: o.to / l, kind: o.kind }));
      b.openings = [...b.openings.filter((o) => !mine.some((n) => overlap(o, n) > 0)), ...mine];
      const lo = Math.min(0, ...seen.map((o) => o.from - 6));
      const hi = Math.max(l, ...seen.map((o) => o.to + 6));
      if (lo < 0 || hi > l) {
        stretch(b, lo, hi);
        moveStrip(strip, lo);
      }
    }
  }
  hangDoors(walls, swings, side, strips);
  // What is left of a window beside a door in the same opening stays glass.
  for (const g of glass) {
    const b = g.wall;
    const l = len(b);
    const along = (x: number, y: number) => ((x - b.x1) * (b.x2 - b.x1) + (y - b.y1) * (b.y2 - b.y1)) / (l * l);
    const w = { from: along(g.x1, g.y1), to: along(g.x2, g.y2) };
    const doors = b.openings.filter((o) => o.leaf && o.leaf !== 'wide' && overlap(o, w) > 0);
    if (!doors.length) continue;
    b.openings = b.openings.filter((o) => o.leaf || overlap(o, w) <= 0);
    const first = Math.min(...doors.map((o) => o.from));
    const last = Math.max(...doors.map((o) => o.to));
    for (const rest of [{ from: w.from, to: first }, { from: last, to: w.to }]) {
      if ((rest.to - rest.from) * l >= 0.025 * side) b.openings.push({ ...rest, kind: 'window' });
    }
  }
}
