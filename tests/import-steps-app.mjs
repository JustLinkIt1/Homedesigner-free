// The import window says how far an import got (`import_step`), with the fixed words
// Android uses: in the iPhone app and on the web. Runs in Chromium on a build of the app (dist/).
//   * each way through the window sends its steps, in order, once per visit
//   * the user's own plan, first seen in 3D, asks Apple for its rating card once
//   * no file name leaves the browser
//   * on a phone the walls step has one button and a link; the iPad keeps its two buttons
//
//   npm run build && node tests/import-steps-app.mjs
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { chromium } from 'playwright';

const DIST = process.env.DIST ?? 'dist';
if (!existsSync(join(DIST, 'index.html'))) { console.error('no build in dist/: run "npm run build" first'); process.exit(1); }
const MIME = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.pdf': 'application/pdf', '.wasm': 'application/wasm', '.woff2': 'font/woff2' };
const server = createServer((q, r) => {
  let u = decodeURIComponent(q.url.split('?')[0]); if (u.endsWith('/')) u += 'index.html';
  const f = join(DIST, u);
  if (!existsSync(f) || !statSync(f).isFile()) { r.statusCode = 404; r.end(); return; }
  r.setHeader('content-type', MIME[extname(f)] ?? 'application/octet-stream'); r.end(readFileSync(f));
});
await new Promise((ok) => server.listen(0, ok));
const url = `http://localhost:${server.address().port}/?tab=projects`;
let bad = 0;
const check = (name, ok, more = '') => { console.log(`${ok ? '  ok ' : 'FAIL '} ${name}${ok ? '' : `  got: ${more}`}`); if (!ok) bad++; };
const browser = await chromium.launch();

async function visit(platform, size) {
  const ctx = await browser.newContext({ viewport: size, reducedMotion: 'reduce' });
  const page = await ctx.newPage(); page.setDefaultTimeout(30000);
  const sent = []; const bodies = [];
  await page.route((u) => u.hostname !== 'localhost', (r) => {
    if (r.request().url().includes('/v1/events')) { const b = r.request().postData() || '{}'; bodies.push(b); sent.push(...(JSON.parse(b).events ?? [])); }
    return r.fulfill({ status: 202, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, contentType: 'application/json', body: '{}' });
  });
  await page.addInitScript((name) => {
    navigator.sendBeacon = () => false;
    if (name !== 'web') window.CapacitorCustomPlatform = { name, plugins: {} };
    for (const [k, v] of Object.entries({ 'homedesigner.tour.v1': 'done', 'homedesigner.tips.v1': 'dismissed', 'homedesigner.seen3d.v1': '1', 'hd-intro-first-played': '1', 'homedesigner.lang.v1': 'en' })) localStorage.setItem(k, v);
  }, platform);
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.locator('.ps-hero-new').click();
  const open = async () => { await page.locator('.import-btn').first().click(); await page.locator('.modal-body .dropzone').waitFor(); };
  await page.locator('.import-btn').first().waitFor();
  return {
    page, ctx, open, bodies,
    walls: () => page.waitForFunction(() => /\d/.test(document.querySelector('.import-foot .btn.primary')?.textContent ?? '')),
    steps: async () => { await page.waitForTimeout(3500); return sent.splice(0).filter((e) => e.event === 'import_step').map((e) => e.detail).join(); },
  };
}
const plan = { name: 'grandmas-house-12-elm-street.pdf', mimeType: 'application/pdf', buffer: readFileSync(join(DIST, 'sample-floor-plan.pdf')) };

try {
  for (const [platform, label, size] of [['ios', 'iPhone', { width: 390, height: 844 }], ['ios', 'iPad', { width: 1024, height: 1366 }], ['web', 'web', { width: 360, height: 740 }]]) {
    console.log(label);
    let v = await visit(platform, size);
    await v.open();
    const [chooser] = await Promise.all([v.page.waitForEvent('filechooser'), v.page.locator('.dropzone').click()]);
    await chooser.setFiles(plan); await v.walls();
    await v.page.locator('.import-foot .btn.primary').click();
    await v.page.locator('.import-foot').waitFor({ state: 'detached' });
    let got = await v.steps();
    check('own file, traced', got === 'open,file_window,file:pdf,preview:plan,walls_found,trace,result', got);
    check('  the file name is in nothing that was sent', v.bodies.every((b) => !/grandma|elm/i.test(b)));
    await v.ctx.close();

    v = await visit(platform, size);
    await v.open(); await v.page.locator('input[type=file][accept*=pdf]').first().setInputFiles(plan); await v.walls();
    const phone = label !== 'iPad', own = v.page.locator('.import-draw-self'), old = v.page.getByRole('button', { name: 'Use as tracing background' });
    const looks = [await own.count(), await old.count(), await v.page.locator('.import-foot .btn:not(.import-cancel)').count()].join();
    check(phone ? '  one button, and "Draw the walls myself" as a link' : '  both choices are buttons with their old words', looks === (phone ? '1,0,1' : '0,1,2'), looks);
    await (phone ? own : old).click();
    got = await v.steps();
    check('background taken: no "left", no result', got === 'open,file:pdf,preview:plan,walls_found,background', got);
    await v.ctx.close();

    v = await visit(platform, size);
    await v.open(); await v.page.locator('input[type=file][accept*=pdf]').first().evaluate((e) => { e.click = () => e.dispatchEvent(new Event('cancel')); });
    await v.page.locator('.dropzone').click(); await v.page.locator('.import-cancel').click();
    got = await v.steps();
    check('file window closed without a file, then Cancel', got === 'open,file_window,no_file,left:pick', got);
    await v.open(); await v.page.locator('.import-cancel').click();
    got = await v.steps();
    check('  a second try in the same visit adds nothing', got === '', got);
    await v.page.reload(); await v.page.locator('.import-btn').first().waitFor({ timeout: 8000 }).catch(() => v.page.locator('.ps-hero-new').click());
    await v.open(); await v.page.locator('.import-cancel').click();
    got = await v.steps();
    if (platform === 'web') check('  nor after a reload', got === '', got);
    else check('  the app opened again is a new visit', got === 'open,left:pick', got);
    await v.ctx.close();

    v = await visit(platform, size);
    await v.open(); await v.page.locator('input[type=file][accept*=pdf]').first().setInputFiles({ name: 'x.pdf', mimeType: 'application/pdf', buffer: Buffer.from('not a pdf') });
    await v.page.waitForTimeout(2500);
    got = await v.steps();
    check('a broken file: one fixed reason', got === 'open,file:pdf,fail:pdf', got);
    await v.ctx.close();
  }
  // ---- Apple's own rating card: the user's own plan, first seen in 3D ----
  console.log('rating request, iPhone');
  for (const [what, want] of [['our sample PDF', 0], ['their own PDF', 1]]) {
    const w = await visit('ios', { width: 1024, height: 768 }); await w.open();
    if (want) await w.page.locator('input[type=file][accept*=pdf]').first().setInputFiles(plan); else await w.page.getByRole('button', { name: /Try a sample PDF/ }).click();
    await w.walls(); await w.page.locator('.import-foot .btn.primary').click(); await w.page.waitForTimeout(4000);
    const b = w.page.getByRole('button', { name: '3D View' }).first(); if (await b.count()) await b.click(); await w.page.waitForTimeout(12000);
    const n = await w.page.evaluate(() => JSON.parse(localStorage.getItem('homedesigner.review.v2') ?? '{}').requests ?? 0);
    check(`${what} traced and seen in 3D: ${want ? 'asked once' : 'not asked'}`, n === want, String(n));
    await w.ctx.close();
  }
  const v = await visit('ios', { width: 1024, height: 768 });
  // Written right before Apple is asked (reviewPolicy.ts); the call itself is seen in the simulator.
  const asked = () => v.page.evaluate(() => JSON.parse(localStorage.getItem('homedesigner.review.v2') ?? '{}').requests ?? 0);
  const draw = async () => {
    await v.page.locator('.konvajs-content').first().waitFor();
    await v.page.getByRole('button', { name: 'Draw room' }).first().click();
    const b = await v.page.locator('.konvajs-content').first().boundingBox();
    await v.page.mouse.move(b.x + b.width * 0.3, b.y + b.height * 0.3); await v.page.mouse.down();
    await v.page.mouse.move(b.x + b.width * 0.45, b.y + b.height * 0.45, { steps: 6 }); await v.page.mouse.move(b.x + b.width * 0.6, b.y + b.height * 0.6, { steps: 6 }); await v.page.mouse.up();
    await v.page.waitForTimeout(800); await v.page.keyboard.press('Escape');
  };
  const to3d = async (on) => { await v.page.getByRole('button', { name: on ? '3D View' : '2D Plan' }).first().click(); await v.page.waitForTimeout(on ? 12000 : 1500); };
  await draw(); check('drawing in 2D asks nothing', await asked() === 0);
  await to3d(true); check('own plan seen in 3D: asked once', await asked() === 1, String(await asked()));
  check('  no Pro screen came with it', await v.page.locator('.pro-upsell').count() === 0);
  await to3d(false); await v.page.keyboard.press('Escape'); await v.page.waitForTimeout(500);
  if (await v.page.locator('.pro-upsell').count()) await v.page.getByRole('button', { name: /Maybe later|Not now|Close/ }).first().click();
  await to3d(true); check('  a second look asks nothing', await asked() === 1, String(await asked()));
  await v.page.reload(); await v.page.waitForTimeout(3000);
  check('  and it is remembered when the app is opened again (once per install: tests/review-policy.mjs)', await asked() === 1);
  await v.ctx.close();
} finally { await browser.close(); server.close(); }
if (bad) { console.error(`${bad} failed`); process.exit(1); }
console.log('import steps and rating request: all good');
