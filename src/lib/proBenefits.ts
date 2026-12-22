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
 */
export function orderBenefits<T extends ProBenefit>(list: readonly T[], feature: ProFeature | null): T[] {
  const first = list.filter((b) => b.feature === 'projects');
  const matched = list.filter((b) => !first.includes(b) && benefitIsFor(b, feature));
  const rest = list.filter((b) => !first.includes(b) && !matched.includes(b));
  return [...first, ...matched, ...rest];
}
