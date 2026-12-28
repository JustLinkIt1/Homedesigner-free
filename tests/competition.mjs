// The design competition (src/lib/competition.ts) and its starter home
// (src/data/competitionPlan.ts): when a competition counts as running, what
// the app links to, and that the home handed out is a sound, empty plan.
//
//   node tests/competition.mjs
import { build } from 'esbuild';
import { removeAtExit } from './temp-dir.mjs';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd().replaceAll('\\', '/');
const dir = mkdtempSync(join(tmpdir(), 'hdcompetition-'));
removeAtExit(dir);
const entry = join(process.cwd(), '.competition-entry.tmp.ts');
let failures = 0;
let checks = 0;
const check = (name, ok, detail = '') => {
  checks++;
  if (!ok) { failures++; console.log(`FAIL  ${name}${detail ? ` -- ${detail}` : ''}`); }
};

try {
  writeFileSync(entry, `
export * from '${root}/src/lib/competition.ts';
export * from '${root}/src/data/competitionPlan.ts';
`);
  const outfile = join(dir, 'competition.mjs');
  await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent', define: { 'import.meta.env.BASE_URL': '"/"', 'import.meta.env': '{}' } });
  const M = await import(pathToFileURL(outfile).href);

  // ---- the config file ----------------------------------------------------------
  const good = { version: 1, id: 'c1', active: true, closes: '2027-01-31', winner: '' };
  const c = M.cleanCompetition(good);
  check('a running competition is read', c && c.id === 'c1' && c.closes === '2027-01-31' && c.winner === undefined, JSON.stringify(c));
  check('switched off: none', M.cleanCompetition({ ...good, active: false }) === null);
  check('active must be true, not truthy', M.cleanCompetition({ ...good, active: 'yes' }) === null);
  check('another file version: none', M.cleanCompetition({ ...good, version: 2 }) === null);
  check('no id: none', M.cleanCompetition({ ...good, id: '' }) === null && M.cleanCompetition({ ...good, id: 'C 1' }) === null);
  check('a date that is not a day: none', M.cleanCompetition({ ...good, closes: '2027-13-45' }) === null && M.cleanCompetition({ ...good, closes: 'soon' }) === null);
  check('not an object: none', M.cleanCompetition(null) === null && M.cleanCompetition('x') === null && M.cleanCompetition([]) === null);
  check('a winner handle is kept', M.cleanCompetition({ ...good, winner: 'mia_builds' })?.winner === 'mia_builds');
  check('a winner that is not a handle is dropped', M.cleanCompetition({ ...good, winner: '<b>x</b>' })?.winner === undefined);
  const shipped = JSON.parse(readFileSync('public/competition/v1.json', 'utf8'));
  check('the shipped file is a competition once switched on', M.cleanCompetition({ ...shipped, active: true }) !== null, JSON.stringify(shipped));
  check('the shipped file has a yes-or-no switch', typeof shipped.active === 'boolean');

  // ---- where it stands ----------------------------------------------------------
  const at = (iso) => Date.parse(iso);
  check('open before the last day', M.competitionStage(c, at('2027-01-10T12:00:00Z')) === 'open');
  check('open to the end of the last day', M.competitionStage(c, at('2027-01-31T23:59:59Z')) === 'open');
  check('judging the moment the day is over', M.competitionStage(c, at('2027-02-01T00:00:00Z')) === 'judging');
  check('won once a winner is named', M.competitionStage({ ...c, winner: 'mia' }, at('2027-02-05T00:00:00Z')) === 'won');
  check('gone a month after the last day', M.competitionStage(c, at('2027-03-03T00:00:01Z')) === null && M.competitionStage({ ...c, winner: 'mia' }, at('2027-03-03T00:00:01Z')) === null);
  check('still shown 29 days after', M.competitionStage(c, at('2027-03-01T00:00:00Z')) === 'judging');
  check('one day left on the last day', M.competitionDaysLeft(c, at('2027-01-31T08:00:00Z')) === 1);
  check('two days left the day before', M.competitionDaysLeft(c, at('2027-01-30T08:00:00Z')) === 2);
  check('none left once closed', M.competitionDaysLeft(c, at('2027-02-02T08:00:00Z')) === 0);

  // ---- links --------------------------------------------------------------------
  const url = new URL(M.competitionEntryUrl(c));
  check('an entry is a new Showcase post on the forum', url.origin === 'https://homedesignerapp.com' && url.pathname === '/community/' && url.searchParams.get('compose') === 'showcase' && url.searchParams.get('competition') === 'c1', url.href);
  const list = new URL(M.competitionEntriesUrl());
  check('the entries are the Showcase', list.pathname === '/community/' && list.searchParams.get('category') === 'showcase');
  check('the forum page and the app agree on the entry title', M.COMPETITION_ENTRY_TITLE === 'Competition entry: ' && readFileSync('src/community/CommunityApp.tsx', 'utf8').includes("title: 'Competition entry: '"));

  // ---- the starter home ---------------------------------------------------------
  const plan = M.buildCompetitionPlan();
  check('walls, rooms and openings, nothing else', plan.walls.length === 19 && plan.rooms.length === 6 && plan.openings.length === 17 && plan.furniture.length === 0 && plan.background === null, `${plan.walls.length} walls, ${plan.rooms.length} rooms, ${plan.openings.length} openings`);
  check('named', plan.projectName === M.COMPETITION_PLAN_NAME && M.COMPETITION_PLAN_NAME === 'Competition home');
  check('the same plan every time', JSON.stringify(M.buildCompetitionPlan()) === JSON.stringify(plan));
  const ids = [...plan.walls, ...plan.rooms, ...plan.openings].map((x) => x.id);
  check('ids are unique', new Set(ids).size === ids.length);
  const xs = plan.walls.flatMap((w) => [w.start.x, w.end.x]);
  const ys = plan.walls.flatMap((w) => [w.start.y, w.end.y]);
  check('12 x 9 m outline', Math.min(...xs) === 0 && Math.max(...xs) === 1200 && Math.min(...ys) === 0 && Math.max(...ys) === 900);
  const len = (w) => Math.hypot(w.end.x - w.start.x, w.end.y - w.start.y);
  check('every wall is straight along x or y and has a length', plan.walls.every((w) => (w.start.x === w.end.x) !== (w.start.y === w.end.y) && len(w) >= 100));
  // Every wall end meets at least one other wall end: no loose ends.
  const ends = plan.walls.flatMap((w) => [w.start, w.end]).map((p) => `${p.x},${p.y}`);
  check('no wall ends in mid-air', ends.every((e) => ends.filter((o) => o === e).length >= 2));
  const area = (pts) => Math.abs(pts.reduce((a, p, i) => { const q = pts[(i + 1) % pts.length]; return a + p.x * q.y - q.x * p.y; }, 0)) / 2;
  check('the rooms fill the house (108 m2)', plan.rooms.reduce((a, r) => a + area(r.points), 0) === 1200 * 900);
  check('floors are left bare', plan.rooms.every((r) => r.floorMaterial === 'concrete'));
  const wallOf = (o) => plan.walls.find((w) => w.id === o.wallId);
  check('every opening is in a wall of the plan', plan.openings.every((o) => wallOf(o)));
  check('every opening fits its wall', plan.openings.every((o) => {
    const l = len(wallOf(o));
    return o.offset > 0 && o.offset < 1 && o.offset * l - o.width / 2 >= 8 && o.offset * l + o.width / 2 <= l - 8;
  }), plan.openings.filter((o) => { const l = len(wallOf(o)); return !(o.offset * l - o.width / 2 >= 8 && o.offset * l + o.width / 2 <= l - 8); }).map((o) => o.id).join());
  const doors = plan.openings.filter((o) => o.type === 'door');
  const windows = plan.openings.filter((o) => o.type === 'window');
  check('7 doors and 10 windows', doors.length === 7 && windows.length === 10);
  const outside = (w) => (w.start.x === w.end.x && (w.start.x === 0 || w.start.x === 1200)) || (w.start.y === w.end.y && (w.start.y === 0 || w.start.y === 900));
  check('one front door', doors.filter((o) => outside(wallOf(o))).length === 1);
  check('windows are in outside walls', windows.every((o) => outside(wallOf(o))));
  // A wall borders a room when both its ends lie on the room's outline.
  const onEdge = (p, pts) => pts.some((a, i) => {
    const b = pts[(i + 1) % pts.length];
    return (a.x === b.x && p.x === a.x && p.y >= Math.min(a.y, b.y) && p.y <= Math.max(a.y, b.y)) || (a.y === b.y && p.y === a.y && p.x >= Math.min(a.x, b.x) && p.x <= Math.max(a.x, b.x));
  });
  const borders = (w, r) => onEdge(w.start, r.points) && onEdge(w.end, r.points);
  for (const r of plan.rooms) {
    check(`${r.id}: a door leads in`, doors.some((o) => borders(wallOf(o), r)));
    check(`${r.id}: has a window`, windows.some((o) => borders(wallOf(o), r)) || r.id === 'cr_hall');
  }
  // Every room can be reached from the front door through doors.
  const reach = new Set(plan.rooms.filter((r) => doors.some((o) => outside(wallOf(o)) && borders(wallOf(o), r))).map((r) => r.id));
  for (let grew = true; grew;) {
    grew = false;
    for (const o of doors) {
      const sides = plan.rooms.filter((r) => borders(wallOf(o), r));
      if (sides.some((r) => reach.has(r.id))) for (const r of sides) if (!reach.has(r.id)) { reach.add(r.id); grew = true; }
    }
  }
  check('every room is reachable from the front door', reach.size === plan.rooms.length, [...reach].join());
} finally {
  rmSync(entry, { force: true });
  rmSync(dir, { recursive: true, force: true });
}
if (failures) { console.log(`competition: ${failures} of ${checks} checks FAILED`); process.exit(1); }
console.log(`competition: ${checks} checks passed`);
