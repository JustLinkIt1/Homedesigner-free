// Walls from the pen strokes of a photographed, outlined plan.
//
// Two rules do nearly all the work, and they are the ones a person uses:
//   - walls are drawn with a heavier pen than dimensions, treads and beams;
//   - a wall is two (or three) of those lines side by side, a wall's
//     thickness apart.
// A single heavy line counts only where it joins walls already found: thin
// partitions are drawn that way, and so are underlines and arrows.
//
// Everything is measured against the building itself, never in centimetres:
// the scale is not known until the user has typed a width.
import type { PixelSegment } from './autoTrace';
import { lineAngle, type Stroke } from './strokeTrace';

interface Band {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  thickness: number;
  /** Drawn with both its faces, not as one line. */
  faces: boolean;
  openings: { from: number; to: number; kind: 'door' | 'window' }[];
}

type Line = { x1: number; y1: number; x2: number; y2: number };

const len = (s: Line) => Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
const angle = (s: Line) => Math.atan2(s.y2 - s.y1, s.x2 - s.x1);

/** `s` seen along `base`: where it starts and ends, and how far off it lies in
 *  the middle of the stretch both cover. */
function along(base: Line, s: Line): { lo: number; hi: number; off: number; shared: number } {
  const l = len(base);
  const ux = (base.x2 - base.x1) / l;
  const uy = (base.y2 - base.y1) / l;
  const a = (s.x1 - base.x1) * ux + (s.y1 - base.y1) * uy;
  const b = (s.x2 - base.x1) * ux + (s.y2 - base.y1) * uy;
  const oa = (s.x1 - base.x1) * -uy + (s.y1 - base.y1) * ux;
  const ob = (s.x2 - base.x1) * -uy + (s.y2 - base.y1) * ux;
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const from = Math.max(0, lo);
  const to = Math.min(l, hi);
  const at = to > from ? (from + to) / 2 : lo > l ? lo : hi;
  const off = Math.abs(b - a) < 1e-6 ? oa : oa + ((at - a) / (b - a)) * (ob - oa);
  return { lo, hi, off, shared: to - from };
}

/** Length-weighted two-way split of pen weights (Otsu). */
export function heavyFrom(strokes: Stroke[]): number {
  const hist = new Float64Array(64);
  let total = 0;
  let sum = 0;
  for (const s of strokes) {
    const k = Math.min(63, Math.round(Math.min(5, s.weight) * 10));
    hist[k] += len(s);
    total += len(s);
    sum += k * len(s);
  }
  let best = -1;
  let cut = 20;
  let last = 20;
  let n = 0;
  let part = 0;
  for (let k = 0; k < 63; k++) {
    n += hist[k];
    part += k * hist[k];
    if (n === 0 || n === total) continue;
    const d = part / n - (sum - part) / (total - n);
    const v = n * (total - n) * d * d;
    if (v > best * (1 + 1e-9)) {
      best = v;
      cut = k + 1;
      last = k + 1;
    } else if (v >= best * (1 - 1e-9)) last = k + 1;
  }
  // Nothing is drawn at the weights between two clear pens: cut halfway.
  return (cut + last) / 20;
}

/** The band two parallel strokes enclose, over the length they share. */
function between(a: Stroke, b: Stroke): Band {
  const view = along(a, b);
  const l = len(a);
  const ux = (a.x2 - a.x1) / l;
  const uy = (a.y2 - a.y1) / l;
  const sep = Math.abs(view.off);
  // At a corner one face runs past the other by the wall's own thickness.
  const lo = Math.max(Math.max(0, view.lo) - sep, Math.min(0, view.lo));
  const hi = Math.min(Math.min(l, view.hi) + sep, Math.max(l, view.hi));
  const turned = angle(b) - angle(a);
  const lean = Math.atan(Math.tan(turned)) / 2;
  const mid = (Math.max(0, view.lo) + Math.min(l, view.hi)) / 2;
  const cx = a.x1 + ux * mid - uy * (view.off / 2);
  const cy = a.y1 + uy * mid + ux * (view.off / 2);
  const vx = Math.cos(angle(a) + lean);
  const vy = Math.sin(angle(a) + lean);
  return {
    x1: cx + vx * (lo - mid),
    y1: cy + vy * (lo - mid),
    x2: cx + vx * (hi - mid),
    y2: cy + vy * (hi - mid),
    thickness: sep + (a.weight + b.weight) / 2,
    faces: true,
    openings: [],
  };
}

/** Two bands lying on each other as one: the full width and length of both. */
function united(a: Band, b: Band): Band {
  const [p, q] = len(a) >= len(b) ? [a, b] : [b, a];
  const view = along(p, q);
  const l = len(p);
  const ux = (p.x2 - p.x1) / l;
  const uy = (p.y2 - p.y1) / l;
  const top = Math.max(p.thickness / 2, view.off + q.thickness / 2);
  const bottom = Math.min(-p.thickness / 2, view.off - q.thickness / 2);
  // A long wall is not pushed sideways by a short piece of lining.
  const share = Math.min(1, len(q) / l);
  const shift = ((top + bottom) / 2) * share;
  const lo = Math.min(0, view.lo);
  const hi = Math.max(l, view.hi);
  return {
    x1: p.x1 + ux * lo - uy * shift,
    y1: p.y1 + uy * lo + ux * shift,
    x2: p.x1 + ux * hi - uy * shift,
    y2: p.y1 + uy * hi + ux * shift,
    thickness: p.thickness + (top - bottom - p.thickness) * share,
    faces: a.faces || b.faces,
    openings: [],
  };
}

function uniteAll(bands: Band[], widest: number): Band[] {
  const out = [...bands];
  for (let again = true; again; ) {
    again = false;
    out.sort((a, b) => len(b) - len(a));
    for (let i = 0; i < out.length && !again; i++) {
      for (let j = i + 1; j < out.length; j++) {
        if (lineAngle(angle(out[i]), angle(out[j])) > 0.08) continue;
        const view = along(out[i], out[j]);
        if (view.shared < Math.min(6, 0.3 * len(out[j]))) continue;
        const apart = Math.abs(view.off);
        if (apart > (out[i].thickness + out[j].thickness) / 2 + 2) continue;
        const width = Math.max(out[i].thickness / 2, apart + out[j].thickness / 2) + out[i].thickness / 2;
        if (width > widest * 1.25 && apart > out[i].thickness / 2) continue;
        out[i] = united(out[i], out[j]);
        out.splice(j, 1);
        again = true;
        break;
      }
    }
  }
  return out;
}

/** Carry walls on across doorways and windows in the same line. */
function bridge(bands: Band[], strokes: Stroke[], reach: number): Band[] {
  const out = [...bands];
  for (;;) {
    let pick: { i: number; j: number; gap: number; from: number; to: number } | null = null;
    for (let i = 0; i < out.length; i++) {
      for (let j = 0; j < out.length; j++) {
        if (i === j || len(out[i]) < len(out[j])) continue;
        if (lineAngle(angle(out[i]), angle(out[j])) > 0.09) continue;
        const l = len(out[i]);
        const view = along(out[i], out[j]);
        const gap = view.lo > l ? view.lo - l : view.hi < 0 ? -view.hi : -1;
        if (gap < 0 || gap > reach) continue;
        const near = view.lo > l ? view.lo : view.hi;
        const u = along(out[i], { ...out[j] });
        if (Math.abs(u.off) > Math.max(4, 0.45 * Math.max(out[i].thickness, out[j].thickness))) continue;
        if (!pick || gap < pick.gap) pick = { i, j, gap, from: view.lo > l ? l : near, to: view.lo > l ? near : 0 };
      }
    }
    if (!pick) return out;
    const a = out[pick.i];
    const b = out[pick.j];
    const la = len(a);
    const ux = (a.x2 - a.x1) / la;
    const uy = (a.y2 - a.y1) / la;
    const at = (s: number) => ({ x: a.x1 + ux * s, y: a.y1 + uy * s });
    const hole: Line = { x1: at(pick.from).x, y1: at(pick.from).y, x2: at(pick.to).x, y2: at(pick.to).y };
    const joined = united(a, b);
    joined.thickness = Math.max(a.thickness, b.thickness);
    const lj = len(joined);
    const keep = [a, b].flatMap((s) =>
      s.openings.map((o) => {
        const w = len(s);
        const p = along(joined, {
          x1: s.x1 + ((s.x2 - s.x1) * o.from * w) / w,
          y1: s.y1 + ((s.y2 - s.y1) * o.from * w) / w,
          x2: s.x1 + ((s.x2 - s.x1) * o.to * w) / w,
          y2: s.y1 + ((s.y2 - s.y1) * o.to * w) / w,
        });
        return { from: p.lo / lj, to: p.hi / lj, kind: o.kind };
      }),
    );
    if (pick.gap > 0.4 * reach) {
      const p = along(joined, hole);
      // Lines running on through the break are the window's; a doorway is bare.
      const glass = strokes.some((s) => {
        if (lineAngle(angle(s), angle(joined)) > 0.09) return false;
        const v = along(hole, s);
        return Math.abs(v.off) <= joined.thickness / 2 + 2 && v.shared >= 0.7 * len(hole);
      });
      keep.push({ from: p.lo / lj, to: p.hi / lj, kind: glass ? 'window' : 'door' });
    }
    joined.openings = keep;
    out[pick.i] = joined;
    out.splice(pick.j, 1);
  }
}

function reaches(p: { x: number; y: number }, s: Line, tol: number): boolean {
  const l = len(s);
  const t = Math.max(0, Math.min(1, ((p.x - s.x1) * (s.x2 - s.x1) + (p.y - s.y1) * (s.y2 - s.y1)) / (l * l)));
  return Math.hypot(p.x - s.x1 - (s.x2 - s.x1) * t, p.y - s.y1 - (s.y2 - s.y1) * t) <= tol;
}

const touches = (a: Band, b: Band, tol: number) => {
  const t = tol + Math.max(a.thickness, b.thickness) / 2;
  return reaches({ x: a.x1, y: a.y1 }, b, t) || reaches({ x: a.x2, y: a.y2 }, b, t) ||
    reaches({ x: b.x1, y: b.y1 }, a, t) || reaches({ x: b.x2, y: b.y2 }, a, t);
};

/** Groups of bands that join up, longest first. */
function networks(bands: Band[], tol: number): Band[][] {
  const left = new Set(bands);
  const out: Band[][] = [];
  while (left.size) {
    const group = [left.values().next().value as Band];
    left.delete(group[0]);
    for (const g of group) for (const b of [...left]) if (touches(g, b, tol)) {
      left.delete(b);
      group.push(b);
    }
    out.push(group);
  }
  const total = (g: Band[]) => g.reduce((s, b) => s + len(b), 0);
  return out.sort((a, b) => total(b) - total(a));
}

/**
 * The building: the largest group of joined walls, and every other sizeable
 * one within a doorway of it. One face lost to a shadow or a crease breaks a
 * plan in two, and half a house is not what was photographed. Furniture,
 * writing and the table stay out: too short, one line only, or too far off.
 */
function building(walls: Band[], tol: number, reach: number, side: number): Band[] {
  const [main, ...others] = networks(walls, tol).map((g) => pruned(g, tol, 0.022 * side));
  if (!main) return [];
  const out = [...main];
  const xs = main.flatMap((b) => [b.x1, b.x2]);
  const ys = main.flatMap((b) => [b.y1, b.y2]);
  const inside = (b: Band) => {
    const x = (b.x1 + b.x2) / 2;
    const y = (b.y1 + b.y2) / 2;
    return x > Math.min(...xs) && x < Math.max(...xs) && y > Math.min(...ys) && y < Math.max(...ys);
  };
  const waiting = others.filter((g) => {
    const drawn = g.filter((b) => b.faces);
    const longest = drawn.reduce<Band | null>((m, b) => (m && len(m) >= len(b) ? m : b), null);
    if (!longest || drawn.reduce((s, b) => s + len(b), 0) < 0.12 * side) return false;
    // Past the main outline a wing turns a corner; the edge of the paper is
    // one long line.
    const across = drawn.filter((b) => lineAngle(angle(b), angle(longest)) > 0.3);
    return inside(longest) || across.reduce((s, b) => s + len(b), 0) >= 0.06 * side;
  });
  for (let again = true; again; ) {
    again = false;
    for (const g of waiting) {
      if (!g.some((b) => out.some((o) => touches(b, o, reach)))) continue;
      out.push(...g);
      waiting.splice(waiting.indexOf(g), 1);
      again = true;
      break;
    }
  }
  return out;
}

/** How much of a stroke's length lies inside a wall already found. */
function covered(s: Line, walls: Band[]): number {
  let most = 0;
  for (const b of walls) {
    if (lineAngle(angle(s), angle(b)) > 0.12) continue;
    const v = along(b, s);
    if (Math.abs(v.off) <= b.thickness / 2 + 4) most = Math.max(most, v.shared / len(s));
  }
  return most;
}

/** A heavy line hinged on a wall with a quarter circle drawn from its free end
 *  is a door standing open, not a partition. */
function isDoorLeaf(s: Line, ink: Ink): boolean {
  const r = len(s);
  for (const [hx, hy, fx, fy] of [[s.x1, s.y1, s.x2, s.y2], [s.x2, s.y2, s.x1, s.y1]]) {
    const from = Math.atan2(fy - hy, fx - hx);
    for (const turn of [1, -1]) {
      let hit = 0;
      let n = 0;
      for (let a = 0.2; a <= 1.3; a += 2 / r) {
        n++;
        const c = Math.cos(from + turn * a);
        const d = Math.sin(from + turn * a);
        const at = (k: number) => {
          const x = Math.round(hx + c * (r + k));
          const y = Math.round(hy + d * (r + k));
          return x >= 0 && y >= 0 && x < ink.w && y < ink.h && ink.dark[y * ink.w + x] > 0.25;
        };
        // A line crossing the circle leaves ink on both sides of it.
        if ([-3, -2, -1, 0, 1, 2, 3].some(at) && !(at(-8) && at(8))) hit++;
      }
      if (hit >= 0.85 * n) return true;
    }
  }
  return false;
}

/**
 * Drop what hangs off the building without being part of it: a stub too short
 * to be a partition, and a blob about as wide as it is long (a word, a stain)
 * unless it holds two real parts of the plan together, as a jog in an outside
 * wall does.
 */
function pruned(walls: Band[], tol: number, stub: number): Band[] {
  let out = walls;
  for (let again = true; again; ) {
    again = false;
    const total = out.reduce((s, b) => s + len(b), 0);
    for (const b of [...out].sort((p, q) => len(p) - len(q))) {
      const blob = len(b) < 2 * b.thickness;
      if (!blob && len(b) >= stub) continue;
      const rest = networks(out.filter((o) => o !== b), tol);
      const size = (g: Band[]) => g.reduce((s, o) => s + len(o), 0);
      const joins = rest.length > 1 && size(rest[1]) >= 0.06 * total;
      const held = [{ x: b.x1, y: b.y1 }, { x: b.x2, y: b.y2 }]
        .map((p) => rest[0]?.filter((o) => reaches(p, o, tol + o.thickness / 2)) ?? []);
      const loop = held[0].length > 0 && held[1].some((o) => !held[0].includes(o));
      if (joins || loop) continue;
      out = rest[0] ?? [];
      again = true;
      break;
    }
  }
  return out;
}

/** A run of short lines square across a wall is a window (its sill, or a
 *  blind); the hatching of masonry runs at a slant. */
function hatchedWindows(b: Band, strokes: Stroke[]): Band['openings'] {
  const l = len(b);
  const at: number[] = [];
  for (const s of strokes) {
    if (len(s) > 1.6 * b.thickness || len(s) < 0.6 * b.thickness) continue;
    if (Math.PI / 2 - lineAngle(angle(s), angle(b)) > 0.2) continue;
    const v = along(b, { x1: (s.x1 + s.x2) / 2, y1: (s.y1 + s.y2) / 2, x2: (s.x1 + s.x2) / 2 + 0.01, y2: (s.y1 + s.y2) / 2 });
    if (Math.abs(v.off) > 0.3 * b.thickness || v.lo < 0 || v.lo > l) continue;
    at.push(v.lo);
  }
  at.sort((p, q) => p - q);
  const out: Band['openings'] = [];
  let from = 0;
  for (let i = 1; i <= at.length; i++) {
    if (i < at.length && at[i] - at[i - 1] <= 2.2 * b.thickness) continue;
    const count = i - from;
    const width = at[i - 1] - at[from];
    if (count >= 4 && width >= 1.5 * b.thickness && width / (count - 1) < b.thickness) {
      out.push({ from: at[from] / l, to: at[i - 1] / l, kind: 'window' });
    }
    from = i;
  }
  return out;
}

export interface Ink {
  dark: Float32Array;
  w: number;
  h: number;
}

/**
 * The building's walls, or [] when the sheet does not hold an outlined plan
 * (the caller then falls back to the general tracer). Coordinates are those
 * of the strokes. `pen` above 1 asks for a heavier pen before a line counts
 * as a wall's, below 1 for a lighter one (the dialog's slider).
 */
export function wallsFromStrokes(strokes: Stroke[], ink: Ink, pen = 1): PixelSegment[] {
  if (strokes.length < 4) return [];
  const side = Math.max(ink.w, ink.h);
  // Blur and a light hand leave the palest walls a little under the split.
  const heavy = 0.85 * pen * heavyFrom(strokes);
  // A wall next to the size of the sheet: about 25 cm and 40 cm on a house
  // that fills it.
  const thin = 0.014 * side;
  const widest = 0.02 * side;
  const pairs: Band[] = [];
  for (let i = 0; i < strokes.length; i++) {
    for (let j = i + 1; j < strokes.length; j++) {
      const [a, b] = len(strokes[i]) >= len(strokes[j]) ? [strokes[i], strokes[j]] : [strokes[j], strokes[i]];
      if (Math.max(a.weight, b.weight) < heavy) continue;
      if (lineAngle(angle(a), angle(b)) > 0.06) continue;
      const pens = Math.min(a.weight, b.weight);
      const view = along(a, b);
      const sep = Math.abs(view.off);
      if (sep < 3 || sep > (pens >= heavy ? widest : pens >= 0.7 * heavy ? thin : 0)) continue;
      if (view.shared < Math.max(18, 1.5 * sep, 0.5 * len(b))) continue;
      pairs.push(between(a, b));
    }
  }
  const joinTol = 0.012 * side;
  let walls = uniteAll(pairs, widest);
  // Thin partitions, drawn as one heavy line (or two too close to tell apart).
  // Round and round: one can hang off another.
  const single = strokes.filter((s) => s.weight >= heavy && len(s) >= 0.02 * side);
  for (let again = true; again; ) {
    again = false;
    for (const s of single) {
      if (covered(s, walls) > 0.5) continue;
      const line: Band = { x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2, thickness: Math.max(3, s.weight), faces: false, openings: [] };
      const ends = [{ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }]
        .filter((p) => walls.some((b) => reaches(p, b, joinTol + b.thickness / 2))).length;
      if (ends === 0 || (ends === 1 && len(s) < 0.04 * side)) continue;
      if (isDoorLeaf(s, ink)) continue;
      walls.push(line);
      again = true;
    }
  }
  walls = uniteAll(walls, widest);
  walls = bridge(walls, strokes, 0.075 * side);
  const main = building(walls, joinTol, 0.075 * side, side);
  for (const b of main) b.openings.push(...hatchedWindows(b, strokes));
  return main.map((b) => ({
    x1: b.x1, y1: b.y1, x2: b.x2, y2: b.y2, thickness: b.thickness,
    ...(b.openings.length ? { openings: b.openings } : {}),
  }));
}
