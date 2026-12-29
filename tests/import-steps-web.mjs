// The website's import window says how far an import got (`import_step`), with the
// fixed words the Android app uses. Runs in Chromium on a build of the app (dist/).
//   * each way through the window sends its steps, in order, once per visit
//   * nothing on the screen differs, and no file name leaves the browser
//   * the iPhone app sends the same steps (tests/import-steps-app.mjs has the rest)
//
//   npm run build && node tests/import-steps-web.mjs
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
  for (const [label, size] of [['phone', { width: 360, height: 740 }], ['desktop', { width: 1280, height: 800 }]]) {
    console.log(label);
    let v = await visit('web', size);
    await v.open();
    const [chooser] = await Promise.all([v.page.waitForEvent('filechooser'), v.page.locator('.dropzone').click()]);
    await chooser.setFiles(plan); await v.walls();
    await v.page.locator('.import-foot .btn.primary').click();
    await v.page.locator('.import-foot').waitFor({ state: 'detached' });
    let got = await v.steps();
    check('own file, traced', got === 'open,file_window,file:pdf,preview:plan,walls_found,trace,result', got);
    check('  the file name is in nothing that was sent', v.bodies.every((b) => !/grandma|elm/i.test(b)));
    await v.ctx.close();

    v = await visit('web', size);
    await v.open(); await v.page.locator('input[type=file][accept*=pdf]').first().setInputFiles(plan); await v.walls();
    check('  both choices are still buttons with today\'s words', await v.page.getByRole('button', { name: 'Use as tracing background' }).count() === 1);
    await v.page.getByRole('button', { name: 'Use as tracing background' }).click();
    got = await v.steps();
    check('background taken: no "left", no result', got === 'open,file:pdf,preview:plan,walls_found,background', got);
    await v.ctx.close();

    v = await visit('web', size);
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
    check('  nor after a reload', got === '', got);
    await v.ctx.close();

    v = await visit('web', size);
    await v.open(); await v.page.locator('input[type=file][accept*=pdf]').first().setInputFiles({ name: 'x.pdf', mimeType: 'application/pdf', buffer: Buffer.from('not a pdf') });
    await v.page.waitForTimeout(2500);
    got = await v.steps();
    check('a broken file: one fixed reason', got === 'open,file:pdf,fail:pdf', got);
    await v.ctx.close();
  }
  const v = await visit('ios', { width: 390, height: 844 });
  await v.open(); await v.page.locator('.import-cancel').click();
  const got = await v.steps();
  check('the iPhone app (since 1.23.25) sends the same steps', got === 'open,left:pick', got);
  await v.ctx.close();
} finally { await browser.close(); server.close(); }
if (bad) { console.error(`${bad} failed`); process.exit(1); }
console.log('import steps on the web: all good');
