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

const PART = process.env.PART ?? '1';
const start = async () => { sh('am', 'start', '-W', '-n', `${PKG}/.MainActivity`); await sleep(5000); await attach(); await sleep(4000); };
const stopApp = async () => { await sleep(7000); sh('am', 'force-stop', PKG); await sleep(2000); };
const net = async (on) => { sh('cmd', 'connectivity', 'airplane-mode', on ? 'disable' : 'enable'); await sleep(3000); };
const online = () => page.evaluate(() => navigator.onLine);
const ls = (k, v) => page.evaluate(([a, b]) => (b === null ? localStorage.removeItem(a) : localStorage.setItem(a, b)), [k, v]);
const log = () => page.evaluate(() => JSON.parse(localStorage.getItem('fake.log') || '[]').map((e) => e.w + (e.d ? ':' + e.d : '')));
const windows = async () => (await log()).filter((x) => x.startsWith('window')).length;
const has = (s) => page.evaluate((q) => !!document.querySelector(q), s);
const note = () => page.evaluate(() => { const n = document.querySelector('.pro-wait'); if (!n) return null; const b = n.querySelector('input'); const r = n.getBoundingClientRect(), k = [...document.querySelectorAll('.pro-buy')].at(-1)?.getBoundingClientRect(); return { text: n.querySelector('p').textContent, box: b ? b.checked : 'none', top: Math.round(r.top), bottom: Math.round(r.bottom), buyTop: Math.round(k?.top), buyBottom: Math.round(k?.bottom), high: innerHeight, wide: innerWidth }; });
const openPro = async () => {
  if (!(await has('.pro-upsell'))) await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => x.getBoundingClientRect().width > 0 && /unlock pro|get pro|pro freischalten|\bpro$/i.test(`${x.getAttribute('aria-label') ?? ''}|${x.textContent.trim()}`)); b?.click(); });
  const ok = await until('the Pro screen', () => has('.pro-upsell')); await sleep(2500); if (!ok) { snap('no-pro'); console.log((await page.evaluate(() => [...document.querySelectorAll('button')].map((b) => b.textContent.trim()).join(' | '))).slice(0, 600)); } return ok;
};
const buy = async () => { const label = await page.evaluate(() => { const b = [...document.querySelectorAll('.pro-buy')].at(-1); const l = b?.textContent.trim(); b?.click(); return l; }); console.log('BUY TAP', label); };
const closeWindow = async () => { await ls('fake.close', '1'); await sleep(2500); };
const later = async () => { await page.evaluate(() => document.querySelector('.pro-later')?.click()); await sleep(1000); };
const box = () => page.evaluate(() => document.querySelector('.pro-wait input')?.click());
const dialog = () => page.evaluate(() => document.querySelector('.confirm')?.innerText ?? '');
const watch = async (name, from, want, ms) => { const end = Date.now() + ms; let most = from; while (Date.now() < end) { most = Math.max(most, await windows()); await sleep(1000); } check(name, most - from === want, `${most - from} window(s) in ${ms / 1000} s`); };
const wantWindow = async (name, from, ms = 80000) => { const t = Date.now(); const ok = await until('a payment window', async () => (await windows()) > from, ms); check(name, ok, `${Math.round((Date.now() - t) / 1000)} s; ${JSON.stringify((await log()).slice(-4))}`); };
const offlineTap = async (name) => { await openPro(); await buy(); check(`${name}: the note appears`, await until('note', async () => !!(await note()), 40000)); await sleep(1200); console.log('NOTE', name, JSON.stringify(await note())); };
const ticked = async () => { if ((await note())?.box === false) await box(); await sleep(700); return (await note())?.box === true; };
try {
  sh('settings', 'put', 'global', 'hide_error_dialogs', '1'); sh('wm', 'size', '720x1280'); sh('wm', 'density', '320');
  sh('pm', 'disable-user', '--user', '0', 'com.android.vending'); await sleep(100000);
  adb('install', '-r', 'new.apk'); [device] = await _android.devices(); device.setDefaultTimeout(60000);
  try { const { spawn } = await import('node:child_process'); const { openSync } = await import('node:fs'); spawn('adb', ['logcat', '-b', 'all', '-v', 'time'], { stdio: ['ignore', openSync('emu-out/stream.txt', 'a'), 'ignore'], detached: true }).unref(); } catch (e) { console.log('NOTE no stream', e); }
  await start(); await page.evaluate(() => { localStorage.setItem('homedesigner.tour.v1', 'done'); localStorage.setItem('hd-intro-first-played', '1'); }); await sleep(3000);
  check('the test stand-in for Google Play is in', (await log()).includes('start')); let n;

  const full = () => page.evaluate(() => JSON.parse(localStorage.getItem('fake.log') || '[]').map((e) => `${new Date(e.t).toISOString().slice(11, 23)} ${e.w}${e.d ? ':' + e.d : ''} ${e.v} focus=${e.f}`));
  const clock = () => Number(sh('date', '+%s%3N').trim());
  const tapDown = async (name) => { await openPro(); await buy(); check(`${name}: the note appears`, await until('note', async () => !!(await note()), 40000)); await sleep(1200); console.log('NOTE', name, JSON.stringify(await note())); };
  const inView = async (name) => { const x = await note(); check(`${name}: note and Buy button both in view`, !!x && x.top >= 0 && x.buyBottom <= x.high, JSON.stringify(x)); };
  if (PART === '1') { // the app is closed with the payment window open; the internet stays on all the time
    await openPro(); await ls('fake.store', 'down'); n = await windows(); await tapDown('A'); check('A: ticked', await ticked());
    await ls('fake.store', null); await wantWindow('A: the window opens by itself', n); await stopApp(); console.log('CLOSED with the window open');
    await start(); await watch('A: app opened again, no second window', n + 1, 0, 40000); check('A: and no question', (await dialog()) === '', await dialog()); snap('A-again'); console.log('LOG', JSON.stringify(await full()));
    await openPro(); check('A: Pro screen without a note', !(await note())); await watch('A: Pro screen open, no window by itself', n + 1, 0, 15000);
    await buy(); await wantWindow('A: a new tap still opens one', n + 1, 15000);
  }
  if (PART === '2') { // the buyer is in another app; nothing is attached to the app meanwhile, so it knows it is hidden
    await openPro(); await ls('fake.store', 'down'); n = await windows(); await tapDown('B'); check('B: ticked', await ticked());
    const up = await page.evaluate(() => { const t = Date.now() + 15000; localStorage.setItem('fake.upAt', String(t)); localStorage.removeItem('fake.store'); return t; });
    await device.close(); await sleep(500); sh('input', 'keyevent', 'KEYCODE_HOME'); await sleep(2000); const left = clock(); let other = 0, ours = 0;
    while (clock() - left < 45000) { if (/homedesigner/.test(front())) ours++; else other++; await sleep(2000); }
    console.log(`AWAY from ${new Date(left).toISOString().slice(11, 23)}, Google back at ${new Date(up).toISOString().slice(11, 23)}; front: other app ${other} times, ours ${ours}`); check('B: another app was in front all the time', ours === 0 && other > 5);
    const back = clock(); sh('am', 'start', '-n', `${PKG}/.MainActivity`); console.log('BACK at', new Date(back).toISOString().slice(11, 23)); await sleep(9000);
    [device] = await _android.devices(); device.setDefaultTimeout(60000); await attach(); await wantWindow('B: back in the app the window opens', n);
    const all = await page.evaluate(() => JSON.parse(localStorage.getItem('fake.log'))); const w = all.filter((x) => x.w === 'window'); console.log('LOG', JSON.stringify(await full()));
    check('B: asked for only after coming back', w.length === n + 1 && w.at(-1).t >= back, `${w.at(-1)?.t - back} ms after`); check('B: and the app was in front', w.at(-1)?.v === 'visible'); check('B: the app knew it was away', all.some((x) => x.w === 'now-hidden'));
    await watch('B: exactly one', n, 1, 20000);
  }
  if (PART === '3' || PART === '4') { // the plans arrive while the note shows
    await ls('fake.store', 'down'); if (PART === '4') await ls('homedesigner.lang.v1', 'de'); await stopApp(); await start(); n = await windows(); await openPro(); check('C: no plans yet', !(await has('.pro-plan-grid')));
    await tapDown('C'); await inView('C: before'); check('C: the box starts empty', (await note())?.box === false); snap('C-before');
    await ls('fake.store', null); check('C: the plans arrive', await until('plans', () => has('.pro-plan-grid'), 80000)); await sleep(1500); await inView('C: plans arrived'); snap('C-plans');
    check('C: it says Google Play is back', await until('back', async () => (await note())?.box === 'none', 80000)); await sleep(1500); await inView('C: is back'); snap('C-back'); console.log('SELECTED', await page.evaluate(() => document.querySelector('.pro-plan.selected')?.innerText.replace(/\n/g, ' ') ?? 'no grid'));
    check('C: and opened nothing', (await windows()) === n); await buy(); await wantWindow('C: the next tap opens it', n, 20000); check('C: for the plan on screen', (await log()).at(-1) === 'window:pro_lifetime', JSON.stringify((await log()).slice(-1)));
  }
  if (PART === '5') { // Pro was bought elsewhere meanwhile
    await openPro(); await ls('fake.store', 'down'); n = await windows(); await tapDown('D'); check('D: ticked', await ticked()); await ls('fake.owned', '1'); await stopApp(); await start(); await ls('fake.store', null);
    await watch('D: a buyer with Pro gets no window', n, 0, 45000); check('D: and no question', (await dialog()) === '', await dialog()); check('D: Pro is on', (await page.evaluate(() => localStorage.getItem('homedesigner.pro.v1'))) === '1'); console.log('LOG', JSON.stringify(await full()));
  }
  if (PART === '6') { // 1.23.32: the Buy button is in view as soon as the Pro screen opens, one plan looks chosen, a real finger reaches the button
    console.log('NOTE webview', await page.evaluate(() => navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0] + ' ' + innerWidth + 'x' + innerHeight + ' dvh ' + CSS.supports('height', '100dvh')));
    for (const [name, lang, h] of [['en-640', 'en', 1280], ['de-640', 'de', 1280], ['ja-592', 'ja', 1184], ['de-592', 'de', 1184], ['ja-640', 'ja', 1280]].filter((c) => !process.env.CASE || c[0] === process.env.CASE)) {
      sh('wm', 'size', '720x' + h); await ls('homedesigner.lang.v1', lang); await stopApp(); await start();
      await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => x.getBoundingClientRect().width > 0 && /pro$/i.test((x.getAttribute('aria-label') ?? '') + '|' + x.textContent.trim())); b?.click(); });
      if (!(await until('the Pro screen', () => has('.pro-upsell')))) { snap('no-pro-' + name); check(name + ': Pro screen', false); continue; }
      await until('plans', () => has('.pro-plan-grid'), 40000); await sleep(2500);
      const v = await page.evaluate(() => { const b = document.querySelector('.pro-continue'), r = b.getBoundingClientRect(), s = document.querySelector('.pro-upsell').getBoundingClientRect(), at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2), sel = document.querySelector('.pro-plan.selected'), p = sel.getBoundingClientRect(), bar = document.querySelector('.pro-buybar').getBoundingClientRect(), terms = document.querySelector('.pro-billing-terms').getBoundingClientRect(); return { label: b.textContent.trim(), top: Math.round(r.top), bottom: Math.round(r.bottom), terms: Math.round(terms.bottom), sheet: [Math.round(s.top), Math.round(s.bottom)], high: innerHeight, free: b.contains(at), plan: Math.round(p.bottom), bar: Math.round(bar.top), focus: document.activeElement === sel, chosen: document.querySelectorAll('.pro-plan.selected').length, pressed: document.querySelectorAll('.pro-plan[aria-pressed="true"]').length, rings: [...document.querySelectorAll('.pro-plan')].filter((x) => getComputedStyle(x).outlineStyle !== 'none' && parseFloat(getComputedStyle(x).outlineWidth) > 0).map((x) => x === sel), x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
      if (process.env.HOLD) { const t0 = Date.now(); let last = 0; try { while (Date.now() - t0 < 60000) { await page.evaluate(() => 1); if (sh('getprop', 'sys.boot_completed').trim() !== '1') throw new Error('gone'); last = Math.round((Date.now() - t0) / 1000); await sleep(1500); } console.log('NOTE HOLD', process.env.V, 'alive after 60 s'); } catch (e) { console.log('NOTE HOLD', process.env.V, 'emulator GONE after', last, 's'); } }
      check(name + ': Buy button and renewal line in view, nothing over them', v.free && v.top >= 0 && v.bottom <= v.high && v.terms <= v.high, JSON.stringify(v));
      check(name + ': only one plan looks chosen, and the focus is on it', v.focus && v.chosen === 1 && v.pressed === 1 && v.rings.every(Boolean), JSON.stringify([v.chosen, v.pressed, v.rings, v.focus])); snap('pro-' + name);
      n = await windows(); const k = 720 / (await page.evaluate(() => innerWidth)); const bar = Number(await page.evaluate(() => Math.max(0, screen.height - innerHeight)));
      sh('input', 'tap', String(Math.round(v.x * k)), String(Math.round((v.y + bar / 2) * k))); await sleep(4000);
      check(name + ': one tap opens exactly one payment window', (await windows()) - n === 1, `${(await windows()) - n}, system bars ${bar}`); if ((await windows()) > n) await closeWindow();
      await page.evaluate(() => { const s = document.querySelector('.pro-upsell'); s && (s.scrollTop = s.scrollHeight); }); await sleep(800);
      const e = await page.evaluate(() => { const l = document.querySelector('.pro-later'); if (!l) return null; const r = l.getBoundingClientRect(); return { free: l.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)), bottom: Math.round(r.bottom), high: innerHeight }; });
      check(name + ': "Maybe later" can be reached', !!e?.free, JSON.stringify(e)); snap('end-' + name);
    }
  }
} catch (e) { bad++; console.log('FATAL', e); snap('fatal'); try { console.log('LOG', JSON.stringify(await log()), await page.evaluate(() => document.body.innerText.slice(0, 500))); } catch { /* gone */ } }
writeFileSync('emu-out/logcat.txt', sh('logcat', '-d', '-b', 'main,system,crash', '-t', '20000'));
check('the emulator is still there', sh('getprop', 'sys.boot_completed').trim() === '1');
const crash = /FATAL EXCEPTION[\s\S]{0,1500}/.exec(sh('logcat', '-d', '-b', 'crash'))?.[0];
check('our app never stopped responding', !/ANR in com\.homedesigner/.test(sh('logcat', '-d', '-b', 'main,system')));
check('no crash in the log', !crash || !crash.includes(PKG), crash ?? '');
console.log(bad ? `EMU: ${bad} failing` : 'EMU: all green'); process.exit(bad ? 1 : 0);
