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
    if (step === 0) {
      await waitFor(function () { return window.useDesign && document.querySelector('.ps-hero-new, .hs'); }, 120000, 'home'); await sleep(3000);
      ss.setItem('t.step', '1'); location.replace(location.origin + '/?tab=projects'); return;
    }
    (await waitFor(q('.ps-hero-new'), 120000, 'new')).click(); await sleep(2500); await openImport(); await give();
    document.querySelector('.import-foot .btn.primary').click(); await sleep(7000);
    var S = window.useDesign.getState; if (S().view !== '2d') { S().setView('2d'); await sleep(3000); }
    var box = function (sel) { var e = document.querySelector(sel); if (!e) return sel + ' none'; var r = e.getBoundingClientRect(), t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return sel + ' ' + [r.left, r.top, r.width, r.height].map(Math.round).join(',') + (e === t || e.contains(t) ? ' free' : ' COVERED'); };
    async function look(n) {
      S().select({ kind: null, id: null }); await sleep(1500); await shot(n + '-none'); await log(n + ' ' + box('.konvajs-content') + ' | ' + box('.room-launch') + ' | ' + box('.tool-dock'));
      await log(n + ' TOOLS ' + Array.prototype.map.call(document.querySelectorAll('.tool-dock button'), function (b) { var r = b.getBoundingClientRect(), t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return b.contains(t) ? 1 : 0; }).join(''));
      S().select({ kind: 'wall', id: S().walls[0].id }); await sleep(1500); await shot(n + '-wall'); await log(n + ' ' + box('.konvajs-content') + ' | ' + box('.mobile-selection-dock'));
      await log(n + ' BAR ' + Array.prototype.map.call(document.querySelectorAll('.mobile-selection-dock button'), function (b) { var r = b.getBoundingClientRect(), t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return b.textContent.trim() + ' ' + Math.round(r.width) + 'x' + Math.round(r.height) + (b.contains(t) ? ' free' : ' COVERED'); }).join(', '));
    }
    var ban = document.querySelector('.update-banner'); await log('BANNER ' + (ban ? ban.textContent : 'none')); await shot('00-banner'); var hide = document.createElement('style'); hide.textContent = '.update-banner{visibility:hidden}'; document.head.appendChild(hide);
    await look('plan'); S().loadSample('family-house'); await sleep(4000); if (S().view !== '2d') { S().setView('2d'); await sleep(3000); } await look('sample');
    var w = S().walls.length; document.querySelector('.mobile-selection-dock .danger').click(); await sleep(1500); await log('DELETE walls ' + w + ' to ' + S().walls.length); await shot('after-delete'); hide.remove(); ban = document.querySelector('.ub-go'); if (ban) { await log('TAP Update'); ban.click(); await sleep(9000); await shot('update-tapped'); } await log('ALIVE');
  }
  function start() { run().then(function () { if (step === 1) beacon('/done'); }, function (e) { log('ERROR ' + (e && e.message || e)).then(function () { return shot('99-error'); }).then(function () { beacon('/done'); }); }); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
