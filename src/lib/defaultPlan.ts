/**
 * Which plan the Pro sheet selects before the buyer taps one.
 *
 * Lifetime whenever it is on sale (HD 12314, R35 rec 1, EXEC 22 Dec 2026):
 * one payment, no subscription, and the plan the "Best value" badge sits on.
 * Before 12314 this was Yearly everywhere except Indian rupee prices (R19:
 * UPI/bank mandates left Monthly orders pending), which Lifetime now covers too.
 * Where Lifetime is not offered: Yearly, else the first plan.
 * A plan the buyer already picked (pendingPlanID) always wins.
 */
export type PlanID = 'monthly' | 'yearly' | 'lifetime';

export function defaultPlanID(
  plans: ReadonlyArray<{ id: PlanID; currency?: string | null }>,
  pendingPlanID?: PlanID | null,
): PlanID | null {
  const has = (id: PlanID | null | undefined) => plans.find((plan) => plan.id === id)?.id;
  return has(pendingPlanID)
    ?? has('lifetime')
    ?? has('yearly')
    ?? plans[0]?.id
    ?? null;
}
