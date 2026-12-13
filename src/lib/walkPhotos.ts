// Local references only. Never put base64 data in plan history, sync or localStorage.
export type WalkPhoto = {
  id: string;
  taken: number;
  name: string;
  view: 'interior' | 'exterior';
  image: string;
};

export const PHOTO_LIMIT = 12;

// One transaction per operation, including the capacity check, even across tabs.
export function walkPhotos(project: string, action?: WalkPhoto | string): Promise<WalkPhoto[]> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('hd-walk-photos', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('photos');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('photos', action ? 'readwrite' : 'readonly');
      const store = tx.objectStore('photos');
      let photos: WalkPhoto[] = [];
      tx.oncomplete = () => resolve(photos);
      tx.onabort = () => reject(tx.error);
      db.close();
      if (action === '*') { store.delete(project); return; }
      const read = store.get(project);
      read.onsuccess = () => {
        photos = read.result ?? [];
        if (!action) return;
        if (typeof action === 'string') photos = photos.filter(p => p.id !== action);
        else if (photos.length < PHOTO_LIMIT) photos.unshift(action);
        else { tx.abort(); return; }
        store.put(photos, project);
      };
    };
  });
}
