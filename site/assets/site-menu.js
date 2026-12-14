// The site menu (see site-menu.css): Escape and a link tap close it, a tap
// outside closes it, and the link to the page you are on is marked.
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
