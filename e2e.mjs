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
const on = mode !== 'off'; const MAIN = 'shown'; const ASKS = mode === 'shown' ? /Your plan is in\. Want to save it/ : /Save the plan you.re working on/;
const SHOTS = process.env.SHOTS;
const shot = async (name, dark = false) => { if (!SHOTS || engine !== 'chromium') return;
  if (dark) { await p.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); }
  for (const [w, h] of [[360, 740], [1280, 800]]) { await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(700);
    const over = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1); if (over) check(`${name} ${w}: no sideways scroll`, false);
    await p.screenshot({ path: `${SHOTS}/${name}-${w}x${h}${dark ? '-dark' : ''}.png` }); }
  if (dark) await p.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
};
// Another visit (tab closed), `min` minutes after the last change.
const later = (min, extra = {}) => p.evaluate(([m, x]) => { const k = 'homedesigner.heldPlans.v1', h = JSON.parse(localStorage.getItem(k)); for (const i in h) Object.assign(h[i], { at: h[i].at - m * 60000, last: h[i].last - m * 60000 }, x); localStorage.setItem(k, JSON.stringify(h)); sessionStorage.clear(); }, [min, extra]);
try {
  await open();
  check('import chosen', await click('Import a 2D plan')); await p.locator('.dropzone').waitFor(); await wait(500);
  check(on ? 'said before the import' : 'no new line before the import', (await body()).includes('Saving it needs Pro') === on);
  if (mode === MAIN) await shot('1-import-line');
  await p.locator('input[type=file]').first().setInputFiles({ name: 'myplan.pdf', mimeType: 'application/pdf', buffer: readFileSync(join(dist, 'sample-floor-plan.pdf')) });
  await p.waitForFunction(() => /Trace \d+ walls/.test(document.querySelector('.modal-foot')?.innerText ?? ''), null, { timeout: 60000 });
  if (mode === MAIN) await shot('2-preview-line');
  await p.locator('.modal-foot .btn.primary').click(); await p.locator('.dropzone, .trace-preview').first().waitFor({ state: 'detached' }); await wait(4500);
  check('held note', (Object.keys(await held()).length === 1) === on);
  check('Pro screen right after', !!(await p.locator('.pro-upsell').count()) === (mode === 'shown'), (await body()).slice(0, 300));
  if (mode === 'shown') { await shot('5-pro-shown'); await p.locator('.pro-later').click(); await wait(800); }
  check('"Not saved" in the editor', (await body()).includes('Not saved') === on);
  if (mode === MAIN) { await shot('3-editor-bar'); await shot('3-editor-bar', true); if (SHOTS && engine === 'chromium') { await p.setViewportSize({ width: 1366, height: 650 }); await p.waitForTimeout(800); await p.locator('.tool-dock button').filter({ hasText: /door/i }).or(p.locator('.tool-dock button[aria-label*="oor"]')).first().click({ timeout: 4000 }).catch(() => {}); await p.waitForTimeout(700); await p.screenshot({ path: `${SHOTS}/3b-editor-bar-1366x650.png` }); await p.keyboard.press('Escape'); await p.setViewportSize({ width: 1280, height: 800 }); } }
  await wait(1200);
  const id = Object.keys(await held())[0] ?? await p.evaluate(() => localStorage.getItem('homedesigner.activeProject.v1'));
  await p.reload({ waitUntil: 'domcontentloaded' }); await wait(3500);
  check('after a reload the project is there', (await p.evaluate((i) => JSON.parse(localStorage.getItem(`homedesigner.project.${i}`))?.walls?.length ?? 0, id)) > 0);
  if (on) {
    await later(20, { edits: 10, asked: false }); await open(); await shot('6-card-free');
    await click('Continue'); await wait(5000);
    check('back 20 minutes later: the plan opens, and the Pro screen that was due comes', !!(await p.locator('.stage-wrap').count()) && !!(await p.locator('.pro-upsell').count()) && ASKS.test(await body()), (await body()).slice(0, 300));
    check('and offers sign-in to someone who has Pro', /Already have Pro\? Sign in|Sign in with Google/.test(await body()));
    await shot('4-pro-again'); await shot('4-pro-again', true);
    await p.locator('.pro-later').click(); await wait(3500);
    check('only once, editing goes on', !(await p.locator('.pro-upsell').count()) && !!(await p.locator('.stage-wrap').count()));
  }
  if (on) {
    await later(1440);
    await open(); check('locked: told once', /locked, not lost/.test(await body()), (await body()).slice(0, 400)); if (mode === MAIN) await shot('9-locked-notice'); check('the lock message offers sign-in', /Already have Pro\? Sign in/.test(await body())); await click('Close'); await wait(700); if (mode === MAIN) await shot('7-card-locked');
    await click('Continue'); await wait(1500);
    check('locked: Continue opens the Pro screen, not the plan', !!(await p.locator('.pro-upsell').count()) && !(await p.locator('.stage-wrap').count()));
    if (mode === MAIN) await shot('10-pro-locked');
    await p.locator('.pro-later').click(); await wait(700);
    await click('Import a 2D plan'); await wait(1200);
    check('locked: a new import asks for Pro in its own words', /Open your plan, import another/.test(await body()) && /Your imported plan is locked\. Pro opens it/.test(await body()), (await body()).slice(-600));
    if (mode === MAIN) await shot('11-import-while-locked');
    await p.locator('.pro-later').click(); await wait(700);
    check('locked: an own drawing can be started', (await click('Start from scratch')) && (await wait(1800), !!(await p.locator('.stage-wrap').count())) && !(await p.locator('.pro-upsell').count()));
    // Project files: as the held plan, or at the lock.
    const file = await p.evaluate((i) => ({ app: 'homedesigner-free', version: 1, ...JSON.parse(localStorage.getItem(`homedesigner.project.${i}`)), projectName: 'From a file' }), id);
    const openFile = async (extra) => { await open(); const [c] = await Promise.all([p.waitForEvent('filechooser'), click('Open project file')]); await c.setFiles({ name: 'plan.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...file, ...extra })) }); await wait(3000); };
    const at = Date.now() - 86400000;
    await p.evaluate((t) => sessionStorage.setItem('hd.keepPlan.visit', String(t)), at);
    await openFile({ heldSince: at });
    check('file saved in this visit: opens as that plan, not saved', !!(await p.locator('.stage-wrap').count()) && (await body()).includes('Not saved'));
    await openFile({});
    check('file without a date: opens free', !!(await p.locator('.stage-wrap').count()) && !(await body()).includes('Not saved'));
    await openFile({ heldSince: Date.now() - 9 * 86400000 });
    check('file from an earlier visit: the lock, on the projects screen', !(await p.locator('.stage-wrap').count()) && !!(await p.locator('.pro-upsell').count()) && /Needs Pro to open/.test(await body()));
    await p.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await open(); const txt = await body();
    check('browser data gone (Safari after 7 days): an ordinary first visit, nothing about a locked plan', !/locked|Needs Pro to open|Not saved/i.test(txt) && /No project yet/.test(txt), txt.slice(0, 300));
  } else {
    await p.evaluate(() => localStorage.setItem('homedesigner.heldPlans.v1', '{"abcdef12":{"at":1}}'));
    await open(); await click('Continue'); await wait(3500);
    const seen = [await p.locator('.stage-wrap').count(), await p.locator('.pro-upsell').count(), /.{0,30}(Not saved|locked).{0,30}/i.exec(await body())?.[0] ?? ''];
    check('Continue opens the plan', seen[0] > 0 && seen[1] === 0 && !seen[2], JSON.stringify(seen) + (await body()).slice(0, 200));
  }
} catch (e) { bad++; console.log('FATAL', String(e).slice(0, 500)); }
check('no page errors', errs.length === 0, errs.join(' ; '));
// Every language at 360 px: is any of our texts cut off or wider than its box?
if (process.env.LANGS && mode === MAIN && engine === 'chromium') try {
  await p.setViewportSize({ width: 1280, height: 800 });
  await p.evaluate(() => { localStorage.setItem('homedesigner.lang.v1', 'en'); }); await open(); await click('Import a 2D plan'); await p.locator('.dropzone').waitFor(); await wait(500);
  await p.locator('input[type=file]').first().setInputFiles({ name: 'myplan.pdf', mimeType: 'application/pdf', buffer: readFileSync(join(dist, 'sample-floor-plan.pdf')) });
  await p.waitForFunction(() => /Trace \d+ walls/.test(document.querySelector('.modal-foot')?.innerText ?? ''), null, { timeout: 60000 });
  await p.locator('.modal-foot .btn.primary').click(); await p.locator('.dropzone, .trace-preview').first().waitFor({ state: 'detached' }); await wait(4000);
  if (await p.locator('.pro-later').count()) { await p.locator('.pro-later').click(); await wait(800); }
  const kept = await p.evaluate(() => ({ ...localStorage })), tab = await p.evaluate(() => ({ ...sessionStorage }));
  const cut = (sel) => p.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => e.offsetParent && !e.closest('svg') && ((e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline') || e.getBoundingClientRect().right > innerWidth + 1 || e.getBoundingClientRect().left < -1)).map((e) => `${e.className}: ${e.textContent.slice(0, 60)}`), sel);
  await p.setViewportSize({ width: 360, height: 740 });
  for (const lang of ['de', 'es', 'fr', 'it', 'ja', 'ko', 'nl', 'pl', 'pt', 'ru', 'tr', 'zh']) {
    const go = async (change) => { await p.evaluate(([k, t, l]) => { localStorage.clear(); sessionStorage.clear(); for (const i in k) localStorage.setItem(i, k[i]); for (const i in t) sessionStorage.setItem(i, t[i]); localStorage.setItem('homedesigner.lang.v1', l); }, [kept, tab, lang]); if (change) await change(); await open(); };
    const see = async (n, sel) => { const c = await cut(sel); check(`${lang} ${n}: nothing cut off at 360 px`, c.length === 0 && (await p.locator(sel).count()) > 0, c.join(' | ') || 'not on the screen'); await p.screenshot({ path: `langs/${n}-${lang}.png` }); };
    await go(); await see('a-card', '.keep-note');
    await p.evaluate(() => { let c = document.querySelector('.keep-note'); while (c && !c.querySelector('button')) c = c.parentElement; const bs = c ? [...c.querySelectorAll('button')].filter((x) => x.offsetParent) : []; (bs.find((x) => x.classList.contains('primary')) ?? bs[0])?.click(); }); await wait(3000);
    await see('b-bar', '.keep-bar, .keep-bar *:not(button)');
    await p.locator('.keep-bar button').click({ timeout: 4000 }).catch(() => {}); await wait(900); await see('c-pro', '.pro-upsell, .pro-upsell *');
    await go(() => later(1440)); await see('d-locked', '.keep-dialog, .keep-dialog *');
    await p.evaluate((l) => { localStorage.clear(); sessionStorage.clear(); localStorage.setItem('homedesigner.lang.v1', l); }, lang); await open();
    await click(readFileSync(`src/locales/${lang}.ts`, 'utf8').match(/'Import a 2D plan': '([^']+)'/)[1]); await wait(1500); await see('e-import', '.modal, .modal *');
  }
} catch (e) { bad++; console.log('FATAL langs', String(e).slice(0, 500)); }
await b.close(); server.close(); process.exit(bad ? 1 : 0);
