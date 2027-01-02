// "You can import your house and make changes, but you can't save without Pro" (the
// Boss, 26 Dec 2026). Website only, and off unless the site is built with it
// (heldPlans.ts, KEEP_PLAN_MODE).
//
// When on, a plan imported from the person's own file into an empty project is
// "held": it is written to this device like any project, and stays open for this
// visit. After that it needs Pro to be opened. The visit is this browser tab, also
// after a reload, a crash, Google sign-in or checkout, or coming back within 30
// minutes of the last change. It is never deleted by us. Getting Pro at any time
// keeps it for good. The Pro screen opens by itself once per plan: after 10 of the
// person's own changes ('edits'), or as soon as the plan is on the canvas ('shown').
//
// "The user can upload, make a few changes, then they can continue if they buy Pro"
// (the Boss, 30 Dec 2026): it asks after the changes, and an upload always opens, also
// beside a project of their own. That one is held from the start ('extra'). With 'edits'
// the changes are what is free: once they are used the plan locks, and Pro opens it again.
//
// Never held: projects from before the import, own drawings, our sample PDF,
// templates, AI plans, anything on Android or iPhone, and anything while the
// person has Pro or we do not know yet whether they have.
import { useState } from 'react';
import { create } from 'zustand';
import { EDIT_GAP_MS, importEditsHeld, samePlanAsSaved, stepOf } from './importEdits';
import { HELD_KEY, KEEP_PLAN_MODE, SAME_VISIT_MS, isCompetitionHome, noteKept, readHeld, writeHeld, type HeldPlan } from './heldPlans';
import { keepPlanOn } from './keepPlanOn';
import { getProProvider, type ProTrigger } from './pro';
import { countOwnProjects, deleteProject, getActiveId, isEmptyDesign, isSample, listProjects, readProject } from './projects';
import { drawBridge, toast, useDraw } from './ui';
import { t } from './i18n';
import { KEEP_PLAN_WORDS } from './keepPlanWords';
import { planHooks, useDesign } from '../store/designStore';
import { useAuthStore } from '../store/authStore';
import { useProStore } from '../store/proStore';
import { proSeen } from './proSeen';
import { sampleContentKey } from './sampleContent';

/** The Pro screen opens after this many own changes ('edits'). */
export const ASK_AFTER_EDITS = 10;
/** A moment to see the plan, and to finish a drag, before it opens. */
export const ASK_DELAY_MS = 1200;

export { keepPlanOn };

/** True only when we are sure: signed out where Pro was never on, or the account's
 *  purchases were read and there is no Pro. Not known yet, or not reachable,
 *  counts as Pro. So does a payment made here without an account ("pay first",
 *  webPurchase.ts) that RevenueCat could not be asked about. */
export function surelyNotPro(): boolean {
  if (useProStore.getState().isPro) return false;
  if (keepPlanOn() && getProProvider().ownPurchaseUnknown?.()) return false;
  const { account, ready, busy, purchasesLinked } = useAuthStore.getState();
  return ready && !busy && (account === null ? !proSeen() : purchasesLinked);
}

/** A card form was opened here a short while ago and its payment may just not be booked
 *  yet. Only for locking: until we know, a plan is not called locked and opens. A new
 *  import is held all the same. */
const maybeJustPaid = (): boolean => getProProvider().ownPurchasePending?.() === true;

/** surelyNotPro(), followed by a screen. */
export function useSurelyNotPro(): boolean {
  useProStore((s) => s.isPro);
  useAuthStore((s) => `${s.account !== null} ${s.ready} ${s.busy} ${s.purchasesLinked}`);
  return surelyNotPro();
}

/** Resolves once we know whether this person has Pro, after 10 s at the latest, and
 *  at once while the switch is off. For what would otherwise write over a locked plan. */
export function proKnown(): Promise<void> {
  const known = () => { const { ready, busy, account, purchasesLinked } = useAuthStore.getState(); return ready && !busy && (account === null || purchasesLinked); };
  if (!keepPlanOn() || useProStore.getState().isPro || known()) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => { clearTimeout(timer); stop(); resolve(); };
    const stop = useAuthStore.subscribe(() => { if (known()) done(); });
    const timer = setTimeout(done, 10_000);
  });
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

/** The plans opened in this visit, by when they were imported: a project file saved
 *  from a plan carries the same time, and so has the same rule. sessionStorage is
 *  exactly this tab, through reloads and trips to another site; `here` stands in
 *  where it is blocked. */
const VISIT_KEY = 'hd.keepPlan.visit';
const here = new Set<number>();
function inThisVisit(at: number): boolean {
  if (here.has(at)) return true;
  try { return (sessionStorage.getItem(VISIT_KEY) ?? '').split(',').includes(String(at)); } catch { return false; }
}
function markVisit(at: number): void {
  if (inThisVisit(at)) return;
  here.add(at);
  try { sessionStorage.setItem(VISIT_KEY, [sessionStorage.getItem(VISIT_KEY), at].filter(Boolean).join()); } catch { /* `here` has it */ }
}

export interface HeldState {
  /** 'free': open in this visit. 'locked': that visit is over, or the free changes are
   *  used: it needs Pro. */
  state: 'free' | 'locked';
}

/** The free changes are used, and the Pro screen has said so. */
const usedUp = (plan: HeldPlan): boolean => KEEP_PLAN_MODE === 'edits' && plan.asked && plan.edits >= ASK_AFTER_EDITS;

/** How many changes are still free, or null where they are not counted. */
export const changesLeft = (plan: HeldPlan | undefined): number | null =>
  plan && KEEP_PLAN_MODE === 'edits' ? Math.max(0, ASK_AFTER_EDITS - plan.edits) : null;

/** How a project stands, or null when it is not held (kept, or never was). */
export function heldState(plan: HeldPlan | undefined, now = Date.now()): HeldState | null {
  if (!plan) return null;
  if (usedUp(plan)) return { state: 'locked' };
  // A clock set back is no reason to keep it open.
  const recent = now >= plan.last && now - plan.last < SAME_VISIT_MS;
  return { state: recent || inThisVisit(plan.at) ? 'free' : 'locked' };
}

/** The same, for a screen: null for Pro, until we know, and for everyone while the switch is off. */
export function useHeldState(id: string | null | undefined): HeldState | null {
  const plan = useHeldPlans((s) => (id ? s.held[id] : undefined));
  const notPro = useSurelyNotPro();
  const state = notPro ? heldState(plan) : null;
  return state?.state === 'locked' && maybeJustPaid() ? null : state;
}

/** Projects that hold only what we put in them (our sample PDF, "Start with a room"), with what that was. */
const SAMPLE_PLANS_KEY = 'homedesigner.keepPlan.samples.v1';
type Design = Parameters<typeof sampleContentKey>[0];
function samplePlans(): Record<string, string> {
  try {
    const stored = JSON.parse(localStorage.getItem(SAMPLE_PLANS_KEY) ?? '{}') as unknown;
    return stored && typeof stored === 'object' && !Array.isArray(stored) ? (stored as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function noteAsItCame(id: string, key = sampleContentKey(useDesign.getState())): void {
  try { localStorage.setItem(SAMPLE_PLANS_KEY, JSON.stringify({ ...samplePlans(), [id]: key })); } catch { /* then it counts as their own */ }
}

/** Is this project's content exactly what we had put in it? */
function asItCame(id: string, design: unknown): boolean {
  const key = samplePlans()[id];
  return key !== undefined && key === sampleContentKey(design as Design);
}

/** "Start with a room" has just put its room in the active project. */
export function noteStarterRoom(): void {
  const id = getActiveId();
  if (id && keepPlanOn()) noteAsItCame(id);
}

/** Is there nothing of the person's own in this project: empty, our sample as it
 *  came (the sample PDF or a template), or the untouched "Start with a room"? Then an import into it is a new plan. */
function nothingOwn(id: string, design: unknown): boolean {
  return isEmptyDesign(design, { underlayOk: true }) || (isSample(id) && !isCompetitionHome(id)) || asItCame(id, design);
}

/** What was in the project before the import, to know it again after an undo. */
let beforeImport: { id: string; key: string } | null = null;
function noteBefore(id: string, design: unknown): void {
  beforeImport = id in readHeld() ? null : { id, key: sampleContentKey(design as Design) };
}

/** The walls of an import follow later (lib/traceLater.ts): an undo of them comes back to
 *  what is there now, with what was added to the picture meanwhile. */
export function noteBeforeTrace(design: unknown): void {
  const id = getActiveId();
  if (id && keepPlanOn()) noteBefore(id, design);
}

/** Would a plan of their own, imported now, be held? `design` is the plan on the canvas. */
export function wouldHoldImport(design: unknown): boolean {
  const id = getActiveId();
  if (!keepPlanOn() || !surelyNotPro() || !id) return false;
  noteBefore(id, design);
  return id in readHeld() || nothingOwn(id, design);
}

/** The same for the import window: the line before the import shows on exactly this.
 *  What was in the project is read as the window opens (choosing a file already
 *  puts its picture in); the account may become known later. */
export function useWouldHoldImport(design: unknown): boolean {
  const notPro = useSurelyNotPro();
  const [target] = useState(() => {
    const id = getActiveId();
    if (!keepPlanOn() || !id) return false;
    noteBefore(id, design);
    return id in readHeld() || nothingOwn(id, design);
  });
  return target && notPro;
}

/** For a project file: when the plan in this project was imported, or undefined. */
export function heldSince(id: string | null): number | undefined {
  return id && keepPlanOn() && !useProStore.getState().isPro ? readHeld()[id]?.at : undefined;
}

/** Is this file a plan from a visit that is over, for this person? It is not while
 *  that plan is open in the list. */
export function isLockedFile(since: number | undefined): boolean {
  if (since === undefined || !keepPlanOn() || !surelyNotPro() || inThisVisit(since) || maybeJustPaid()) return false;
  return !Object.values(readHeld()).some((p) => p.at === since && heldState(p)?.state === 'free');
}

/** The project that is this locked file's plan, if it is still in the list. */
export function lockedCopyOf(since: number | undefined): string | null {
  const known = new Set(listProjects().map((p) => p.id));
  return Object.entries(readHeld()).find(([id, p]) => p.at === since && known.has(id))?.[0] ?? null;
}

/** A project file was opened into the active project. With an import date in it, it
 *  is that held plan again; without one it is free, as ever. */
export function noteOpenedFile(since: number | undefined): void {
  const id = getActiveId();
  if (since === undefined || !id || !keepPlanOn() || useProStore.getState().isPro) return;
  const at = Math.min(since, Date.now());
  change((held) => {
    // The same plan may still be in the list: what it was asked and told counts here too.
    const same = held[id]?.at === at ? held[id] : Object.values(held).find((p) => p.at === at);
    const plan = { edits: 0, asked: false, told: false, last: 0, ...same, at };
    // From another visit it meets the lock right now: no second message about it.
    return { ...held, [id]: { ...plan, told: plan.told || heldState(plan)?.state === 'locked' } };
  });
  if (heldState(readHeld()[id])?.state === 'free') markVisit(at);
}

/** An own file's walls are on the canvas. `would`: wouldHoldImport() as it was
 *  before the import, which is what the person was told. */
export function noteImportToHold(would: boolean, sample: boolean): void {
  const id = getActiveId();
  if (!keepPlanOn() || !id) return;
  if (sample) { // the held plan has made way for our sample
    // Anything of their own that was in the project stays in it: then it is not just our sample.
    const only = would && !(id in readHeld());
    release(id);
    if (only) noteAsItCame(id);
    return;
  }
  if (!would || !surelyNotPro()) return;
  // Into a locked plan that is open while a payment may still be booked: it stays that plan.
  if (visitIsOver(id)) return;
  // Importing again into a held plan does not start the count again.
  const now = Date.now();
  if (!change((held) => ({ ...held, [id]: { ...(held[id] ?? { at: now, edits: 0, asked: false, told: false }), last: now } }))) return;
  markVisit(readHeld()[id]?.at ?? now);
  // A template too: if the import is undone, what comes back is not the imported plan.
  if (beforeImport?.id === id) noteAsItCame(id, beforeImport.key);
  if (KEEP_PLAN_MODE === 'shown') askSoon(id);
}

/** This project is no longer held: it is kept, or it is another plan now. */
function release(id: string): void {
  const plan = readHeld()[id];
  if (!plan || plan.extra) return;
  noteKept({ [id]: plan.at });
  change((held) => without(held, id));
}

const importTimes = (held: Record<string, HeldPlan>) => Object.fromEntries(Object.entries(held).map(([id, p]) => [id, p.at]));

/** May a plan be uploaded beside a project of their own, without Pro? Only where it can
 *  be held: never in the apps, and not while we do not know about Pro. */
export function mayTryImport(): boolean {
  return keepPlanOn() && surelyNotPro();
}

/** The empty project just made for that upload is held before anything is in it.
 *  False when that could not be written: then it must not stay. */
export function holdExtraImport(): boolean {
  const id = getActiveId();
  if (!id || !mayTryImport()) return false;
  const now = Date.now();
  if (!change((held) => ({ ...held, [id]: { at: now, edits: 0, asked: false, told: false, last: now, extra: true } }))) return false;
  markVisit(now);
  return true;
}

/** The import window was closed without a plan: the project made for it goes again.
 *  True when it did. */
export function dropUnusedImport(): boolean {
  const id = getActiveId();
  if (!id || !readHeld()[id]?.extra || !isEmptyDesign(useDesign.getState(), { underlayOk: true })) return false;
  deleteProject(id);
  useHeldPlans.setState({ held: readHeld() });
  return true;
}

/** Pro: every held plan is kept, and may go to the account from now on. */
function keepAll(): void {
  const held = readHeld();
  const ids = Object.keys(held);
  if (!ids.length) return;
  // First the note for the account; without it they stay as they are until the next start.
  if (!noteKept(importTimes(held))) return;
  change(() => ({}));
  toast.success(t(KEEP_PLAN_WORDS.kept));
  try { window.dispatchEvent(new CustomEvent('project-local-change')); } catch { /* tests */ }
}

export function openKeepWall(trigger: Extract<ProTrigger, `keepPlan:${string}`>): void {
  useProStore.getState().openUpsell('projects', trigger);
}

/** Is this an imported plan whose visit is over? Then nothing is written over it, and it
 *  does not take the place of the free drawing. */
export function visitIsOver(id: string | null): boolean {
  return !!id && keepPlanOn() && surelyNotPro() && heldState(readHeld()[id])?.state === 'locked';
}

/** Is this plan locked for this person right now? */
export function isLockedPlan(id: string | null): boolean {
  return visitIsOver(id) && !maybeJustPaid();
}

/** Does starting an own drawing (not an import) need Pro? One project is free, and
 *  a locked plan does not take that place. While off: as it always was. */
export function drawingNeedsPro(): boolean {
  const locked = keepPlanOn() ? listProjects().filter((p) => !isSample(p.id) && visitIsOver(p.id)).length : 0;
  return countOwnProjects() - locked >= 1;
}

/** "Your plan is locked, not lost": a locked plan they have not been told about yet, once. */
export function takeLockedNotice(): boolean {
  if (!keepPlanOn() || !surelyNotPro() || maybeJustPaid()) return false;
  const known = new Set(listProjects().map((p) => p.id));
  const next = Object.entries(readHeld()).find(([id, p]) => known.has(id) && !p.told && heldState(p)?.state === 'locked');
  return !!next && change((held) => (held[next[0]] ? { ...held, [next[0]]: { ...held[next[0]], told: true } } : held));
}

/** May this project be opened? If its visit is over, opens the Pro screen instead. */
export function mayOpenProject(id: string): boolean {
  if (!keepPlanOn() || !surelyNotPro()) return true;
  const plan = readHeld()[id];
  if (heldState(plan)?.state !== 'locked') {
    if (plan) markVisit(plan.at);
    // The page was closed before the Pro screen could open: it still does, once.
    if (plan && isDue(plan)) askSoon(id);
    return true;
  }
  // Opens, but this does not make it a plan of this visit: without a payment it is locked again.
  if (maybeJustPaid()) return true;
  // This screen says "locked, not lost" too: no second message after it.
  if (plan && !plan.told) change((held) => (held[id] ? { ...held, [id]: { ...held[id], told: true } } : held));
  openKeepWall('keepPlan:locked');
  return false;
}

const isDue = (plan: HeldPlan): boolean => !plan.asked && (KEEP_PLAN_MODE === 'shown' || plan.edits >= ASK_AFTER_EDITS);

/** Something is being dragged. */
let pressed = false;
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
    // Something being drawn (2D or 3D) or dragged, or another window in front: a little later.
    const busy = pressed || drawBridge.drafting3D || useDraw.getState().active || useDraw.getState().calibrating || useProStore.getState().upsellOpen || document.hidden || !!document.querySelector('[aria-modal="true"]');
    if (busy) { askSoon(id); return; }
    if (!change((held) => (held[id] ? { ...held, [id]: { ...held[id], asked: true, told: held[id].told || KEEP_PLAN_MODE === 'edits' } } : held))) return;
    openKeepWall(KEEP_PLAN_MODE === 'shown' ? 'keepPlan:shown' : 'keepPlan:edits');
  }, ASK_DELAY_MS);
}

/** How exact HeldPlan.last is. */
const LAST_STEP_MS = 30_000;
let lastEditAt = -Infinity;
let lastStep = '';
type Edited = typeof planHooks.edited;

/** Counts like import_edits does (importEdits.ts), but for every held plan and over visits. */
const edited: Edited = (prev, next) => {
  try {
    const id = getActiveId();
    const plan = id ? useHeldPlans.getState().held[id] : undefined;
    if (!id || !plan || importEditsHeld()) return;
    // The import was undone or cleared away (back to nothing, or to the room, sample
    // or template we had put there) and they draw it themselves: an own drawing.
    if (isEmptyDesign(prev, { underlayOk: true }) || asItCame(id, prev)) { release(id); return; }
    const step = stepOf(prev, next);
    if (!step) return;
    const now = Date.now();
    const same = (now - lastEditAt < EDIT_GAP_MS && now >= lastEditAt) || (step !== 'plan' && step === lastStep);
    lastEditAt = now;
    lastStep = step;
    const more = !same && plan.edits < ASK_AFTER_EDITS;
    // The time of the change, twice a minute at most. Not for a plan opened before we
    // knew about Pro, whose visit is over: that would open it again (App.tsx closes it).
    const late = Math.abs(now - plan.last) >= LAST_STEP_MS && heldState(plan)?.state === 'free';
    if (more || late) change((held) => (held[id] ? { ...held, [id]: { ...held[id], edits: held[id].edits + (more ? 1 : 0), last: late ? now : held[id].last } } : held));
    const saved = readHeld()[id];
    if (saved && isDue(saved)) askSoon(id);
  } catch { /* never in the way of an edit */ }
};

/** Call once at start-up, after initImportEdits(). Does nothing while off. */
export function initKeepPlan(): void {
  if (!keepPlanOn()) {
    // Switched off after a test: every plan is as free as it was before it. Its import
    // time stays until the account has answered (projects.ts, settleKept).
    const held = readHeld();
    if (Object.keys(held).length && !noteKept(importTimes(held))) return; // no room: at the next start
    try { for (const key of [HELD_KEY, SAMPLE_PLANS_KEY]) if (localStorage.getItem(key) !== null) localStorage.removeItem(key); } catch { /* no storage */ }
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
  // Pro was on here (lib/proSeen.ts) is noted before this; here every held plan is kept.
  if (useProStore.getState().isPro) keepAll();
  useProStore.subscribe((state, prev) => { if (state.isPro && !prev.isPro) keepAll(); });
  // A finger or button held down: something is being dragged.
  const down = () => { pressed = true; };
  const up = () => { pressed = false; };
  for (const e of ['pointerdown', 'dragstart']) window.addEventListener(e, down, true);
  for (const e of ['pointerup', 'pointercancel', 'dragend', 'drop', 'blur']) window.addEventListener(e, up, true);
  window.addEventListener('storage', (e) => { if (e.key === HELD_KEY || e.key === null) useHeldPlans.setState({ held: readHeld() }); });
  // A deleted project takes its note along (projects.ts).
  window.addEventListener('projects-updated', () => {
    const held = readHeld();
    if (Object.keys(useHeldPlans.getState().held).some((id) => !(id in held))) useHeldPlans.setState({ held });
  });
  // The page was closed before a file was chosen: the empty project made for it goes.
  for (const [id, p] of Object.entries(readHeld())) if (p.extra && isEmptyDesign(readProject(id))) deleteProject(id);
  // Notes on projects that were deleted meanwhile.
  const ids = new Set(listProjects().map((p) => p.id));
  if (Object.keys(readHeld()).some((id) => !ids.has(id))) change((held) => Object.fromEntries(Object.entries(held).filter(([id]) => ids.has(id))));
}
