// Shared pieces of the owner dashboard: number and date formats, the charts and
// the small building blocks its tabs are made of.
//
// Charts are hand-drawn SVG at the container's real width (labels stay 10-11px
// on a phone too), each with a hover readout and a table view. Colour: the
// three platform colours for the platform charts (owner.css), one neutral ink
// for every single-series chart, and the app's status tokens (ok / warn /
// danger) only for state, always next to an icon and a word.
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { PLATFORMS, PLATFORM_LABEL, sourceError, total } from './ownerData';
import type { AttentionLevel, DayCounts, Platform } from './ownerData';

// Days in the data are UTC days, so they are written as UTC days wherever the page is opened.
const DATE_FMT = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });
const TIME_FMT = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export const shortDate = (iso: string) => DATE_FMT.format(new Date(`${iso}T00:00:00Z`));
export const when = (iso: string) => TIME_FMT.format(new Date(iso));
export const n = (value: number | null | undefined) => (value == null ? '–' : value.toLocaleString());

/** The drawing width of a chart follows its box. `redraw` re-attaches after the box was swapped for the table. */
function useBoxWidth(redraw: unknown) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(280, Math.round(entry.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [redraw]);
  return { box, width };
}

/** Axis values from 0 to at least `max` in about four round steps. `whole` keeps counts on whole numbers. */
export function niceTicks(max: number, whole = true): number[] {
  if (!(max > 0)) return [0, 1];
  const raw = max / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  let step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag;
  if (whole) step = Math.max(1, Math.round(step));
  const count = Math.max(1, Math.ceil(max / step - 1e-9));
  return Array.from({ length: count + 1 }, (_, i) => i * step);
}

/** A bar with rounded top corners only, anchored flat on its base. */
function roundTop(x: number, y: number, w: number, h: number, r: number): string {
  const rr = Math.min(r, w / 2, h);
  return `M${x},${y + h} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + w - rr} Q${x + w},${y} ${x + w},${y + rr} V${y + h} Z`;
}

/** Keeps a hover readout inside its card near the left and right edges. */
const tipLeft = (x: number, width: number) => ({ left: `clamp(76px, ${((x / width) * 100).toFixed(2)}%, calc(100% - 76px))` });

// ---- Stacked bars (14 days, three platforms) --------------------------------

export function StackedBars({ title, days, note }: { title: string; days: DayCounts[]; note?: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const { box, width } = useBoxWidth(table);
  const ticks = niceTicks(Math.max(1, ...days.map(total)));
  const top = ticks[ticks.length - 1];
  const W = width;
  const H = 190;
  const PAD_L = 34;
  const PAD_B = 22;
  const plotW = W - PAD_L - 6;
  const plotH = H - PAD_B - 8;
  const slot = plotW / Math.max(1, days.length);
  const barW = Math.max(6, Math.min(28, slot - 8));
  const labelEvery = slot >= 44 ? 1 : slot >= 24 ? 2 : 3;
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
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}, last ${days.length} days.${last ? ` Today ${total(last)}.` : ''}`}>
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
            <div className="od-tip" style={tipLeft(PAD_L + (hover ?? 0) * slot + slot / 2, W)}>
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

// ---- One series over days (bars or a line), with an optional line to judge it against ----

export interface SeriesPoint {
  date: string;
  /** null = no figure for that day. */
  value: number | null;
  /** Not final yet: drawn lighter and said so in the readout and the table. */
  soft?: boolean;
  /** A second line for the hover readout and the table. */
  extra?: string;
}

interface SeriesChartProps {
  title: string;
  points: SeriesPoint[];
  kind?: 'bars' | 'line';
  /** How a value is written in the readout, the table and on the axis. */
  format?: (value: number) => string;
  /** Counts stay on whole axis steps; rates do not. */
  whole?: boolean;
  /** A line drawn across the chart, with its own label (a limit or a target). */
  limit?: { value: number; label: string };
  valueLabel?: string;
  extraLabel?: string;
  softLabel?: string;
  note?: ReactNode;
}

export function SeriesChart({
  title, points, kind = 'bars', format = n, whole = true, limit, valueLabel = 'Value', extraLabel = 'Also', softLabel = 'not final yet', note,
}: SeriesChartProps) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const { box, width } = useBoxWidth(table);
  const ticks = niceTicks(Math.max(0, limit?.value ?? 0, ...points.map((p) => p.value ?? 0)), whole);
  const top = ticks[ticks.length - 1] || 1;
  const W = width;
  const H = 170;
  const PAD_L = 46;
  const PAD_R = 8;
  const PAD_T = 12;
  const PAD_B = 22;
  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;
  const slot = plotW / Math.max(1, points.length);
  const barW = Math.max(3, Math.min(26, slot - Math.max(2, slot * 0.3)));
  const labelEvery = Math.max(1, Math.ceil(46 / slot));
  const xMid = (i: number) => PAD_L + i * slot + slot / 2;
  const yy = (v: number) => PAD_T + plotH - (v / top) * plotH;
  const shown = hover == null ? null : points[hover];
  const known = points.filter((p) => p.value != null);
  const newest = known[known.length - 1];
  const hasSoft = points.some((p) => p.soft);
  const hasExtra = points.some((p) => p.extra);
  // One path per unbroken run of days that have a figure.
  let path = '';
  let pen = false;
  points.forEach((p, i) => {
    if (p.value == null) { pen = false; return; }
    path += `${pen ? 'L' : 'M'}${xMid(i).toFixed(1)},${yy(p.value).toFixed(1)} `;
    pen = true;
  });
  const newestIndex = newest ? points.lastIndexOf(newest) : -1;

  return (
    <section className="od-card">
      <header className="od-card-head">
        <h2>{title}</h2>
        {points.length > 0 && (
          <button type="button" className="od-link" onClick={() => setTable((v) => !v)}>
            {table ? 'Show chart' : 'Show table'}
          </button>
        )}
      </header>
      {points.length === 0 ? <p className="od-note">Nothing to draw yet.</p> : table ? (
        <table className="od-table">
          <thead><tr><th>Day</th><th>{valueLabel}</th>{hasExtra && <th>{extraLabel}</th>}</tr></thead>
          <tbody>
            {[...points].reverse().map((p) => (
              <tr key={p.date}>
                <td>{shortDate(p.date)}</td>
                <td>{p.value == null ? '–' : format(p.value)}{p.soft ? ` (${softLabel})` : ''}</td>
                {hasExtra && <td>{p.extra ?? ''}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="od-chart" ref={box}>
          <svg viewBox={`0 0 ${W} ${H}`} role="img"
            aria-label={`${title}.${newest?.value != null ? ` Newest: ${format(newest.value)} on ${shortDate(newest.date)}.` : ''}${limit ? ` ${limit.label}.` : ''}`}>
            {ticks.map((v) => (
              <g key={v}>
                <line className="od-grid" x1={PAD_L} x2={W - PAD_R} y1={yy(v)} y2={yy(v)} />
                <text className="od-axis" x={PAD_L - 6} y={yy(v) + 4} textAnchor="end">{format(v)}</text>
              </g>
            ))}
            {kind === 'bars' && points.map((p, i) => p.value != null && p.value > 0 && (
              <path key={p.date} className={p.soft ? 'od-f-one od-f-soft' : 'od-f-one'} opacity={hover == null || hover === i ? 1 : 0.45}
                d={roundTop(xMid(i) - barW / 2, yy(p.value), barW, yy(0) - yy(p.value), 4)} />
            ))}
            {kind === 'line' && path && <path className="od-line" d={path.trim()} />}
            {kind === 'line' && newest?.value != null && newestIndex >= 0 && (
              <circle className="od-dot" cx={xMid(newestIndex)} cy={yy(newest.value)} r={4} />
            )}
            {kind === 'line' && shown?.value != null && hover != null && (
              <>
                <line className="od-cross" x1={xMid(hover)} x2={xMid(hover)} y1={PAD_T} y2={PAD_T + plotH} />
                <circle className="od-dot" cx={xMid(hover)} cy={yy(shown.value)} r={4} />
              </>
            )}
            {limit && (
              <>
                <line className="od-limit" x1={PAD_L} x2={W - PAD_R} y1={yy(limit.value)} y2={yy(limit.value)} />
                <text className="od-limit-label" x={W - PAD_R} y={yy(limit.value) - 5} textAnchor="end">{limit.label}</text>
              </>
            )}
            {points.map((p, i) => (
              <g key={p.date}>
                {(points.length - 1 - i) % labelEvery === 0 && (
                  <text className="od-axis" x={xMid(i)} y={H - 6} textAnchor="middle">{shortDate(p.date)}</text>
                )}
                <rect
                  className="od-hit" x={PAD_L + i * slot} y={0} width={slot} height={H - PAD_B}
                  onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onClick={() => setHover(i)}
                  onFocus={() => setHover(i)} onBlur={() => setHover(null)} tabIndex={0}
                  aria-label={`${shortDate(p.date)}: ${p.value == null ? 'no figure' : format(p.value)}${p.soft ? `, ${softLabel}` : ''}${p.extra ? `, ${p.extra}` : ''}`}
                />
              </g>
            ))}
          </svg>
          {shown && hover != null && (
            <div className="od-tip" style={tipLeft(xMid(hover), W)}>
              <strong>{shortDate(shown.date)}</strong>
              <span>{valueLabel} <b>{shown.value == null ? '–' : format(shown.value)}</b></span>
              {shown.soft && <span>{softLabel}</span>}
              {shown.extra && <span>{shown.extra}</span>}
            </div>
          )}
        </div>
      )}
      {hasSoft && !table && <p className="od-note">Lighter bars: {softLabel}.</p>}
      {note && <p className="od-note">{note}</p>}
    </section>
  );
}

// ---- State: an icon and a word, never colour alone ------------------------------

const LEVEL_WORD: Record<AttentionLevel, string> = { bad: 'Problem', warn: 'Watch', info: 'Note', good: 'Fine' };

// Each state has its own shape (tick, triangle, octagon, i), so it reads without colour. The marks are holes (even-odd).
const STATE_ICON: Record<AttentionLevel, string> = {
  good: 'M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1ZM11.6 6.3l-4.2 4.6a.8.8 0 0 1-1.2 0L4.4 9a.8.8 0 1 1 1.2-1.1l1.2 1.3 3.6-4a.8.8 0 1 1 1.2 1.1Z',
  warn: 'M8.9 1.6a1 1 0 0 0-1.8 0L.9 13a1 1 0 0 0 .9 1.5h12.4a1 1 0 0 0 .9-1.5L8.9 1.6ZM7.2 6h1.6v4H7.2V6ZM8 12.6a.9.9 0 1 1 0-1.8.9.9 0 0 1 0 1.8Z',
  bad: 'M5.1 1 1 5.1v5.8L5.1 15h5.8l4.1-4.1V5.1L10.9 1H5.1ZM10.4 9.3 9.3 10.4 8 9.1 6.7 10.4 5.6 9.3 6.9 8 5.6 6.7 6.7 5.6 8 6.9 9.3 5.6 10.4 6.7 9.1 8l1.3 1.3Z',
  info: 'M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1ZM7.2 7.2h1.6v4.3H7.2V7.2ZM8 6.1a.9.9 0 1 1 0-1.8.9.9 0 0 1 0 1.8Z',
};

export function Chip({ level, children }: { level: AttentionLevel; children?: ReactNode }) {
  return (
    <span className={`od-state od-lv-${level}`}>
      <svg className="od-state-icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden><path fillRule="evenodd" d={STATE_ICON[level]} /></svg>
      {children ?? LEVEL_WORD[level]}
    </span>
  );
}

// ---- Pieces -----------------------------------------------------------------

export function Tile({ label, value, sub, chip }: { label: string; value: string; sub?: ReactNode; chip?: ReactNode }) {
  return (
    <div className="od-tile">
      <span className="od-tile-label">{label}</span>
      <span className="od-tile-value">{value}</span>
      {chip}
      {sub && <span className="od-tile-sub">{sub}</span>}
    </div>
  );
}

export function SourceNote({ name, source }: { name: string; source: unknown }) {
  const error = sourceError(source as never);
  if (error) return <p className="od-warn">{name}: could not be read on the PC ({error}).</p>;
  if (source == null) return <p className="od-note">{name}: not in the PC's upload yet.</p>;
  return null;
}

export interface Column<T> { label: string; cell: (row: T) => ReactNode }

/** A table whose first column is text and whose other columns are numbers. */
export function DataTable<T>({ columns, rows, rowKey, empty = 'Nothing in this period.', compact, words }: {
  columns: Array<Column<T>>; rows: readonly T[]; rowKey: (row: T, index: number) => string; empty?: string; compact?: boolean;
  /** The first column is words, not a date: it may wrap on a narrow screen. */
  words?: boolean;
}) {
  if (rows.length === 0) return <p className="od-note">{empty}</p>;
  return (
    <table className={`od-table${compact ? ' od-compact' : ''}${words ? ' od-words' : ''}`}>
      <thead><tr>{columns.map((c) => <th key={c.label}>{c.label}</th>)}</tr></thead>
      <tbody>
        {rows.map((row, i) => (
          <tr key={rowKey(row, i)}>{columns.map((c) => <td key={c.label}>{c.cell(row)}</td>)}</tr>
        ))}
      </tbody>
    </table>
  );
}

/** A value against a line somebody drew: a bar from zero with a tick at the line. `level` says which side of the line it is on. */
export function Meter({ value, limit, format, limitLabel, level }: {
  value: number | null; limit: number; format: (value: number) => string; limitLabel: string; level: AttentionLevel;
}) {
  const max = Math.max(limit * 2, (value ?? 0) * 1.15);
  const at = (v: number) => Math.min(100, (v / max) * 100).toFixed(1);
  return (
    <div className="od-meter" role="img" aria-label={`${value == null ? 'No figure' : format(value)}. ${limitLabel} ${format(limit)}.`}>
      <div className="od-meter-track">
        {value != null && <div className={`od-meter-fill od-lv-${level}`} style={{ width: `${at(value)}%` }} />}
        <div className="od-meter-tick" style={{ left: `${at(limit)}%` }} />
      </div>
      <div className="od-meter-scale"><span style={{ left: `clamp(64px, ${at(limit)}%, calc(100% - 64px))` }}>{limitLabel} {format(limit)}</span></div>
    </div>
  );
}

/** Part of a whole, one row per step: the whole as a light bar, the part as a full one. */
export function ShareBars({ rows, wholeLabel, partLabel }: { rows: Array<{ label: string; whole: number; part: number }>; wholeLabel: string; partLabel: string }) {
  const max = Math.max(1, ...rows.map((r) => r.whole));
  return (
    <div className="od-share">
      <ul className="od-legend" aria-label="What the bars show">
        <li><span className="od-swatch od-s-one od-s-soft" aria-hidden />{wholeLabel}</li>
        <li><span className="od-swatch od-s-one" aria-hidden />{partLabel}</li>
      </ul>
      {rows.map((r) => (
        <div className="od-share-row" key={r.label}>
          <span className="od-share-label">{r.label}</span>
          <span className="od-share-bar" aria-hidden>
            <i className="od-share-whole" style={{ width: `${(r.whole / max) * 100}%` }} />
            <i className="od-share-part" style={{ width: `${(r.part / max) * 100}%` }} />
          </span>
          <span className="od-share-text">
            {n(r.whole)} {wholeLabel.toLowerCase()} · {n(r.part)} {partLabel.toLowerCase()}{r.whole > 0 ? ` (${Math.round((r.part / r.whole) * 100)}%)` : ''}
          </span>
        </div>
      ))}
    </div>
  );
}
