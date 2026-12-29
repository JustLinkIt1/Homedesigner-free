// The PC's upload tool (tools/owner-snapshot.py): the parts that work things
// out, on made-up input with expected values worked out by hand. Nothing is
// read from a store, a server or a key file, and nothing is sent.
//
//   * Battle Crew: the test's "came back the next day" covers the whole test,
//     also once the test is older than the 14 first days the game's server
//     lists one by one; yesterday's players are left out (their next day is
//     not over); the country table adds up to the test's players.
//   * The notes file is written by hand: only the known fields are passed on,
//     a key the worker would refuse cannot stop the upload, and a file with
//     the wrong shape is an error for the notes alone.
//
//   node tests/owner-snapshot.mjs      (needs Python 3; set PYTHON to name one)
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

let checks = 0;
const check = (value, label) => { assert.ok(value, label); checks++; };

const python = [process.env.PYTHON, 'python3', 'python', 'py'].filter(Boolean)
  .find((name) => { const tried = spawnSync(name, ['-c', 'import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)'], { encoding: 'utf8' }); return tried.status === 0; });
if (!python) {
  // GitHub's runners have Python 3: there this must not pass by skipping.
  assert.ok(!process.env.CI, 'no Python 3 found on a CI machine');
  console.log('owner snapshot: skipped, no Python 3 on this machine (set PYTHON)');
  process.exit(0);
}

const driver = String.raw`
import importlib.util, io, json, os, sys, tempfile, contextlib
spec = importlib.util.spec_from_file_location('owner_snapshot', os.path.join('tools', 'owner-snapshot.py'))
tool = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tool)
out = {}

# ---- Battle Crew: 20 first days of 100 players; 10 of each day come back the next day.
T = 20100
def day_row(day):
    cohort = 100 if day <= T - 1 else 0
    back = 10 if day <= T - 2 else 4 if day == T - 1 else 0     # yesterday: 4 so far, today is not over
    return {'day': day, 'installs': 100, 'd1_cohort': cohort, 'd1_returned': back, 'minutes_avg': 7.5, 'finished_1': 60, 'finished_2': 30, 'ads_avg': 0.4}
pilot = {
    'since': T - 19, 'installs': 2000, 'labExcluded': 12, 'noBattle': {'installs': 50},
    # All test players whose first day is yesterday or earlier: 19 days of 100; 18 * 10 + 4 came back.
    'retention': [{'day': 1, 'cohort': 1900, 'returned': 184}, {'day': 3, 'cohort': 1700, 'returned': 60}],
    'day0': {'minutes_median': 4.5, 'minutes_avg': 8.5, 'sessions_avg': 1.5, 'saw_ad': 70},
    'ever': {'saw_ad': 90, 'ads': 400, 'rewarded': 20, 'won_a_battle': 900},
    'levels': [{'level': 1, 'started': 1900, 'finished': 1500}],
    'byDay': [day_row(day) for day in range(T, T - 14, -1)],      # the server lists the 14 newest first days only
    'byDayCountry': [{'day': T - 1, 'BR': 80, 'US': 9}],
    'byCountry': [
        {'country': 'BR', 'installs': 1500, 'd1_cohort': 1425, 'd1_returned': 140, 'minutes_avg': 8.5},
        {'country': 'US', 'installs': 300, 'd1_cohort': 285, 'd1_returned': 20, 'minutes_avg': 5.5},
        {'country': 'PT', 'installs': 2, 'd1_cohort': 2, 'd1_returned': 1, 'minutes_avg': 3.5},
    ],
    'daily': [{'day': T, 'active': 130, 'minutes_avg': 6.5, 'ads_avg': 0.5}],
}
report = {'today': T, 'generatedAt': T * 86400000, 'pilot': pilot, 'totals': {'installs': 5000, 'new_7d': 700, 'active_today': 130, 'active_7d': 800},
          'retentionByFirstApp': [{'app': '1.2.10', 'installs': 40, 'd1_cohort': 30, 'd1_returned': 3}, {'app': '1.2.9', 'installs': 900, 'd1_cohort': 900, 'd1_returned': 90}]}
out['game'] = tool.bc_reduce(report)
older = json.loads(json.dumps(report)); del older['pilot']['retention']
out['gameOlderServer'] = tool.bc_reduce(older)['test']['day1']
young = json.loads(json.dumps(report))
young['pilot'].update(installs=300, retention=[{'day': 1, 'cohort': 200, 'returned': 14}], byDay=[day_row(day) for day in range(T, T - 3, -1)], byCountry=[])
out['gameThirdDay'] = tool.bc_reduce(young)['test']
out['gameEmpty'] = tool.bc_reduce({'today': T, 'generatedAt': 0})['test']

# ---- The publisher's phases: day rows kept past the report's 14 days, then added up per phase.
phase_day = lambda date, players, final, came, minutes: {'date': date, 'players': players, 'br': players - 1, 'us': 1, 'day1Cohort': players if final else 0, 'day1Returned': came,
    'day1Final': final, 'finished1': players // 2, 'finished2': players // 4, 'minutesAvg': minutes, 'adsAvg': None}
with tempfile.TemporaryDirectory() as tmp:
    kept = os.path.join(tmp, 'days.json')
    tool.bc_keep_days([phase_day('2024-12-01', 100, True, 10, 4), phase_day('2024-12-02', 300, False, 0, 1)], kept)
    rows = tool.bc_keep_days([phase_day('2024-12-02', 300, True, 60, 8), phase_day('2024-12-09', 40, True, 20, 5), phase_day('2024-12-10', 80, False, 7, 2)], kept)
    out['keptDays'] = [[d['date'], d['day1Returned']] for d in rows]
    with open(kept, 'w') as f:
        f.write('[{')
    with contextlib.redirect_stderr(io.StringIO()):
        out['keptAfterBroken'] = [len(tool.bc_keep_days(rows[:1], kept)), sorted(os.listdir(tmp))]
PHASES = [{'name': 'Second', 'from': '2024-12-09'}, {'name': 'First', 'from': '2024-12-01', 'until': '2024-12-05'}, {'name': 'Later', 'from': '2025-02-01'}]
out['phases'] = tool.bc_phases(rows, PHASES, '2024-12-10')
out['phasesNoEnd'] = tool.bc_phases(rows, [{'name': 'A', 'from': '2024-12-01'}, {'name': 'B', 'from': '2024-12-09'}], '2024-12-10')
out['phasesNone'] = tool.bc_phases(rows, None, '2024-12-10')

# ---- The notes file.
def notes(value):
    said = io.StringIO()
    with contextlib.redirect_stderr(said):
        try:
            cleaned = tool.clean_notes(value)
            return {'notes': cleaned, 'refused': list(tool.forbidden_keys(cleaned)), 'said': said.getvalue().strip()}
        except Exception as exc:
            return {'error': tool.safe_error(exc)}
good = {'updated': '2026-11-27', 'watch': [{'date': '2026-11-27', 'level': 'warn', 'text': ' Keep an eye on this. '}, {'level': 'info', 'text': 'And know this.'}],
        'publisherTest': {'name': 'A publisher', 'portal': 'https://example.com/portal', 'status': 'Running.', 'resultsExpected': '2 January', 'targets': {'day1': 0.4, 'minutesMedian': 12}}}
out['good'] = notes(good)
out['slips'] = notes({
    'updated': {'when': 'today'}, 'installs': 5, 'customerNote': 'x',
    'watch': [{'text': 'Kept.', 'level': 'urgent', 'email': 'a@example.com', 'date': 20261127}, 'just a line', {'text': '   '}, {'level': 'warn'}, {'text': 'y' * 900, 'level': 'warn'}],
    'publisherTest': {'name': 7, 'portal': 'javascript:alert(1)', 'orderNumber': 3, 'targets': {'day1': '35%', 'minutesMedian': 15, 'costPerInstall': 0.4, 'done': True}},
})
out['phaseNotes'] = notes({'publisherTest': {'name': 'P', 'phases': [{'name': 'One', 'from': '2024-12-01', 'until': '2024-12-05', 'installs': 3}, {'name': 'Two', 'from': '2024-12-09'}, {'name': 'Bad', 'from': 'soon'}, {'from': '2024-12-01'}, {'name': 'Backwards', 'from': '2024-12-09', 'until': '2024-12-01'}, 'a line']}})
out['many'] = notes({'watch': [{'text': 'note %d' % i} for i in range(25)]})
out['watchNotAList'] = notes({'watch': {'date': '2026-11-27', 'level': 'warn', 'text': 'one note, not in a list'}})
out['testNotAnObject'] = notes({'publisherTest': 'A publisher'})
out['bare'] = notes({})

# read_notes: the file's own faults.
def from_file(text):
    with tempfile.TemporaryDirectory() as tmp:
        path = os.path.join(tmp, 'notes.json')
        if text is not None:
            with open(path, 'w', encoding='utf-8') as f:
                f.write(text)
        os.environ['OWNER_NOTES_FILE'] = path
        try:
            with contextlib.redirect_stderr(io.StringIO()):
                return {'notes': tool.read_notes()}
        except Exception as exc:
            return {'error': tool.safe_error(exc)}
out['noFile'] = from_file(None)
out['brokenFile'] = from_file('{ "watch": [ ')
out['listFile'] = from_file('[1, 2]')
out['hugeFile'] = from_file(json.dumps({'watch': [{'text': 'z' * 300} for _ in range(20)]}))
out['goodFile'] = from_file('\ufeff' + json.dumps(good))
# ---- App Store: the 14th is in both files (the newer one counts), a refund, a day before the window.
buy = lambda d, n, usd: {'Date': d, 'Purchases': n, 'Proceeds in USD': usd}
get = lambda d, kind, n: {'Date': d, 'Download Type': kind, 'Counts': n}
days, proceeds = tool.apple_reduce({
    'App_Downloads_Standard': {
        '2026-12-15': [get('2026-12-14', 'First-time download', '3'), get('2026-11-01', 'First-time download', '50')],
        '2026-12-16': [get('2026-12-14', 'First-time download', '4'), get('2026-12-14', 'Redownload', '9'), get('2026-12-15', 'First-time download', '2')]},
    'App_Store_Purchases_Standard': {
        '2026-12-16': [buy('2026-12-15', '2', '10.50'), buy('2026-12-15', '1', '1.25')],
        '2026-12-17': [buy('2026-12-16', '-1', '-5.25')]},
}, '2026-12-01')
out['apple'] = {'days': days, 'proceeds': proceeds}

print(json.dumps(out))
`;

const ran = spawnSync(python, ['-c', driver], { encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', PYTHONIOENCODING: 'utf-8' } });
assert.equal(ran.status, 0, `the tool's functions ran: ${ran.stderr.slice(0, 1500)}`);
const out = JSON.parse(ran.stdout);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---- Battle Crew ----------------------------------------------------------
check(same(out.keptDays, [['2024-12-01', 10], ['2024-12-02', 60], ['2024-12-09', 20], ['2024-12-10', 7]]), 'a day the report no longer lists is kept, and the newest reading of a day wins');
check(same(out.keptAfterBroken, [1, ['days.json', 'days.json.broken']]), 'a broken file of kept days is put aside, not written over');
check(out.phases.length === 2 && out.phases[0].name === 'First' && out.phases[1].name === 'Second', 'phases in the order of their dates; one that has not begun is left out');
check(same(out.phases[0], { name: 'First', from: '2024-12-01', players: 400, br: 398, us: 2, day1: { cohort: 400, returned: 70 }, finished1: 200, finished2: 100, minutesAvg: 7, adsAvg: null, until: '2024-12-05' }),
  `a finished phase adds up its days, minutes by the number of players (got ${JSON.stringify(out.phases[0])})`);
check(out.phases[1].players === 120 && same(out.phases[1].day1, { cohort: 40, returned: 20 }) && !('until' in out.phases[1]), "a running phase: today's players count, their next day does not yet");
check(out.phasesNoEnd[0].until === '2024-12-08' && out.phasesNoEnd[0].players === 400 && same(out.phasesNone, []), 'a phase without an end runs to the day before the next one; no phases, no rows');
check(same(out.phaseNotes.notes.publisherTest.phases, [{ name: 'One', from: '2024-12-01', until: '2024-12-05' }, { name: 'Two', from: '2024-12-09' }]) && out.phaseNotes.refused.length === 0 && out.phaseNotes.said.includes('publisherTest.phases[2]'),
  'the notes file: only phases with a name and real dates get through, the others are named');
const test = out.game.test;
// 20 first days; today's and yesterday's players have no finished next day: 18 days * 100 players, 18 * 10 came back.
check(same(test.day1, { cohort: 1800, returned: 180 }), `the whole test's next-day return, also past the 14 days the server lists (got ${JSON.stringify(test.day1)})`);
check(test.players === 2000 && test.testPhonesLeftOut === 12 && test.neverStartedABattle === 50 && test.minutesMedian === 4.5, 'players, test phones and first-day minutes pass through');
check(same(out.gameOlderServer, { cohort: 1200, returned: 120 }), "a server without its own figure: the sum of the days it lists that are over (12 * 100)");
check(test.days.length === 14 && test.days[0].date === '2024-12-30' && test.days[13].date === '2025-01-12', 'the per-day rows, oldest first (day 20089 is 1 January 2025, so day 20100 is the 12th)');
check(test.days.filter((d) => d.day1Final).length === 12 && !test.days[12].day1Final && !test.days[13].day1Final, "yesterday's and today's rows are marked as not final");
check(test.days[12].br === 80 && test.days[12].us === 9 && test.days[11].br === 0, 'players from Brazil and the US per first day');
check(same(test.countries, [
  { country: 'BR', minutesAvg: 8.5, players: 1500, day1Cohort: 1425, day1Returned: 140 },
  { country: 'US', minutesAvg: 5.5, players: 300, day1Cohort: 285, day1Returned: 20 },
  { country: 'other', players: 200 },
]), `countries with under three players are not named, and everybody else is one row with players only (got ${JSON.stringify(test.countries)})`);
check(test.countries.reduce((sum, row) => sum + row.players, 0) === test.players, "the country table adds up to the test's players");
check(same(out.game.firstVersions.map((v) => v.version), ['1.2.10', '1.2.9']), 'versions newest first, by number and not by text');
check(same(out.game.all, { players90d: 5000, new7d: 700, activeToday: 130, active7d: 800 }) && out.game.today === '2025-01-12', 'the totals for all players');
// The third day of a test: first days T-2, T-1, T. Only T-2 has a finished next day: 100 players, 10 came back.
check(same(out.gameThirdDay.day1, { cohort: 100, returned: 10 }) && same(out.gameThirdDay.countries, [{ country: 'other', players: 300 }]), 'a young test, and a report that names no country');
check(same(out.gameEmpty.day1, { cohort: 0, returned: 0 }) && out.gameEmpty.days.length === 0 && out.gameEmpty.countries.length === 0 && out.gameEmpty.players === 0, 'a report without a test block gives zeros, not an error');

// ---- Notes ----------------------------------------------------------------
check(same(out.good.notes, {
  updated: '2026-11-27',
  watch: [{ level: 'warn', text: 'Keep an eye on this.', date: '2026-11-27' }, { level: 'info', text: 'And know this.' }],
  publisherTest: { name: 'A publisher', portal: 'https://example.com/portal', status: 'Running.', resultsExpected: '2 January', targets: { day1: 0.4, minutesMedian: 12 } },
}) && out.good.said === '', 'a good notes file passes as it is, trimmed, and nothing is reported');
const slips = out.slips.notes;
check(same(slips.watch, [{ level: 'info', text: 'Kept.' }, { level: 'warn', text: 'y'.repeat(400) }]), 'notes without words are left out, an unknown level is "info", a date that is not text is dropped, long text is cut');
check(same(slips.publisherTest, { targets: { minutesMedian: 15 } }) && !('updated' in slips), 'only text, an https link and numbers get through for the publisher test');
check(same(Object.keys(slips), ['watch', 'publisherTest']) && out.slips.refused.length === 0, 'keys the worker would refuse (installs, customerNote, email, orderNumber, costPerInstall) are not passed on');
check(['customerNote', 'installs', 'watch[0].email', 'watch[1] (no text)', 'publisherTest.portal (not an https link)', 'publisherTest.targets.costPerInstall', 'publisherTest.targets.day1', 'publisherTest.orderNumber']
  .every((name) => out.slips.said.includes(name)), `what was left out is said on stderr for the log (${out.slips.said})`);
check(out.many.notes.watch.length === 20 && out.many.said.includes('only the first 20'), 'at most twenty notes');
check(/must be a list/.test(out.watchNotAList.error ?? '') && /must be an object/.test(out.testNotAnObject.error ?? ''), 'a wrong shape is an error for the notes');
check(same(out.bare.notes, {}), 'an empty object is fine');
check(out.noFile.notes === null, 'no notes file: no notes');
check(/JSONDecodeError/.test(out.brokenFile.error ?? '') && /one JSON object/.test(out.listFile.error ?? '') && /over 4096 bytes/.test(out.hugeFile.error ?? ''), 'a broken, wrong or oversized file is an error for the notes');
check(same(out.goodFile.notes, out.good.notes), 'a file saved with a byte-order mark is read');

check(JSON.stringify(out.apple.days) === JSON.stringify({ '2026-12-14': { downloads: 4, purchases: 0, refunds: 0 }, '2026-12-15': { downloads: 2, purchases: 3, refunds: 0 }, '2026-12-16': { downloads: 0, purchases: 0, refunds: 1 } }),
  `App Store: a day sent twice counts once, a refund is not a sale (${JSON.stringify(out.apple.days)})`);
check(out.apple.proceeds['2026-12-15'] === 11.75 && out.apple.proceeds['2026-12-16'] === -5.25, 'App Store: proceeds per day');

console.log(`owner snapshot: ${checks} checks passed`);
