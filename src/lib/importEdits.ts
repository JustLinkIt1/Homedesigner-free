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
// project and ends with the visit (the tab), or when another plan takes its place.
import { Capacitor } from '@capacitor/core';
import { IMPORT_EDIT_STEPS, trackEvent } from './events';
import { getActiveId, readProject } from './projects';
import { planHooks } from '../store/designStore';

type Kind = 'own' | 'sample';
type Hook<K extends keyof typeof planHooks> = Parameters<(typeof planHooks)[K]>;
type Plan = Hook<'edited'>[0];
interface Count { kind: Kind; n: number; project: string }

/** Which kinds of first import this browser has had (localStorage). */
const FIRST_KEY = 'hd.importEdits.first';
/** The running count: it outlives a reload and the trip to Google sign-in (sessionStorage). */
const COUNT_KEY = 'hd.importEdits.count';
export const EDIT_GAP_MS = 500;

let count: Count | null = null;
let lastEditAt = -Infinity;
let lastNamed = '';
let holds = 0;

function keep(): void {
  try {
    if (count) sessionStorage.setItem(COUNT_KEY, JSON.stringify(count));
    else sessionStorage.removeItem(COUNT_KEY);
  } catch { /* no storage: the count lives as long as the page */ }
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
    if (!count || holds > 0 || getActiveId() !== count.project) return;
    const step = stepOf(prev, next);
    if (!step) return;
    const now = Date.now();
    const same = (now - lastEditAt < EDIT_GAP_MS && now >= lastEditAt) || (step !== 'plan' && step === lastNamed);
    lastEditAt = now;
    lastNamed = step;
    if (same) return;
    count.n += 1;
    if ((IMPORT_EDIT_STEPS as readonly number[]).includes(count.n)) trackEvent('import_edits', `${count.kind}:${count.n}`);
    if (count.n >= IMPORT_EDIT_STEPS[IMPORT_EDIT_STEPS.length - 1]) count = null;
    keep();
  } catch { /* counting must never get in the way of an edit */ }
}

function stop(): void {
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
    count = { kind, n: 0, project };
    lastEditAt = -Infinity;
    lastNamed = '';
    keep();
    trackEvent('import_edits', `${kind}:0`);
  } catch { /* no storage: never claim a first import we cannot remember */ }
}

/** Call once at start-up. */
export function initImportEdits(): void {
  if (Capacitor.isNativePlatform()) return;
  try {
    const kept = JSON.parse(sessionStorage.getItem(COUNT_KEY) ?? 'null') as Count | null;
    if (kept && (kept.kind === 'own' || kept.kind === 'sample') && Number.isInteger(kept.n) && typeof kept.project === 'string') count = kept;
  } catch { /* nothing kept */ }
  planHooks.edited = edited;
  planHooks.replaced = replaced;
}
