// Size budget for raster plan backgrounds (1.22.61). A background is stored as
// a data URL inside the project JSON, twice (top level + floorGeom), and the
// project autosaves to localStorage (~5M chars per site) and syncs (12M cap).
// A 4000x3000 phone photo as PNG is 25-30M chars, so photos are saved as JPEG
// within MAX_BACKGROUND_CHARS. PDF renders (line drawings, where PNG is small
// and JPEG smears the lines) stay PNG.
//
// Pure apart from `canvasJpegEncoder`, which only touches the DOM when called,
// so Node tests can run `encodeWithinBudget` with a fake encoder.

/** Largest data URL (characters) we store for one photo background. */
export const MAX_BACKGROUND_CHARS = 1_500_000;
/** Longest side, in px, of a stored photo background. */
export const MAX_PHOTO_SIDE = 3000;
/** JPEG qualities tried in order before the image is made smaller. */
export const PHOTO_QUALITIES = [0.85, 0.75, 0.6] as const;
/** Each downscale step multiplies both sides by this. */
export const DOWNSCALE_STEP = 0.85;
/** Never shrink below this longest side; the result is returned as is then. */
const MIN_SIDE = 64;

/** Encodes the source image at width x height px with JPEG `quality` and
 *  returns the data URL. */
export type BackgroundEncoder = (width: number, height: number, quality: number) => string;

export interface EncodedBackground {
  dataUrl: string;
  /** Pixel size of the encoded image (may be smaller than the source). */
  width: number;
  height: number;
  quality: number;
  /** False only if even MIN_SIDE px did not fit (never for real images). */
  withinBudget: boolean;
}

/** Encode within budget: longest side <= maxSide; qualities 0.85 -> 0.6 at that
 *  size, the first that fits wins; if none fits, keep the lowest quality and
 *  shrink by DOWNSCALE_STEP per step until it fits. */
export function encodeWithinBudget(
  srcWidth: number,
  srcHeight: number,
  encode: BackgroundEncoder,
  opts: { maxChars?: number; maxSide?: number; qualities?: readonly number[]; step?: number } = {},
): EncodedBackground {
  const maxChars = opts.maxChars ?? MAX_BACKGROUND_CHARS;
  const maxSide = opts.maxSide ?? MAX_PHOTO_SIDE;
  const qualities = opts.qualities?.length ? opts.qualities : PHOTO_QUALITIES;
  const step = opts.step ?? DOWNSCALE_STEP;
  if (!(srcWidth >= 1) || !(srcHeight >= 1)) throw new Error('encodeWithinBudget: empty image');
  const k0 = Math.min(1, maxSide / Math.max(srcWidth, srcHeight));
  const sizeAt = (k: number) => ({
    width: Math.max(1, Math.floor(srcWidth * k)),
    height: Math.max(1, Math.floor(srcHeight * k)),
  });
  let { width, height } = sizeAt(k0);
  let dataUrl = '';
  let quality = qualities[0];
  for (const q of qualities) {
    quality = q;
    dataUrl = encode(width, height, q);
    if (dataUrl.length <= maxChars) return { dataUrl, width, height, quality, withinBudget: true };
  }
  let k = k0;
  while (Math.max(width, height) > MIN_SIDE) {
    k *= step;
    ({ width, height } = sizeAt(k));
    dataUrl = encode(width, height, quality);
    if (dataUrl.length <= maxChars) return { dataUrl, width, height, quality, withinBudget: true };
  }
  return { dataUrl, width, height, quality, withinBudget: false };
}

/** The "is this a photo" decision: an image file is a photo (saved as JPEG);
 *  a PDF page render is a drawing (kept PNG). By source type, not content. */
export function isPdfSource(file: { name: string; type: string }): boolean {
  return file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
}
export function backgroundFormatFor(file: { name: string; type: string }): 'jpeg' | 'png' {
  return isPdfSource(file) ? 'png' : 'jpeg';
}

/** Browser only: an encoder that redraws `source` (a canvas or loaded image)
 *  at the asked size on white (JPEG has no alpha) and returns a JPEG data URL. */
export function canvasJpegEncoder(source: CanvasImageSource & { width: number; height: number }): BackgroundEncoder {
  let canvas: HTMLCanvasElement | null = null;
  return (width, height, quality) => {
    // Full size from a canvas: encode it directly, no copy.
    if (source instanceof HTMLCanvasElement && width === source.width && height === source.height) {
      return source.toDataURL('image/jpeg', quality);
    }
    if (!canvas) canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(source, 0, 0, width, height);
    return canvas.toDataURL('image/jpeg', quality);
  };
}
