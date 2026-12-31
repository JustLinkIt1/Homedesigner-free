import { useEffect, useRef, useState } from 'react';
import { Clock } from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { changesLeft, heldState, keepPlanOn, openKeepWall, takeLockedNotice, useHeldPlans, useHeldState } from '../lib/keepPlan';
import { KEEP_PLAN_WORDS } from '../lib/keepPlanWords';
import { getActiveId } from '../lib/projects';
import { useDesign } from '../store/designStore';
import { useAuthStore } from '../store/authStore';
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
  const left = useHeldPlans((s) => changesLeft(s.held[getActiveId() ?? '']));
  if (!useOpenPlanHeld()) return null;
  return (
    <div className="keep-bar" role="status">
      <Clock className="icon" />
      <p>
        <b>{left === null ? t(KEEP_PLAN_WORDS.notKept) : t(KEEP_PLAN_WORDS.left).replace('{n}', String(left))}</b>
        <span className="keep-bar-more"> · {t(KEEP_PLAN_WORDS.thenLocked)}</span>
      </p>
      <button onClick={() => openKeepWall('keepPlan:bar')}>{t(KEEP_PLAN_WORDS.keep)}</button>
    </div>
  );
}

/** The line on a project's card: not saved, or Pro needed to open it. */
export function KeepPlanNote({ id }: { id: string }) {
  const t = useI18n();
  const held = useHeldState(id);
  if (!held) return null;
  const locked = held.state === 'locked';
  return <span className={`hs-cap keep-note${locked ? ' is-locked' : ''}`}>{t(locked ? KEEP_PLAN_WORDS.locked : KEEP_PLAN_WORDS.notKept)}</span>;
}

/** On that card's Continue button, once opening it opens the Pro screen. */
export function HeldProTag({ id }: { id: string }) {
  return useHeldState(id)?.state === 'locked' ? <ProTag /> : null;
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
  const restore = useProStore((s) => s.restore);
  const { account, configured, signIn } = useAuthStore();
  // One per visit to this screen, also where React runs effects twice (dev).
  const taken = useRef(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!ready || wall || taken.current) return;
    if (!takeLockedNotice()) return;
    taken.current = true;
    setOpen(true);
  }, [ready, wall]);
  const close = () => setOpen(false);
  return (
    <Modal open={open} onClose={close} className="confirm keep-dialog" labelledBy="keep-locked-title">
      <>
        <h3 id="keep-locked-title">{t(KEEP_PLAN_WORDS.lockedTitle)}</h3>
        <p>{t(KEEP_PLAN_WORDS.lockedText)}</p>
        <div className="confirm-foot">
          <button className="btn" onClick={close}>{t(KEEP_PLAN_WORDS.close)}</button>
          <button className="btn primary" data-autofocus="" onClick={() => { close(); openKeepWall('keepPlan:locked'); }}>{t(KEEP_PLAN_WORDS.lockedOpen)}</button>
        </div>
        {/* A customer who is signed out must not be asked to buy again. */}
        <div className="keep-have-pro">
          {!account && configured
            ? <button onClick={() => { close(); void signIn(); }}>{t(KEEP_PLAN_WORDS.signIn)}</button>
            : <button onClick={() => { close(); void restore(); }}>{t(KEEP_PLAN_WORDS.restore)}</button>}
        </div>
      </>
    </Modal>
  );
}
