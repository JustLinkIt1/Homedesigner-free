// rowscan: print per-row "warm" pixel counts in a region of a PNG (to find a glow's lower edge)
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
const [f, y0, y1] = process.argv.slice(2);
const b = await chromium.launch(); const p = await b.newPage();
const r = await p.evaluate(async ({ src, y0, y1 }) => {
  const bmp = await createImageBitmap(await (await fetch(src)).blob());
  const c = new OffscreenCanvas(bmp.width, bmp.height); const g = c.getContext('2d'); g.drawImage(bmp, 0, 0);
  const out = [];
  for (let y = y0; y <= y1; y += 2) { const d = g.getImageData(0, y, bmp.width, 1).data; let warm = 0, pill = 0;
    for (let x = 0; x < bmp.width; x++) { const R = d[x*4], G = d[x*4+1], B = d[x*4+2]; if (x > 650 && R > B + 14 && R > 40) warm++; if (x > 200 && x < 700 && B > 180 && R < 120) pill++; }
    out.push(`${y}:${warm}/${pill}`); }
  return out.join(' ');
}, { src: 'data:image/png;base64,' + readFileSync(f).toString('base64'), y0: +y0, y1: +y1 });
console.log(r); await b.close();
