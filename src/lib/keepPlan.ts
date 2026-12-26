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
import { useState } from 'react';
import { create } from 'zustand';
import { EDIT_GAP_MS, importEditsHeld, samePlanAsSaved, stepOf } from './importEdits';
import { HELD_KEY, HOLD_MS, KEEP_PLAN_MODE, isCompetitionHome, readHeld, writeHeld, type HeldPlan } from './heldPlans';
import { isWebBillingConfigured, type ProTrigger } from './pro';
import { countOwnProjects, getActiveId, isEmptyDesign, isSample, listProjects, stampProjects } from './projects';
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

/** Does this build ask at all? Never in the apps, nor where Pro cannot be bought. */
export const keepPlanOn = (): boolean =>
  KEEP_PLAN_MODE !== 'off' && !Capacitor.isNativePlatform() && isWebBillingConfigured();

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

/** Projects our sample PDF was imported into, with what was in them right then. */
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

/** Is there nothing of the person's own in this project: empty, or our sample as
 *  it came (the sample PDF or a template)? Then an import into it is a new plan. */
function nothingOwn(id: string, design: unknown): boolean {
  return isEmptyDesign(design, { underlayOk: true }) || (isSample(id) && !isCompetitionHome(id)) || samplePlans()[id] === sampleContentKey(design as Design);
}

/** Would a plan of their own, imported now, be held? `design` is the plan on the canvas. */
export function wouldHoldImport(design: unknown): boolean {
  const id = getActiveId();
  return keepPlanOn() && surelyNotPro() && !!id && (id in readHeld() || nothingOwn(id, design));
}

/** The same for the import window: the line before the import shows on exactly this.
 *  What was in the project is read as the window opens (choosing a file already
 *  puts its picture in); the account may become known later. */
export function useWouldHoldImport(design: unknown): boolean {
  const notPro = useSurelyNotPro();
  const [target] = useState(() => {
    const id = getActiveId();
    return keepPlanOn() && !!id && (id in readHeld() || nothingOwn(id, design));
  });
  return target && notPro;
}

/** For a project file: when the plan in this project was imported, or undefined. */
export function heldSince(id: string | null): number | undefined {
  return id && keepPlanOn() && !useProStore.getState().isPro ? readHeld()[id]?.at : undefined;
}

/** Is this file a plan whose 7 days are over, for this person? */
export function isLockedFile(since: number | undefined): boolean {
  return since !== undefined && keepPlanOn() && surelyNotPro() && Date.now() >= since + HOLD_MS;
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
    // Past its 7 days it meets the lock right now: no second message about it.
    const told = Date.now() >= at + HOLD_MS;
    return { ...held, [id]: { edits: 0, asked: false, told, ...same, ...(told ? { told } : {}), at } };
  });
  markVisit(id);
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
    if (only) try { localStorage.setItem(SAMPLE_PLANS_KEY, JSON.stringify({ [id]: sampleContentKey(useDesign.getState()) })); } catch { /* then it counts as their own */ }
    return;
  }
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
  if (held?.state !== 'free' || !markVisit(id)) return null;
  greeted.add(id);
  return held;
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
    // The page was closed before the Pro screen could open: it still does, once. On
    // a new visit "Your plan is still here" comes alone, and this at their next change.
    if (plan && isDue(plan) && visited().includes(id) && !greeted.has(id)) askSoon(id);
    return true;
  }
  openKeepWall('keepPlan:locked');
  return false;
}

/** Greeted with "Your plan is still here" in this visit. */
const greeted = new Set<string>();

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
  // Notes on projects that were deleted meanwhile.
  const ids = new Set(listProjects().map((p) => p.id));
  if (Object.keys(readHeld()).some((id) => !ids.has(id))) change((held) => Object.fromEntries(Object.entries(held).filter(([id]) => ids.has(id))));
}
