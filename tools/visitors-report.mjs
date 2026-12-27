// Who visits the website and what they do there. Read only.
//
//   node tools/visitors-report.mjs [--days 7] [--until 2026-12-31] [--exclude 038a,91c2] [--json]
//
// Runs one batch of counting queries (workers/design-sync/src/visitor-report.ts,
// shared with the owner dashboard's Visitors tab) against the homedesigner-community D1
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
import { pathToFileURL } from 'node:url';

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

// The queries themselves live with the server (the owner dashboard shows the
// same tables): workers/design-sync/src/visitor-report.ts.
const root = resolve(import.meta.dirname, '..');
let visitorSections;
try {
  ({ visitorSections } = await import(pathToFileURL(resolve(root, 'workers', 'design-sync', 'src', 'visitor-report.ts')).href));
} catch (err) {
  console.error(`Could not load workers/design-sync/src/visitor-report.ts (this needs Node 22.18 or newer):\n${err.message}`);
  process.exit(2);
}
const sections = visitorSections({ since, today, exclude });

const statements = sections.map((section) => section.sql);
if (args.includes('--sql')) {
  // The queries alone, one a line: for checking them without a connection.
  console.log(statements.join('\n'));
  process.exit(0);
}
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

// The per-day rows carry a UTC day number (the dashboard needs it): show the date.
results = results.map((rows, i) => (sections[i].key === 'site_days'
  ? rows.map(({ day, ...rest }) => ({ date: new Date(Number(day) * 86_400_000).toISOString().slice(0, 10), ...rest }))
  : rows));

if (args.includes('--json')) {
  console.log(JSON.stringify({ days, since_day: since, excluded: exclude, sections: sections.map((section, i) => ({ key: section.key, title: section.title, rows: results[i] })) }, null, 2));
} else {
  const from = new Date(since * 86_400_000).toISOString().slice(0, 10);
  const to = new Date(today * 86_400_000).toISOString().slice(0, 10);
  console.log(`HomeDesigner website visitors, ${from} to ${to} (UTC, ${days} day${days === 1 ? '' : 's'})${exclude.length ? `, without ids starting ${exclude.join(', ')}` : ''}`);
  console.log('Collected since 27 Dec 2026. Site pages are counted per page view (no id is kept in the browser there);');
  console.log('the web app per browser. A browser that used the web app before then appears as new at its next visit.');
  sections.forEach((section, i) => {
    const rows = results[i];
    console.log(`\n${section.title}`);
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
