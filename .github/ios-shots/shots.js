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
  function hook() { // counts what the app asks of Apple
    var C = window.Capacitor; if (!C || !C.nativePromise || C.__t) return; C.__t = 1; var p = C.nativePromise.bind(C);
    C.nativePromise = function (plugin, m, o) { if (plugin === 'AppReview') log('NATIVE AppReview.' + m); return p(plugin, m, o); };
  }
  async function run() {
    await log('step ' + step + ' ' + navigator.userAgent.slice(0, 90) + ' ' + innerWidth + 'x' + innerHeight + ' platform ' + (window.Capacitor && window.Capacitor.getPlatform()));
    var go = function (n, u) { ss.setItem('t.step', String(n)); location.replace(location.origin + u); };
    var mem = function (n) { return beacon('/mem?m=' + n); };
    if (step === 0) {
      await waitFor(q('.ps-hero-new, .hs'), 120000, 'home'); await sleep(3000); await shot('01-home'); await mem('home');
      go(1, '/?tab=projects'); return;
    }
    if (step === 1) {
      (await waitFor(q('.ps-hero-new'), 120000, 'new')).click(); await sleep(2500);
      await openImport(); await shot('02-import'); await give(); await shot('03-walls');
      document.querySelector('.import-foot .btn.primary').click(); await sleep(7000); await shot('04-traced'); await mem('import');
      go(2, '/?chat'); return;
    }
    if (step === 2) {
      await waitFor(q('.app, .hs, .projects-screen'), 120000, 'app at ?chat'); await sleep(4000);
      await log('CHAT PAGE ' + /design chat|free messages|describe a home/i.test(document.body.innerText)); await shot('05-chat-address');
      go(3, '/?tab=projects'); return;
    }
    if (step === 3) {
      await waitFor(function () { return window.useDesign; }, 120000, 'store'); await sleep(2500);
      (await waitFor(q('.ps-nav button, .hs button'), 60000, 'nav')); await shot('06-projects');
      window.useProStore.getState().openUpsell('projects', 'projects:new', function () {}); await sleep(4000); await shot('07-new-wall');
      window.useProStore.getState().openUpsell('projects', 'projects:import', function () {}); await sleep(3000); await shot('08-import-wall');
      window.useProStore.getState().openUpsell(); await sleep(3000); await shot('09-pro'); window.useProStore.getState().closeUpsell();
      window.useProStore.setState({ isPro: true });
      var card = Array.prototype.find.call(document.querySelectorAll('button'), function (b) { return /^Continue$/.test(b.textContent.trim()); }); if (card) card.click(); await sleep(5000);
      var D = window.useDesign; D.getState().loadSample('family-house'); await sleep(4000);
      var t = D.getState().furniture.find(function (f) { return /dining/.test(f.type) && /table/.test(f.type); });
      await log('TABLE ' + (t && t.type)); if (t) { D.getState().select && D.getState().select({ kind: 'furniture', id: t.id }); await log('CHAIRS ' + D.getState().setChairs(t.id, 6)); } await sleep(1500); await shot('10-plan-chairs');
      (await waitFor(btn('3D View'), 30000, '3D')).click(); await sleep(25000); await shot('11-3d'); await mem('3d-no-tiles');
      var fin = ['limestone','porcelain','zellige','jade','finger','subway','herringbone','ribbed','slate','marble','travertine','glass','bronze','steel'], n = 0;
      D.getState().setWallPanels(D.getState().walls.filter(function (w) { return w.kind !== 'fence'; }).map(function (w) { return { id: w.id, panels: [-1, 1].map(function (side) { var f = fin[n++ % fin.length]; return { start: 0, end: 1, side: side, finish: f, width: 20, tileHeight: 10, color: '#efece3', grout: '#8c877f', joint: 3, bottom: 0, top: w.height, auto: false, vertical: false }; }) }; }));
      await log('TILED SIDES ' + n); await sleep(15000); await shot('12-3d-all-tiled'); await mem('3d-all-tiled');
      window.useDesign.getState().setView('2d'); await sleep(4000); (await waitFor(btn('3D View'), 30000, '3D again')).click(); await sleep(15000); await shot('13-3d-tiled-again'); await mem('3d-tiled-second-time');
      await log('ALIVE'); return;
    }
  }
  function start() { run().then(function () { if (step === 3) beacon('/done'); }, function (e) { log('ERROR ' + (e && e.message || e)).then(function () { return shot('99-error'); }).then(function () { beacon('/done'); }); }); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
