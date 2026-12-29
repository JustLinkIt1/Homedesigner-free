import { registerPlugin } from '@capacitor/core';

export const PLAY_PRO_PRODUCT_ID = 'pro_lifetime';
export const PLAY_PRO_PRODUCT_IDS = ['pro_lifetime', 'pro_yearly', 'pro_monthly'] as const;

/** Play keeps one-time products and subscriptions in separate namespaces: a
 * product only resolves when it is queried with the type it was created as. */
export type PlayProductType = 'inapp' | 'subs';

/** The Pro ladder as it exists in Play Console, cheapest commitment first. */
export const PLAY_PRO_PLANS = [
  { id: 'monthly', productId: 'pro_monthly', productType: 'subs' },
  { id: 'yearly', productId: 'pro_yearly', productType: 'subs' },
  { id: 'lifetime', productId: PLAY_PRO_PRODUCT_ID, productType: 'inapp' },
] as const satisfies ReadonlyArray<{ id: 'monthly' | 'yearly' | 'lifetime'; productId: string; productType: PlayProductType }>;

export interface PlayProduct {
  identifier: string;
  title: string;
  description: string;
  priceString?: string;
  priceAmountMicros?: number;
  currencyCode?: string;
  offerToken?: string;
  /** Subscriptions only: the base plan the price belongs to, and its ISO 8601
   * billing period (`P1M`, `P1Y`). */
  basePlanId?: string;
  billingPeriod?: string;
}

export interface PlayPurchase {
  products: string[];
  purchaseToken: string;
  /** BillingClient Purchase.PurchaseState: 1 purchased, 2 pending. */
  purchaseState: number;
  acknowledged: boolean;
  purchaseTime: number;
  orderId?: string;
}

interface PlayBillingPlugin {
  connect(): Promise<{ ready: boolean }>;
  /** 1.23.13: drop the current BillingClient and connect a fresh one, so a
   * service connection that died under a client still reporting "ready" is
   * replaced. Refused (PURCHASE_IN_PROGRESS) while a purchase call is open.
   * Plugins before 1.23.13 do not have it (the call rejects). */
  reconnect(): Promise<{ ready: boolean }>;
  /** `productType` defaults to a one-time product. `preferCache` (1.23.11):
   * answer from details the plugin got from Play in the last 30 min, if any,
   * without a network lookup; plugins before 1.23.11 ignore it. */
  getProduct(options: { productId: string; productType?: PlayProductType; preferCache?: boolean }): Promise<{ product: PlayProduct | null }>;
  purchase(options: { productId: string; productType?: PlayProductType; obfuscatedAccountId?: string }): Promise<{ purchase: PlayPurchase | null }>;
  getPurchases(): Promise<{ purchases: PlayPurchase[] }>;
  resetPurchaseFlow(): Promise<void>;
  /** 1.23.15: open the Play Store app. `opened` is false when it can't be. */
  openPlayStore(): Promise<{ opened: boolean }>;
}

export const PlayBilling = registerPlugin<PlayBillingPlugin>('PlayBilling');

export function isCompletedProPurchase(purchase: PlayPurchase | null | undefined): purchase is PlayPurchase {
  return purchase?.purchaseState === 1
    && purchase.products.some((product) => (PLAY_PRO_PRODUCT_IDS as readonly string[]).includes(product))
    && typeof purchase.purchaseToken === 'string' && purchase.purchaseToken.length > 0;
}

/** A Pro purchase Play holds as PENDING: the buyer picked a payment that needs
 * a further step outside the app. In India that is approving the UPI AutoPay /
 * card e-mandate request in their UPI or bank app; until they do, Play shows
 * the order as pending and cancels it a few days later, uncharged. */
export function isPendingProPurchase(purchase: PlayPurchase | null | undefined): boolean {
  return purchase?.purchaseState === 2
    && purchase.products.some((product) => (PLAY_PRO_PRODUCT_IDS as readonly string[]).includes(product));
}

export async function ownedProPurchases(): Promise<PlayPurchase[]> {
  const { purchases } = await PlayBilling.getPurchases();
  return purchases.filter(isCompletedProPurchase);
}
