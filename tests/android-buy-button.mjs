// Android's Pro screen on small phones: the buy button and the renewal line are in view
// as soon as it opens, nothing lies over them, and the rest of the sheet can be reached.
// The real ProUpsellModal, store, words and index.css, in Chromium with a fake Android.
//
//   node tests/android-buy-button.mjs
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const root = process.cwd().replaceAll('\\', '/');
const dir = mkdtempSync(join(tmpdir(), 'hdbuybutton-'));
const core = join(dir, 'core.ts');
writeFileSync(core, `
import { Capacitor as real } from '${root}/node_modules/@capacitor/core/dist/index.js';
export * from '${root}/node_modules/@capacitor/core/dist/index.js';
const platform = new URLSearchParams(location.search).get('p');
export const Capacitor = new Proxy(real, { get(target, key) {
  if (key === 'isNativePlatform') return () => true;
  if (key === 'getPlatform') return () => platform;
  return Reflect.get(target, key);
} });
`);
writeFileSync(join(dir, 'entry.tsx'), `
import { createRoot } from 'react-dom/client';
import { LazyMotion, domMax } from 'framer-motion';
import ProUpsellModal from '${root}/src/components/ProUpsellModal.tsx';
import { useProStore } from '${root}/src/store/proStore.ts';
import { useLang } from '${root}/src/lib/i18n.ts';
Object.assign(window, { pro: useProStore, lang: useLang });
createRoot(document.getElementById('root')!).render(<LazyMotion features={domMax} strict><ProUpsellModal /></LazyMotion>);
`);
await build({
  entryPoints: [join(dir, 'entry.tsx')], bundle: true, format: 'esm', outfile: join(dir, 'app.js'), logLevel: 'error', jsx: 'automatic',
  nodePaths: [`${root}/node_modules`],
  plugins: [{ name: 'fake-android', setup(b) { b.onResolve({ filter: /^@capacitor\/core$/ }, (a) => (a.importer === core ? undefined : { path: core })); } }],
  define: { 'import.meta.env': '{"BASE_URL":"/","DEV":false,"PROD":true}', __APP_VERSION__: '"0.0.0-test"', 'process.env.NODE_ENV': '"production"' },
});
const js = readFileSync(join(dir, 'app.js'), 'utf8');
rmSync(dir, { recursive: true, force: true });
const css = readFileSync('src/index.css', 'utf8');

let failures = 0;
let passes = 0;
const check = (name, ok, detail = '') => {
  if (ok) { passes++; console.log(`PASS  ${name}`); } else { failures++; console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`); }
};

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
/** Every request is answered here; nothing goes out. */
async function open(platform, width, height) {
  const page = await browser.newPage({ viewport: { width, height }, isMobile: true, hasTouch: true });
  await page.route('**/*', (route) => {
    const { hostname, pathname } = new URL(route.request().url());
    if (hostname !== 'app.test') return route.abort();
    if (pathname === '/app.js') return route.fulfill({ contentType: 'text/javascript', body: js });
    if (pathname === '/index.css') return route.fulfill({ contentType: 'text/css', body: css });
    if (pathname.endsWith('.woff2')) return route.fulfill({ contentType: 'font/woff2', body: readFileSync(`public/fonts/${pathname.split('/').pop()}`) });
    return route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/index.css"><div id="root"></div><script type="module" src="/app.js"></script>' });
  });
  await page.goto(`https://app.test/?p=${platform}`);
  await page.waitForFunction(() => window.pro);
  return page;
}
const show = (page, state) => page.evaluate(async ({ lang = 'en', big = false, note, only, busy = false, trigger = null }) => {
  const wait = (ms) => new Promise((go) => { setTimeout(go, ms); });
  const { pro } = window;
  pro.setState({ upsellOpen: false, buyWait: null, busy: false });
  window.lang.getState().setPref(lang);
  for (let i = 0; i < 200 && (window.lang.getState().lang !== lang || document.querySelector('.modal')); i++) await wait(10);
  if (big && !window.bigText) { // Android's largest common text size, as the web view applies it
    window.bigText = true;
    const grow = (rules) => { for (const rule of rules) { if (/^[\d.]+px$/.test(rule.style?.fontSize ?? '')) rule.style.fontSize = `${parseFloat(rule.style.fontSize) * 1.5}px`; if (rule.cssRules) grow(rule.cssRules); } };
    grow(document.styleSheets[0].cssRules);
  }
  const plan = (id, label, priceLabel, priceMicros) => ({ id, label, priceLabel, priceMicros, currency: 'VND' });
  const plans = [plan('monthly', 'Monthly', '79.000,00 ₫', 79e9), plan('yearly', 'Yearly', '499.000,00 ₫', 499e9), plan('lifetime', 'Lifetime', '1.299.000,00 ₫', 1299e9)];
  pro.setState({ plans: only ? plans.filter((p) => p.id === only) : plans, priceLabel: '1.299.000,00 ₫' });
  await wait(20);
  pro.getState().openUpsell(trigger && 'projects', trigger, trigger ? () => {} : null);
  await wait(230);
  if (busy) pro.setState({ busy: true });
  if (note) pro.setState({ buyWait: { planID: 'yearly', auto: false, back: note === 'back', earlier: false, opens: 0 } });
  await document.fonts.ready;
  await wait(80);
}, state);
const look = (page) => page.evaluate(() => {
  const box = (selector) => { const e = document.querySelector(selector); return e && e.getBoundingClientRect(); };
  const button = document.querySelector('.pro-buy');
  const b = button.getBoundingClientRect();
  const sheet = box('.modal');
  const bar = box('.pro-buybar');
  const terms = box('.pro-billing-terms');
  const note = box('.pro-wait');
  const covered = [[0.5, 0.5], [0.1, 0.2], [0.9, 0.2], [0.1, 0.8], [0.9, 0.8]]
    .some(([x, y]) => !button.contains(document.elementFromPoint(b.left + b.width * x, b.top + b.height * y)));
  return {
    button: b.top >= sheet.top && b.bottom <= Math.min(sheet.bottom, innerHeight) && !covered,
    terms: !terms || terms.bottom <= sheet.bottom,
    note: !note || (note.top >= sheet.top - 1 && note.bottom <= (bar?.top ?? sheet.bottom) + 1),
    text: `button ${Math.round(b.top)}-${Math.round(b.bottom)}, sheet ends at ${Math.round(sheet.bottom)}, covered ${covered}, note ${note && `${Math.round(note.top)}-${Math.round(note.bottom)}`}, strip from ${bar && Math.round(bar.top)}`,
  };
});

const STATES = {
  'opened directly': {},
  'import wall': { trigger: 'projects:import' },
  'Google Play note': { note: 'down', noteInView: true },
  'Google Play is back': { note: 'back', noteInView: true },
  'one plan only': { only: 'lifetime' },
  busy: { busy: true },
};
for (const height of [640, 592]) {
  const page = await open('android', 360, height);
  for (const big of [false, true]) for (const lang of ['en', 'de', 'ru']) for (const [name, { noteInView, ...state }] of Object.entries(STATES)) {
    await show(page, { ...state, lang, big });
    const seen = await look(page);
    check(`360x${height} ${lang}${big ? ' 150% text' : ''}, ${name}: buy button and renewal line in view`, seen.button && seen.terms && (big || !noteInView || seen.note), seen.text);
  }
  await page.close();
}

{ // moving about in the sheet
  const page = await open('android', 360, 592);
  await show(page, { lang: 'de', trigger: 'projects:import' });
  const at = () => page.evaluate(() => Math.round(document.querySelector('.modal').scrollTop));
  const clear = (n) => page.evaluate((i) => document.querySelectorAll('.pro-plan')[i].getBoundingClientRect().bottom <= document.querySelector('.pro-buybar').getBoundingClientRect().top, n);
  check('it opens at the top, with focus on the chosen plan', (await at()) === 0 && await page.evaluate(() => document.activeElement.matches('.pro-plan.selected')));
  check('the strip shows that there is more below', await page.evaluate(() => document.querySelector('.pro-buybar').hasAttribute('data-stuck')));
  await page.evaluate(() => document.querySelectorAll('.pro-plan')[2].click());
  check('a tapped plan behind the strip comes clear of it', (await clear(2)) && (await at()) > 0, String(await at()));
  const before = await at();
  await page.evaluate(() => document.querySelectorAll('.pro-plan')[1].click());
  await page.waitForTimeout(60);
  check('a plan in full view does not move when tapped', (await at()) === before, `${before} -> ${await at()}`);
  await page.evaluate(() => { document.querySelector('.modal').scrollTop = 0; document.querySelectorAll('.pro-plan')[0].focus({ preventScroll: true }); });
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  check('Tab to a plan behind the strip brings it clear', await page.evaluate(() => document.activeElement === document.querySelectorAll('.pro-plan')[2]) && await clear(2));
  await page.evaluate(() => { document.querySelector('.modal').scrollTop = 1e5; });
  await page.waitForTimeout(60);
  check('at the end every link is in view, below the strip, and the soft edge is gone', await page.evaluate(() => {
    const end = document.querySelector('.modal').getBoundingClientRect().bottom;
    const strip = document.querySelector('.pro-buybar');
    const links = [...document.querySelectorAll('.pro-restore, .pro-later, .pro-replace')];
    return links.length >= 3 && !strip.hasAttribute('data-stuck') && links.every((l) => { const r = l.getBoundingClientRect(); return r.top >= strip.getBoundingClientRect().bottom - 1 && r.bottom <= end && l.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); });
  }));
  await page.close();
}
{
  const page = await open('ios', 360, 640);
  await show(page, {});
  check('the iPhone screen has no strip', await page.evaluate(() => !document.querySelector('.pro-buybar, .pro-classic') && getComputedStyle(document.querySelector('.pro-actions')).display === 'flex'));
  await page.close();
}
await browser.close();
console.log(failures ? `\nANDROID BUY BUTTON: ${failures} failing, ${passes} passing` : `\nANDROID BUY BUTTON: all ${passes} green`);
process.exit(failures ? 1 : 0);
