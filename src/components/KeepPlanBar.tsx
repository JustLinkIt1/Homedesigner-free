import { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { keepPlanOn, openKeepWall, useHeldState } from '../lib/keepPlan';
import { KEEP_PLAN_WORDS } from '../lib/keepPlanWords';
import { getActiveId } from '../lib/projects';
import { useDesign } from '../store/designStore';
import ProTag from './ProTag';

/**
 * The open project is an imported plan that is not kept yet (lib/keepPlan.ts):
 * one slim row under the toolbar. A row of the page rather than something
 * floating over the plan, so it can never cover a control.
 */
export default function KeepPlanBar() {
  return keepPlanOn() ? <Bar /> : null;
}

function Bar() {
  const t = useI18n();
  // Not reactive by itself, but another project's plan is loaded whenever it changes.
  const id = useDesign(() => getActiveId());
  const held = useHeldState(id);
  // Nothing else redraws this row when a day passes in an open plan.
  const [, redraw] = useState(0);
  const until = held?.state === 'free' ? held.until : null;
  const days = held?.daysLeft;
  useEffect(() => {
    if (until === null) return;
    const id = window.setTimeout(() => redraw((n) => n + 1), Math.max(0, until - Date.now()) % 86_400_000 + 1000);
    return () => window.clearTimeout(id);
  }, [until, days]);
  if (!held) return null;
  if (held.state === 'locked') {
    return (
      <div className="keep-bar" role="status">
        <Clock className="icon" />
        <p>{t(KEEP_PLAN_WORDS.barLocked)}</p>
        <button onClick={() => openKeepWall('keepPlan:locked')}>{t(KEEP_PLAN_WORDS.barButton)}</button>
      </div>
    );
  }
  return (
    <div className="keep-bar" role="status">
      <Clock className="icon" />
      <p>
        <b>{t(KEEP_PLAN_WORDS.notKept)}</b> · {daysText(held.daysLeft, t)}
        <span className="keep-bar-more"> · {t(KEEP_PLAN_WORDS.barText)}</span>
      </p>
      <button onClick={() => openKeepWall('keepPlan:bar')}>{t(KEEP_PLAN_WORDS.barButton)}</button>
    </div>
  );
}

function daysText(n: number, t: (en: string) => string): string {
  return n <= 1 ? t(KEEP_PLAN_WORDS.lastDay) : t(KEEP_PLAN_WORDS.daysLeft).replace('{n}', String(n));
}

/** The line on a project's card: not kept yet, or Pro needed to open it. */
export function KeepPlanNote({ id }: { id: string }) {
  const t = useI18n();
  const held = useHeldState(id);
  if (!held) return null;
  return held.state === 'locked' ? (
    <span className="hs-cap keep-note is-locked">{t(KEEP_PLAN_WORDS.locked)}</span>
  ) : (
    <span className="hs-cap keep-note"><b>{t(KEEP_PLAN_WORDS.notKept)}</b> · {daysText(held.daysLeft, t)}</span>
  );
}

/** On that card's Continue button, once opening it opens the Pro screen. */
export function HeldProTag({ id }: { id: string }) {
  return useHeldState(id)?.state === 'locked' ? <ProTag /> : null;
}
