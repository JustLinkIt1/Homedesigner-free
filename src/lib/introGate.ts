// Has this launch's intro video finished (or been skipped, or never played)?
// IntroVideo reports here; the first-open onboarding waits for it, so its
// questions are never hidden under the intro (lib/onboarding.ts).
// No imports on purpose: Node tests load it directly.
let settled = false;
const subs = new Set<() => void>();

export function introSettled(): boolean {
  return settled;
}

export function markIntroSettled(): void {
  if (settled) return;
  settled = true;
  subs.forEach((cb) => cb());
}

export function subscribeIntro(cb: () => void): () => void {
  subs.add(cb);
  return () => { subs.delete(cb); };
}
