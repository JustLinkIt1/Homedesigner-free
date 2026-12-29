// Injected into a throwaway development build for the iPhone/iPad simulator (Squid, 28 Dec 2026). Never shipped.
// Nothing reaches our server: every event is caught here and written to the Mac's log.
(function () {
  var SRV = 'http://127.0.0.1:8765', ss = sessionStorage, step = Number(ss.getItem('t.step') || 0);
  if (step === 0) [['homedesigner.lang.v1', 'en'], ['hd-intro-enabled', '0'], ['hd-intro-first-played', '1'], ['homedesigner.tour.v1', 'done'], ['homedesigner.tips.v1', 'dismissed'], ['homedesigner.seen3d.v1', '1'], ['homedesigner.theme.v1', 'light']].forEach(function (x) { localStorage.setItem(x[0], x[1]); });
  ss.setItem('hd-intro-seen', '1');
  function beacon(path) { return new Promise(function (res) { var i = new Image(), t = setTimeout(res, 20000); i.onload = i.onerror = function () { clearTimeout(t); res(); }; i.src = SRV + path + (path.indexOf('?') < 0 ? '?' : '&') + 't=' + Date.now(); }); }
  function log(m) { return beacon('/log?m=' + encodeURIComponent(String(m).slice(0, 400))); }
  function shot(n) { return beacon('/shot?name=' + n); }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  var realFetch = window.fetch.bind(window);
  window.fetch = function (u, o) {
    var url = String(u && u.url || u);
    if (/\/v1\/events/.test(url)) { try { JSON.parse(o.body).events.forEach(function (e) { log('EVENT ' + e.event + ' ' + (e.detail || '')); }); } catch (e) { log('EVENT ?'); } return Promise.resolve(new Response('{}', { status: 202 })); }
    if (/workers\.dev/.test(url)) return Promise.resolve(new Response('{}', { status: 503 }));
    return realFetch(u, o);
  };
  navigator.sendBeacon = function (u, b) { try { b.text().then(function (t) { JSON.parse(t).events.forEach(function (e) { log('EVENT(beacon) ' + e.event + ' ' + (e.detail || '')); }); }); } catch (e) { /* */ } return true; };
  async function waitFor(f, ms, what) { var end = Date.now() + (ms || 120000); while (Date.now() < end) { var v = f(); if (v) return v; await sleep(300); } throw new Error('timeout: ' + what); }
  function q(s) { return function () { return document.querySelector(s); }; }
  function btn(name) { return function () { return Array.prototype.find.call(document.querySelectorAll('button'), function (b) { return b.getAttribute('aria-label') === name || b.textContent.trim() === name; }); }; }
  async function openImport() { (await waitFor(q('.import-btn'), 60000, 'import button')).click(); await waitFor(q('.modal-body .dropzone'), 60000, 'import window'); await sleep(1500); }
  async function give() { var r = await realFetch('./sample-floor-plan.pdf'); var f = new File([await r.blob()], 'my-plan.pdf', { type: 'application/pdf' }); var d = new DataTransfer(); d.items.add(f); var i = document.querySelector('.modal-body input[type=file]'); i.files = d.files; i.dispatchEvent(new Event('change', { bubbles: true })); await waitFor(function () { var b = document.querySelector('.import-foot .btn.primary'); return b && /\d/.test(b.textContent); }, 90000, 'walls'); await sleep(1200); }
  function hook() { // Apple's rating card stays away; what the app asks of the phone goes to the log
    var C = window.Capacitor; if (!C || !C.nativePromise || C.__t) return; C.__t = 1; var p = C.nativePromise.bind(C);
    C.nativePromise = function (plugin, m, o) { if (plugin === 'AppReview' || plugin === 'AppUpdate') log('NATIVE ' + plugin + '.' + m + ' ' + JSON.stringify(o || {})); if (plugin === 'AppReview') return Promise.resolve({}); var r = p(plugin, m, o); if (plugin === 'AppUpdate') r.then(function (v) { log('ANSWER ' + m + ' ' + JSON.stringify(v || {})); }, function (e) { log('REFUSED ' + m + ' ' + (e && e.message)); }); return r; };
  }
  async function run() {
    await log('step ' + step + ' ' + navigator.userAgent.slice(0, 90) + ' ' + innerWidth + 'x' + innerHeight + ' platform ' + (window.Capacitor && window.Capacitor.getPlatform()));
    var go = function (n, u) { ss.setItem('t.step', String(n)); location.replace(location.origin + u); };
    var mem = function (n) { return beacon('/mem?m=' + n); };
    hook(); localStorage.setItem('homedesigner.review.v2', JSON.stringify({ askedAt: Date.now(), requestedAt: Date.now() }));
    var S = function () { return window.useDesign.getState(); };
    var OLD = !document.querySelector('meta[name="t-new"]');
    if (step === 0) {
      await waitFor(function () { return window.useDesign && document.querySelector('.ps-hero-new, .hs'); }, 120000, 'home'); await sleep(3000);
      if (!OLD) { await mem('home'); await log('PROJECTS AFTER UPDATE ' + (JSON.parse(localStorage.getItem('homedesigner.projects.index.v1') || '[]')).map(function (p) { return p.name; }).join()); }
      ss.setItem('t.step', '1'); location.replace(location.origin + '/?tab=projects'); return;
    }
    if (OLD) { // the live version 1.23.25: make a project
      (await waitFor(q('.ps-hero-new'), 120000, 'new')).click(); await sleep(2500); await openImport(); await give();
      document.querySelector('.import-foot .btn.primary').click(); await sleep(9000);
      S().loadSample('family-house'); await sleep(5000);
      await log('OLD PROJECT walls ' + S().walls.length + ' furniture ' + S().furniture.length); await shot('old-app'); await sleep(8000); return;
    }
    var cont = await waitFor(function () { return Array.prototype.find.call(document.querySelectorAll('button'), function (b) { return b.textContent.trim().indexOf('Continue') === 0; }); }, 60000, 'Continue');
    cont.click(); await sleep(7000); if (S().view !== '2d') { S().setView('2d'); await sleep(3000); }
    await log('SAME PROJECT walls ' + S().walls.length + ' furniture ' + S().furniture.length); await shot('01-old-project');
    var seen = function (sel) { var e = document.querySelector(sel); if (!e) return sel + ' none'; var r = e.getBoundingClientRect(), t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return sel + ' ' + [r.left, r.top, r.width, r.height].map(Math.round).join(',') + (t && (e === t || e.contains(t)) ? ' free' : ' COVERED') + ' of ' + innerHeight; };
    async function list() { if (S().tool !== 'furniture') { var b = Array.prototype.find.call(document.querySelectorAll('.mobile-tabs button'), function (x) { return /Objects/.test(x.textContent) && x.getBoundingClientRect().width; }); if (b) { if (!document.querySelector('.sidebar.catalog.open')) b.click(); } else S().setTool('furniture'); } await waitFor(q('.cat-search input'), 30000, 'list'); await sleep(1500); }
    async function find(word, name) {
      await list(); var i = document.querySelector('.cat-search input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, word); i.dispatchEvent(new Event('input', { bubbles: true }));
      var it = await waitFor(function () { return Array.prototype.find.call(document.querySelectorAll('.cat-item'), function (x) { return x.textContent.indexOf(name) >= 0; }); }, 90000, name); it.querySelector('.cat-item-select').click(); await sleep(3500);
      var im = document.querySelector('.catalog-preview img'); await log(name + ' picture ' + (im ? im.naturalWidth : 'none') + ' | ' + document.querySelector('.catalog-place').textContent.trim() + ' | ' + seen('.catalog-place'));
    }
    await list(); await waitFor(function () { return document.querySelectorAll('.cat-item').length > 250; }, 120000, 'live list'); await log('PIECES ' + document.querySelectorAll('.cat-item').length); await mem('list');
    await find('sauna', 'Sauna'); await shot('02-free-sauna'); await find('bonsai', 'Bonsai Tree'); await shot('03-free-bonsai');
    document.querySelector('.catalog-place').click(); await sleep(3000); await log('PRO SCREEN ' + !!document.querySelector('.pro-upsell') + ' placed ' + S().furniture.filter(function (f) { return /cedar_heat|bonsai_cloud/.test(f.type); }).length); await shot('04-pro'); window.useProStore.getState().closeUpsell(); await sleep(1000);
    window.useProStore.setState({ isPro: true });
    var spot = S().rooms[0].points, cx = spot.reduce(function (a, p) { return a + p.x; }, 0) / spot.length, cy = spot.reduce(function (a, p) { return a + p.y; }, 0) / spot.length;
    for (const x of [['sauna', 'Sauna', 'cedar_heat', 0], ['bonsai', 'Bonsai Tree', 'bonsai_cloud', 150]]) {
      await find(x[0], x[1]); document.querySelector('.catalog-place').click(); await sleep(2500);
      var by = 'button'; if (!S().furniture.some(function (f) { return f.type === x[2]; })) { by = 'store'; S().addFurniture(x[2], { x: cx + x[3], y: cy + x[3] }); S().setTool('select'); await sleep(1500); }
      await log('PLACED ' + x[1] + ' ' + S().furniture.some(function (f) { return f.type === x[2]; }) + ' by ' + by);
    }
    await shot('05-placed');
    S().setTool('select'); S().select({ kind: 'wall', id: S().walls[0].id }); await sleep(2000);
    var paper = Array.prototype.find.call(document.querySelectorAll('button'), function (b) { return /Olive Branch/.test((b.getAttribute('aria-label') || '') + (b.title || '') + (b.dataset.tip || '') + b.textContent); });
    if (paper) paper.click(); await sleep(2000); await log('WALLPAPER button ' + !!paper + ' on wall ' + /paper_olive/.test(JSON.stringify(S().walls))); S().select({ kind: null, id: null });
    (await waitFor(btn('3D View'), 30000, '3D')).click(); await sleep(30000); await shot('06-3d'); await mem('3d-sauna-bonsai-paper');
    var cat = await (await realFetch('https://pub-6583adc5c7ee4926ae2b8037175a5dfc.r2.dev/catalog/v1/catalog.json')).json(); var L = cat.items || cat.entries || Object.values(cat).find(Array.isArray);
    L.filter(function (e) { return e.model && /homedesigner/.test(e.model.url); }).slice(0, 40).forEach(function (e, k) { S().addFurniture(e.type, { x: cx - 300 + (k % 8) * 90, y: cy - 200 + Math.floor(k / 8) * 90 }); });
    await sleep(25000); await log('PIECES IN PLAN ' + S().furniture.length); await shot('07-3d-40-more'); await mem('3d-40-more');
    S().setView('2d'); await sleep(4000); (await waitFor(btn('3D View'), 30000, '3D again')).click(); await sleep(15000); await mem('3d-second-time'); await log('CHAT ' + /design chat|free messages/i.test(document.body.innerText)); await log('ALIVE');
  }
  function start() { run().then(function () { if (step === 1) beacon('/done'); }, function (e) { log('ERROR ' + (e && e.message || e)).then(function () { return shot('99-error'); }).then(function () { beacon('/done'); }); }); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
