// Scratch checks: screencast pixel size, how a wall gets drawn on a touch viewport.
import { chromium } from 'playwright';
import { startRig, newPhone, BASE } from './rigx.mjs';

const size = async (launchArgs, ctxOpts) => {
  const b = await chromium.launch({ args: launchArgs });
  const ctx = await b.newContext(ctxOpts);
  const page = await ctx.newPage();
  await page.setContent('<body style="margin:0;background:linear-gradient(90deg,red,blue);height:100vh"><h1>x</h1></body>');
  const cdp = await ctx.newCDPSession(page);
  const got = new Promise((res) => cdp.once('Page.screencastFrame', (f) => res(f)));
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 80 });
  const f = await Promise.race([got, new Promise((r) => setTimeout(() => r(null), 4000))]);
  const buf = f ? Buffer.from(f.data, 'base64') : null;
  let dim = null;
  if (buf) for (let i = 2; i < buf.length;) { if (buf[i] !== 0xff) break; const m = buf[i + 1]; const len = buf.readUInt16BE(i + 2); if (m >= 0xc0 && m <= 0xc3) { dim = [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)]; break; } i += 2 + len; }
  console.log(JSON.stringify(launchArgs), JSON.stringify(ctxOpts), '->', JSON.stringify(dim), f ? JSON.stringify(f.metadata) : 'no frame', 'innerWidth', await page.evaluate(() => [innerWidth, innerHeight, devicePixelRatio]));
  await b.close();
};
const vp = { width: 450, height: 692 };
await size([], { viewport: vp, deviceScaleFactor: 2.4, isMobile: true, hasTouch: true });
await size(['--force-device-scale-factor=2.4'], { viewport: vp, deviceScaleFactor: 2.4, isMobile: true, hasTouch: true });
await size(['--force-device-scale-factor=2.4'], { viewport: vp, isMobile: false, hasTouch: true });
await size(['--force-device-scale-factor=2.4', '--window-size=450,692'], { viewport: null });

if (process.env.DRAW) {
  const { browser, stop } = await startRig();
  const { page } = await newPhone(browser);
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForSelector('.tpl-card', { timeout: 120000 });
  await page.waitForTimeout(8000);
  await page.waitForSelector('.tpl-card', { timeout: 120000 });
  await page.locator('.tpl-card', { hasText: 'Start from scratch' }).click();
  await page.waitForSelector('.toolbar');
  await page.waitForTimeout(1200);
  const st = () => page.evaluate(() => { const s = window.useDesign.getState(); return JSON.stringify({ tool: s.tool, walls: s.walls.length, drawer: !!document.querySelector('.dock-btn') }); });
  const build = page.locator('.mobile-tabs button', { hasText: 'Build' });
  await build.dispatchEvent('click');
  await page.waitForTimeout(600);
  await page.locator('.dock-btn[aria-label="Draw walls"]').dispatchEvent('click');
  await page.waitForTimeout(600);
  console.log('after arm', await st(), 'dock visible', await page.locator('.dock-btn[aria-label="Draw walls"]').isVisible());
  await page.mouse.click(100, 200); await page.waitForTimeout(300);
  await page.mouse.move(300, 200, { steps: 5 }); await page.mouse.click(300, 200); await page.waitForTimeout(300);
  await page.keyboard.press('Escape');
  console.log('after mouse clicks', await st());
  await page.touchscreen.tap(100, 300); await page.waitForTimeout(400);
  await page.touchscreen.tap(300, 300); await page.waitForTimeout(400);
  console.log('after touch taps', await st());
  await page.screenshot({ path: 'store/promo-work/x-draw-touch.png' });
  await page.mouse.move(100, 400); await page.mouse.down(); await page.mouse.move(300, 400, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(400);
  console.log('after mouse drag', await st());
  console.log('buttons', await page.locator('button:visible').evaluateAll((els) => els.map((e) => (e.getAttribute('aria-label') || e.innerText || '').trim().slice(0, 20)).join(' | ')));
  await stop();
}
