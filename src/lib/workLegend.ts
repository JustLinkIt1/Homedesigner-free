// The key under a plan with marked walls: what the two colours mean, in the app's
// language. Drawn onto the picture, so it is there wherever the picture goes.
import { t } from './i18n';
import { WORK_COLOR, WORK_LABEL } from './wallWork';

/** The picture with a strip under it. Its scale does not change, only its height. `blank`: the
 *  same strip without the key, so that before and after are printed at the scale of the marked plan. */
export async function withWorkLegend(url: string, blank = false): Promise<string> {
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('legend: image decode failed'));
    img.src = url;
  });
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return url;
  const entries = (['remove', 'new', 'keep'] as const).map((k) => ({ k, text: t(WORK_LABEL[k]) }));
  let fs = Math.max(14, Math.round(Math.min(img.width, img.height) * 0.026));
  const width = () => { ctx.font = `600 ${fs}px 'Plus Jakarta Sans', system-ui, sans-serif`; return entries.reduce((sum, e) => sum + fs * 4.6 + ctx.measureText(e.text).width, 0); };
  while (width() > img.width * 0.94 && fs > 9) fs--;
  const total = width(), strip = Math.round(fs * 2.8);
  canvas.width = img.width;
  canvas.height = img.height + strip;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0);
  ctx.font = `600 ${fs}px 'Plus Jakarta Sans', system-ui, sans-serif`;
  ctx.textBaseline = 'middle';
  let x = (canvas.width - total) / 2;
  const y = img.height + strip * 0.42, h = fs * 0.72;
  for (const { k, text } of blank ? [] : entries) {
    const w = fs * 2.4;
    ctx.lineWidth = Math.max(1.5, fs * 0.1);
    if (k === 'remove') {
      ctx.fillStyle = `${WORK_COLOR.remove}59`;
      ctx.fillRect(x, y - h / 2, w, h);
      ctx.setLineDash([fs * 0.42, fs * 0.26]);
      ctx.strokeStyle = '#a16207';
      ctx.strokeRect(x, y - h / 2, w, h);
      ctx.setLineDash([]);
    } else {
      ctx.fillStyle = k === 'new' ? WORK_COLOR.new : '#2b2f36';
      ctx.fillRect(x, y - h / 2, w, h);
    }
    ctx.fillStyle = '#1f2328';
    ctx.fillText(text, x + w + fs * 0.5, y + fs * 0.05);
    x += fs * 4.6 + ctx.measureText(text).width;
  }
  return canvas.toDataURL('image/png');
}
