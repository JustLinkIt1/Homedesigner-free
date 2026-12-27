// The owner dashboard's newer tabs: website visitors, Google search, Android app
// health and Battle Crew. Each takes the dashboard body as the worker returns it
// (owner.ts) and shows totals only. A source that could not be read on the PC is
// said so in place of its numbers; nothing here invents a figure.
import { useState } from 'react';
import type { ReactNode } from 'react';
import {
  BC_TEAM_LINE, GOOGLE_LIMITS, RATING_TEAM_LINE, VISITOR_PERIODS, latest, notesOf, pct, playInstalls, playUninstalls, ratePct, ratingShown, regionCode, sourceData,
  vitalsNow,
} from './ownerData';
import type {
  AttentionLevel, BcGame, Cell, Dashboard, PlayData, PlayDay, PublisherTest, SearchTotals, Snapshot, Source, VisitorRow, VitalsApp, VitalsLimits,
} from './ownerData';
import { Chip, DataTable, Meter, SeriesChart, ShareBars, SourceNote, Tile, n, shortDate, when } from './OwnerCharts';
import type { Column } from './OwnerCharts';

const REGION_NAMES = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames(undefined, { type: 'region' }) : null;
/** "BR" or "BRA" as "Brazil"; anything that is not a country code we know stays as it is. */
function countryName(code: string): string {
  if (/^zzz$/i.test(code)) return 'Unknown';
  const region = regionCode(code);
  if (!REGION_NAMES || !region) return code;
  try {
    return REGION_NAMES.of(region) ?? code;
  } catch {
    return code;
  }
}

const place = (position: number | null | undefined) => (position == null ? '–' : position.toFixed(1));
const one = (value: number | null | undefined) => (value == null ? '–' : value.toLocaleString(undefined, { maximumFractionDigits: 1 }));

function Card({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="od-card">
      <header className="od-card-head"><h2>{title}</h2>{aside}</header>
      {children}
    </section>
  );
}

// ---- Website visitors -----------------------------------------------------------

const VISITOR_LABELS: Record<string, string> = {
  came_from: 'Came from', arrivals: 'Arrivals', page: 'Page', page_views: 'Page views', stayed_10s: 'Stayed 10 s', stayed_30s: 'Stayed 30 s',
  stayed_1min: 'Stayed 1 min', stayed_3min: 'Stayed 3 min', to_app: 'To the web app', to_store: 'To an app store', to_buy_page: 'To the buy page',
  to_buy: 'To buying', pay_tap: 'Tapped pay', country: 'Country', device: 'Device', browser: 'Browser', language: 'Language',
  arrived_on: 'Arrived on', first_opens: 'First opens', browsers: 'Browsers', editor: 'Editor', saw_3d: 'Saw 3D',
  pro_screen: 'Pro screen', buy_tap: 'Tapped buy', paid: 'Paid', on_screen_for: 'On screen for', kind: 'What', ids: 'Ids', app_events: 'App events',
};
/** Long tables open with their top rows; the rest is one tap away. */
const TABLE_ROWS = 10;
const SCREEN_TIME: Record<string, string> = { s10: '10 seconds', m1: '1 minute', m3: '3 minutes', m10: '10 minutes', m30: '30 minutes' };
const PERIOD_LABEL: Record<number, string> = { 1: 'Today', 7: '7 days', 28: '28 days' };

function firstCell(key: string, value: Cell): string {
  if (value == null || value === '') return '(not recorded)';
  const text = String(value);
  if (key === 'came_from') return text === 'direct' ? 'No source (typed, bookmark or an app)' : text.replace(/^ref:/, '');
  if (key === 'on_screen_for') return SCREEN_TIME[text] ?? text;
  if (key === 'country') return countryName(text);
  return text;
}

function VisitorTable({ rows }: { rows: VisitorRow[] | undefined }) {
  const [all, setAll] = useState(false);
  if (!rows || rows.length === 0) return <p className="od-note od-flush">Nothing in this period.</p>;
  const keys = Object.keys(rows[0]);
  const columns: Array<Column<VisitorRow>> = keys.map((key, i) => ({
    label: VISITOR_LABELS[key] ?? key,
    cell: (row) => (i === 0 ? firstCell(key, row[key]) : typeof row[key] === 'number' ? n(row[key] as number) : row[key] ?? '–'),
  }));
  const shown = all ? rows : rows.slice(0, TABLE_ROWS);
  return (
    <>
      <div className="od-scroll"><DataTable columns={columns} rows={shown} rowKey={(row, i) => `${i}:${String(row[keys[0]])}`} /></div>
      {rows.length > TABLE_ROWS && (
        <button type="button" className="od-link od-more" onClick={() => setAll((v) => !v)}>
          {all ? 'Show the top rows only' : `Show all ${rows.length} rows`}
        </button>
      )}
    </>
  );
}

export function VisitorsPanel({ dashboard, period, onPeriod, loading }: {
  dashboard: Dashboard; period: number; onPeriod: (days: number) => void; loading: boolean;
}) {
  const visitors = dashboard.visitors;
  const periods = (
    <div className="od-seg" role="group" aria-label="Period">
      {VISITOR_PERIODS.map((days) => (
        <button key={days} type="button" aria-pressed={days === period} disabled={loading} onClick={() => onPeriod(days)}>
          {PERIOD_LABEL[days] ?? `${days} days`}
        </button>
      ))}
    </div>
  );
  if (!visitors || 'error' in visitors) {
    return (
      <Card title="Website visitors" aside={periods}>
        <p className="od-warn">{visitors ? visitors.error : 'The server is one release behind this page: it does not send visitor numbers yet.'}</p>
      </Card>
    );
  }
  const totals = visitors.tables.totals?.[0] ?? {};
  const count = (key: string) => (typeof totals[key] === 'number' ? (totals[key] as number) : null);
  const table = (key: string) => visitors.tables[key];
  // One under the other: each of these tables has seven or eight columns.
  const split = (items: Array<[string, string]>) => items.map(([key, title]) => (
    <div key={key} className="od-block"><h3>{title}</h3><VisitorTable rows={table(key)} /></div>
  ));

  return (
    <>
      <Card title="Website visitors" aside={periods}>
        <p className="od-note od-flush">
          {loading ? 'Loading… ' : ''}{shortDate(visitors.window.from)} to {shortDate(visitors.window.to)} (UTC days). Counting started {shortDate(visitors.collectedSince)}.
          The website keeps no id in the browser, so its numbers are page views, never people. Crawlers and automated browsers are left out.
        </p>
      </Card>
      <div className="od-tiles">
        <Tile label="Page views on the website" value={n(count('site_page_views'))} sub="Every page opened, also moving between our own pages" />
        <Tile label="Arrivals" value={n(count('arrivals_on_the_site'))} sub="A page opened from outside: search, an assistant, a link, typed in" />
        <Tile label="New browsers in the web app" value={n(count('new_web_app_browsers'))} sub="Seen for the first time since counting started" />
        <Tile label="Crawlers and automated, left out" value={n(count('crawlers_and_automated'))} sub="Not counted in anything above" />
      </div>
      <SeriesChart
        title="Website page views per day" valueLabel="Page views" extraLabel="Of which"
        points={(visitors.days ?? []).map((d) => ({ date: d.date, value: d.page_views, extra: `${n(d.arrivals)} arrivals · ${n(d.to_app)} to the web app` }))}
        note="Days are UTC. The website's script is cached for up to four hours, so the first hours after a change undercount."
      />
      <Card title="Where visits came from">
        <VisitorTable rows={table('sources')} />
        <p className="od-note">One row per arrival. Search engines and assistants appear by their address; links we tagged ourselves appear by their tag.</p>
      </Card>
      <Card title="What people did, page by page">
        <VisitorTable rows={table('pages')} />
        <p className="od-note">"Stayed" counts a page that was still open and in front after that long.</p>
      </Card>
      <Card title="Who visits the website">
        {split([['site_countries', 'By country'], ['site_devices', 'By device'], ['site_browsers', 'By browser'], ['site_languages', 'By language']])}
      </Card>
      <Card title="Web app: first opens, by the site page they arrived on">
        <VisitorTable rows={table('landing')} />
        <p className="od-note">
          Each browser is counted once per step. These are browsers, so one person on two devices counts twice. This table counts
          first opens ever, from the app's own events. The tile above counts browsers seen for the first time since counting
          started on {shortDate(visitors.collectedSince)}, which in the first weeks includes people who had used the web app
          before, so the two do not have to add up. Time on screen is counted from that day on.
        </p>
      </Card>
      <Card title="Who uses the web app">
        {split([['app_countries', 'By country'], ['app_devices', 'By device'], ['app_browsers', 'By browser'], ['app_languages', 'By language']])}
        <p className="od-note">
          Every browser that did something in the web app in the period, new or returning, counted once, and what it did in
          the period. A browser has a country, device and language here only once it has been seen
          since {shortDate(visitors.collectedSince)}.
        </p>
      </Card>
      <div className="od-cols">
        <Card title="Web app: time on screen in a visit">
          <VisitorTable rows={table('app_time')} />
          <p className="od-note">Each step counts the browsers that reached it.</p>
        </Card>
        <Card title="Left out: not people">
          <VisitorTable rows={table('not_people')} />
        </Card>
      </div>
    </>
  );
}

// ---- Google search ----------------------------------------------------------------

function change(now: number, before: number): string {
  if (before <= 0) return now > 0 ? `${n(before)} in the 28 days before` : 'none before either';
  const diff = ((now - before) / before) * 100;
  return `${n(before)} in the 28 days before (${diff >= 0 ? '+' : ''}${Math.round(diff)}%)`;
}

function SearchTable<T extends SearchTotals>({ rows, label, name }: { rows: T[]; label: string; name: (row: T) => string }) {
  return (
    <DataTable
      rows={rows} rowKey={(row, i) => `${i}:${name(row)}`} empty="Nothing in these 28 days." words
      columns={[
        { label, cell: (row) => name(row) },
        { label: 'Clicks', cell: (row) => n(row.clicks) },
        { label: 'Times shown', cell: (row) => n(row.impressions) },
        { label: 'Average place', cell: (row) => place(row.position) },
      ]}
    />
  );
}

export function SearchPanel({ snapshot }: { snapshot: Snapshot | null }) {
  const search = sourceData(snapshot?.search);
  if (!search) {
    return <Card title="Google search"><SourceNote name="Google Search Console" source={snapshot?.search} /></Card>;
  }
  const fresh = search.freshDays ?? [];
  return (
    <>
      <div className="od-tiles">
        <Tile label="Clicks from Google, 28 days" value={n(search.total.clicks)} sub={change(search.total.clicks, search.before.clicks)} />
        <Tile label="Times shown in results" value={n(search.total.impressions)} sub={change(search.total.impressions, search.before.impressions)} />
        <Tile label="Average place in results" value={place(search.total.position)} sub={`1 is the top, 10 ends page one · before ${place(search.before.position)}`} />
        <Tile label="Clicks from Google's AI answers" value={n(search.ai.clicks)}
          sub={`${n(search.ai.impressions)} times shown · ${n(search.aiBefore.clicks)} clicks in the 28 days before`} />
      </div>
      <SeriesChart
        title="Clicks from Google per day" valueLabel="Clicks" extraLabel="Also"
        points={search.days.map((d) => ({
          date: d.date, value: d.clicks,
          extra: `shown ${n(d.impressions)} · place ${place(d.position)} · AI answers ${n(d.aiClicks)}`,
        }))}
        note={(
          <>
            The 28 days end on {shortDate(search.finalDay)}, the newest day Google has finished counting (it runs two days behind).
            {fresh.length > 0 && ` Still being counted: ${fresh.map((d) => `${shortDate(d.date)} ${n(d.clicks)} ${d.clicks === 1 ? 'click' : 'clicks'}`).join(', ')}.`}
            {' '}The team's rule: under 10 clicks a day for three days running means read these numbers at once.
          </>
        )}
      />
      <Card title="Pages shown often but far down">
        <SearchTable rows={search.chances} label="Page" name={(row) => row.page} />
        <p className="od-note">Google already shows these pages a lot, on a late results page. Moving one of them up is where new visitors would come from.</p>
      </Card>
      <Card title="What people searched for">
        <SearchTable rows={search.queries} label="Search" name={(row) => row.query} />
      </Card>
      <Card title="Pages people landed on">
        <SearchTable rows={search.pages} label="Page" name={(row) => row.page} />
      </Card>
      <Card title="Countries">
        <SearchTable rows={search.countries} label="Country" name={(row) => countryName(row.country)} />
      </Card>
    </>
  );
}

// ---- Android app health -----------------------------------------------------------

function HealthApp({ name, source, limits, teamLine }: { name: string; source: Source<VitalsApp>; limits: VitalsLimits; teamLine?: number }) {
  const app = sourceData(source);
  const now = vitalsNow(app);
  if (!app || !now) {
    return (
      <Card title={`${name} on Android`}>
        {app ? <p className="od-note">Google has no figures for this app in the last 28 days.</p> : <SourceNote name="Android vitals" source={source} />}
      </Card>
    );
  }
  const overGoogle = (now.anr28 ?? 0) > limits.anr || (now.crash28 ?? 0) > limits.crash;
  const overTeam = teamLine != null && Math.max(now.anr28 ?? 0, now.crash28 ?? 0) > teamLine;
  const level: AttentionLevel = overGoogle ? 'bad' : overTeam ? 'warn' : 'good';
  const word = overGoogle ? "Above Google's line" : overTeam ? "Above the team's line" : "Under Google's lines";
  const side = (value: number | null, limit: number): AttentionLevel => (value != null && value > limit ? 'bad' : 'good');
  const versions = app.versions ?? [];
  return (
    <>
      <Card title={`${name} on Android`} aside={<Chip level={level}>{word}</Chip>}>
        <div className="od-cols">
          <div>
            <h3>Freezes (ANR), last 28 days</h3>
            <div className="od-big">{ratePct(now.anr28)}</div>
            <Meter value={now.anr28} limit={limits.anr} format={ratePct} limitLabel="Google's line" level={side(now.anr28, limits.anr)} />
          </div>
          <div>
            <h3>Crashes, last 28 days</h3>
            <div className="od-big">{ratePct(now.crash28)}</div>
            <Meter value={now.crash28} limit={limits.crash} format={ratePct} limitLabel="Google's line" level={side(now.crash28, limits.crash)} />
          </div>
        </div>
        <p className="od-note">
          Newest day Google has: {shortDate(now.date)}{now.users != null ? `, about ${n(now.users)} measured users that day` : ''}.
          Last 7 days: freezes {ratePct(now.anr7)}, crashes {ratePct(now.crash7)}.
          {teamLine != null && ` The team's own line for the frozen test build is ${ratePct(teamLine)}.`}
        </p>
        {(app.notes ?? []).map((note) => <p key={note} className="od-note">{note}</p>)}
      </Card>
      <div className="od-cols">
        <SeriesChart
          title={`${name}: freezes, 28-day figure`} kind="line" whole={false} format={ratePct} valueLabel="Freezes" extraLabel="That day"
          limit={{ value: limits.anr, label: `Google's line ${ratePct(limits.anr)}` }}
          points={app.days.map((d) => ({ date: d.date, value: d.anr28 ?? null, extra: `that day ${ratePct(d.anr)} of ${n(d.users)} users` }))}
        />
        <SeriesChart
          title={`${name}: crashes, 28-day figure`} kind="line" whole={false} format={ratePct} valueLabel="Crashes" extraLabel="That day"
          limit={{ value: limits.crash, label: `Google's line ${ratePct(limits.crash)}` }}
          points={app.days.map((d) => ({ date: d.date, value: d.crash28 ?? null, extra: `that day ${ratePct(d.crash)} of ${n(d.users)} users` }))}
        />
      </div>
      {versions.length > 0 && (
        <Card title={`${name}: by app version, newest day`}>
          <DataTable
            rows={versions} rowKey={(row) => row.version}
            columns={[
              { label: 'Version code', cell: (row) => row.version },
              { label: 'Users', cell: (row) => n(row.users) },
              { label: 'Freezes', cell: (row) => ratePct(row.anr) },
              { label: 'Crashes', cell: (row) => ratePct(row.crash) },
            ]}
          />
        </Card>
      )}
    </>
  );
}

export function HealthPanel({ snapshot }: { snapshot: Snapshot | null }) {
  const vitals = sourceData(snapshot?.vitals);
  if (!vitals) {
    return <Card title="App health on Android"><SourceNote name="Android vitals" source={snapshot?.vitals} /></Card>;
  }
  const limits = vitals.limits ?? GOOGLE_LIMITS;
  return (
    <>
      <HealthApp name="HomeDesigner" source={vitals.apps?.homedesigner} limits={limits} />
      <HealthApp name="Battle Crew" source={vitals.apps?.battlecrew} limits={limits} teamLine={BC_TEAM_LINE} />
      <Card title="How to read this">
        <p className="od-note od-flush">
          A freeze (Google calls it an ANR) is the app not answering for five seconds. Google looks at the share of daily users who hit at
          least one freeze or crash, averaged over 28 days. Above its line (freezes {ratePct(limits.anr)}, crashes {ratePct(limits.crash)}) Google
          Play can show the app to fewer people. Only people who share diagnostics with Google are measured, so with few measured users one
          bad day moves the line a lot: judge the 28-day figure, not a single day. Google's days are Pacific time and run about two days behind.
        </p>
      </Card>
    </>
  );
}

// ---- Google Play store table (HomeDesigner and Battle Crew) -------------------------

export function PlayStoreCard({ title, play, teamRatingLine }: { title: string; play: PlayData; teamRatingLine?: number }) {
  const days = [...play.days].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 14);
  const rated = latest(play.days, (d) => d.ratingAll);
  const active = latest(play.days, (d) => d.activeDevices);
  const under = teamRatingLine != null && rated?.ratingAll != null && ratingShown(rated.ratingAll) < teamRatingLine;
  const columns: Array<Column<PlayDay>> = [
    { label: 'Day', cell: (d) => shortDate(d.date) },
    { label: 'Installs', cell: (d) => n(playInstalls(d)) },
    { label: 'Uninstalls', cell: (d) => n(playUninstalls(d)) },
    { label: 'Have the app', cell: (d) => n(d.activeDevices) },
    { label: 'Store visitors', cell: (d) => n(d.listingVisitors) },
    { label: 'Installed after visiting', cell: (d) => (d.listingConversion == null ? '–' : `${(d.listingConversion * 100).toFixed(1)}%`) },
    { label: 'Stars that day', cell: (d) => (d.ratingDay == null ? '–' : d.ratingDay.toFixed(1)) },
  ];
  return (
    <Card title={title}>
      <p className="od-note od-flush">
        {rated?.ratingAll != null ? `Rating ${ratingShown(rated.ratingAll).toFixed(2)} of 5` : 'No rating figure'}
        {teamRatingLine != null && rated?.ratingAll != null ? ` (the team's line is ${teamRatingLine})` : ''}
        {active?.activeDevices != null ? ` · ${n(active.activeDevices)} phones have the app (${shortDate(active.date)})` : ''}
        {under ? ' ' : ''}{under && <Chip level="warn">Under the team's line</Chip>}
      </p>
      <DataTable rows={days} rowKey={(d) => d.date} columns={columns} empty="Google has no store figures for these days yet." />
      <p className="od-note">
        Installs and uninstalls are Google's per-user figures. Store figures run two to four days behind.
      </p>
      {(play.notes ?? []).map((note) => <p key={note} className="od-note">{note}</p>)}
    </Card>
  );
}

// ---- Battle Crew ------------------------------------------------------------------

const wholePct = (value: number) => `${(value * 100).toFixed(0)}%`;
/** Small groups get counts only: a percentage of a dozen players says nothing. */
const SMALL_GROUP = 30;
function cameBack(returned: number | undefined, cohort: number | undefined): string {
  if (returned == null || cohort == null || cohort <= 0) return '–';
  return cohort >= SMALL_GROUP ? `${n(returned)} of ${n(cohort)} (${pct(returned, cohort, 1)})` : `${n(returned)} of ${n(cohort)}`;
}

function PublisherCard({ test, game }: { test: PublisherTest | undefined; game: BcGame | null }) {
  const portal = test?.portal && /^https:\/\//.test(test.portal) ? test.portal : null;
  return (
    <Card title={test?.name ? `Publisher test: ${test.name}` : 'Publisher test'}
      aside={portal ? <a className="od-link" href={portal} target="_blank" rel="noreferrer noopener">Open their portal</a> : undefined}>
      <p className="od-note od-flush">
        {test?.status ? `${test.status} ` : ''}
        {test?.resultsExpected ? `Results expected ${test.resultsExpected}. ` : ''}
        These are our own numbers from the game{game ? `, read ${when(game.readAt)}` : ''}. The publisher judges with its own count, which only its
        portal shows, together with what an install costs, what they spent, ad income and the verdict.
      </p>
      {!test && <p className="od-note">The publisher's name, status and targets come from the team's notes file on the PC; it is not in this upload.</p>}
    </Card>
  );
}

export function BattleCrewPanel({ snapshot }: { snapshot: Snapshot | null }) {
  const bc = sourceData(snapshot?.battlecrew);
  const game = sourceData(bc?.game);
  const play = sourceData(bc?.play);
  const notes = notesOf(snapshot);
  const test = notes?.publisherTest;
  const targets = test?.targets;
  if (!bc) {
    return <Card title="Battle Crew"><SourceNote name="Battle Crew" source={snapshot?.battlecrew} /></Card>;
  }
  if (!game) {
    return (
      <>
        <PublisherCard test={test} game={null} />
        <Card title="Battle Crew's own numbers"><SourceNote name="The game's statistics" source={bc.game} /></Card>
        {play ? <PlayStoreCard title="Battle Crew on Google Play" play={play} /> : <Card title="Battle Crew on Google Play"><SourceNote name="Google Play" source={bc.play} /></Card>}
      </>
    );
  }
  const t = game.test;
  const day1 = t.day1.cohort > 0 ? t.day1.returned / t.day1.cohort : null;
  const day1Level: AttentionLevel = day1 == null || targets?.day1 == null ? 'info' : day1 < targets.day1 ? 'warn' : 'good';
  const minutesLevel: AttentionLevel = t.minutesMedian == null || targets?.minutesMedian == null ? 'info' : t.minutesMedian < targets.minutesMedian ? 'warn' : 'good';
  const targetWord = (level: AttentionLevel, target: string) => (level === 'good' ? `Target ${target} reached` : `Under the target of ${target}`);

  return (
    <>
      <PublisherCard test={test} game={game} />
      <div className="od-tiles">
        <Tile label="Came back the next day" value={day1 == null ? '–' : pct(t.day1.returned, t.day1.cohort, 1)}
          chip={targets?.day1 != null && day1 != null ? <Chip level={day1Level}>{targetWord(day1Level, wholePct(targets.day1))}</Chip> : undefined}
          sub={`${n(t.day1.returned)} of ${n(t.day1.cohort)} new players whose next day is over`} />
        <Tile label="Minutes played on the first day" value={one(t.minutesMedian)}
          chip={targets?.minutesMedian != null && t.minutesMedian != null ? <Chip level={minutesLevel}>{targetWord(minutesLevel, `${targets.minutesMedian} min`)}</Chip> : undefined}
          sub={`Half of new players play this long or less · average ${one(t.minutesAvg)} · ${one(t.sessionsAvgFirstDay)} sessions`} />
        <Tile label={`New players since ${shortDate(t.since)}`} value={n(t.players)}
          sub={`${n(t.neverStartedABattle)} never started a battle · ${n(t.testPhonesLeftOut)} of Google's test phones left out`} />
        <Tile label="Playing today" value={n(game.all?.activeToday)}
          sub={game.all ? `${n(game.all.active7d)} in 7 days · ${n(game.all.new7d)} new in 7 days` : undefined} />
      </div>
      <div className="od-cols">
        <SeriesChart
          title="New players per day" valueLabel="New players" extraLabel="From" softLabel="day not over yet (UTC)"
          points={t.days.map((d) => ({ date: d.date, value: d.players, soft: d.date === game.today, extra: `Brazil ${n(d.br ?? 0)} · US ${n(d.us ?? 0)}` }))}
        />
        <SeriesChart
          title="Came back the next day, by first day" whole={false} format={wholePct} valueLabel="Came back" extraLabel="Players"
          softLabel="the next day is not over yet"
          limit={targets?.day1 != null ? { value: targets.day1, label: `Target ${wholePct(targets.day1)}` } : undefined}
          points={t.days.map((d) => ({
            date: d.date, value: d.day1Cohort >= SMALL_GROUP ? d.day1Returned / d.day1Cohort : null, soft: !d.day1Final,
            extra: `${n(d.day1Returned)} of ${n(d.day1Cohort)}`,
          }))}
          note={`Days with fewer than ${SMALL_GROUP} new players have no bar; the table has their counts.`}
        />
      </div>
      <Card title="How far new players get">
        <ShareBars wholeLabel="Started" partLabel="Finished"
          rows={t.levels.map((level) => ({ label: `Battle ${level.level}`, whole: level.started, part: level.finished }))} />
        <p className="od-note">
          Players who started and finished their first, second, third battle and so on. Leaving a battle counts as finishing it.
          Scramble flights are not counted. {n(t.wonABattle)} of {n(t.players)} have won a battle.
        </p>
      </Card>
      <Card title="By country">
        <DataTable
          words rows={t.countries} rowKey={(row) => row.country}
          columns={[
            { label: 'Country', cell: (row) => (row.country === 'other' ? 'Other countries' : countryName(row.country)) },
            { label: 'New players', cell: (row) => n(row.players) },
            { label: 'Came back the next day', cell: (row) => cameBack(row.day1Returned, row.day1Cohort) },
            { label: 'Minutes, first day (average)', cell: (row) => one(row.minutesAvg) },
          ]}
        />
        <p className="od-note">
          These rows count players whose first day was yesterday or earlier. Yesterday's players have not had their whole next
          day yet, so the shares here run a little under the figure at the top, which leaves that day out. "Other countries" is
          everybody the game's report does not name; how many of them came back is not in it.
        </p>
      </Card>
      <SeriesChart
        title="Players per day" valueLabel="Players" extraLabel="Each" softLabel="day not over yet (UTC)"
        points={t.active.map((d) => ({
          date: d.date, value: d.active, soft: d.date === game.today,
          extra: `${one(d.minutesAvg)} minutes · ${one(d.adsAvg)} ads`,
        }))}
        note="Test players only (Android, first seen since the test began). Days are UTC: a day ends at 21:00 in Brazil."
      />
      <div className="od-cols">
        <Card title="Ads, modes and purchases">
          <table className="od-table od-compact">
            <tbody>
              <tr><td>Players who saw an ad</td><td>{n(t.sawAd)} ({n(t.sawAdFirstDay)} on their first day)</td></tr>
              <tr><td>Ads shown / watched for a reward</td><td>{n(t.adsShown)} / {n(t.adsRewarded)}</td></tr>
              <tr><td>Hold the Bridge runs, last 7 days</td><td>{n(game.modes7d?.bridgeRuns)}</td></tr>
              <tr><td>Scramble flights, last 7 days</td><td>{n(game.modes7d?.scrambleFlights)}</td></tr>
              <tr><td>Purchases the game reported</td><td>{n(game.purchases?.times)} by {n(game.purchases?.players)} players</td></tr>
              <tr><td>All players, last 90 days</td><td>{n(game.all?.players90d)}</td></tr>
            </tbody>
          </table>
        </Card>
        <Card title="By the version they started on">
          <DataTable
            rows={game.firstVersions ?? []} rowKey={(row) => row.version}
            columns={[
              { label: 'Version', cell: (row) => row.version },
              { label: 'New players', cell: (row) => n(row.players) },
              { label: 'Came back the next day', cell: (row) => cameBack(row.day1Returned, row.day1Cohort) },
            ]}
          />
          <p className="od-note">
            Small groups: read the counts. Yesterday's new players are in these rows although their next day is not over, so a
            version that has just come out reads low at first.
          </p>
        </Card>
      </div>
      {play ? <PlayStoreCard title="Battle Crew on Google Play" play={play} /> : <Card title="Battle Crew on Google Play"><SourceNote name="Google Play" source={bc.play} /></Card>}
      <p className="od-note">Freezes and crashes for Battle Crew are on the App health tab.</p>
    </>
  );
}

/** HomeDesigner's Google Play card, with the team's own rating line. */
export function HomeDesignerPlay({ snapshot }: { snapshot: Snapshot | null }) {
  const play = sourceData(snapshot?.play);
  if (!play) return null;
  return <PlayStoreCard title="HomeDesigner on Google Play" play={play} teamRatingLine={RATING_TEAM_LINE} />;
}
