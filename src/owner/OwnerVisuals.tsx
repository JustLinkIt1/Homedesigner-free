// The pictures of the owner dashboard beyond plain bar charts: tiles with a
// trend, funnels, ranked bars, the week as a heat map, gains against losses,
// and the mark that says how old a number is.
//
// Every picture has its numbers in text beside it or in a table one tap away,
// so nothing depends on colour or on hovering.
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { PLATFORMS, PLATFORM_LABEL, agoText, compare, freshness, localWeek } from './ownerData';
import type { Dashboard, FreshItem, PerPlatform } from './ownerData';
import { Chip, n, niceTicks, roundBar, shortDate, tipLeft, useBoxWidth, when } from './OwnerCharts';

/** The time now, moving on its own, so that "3 minutes ago" stays true while the page is open. */
export function useNow(everyMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
  return now;
}

// ---- How old a number is ----------------------------------------------------------

const FRESH_ICON = {
  live: 'M8 4.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z',
  old: 'M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1Zm0 1.6a5.4 5.4 0 1 1 0 10.8A5.4 5.4 0 0 1 8 2.6ZM7.2 4.4h1.5v3.3l2.2 1.3-.8 1.3-2.9-1.8V4.4Z',
};

/** "Live", or when the figure is from. `day` is for reports that count whole days. */
export function Fresh({ live, at, day, late }: { live?: boolean; at?: string | null; day?: string | null; late?: boolean }) {
  const now = useNow();
  if (!live && !at && !day) return null;
  return (
    <span className={`od-fresh${live ? ' od-fresh-live' : late ? ' od-fresh-late' : ''}`}>
      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden><path fillRule="evenodd" d={live ? FRESH_ICON.live : FRESH_ICON.old} /></svg>
      {live ? 'Live' : day ? `Up to ${shortDate(day)}` : `From ${when(at as string)}, ${agoText(at as string, now)}`}
    </span>
  );
}

export function FreshnessCard({ dashboard }: { dashboard: Dashboard }) {
  const now = useNow();
  const items = freshness(dashboard, now);
  const age = (item: FreshItem) => {
    if (item.failed) return 'could not be read at the last upload';
    if (item.live) return `live, read ${agoText(dashboard.generatedAt, now)}`;
    const parts: string[] = [];
    if (item.day) parts.push(`counted up to ${shortDate(item.day)}`);
    if (item.at) parts.push(`fetched ${when(item.at)}, ${agoText(item.at, now)}`);
    return parts.join(' · ') || 'not here yet';
  };
  return (
    <section className="od-card">
      <header className="od-card-head"><h2>How fresh each number is</h2></header>
      <ul className="od-ages">
        {items.map((item) => (
          <li key={item.what}>
            <Chip level={item.failed || item.late ? 'warn' : item.live ? 'good' : 'info'}>{item.failed ? 'Failed' : item.live ? 'Live' : item.late ? 'Late' : 'From PC'}</Chip>
            <div><strong>{item.what}</strong><span>{age(item)}{item.why ? `. ${item.why}` : ''}</span></div>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---- A number, which way it is going, and its shape over the period -------------------

export function Spark({ values }: { values: readonly number[] }) {
  const max = Math.max(1, ...values);
  return (
    <span className="od-spark" aria-hidden>
      {values.map((v, i) => <i key={i} style={{ height: v > 0 ? `${Math.max(8, (v / max) * 100).toFixed(1)}%` : '2px' }} className={v > 0 ? undefined : 'od-spark-none'} />)}
    </span>
  );
}

export function Kpi({ label, value, now, before, beforeWord, spark, sub, fresh, onOpen, openLabel }: {
  label: string; value: string;
  /** The two figures to compare; leave `before` null when nothing was counted then. */
  now?: number | null; before?: number | null; beforeWord?: string;
  spark?: readonly number[]; sub?: ReactNode; fresh?: ReactNode; onOpen?: () => void; openLabel?: string;
}) {
  const change = now == null || before == null ? null : compare(now, before);
  return (
    <div className="od-tile od-kpi">
      <span className="od-tile-label">{label}</span>
      <span className="od-tile-value">{value}</span>
      {change && (
        <span className={`od-delta od-delta-${change.direction}`}>
          {change.direction !== 'same' && <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden><path d={change.direction === 'up' ? 'M5 1 9.5 9h-9Z' : 'M5 9 .5 1h9Z'} /></svg>}
          {change.text}{beforeWord ? ` ${beforeWord}` : ''}
        </span>
      )}
      {spark && spark.length > 1 && <Spark values={spark} />}
      {sub && <span className="od-tile-sub">{sub}</span>}
      <span className="od-tile-foot">
        {fresh}
        {onOpen && <button type="button" className="od-link" onClick={onOpen}>{openLabel ?? 'More'}</button>}
      </span>
    </div>
  );
}

// ---- Steps, each one a part of the one before ------------------------------------------

export function PlatformLegend() {
  return (
    <ul className="od-legend" aria-label="Platforms">
      {PLATFORMS.map((p) => <li key={p}><span className={`od-swatch od-s-${p}`} aria-hidden />{PLATFORM_LABEL[p]}</li>)}
    </ul>
  );
}

export interface FunnelStep { key: string; label: string; counts: PerPlatform<number>; /** Only the website reports this step. */ webOnly?: boolean }

/** One bar per step, split by platform. Percentages are of the first step (of the website's own first step where only the website reports). */
export function FunnelBars({ steps, share = true }: { steps: FunnelStep[]; share?: boolean }) {
  const sum = (c: PerPlatform<number>) => c.android + c.web + c.ios;
  const max = Math.max(1, ...steps.map((s) => sum(s.counts)));
  const first = steps[0]?.counts;
  return (
    <div className="od-funnel">
      <PlatformLegend />
      {steps.map((step, i) => {
        const all = sum(step.counts);
        const whole = first ? (step.webOnly ? first.web : sum(first)) : 0;
        const part = whole > 0 ? (all / whole) * 100 : null;
        const parts = PLATFORMS.filter((p) => step.counts[p] > 0);
        return (
          <div className="od-funnel-row" key={step.key}>
            <div className="od-row-top">
              <span>{step.label}{step.webOnly ? ' (website)' : ''}</span>
              <span><b>{n(all)}</b>{share && i > 0 && part != null ? ` · ${part.toFixed(part > 0 && part < 10 ? 1 : 0)}%` : ''}</span>
            </div>
            {all > 0 && <div className="od-track" role="img" aria-label={`${step.label}: ${PLATFORMS.map((p) => `${PLATFORM_LABEL[p]} ${step.counts[p]}`).join(', ')}`} title={PLATFORMS.map((p) => `${PLATFORM_LABEL[p]} ${step.counts[p]}`).join(' · ')}>
              {parts.map((p) => <i key={p} className={`od-s-${p}`} style={{ width: `${(step.counts[p] / max) * 100}%` }} />)}
            </div>}
          </div>
        );
      })}
    </div>
  );
}

// ---- Ranked bars -------------------------------------------------------------------------

export interface BarRow { key: string; label: string; value: number; note?: string }

export function BarList({ rows, top = 8, empty = 'Nothing in this period.' }: { rows: BarRow[]; top?: number; empty?: string }) {
  const [all, setAll] = useState(false);
  const known = rows.filter((r) => r.value > 0);
  if (known.length === 0) return <p className="od-note od-flush">{empty}</p>;
  const max = Math.max(...known.map((r) => r.value));
  const shown = all ? known : known.slice(0, top);
  return (
    <div className="od-bars">
      {shown.map((row) => (
        <div className="od-bar-row" key={row.key}>
          <div className="od-row-top"><span>{row.label}</span><span><b>{n(row.value)}</b>{row.note ? ` · ${row.note}` : ''}</span></div>
          <div className="od-track"><i className="od-s-one" style={{ width: `${(row.value / max) * 100}%` }} /></div>
        </div>
      ))}
      {known.length > top && (
        <button type="button" className="od-link od-more" onClick={() => setAll((v) => !v)}>{all ? 'Show the top only' : `Show all ${known.length}`}</button>
      )}
    </div>
  );
}

/** A card that shows a picture, with the full table one tap away. */
export function PictureCard({ title, fresh, table, note, children }: { title: string; fresh?: ReactNode; table?: ReactNode; note?: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="od-card">
      <header className="od-card-head">
        <h2>{title}</h2>
        <span className="od-head-side">
          {fresh}
          {table && <button type="button" className="od-link" onClick={() => setOpen((v) => !v)}>{open ? 'Show chart' : 'Show table'}</button>}
        </span>
      </header>
      {open && table ? table : children}
      {note && <p className="od-note">{note}</p>}
    </section>
  );
}

// ---- When people use the app: a week of hours ----------------------------------------------

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const hourText = (hour: number) => `${String(hour).padStart(2, '0')}:00`;

export function HeatWeek({ hoursOfWeek }: { hoursOfWeek: readonly number[] }) {
  const [picked, setPicked] = useState<[number, number] | null>(null);
  const week = localWeek(hoursOfWeek, -new Date().getTimezoneOffset());
  const max = Math.max(...week.flat());
  if (!(max > 0)) return null;
  let busiest: [number, number] = [0, 0];
  week.forEach((row, d) => row.forEach((v, h) => { if (v > week[busiest[0]][busiest[1]]) busiest = [d, h]; }));
  const [day, hour] = picked ?? busiest;
  // Four weeks are added up, so a quarter of it is a usual week.
  const usual = week[day][hour] / 4;
  return (
    <section className="od-card">
      <header className="od-card-head"><h2>When people use HomeDesigner</h2><Fresh live /></header>
      <p className="od-heat-read" aria-live="polite">
        {picked ? '' : 'Busiest: '}<b>{WEEKDAYS[day]} {hourText(hour)}</b>, about {usual >= 10 ? Math.round(usual) : usual.toFixed(1)} people in that hour
      </p>
      <div className="od-heat" role="img" aria-label={`Busiest hour: ${WEEKDAYS[busiest[0]]} ${hourText(busiest[1])}`} onMouseLeave={() => setPicked(null)}>
        {week.map((row, d) => (
          <div className="od-heat-row" key={WEEKDAYS[d]}>
            <span>{WEEKDAYS[d].slice(0, 3)}</span>
            {row.map((v, h) => (
              <i key={h} className={`od-h${v <= 0 ? 0 : Math.min(5, Math.ceil((v / max) * 5))}${picked && picked[0] === d && picked[1] === h ? ' od-heat-on' : ''}`}
                onMouseEnter={() => setPicked([d, h])} onClick={() => setPicked([d, h])} />
            ))}
          </div>
        ))}
        <div className="od-heat-row od-heat-hours" aria-hidden><span />{Array.from({ length: 24 }, (_, h) => <em key={h}>{h % 6 === 0 ? h : ''}</em>)}</div>
      </div>
      <div className="od-heat-key" aria-hidden>Quiet {[0, 1, 2, 3, 4, 5].map((k) => <i key={k} className={`od-h${k}`} />)} Busy</div>
      <p className="od-note">The last 28 full days added up, in your own time zone. Tap an hour to read it. Always 28 days, whatever period is chosen above.</p>
    </section>
  );
}

// ---- Gains above the line, losses below ------------------------------------------------------

export interface UpDownDay { date: string; up: number; down: number }

export function UpDownBars({ days, upLabel, downLabel }: { days: UpDownDay[]; upLabel: string; downLabel: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const { box, width: W } = useBoxWidth(null);
  if (days.length === 0) return <p className="od-note od-flush">No days to draw yet.</p>;
  const ticks = niceTicks(Math.max(1, ...days.map((d) => Math.max(d.up, d.down))));
  const top = ticks[ticks.length - 1];
  const half = 74;
  const H = half * 2 + 34;
  const PAD_L = 38;
  const mid = 8 + half;
  const slot = (W - PAD_L - 6) / days.length;
  const barW = Math.max(3, Math.min(22, slot - Math.max(2, slot * 0.3)));
  const labelEvery = Math.max(1, Math.ceil(46 / slot));
  const h = (v: number) => (v / top) * half;
  const shown = hover == null ? null : days[hover];
  return (
    <>
      <ul className="od-legend" aria-label="What the bars show">
        <li><span className="od-swatch od-s-up" aria-hidden />{upLabel} (up)</li>
        <li><span className="od-swatch od-s-down" aria-hidden />{downLabel} (down)</li>
      </ul>
      <div className="od-chart" ref={box}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${upLabel} against ${downLabel} per day`}>
          {[top, 0, -top].map((v) => (
            <g key={v}>
              <line className="od-grid" x1={PAD_L} x2={W - 6} y1={mid - h(v)} y2={mid - h(v)} />
              <text className="od-axis" x={PAD_L - 6} y={mid - h(v) + 4} textAnchor="end">{n(Math.abs(v))}</text>
            </g>
          ))}
          {days.map((d, i) => {
            const x = PAD_L + i * slot + (slot - barW) / 2;
            return (
              <g key={d.date} opacity={hover == null || hover === i ? 1 : 0.45}>
                {d.up > 0 && <path className="od-f-up" d={roundBar(x, mid - 1 - h(d.up), barW, h(d.up), 4)} />}
                {d.down > 0 && <path className="od-f-down" d={roundBar(x, mid + 1, barW, h(d.down), 4, true)} />}
                {(days.length - 1 - i) % labelEvery === 0 && <text className="od-axis" x={x + barW / 2} y={H - 6} textAnchor="middle">{shortDate(d.date)}</text>}
                <rect className="od-hit" x={PAD_L + i * slot} y={0} width={slot} height={H - 20} tabIndex={0}
                  aria-label={`${shortDate(d.date)}: ${upLabel} ${d.up}, ${downLabel} ${d.down}`}
                  onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onClick={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} />
              </g>
            );
          })}
        </svg>
        {shown && hover != null && (
          <div className="od-tip" style={tipLeft(PAD_L + hover * slot + slot / 2, W)}>
            <strong>{shortDate(shown.date)}</strong>
            <span><i className="od-swatch od-s-up" aria-hidden />{upLabel} <b>{n(shown.up)}</b></span>
            <span><i className="od-swatch od-s-down" aria-hidden />{downLabel} <b>{n(shown.down)}</b></span>
          </div>
        )}
      </div>
    </>
  );
}
