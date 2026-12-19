// iPhone App Store screenshots. Injected into a development build of the web
// app by .github/workflows/ios-shots.yml only; never part of a shipped build.
// Each step asks the capture server on the Mac (simulator shares its network)
// to save `xcrun simctl io booted screenshot`, so every picture is the real
// iOS app in the iPhone simulator. Image beacons, not fetch: passive requests
// work from the capacitor:// origin without CORS or mixed-content trouble.
(function () {
  var SRV = 'http://127.0.0.1:8765';
  var ss = sessionStorage;
  var step = Number(ss.getItem('hdshot.step') || 0);
  if (step === 0) {
    localStorage.setItem('homedesigner.lang.v1', 'en');
    localStorage.setItem('hd-intro-enabled', '0');
    localStorage.setItem('hd-intro-first-played', '1');
    localStorage.setItem('homedesigner.tour.v1', 'done');
    localStorage.setItem('hd-quality', 'high');
    localStorage.setItem('homedesigner.seen3d.v1', '1');
    localStorage.setItem('homedesigner.theme.v1', 'light');
    // The app shows the Pro wall once, on the first exit from 3D (src/lib/exit3dWall.ts).
    // The 2D step below is such an exit, so mark it shown or 03/04 capture the wall.
    localStorage.setItem('homedesigner.exit3dWall.v1', 'shown');
  }
  sessionStorage.setItem('hd-intro-seen', '1');
  function beacon(path) {
    return new Promise(function (res) {
      var i = new Image();
      var t = setTimeout(res, 20000);
      i.onload = i.onerror = function () { clearTimeout(t); res(); };
      i.src = SRV + path + (path.indexOf('?') < 0 ? '?' : '&') + 't=' + Date.now();
    });
  }
  function log(m) { return beacon('/log?m=' + encodeURIComponent(String(m).slice(0, 300))); }
  function shot(name) { return beacon('/shot?name=' + encodeURIComponent(name)); }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  async function waitFor(sel, ms) {
    var end = Date.now() + (ms || 240000);
    while (Date.now() < end) { var el = document.querySelector(sel); if (el) return el; await sleep(300); }
    throw new Error('timeout waiting for ' + sel);
  }
  async function waitText(txt, gone, ms) {
    var end = Date.now() + (ms || 240000);
    while (Date.now() < end) { if ((document.body.innerText.indexOf(txt) >= 0) !== gone) return; await sleep(500); }
    throw new Error('timeout waiting for text ' + (gone ? 'to go: ' : ': ') + txt);
  }
  async function view3d(on) {
    var b = document.querySelector('.view-toggle button:nth-child(' + (on ? 2 : 1) + ')');
    if (b && !b.classList.contains('active') && b.getAttribute('aria-pressed') !== 'true') b.click();
    if (on) { await sleep(1500); await waitText('Loading 3D', true, 300000); await sleep(8000); }
    else { await waitFor('.konvajs-content', 120000); await sleep(2500); }
  }
  async function tryStep(label, fn) { try { await fn(); } catch (e) { await log('FAIL ' + label + ': ' + (e && e.message || e)); } }
  window.addEventListener('error', function (e) { log('PAGEERROR ' + e.message); });
  function design() { return window.useDesign && window.useDesign.getState(); }
  function clean() { var s = design(); if (!s) return; s.clearSelection && s.clearSelection(); s.setSelectedIds && s.setSelectedIds([]); }
  function orbit(az, el, dist, t) {
    var s = window.__r3f(); var c = s.controls; if (c) c.target.set(t[0], t[1], t[2]);
    var a = az * Math.PI / 180, e = el * Math.PI / 180;
    s.camera.position.set(t[0] + dist * Math.cos(e) * Math.sin(a), t[1] + dist * Math.sin(e), t[2] + dist * Math.cos(e) * Math.cos(a));
    s.camera.lookAt(t[0], t[1], t[2]); if (c) c.update(); s.invalidate();
  }
  function hidePucks() {
    var s = window.__r3f();
    s.scene.traverse(function (o) { if (o.isMesh && o.renderOrder === 999 && /^(Circle|Ring)Geometry$/.test((o.geometry && o.geometry.type) || '')) o.visible = false; });
    s.invalidate();
  }
  function sun(t, doll) { var s = design(); s.setDollhouse(doll); s.setSunTime(t); s.setStreet && s.setStreet(false); s.setLightsOn && s.setLightsOn(true); }
  async function run() {
    await log('step ' + step + ' at ' + location.href);
    if (step === 0) {
      await waitFor('.hs'); await sleep(4000);
      await shot('01-home');
      ss.setItem('hdshot.step', '1');
      location.replace(location.origin + '/?tab=templates');
      return;
    }
    await waitFor('.hs-show-card'); await sleep(3500);
    await shot('02-templates');
    document.querySelector('.hs-show-card').click(); await sleep(4000);
    await shot('09-showcase');
    var prim = Array.prototype.filter.call(document.querySelectorAll('button.hs-btn.is-primary'), function (b) { return /Start with this home/.test(b.textContent); });
    (prim[prim.length - 1] || document.querySelectorAll('button.hs-btn.is-primary')[0]).click();
    await waitFor('.view-toggle', 180000); await log('editor open'); await sleep(4000);
    await tryStep('2d', async function () {
      await view3d(false);
      var box = document.querySelector('.konvajs-content').getBoundingClientRect();
      var W = 1800, D = 1500, m = 150, z = box.width / (W + 2 * m), cy = box.height * 0.47;
      design().setViewport({ x: m * z, y: cy - (D / 2) * z }, z);
      clean(); await sleep(1500);
      // iPad 13" captured the canvas painted only to y=1380 of 2752 px (11 Dec); log the sizes to find out why.
      var wrap = document.querySelector('.konvajs-content').parentElement;
      await log('2d sizes stage=' + Math.round(box.width) + 'x' + Math.round(box.height) + ' wrap=' + wrap.clientWidth + 'x' + wrap.clientHeight + ' inner=' + innerWidth + 'x' + innerHeight + ' dpr=' + devicePixelRatio + ' canvas=' + Array.prototype.map.call(document.querySelectorAll('.konvajs-content canvas'), function (c) { return c.width + 'x' + c.height; }).join(','));
      await shot('03-plan2d');
    });
    await tryStep('objects', async function () {
      var tab = document.querySelectorAll('.mobile-tabs button')[1];
      tab.click(); await sleep(2000); await shot('04-objects'); tab.click(); await sleep(600);
    });
    await tryStep('pro', async function () {
      var chip = document.querySelector('.pro-chip');
      if (chip) chip.click(); else window.useProStore.getState().openUpsell();
      await sleep(4000); await shot('08-pro');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await sleep(800);
      var close = document.querySelector('[role=dialog] button[aria-label*="lose"], .modal-close');
      if (close) close.click();
      await sleep(800);
    });
    await tryStep('3d-load', async function () { await view3d(true); await log('3d loaded'); });
    await tryStep('doll', async function () { sun(15, true); orbit(25, 52, 34, [9, 0, 8.5]); clean(); hidePucks(); await sleep(5000); await shot('05-3d-doll'); });
    await tryStep('aerial', async function () { sun(15, false); orbit(25, 30, 40, [9, 1, 8.5]); clean(); hidePucks(); await sleep(5000); await shot('06-3d-aerial'); });
    await tryStep('render', async function () {
      var b = Array.prototype.find.call(document.querySelectorAll('.render-btn[aria-haspopup="menu"]'), function (x) { return x.offsetParent !== null; }); // not the Objects button, which shares .render-btn
      b.click(); await sleep(2500); await shot('07-render-menu');
    });
  }
  function start() {
    run().then(function () { if (step !== 0) beacon('/done'); }, function (e) { log('ERROR ' + (e && e.message || e)).then(function () { beacon('/done'); }); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
