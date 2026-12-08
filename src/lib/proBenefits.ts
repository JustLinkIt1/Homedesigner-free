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
 */
export function orderBenefits<T extends ProBenefit>(list: readonly T[], feature: ProFeature | null): T[] {
  const exportFirst = list.filter((b) => b.feature === 'pdfExport');
  const matched = list.filter((b) => !exportFirst.includes(b) && benefitIsFor(b, feature));
  return [...exportFirst, ...matched, ...list.filter((b) => !exportFirst.includes(b) && !matched.includes(b))];
}
