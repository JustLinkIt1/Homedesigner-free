// 2D editor opened while its container still measures 0 x 0 (a sample opened
// before layout settles). Konva draws a see-through filled+stroked shape
// through the stage-sized buffer canvas (konva/lib/Shape.js drawScene), and a
// 0-size stage gives a 0-size buffer: drawImage throws "The image argument is
// a canvas element with a width or height of 0" (TASKS row, cycle 171).
// This opens a bundled sample with every element reporting 0 x 0 and fails on
// any page error.
//
//   node tests/konva-zero-canvas.mjs
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';

const PORT = 4588;
const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
let failures = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  ${extra}` : ''}`); if (!ok) failures += 1; };
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader'] });
try {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) break; } catch { /* starting */ }
    await new Promise((r) => setTimeout(r, 1000));
  }
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    localStorage.setItem('homedesigner.tour.v1', 'done');
    localStorage.setItem('homedesigner.tips.v1', 'done');
    // While on: every element measures 0 x 0, as a container that has not been laid out yet.
    window.__zeroLayout = false;
    for (const prop of ['clientWidth', 'clientHeight']) {
      const d = Object.getOwnPropertyDescriptor(Element.prototype, prop);
      Object.defineProperty(Element.prototype, prop, { configurable: true, get() { return window.__zeroLayout ? 0 : d.get.call(this); } });
    }
  });
  await page.goto(`http://localhost:${PORT}/?tab=projects`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForSelector('.tpl-card', { timeout: 120000 });
  const skip = page.getByRole('button', { name: 'Skip' });
  if (await skip.isVisible().catch(() => false)) await skip.click();
  await page.evaluate(() => { window.__zeroLayout = true; });
  await page.locator('.tpl-card').first().click({ timeout: 60000 });
  await page.waitForTimeout(4000);
  if (await page.evaluate(() => window.useDesign?.getState().view) === '3d') {
    await page.evaluate(() => window.useDesign.getState().setView('2d'));
    await page.waitForTimeout(3000);
  }
  // A redraw while still 0 x 0 (hover, select, pan all redraw the layer).
  await page.mouse.move(640, 400); await page.mouse.move(700, 420);
  await page.waitForTimeout(1500);
  const stage = await page.evaluate(() => { const c = document.querySelector('.konvajs-content'); return c ? { w: c.style.width, h: c.style.height } : null; });
  const zeroErr = errors.filter((m) => /width or height of 0/.test(m));
  check('2D editor mounted with a non-zero Stage', !!stage && parseFloat(stage.w) >= 1 && parseFloat(stage.h) >= 1, JSON.stringify(stage));
  check('no "width or height of 0" crash while the container measures 0 x 0', zeroErr.length === 0, zeroErr[0] ?? '');
  check('no other page errors', errors.length === zeroErr.length, errors.filter((m) => !/width or height of 0/.test(m))[0] ?? '');
} finally {
  await browser.close();
  vite.kill();
}
process.exit(failures ? 1 : 0);
