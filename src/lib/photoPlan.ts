// Photographed plans: get from a phone picture of a sheet of paper to
// something the wall tracer can read.
//
// The tracer was made for clean renders, where one luminance cut separates ink
// from paper everywhere. A photo breaks that in ways no threshold can fix:
//
//   - The light falls off across the sheet. The paper in the dark corner is
//     darker than the threshold, so a whole region arrives as solid ink and
//     lines through it come back as walls.
//   - There is a table around the sheet, and somebody's knee.
//   - The plan people photograph is the one with everything written on it:
//     dimension chains, room names, notes.
//
// So: even out the light, make a clean black-on-white picture of what is left,
// and rub out what is too small to be part of a building's outline (letters,
// digits, arrowheads, the grain of the table).
//
// Pure functions on ImageData-shaped input, no DOM, so Node tests can run them.

export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** Longest side the cleaned picture is worked at. */
export const PHOTO_SIDE = 1800;

/** Paper brightness on a coarse grid. */
interface Light {
  level: Float32Array;
  gw: number;
  gh: number;
  cell: number;
}

/** Luminance, area-averaged down so the longer side is at most `max`. */
function luminance(img: Pixels, max: number): { lum: Float32Array; w: number; h: number; scale: number } {
  const scale = Math.max(1, Math.max(img.width, img.height) / max);
  const w = Math.max(1, Math.round(img.width / scale));
  const h = Math.max(1, Math.round(img.height / scale));
  const lum = new Float32Array(w * h);
  const src = img.data;
  for (let y = 0; y < h; y++) {
    const y0 = Math.min(img.height - 1, Math.floor((y * img.height) / h));
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * img.height) / h));
    for (let x = 0; x < w; x++) {
      const x0 = Math.min(img.width - 1, Math.floor((x * img.width) / w));
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * img.width) / w));
      let sum = 0;
      let n = 0;
      for (let sy = y0; sy < y1; sy++) {
        for (let sx = x0; sx < x1; sx++) {
          const i = (sy * img.width + sx) * 4;
          sum += src[i + 3] < 10 ? 255 : 0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2];
          n++;
        }
      }
      lum[y * w + x] = sum / n;
    }
  }
  return { lum, w, h, scale };
}

/** The paper's brightness in each cell of a grid: ink is the minority of any
 *  cell, so an upper quartile is paper. A median over the neighbours removes
 *  the odd cell a thick wall or a title block fills. */
function measureLight(lum: Float32Array, w: number, h: number): Light {
  const cell = Math.max(8, Math.round(Math.max(w, h) / 90));
  const gw = Math.ceil(w / cell);
  const gh = Math.ceil(h / cell);
  const raw = new Float32Array(gw * gh);
  const hist = new Uint32Array(256);
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      hist.fill(0);
      let n = 0;
      for (let y = gy * cell; y < Math.min(h, (gy + 1) * cell); y++) {
        for (let x = gx * cell; x < Math.min(w, (gx + 1) * cell); x++) {
          hist[Math.min(255, Math.round(lum[y * w + x]))]++;
          n++;
        }
      }
      let run = 0;
      let v = 0;
      while (v < 255 && run + hist[v] < 0.75 * n) run += hist[v++];
      raw[gy * gw + gx] = v;
    }
  }
  const level = new Float32Array(gw * gh);
  const near: number[] = [];
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      near.length = 0;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const x = gx + dx;
          const y = gy + dy;
          if (x >= 0 && y >= 0 && x < gw && y < gh) near.push(raw[y * gw + x]);
        }
      }
      near.sort((a, b) => a - b);
      level[gy * gw + gx] = near[near.length >> 1];
    }
  }
  return { level, gw, gh, cell };
}

/**
 * Is this a photo of a sheet, rather than a render or a flat scan?
 *
 * A render's paper is one exact tone and a scanner's is nearly so, whatever is
 * drawn on it. Light falling on a real sheet is never that even: no band of a
 * few tones covers much of the picture.
 */
function unevenLight({ level }: Light): boolean {
  const hist = new Uint32Array(256);
  for (const v of level) hist[Math.round(v)]++;
  let most = 0;
  for (let i = 0; i < 256; i++) {
    let band = 0;
    for (let k = Math.max(0, i - 4); k <= Math.min(255, i + 4); k++) band += hist[k];
    most = Math.max(most, band);
  }
  return most < 0.4 * level.length;
}

/** Divide the picture by its own paper brightness, bilinearly between cells. */
function evenOut(lum: Float32Array, w: number, h: number, light: Light): Uint8Array {
  const { level, gw, gh, cell } = light;
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const fy = Math.max(0, Math.min(gh - 1, y / cell - 0.5));
    const y0 = Math.floor(fy);
    const y1 = Math.min(gh - 1, y0 + 1);
    const ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.max(0, Math.min(gw - 1, x / cell - 0.5));
      const x0 = Math.floor(fx);
      const x1 = Math.min(gw - 1, x0 + 1);
      const tx = fx - x0;
      const paper =
        (level[y0 * gw + x0] * (1 - tx) + level[y0 * gw + x1] * tx) * (1 - ty) +
        (level[y1 * gw + x0] * (1 - tx) + level[y1 * gw + x1] * tx) * ty;
      out[y * w + x] = Math.max(0, Math.min(255, Math.round((lum[y * w + x] / Math.max(24, paper)) * 240)));
    }
  }
  return out;
}

/** Ink is this much darker than the paper around it, on the evened 0-240 scale. */
const INK = 150;

/**
 * Rub out every connected patch of ink too small to belong to a building's
 * outline. Walls join up, so even a partition is part of something large;
 * letters, digits, dashes and the speckle of a worktop are each on their own.
 */
function eraseSmall(ink: Uint8Array, w: number, h: number, minSpan: number, keepSolid: boolean): void {
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  const patch: number[] = [];
  for (let i = 0; i < ink.length; i++) {
    if (!ink[i] || seen[i]) continue;
    stack.push(i);
    seen[i] = 1;
    patch.length = 0;
    let x0 = w;
    let x1 = 0;
    let y0 = h;
    let y1 = 0;
    while (stack.length) {
      const p = stack.pop()!;
      patch.push(p);
      const x = p % w;
      const y = (p - x) / w;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const q = ny * w + nx;
          if (ink[q] && !seen[q]) {
            seen[q] = 1;
            stack.push(q);
          }
        }
      }
    }
    const span = Math.max(x1 - x0, y1 - y0);
    if (span >= minSpan) continue;
    // Where walls are filled in, a pier or a short length between two openings
    // stands on its own too, but it is solid: deeper than a pen stroke.
    const at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && ink[y * w + x] === 1;
    if (keepSolid && span >= 0.3 * minSpan && patch.filter((p) => {
      const x = p % w;
      const y = (p - x) / w;
      return at(x - 3, y) && at(x + 3, y) && at(x, y - 3) && at(x, y + 3);
    }).length >= 0.15 * patch.length) continue;
    for (const p of patch) ink[p] = 0;
  }
}

/**
 * Does this plan fill its walls in, or outline them? Filled walls are ribbons
 * many pen widths thick, so a fair part of all the ink lies deep inside them;
 * a pen line has no inside.
 */
function fillsWalls(ink: Uint8Array, w: number, h: number): boolean {
  const deep = Math.max(3, Math.round(Math.max(w, h) / 450));
  let all = 0;
  let inside = 0;
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && ink[y * w + x] === 1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!on(x, y)) continue;
      all++;
      if (on(x - deep, y) && on(x + deep, y) && on(x, y - deep) && on(x, y + deep)) inside++;
    }
  }
  return all > 0 && inside >= 0.12 * all;
}

export interface CleanPhoto {
  image: Pixels;
  /** How dark each px of `image` is, 0 paper - 1 black, small marks removed. */
  dark: Float32Array;
  /** Walls are filled in rather than outlined. */
  filled: boolean;
  /** Source px per px of `image`. */
  scale: number;
}

/** The plan on a photographed sheet as clean dark-on-white pixels, or null when
 *  the picture is not a photo (renders and flat scans are left exactly alone). */
export function cleanPhoto(img: Pixels): CleanPhoto | null {
  const { lum, w, h, scale } = luminance(img, PHOTO_SIDE);
  if (Math.min(w, h) < 200) return null;
  const light = measureLight(lum, w, h);
  if (!unevenLight(light)) return null;
  const even = evenOut(lum, w, h, light);
  const ink = new Uint8Array(w * h);
  for (let i = 0; i < ink.length; i++) ink[i] = even[i] < INK ? 1 : 0;
  const all = ink.slice();
  eraseSmall(ink, w, h, Math.max(w, h) * 0.045, false);
  const filled = fillsWalls(ink, w, h);
  if (filled) {
    ink.set(all);
    eraseSmall(ink, w, h, Math.max(w, h) * 0.045, true);
  }
  // Soft edges come back around what was kept: a line's ink is measured whole.
  const dark = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!ink[y * w + x]) continue;
      for (let ny = Math.max(0, y - 2); ny <= Math.min(h - 1, y + 2); ny++) {
        for (let nx = Math.max(0, x - 2); nx <= Math.min(w - 1, x + 2); nx++) {
          const j = ny * w + nx;
          dark[j] = Math.max(0, Math.min(1, (205 - even[j]) / 180));
        }
      }
    }
  }
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < ink.length; i++) {
    const v = ink[i] ? even[i] : 255;
    data[i * 4] = v;
    data[i * 4 + 1] = v;
    data[i * 4 + 2] = v;
    data[i * 4 + 3] = 255;
  }
  return { image: { data, width: w, height: h }, dark, filled, scale };
}
