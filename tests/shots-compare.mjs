// Pixel compare of before-*.png against after-*.png in one folder.
// usage: node shots-compare.mjs <dir>   Prints differing pixel counts; writes diff-<name>.png when they differ.
import { chromium } from 'playwright';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
// optional: <prefixA> <prefixB> <diffPrefix> to compare any two shot sets (default before/after/diff).
const dir = process.argv[2];
const [PA = 'before', PB = 'after', PD = 'diff'] = process.argv.slice(3);
const browser = await chromium.launch();
const page = await browser.newPage();
for (const f of readdirSync(dir).filter((f) => f.startsWith(PA + '-') && f.endsWith('.png')).sort()) {
  const name = f.slice(PA.length + 1, -4);
  let b;
  try { b = readFileSync(join(dir, PB + '-' + name + '.png')).toString('base64'); } catch { console.log('compare', PA, PB, name, 'NO AFTER'); continue; }
  const a = readFileSync(join(dir, f)).toString('base64');
  const r = await page.evaluate(async ([a, b]) => {
    const load = (d) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = 'data:image/png;base64,' + d; });
    const [ia, ib] = [await load(a), await load(b)];
    if (ia.width !== ib.width || ia.height !== ib.height) return { size: [ia.width, ia.height, ib.width, ib.height] };
    const px = (i) => { const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d'); x.drawImage(i, 0, 0); return x.getImageData(0, 0, i.width, i.height); };
    const da = px(ia), db = px(ib); let any = 0, big = 0, max = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    const out = new ImageData(ia.width, ia.height);
    for (let p = 0; p < da.data.length; p += 4) {
      const d = Math.max(Math.abs(da.data[p] - db.data[p]), Math.abs(da.data[p + 1] - db.data[p + 1]), Math.abs(da.data[p + 2] - db.data[p + 2]));
      const g = (db.data[p] + db.data[p + 1] + db.data[p + 2]) / 6 + 120;
      out.data[p] = g; out.data[p + 1] = g; out.data[p + 2] = g; out.data[p + 3] = 255;
      if (d > 0) {
        any++; if (d > max) max = d; if (d > 8) big++; out.data[p] = 255; out.data[p + 1] = 0; out.data[p + 2] = 0;
        const i = p / 4, x = i % ia.width, y = (i / ia.width) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
    const c = document.createElement('canvas'); c.width = ia.width; c.height = ia.height; c.getContext('2d').putImageData(out, 0, 0);
    return { total: ia.width * ia.height, any, big, max, box: any ? [x0, y0, x1, y1] : null, png: any ? c.toDataURL('image/png').split(',')[1] : null };
  }, [a, b]);
  if (r.png) writeFileSync(join(dir, PD + '-' + name + '.png'), Buffer.from(r.png, 'base64'));
  delete r.png;
  console.log('compare', PA, PB, name, JSON.stringify(r));
}
await browser.close();
