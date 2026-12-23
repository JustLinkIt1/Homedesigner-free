// 1.22.60 (EXEC cycle 442): the touch Length field commits through the ✓
// button WITHOUT any keyboard event. Runs the real app in a touch-emulated
// 360x800 phone: start a wall chain with two taps, tap "Length", put "2.5" in
// the field with fill() (sets the value + fires `input`, no key presses), tap
// ✓, tap Finish, and expect a new 250 cm wall in the store.
//
//   node tests/length-entry-touch.mjs     (needs a browser; run with smoke)
import { spawn } from 'node:child_process';
import { openSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 4611;
// The home screen opens on its Home tab; these checks drive the Projects tab
// (the ways to start and the project cards), so they ask for it.
const BASE = `http://localhost:${PORT}/?tab=projects`;
const viteLog = openSync(join(root, 'tests', '.length-entry-vite.log'), 'w');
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

const browser = await chromium.launch({ args: ['--no-sandbox'] });
try {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(120000);
  page.setDefaultNavigationTimeout(180000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    localStorage.setItem('homedesigner.tour.v1', 'done');
    localStorage.setItem('homedesigner.tips.v1', 'dismissed');
    localStorage.setItem('homedesigner.seen3d.v1', '1');
  });
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.locator('.ps-hero-new').tap();
  await page.waitForTimeout(1500);

  const store = async (fn) => page.evaluate(async (src) => {
    const m = await import('/src/store/designStore.ts');
    // eslint-disable-next-line no-new-func
    return new Function('s', src)(m.useDesign.getState());
  }, fn);
  const wallsBefore = await store('return s.walls.length');
  await store("s.setTool('wall'); return 0");
  await page.waitForTimeout(400);

  await page.touchscreen.tap(90, 340);
  await page.waitForTimeout(500);
  await page.touchscreen.tap(220, 340);
  await page.waitForTimeout(500);

  const btn = page.locator('.length-entry-btn');
  check('Length button is shown on touch while a chain is open', await btn.isVisible());
  await btn.tap();
  const input = page.locator('.length-entry input');
  check('Length field opens', await input.isVisible());
  let keyEvents = 0;
  await page.exposeFunction('__keySeen', () => { keyEvents++; });
  await page.evaluate(() => {
    for (const t of ['keydown', 'keyup', 'keypress']) document.addEventListener(t, () => window.__keySeen(), true);
  });
  await input.fill('2.5');
  await page.locator('.length-entry-ok').tap();
  await page.waitForTimeout(400);
  check('the field closes after ✓', !(await input.isVisible().catch(() => false)));

  await page.locator('.finish-btn').tap();
  await page.waitForTimeout(600);
  const lengths = await store('return s.walls.map((w) => Math.hypot(w.end.x - w.start.x, w.end.y - w.start.y))');
  const added = lengths.length - wallsBefore;
  check('Finish commits the chain', added >= 2, `walls added ${added}`);
  check('one new wall is 2.5 m long (placed by ✓)', lengths.slice(wallsBefore).some((l) => Math.abs(l - 250) < 0.5),
    lengths.slice(wallsBefore).map((l) => l.toFixed(1)).join(', '));
  check('no keyboard event was involved', keyEvents === 0, `key events ${keyEvents}`);
  check('no page errors', errors.length === 0, errors.join(' | '));
  await ctx.close();
} finally {
  await browser.close();
  stop();
}
console.log(failed ? `\nLENGTH ENTRY (touch ✓): ${failed} failed` : '\nLENGTH ENTRY (touch ✓): all green');
process.exit(failed ? 1 : 0);
