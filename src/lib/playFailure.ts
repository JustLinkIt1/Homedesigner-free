// Which step of a Google Play purchase failed. Its own module (1.23.11) so both
// src/lib/pro.ts (retry rules) and src/lib/events.ts (the billing_error stage)
// can read it without pro.ts and events.ts importing each other.

export type PlayFailureStage = 'connect' | 'query' | 'launch' | 'purchase';

/** Which step of a purchase the native plugin failed at. PlayBillingPlugin
 * starts every Play rejection with the operation's name ("Product query failed
 * (Play 12 ...)"). Only 'purchase' means the Play sheet was on screen; the
 * other three fail before any sheet exists, so repeating them cannot charge
 * anyone twice. */
export function playFailureStage(err: unknown): PlayFailureStage | null {
  const message = err instanceof Error ? err.message : '';
  if (message.startsWith('Store connection failed')) return 'connect';
  if (message.startsWith('Product query failed')) return 'query';
  if (message.startsWith('Purchase launch failed')) return 'launch';
  if (message.startsWith('Purchase failed')) return 'purchase';
  return null;
}

/** How many tries a Google Play buy tap made before it failed (1.23.13): set
 * by the buy-tap retry in src/lib/pro.ts (runPlayTries) on the error it
 * finally throws, and read by the billing_error event (src/lib/events.ts) as
 * its `:t<n>` suffix. Null when the error carries no count (web, older paths). */
export function playTries(err: unknown): number | null {
  const raw = err !== null && typeof err === 'object' ? (err as { playTries?: unknown }).playTries : undefined;
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 1 ? raw : null;
}

/** Record on `err` that it ended a buy tap after `tries` tries, and return it.
 * An error that cannot take the property (frozen, not an object) is returned
 * as it is. */
export function markPlayTries<T>(err: T, tries: number): T {
  if (err !== null && typeof err === 'object') {
    try { Object.assign(err, { playTries: tries }); } catch { /* frozen: no count */ }
  }
  return err;
}
