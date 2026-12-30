// Injected into a throwaway development build for the iPhone/iPad simulator (Squid, 28 Dec 2026). Never shipped.
// Nothing reaches our server: every event is caught here and written to the Mac's log.
(function () {
  var SRV = 'http://127.0.0.1:8765', ss = sessionStorage, step = Number(ss.getItem('t.step') || 0);
  var MODE = window.T_MODE || 'home', first = !localStorage.getItem('t.seen');
  [['hd-intro-enabled', '0'], ['homedesigner.tour.v1', 'done'], ['homedesigner.tips.v1', 'dismissed'], ['homedesigner.seen3d.v1', '1'], ['homedesigner.theme.v1', 'light'], ['t.seen', '1']].forEach(function (x) { localStorage.setItem(x[0], x[1]); });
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
    var S = function () { return window.useDesign.getState(); };
    var go = function (n, u) { ss.setItem('t.step', String(n)); location.replace(location.origin + u); };
    hook(); localStorage.setItem('homedesigner.review.v2', JSON.stringify({ askedAt: Date.now(), requestedAt: Date.now() }));
    await waitFor(function () { return window.useDesign && document.querySelector('.ps-hero-new, .hs'); }, 120000, 'home'); await sleep(2500);
    if (step === 0) {
      await log('LANG ' + MODE + ' language=' + navigator.language + ' languages=' + JSON.stringify(navigator.languages) + ' intl=' + Intl.DateTimeFormat().resolvedOptions().locale + ' tz=' + Intl.DateTimeFormat().resolvedOptions().timeZone + ' | app=' + document.documentElement.lang + ' units=' + S().units + ' picked=' + localStorage.getItem('homedesigner.lang.v1') + ' first=' + first + ' storelang=' + (document.querySelector('.hs, .projects-screen') || document.body).innerText.replace(/\s+/g, ' ').slice(0, 60) + ' ' + innerWidth + 'x' + innerHeight + ' projects=' + (JSON.parse(localStorage.getItem('homedesigner.projects.index.v1') || '[]')).map(function (p) { return p.name; }).join());
      await shot(MODE + '-home');
      if (/^pick-/.test(MODE)) { localStorage.setItem('homedesigner.lang.v1', MODE.slice(5)); await sleep(8000); return true; }
      if (MODE === 'home') return true;
      go(1, '/?tab=projects'); return false;
    }
    if (step === 1 && MODE === 'reopen') {
      var c = await waitFor(function () { return Array.prototype.find.call(document.querySelectorAll('button'), function (b) { return /^(Continue|続ける|Continuer|Weiter)/.test(b.textContent.trim()); }); }, 60000, 'Continue');
      c.click(); await sleep(7000); await log('PROJECT AFTER walls ' + S().walls.length + ' furniture ' + S().furniture.length + ' units ' + S().units); await shot('reopen-project'); return true;
    }
    (await waitFor(q('.ps-hero-new'), 120000, 'new')).click(); await sleep(2500);
    if (MODE === 'old') { S().loadSample('family-house'); await sleep(5000); await log('PROJECT BEFORE walls ' + S().walls.length + ' furniture ' + S().furniture.length + ' units ' + S().units); await shot('old-project'); await sleep(9000); return true; }
    var edge = function (sel) { var e = document.querySelector(sel); if (!e) return sel + ' none'; var r = e.getBoundingClientRect(); return sel + ' ' + [r.left, r.top, r.right, r.bottom].map(Math.round).join(',') + ' text ' + e.scrollWidth + '/' + e.clientWidth + ' of ' + innerWidth + 'x' + innerHeight; };
    await openImport(); await shot('import'); await give(); await shot('import-walls'); await log(edge('.import-foot .btn.primary'));
    document.querySelector('.import-foot .btn.primary').click(); await sleep(7000); await shot('editor');
    window.useProStore.getState().openUpsell(); await sleep(3500); await shot('pro');
    var big = Array.prototype.filter.call(document.querySelectorAll('.pro-upsell .btn.primary, .pro-upsell button[class*=buy]'), function (b) { return b.getBoundingClientRect().width > 100; }).pop();
    if (big) { var r = big.getBoundingClientRect(); await log('BUY ' + big.textContent.trim() + ' ' + [r.left, r.top, r.right, r.bottom].map(Math.round).join(',') + ' of ' + innerHeight); big.scrollIntoView({ block: 'end' }); await sleep(1000); await shot('pro-buy'); }
    return true;
  }
  function start() { run().then(function (end) { if (end) beacon('/done'); }, function (e) { log('ERROR ' + (e && e.message || e)).then(function () { return shot('99-error'); }).then(function () { beacon('/done'); }); }); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
