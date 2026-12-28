// Website visitors: the counting queries behind the owner dashboard's Visitors
// tab (owner.ts) and tools/visitors-report.mjs. One list, so the two cannot
// drift apart.
//
// Erasable TypeScript only, and no imports: the tool loads this file with Node
// as it is (Node 22.18 or newer).
//
// Counts only. No query selects an id, and every column name is safe to show
// (owner.ts never lets a key containing "install", "email" or "order" out).
//
// What the tables hold (migration 0020, collected since 27 Dec 2026):
//   hd_site_events  site pages: site_view (where from + page), site_stay
//                   (s10, s30, m1, m3 on screen), site_cta (app, play,
//                   appstore, buy, pay). Also the web app's session_time
//                   (s10, m1, m3, m10, m30 on screen).
//   hd_visitors     country, device, system, browser family, main language,
//                   and whether it was a crawler or an automated browser. One
//                   row per web app browser (kept = 1), written with the first
//                   batch it sends; and one row per site page view (kept = 0).
//   hd_events       the web app's own events (source = 'web').
//
// Site pages keep no id in the browser, so they are counted per page view:
// the same person on three pages is three page views, and nothing links a page
// view to a later visit. The web app is counted per browser, by the id it has
// always kept. Crawlers and automated browsers are left out of every table but
// the last.

/** The first day the visitor tables were filled (27 Dec 2026), as a UTC day number. */
export const VISITORS_SINCE_DAY = 20814;

export interface VisitorPeriod {
  /** First and last UTC day number (days since 1 Jan 1970), both included. */
  since: number;
  today: number;
  /** Only what happened at or after this moment (ms since 1970), inside those days: the last 24 hours. */
  fromMs?: number;
  /** First four characters of web app ids to leave out (our own test visits). */
  exclude?: readonly string[];
}

export interface VisitorSection {
  /** Stable name of the table, used as the key in the dashboard's JSON. */
  key: string;
  title: string;
  sql: string;
}

export function visitorSections(period: VisitorPeriod): VisitorSection[] {
  const { since, today } = period;
  const { fromMs } = period;
  const exclude = period.exclude ?? [];
  // These go into the SQL text as they are, so they are checked here and
  // not only by the callers.
  if (!Number.isSafeInteger(since) || !Number.isSafeInteger(today) || since < 0 || today < since) {
    throw new Error('visitorSections: since and today must be day numbers, since first');
  }
  if (fromMs !== undefined && !Number.isSafeInteger(fromMs)) throw new Error('visitorSections: fromMs must be a whole number of milliseconds');
  if (exclude.some((tag) => !/^[0-9a-f]{4}$/.test(tag))) {
    throw new Error('visitorSections: exclude takes the first four characters of ids');
  }

  const not = (alias: string) => (exclude.length ? ` AND substr(${alias}.install, 1, 4) NOT IN (${exclude.map((s) => `'${s}'`).join(', ')})` : '');
  // Two days hold the last 24 hours; the clock time cuts them to size.
  const recent = (alias: string) => (fromMs === undefined ? '' : ` AND ${alias ? `${alias}.` : ''}created_at >= ${fromMs}`);
  // A person: not a crawler, and the browser did not say it was automated.
  const person = "v.device <> 'bot' AND v.auto = 0";
  const personOf = (alias: string) => `NOT EXISTS (SELECT 1 FROM hd_visitors b WHERE b.install = ${alias}.install AND (b.device = 'bot' OR b.auto = 1))`;

  // Site pages: every row of hd_site_events is one thing that happened on one
  // page view, so these count rows.
  const toApp = "e.event = 'site_cta' AND (e.detail = 'app' OR e.detail LIKE 'app:%')";
  const toStore = "e.event = 'site_cta' AND e.detail IN ('play', 'appstore')";
  const siteCols = `
    COUNT(CASE WHEN e.event = 'site_view' THEN 1 END) AS page_views,
    COUNT(CASE WHEN e.event = 'site_view' AND e.detail <> 'in' THEN 1 END) AS arrivals,
    COUNT(CASE WHEN e.event = 'site_stay' AND e.detail = 's30' THEN 1 END) AS stayed_30s,
    COUNT(CASE WHEN ${toApp} THEN 1 END) AS to_app,
    COUNT(CASE WHEN ${toStore} THEN 1 END) AS to_store,
    COUNT(CASE WHEN e.event = 'site_cta' AND e.detail IN ('buy', 'pay') THEN 1 END) AS to_buy`;
  const sitePeople = `FROM hd_site_events e WHERE e.day BETWEEN ${since} AND ${today} AND e.event <> 'session_time' AND ${personOf('e')}${recent('e')}${not('e')}`;
  const siteBy = `FROM hd_site_events e JOIN hd_visitors v ON v.install = e.install
    WHERE e.day BETWEEN ${since} AND ${today} AND e.event <> 'session_time' AND ${person}${recent('e')}${not('e')}`;

  // The web app: what a browser did in the period. Its hd_events rows, and its
  // session_time steps (those are kept in hd_site_events).
  const appRows = `(SELECT install, event, detail FROM hd_events WHERE source = 'web' AND day BETWEEN ${since} AND ${today}${recent('')}
    UNION ALL SELECT install, event, detail FROM hd_site_events WHERE event = 'session_time' AND day BETWEEN ${since} AND ${today}${recent('')})`;
  const funnel = `
    COUNT(DISTINCT CASE WHEN a.event = 'editor_opened' THEN a.install END) AS editor,
    COUNT(DISTINCT CASE WHEN a.event = 'view_3d_opened' THEN a.install END) AS saw_3d,
    COUNT(DISTINCT CASE WHEN a.event = 'session_time' AND a.detail = 'm3' THEN a.install END) AS stayed_3min,
    COUNT(DISTINCT CASE WHEN a.event = 'pro_wall_shown' THEN a.install END) AS pro_screen,
    COUNT(DISTINCT CASE WHEN a.event = 'pro_buy_tap' THEN a.install END) AS buy_tap,
    COUNT(DISTINCT CASE WHEN a.event = 'pro_checkout' AND a.detail = 'paid' THEN a.install END) AS paid`;
  // Who: every browser that did something in the web app in the period, new or
  // returning (its hd_visitors row says where and on what; the row is written
  // once, when the browser is first seen, so its day is not the test here).
  const appBy = `FROM hd_visitors v JOIN ${appRows} a ON a.install = v.install
    WHERE v.kept = 1 AND ${person}${not('v')}`;

  const sections: Array<[string, string, string]> = [
    ['totals', 'In this period', `SELECT
      (SELECT COUNT(*) ${sitePeople} AND e.event = 'site_view') AS site_page_views,
      (SELECT COUNT(*) ${sitePeople} AND e.event = 'site_view' AND e.detail <> 'in') AS arrivals_on_the_site,
      (SELECT COUNT(*) FROM hd_visitors v WHERE v.day BETWEEN ${since} AND ${today} AND v.kept = 1 AND ${person}${recent('v')}${not('v')}) AS new_web_app_browsers,
      (SELECT COUNT(*) FROM hd_visitors v WHERE v.day BETWEEN ${since} AND ${today} AND (v.device = 'bot' OR v.auto = 1)${recent('v')}${not('v')}) AS crawlers_and_automated`],
    ['sources', 'Site: where visits came from (an arrival = a page opened from outside our own pages)', `SELECT e.detail AS came_from, COUNT(*) AS arrivals
      ${sitePeople} AND e.event = 'site_view' AND e.detail <> 'in' GROUP BY e.detail ORDER BY arrivals DESC, came_from LIMIT 25`],
    ['pages', 'Site: pages, time on the page and button taps', `SELECT COALESCE(e.path, '(odd path)') AS page,
      COUNT(CASE WHEN e.event = 'site_view' THEN 1 END) AS page_views,
      COUNT(CASE WHEN e.event = 'site_stay' AND e.detail = 's10' THEN 1 END) AS stayed_10s,
      COUNT(CASE WHEN e.event = 'site_stay' AND e.detail = 'm1' THEN 1 END) AS stayed_1min,
      COUNT(CASE WHEN ${toApp} THEN 1 END) AS to_app,
      COUNT(CASE WHEN ${toStore} THEN 1 END) AS to_store,
      COUNT(CASE WHEN e.event = 'site_cta' AND e.detail = 'buy' THEN 1 END) AS to_buy_page,
      COUNT(CASE WHEN e.event = 'site_cta' AND e.detail = 'pay' THEN 1 END) AS pay_tap
      ${sitePeople} GROUP BY 1 ORDER BY page_views DESC, page LIMIT 30`],
    ['site_countries', 'Site: by country', `SELECT COALESCE(v.country, 'unknown') AS country,${siteCols}
      ${siteBy} GROUP BY 1 ORDER BY page_views DESC, country LIMIT 20`],
    ['site_devices', 'Site: by device and system (a tablet set to ask for desktop pages can show as desktop / linux)', `SELECT v.device || ' / ' || v.os AS device,${siteCols}
      ${siteBy} GROUP BY 1 ORDER BY page_views DESC, device`],
    ['site_browsers', 'Site: by browser ("inapp-" = opened inside another app)', `SELECT v.browser AS browser,${siteCols}
      ${siteBy} GROUP BY 1 ORDER BY page_views DESC, browser`],
    ['site_languages', 'Site: by browser language', `SELECT COALESCE(v.lang, 'unknown') AS language,${siteCols}
      ${siteBy} GROUP BY 1 ORDER BY page_views DESC, language LIMIT 15`],
    ['landing', 'Web app: first opens, by the site page the visitor arrived on', `SELECT COALESCE(f.landing_path, '(not recorded)') AS arrived_on, COUNT(DISTINCT f.install) AS first_opens,${funnel}
      FROM hd_events f LEFT JOIN ${appRows} a ON a.install = f.install
      WHERE f.source = 'web' AND f.event = 'app_first_open' AND f.day BETWEEN ${since} AND ${today} AND ${personOf('f')}${recent('f')}${not('f')}
      GROUP BY 1 ORDER BY first_opens DESC, arrived_on LIMIT 20`],
    ['app_countries', 'Web app: browsers that used it in the period, by country, and what they did', `SELECT COALESCE(v.country, 'unknown') AS country, COUNT(DISTINCT v.install) AS browsers,${funnel}
      ${appBy} GROUP BY 1 ORDER BY browsers DESC, country LIMIT 20`],
    ['app_devices', 'Web app: by device and system', `SELECT v.device || ' / ' || v.os AS device, COUNT(DISTINCT v.install) AS browsers,${funnel}
      ${appBy} GROUP BY 1 ORDER BY browsers DESC, device`],
    ['app_browsers', 'Web app: by browser', `SELECT v.browser AS browser, COUNT(DISTINCT v.install) AS browsers,${funnel}
      ${appBy} GROUP BY 1 ORDER BY browsers DESC, browser`],
    ['app_languages', 'Web app: by browser language', `SELECT COALESCE(v.lang, 'unknown') AS language, COUNT(DISTINCT v.install) AS browsers,${funnel}
      ${appBy} GROUP BY 1 ORDER BY browsers DESC, language LIMIT 15`],
    ['app_time', 'Web app: time on screen in a visit (each step counts browsers that reached it)', `SELECT a.detail AS on_screen_for, COUNT(DISTINCT a.install) AS browsers
      FROM hd_site_events a WHERE a.event = 'session_time' AND a.day BETWEEN ${since} AND ${today} AND ${personOf('a')}${recent('a')}${not('a')}
      GROUP BY a.detail ORDER BY CASE a.detail WHEN 's10' THEN 1 WHEN 'm1' THEN 2 WHEN 'm3' THEN 3 WHEN 'm10' THEN 4 ELSE 5 END`],
    ['not_people', 'Not people: crawlers, scripts and automated browsers', `SELECT CASE WHEN v.device = 'bot' THEN 'crawler or script' ELSE 'automated browser' END AS kind,
      COUNT(DISTINCT v.install) AS ids, COUNT(a.id) AS app_events
      FROM hd_visitors v LEFT JOIN hd_events a ON a.install = v.install AND a.day BETWEEN ${since} AND ${today}${recent('a')}
      WHERE v.day BETWEEN ${since} AND ${today} AND (v.device = 'bot' OR v.auto = 1)${recent('v')}${not('v')} GROUP BY 1 ORDER BY ids DESC, kind`],
    ['site_days', 'Site: page views per day (UTC)', `SELECT e.day AS day,
      COUNT(CASE WHEN e.event = 'site_view' THEN 1 END) AS page_views,
      COUNT(CASE WHEN e.event = 'site_view' AND e.detail <> 'in' THEN 1 END) AS arrivals,
      COUNT(CASE WHEN ${toApp} THEN 1 END) AS to_app
      ${sitePeople} GROUP BY e.day ORDER BY e.day`],
  ];
  return sections.map(([key, title, sql]) => ({ key, title, sql: sql.replace(/\s+/g, ' ').trim() }));
}
