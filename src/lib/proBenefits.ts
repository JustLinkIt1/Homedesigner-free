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
 * The order of "Everything in Pro" (EXEC cycle 646/650, option B of
 * drafts/hd-pro-bullets-export-first-2026-12-08.md): plan export (PDF, DXF &
 * IFC) always first, because export is the one reason paying users name; then
 * the bullet that matches the wall the user hit; then the rest in list order.
 * On an export wall the matched bullet is export itself, so nothing changes there.
 * Exception (EXEC cycle 651): on the AI plan walls (feature aiPlans, the Boss's
 * 1.22.86 "Pro includes N AI plans" card) the "N AI plans included" bullet
 * stays 1st and export comes 2nd: whoever lands there came for AI plans.
 */
export function orderBenefits<T extends ProBenefit>(list: readonly T[], feature: ProFeature | null): T[] {
  const exportFirst = list.filter((b) => b.feature === 'pdfExport');
  const matched = list.filter((b) => !exportFirst.includes(b) && benefitIsFor(b, feature));
  const rest = list.filter((b) => !exportFirst.includes(b) && !matched.includes(b));
  if (feature === 'aiPlans') return [...matched, ...exportFirst, ...rest];
  return [...exportFirst, ...matched, ...rest];
}
