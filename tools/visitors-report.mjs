// Who visits the website and what they do there. Read only.
//
//   node tools/visitors-report.mjs [--days 7] [--exclude 038a,91c2] [--json]
//
// Runs one batch of counting queries against the homedesigner-community D1
// database through wrangler (the same sign-in as `wrangler d1 execute`) and
// prints plain text. Counts only: no visitor id is read or printed.
//
// What it reads (migration 0020, collected since 27 Dec 2026):
//   hd_visitors     one row per browser: country, device, system, browser
//                   family, main language, and whether it was a crawler or an
//                   automated browser. Written with the first batch a browser
//                   sends, from a site page or from the web app.
//   hd_site_events  site pages: site_view (where from + page), site_stay
//                   (s10, s30, m1, m3 on screen), site_cta (app, play,
//                   appstore, buy).
//   hd_events       the web app's own events (source = 'web'), with
//                   session_time (s10, m1, m3, m10, m30) since the same day.
//
// Crawlers and automated browsers are left out of every table but the last.
// --exclude takes the first four characters of ids to leave out (our own test
// visits). --days counts back from today, UTC, today included.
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
const today = Math.floor(Date.now() / 86_400_000);
const since = today - days + 1;

const not = (alias) => (exclude.length ? ` AND substr(${alias}.install, 1, 4) NOT IN (${exclude.map((s) => `'${s}'`).join(', ')})` : '');
// A person: not a crawler, and the browser did not say it was automated.
const person = "v.device <> 'bot' AND v.auto = 0";
const personOf = (alias) => `NOT EXISTS (SELECT 1 FROM hd_visitors b WHERE b.install = ${alias}.install AND (b.device = 'bot' OR b.auto = 1))`;
const funnel = (alias) => `
  COUNT(DISTINCT ${alias}.install) AS opened_app,
  COUNT(DISTINCT CASE WHEN ${alias}.event = 'editor_opened' THEN ${alias}.install END) AS editor,
  COUNT(DISTINCT CASE WHEN ${alias}.event = 'view_3d_opened' THEN ${alias}.install END) AS saw_3d,
  COUNT(DISTINCT CASE WHEN ${alias}.event = 'session_time' AND ${alias}.detail = 'm3' THEN ${alias}.install END) AS stayed_3min,
  COUNT(DISTINCT CASE WHEN ${alias}.event = 'pro_wall_shown' THEN ${alias}.install END) AS pro_screen,
  COUNT(DISTINCT CASE WHEN ${alias}.event = 'pro_buy_tap' THEN ${alias}.install END) AS buy_tap,
  COUNT(DISTINCT CASE WHEN ${alias}.event = 'pro_checkout' AND ${alias}.detail = 'paid' THEN ${alias}.install END) AS paid`;
const appJoin = `LEFT JOIN hd_events a ON a.install = v.install AND a.source = 'web' AND a.day >= ${since}`;
const newPeople = `FROM hd_visitors v ${appJoin} WHERE v.day >= ${since} AND ${person}${not('v')}`;

const sections = [
  ['New browsers in this period', `SELECT COUNT(*) AS browsers, COALESCE(SUM(v.device <> 'bot' AND v.auto = 0), 0) AS people,
    COALESCE(SUM(v.device = 'bot'), 0) AS crawlers_and_scripts, COALESCE(SUM(v.device <> 'bot' AND v.auto = 1), 0) AS automated_browsers
    FROM hd_visitors v WHERE v.day >= ${since}${not('v')}`],
  ['Where site visits came from (people; "in" = from another page of ours is left out)', `SELECT e.detail AS came_from, COUNT(DISTINCT e.install) AS visitors, COUNT(*) AS page_views
    FROM hd_site_events e WHERE e.day >= ${since} AND e.event = 'site_view' AND e.detail <> 'in' AND ${personOf('e')}${not('e')}
    GROUP BY e.detail ORDER BY visitors DESC, came_from LIMIT 25`],
  ['Site pages: who stayed and who clicked on (people)', `SELECT COALESCE(e.path, '(odd path)') AS page,
    COUNT(DISTINCT CASE WHEN e.event = 'site_view' THEN e.install END) AS visitors,
    COUNT(DISTINCT CASE WHEN e.event = 'site_stay' AND e.detail = 's10' THEN e.install END) AS stayed_10s,
    COUNT(DISTINCT CASE WHEN e.event = 'site_stay' AND e.detail = 'm1' THEN e.install END) AS stayed_1min,
    COUNT(DISTINCT CASE WHEN e.event = 'site_cta' AND e.detail LIKE 'app%' THEN e.install END) AS to_app,
    COUNT(DISTINCT CASE WHEN e.event = 'site_cta' AND e.detail IN ('play', 'appstore') THEN e.install END) AS to_store,
    COUNT(DISTINCT CASE WHEN e.event = 'site_cta' AND e.detail = 'buy' THEN e.install END) AS to_buy
    FROM hd_site_events e WHERE e.day >= ${since} AND ${personOf('e')}${not('e')}
    GROUP BY 1 ORDER BY visitors DESC, page LIMIT 30`],
  ['From a site page into the web app (people who saw a site page)', `SELECT COUNT(DISTINCT s.install) AS site_visitors,${funnel('a')}
    FROM (SELECT DISTINCT e.install FROM hd_site_events e WHERE e.day >= ${since} AND e.event = 'site_view' AND ${personOf('e')}${not('e')}) s
    LEFT JOIN hd_events a ON a.install = s.install AND a.source = 'web' AND a.day >= ${since}`],
  ['By country: what new browsers did in the web app', `SELECT COALESCE(v.country, 'unknown') AS country, COUNT(DISTINCT v.install) AS people,${funnel('a')}
    ${newPeople} GROUP BY 1 ORDER BY people DESC, country LIMIT 20`],
  ['By device and system', `SELECT v.device || ' / ' || v.os AS device, COUNT(DISTINCT v.install) AS people,${funnel('a')}
    ${newPeople} GROUP BY 1 ORDER BY people DESC, device`],
  ['By browser ("inapp-" = opened inside another app)', `SELECT v.browser AS browser, COUNT(DISTINCT v.install) AS people,${funnel('a')}
    ${newPeople} GROUP BY 1 ORDER BY people DESC, browser`],
  ['By browser language', `SELECT COALESCE(v.lang, 'unknown') AS language, COUNT(DISTINCT v.install) AS people,${funnel('a')}
    ${newPeople} GROUP BY 1 ORDER BY people DESC, language LIMIT 15`],
  ['Time in the web app (people; each step counts browsers that reached it)', `SELECT a.detail AS on_screen_for, COUNT(DISTINCT a.install) AS browsers
    FROM hd_events a WHERE a.source = 'web' AND a.event = 'session_time' AND a.day >= ${since} AND ${personOf('a')}${not('a')}
    GROUP BY a.detail ORDER BY CASE a.detail WHEN 's10' THEN 1 WHEN 'm1' THEN 2 WHEN 'm3' THEN 3 WHEN 'm10' THEN 4 ELSE 5 END`],
  ['Not people: crawlers, scripts and automated browsers', `SELECT CASE WHEN v.device = 'bot' THEN 'crawler or script' ELSE 'automated browser' END AS kind,
    COUNT(DISTINCT v.install) AS browsers, COUNT(a.id) AS app_events
    FROM hd_visitors v LEFT JOIN hd_events a ON a.install = v.install AND a.day >= ${since}
    WHERE v.day >= ${since} AND (v.device = 'bot' OR v.auto = 1)${not('v')} GROUP BY 1 ORDER BY browsers DESC`],
];

const root = resolve(import.meta.dirname, '..');
const workerDir = resolve(root, 'workers', 'design-sync');
const wrangler = [resolve(workerDir, 'node_modules', 'wrangler', 'bin', 'wrangler.js'), resolve(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js')].find((p) => existsSync(p));
if (!wrangler) {
  console.error('wrangler is not installed: run `npm ci` in workers/design-sync first');
  process.exit(2);
}
const command = sections.map(([, sql]) => sql.replace(/\s+/g, ' ').trim()).join('; ');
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
  console.log('Collected since 27 Dec 2026. A browser that used the site before then appears from its next visit.');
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
