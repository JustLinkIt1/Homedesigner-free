// "Try your plan free, keeping it needs Pro" (EXEC, 26 Dec 2026). Website only, and
// off unless the site is built with it (heldPlans.ts, KEEP_PLAN_MODE).
//
// When on, a plan imported from the person's own file into an empty project is
// "held": it is saved like any project, but it stays on this device and opens
// freely for 7 days. After that it needs Pro to be opened. It is never deleted by
// us. Getting Pro at any time keeps it for good. The Pro screen opens by itself
// once per plan: after 10 of the person's own changes ('edits'), or as soon as
// the plan is on the canvas ('shown').
//
// Never held: projects from before the import, own drawings, our sample PDF,
// templates, AI plans, anything on Android or iPhone, and anything while the
// person has Pro or we do not know yet whether they have.
import { Capacitor } from '@capacitor/core';
import { create } from 'zustand';
import { EDIT_GAP_MS, importEditsHeld, samePlanAsSaved, stepOf } from './importEdits';
import { HELD_KEY, HOLD_MS, KEEP_PLAN_MODE, readHeld, writeHeld, type HeldPlan } from './heldPlans';
import { isWebBillingConfigured, type ProTrigger } from './pro';
import { countOwnProjects, getActiveId, isEmptyDesign, isSample, listProjects, stampProjects } from './projects';
import { toast, useDraw } from './ui';
import { t } from './i18n';
import { KEEP_PLAN_WORDS } from './keepPlanWords';
import { planHooks } from '../store/designStore';
import { useAuthStore } from '../store/authStore';
import { useProStore } from '../store/proStore';

/** The Pro screen opens after this many own changes ('edits'). */
export const ASK_AFTER_EDITS = 10;
/** A moment to see the plan, and to finish a drag, before it opens. */
export const ASK_DELAY_MS = 1200;

/** Does this build ask at all? Never in the apps, nor where Pro cannot be bought. */
export const keepPlanOn = (): boolean =>
  KEEP_PLAN_MODE !== 'off' && !Capacitor.isNativePlatform() && isWebBillingConfigured();

/** Pro was on in this browser. A web session ends by itself, and a customer who
 *  comes back later is then signed out: that is "not known", not "no Pro". */
const PRO_SEEN_KEY = 'homedesigner.proSeen.v1';
const proSeen = (): boolean => { try { return localStorage.getItem(PRO_SEEN_KEY) === '1'; } catch { return false; } };

/** True only when we are sure: signed out where Pro was never on, or the account's
 *  purchases were read and there is no Pro. Not known yet, or not reachable,
 *  counts as Pro. */
export function surelyNotPro(): boolean {
  if (useProStore.getState().isPro) return false;
  const { account, ready, busy, purchasesLinked } = useAuthStore.getState();
  return ready && !busy && (account === null ? !proSeen() : purchasesLinked);
}

/** surelyNotPro(), followed by a screen. */
function useSurelyNotPro(): boolean {
  useProStore((s) => s.isPro);
  useAuthStore((s) => `${s.account !== null} ${s.ready} ${s.busy} ${s.purchasesLinked}`);
  return surelyNotPro();
}

/** The held plans, for the screens. Empty while the switch is off. */
export const useHeldPlans = create<{ held: Record<string, HeldPlan> }>(() => ({ held: keepPlanOn() ? readHeld() : {} }));

function change(next: (held: Record<string, HeldPlan>) => Record<string, HeldPlan>): boolean {
  // Read again first: another tab may have written.
  const held = next(readHeld());
  const ok = writeHeld(held);
  if (ok) useHeldPlans.setState({ held });
  return ok;
}

const without = (held: Record<string, HeldPlan>, id: string) => {
  const rest = { ...held };
  delete rest[id];
  return rest;
};

export interface HeldState {
  /** 'free': opens freely until `until`. 'locked': the 7 days are over, it needs Pro. */
  state: 'free' | 'locked';
  until: number;
  /** Whole days left, counting today: 7 on the first day, 1 on the last. */
  daysLeft: number;
}

/** How a project stands, or null when it is not held (kept, or never was). */
export function heldState(plan: HeldPlan | undefined, now = Date.now()): HeldState | null {
  if (!plan) return null;
  const until = plan.at + HOLD_MS;
  return { state: now < until ? 'free' : 'locked', until, daysLeft: Math.max(0, Math.ceil((until - now) / 86_400_000)) };
}

/** The same, for a screen: null for Pro, until we know, and for everyone while the switch is off. */
export function useHeldState(id: string | null | undefined): HeldState | null {
  const plan = useHeldPlans((s) => (id ? s.held[id] : undefined));
  const notPro = useSurelyNotPro();
  return notPro ? heldState(plan) : null;
}

/** Would a plan of their own, imported now, be held? The line before the import
 *  shows on exactly this. `design` is the plan on the canvas. */
export function wouldHoldImport(design: unknown): boolean {
  if (!keepPlanOn() || !surelyNotPro()) return false;
  const id = getActiveId();
  return !!id && (id in readHeld() || isEmptyDesign(design, { underlayOk: true }));
}

/** Follows the account, so the line appears once we know. */
export function useWouldHoldImport(design: unknown): boolean {
  useSurelyNotPro();
  return wouldHoldImport(design);
}

/** An own file's walls are on the canvas. `would`: wouldHoldImport() as it was
 *  before the import, which is what the person was told. */
export function noteImportToHold(would: boolean, sample: boolean): void {
  const id = getActiveId();
  if (!keepPlanOn() || !id) return;
  if (sample) { release(id); return; } // the held plan has made way for our sample
  if (!would || !surelyNotPro()) return;
  // Importing again into a held plan does not start its 7 days, or the count, again.
  if (!change((held) => (held[id] ? held : { ...held, [id]: { at: Date.now(), edits: 0, asked: false, told: false } }))) return;
  markVisit(id);
  if (KEEP_PLAN_MODE === 'shown') askSoon(id);
}

/** This project is no longer held: it is kept, or it is another plan now. */
function release(id: string): void {
  if (id in readHeld()) change((held) => without(held, id));
}

/** Pro: every held plan is kept, and may go to the account from now on. */
function keepAll(): void {
  const ids = Object.keys(readHeld());
  if (!ids.length) return;
  stampProjects(ids);
  change(() => ({}));
  toast.success(t(KEEP_PLAN_WORDS.kept));
  try { window.dispatchEvent(new CustomEvent('project-local-change')); } catch { /* tests */ }
}

export function openKeepWall(trigger: Extract<ProTrigger, `keepPlan:${string}`>): void {
  useProStore.getState().openUpsell('projects', trigger);
}

/** Is this plan locked for this person right now? */
export function isLockedPlan(id: string | null): boolean {
  return !!id && keepPlanOn() && surelyNotPro() && heldState(readHeld()[id])?.state === 'locked';
}

/** Does starting an own drawing (not an import) need Pro? One project is free, and
 *  a locked plan does not take that place. While off: as it always was. */
export function drawingNeedsPro(): boolean {
  const locked = keepPlanOn() ? listProjects().filter((p) => !isSample(p.id) && isLockedPlan(p.id)).length : 0;
  return countOwnProjects() - locked >= 1;
}

/** A plan was imported, or its return was greeted, in this visit (sessionStorage). */
const VISIT_KEY = 'hd.keepPlan.visit';
const visited = (): string[] => { try { return (sessionStorage.getItem(VISIT_KEY) ?? '').split(',').filter(Boolean); } catch { return []; } };
function markVisit(id: string): boolean {
  try { sessionStorage.setItem(VISIT_KEY, [...visited(), id].join()); return true; } catch { return false; }
}

/** "Your plan is still here": true once per visit, when a held plan from an earlier
 *  visit is opened again within its 7 days. Asking uses it up. */
export function takeBackNotice(id: string | null): HeldState | null {
  if (!id || !keepPlanOn() || !surelyNotPro() || visited().includes(id)) return null;
  const held = heldState(readHeld()[id]);
  return held?.state === 'free' && markVisit(id) ? held : null;
}

/** "Your plan is locked, not lost": a locked plan they have not been told about yet, once. */
export function takeLockedNotice(): { id: string; until: number } | null {
  if (!keepPlanOn() || !surelyNotPro()) return null;
  const known = new Set(listProjects().map((p) => p.id));
  const next = Object.entries(readHeld()).find(([id, p]) => known.has(id) && !p.told && heldState(p)?.state === 'locked');
  if (!next || !change((held) => (held[next[0]] ? { ...held, [next[0]]: { ...held[next[0]], told: true } } : held))) return null;
  return { id: next[0], until: next[1].at + HOLD_MS };
}

/** "2 January", in the person's language. */
export function keepDate(until: number): string {
  try {
    return new Intl.DateTimeFormat(document.documentElement.lang || undefined, { day: 'numeric', month: 'long' }).format(until);
  } catch {
    return new Date(until).toLocaleDateString();
  }
}

/** May this project be opened? If its 7 days are over, opens the Pro screen instead. */
export function mayOpenProject(id: string): boolean {
  if (!keepPlanOn() || !surelyNotPro()) return true;
  const plan = readHeld()[id];
  if (heldState(plan)?.state !== 'locked') {
    // The page was closed before the Pro screen could open: it still does, once.
    if (plan && isDue(plan)) askSoon(id);
    return true;
  }
  openKeepWall('keepPlan:locked');
  return false;
}

const isDue = (plan: HeldPlan): boolean => !plan.asked && (KEEP_PLAN_MODE === 'shown' || plan.edits >= ASK_AFTER_EDITS);

let asking: ReturnType<typeof setTimeout> | null = null;
/** Opens the Pro screen for this plan, once, a moment after the last change and
 *  when nothing else is going on. */
function askSoon(id: string): void {
  if (asking) clearTimeout(asking);
  asking = setTimeout(() => {
    asking = null;
    const plan = readHeld()[id];
    if (!plan || plan.asked || getActiveId() !== id || !surelyNotPro()) return;
    // Not in the editor any more: opening the plan again starts this again.
    if (!document.querySelector('.stage-wrap')) return;
    // A wall being drawn, or another window in front: a little later.
    const busy = useDraw.getState().active || useDraw.getState().calibrating || useProStore.getState().upsellOpen || document.hidden || !!document.querySelector('[aria-modal="true"]');
    if (busy) { askSoon(id); return; }
    if (!change((held) => (held[id] ? { ...held, [id]: { ...held[id], asked: true } } : held))) return;
    openKeepWall(KEEP_PLAN_MODE === 'shown' ? 'keepPlan:shown' : 'keepPlan:edits');
  }, ASK_DELAY_MS);
}

let lastEditAt = -Infinity;
let lastStep = '';
type Edited = typeof planHooks.edited;

/** Counts like import_edits does (importEdits.ts), but for every held plan and over visits. */
const edited: Edited = (prev, next) => {
  try {
    const id = getActiveId();
    const plan = id ? useHeldPlans.getState().held[id] : undefined;
    if (!id || !plan || importEditsHeld()) return;
    // The import was undone or cleared away and they draw it themselves: an own drawing.
    if (isEmptyDesign(prev, { underlayOk: true })) { release(id); return; }
    const step = stepOf(prev, next);
    if (!step) return;
    const now = Date.now();
    const same = (now - lastEditAt < EDIT_GAP_MS && now >= lastEditAt) || (step !== 'plan' && step === lastStep);
    lastEditAt = now;
    lastStep = step;
    if (!same && plan.edits < ASK_AFTER_EDITS) change((held) => (held[id] ? { ...held, [id]: { ...held[id], edits: held[id].edits + 1 } } : held));
    const saved = readHeld()[id];
    if (saved && isDue(saved)) askSoon(id);
  } catch { /* never in the way of an edit */ }
};

/** Call once at start-up, after initImportEdits(). Does nothing while off. */
export function initKeepPlan(): void {
  if (!keepPlanOn()) {
    // Switched off after a test: every plan is as free as it was before it.
    try { if (localStorage.getItem(HELD_KEY) !== null) localStorage.removeItem(HELD_KEY); } catch { /* no storage */ }
    return;
  }
  const before = { ...planHooks };
  planHooks.edited = (prev, next) => { before.edited(prev, next); edited(prev, next); };
  planHooks.replaced = (plan) => {
    before.replaced(plan);
    // A new, empty or other plan takes the held one's place in its project
    // ("delete and start new", a file opened over it): that one is not held.
    try {
      const id = getActiveId();
      if (id && id in readHeld() && !samePlanAsSaved(id, plan)) release(id);
    } catch { /* stays held */ }
  };
  const proNow = () => {
    const pro = useProStore.getState().isPro;
    const { account, ready, busy, purchasesLinked } = useAuthStore.getState();
    try {
      if (pro) localStorage.setItem(PRO_SEEN_KEY, '1');
      else if (account && ready && !busy && purchasesLinked) localStorage.removeItem(PRO_SEEN_KEY); // it has ended
    } catch { /* no storage */ }
    if (pro) keepAll();
  };
  proNow();
  useProStore.subscribe((state, prev) => { if (state.isPro !== prev.isPro) proNow(); });
  useAuthStore.subscribe(proNow);
  window.addEventListener('storage', (e) => { if (e.key === HELD_KEY || e.key === null) useHeldPlans.setState({ held: readHeld() }); });
  // Notes on projects that were deleted meanwhile.
  const ids = new Set(listProjects().map((p) => p.id));
  if (Object.keys(readHeld()).some((id) => !ids.has(id))) change((held) => Object.fromEntries(Object.entries(held).filter(([id]) => ids.has(id))));
}
