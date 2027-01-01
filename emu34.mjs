// HomeDesigner Android 1.23.40 in an emulator: the update over 1.23.40 with saved projects, then what is new, and the
// first 3D view against 1.23.40 on the same emulator. old.apk = 1.23.40, new.apk = this commit; both with fake.js and window.useDesign.
import { _android } from 'playwright';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { flow } from './flow.mjs'; import { aiflow } from './aiflow.mjs';
const PKG = 'com.homedesigner.app', API = process.env.API, SIZE = process.env.SIZE ?? '360';
mkdirSync('emu-out', { recursive: true });
const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 1e8 });
const sh = (...a) => { try { return adb('shell', ...a); } catch (e) { return String(e.stdout ?? ''); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let shot = 0, bad = 0, device, pg, V = 'old';
const snap = (name) => { try { writeFileSync(`emu-out/${String(++shot).padStart(2, '0')}-${V}-${name}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1e8 })); } catch { /* ignore */ } };
const check = (name, ok, more = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  [${V}] ${name}${more ? ` -- ${more}` : ''}`); if (!ok) { bad++; snap('fail'); } };
const pid = () => sh('pidof', PKG).trim();
// ps, not dumpsys meminfo: that one makes the web view's renderer die here, and the app with it.
const mem = () => { const l = sh('ps', '-A', '-o', 'PID,RSS,NAME').split('\n').map((x) => x.trim().split(/\s+/)).filter((x) => /homedesigner|webview.*sandboxed/.test(x[2] ?? '')); return `${l.map((x) => Math.round(x[1] / 1024)).join('+')} = ${Math.round(l.reduce((s, x) => s + Number(x[1]), 0) / 1024)} MB`; };
const crashes = () => sh('logcat', '-d', '-b', 'crash,main,system').split('\n').filter((l) => />>> com\.homedesigner|Process: com\.homedesigner|ANR in com\.homedesigner|signal \d+ \(SIG|Abort message|Renderer process \(\d+\) (crash|kill)|lowmemorykiller: Kill|Low on memory|context lost|CONTEXT_LOST/i.test(l)).map((l) => l.slice(0, 200));
let seenPid = ''; const alive = (where) => { const p = pid(); const ok = !!p && (!seenPid || p === seenPid); check(`still running: ${where}`, ok, ok ? mem() : `pid ${seenPid} -> ${p || 'gone'} || ${crashes().slice(-5).join(' || ')}`); seenPid = p; return ok; };
async function attach() {
  for (let i = 0; i < 40; i++) {
    try { const wv = await device.webView({ pkg: PKG }, { timeout: 5000 }); pg = await wv.page(); pg.setDefaultTimeout(60000); pg.on('crash', () => console.log('PAGE CRASH')); pg.on('pageerror', (e) => console.log('PAGE ERROR', String(e).slice(0, 200))); await pg.waitForSelector('.app, #root > *', { timeout: 20000 }); return; } catch (e) { if (i === 39) throw e; await sleep(1500); }
  }
}
const KEYS = { 'homedesigner.tour.v1': 'done', 'homedesigner.tips.v1': 'dismissed', 'hd-intro-first-played': '1', 'homedesigner.lang.v1': 'en' };
const open = async () => { sh('am', 'start', '-W', '-n', `${PKG}/.MainActivity`); await sleep(5000); await attach(); await pg.evaluate((o) => { for (const [k, v] of Object.entries(o)) localStorage.setItem(k, v); }, KEYS); await sleep(3000); };
const stop = async () => { await sleep(2500); sh('am', 'force-stop', PKG); await sleep(1500); };
const fresh = async () => { seenPid = ''; sh('pm', 'clear', PKG); await sleep(1500); await open(); await stop(); await open(); };
const f = flow({ page: () => pg, check, snap, sleep });
const PDF = readFileSync('public/sample-floor-plan.pdf').toString('base64');
const setPdf = () => pg.evaluate((b64) => { const i = document.querySelector('.modal-body input[type=file]'); const d = new DataTransfer(); d.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'plan.pdf', { type: 'application/pdf' })); i.files = d.files; i.dispatchEvent(new Event('change', { bubbles: true })); }, PDF);
const saved = () => pg.evaluate(() => { const l = JSON.parse(localStorage.getItem('homedesigner.projects.index.v1') || '[]'); return l.map((p) => { const d = JSON.parse(localStorage.getItem(`homedesigner.project.${p.id}`) || 'null'); const n = (k) => (d ? (Array.isArray(d[k]) ? d[k].length : Object.values(d.floorGeom ?? {}).reduce((s, g) => s + (g[k]?.length ?? 0), 0)) : -1); return `${p.name}: walls ${n('walls')} rooms ${n('rooms')} furniture ${n('furniture')} openings ${n('openings')}`; }).sort(); });
const ONLY = process.env.ONLY?.split(',');
const step = async (name, fn) => { if (ONLY && !ONLY.includes(name)) return; if (!pid()) { check(`${name}: the app is running`, false); await open(); } try { await fn(); } catch (e) { check(name, false, String(e).slice(0, 300)); if (!pid()) { console.log('APP GONE'); await open(); } } };
const back = async () => { sh('input', 'keyevent', '4'); await sleep(1800); };
const T = { old: {}, new: {} };
// The same minutes in both versions: the furnished home in 3D, left alone, then a piece selected.
const QUICK = !!process.env.QUICK;
const same = async () => { if (QUICK) return; seenPid = pid(); alive('home open in 3D'); await sleep(30000); alive('30 s later'); const [x] = await f.pickOne('sofa'); await f.select(x.id); await sleep(12000); snap('selected'); alive('a sofa selected'); await f.st((s) => s.clearSelection()); await sleep(5000); alive('and let go'); };
// A photo of a plan (JPEG, drawn here), and what the app says to our server (kept in the page, never sent).
const listen = () => pg.evaluate(() => { if (window.__ev) return; window.__ev = []; const real = window.fetch.bind(window); window.fetch = (u, o) => { if (/\/v1\/events/.test(String(u?.url ?? u))) { try { window.__ev.push(...JSON.parse(o.body).events.map((e) => `${e.event}:${e.detail ?? ''}`)); } catch { /* */ } return Promise.resolve(new Response('{}', { status: 202 })); } return real(u, o); }; });
const said = async () => { await sleep(4000); return pg.evaluate(() => window.__ev.splice(0)); };
const setPhoto = () => pg.evaluate(async () => { const c = document.createElement('canvas'); c.width = 1600; c.height = 1200; const g = c.getContext('2d'); g.fillStyle = '#f4f1ea'; g.fillRect(0, 0, 1600, 1200); g.fillStyle = '#1c1c1c'; for (const [x, y, w, h] of [[200, 200, 1200, 24], [200, 976, 1200, 24], [200, 200, 24, 800], [1376, 200, 24, 800], [800, 200, 24, 800], [800, 580, 600, 24], [200, 640, 600, 24]]) g.fillRect(x, y, w, h); const b = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.85)); const i = document.querySelector('.modal-body input[type=file]'), d = new DataTransfer(); d.items.add(new File([b], 'photo.jpg', { type: 'image/jpeg' })); i.files = d.files; i.dispatchEvent(new Event('change', { bubbles: true })); });
async function photo(self) {
  const what = self ? 'photo, drawn by hand' : 'photo, traced'; await listen(); await f.tab('Projects'); if (!(await f.click('button', 'Import a 2D plan'))) await f.click('.ps-hero-new'); await f.until('import window', () => f.has('.modal-body'), 15000); await sleep(800);
  await setPhoto(); const seen = await f.until('walls', () => pg.evaluate(() => /\d/.test(document.querySelector('.import-foot .btn.primary')?.textContent ?? '')), 120000); await sleep(800); snap(self ? 'photo-walls-self' : 'photo-walls');
  await f.click(self ? '.import-draw-self' : '.import-foot .btn.primary'); await sleep(4000); await f.st((x) => x.setView('2d')); await sleep(2500); let e = await said(); const n = await f.st((x) => ({ w: x.walls.length, bg: !!x.background, names: x.rooms.map((q) => q.name) })); snap(self ? 'photo-picture' : 'photo-plan');
  const steps = e.filter((x) => x.startsWith('import_step')).map((x) => x.slice(12)).join();
  if (!self) { check(`${what}: a plan`, seen && n.w >= 5, JSON.stringify(n)); check(`${what}: the log says how many walls`, /file:image/.test(steps) && /trace/.test(steps) && /result/.test(steps) && /walls:(1-5|6-20)/.test(steps) && !/drew_wall/.test(steps), steps); return; }
  check(`${what}: the picture alone`, seen && n.w === 0 && n.bg, JSON.stringify(n)); check(`${what}: the log says so`, /background/.test(steps) && /walls:(1-5|6-20)/.test(steps) && !/drew_wall|trace/.test(steps), steps);
  await f.click('button', 'Build'); await sleep(1200); await f.click('button', 'Draw walls'); await sleep(1500); const box = await pg.evaluate(() => { const b = document.querySelector('.konvajs-content').getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; });
  for (const [x, y] of [[0.3, 0.4], [0.7, 0.4], [0.7, 0.55]]) { await pg.mouse.click(box[0] + box[2] * x, box[1] + box[3] * y); await sleep(900); }
  await pg.keyboard.press('Enter'); await sleep(1500); e = await said(); const w = await f.st((x) => x.walls.length); snap('photo-drawn'); const got = e.filter((x) => x.startsWith('import_step')).join(); check(`${what}: walls drawn with the finger, said once`, w >= 1 && got === 'import_step:drew_wall', `${w} walls, ${got}`);
}
try {
  sh('settings', 'put', 'global', 'hide_error_dialogs', '1'); sh('settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '1'); const [w, h] = SIZE === '360' ? [720, 1280] : [824, 1830]; sh('wm', 'size', `${w}x${h}`); sh('wm', 'density', '320');
  sh('pm', 'disable-user', '--user', '0', 'com.android.vending'); await sleep(60000);
  console.log('web view', (sh('dumpsys', 'webviewupdate').match(/Current WebView package.*/) ?? [''])[0]);
  adb('install', '-r', 'old.apk'); [device] = await _android.devices(); device.setDefaultTimeout(60000);
  // 1.23.40: times, and projects to update over
  await open(); await stop(); await open();
  await step('old PDF', async () => { T.old.pdf = await f.pdf(setPdf); await stop(); await open(); });
  await step('old home', async () => { T.old.home = await f.showcase('Spanish courtyard'); await f.st((s) => { const x = s.furniture.find((q) => /sofa/.test(q.type)); s.updateFurniture(x.id, { rotation: (x.rotation ?? 0) + 7 }); }); await sleep(4000); await same(); });
  await stop(); await open(); const before = await saved(); console.log('SAVED before', JSON.stringify(before));
  // the update
  await stop(); V = 'new'; adb('install', '-r', 'new.apk'); console.log('version', (sh('dumpsys', 'package', PKG).match(/versionName=\S+/) ?? [''])[0]); await open(); const after = await saved(); console.log('SAVED after ', JSON.stringify(after));
  check('update over 1.23.40: every project is there, with all its parts', (ONLY || before.length >= 2) && JSON.stringify(after) === JSON.stringify(before), `${after.length} projects`);
  await step('update opens', async () => { await f.tab('Projects'); await f.click('button', 'Continue'); await f.until('editor', () => f.has('.view-toggle'), 20000); await sleep(3000); const n = await f.st((s) => ({ w: s.walls.length, f: s.furniture.length, turned: s.furniture.some((q) => (q.rotation ?? 0) % 5 !== 0) })); snap('updated-project'); check('update: the saved home opens as it was left', n.w === 17 && n.f === 141, JSON.stringify(n)); });
  // the same two times, on a clean install
  if (!QUICK) { await fresh(); } if (!QUICK) await step('new PDF', async () => { T.new.pdf = await f.pdf(setPdf); await f.never10(); });
  await fresh(); await step('photo by hand', () => photo(true)); alive('after a photo');
  const A = aiflow({ page: () => pg, check, snap, sleep, back });
  // CSS px to screen px: the web view may start below the status bar.
  const ratio = 2; const top = () => { const m = sh('dumpsys', 'activity', 'top').match(/CapacitorWebView\{[^}]* (\d+),(\d+)-(\d+),(\d+)/); return m ? Number(m[2]) : 0; };
  const tapOn = async (q) => { const c = await pg.evaluate((x) => { const b = document.querySelector(x).getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; }, q); sh('input', 'tap', String(Math.round(c[0] * ratio)), String(Math.round(c[1] * ratio + top()))); await sleep(3500); };
  const shown = () => /mInputShown=true/.test(sh('dumpsys', 'input_method'));
  const nordic = async () => { await fresh(); await f.showcase('Nordic'); await f.to2d(); await pg.evaluate(() => { const c = { plan_assist: true }; void c; }); };
  await step('AI bar', async () => { await nordic(); await A.signedOut(); await A.change(); alive('after the AI bar'); });
  await step('keyboard', async () => {
    await A.open(); await sleep(800); const before = await A.fits(); await tapOn('.ai-bar textarea'); const up = shown(), at = await A.fits(); snap('keyboard'); console.log('KEYBOARD', up, 'before', JSON.stringify(before), 'with it', JSON.stringify(at));
    check('the keyboard is up', up); sh('input', 'text', 'concrete%sfloor'); await sleep(1500); snap('keyboard-typed'); const typed = await pg.evaluate(() => document.querySelector('.ai-bar textarea').value), now = await A.fits();
    // Where the keyboard starts on the screen, from Android itself.
    const ime = sh('dumpsys', 'window', 'InsetsSourceControl') + sh('dumpsys', 'window'); const m = [...ime.matchAll(/type=ime frame=\[(\d+),(\d+)\]\[(\d+),(\d+)\][^\n]*visible=true/g)].pop(), key = m ? (Number(m[2]) - top()) / ratio : null;
    check('typing lands in the field', typed === 'concrete floor', typed); check('the keyboard does not cover the field or the send button', A.inside(now, now.field) && A.inside(now, now.send) && (key === null || (now.field[3] <= key + 1 && now.send[3] <= key + 1)), `keyboard from ${key}; ${JSON.stringify(now)}`);
    const m0 = (await A.st()).past; await tapOn('.ai-bar form button[type=submit]'); await sleep(5000); check('send: the keyboard goes, the change comes', !shown() && (await A.st()).past === m0 + 1); snap('keyboard-sent');
    await tapOn('.ai-bar textarea'); await back(); check('Back with the keyboard up closes only the keyboard', !shown() && (await A.has('.ai-bar'))); await back(); check('Back again closes the bar', !(await A.has('.ai-bar')) && (await A.has('.view-toggle'))); });
  await step('sideways', async () => {
    await A.open(); sh('settings', 'put', 'system', 'accelerometer_rotation', '0'); sh('settings', 'put', 'system', 'user_rotation', '1'); await sleep(6000); const s1 = await A.fits(); snap('sideways'); check('sideways: the bar beside the plan, field and send on the screen', s1.screen[0] > s1.screen[1] && A.inside(s1, s1.field) && A.inside(s1, s1.send) && s1.stage[2] - s1.stage[0] > 200, JSON.stringify(s1));
    await A.say('a concrete floor'); snap('sideways-changed'); sh('settings', 'put', 'system', 'user_rotation', '0'); await sleep(6000); const s2 = await A.fits(); check('and upright again', s2.screen[0] < s2.screen[1] && A.inside(s2, s2.field), JSON.stringify(s2)); await back(); });
  await step('storey', async () => { await A.storey(); alive('after the tries');
    await A.open(); await A.say('another style'); await back(); const t1 = (await A.st()).trying; await back(); const t2 = (await A.st()).trying; check('Back with the try bar: back to the original, still in the editor', t1 === 'ai' && t2 === null && (await A.has('.view-toggle')), `${t1} -> ${t2}`);
    await A.open(); await sleep(600); if (await f.click('.ai-bar-head button', 'More AI tools')) { await sleep(1500); snap('more-tools'); const m = await A.has('.modal-body, .modal'); if (shown()) await back(); await back(); check('Back closes the AI tools on top, the bar stays', m && !(await A.has('.modal-body, .modal')) && (await A.has('.ai-bar'))); } await back(); }); await step('no points', () => A.empty());
  await step('3D', async () => { await f.to3d(); await A.signIn(); await A.open(); const a = await A.st(); await A.say('a concrete floor'); await sleep(6000); snap('bar-3d'); const b = await A.st(); check('a change with the bar in 3D', b.past === a.past + 1, JSON.stringify([a, b])); alive('after a change in 3D'); await back(); });
  await step('restart', async () => { const s0 = await A.saved(); check('a try before the app is closed', await A.startTry()); await stop(); seenPid = ''; await open(); const s1 = await A.saved(); check('after a new start the extra storey is gone', s1.floors === s0.floors && s0.floors >= 1, JSON.stringify([s0, s1])); });
  await step('styles', async () => { await fresh(); await f.showcase('Nordic'); await f.swap('3D'); alive('after swapping in 3D'); });
  const big = () => pg.evaluate(() => { const id = (localStorage.getItem('homedesigner.activeProject.v1') ?? '').replace(/"/g, ''), d = JSON.parse(localStorage.getItem(`homedesigner.project.${id}`)); return d.floors.map((q) => { const g = d.floorGeom[q.id]; return `${q.name} ${g.walls.length}/${g.openings.length}/${g.furniture.length}/${g.walls.filter((w) => w.work).map((w) => w.work).join()}/${g.rooms.filter((r) => /oak_pale/.test(r.texture?.src ?? '')).length}`; }); });
  const top1 = () => (sh('dumpsys', 'activity', 'activities').match(/(topResumedActivity|mResumedActivity|ResumedActivity)[^\n]*/) ?? [''])[0];
  await step('cut', async () => { await nordic(); await A.signIn(); await pg.evaluate(() => window.useProStore.setState({ isPro: true })); await A.open(); await sleep(1000);
    for (const how of ['floor', 'undo']) { const k = pg.evaluate((w) => new Promise((ok) => { const n = window.useDesign.getState()._past.length, t = setInterval(() => { const s = window.useDesign.getState(); if (s._past.length === n) return; clearInterval(t); setTimeout(() => { const q = window.useDesign.getState(); if (w === 'floor') q.setActiveFloor(q.floors.find((x) => x.id !== q.activeFloorId).id); else { q.undo(); q.redo(); } ok(); }, 250); }, 20); }), how); await A.say('a storey on top', false); await k; await sleep(5000); const b = await big(); check(`a new storey, cut off by ${how}: saved whole`, b.filter((x) => /^Test storey (8\/11|11\/15)\//.test(x)).length >= 1 && b[0].startsWith('Ground floor 8/12/97'), JSON.stringify(b)); await pg.evaluate(() => { const s = window.useDesign.getState(); s.undo(); }); await sleep(1500); } alive('after cut changes'); await back(); });
  await step('marks', async () => { await nordic(); await pg.evaluate(() => { const s = window.useDesign.getState(); s.markWall(s.walls[0].id, 'remove'); s.markWall(s.walls[1].id, 'new'); for (const r of s.rooms.slice(0, 3)) s.updateRoom(r.id, { floorMaterial: '', color: '#dbcab3', texture: { src: './textures/oak_pale_boards.webp', scaleCm: 160, roughness: 0.6, metalness: 0 } }); }); await sleep(2500); snap('marks-2d'); const m0 = await big();
    await f.click('.work-tool'); await sleep(900); snap('marking'); const on = await f.st((s) => s.tool); if (await f.has('.pro-upsell')) { await back(); } await back(); const off = await f.st((s) => s.tool); check('Back puts the marking tool away and stays in the editor', on === 'mark' && off !== 'mark' && (await f.has('.view-toggle')), `${on} -> ${off}`); if (!(await f.has('.view-toggle'))) { await f.click('button', 'Continue'); await sleep(3000); }
    await stop(); seenPid = ''; await open(); await f.tab('Projects'); await f.click('button', 'Continue'); await f.until('editor', () => f.has('.view-toggle'), 20000); await sleep(2500); const m1 = await big(); check('marks and a new floor are there after a new start', JSON.stringify(m0) === JSON.stringify(m1) && /remove,new\/3/.test(m1[0]), JSON.stringify(m1));
    check('the new floor comes from the app itself', await pg.evaluate(async () => { const r = await fetch('./textures/oak_pale_boards.webp'); return r.ok && /image/.test(r.headers.get('content-type') ?? ''); })); await f.to3d(); await sleep(4000); snap('marks-3d'); alive('marks in 3D'); await f.to2d(); });
  await step('backs', async () => { await nordic(); await A.signIn(); await A.open(); await sleep(2500); if (await f.has('.pro-upsell')) await back(); await f.click('.ai-bar-head button', 'More AI tools'); await sleep(2000); const key = shown(); if (key) await back(); const m = await A.has('.modal'); await back(); check('Back closes the AI tools on top, the bar stays', m && !(await A.has('.modal')) && (await A.has('.ai-bar')), `keyboard first: ${key}`); await back(); check('then the bar', !(await A.has('.ai-bar')) && (await A.has('.view-toggle')));
    await pg.evaluate(() => { const s = window.useDesign.getState(); s.markWall(s.walls[0].id, 'remove'); }); await sleep(1500); await f.click('.work-tool'); await sleep(900); if (await f.has('.pro-upsell')) await back(); snap('marking'); const on = await f.st((s) => s.tool); await back(); const off = await f.st((s) => s.tool); check('Back puts the marking tool away and stays in the editor', on === 'mark' && off === 'select' && (await A.has('.view-toggle')), `${on} -> ${off}`);
    await f.click('.work-tool'); await sleep(700); await A.open(); check('opening the AI bar puts the marking tool away', (await f.st((s) => s.tool)) === 'select'); await back(); await back(); await f.until('projects', () => f.has('.ps-nav'), 5000); check('the next Back goes to the projects, the app stays', (await f.has('.ps-nav')) && !!pid()); });
  await step('export', async () => { await pg.evaluate(() => { window.useProStore.setState({ isPro: true }); });
    for (const [kind, label] of [['PDF', 'PDF'], ['DXF', 'DXF']]) { if (kind === 'DXF') { await pg.evaluate(() => { const s = window.useDesign.getState(), g = s.floorGeom[s.activeFloorId], many = (l, k) => Array.from({ length: 12 }, (_, i) => l.map((x) => k(structuredClone(x), i))).flat(), sh = (q, i) => ({ x: q.x + (i % 4) * 3000, y: q.y + Math.floor(i / 4) * 3000 }); s.applyPlanEdit({ walls: many(g.walls, (w, i) => ({ ...w, id: `${w.id}_${i}`, start: sh(w.start, i), end: sh(w.end, i) })), openings: many(g.openings, (o, i) => ({ ...o, id: `${o.id}_${i}`, wallId: `${o.wallId}_${i}` })), furniture: many(g.furniture, (x, i) => ({ ...x, id: `${x.id}_${i}`, position: sh(x.position, i) })), rooms: many(g.rooms, (r, i) => ({ ...r, id: `${r.id}_${i}`, points: r.points.map((q) => sh(q, i)) })) }); }); await sleep(6000); }
      await f.click('button', 'Export the plan'); await sleep(900); await f.click('[role=menuitem]', label); let t = ''; const ok = await f.until(`${kind} share sheet`, () => { t = top1(); return /Chooser|Resolver|intentresolver/i.test(t); }, 120000); snap(`export-${kind}`); check(`${kind} export reaches the share sheet`, ok, `${t.slice(0, 120)} | ${ok ? '' : await f.toast()}`); alive(`${kind} export`); if (ok) await back(); await sleep(1500); } });
  await step('Pro once', async () => { const n = await pg.evaluate(() => JSON.parse(localStorage.getItem('fake.log') || '[]').filter((e) => e.w === 'window').length); check('no payment window opened by itself', n === 0, `${n}`); });
  await step('never', () => f.never10());
} catch (e) { check('run', false, String(e.stack ?? e).slice(0, 600)); }
const end = crashes(); check('no crash or freeze of ours in the log, and the emulator is still there', !end.some((l) => /homedesigner|Renderer process/.test(l)) && /\d/.test(sh('date', '+%s')), end.slice(-6).join(' || '));
console.log('RAM', (sh('cat', '/proc/meminfo').match(/MemTotal.*|MemAvailable.*/g) ?? []).join(', '));
console.log(`TIMES api ${API} ${SIZE}: showcase ${T.old.home} -> ${T.new.home} ms; imported plan ${T.old.pdf} -> ${T.new.pdf} ms`);
writeFileSync('emu-out/logcat.txt', sh('logcat', '-d')); console.log(bad ? `${bad} FAILED` : 'ALL PASSED'); process.exit(bad ? 1 : 0);
