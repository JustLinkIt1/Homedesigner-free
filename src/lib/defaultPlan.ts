/**
 * Which plan the Pro sheet selects before the buyer taps one.
 *
 * Lifetime whenever it is on sale (HD 12314, R35 rec 1, EXEC 22 Dec 2026):
 * one payment, no subscription, and the plan the "Best value" badge sits on.
 * Before 12314 this was Yearly everywhere except Indian rupee prices (R19:
 * UPI/bank mandates left Monthly orders pending), which Lifetime now covers too.
 * Where Lifetime is not offered: Yearly, else the first plan.
 * `classic` (the Android app, lib/proScreen.ts, HD 12320) keeps that earlier
 * rule: Yearly, but Lifetime for rupee prices, each falling back to the other.
 * A plan the buyer already picked (pendingPlanID) always wins.
 */
export type PlanID = 'monthly' | 'yearly' | 'lifetime';

export function defaultPlanID(
  plans: ReadonlyArray<{ id: PlanID; currency?: string | null }>,
  pendingPlanID?: PlanID | null,
  classic = false,
): PlanID | null {
  const has = (id: PlanID | null | undefined) => plans.find((plan) => plan.id === id)?.id;
  const rupees = plans.some((plan) => (plan.currency ?? '').toUpperCase() === 'INR');
  const yearlyFirst = classic && !rupees;
  return has(pendingPlanID)
    ?? (yearlyFirst ? has('yearly') ?? has('lifetime') : has('lifetime') ?? has('yearly'))
    ?? plans[0]?.id
    ?? null;
}
