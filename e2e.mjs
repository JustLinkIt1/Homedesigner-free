// node e2e.mjs <dist> <label> <off|edits|shown> <chromium|webkit> : the built site, played as a visitor; nothing leaves this PC
import * as pw0 from 'playwright';
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
const pw = pw0;
const [dist, label, mode, engine = 'chromium'] = process.argv.slice(2);
const T = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.pdf': 'application/pdf', '.wasm': 'application/wasm', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };
const server = createServer((q, a) => { let p = join(dist, decodeURIComponent(new URL(q.url, 'http://x').pathname)); if (existsSync(p) && statSync(p).isDirectory()) p = join(p, 'index.html'); if (!existsSync(p)) { a.writeHead(404); a.end(); return; } a.writeHead(200, { 'content-type': T[extname(p)] ?? 'application/octet-stream' }); a.end(readFileSync(p)); }).listen(0);
const base = `http://localhost:${server.address().port}/${existsSync(join(dist, 'app/index.html')) ? 'app/' : ''}?tab=projects`;
let bad = 0; const check = (n, ok, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  [${label} ${engine}] ${n}${ok ? '' : ` -- ${x}`}`); if (!ok) bad++; };
const b = await pw[engine].launch();
const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'light', locale: 'en-US', reducedMotion: 'reduce' });
await ctx.route((u) => u.hostname !== 'localhost', (r) => r.abort());
await ctx.addInitScript(() => { localStorage.setItem('homedesigner.tour.v1', 'done'); localStorage.setItem('hd-intro-first-played', '1'); localStorage.setItem('homedesigner.theme.v1', 'light'); localStorage.setItem('homedesigner.seen3d.v1', '1'); });
const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
const body = () => p.evaluate(() => document.body.innerText);
const click = (l, sel = 'button') => p.evaluate(([s, t]) => { const x = [...document.querySelectorAll(s)].find((e) => e.textContent.includes(t) && e.offsetParent !== null); x?.click(); return !!x; }, [sel, l]);
const held = () => p.evaluate(() => JSON.parse(localStorage.getItem('homedesigner.heldPlans.v1') ?? '{}'));
const wait = (ms) => p.waitForTimeout(ms);
const open = async () => { await p.goto(base, { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => document.querySelectorAll('button').length > 5, null, { timeout: 60000 }); await wait(2500); };
const on = mode !== 'off';
const SHOTS = process.env.SHOTS;
const shot = async (name, dark = false) => { if (!SHOTS || engine !== 'chromium') return;
  if (dark) { await p.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); }
  for (const [w, h] of [[360, 740], [1280, 800]]) { await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(700);
    const over = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1); if (over) check(`${name} ${w}: no sideways scroll`, false);
    await p.screenshot({ path: `${SHOTS}/${name}-${w}x${h}${dark ? '-dark' : ''}.png` }); }
  if (dark) await p.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
};
try {
  await open();
  check('import chosen', await click('Import a 2D plan')); await p.locator('.dropzone').waitFor(); await wait(500);
  check(on ? 'said before the import' : 'no new line before the import', (await body()).includes('Keeping it needs Pro') === on);
  if (mode === 'edits') await shot('1-import-line');
  await p.locator('input[type=file]').first().setInputFiles({ name: 'myplan.pdf', mimeType: 'application/pdf', buffer: readFileSync(join(dist, 'sample-floor-plan.pdf')) });
  await p.waitForFunction(() => /Trace \d+ walls/.test(document.querySelector('.modal-foot')?.innerText ?? ''), null, { timeout: 60000 });
  if (mode === 'edits') await shot('2-preview-line');
  await p.locator('.modal-foot .btn.primary').click(); await p.locator('.dropzone, .trace-preview').first().waitFor({ state: 'detached' }); await wait(4500);
  check('held note', (Object.keys(await held()).length === 1) === on);
  check('Pro screen right after', !!(await p.locator('.pro-upsell').count()) === (mode === 'shown'), (await body()).slice(0, 300));
  if (mode === 'shown') { await shot('5-pro-shown'); await p.locator('.pro-later').click(); await wait(800); }
  check('"Not kept yet" in the editor', (await body()).includes('Not kept yet') === on);
  if (mode === 'edits') { await shot('3-editor-bar'); await shot('3-editor-bar', true); if (SHOTS && engine === 'chromium') { await p.setViewportSize({ width: 1366, height: 650 }); await p.waitForTimeout(800); await p.locator('.tool-dock button').filter({ hasText: /door/i }).or(p.locator('.tool-dock button[aria-label*="oor"]')).first().click({ timeout: 4000 }).catch(() => {}); await p.waitForTimeout(700); await p.screenshot({ path: `${SHOTS}/3b-editor-bar-1366x650.png` }); await p.keyboard.press('Escape'); await p.setViewportSize({ width: 1280, height: 800 }); } }
  await wait(1200);
  const id = Object.keys(await held())[0] ?? await p.evaluate(() => localStorage.getItem('homedesigner.activeProject.v1'));
  await p.reload({ waitUntil: 'domcontentloaded' }); await wait(3500);
  check('after a reload the project is there', (await p.evaluate((i) => JSON.parse(localStorage.getItem(`homedesigner.project.${i}`))?.walls?.length ?? 0, id)) > 0);
  if (mode === 'edits') {
    await p.evaluate(() => { const k = 'homedesigner.heldPlans.v1', h = JSON.parse(localStorage.getItem(k)); for (const i in h) { h[i].at -= 2 * 86400000; h[i].edits = 10; } localStorage.setItem(k, JSON.stringify(h)); sessionStorage.clear(); });
    await open(); await shot('6-card-free');
    await click('Continue'); await wait(1000);
    check('back within 7 days: "Your plan is still here"', /still here/.test(await body())); await shot('8-back-notice');
    await click('Keep editing'); await wait(3500);
    check('the greeting comes alone', !(await p.locator('.pro-upsell').count()));
    await p.setViewportSize({ width: 1280, height: 800 }); await p.getByRole('button', { name: /rotate.*(right|clockwise)|90/i }).last().click(); await wait(4500);
    check('10 changes made: then the Pro screen', !!(await p.locator('.pro-upsell').count())); await shot('4-pro-after-10'); await shot('4-pro-after-10', true);
    await p.locator('.pro-later').click(); await wait(3500);
    check('and only once, editing goes on', !(await p.locator('.pro-upsell').count()) && !!(await p.locator('.stage-wrap').count()));
  }
  if (on) {
    await p.evaluate(() => { const k = 'homedesigner.heldPlans.v1', h = JSON.parse(localStorage.getItem(k)); for (const i in h) h[i].at -= 8 * 86400000; localStorage.setItem(k, JSON.stringify(h)); sessionStorage.clear(); });
    await open(); check('locked: told once', /locked, not lost/.test(await body()), (await body()).slice(0, 400)); if (mode === 'edits') await shot('9-locked-notice'); await click('Close'); await wait(700); if (mode === 'edits') await shot('7-card-locked');
    await click('Continue'); await wait(1500);
    check('locked: Continue opens the Pro screen, not the plan', !!(await p.locator('.pro-upsell').count()) && !(await p.locator('.stage-wrap').count()));
    if (mode === 'edits') await shot('10-pro-locked');
    await p.locator('.pro-later').click(); await wait(700);
    check('locked: an own drawing can be started', (await click('Start from scratch')) && (await wait(1800), !!(await p.locator('.stage-wrap').count())) && !(await p.locator('.pro-upsell').count()));
    // Project files: as the held plan, or at the lock.
    const file = await p.evaluate((i) => ({ app: 'homedesigner-free', version: 1, ...JSON.parse(localStorage.getItem(`homedesigner.project.${i}`)), projectName: 'From a file' }), id);
    const openFile = async (extra) => { await open(); const [c] = await Promise.all([p.waitForEvent('filechooser'), click('Open project file')]); await c.setFiles({ name: 'plan.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...file, ...extra })) }); await wait(3000); };
    await openFile({ heldSince: Date.now() - 86400000 });
    check('file of a held plan: opens as the held plan', !!(await p.locator('.stage-wrap').count()) && (await body()).includes('Not kept yet'));
    await openFile({});
    check('file without a date: opens free', !!(await p.locator('.stage-wrap').count()) && !(await body()).includes('Not kept yet'));
    await openFile({ heldSince: Date.now() - 9 * 86400000 });
    check('file past its 7 days: the lock, on the projects screen', !(await p.locator('.stage-wrap').count()) && !!(await p.locator('.pro-upsell').count()) && /Needs Pro to open/.test(await body()));
    await p.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await open(); const txt = await body();
    check('browser data gone (Safari after 7 days): an ordinary first visit, nothing about a locked plan', !/locked|Needs Pro to open|Not kept/i.test(txt) && /No project yet/.test(txt), txt.slice(0, 300));
  } else {
    await p.evaluate(() => localStorage.setItem('homedesigner.heldPlans.v1', '{"abcdef12":{"at":1}}'));
    await open(); await click('Continue'); await wait(3500);
    const seen = [await p.locator('.stage-wrap').count(), await p.locator('.pro-upsell').count(), /.{0,30}(Not kept|locked).{0,30}/i.exec(await body())?.[0] ?? ''];
    check('Continue opens the plan', seen[0] > 0 && seen[1] === 0 && !seen[2], JSON.stringify(seen) + (await body()).slice(0, 200));
  }
} catch (e) { bad++; console.log('FATAL', String(e).slice(0, 500)); }
check('no page errors', errs.length === 0, errs.join(' ; '));
await b.close(); server.close(); process.exit(bad ? 1 : 0);
