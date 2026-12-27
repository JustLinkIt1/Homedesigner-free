// The list of imported plans that are not kept yet (src/lib/keepPlan.ts). It is a
// note beside the projects, under its own key: the projects themselves are saved
// exactly as always. Only reads and writes that note; imports nothing, so
// projects.ts can use it for cloud sync.

export type KeepPlanMode = 'off' | 'edits' | 'shown';

/** THE SWITCH. Set when the site is built (VITE_KEEP_PLAN=edits or =shown);
 *  anything else, or nothing, is off, and the app then behaves as without it. */
export const KEEP_PLAN_MODE: KeepPlanMode = ((mode: unknown): KeepPlanMode =>
  (mode === 'edits' || mode === 'shown' ? mode : 'off'))(import.meta.env?.VITE_KEEP_PLAN);

export interface HeldPlan {
  /** When the plan was imported (ms). */
  at: number;
  /** The person's own changes to it so far. */
  edits: number;
  /** The Pro screen has opened by itself for this plan: it does so once. */
  asked: boolean;
  /** They were told that it is locked: also once. */
  told: boolean;
  /** Their last change to it, or the import (ms, to within half a minute). */
  last: number;
  /** When another device last drew in the account's copy of this project, if that was
   *  after the import (ms). Then the two are different plans: getting Pro keeps both. */
  cloud?: number;
}

export const HELD_KEY = 'homedesigner.heldPlans.v1';
/** Opened again this soon after the last change, it is still the same visit: a
 *  crash, or a phone that closed the tab. Nowhere advertised. */
export const SAME_VISIT_MS = 30 * 60_000;

/** The design competition's home (lib/competition.ts keeps its id under this name). */
export function isCompetitionHome(id: string): boolean {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith('homedesigner.competition.project.') && localStorage.getItem(key) === id) return true;
    }
  } catch { /* no storage */ }
  return false;
}

export function readHeld(): Record<string, HeldPlan> {
  try {
    const stored = JSON.parse(localStorage.getItem(HELD_KEY) ?? '{}') as Record<string, Partial<HeldPlan>> | null;
    const held: Record<string, HeldPlan> = {};
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return held;
    for (const [id, p] of Object.entries(stored)) {
      if (p && typeof p.at === 'number' && Number.isFinite(p.at)) held[id] = { at: p.at, edits: Number(p.edits) || 0, asked: p.asked === true, told: p.told === true, last: Number(p.last) || 0, ...(typeof p.cloud === 'number' ? { cloud: p.cloud } : {}) };
    }
    return held;
  } catch {
    return {};
  }
}

/** False when it could not be written: then nothing is held. */
export function writeHeld(held: Record<string, HeldPlan>): boolean {
  try {
    if (Object.keys(held).length) localStorage.setItem(HELD_KEY, JSON.stringify(held));
    else localStorage.removeItem(HELD_KEY);
    return true;
  } catch {
    return false;
  }
}

/** The account holds a copy of this project with a drawing in it, from `updatedAt`. */
export function noteCloudCopy(id: string, updatedAt: number): void {
  const held = readHeld();
  if (held[id] && updatedAt > held[id].at && held[id].cloud !== updatedAt) writeHeld({ ...held, [id]: { ...held[id], cloud: updatedAt } });
}

const importing = new Set<string>();
/** While a plan that will be held is being imported: its picture is in the project
 *  before its walls are. Returns what to call when the import window closes. */
export function keepOffSync(id: string): () => void {
  importing.add(id);
  return () => { importing.delete(id); };
}

/** Neither uploaded to the account nor changed by it: a plan that is not kept yet
 *  lives on this device only. */
export function heldFromSync(id: string): boolean {
  return KEEP_PLAN_MODE !== 'off' && (importing.has(id) || id in readHeld());
}
