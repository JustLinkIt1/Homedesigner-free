// 1.22.61 walkthrough + screenshots: Set scale -> second-length check ->
// warning -> Straighten photo overlay -> Apply -> Undo straighten, on a
// photographed (perspective-skewed) plan. Touch 360x800 (en, de) and desktop
// 1280x800 (en).
//
//   node tests/shots-photo-scale.mjs [outDir]     (needs a browser)
import { spawn } from 'node:child_process';
import { openSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.argv[2] || join(root, 'tests', '.shots-photo-scale');
mkdirSync(OUT, { recursive: true });
const PORT = 4617;
// The home screen opens on its Home tab; these checks drive the Projects tab
// (the ways to start and the project cards), so they ask for it.
const BASE = `http://localhost:${PORT}/?tab=projects`;
const viteLog = openSync(join(root, 'tests', '.shots-photo-scale-vite.log'), 'w');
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

// The "room" in the photo, in image px (TL, TR, BR, BL): a 4 m x 3.5 m room seen at an angle.
const QUAD = [[200, 150], [620, 170], [700, 480], [120, 450]];

async function run(browser, { name, touch, lang, vw, vh }) {
  const ctx = await browser.newContext({
    viewport: { width: vw, height: vh }, hasTouch: touch, isMobile: touch, deviceScaleFactor: touch ? 2 : 1, reducedMotion: 'reduce',
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  page.setDefaultNavigationTimeout(180000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.log('  console.error:', m.text().slice(0, 400)); });
  await page.addInitScript((lang) => {
    localStorage.setItem('homedesigner.tour.v1', 'done');
    localStorage.setItem('homedesigner.tips.v1', 'dismissed');
    localStorage.setItem('homedesigner.seen3d.v1', '1');
    localStorage.setItem('homedesigner.lang.v1', lang);
  }, lang);
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  const hero = page.locator('.ps-hero-new');
  if (touch) await hero.tap(); else await hero.click();
  await page.waitForTimeout(1500);
  const shot = (n) => page.screenshot({ path: join(OUT, `${name}-${n}.png`) });
  const tap = (x, y) => (touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  const press = (loc) => (touch ? loc.tap() : loc.click());
  const store = async (fn) => page.evaluate(async (src) => {
    const m = await import('/src/store/designStore.ts');
    // eslint-disable-next-line no-new-func
    return new Function('s', src)(m.useDesign.getState());
  }, fn);

  // A skewed plan photo, placed to fill the canvas area below the cards.
  const stage = await page.locator('.konvajs-content').boundingBox();
  const place = { left: stage.x + 20, top: stage.y + (touch ? 250 : 190), w: Math.min(stage.width - 40, 560) };
  await page.evaluate(async ({ QUAD, place, stage }) => {
    const m = await import('/src/store/designStore.ts');
    const c = document.createElement('canvas');
    c.width = 800; c.height = 600;
    const g = c.getContext('2d');
    g.fillStyle = '#f4f1ea'; g.fillRect(0, 0, 800, 600);
    g.strokeStyle = '#222'; g.lineWidth = 9; g.lineJoin = 'round';
    g.beginPath(); QUAD.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.stroke();
    g.lineWidth = 4;
    g.beginPath(); g.moveTo(410, 160); g.lineTo(410, 465); g.stroke();
    g.fillStyle = '#555'; g.font = '22px sans-serif';
    g.fillText('4.00', 380, 140); g.fillText('3.50', 95, 310);
    const s = m.useDesign.getState();
    const k = place.w / s.zoom / 800; // cm per image px so the photo is place.w px wide on screen
    s.setBackground({
      src: c.toDataURL('image/jpeg', 0.9), imgWidth: 800, imgHeight: 600,
      x: (place.left - stage.x - s.pan.x) / s.zoom, y: (place.top - stage.y - s.pan.y) / s.zoom,
      scale: k, rotation: 0, opacity: 1,
    });
    s.setTool('measure');
  }, { QUAD, place, stage });
  await page.waitForTimeout(700);
  // Image px -> screen px, read from the live background (Set scale rescales about the origin).
  const at = async ([ix, iy]) => page.evaluate(async ({ ix, iy, sx, sy }) => {
    const m = await import('/src/store/designStore.ts');
    const s = m.useDesign.getState();
    const b = s.background;
    return [sx + (b.x + ix * b.scale) * s.zoom + s.pan.x, sy + (b.y + iy * b.scale) * s.zoom + s.pan.y];
  }, { ix, iy, sx: stage.x, sy: stage.y });
  const tapImg = async (p) => { const [x, y] = await at(p); await tap(x, y); await page.waitForTimeout(450); };

  // 1. Measure the top wall and set the scale from it (4 m).
  await tapImg(QUAD[0]); await tapImg(QUAD[1]);
  check(`${name}: result card`, await page.locator('.measure-card.mc-result').isVisible());
  await shot('01-measured');
  await press(page.locator('.mc-setscale'));
  await page.locator('.measure-card input').fill('4');
  await press(page.locator('.mc-apply'));
  await page.waitForTimeout(500);
  check(`${name}: check card offered after Set scale`, await page.locator('.measure-card.mc-check').isVisible());
  await shot('02-check-prompt');

  // 1b. A second segment along the same wall is refused.
  await tapImg([250, 300]); await tapImg([600, 320]);
  check(`${name}: parallel segment asks for a right angle`, await page.locator('.mc-warn-text').isVisible());
  await shot('03-check-not-square');

  // 2. The left wall: really 3.5 m.
  await tapImg(QUAD[0]); await tapImg(QUAD[3]);
  await page.locator('.measure-card.mc-check input').fill('3.5');
  await shot('04-check-entry');
  await press(page.locator('.mc-check .mc-apply'));
  await page.waitForTimeout(400);
  check(`${name}: warning card`, await page.locator('.measure-card.mc-warn').isVisible());
  await shot('05-warning');
  const clipped = await page.evaluate(() => {
    const r = document.querySelector('.measure-card')?.getBoundingClientRect();
    return !r || r.left < 0 || r.right > innerWidth;
  });
  check(`${name}: warning card inside the screen`, !clipped);

  // 3. Straighten overlay.
  await press(page.locator('.mc-warn .mc-apply'));
  await page.locator('.straighten .st-img').waitFor();
  await page.waitForTimeout(400);
  await shot('06-overlay');
  const geo = await page.evaluate(() => {
    const r = (q) => { const b = document.querySelector(q).getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height, b: b.bottom }; };
    return { img: r('.st-img'), top: r('.st-top'), handles: [...document.querySelectorAll('.st-handle')].map((h) => { const b = h.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height, r: b.right, b: b.bottom }; }), vw: innerWidth, vh: innerHeight };
  });
  check(`${name}: four 44 px handles, all on screen`, geo.handles.length === 4
    && geo.handles.every((h) => h.w >= 44 && h.h >= 44 && h.x >= 0 && h.y >= 0 && h.r <= geo.vw && h.b <= geo.vh),
    JSON.stringify(geo.handles.map((h) => [Math.round(h.x), Math.round(h.y)])));
  if (touch) check(`${name}: fields and buttons end above the keyboard area (bottom 300 px)`, geo.top.b <= geo.vh - 300, `ends at ${Math.round(geo.top.b)}`);
  const cdp = await ctx.newCDPSession(page);
  const fx = geo.img.w / 800;
  for (let i = 0; i < 4; i++) {
    const h = geo.handles[i];
    const from = { x: h.x + h.w / 2, y: h.y + h.h / 2 };
    const to = { x: geo.img.x + QUAD[i][0] * fx, y: geo.img.y + QUAD[i][1] * fx };
    if (touch) {
      const pt = (p) => [{ x: Math.round(p.x), y: Math.round(p.y), id: 1 }];
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(from) });
      for (let k = 1; k <= 6; k++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt({ x: from.x + ((to.x - from.x) * k) / 6, y: from.y + ((to.y - from.y) * k) / 6 }) });
      }
      // Rest on the target before lifting: a flick would make Chrome swallow the next tap as 'stop the fling'.
      for (let k = 0; k < 4; k++) { await page.waitForTimeout(70); await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(to) }); }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      await page.mouse.move(from.x, from.y); await page.mouse.down();
      await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2); await page.mouse.move(to.x, to.y); await page.mouse.up();
    }
    await page.waitForTimeout(120);
  }
  const moved = await page.evaluate(() => [...document.querySelectorAll('.st-handle')].map((h) => { const b = h.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; }));
  const off = Math.max(...moved.map((m, i) => Math.hypot(m[0] - (geo.img.x + QUAD[i][0] * fx), m[1] - (geo.img.y + QUAD[i][1] * fx))));
  check(`${name}: handles follow the ${touch ? 'finger' : 'mouse'}`, off < 3, `worst ${off.toFixed(1)} px`);
  const fields = page.locator('.straighten .st-field input');
  await fields.nth(0).fill('4');
  await fields.nth(1).fill(lang === 'de' ? '3,5' : '3.5');
  await shot('07-overlay-ready');
  await press(page.locator('.st-apply'));
  await page.locator('.straighten').waitFor({ state: 'detached' }).catch(async () => { await shot('07b-apply-stuck'); throw new Error('overlay did not close'); });
  await page.waitForTimeout(700);
  const bg = await store('const b = s.background; return b && { w: b.imgWidth, h: b.imgHeight, scale: b.scale, st: b.straighten && { w: b.straighten.widthCm, l: b.straighten.lengthCm, key: !!b.straighten.originalKey } }');
  check(`${name}: background is straightened to 4 m x 3.5 m`, !!bg?.st && bg.st.w === 400 && bg.st.l === 350
    && Math.abs(bg.w * bg.scale - 400) < 2 && Math.abs(bg.h * bg.scale - 350) < 2, JSON.stringify(bg));
  await shot('08-straightened');

  // 4. Panel: Straighten photo + Undo straighten.
  await store("s.setTool('select'); return 0");
  await page.waitForTimeout(400);
  const row = page.locator('.straighten-row');
  // Phones keep the properties panel behind the 'Edit' tab of the bottom bar.
  if (touch) { await page.locator('.mt-label').last().tap(); await page.waitForTimeout(700); }
  const rowSeen = await row.isVisible().catch(() => false);
  check(`${name}: panel shows Straighten photo + Undo straighten`, rowSeen && (await row.locator('button').count()) === 2);
  if (rowSeen) {
    await row.scrollIntoViewIfNeeded();
    await shot('09-panel');
    await press(row.locator('button').nth(1));
  } else {
    await store('s.unstraightenBackground(); return 0');
  }
  await page.waitForTimeout(700);
  const after = await store('const b = s.background; return b && { w: b.imgWidth, h: b.imgHeight, st: !!b.straighten }');
  check(`${name}: Undo straighten puts the original photo back`, !!after && !after.st && after.w === 800 && after.h === 600, JSON.stringify(after));
  if (rowSeen) check(`${name}: Undo straighten button is gone again`, (await row.locator('button').count()) === 1);
  await shot('10-undone');
  check(`${name}: no page errors`, errors.length === 0, errors.join(' | '));
  await ctx.close();
}

const browser = await chromium.launch({ args: ['--no-sandbox'] });
try {
  await run(browser, { name: 'en-360', touch: true, lang: 'en', vw: 360, vh: 800 });
  await run(browser, { name: 'de-360', touch: true, lang: 'de', vw: 360, vh: 800 });
  await run(browser, { name: 'en-1280', touch: false, lang: 'en', vw: 1280, vh: 800 });
} finally {
  await browser.close();
  stop();
}
console.log(failed ? `\nPHOTO SCALE SHOTS: ${failed} failed` : '\nPHOTO SCALE SHOTS: all green');
process.exit(failed ? 1 : 0);
