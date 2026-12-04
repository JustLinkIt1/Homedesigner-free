/**
 * A timeout that does not count time the page spent frozen.
 *
 * The cloud catalog gives its manifest request a few seconds before falling
 * back to "Offline catalog". That request starts when the 3D view mounts, which
 * is exactly when the main thread can be blocked for many seconds compiling
 * shaders on a slow phone. A plain setTimeout then fires the moment the thread
 * frees up, often ahead of the network reply that arrived during the freeze, and
 * the catalog shows as offline although the network was fine.
 *
 * Here a timer that fires more than `lateMs` after it was due is taken as proof
 * that the page was frozen, and the wait is granted again from now, up to a hard
 * `capMs` in total. A timer that fires on time means the network really is slow,
 * and `onTimeout` runs as before.
 */
export function stallTolerantTimeout(
  ms: number,
  onTimeout: () => void,
  { lateMs = 1000, capMs = 30_000 }: { lateMs?: number; capMs?: number } = {},
): () => void {
  const started = Date.now();
  let timer: ReturnType<typeof setTimeout>;
  const arm = (wait: number) => {
    const due = Date.now() + wait;
    timer = setTimeout(() => {
      const now = Date.now();
      if (now - due > lateMs && now - started + ms <= capMs) {
        arm(ms);
        return;
      }
      onTimeout();
    }, wait);
  };
  arm(ms);
  return () => clearTimeout(timer);
}
