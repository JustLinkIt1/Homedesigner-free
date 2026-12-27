// Who visits the website and what they do there. Read only.
//
//   node tools/visitors-report.mjs [--days 7] [--until 2026-12-31] [--exclude 038a,91c2] [--json]
//
// Runs one batch of counting queries against the homedesigner-community D1
// database through wrangler (the same sign-in as `wrangler d1 execute`) and
// prints plain text. Counts only: no id is read or printed.
//
// What it reads (migration 0020, collected since 27 Dec 2026):
//   hd_site_events  site pages: site_view (where from + page), site_stay
//                   (s10, s30, m1, m3 on screen), site_cta (app, play,
//                   appstore, buy, pay). Also the web app's session_time
//                   (s10, m1, m3, m10, m30 on screen), kept here so that
//                   hd_events has no new kind of row.
//   hd_visitors     country, device, system, browser family, main language,
//                   and whether it was a crawler or an automated browser. One
//                   row per web app browser (kept = 1), written with the first
//                   batch it sends; and one row per site page view (kept = 0).
//   hd_events       the web app's own events (source = 'web'), unchanged.
//
// Site pages keep no id in the browser, so they are counted per page view:
// the same person on three pages is three page views, and nothing links a
// page view to a later visit. (site/assets/site-menu.js has a switch, KEEP_ID,
// that would change this; the labels here assume it is off.) The web app is
// counted per browser, by the id it has always kept.
//
// Crawlers and automated browsers are left out of every table but the last.
// --exclude takes the first four characters of web app ids to leave out (our
// own test visits). --days counts back from today, UTC, today included;
// --until names another last day, for a period in the past.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const days = Math.max(1, Math.min(396, Number.parseInt(flag('--days') ?? '7', 10) || 7));
const exclude = (flag('--exclude') ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
if (exclude.some((s) => !/^[0-9a-f]{4}$/.test(s))) {
  console.error('--exclude takes the first four characters of ids, comma separated (for example 038a,91c2)');
  process.exit(2);
}
const until = flag('--until');
const today = Math.floor((until === undefined ? Date.now() : Date.parse(`${until}T00:00:00Z`)) / 86_400_000);
if (until !== undefined && (!/^\d{4}-\d{2}-\d{2}$/.test(until) || !Number.isFinite(today))) {
  console.error('--until takes a date such as 2026-12-31');
  process.exit(2);
}
const since = today - days + 1;

const not = (alias) => (exclude.length ? ` AND substr(${alias}.install, 1, 4) NOT IN (${exclude.map((s) => `'${s}'`).join(', ')})` : '');
// A person: not a crawler, and the browser did not say it was automated.
const person = "v.device <> 'bot' AND v.auto = 0";
const personOf = (alias) => `NOT EXISTS (SELECT 1 FROM hd_visitors b WHERE b.install = ${alias}.install AND (b.device = 'bot' OR b.auto = 1))`;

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
const sitePeople = `FROM hd_site_events e WHERE e.day BETWEEN ${since} AND ${today} AND e.event <> 'session_time' AND ${personOf('e')}${not('e')}`;
const siteBy = `FROM hd_site_events e JOIN hd_visitors v ON v.install = e.install
  WHERE e.day BETWEEN ${since} AND ${today} AND e.event <> 'session_time' AND ${person}${not('e')}`;

// The web app: what a browser did in the period. Its hd_events rows, and its
// session_time steps (those are kept in hd_site_events).
const appRows = `(SELECT install, event, detail FROM hd_events WHERE source = 'web' AND day BETWEEN ${since} AND ${today}
  UNION ALL SELECT install, event, detail FROM hd_site_events WHERE event = 'session_time' AND day BETWEEN ${since} AND ${today})`;
const funnel = `
  COUNT(DISTINCT CASE WHEN a.event = 'editor_opened' THEN a.install END) AS editor,
  COUNT(DISTINCT CASE WHEN a.event = 'view_3d_opened' THEN a.install END) AS saw_3d,
  COUNT(DISTINCT CASE WHEN a.event = 'session_time' AND a.detail = 'm3' THEN a.install END) AS stayed_3min,
  COUNT(DISTINCT CASE WHEN a.event = 'pro_wall_shown' THEN a.install END) AS pro_screen,
  COUNT(DISTINCT CASE WHEN a.event = 'pro_buy_tap' THEN a.install END) AS buy_tap,
  COUNT(DISTINCT CASE WHEN a.event = 'pro_checkout' AND a.detail = 'paid' THEN a.install END) AS paid`;
const appBy = `FROM hd_visitors v LEFT JOIN ${appRows} a ON a.install = v.install
  WHERE v.day BETWEEN ${since} AND ${today} AND v.kept = 1 AND ${person}${not('v')}`;

const sections = [
  ['In this period', `SELECT
    (SELECT COUNT(*) ${sitePeople} AND e.event = 'site_view') AS site_page_views,
    (SELECT COUNT(*) ${sitePeople} AND e.event = 'site_view' AND e.detail <> 'in') AS arrivals_on_the_site,
    (SELECT COUNT(*) FROM hd_visitors v WHERE v.day BETWEEN ${since} AND ${today} AND v.kept = 1 AND ${person}${not('v')}) AS new_web_app_browsers,
    (SELECT COUNT(*) FROM hd_visitors v WHERE v.day BETWEEN ${since} AND ${today} AND (v.device = 'bot' OR v.auto = 1)${not('v')}) AS crawlers_and_automated`],
  ['Site: where visits came from (an arrival = a page opened from outside our own pages)', `SELECT e.detail AS came_from, COUNT(*) AS arrivals
    ${sitePeople} AND e.event = 'site_view' AND e.detail <> 'in' GROUP BY e.detail ORDER BY arrivals DESC, came_from LIMIT 25`],
  ['Site: pages, time on the page and button taps', `SELECT COALESCE(e.path, '(odd path)') AS page,
    COUNT(CASE WHEN e.event = 'site_view' THEN 1 END) AS page_views,
    COUNT(CASE WHEN e.event = 'site_stay' AND e.detail = 's10' THEN 1 END) AS stayed_10s,
    COUNT(CASE WHEN e.event = 'site_stay' AND e.detail = 'm1' THEN 1 END) AS stayed_1min,
    COUNT(CASE WHEN ${toApp} THEN 1 END) AS to_app,
    COUNT(CASE WHEN ${toStore} THEN 1 END) AS to_store,
    COUNT(CASE WHEN e.event = 'site_cta' AND e.detail = 'buy' THEN 1 END) AS to_buy_page,
    COUNT(CASE WHEN e.event = 'site_cta' AND e.detail = 'pay' THEN 1 END) AS pay_tap
    ${sitePeople} GROUP BY 1 ORDER BY page_views DESC, page LIMIT 30`],
  ['Site: by country', `SELECT COALESCE(v.country, 'unknown') AS country,${siteCols}
    ${siteBy} GROUP BY 1 ORDER BY page_views DESC, country LIMIT 20`],
  ['Site: by device and system (a tablet set to ask for desktop pages can show as desktop / linux)', `SELECT v.device || ' / ' || v.os AS device,${siteCols}
    ${siteBy} GROUP BY 1 ORDER BY page_views DESC, device`],
  ['Site: by browser ("inapp-" = opened inside another app)', `SELECT v.browser AS browser,${siteCols}
    ${siteBy} GROUP BY 1 ORDER BY page_views DESC, browser`],
  ['Site: by browser language', `SELECT COALESCE(v.lang, 'unknown') AS language,${siteCols}
    ${siteBy} GROUP BY 1 ORDER BY page_views DESC, language LIMIT 15`],
  ['Web app: first opens, by the site page the visitor arrived on', `SELECT COALESCE(f.landing_path, '(not recorded)') AS arrived_on, COUNT(DISTINCT f.install) AS first_opens,${funnel}
    FROM hd_events f LEFT JOIN ${appRows} a ON a.install = f.install
    WHERE f.source = 'web' AND f.event = 'app_first_open' AND f.day BETWEEN ${since} AND ${today} AND ${personOf('f')}${not('f')}
    GROUP BY 1 ORDER BY first_opens DESC, arrived_on LIMIT 20`],
  ['Web app: new browsers by country, and what they did', `SELECT COALESCE(v.country, 'unknown') AS country, COUNT(DISTINCT v.install) AS browsers,${funnel}
    ${appBy} GROUP BY 1 ORDER BY browsers DESC, country LIMIT 20`],
  ['Web app: by device and system', `SELECT v.device || ' / ' || v.os AS device, COUNT(DISTINCT v.install) AS browsers,${funnel}
    ${appBy} GROUP BY 1 ORDER BY browsers DESC, device`],
  ['Web app: by browser', `SELECT v.browser AS browser, COUNT(DISTINCT v.install) AS browsers,${funnel}
    ${appBy} GROUP BY 1 ORDER BY browsers DESC, browser`],
  ['Web app: by browser language', `SELECT COALESCE(v.lang, 'unknown') AS language, COUNT(DISTINCT v.install) AS browsers,${funnel}
    ${appBy} GROUP BY 1 ORDER BY browsers DESC, language LIMIT 15`],
  ['Web app: time on screen in a visit (each step counts browsers that reached it)', `SELECT a.detail AS on_screen_for, COUNT(DISTINCT a.install) AS browsers
    FROM hd_site_events a WHERE a.event = 'session_time' AND a.day BETWEEN ${since} AND ${today} AND ${personOf('a')}${not('a')}
    GROUP BY a.detail ORDER BY CASE a.detail WHEN 's10' THEN 1 WHEN 'm1' THEN 2 WHEN 'm3' THEN 3 WHEN 'm10' THEN 4 ELSE 5 END`],
  ['Not people: crawlers, scripts and automated browsers', `SELECT CASE WHEN v.device = 'bot' THEN 'crawler or script' ELSE 'automated browser' END AS kind,
    COUNT(DISTINCT v.install) AS ids, COUNT(a.id) AS app_events
    FROM hd_visitors v LEFT JOIN hd_events a ON a.install = v.install AND a.day BETWEEN ${since} AND ${today}
    WHERE v.day BETWEEN ${since} AND ${today} AND (v.device = 'bot' OR v.auto = 1)${not('v')} GROUP BY 1 ORDER BY ids DESC, kind`],
];

const statements = sections.map(([, sql]) => sql.replace(/\s+/g, ' ').trim());
if (args.includes('--sql')) {
  // The queries alone, one a line: for checking them without a connection.
  console.log(statements.join('\n'));
  process.exit(0);
}
const root = resolve(import.meta.dirname, '..');
const workerDir = resolve(root, 'workers', 'design-sync');
const wrangler = [resolve(workerDir, 'node_modules', 'wrangler', 'bin', 'wrangler.js'), resolve(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js')].find((p) => existsSync(p));
if (!wrangler) {
  console.error('wrangler is not installed: run `npm ci` in workers/design-sync first');
  process.exit(2);
}
const command = statements.join('; ');
let results;
try {
  // Run through node itself, not a shell: the SQL is one argument as it is.
  const out = execFileSync(process.execPath, [wrangler, 'd1', 'execute', 'homedesigner-community', '--remote', '--json', '--command', command],
    { cwd: workerDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024 });
  results = JSON.parse(out).map((r) => r.results ?? []);
} catch (err) {
  const text = `${err.stdout ?? ''}${err.stderr ?? ''}${err.message ?? ''}`;
  if (/no such table: hd_(visitors|site_events)/.test(text)) console.error('The visitor tables are not in the database yet (migration 0020_site_visitors.sql).');
  else console.error(`The database query failed:\n${text.slice(0, 1200)}`);
  process.exit(1);
}
if (results.length !== sections.length) {
  console.error(`Expected ${sections.length} result sets, got ${results.length}`);
  process.exit(1);
}

if (args.includes('--json')) {
  console.log(JSON.stringify({ days, since_day: since, excluded: exclude, sections: sections.map(([title], i) => ({ title, rows: results[i] })) }, null, 2));
} else {
  const from = new Date(since * 86_400_000).toISOString().slice(0, 10);
  const to = new Date(today * 86_400_000).toISOString().slice(0, 10);
  console.log(`HomeDesigner website visitors, ${from} to ${to} (UTC, ${days} day${days === 1 ? '' : 's'})${exclude.length ? `, without ids starting ${exclude.join(', ')}` : ''}`);
  console.log('Collected since 27 Dec 2026. Site pages are counted per page view (no id is kept in the browser there);');
  console.log('the web app per browser. A browser that used the web app before then appears as new at its next visit.');
  sections.forEach(([title], i) => {
    const rows = results[i];
    console.log(`\n${title}`);
    if (!rows.length) {
      console.log('  (nothing yet)');
      return;
    }
    const columns = Object.keys(rows[0]);
    const cells = [columns.map((c) => c.replaceAll('_', ' ')), ...rows.map((r) => columns.map((c) => String(r[c] ?? '')))];
    const widths = columns.map((_, c) => Math.max(...cells.map((row) => row[c].length)));
    for (const row of cells) console.log(`  ${row.map((cell, c) => (c === 0 ? cell.padEnd(widths[c]) : cell.padStart(widths[c]))).join('  ')}`);
  });
}
