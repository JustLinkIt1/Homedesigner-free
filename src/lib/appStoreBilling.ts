import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';

/** The Pro ladder in App Store Connect: same ids as on Google Play.
 *  Monthly and yearly are auto-renewable subscriptions in one group
 *  ("HomeDesigner Pro"); lifetime is a non-consumable. */
export const APPLE_PRO_PLANS = [
  { id: 'monthly', productId: 'pro_monthly' },
  { id: 'yearly', productId: 'pro_yearly' },
  { id: 'lifetime', productId: 'pro_lifetime' },
] as const satisfies ReadonlyArray<{ id: 'monthly' | 'yearly' | 'lifetime'; productId: string }>;

export const APPLE_PRO_PRODUCT_IDS: readonly string[] = APPLE_PRO_PLANS.map((plan) => plan.productId);

export interface AppStoreProduct {
  identifier: string;
  title: string;
  description: string;
  priceString: string;
  price: number;
  currencyCode: string;
  type: 'consumable' | 'nonConsumable' | 'autoRenewable' | 'nonRenewable' | 'unknown';
  /** Subscriptions: ISO 8601 period (`P1M`, `P1Y`). */
  billingPeriod?: string;
  freeTrialPeriod?: string;
}

export interface AppStoreTransaction {
  transactionId: string;
  originalTransactionId: string;
  productId: string;
  productType: AppStoreProduct['type'];
  purchaseDate: number;
  expirationDate?: number;
  revoked: boolean;
  appAccountToken?: string;
  /** StoreKit's signed transaction (JWS). Diagnostic only: the Worker asks
   *  Apple about the transaction id instead of trusting what the device sends. */
  jws: string;
}

export interface AppStorePurchaseResult {
  status: 'purchased' | 'cancelled' | 'pending' | 'unknown';
  transaction?: AppStoreTransaction;
}

interface AppStoreBillingPlugin {
  getProducts(options: { productIds: string[] }): Promise<{ products: AppStoreProduct[] }>;
  purchase(options: { productId: string; appAccountToken?: string }): Promise<AppStorePurchaseResult>;
  currentEntitlements(): Promise<{ transactions: AppStoreTransaction[] }>;
  unfinished(): Promise<{ transactions: AppStoreTransaction[] }>;
  finish(options: { transactionId: string }): Promise<{ finished: boolean }>;
  sync(): Promise<void>;
  addListener(event: 'transactionUpdated', listener: (transaction: AppStoreTransaction) => void): Promise<PluginListenerHandle>;
}

/** native/app-store-billing (Swift, StoreKit 2). iOS only. */
export const AppStoreBilling = registerPlugin<AppStoreBillingPlugin>('AppStoreBilling');

export function isOwnedPro(transaction: AppStoreTransaction | null | undefined): transaction is AppStoreTransaction {
  return !!transaction && !transaction.revoked
    && APPLE_PRO_PRODUCT_IDS.includes(transaction.productId)
    && (transaction.expirationDate == null || transaction.expirationDate > Date.now());
}

export async function ownedAppleProTransactions(): Promise<AppStoreTransaction[]> {
  const { transactions } = await AppStoreBilling.currentEntitlements();
  return transactions.filter(isOwnedPro);
}

/** Apple's ISO period to the ladder's wording key. */
export function periodPlanId(period: string | undefined): 'monthly' | 'yearly' | null {
  if (period === 'P1M') return 'monthly';
  if (period === 'P1Y' || period === 'P12M') return 'yearly';
  return null;
}
