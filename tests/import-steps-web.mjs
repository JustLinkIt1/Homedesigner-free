// The website's import window says how far an import got (`import_step`), with the
// fixed words the Android app uses. Runs in Chromium on a build of the app (dist/).
//   * each way through the window sends its steps, in order, once per visit
//   * no file name leaves the browser
//   * at phone width the walls step has one button and a link, and the picture is framed
//   * the iPhone app sends none of it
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
    // Konva's own list of stages: where the plan picture is, in pixels of the canvas.
    picture: () => page.evaluate(() => {
      const all = (window.Konva?.stages ?? []).flatMap((s) => s.find('Image').map((i) => ({ r: i.getClientRect(), w: s.width(), h: s.height() })));
      const p = all.sort((a, b) => b.r.width - a.r.width)[0];
      if (!p) return { on: false, at: 'no picture' };
      return { on: p.r.x >= 0 && p.r.y >= 0 && p.r.x + p.r.width <= p.w && p.r.y + p.r.height <= p.h, at: JSON.stringify(p) };
    }),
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
    check('own file, traced', got === 'open,file_window,file:pdf,preview:plan,walls_found,trace,result,walls:6-20', got);
    check('  the file name is in nothing that was sent', v.bodies.every((b) => !/grandma|elm/i.test(b)));
    await v.ctx.close();

    v = await visit('web', size);
    await v.open(); await v.page.locator('input[type=file][accept*=pdf]').first().setInputFiles(plan); await v.walls();
    const own = v.page.locator('.import-draw-self'), old = v.page.getByRole('button', { name: 'Use as tracing background' });
    const looks = [await own.count(), await old.count(), await v.page.locator('.import-foot .btn:not(.import-cancel)').count()].join();
    check(label === 'phone' ? '  one button, and "Draw the walls myself" as a link' : '  both choices are buttons with their old words', looks === (label === 'phone' ? '1,0,1' : '0,1,2'), looks);
    await (label === 'phone' ? own : old).click();
    got = await v.steps();
    check('background taken: no "left", no result', got === 'open,file:pdf,preview:plan,walls_found,background,walls:6-20,later:shown', got);
    const later = v.page.locator('.trace-later .btn');
    check('  the walls it found are one tap away on the plan', /\d/.test(await later.textContent()), await later.textContent());
    if (label === 'phone') {
      let at = await v.picture();
      check('  the whole picture is on the canvas', at.on, at.at);
      for (let i = 0; i < 4; i++) await v.page.getByRole('button', { name: 'Zoom in', exact: true }).click();
      await v.page.waitForTimeout(400); at = await v.picture();
      check('  (zoomed in, it is not)', !at.on, at.at);
      await v.page.getByRole('button', { name: 'Fit to view', exact: true }).click(); await v.page.waitForTimeout(600);
      at = await v.picture();
      check('  "Fit to view" brings it back', at.on, at.at);
    }
    // A wall drawn by hand over the picture says so, once.
    if (label === 'phone') await v.page.getByRole('button', { name: 'Build', exact: true }).click();
    await v.page.getByRole('button', { name: 'Draw walls', exact: true }).first().click(); await v.page.waitForTimeout(600);
    const on = await v.page.locator('.konvajs-content').first().boundingBox();
    const at2 = async (x, y) => { await v.page.mouse.click(on.x + on.width * x, on.y + on.height * y); await v.page.waitForTimeout(700); };
    await at2(0.35, 0.4); await at2(0.65, 0.4); await at2(0.65, 0.6);
    await v.page.keyboard.press('Enter'); await v.page.waitForTimeout(400); await v.page.keyboard.press('Escape');
    got = await v.steps();
    check('  two walls drawn by hand: said once', got === 'drew_wall', got);
    check('  and the button is gone', await later.count() === 0);
    await v.ctx.close();

    // The same choice, and then the button: the walls of this import, as one step.
    v = await visit('web', size);
    await v.open(); await v.page.locator('input[type=file][accept*=pdf]').first().setInputFiles(plan); await v.walls();
    const words = await v.page.locator('.import-foot .btn.primary').textContent();
    await (label === 'phone' ? v.page.locator('.import-draw-self') : v.page.getByRole('button', { name: 'Use as tracing background' })).click();
    const tap = v.page.locator('.trace-later .btn'); await tap.waitFor();
    check('the button on the plan says what the window said', (await tap.textContent()).trim() === words.trim(), `${await tap.textContent()} / ${words}`);
    const saved = () => v.page.evaluate(() => { const all = Object.keys(localStorage).map((k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }); const d = all.map((x) => x?.design ?? x).find((x) => Array.isArray(x?.walls)); return d ? { walls: d.walls.length, rooms: d.rooms.length, picture: !!d.background } : null; });
    await v.steps(); await tap.click(); await v.page.waitForTimeout(1500);
    got = await v.steps();
    check('  tapped: placed, the same result as in the window', got === 'later:tap,later:ok,result', got);
    check('  and gone', await tap.count() === 0);
    const with_ = await saved();
    check('  the plan has its walls and rooms', with_?.walls >= 6 && with_.rooms > 0 && with_.picture, JSON.stringify(with_));
    if (await v.page.getByRole('button', { name: '2D', exact: true }).count()) await v.page.getByRole('button', { name: '2D', exact: true }).first().click();
    await v.page.keyboard.press('Control+z'); await v.page.waitForTimeout(1500);
    const without = await saved();
    check('  one Undo: no walls, the picture is still there, no button', without?.walls === 0 && without.rooms === 0 && without.picture && await tap.count() === 0, JSON.stringify(without));
    await v.ctx.close();

    // Loaded again: the walls are forgotten, so there is no button.
    v = await visit('web', size);
    await v.open(); await v.page.locator('input[type=file][accept*=pdf]').first().setInputFiles(plan); await v.walls();
    await (label === 'phone' ? v.page.locator('.import-draw-self') : v.page.getByRole('button', { name: 'Use as tracing background' })).click();
    await v.page.locator('.trace-later .btn').waitFor(); await v.page.waitForTimeout(1500); await v.page.reload(); await v.page.waitForTimeout(3000);
    check('after a reload: no button', await v.page.locator('.trace-later').count() === 0);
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
  check('the iPhone app sends none of it', got === '', got);
  await v.ctx.close();
} finally { await browser.close(); server.close(); }
if (bad) { console.error(`${bad} failed`); process.exit(1); }
console.log('import steps on the web: all good');
