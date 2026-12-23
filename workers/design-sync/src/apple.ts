import { decodeJwt, importPKCS8, SignJWT } from 'jose';

/**
 * App Store Server API client for the iOS app's purchases: the twin of the
 * Google Play Developer API calls in index.ts.
 *
 * The device sends only a transaction id. Nothing it says about the purchase
 * is trusted: this asks Apple for the transaction over TLS, authenticated
 * with an In-App Purchase key (App Store Connect -> Users and Access ->
 * Integrations -> In-App Purchase). Apple's answer is a signed JWS; because it
 * came straight from Apple over TLS, its payload is read without re-checking
 * the certificate chain.
 *
 * TestFlight and App Review buy in Apple's sandbox, so a transaction the
 * production API does not know is looked up in the sandbox too. Sandbox
 * purchases are recorded with environment = 'Sandbox' and unlock like real
 * ones (App Review must be able to test Pro); they are never counted as sales.
 */

export const APPLE_BUNDLE_ID = 'com.homedesignerapp.app'; // com.homedesigner.app was already taken on the App Store

/** The Pro ladder in App Store Connect (same ids as Google Play). */
export const APPLE_PRO_PRODUCT_IDS: ReadonlySet<string> = new Set(['pro_lifetime', 'pro_monthly', 'pro_yearly']);

export interface AppleEnv {
  APPLE_IAP_KEY_ID?: string;
  APPLE_IAP_ISSUER_ID?: string;
  /** The In-App Purchase key's .p8 contents (PKCS#8 PEM). */
  APPLE_IAP_PRIVATE_KEY?: string;
}

export function appleConfigured(env: AppleEnv): boolean {
  return !!(env.APPLE_IAP_KEY_ID && env.APPLE_IAP_ISSUER_ID && env.APPLE_IAP_PRIVATE_KEY);
}

const HOSTS = {
  Production: 'https://api.storekit.itunes.apple.com',
  Sandbox: 'https://api.storekit-sandbox.itunes.apple.com',
} as const;
type AppleEnvironment = keyof typeof HOSTS;

let cachedToken: { value: string; expires: number; kid: string } | null = null;

async function apiToken(env: AppleEnv): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cachedToken && cachedToken.kid === env.APPLE_IAP_KEY_ID && cachedToken.expires - 60 > now) return cachedToken.value;
  const key = await importPKCS8(String(env.APPLE_IAP_PRIVATE_KEY).replace(/\\n/g, '\n').trim(), 'ES256');
  const expires = now + 20 * 60; // Apple allows at most 60 minutes.
  const value = await new SignJWT({ bid: APPLE_BUNDLE_ID })
    .setProtectedHeader({ alg: 'ES256', kid: String(env.APPLE_IAP_KEY_ID), typ: 'JWT' })
    .setIssuer(String(env.APPLE_IAP_ISSUER_ID))
    .setIssuedAt(now)
    .setExpirationTime(expires)
    .setAudience('appstoreconnect-v1')
    .sign(key);
  cachedToken = { value, expires, kid: String(env.APPLE_IAP_KEY_ID) };
  return value;
}

export class AppleNotFound extends Error {}

async function appleGet(env: AppleEnv, path: string): Promise<{ body: Record<string, unknown>; environment: AppleEnvironment }> {
  const token = await apiToken(env);
  for (const environment of ['Production', 'Sandbox'] as const) {
    const response = await fetch(`${HOSTS[environment]}${path}`, { headers: { Authorization: `Bearer ${token}` } });
    if (response.status === 404) continue; // not in this environment: try the sandbox
    if (!response.ok) throw new Error(`App Store Server API ${response.status}`);
    return { body: await response.json() as Record<string, unknown>, environment };
  }
  throw new AppleNotFound('Apple does not know this transaction.');
}

/** The fields of Apple's JWSTransactionDecodedPayload this app uses. */
export interface AppleTransactionInfo {
  transactionId: string;
  originalTransactionId: string;
  productId: string;
  bundleId: string;
  purchaseDate?: number;
  expiresDate?: number;
  revocationDate?: number;
  appAccountToken?: string;
  quantity?: number;
  type?: string;
  environment?: string;
}

export function readTransactionInfo(signed: unknown): AppleTransactionInfo | null {
  if (typeof signed !== 'string') return null;
  try {
    const payload = decodeJwt(signed) as Record<string, unknown>;
    if (typeof payload.transactionId !== 'string' || typeof payload.productId !== 'string') return null;
    return {
      transactionId: payload.transactionId,
      originalTransactionId: String(payload.originalTransactionId ?? payload.transactionId),
      productId: payload.productId,
      bundleId: String(payload.bundleId ?? ''),
      purchaseDate: typeof payload.purchaseDate === 'number' ? payload.purchaseDate : undefined,
      expiresDate: typeof payload.expiresDate === 'number' ? payload.expiresDate : undefined,
      revocationDate: typeof payload.revocationDate === 'number' ? payload.revocationDate : undefined,
      appAccountToken: typeof payload.appAccountToken === 'string' ? payload.appAccountToken.toLowerCase() : undefined,
      quantity: typeof payload.quantity === 'number' ? payload.quantity : undefined,
      type: typeof payload.type === 'string' ? payload.type : undefined,
      environment: typeof payload.environment === 'string' ? payload.environment : undefined,
    };
  } catch {
    return null;
  }
}

export interface AppleVerification {
  active: boolean;
  productId: string | null;
  transactionId: string | null;
  originalTransactionId: string | null;
  purchasedAt: number | null;
  expiresAt: number | null;
  environment: string | null;
  appAccountToken: string | null;
}

const INACTIVE: AppleVerification = {
  active: false, productId: null, transactionId: null, originalTransactionId: null,
  purchasedAt: null, expiresAt: null, environment: null, appAccountToken: null,
};

/** Subscription states from Apple that still unlock Pro: active (1),
 *  billing retry (3, Apple is still trying to charge) and grace period (4). */
const LIVE_SUBSCRIPTION_STATUS = new Set([1, 3, 4]);

/**
 * Ask Apple about one transaction and say whether it unlocks Pro now.
 * `allowed` limits which products count (Pro by default).
 */
export async function verifyAppleTransaction(
  env: AppleEnv,
  transactionId: string,
  allowed: ReadonlySet<string> = APPLE_PRO_PRODUCT_IDS,
  now = Date.now(),
): Promise<AppleVerification> {
  let lookup;
  try {
    lookup = await appleGet(env, `/inApps/v1/transactions/${encodeURIComponent(transactionId)}`);
  } catch (error) {
    if (error instanceof AppleNotFound) return INACTIVE;
    throw error;
  }
  const info = readTransactionInfo(lookup.body.signedTransactionInfo);
  if (!info || info.bundleId !== APPLE_BUNDLE_ID || !allowed.has(info.productId)) return INACTIVE;
  const base: AppleVerification = {
    active: false,
    productId: info.productId,
    transactionId: info.transactionId,
    originalTransactionId: info.originalTransactionId,
    purchasedAt: info.purchaseDate ?? null,
    expiresAt: info.expiresDate ?? null,
    environment: info.environment ?? lookup.environment,
    appAccountToken: info.appAccountToken ?? null,
  };
  if (info.revocationDate) return base;
  if (info.type !== 'Auto-Renewable Subscription') {
    // Lifetime (non-consumable) and point packs (consumable): owned unless refunded.
    return { ...base, active: true };
  }
  // A subscription: the transaction the device holds may be an old renewal.
  // Apple's subscription status for the original transaction is the truth.
  const status = await appleGet(env, `/inApps/v1/subscriptions/${encodeURIComponent(info.originalTransactionId)}`);
  const groups = Array.isArray(status.body.data) ? status.body.data as Array<Record<string, unknown>> : [];
  for (const group of groups) {
    const last = Array.isArray(group.lastTransactions) ? group.lastTransactions as Array<Record<string, unknown>> : [];
    for (const entry of last) {
      if (String(entry.originalTransactionId) !== info.originalTransactionId) continue;
      const latest = readTransactionInfo(entry.signedTransactionInfo);
      const live = LIVE_SUBSCRIPTION_STATUS.has(Number(entry.status));
      return {
        ...base,
        active: live && !latest?.revocationDate,
        transactionId: latest?.transactionId ?? base.transactionId,
        productId: latest?.productId ?? base.productId,
        expiresAt: latest?.expiresDate ?? base.expiresAt,
      };
    }
  }
  // No status row: fall back to the transaction's own expiry.
  return { ...base, active: !!info.expiresDate && info.expiresDate > now };
}

/** Apple transaction ids are decimal strings. */
export function validTransactionId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9]{1,30}$/.test(value);
}
