// A plan chosen in the homepage's upload box (site/index.html). The homepage and
// the app are one origin, so the file waits in this browser's own storage for the
// second it takes to open the app: it is sent nowhere. Read once, then deleted.
const DB = 'homedesigner-handoff';
const STORE = 'files';
const KEY = 'plan';
/** Older than this, the app was never opened with it: thrown away unseen. */
const MAX_AGE_MS = 10 * 60_000;

/** The file from the homepage, or null: none, too old, or storage is blocked. */
export function takeHandedPlan(now = Date.now()): Promise<File | null> {
  return new Promise((resolve) => {
    // A browser that never answers must not keep the import window closed.
    const late = setTimeout(() => resolve(null), 4000);
    const done = (file: File | null) => { clearTimeout(late); resolve(file); };
    try {
      const open = indexedDB.open(DB, 1);
      open.onupgradeneeded = () => { open.result.createObjectStore(STORE); };
      open.onerror = () => done(null);
      open.onsuccess = () => {
        const db = open.result;
        try {
          const store = db.transaction(STORE, 'readwrite').objectStore(STORE);
          const get = store.get(KEY);
          get.onsuccess = () => {
            const kept = get.result as { file?: unknown; at?: unknown } | undefined;
            store.delete(KEY);
            const fresh = typeof kept?.at === 'number' && Math.abs(now - kept.at) < MAX_AGE_MS;
            done(fresh && kept?.file instanceof File ? kept.file : null);
          };
          get.onerror = () => done(null);
          store.transaction.oncomplete = () => db.close();
        } catch { db.close(); done(null); }
      };
    } catch { done(null); }
  });
}
