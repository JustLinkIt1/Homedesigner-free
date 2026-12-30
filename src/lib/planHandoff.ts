// A plan chosen in the homepage's upload box (site/index.html). The homepage and
// the app are one origin, so the file waits in this browser's own storage for the
// second it takes to open the app: it is sent nowhere. Read once, then deleted.
// It waits as contents, name and type: Safari can refuse to store the file itself.
const DB = 'homedesigner-handoff';
const STORE = 'files';
const KEY = 'plan';
/** Older than this, the app was never opened with it: thrown away unseen. */
const MAX_AGE_MS = 10 * 60_000;

/** What the import window is opened with: the plan chosen on the homepage, or
 *  'lost' when it did not get here and has to be chosen again. */
export type HandedPlan = File | 'lost';

/** The waiting plan as a file. A homepage opened before 30 Dec 2026, 17:00 UTC
 *  stored the file itself. */
function planOf(kept: { file?: unknown; data?: unknown; name?: unknown; type?: unknown }): File | null {
  if (kept.file instanceof File) return kept.file;
  if (!(kept.data instanceof ArrayBuffer) || typeof kept.name !== 'string') return null;
  return new File([kept.data], kept.name, { type: typeof kept.type === 'string' ? kept.type : '' });
}

/** The file from the homepage, or null: none, too old, or storage is blocked. */
export function takeHandedPlan(now = Date.now()): Promise<File | null> {
  return new Promise((resolve) => {
    // A browser that never answers must not keep the import window closed.
    let late = setTimeout(() => resolve(null), 4000);
    const done = (file: File | null) => { clearTimeout(late); resolve(file); };
    try {
      const open = indexedDB.open(DB, 1);
      open.onupgradeneeded = () => { open.result.createObjectStore(STORE); };
      open.onerror = () => done(null);
      open.onsuccess = () => {
        const db = open.result;
        // It answers: a big plan on a slow phone gets longer to come out.
        clearTimeout(late);
        late = setTimeout(() => resolve(null), 20_000);
        try {
          const store = db.transaction(STORE, 'readwrite').objectStore(STORE);
          const get = store.get(KEY);
          get.onsuccess = () => {
            const kept = get.result as { file?: unknown; data?: unknown; name?: unknown; type?: unknown; at?: unknown } | undefined;
            store.delete(KEY);
            const fresh = typeof kept?.at === 'number' && Math.abs(now - kept.at) < MAX_AGE_MS;
            done(fresh && kept ? planOf(kept) : null);
          };
          get.onerror = () => done(null);
          store.transaction.oncomplete = () => db.close();
        } catch { db.close(); done(null); }
      };
    } catch { done(null); }
  });
}
