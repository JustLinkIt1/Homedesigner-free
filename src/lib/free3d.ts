/**
 * Three free minutes of 3D per person on the web, then the Pro wall (the Boss,
 * 23 Dec 2026). 2D stays free. Only time with a 3D view on screen counts, over
 * all plans together, so deleting a plan does not start it again. Android and
 * iPhone are not limited.
 *
 * Stored under `homedesigner.free3d.v1` as milliseconds used.
 *
 * No imports on purpose: tests/free3d.mjs runs this without a browser. Whether
 * the limit applies here at all is decided by the caller's facts.
 */
const KEY = 'homedesigner.free3d.v1';

export const FREE_3D_MS = 180_000;
/** The countdown shows for the last half minute. */
export const COUNTDOWN_MS = 30_000;

/** Where storage cannot be used the time is kept for this visit only. */
let memory = 0;

function used(): number {
  try {
    const n = Number(localStorage.getItem(KEY));
    return Math.max(memory, Number.isFinite(n) && n > 0 ? n : 0);
  } catch {
    return memory;
  }
}

/** Free 3D time left, in ms. */
export function free3DLeft(): number {
  return Math.max(0, FREE_3D_MS - used());
}

/** Count `ms` of 3D on screen; returns what is left. */
export function spendFree3D(ms: number): number {
  memory = Math.min(FREE_3D_MS, used() + Math.max(0, ms));
  try {
    localStorage.setItem(KEY, String(Math.round(memory)));
  } catch {
    /* kept in memory */
  }
  return free3DLeft();
}

export interface Free3DFacts {
  native: boolean;
  /** Pro can be bought in this build; without that there is nothing to offer. */
  canBuy: boolean;
  /** Automated browser runs are not people. */
  webdriver: boolean;
}

/** Pure: does the limit exist in this build at all? */
export function limits3D({ native, canBuy, webdriver }: Free3DFacts): boolean {
  return !native && canBuy && !webdriver;
}

/** 0:29 */
export function clockText(ms: number): string {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
