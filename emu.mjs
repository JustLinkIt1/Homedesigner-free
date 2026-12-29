// Runs the real release build (R8) in an Android emulator: choose, cancel, wrong file,
// and Android closing the app behind the file window.
import { _android } from 'playwright';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
const PKG = 'com.homedesigner.app';
mkdirSync('emu-out', { recursive: true });
const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 1e8 });
const sh = (...a) => { try { return adb('shell', ...a); } catch (e) { return String(e.stdout ?? ''); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let shot = 0;
const snap = (name) => { try { writeFileSync(`emu-out/${String(++shot).padStart(2, '0')}-${name}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1e8 })); } catch { /* ignore */ } };
let bad = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ` -- ${extra}` : ''}`); if (!ok) { bad++; snap('fail'); } };
const pid = () => sh('pidof', PKG).trim();
const steps = [];
let device, page, sends = 0;
async function attach() {
  for (let i = 0; i < 40; i++) {
    try {
      const wv = await device.webView({ pkg: PKG }, { timeout: 5000 });
      page = await wv.page();
      const T = () => new Date().toISOString().slice(11, 23);
      const what = (r) => { try { return JSON.parse(r.postData()).events.map((e) => e.detail ?? e.event).join(','); } catch { return '?'; } };
      page.on('request', (r) => { if (r.url().includes('/v1/events')) { sends++; console.log('EV start', T(), what(r)); } });
      page.on('requestfailed', (r) => { if (r.url().includes('/v1/events')) console.log('EV fail ', T(), r.failure()?.errorText, what(r)); });
      page.on('crash', () => console.log('PAGE CRASH', T())); page.on('close', () => console.log('PAGE CLOSE', T()));
      page.on('request', (r) => { if (r.url().includes('/v1/events')) { try { for (const e of JSON.parse(r.postData()).events) if (e.event === 'import_step' && !steps.includes(e.detail)) steps.push(e.detail); } catch { /* ignore */ } } });
      await page.waitForSelector('.app, #root > *', { timeout: 20000 });
      return;
    } catch (e) { if (i === 39) throw e; await sleep(1500); }
  }
}
const until = async (what, fn, ms = 40000) => { const end = Date.now() + ms; for (;;) { try { if (await fn()) return true; } catch { /* page going away */ } if (Date.now() > end) { console.log(`timeout: ${what}`); return false; } await sleep(500); } };
const text = () => page.evaluate(() => document.querySelector('.modal-body')?.parentElement?.innerText ?? '');
const press = (sel, label) => page.evaluate(([s, l]) => { const b = [...document.querySelectorAll(s)].find((x) => x.textContent.includes(l)); if (!b) return false; b.click(); return true; }, [sel, label]);
const nodes = () => { sh('uiautomator', 'dump', '/sdcard/w.xml'); return sh('cat', '/sdcard/w.xml'); };
const front = () => /mCurrentFocus=.*|mFocusedApp=.*/.exec(sh('dumpsys', 'window'))?.[0] ?? '';
async function tapFile(name) {
  for (let i = 0; i < 20; i++) {
    const m = new RegExp(`text="${name}"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`).exec(nodes());
    if (m) { const [x1, y1, x2, y2] = m.slice(1).map(Number); snap('picker'); sh('input', 'tap', String((x1 + x2) >> 1), String((y1 + y2) >> 1)); return true; }
    await sleep(1500);
  }
  snap('picker-missing'); return false;
}
/** A real tap, so the web view allows the file window. */
async function openPicker() {
  await page.locator('.dropzone.phone .btn').click({ timeout: 15000, force: true });
  const ok = await until('the file window', () => /documentsui/.test(front()), 75000); await sleep(1500); return ok;
}
/** The app as new: no projects, no settings. */
/** Why our app went away since `since` (phone clock, "MM-DD hh:mm:ss.mmm"): Android's own lines, without
 *  the stop that clearing its data causes. A crash or a freeze of ours always counts against us. */
function whyGone(log, since) {
  const lines = log.split(String.fromCharCode(10)).filter((l) => l.slice(0, 18) >= since);
  const kills = lines.filter((l) => /ActivityManager: Killing \d+:com\.homedesigner\.app/.test(l) && !/due to clear data/.test(l));
  const ours = lines.filter((l) => /Process: com\.homedesigner\.app, PID|ANR in com\.homedesigner|>>> com\.homedesigner\.app|Fatal signal .*esigner\.app|Renderer process \(\d+\) crash/.test(l));
  const playServices = kills.length > 0 && kills.every((l) => /depends on provider com\.google\.android\.gms\//.test(l)) && ours.length === 0;
  return { playServices, lines: [...kills, ...ours].slice(-4) };
}
let restarts = 0;
async function fresh() {
  for (let i = 0; ; i++) {
    const since = sh('date', '+%m-%d_%H:%M:%S.000').trim().replace('_', ' ');
    try { await freshOnce(); return; } catch (e) {
      const why = whyGone(sh('logcat', '-d', '-b', 'main,system,crash', '-v', 'threadtime'), since);
      restarts++; snap('restart');
      console.log(`RESTART ${restarts}: the app went away after its data was cleared (${String(e).slice(0, 90)}). The phone's log: ${why.lines.join(' || ') || 'names no reason'}`);
      if (!why.playServices || i >= 2) { check('the restart was Google Play Services stopping, not our app', false); throw e; }
      await sleep(8000);
    }
  }
}
async function freshOnce() {
  sh('pm', 'clear', PKG); await sleep(1500);
  sh('am', 'start', '-W', '-n', `${PKG}/.MainActivity`); await sleep(4000); await attach();
  await page.evaluate(() => { localStorage.setItem('homedesigner.tour.v1', 'done'); localStorage.setItem('hd-intro-first-played', '1'); });
  await sleep(5000);
}
async function traceIt(name) {
  check(`${name}: ready to trace`, await until('trace', async () => /Trace \d+ walls/.test(await text()), 90000), (await text()).replace(/\n/g, ' | ').slice(0, 300));
  snap(name.replaceAll(' ', '-'));
  console.log('TRACE TAP', new Date().toISOString().slice(11, 23)); await press('.modal-foot .btn', 'Trace ');
  check(`${name}: traced`, await until('closed', async () => (await text()) === ''));
  { // How long the page is too busy to answer after the trace, and when its next send goes out.
    const t0 = Date.now(), n0 = sends; let worst = 0, sentAt = null;
    while (Date.now() - t0 < 60000 && (sentAt === null || Date.now() - t0 < 6000)) { const a = Date.now(); await page.evaluate(() => 1); worst = Math.max(worst, Date.now() - a); if (sentAt === null && sends > n0) sentAt = Date.now() - t0; await sleep(100); }
    console.log(`BUSY ${name}: longest wait for an answer ${worst} ms; next send after ${sentAt} ms`);
  }
  snap(`${name.replaceAll(' ', '-')}-traced`);
}
async function kill() {
  const before = pid();
  // Android frees an app for memory only once its screen is stopped and has handed over
  // its state; killed earlier, the system throws the screen away, whatever the app does.
  const rec = () => { const d = sh('dumpsys', 'activity', 'activities'); const i = d.indexOf(`cmp=${PKG}/.MainActivity`); return i < 0 ? '' : d.slice(i, i + 4000); };
  const stopped = await until('stopped with its state kept', () => /state=STOPPED/.test(rec()) && /mHaveState=true/.test(rec()), 30000);
  console.log('before the kill:', stopped, /mHaveState=\S+/.exec(rec())?.[0], /state=\S+/.exec(rec())?.[0]);
  sh('am', 'kill', PKG);
  await sleep(1500);
  if (pid() === before) { try { adb('root'); } catch { /* ignore */ } await sleep(3000); sh('kill', '-9', before); await sleep(1500); }
  console.log('kept by Android:', /MainActivity/.test(rec()) || sh('dumpsys', 'activity', 'activities').includes(PKG), sh('logcat', '-d', '-b', 'system', '-t', '3000').split('\n').filter((l) => /homedesigner/.test(l) && /remov|died|kill/i.test(l)).slice(-4).join(' || '));
  return before !== '' && pid() !== before;
}
async function startImport() {
  await press('.ps-nav button', 'Projects'); await sleep(800);
  if (!(await press('button', 'Import a 2D plan'))) { console.log(await page.evaluate(() => document.body.innerText.slice(0, 600))); return false; }
  return until('the import window', async () => (await text()).includes('Choose a file'));
}

const saved = () => page.evaluate(() => { const id = localStorage.getItem('homedesigner.activeProject.v1'); const d = JSON.parse(localStorage.getItem('homedesigner.project.' + id) ?? 'null'); const all = JSON.stringify(d ?? {}); return d ? { walls: (all.match(/"thickness":/g) ?? []).length, furniture: [...all.matchAll(/"type":"(cedar_heat|bonsai_cloud)"/g)].map((m) => m[1]) } : null; });
const start = async () => { sh('am', 'start', '-W', '-n', `${PKG}/.MainActivity`); await sleep(5000); await attach(); await sleep(5000); };
const busy = async (name, ms) => { const t0 = Date.now(); let worst = 0; while (Date.now() - t0 < ms) { const a = Date.now(); await page.evaluate(() => 1); worst = Math.max(worst, Date.now() - a); await sleep(100); } console.log(`BUSY ${name}: longest wait for an answer ${worst} ms`); };
const mem = (n) => console.log('MEM', n, (/TOTAL PSS:\s+(\d+)/.exec(sh('dumpsys', 'meminfo', PKG))?.[1] ?? '?') + ' KB app;', sh('dumpsys', 'meminfo').split('\n').filter((l) => /webview.*sandboxed/.test(l)).slice(0, 1).join('').trim());
const ours = () => sh('logcat', '-d', '-b', 'main,system').split('\n').filter((l) => /ANR in com\.homedesigner/.test(l));
const has = (sel) => page.evaluate((s) => !!document.querySelector(s), sel);
const editor = async () => { await press('button', 'Continue'); await until('the editor', () => has('.mobile-tabs'), 60000); await sleep(4000); };
const flat = async () => { if (!(await has('.konvajs-content'))) { await page.evaluate(() => document.querySelector('[aria-label="2D Plan"]')?.click()); await sleep(4000); } };
const listOpen = () => page.evaluate(() => { const r = document.querySelector('.cat-search input')?.getBoundingClientRect(); return !!r && r.width > 0 && r.top < innerHeight && r.top >= 0; });
const objects = async () => { if (!(await listOpen())) { await press('.mobile-tabs button', 'Objects'); await sleep(1500); } return until('the list', () => page.evaluate(() => document.querySelectorAll('.cat-item').length > 5)); };
const find = async (word, name) => {
  await page.evaluate((w) => { const i = document.querySelector('.cat-search input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, w); i.dispatchEvent(new Event('input', { bubbles: true })); }, word);
  const ok = await until(`${name} in the list`, () => page.evaluate((n) => [...document.querySelectorAll('.cat-item')].some((x) => x.textContent.includes(n)), name), 60000);
  await page.evaluate((n) => [...document.querySelectorAll('.cat-item')].find((x) => x.textContent.includes(n))?.querySelector('.cat-item-select')?.click(), name); await sleep(2500);
  return ok && (await until(`${name}: its picture`, () => page.evaluate(() => { const i = document.querySelector('.catalog-preview img'); return !!i && i.naturalWidth > 0; }), 30000));
};
const placeText = () => page.evaluate(() => document.querySelector('.catalog-place')?.textContent.trim() ?? 'none');
const count = () => page.evaluate(() => document.querySelectorAll('.cat-item').length);
try {
  sh('settings', 'put', 'global', 'hide_error_dialogs', '1');
  // The phone's own Play Services restarts in its first minutes and takes every app that uses it along.
  sh('pm', 'disable-user', '--user', '0', 'com.android.vending'); await sleep(100000);
  adb('install', '-r', 'old.apk'); [device] = await _android.devices(); device.setDefaultTimeout(60000);
  await start(); await page.evaluate(() => { localStorage.setItem('homedesigner.tour.v1', 'done'); localStorage.setItem('hd-intro-first-played', '1'); }); await sleep(3000);
  check('old app 1.23.22: the import window opens', await startImport());
  await press('button', 'Try a sample PDF');
  check('old app: ready to trace', await until('trace', async () => /Trace \d+ walls/.test(await text()), 90000));
  await press('.modal-foot .btn', 'Trace '); await sleep(15000); const before = await saved(); console.log('OLD PROJECT', JSON.stringify(before)); check('old app: a project is saved', before?.walls > 3); snap('old-app');
  sh('am', 'force-stop', PKG); sh('logcat', '-c'); console.log(adb('install', '-r', 'new.apk').trim());
  for (let i = 0; ; i++) { try { await start(); await page.evaluate(() => 1); break; } catch (e) { if (i > 2) throw e; console.log('START AGAIN', String(e).slice(0, 80)); } } check('updated to 1.23.24', /versionName=1\.23\.24/.test(sh('dumpsys', 'package', PKG)));
  await editor(); const after = await saved(); check('the old project opens with the same walls', after?.walls === before.walls, JSON.stringify(after)); await sleep(3000); snap('old-project-new-app');
  await flat();

  check('Objects opens', await objects()); await busy('Objects opened', 8000);
  check('the live list is in', await until('the live pieces', async () => (await count()) > 250, 90000), String(await count())); console.log('PIECES', await count());
  { let worst = 0; for (let i = 0; i < 40; i++) { const a = Date.now(); await page.evaluate(() => { const s = document.querySelector('.sidebar-scroll'); s.scrollTop += s.clientHeight; return new Promise((r) => requestAnimationFrame(() => r())); }); worst = Math.max(worst, Date.now() - a); await sleep(120); } console.log(`BUSY scrolling the whole list: longest step ${worst} ms`); snap('list-scrolled'); }
  for (const [w, n] of [['sauna', 'Sauna'], ['bonsai', 'Bonsai Tree']]) { check(`free: "${w}" finds ${n} with its picture`, await find(w, n)); check(`free: ${n} says Unlock to place`, (await placeText()) === 'Unlock to place', await placeText()); snap(`free-${w}`); }
  await page.evaluate(() => document.querySelector('.catalog-place').click()); check('it opens the Pro screen', await until('Pro screen', () => has('.pro-upsell'), 20000)); await sleep(2500); snap('pro-screen');
  check('nothing was placed without Pro', (await saved()).furniture.length === 0); mem('list and preview');

  await page.evaluate(async () => { localStorage.setItem('homedesigner.pro.v1', '1'); await window.Capacitor?.Plugins?.Preferences?.set({ key: 'homedesigner.pro.v1', value: '1' }); });
  sh('am', 'force-stop', PKG); await start(); await editor(); await sleep(6000);
  console.log('PRO KEPT', await page.evaluate(() => localStorage.getItem('homedesigner.pro.v1')));
  await flat();
  for (const [w, n, type, dy] of [['sauna', 'Sauna', 'cedar_heat', 0], ['bonsai', 'Bonsai Tree', 'bonsai_cloud', 0.12]]) {
    await objects(); await find(w, n); check(`Pro: ${n} says Place item`, (await placeText()) === 'Place item', await placeText());
    await page.evaluate(() => document.querySelector('.catalog-place').click()); await sleep(3000);
    if (!(await saved()).furniture.includes(type)) { const v = await page.evaluate((d) => { const r = document.querySelector('.konvajs-content').getBoundingClientRect(); return { x: r.left + r.width * 0.5, y: r.top + r.height * (0.42 + d) }; }, dy); await page.touchscreen.tap(v.x, v.y).catch(() => page.mouse.click(v.x, v.y)); }
    check(`Pro: ${n} is placed and saved`, await until('saved', async () => (await saved()).furniture.includes(type), 15000), JSON.stringify(await saved())); snap(`placed-${w}`);
  }
  await page.evaluate(() => document.querySelector('[aria-label="3D View"]').click());
  await busy('3D opening', 45000); snap('3d'); mem('3D');
  check('3D has a drawing area', await page.evaluate(() => [...document.querySelectorAll('canvas')].some((c) => c.width > 200 && c.getBoundingClientRect().width > 200)));
  sh('input', 'swipe', '300', '1000', '800', '900', '600'); await busy('turning 3D', 8000); snap('3d-turned');
  check('Objects opens in 3D', await objects()); await busy('Objects over 3D', 8000); snap('3d-objects');
  sh('am', 'force-stop', PKG); sh('svc', 'wifi', 'disable'); sh('svc', 'data', 'disable'); await sleep(3000);
  await start(); await editor(); await sleep(8000); check('offline: the project opens and keeps both pieces', (await saved()).furniture.length === 2, JSON.stringify(await saved())); snap('offline');
  sh('svc', 'wifi', 'enable'); sh('svc', 'data', 'enable');
} catch (e) { bad++; console.log('FATAL', e); snap('fatal'); }
writeFileSync('emu-out/logcat.txt', sh('logcat', '-d', '-b', 'main,system,crash', '-t', '20000'));
const crash = /FATAL EXCEPTION[\s\S]{0,1500}/.exec(sh('logcat', '-d', '-b', 'crash'))?.[0];
check('our app never stopped responding', ours().length === 0, ours().slice(0, 3).join(' '));
check('no crash in the log', !crash || !crash.includes(PKG), crash ?? '');
console.log(bad ? `EMU: ${bad} failing` : 'EMU: all green'); process.exit(bad ? 1 : 0);
