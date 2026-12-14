import { getGoogleIdToken } from './googleAuth';
import { PlayBilling, type PlayPurchase } from './playBilling';
import { AppStoreBilling, type AppStoreTransaction } from './appStoreBilling';
import { isIosApp } from './platform';
import { withTimeout, notePlaySheet, STORE_TIMEOUT_MS, PURCHASE_TIMEOUT_MS } from './pro';
import { useAuthStore } from '../store/authStore';
import { restorePointPurchases } from './pointPurchases';
import { usePointsStore } from '../store/pointsStore';

usePointsStore.getState().setSubject(useAuthStore.getState().account?.subject ?? null);
useAuthStore.subscribe((state, previous) => {
  if (state.account?.subject !== previous.account?.subject) {
    usePointsStore.getState().setSubject(state.account?.subject ?? null);
  }
});

const BASE = (import.meta.env.VITE_CLOUD_SYNC_URL ?? '').replace(/\/$/, '');
export interface AiJob { id: string; status: 'reserved' | 'queued' | 'complete' | 'failed'; style: string; charged: number; error: string | null;
  /** The result must carry the homedesignerapp.com watermark (free account, cheaper render). */
  watermark?: boolean }
export interface AiRenderStyle { id: string; label: string }
export interface AiState { enabled: boolean; isPro: boolean; freeAvailable: boolean; styles: AiRenderStyle[]; latest: AiJob | null }
export interface PointPack {
  id: string; points: number; playProductId: string; priceCents: number;
  /** Part 56: AI plans / AI edits the pack buys. Absent on an older Worker. */
  approxPlans?: number; approxEdits?: number;
}
export interface PointsState {
  balance: number; features: Record<string, { points: number }>; packs: PointPack[]; cardCheckout: boolean;
  /** Account history; read only to tell an untouched free grant (part 56). */
  lifetime?: { granted: number; purchased: number; spent: number };
  /** Provider-backed tools this server can run. Absent on an older Worker,
   *  which is read as "none" so the app never offers a tool that would 404. */
  available?: { design_review?: boolean; voice_tour?: boolean; plan_design?: boolean; plan_chat?: boolean };
  /** What Pro adds to an account's points, once (1.22.86). Absent on an older
   *  Worker, and then the app makes no claim about it. */
  proBundle?: { points: number; approxPlans?: number; approxEdits?: number };
}

async function aiRequest<T>(path: string, body: unknown, read: (response: Response) => Promise<T>, timeoutMs = 30_000): Promise<T> {
  if (!BASE) throw new Error('AI features are not configured in this build.');
  const subject = useAuthStore.getState().account?.subject;
  if (!subject) throw new Error('Sign in to use AI features.');
  const readRevision = usePointsStore.getState().revision;
  const accountGeneration = usePointsStore.getState().generation;
  const token = await getGoogleIdToken();
  if (subject !== useAuthStore.getState().account?.subject || accountGeneration !== usePointsStore.getState().generation) throw new Error('Account changed. Please reopen AI tools.');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${BASE}${path}`, {
      method: body === undefined ? 'GET' : 'POST', signal: controller.signal,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response.ok) {
      const error = await response.json().catch(() => ({})) as { error?: string };
      throw new Error(error.error || `AI service unavailable (${response.status}).`);
    }
    const value = await read(response);
    if (subject !== useAuthStore.getState().account?.subject || accountGeneration !== usePointsStore.getState().generation) throw new Error('Account changed. Please reopen AI tools.');
    const refreshBalance = body !== undefined && value && typeof value === 'object'
      && Number.isSafeInteger((value as { balance?: unknown }).balance)
      && readRevision !== usePointsStore.getState().revision;
    usePointsStore.getState().observe(subject, path, value, readRevision);
    if (refreshBalance) void aiJson<PointsState>('/v1/points').catch(() => undefined);
    return value;
  } finally { clearTimeout(timer); }
}
/** POST /v1/ai/renders reads up to 2.8 MB and submits to the providers before
 * answering; the Worker stops all of that at 18 s (RENDER_POST_DEADLINE_MS).
 * Wait well past it so a slow upload never makes the app give up first: a
 * dropped connection can cancel the Worker mid-dispatch. The Android build
 * uses the WebView's fetch (CapacitorHttp is off), so this is the only timeout. */
export const RENDER_POST_TIMEOUT_MS = 45_000;
export async function aiJson<T>(path: string, body?: unknown, timeoutMs?: number): Promise<T> { return aiRequest(path, body, response => response.json() as Promise<T>, timeoutMs); }

export async function imageDataUrl(id: string): Promise<string> {
  const blob = await aiRequest(`/v1/ai/renders/${id}/image`, undefined, response => response.blob());
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read the AI image.'));
    reader.readAsDataURL(blob);
  });
}

async function claimPack(purchase: PlayPurchase) {
  if (purchase.purchaseState !== 1) throw new Error('Payment is pending. Restore point purchases after Google Play completes it.');
  await aiJson('/v1/points/play/claim', { purchaseToken: purchase.purchaseToken });
}
async function playAccountId(subject: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`homedesigner-play:${subject}`));
  return [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
/** Buy `pack` through Google Play. `onSheet` (measurement only) is called once
 * when the Play purchase sheet was reached (src/lib/pro.ts reachedPlaySheet),
 * the same whether the user then paid, cancelled, left a pending payment or hit
 * an error, so it can never say what happened on the sheet. */
export async function buyPlayPoints(pack: PointPack, onSheet?: () => void) {
  if (isIosApp()) return buyApplePoints(pack, onSheet);
  const subject = useAuthStore.getState().account?.subject;
  if (!subject) throw new Error('Sign in before buying AI points.');
  const obfuscatedAccountId = await playAccountId(subject);
  if (subject !== useAuthStore.getState().account?.subject) throw new Error('Account changed. Please try again.');
  const result = await withTimeout(PlayBilling.purchase({
    productId: pack.playProductId,
    obfuscatedAccountId,
  }), PURCHASE_TIMEOUT_MS,
    'Purchase is still pending. Use Restore point purchases before buying again.').catch((error: unknown) => {
    notePlaySheet({ status: 'rejected', reason: error }, onSheet);
    throw error;
  });
  notePlaySheet({ status: 'fulfilled' }, onSheet);
  if (subject !== useAuthStore.getState().account?.subject) throw new Error('Account changed. Sign back in and restore point purchases.');
  if (!result.purchase) throw new Error('No completed purchase returned.');
  await claimPack(result.purchase);
}
export async function restorePlayPoints() {
  if (isIosApp()) return restoreApplePoints();
  const subject = useAuthStore.getState().account?.subject;
  if (!subject) throw new Error('Sign in before restoring AI points.');
  const { purchases } = await withTimeout(PlayBilling.getPurchases(), STORE_TIMEOUT_MS, 'Google Play did not respond.');
  await restorePointPurchases(purchases, claimPack, () => subject === useAuthStore.getState().account?.subject);
}

// --- iPhone: point packs through the App Store ------------------------------
// The twin of the Play functions above (which hand over to these on iOS, so
// every dialog keeps calling one name). Packs are consumables with the same
// product ids as on Play. The purchase carries an appAccountToken made from
// the account, the Worker credits the points after checking with Apple, and
// only then is the transaction finished: an unfinished one stays in
// `unfinished()` and is credited by the next restore.

const POINT_PRODUCT = /^points_(2000|6000|15000)(_pro)?$/;

/** Must match appleAccountToken() in workers/design-sync/src/apple.ts. */
export async function appleAccountToken(subject: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`homedesigner-apple:${subject}`)));
  const b = digest.slice(0, 16);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = [...b].map(byte => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function claimApplePack(transaction: AppStoreTransaction) {
  await aiJson('/v1/points/apple/claim', { transactionId: transaction.transactionId });
  // Credited (or already credited to this account): safe to finish now.
  await withTimeout(AppStoreBilling.finish({ transactionId: transaction.transactionId }), STORE_TIMEOUT_MS, 'The App Store did not respond.')
    .catch(() => undefined);
}

async function buyApplePoints(pack: PointPack, onSheet?: () => void) {
  const subject = useAuthStore.getState().account?.subject;
  if (!subject) throw new Error('Sign in before buying AI points.');
  const appAccountToken = await appleAccountToken(subject);
  if (subject !== useAuthStore.getState().account?.subject) throw new Error('Account changed. Please try again.');
  const result = await withTimeout(AppStoreBilling.purchase({ productId: pack.playProductId, appAccountToken }),
    PURCHASE_TIMEOUT_MS, 'Purchase is still pending. Use Restore point purchases before buying again.');
  // The App Store sheet was reached whatever happened on it (measurement only).
  onSheet?.();
  if (result.status === 'cancelled') throw new Error('Purchase cancelled.');
  if (result.status === 'pending') throw new Error('Payment is pending. Restore point purchases after the App Store completes it.');
  if (subject !== useAuthStore.getState().account?.subject) throw new Error('Account changed. Sign back in and restore point purchases.');
  if (result.status !== 'purchased' || !result.transaction) throw new Error('No completed purchase returned.');
  await claimApplePack(result.transaction);
}

async function restoreApplePoints() {
  const subject = useAuthStore.getState().account?.subject;
  if (!subject) throw new Error('Sign in before restoring AI points.');
  const { transactions } = await withTimeout(AppStoreBilling.unfinished(), STORE_TIMEOUT_MS, 'The App Store did not respond.');
  const unchanged = () => subject === useAuthStore.getState().account?.subject;
  let failures = 0;
  let firstError = '';
  for (const transaction of transactions) {
    if (!unchanged()) throw new Error('Account changed. Sign back in and restore point purchases.');
    if (!POINT_PRODUCT.test(transaction.productId) || transaction.revoked) continue;
    try { await claimApplePack(transaction); }
    catch (error) {
      failures++;
      if (!firstError) firstError = error instanceof Error ? error.message : 'Restore failed.';
    }
  }
  if (failures) throw new Error(`${failures} point purchase(s) could not be restored. Other valid purchases were processed. ${firstError}`);
}

/** The store's own localised price for a pack ('' when the store cannot say). */
export async function storePointPrice(productId: string): Promise<string> {
  if (isIosApp()) {
    const { products } = await withTimeout(AppStoreBilling.getProducts({ productIds: [productId] }), STORE_TIMEOUT_MS, 'Store unavailable');
    return products[0]?.priceString ?? '';
  }
  const { product } = await withTimeout(PlayBilling.getProduct({ productId }), STORE_TIMEOUT_MS, 'Store unavailable');
  return product?.priceString ?? '';
}
