// The window runs in a closed-off page with strict loading rules. Three things
// the 3D scene takes for granted are missing there. This must load first.

// 1. Pictures inside a model are read back through a blob: address, which the
//    rules may forbid. Hand the bytes over directly instead.
const blobs = new Map<string, Blob>();
const make = URL.createObjectURL.bind(URL);
const drop = URL.revokeObjectURL.bind(URL);
URL.createObjectURL = (object: Blob | MediaSource) => { const url = make(object); if (object instanceof Blob) blobs.set(url, object); return url; };
URL.revokeObjectURL = (url: string) => { blobs.delete(url); drop(url); };
const own = new URL(import.meta.env.BASE_URL, location.href).origin;
const load = window.fetch.bind(window);
window.fetch = (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  const blob = blobs.get(url);
  if (blob) return Promise.resolve(new Response(blob));
  // Nothing in here may talk to another server, not even try to.
  if (new URL(url, location.href).origin !== own) return Promise.reject(new TypeError('Not available here'));
  return load(input, init);
};

// 2. Textures come from another address than the page: ask for them in the way
//    that lets WebGL use them.
const source = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')!;
Object.defineProperty(HTMLImageElement.prototype, 'src', {
  ...source,
  set(this: HTMLImageElement, value: string) {
    if (this.crossOrigin === null && !/^(data|blob):/.test(value)) this.crossOrigin = 'anonymous';
    source.set!.call(this, value);
  },
});

// 3. Nothing is kept in the browser, and the real storage may be locked.
const kept = new Map<string, string>();
const memory: Storage = {
  get length() { return kept.size; },
  clear: () => kept.clear(), getItem: (k) => kept.get(k) ?? null, key: (i) => [...kept.keys()][i] ?? null,
  removeItem: (k) => { kept.delete(k); }, setItem: (k, v) => { kept.set(k, String(v)); },
};
for (const name of ['localStorage', 'sessionStorage']) Object.defineProperty(window, name, { value: memory, configurable: true });
export {};
