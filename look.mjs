// look.mjs <chromium|webkit> <width> <height> [locale] : opens the LIVE card form as a new signed-out visitor. Never pays, never types card data.
// Our own server is answered here, so nothing is logged with us. RevenueCat and Stripe are real (one empty customer per run).
import { createRequire } from 'node:module'; import fs from 'node:fs';
const pw = createRequire(process.env.PW_ROOT ?? 'C:/Projects/DeepBlue/squid-work/hd-exploded/package.json')('playwright');
const [,, eng, W, H, locale = 'en-US'] = process.argv; const w = +W, h = +H, phone = w < 600;
const out = process.env.OUT ?? 'C:/Projects/DeepBlue/shared/research/hd-card-form-2026-12-28'; fs.mkdirSync(out, { recursive: true });
const tag = `${process.env.TAG ?? ''}${eng}-${w}x${h}${locale === 'en-US' ? '' : `-${locale}`}${process.env.BACK ? '-back' : ''}${process.env.SLOW ? '-slow' : ''}`;
const UA = eng === 'webkit' ? (phone ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1' : undefined) : (phone ? 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Mobile Safari/537.36' : undefined);
const b = await pw[eng].launch(); const ctx = await b.newContext({ viewport: { width: w, height: h }, locale, userAgent: UA, hasTouch: phone, isMobile: phone, deviceScaleFactor: +(process.env.DSF ?? (phone ? 2 : 1)) });
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }; const steps = [];
await ctx.route((u) => u.hostname.endsWith('workers.dev'), (r) => { const q = r.request(); try { if (q.url().endsWith('/v1/events')) for (const e of JSON.parse(q.postData()).events) if (/^pro_/.test(e.event)) steps.push(`${e.event}:${e.detail}`); } catch { /* */ } return r.fulfill({ status: q.method() === 'OPTIONS' ? 204 : q.url().endsWith('/v1/events') ? 202 : 503, headers: cors, body: '{}' }); });
await ctx.addInitScript(() => { if (location.hostname !== 'homedesignerapp.com') return; localStorage.setItem('homedesigner.tour.v1', 'done'); localStorage.setItem('hd-intro-first-played', '1'); navigator.sendBeacon = () => true; });
const p = await ctx.newPage(); if (process.env.SLOW) { const c = await ctx.newCDPSession(p); globalThis.slow = () => c.send('Network.emulateNetworkConditions', { offline: false, latency: 300, downloadThroughput: 200000, uploadThroughput: 95000 }); } const errs = [], bad = [];
p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 220)); }); p.on('pageerror', (e) => errs.push('PAGE ' + String(e).slice(0, 220)));
p.on('requestfailed', (r) => { if (!r.url().includes('workers.dev')) bad.push(`${r.failure()?.errorText} ${r.url().slice(0, 110)}`); }); p.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('workers.dev')) bad.push(`${r.status()} ${r.url().slice(0, 110)}`); });
const shot = (n) => p.screenshot({ path: `${out}/${tag}-${n}.png` }).catch((e) => console.log('shot', String(e).slice(0, 80)));
const log = (...a) => console.log(...a);
try {
  await p.goto('https://homedesignerapp.com/app/?tab=projects', { waitUntil: 'domcontentloaded', timeout: 90000 });
  await p.waitForFunction(() => document.querySelectorAll('button').length > 5, null, { timeout: 60000 }); await p.waitForTimeout(4000);
  await p.locator('.hs-pro-btn').first().click({ timeout: 15000 }); await p.locator('.pro-upsell').waitFor({ timeout: 15000 });
  await p.locator('.pro-continue').waitFor({ timeout: 30000 }); await p.waitForTimeout(800);
  log('PRO SCREEN', (await p.locator('.pro-continue').innerText()).replace(/\s+/g, ' ')); await shot('1-pro');
  if (globalThis.slow) await globalThis.slow(); const t0 = Date.now(); await p.locator('.pro-continue').click();
  const seen = {}; const el = () => ((Date.now() - t0) / 1000).toFixed(1);
  const cardFrame = async () => { for (const f of p.frames()) { if (!/stripe/.test(f.url())) continue; const n = await f.locator('input[name="number"], input[name="cardnumber"], input[autocomplete="cc-number"]').count().catch(() => 0); if (n && await f.locator('input[name="number"], input[name="cardnumber"], input[autocomplete="cc-number"]').first().isVisible().catch(() => false)) return f; } return null; };
  let cf = null; for (let i = 0; i < (process.env.SLOW ? 400 : 160) && !cf; i++) {
    if (!seen.box && await p.locator('.rcb-ui-root, .rcb-ui-container, [class*="rcb-"]').count()) { seen.box = el(); }
    if (seen.box && !seen.first) { seen.first = 1; await shot('2-opening'); }
    cf = await cardFrame(); if (!cf) await p.waitForTimeout(250);
  }
  log('TIMES s: window', seen.box, '| card number can be filled', cf ? el() : 'NEVER'); await p.waitForTimeout(2500); await shot('3-form');
  const main = await p.evaluate(() => { const r = document.querySelector('.rcb-ui-root') ?? document.querySelector('[class*="rcb-"]'); return r ? r.innerText.replace(/\n+/g, ' | ') : ''; }); log('TEXT', main.slice(0, 1500));
  for (const f of p.frames()) if (/stripe/.test(f.url())) { const t = await f.evaluate(() => document.body?.innerText?.replace(/\n+/g, ' | ') ?? '').catch(() => ''); if (t.trim()) log('FRAME', new URL(f.url()).pathname.slice(0, 60), '|', t.slice(0, 500)); }
  const btns = () => p.evaluate(() => [...document.querySelectorAll('[class*="rcb-"] button, button[class*="rcb-"], [class*="rcb-"] input')].filter((e, i, a) => a.indexOf(e) === i && e.offsetParent !== null).map((e) => { const r = e.getBoundingClientRect(); const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return `${e.tagName}:${(e.innerText || e.placeholder || e.type || e.getAttribute('aria-label') || '').trim().slice(0, 40)} y${Math.round(r.top)}-${Math.round(r.bottom)}${e.disabled ? ' off' : ''}${at && (at === e || e.contains(at)) ? '' : ' COVERED/OUT'}`; })); log('BUTTONS', JSON.stringify(await btns()));
  // Reach the pay button by scrolling, as a person does; then once more with the keyboard's height gone.
  const reach = async (label) => { const all = p.locator('[class*="rcb-"] button').filter({ hasText: /pay|zahlen|payer|pagar|subscribe|complete|purchase/i }); const n = await all.count(); if (!n) { log(label, 'no pay button found'); return; } const x = all.last(); await x.scrollIntoViewIfNeeded({ timeout: 4000 }).catch(() => {}); await p.waitForTimeout(500); const r = await x.boundingBox(); const vh = p.viewportSize().height; const hit = await x.evaluate((e) => { const q = e.getBoundingClientRect(); const at = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); return !!at && (at === e || e.contains(at)); }); log(label, 'button', (await x.innerText()).trim().slice(0, 40), 'y', Math.round(r?.y ?? -1), '-', Math.round((r?.y ?? 0) + (r?.height ?? 0)), 'of', vh, 'on screen and free:', hit && r.y >= 0 && r.y + r.height <= vh, 'enabled:', await x.isEnabled()); };
  await reach('REACH'); await shot('4-pay-button');
  const ov = await p.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: innerWidth })); log('WIDTH', JSON.stringify(ov));
  if (phone && cf) {
    await cf.locator('input[name="number"], input[name="cardnumber"], input[autocomplete="cc-number"]').first().click({ timeout: 5000 }).catch((e) => log('focus', String(e).slice(0, 100)));
    await p.setViewportSize({ width: w, height: h - 300 }); await p.waitForTimeout(1200); await shot('5-keyboard'); await reach('REACH keyboard'); await shot('6-keyboard-pay'); await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(800);
  }
  if (process.env.COUNTRIES && cf) for (const c of ['DE', 'US', 'GB']) { const sel = cf.locator('select[name="country"]'); await sel.selectOption(c, { timeout: 5000 }).catch((e) => log('country', String(e).slice(0, 80))); await p.waitForTimeout(3500); log('COUNTRY', c, '|', (await p.evaluate(() => document.querySelector('[class*="rcb-"]')?.innerText.split(String.fromCharCode(10)).filter(Boolean).join(' | ') ?? '')).slice(0, 260)); await shot('country-' + c); }
  // Leave it: the X, or the browser's own back (BACK=1).
  await p.mouse.move(w / 2, 60).catch(() => {}); for (let i = 0; i < 4 && eng === 'chromium'; i++) { await p.mouse.wheel(0, -1200).catch(() => {}); await p.waitForTimeout(150); }
  await p.evaluate(() => { scrollTo(0, 0); for (const e of document.querySelectorAll('*')) if (e.scrollTop > 0) e.scrollTop = 0; }); await p.waitForTimeout(600); await shot('6b-top-again');
  log('TOP BUTTONS', JSON.stringify((await btns()).slice(0, 4)));
  if (process.env.BACK) { await p.goBack({ timeout: 8000 }).catch((e) => log('back', String(e).slice(0, 90))); log('BROWSER BACK ->', p.url()); }
  else { const x = p.locator('[class*="rcb-"] button:visible').first(); const r = await x.boundingBox(); log('X at', JSON.stringify(r)); await x.click({ timeout: 5000 }).catch((e) => log('close', String(e).slice(0, 120))); }
  await p.waitForTimeout(3500); log('AFTER CLOSE form gone:', !(await cardFrame()), '| Pro screen there:', await p.locator('.pro-upsell').count() > 0, '| app there:', await p.locator('.hs, .app').count() > 0, '| says:', (await p.evaluate(() => [...document.querySelectorAll('.toast, [role=status], [role=alert]')].map((e) => e.innerText).join(' / '))).slice(0, 200)); await shot('7-after');
  log('ID', await p.evaluate(() => Object.keys(localStorage).filter((k) => /purchase/i.test(k)).map((k) => k + '=' + (/web:[0-9a-f]{4}/.exec(localStorage.getItem(k)) ?? ['?'])[0]).join(' ')));
} catch (e) { log('FATAL', String(e).slice(0, 400)); await shot('fatal'); }
log('EVENTS (not sent)', steps.join(' ')); log('ERRORS', JSON.stringify([...new Set(errs)].slice(0, 12))); log('NETWORK', JSON.stringify([...new Set(bad)].slice(0, 14)));
await b.close();
