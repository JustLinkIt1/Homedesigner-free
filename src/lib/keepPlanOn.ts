import { Capacitor } from '@capacitor/core';
import { KEEP_PLAN_MODE } from './heldPlans';
import { isWebBillingConfigured } from './pro';

/** Does keeping an imported plan need Pro here (lib/keepPlan.ts)? Never in the
 *  apps, whatever they were built with, nor where Pro cannot be bought. On its own
 *  so the account store can ask too: keepPlan.ts needs that store itself. */
export const keepPlanOn = (): boolean =>
  KEEP_PLAN_MODE !== 'off' && !Capacitor.isNativePlatform() && isWebBillingConfigured();
