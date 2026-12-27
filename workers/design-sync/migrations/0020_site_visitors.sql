-- Who visits the website and what they do there (27 Dec 2026). Two tables,
-- both for the website only: the Android and iPhone apps write to neither.
-- Apply before deploying the worker that writes them.
--
-- hd_visitors: one row per browser, keyed by the random id the site or the web
-- app made for itself, written with the first batch that browser sends after
-- this migration (so `created_at` is when the row was written, not always the
-- browser's first visit). Coarse classes only, worked out by the worker from
-- the request and kept instead of it: never the IP address, never the user
-- agent text.
--   country  two letters, from Cloudflare (NULL when unknown)
--   device   desktop | mobile | tablet | bot | other
--   os       windows | macos | linux | chromeos | android | ios | other
--   browser  chrome | safari | firefox | edge | samsung | opera | inapp-meta |
--            inapp-tiktok | inapp-google | inapp-other | other
--   lang     the browser's main language, two or three letters (NULL when unknown)
--   auto     1 when the browser said automation software was driving it
CREATE TABLE hd_visitors (
  install TEXT PRIMARY KEY CHECK(length(install) = 36),
  day INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  country TEXT CHECK(country IS NULL OR length(country) = 2),
  device TEXT NOT NULL CHECK(length(device) <= 12),
  os TEXT NOT NULL CHECK(length(os) <= 12),
  browser TEXT NOT NULL CHECK(length(browser) <= 16),
  lang TEXT CHECK(lang IS NULL OR length(lang) <= 3),
  auto INTEGER NOT NULL DEFAULT 0 CHECK(auto IN (0, 1))
);
CREATE INDEX hd_visitors_day ON hd_visitors (day);

-- hd_site_events: what happens on the site's own pages (not in the app): a
-- page was opened (site_view), it stayed on screen for 10 or 30 seconds, 1 or
-- 3 minutes (site_stay), or a button was tapped that opens the app, a store
-- page or the buy page (site_cta). Kept apart from hd_events so that no
-- existing read changes: a site visitor who never opens the app is not an app
-- install. `path` is the page's own path, with the same rule as
-- hd_events.landing_path.
CREATE TABLE hd_site_events (
  id INTEGER PRIMARY KEY,
  install TEXT NOT NULL CHECK(length(install) = 36),
  event TEXT NOT NULL,
  detail TEXT CHECK(detail IS NULL OR length(detail) <= 64),
  path TEXT CHECK(path IS NULL OR length(path) <= 80),
  day INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX hd_site_events_install_day ON hd_site_events (install, day);
CREATE INDEX hd_site_events_day_event ON hd_site_events (day, event);
-- Undo: DROP TABLE hd_site_events; DROP TABLE hd_visitors;
