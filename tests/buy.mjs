// buy.mjs [new] : what /buy/ and /upload-floor-plan-free/ say about the price. new = the worktree's two pages over the live site. Look only.
import { createRequire } from 'node:module'; import fs from 'node:fs';
const { chromium } = createRequire(process.env.PW_ROOT ?? 'C:/Projects/DeepBlue/squid-work/hd-exploded/package.json')('playwright');
const out = process.env.OUT ?? 'C:/Projects/DeepBlue/shared/research/hd-us-price-2026-12-28'; fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch();
for (const block of [false, true]) for (const w of [360, 1366]) {
  const c = await b.newContext({ viewport: { width: w, height: 800 }, locale: process.env.LOC ?? 'en-US' });
  await c.addInitScript(() => { navigator.sendBeacon = () => true; }); await c.route((u) => u.hostname.endsWith('workers.dev'), (r) => r.fulfill({ status: 202, headers: { 'access-control-allow-origin': '*' }, body: '{}' }));
  if (block) await c.route(/api\.revenuecat\.com/, (r) => r.abort());
  if (process.argv[2] === 'new') for (const p of ['buy', 'upload-floor-plan-free']) await c.route(`https://homedesignerapp.com/${p}/`, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: fs.readFileSync(`site/${p}/index.html`) }));
  const p = await c.newPage(); await p.goto('https://homedesignerapp.com/buy/', { waitUntil: 'load' }); await p.waitForTimeout(5000);
  console.log('BUY', w, block ? 'blocked' : 'normal', JSON.stringify(await p.evaluate(() => ({ plans: [...document.querySelectorAll('.plan')].map((e) => { const r = e.getBoundingClientRect(), q = e.querySelector('.plan-price'); return `${e.innerText.replace(/\s+/g, ' ')} [w${Math.round(r.width)} cut:${q.scrollWidth > q.clientWidth + 1} lines:${q.getClientRects().length} h${Math.round(q.getBoundingClientRect().height)}]`; }), btn: document.querySelector('#buy-cta')?.innerText, wide: document.documentElement.scrollWidth - innerWidth }))));
  await p.locator('.plan').first().scrollIntoViewIfNeeded(); await p.screenshot({ path: `${out}/${process.env.TAG ?? ''}buy-${w}${block ? '-blocked' : ''}.png` });
  if (!block) { await p.goto('https://homedesignerapp.com/upload-floor-plan-free/', { waitUntil: 'load' }); const l = p.getByText('one payment of €5.99').first(); console.log('UPLOAD', w, (await l.innerText()).slice(0, 170), 'wide', await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)); await l.scrollIntoViewIfNeeded(); await p.screenshot({ path: `${out}/${process.env.TAG ?? ''}upload-${w}.png` }); }
  await c.close(); }
await b.close();
