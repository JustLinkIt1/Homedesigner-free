/**
 * Which plan the Pro sheet selects before the buyer taps one.
 *
 * Normally Yearly. When the store prices are in Indian rupees, Lifetime: in
 * India Monthly and Yearly are auto-renewing subscriptions that need a UPI or
 * bank mandate approved in another app, and the 11-12 Dec 2026 Monthly orders
 * sat pending and were cancelled uncharged. Lifetime is one payment with no
 * mandate (R19, research/hd-india-upi-pending-2026-12-13.md; EXEC cycle 683).
 * A plan the buyer already picked (pendingPlanID) always wins.
 */
export type PlanID = 'monthly' | 'yearly' | 'lifetime';

export function defaultPlanID(
  plans: ReadonlyArray<{ id: PlanID; currency?: string | null }>,
  pendingPlanID?: PlanID | null,
): PlanID | null {
  const has = (id: PlanID | null | undefined) => plans.find((plan) => plan.id === id)?.id;
  const rupees = plans.some((plan) => (plan.currency ?? '').toUpperCase() === 'INR');
  return has(pendingPlanID)
    ?? (rupees ? has('lifetime') ?? has('yearly') : has('yearly') ?? has('lifetime'))
    ?? plans[0]?.id
    ?? null;
}
