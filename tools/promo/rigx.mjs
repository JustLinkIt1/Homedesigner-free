// Shared setup for the promo-video captures (tools/promo). Builds on the
// play-frames rig (vite DEV server of APP_ROOT, GPU Chromium, FREE app state).
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { PROMO_ROOT, APP_ROOT, APP_VERSION, BASE } from '../play-frames/rig.mjs';
export { PROMO_ROOT, APP_ROOT, APP_VERSION, BASE };

// LAYOUT=land: 880x407 CSS px (widest viewport that still gets the phone
// layout, breakpoint 880) at x2.182 -> 1920x888, placed 1:1 under the 192 px
// caption band of the 16:9 cut.
// LAYOUT=port: 450x692 at x2.4 -> 1080x1661, placed 1:1 in the 9:16 cut.
export const LAYOUT = process.env.LAYOUT === 'port' ? 'port' : 'land';
export const VIEWPORT = LAYOUT === 'port' ? { width: 450, height: 692 } : { width: 880, height: 407 };
export const SCALE = LAYOUT === 'port' ? 2.4 : 1920 / 880;

/** Vite DEV server of APP_ROOT (one at a time: node_modules is shared) and a GPU Chromium. */
export async function startRig() {
  const dev = spawn(process.execPath, [join(APP_ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', new URL(BASE).port, '--strictPort'],
    { cwd: APP_ROOT, stdio: 'ignore' });
  const kill = () => { try { dev.kill(); } catch { /* gone */ } };
  process.on('exit', kill);
  for (let i = 0; ; i++) {
    try { if ((await fetch(BASE)).ok) break; } catch { /* not up yet */ }
    if (i > 160) throw new Error('vite dev server did not start');
    await new Promise((res) => setTimeout(res, 250));
  }
  const browser = await chromium.launch({
    args: ['--no-sandbox', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl'],
  });
  return { browser, stop: async () => { await browser.close(); kill(); } };
}
export const WORK = join(PROMO_ROOT, 'store', 'promo-work', LAYOUT);
mkdirSync(WORK, { recursive: true });

export async function newPhone(browser) {
  const ctx = await browser.newContext({
    viewport: VIEWPORT, deviceScaleFactor: SCALE, isMobile: true, hasTouch: true, locale: 'en-GB',
  });
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem('hd-intro-enabled', '0');
      localStorage.setItem('hd-intro-first-played', '1');
      localStorage.setItem('homedesigner.tour.v1', 'done');
      localStorage.setItem('homedesigner.tips.v1', 'dismissed');
      localStorage.setItem('homedesigner.seen3d.v1', '1');
      localStorage.setItem('hd-quality', 'high');
    } catch { /* ignore */ }
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return { ctx, page, errors };
}

/** Recorder built on page.screenshot (device pixels; the CDP screencast only
 *  gives CSS pixels unless Chromium runs at a forced scale, and then it drops to
 *  ~3 fps). Two ways to get frames, mixable in one recording:
 *    - a background loop that shoots as fast as it can (about 8-12 fps) while
 *      the script drives the UI in real time; frames keep their real timing;
 *    - still(fn): the loop pauses and fn(snap) shoots frame by frame, each snap
 *      counted as 1/30 s. For motion the script itself steps (camera moves, the
 *      pointer while drawing), which gives a true 30 fps.
 *  Frames go to WORK/<name>/ with an ffconcat list; marks.json holds named time
 *  marks (seconds on the recording's own clock) that compose.mjs cuts on. */
export async function record(page, name, body) {
  const dir = join(WORK, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const now = () => Date.now() / 1000;
  const frames = [];
  const t0 = now();
  let pausedTotal = 0;
  let pauseStart = null;
  let manual = 0;
  let running = true;
  const vnow = () => (pauseStart ?? now()) - t0 - pausedTotal + manual / 30;
  const shoot = async (v) => {
    const buf = await page.screenshot({ type: 'jpeg', quality: 95 });
    const file = `f${String(frames.length).padStart(5, '0')}.jpg`;
    writeFileSync(join(dir, file), buf);
    frames.push({ file, v });
  };
  let busy = Promise.resolve();
  const loop = (async () => {
    while (running) {
      if (pauseStart !== null) { await new Promise((res) => setTimeout(res, 15)); continue; }
      const v = vnow();
      busy = shoot(v).catch(() => {});
      await busy;
    }
  })();
  const marks = {};
  const mark = (label) => { marks[label] = +vnow().toFixed(3); };
  const still = async (fn) => {
    pauseStart = now();
    await busy;
    await fn(async () => { await shoot(vnow()); manual++; });
    pausedTotal += now() - pauseStart;
    pauseStart = null;
  };
  await body(mark, still);
  await page.waitForTimeout(200);
  running = false;
  await loop;
  const vEnd = vnow();
  if (!frames.length) throw new Error('no frames for ' + name);
  let list = 'ffconcat version 1.0\n';
  frames.forEach((f, i) => {
    const next = i + 1 < frames.length ? frames[i + 1].v : vEnd;
    list += `file ${f.file}\nduration ${Math.max(0.001, next - f.v).toFixed(4)}\n`;
  });
  list += `file ${frames[frames.length - 1].file}\n`;
  writeFileSync(join(dir, 'list.ffconcat'), list);
  writeFileSync(join(dir, 'marks.json'), JSON.stringify({ frames: frames.length, duration: +vEnd.toFixed(3), marks }, null, 1));
  console.log(`recorded ${name}: ${frames.length} frames, ${vEnd.toFixed(1)}s, marks ${JSON.stringify(marks)}`);
}
