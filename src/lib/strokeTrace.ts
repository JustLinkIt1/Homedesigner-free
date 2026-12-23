// Pen strokes on a cleaned photo (lib/photoPlan.ts) as straight lines, each
// with the weight it was drawn at.
//
// A plan drawn by hand gives a wall two or three thin outlines, and everything
// else (dimensions, treads, beams) thin lines as well. What tells them apart is
// the pen: walls are drawn heavier. Counting dark pixels cannot measure that on
// a photo, because where the picture is a little out of focus every line comes
// out narrower or vanishes under the threshold. The TOTAL darkness across a
// line survives the blur, so that is what is measured here.

/** One straight pen stroke. Coordinates in px of the cleaned photo. */
export interface Stroke {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Width in px of a fully black line holding the same ink. */
  weight: number;
}

const SIGMA = 1.5;

function blur(src: Float32Array, w: number, h: number): Float32Array {
  const r = Math.ceil(SIGMA * 2.5);
  const k: number[] = [];
  let sum = 0;
  for (let i = -r; i <= r; i++) {
    k.push(Math.exp((-i * i) / (2 * SIGMA * SIGMA)));
    sum += k[k.length - 1];
  }
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = 0;
      for (let i = -r; i <= r; i++) v += k[i + r] * src[y * w + Math.max(0, Math.min(w - 1, x + i))];
      tmp[y * w + x] = v / sum;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = 0;
      for (let i = -r; i <= r; i++) v += k[i + r] * tmp[Math.max(0, Math.min(h - 1, y + i)) * w + x];
      out[y * w + x] = v / sum;
    }
  }
  return out;
}

interface Ridges {
  /** 1 where a line's centre runs. */
  on: Uint8Array;
  /** Direction ALONG the line there. */
  ang: Float32Array;
  strength: Float32Array;
}

/** Centres of dark lines and their direction, from the curvature of the ink. */
function findRidges(dark: Float32Array, w: number, h: number): Ridges {
  const g = blur(dark, w, h);
  const strength = new Float32Array(w * h);
  const ang = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (g[i] < 0.02) continue;
      const xx = g[i - 1] - 2 * g[i] + g[i + 1];
      const yy = g[i - w] - 2 * g[i] + g[i + w];
      const xy = (g[i - w - 1] - g[i - w + 1] - g[i + w - 1] + g[i + w + 1]) / 4;
      const mean = (xx + yy) / 2;
      const root = Math.hypot((xx - yy) / 2, xy);
      const low = mean - root;
      if (low >= -0.006) continue;
      strength[i] = -low;
      // Across the line is the direction of strongest curvature; along is 90 off.
      ang[i] = 0.5 * Math.atan2(2 * xy, xx - yy);
    }
  }
  const on = new Uint8Array(w * h);
  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const i = y * w + x;
      if (!strength[i]) continue;
      const nx = -Math.sin(ang[i]);
      const ny = Math.cos(ang[i]);
      const at = (px: number, py: number) => {
        const x0 = Math.floor(px);
        const y0 = Math.floor(py);
        const tx = px - x0;
        const ty = py - y0;
        const j = y0 * w + x0;
        return (strength[j] * (1 - tx) + strength[j + 1] * tx) * (1 - ty) +
          (strength[j + w] * (1 - tx) + strength[j + w + 1] * tx) * ty;
      };
      if (strength[i] >= at(x + nx, y + ny) && strength[i] > at(x - nx, y - ny)) on[i] = 1;
    }
  }
  return { on, ang, strength };
}

/** Smallest angle between two undirected lines. */
export function lineAngle(a: number, b: number): number {
  let d = Math.abs(a - b) % Math.PI;
  if (d > Math.PI / 2) d = Math.PI - d;
  return d;
}

function fit(xs: number[], ys: number[]): { mx: number; my: number; ux: number; uy: number } {
  const n = xs.length;
  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i++) {
    mx += xs[i];
    my += ys[i];
  }
  mx /= n;
  my /= n;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }
  const a = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  return { mx, my, ux: Math.cos(a), uy: Math.sin(a) };
}

/** Ink across a line at one point: outwards from the centre each way until the
 *  ink ends or starts rising into the next line. */
function inkAcross(dark: Float32Array, w: number, h: number, x: number, y: number, nx: number, ny: number): number {
  const at = (k: number) => {
    const px = Math.round(x + nx * k);
    const py = Math.round(y + ny * k);
    return px < 0 || py < 0 || px >= w || py >= h ? 0 : dark[py * w + px];
  };
  let sum = at(0);
  for (const dir of [1, -1]) {
    let prev = Math.max(at(0), at(dir));
    for (let k = 1; k <= 12; k++) {
      const v = at(k * dir);
      if (v < 0.06 || (k > 2 && v > prev + 0.12)) break;
      sum += v;
      prev = Math.min(prev, v);
    }
  }
  return sum;
}

/** The pen this stretch was drawn with: the same measure as a stroke's weight. */
export function penAlong(dark: Float32Array, w: number, h: number, x1: number, y1: number, x2: number, y2: number): number {
  const l = Math.hypot(x2 - x1, y2 - y1);
  const ux = (x2 - x1) / l;
  const uy = (y2 - y1) / l;
  const inks: number[] = [];
  for (let s = 0; s <= l; s++) inks.push(inkAcross(dark, w, h, x1 + ux * s, y1 + uy * s, -uy, ux));
  inks.sort((a, b) => a - b);
  return inks[inks.length >> 1];
}

/**
 * Follow every line from its strongest point, both ways, for as long as it
 * stays straight. Walking (rather than voting) keeps a line whole where
 * others cross it, and costs only as much as there is ink.
 */
export function traceStrokes(dark: Float32Array, w: number, h: number, minLen: number): Stroke[] {
  const { on, ang, strength } = findRidges(dark, w, h);
  const seeds: number[] = [];
  for (let i = 0; i < on.length; i++) if (on[i]) seeds.push(i);
  seeds.sort((a, b) => strength[b] - strength[a]);
  const used = new Uint8Array(w * h);
  const out: Stroke[] = [];
  const GAP = 7;
  for (const seed of seeds) {
    if (used[seed]) continue;
    const xs = [seed % w];
    const ys = [Math.floor(seed / w)];
    let ux = Math.cos(ang[seed]);
    let uy = Math.sin(ang[seed]);
    for (const dir of [1, -1]) {
      let px = xs[0];
      let py = ys[0];
      let miss = 0;
      let added = 0;
      for (let step = 0; step < w + h; step++) {
        let line: ReturnType<typeof fit> | null = null;
        if (xs.length >= 10) {
          // Refit now and then: the seed's own direction is only rough.
          if (added % 6 === 0 || miss > 0) line = fit(xs, ys);
          if (line) {
            const s = Math.sign(line.ux * ux + line.uy * uy) || 1;
            ux = line.ux * s;
            uy = line.uy * s;
          }
        }
        px += ux * dir;
        py += uy * dir;
        if (line) {
          // Back onto the fitted line, so a gap is crossed straight.
          const off = (px - line.mx) * -uy + (py - line.my) * ux;
          px += uy * off;
          py -= ux * off;
        }
        let best = -1;
        let bestOff = 9;
        const here = Math.atan2(uy, ux);
        for (let k = -2; k <= 2; k++) {
          const x = Math.round(px - uy * k * 0.8);
          const y = Math.round(py + ux * k * 0.8);
          if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) continue;
          const j = y * w + x;
          if (!on[j] || used[j]) continue;
          if (lineAngle(ang[j], here) > (xs.length < 10 ? 0.45 : 0.3)) continue;
          const off = Math.abs(k * 0.8);
          if (off < bestOff) {
            bestOff = off;
            best = j;
          }
        }
        if (best < 0) {
          if (++miss > GAP) break;
          continue;
        }
        miss = 0;
        const bx = best % w;
        const by = Math.floor(best / w);
        if (bx === xs[xs.length - 1] && by === ys[ys.length - 1]) continue;
        xs.push(bx);
        ys.push(by);
        added++;
        if (xs.length < 10) {
          px = bx;
          py = by;
        }
      }
    }
    for (let i = 0; i < xs.length; i++) used[ys[i] * w + xs[i]] = 1;
    if (xs.length < minLen * 0.6) continue;
    const f = fit(xs, ys);
    let lo = Infinity;
    let hi = -Infinity;
    let wide = 0;
    for (let i = 0; i < xs.length; i++) {
      const s = (xs[i] - f.mx) * f.ux + (ys[i] - f.my) * f.uy;
      lo = Math.min(lo, s);
      hi = Math.max(hi, s);
      const off = (xs[i] - f.mx) * -f.uy + (ys[i] - f.my) * f.ux;
      wide += off * off;
    }
    if (hi - lo < minLen || Math.sqrt(wide / xs.length) > 1.3) continue;
    // Take the line's shoulders with it, so it is not found again beside itself.
    const inks: number[] = [];
    for (let s = lo; s <= hi; s++) {
      const x = f.mx + f.ux * s;
      const y = f.my + f.uy * s;
      for (let k = -1.5; k <= 1.5; k++) {
        const j = Math.round(y + f.ux * k) * w + Math.round(x - f.uy * k);
        if (j >= 0 && j < used.length && on[j] && lineAngle(ang[j], Math.atan2(f.uy, f.ux)) < 0.3) used[j] = 1;
      }
      inks.push(inkAcross(dark, w, h, x, y, -f.uy, f.ux));
    }
    inks.sort((a, b) => a - b);
    out.push({
      x1: f.mx + f.ux * lo,
      y1: f.my + f.uy * lo,
      x2: f.mx + f.ux * hi,
      y2: f.my + f.uy * hi,
      weight: inks[inks.length >> 1],
    });
  }
  return out;
}
