// The owner dashboard's newer tabs: website visitors, Google search, Android app
// health and Battle Crew. Each takes the dashboard body as the worker returns it
// (owner.ts) and shows totals only. A source that could not be read on the PC is
// said so in place of its numbers; nothing here invents a figure.
import { useState } from 'react';
import type { ReactNode } from 'react';
import {
  BC_TEAM_LINE, GOOGLE_LIMITS, RATING_TEAM_LINE, latest, newestAndBefore, newestRows, notesOf, pct, playInstalls, playUninstalls, ratePct, ratingShown, regionCode, sourceData,
  vitalsNow,
} from './ownerData';
import type {
  DesignChatNumbers,
  AttentionLevel, BcGame, BcPhase, Cell, Dashboard, PlayData, PlayDay, PublisherTest, Range, SearchDay, SearchTotals, Snapshot, Source, VisitorRow, VitalsApp, VitalsLimits,
} from './ownerData';
import { Chip, DataTable, Meter, SeriesChart, ShareBars, SourceNote, Tile, bucketWords, n, shortDate, when } from './OwnerCharts';
import { BarList, Fresh, Kpi, PictureCard, UpDownBars } from './OwnerVisuals';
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

function firstCell(key: string, value: Cell): string {
  if (value == null || value === '') return '(not recorded)';
  const text = String(value);
  if (key === 'came_from') return text === 'direct' ? 'No source (typed, bookmark or an app)' : text.replace(/^ref:/, '');
  if (key === 'on_screen_for') return SCREEN_TIME[text] ?? text;
  if (key === 'country') return countryName(text);
  if (key === 'language') return languageName(text);
  if (key === 'device') return text.split(' / ').map((part) => DEVICE_WORDS[part] ?? part).join(', ');
  if (key === 'browser') return text.charAt(0).toUpperCase() + text.slice(1);
  return text;
}

const DEVICE_WORDS: Record<string, string> = { desktop: 'Computer', mobile: 'Phone', tablet: 'Tablet', windows: 'Windows', macos: 'Mac', linux: 'Linux', android: 'Android', ios: 'iOS', chromeos: 'ChromeOS' };
const LANGUAGE_NAMES = typeof Intl.DisplayNames === 'function' ? new Intl.DisplayNames(['en'], { type: 'language' }) : null;
function languageName(code: string): string {
  try {
    return LANGUAGE_NAMES?.of(code) ?? code;
  } catch {
    return code;
  }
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

/** One of the small tables as ranked bars: `value` is the column drawn, `also` the one written beside it. */
function VisitorBars({ rows, value, also }: { rows: VisitorRow[] | undefined; value: string; also?: string }) {
  const key = Object.keys(rows?.[0] ?? {})[0];
  if (!rows || !key) return <p className="od-note od-flush">Nothing in this period.</p>;
  const figure = (row: VisitorRow, name: string) => (typeof row[name] === 'number' ? (row[name] as number) : 0);
  return <BarList rows={rows.map((row, i) => ({
    key: `${i}:${String(row[key])}`, label: firstCell(key, row[key]), value: figure(row, value),
    note: also && figure(row, also) > 0 ? `${n(figure(row, also))} ${also === 'pro_screen' ? 'saw Pro' : 'to the web app'}` : undefined,
  }))} />;
}

function DesignChatCard({ chat }: { chat: DesignChatNumbers }) {
  const steps: Array<[keyof DesignChatNumbers, string]> = [
    ['opened', 'Opened the chat'], ['sent', 'Sent a message'], ['designed', 'Got a design'], ['toApp', 'Took it to the app'],
    ['wall', 'Saw the Pro screen'], ['checkout', 'Opened the checkout'], ['paid', 'Paid'],
  ];
  const share = (value: number) => (chat.opened > 0 ? `${Math.round((value / chat.opened) * 100)}%` : undefined);
  return (
    <PictureCard title="Design chat: from the first message to a sale" fresh={<Fresh live />}
      note={`${n(chat.messages)} messages, ${n(chat.failed)} of them without an answer. The AI cost $${chat.costUsd.toFixed(2)} in this period${chat.dailyLimitUsd ? `; it stops at $${chat.dailyLimitUsd} a day for all visitors together` : ''}.`}>
      <BarList rows={steps.map(([key, label], i) => ({ key, label, value: chat[key] ?? 0, note: i > 0 ? share(chat[key] ?? 0) : undefined }))} empty="Nobody has opened the design chat in this period." />
    </PictureCard>
  );
}

export function VisitorsPanel({ dashboard, range }: { dashboard: Dashboard; range: Range }) {
  const visitors = dashboard.visitors;
  const p = dashboard.period;
  if (!visitors || 'error' in visitors) {
    return (
      <Card title="Website visitors">
        <p className="od-warn">{visitors ? visitors.error : 'The server is one release behind this page: it does not send visitor numbers yet.'}</p>
      </Card>
    );
  }
  const totals = visitors.tables.totals?.[0] ?? {};
  const count = (key: string) => (typeof totals[key] === 'number' ? (totals[key] as number) : null);
  const table = (key: string) => visitors.tables[key];
  const since = `Counted since ${shortDate(visitors.collectedSince)}`;
  const live = <Fresh live />;
  const pictures = (items: Array<[string, string]>, value: string, also: string) => (
    <div className="od-cols od-cols-2">
      {items.map(([key, title]) => (
        <PictureCard key={key} title={title} fresh={live} table={<VisitorTable rows={table(key)} />}><VisitorBars rows={table(key)} value={value} also={also} /></PictureCard>
      ))}
    </div>
  );
  const siteTile = (label: string, key: 'page_views' | 'arrivals' | 'to_app', sub: string) => (
    <Kpi label={label} value={n(p?.site?.[key])} now={p?.site?.[key]} before={p?.siteBefore?.[key] ?? null} beforeWord={range.before}
      spark={p?.buckets.map((b) => b.site?.[key] ?? 0)} sub={p?.siteBefore ? sub : `${sub}. ${since}`} fresh={live} />
  );
  const points = p
    ? p.buckets.map((b, i) => ({ date: b.at, ...bucketWords(p, i), value: b.site ? b.site.page_views : null, extra: b.site ? `${n(b.site.arrivals)} arrivals · ${n(b.site.to_app)} to the web app` : 'not counted yet then' }))
    : (visitors.days ?? []).map((d) => ({ date: d.date, value: d.page_views, extra: `${n(d.arrivals)} arrivals · ${n(d.to_app)} to the web app` }));

  return (
    <>
      <div className="od-tiles">
        {p ? siteTile('Page views on the website', 'page_views', 'Every page opened') : <Tile label="Page views on the website" value={n(count('site_page_views'))} />}
        {p ? siteTile('Arrivals', 'arrivals', 'A page opened from outside: search, an assistant, a link, typed in') : <Tile label="Arrivals" value={n(count('arrivals_on_the_site'))} />}
        {p && siteTile('Went on to the web app', 'to_app', 'Taps on a button that opens the app')}
        <Kpi label="New browsers in the web app" value={n(count('new_web_app_browsers'))} sub={`${since} · ${n(count('crawlers_and_automated'))} crawlers left out`} fresh={live} />
      </div>
      <SeriesChart
        title={`Website page views, ${p?.window.unit === 'hour' ? 'hour by hour' : 'day by day'}`} fresh={live} valueLabel="Page views" extraLabel="Of which" points={points}
        note="The website keeps no id in the browser, so these are page views, never people. Crawlers and automated browsers are left out."
      />
      <div className="od-cols">
        <PictureCard title="Where visits came from" fresh={live} table={<VisitorTable rows={table('sources')} />}
          note="One per arrival. Search engines and assistants appear by their address; links we tagged ourselves appear by their tag.">
          <VisitorBars rows={table('sources')} value="arrivals" />
        </PictureCard>
        <PictureCard title="Pages people opened" fresh={live} table={<VisitorTable rows={table('pages')} />}
          note={'The table also has time on the page and every button. "Stayed" counts a page that was still open and in front after that long.'}>
          <VisitorBars rows={table('pages')} value="page_views" also="to_app" />
        </PictureCard>
      </div>
      {dashboard.designChat && <DesignChatCard chat={dashboard.designChat} />}
      <h2 className="od-section">Who visits the website</h2>
      {pictures([['site_countries', 'Website: country'], ['site_devices', 'Website: device'], ['site_browsers', 'Website: browser'], ['site_languages', 'Website: language']], 'page_views', 'to_app')}
      <h2 className="od-section">Who uses the web app</h2>
      {pictures([['app_countries', 'Web app: country'], ['app_devices', 'Web app: device'], ['app_browsers', 'Web app: browser'], ['app_languages', 'Web app: language']], 'browsers', 'pro_screen')}
      <p className="od-note od-flush">
        Every browser that did something in the web app in the period, new or returning, counted once. A browser has a country, device
        and language here only once it has been seen since {shortDate(visitors.collectedSince)}.
      </p>
      <PictureCard title="Web app: first opens, by the page they arrived on" fresh={live} table={<VisitorTable rows={table('landing')} />}
        note="First opens ever, from the app's own events; one person on two devices counts twice. The table shows how far they got.">
        <VisitorBars rows={table('landing')} value="first_opens" also="pro_screen" />
      </PictureCard>
      <div className="od-cols">
        <PictureCard title="Web app: time on screen in a visit" fresh={live} note="Each step counts the browsers that reached it.">
          <VisitorBars rows={table('app_time')} value="browsers" />
        </PictureCard>
        <PictureCard title="Left out: not people" fresh={live} table={<VisitorTable rows={table('not_people')} />}>
          <VisitorBars rows={table('not_people')} value="ids" />
        </PictureCard>
      </div>
    </>
  );
}

// ---- Google search ----------------------------------------------------------------

/** Clicks, times shown and the average place of some days together: the place counts by how often a day was shown. */
function searchSum(rows: readonly SearchDay[] | null): SearchTotals | null {
  if (!rows || rows.length === 0) return null;
  const placed = rows.filter((d) => d.position != null && d.impressions > 0);
  const shown = placed.reduce((sum, d) => sum + d.impressions, 0);
  return {
    clicks: rows.reduce((sum, d) => sum + d.clicks, 0), impressions: rows.reduce((sum, d) => sum + d.impressions, 0),
    position: shown > 0 ? placed.reduce((sum, d) => sum + (d.position ?? 0) * d.impressions, 0) / shown : null,
  };
}

/** A search list: bars for clicks (or times shown, where hardly anybody clicked), the full table one tap away. */
function SearchPicture<T extends SearchTotals>({ title, rows, label, name, by = 'clicks', day, note }: {
  title: string; rows: T[]; label: string; name: (row: T) => string; by?: 'clicks' | 'impressions'; day: string; note?: string;
}) {
  const other = (row: T) => (by === 'clicks' ? `place ${place(row.position)}` : `place ${place(row.position)} · ${n(row.clicks)} ${row.clicks === 1 ? 'click' : 'clicks'}`);
  return (
    <PictureCard title={title} fresh={<Fresh day={day} />} note={note} table={(
      <DataTable
        rows={rows} rowKey={(row, i) => `${i}:${name(row)}`} empty="Nothing in these 28 days." words
        columns={[
          { label, cell: (row) => name(row) },
          { label: 'Clicks', cell: (row) => n(row.clicks) },
          { label: 'Times shown', cell: (row) => n(row.impressions) },
          { label: 'Average place', cell: (row) => place(row.position) },
        ]}
      />
    )}>
      <BarList rows={rows.map((row, i) => ({ key: `${i}:${name(row)}`, label: name(row), value: row[by], note: other(row) }))} empty="Nothing in these 28 days." />
    </PictureCard>
  );
}

export function SearchPanel({ snapshot, range }: { snapshot: Snapshot | null; range: Range }) {
  const search = sourceData(snapshot?.search);
  if (!search) {
    return <Card title="Google search"><SourceNote name="Google Search Console" source={snapshot?.search} /></Card>;
  }
  const counting = search.freshDays ?? [];
  const day = search.finalDay;
  // The upload holds 28 finished days, and the totals of the 28 before them.
  const whole = range.days >= 28;
  const slice = newestAndBefore(search.days, range.days);
  const now = whole ? search.total : searchSum(slice.now) ?? search.total;
  const before = whole ? search.before : searchSum(slice.before);
  const words = whole ? '28 days' : slice.now.length === 1 ? shortDate(slice.now[0].date) : `newest ${slice.now.length} days`;
  const against = whole ? 'the 28 days before' : slice.now.length === 1 ? 'the day before' : 'the days before';
  const stamp = <Fresh day={day} />;
  const daily = [
    ...search.days.map((d) => ({ ...d, soft: false })),
    ...counting.map((d) => ({ ...d, position: null, aiClicks: 0, soft: true })),
  ];
  return (
    <>
      <p className="od-note od-flush">
        Google finishes counting a day about two days later, so there is no last-24-hours figure for search. The newest finished day is {shortDate(day)}.
        {range.days === 1 && ' With "24 hours" the tiles show that day.'}{range.days > 28 && ' The upload holds 28 days.'}
      </p>
      <div className="od-tiles">
        <Kpi label={`Clicks from Google, ${words}`} value={n(now.clicks)} now={now.clicks} before={before?.clicks ?? null} beforeWord={against} spark={search.days.map((d) => d.clicks)} fresh={stamp} />
        <Kpi label={`Times shown, ${words}`} value={n(now.impressions)} now={now.impressions} before={before?.impressions ?? null} beforeWord={against} spark={search.days.map((d) => d.impressions)} fresh={stamp} />
        <Kpi label={`Average place, ${words}`} value={place(now.position)} sub={`1 is the top, 10 ends page one${before ? ` · before ${place(before.position)}` : ''}`} fresh={stamp} />
        <Kpi label="Clicks from Google's AI answers, 28 days" value={n(search.ai.clicks)} now={search.ai.clicks} before={search.aiBefore.clicks} beforeWord="the 28 days before"
          spark={search.days.map((d) => d.aiClicks)} sub={`${n(search.ai.impressions)} times shown`} fresh={stamp} />
      </div>
      <div className="od-cols">
        <SeriesChart
          title="Clicks from Google per day" fresh={stamp} valueLabel="Clicks" extraLabel="Also" softLabel="Google is still counting"
          points={daily.map((d) => ({
            date: d.date, value: d.clicks, soft: d.soft,
            extra: d.soft ? `shown ${n(d.impressions)}` : `shown ${n(d.impressions)} · place ${place(d.position)} · AI answers ${n(d.aiClicks)}`,
          }))}
          note="The team's rule: under 10 clicks a day for three days running means read these numbers at once."
        />
        <SeriesChart
          title="Times shown in Google per day" fresh={stamp} valueLabel="Times shown" softLabel="Google is still counting"
          points={daily.map((d) => ({ date: d.date, value: d.impressions, soft: d.soft }))}
        />
      </div>
      <SearchPicture title="Pages shown often but far down" day={day} rows={search.chances} label="Page" name={(row) => row.page} by="impressions"
        note="Bars: times shown in 28 days. Google already shows these pages a lot, on a late results page. Moving one of them up is where new visitors would come from." />
      <div className="od-cols">
        <SearchPicture title="What people searched for, 28 days" day={day} rows={search.queries} label="Search" name={(row) => row.query} />
        <SearchPicture title="Pages people landed on, 28 days" day={day} rows={search.pages} label="Page" name={(row) => row.page} />
      </div>
      <SearchPicture title="Countries, 28 days" day={day} rows={search.countries} label="Country" name={(row) => countryName(row.country)} />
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
      <Card title={`${name} on Android`} aside={<span className="od-head-side"><Fresh day={now.date} /><Chip level={level}>{word}</Chip></span>}>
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

export function HealthPanel({ snapshot, asOf }: { snapshot: Snapshot | null; asOf: string | null }) {
  const vitals = sourceData(snapshot?.vitals);
  if (!vitals) {
    return <Card title="App health on Android"><SourceNote name="Android vitals" source={snapshot?.vitals} /></Card>;
  }
  const limits = vitals.limits ?? GOOGLE_LIMITS;
  return (
    <>
      <p className="od-note od-flush">
        Google works these out once a day, about two days late, and judges the 28-day figure. The time filter does not change this tab.{' '}
        <Fresh at={asOf} />
      </p>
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

export function PlayStoreCard({ title, play, teamRatingLine, range }: { title: string; play: PlayData; teamRatingLine?: number; range: Range }) {
  const span = Math.max(14, range.days);
  const drawn = newestRows(play.days, span);
  const days = [...drawn].reverse();
  // Google hands in each figure on its own day: every chart says how far its own figure goes.
  const upTo = (has: (d: PlayDay) => unknown) => { const day = latest(play.days, has)?.date; return day ? <Fresh day={day} /> : undefined; };
  const until = (has: (d: PlayDay) => unknown) => { const day = latest(play.days, has)?.date ?? ''; return drawn.filter((d) => d.date <= day); };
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
    <>
      <PictureCard title={title} fresh={upTo(playInstalls)}
        table={<DataTable rows={days} rowKey={(d) => d.date} columns={columns} empty="Google has no store figures for these days yet." />}
        note="Installs and uninstalls are Google's per-user figures. Store figures run two to four days behind.">
        <p className="od-note od-flush">
          {rated?.ratingAll != null ? `Rating ${ratingShown(rated.ratingAll).toFixed(2)} of 5` : 'No rating figure'}
          {teamRatingLine != null && rated?.ratingAll != null ? ` (the team's line is ${teamRatingLine})` : ''}
          {active?.activeDevices != null ? ` · ${n(active.activeDevices)} phones have the app (${shortDate(active.date)})` : ''}
          {under ? ' ' : ''}{under && <Chip level="warn">Under the team's line</Chip>}
        </p>
        <UpDownBars upLabel="Installs" downLabel="Uninstalls"
          days={drawn.filter((d) => playInstalls(d) != null || playUninstalls(d) != null).map((d) => ({ date: d.date, up: playInstalls(d) ?? 0, down: playUninstalls(d) ?? 0 }))} />
        {(play.notes ?? []).map((note) => <p key={note} className="od-note">{note}</p>)}
      </PictureCard>
      <div className="od-cols">
        <SeriesChart title={`${title}: phones with the app`} fresh={upTo((d) => d.activeDevices)} kind="line" valueLabel="Phones"
          points={until((d) => d.activeDevices).map((d) => ({ date: d.date, value: d.activeDevices ?? null }))} />
        <SeriesChart title={`${title}: installed after visiting the store page`} fresh={upTo((d) => d.listingConversion)} kind="line" whole={false} format={wholePct} valueLabel="Installed" extraLabel="Visitors"
          points={until((d) => d.listingConversion).map((d) => ({ date: d.date, value: d.listingConversion ?? null, extra: d.listingVisitors != null ? `of ${n(d.listingVisitors)} visitors` : undefined }))} />
      </div>
    </>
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

const phaseSpan = (phase: BcPhase) => (phase.until ? `${shortDate(phase.from)} to ${shortDate(phase.until)}` : `since ${shortDate(phase.from)}`);

/** The newest phase of the publisher's test by itself, then all phases side by side. */
function PhaseCards({ phases, target, fresh }: { phases: readonly BcPhase[]; target: number | undefined; fresh: ReactNode }) {
  const newest = phases[phases.length - 1];
  const before = phases[phases.length - 2];
  if (!newest) return null;
  const share = (part: number, whole: number) => (whole > 0 ? wholePct(part / whole) : '–');
  const then = (text: string) => (before ? ` · ${before.name}: ${text}` : '');
  const { cohort, returned } = newest.day1;
  const enough = cohort >= SMALL_GROUP;
  const level: AttentionLevel = !enough || target == null ? 'info' : returned / cohort < target ? 'warn' : 'good';
  const rows = [...phases].reverse();
  return (
    <>
      <h2 className="od-part">{newest.name}, {phaseSpan(newest)}</h2>
      <div className="od-tiles">
        <Kpi label={`New players in ${newest.name}`} value={n(newest.players)} sub={`Brazil ${n(newest.br)} · US ${n(newest.us)}${then(n(before?.players ?? 0))}`} fresh={fresh} />
        <Tile label="Came back the next day" value={cohort > 0 ? pct(returned, cohort, 1) : '–'}
          chip={enough && target != null ? <Chip level={level}>{level === 'good' ? `Target ${wholePct(target)} reached` : `Under the target of ${wholePct(target)}`}</Chip> : undefined}
          sub={`${cohort > 0 ? `${n(returned)} of ${n(cohort)} whose next day is over` : 'No next day is over yet'}${then(pct(before?.day1.returned ?? 0, before?.day1.cohort ?? 0, 1))}`} />
        <Tile label="Finished a battle" value={share(newest.finished1, newest.players)} sub={`${n(newest.finished1)} of ${n(newest.players)}${then(share(before?.finished1 ?? 0, before?.players ?? 0))}`} />
        <Tile label="Minutes on the first day, average" value={one(newest.minutesAvg)} sub={`${newest.until ? 'All of its players' : "Today's players are still playing"}${then(one(before?.minutesAvg))}`} />
      </div>
      <PictureCard title="Phase by phase" fresh={fresh} table={(
        <DataTable
          words rows={rows} rowKey={(row) => row.from}
          columns={[
            { label: 'Phase', cell: (row) => `${row.name}, ${phaseSpan(row)}` },
            { label: 'New players', cell: (row) => n(row.players) },
            { label: 'Brazil', cell: (row) => n(row.br) },
            { label: 'US', cell: (row) => n(row.us) },
            { label: 'Came back the next day', cell: (row) => cameBack(row.day1.returned, row.day1.cohort) },
            { label: 'Finished a battle', cell: (row) => share(row.finished1, row.players) },
            { label: 'Finished two or more', cell: (row) => share(row.finished2, row.players) },
            { label: 'Minutes, first day (average)', cell: (row) => one(row.minutesAvg) },
            { label: 'Ads, first day (average)', cell: (row) => one(row.adsAvg) },
          ]}
        />
      )}
        note="Every player counts for the phase their first day (UTC) lies in, also those who found the game without an ad. The game's report has the middle player's minutes only for the whole test, so the phases show the average.">
        <ShareBars ownWidth wholeLabel="New players" partLabel="Finished a battle" rows={rows.map((p) => ({ label: p.name, whole: p.players, part: p.finished1 }))} />
        <ShareBars ownWidth wholeLabel="New players" partLabel="Finished two or more" rows={rows.map((p) => ({ label: p.name, whole: p.players, part: p.finished2 }))} />
        {rows.some((p) => p.day1.cohort > 0) && <ShareBars ownWidth wholeLabel="New players, next day over" partLabel="Came back" rows={rows.filter((p) => p.day1.cohort > 0).map((p) => ({ label: p.name, whole: p.day1.cohort, part: p.day1.returned }))} />}
      </PictureCard>
      <h2 className="od-part">The whole test, all phases</h2>
    </>
  );
}

export function BattleCrewPanel({ snapshot, range }: { snapshot: Snapshot | null; range: Range }) {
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
        {play ? <PlayStoreCard title="Battle Crew on Google Play" play={play} range={range} /> : <Card title="Battle Crew on Google Play"><SourceNote name="Google Play" source={bc.play} /></Card>}
      </>
    );
  }
  const stamp = game.readAt ? <Fresh at={game.readAt} /> : undefined;
  // The game counts whole UTC days: "24 hours" shows today so far, beside yesterday.
  const newest = newestAndBefore(game.test.days, range.days);
  const sum = (rows: ReadonlyArray<{ players: number }> | null) => (rows ? rows.reduce((total, d) => total + d.players, 0) : null);
  const today = newest.now.length === 1 && newest.now[0].date === game.today;
  const t = game.test;
  const day1 = t.day1.cohort > 0 ? t.day1.returned / t.day1.cohort : null;
  const day1Level: AttentionLevel = day1 == null || targets?.day1 == null ? 'info' : day1 < targets.day1 ? 'warn' : 'good';
  const minutesLevel: AttentionLevel = t.minutesMedian == null || targets?.minutesMedian == null ? 'info' : t.minutesMedian < targets.minutesMedian ? 'warn' : 'good';
  const targetWord = (level: AttentionLevel, target: string) => (level === 'good' ? `Target ${target} reached` : `Under the target of ${target}`);

  return (
    <>
      <PublisherCard test={test} game={game} />
      <PhaseCards phases={t.phases ?? []} target={targets?.day1} fresh={stamp} />
      <div className="od-tiles">
        <Tile label="Came back the next day" value={day1 == null ? '–' : pct(t.day1.returned, t.day1.cohort, 1)}
          chip={targets?.day1 != null && day1 != null ? <Chip level={day1Level}>{targetWord(day1Level, wholePct(targets.day1))}</Chip> : undefined}
          sub={`${n(t.day1.returned)} of ${n(t.day1.cohort)} new players whose next day is over`} />
        <Tile label="Minutes played on the first day" value={one(t.minutesMedian)}
          chip={targets?.minutesMedian != null && t.minutesMedian != null ? <Chip level={minutesLevel}>{targetWord(minutesLevel, `${targets.minutesMedian} min`)}</Chip> : undefined}
          sub={`Half of new players play this long or less · average ${one(t.minutesAvg)} · ${one(t.sessionsAvgFirstDay)} sessions`} />
        <Kpi label={today ? 'New players today, so far' : newest.now.length ? `New players since ${shortDate(newest.now[0].date)}` : 'New players'} value={n(sum(newest.now))} spark={newestRows(t.days, Math.max(14, range.days)).map((d) => d.players)}
          sub={`${newest.before ? `${n(sum(newest.before))} ${newest.now.length === 1 ? 'the whole day before' : 'in the days before'} · ` : ''}${n(t.players)} since ${shortDate(t.since)}, ${n(t.neverStartedABattle)} of them never started a battle. ${n(t.testPhonesLeftOut)} of Google's test phones left out`} fresh={stamp} />
        <Kpi label={`Playing on ${shortDate(game.today)}, so far`} value={n(game.all?.activeToday)} spark={newestRows(t.active, 14).map((d) => d.active)}
          sub={game.all ? `${n(game.all.active7d)} in 7 days · ${n(game.all.new7d)} new in 7 days` : undefined} fresh={stamp} />
      </div>
      <div className="od-cols">
        <SeriesChart
          title="New players per day" fresh={stamp} valueLabel="New players" extraLabel="From" softLabel="day not over yet (UTC)"
          points={t.days.map((d) => ({ date: d.date, value: d.players, soft: d.date === game.today, extra: `Brazil ${n(d.br ?? 0)} · US ${n(d.us ?? 0)}` }))}
        />
        <SeriesChart
          title="Came back the next day, by first day" fresh={stamp} whole={false} format={wholePct} valueLabel="Came back" extraLabel="Players"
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
      <PictureCard title="New players by country" fresh={stamp} table={(
        <DataTable
          words rows={t.countries} rowKey={(row) => row.country}
          columns={[
            { label: 'Country', cell: (row) => (row.country === 'other' ? 'Other countries' : countryName(row.country)) },
            { label: 'New players', cell: (row) => n(row.players) },
            { label: 'Came back the next day', cell: (row) => cameBack(row.day1Returned, row.day1Cohort) },
            { label: 'Minutes, first day (average)', cell: (row) => one(row.minutesAvg) },
          ]}
        />
      )}
        note={`Players whose first day was yesterday or earlier. Yesterday's players have not had their whole next day yet, so the shares here run a little under the figure at the top, which leaves that day out. "Other countries" is everybody the game's report does not name; how many of them came back is not in it.`}>
        <BarList rows={t.countries.map((row) => ({
          key: row.country, label: row.country === 'other' ? 'Other countries' : countryName(row.country), value: row.players,
          note: row.day1Cohort != null && row.day1Cohort >= SMALL_GROUP ? `${pct(row.day1Returned ?? 0, row.day1Cohort)} came back` : undefined,
        }))} />
      </PictureCard>
      <SeriesChart
        title="Players per day" fresh={stamp} valueLabel="Players" extraLabel="Each" softLabel="day not over yet (UTC)"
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
      {play ? <PlayStoreCard title="Battle Crew on Google Play" play={play} range={range} /> : <Card title="Battle Crew on Google Play"><SourceNote name="Google Play" source={bc.play} /></Card>}
      <p className="od-note">Freezes and crashes for Battle Crew are on the App health tab.</p>
    </>
  );
}

/** HomeDesigner's Google Play card, with the team's own rating line. */
export function HomeDesignerPlay({ snapshot, range }: { snapshot: Snapshot | null; range: Range }) {
  const play = sourceData(snapshot?.play);
  if (!play) return null;
  return <PlayStoreCard title="HomeDesigner on Google Play" play={play} teamRatingLine={RATING_TEAM_LINE} range={range} />;
}
