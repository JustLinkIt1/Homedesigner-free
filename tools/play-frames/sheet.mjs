// Contact sheet: node sheet.mjs <out.png> <cellWidth> <img...>  (for reviewing shots side by side)
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
const [out, w, ...imgs] = process.argv.slice(2);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: Number(w) * imgs.length + 8 * (imgs.length + 1), height: 2400 } });
await p.setContent(`<body style="margin:8px;background:#888;display:flex;gap:8px;align-items:flex-start">${imgs.map((f) => `<img style="width:${w}px;display:block" src="data:image/png;base64,${readFileSync(f).toString('base64')}">`).join('')}</body>`);
await p.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth));
const h = await p.evaluate(() => Math.max(...[...document.images].map((i) => i.getBoundingClientRect().bottom)) + 8);
await p.screenshot({ path: out, clip: { x: 0, y: 0, width: p.viewportSize().width, height: h } });
await b.close();
