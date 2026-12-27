// Multi-project persistence. Layout:
//   homedesigner.projects.index.v1  -> ProjectMeta[] (id, name, updatedAt, thumbnail)
//   homedesigner.project.<id>       -> DesignSnapshot JSON (unchanged shape)
//   homedesigner.activeProject.v1   -> current id
// The legacy single-slot key (homedesigner.project.v1) is migrated into the
// index on first load and kept for one release as rollback insurance.
//
// saveActive()/loadActive() keep the exact contract the store's old persist/
// loadInitial had, so the commit() hot path is untouched.

import { uid } from './geometry';
import { heldFromSync, noteKept, readHeld, readKept, writeHeld, writeKept } from './heldPlans';

export interface ProjectMeta {
  id: string;
  name: string;
  updatedAt: number;
  /** Small JPEG dataURL (~10-20 KB) captured from the 2D plan. */
  thumbnail?: string;
}

export interface CloudProjectRecord {
  id: string;
  name: string;
  updatedAt: number;
  thumbnail?: string;
  snapshot: unknown;
}

export interface ProjectTombstone {
  id: string;
  updatedAt: number;
}

export type SaveActiveResult = 'saved' | 'deleted' | 'failed';

const INDEX_KEY = 'homedesigner.projects.index.v1';
const ACTIVE_KEY = 'homedesigner.activeProject.v1';
const LEGACY_KEY = 'homedesigner.project.v1';
const TOMBSTONES_KEY = 'homedesigner.projects.deleted.v1';
// Ids of projects that were opened from a bundled sample. Kept apart from the
// index rows (which cloud sync rewrites field by field) so the flag survives.
const SAMPLES_KEY = 'homedesigner.projects.samples.v1';
const projectKey = (id: string) => `homedesigner.project.${id}`;

const readJSON = <T,>(key: string): T | null => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
};

const writeJSON = (key: string, value: unknown): boolean => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
};

function tombstones(): ProjectTombstone[] {
  const stored = readJSON<ProjectTombstone[]>(TOMBSTONES_KEY);
  return Array.isArray(stored) ? stored : [];
}

function isTombstoned(id: string): boolean {
  return tombstones().some((item) => item.id === id);
}

export function listProjects(): ProjectMeta[] {
  return readJSON<ProjectMeta[]>(INDEX_KEY) ?? [];
}

function writeIndex(index: ProjectMeta[]): boolean {
  return writeJSON(INDEX_KEY, index);
}

function notifyLocalChange(): void {
  try {
    window.dispatchEvent(new CustomEvent('project-local-change'));
    window.dispatchEvent(new CustomEvent('projects-updated'));
  } catch {
    /* non-browser context */
  }
}

export function getActiveId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_KEY);
  } catch {
    return null;
  }
}

export function setActiveId(id: string): void {
  try {
    localStorage.setItem(ACTIVE_KEY, id);
  } catch {
    /* ignore */
  }
}

/** Recover projects created by older releases before sending the first cloud
 * snapshot. Some intermediate builds could leave a valid project JSON (or the
 * legacy single-slot save) without a matching index row; an empty index made
 * those plans invisible to both the home screen and cloud sync. */
function repairProjectIndex(): void {
  const existing = listProjects();
  const byId = new Map(existing.map((meta) => [meta.id, meta]));
  // A delete writes its tombstone before attempting to remove the snapshot.
  // Never let index repair resurrect a project when that removal was blocked
  // (or when an older tab still has a stale copy in localStorage).
  const deletedTombstones = tombstones();
  const deletedIds = new Set(deletedTombstones.map((item) => item.id));
  let changed = false;

  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith('homedesigner.project.')) continue;
      const id = key.slice('homedesigner.project.'.length);
      if (!validStoredProjectId(id) || byId.has(id) || deletedIds.has(id)) continue;
      const snapshot = readJSON<{ projectName?: string }>(key);
      if (!snapshot) continue;
      byId.set(id, {
        id,
        name: snapshot.projectName || 'My home',
        updatedAt: Date.now(),
      });
      changed = true;
    }
  } catch {
    /* storage enumeration unavailable */
  }

  const legacy = readJSON<{ projectName?: string }>(LEGACY_KEY);
  // The legacy slot has no durable project id. Once a deletion tombstone
  // exists, restoring it would be indistinguishable from reviving the last
  // project the homeowner intentionally deleted.
  if (legacy && byId.size === 0 && deletedTombstones.length === 0) {
    const activeId = getActiveId();
    const id = activeId && validStoredProjectId(activeId) ? activeId : uid();
    if (writeJSON(projectKey(id), legacy)) {
      byId.set(id, {
        id,
        name: legacy.projectName || 'My home',
        updatedAt: Date.now(),
      });
      setActiveId(id);
      changed = true;
    }
  }

  if (changed) writeIndex([...byId.values()].sort((a, b) => b.updatedAt - a.updatedAt));
  // LEGACY_KEY intentionally remains as rollback insurance.
}

function validStoredProjectId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{6,100}$/.test(id);
}

repairProjectIndex();

/** Raw snapshot of the active project (the store parses/validates it). */
export function loadActive(): unknown | null {
  const id = getActiveId();
  if (id) {
    const snap = readJSON(projectKey(id));
    if (snap) return snap;
  }
  // Fresh install (or index lost): fall back to the legacy slot.
  return readJSON(LEGACY_KEY);
}

// Index writes are throttled: persist runs on every edit and rewriting the
// (thumbnail-carrying) index each keystroke would be wasteful.
let lastIndexWrite = 0;

/** Persist the active project's snapshot. Refuses tombstoned projects so a
 * stale editor tab cannot recreate a project deleted in another tab.
 *  `forceId` writes to a specific project (used by the store's coalesced
 *  autosave so a queued write always lands on the project it was captured for,
 *  even if the active project changed while it was pending). */
export function saveActive(snap: { projectName: string }, forceId?: string): SaveActiveResult {
  let id = forceId ?? getActiveId();
  if (id && isTombstoned(id)) return 'deleted';
  if (!id) {
    // First save ever: mint the project on the fly.
    id = uid();
    setActiveId(id);
    writeIndex([{ id, name: snap.projectName, updatedAt: Date.now() }, ...listProjects()]);
  }
  const ok = writeJSON(projectKey(id), snap);
  const now = Date.now();
  if (ok && now - lastIndexWrite > 2000) {
    lastIndexWrite = now;
    touchMeta(id, { name: snap.projectName, updatedAt: now });
  }
  if (ok) notifyLocalChange();
  return ok ? 'saved' : 'failed';
}

function touchMeta(id: string, patch: Partial<ProjectMeta>): void {
  const index = listProjects();
  const i = index.findIndex((p) => p.id === id);
  if (i >= 0) {
    index[i] = { ...index[i], ...patch };
  } else {
    index.unshift({ id, name: 'My home', updatedAt: Date.now(), ...patch });
  }
  writeIndex(index);
}

// A sample's content when it was opened (a hash), until its first edit is saved.
const SAMPLE_BASE_KEY = 'homedesigner.projects.sampleBase.v1';

/** Whether a project is an untouched bundled sample (free, not counted). */
export function isSample(id: string): boolean {
  return sampleIds().includes(id);
}

/**
 * Called on every save of a sample project with its content key. The first
 * save records the opened sample; the first save whose content differs is the
 * user's first edit, and makes the sample the user's own project (it then
 * counts toward the free limit). Returns true on that claiming save.
 */
export function noteSampleSave(id: string, contentKey: string): boolean {
  if (!isSample(id)) return false;
  const base = readJSON<Record<string, string>>(SAMPLE_BASE_KEY) ?? {};
  if (base[id] === undefined) {
    writeJSON(SAMPLE_BASE_KEY, { ...base, [id]: contentKey });
    return false;
  }
  if (base[id] === contentKey) return false;
  writeJSON(SAMPLES_KEY, sampleIds().filter((x) => x !== id));
  const rest = { ...base };
  delete rest[id];
  writeJSON(SAMPLE_BASE_KEY, rest);
  return true;
}

function sampleIds(): string[] {
  const stored = readJSON<string[]>(SAMPLES_KEY);
  return Array.isArray(stored) ? stored.filter((x) => typeof x === 'string') : [];
}

/** Projects the user made themselves: bundled samples do not count toward the
 * free-tier project limit. */
export function countOwnProjects(): number {
  const samples = new Set(sampleIds());
  return listProjects().filter((p) => !samples.has(p.id)).length;
}

/** The id of the user's one own (non-sample) project, or null when there are
 *  zero or 2+ of them. Feeds the free "Replace my current project" exit on the
 *  projects:new / projects:import walls (part 59): a lapsed Pro with several
 *  projects is offered no replace, since which one to wipe would be a guess. */
export function soleOwnProjectId(): string | null {
  const samples = new Set(sampleIds());
  const own = listProjects().filter((p) => !samples.has(p.id));
  return own.length === 1 ? own[0].id : null;
}

/** The name of that one own project (the wall's delete choice names it), or null. */
export function soleOwnProjectName(): string | null {
  const id = soleOwnProjectId();
  return id ? listProjects().find((p) => p.id === id)?.name ?? null : null;
}

/** Whether a stored (or live) design holds nothing a user made: no walls,
 *  rooms, furniture, openings or underlay on any floor. A project that was
 *  never saved (null) is empty too. */
/** `underlayOk`: a plan image with nothing drawn on it still counts as empty.
 *  Only an import retry passes it: picking a file puts the image in at once
 *  (ImportDialog), before tracing ends, and the next import replaces it anyway. */
export function isEmptyDesign(snap: unknown, opts?: { underlayOk?: boolean }): boolean {
  if (snap === null || snap === undefined) return true;
  if (typeof snap !== 'object' || Array.isArray(snap)) return false;
  const s = snap as {
    walls?: unknown[]; rooms?: unknown[]; furniture?: unknown[]; openings?: unknown[]; background?: unknown;
    floorGeom?: Record<string, { walls?: unknown[]; rooms?: unknown[]; furniture?: unknown[]; openings?: unknown[]; background?: unknown }>;
  };
  const bare = (g: { walls?: unknown[]; rooms?: unknown[]; furniture?: unknown[]; openings?: unknown[]; background?: unknown }) =>
    !(g.walls?.length) && !(g.rooms?.length) && !(g.furniture?.length) && !(g.openings?.length)
    && (!!opts?.underlayOk || g.background === null || g.background === undefined);
  return bare(s) && Object.values(s.floorGeom ?? {}).every((g) => !!g && typeof g === 'object' && bare(g));
}

/** Own projects this device created (createProject), kept across restarts
 *  (1.22.97): Android may kill the app while the file picker is open, and the
 *  retried import must still find its empty project. Projects synced from
 *  another device are never in this list. The newest 50 are kept. */
const CREATED_HERE_KEY = 'homedesigner.projects.createdHere.v1';
function createdHere(): string[] {
  const stored = readJSON<string[]>(CREATED_HERE_KEY);
  return Array.isArray(stored) ? stored.filter((x) => typeof x === 'string') : [];
}
function noteCreatedHere(id: string): void {
  writeJSON(CREATED_HERE_KEY, [...createdHere().filter((x) => x !== id), id].slice(-50));
}

/** The project a new start (Import a 2D plan, Start from scratch, Start with a
 *  room) may reuse instead of creating a second one (EXEC cycle 662): an import
 *  closed before a file was chosen leaves an empty "Imported plan", and that
 *  must not use up the one free project. Only the ACTIVE project qualifies, and
 *  only one this device created in this session: a project synced from another
 *  device (whose newer copy may not have arrived yet) or one the user named
 *  earlier is never reused. It must be empty both as stored and in the editor
 *  (`live`), so an edit still waiting for its autosave is never thrown away. */
const UNFINISHED_IMPORT_NAMES = ['Imported plan', 'Untitled home'];
export function emptyOwnProjectId(live: unknown, opts?: { underlayOk?: boolean }): string | null {
  const active = getActiveId();
  if (!active || !createdHere().includes(active) || sampleIds().includes(active) || isTombstoned(active)) return null;
  const card = listProjects().find((p) => p.id === active);
  if (!card) return null;
  // An image-only project is an unfinished import only while it still carries
  // a default name; one the user renamed is theirs (build-manager review).
  // 'Untitled home' too: before 1.23.8 the import's first autosave renamed its
  // card to the store's default name, and those retries met the wall (cycle 694).
  if (opts?.underlayOk && !UNFINISHED_IMPORT_NAMES.includes(card.name) && !isEmptyDesign(readJSON(projectKey(active)))) return null;
  return isEmptyDesign(readJSON(projectKey(active)), opts) && isEmptyDesign(live, opts) ? active : null;
}

/** Re-stamp a project's card for a replace: new name, now as updatedAt, and no
 *  thumbnail (the old plan's picture must not outlive it; an empty plan has
 *  none to capture). Leaves the snapshot alone: the store's queued autosave
 *  writes the new content to this id, so the old plan is never written back. */
export function resetProjectCard(id: string, name: string): void {
  const index = listProjects();
  const i = index.findIndex((p) => p.id === id);
  if (i < 0) return;
  const { thumbnail: _old, ...rest } = index[i];
  void _old;
  index[i] = { ...rest, name, updatedAt: Date.now() };
  writeIndex(index);
  notifyLocalChange();
}

/** Whether starting another project of your own (New, or Import a 2D plan) asks
 *  for Pro: the first own project is free from any card, samples don't count. */
export function nextProjectNeedsPro(): boolean {
  return countOwnProjects() >= 1;
}

/** Create a new empty project and make it active. Returns its id.
 *  `sample` marks a project opened from a bundled sample (not counted). */
export function createProject(name = 'Untitled home', opts?: { sample?: boolean }): string {
  const id = uid();
  if (opts?.sample) writeJSON(SAMPLES_KEY, [...sampleIds(), id]);
  else noteCreatedHere(id);
  writeIndex([{ id, name, updatedAt: Date.now() }, ...listProjects()]);
  setActiveId(id);
  notifyLocalChange();
  return id;
}

/** Makes these the newest copies there are, so the account takes them over. */
function stampProjects(ids: readonly string[]): boolean {
  const now = Date.now();
  return writeIndex(listProjects().map((p) => (ids.includes(p.id) ? { ...p, updatedAt: now } : p)));
}

/** The store writes its queued autosave here, before a project gets another id. */
export const projectHooks = { beforeMove: (): void => {} };

/** Gives a project on this device an id of its own, so that the account's copy under
 *  the old id stays what it is and comes back with the next sync. No tombstone: nothing
 *  is deleted. False when there was no room to do it: then nothing has changed. */
function detachProject(id: string): boolean {
  projectHooks.beforeMove();
  const snapshot = readJSON(projectKey(id));
  const index = listProjects();
  if (!snapshot || !index.some((p) => p.id === id)) return false;
  const own = uid();
  const undo = () => { try { localStorage.removeItem(projectKey(own)); } catch { /* ignore */ } return false; };
  if (!writeJSON(projectKey(own), snapshot)) return undo();
  // Nothing of the old copy goes before the list and the open project say the new id.
  if (!writeIndex(index.map((p) => (p.id === id ? { ...p, id: own, updatedAt: Date.now() } : p)))) return undo();
  if (getActiveId() === id) {
    setActiveId(own);
    if (getActiveId() !== own) { writeIndex(index); return undo(); }
  }
  try { localStorage.removeItem(projectKey(id)); } catch { /* the sync writes over it */ }
  noteCreatedHere(own);
  const now = Date.now();
  const recent = Object.entries(movedProjects()).filter(([, m]) => now - m.at < 3_600_000);
  writeJSON(MOVED_KEY, { ...Object.fromEntries(recent), [id]: { to: own, at: now } });
  return true;
}

const MOVED_KEY = 'homedesigner.projects.moved.v1';
function movedProjects(): Record<string, { to: string; at: number }> {
  return readJSON<Record<string, { to: string; at: number }>>(MOVED_KEY) ?? {};
}

// Another tab gave a project a new id: a project list on this screen still has the old one.
if (typeof window !== 'undefined') {
  window.addEventListener?.('storage', (e) => { if (e.key === MOVED_KEY) window.dispatchEvent(new CustomEvent('projects-updated')); });
}

/** Where an autosave that was queued for `id` at `since` belongs now: another tab may
 *  have given that project an id of its own meanwhile. */
export function movedTo(id: string, since: number): string {
  const moved = movedProjects()[id];
  return moved && since <= moved.at ? moved.to : id;
}

export function renameProject(id: string, name: string): void {
  touchMeta(id, { name, updatedAt: Date.now() });
  // Keep the snapshot's own projectName in sync, otherwise the next autosave
  // would write the old name straight back into the index.
  const snap = readJSON<{ projectName?: string }>(projectKey(id));
  if (snap) writeJSON(projectKey(id), { ...snap, projectName: name });
  notifyLocalChange();
}

export function deleteProject(id: string): void {
  if (typeof indexedDB !== 'undefined') void import('./walkPhotos').then(m => m.walkPhotos(id, '*')).catch(() => {});
  // An imported plan that never went to the account (lib/keepPlan.ts): what another
  // device has drawn under this id since the import is not what is deleted here.
  const held = readHeld();
  const since = held[id]?.at ?? readKept()[id];
  if (since !== undefined && noteKept({ [id]: since }) && id in held) {
    delete held[id];
    writeHeld(held);
  }
  const updatedAt = since ?? Date.now();
  writeIndex(listProjects().filter((p) => p.id !== id));
  if (sampleIds().includes(id)) writeJSON(SAMPLES_KEY, sampleIds().filter((x) => x !== id));
  const base = readJSON<Record<string, string>>(SAMPLE_BASE_KEY);
  if (base && id in base) {
    const rest = { ...base };
    delete rest[id];
    writeJSON(SAMPLE_BASE_KEY, rest);
  }
  const tombstones = readJSON<ProjectTombstone[]>(TOMBSTONES_KEY) ?? [];
  writeJSON(TOMBSTONES_KEY, [
    { id, updatedAt },
    ...tombstones.filter((item) => item.id !== id),
  ].slice(0, 250));
  try {
    localStorage.removeItem(projectKey(id));
  } catch {
    /* ignore */
  }
  if (getActiveId() === id) {
    try {
      localStorage.removeItem(ACTIVE_KEY);
    } catch {
      /* ignore */
    }
  }
  notifyLocalChange();
}

/** Copy a project (snapshot + meta). The active project is unchanged. */
export function duplicateProject(id: string): string | null {
  const snap = readJSON<{ projectName?: string }>(projectKey(id));
  if (!snap) return null;
  const meta = listProjects().find((p) => p.id === id);
  const newId = uid();
  const name = `${meta?.name ?? snap.projectName ?? 'Project'} copy`;
  if (!writeJSON(projectKey(newId), { ...snap, projectName: name })) return null;
  writeIndex([{ id: newId, name, updatedAt: Date.now(), thumbnail: meta?.thumbnail }, ...listProjects()]);
  notifyLocalChange();
  return newId;
}

/** Load a project's raw snapshot without changing the active id. */
export function readProject(id: string): unknown | null {
  return readJSON(projectKey(id));
}

export function setThumbnail(id: string, dataUrl: string): void {
  touchMeta(id, { thumbnail: dataUrl });
  // Thumbnails finish after navigation — let a mounted projects screen know.
  try {
    window.dispatchEvent(new CustomEvent('projects-updated'));
  } catch {
    /* non-browser context */
  }
}

/** Snapshot the local state for an authenticated last-write-wins cloud merge. */
export function getCloudState(): { projects: CloudProjectRecord[]; tombstones: ProjectTombstone[] } {
  // Run again immediately before sync in case an older active tab wrote an
  // orphaned project after this module first loaded.
  repairProjectIndex();
  // An imported plan that is not kept yet stays on this device (lib/keepPlan.ts).
  const projects = listProjects().filter((meta) => !heldFromSync(meta.id)).flatMap((meta) => {
    const snapshot = readProject(meta.id);
    return snapshot ? [{ ...meta, snapshot }] : [];
  });
  return { projects, tombstones: readJSON<ProjectTombstone[]>(TOMBSTONES_KEY) ?? [] };
}

/** Plans that are not held any more (heldPlans.ts, readKept) and the account's answer: if
 *  another device has drawn in the same project since the import, both stay, ours under an
 *  id of its own. Otherwise ours is the newest copy. No room to move it: it waits. One
 *  that was deleted here (`gone`) takes the account's old or empty copy with it, but not
 *  such a drawing: that comes back. */
function settleKept(remotes: CloudProjectRecord[]): { ours: Set<string>; moved: number; gone: ProjectTombstone[] } {
  const ours = new Set<string>();
  const gone: ProjectTombstone[] = [];
  let moved = 0;
  const kept = readKept();
  if (!Object.keys(kept).length) return { ours, moved, gone };
  const held = readHeld();
  const waiting: Record<string, number> = {};
  for (const [id, at] of Object.entries(kept)) {
    if (id in held) { waiting[id] = at; continue; } // a new import is held there now
    const remote = remotes.find((r) => r.id === id);
    const theirs = !!remote && remote.updatedAt > at && !isEmptyDesign(remote.snapshot, { underlayOk: true });
    if (!listProjects().some((p) => p.id === id)) { // deleted here
      if (remote && !theirs) gone.push({ id, updatedAt: Math.max(at, remote.updatedAt) }); // not now: they may have drawn offline
    } else if (theirs) {
      if (detachProject(id)) moved++;
      else waiting[id] = at;
    } else ours.add(id);
  }
  if (ours.size && !stampProjects([...ours])) { // not the newest copy then: they wait too
    for (const id of ours) waiting[id] = kept[id];
    ours.clear();
  }
  writeKept(waiting);
  return { ours, moved, gone };
}

/** Apply the server's merged state without generating another upload loop. */
export function applyCloudState(state: {
  projects: CloudProjectRecord[];
  tombstones: ProjectTombstone[];
}): number {
  const settled = settleKept(state.projects);
  const localById = new Map(listProjects().map((meta) => [meta.id, meta]));
  const deletions = [...settled.gone, ...state.tombstones.filter((item) => !settled.gone.some((g) => g.id === item.id))];
  const tombstoneById = new Map(deletions.map((item) => [item.id, item]));
  let changed = settled.moved;

  for (const remote of state.projects) {
    if (heldFromSync(remote.id)) continue; // the account may hold an older, empty copy of it
    const deleted = tombstoneById.get(remote.id);
    if (deleted && deleted.updatedAt >= remote.updatedAt) continue;
    const local = localById.get(remote.id);
    if (!local || remote.updatedAt > local.updatedAt) {
      if (writeJSON(projectKey(remote.id), remote.snapshot)) {
        localById.set(remote.id, {
          id: remote.id,
          name: remote.name,
          updatedAt: remote.updatedAt,
          thumbnail: remote.thumbnail,
        });
        changed++;
      }
    }
  }

  for (const deleted of deletions) {
    if (heldFromSync(deleted.id) || settled.ours.has(deleted.id)) continue;
    const local = localById.get(deleted.id);
    if (local && deleted.updatedAt >= local.updatedAt) {
      localById.delete(deleted.id);
      try { localStorage.removeItem(projectKey(deleted.id)); } catch { /* ignore */ }
      if (getActiveId() === deleted.id) {
        try { localStorage.removeItem(ACTIVE_KEY); } catch { /* ignore */ }
      }
      changed++;
    }
  }

  writeIndex([...localById.values()].sort((a, b) => b.updatedAt - a.updatedAt));
  // Not for a held plan: a deleted project can no longer be saved.
  writeJSON(TOMBSTONES_KEY, deletions.filter((item) => !(localById.has(item.id) && (heldFromSync(item.id) || settled.ours.has(item.id)))).slice(0, 250));
  if (changed) {
    try { window.dispatchEvent(new CustomEvent('projects-updated')); } catch { /* non-browser context */ }
  }
  // They go up with the next sync.
  if (settled.moved || settled.ours.size || settled.gone.length) notifyLocalChange();
  return changed;
}
