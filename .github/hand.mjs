// Homepage upload into the app, phone size, Safari's and Chrome's engines. node hand2.mjs [live]
import { createRequire } from 'module'; import http from 'http'; import fs from 'fs'; import path from 'path';
const R = process.cwd() + '/', F = process.cwd() + '/t/', OUT = process.cwd() + '/shots/';
const LIVE = process.argv[2] === 'live', ONLY = process.argv[3];
const { webkit, chromium } = createRequire(R + 'package.json')('playwright'); fs.mkdirSync(OUT, { recursive: true });
const types = { html: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', woff2: 'font/woff2', svg: 'image/svg+xml', png: 'image/png', json: 'application/json', wasm: 'application/wasm', pdf: 'application/pdf' };
const srv = http.createServer((q, s) => { let f = path.join(R, 'site-dist', decodeURIComponent(new URL(q.url, 'http://x').pathname)); if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html'); if (!fs.existsSync(f)) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'content-type': types[f.split('.').pop()] || 'application/octet-stream' }); s.end(fs.readFileSync(f)); });
if (!LIVE) srv.listen(5499);
const B = LIVE ? 'https://homedesignerapp.com' : 'http://localhost:5499';
const pdf = R + 'public/sample-floor-plan.pdf', big = F + 'files/big.png', jpg = F + 'files/IMG_photo.jpg', dxf = F + 'files/plan.dxf';
const cases = LIVE ? [['pdf', pdf], ['pdf again', pdf], ['pdf 3', pdf]] : [['pdf', pdf], ['photo', jpg], ['dxf', dxf], ['big', big], ['pdf in German', pdf, { de: 1 }], ['stored the old way', pdf, { old: 1 }], ['storing refused', pdf, { refuse: 1 }], ['nothing chosen (file guide link)', null]];
let bad = 0;
for (const eng of ['webkit', 'chromium']) for (const mode of ['private', 'normal']) for (const [name, file, o = {}] of cases) {
  if (ONLY && !name.includes(ONLY)) continue;
  const opt = { viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', locale: o.de ? 'de-DE' : 'en-US' };
  const E = { webkit, chromium }[eng]; let b, c;
  if (mode === 'private') { b = await E.launch(); c = await b.newContext(opt); } else c = await E.launchPersistentContext(F + 'prof/' + Date.now(), opt);
  await c.route(u => LIVE ? /v1\/(events|site-events)/.test(u.pathname) : u.protocol !== 'blob:' && u.hostname !== 'localhost', r => r.fulfill({ status: 202, headers: { 'access-control-allow-origin': '*' }, body: '{}' }));
  if (o.refuse) await c.addInitScript(() => { IDBObjectStore.prototype.put = function () { throw new DOMException('no', 'UnknownError'); }; });
  const p = await c.newPage(); const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 120)));
  let line;
  try {
    if (!file) { await p.goto(B + '/app/?start=import'); }
    else {
      await p.goto(B + '/'); await p.waitForTimeout(800);
      if (o.old) { // what a homepage opened before the release does
        const ok = await p.evaluate(async () => { const f = new File([await (await fetch('/app/sample-floor-plan.pdf')).arrayBuffer()], 'old.pdf', { type: 'application/pdf' }); return new Promise(res => { const q = indexedDB.open('homedesigner-handoff', 1); q.onupgradeneeded = () => q.result.createObjectStore('files'); q.onsuccess = () => { const t = q.result.transaction('files', 'readwrite'); t.objectStore('files').put({ file: f, at: Date.now() }, 'plan'); t.oncomplete = () => { q.result.close(); res(true); }; t.onerror = t.onabort = () => { q.result.close(); res(false); }; }; }); });
        if (!ok) { console.log('--  ', eng, mode, name, 'this engine refuses to store a file, as before'); await (b ?? c).close(); continue; }
        await p.goto(B + '/app/?start=import&utm_source=website&utm_campaign=home-upload&file=1');
      } else { const [ch] = await Promise.all([p.waitForEvent('filechooser'), p.locator('#pick').click()]); await ch.setFiles(file); await p.waitForURL(/\/app\//, { timeout: 60000 }); }
    }
    const expectLost = !!o.refuse, expectEmpty = !file;
    const t0 = Date.now(); let got = '';
    while (Date.now() - t0 < 60000) {
      got = await p.evaluate(() => { const w = document.querySelector('.import-foot .btn.primary'); const e = [...document.querySelectorAll('.modal-body p')].find(x => /danger/.test(x.getAttribute('style') || '')); const i = document.querySelector('.modal-body .dropzone'); return w && /\d/.test(w.textContent) ? 'PLAN ' + w.textContent.trim() : e ? 'LINE ' + e.textContent + ' ends ' + Math.round(e.getBoundingClientRect().bottom) : i ? 'EMPTY' : ''; }).catch(() => '');
      if (got.startsWith('PLAN') || got.startsWith('LINE') || (expectEmpty && got && Date.now() - t0 > 6000)) break; await p.waitForTimeout(400);
    }
    const left = await p.evaluate(() => new Promise(res => { const q = indexedDB.open('homedesigner-handoff', 1); q.onupgradeneeded = () => q.result.createObjectStore('files'); q.onsuccess = () => { const g = q.result.transaction('files').objectStore('files').count(); g.onsuccess = () => { q.result.close(); res(g.result); }; }; q.onerror = () => res('?'); }));
    const ok = (expectLost ? got.startsWith('LINE') : expectEmpty ? got === 'EMPTY' : got.startsWith('PLAN')) && left === 0 && !errs.length; if (!ok) bad++;
    line = `${ok ? 'PASS' : 'FAIL'} ${eng} ${mode} | ${name} | ${got || 'nothing'} | ${Math.round((Date.now() - t0) / 100) / 10}s | left in storage ${left} | ${p.url().slice(B.length)} ${errs.join(' / ')}`;
    if (mode === 'private') await p.waitForTimeout(2500), await p.screenshot({ path: OUT + `${LIVE ? 'live-' : ''}${eng}-${name.replace(/\W+/g, '-')}.png` });
  } catch (e) { bad++; line = `FAIL ${eng} ${mode} | ${name} | ${String(e).slice(0, 200)}`; }
  console.log(line); await (b ?? c).close();
}
srv.close(); console.log(bad ? bad + ' FAILED' : 'ALL PASSED');
