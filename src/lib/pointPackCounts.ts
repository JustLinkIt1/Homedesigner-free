// Part 56 (EXEC cycles 594/595/597): point packs advertised in AI work, and the
// free-grant line. Pure, no imports, so tests/point-pack-counts.mjs can load it.
//
// Pack line 2 is "Up to {plans} AI plans or {edits} AI edits": what the pack
// buys if every point went on that one feature, both rounded down. The worker
// sends the counts (approxPlans / approxEdits on each pack, G7). A worker that
// predates them still sends the feature prices in the same /v1/points reply, so
// the app computes the same figures from those; with neither, line 2 is hidden.
//
// Plurals: the catalogs have no plural rules, and K1 is one whole key per
// language. Its pl/ru noun forms (planów/zmian, планов/изменений) are the
// "many" forms, right for every count today's packs make. The test pins that,
// so a pack or price change that lands on a 1 or 2-4 count fails loudly.

/** What a new account gets (the worker's FREE_GRANT_POINTS, workers/design-sync/src/points.ts):
 * 400 points, and 300 for the newer ones. */
export const FREE_GRANTS: readonly unknown[] = [400, 300];

export interface PackWork { plans: number; edits: number }

type Features = Record<string, { points: number } | undefined> | undefined;

const count = (v: unknown): number | null => (Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : null);

/** Plans and edits one pack buys, or null to hide the line. */
export function packWork(
  pack: { points: number; approxPlans?: unknown; approxEdits?: unknown },
  features: Features,
): PackWork | null {
  let plans = count(pack.approxPlans);
  let edits = count(pack.approxEdits);
  if (plans === null || edits === null) {
    const planCost = features?.plan_design?.points;
    const editCost = features?.plan_chat?.points;
    if (!planCost || !editCost || planCost <= 0 || editCost <= 0 || !Number.isFinite(pack.points)) return null;
    plans = Math.floor(pack.points / planCost);
    edits = Math.floor(pack.points / editCost);
  }
  // The catalog line is written in the plural; never show "Up to 0 ...".
  return plans >= 1 && edits >= 1 ? { plans, edits } : null;
}

/**
 * AI plans in Pro's points bundle (the worker's `proBundle`, 1.22.86), or null
 * when the server did not send one: then the app says nothing about it. The
 * count is the server's, or computed from the server's prices, like a pack's.
 */
export function proBundlePlans(state: {
  features?: Features;
  proBundle?: { points?: unknown; approxPlans?: unknown; approxEdits?: unknown };
} | null | undefined): number | null {
  const bundle = state?.proBundle;
  if (!bundle || typeof bundle.points !== 'number') return null;
  return packWork({ points: bundle.points, approxPlans: bundle.approxPlans, approxEdits: bundle.approxEdits }, state?.features)?.plans ?? null;
}

/** Fill the (already translated) K1 template. Call sites pass a literal
 *  t('Up to {plans} AI plans or {edits} AI edits') so tests/i18n.mjs sees it. */
export function packWorkLine(template: string, work: PackWork): string {
  return template.replace('{plans}', String(work.plans)).replace('{edits}', String(work.edits));
}

/**
 * The free-grant line is shown only while the account holds exactly the free
 * grant and nothing has happened to it: no spend, no purchase, and the grant
 * still buys one AI plan, or three AI changes, at today's prices. Needs the
 * worker's `lifetime` block; without it (or on any doubt) the line stays hidden.
 */
export function isUntouchedFreeGrant(state: {
  balance: number;
  features?: Features;
  lifetime?: { granted?: unknown; purchased?: unknown; spent?: unknown };
} | null | undefined): boolean {
  if (!state?.lifetime) return false;
  const { granted, purchased, spent } = state.lifetime;
  const planCost = state.features?.plan_design?.points;
  const editCost = state.features?.plan_chat?.points;
  return FREE_GRANTS.includes(granted)
    && state.balance === granted
    && purchased === 0
    && spent === 0
    && planCost !== undefined && editCost !== undefined
    && planCost === 300 && editCost === 100;
}
