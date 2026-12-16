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
