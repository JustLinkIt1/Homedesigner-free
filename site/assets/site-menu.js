// The site menu (see site-menu.css): Escape and a link tap close it, a tap
// outside closes it, and the link to the page you are on is marked.
// Where a visitor first came from (EXEC cycle 710). A link from YouTube, a
// directory or an email lands on a site page, and the page's own "open the app"
// button then carries the site's tag instead, so the app's first open would
// lose it. The site keeps only the tag fields, the other site's host and the
// landing page's path (EXEC 21 Dec: path only, no query or hash, a-z 0-9 / _ -,
// at most 80 characters; never a click id) for 30 days; src/lib/events.ts
// siteLanding() and firstOpenLandingPath() read it on the app's first open.
// First touch wins: a later visit does not overwrite it, except that a tagged
// arrival replaces a record that holds only a path (so a direct visit never
// hides a later YouTube or directory arrival from the tag reads).
(() => {
  try {
    const KEY = 'homedesigner.landing.v1';
    let old = null;
    try { old = JSON.parse(window.localStorage.getItem(KEY) || 'null'); } catch { /* bad record: replaced */ }
    const age = old && typeof old.t === 'number' ? Date.now() - old.t : -1;
    const fresh = age >= 0 && age < 30 * 864e5;
    if (fresh && (old.s || old.r)) return;
    const p = new window.URLSearchParams(window.location.search);
    const keep = new window.URLSearchParams();
    for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'ref']) {
      const v = (p.get(k) || '').trim().slice(0, 64);
      if (v) keep.set(k, v);
    }
    if (['gclid', 'gbraid', 'wbraid'].some((k) => p.get(k))) keep.set('gclid', '1');
    let host = '';
    try { host = new URL(document.referrer).hostname.toLowerCase(); } catch { /* none */ }
    const own = window.location.hostname.toLowerCase().replace(/^www\./, '');
    const internal = host !== '' && host.replace(/^www\./, '') === own;
    if (internal) host = '';
    const s = keep.toString();
    // A record holding only a path is kept unless this visit is tagged.
    if (fresh && !s && !host) return;
    // Same rule as landingPathOf() in src/lib/events.ts.
    let path = window.location.pathname.toLowerCase().replace(/\/{2,}/g, '/').replace(/index\.html$/, '');
    if (!/^\/[a-z0-9/_-]*$/.test(path)) path = '';
    path = path.slice(0, 80);
    // An untagged page reached from another site page is not where the visit
    // began, so it is not recorded as the landing.
    if (!s && !host && (internal || !path)) return;
    const record = { s, r: host ? `https://${host}/` : '', t: Date.now() };
    if (path) record.p = path;
    window.localStorage.setItem(KEY, JSON.stringify(record));
  } catch { /* no storage */ }
})();

(() => {
  const menu = document.querySelector('details.site-menu');
  if (!menu) return;
  const here = window.location.pathname.replace(/index\.html$/, '');
  for (const a of menu.querySelectorAll('.site-menu-panel a[href^="/"]')) {
    const path = new URL(a.href, window.location.href).pathname;
    if (path === here) a.setAttribute('aria-current', 'page');
  }
  const close = () => { if (menu.open) menu.open = false; };
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && menu.open) { close(); menu.querySelector('summary')?.focus(); }
  });
  document.addEventListener('click', (e) => { if (menu.open && !menu.contains(e.target)) close(); });
  menu.querySelector('.site-menu-panel')?.addEventListener('click', (e) => { if (e.target.closest('a')) close(); });
  // The page underneath does not scroll while the panel is open.
  menu.addEventListener('toggle', () => {
    document.documentElement.style.overflow = menu.open ? 'hidden' : '';
    document.documentElement.classList.toggle('site-menu-open', menu.open);
  });
})();

// What a site visitor does (27 Dec 2026): one `site_view` for each page opened,
// one `site_stay` as the page passes 10 and 30 seconds, 1 and 3 minutes on
// screen, and one `site_cta` for each tap on a button that opens the app, a
// store page, the buy page or the checkout. They go to the same events server
// as the app's. No identifier is kept in the browser for them (KEEP_ID below):
// each page view gets a random number that lives as long as the page, so that
// its view, its time on screen and its taps can be counted together. Nothing
// connects one page view with another, or with the app.
// Sent: the three fixed names, this page's path, where the visit came from
// (the tag fields or the other site's host, named as src/lib/events.ts
// webLanding() names them), the time step, which kind of button was tapped,
// and from an iPad that presents itself as a Mac, that it is a tablet. Never
// a full address, a click id or anything typed. Crawlers,
// automated browsers and copies of the site on any other host send nothing.
// scripts/assemble-web.mjs writes the server's address over the placeholder
// below; without it nothing is sent.
(() => {
  try {
    const BASE = '__HD_SYNC_URL__';
    const nav = window.navigator;
    const own = window.location.hostname.toLowerCase();
    if (!/^https:\/\//.test(BASE) || !/^(www\.)?homedesignerapp\.com$/.test(own)) return;
    if (nav.webdriver || /bot\/|crawl|spider|slurp|headless|lighthouse|googleother|\+https?:\/\//i.test(nav.userAgent || '')) return;
    // Whether a site page keeps an identifier in the browser. Off: every page
    // view gets a random number of its own, held in memory only, and nothing
    // is stored. On: the pages use, and make, the web app's own stored id
    // (src/lib/events.ts installId()), so a visit can be followed from page to
    // page and into the app. Turning it on stores an identifier in the
    // visitor's browser: the privacy page (public/privacy.html, section
    // "events") has to say so first, and in the EU the visitor has to agree
    // before it is set.
    const KEEP_ID = false;
    const KEY = 'homedesigner.install.v1';
    let id = KEEP_ID ? window.localStorage.getItem(KEY) : null;
    if (!id || id.length !== 36) {
      id = window.crypto.randomUUID
        ? window.crypto.randomUUID()
        : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (c ^ (window.crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16));
      if (KEEP_ID) window.localStorage.setItem(KEY, id);
    }
    // Same rule as landingPathOf() in src/lib/events.ts.
    let path = window.location.pathname.toLowerCase().replace(/\/{2,}/g, '/').replace(/index\.html$/, '');
    if (!/^\/[a-z0-9/_-]*$/.test(path)) path = '';
    path = path.slice(0, 80);
    const slug = (v) => v.toLowerCase().replace(/[^a-z0-9:_.-]+/g, '-').replace(/^[^a-z0-9]+/, '').slice(0, 64);
    // Where this page view came from, named as webLanding() names a first open.
    const p = new window.URLSearchParams(window.location.search);
    const get = (k) => (p.get(k) || '').trim();
    const set = (v) => v !== '' && !/^\(?not set\)?$/i.test(v);
    const src = get('utm_source');
    const campaign = get('utm_campaign');
    let from = '';
    if (!set(src) && ['gclid', 'gbraid', 'wbraid'].some((k) => set(get(k)))) from = slug(set(campaign) ? `google-ads:${campaign}` : 'google-ads');
    else if (set(src) && get('utm_medium').toLowerCase() !== 'organic') from = slug(set(campaign) ? `${src}:${campaign}` : src);
    if (!from && get('ref')) from = slug(`ref:${get('ref')}`);
    if (!from) {
      let host = '';
      try { host = new URL(document.referrer).hostname.toLowerCase().replace(/^www\./, ''); } catch { /* none */ }
      if (host) from = host === own.replace(/^www\./, '') ? 'in' : slug(`ref:${host}`);
    }
    if (!from) from = 'direct';
    const url = `${BASE}/v1/events`;
    // iPadOS presents itself as a Mac; a Mac has no touch screen.
    const pad = /Macintosh/.test(nav.userAgent || '') && nav.maxTouchPoints > 1;
    const send = (event, detail) => {
      const item = { event, detail };
      if (path) item.landing_path = path;
      const batch = { install: id, source: 'site', events: [item] };
      if (pad) batch.pad = true;
      if (KEEP_ID) batch.kept = true;
      const body = JSON.stringify(batch);
      try {
        if (nav.sendBeacon && nav.sendBeacon(url, body)) return;
      } catch { /* try the other way */ }
      window.fetch(url, { method: 'POST', body, keepalive: true }).catch(() => {});
    };
    // Time on screen. Hidden time does not count, and a gap between two ticks
    // (a sleeping laptop, a held-back timer) counts as two ticks at most.
    const STEPS = [[10, 's10'], [30, 's30'], [60, 'm1'], [180, 'm3']];
    const TICK = 5000;
    let shown = 0;
    let since = null;
    let step = 0;
    let timer = null;
    const tick = () => {
      const now = Date.now();
      if (since !== null) {
        shown += Math.max(0, Math.min(now - since, 2 * TICK));
        since = now;
      }
      while (step < STEPS.length && shown >= STEPS[step][0] * 1000) {
        send('site_stay', STEPS[step][1]);
        step += 1;
      }
      if (step >= STEPS.length && timer !== null) {
        window.clearInterval(timer);
        timer = null;
      }
    };
    const start = () => {
      send('site_view', from);
      since = document.visibilityState === 'hidden' ? null : Date.now();
      timer = window.setInterval(tick, TICK);
      document.addEventListener('visibilitychange', () => {
        if (timer === null) return;
        if (document.visibilityState === 'hidden') {
          tick();
          since = null;
        } else if (since === null) since = Date.now();
      });
    };
    document.addEventListener('click', (e) => {
      try {
        const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
        if (!a) return;
        const to = new URL(a.href, window.location.href);
        const here = to.hostname.toLowerCase().replace(/^www\./, '') === own.replace(/^www\./, '');
        let what = '';
        if (to.hostname === 'play.google.com') what = 'play';
        else if (to.hostname === 'apps.apple.com') what = 'appstore';
        else if (here && /^\/buy\/?(index\.html)?$/.test(to.pathname)) what = 'buy';
        else if (here && /^\/app\/?(index\.html)?$/.test(to.pathname) && to.searchParams.get('buy') === 'pro') what = 'pay';
        else if (here && /^\/app\/?(index\.html)?$/.test(to.pathname)) {
          const s = (to.searchParams.get('utm_source') || '').trim();
          const c = (to.searchParams.get('utm_campaign') || '').trim();
          const tag = slug(s && c ? `${s}:${c}` : s || c).slice(0, 60);
          what = tag ? `app:${tag}` : 'app';
        }
        if (what) send('site_cta', what);
      } catch { /* a tap must never break */ }
    }, true);
    // The AI box opens the app too, as a form (site/index.html).
    document.addEventListener('submit', (e) => {
      try {
        const f = e.target;
        if (!/^\/app\/?$/.test(new URL(f.action, window.location.href).pathname)) return;
        const value = (name) => (f.elements.namedItem(name) || {}).value || '';
        send('site_cta', `app:${slug(`${value('utm_source')}:${value('utm_campaign')}`).slice(0, 60)}`);
      } catch { /* a tap must never break */ }
    }, true);
    // A page is counted when it is first on screen: not while the browser
    // loads it ahead of time (Chrome's prerender, Safari's top hit), and not
    // in a background tab that is never looked at.
    const begin = () => {
      if (document.visibilityState === 'hidden') document.addEventListener('visibilitychange', start, { once: true });
      else start();
    };
    if (document.prerendering) document.addEventListener('prerenderingchange', begin, { once: true });
    else begin();
  } catch { /* a browser too old (or, with KEEP_ID, no storage): nothing is sent */ }
})();
