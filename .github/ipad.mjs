// ipad.mjs <engine> <w> <h> : LIVE site, new signed-out visitor: own PDF, Trace, 10 changes, the "10 changes" screen, Buy. Never pays, never types card data.
// Our server is answered here, so nothing is counted. RevenueCat and Stripe are real (one empty customer per run).
import { createRequire } from 'node:module'; import fs from 'node:fs'; import path from 'node:path';
const pw = createRequire(process.env.PW_ROOT ?? 'C:/Projects/DeepBlue/squid-work/hd-12315/package.json')('playwright');
const [,, eng, W, H] = process.argv, w = +W, h = +H, phone = w < 600, out = process.env.OUT ?? 'C:/Projects/DeepBlue/squid-work/_tmp/il/shots', tag = `${eng}-${w}x${h}`; fs.mkdirSync(out, { recursive: true });
const UA = phone ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1' : 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15';
const b = await pw[eng].launch(), ctx = await b.newContext({ viewport: { width: w, height: h }, userAgent: UA, hasTouch: true, isMobile: true, deviceScaleFactor: 2, locale: 'de-AT' });
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, steps = []; const T0 = Date.now(), el = () => ((Date.now() - T0) / 1000).toFixed(1);
await ctx.route((u) => u.hostname.endsWith('workers.dev'), (r) => { const q = r.request(); try { if (/events/.test(q.url())) for (const e of JSON.parse(q.postData()).events) if (/^pro_|import_edits/.test(e.event)) steps.push(`${e.event}:${e.detail}`); } catch { /* */ } return r.fulfill({ status: q.method() === 'OPTIONS' ? 204 : /events/.test(q.url()) ? 202 : 503, headers: cors, body: '{}' }); });
await ctx.addInitScript(() => { if (location.hostname !== 'homedesignerapp.com') return; for (const k of ['homedesigner.tour.v1', 'hd-intro-first-played', 'homedesigner.seen3d.v1']) localStorage.setItem(k, k.includes('tour') ? 'done' : '1'); localStorage.setItem('homedesigner.tips.v1', 'dismissed'); navigator.sendBeacon = () => true; });
const p = await ctx.newPage(); p.setDefaultTimeout(45000); const errs = [], bad = [], log = (...a) => console.log(tag, el(), ...a);
p.on('pageerror', (e) => errs.push('PAGE ' + String(e).slice(0, 200))); p.on('crash', () => log('PAGE CRASHED')); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 160)); });
p.on('requestfailed', (r) => { if (!r.url().includes('workers.dev')) bad.push(`${r.failure()?.errorText} ${r.url().slice(0, 90)}`); });
const shot = (n) => p.screenshot({ path: path.join(out, `${tag}-${n}.png`) }).catch((e) => log('shot', String(e).slice(0, 80)));
let ok = false; const TILES = process.env.TILES ?? '.mms-swatch:visible, .swatch:visible';
try {
  await p.goto('https://homedesignerapp.com/app/?tab=projects', { waitUntil: 'domcontentloaded', timeout: 90000 });
  await p.locator('.ps-hero-new').tap(); await p.locator('.import-btn').first().waitFor(); await p.locator('.import-btn').first().tap(); await p.locator('.modal-body .dropzone').waitFor();
  const pdf = await p.evaluate(async () => Array.from(new Uint8Array(await (await fetch('./sample-floor-plan.pdf')).arrayBuffer())));
  await p.locator('input[type=file][accept*=pdf]').first().setInputFiles({ name: 'plan.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf) });
  await p.waitForFunction(() => /\d/.test(document.querySelector('.import-foot .btn.primary')?.textContent ?? ''), null, { timeout: 90000 }); await p.locator('.import-foot .btn.primary').tap(); log('traced'); await p.waitForTimeout(6000);
  await p.keyboard.press('Escape'); await p.waitForTimeout(1500); await shot('1-plan');
  // A tap on the plan picks something; Ctrl+D makes a copy of it: one change each, more than half a second apart.
  const box = await p.locator('.konvajs-content').first().boundingBox(), up = () => p.locator('.pro-upsell').isVisible();
  const n = () => p.evaluate(() => JSON.parse(sessionStorage.getItem('hd.importEdits.count') || 'null')?.n ?? null); log('changes at the start', await n());
  // A tap on a room, then another floor from the row that opens: one change each, as a person would.
  let tiles = p.locator(TILES); for (const [fx, fy] of [[0.35, 0.5], [0.4, 0.45], [0.35, 0.6], [0.6, 0.4]]) { await p.touchscreen.tap(box.x + box.width * fx, box.y + box.height * fy); await p.waitForTimeout(900); if (await tiles.first().isVisible().catch(() => false)) break; }
  if (await p.locator('.mms-swatch').first().isVisible().catch(() => false)) tiles = p.locator('.mms-swatch');
  log('floors to choose', await tiles.count()); await shot('1b-room');
  for (let i = 0; i < 24 && !(await up()); i++) { await tiles.nth(1 + (i % 2)).tap({ timeout: 5000 }).catch((e) => log('tile', String(e).slice(0, 80))); await p.waitForTimeout(900); } log('changes', await n());
  await p.locator('.pro-upsell').waitFor({ timeout: 8000 }); await p.waitForTimeout(1500); log('PRO SCREEN opened by itself:', (await p.locator('.pro-upsell').innerText()).replace(/\s+/g, ' ').slice(0, 160)); await shot('2-pro');
  await p.locator('.pro-continue').tap(); const t1 = Date.now(), since = () => ((Date.now() - t1) / 1000).toFixed(1); let box1 = null, card = null;
  for (let i = 0; i < 260 && !card; i++) { if (!box1 && await p.locator('.rcb-ui-container').count()) box1 = since();
    for (const f of p.frames()) if (/stripe/.test(f.url()) && await f.locator('input[name="number"]').first().isVisible().catch(() => false)) card = since(); if (!card) await p.waitForTimeout(250); }
  log('FORM window after', box1, 's | card number visible after', card ?? 'NEVER', 's'); await p.waitForTimeout(2500); await shot('3-form');
  const pay = p.locator('[data-testid="PayButton"]'); await pay.scrollIntoViewIfNeeded().catch(() => {}); await p.waitForTimeout(500); const r = await pay.boundingBox().catch(() => null); log('PAY BUTTON', JSON.stringify(r), (await pay.innerText().catch(() => '?')).trim(), 'inside the screen:', !!r && r.y >= 0 && r.y + r.height <= h && r.x >= 0 && r.x + r.width <= w); await shot('4-pay');
  log('WIDTH', await p.evaluate(() => `${document.documentElement.scrollWidth} of ${innerWidth}`)); await p.waitForTimeout(3000); ok = !!card && steps.includes('pro_checkout:form_ready');
} catch (e) { log('FATAL', String(e).slice(0, 300)); await shot('fatal'); }
log('EVENTS', steps.join(' ')); log('ERRORS', JSON.stringify([...new Set(errs)].slice(0, 8))); log('NETWORK', JSON.stringify([...new Set(bad)].slice(0, 8))); log(ok ? 'PASSED' : 'FAILED'); await b.close(); process.exit(ok ? 0 : 1);
