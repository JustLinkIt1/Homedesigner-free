// Size caps for imported plan images. Kept free of pdfjs so pure modules
// (and Node tests) can use them.

/** Longest side we will trace. A 12 MP phone photo is 4000+ px and the tracer's
 *  cost grows with pixel count; every size the dialog uses afterwards (scale
 *  slider, cm/px, preview overlay, background) comes from the RENDERED width and
 *  height, so downscaling here keeps them all consistent. */
export const MAX_TRACE_SIDE = 4000;

/** Size to draw an image at so its longer side is at most `max`, aspect kept. */
export function fitWithin(width: number, height: number, max = MAX_TRACE_SIDE): { width: number; height: number } {
  const longer = Math.max(width, height);
  if (longer <= max) return { width, height };
  const k = max / longer;
  return {
    width: Math.max(1, Math.round(width * k)),
    height: Math.max(1, Math.round(height * k)),
  };
}
