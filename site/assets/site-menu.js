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
