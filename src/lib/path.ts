// The five-step path shown on the home screens (Get a plan, See it in 3D,
// Make it yours, Take a photo, Share your plan). One small record per project,
// kept on the device: which steps that project has reached. Nothing is sent
// anywhere. A step is only ever switched on, by one real event each.
import { getActiveId, readProject } from './projects';

export const PATH_STEPS = [
  'Get a plan',
  'See it in 3D',
  'Make it yours',
  'Take a photo',
  'Share your plan',
] as const;

export type PathStep = 1 | 2 | 3 | 4 | 5;

const KEY = 'homedesigner.path.v1';
let cache: Record<string, number> | null = null;

function load(): Record<string, number> {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    cache = parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {};
  } catch {
    cache = {};
  }
  return cache;
}

function save(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(cache ?? {}));
  } catch {
    // Storage full or unavailable: the path is a nicety, never an error.
  }
}

/** Mark a step reached for a project (the open one by default). */
export function notePathStep(step: PathStep, projectId?: string | null): void {
  const id = projectId ?? getActiveId();
  if (!id) return;
  const all = load();
  const bit = 1 << (step - 1);
  if ((all[id] ?? 0) & bit) return;
  all[id] = (all[id] ?? 0) | bit;
  save();
}

function hasWalls(snapshot: unknown): boolean {
  if (!snapshot || typeof snapshot !== 'object') return false;
  const snap = snapshot as { walls?: unknown[]; floorGeom?: Record<string, { walls?: unknown[] }> };
  if (Array.isArray(snap.walls) && snap.walls.length > 0) return true;
  return Object.values(snap.floorGeom ?? {}).some((g) => Array.isArray(g?.walls) && g.walls.length > 0);
}

/** Which of the five steps a project has reached, in order. */
export function pathOf(projectId: string): boolean[] {
  const all = load();
  let bits = all[projectId] ?? 0;
  // Step 1 is "the project has walls". It is read from the saved plan until it
  // is true, then remembered, so a project list never parses every plan twice.
  if (!(bits & 1) && hasWalls(readProject(projectId))) {
    bits |= 1;
    all[projectId] = bits;
    save();
  }
  return PATH_STEPS.map((_, i) => (bits & (1 << i)) !== 0);
}

/** Index of the first step not reached yet, or -1 when all five are done. */
export function nextStep(done: boolean[]): number {
  return done.findIndex((d) => !d);
}

/** Forget a deleted project's record. */
export function dropPath(projectId: string): void {
  const all = load();
  if (!(projectId in all)) return;
  delete all[projectId];
  save();
}

// ---- a picture for a project that has no plan thumbnail yet ----------------
// A template opens straight into 3D, and the thumbnail is drawn from the 2D
// plan, so until the plan has been shown the card would be an empty grey box.
// Remember which template a project came from and show that template's picture.
const COVER_KEY = 'homedesigner.covers.v1';
let covers: Record<string, string> | null = null;

function loadCovers(): Record<string, string> {
  if (covers) return covers;
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(COVER_KEY) ?? '{}');
    covers = parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    covers = {};
  }
  return covers;
}

/** `origin` is "showcase:<id>" or "sample:<id>". */
export function noteCover(projectId: string, origin: string): void {
  const all = loadCovers();
  all[projectId] = origin;
  try {
    localStorage.setItem(COVER_KEY, JSON.stringify(all));
  } catch {
    // best-effort
  }
}

export function coverOf(projectId: string): string | null {
  return loadCovers()[projectId] ?? null;
}

export function dropCover(projectId: string): void {
  const all = loadCovers();
  if (!(projectId in all)) return;
  delete all[projectId];
  try {
    localStorage.setItem(COVER_KEY, JSON.stringify(all));
  } catch {
    // best-effort
  }
}
