import type { ProFeature } from './pro';

/** A line of "Everything in Pro" on the Pro sheet (ProUpsellModal). */
export interface ProBenefit {
  label: string;
  feature?: ProFeature;
}

/** Which "Everything in Pro" bullet a feature's wall is about. */
export function benefitIsFor(b: ProBenefit, feature: ProFeature | null): boolean {
  if (!feature) return false;
  if (feature === 'multiFloor') return b.feature === 'projects';
  if (feature === 'voiceTour') return b.label === 'AI voice tours of your home';
  return b.feature === feature;
}

/**
 * The order of "Everything in Pro" (EXEC decision, HD 12314): "Unlimited
 * floors & projects" (the `projects` bullet, today worded "Unlimited projects
 * and floors") always first, on every wall; then the bullet that matches the
 * wall the user hit; then the rest in list order. On a projects or multi-floor
 * wall the matched bullet is that first one, so the rest follow in list order.
 * This replaces the export-first order of EXEC cycle 646/650 and its AI plan
 * wall exception (cycle 651): on an AI plan wall "N AI plans included" is now
 * 2nd, as the matched bullet, and plan export is back in its list place.
 *
 * `classic` (the Android app, lib/proScreen.ts, HD 12320) keeps the earlier
 * order: plan export first, then the matched bullet, then the rest; on the AI
 * plan walls "N AI plans included" stays 1st and export comes 2nd.
 */
export function orderBenefits<T extends ProBenefit>(list: readonly T[], feature: ProFeature | null, classic = false): T[] {
  const first = list.filter((b) => b.feature === (classic ? 'pdfExport' : 'projects'));
  const matched = list.filter((b) => !first.includes(b) && benefitIsFor(b, feature));
  const rest = list.filter((b) => !first.includes(b) && !matched.includes(b));
  if (classic && feature === 'aiPlans') return [...matched, ...first, ...rest];
  return [...first, ...matched, ...rest];
}
