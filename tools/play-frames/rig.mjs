// Shared setup for the Play phone screenshot set (tools/play-frames).
//
// Serves an app checkout with the Vite DEV server and opens it in a phone-sized
// Chromium. Dev, not `vite preview`, because the dev build exposes the test
// seams (window.useDesign, window.useProStore, window.__r3f) that let a frame be
// set up exactly and reproducibly: which sample, which camera, which panel.
//
//   APP_ROOT   checkout to shoot (default: ../hd-account-deletion = 1.22.44)
//   CAPTURE_SW=1  force software GL (slow; for machines without a GPU)

import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { chromium } from 'playwright';

const here = dirname(fileURLToPath(import.meta.url));
export const PROMO_ROOT = resolve(here, '..', '..');
export const APP_ROOT = resolve(process.env.APP_ROOT || join(PROMO_ROOT, '..', 'hd-account-deletion'));
export const APP_VERSION = JSON.parse(readFileSync(join(APP_ROOT, 'package.json'), 'utf8')).version;

// A 9:16 phone screen, 450x800 CSS px at x2 = 900x1600, which compose.mjs places
// in the frame pixel for pixel. Narrower was tried first: at 360 and 414 px wide
// the app wraps the Import dialog's "Trace 12 walls" button onto three lines
// that spill out of the button.
export const VIEWPORT = process.env.VIEWPORT ? JSON.parse(process.env.VIEWPORT) : { width: 450, height: 800 };
export const SCALE = 2;
const PORT = 4611;
export const BASE = `http://localhost:${PORT}/`;

export async function startRig() {
  const dev = spawn(
    process.execPath,
    [join(APP_ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(PORT), '--strictPort'],
    { cwd: APP_ROOT, stdio: 'ignore' },
  );
  const stop = () => { try { dev.kill(); } catch { /* gone */ } };
  process.on('exit', stop);
  for (let i = 0; ; i++) {
    try { if ((await fetch(BASE)).ok) break; } catch { /* not up yet */ }
    if (i > 160) throw new Error('vite dev server did not start');
    await new Promise((r) => setTimeout(r, 250));
  }
  const sw = process.env.CAPTURE_SW === '1';
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: [
      '--no-sandbox',
      ...(sw
        ? ['--use-gl=angle', '--use-angle=swiftshader']
        : ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl']),
    ],
  });
  return { browser, stop: async () => { await browser.close(); stop(); } };
}

/** A fresh phone context: no intro, no tour, no nudges, EN-GB, quality High. */
export async function newPhone(browser) {
  const ctx = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: SCALE,
    isMobile: true,
    hasTouch: true,
    locale: 'en-GB',
    reducedMotion: 'reduce',
  });
  await ctx.addInitScript((theme) => {
    try {
      localStorage.setItem('hd-intro-enabled', '0');
      localStorage.setItem('hd-intro-first-played', '1');
      localStorage.setItem('homedesigner.tour.v1', 'done');
      localStorage.setItem('homedesigner.tips.v1', 'dismissed');
      localStorage.setItem('homedesigner.seen3d.v1', '1');
      // Settings > 3D quality > High. A real user setting; Auto would grade a
      // headless desktop Chromium pretending to be a phone unpredictably.
      localStorage.setItem('hd-quality', 'high');
      if (theme) localStorage.setItem('homedesigner.theme.v1', theme);
    } catch { /* ignore */ }
  }, process.env.THEME || null);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return { ctx, page, errors };
}
