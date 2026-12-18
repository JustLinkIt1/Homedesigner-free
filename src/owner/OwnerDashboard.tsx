// The owner dashboard: homedesignerapp.com/app/?owner (web only, see main.tsx).
//
// Usage comes live from the worker; sales, store and ad numbers come from the
// snapshot tools/owner-snapshot.py uploads from the owner's PC every few hours.
// The worker answers 404 to anyone but the owner's Google account, so this
// page shows nothing to anyone else (it only learns "not the owner").
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuthStore } from '../store/authStore';
import {
  PLATFORMS, PLATFORM_LABEL, askOwner, formatMoney, isDashboardAvailable, loadDashboard, salesByDay, salesTotals,
  shiftDate, sourceData, sourceError, sumLast, total,
} from './ownerData';
import type { AskTurn, DayCounts, Dashboard, LoadResult, Platform, Snapshot } from './ownerData';
import './owner.css';

const DATE_FMT = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
const TIME_FMT = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const shortDate = (iso: string) => DATE_FMT.format(new Date(`${iso}T00:00:00Z`));
const when = (iso: string) => TIME_FMT.format(new Date(iso));
const n = (value: number | null | undefined) => (value == null ? '–' : value.toLocaleString());

function hoursAgo(iso: string): number {
  return (Date.now() - new Date(iso).getTime()) / 3_600_000;
}

// ---- Stacked bars (14 days, three platforms) --------------------------------

function StackedBars({ title, days, note }: { title: string; days: DayCounts[]; note?: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  // Drawn at the container's real width so labels stay 10-11px on a phone too.
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(280, Math.round(entry.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [table]);
  const max = Math.max(1, ...days.map(total));
  const W = width;
  const H = 190;
  const PAD_L = 34;
  const PAD_B = 22;
  const plotW = W - PAD_L - 6;
  const plotH = H - PAD_B - 8;
  const slot = plotW / days.length;
  const barW = Math.max(6, Math.min(28, slot - 8));
  const labelEvery = slot >= 44 ? 1 : slot >= 24 ? 2 : 3;
  const step = niceStep(max);
  const ticks: number[] = [];
  for (let v = 0; v <= max; v += step) ticks.push(v);
  const top = Math.max(max, ticks[ticks.length - 1]);
  const yy = (v: number) => 8 + plotH - (v / top) * plotH;
  const last = days[days.length - 1];
  const shown = hover == null ? null : days[hover];

  return (
    <section className="od-card">
      <header className="od-card-head">
        <h2>{title}</h2>
        <button type="button" className="od-link" onClick={() => setTable((v) => !v)}>
          {table ? 'Show chart' : 'Show table'}
        </button>
      </header>
      <ul className="od-legend" aria-label="Platforms">
        {PLATFORMS.map((p) => (
          <li key={p}><span className={`od-swatch od-s-${p}`} aria-hidden />{PLATFORM_LABEL[p]}</li>
        ))}
      </ul>
      {table ? (
        <table className="od-table">
          <thead><tr><th>Day</th>{PLATFORMS.map((p) => <th key={p}>{PLATFORM_LABEL[p]}</th>)}<th>All</th></tr></thead>
          <tbody>
            {[...days].reverse().map((d) => (
              <tr key={d.date}>
                <td>{shortDate(d.date)}</td>
                {PLATFORMS.map((p) => <td key={p}>{n(d[p])}</td>)}
                <td><strong>{n(total(d))}</strong></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="od-chart" ref={box}>
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}, last ${days.length} days. Today ${total(last)}.`}>
            {ticks.map((v) => (
              <g key={v}>
                <line className="od-grid" x1={PAD_L} x2={W - 6} y1={yy(v)} y2={yy(v)} />
                <text className="od-axis" x={PAD_L - 6} y={yy(v) + 4} textAnchor="end">{v}</text>
              </g>
            ))}
            {days.map((d, i) => {
              const x = PAD_L + i * slot + (slot - barW) / 2;
              let base = 0;
              const segments = PLATFORMS.filter((p) => d[p] > 0);
              return (
                <g key={d.date} opacity={hover == null || hover === i ? 1 : 0.45}>
                  {segments.map((p: Platform, k) => {
                    const y0 = yy(base);
                    const y1 = yy(base + d[p]);
                    base += d[p];
                    const isTop = k === segments.length - 1;
                    const h = Math.max(0, y0 - y1 - (isTop ? 0 : 2)); // 2px surface gap between segments
                    return isTop
                      ? <path key={p} className={`od-f-${p}`} d={roundTop(x, y1, barW, h, 4)} />
                      : <rect key={p} className={`od-f-${p}`} x={x} y={y1 + 2} width={barW} height={h} />;
                  })}
                  {(days.length - 1 - i) % labelEvery === 0 && (
                    <text className="od-axis" x={x + barW / 2} y={H - 6} textAnchor="middle">{shortDate(d.date)}</text>
                  )}
                  <rect
                    className="od-hit" x={PAD_L + i * slot} y={0} width={slot} height={H - PAD_B}
                    onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onClick={() => setHover(i)}
                    onFocus={() => setHover(i)} onBlur={() => setHover(null)} tabIndex={0}
                    aria-label={`${shortDate(d.date)}: ${PLATFORMS.map((p) => `${PLATFORM_LABEL[p]} ${d[p]}`).join(', ')}`}
                  />
                </g>
              );
            })}
          </svg>
          {shown && (
            <div className="od-tip" style={{ left: `${((PAD_L + (hover ?? 0) * slot + slot / 2) / W) * 100}%` }}>
              <strong>{shortDate(shown.date)}</strong>
              {PLATFORMS.map((p) => (
                <span key={p}><i className={`od-swatch od-s-${p}`} aria-hidden />{PLATFORM_LABEL[p]} <b>{shown[p]}</b></span>
              ))}
              <span>All <b>{total(shown)}</b>{shown.googleAds ? ` · from Google Ads ${shown.googleAds}` : ''}</span>
            </div>
          )}
        </div>
      )}
      {note && <p className="od-note">{note}</p>}
    </section>
  );
}

function niceStep(max: number): number {
  const raw = max / 4;
  const mag = 10 ** Math.floor(Math.log10(Math.max(1, raw)));
  const norm = raw / mag;
  return (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag;
}

/** A bar with rounded top corners only, anchored flat on its base. */
function roundTop(x: number, y: number, w: number, h: number, r: number): string {
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + w - rr} Q${x + w},${y} ${x + w},${y + rr} V${y + h} Z`;
}

// ---- Pieces -----------------------------------------------------------------

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="od-tile">
      <span className="od-tile-label">{label}</span>
      <span className="od-tile-value">{value}</span>
      {sub && <span className="od-tile-sub">{sub}</span>}
    </div>
  );
}

function SourceNote({ name, source }: { name: string; source: unknown }) {
  const error = sourceError(source as never);
  if (error) return <p className="od-warn">{name}: could not be read on the PC ({error}).</p>;
  if (source == null) return <p className="od-note">{name}: not in this snapshot.</p>;
  return null;
}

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

function PlayStore({ snapshot }: { snapshot: Snapshot | null }) {
  const play = sourceData(snapshot?.play);
  const days = [...(play?.days ?? [])].reverse().slice(0, 14);
  if (!play) return null;
  return (
    <section className="od-card">
      <header className="od-card-head"><h2>Google Play store</h2></header>
      <table className="od-table">
        <thead><tr><th>Day</th><th>Installs</th><th>Uninstalls</th><th>Store visitors</th><th>Converted</th></tr></thead>
        <tbody>
          {days.map((d) => (
            <tr key={d.date}>
              <td>{shortDate(d.date)}</td>
              <td>{n(d.newDevices)}</td>
              <td>{n(d.lostDevices)}</td>
              <td>{n(d.listingVisitors)}</td>
              <td>{d.listingConversion == null ? '–' : `${(d.listingConversion * 100).toFixed(1)}%`}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {(play.notes ?? []).map((note) => <p key={note} className="od-note">{note}</p>)}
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

// ---- Ask Claude ---------------------------------------------------------------

const SUGGESTIONS = [
  'What should we change about the ads this week?',
  'Why are web visitors not buying, and what would you try?',
  'What is the single biggest problem in these numbers right now?',
];

/** Questions go to Claude on the server with every number on this page as context. */
export function AskBox({ ask = askOwner }: { ask?: typeof askOwner }) {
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
    const result = await ask(question, history);
    if (result.kind === 'ok') {
      setTurns([...history, { role: 'user', text: question }, { role: 'assistant', text: result.answer }]);
    } else {
      setTurns(history);
      setDraft(question);
      setError(result.message);
    }
    setBusy(false);
  };

  return (
    <section className="od-card od-ask">
      <header className="od-card-head">
        <h2>Ask Claude about these numbers</h2>
        {turns.length > 0 && !busy && (
          <button type="button" className="od-link" onClick={() => { setTurns([]); setError(null); }}>New conversation</button>
        )}
      </header>
      <p className="od-note od-ask-intro">
        Claude sees everything on this page (live usage, sales, store and ad numbers) and answers with recommendations.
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
  const account = useAuthStore((s) => s.account);
  const ready = useAuthStore((s) => s.ready);
  const busy = useAuthStore((s) => s.busy);
  const restoreSession = useAuthStore((s) => s.restoreSession);
  const signIn = useAuthStore((s) => s.signIn);
  const signOut = useAuthStore((s) => s.signOut);
  const [result, setResult] = useState<LoadResult | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    document.title = 'Owner dashboard · HomeDesigner';
    void restoreSession();
  }, [restoreSession]);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setResult(await loadDashboard());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (ready && account) void refresh();
    if (ready && !account) setResult({ kind: 'signed-out' });
  }, [ready, account, refresh]);

  let body: JSX.Element;
  if (!isDashboardAvailable()) {
    body = <p className="od-empty">This build has no server address.</p>;
  } else if (!ready || (loading && !result)) {
    body = <p className="od-empty">Loading…</p>;
  } else if (!account || result?.kind === 'signed-out') {
    body = (
      <div className="od-empty">
        <p>Sign in with the owner's Google account.</p>
        <button type="button" className="od-btn" onClick={() => void signIn()} disabled={busy}>Sign in with Google</button>
      </div>
    );
  } else if (result?.kind === 'not-owner') {
    body = (
      <div className="od-empty">
        <p>Nothing to show for {account.email ?? 'this account'}.</p>
        <button type="button" className="od-btn od-btn-quiet" onClick={() => void signOut()}>Use another account</button>
      </div>
    );
  } else if (result?.kind === 'error') {
    body = (
      <div className="od-empty">
        <p>{result.message}</p>
        <button type="button" className="od-btn" onClick={() => void refresh()}>Try again</button>
      </div>
    );
  } else if (result?.kind === 'ok') {
    body = <OwnerDashboardContent dashboard={result.dashboard} />;
  } else {
    body = <p className="od-empty">Loading…</p>;
  }

  return (
    <div className="od-root">
      <header className="od-top">
        <div>
          <h1>HomeDesigner · owner dashboard</h1>
          {result?.kind === 'ok' && <p className="od-sub">Usage live as of {when(result.dashboard.generatedAt)}</p>}
        </div>
        <div className="od-top-actions">
          {result?.kind === 'ok' && (
            <button type="button" className="od-btn od-btn-quiet" onClick={() => void refresh()} disabled={loading}>
              {loading ? 'Refreshing…' : 'Refresh'}
            </button>
          )}
          {account && <span className="od-account">{account.email}</span>}
        </div>
      </header>
      {body}
    </div>
  );
}

export function OwnerDashboardContent({ dashboard }: { dashboard: Dashboard }) {
  const t = dashboard.telemetry;
  const snap = dashboard.snapshot?.data ?? null;
  const asOf = dashboard.snapshot?.asOf ?? null;
  const today = t.dailyActive[t.dailyActive.length - 1];
  const yesterday = t.dailyActive[t.dailyActive.length - 2];
  const newWeek = PLATFORMS.map((p) => sumLast(t.dailyFirstOpens, 7, (d) => d[p]));
  const adsWeek = sumLast(t.dailyFirstOpens, 7, (d) => d.googleAds ?? 0);
  const sales = salesByDay(snap);
  const salesWeek = salesTotals(sales, shiftDate(t.window.to, -6));
  const ads = sourceData(snap?.ads);
  const adsDays = ads?.days ?? [];
  const spendWeek = sumLast(adsDays, 7, (d) => d.cost);
  const installsWeek = sumLast(adsDays, 7, (d) => d.conversions);
  const stale = asOf != null && hoursAgo(asOf) > 12;

  return (
    <main className="od-main">
      <div className="od-tiles">
        <Tile label="Active users today" value={n(total(today))}
          sub={`${PLATFORMS.map((p) => `${PLATFORM_LABEL[p]} ${today[p]}`).join(' · ')}${yesterday ? ` — yesterday ${total(yesterday)}` : ''}`} />
        <Tile label="New users, last 7 days" value={n(newWeek.reduce((a, b) => a + b, 0))}
          sub={`${PLATFORMS.map((p, i) => `${PLATFORM_LABEL[p]} ${newWeek[i]}`).join(' · ')}${adsWeek ? ` · ${adsWeek} from Google Ads` : ''}`} />
        <Tile label="Sales, last 7 days" value={snap ? n(salesWeek.count) : '–'}
          sub={snap ? formatMoney(salesWeek.money) : 'Waiting for the first upload from the PC'} />
        <Tile label="Google Ads, last 7 days" value={ads ? formatMoney({ [ads.currency]: spendWeek }) : '–'}
          sub={ads ? `${Math.round(installsWeek)} installs${installsWeek >= 1 ? ` · ${formatMoney({ [ads.currency]: spendWeek / installsWeek })} each` : ''}` : 'Not in the snapshot yet'} />
      </div>

      <AskBox />

      <p className={stale ? 'od-warn' : 'od-note'}>
        {asOf
          ? `Sales, store and ad numbers were uploaded from the PC ${when(asOf)}${stale ? ': over 12 hours ago, so the PC upload may have stopped.' : '.'}`
          : 'Sales, store and ad numbers appear after the first upload from the PC.'}
      </p>

      <StackedBars title="Active users per day" days={t.dailyActive}
        note="People who opened the app that day (each device counted once). Days are UTC." />
      <StackedBars title="New users per day" days={t.dailyFirstOpens}
        note="First opens. Android installs that came from the website's links count as Android." />
      <Sales snapshot={snap} />
      <Ads snapshot={snap} />
      <PlayStore snapshot={snap} />
      <Funnel t={t} />
    </main>
  );
}
