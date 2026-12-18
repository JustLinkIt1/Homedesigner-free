// cropview: node cropview.mjs <in.png> <out.png> x y w h scale  (enlarge a region for inspection)
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
const [f, out, x, y, w, h, s] = process.argv.slice(2);
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: w * s, height: h * s } });
await p.setContent(`<body style="margin:0;overflow:hidden"><img style="position:absolute;left:${-x * s}px;top:${-y * s}px;transform-origin:0 0;transform:scale(${s});image-rendering:pixelated" src="data:image/png;base64,${readFileSync(f).toString('base64')}"></body>`);
await p.waitForFunction(() => document.images[0].complete);
await p.screenshot({ path: out }); await b.close();
