// The un-straightened original of a straightened plan background (1.22.61).
// Kept OUT of the project JSON (which autosaves to localStorage, ~5M chars) in
// IndexedDB, keyed `${projectId}:${floorId}`. It is a convenience for "undo
// straighten" only: every call here resolves, never throws (no IndexedDB,
// private mode, quota, blocked open all read as "not there" / "not saved").

/** What we keep of the original background. */
export interface StoredOriginal {
  src: string;
  imgWidth: number;
  imgHeight: number;
  scale: number;
}

export interface OriginalsStorage {
  /** The original, or null when missing or storage is unavailable. */
  get(key: string): Promise<StoredOriginal | null>;
  /** True when saved. */
  put(key: string, value: StoredOriginal): Promise<boolean>;
  remove(key: string): Promise<void>;
}

const DB_NAME = 'homedesigner.backgrounds';
const STORE = 'originals';

const isStored = (v: unknown): v is StoredOriginal => {
  const o = v as StoredOriginal | null;
  return !!o && typeof o.src === 'string' && o.src.length > 0 &&
    o.imgWidth > 0 && o.imgHeight > 0 && o.scale > 0;
};

/** IndexedDB-backed storage. `factory` is injectable for tests. */
export function idbOriginalsStorage(factory?: IDBFactory | null): OriginalsStorage {
  let dbp: Promise<IDBDatabase | null> | null = null;
  const open = (): Promise<IDBDatabase | null> => {
    if (dbp) return dbp;
    dbp = new Promise<IDBDatabase | null>((resolve) => {
      try {
        const f = factory ?? (typeof indexedDB !== 'undefined' ? indexedDB : null);
        if (!f) return resolve(null);
        const req = f.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          try {
            if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
          } catch {
            /* resolved as failure via onerror */
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    }).then((db) => {
      if (!db) dbp = null; // try again next time (e.g. storage freed)
      return db;
    });
    return dbp;
  };
  const run = async <T>(mode: IDBTransactionMode, fallback: T, op: (s: IDBObjectStore) => IDBRequest, map: (r: unknown) => T): Promise<T> => {
    try {
      const db = await open();
      if (!db) return fallback;
      return await new Promise<T>((resolve) => {
        try {
          const tx = db.transaction(STORE, mode);
          const req = op(tx.objectStore(STORE));
          let result: T = fallback;
          req.onsuccess = () => {
            try {
              result = map(req.result);
            } catch {
              result = fallback;
            }
          };
          tx.oncomplete = () => resolve(result);
          tx.onerror = () => resolve(fallback);
          tx.onabort = () => resolve(fallback);
        } catch {
          resolve(fallback);
        }
      });
    } catch {
      return fallback;
    }
  };
  return {
    get: (key) => run<StoredOriginal | null>('readonly', null, (s) => s.get(key), (r) => (isStored(r) ? { src: r.src, imgWidth: r.imgWidth, imgHeight: r.imgHeight, scale: r.scale } : null)),
    put: (key, value) => run<boolean>('readwrite', false, (s) => s.put({ src: value.src, imgWidth: value.imgWidth, imgHeight: value.imgHeight, scale: value.scale }, key), () => true),
    remove: async (key) => {
      await run<null>('readwrite', null, (s) => s.delete(key), () => null);
    },
  };
}

/** Wrap any storage so a throwing or rejecting implementation reads as
 *  "missing" / "not saved" instead of reaching the caller. */
export function safeOriginalsStorage(inner: OriginalsStorage): OriginalsStorage {
  return {
    get: async (key) => {
      try {
        const v = await inner.get(key);
        return isStored(v) ? v : null;
      } catch {
        return null;
      }
    },
    put: async (key, value) => {
      try {
        return (await inner.put(key, value)) === true;
      } catch {
        return false;
      }
    },
    remove: async (key) => {
      try {
        await inner.remove(key);
      } catch {
        /* ignore */
      }
    },
  };
}

let current: OriginalsStorage = safeOriginalsStorage(idbOriginalsStorage());

/** The storage the store uses. */
export const backgroundOriginals = (): OriginalsStorage => current;

/** Tests: swap in a fake storage (null = back to IndexedDB). */
export function setBackgroundOriginalsStorage(s: OriginalsStorage | null): void {
  current = safeOriginalsStorage(s ?? idbOriginalsStorage());
}

/** The IndexedDB key of a floor's original. */
export const originalKeyFor = (projectId: string, floorId: string): string => `${projectId}:${floorId}`;
