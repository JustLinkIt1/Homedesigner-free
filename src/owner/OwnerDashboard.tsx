// The owner dashboard: homedesignerapp.com/app/?owner (web only, see main.tsx).
//
// Seven tabs (Overview, Visitors, App usage, Sales & ads, Search, App health,
// Battle Crew); the tab is kept in the address as ?owner&tab=<id>, the time
// filter as &range=<id> (24 hours unless said otherwise). Usage, website
// visitors and the number of sales come live from the worker, read from the
// database on every load; money, store, search, app health
// and Battle Crew numbers come from the snapshot tools/owner-snapshot.py
// uploads from the owner's PC. The worker answers 404 to anyone but the owner's
// Google account, so this page shows nothing to anyone else (it only learns
// "not the owner").
//
// Working on the page without the owner's sign-in: on the dev server,
// /?owner&demo shows a dashboard body saved as owner-demo-<range>.json.local (or
// owner-demo.json.local) in the
// project folder (ownerData.isDemo). That switch does not exist in a build.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuthStore } from '../store/authStore';
import {
  PLATFORMS, PLATFORM_LABEL, RANGES, TABS, addUp, agoText, askOwner, attentionItems, billingErrorText, formatMoney, isDashboardAvailable, isDemo, loadDashboard, newestAndBefore, newestRows,
  notesOf, pct, proPlaceText, periodTotal, rangeOf, salesByDay, salesTotals, shiftDate, snapshotAge, sourceData, total,
} from './ownerData';
import type { AskTurn, AttentionItem, BuyingCounts, Dashboard, FunnelCounts, LoadResult, PerPlatform, Period, PeriodCounts, Range, Snapshot, TabId } from './ownerData';
import { Chip, SeriesChart, SourceNote, StackPlot, StackedBars, bucketPoints, n, shortDate, when } from './OwnerCharts';
import { BarList, Fresh, FreshnessCard, FunnelBars, HeatWeek, Kpi, PictureCard, useNow } from './OwnerVisuals';
import type { FunnelStep } from './OwnerVisuals';
import { BattleCrewPanel, HealthPanel, HomeDesignerPlay, SearchPanel, VisitorsPanel } from './OwnerPanels';
import './owner.css';

const tabLabel = (id: TabId) => TABS.find((tab) => tab.id === id)?.label ?? id;

function readTab(): TabId {
  const wanted = new URLSearchParams(window.location.search).get('tab');
  return TABS.some((tab) => tab.id === wanted) ? (wanted as TabId) : 'today';
}

/** The time filter: the last 24 hours unless the address says otherwise. */
function readRange(): Range {
  return rangeOf(new URLSearchParams(window.location.search).get('range'));
}

/** Keeps the tab and the time filter in the address, so a refresh, a bookmark or the sign-in round trip comes back to them. */
function writeAddress(name: 'tab' | 'range', id: string, usual: string) {
  const parts: string[] = [];
  new URLSearchParams(window.location.search).forEach((value, key) => {
    if (key !== name) parts.push(value === '' ? key : `${key}=${encodeURIComponent(value)}`);
  });
  if (id !== usual) parts.push(`${name}=${id}`);
  window.history.replaceState(null, '', `${window.location.pathname}?${parts.join('&')}${window.location.hash}`);
}

// ---- Overview ------------------------------------------------------------------

function Attention({ items, onTab }: { items: AttentionItem[]; onTab: (tab: TabId) => void }) {
  const [showRest, setShowRest] = useState(false);
  const open = items.filter((item) => item.level === 'bad' || item.level === 'warn');
  const rest = items.filter((item) => item.level === 'info' || item.level === 'good');
  const row = (item: AttentionItem, i: number) => (
    <li key={`${item.level}:${i}`}>
      <Chip level={item.level} />
      <div>
        <strong>{item.area}.</strong> {item.text}
        {item.tab !== 'today' && <> <button type="button" className="od-link" onClick={() => onTab(item.tab)}>Open {tabLabel(item.tab)}</button></>}
      </div>
    </li>
  );
  return (
    <section className="od-card">
      <header className="od-card-head">
        <h2>{open.length ? `Needs a look (${open.length})` : 'Nothing needs a look'}</h2>
        {rest.length > 0 && (
          <button type="button" className="od-link" onClick={() => setShowRest((v) => !v)}>
            {showRest ? 'Hide the rest' : `Show what is fine (${rest.length})`}
          </button>
        )}
      </header>
      {(open.length > 0 || showRest) && <ul className="od-attn">{open.map(row)}{showRest && rest.map(row)}</ul>}
      <p className="od-note">
        Checked on every load: Google's lines for freezes and crashes, the team's own lines for the store rating and search clicks,
        the publisher's targets for Battle Crew, errors while buying, website payments made twice or not tied to an account,
        uninstalls against installs, and whether the PC's upload is on time.
      </p>
    </section>
  );
}

function TeamNotes({ snapshot }: { snapshot: Snapshot | null }) {
  const notes = notesOf(snapshot);
  // Notes marked "warn" are already in the list above.
  const lines = (notes?.watch ?? []).filter((note) => note.level !== 'warn');
  if (!notes || lines.length === 0) return null;
  return (
    <section className="od-card">
      <header className="od-card-head">
        <h2>Also kept by the team</h2>
        {notes.updated && <span className="od-aside">updated {notes.updated}</span>}
      </header>
      <ul className="od-attn">
        {lines.map((note, i) => (
          <li key={i}><Chip level="info" /><div>{note.date && <strong>{note.date}. </strong>}{note.text}</div></li>
        ))}
      </ul>
      <p className="od-note">Things no report shows: store reviews in progress, tests that are running, decisions that wait. The team keeps them in a file on the PC.</p>
    </section>
  );
}

function UploadLine({ dashboard }: { dashboard: Dashboard }) {
  const asOf = dashboard.snapshot?.asOf ?? null;
  const age = snapshotAge(asOf, dashboard.snapshot?.data?.expectedEveryHours, Date.now());
  if (!asOf || !age) {
    return <p className="od-note">Sales, store, search, app health and Battle Crew numbers appear after the first upload from the PC.</p>;
  }
  const every = age.every === 24 ? 'once a day' : `every ${age.every} hours`;
  return (
    <p className={age.stale ? 'od-warn' : 'od-note'}>
      Sales, store, search, app health and Battle Crew numbers were uploaded from the PC {when(asOf)} (it uploads {every})
      {age.stale ? ': that is late, so the upload may have stopped.' : '.'}
    </p>
  );
}

/** Said once where the server does not send the period yet. */
function OldServer() {
  return <p className="od-warn">The server is one release behind this page, so it does not send the chosen period yet.</p>;
}

function Overview({ dashboard, range, items, onTab, talk }: { dashboard: Dashboard; range: Range; items: AttentionItem[]; onTab: (tab: TabId) => void; talk: AskTalk }) {
  const p = dashboard.period;
  const snap = dashboard.snapshot?.data ?? null;
  return (
    <>
      {p ? <PeriodTiles p={p} range={range} onTab={onTab} /> : <OldServer />}
      {p && <StackedBars title={`People in HomeDesigner, ${perWord(p)}`} fresh={<Fresh live />} firstColumn="When" days={bucketPoints(p, (b) => b.active)}
        note={p.window.unit === 'hour' ? 'Each bar is one full hour, and the last one ends now. A person who stays two hours is in two bars.' : 'Each device once a day. Days are UTC; the last bar is today so far.'} />}
      <Attention items={items} onTab={onTab} />
      {p && (
        <div className="od-cols">
          <NewUserFunnel p={p} />
          {p.hoursOfWeek.length === 168 && <HeatWeek hoursOfWeek={p.hoursOfWeek} />}
        </div>
      )}
      <UploadTiles dashboard={dashboard} range={range} onTab={onTab} />
      <FreshnessCard dashboard={dashboard} />
      <TeamNotes snapshot={snap} />
      <AskBox talk={talk} />
      <UploadLine dashboard={dashboard} />
    </>
  );
}

const perWord = (p: Period) => (p.window.unit === 'hour' ? 'hour by hour' : 'day by day');
const split = (counts: PerPlatform<PeriodCounts>, key: keyof PeriodCounts) => PLATFORMS.map((q) => `${PLATFORM_LABEL[q]}\u00a0${n(counts[q][key])}`).join(' · ');

function PeriodTiles({ p, range, onTab }: { p: Period; range: Range; onTab: (tab: TabId) => void }) {
  const tile = (key: 'active' | 'first_opens' | 'pro_screen' | 'buy_tap' | 'sales', label: string, tab: TabId, extra = '') => (
    <Kpi label={label} value={n(periodTotal(p.now, key))} now={periodTotal(p.now, key)} before={periodTotal(p.before, key)} beforeWord={range.before}
      spark={p.buckets.map((b) => addUp(b[key]))} sub={`${split(p.now, key)}${extra}`} fresh={<Fresh live />} onOpen={() => onTab(tab)} openLabel={`Open ${tabLabel(tab)}`} />
  );
  return (
    <div className="od-tiles od-tiles-3">
      {tile('active', 'People in the app', 'usage')}
      {tile('first_opens', 'New people', 'usage', p.googleAds ? ` · ${p.googleAds} from Google Ads` : '')}
      <Kpi label="Website page views" value={n(p.site?.page_views)} now={p.site?.page_views} before={p.siteBefore?.page_views ?? null} beforeWord={range.before}
        spark={p.buckets.map((b) => b.site?.page_views ?? 0)}
        sub={p.site ? `${n(p.site.arrivals)} arrivals · ${n(p.site.to_app)} went on to the app${p.siteBefore ? '' : ` · counted since ${shortDate(p.window.siteSince)}`}` : 'Could not be read'}
        fresh={<Fresh live />} onOpen={() => onTab('visitors')} openLabel="Open Visitors" />
      {tile('pro_screen', 'Saw the Pro screen', 'usage')}
      {tile('buy_tap', 'Tapped buy', 'usage')}
      {tile('sales', 'Sales', 'sales', refundedWords(p))}
    </div>
  );
}

function refundedWords(p: Period): string {
  const back = periodTotal(p.now, 'refunded') ?? 0;
  const missing = PLATFORMS.filter((q) => !p.salesFrom[q]).map((q) => PLATFORM_LABEL[q]);
  const apple = (p.appleByDay ?? []).map((d) => `${d.purchases} on ${shortDate(d.date)}`).join(', ');
  return `${back ? ` · ${back} refunded since` : ''}${apple ? ` · plus iPhone, which Apple reports by day: ${apple}` : ''}${missing.length ? ` · ${missing.join(' and ')} could not be read` : ''}`;
}

/** The figures that come with the PC's upload, each with its own date. */
function UploadTiles({ dashboard, range, onTab }: { dashboard: Dashboard; range: Range; onTab: (tab: TabId) => void }) {
  const snap = dashboard.snapshot?.data ?? null;
  const asOf = dashboard.snapshot?.asOf || null;
  const search = sourceData(snap?.search);
  const game = sourceData(sourceData(snap?.battlecrew)?.game);
  const clicks = newestAndBefore(search?.days, range.days);
  const players = newestRows(game?.test.active ?? [], 14);
  const sum = (rows: ReadonlyArray<{ clicks: number }> | null) => (rows ? rows.reduce((t, d) => t + d.clicks, 0) : null);
  const spend = moneySince(snap, range, dashboard.telemetry.window.to);
  return (
    <div className="od-tiles od-tiles-3">
      <Kpi label={`Sales in the stores' reports since ${shortDate(spend.from)}`} value={snap ? n(spend.count) : '–'} sub={snap ? moneyWords(spend.money) : 'Waiting for the first upload from the PC'}
        spark={dailyCounts(snap, dashboard.telemetry.window.to, 14).map(total)} fresh={<Fresh at={asOf} />} onOpen={() => onTab('sales')} openLabel="Open Sales" />
      <Kpi label={`Clicks from Google, ${daysWord(clicks.now.length)}`} value={search ? n(sum(clicks.now)) : '–'} now={search ? sum(clicks.now) : null} before={sum(clicks.before)} beforeWord={clicks.now.length === 1 ? 'the day before' : 'the days before'}
        spark={newestRows(search?.days ?? [], 28).map((d) => d.clicks)} sub={search?.freshDays?.length ? `Still being counted: ${search.freshDays.map((d) => `${shortDate(d.date)} with ${n(d.clicks)} so far`).join(', ')}` : search ? undefined : 'Not in the upload yet'}
        fresh={<Fresh day={search?.finalDay} />} onOpen={() => onTab('search')} openLabel="Open Search" />
      <Kpi label={game ? `Battle Crew: playing on ${shortDate(game.today)}, so far` : 'Battle Crew: playing today'} value={game?.all ? n(game.all.activeToday) : '–'} spark={players.map((d) => d.active)}
        sub={game?.all ? `${n(game.all.active7d)} in 7 days · ${n(game.all.new7d)} new in 7 days` : 'Not in the upload yet'} fresh={<Fresh at={game?.readAt || asOf} />} onOpen={() => onTab('battlecrew')} openLabel="Open Battle Crew" />
    </div>
  );
}

/** The buyers' currencies side by side: they cannot be added up. */
const moneyWords = (money: Record<string, number>) => { const text = formatMoney(money); return text === '–' ? 'No money in them yet' : text; };

const daysWord = (count: number) => (count === 1 ? 'newest full day' : `newest ${count} days`);

/** Money in the upload for the period. A rolling day covers two calendar days, and the reports only know calendar days. */
function moneySince(snap: Snapshot | null, range: Range, today: string) {
  const from = shiftDate(today, range.hours ? -1 : -(range.days - 1));
  return { from, ...salesTotals(salesByDay(snap), from) };
}

/** Sales per calendar day from the stores' own reports, days without any included. */
function dailyCounts(snap: Snapshot | null, today: string, days: number) {
  const rows = new Map(salesByDay(snap).map((r) => [r.date, r]));
  return Array.from({ length: days }, (_, i) => {
    const date = shiftDate(today, i - days + 1);
    const r = rows.get(date);
    const money = r ? formatMoney(salesTotals([r], date).money) : '';
    return { date, android: r?.play.count ?? 0, web: r?.web.count ?? 0, ios: r?.apple.count ?? 0, ...(money && money !== '–' ? { extra: money } : {}) };
  });
}

// ---- App usage ----------------------------------------------------------------

const FUNNEL_STEPS: Array<[keyof FunnelCounts, string]> = [
  ['first_opens', 'Opened the app for the first time'], ['editor', 'Opened the editor'], ['saw_3d', 'Saw 3D'],
  ['pro_screen', 'Saw the Pro screen'], ['buy_tap', 'Tapped buy'], ['checkout', 'Opened the checkout'], ['paid', 'Paid'],
];
const BUYING_STEPS: Array<[keyof BuyingCounts, string]> = [
  ['pro_screen', 'Saw the Pro screen'], ['buy_tap', 'Tapped buy'], ['buy_error', 'Buying failed with an error'],
  ['checkout', 'Opened the checkout'], ['paid', 'Paid'], ['link_ok', 'Payment tied to an account'],
  ['link_fail', 'The check that ties a payment to the account failed'], ['double_pro', 'Paid although the account had Pro'],
];
/** Steps only the website's checkout reports; the store apps keep purchases out of their own events on purpose. */
const WEB_ONLY = new Set<string>(['checkout', 'paid', 'link_ok', 'link_fail', 'double_pro']);

/** One table for the people who want the exact figures by platform. */
function StepTable({ steps, first }: { steps: FunnelStep[]; first?: string }) {
  return (
    <table className="od-table od-words">
      <thead><tr><th>Step</th>{PLATFORMS.map((p) => <th key={p}>{PLATFORM_LABEL[p]}</th>)}</tr></thead>
      <tbody>
        {steps.map((step) => (
          <tr key={step.key}>
            <td>{step.label}</td>
            {PLATFORMS.map((p) => {
              if (step.webOnly && p !== 'web') return <td key={p}>–</td>;
              const whole = first ? steps[0].counts[p] : 0;
              // Small shares keep a decimal: 1 of 300 is 0.3%, not 0%.
              const digits = step.counts[p] * 10 < whole ? 1 : 0;
              return <td key={p}>{n(step.counts[p])}{first && step.key !== first && whole > 0 ? ` (${pct(step.counts[p], whole, digits)})` : ''}</td>;
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const pick = <T,>(from: PerPlatform<T>, key: keyof T): PerPlatform<number> => ({ android: Number(from.android[key]), web: Number(from.web[key]), ios: Number(from.ios[key]) });

function NewUserFunnel({ p }: { p: Period }) {
  const steps: FunnelStep[] = FUNNEL_STEPS.map(([key, label]) => ({ key, label, counts: pick(p.newUsers, key), webOnly: WEB_ONLY.has(key) }));
  return (
    <PictureCard title="New people: how far they got" fresh={<Fresh live />} table={<StepTable steps={steps} first="first_opens" />}
      note="People who first opened the app in this period, each counted once per step. Percentages are of the first step; for checkout and paid, of the website's new people. The store apps do not report purchases here (on purpose): see Sales.">
      <FunnelBars steps={steps} />
    </PictureCard>
  );
}

function Buying({ p, refused }: { p: Period; refused: Record<string, number> | null | undefined }) {
  const steps: FunnelStep[] = BUYING_STEPS.map(([key, label]) => ({ key, label, counts: pick(p.now, key), webOnly: WEB_ONLY.has(key) }));
  const errors = Object.entries(p.billingErrors).sort((a, b) => b[1] - a[1]);
  const refusedRows = Object.entries(refused ?? {}).sort((a, b) => b[1] - a[1]);
  return (
    <>
      <PictureCard title="Buying: everybody, new and old" fresh={<Fresh live />} table={<StepTable steps={steps} />}
        note={'Each device once per step. On the website people pay first and sign in after: the last three rows show whether the payment then reached an account. The check in the middle one is tried at every start, and it also fails when the network or the payment service does not answer, or for a browser that opened the card form without paying: by itself it does not say that somebody paid.'}>
        <FunnelBars steps={steps} share={false} />
      </PictureCard>
      <div className="od-cols">
        <PictureCard title="In the apps: why buying failed" fresh={<Fresh live />}
          note="Times it happened, with the step and the number of tries where the app knows them. People who simply cancel are not counted.">
          <BarList rows={errors.map(([code, value]) => ({ key: code, label: billingErrorText(code), value }))} empty="No failed buy attempts in this period." />
        </PictureCard>
        <PictureCard title="Events the server refused, last 7 days" fresh={<Fresh live />}
          note={'Batches of app events the server turned away, by reason. "name" or "detail" means an app sent something the server does not know: a few are normal, a jump means a new app version is ahead of the server and its numbers are being lost.'}>
          {refused == null ? <p className="od-note od-flush">Not counted on this server yet.</p>
            : <BarList rows={refusedRows.map(([reason, value]) => ({ key: reason, label: reason, value }))} empty="None in the last 7 days." />}
        </PictureCard>
      </div>
    </>
  );
}

function InTheApp({ p, web }: { p: Period; web: Dashboard['telemetry']['webSince11Dec'] }) {
  const walls = Object.entries(p.proWallShown).sort((a, b) => b[1] - a[1]);
  const tried = p.imports.ok + p.imports.fail;
  return (
    <div className="od-cols">
      <PictureCard title="Where the Pro screen came up" fresh={<Fresh live />} note="Times shown, by the locked thing the person tapped.">
        <BarList rows={walls.map(([key, value]) => ({ key, label: proPlaceText(key), value }))} />
      </PictureCard>
      <PictureCard title="Plans and projects" fresh={<Fresh live />} note={`Web visitors since 11 Dec who opened the checkout: ${n(web.reachedCheckout)} of ${n(web.firstOpens)}.`}>
        <BarList rows={[
          { key: 'ok', label: 'Plan imports that worked', value: p.imports.ok, note: tried ? pct(p.imports.ok, tried) : undefined },
          { key: 'fail', label: 'Plan imports that failed', value: p.imports.fail, note: tried ? pct(p.imports.fail, tried) : undefined },
          { key: 'shown', label: '"Delete and start new" shown', value: p.deleteChoice.shown },
          { key: 'tap', label: '"Delete and start new" tapped', value: p.deleteChoice.tap },
          { key: 'confirm', label: '"Delete and start new" done', value: p.deleteChoice.confirm },
        ]} />
      </PictureCard>
    </div>
  );
}

function Usage({ dashboard, range }: { dashboard: Dashboard; range: Range }) {
  const t = dashboard.telemetry;
  const p = dashboard.period;
  if (!p) {
    return (
      <>
        <OldServer />
        <StackedBars title="Active users per day" days={t.dailyActive} note="People who opened the app that day (each device counted once). Days are UTC." />
        <StackedBars title="New users per day" days={t.dailyFirstOpens} note="First opens. Android installs that came from the website's links count as Android." />
      </>
    );
  }
  const by = perWord(p);
  return (
    <>
      <StackedBars title={`People in the app, ${by}`} fresh={<Fresh live />} firstColumn="When" days={bucketPoints(p, (b) => b.active)}
        note={`${n(periodTotal(p.now, 'active'))} different people in the ${range.words}. A bar counts everybody who was there in it, so the bars add up to more.`} />
      <div className="od-cols">
        <StackedBars title={`New people, ${by}`} fresh={<Fresh live />} firstColumn="When" days={bucketPoints(p, (b) => b.first_opens, (b) => (b.google_ads ? `${b.google_ads} from Google Ads` : ''))}
          note="First opens. Android installs that came from the website's links count as Android." />
        <StackedBars title={`Saw the Pro screen, ${by}`} fresh={<Fresh live />} firstColumn="When" days={bucketPoints(p, (b) => b.pro_screen, (b) => `${addUp(b.buy_tap)} tapped buy`)} />
      </div>
      <NewUserFunnel p={p} />
      <Buying p={p} refused={t.last7.refusedEvents} />
      <InTheApp p={p} web={t.webSince11Dec} />
      {p.hoursOfWeek.length === 168 && <HeatWeek hoursOfWeek={p.hoursOfWeek} />}
    </>
  );
}

// ---- Sales & ads ----------------------------------------------------------------

function Sales({ snapshot, asOf, today, range }: { snapshot: Snapshot | null; asOf: string | null; today: string; range: Range }) {
  const rows = useMemo(() => salesByDay(snapshot), [snapshot]);
  const days = Math.min(snapshot?.days ?? 30, Math.max(14, range.days));
  return (
    <PictureCard title={`Sales in the stores' own reports, ${days} days`} fresh={<Fresh at={asOf} />}
      table={rows.length === 0 ? <p className="od-note">No sales in the last {snapshot?.days ?? 30} days.</p> : (
        <table className="od-table">
          <thead>
            <tr><th>Day</th><th>Google Play</th><th>Web</th><th>App Store</th><th>Sales</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.date}>
                <td>{shortDate(r.date)}</td>
                <td>{r.play.count ? `${r.play.count} · ${formatMoney(r.play.money)}` : '–'}</td>
                <td>{r.web.count ? `${r.web.count} · ${formatMoney(r.web.money)}` : '–'}</td>
                <td>{r.apple.count || Object.keys(r.apple.money).length ? `${r.apple.count} · ${formatMoney(r.apple.money)}` : '–'}</td>
                <td><strong>{r.play.count + r.web.count + r.apple.count}</strong></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      note="Tap a bar for the money. Google Play = what the buyer was charged (tax included where Play includes it). Web = Stripe payments after refunds. App Store = your proceeds after Apple's share. Play and Apple reports run 1 to 2 days behind.">
      <SourceNote name="Google Play" source={snapshot?.play} />
      <SourceNote name="Web (Stripe)" source={snapshot?.stripe} />
      <SourceNote name="App Store" source={snapshot?.apple} />
      <StackPlot title="Sales per day" days={dailyCounts(snapshot, today, days)} />
    </PictureCard>
  );
}

function Ads({ snapshot, range }: { snapshot: Snapshot | null; range: Range }) {
  const ads = sourceData(snapshot?.ads);
  const apple = sourceData(snapshot?.apple);
  const money = (v: number) => formatMoney({ [ads?.currency ?? 'EUR']: v });
  const days = newestRows(ads?.days ?? [], Math.max(14, range.days));
  if (!ads) return <section className="od-card"><header className="od-card-head"><h2>Google Ads</h2></header><SourceNote name="Google Ads" source={snapshot?.ads} /></section>;
  const newest = days[days.length - 1]?.date;
  return (
    <>
      <div className="od-cols">
        <SeriesChart title="Google Ads: spend per day" fresh={<Fresh day={newest} />} whole={false} format={(v) => (v === 0 ? '0' : money(v))} valueLabel="Spend" extraLabel="Also"
          points={days.map((d) => ({ date: d.date, value: d.cost, extra: `${n(d.clicks)} clicks · ${d.conversions >= 1 ? `${money(d.cost / d.conversions)} per install` : 'no install'}` }))} />
        <SeriesChart title="Google Ads: installs per day" fresh={<Fresh day={newest} />} valueLabel="Installs"
          points={days.map((d) => ({ date: d.date, value: Math.round(d.conversions) }))} />
      </div>
      <p className="od-note od-flush">
        Only days on which the ads ran are drawn.
        {(ads.campaigns ?? []).length > 0 && ` Last 30 days: ${(ads.campaigns ?? []).map((c) => `${c.name} ${money(c.cost)}, ${Math.round(c.conversions)} installs`).join(' · ')}.`}
        {apple && ' Apple Ads spend is not in the dashboard yet (it needs the read-only Apple Ads API user).'}
      </p>
    </>
  );
}

function SalesAndAds({ dashboard, range }: { dashboard: Dashboard; range: Range }) {
  const p = dashboard.period;
  const snap = dashboard.snapshot?.data ?? null;
  const asOf = dashboard.snapshot?.asOf || null;
  const today = dashboard.telemetry.window.to;
  const money = moneySince(snap, range, today);
  const ads = sourceData(snap?.ads);
  // The upload only has days on which the ads ran: the newest seven of them, also across a pause.
  const adsWeek = newestRows(ads?.days ?? [], 7);
  const spendWeek = adsWeek.reduce((sum, d) => sum + d.cost, 0);
  const installsWeek = adsWeek.reduce((sum, d) => sum + d.conversions, 0);
  const capped = range.days > (snap?.days ?? 30);
  return (
    <>
      <div className="od-tiles od-tiles-3">
        {p && <Kpi label={`Sales, ${range.words}`} value={n(periodTotal(p.now, 'sales'))} now={periodTotal(p.now, 'sales')} before={periodTotal(p.before, 'sales')} beforeWord={range.before}
          spark={p.buckets.map((b) => addUp(b.sales))} sub={`${split(p.now, 'sales')}${refundedWords(p)}`} fresh={<Fresh live />} />}
        <Kpi label={`Sales in the stores' reports since ${shortDate(capped ? shiftDate(today, -(snap?.days ?? 30)) : money.from)}`} value={snap ? n(money.count) : '–'}
          sub={snap ? `${moneyWords(money.money)}${capped ? ` · the upload holds ${snap.days ?? 30} days` : ''}` : 'Waiting for the first upload from the PC'} fresh={<Fresh at={asOf} />} />
        <Kpi label="Google Ads, newest 7 days with spend" value={ads ? formatMoney({ [ads.currency]: spendWeek }) : '–'} spark={adsWeek.map((d) => d.cost)}
          sub={ads ? `${Math.round(installsWeek)} installs${installsWeek >= 1 ? ` · ${formatMoney({ [ads.currency]: spendWeek / installsWeek })} each` : ''}${adsWeek.length ? ` · ${shortDate(adsWeek[0].date)} to ${shortDate(adsWeek[adsWeek.length - 1].date)}` : ''}` : 'Not in the upload yet'}
          fresh={ads ? <Fresh at={asOf} /> : undefined} />
      </div>
      {p ? <StackedBars title={`Sales as they happen, ${perWord(p)}`} fresh={<Fresh live />} firstColumn="When" days={bucketPoints(p, (b) => b.sales)}
        note="Counted the moment the purchase reaches our server: the stores confirm the app ones, the checkout reports the website ones. iPhone sales come from Apple's daily report, a day or two late. Now and then a store purchase never gets through to us, so the reports below have the last word, and the money." /> : <OldServer />}
      <Sales snapshot={snap} asOf={asOf} today={today} range={range} />
      <HomeDesignerPlay snapshot={snap} range={range} />
      <Ads snapshot={snap} range={range} />
    </>
  );
}

// ---- Ask Claude ---------------------------------------------------------------

const SUGGESTIONS = [
  'What is the single biggest problem in these numbers right now?',
  'Where do website visitors come from, and where do we lose them?',
  'Which search pages should we work on first, and why?',
  'How is Battle Crew doing against the publisher\'s targets?',
];

/** The conversation with Claude: what was asked and answered so far, and the question being typed. */
export interface AskTalk {
  turns: AskTurn[]; draft: string; busy: boolean; error: string | null;
  setDraft: (text: string) => void;
  send: (text: string) => Promise<void>;
  restart: () => void;
}

/**
 * The Ask box's conversation, kept by the page and not by the box. The box is
 * only drawn while the Today tab is open, and a look at another tab must cost
 * neither the conversation nor an answer that is still on its way (it takes up
 * to a minute and is paid for). `range` is the period on screen.
 */
export function useAskTalk(range?: Range, ask: typeof askOwner = askOwner): AskTalk {
  const [turns, setTurns] = useState<AskTurn[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async (text: string) => {
    const question = text.trim();
    if (!question || busy) return;
    setBusy(true);
    setError(null);
    setDraft('');
    const history = turns;
    setTurns([...history, { role: 'user', text: question }]);
    const result = await ask(question, history, range);
    if (result.kind === 'ok') {
      setTurns([...history, { role: 'user', text: question }, { role: 'assistant', text: result.answer }]);
    } else {
      setTurns(history);
      setDraft(question);
      setError(result.message);
    }
    setBusy(false);
  };
  const restart = () => { setTurns([]); setError(null); };
  return { turns, draft, busy, error, setDraft, send, restart };
}

/** Questions go to Claude on the server with every number on this page as context. */
export function AskBox({ talk }: { talk: AskTalk }) {
  const { turns, draft, busy, error, setDraft, send, restart } = talk;
  return (
    <section className="od-card od-ask">
      <header className="od-card-head">
        <h2>Ask Claude about these numbers</h2>
        {turns.length > 0 && !busy && (
          <button type="button" className="od-link" onClick={restart}>New conversation</button>
        )}
      </header>
      <p className="od-note od-ask-intro">
        Claude sees every number on every tab (usage, visitors, sales, search, app health, Battle Crew) and answers with recommendations.
      </p>
      {turns.length > 0 && (
        <ol className="od-ask-log" aria-live="polite">
          {turns.map((turn, i) => (
            <li key={i} className={turn.role === 'user' ? 'od-ask-q' : 'od-ask-a'}>
              <span className="od-ask-who">{turn.role === 'user' ? 'You' : 'Claude'}</span>
              <div className="od-ask-text">{turn.text}</div>
            </li>
          ))}
          {busy && <li className="od-ask-a od-ask-wait"><span className="od-ask-who">Claude</span><div className="od-ask-text">Reading the numbers… (up to a minute)</div></li>}
        </ol>
      )}
      {turns.length === 0 && !busy && (
        <div className="od-ask-chips">
          {SUGGESTIONS.map((s) => (
            <button key={s} type="button" className="od-chip" onClick={() => void send(s)}>{s}</button>
          ))}
        </div>
      )}
      {error && <p className="od-warn" role="alert">{error}</p>}
      <form className="od-ask-form" onSubmit={(e) => { e.preventDefault(); void send(draft); }}>
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(draft); } }}
          placeholder={turns.length ? 'Ask a follow-up…' : 'Ask anything about the business…'}
          maxLength={2000}
          rows={2}
          disabled={busy}
          aria-label="Question for Claude"
        />
        <button type="submit" className="od-btn" disabled={busy || !draft.trim()}>{busy ? 'Thinking…' : 'Ask'}</button>
      </form>
    </section>
  );
}

// ---- Page -------------------------------------------------------------------

/** The page loads again by itself this often while it is on screen, and when it comes back to the front after this long. */
const REFRESH_MS = 5 * 60_000;
const COMING_BACK_MS = 30_000;

export default function OwnerDashboard() {
  const demo = isDemo();
  const account = useAuthStore((s) => s.account);
  const ready = useAuthStore((s) => s.ready);
  const busy = useAuthStore((s) => s.busy);
  const restoreSession = useAuthStore((s) => s.restoreSession);
  const signIn = useAuthStore((s) => s.signIn);
  const signOut = useAuthStore((s) => s.signOut);
  const [result, setResult] = useState<LoadResult | null>(null);
  const [loading, setLoading] = useState(false);
  /** The period on screen. It changes once that period has loaded; `wanted` is the button that was tapped. */
  const [range, setRange] = useState<Range>(readRange);
  const [wanted, setWanted] = useState<Range>(range);
  /** Why the last refresh changed nothing, while the numbers from before stay on screen. */
  const [stale, setStale] = useState<string | null>(null);
  /** The Google sign-in ran out while numbers are on screen. */
  const [expired, setExpired] = useState(false);
  const newest = useRef(0);
  /** What is on screen: whether it is a set of numbers, for which period, and for which account it was loaded. */
  const shown = useRef<{ ok: boolean; range: Range; who: string | null; at: number }>({ ok: false, range, who: null, at: 0 });
  /** The period asked for last, also when it did not load: "Try again" asks for that one. */
  const asked = useRef(range);

  useEffect(() => {
    document.title = 'Owner dashboard · HomeDesigner';
    if (!demo) void restoreSession();
  }, [demo, restoreSession]);

  const refresh = useCallback(async (chosen: Range) => {
    const mine = ++newest.current;
    asked.current = chosen;
    setWanted(chosen);
    setLoading(true);
    try {
      const next = await loadDashboard(chosen);
      if (mine !== newest.current) return; // a slower, older answer never replaces a newer one
      if (next.kind === 'ok') {
        shown.current = { ...shown.current, ok: true, range: chosen, at: Date.now() };
        setResult(next);
        setRange(chosen);
        setStale(null);
        setExpired(false);
      } else if (!shown.current.ok) {
        shown.current = { ...shown.current, ok: false };
        setResult(next);
        setStale(null);
      } else {
        // Numbers are on screen already. One failed refresh (the server answers "not found" for any fault on its
        // side) must not replace seven tabs with an empty page: they stay, with a line that says so.
        // The same when Google's sign-in, good for an hour, ran out: the numbers stay, with their time and a way to sign in.
        setExpired(next.kind === 'signed-out');
        setStale(next.kind === 'error' ? next.message : next.kind === 'signed-out' ? 'Your Google sign-in has run out.' : 'The server did not send the numbers.');
        setWanted(shown.current.range);
      }
    } finally {
      if (mine === newest.current) setLoading(false);
    }
  }, []);

  const who = account?.email ?? null;
  useEffect(() => {
    if (demo || (ready && who)) {
      if (shown.current.who !== who) {
        // Another account than the one the numbers on screen were loaded for: they go before anything is asked.
        shown.current = { ...shown.current, ok: false, who };
        setResult(null);
        setStale(null);
      }
      void refresh(shown.current.range);
    } else if (ready && !who) {
      shown.current = { ...shown.current, ok: false, who: null };
      setResult({ kind: 'signed-out' });
      setStale(null);
    }
  }, [demo, ready, who, refresh]);

  // The freshest numbers without asking: again when the page comes back to the front, and every few minutes while it is
  // looked at. Never in the background, and not once the sign-in has run out.
  useEffect(() => {
    if (demo) return undefined;
    const again = (olderThan: number) => {
      if (document.visibilityState !== 'visible' || !shown.current.ok || Date.now() - shown.current.at < olderThan) return;
      void refresh(asked.current);
    };
    const back = () => again(COMING_BACK_MS);
    const timer = expired ? undefined : setInterval(() => again(REFRESH_MS - 1000), REFRESH_MS);
    document.addEventListener('visibilitychange', back);
    window.addEventListener('pageshow', back);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('pageshow', back);
    };
  }, [demo, expired, refresh]);

  const choose = (next: Range) => { writeAddress('range', next.id, RANGES[0].id); void refresh(next); };

  let body: JSX.Element;
  if (!demo && !isDashboardAvailable()) {
    body = <p className="od-empty">This build has no server address.</p>;
  } else if ((!demo && !ready) || (loading && !result)) {
    body = <p className="od-empty">Loading…</p>;
  } else if (!demo && (!who || result?.kind === 'signed-out')) {
    body = (
      <div className="od-empty">
        <p>Sign in with the owner's Google account.</p>
        <button type="button" className="od-btn" onClick={() => void signIn()} disabled={busy}>Sign in with Google</button>
      </div>
    );
  } else if (result?.kind === 'not-owner') {
    body = (
      <div className="od-empty">
        <p>Nothing to show for {account?.email ?? 'this account'}.</p>
        <button type="button" className="od-btn od-btn-quiet" onClick={() => void signOut()}>Use another account</button>
        {/* The server gives this same answer when something failed on its side, so the owner needs a way to ask again. */}
        <button type="button" className="od-link" onClick={() => void refresh(asked.current)} disabled={loading}>Try again</button>
      </div>
    );
  } else if (result?.kind === 'error') {
    body = (
      <div className="od-empty">
        <p>{result.message}</p>
        <button type="button" className="od-btn" onClick={() => void refresh(asked.current)}>Try again</button>
      </div>
    );
  } else if (result?.kind === 'ok') {
    body = (
      <>
        {stale && (
          <p className="od-warn od-banner" role="status">
            Could not refresh just now. {stale} The numbers below are from {when(result.dashboard.generatedAt)}.{' '}
            {expired
              ? <button type="button" className="od-link" onClick={() => void signIn().then(() => refresh(asked.current))} disabled={busy || loading}>Sign in again</button>
              : <button type="button" className="od-link" onClick={() => void refresh(asked.current)} disabled={loading}>Try again</button>}
          </p>
        )}
        <OwnerDashboardContent dashboard={result.dashboard} range={range} wanted={wanted} onRange={choose} loading={loading} />
      </>
    );
  } else {
    body = <p className="od-empty">Loading…</p>;
  }

  return (
    <div className="od-root">
      <header className="od-top">
        <div>
          <h1>Owner dashboard</h1>
          <p className="od-sub">
            {result?.kind === 'ok' ? <LoadedLine at={result.dashboard.generatedAt} newest={result.dashboard.period?.newestEventAt} /> : 'HomeDesigner and Battle Crew'}
          </p>
        </div>
        <div className="od-top-actions">
          {result?.kind === 'ok' && (
            <button type="button" className="od-btn od-btn-quiet" onClick={() => void refresh(asked.current)} disabled={loading}>
              {loading ? 'Refreshing…' : 'Refresh'}
            </button>
          )}
          {account && !demo && <span className="od-account">{account.email}</span>}
        </div>
      </header>
      {demo && <p className="od-warn od-banner">Local preview from owner-demo.json.local. This is not the live page.</p>}
      {body}
    </div>
  );
}

function LoadedLine({ at, newest }: { at: string; newest?: string | null }) {
  const now = useNow(10_000);
  return <>Loaded {when(at)}, {agoText(at, now)}. Loads again by itself every 5 minutes.{newest ? ` Last thing somebody did in the app: ${agoText(newest, now)}.` : ''}</>;
}

export function OwnerDashboardContent({ dashboard, range = RANGES[0], wanted = range, onRange, loading = false }: {
  dashboard: Dashboard; range?: Range; wanted?: Range; onRange?: (range: Range) => void; loading?: boolean;
}) {
  const [tab, setTab] = useState<TabId>(readTab);
  const main = useRef<HTMLElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const items = useMemo(() => attentionItems(dashboard, Date.now()), [dashboard]);
  const talk = useAskTalk(range);
  const snap = dashboard.snapshot?.data ?? null;
  const toLookAt = (id: TabId) => (id === 'today' ? 0 : items.filter((item) => item.tab === id && (item.level === 'bad' || item.level === 'warn')).length);

  const select = useCallback((id: TabId) => {
    setTab(id);
    writeAddress('tab', id, 'today');
    main.current?.closest('.od-root')?.scrollTo({ top: 0 });
  }, []);

  // On a phone the tab strip scrolls sideways: keep the open tab in view, also when the page opens on a later tab.
  useEffect(() => {
    const row = strip.current;
    const open = row?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (row && open) row.scrollLeft = open.offsetLeft - (row.clientWidth - open.offsetWidth) / 2;
  }, [tab]);

  return (
    <>
      <nav className="od-tabs" aria-label="Sections of the dashboard">
        <div className="od-tabs-in" role="tablist" ref={strip}>
          {TABS.map((item) => {
            const count = toLookAt(item.id);
            return (
              <button
                key={item.id} type="button" role="tab" id={`od-tab-${item.id}`} className="od-tab"
                aria-selected={item.id === tab} aria-controls="od-panel"
                onClick={() => select(item.id)}
              >
                {item.label}
                {count > 0 && <span className="od-tab-count" aria-label={`${count} to look at`}>{count}</span>}
              </button>
            );
          })}
        </div>
        <div className="od-filter">
          <div className="od-seg" role="group" aria-label="Period">
            {RANGES.map((r) => (
              <button key={r.id} type="button" aria-pressed={r.id === wanted.id} onClick={() => onRange?.(r)}>{r.label}</button>
            ))}
          </div>
          <span className="od-filter-word" role="status">{loading ? 'Loading…' : periodWords(dashboard, range)}</span>
        </div>
      </nav>
      <main className={`od-main${loading && wanted.id !== range.id ? ' od-main-wait' : ''}`} id="od-panel" role="tabpanel" aria-labelledby={`od-tab-${tab}`} ref={main}>
        {tab === 'today' && <Overview dashboard={dashboard} range={range} items={items} onTab={select} talk={talk} />}
        {tab === 'visitors' && <VisitorsPanel dashboard={dashboard} range={range} />}
        {tab === 'usage' && <Usage dashboard={dashboard} range={range} />}
        {tab === 'sales' && <SalesAndAds dashboard={dashboard} range={range} />}
        {tab === 'search' && <SearchPanel snapshot={snap} range={range} />}
        {tab === 'health' && <HealthPanel snapshot={snap} asOf={dashboard.snapshot?.asOf || null} />}
        {tab === 'battlecrew' && <BattleCrewPanel snapshot={snap} range={range} />}
      </main>
    </>
  );
}

/** The period in words, from the data and not from the button. */
function periodWords(dashboard: Dashboard, range: Range): string {
  const w = dashboard.period?.window;
  if (!w) return '';
  if (w.hours) return `${when(w.from)} to ${when(w.to)}`;
  const from = w.from.slice(0, 10);
  const short = range.days > 1 && from === w.eventsSince;
  return `${shortDate(from)} to today${short ? ' (counting started then)' : ''}`;
}
