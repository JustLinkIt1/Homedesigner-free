// Compose the raw captures into the Play phone screenshot set.
//
//   node tools/play-frames/compose.mjs <out-dir>
//
// Writes frame-<n>.png (1080x1920) and thumbs/frame-<n>-160.png (160x284, the
// size Play shows in search) into <out-dir>.
//
// Layout, the same on every frame:
//   - caption band: the top 320 px (16.7%), one line, the app's own typeface
//     (Plus Jakarta Sans 800, self-hosted in public/fonts) in white on the
//     app's brand blue (--brand, #0d63f8, src/index.css)
//   - the phone screen below it at its native 900x1600 pixels (450x800 CSS px
//     at x2), so nothing is resampled and nothing is under the band
// The caption size is fitted once, to the widest caption, and used for all.
//
// Languages (25 Nov):
//   LANG_UI=de|es|pt   which set to compose (default en); raws default to
//                      store/play-frames-raw-<lang>/ when LANG_UI is given
//   CAPTIONS_JSON=<file>  localized caption table, { "de": { "1": "…", … }, "es": …, "pt": … }
//                      English always comes from CAPTIONS below.
// The type size is fitted to the widest caption of EVERY language in the table
// (English included), so all sets carry identical type. A language with no
// captions in the table gets the placeholder band "CAPTION PENDING", which is
// not part of the fit.
import { readFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { PROMO_ROOT, APP_ROOT } from './rig.mjs';

export const CAPTIONS = {
  1: 'Your home in 3D, room by room',
  2: 'Import a plan. Walls traced for you',
  3: 'Draw to scale. Room areas worked out',
  4: 'Furnish every room',
  5: 'Plan your kitchen',
  6: 'Walk through it before you build',
  7: 'A shopping list with every size',
};

const CANVAS = { width: 1080, height: 1920 };
const BAND = 320;
const SCREEN = { width: 900, height: 1600 };
const BRAND = '#0d63f8';
const SIDE = 60; // caption side padding

const LANG_UI = process.env.LANG_UI || 'en';
const TABLE = { en: CAPTIONS, ...(process.env.CAPTIONS_JSON ? JSON.parse(readFileSync(process.env.CAPTIONS_JSON, 'utf8')) : {}) };
TABLE.en = CAPTIONS;
const PENDING = 'CAPTION PENDING';
const hasCaptions = !!TABLE[LANG_UI];
if (hasCaptions) for (const n of Object.keys(CAPTIONS)) if (!TABLE[LANG_UI][n]) throw new Error(`no caption for frame ${n} in ${LANG_UI}`);
const SET = hasCaptions ? TABLE[LANG_UI] : Object.fromEntries(Object.keys(CAPTIONS).map((n) => [n, PENDING]));
const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const rawDir = process.env.RAW_DIR || join(PROMO_ROOT, 'store', process.env.LANG_UI ? `play-frames-raw-${LANG_UI}` : 'play-frames-raw');
const outDir = resolve(process.argv[2] || join(PROMO_ROOT, 'store', 'play-frames'));
mkdirSync(join(outDir, 'thumbs'), { recursive: true });

const b64 = (p) => readFileSync(p).toString('base64');
const font = (f) => `url(data:font/woff2;base64,${b64(join(APP_ROOT, 'public', 'fonts', f))}) format('woff2')`;
const css = (size) => `
  @font-face { font-family: 'Plus Jakarta Sans'; font-weight: 200 800; src: ${font('pjs-latin.woff2')}; }
  @font-face { font-family: 'Plus Jakarta Sans'; font-weight: 200 800; src: ${font('pjs-latin-ext.woff2')}; unicode-range: U+0100-024F, U+1E00-1EFF; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { width: ${CANVAS.width}px; height: ${CANVAS.height}px; background: ${BRAND}; overflow: hidden;
    font-family: 'Plus Jakarta Sans', sans-serif; }
  .band { height: ${BAND}px; display: flex; align-items: center; justify-content: center; padding: 0 ${SIDE}px; }
  .caption { font-size: ${size}px; font-weight: 800; letter-spacing: -0.02em; line-height: 1; color: #fff;
    white-space: nowrap; }
  .screen { display: block; width: ${SCREEN.width}px; height: ${SCREEN.height}px; margin: 0 auto;
    border-radius: 40px 40px 0 0; box-shadow: 0 0 0 3px rgba(255,255,255,0.22), 0 -8px 60px rgba(4,20,70,0.45);
    background: #0a0d14; }
`;
const html = (size, caption, img) => `<!doctype html><html><head><meta charset="utf-8"><style>${css(size)}</style></head>
<body><div class="band"><div class="caption">${esc(caption)}</div></div>${img ? `<img class="screen" src="data:image/png;base64,${img}">` : ''}</body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: CANVAS, deviceScaleFactor: 1 });

// One type size for the whole set: the largest at which the longest caption
// still fits on one line inside the side padding.
// Measured, not counted: the widest caption of every language in the table.
let longest = '', w100 = 0;
for (const [lang, set] of Object.entries(TABLE)) for (const c of Object.values(set)) {
  await page.setContent(html(100, c, null));
  await page.evaluate(() => document.fonts.ready);
  const w = await page.evaluate(() => document.querySelector('.caption').getBoundingClientRect().width);
  if (w > w100) { w100 = w; longest = `${lang}: ${c}`; }
}
console.log(`set: ${LANG_UI}${hasCaptions ? '' : ' (no captions in the table: placeholder band)'}; fitted across: ${Object.keys(TABLE).join(', ')}`);
const size = Math.floor((100 * (CANVAS.width - 2 * SIDE)) / w100);
console.log(`caption type: Plus Jakarta Sans 800, ${size}px (fitted to "${longest}")`);

for (const [n, caption] of Object.entries(SET)) {
  const raw = join(rawDir, `raw-${n}.png`);
  if (!existsSync(raw)) {
    console.log(`frame ${n}: missing ${raw}`);
    continue;
  }
  await page.setContent(html(size, caption, b64(raw)));
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => {
    const i = document.querySelector('.screen');
    return i.complete && i.naturalWidth > 0;
  });
  const nat = await page.evaluate(() => {
    const i = document.querySelector('.screen');
    const c = document.querySelector('.caption').getBoundingClientRect();
    return { w: i.naturalWidth, h: i.naturalHeight, top: i.getBoundingClientRect().top, capW: Math.round(c.width), font: getComputedStyle(document.querySelector('.caption')).fontFamily, loaded: document.fonts.check("800 40px 'Plus Jakarta Sans'") };
  });
  if (nat.w !== SCREEN.width || nat.h !== SCREEN.height) console.log(`frame ${n}: WARNING raw is ${nat.w}x${nat.h}, expected ${SCREEN.width}x${SCREEN.height}`);
  await page.screenshot({ path: join(outDir, `frame-${n}.png`) });
  console.log(`frame ${n}: "${caption}" caption ${nat.capW}px wide, screen top at ${nat.top}px, font loaded ${nat.loaded}`);
}

// 160 px thumbnails, downscaled from the finished frames.
const tp = await browser.newPage({ viewport: { width: 160, height: 284 }, deviceScaleFactor: 1 });
for (const n of Object.keys(CAPTIONS)) {
  const f = join(outDir, `frame-${n}.png`);
  if (!existsSync(f)) continue;
  await tp.setContent(`<body style="margin:0"><canvas width="160" height="284"></canvas></body>`);
  await tp.evaluate(async (src) => {
    const bmp = await createImageBitmap(await (await fetch(src)).blob(), { resizeWidth: 160, resizeHeight: 284, resizeQuality: 'high' });
    document.querySelector('canvas').getContext('2d').drawImage(bmp, 0, 0);
  }, `data:image/png;base64,${b64(f)}`);
  await tp.screenshot({ path: join(outDir, 'thumbs', `frame-${n}-160.png`) });
}
await browser.close();
console.log(`wrote frames and thumbs to ${outDir}`);
