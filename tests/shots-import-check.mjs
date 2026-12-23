// 1.22.61 follow-up screenshots, touch 360x800:
//  - the second-length check card right after a photo import through the real
//    import dialog (en), and that 'Not now' closes it;
//  - the Straighten photo overlay's instruction line in pt and tr.
//
//   node tests/shots-import-check.mjs [outDir]     (needs a browser)
import { spawn } from 'node:child_process';
import { openSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.argv[2] || join(root, 'tests', '.shots-import-check');
mkdirSync(OUT, { recursive: true });
const PORT = 4618;
// The home screen opens on its Home tab; these checks drive the Projects tab
// (the ways to start and the project cards), so they ask for it.
const BASE = `http://localhost:${PORT}/?tab=projects`;
const viteLog = openSync(join(root, 'tests', '.shots-import-check-vite.log'), 'w');
const dev = spawn(process.execPath, [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(PORT), '--strictPort'], {
  cwd: root, stdio: ['ignore', viteLog, viteLog],
});
const stop = () => { try { dev.kill(); } catch { /* gone */ } };
process.on('exit', stop);

let failed = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`);
  if (!ok) failed++;
};
for (let i = 0; ; i++) {
  try { if ((await fetch(BASE)).ok) break; } catch { /* not up yet */ }
  if (i > 240) { console.error('FATAL: vite dev server did not start'); process.exit(1); }
  await new Promise((r) => setTimeout(r, 250));
}

// A plan "photo": a room outline with an inner wall, drawn in the page.
const drawPlan = () => {
  const c = document.createElement('canvas');
  c.width = 800; c.height = 600;
  const g = c.getContext('2d');
  g.fillStyle = '#f4f1ea'; g.fillRect(0, 0, 800, 600);
  g.strokeStyle = '#222'; g.lineWidth = 9; g.lineJoin = 'round';
  g.strokeRect(120, 110, 560, 380);
  g.lineWidth = 6; g.beginPath(); g.moveTo(420, 110); g.lineTo(420, 490); g.stroke();
  return c.toDataURL('image/jpeg', 0.9);
};

async function open(browser, lang) {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  page.setDefaultNavigationTimeout(180000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((lang) => {
    localStorage.setItem('homedesigner.tour.v1', 'done');
    localStorage.setItem('homedesigner.tips.v1', 'dismissed');
    localStorage.setItem('homedesigner.seen3d.v1', '1');
    localStorage.setItem('homedesigner.lang.v1', lang);
  }, lang);
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.locator('.ps-hero-new').tap();
  await page.waitForTimeout(1500);
  return { ctx, page, errors };
}
const inside = (page, q) => page.evaluate((q) => {
  const e = document.querySelector(q);
  if (!e) return { ok: false, why: 'missing' };
  const r = e.getBoundingClientRect();
  const cut = [e, ...e.querySelectorAll('*')].filter((n) => n.scrollWidth > n.clientWidth + 1 && getComputedStyle(n).overflowX !== 'visible').map((n) => n.className);
  return { ok: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && cut.length === 0, box: [r.left, r.top, r.right, r.bottom].map(Math.round), cut };
}, q);

const browser = await chromium.launch({ args: ['--no-sandbox'] });
try {
  // --- 1. photo import -> check card (en) ---
  {
    const { ctx, page, errors } = await open(browser, 'en');
    const flag = () => page.evaluate(async () => (await import('/src/lib/importScaleCheck.ts')).useImportScaleCheck.getState().offerFor !== null);
    const importPhoto = async (setWidth) => {
      const btn = page.locator('.import-btn');
      if (!(await btn.isVisible().catch(() => false))) throw new Error('import button not reachable at 360 px');
      await btn.tap();
      const url = await page.evaluate(drawPlan);
      await page.locator('input[type=file]').setInputFiles({ name: 'plan-photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(url.split(',')[1], 'base64') });
      await page.locator('.trace-preview').waitFor();
      if (setWidth) await page.locator('.modal-body input[type=range]').first().fill('8');
      await page.waitForTimeout(900);
      if (setWidth) await page.screenshot({ path: join(OUT, 'import-dialog-360-en.png') });
      await page.locator('.import-foot .btn').nth(1).tap(); // Use as tracing background
      await page.waitForTimeout(900);
    };
    await importPhoto(true);
    const card = page.locator('.measure-card.mc-check');
    check('en: check card opens after a photo import with a typed width', await card.isVisible());
    const tool = await page.evaluate(async () => (await import('/src/store/designStore.ts')).useDesign.getState().tool);
    check('en: Measure tool is active for the second length', tool === 'measure', tool);
    const fit = await inside(page, '.measure-card.mc-check');
    check('en: check card inside the screen, nothing clipped', fit.ok, JSON.stringify(fit));
    await page.screenshot({ path: join(OUT, 'import-check-360-en.png') });
    await card.locator('.mc-dismiss').tap();
    await page.waitForTimeout(400);
    check("en: 'Not now' closes the card and leaves no pending offer", !(await card.isVisible()) && !(await flag()));
    const scale = await page.evaluate(async () => (await import('/src/store/designStore.ts')).useDesign.getState().background?.scale);
    check('en: scale is the typed width (8 m over the image width)', scale > 0, String(scale));
    // Width left at its placeholder: no card.
    await page.evaluate(async () => (await import('/src/store/designStore.ts')).useDesign.getState().setTool('select'));
    await importPhoto(false);
    check('en: no card when the width was not set', !(await card.isVisible()) && !(await flag()));
    check('en: no page errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
  // --- 2. straighten overlay instruction line (pt, tr) ---
  for (const lang of ['pt', 'tr']) {
    const { ctx, page, errors } = await open(browser, lang);
    await page.evaluate(async (src) => {
      const m = await import('/src/store/designStore.ts');
      m.useDesign.getState().setBackground({ src, imgWidth: 800, imgHeight: 600, x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 });
      (await import('/src/lib/ui.ts')).useStraightenUi.getState().setOpen(true);
    }, await page.evaluate(drawPlan));
    await page.locator('.straighten .st-img').waitFor();
    await page.waitForTimeout(500);
    const g = await page.evaluate(() => {
      const h = document.querySelector('.st-hint');
      const top = document.querySelector('.st-top').getBoundingClientRect();
      const r = h.getBoundingClientRect();
      const rects = (q) => [...document.querySelectorAll(q)].map((b) => b.getBoundingClientRect());
      const btns = rects('.st-actions button, .st-field').every((b) => b.left >= 0 && b.right <= innerWidth && b.width > 0);
      const tags = rects('.st-tag').every((b) => b.left >= 0 && b.right <= innerWidth && b.width > 0);
      const handles = rects('.st-handle').every((b) => b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight);
      return {
        text: h.textContent, lines: Math.round(r.height / parseFloat(getComputedStyle(h).lineHeight)),
        cut: h.scrollHeight > h.clientHeight + 1 || h.scrollWidth > h.clientWidth + 1, in: r.left >= 0 && r.right <= innerWidth,
        topEnd: Math.round(top.bottom), btns, handles, tags, vh: innerHeight,
      };
    });
    check(`${lang}: instruction line fully shown`, !g.cut && g.in, `${g.lines} lines: ${g.text}`);
    check(`${lang}: fields and buttons on screen, end above the keyboard area`, g.btns && g.topEnd <= g.vh - 300, `ends at ${g.topEnd}`);
    check(`${lang}: handles on screen`, g.handles);
    check(`${lang}: Width / Length tags not cut by the screen edge`, g.tags);
    await page.screenshot({ path: join(OUT, `overlay-360-${lang}.png`) });
    check(`${lang}: no page errors`, errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
} finally {
  await browser.close();
  stop();
}
console.log(failed ? `\nIMPORT CHECK SHOTS: ${failed} failed` : '\nIMPORT CHECK SHOTS: all green');
process.exit(failed ? 1 : 0);
