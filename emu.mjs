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

try {
  // The emulator's own apps (Pixel Launcher) may stop responding and cover the screen; ours is judged from the log below.
  sh('settings', 'put', 'global', 'hide_error_dialogs', '1'); sh('am', 'broadcast', '-a', 'android.intent.action.CLOSE_SYSTEM_DIALOGS');
  sh('mkdir', '-p', '/sdcard/Download');
  adb('push', 'public/sample-floor-plan.pdf', '/sdcard/Download/myplan.pdf');
  writeFileSync('notes.txt', 'not a plan'); adb('push', 'notes.txt', '/sdcard/Download/notes.txt');
  for (const f of ['myplan.pdf', 'notes.txt']) sh('am', 'broadcast', '-a', 'android.intent.action.MEDIA_SCANNER_SCAN_FILE', '-d', `file:///sdcard/Download/${f}`);
  console.log('WebView', /versionName=\S+/.exec(sh('dumpsys', 'package', 'com.google.android.webview'))?.[0]);
  sh('am', 'start', '-W', '-n', `${PKG}/.MainActivity`);
  [device] = await _android.devices(); device.setDefaultTimeout(60000);
  await attach();
  await page.evaluate(() => { localStorage.setItem('homedesigner.tour.v1', 'done'); localStorage.setItem('hd-intro-first-played', '1'); });
  await sleep(6000); snap('home');
  check('the import window opens with the new words', (await startImport()) && (await text()).includes('Choose your floor plan'));
  snap('import');

  check('the file window opens', await openPicker());
  await sleep(1500); sh('input', 'keyevent', '4');
  check('back without a file: the hint', await until('hint', async () => (await text()).includes('No file chosen yet')), (await text()).replace(/\n/g, ' | '));
  snap('no-file');

  await openPicker(); check('a text file is tapped', await tapFile('notes.txt'));
  check('a file that is no plan: the new error', await until('error', async () => (await text()).includes("We couldn't read this file")), (await text()).replace(/\n/g, ' | '));
  snap('wrong-file');

  // The ordinary import of a PDF.
  await openPicker(); check('a PDF is tapped', await tapFile('myplan.pdf'));
  await traceIt('normal PDF');

  // Android closes the app behind the file window, and the person closes that without a file.
  await fresh(); check('the import window opens (2)', await startImport());
  await openPicker(); check('Android closed the app (1)', await kill());
  sh('input', 'keyevent', '4'); await sleep(3000); await attach();
  check('restarted without a file: the import window is back with the hint', await until('hint', async () => (await text()).includes('No file chosen yet')), (await text()).replace(/\n/g, ' | '));
  snap('restarted-no-file');

  // The same, but a plan is chosen.
  await openPicker(); check('Android closed the app (2)', await kill());
  check('the plan is tapped after that', await tapFile('myplan.pdf')); await sleep(3000); await attach();
  const names = await page.evaluate(() => JSON.parse(localStorage.getItem('homedesigner.projects.index.v1') ?? '[]').map((p) => p.name));
  check('still one project', names.length === 1, names.join());
  await traceIt('PDF after a restart');
  console.log('steps:', steps.join(' '));
  for (const s of ['open', 'file_window', 'no_file', 'file:other', 'fail:other', 'back:no_file', 'back:file', 'file:pdf', 'preview:plan', 'walls_found', 'trace', 'result']) check(`step ${s} sent`, steps.includes(s));

  // A later start is an ordinary one.
  sh('am', 'force-stop', PKG); await sleep(1500); sh('am', 'start', '-W', '-n', `${PKG}/.MainActivity`); await sleep(6000); await attach(); await sleep(4000);
  check('the next start opens no import window', (await text()) === '');

  // "Don't keep activities": the screen goes, the app's process stays.
  sh('settings', 'put', 'global', 'always_finish_activities', '1');
  await fresh(); check('the import window opens (3)', await startImport());
  await openPicker(); await sleep(2000); check('the PDF is tapped (3)', await tapFile('myplan.pdf')); await sleep(4000); await attach();
  await traceIt('activity gone process kept');
} catch (e) { bad++; console.log('FATAL', e); snap('fatal'); }
writeFileSync('emu-out/logcat.txt', sh('logcat', '-d', '-b', 'main,system,crash', '-t', '20000'));
writeFileSync('emu-out/activities.txt', sh('dumpsys', 'activity', 'activities'));
const crash = /FATAL EXCEPTION[\s\S]{0,1500}/.exec(sh('logcat', '-d', '-b', 'crash'))?.[0];
const anr = sh('logcat', '-d', '-b', 'main,system').split(String.fromCharCode(10)).filter((l) => /ANR in com\.homedesigner/.test(l));
check('our app never stopped responding', anr.length === 0, anr.slice(0, 2).join(' '));
check('no crash in the log', !crash || !crash.includes(PKG), crash ?? '');
console.log(`restarts because of Google Play Services: ${restarts}`); console.log(bad ? `EMU: ${bad} failing` : 'EMU: all green'); process.exit(bad ? 1 : 0);
