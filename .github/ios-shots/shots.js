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
    if (step === 0) {
      await waitFor(q('.ps-hero-new, .hs'), 120000, 'home'); await sleep(3000); await shot('01-home');
      ss.setItem('t.step', '1'); location.replace(location.origin + '/?tab=projects'); return;
    }
    hook(); (await waitFor(q('.ps-hero-new'), 120000, 'new')).click(); await sleep(2500);
    if (step === 1) {
      await openImport(); await shot('02-import'); await give(); await shot('03-walls');
      document.querySelector('.import-foot .btn.primary').click(); await sleep(7000); await shot('04-traced'); await sleep(3000);
      ss.setItem('t.step', '2'); localStorage.removeItem('homedesigner.review.v2'); location.replace(location.origin + '/?tab=projects'); return;
    }
    // a plan of the user's own: one room drawn with the room tool, by touch as the app hears it
    (await waitFor(btn('Draw room'), 60000, 'room tool')).click(); await sleep(800);
    var c = document.querySelector('.konvajs-content'), b = c.getBoundingClientRect(), el = document.elementFromPoint(b.left + b.width * 0.35, b.top + b.height * 0.35);
    function ev(type, fx, fy) { var x = b.left + b.width * fx, y = b.top + b.height * fy, o = { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: type.indexOf('up') > 0 ? 0 : 1 }; el.dispatchEvent(new PointerEvent('pointer' + type.replace('mouse', ''), o)); el.dispatchEvent(new MouseEvent(type, o)); }
    ev('mousemove', 0.35, 0.35); ev('mousedown', 0.35, 0.35); for (var k = 1; k <= 8; k++) { ev('mousemove', 0.35 + 0.035 * k, 0.35 + 0.025 * k); await sleep(60); } ev('mouseup', 0.63, 0.55); await sleep(1500);
    await log('WALLS ' + (window.useDesign ? window.useDesign.getState().walls.length : '?')); await shot('05-drawn');
    (await waitFor(btn('3D View'), 30000, '3D')).click(); await sleep(25000); await shot('06-own-plan-3d'); await sleep(4000); await shot('07-own-plan-3d-later');
    await log('REVIEW ' + localStorage.getItem('homedesigner.review.v2'));
    if (window.useProStore) { window.useProStore.getState().openUpsell(); await sleep(6000); await shot('08-pro'); }
  }
  function start() { run().then(function () { if (step === 2) beacon('/done'); }, function (e) { log('ERROR ' + (e && e.message || e)).then(function () { return shot('99-error'); }).then(function () { beacon('/done'); }); }); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
