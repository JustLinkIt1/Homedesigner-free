// Render a PDF page or an image file into a canvas so we can both
// display it as a tracing background and run wall detection on its pixels.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
// The legacy build: the plain one calls Promise.withResolvers, which web views and
// browsers older than Chrome 119 lack, so there every PDF failed (emulator, 26 Dec).
// Vite resolves this to a hashed URL for the worker bundle.
import PdfWorker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = PdfWorker;

export interface RenderedPlan {
  /** Data URL for display and the saved background: PNG for a PDF page, JPEG
   *  within MAX_BACKGROUND_CHARS for a photo (it may have fewer pixels than
   *  width x height; it is always shown at width x height). */
  src: string;
  /** Pixels for analysis. */
  imageData: ImageData;
  width: number;
  height: number;
  /** PDF only: total pages in the document. */
  pageCount?: number;
}

import { fitWithin } from './imageSize';
import { canvasJpegEncoder, encodeWithinBudget, isPdfSource } from './backgroundBudget';

// Moved to imageSize.ts (no pdfjs) so the photo straightener can share the cap.
export { MAX_TRACE_SIDE, fitWithin } from './imageSize';

/** iPhone photo format, by MIME type or extension. Chrome/Android cannot decode it. */
export function isHeic(file: { name: string; type: string }): boolean {
  return /^image\/hei[cf]$/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
}

/** `photo`: an image file (saved as size-capped JPEG); otherwise a PDF page
 *  render (saved as PNG). Tracing always uses the full canvas pixels. */
function canvasToResult(canvas: HTMLCanvasElement, pageCount?: number, photo = false): RenderedPlan {
  const ctx = canvas.getContext('2d')!;
  return {
    src: photo
      ? encodeWithinBudget(canvas.width, canvas.height, canvasJpegEncoder(canvas)).dataUrl
      : canvas.toDataURL('image/png'),
    imageData: ctx.getImageData(0, 0, canvas.width, canvas.height),
    width: canvas.width,
    height: canvas.height,
    ...(pageCount ? { pageCount } : {}),
  };
}

export async function renderPdf(file: File, pageNumber = 1, targetWidth = 2000): Promise<RenderedPlan> {
  const buf = await file.arrayBuffer();
  const doc = await pdfjs.getDocument({ data: buf }).promise;
  const pageCount = doc.numPages;
  const page = await doc.getPage(Math.min(Math.max(1, Math.round(pageNumber)), pageCount));
  const base = page.getViewport({ scale: 1 });
  const scale = Math.min(4, Math.max(1, targetWidth / base.width));
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const ctx = canvas.getContext('2d')!;
  // White backdrop so transparent PDFs binarize correctly.
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport }).promise;
  return canvasToResult(canvas, pageCount);
}

export async function renderImage(file: File): Promise<RenderedPlan> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = reject;
      im.src = url;
    });
    const canvas = document.createElement('canvas');
    const size = fitWithin(img.naturalWidth, img.naturalHeight);
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvasToResult(canvas, undefined, true);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const isPdfFile = (file: File) => isPdfSource(file);

export async function renderPlanFile(file: File, pageNumber = 1): Promise<RenderedPlan> {
  return isPdfFile(file) ? renderPdf(file, pageNumber) : renderImage(file);
}
