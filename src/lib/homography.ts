// Perspective correction for a photographed plan ("straighten"). A phone photo
// taken at an angle is keystoned: x and y stretch differently and parallel walls
// converge. The user marks the four corners of a known rectangle (a room, the
// sheet) and its real width and length; we map that quad onto a true rectangle
// so one uniform cm-per-px scale is right along both axes again.
//
// Pure maths and a pure pixel warp (no DOM, testable in Node), plus one thin
// browser helper at the bottom that does the canvas I/O.
import { MAX_TRACE_SIDE } from './imageSize';
import { canvasJpegEncoder, encodeWithinBudget } from './backgroundBudget';

export interface Pt {
  x: number;
  y: number;
}

/** 3x3 homography, row-major, h[8] = 1. */
export type Homography = number[];

/** Twice the signed area of triangle abc. */
const cross = (a: Pt, b: Pt, c: Pt): number => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);

/** True when any three of the four points are (nearly) on one line, or a point
 *  is repeated: no unique homography exists then. Tolerance is relative to the
 *  quad's own size, so it works for px and cm alike. */
function degenerateQuad(q: Pt[]): boolean {
  if (q.length !== 4 || q.some((p) => !p || !Number.isFinite(p.x) || !Number.isFinite(p.y))) return true;
  let span = 0;
  for (const a of q) for (const b of q) span = Math.max(span, Math.hypot(a.x - b.x, a.y - b.y));
  if (!(span > 0)) return true;
  const eps = span * span * 1e-9;
  for (let i = 0; i < 4; i++) {
    const [a, b, c] = [q[(i + 1) % 4], q[(i + 2) % 4], q[(i + 3) % 4]];
    if (Math.abs(cross(a, b, c)) <= eps) return true;
  }
  return false;
}

/** Homography H with H·src[i] ~ dst[i] for the four point pairs. Solves the
 *  8x8 linear system (h33 = 1) by Gaussian elimination with partial pivoting.
 *  Throws on degenerate input (repeated or collinear points). */
export function solveHomography(src: Pt[], dst: Pt[]): Homography {
  if (degenerateQuad(src) || degenerateQuad(dst)) throw new Error('Degenerate quad: points repeated or collinear');
  // Rows of [A | b].
  const m: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i];
    const { x: u, y: v } = dst[i];
    m.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    m.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }
  const n = 8;
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(m[r][col]) > Math.abs(m[piv][col])) piv = r;
    if (Math.abs(m[piv][col]) < 1e-12) throw new Error('Degenerate quad: singular system');
    if (piv !== col) [m[piv], m[col]] = [m[col], m[piv]];
    const p = m[col][col];
    for (let r = col + 1; r < n; r++) {
      const f = m[r][col] / p;
      if (f === 0) continue;
      for (let c = col; c <= n; c++) m[r][c] -= f * m[col][c];
    }
  }
  const h = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = m[r][n];
    for (let c = r + 1; c < n; c++) s -= m[r][c] * h[c];
    h[r] = s / m[r][r];
  }
  if (h.some((v) => !Number.isFinite(v))) throw new Error('Degenerate quad: no finite solution');
  return [...h, 1];
}

export function applyHomography(H: Homography, p: Pt): Pt {
  const w = H[6] * p.x + H[7] * p.y + H[8];
  return {
    x: (H[0] * p.x + H[1] * p.y + H[2]) / w,
    y: (H[3] * p.x + H[4] * p.y + H[5]) / w,
  };
}

/** Inverse homography (adjugate / determinant), normalised so h33 = 1 where
 *  possible. Throws when H is singular. */
export function invertHomography(H: Homography): Homography {
  const [a, b, c, d, e, f, g, h, i] = H;
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  const scale = Math.max(...H.map(Math.abs));
  if (!Number.isFinite(det) || Math.abs(det) <= 1e-15 * scale * scale * scale) throw new Error('Singular homography');
  const inv = [
    A, -(b * i - c * h), b * f - c * e,
    B, a * i - c * g, -(a * f - c * d),
    C, -(a * h - b * g), a * e - b * d,
  ].map((v) => v / det);
  const k = Math.abs(inv[8]) > 1e-12 ? inv[8] : 1;
  return inv.map((v) => v / k);
}

/** Pixel size for the straightened image of a widthCm x lengthCm rectangle.
 *  Keeps the real aspect ratio, longest side <= maxSidePx, and at most
 *  maxPixels pixels in total (pass the original image's pixel count so the
 *  warped image is never bigger than what was imported). `cmPerPx` is the one
 *  uniform scale of the result. */
export function rectifiedSize(
  widthCm: number,
  lengthCm: number,
  maxSidePx: number = MAX_TRACE_SIDE,
  maxPixels: number = Infinity,
): { w: number; h: number; cmPerPx: number } {
  if (!(widthCm > 0) || !(lengthCm > 0) || !(maxSidePx >= 1) || !(maxPixels >= 1)) {
    throw new Error('rectifiedSize: sizes must be positive');
  }
  // px per cm: the tighter of the side cap and the pixel-count cap.
  const k = Math.min(maxSidePx / Math.max(widthCm, lengthCm), Math.sqrt(maxPixels / (widthCm * lengthCm)));
  const w = Math.max(1, Math.floor(widthCm * k + 1e-9));
  const h = Math.max(1, Math.floor(lengthCm * k + 1e-9));
  // Flooring makes each axis a fraction of a px short; average the two so the
  // plan's width and length are both within half a px of the real sizes.
  const cmPerPx = (widthCm / w + lengthCm / h) / 2;
  return { w, h, cmPerPx };
}

export interface RgbaImage {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** Warp the quad `corners` (TL, TR, BR, BL in source px) of an RGBA image onto
 *  an outW x outH rectangle. Inverse mapping: every output pixel centre is
 *  mapped back into the source and sampled bilinearly (edges clamped). */
export function warpToRect(src: RgbaImage, corners: Pt[], outW: number, outH: number): Uint8ClampedArray {
  const W = Math.max(1, Math.round(outW));
  const Hh = Math.max(1, Math.round(outH));
  const rect: Pt[] = [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: Hh }, { x: 0, y: Hh }];
  const H = solveHomography(rect, corners);
  const out = new Uint8ClampedArray(W * Hh * 4);
  const { data, width: sw, height: sh } = src;
  const maxX = sw - 1;
  const maxY = sh - 1;
  for (let y = 0; y < Hh; y++) {
    const py = y + 0.5;
    for (let x = 0; x < W; x++) {
      const px = x + 0.5;
      const wq = H[6] * px + H[7] * py + H[8];
      // Source pixel centres sit at integer + 0.5.
      let sx = (H[0] * px + H[1] * py + H[2]) / wq - 0.5;
      let sy = (H[3] * px + H[4] * py + H[5]) / wq - 0.5;
      sx = sx < 0 ? 0 : sx > maxX ? maxX : sx;
      sy = sy < 0 ? 0 : sy > maxY ? maxY : sy;
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const x1 = x0 < maxX ? x0 + 1 : x0;
      const y1 = y0 < maxY ? y0 + 1 : y0;
      const fx = sx - x0;
      const fy = sy - y0;
      const i00 = (y0 * sw + x0) * 4;
      const i10 = (y0 * sw + x1) * 4;
      const i01 = (y1 * sw + x0) * 4;
      const i11 = (y1 * sw + x1) * 4;
      const o = (y * W + x) * 4;
      for (let ch = 0; ch < 4; ch++) {
        const top = data[i00 + ch] + (data[i10 + ch] - data[i00 + ch]) * fx;
        const bot = data[i01 + ch] + (data[i11 + ch] - data[i01 + ch]) * fx;
        out[o + ch] = top + (bot - top) * fy + 0.5;
      }
    }
  }
  return out;
}

/** Straightened plans are photos: saved as JPEG within the background budget. */
export const STRAIGHTEN_IMAGE_TYPE = 'image/jpeg';

/** Browser only: straighten a plan image. Loads `srcDataUrl`, warps the quad
 *  `corners` (TL, TR, BR, BL) to a widthCm x lengthCm rectangle no larger than
 *  the original image, and returns what `straightenBackground` needs: the new
 *  data URL (JPEG within MAX_BACKGROUND_CHARS), its display size in px and cm
 *  per px.
 *
 *  `corners` are in the background's px (BackgroundPlan.imgWidth x imgHeight).
 *  A budget-capped photo may decode to fewer pixels than that; pass `logical`
 *  (the plan's imgWidth/imgHeight) and the corners are mapped onto the decoded
 *  pixels. Omitted = the decoded size. */
export async function warpImageDataUrl(
  srcDataUrl: string,
  corners: Pt[],
  widthCm: number,
  lengthCm: number,
  logical?: { width: number; height: number },
): Promise<{ src: string; imgWidth: number; imgHeight: number; scale: number }> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve(im);
    im.onerror = () => reject(new Error('Could not load the plan image'));
    im.src = srcDataUrl;
  });
  const sw = img.naturalWidth;
  const sh = img.naturalHeight;
  const kx = logical && logical.width > 0 ? sw / logical.width : 1;
  const ky = logical && logical.height > 0 ? sh / logical.height : 1;
  const px = corners.map((p) => ({ x: p.x * kx, y: p.y * ky }));
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = sw;
  srcCanvas.height = sh;
  const sctx = srcCanvas.getContext('2d')!;
  sctx.drawImage(img, 0, 0);
  const pixels = sctx.getImageData(0, 0, sw, sh);
  const { w, h, cmPerPx } = rectifiedSize(widthCm, lengthCm, MAX_TRACE_SIDE, sw * sh);
  const warped = warpToRect({ data: pixels.data, width: sw, height: sh }, px, w, h);
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const octx = out.getContext('2d')!;
  octx.putImageData(new ImageData(warped as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0);
  // Display size stays w x h (so cmPerPx holds); the JPEG may have fewer px.
  const enc = encodeWithinBudget(w, h, canvasJpegEncoder(out));
  return { src: enc.dataUrl, imgWidth: w, imgHeight: h, scale: cmPerPx };
}
