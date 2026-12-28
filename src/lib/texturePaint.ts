import type { FloorKind } from '../data/furnitureCatalog';

// The painting half of textures.ts: plain canvas drawing, no three. The 2D
// editor's panels need these (swatches, roof coverings, resizing a picture),
// and importing them from textures.ts pulled the whole 3D engine into the
// web app's first download.
export const SIZE = 512;

const hexToRgb = (hex: string) => {
  const h = hex.replace('#', '');
  return {
    r: parseInt(h.slice(0, 2), 16),
    g: parseInt(h.slice(2, 4), 16),
    b: parseInt(h.slice(4, 6), 16),
  };
};
const shade = (hex: string, amt: number) => {
  const { r, g, b } = hexToRgb(hex);
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v + amt)));
  return `rgb(${c(r)},${c(g)},${c(b)})`;
};
// Deterministic pseudo-random so textures are stable across renders.
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function woodTexture(ctx: CanvasRenderingContext2D, color: string) {
  const rand = rng(7);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, SIZE, SIZE);
  const planks = 6;
  const ph = SIZE / planks;
  for (let i = 0; i < planks; i++) {
    const y = i * ph;
    ctx.fillStyle = shade(color, (rand() - 0.5) * 26);
    ctx.fillRect(0, y, SIZE, ph);
    // grain streaks
    for (let g = 0; g < 22; g++) {
      const gy = y + rand() * ph;
      ctx.strokeStyle = `rgba(0,0,0,${0.04 + rand() * 0.05})`;
      ctx.lineWidth = 0.6 + rand();
      ctx.beginPath();
      ctx.moveTo(0, gy);
      for (let x = 0; x <= SIZE; x += 32) ctx.lineTo(x, gy + Math.sin(x * 0.05 + i) * 1.5);
      ctx.stroke();
    }
    // plank seam
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(0, y + ph - 2, SIZE, 2);
    // staggered end joint
    const jx = ((i % 2) * SIZE) / 2 + SIZE / 2;
    ctx.fillRect((jx % SIZE) - 1, y, 2, ph);
  }
}

function tileTexture(ctx: CanvasRenderingContext2D, color: string) {
  const rand = rng(13);
  const grout = shade(color, -55);
  ctx.fillStyle = grout;
  ctx.fillRect(0, 0, SIZE, SIZE);
  const n = 4;
  const ts = SIZE / n;
  const gap = 5;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      ctx.fillStyle = shade(color, (rand() - 0.5) * 14);
      ctx.fillRect(i * ts + gap, j * ts + gap, ts - gap * 2, ts - gap * 2);
      // subtle sheen
      const grd = ctx.createLinearGradient(i * ts, j * ts, (i + 1) * ts, (j + 1) * ts);
      grd.addColorStop(0, 'rgba(255,255,255,0.08)');
      grd.addColorStop(1, 'rgba(0,0,0,0.06)');
      ctx.fillStyle = grd;
      ctx.fillRect(i * ts + gap, j * ts + gap, ts - gap * 2, ts - gap * 2);
    }
  }
}

function carpetTexture(ctx: CanvasRenderingContext2D, color: string) {
  const rand = rng(29);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, SIZE, SIZE);
  for (let i = 0; i < 24000; i++) {
    const x = rand() * SIZE;
    const y = rand() * SIZE;
    ctx.fillStyle = `rgba(${rand() > 0.5 ? '255,255,255' : '0,0,0'},${0.03 + rand() * 0.05})`;
    ctx.fillRect(x, y, 1.5, 1.5);
  }
}

function concreteTexture(ctx: CanvasRenderingContext2D, color: string) {
  const rand = rng(41);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, SIZE, SIZE);
  for (let i = 0; i < 40; i++) {
    const x = rand() * SIZE;
    const y = rand() * SIZE;
    const r = 30 + rand() * 90;
    const grd = ctx.createRadialGradient(x, y, 0, x, y, r);
    const a = (rand() - 0.5) * 0.12;
    grd.addColorStop(0, `rgba(${a > 0 ? '255,255,255' : '0,0,0'},${Math.abs(a)})`);
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, SIZE, SIZE);
  }
}

function marbleTexture(ctx: CanvasRenderingContext2D, color: string) {
  const rand = rng(53);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, SIZE, SIZE);
  for (let v = 0; v < 14; v++) {
    ctx.strokeStyle = `rgba(${shade(color, -70).slice(4, -1)},${0.12 + rand() * 0.18})`;
    ctx.lineWidth = 0.6 + rand() * 2;
    ctx.beginPath();
    let x = rand() * SIZE;
    let y = 0;
    ctx.moveTo(x, y);
    while (y < SIZE) {
      x += (rand() - 0.5) * 60;
      y += 10 + rand() * 30;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
}

/** Lawn: tufts and blades only, no banding and nothing bigger than a hand.
 *
 *  It used to carry mown stripes plus a few large pale patches. Tiled every
 *  4 m across the site, anything that large repeats as a visible grid, and the
 *  stripes read as a football pitch from the overview. So the tile now holds
 *  only fine detail with the same statistics everywhere (it cannot show a
 *  seam or a repeat), drawn wrap-around; the broad light/dark drift a real
 *  lawn has comes from getGroundMacroTexture, at a much larger scale.
 *  Still procedural: a photo would add APK weight for what noise does fine. */
function grassTexture(ctx: CanvasRenderingContext2D, color: string) {
  const rand = rng(53);
  const { r, g, b } = hexToRgb(color);
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  // `dv` moves the value, `dy` leans the hue toward straw (+) or blue-green (-).
  const tone = (dv: number, dy: number) =>
    `rgb(${c(r + dv + dy * 0.9)},${c(g + dv + dy * 0.45)},${c(b + dv - dy * 0.5)})`;
  // Everything is drawn at the wrapped positions too, so the tile is seamless.
  const wrapped = (x: number, y: number, m: number, draw: (px: number, py: number) => void) => {
    for (const ox of x < m ? [0, SIZE] : x > SIZE - m ? [0, -SIZE] : [0]) {
      for (const oy of y < m ? [0, SIZE] : y > SIZE - m ? [0, -SIZE] : [0]) draw(x + ox, y + oy);
    }
  };
  ctx.fillStyle = tone(-6, 0);
  ctx.fillRect(0, 0, SIZE, SIZE);
  // Tufts: the grain that survives minification. From the overview the blades
  // average away, and without these the lawn went back to a flat sheet.
  for (let i = 0; i < 3400; i++) {
    const x = rand() * SIZE;
    const y = rand() * SIZE;
    const rad = 2.5 + rand() * 6.5;
    const dark = rand() < 0.56;
    ctx.globalAlpha = dark ? 0.1 + rand() * 0.16 : 0.08 + rand() * 0.13;
    ctx.fillStyle = dark ? tone(-58, -8) : tone(40, 16);
    wrapped(x, y, rad, (px, py) => {
      ctx.beginPath();
      ctx.arc(px, py, rad, 0, Math.PI * 2);
      ctx.fill();
    });
  }
  // Blades: short strokes in every direction (this is seen from above).
  ctx.lineCap = 'round';
  for (let i = 0; i < 15000; i++) {
    const x = rand() * SIZE;
    const y = rand() * SIZE;
    const a = rand() * Math.PI * 2;
    const len = 2 + rand() * 5;
    const k = rand();
    ctx.globalAlpha = 0.5 + rand() * 0.45;
    ctx.strokeStyle = k < 0.07 ? tone(46, 34) : tone((rand() - 0.55) * 62, (rand() - 0.5) * 18);
    ctx.lineWidth = 0.6 + rand() * 0.8;
    wrapped(x, y, 8, (px, py) => {
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + Math.cos(a) * len, py + Math.sin(a) * len);
      ctx.stroke();
    });
  }
  ctx.globalAlpha = 1;
}

/** Decking: sawn boards with a visible gap between them, run along one axis. */
function deckingTexture(ctx: CanvasRenderingContext2D, color: string) {
  const rand = rng(71);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, SIZE, SIZE);
  // 5 boards per tile with a deliberately CHUNKY gap. A physically accurate
  // 5mm gap on a 33cm board is sub-pixel at any normal viewing distance — the
  // mip chain averages it away and the deck renders as a flat tan rectangle
  // (measured: it did). Legibility wins over literal scale here.
  const boards = 5;
  const bh = SIZE / boards;
  const gap = 5;
  for (let i = 0; i < boards; i++) {
    const y = i * bh;
    // Per-board tone variation, wide enough to read as separate planks even
    // once the gap itself starts to blur.
    ctx.fillStyle = shade(color, (rand() - 0.5) * 26);
    ctx.fillRect(0, y, SIZE, bh - gap);
    // Grain along the board.
    for (let g = 0; g < 110; g++) {
      const gy = y + rand() * (bh - gap);
      ctx.strokeStyle = shade(color, (rand() - 0.5) * 24);
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(rand() * SIZE, gy);
      ctx.lineTo(rand() * SIZE, gy + (rand() - 0.5) * 2);
      ctx.stroke();
    }
    // Shadowed gap between boards.
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(0, y + bh - gap, SIZE, gap);
  }
}

/** Asphalt: dark aggregate speckle, no structure — reads as a driveway. */
function asphaltTexture(ctx: CanvasRenderingContext2D, color: string) {
  const rand = rng(97);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, SIZE, SIZE);
  for (let i = 0; i < 22000; i++) {
    ctx.fillStyle = shade(color, (rand() - 0.45) * 40);
    const r = 0.5 + rand() * 1.4;
    ctx.beginPath();
    ctx.arc(rand() * SIZE, rand() * SIZE, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Gravel: loose pale stones, each with a lit top and its own shadow. It was a
 * concrete wash before, and a gravel court read as one grey slab.
 *
 * The stones are drawn larger than life (3 to 9 cm on the 2 m outdoor patch)
 * for the same reason the deck's gaps are: true 2 cm gravel is under a pixel
 * from anywhere you would stand, and averages away to a flat colour.
 */
function gravelTexture(ctx: CanvasRenderingContext2D, color: string) {
  const rand = rng(53);
  ctx.fillStyle = shade(color, -46); // the shade down between the stones
  ctx.fillRect(0, 0, SIZE, SIZE);
  const stone = (x: number, y: number, rx: number, ry: number, turn: number) => {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, turn, 0, Math.PI * 2);
    ctx.fill();
  };
  for (let i = 0; i < 12500; i++) {
    const x = rand() * SIZE;
    const y = rand() * SIZE;
    const r = 3.2 + rand() * rand() * 8;
    const ry = r * (0.58 + rand() * 0.36);
    const turn = rand() * Math.PI;
    const tone = (rand() - 0.5) * 44;
    const warm = rand();
    // Most stones are the gravel's own colour; a few run sandy, a few grey.
    const base = warm > 0.86 ? shade(color, tone - 26) : shade(color, tone);
    const m = r + 3;
    for (const ox of x < m ? [0, SIZE] : x > SIZE - m ? [0, -SIZE] : [0]) {
      for (const oy of y < m ? [0, SIZE] : y > SIZE - m ? [0, -SIZE] : [0]) {
        const px = x + ox;
        const py = y + oy;
        ctx.fillStyle = 'rgba(38,32,24,0.42)';
        stone(px + 1.3, py + 1.9, r, ry, turn);
        ctx.fillStyle = base;
        stone(px, py, r, ry, turn);
        ctx.fillStyle = 'rgba(255,252,244,0.2)';
        stone(px - r * 0.2, py - ry * 0.25, r * 0.55, ry * 0.5, turn);
      }
    }
  }
}

/**
 * Outdoor ground surfaces — used both for the big 3D site plane and, since
 * Phase C, for outdoor Rooms (patios, decks, driveways, paths). Procedural for
 * the same reason the lawn is: noise-based surfaces read fine without spending
 * APK bytes on photos.
 */
export type GroundKind = 'grass' | 'gravel' | 'paving' | 'decking' | 'asphalt' | 'plain';

export const GROUND_GENERATORS: Record<GroundKind, (c: CanvasRenderingContext2D, col: string) => void> = {
  grass: grassTexture,
  gravel: gravelTexture,
  paving: tileTexture,
  decking: deckingTexture,
  asphalt: asphaltTexture,
  plain: (c, col) => {
    c.fillStyle = col;
    c.fillRect(0, 0, SIZE, SIZE);
  },
};

export const GROUND_DEFAULTS: Record<GroundKind, { color: string; roughness: number }> = {
  grass: { color: '#5f7c3c', roughness: 0.95 },
  gravel: { color: '#d3cab8', roughness: 0.95 },
  paving: { color: '#c9c5bd', roughness: 0.7 },
  decking: { color: '#9c7a52', roughness: 0.75 },
  asphalt: { color: '#64625f', roughness: 0.9 },
  plain: { color: '#eceae4', roughness: 1 },
};

/**
 * Leaf canopy for procedural trees and hedges.
 *
 * This exists because photoreal scanned trees are unusable here: the smallest
 * one on Poly Haven is a 63MB download that still weighs 36MB after the same
 * quantize+webp pass every other model goes through — 28x over the per-model
 * budget, because the cost is leaf GEOMETRY and no texture setting touches it.
 * Low-poly game trees fit trivially but read as flat-shaded cartoons next to
 * photoreal furniture. So foliage is generated, like the ground and the roofs.
 *
 * A smooth green sphere reads as a balloon, so the whole job is breaking up the
 * silhouette and the shading: overlapping leaf clusters in varied greens, plus
 * dark gaps that suggest depth inside the canopy.
 */
export function foliageTexture(ctx: CanvasRenderingContext2D, color: string) {
  const rand = rng(29);
  ctx.fillStyle = shade(color, -22);
  ctx.fillRect(0, 0, SIZE, SIZE);

  // Clumps first (broad tonal masses), then individual leaves on top. Painting
  // leaves alone gives an even stipple that reads as noise, not foliage.
  for (let i = 0; i < 160; i++) {
    const x = rand() * SIZE;
    const y = rand() * SIZE;
    const r = 18 + rand() * 46;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const tone = shade(color, (rand() - 0.4) * 40);
    g.addColorStop(0, tone);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Leaves: short ellipses at random angles, in a wide tonal spread so the
  // canopy has both sunlit and shaded faces baked in.
  for (let i = 0; i < 2600; i++) {
    const x = rand() * SIZE;
    const y = rand() * SIZE;
    const a = rand() * Math.PI;
    const rx = 3 + rand() * 5;
    const ry = 1.6 + rand() * 2.6;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    ctx.fillStyle = shade(color, (rand() - 0.42) * 60);
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // A few deep gaps: without these the canopy looks like a solid painted shell.
  for (let i = 0; i < 40; i++) {
    const x = rand() * SIZE;
    const y = rand() * SIZE;
    const r = 5 + rand() * 14;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(0,0,0,${0.3 + rand() * 0.28})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Bark for procedural tree trunks — vertical fissures, not a brown cylinder. */
export function barkTexture(ctx: CanvasRenderingContext2D, color: string) {
  const rand = rng(41);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, SIZE, SIZE);
  for (let i = 0; i < 260; i++) {
    const x = rand() * SIZE;
    const w = 1 + rand() * 5;
    ctx.fillStyle = shade(color, (rand() - 0.5) * 46);
    ctx.beginPath();
    ctx.moveTo(x, 0);
    // Wander down the trunk so the fissures are not perfectly straight.
    let cx = x;
    for (let y = 0; y <= SIZE; y += 32) {
      cx += (rand() - 0.5) * 7;
      ctx.lineTo(cx, y);
    }
    for (let y = SIZE; y >= 0; y -= 32) {
      cx += (rand() - 0.5) * 3;
      ctx.lineTo(cx + w, y);
    }
    ctx.closePath();
    ctx.fill();
  }
}

/**
 * Roof coverings. Procedural for the same reason the lawn is: nothing bundled
 * reads as a roof (a floor tile stretched over a slope looks wrong at roof
 * scale), and photographic roof sets would add real APK weight for one feature.
 * Each generator draws a 1 m square patch; the mesh's UVs are in metres.
 */
export type RoofKind = 'tile' | 'shingle' | 'slate' | 'metal' | 'plain';

/** Staggered courses of overlapping units — the shared skeleton of tile/slate/shingle. */
function courses(
  ctx: CanvasRenderingContext2D,
  color: string,
  opts: { rows: number; cols: number; radius: number; jitter: number; seed: number },
) {
  const rand = rng(opts.seed);
  ctx.fillStyle = shade(color, -34);
  ctx.fillRect(0, 0, SIZE, SIZE);
  const h = SIZE / opts.rows;
  const w = SIZE / opts.cols;
  // Draw bottom-up so each course overlaps the one below, as real roofing does.
  // One course past each end, so the patch tiles without a seam: the top of
  // the first course is covered by the last course of the patch above it.
  for (let r = opts.rows; r >= -1; r--) {
    // Parity from the wrapped row, so the half-bond carries across the seam.
    const offset = ((r % opts.rows) + opts.rows) % 2 ? w / 2 : 0;
    for (let c = -1; c <= opts.cols; c++) {
      const x = c * w + offset;
      const y = r * h;
      // Each tile runs from lit at the top to shaded at its leading edge. A
      // flat fill left nothing but the per-tile colour scatter to see, which
      // from the garden read as blotches, not courses.
      const tone = (rand() - 0.5) * opts.jitter;
      const fill = ctx.createLinearGradient(0, y + h * 0.45, 0, y + h * 1.45);
      fill.addColorStop(0, shade(color, tone + 9));
      fill.addColorStop(1, shade(color, tone - 11));
      ctx.fillStyle = fill;
      ctx.beginPath();
      // roundRect is available everywhere this app runs (Chromium/WebView 99+).
      ctx.roundRect(x + 0.7, y + 0.7, w - 1.4, h * 1.45, opts.radius);
      ctx.fill();
      // Shadow under the leading edge: the line a course is recognised by.
      ctx.fillStyle = 'rgba(0,0,0,0.38)';
      ctx.fillRect(x + 0.7, y + h * 1.45 - 5, w - 1.4, 5);
    }
  }
}

/** Standing-seam metal: flat bays separated by raised ribs. */
function metalRoofTexture(ctx: CanvasRenderingContext2D, color: string) {
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, SIZE, SIZE);
  const bays = 6;
  const w = SIZE / bays;
  for (let i = 0; i <= bays; i++) {
    const x = i * w;
    const g = ctx.createLinearGradient(x - 5, 0, x + 5, 0);
    g.addColorStop(0, `rgba(0,0,0,0.28)`);
    g.addColorStop(0.5, shade(color, 42));
    g.addColorStop(1, `rgba(0,0,0,0.28)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - 5, 0, 10, SIZE);
  }
}

export const ROOF_GENERATORS: Record<RoofKind, (c: CanvasRenderingContext2D, col: string) => void> = {
  tile: (c, col) => courses(c, col, { rows: 4, cols: 4, radius: 5, jitter: 15, seed: 21 }),
  shingle: (c, col) => courses(c, col, { rows: 6, cols: 4, radius: 1, jitter: 34, seed: 44 }),
  slate: (c, col) => courses(c, col, { rows: 4, cols: 4, radius: 1, jitter: 13, seed: 12 }),
  metal: metalRoofTexture,
  plain: (c, col) => {
    c.fillStyle = col;
    c.fillRect(0, 0, SIZE, SIZE);
  },
};

export const ROOF_COVERINGS: { kind: RoofKind; name: string; color: string; scaleCm: number }[] = [
  { kind: 'tile', name: 'Clay Tile', color: '#b45f3c', scaleCm: 100 },
  { kind: 'tile', name: 'Grey Tile', color: '#6f7275', scaleCm: 100 },
  { kind: 'slate', name: 'Slate', color: '#4a4f55', scaleCm: 90 },
  { kind: 'shingle', name: 'Shingle', color: '#5d5348', scaleCm: 80 },
  { kind: 'shingle', name: 'Cedar Shake', color: '#8a6a48', scaleCm: 80 },
  { kind: 'metal', name: 'Standing Seam', color: '#8d9298', scaleCm: 150 },
];

export const GENERATORS: Record<FloorKind, (ctx: CanvasRenderingContext2D, color: string) => void> = {
  wood: woodTexture,
  tile: tileTexture,
  carpet: carpetTexture,
  concrete: concreteTexture,
  marble: marbleTexture,
};

const thumbCache = new Map<string, string>();

/** A small PNG data URL of the real material — for swatches in the UI. */
export function floorThumbnail(kind: FloorKind, color: string): string {
  const key = `${kind}:${color}`;
  const hit = thumbCache.get(key);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d')!;
  GENERATORS[kind](ctx, color);
  const url = canvas.toDataURL('image/png');
  thumbCache.set(key, url);
  return url;
}

/** Longest side of a resized user texture. Balances legibility vs. storage. */
const CUSTOM_MAX = 720;

/** Resize a user-supplied image to a storage-friendly JPEG data URL. */
export async function prepareTextureImage(
  file: Blob,
): Promise<{ src: string; naturalWidth: number; naturalHeight: number }> {
  const bitmap = await blobToImage(file);
  const scale = Math.min(1, CUSTOM_MAX / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(bitmap, 0, 0, w, h);
  // JPEG at 0.82 balances filesize against banding on smooth gradients.
  const src = canvas.toDataURL('image/jpeg', 0.82);
  return { src, naturalWidth: bitmap.width, naturalHeight: bitmap.height };
}

function blobToImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (e) => {
      URL.revokeObjectURL(url);
      reject(e);
    };
    img.src = url;
  });
}
