// node back.mjs <dist on> <dist off> <browser>: one visitor's stored plan, first with the release, then after the way back
import * as pw from 'playwright';
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
const [on, off, engine] = process.argv.slice(2); let dist = on;
const T = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.pdf': 'application/pdf', '.wasm': 'application/wasm', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };
const server = createServer((q, a) => { let p = join(dist, decodeURIComponent(new URL(q.url, 'http://x').pathname)); if (existsSync(p) && statSync(p).isDirectory()) p = join(p, 'index.html'); if (!existsSync(p)) { a.writeHead(404); a.end(); return; } a.writeHead(200, { 'content-type': T[extname(p)] ?? 'application/octet-stream', 'cache-control': 'no-store' }); a.end(readFileSync(p)); }).listen(0);
const base = `http://localhost:${server.address().port}/?tab=projects`;
let bad = 0; const check = (n, ok, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  [way back ${engine}] ${n}${ok ? '' : ` -- ${x}`}`); if (!ok) bad++; };
const b = await pw[engine].launch(); const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-US', reducedMotion: 'reduce' });
await ctx.route((u) => u.hostname !== 'localhost', (r) => r.abort());
await ctx.addInitScript(() => { localStorage.setItem('homedesigner.tour.v1', 'done'); localStorage.setItem('hd-intro-first-played', '1'); localStorage.setItem('homedesigner.seen3d.v1', '1'); });
const errs = []; let p; const tab = async () => { await p?.close(); p = await ctx.newPage(); p.on('pageerror', (e) => errs.push(String(e).slice(0, 200))); await p.goto(base, { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => document.querySelectorAll('button').length > 5, null, { timeout: 60000 }); await p.waitForTimeout(2500); };
const body = () => p.evaluate(() => document.body.innerText), key = (k) => p.evaluate((x) => localStorage.getItem(x), k);
const click = (t) => p.evaluate((x) => { const e = [...document.querySelectorAll('button')].find((y) => y.textContent.includes(x) && y.offsetParent !== null); e?.click(); return !!e; }, t);
try {
  await tab(); await click('Import a 2D plan'); await p.locator('.dropzone').waitFor(); await p.waitForTimeout(500);
  await p.locator('input[type=file]').first().setInputFiles({ name: 'myplan.pdf', mimeType: 'application/pdf', buffer: readFileSync(join(on, 'sample-floor-plan.pdf')) });
  await p.waitForFunction(() => /Trace \d+ walls/.test(document.querySelector('.modal-foot')?.innerText ?? ''), null, { timeout: 60000 });
  await p.locator('.modal-foot .btn.primary').click(); await p.locator('.pro-upsell .pro-later').click({ timeout: 20000 }); await p.waitForTimeout(1500);
  const held = JSON.parse(await key('homedesigner.heldPlans.v1')), id = Object.keys(held)[0], walls = JSON.parse(await key(`homedesigner.project.${id}`)).walls.length;
  await p.evaluate(() => { const k = 'homedesigner.heldPlans.v1', h = JSON.parse(localStorage.getItem(k)); for (const i in h) { h[i].at -= 864e5; h[i].last -= 864e5; } localStorage.setItem(k, JSON.stringify(h)); });
  await tab(); check('with the release: the plan of an earlier visit is locked', /locked, not lost/.test(await body()));
  dist = off; await tab(); const txt = await body();
  check('after the way back: nothing says locked, not saved or needs Pro to open', !/locked, not lost|Needs Pro to open|Not saved/.test(txt), txt.slice(0, 300));
  check('its note is gone, the import time waits for the account', (await key('homedesigner.heldPlans.v1')) === null && id in JSON.parse((await key('homedesigner.keptPlans.v1')) ?? '{}'));
  await click('Continue'); await p.locator('.stage-wrap').waitFor({ timeout: 20000 }); await p.waitForTimeout(2500);
  check('the plan opens, whole, with no Pro screen', !(await p.locator('.pro-upsell').count()) && JSON.parse(await key(`homedesigner.project.${id}`)).walls.length === walls && walls > 0, String(walls));
  check('no page errors', !errs.length, errs.join(' ; '));
} catch (e) { bad++; console.log('FATAL', String(e).slice(0, 400)); }
await b.close(); server.close(); process.exit(bad ? 1 : 0);
