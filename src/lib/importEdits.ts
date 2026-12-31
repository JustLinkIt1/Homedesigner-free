// How much people do to the first plan they import (EXEC, 26 Dec 2026; web only).
//
// Sends `import_edits` with `own:0` as the first import of their own file in
// this browser is on the canvas, then `own:1`, `own:10` and `own:50` as they
// reach that many changes to it in the same visit. `sample:...` is the same for
// our sample PDF. Only those eight fixed details: never what was changed, the
// plan or its name.
//
// A change is one step the user can undo that left the plan different. Steps
// closer together than EDIT_GAP_MS are one (a slider or a colour being dragged, a
// wall with the room it closes), and so is a name being typed. What the
// importer, the AI or the app itself writes does not count (planHooks in
// src/store/designStore.ts, holdImportEdits here). The count belongs to that one
// project and ends with the visit, or when another plan takes its place. The visit is
// the one the free changes have (keepPlan.ts): this tab, or any tab within 30 minutes
// of the last change. Until 31 Dec 2026 it was the tab alone, so a plan opened again in
// a new one used up its free changes without being counted here.
import { Capacitor } from '@capacitor/core';
import { IMPORT_EDIT_STEPS, trackEvent } from './events';
import { SAME_VISIT_MS } from './heldPlans';
import { getActiveId, readProject } from './projects';
import { planHooks } from '../store/designStore';

type Kind = 'own' | 'sample';
type Hook<K extends keyof typeof planHooks> = Parameters<(typeof planHooks)[K]>;
type Plan = Hook<'edited'>[0];
/** `last`: the import or the last change (ms, to within half a minute). */
interface Count { kind: Kind; n: number; project: string; last: number }

/** Which kinds of first import this browser has had (localStorage). */
const FIRST_KEY = 'hd.importEdits.first';
/** The running count. In sessionStorage it outlives a reload and the trip to Google
 *  sign-in; in localStorage a closed tab, for as long as it is the same visit. */
const COUNT_KEY = 'hd.importEdits.count';
export const EDIT_GAP_MS = 500;
/** How exact Count.last is. */
const LAST_STEP_MS = 30_000;
/** Here the count is over. Its note stays, so that another tab with the plan stops too. */
const END = Math.max(...IMPORT_EDIT_STEPS);

let count: Count | null = null;
let lastEditAt = -Infinity;
let lastNamed = '';
let holds = 0;

function keep(): void {
  for (const storage of ['sessionStorage', 'localStorage'] as const) {
    try {
      if (count) globalThis[storage].setItem(COUNT_KEY, JSON.stringify(count));
      else globalThis[storage].removeItem(COUNT_KEY);
    } catch { /* no storage: the count lives as long as the page */ }
  }
}

function kept(storage: 'sessionStorage' | 'localStorage'): Count | null {
  try {
    const c = JSON.parse(globalThis[storage].getItem(COUNT_KEY) ?? 'null') as Partial<Count> | null;
    if (!c || (c.kind !== 'own' && c.kind !== 'sample') || !Number.isInteger(c.n) || typeof c.project !== 'string') return null;
    return { kind: c.kind, n: c.n as number, project: c.project, last: Number(c.last) || 0 };
  } catch {
    return null;
  }
}

/** `c`, or further if the same plan is open in another tab, which has counted on. */
function caughtUp(c: Count): Count {
  const other = kept('localStorage');
  return other && other.project === c.project && other.kind === c.kind && other.n > c.n ? { ...c, n: other.n } : c;
}

/** The running count, from this tab or from another one in the same visit. */
function resumed(): Count | null {
  const mine = kept('sessionStorage'), found = mine ? caughtUp(mine) : kept('localStorage');
  const age = found ? Date.now() - found.last : -1;
  return found && found.n < END && (mine || (age >= 0 && age < SAME_VISIT_MS)) ? found : null;
}

/** What a step changed: '' for nothing, `name:<id>` for one thing's name alone, else 'plan'. */
export function stepOf(prev: Plan, next: Plan): string {
  const differ = (a: unknown, b: unknown): boolean => a !== b && JSON.stringify(a) !== JSON.stringify(b);
  let step = '';
  for (const key of ['walls', 'rooms', 'furniture', 'openings'] as const) {
    const a = prev[key] as readonly { id: string }[], b = next[key] as readonly { id: string }[];
    if (a.length !== b.length) return 'plan';
    for (let i = 0; i < a.length; i++) {
      if (!differ(a[i], b[i])) continue;
      if (step || a[i].id !== b[i].id || differ({ ...a[i], name: '' }, { ...b[i], name: '' })) return 'plan';
      step = `name:${a[i].id}`;
    }
  }
  const { src: srcA, ...backA } = prev.background ?? { src: '' }, { src: srcB, ...backB } = next.background ?? { src: '' };
  return srcA !== srcB || differ(backA, backB) || differ(prev.floors, next.floors) ? 'plan' : step;
}

function edited(prev: Plan, next: Plan): void {
  try {
    if (holds > 0) return;
    count ??= resumed(); // imported in another tab after this one was opened
    if (!count || getActiveId() !== count.project) return;
    const step = stepOf(prev, next);
    if (!step) return;
    const now = Date.now();
    const same = (now - lastEditAt < EDIT_GAP_MS && now >= lastEditAt) || (step !== 'plan' && step === lastNamed);
    lastEditAt = now;
    lastNamed = step;
    if (same && Math.abs(now - count.last) < LAST_STEP_MS) return;
    count = { ...caughtUp(count), last: now };
    if (same) { keep(); return; }
    count.n += 1;
    if ((IMPORT_EDIT_STEPS as readonly number[]).includes(count.n)) trackEvent('import_edits', `${count.kind}:${count.n}`);
    keep();
    if (count.n >= END) count = null;
  } catch { /* counting must never get in the way of an edit */ }
}

function stop(): void {
  count ??= resumed();
  if (!count) return;
  count = null;
  keep();
}

/** Is `plan` what this project has saved, so the same project being opened again? */
export function samePlanAsSaved(project: string, plan: Hook<'replaced'>[0]): boolean {
  const saved = plan && readProject(project);
  const inside = (p: Partial<Plan>): string => JSON.stringify([p.walls, p.furniture, p.openings]);
  return !!saved && inside(plan as Partial<Plan>) === inside(saved as Partial<Plan>);
}

/** Another plan goes into the counted project: over, unless it is that project being opened again. */
function replaced(plan: Hook<'replaced'>[0]): void {
  try {
    count ??= resumed();
    if (!count || getActiveId() !== count.project) return;
    if (!samePlanAsSaved(count.project, plan)) stop();
  } catch { stop(); }
}

/** Until the returned function is called, no change counts: the app is making them. */
export function holdImportEdits(): () => void {
  holds += 1;
  let held = true;
  return () => { if (held) holds -= 1; held = false; };
}

/** Is the app writing right now (the import dialog, the AI)? */
export const importEditsHeld = (): boolean => holds > 0;

/** An import has just put its walls on the canvas. */
export function noteFirstImport(sample: boolean): void {
  if (Capacitor.isNativePlatform()) return;
  try {
    stop();
    const kind: Kind = sample ? 'sample' : 'own';
    const had = (localStorage.getItem(FIRST_KEY) ?? '').split(',').filter(Boolean);
    const project = getActiveId();
    if (had.includes(kind) || !project) return;
    localStorage.setItem(FIRST_KEY, [...had, kind].join());
    count = { kind, n: 0, project, last: Date.now() };
    lastEditAt = -Infinity;
    lastNamed = '';
    keep();
    trackEvent('import_edits', `${kind}:0`);
  } catch { /* no storage: never claim a first import we cannot remember */ }
}

/** Call once at start-up. */
export function initImportEdits(): void {
  if (Capacitor.isNativePlatform()) return;
  count = resumed();
  if (count) keep(); // from here on it is this tab's too, however long it stays open
  planHooks.edited = edited;
  planHooks.replaced = replaced;
}
