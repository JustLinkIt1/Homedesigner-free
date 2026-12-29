// white.mjs <chromium|webkit> <w> <h> <normal|api|script|late|slow|retry> [locale] : the card form of a build, at the live address.
// The app's files come from SITE (folder of the assembled website); RevenueCat and Stripe are real. LIVE=1 = the live website itself.
// Never pays, never types card data. Our own server is answered here, so nothing is logged with us.
import { createRequire } from 'node:module'; import fs from 'node:fs'; import path from 'node:path';
const pw = createRequire(process.env.PW_ROOT ?? 'C:/Projects/DeepBlue/squid-work/hd-exploded/package.json')('playwright');
const [,, eng, W, H, mode = 'normal', locale = 'en-US'] = process.argv; const w = +W, h = +H, phone = w < 600;
const SITE = process.env.SITE ?? 'C:/Projects/DeepBlue/squid-work/hd-exploded/site-dist';
const out = process.env.OUT ?? 'C:/Projects/DeepBlue/shared/research/hd-white-form-2026-12-28'; fs.mkdirSync(out, { recursive: true });
const tag = `${process.env.LIVE ? 'live-' : ''}${eng}-${w}x${h}-${mode}${locale === 'en-US' ? '' : `-${locale}`}`;
const mime = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', woff2: 'font/woff2', wasm: 'application/wasm' };
const b = await pw[eng].launch(); const ctx = await b.newContext({ viewport: { width: w, height: h }, locale, hasTouch: phone, isMobile: phone, deviceScaleFactor: phone ? 2 : 1, serviceWorkers: 'block' });
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }; const steps = [];
if (!process.env.LIVE) await ctx.route((u) => u.hostname === 'homedesignerapp.com', (r) => {
  let f = path.join(SITE, decodeURIComponent(new URL(r.request().url()).pathname)); if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  return fs.existsSync(f) ? r.fulfill({ status: 200, contentType: mime[f.split('.').pop()] ?? 'application/octet-stream', body: fs.readFileSync(f) }) : r.fulfill({ status: 404, body: '' }); });
await ctx.route((u) => u.hostname.endsWith('workers.dev'), (r) => { const q = r.request(); try { if (q.url().endsWith('/v1/events')) for (const e of JSON.parse(q.postData()).events) if (e.event === 'pro_checkout') steps.push(e.detail); } catch { /* */ } return r.fulfill({ status: q.method() === 'OPTIONS' ? 204 : q.url().endsWith('/v1/events') ? 202 : 503, headers: cors, body: '{}' }); });
await ctx.addInitScript(() => { if (location.hostname !== 'homedesignerapp.com') return; localStorage.setItem('homedesigner.tour.v1', 'done'); localStorage.setItem('hd-intro-first-played', '1'); navigator.sendBeacon = () => true; });
let blocked = mode !== 'normal' && mode !== 'slow'; const held = [];
const host = /script/.test(mode) ? /^js\.stripe\.com$/ : /^api\.stripe\.com$/;
await ctx.route((u) => host.test(u.hostname), (r) => { if (!blocked) return r.continue(); if (mode === 'late') { held.push(r); return undefined; } return r.abort('blockedbyclient'); });
const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e).slice(0, 160)));
const shot = (n) => p.screenshot({ path: `${out}/${tag}-${n}.png` }).catch(() => {});
const state = () => p.evaluate(() => { const m = [...document.querySelectorAll('.card-form-slow')], f = document.querySelectorAll('.rcb-ui-container').length, c = document.querySelector('#payment-element iframe'); const r = m[0]?.getBoundingClientRect(); const q = m[0]?.querySelector('button')?.getBoundingClientRect(); const at = q && document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2);
  return { msg: m.length, text: m[0]?.innerText.replace(/\n+/g, ' | '), box: r && [r.left, r.top, r.right, r.bottom].map(Math.round), pressable: at ? !!at.closest('.card-form-slow button') : null, forms: f, card: c ? Math.round(c.getBoundingClientRect().height) : 0, rcError: !!document.querySelector('.rcb-modal-message'), sheet: !!document.querySelector('.pro-upsell') }; });
const st0 = state; const safe = async () => { try { return await st0(); } catch { return { msg: 0, forms: 0, card: 0 }; } };
const say = async (l, t0) => console.log(tag, l, ((Date.now() - t0) / 1000).toFixed(1) + 's', JSON.stringify(await safe()));
const wait = async (f, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (f(await safe())) return true; await p.waitForTimeout(200); } return false; };
try {
  await p.goto('https://homedesignerapp.com/app/?tab=projects', { waitUntil: 'domcontentloaded', timeout: 90000 }); await p.waitForFunction(() => document.querySelectorAll('button').length > 5, null, { timeout: 60000 }); await p.waitForTimeout(3000);
  await p.locator('.hs-pro-btn').first().click(); await p.locator('.pro-continue').waitFor({ timeout: 30000 }); await p.waitForTimeout(500);
  if (mode === 'slow') { const c = await ctx.newCDPSession(p); await c.send('Network.emulateNetworkConditions', { offline: false, latency: 300, downloadThroughput: 200000, uploadThroughput: 95000 }); }
  const t0 = Date.now(); await p.locator('.pro-continue').click();
  if (mode === 'normal' || mode === 'slow') { let seen = 0; const ok = await wait((s) => { seen = Math.max(seen, s.msg); return s.card > 60; }, 60000); await say(ok ? 'FIELDS' : 'NO FIELDS', t0); await p.waitForTimeout(mode === 'slow' ? 14000 : 22000); await say('LATER', t0); await shot('form'); console.log(tag, 'message ever seen:', seen); }
  else {
    const ok = await wait((s) => s.msg || s.rcError, 40000); await say(ok ? 'MESSAGE' : 'NOTHING', t0); await p.waitForTimeout(600); await shot('message');
    if (mode === 'late') { blocked = false; for (const r of held) await r.continue().catch(() => {}); const g = await wait((s) => s.card > 60 && !s.msg, 30000); await say(g ? 'FIELDS CAME, MESSAGE GONE' : 'BAD', t0); await p.waitForTimeout(3000); await shot('after'); }
    else { await p.waitForTimeout(/script/.test(mode) ? 21000 : 5000); await say('LEFT ALONE', t0); await shot('alone');
      if (/retry/.test(mode)) { blocked = false; let most = 0; await p.locator(/script/.test(mode) ? '.rcb-modal-footer button, .rcb-modal-section button' : '.card-form-slow button').last().click(); if (/script/.test(mode)) { await p.waitForTimeout(4000); console.log(tag, 'their Try again leaves:', JSON.stringify(await safe())); await shot('theirs'); if (!(await safe()).forms) await p.locator('.pro-continue').click({ timeout: 8000 }); } const g = await wait((s) => { most = Math.max(most, s.forms); return s.card > 60; }, 60000); await say(g ? 'RETRY WORKED' : 'RETRY BAD', t0); console.log(tag, 'most forms at once:', most); await p.waitForTimeout(3000); await shot('after'); } } }
  const x = p.locator('.rcb-close-button:visible, .rcb-back-button:visible').first(); await p.evaluate(() => { for (const e of document.querySelectorAll('*')) if (e.scrollTop > 0) e.scrollTop = 0; }); await x.click({ timeout: 5000 }); await p.waitForTimeout(3500); await say('CLOSED', t0);
} catch (e) { console.log(tag, 'FATAL', String(e).slice(0, 300)); await shot('fatal'); }
await p.waitForTimeout(3000); console.log(tag, 'STEPS', steps.join(' '), '| page errors', JSON.stringify([...new Set(errs)]));
await b.close();
