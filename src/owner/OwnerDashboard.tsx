// The owner dashboard: homedesignerapp.com/app/?owner (web only, see main.tsx).
//
// Seven tabs (Today, Visitors, App usage, Sales & ads, Search, App health,
// Battle Crew); the tab is kept in the address as ?owner&tab=<id>. Usage and
// website visitors come live from the worker; sales, store, search, app health
// and Battle Crew numbers come from the snapshot tools/owner-snapshot.py
// uploads from the owner's PC. The worker answers 404 to anyone but the owner's
// Google account, so this page shows nothing to anyone else (it only learns
// "not the owner").
//
// Working on the page without the owner's sign-in: on the dev server,
// /?owner&demo shows a dashboard body saved as owner-demo.json.local in the
// project folder (ownerData.isDemo). That switch does not exist in a build.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuthStore } from '../store/authStore';
import {
  PLATFORMS, PLATFORM_LABEL, TABS, askOwner, attentionItems, billingErrorText, formatMoney, isDashboardAvailable, isDemo, loadDashboard, newestRows, notesOf, pct,
  salesByDay, salesTotals, shiftDate, snapshotAge, sourceData, sumLast, total,
} from './ownerData';
import type { AskTurn, AttentionItem, BuyingCounts, Dashboard, FunnelCounts, LoadResult, Platform, Snapshot, TabId } from './ownerData';
import { Chip, SourceNote, StackedBars, Tile, n, shortDate, when } from './OwnerCharts';
import { BattleCrewPanel, HealthPanel, HomeDesignerPlay, SearchPanel, VisitorsPanel } from './OwnerPanels';
import './owner.css';

const tabLabel = (id: TabId) => TABS.find((tab) => tab.id === id)?.label ?? id;

function readTab(): TabId {
  const wanted = new URLSearchParams(window.location.search).get('tab');
  return TABS.some((tab) => tab.id === wanted) ? (wanted as TabId) : 'today';
}

/** Keeps the tab in the address, so a refresh, a bookmark or the sign-in round trip comes back to it. */
function writeTab(id: TabId) {
  const parts: string[] = [];
  new URLSearchParams(window.location.search).forEach((value, key) => {
    if (key !== 'tab') parts.push(value === '' ? key : `${key}=${encodeURIComponent(value)}`);
  });
  if (id !== 'today') parts.push(`tab=${id}`);
  window.history.replaceState(null, '', `${window.location.pathname}?${parts.join('&')}${window.location.hash}`);
}

// ---- Today ------------------------------------------------------------------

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

function Today({ dashboard, items, onTab, talk }: { dashboard: Dashboard; items: AttentionItem[]; onTab: (tab: TabId) => void; talk: AskTalk }) {
  const t = dashboard.telemetry;
  const snap = dashboard.snapshot?.data ?? null;
  const today = t.dailyActive[t.dailyActive.length - 1];
  const yesterday = t.dailyActive[t.dailyActive.length - 2];
  const newWeek = PLATFORMS.map((p) => sumLast(t.dailyFirstOpens, 7, (d) => d[p]));
  const adsWeek = sumLast(t.dailyFirstOpens, 7, (d) => d.googleAds ?? 0);
  const salesWeek = salesTotals(salesByDay(snap), shiftDate(t.window.to, -6));
  const visitors = dashboard.visitors && !('error' in dashboard.visitors) ? dashboard.visitors : null;
  const siteToday = visitors?.days?.[visitors.days.length - 1] ?? null;
  const search = sourceData(snap?.search);
  const game = sourceData(sourceData(snap?.battlecrew)?.game);

  return (
    <>
      <div className="od-tiles od-tiles-3">
        <Tile label="HomeDesigner: active today" value={today ? n(total(today)) : '–'}
          sub={today ? `${PLATFORMS.map((p) => `${PLATFORM_LABEL[p]} ${today[p]}`).join(' · ')}${yesterday ? ` — yesterday ${total(yesterday)}` : ''}` : undefined} />
        <Tile label="HomeDesigner: new users, 7 days" value={n(newWeek.reduce((a, b) => a + b, 0))}
          sub={`${PLATFORMS.map((p, i) => `${PLATFORM_LABEL[p]} ${newWeek[i]}`).join(' · ')}${adsWeek ? ` · ${adsWeek} from Google Ads` : ''}`} />
        <Tile label="HomeDesigner: sales, 7 days" value={snap ? n(salesWeek.count) : '–'}
          sub={snap ? formatMoney(salesWeek.money) : 'Waiting for the first upload from the PC'} />
        <Tile label="Website: page views today" value={siteToday ? n(siteToday.page_views) : '–'}
          sub={siteToday ? `${n(siteToday.arrivals)} arrivals · ${n(siteToday.to_app)} went on to the web app` : 'No visitor numbers yet'} />
        <Tile label="Google search: clicks, 28 days" value={search ? n(search.total.clicks) : '–'}
          sub={search ? `${n(search.before.clicks)} in the 28 days before · average place ${search.total.position?.toFixed(1) ?? '–'}` : 'Not in the upload yet'} />
        <Tile label="Battle Crew: playing today" value={game?.all ? n(game.all.activeToday) : '–'}
          sub={game?.all ? `${n(game.all.new7d)} new players in 7 days` : 'Not in the upload yet'} />
      </div>
      <Attention items={items} onTab={onTab} />
      <TeamNotes snapshot={snap} />
      <AskBox talk={talk} />
      <UploadLine dashboard={dashboard} />
    </>
  );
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

function NewUserFunnel({ t }: { t: Dashboard['telemetry'] }) {
  const users = t.last7.newUsers;
  if (!users) return null;
  return (
    <section className="od-card">
      <header className="od-card-head"><h2>New users of the last 7 days: how far they got</h2></header>
      <table className="od-table od-words">
        <thead><tr><th>Step</th>{PLATFORMS.map((p) => <th key={p}>{PLATFORM_LABEL[p]}</th>)}</tr></thead>
        <tbody>
          {FUNNEL_STEPS.map(([key, label]) => (
            <tr key={key}>
              <td>{label}</td>
              {PLATFORMS.map((p: Platform) => {
                const row = users[p];
                if (WEB_ONLY.has(key) && p !== 'web') return <td key={p}>–</td>;
                // Small shares keep a decimal: 1 of 300 is 0.3%, not 0%.
                const digits = row[key] * 10 < row.first_opens ? 1 : 0;
                return <td key={p}>{n(row[key])}{key !== 'first_opens' && row.first_opens > 0 ? ` (${pct(row[key], row.first_opens, digits)})` : ''}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="od-note">
        Each device is counted once per step; percentages are of the first opens. The store apps do not report purchases in their own
        events (on purpose), so Android and iPhone sales are on the Sales &amp; ads tab.
      </p>
    </section>
  );
}

function Buying({ t }: { t: Dashboard['telemetry'] }) {
  const buying = t.last7.buying;
  if (!buying) return null;
  const errors = Object.entries(t.last7.billingErrors ?? {}).sort((a, b) => b[1] - a[1]);
  const refused = t.last7.refusedEvents;
  const refusedRows = Object.entries(refused ?? {}).sort((a, b) => b[1] - a[1]);
  return (
    <>
      <section className="od-card">
        <header className="od-card-head"><h2>Buying, last 7 days, every device</h2></header>
        <table className="od-table od-words">
          <thead><tr><th>Step</th>{PLATFORMS.map((p) => <th key={p}>{PLATFORM_LABEL[p]}</th>)}</tr></thead>
          <tbody>
            {BUYING_STEPS.map(([key, label]) => (
              <tr key={key}>
                <td>{label}</td>
                {PLATFORMS.map((p: Platform) => <td key={p}>{WEB_ONLY.has(key) && p !== 'web' ? '–' : n(buying[p][key])}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="od-note">
          Devices, new and old, that did each thing in the last 7 days. On the website people pay first and sign in after: the last
          three rows show whether the payment then reached an account. The check in the middle one is tried at every start, and
          it also fails when the network or the payment service does not answer, or for a browser that opened the card form
          without paying: by itself it does not say that somebody paid.
        </p>
      </section>
      <div className="od-cols">
        <section className="od-card">
          <header className="od-card-head"><h2>In the apps: why buying failed</h2></header>
          {errors.length === 0 ? <p className="od-note od-flush">No failed buy attempts in the last 7 days.</p> : (
            <table className="od-table od-compact">
              <tbody>
                {errors.map(([code, count]) => {
                  const meaning = billingErrorText(code);
                  return <tr key={code}><td>{meaning}{meaning !== code && <span className="od-code"> {code}</span>}</td><td>{n(count)}</td></tr>;
                })}
              </tbody>
            </table>
          )}
          <p className="od-note">Times it happened, with the step and the number of tries where the app knows them. The grey text is the name the app sends. People who simply cancel are not counted.</p>
        </section>
        <section className="od-card">
          <header className="od-card-head"><h2>Events the server refused</h2></header>
          {refused == null ? <p className="od-note od-flush">Not counted on this server yet.</p>
            : refusedRows.length === 0 ? <p className="od-note od-flush">None in the last 7 days.</p> : (
              <table className="od-table od-compact">
                <tbody>{refusedRows.map(([reason, count]) => <tr key={reason}><td>{reason}</td><td>{n(count)}</td></tr>)}</tbody>
              </table>
            )}
          <p className="od-note">
            Batches of app events the server turned away, by reason. "name" or "detail" means an app sent something the server does not
            know: a few are normal, a jump means a new app version is ahead of the server and its numbers are being lost.
          </p>
        </section>
      </div>
    </>
  );
}

function Funnel({ t }: { t: Dashboard['telemetry'] }) {
  const walls = Object.entries(t.last7.proWallShown).sort((a, b) => b[1] - a[1]);
  const web = t.webSince11Dec;
  return (
    <section className="od-card">
      <header className="od-card-head"><h2>In the app, last 7 days</h2></header>
      <div className="od-cols">
        <div>
          <h3>Pro screen shown, by where</h3>
          <table className="od-table od-compact">
            <tbody>
              {walls.length === 0 && <tr><td>None</td></tr>}
              {walls.map(([kind, count]) => <tr key={kind}><td>{kind}</td><td>{n(count)}</td></tr>)}
            </tbody>
          </table>
        </div>
        <div>
          <h3>Other</h3>
          <table className="od-table od-compact">
            <tbody>
              <tr><td>Imports that worked</td><td>{n(t.last7.imports.ok)} of {n(t.last7.imports.ok + t.last7.imports.fail)}</td></tr>
              <tr><td>"Delete and start new" shown / tapped / done</td><td>{t.last7.deleteChoice.shown} / {t.last7.deleteChoice.tap} / {t.last7.deleteChoice.confirm}</td></tr>
              <tr><td>Web visitors since 11 Dec who opened checkout</td><td>{n(web.reachedCheckout)} of {n(web.firstOpens)}</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

function Usage({ dashboard }: { dashboard: Dashboard }) {
  const t = dashboard.telemetry;
  return (
    <>
      <StackedBars title="Active users per day" days={t.dailyActive}
        note="People who opened the app that day (each device counted once). Days are UTC." />
      <StackedBars title="New users per day" days={t.dailyFirstOpens}
        note="First opens. Android installs that came from the website's links count as Android." />
      <NewUserFunnel t={t} />
      <Buying t={t} />
      <Funnel t={t} />
    </>
  );
}

// ---- Sales & ads ----------------------------------------------------------------

function Sales({ snapshot }: { snapshot: Snapshot | null }) {
  const rows = useMemo(() => salesByDay(snapshot), [snapshot]);
  return (
    <section className="od-card">
      <header className="od-card-head"><h2>Sales by day</h2></header>
      <SourceNote name="Google Play" source={snapshot?.play} />
      <SourceNote name="Web (Stripe)" source={snapshot?.stripe} />
      <SourceNote name="App Store" source={snapshot?.apple} />
      {rows.length === 0 ? <p className="od-note">No sales in the last {snapshot?.days ?? 30} days.</p> : (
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
      <p className="od-note">
        Google Play = what the buyer was charged (tax included where Play includes it). Web = Stripe payments
        after refunds. App Store = your proceeds after Apple's share. Play and Apple reports run 1–2 days behind.
      </p>
    </section>
  );
}

function Ads({ snapshot }: { snapshot: Snapshot | null }) {
  const ads = sourceData(snapshot?.ads);
  const apple = sourceData(snapshot?.apple);
  const days = [...(ads?.days ?? [])].reverse().slice(0, 14);
  const money = (v: number) => formatMoney({ [ads?.currency ?? 'EUR']: v });
  return (
    <section className="od-card">
      <header className="od-card-head"><h2>Google Ads</h2></header>
      <SourceNote name="Google Ads" source={snapshot?.ads} />
      {ads && (
        <>
          <table className="od-table">
            <thead><tr><th>Day</th><th>Spend</th><th>Clicks</th><th>Installs</th><th>Per install</th></tr></thead>
            <tbody>
              {days.map((d) => (
                <tr key={d.date}>
                  <td>{shortDate(d.date)}</td>
                  <td>{money(d.cost)}</td>
                  <td>{n(d.clicks)}</td>
                  <td>{n(Math.round(d.conversions))}</td>
                  <td>{d.conversions >= 1 ? money(d.cost / d.conversions) : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {(ads.campaigns ?? []).length > 0 && (
            <p className="od-note">
              Last 30 days: {(ads.campaigns ?? []).map((c) => `${c.name} ${money(c.cost)}, ${Math.round(c.conversions)} installs`).join(' · ')}
            </p>
          )}
        </>
      )}
      {apple && <p className="od-note">Apple Ads spend is not in the dashboard yet (it needs the read-only Apple Ads API user).</p>}
    </section>
  );
}

function SalesAndAds({ dashboard }: { dashboard: Dashboard }) {
  const t = dashboard.telemetry;
  const snap = dashboard.snapshot?.data ?? null;
  const salesWeek = salesTotals(salesByDay(snap), shiftDate(t.window.to, -6));
  const ads = sourceData(snap?.ads);
  const adsDays = ads?.days ?? [];
  // The upload only has days on which the ads ran: the newest seven of them, also across a pause.
  const adsWeek = newestRows(adsDays, 7);
  const spendWeek = adsWeek.reduce((sum, d) => sum + d.cost, 0);
  const installsWeek = adsWeek.reduce((sum, d) => sum + d.conversions, 0);
  return (
    <>
      <div className="od-tiles">
        <Tile label="Sales, last 7 days" value={snap ? n(salesWeek.count) : '–'}
          sub={snap ? formatMoney(salesWeek.money) : 'Waiting for the first upload from the PC'} />
        <Tile label="Google Ads, newest 7 days with spend" value={ads ? formatMoney({ [ads.currency]: spendWeek }) : '–'}
          sub={ads ? `${Math.round(installsWeek)} installs${installsWeek >= 1 ? ` · ${formatMoney({ [ads.currency]: spendWeek / installsWeek })} each` : ''}${adsWeek.length ? ` · ${shortDate(adsWeek[0].date)} to ${shortDate(adsWeek[adsWeek.length - 1].date)}` : ''}` : 'Not in the upload yet'} />
      </div>
      <Sales snapshot={snap} />
      <HomeDesignerPlay snapshot={snap} />
      <Ads snapshot={snap} />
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
 * to a minute and is paid for). `days` is the visitor period on screen.
 */
export function useAskTalk(days?: number, ask: typeof askOwner = askOwner): AskTalk {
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
    const result = await ask(question, history, days);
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
  /** Days of website visitors on screen; the worker takes it as ?days=N. It changes once that period has loaded. */
  const [period, setPeriod] = useState(7);
  /** Why the last refresh changed nothing, while the numbers from before stay on screen. */
  const [stale, setStale] = useState<string | null>(null);
  const newest = useRef(0);
  /** What is on screen: whether it is a set of numbers, for which period, and for which account it was loaded. */
  const shown = useRef<{ ok: boolean; period: number; who: string | null }>({ ok: false, period: 7, who: null });
  /** The period asked for last, also when it did not load: "Try again" asks for that one. */
  const asked = useRef(7);

  useEffect(() => {
    document.title = 'Owner dashboard · HomeDesigner';
    if (!demo) void restoreSession();
  }, [demo, restoreSession]);

  const refresh = useCallback(async (days: number) => {
    const mine = ++newest.current;
    asked.current = days;
    setLoading(true);
    try {
      const next = await loadDashboard(days);
      if (mine !== newest.current) return; // a slower, older answer never replaces a newer one
      if (next.kind === 'ok') {
        shown.current = { ...shown.current, ok: true, period: days };
        setResult(next);
        setPeriod(days);
        setStale(null);
      } else if (next.kind === 'signed-out' || !shown.current.ok) {
        shown.current = { ...shown.current, ok: false };
        setResult(next);
        setStale(null);
      } else {
        // Numbers are on screen already. One failed refresh (the server answers "not found" for any fault on its
        // side) must not replace seven tabs with an empty page: they stay, with a line that says so.
        setStale(next.kind === 'error' ? next.message : 'The server did not send the numbers.');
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
        shown.current = { ok: false, period: shown.current.period, who };
        setResult(null);
        setStale(null);
      }
      void refresh(shown.current.period);
    } else if (ready && !who) {
      shown.current = { ok: false, period: shown.current.period, who: null };
      setResult({ kind: 'signed-out' });
      setStale(null);
    }
  }, [demo, ready, who, refresh]);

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
        <button type="button" className="od-btn" onClick={() => void refresh(period)}>Try again</button>
      </div>
    );
  } else if (result?.kind === 'ok') {
    body = (
      <>
        {stale && (
          <p className="od-warn od-banner" role="status">
            Could not refresh just now. {stale} The numbers below are from {when(result.dashboard.generatedAt)}.{' '}
            <button type="button" className="od-link" onClick={() => void refresh(asked.current)} disabled={loading}>Try again</button>
          </p>
        )}
        <OwnerDashboardContent dashboard={result.dashboard} period={period} onPeriod={(days) => void refresh(days)} loading={loading} />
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
            HomeDesigner and Battle Crew{result?.kind === 'ok' ? ` · live numbers as of ${when(result.dashboard.generatedAt)}` : ''}
          </p>
        </div>
        <div className="od-top-actions">
          {result?.kind === 'ok' && (
            <button type="button" className="od-btn od-btn-quiet" onClick={() => void refresh(period)} disabled={loading}>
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

export function OwnerDashboardContent({ dashboard, period = 7, onPeriod, loading = false }: {
  dashboard: Dashboard; period?: number; onPeriod?: (days: number) => void; loading?: boolean;
}) {
  const [tab, setTab] = useState<TabId>(readTab);
  const main = useRef<HTMLElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const items = useMemo(() => attentionItems(dashboard, Date.now()), [dashboard]);
  const talk = useAskTalk(period);
  const snap = dashboard.snapshot?.data ?? null;
  const toLookAt = (id: TabId) => (id === 'today' ? 0 : items.filter((item) => item.tab === id && (item.level === 'bad' || item.level === 'warn')).length);

  const select = useCallback((id: TabId) => {
    setTab(id);
    writeTab(id);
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
      </nav>
      <main className="od-main" id="od-panel" role="tabpanel" aria-labelledby={`od-tab-${tab}`} ref={main}>
        {tab === 'today' && <Today dashboard={dashboard} items={items} onTab={select} talk={talk} />}
        {tab === 'visitors' && <VisitorsPanel dashboard={dashboard} period={period} onPeriod={onPeriod ?? (() => undefined)} loading={loading} />}
        {tab === 'usage' && <Usage dashboard={dashboard} />}
        {tab === 'sales' && <SalesAndAds dashboard={dashboard} />}
        {tab === 'search' && <SearchPanel snapshot={snap} />}
        {tab === 'health' && <HealthPanel snapshot={snap} />}
        {tab === 'battlecrew' && <BattleCrewPanel snapshot={snap} />}
      </main>
    </>
  );
}
