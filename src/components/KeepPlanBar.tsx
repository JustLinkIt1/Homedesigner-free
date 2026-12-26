import { useEffect, useRef, useState } from 'react';
import { Clock } from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { heldState, keepDate, keepPlanOn, openKeepWall, takeBackNotice, takeLockedNotice, useHeldPlans, useHeldState } from '../lib/keepPlan';
import { KEEP_PLAN_WORDS } from '../lib/keepPlanWords';
import { getActiveId } from '../lib/projects';
import { useDesign } from '../store/designStore';
import { useProStore } from '../store/proStore';
import Modal from './Modal';
import ProTag from './ProTag';

/** How the open project stands (lib/keepPlan.ts); null while it is not held. */
export function useOpenPlanHeld() {
  // Not reactive by itself, but another project's plan is loaded whenever it changes.
  return useHeldState(useDesign(() => getActiveId()));
}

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
  const held = useOpenPlanHeld();
  // Nothing else redraws this row when the 7 days end in an open plan.
  const [, redraw] = useState(0);
  const until = held?.state === 'free' ? held.until : null;
  useEffect(() => {
    if (until === null) return;
    const id = window.setTimeout(() => redraw((n) => n + 1), Math.max(0, until - Date.now()) + 1000);
    return () => window.clearTimeout(id);
  }, [until]);
  if (!held) return null;
  const free = held.state === 'free';
  const text = t(free ? KEEP_PLAN_WORDS.freeUntil : KEEP_PLAN_WORDS.ended).replace('{date}', keepDate(held.until));
  return (
    <div className="keep-bar" role="status">
      <Clock className="icon" />
      <p>
        <b>{t(KEEP_PLAN_WORDS.notKept)}</b> · {free ? `${text}.` : text}
        {free && <span className="keep-bar-more"> {t(KEEP_PLAN_WORDS.thenLocked)}</span>}
      </p>
      <button onClick={() => openKeepWall(free ? 'keepPlan:bar' : 'keepPlan:locked')}>{t(KEEP_PLAN_WORDS.keep)}</button>
    </div>
  );
}

/** The line on a project's card: until when it is free, or Pro needed to open it. */
export function KeepPlanNote({ id }: { id: string }) {
  const t = useI18n();
  const held = useHeldState(id);
  if (!held) return null;
  return held.state === 'locked' ? (
    <span className="hs-cap keep-note is-locked">{t(KEEP_PLAN_WORDS.locked)}</span>
  ) : (
    <span className="hs-cap keep-note">{t(KEEP_PLAN_WORDS.freeUntil).replace('{date}', keepDate(held.until))}</span>
  );
}

/** On that card's Continue button, once opening it opens the Pro screen. */
export function HeldProTag({ id }: { id: string }) {
  return useHeldState(id)?.state === 'locked' ? <ProTag /> : null;
}

/** In the editor: "Your plan is still here", once per visit. `wait`: something else is in front. */
export function KeepPlanBack({ wait }: { wait: boolean }) {
  return keepPlanOn() ? <Back wait={wait} /> : null;
}

function Back({ wait }: { wait: boolean }) {
  const t = useI18n();
  const id = useDesign(() => getActiveId());
  // Null until the account is read, so this asks again once we know.
  const free = useHeldState(id)?.state === 'free';
  const wall = useProStore((s) => s.upsellOpen);
  const [until, setUntil] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (wait || wall || !free) return;
    // Asking uses it up: a second run of this effect gets null and changes nothing.
    const back = takeBackNotice(id);
    if (back) { setUntil(back.until); setOpen(true); }
  }, [wait, wall, free, id]);
  const close = () => setOpen(false);
  return (
    <Modal open={open && free} onClose={close} className="confirm keep-dialog" labelledBy="keep-back-title">
      <>
        <h3 id="keep-back-title">{t(KEEP_PLAN_WORDS.backTitle)}</h3>
        <p>{until !== null && t(KEEP_PLAN_WORDS.backText).replace('{date}', keepDate(until))}</p>
        <div className="confirm-foot">
          <button className="btn" onClick={() => { close(); openKeepWall('keepPlan:bar'); }}>{t(KEEP_PLAN_WORDS.backKeep)}</button>
          <button className="btn primary" data-autofocus="" onClick={close}>{t(KEEP_PLAN_WORDS.backStay)}</button>
        </div>
      </>
    </Modal>
  );
}

/** On the home screen: "Your plan is locked, not lost", once per plan. */
export function KeepPlanLocked() {
  return keepPlanOn() ? <Locked /> : null;
}

function Locked() {
  const t = useI18n();
  const untold = useHeldPlans((s) => Object.keys(s.held).find((id) => !s.held[id].told && heldState(s.held[id])?.state === 'locked'));
  // Null until the account is read, so this asks again once we know.
  const ready = useHeldState(untold)?.state === 'locked';
  const wall = useProStore((s) => s.upsellOpen);
  // One per visit to this screen, also where React runs effects twice (dev).
  const taken = useRef(false);
  const [until, setUntil] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!ready || wall || taken.current) return;
    const plan = takeLockedNotice();
    if (!plan) return;
    taken.current = true;
    setUntil(plan.until);
    setOpen(true);
  }, [ready, wall]);
  const close = () => setOpen(false);
  return (
    <Modal open={open} onClose={close} className="confirm keep-dialog" labelledBy="keep-locked-title">
      <>
        <h3 id="keep-locked-title">{t(KEEP_PLAN_WORDS.lockedTitle)}</h3>
        <p>{until !== null && t(KEEP_PLAN_WORDS.lockedText).replace('{date}', keepDate(until))}</p>
        <div className="confirm-foot">
          <button className="btn" onClick={close}>{t(KEEP_PLAN_WORDS.close)}</button>
          <button className="btn primary" data-autofocus="" onClick={() => { close(); openKeepWall('keepPlan:locked'); }}>{t(KEEP_PLAN_WORDS.lockedOpen)}</button>
        </div>
      </>
    </Modal>
  );
}
