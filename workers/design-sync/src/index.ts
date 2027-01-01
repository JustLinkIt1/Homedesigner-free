import { createRemoteJWKSet, importPKCS8, jwtVerify, SignJWT } from 'jose';
import { fal } from '@fal-ai/client';

import {
  CommunityError, listThreads, readThread, readProfile, readMe, updateMe,
  createThread, createPost, editPost, reportPost, moderate, listReports, erasePerson,
  uploadCommunityImage, removeAvatar, readCommunityImage,
} from './community';
import {
  FEATURES, PACKS, PRO_DISCOUNT, TYPICAL_ROOM_POINTS, readAccount, freeGrantFor, grantFreePoints, runMetered,
  creditPurchase, packById, packPriceCents, erasePoints, packWorkCounts, grantProPoints, PRO_BUNDLE_POINTS, refundPoints, spendPoints,
} from './points';
import {
  MAX_ROOMS_PER_CALL, generateRoomNames, generateColourScheme,
  generateListingDescription, validRoomSummaries,
} from './ai-features';
import {
  REVIEW_MAX_TOKENS, REVIEW_SCHEMA, TOUR_MAX_TOKENS, TOUR_SCHEMA, DEFAULT_VOICE_ID,
  describePlan, planImageBase64, reviewFocus, reviewPrompt, roomLabels, speechLanguage,
  tourPrompt, validVoiceId, validateReview, validateTourScript,
} from './ai-advisor';
import { claudeJson, claudeText, elevenLabsSpeech, planFailureLabel, unavailableDetail, toBase64, type ClaudeUsage, type PlanFailureLabel } from './ai-providers';
import {
  MAX_PREVIOUS_PLAN_CHARS, PLAN_MAX_TOKENS, PLAN_SCHEMA, compilePlan, planBrief, planChange, planPrompt,
  sanitizePlan, type PlanSource,
} from './ai-plan';
import {
  CHAT_MAX_TOKENS, CHAT_MODEL, CHAT_SCHEMA, CHAT_TOO_LONG, CHAT_USD_PER_TOKEN, chatCapabilityText, chatHistory, chatLanguage, chatPlanText, chatPrompt, chatRequest,
  knowsNewChatOps, logUnmet, sanitizeChat,
} from './ai-chat';
import {
  ASSIST_MAX_USD, AssistFailed, MAX_FREE_PER_DAY, MAX_FREE_PER_DAY_PRO, assist, freeToday, noteCall, purgeAssistCalls, readAssist, takeSecondGo,
  type AssistOutcome, type AssistUsage,
} from './ai-assistant';
import Anthropic from '@anthropic-ai/sdk';
import { stripeSignatureValid } from './stripe';
import { appleConfigured, validTransactionId, verifyAppleTransaction, type AppleVerification } from './apple';
import { SHARED_PLAN_PATH, countSharedPlanOpen, readSharedPlan } from './shared-plans';
import { recordHdEvents, purgeOldHdEvents } from './hd-events';
import { answerDesignChat } from './design-chat';
import { PLAY_ENTITLED_ROWS_SQL, syncPlayRefunds } from './play-refunds';
import { ownerDashboard, ownerSnapshotUpload } from './owner';
import { ownerAsk } from './owner-ask';
import {
  UNSUBSCRIBE_HEADERS, eraseEmailConsent, getEmailConsent, postEmailConsent,
  unsubscribeLinkPage, unsubscribeOneClick,
} from './email-consent';
import {
  RenderError, validRenderId, validRenderImage, readRender,
  reserveRender, dispatchRender, refreshRender, publicRender, freeRenderAvailable,
  validRenderStyle, validRenderView, RENDER_STYLES, renderAvailable, deliverRender, sweepStaleRenders,
  RENDER_POST_DEADLINE_MS,
} from './ai-render';
import {
  PRO_ENTITLEMENT_ID, liveEntitlements, matchesProEntitlement, proIdsFromCatalogue,
  activePlaySubscriptionProduct,
  type ActiveEntitlementItem, type CatalogueEntitlement,
} from './entitlements';

interface Env {
  USER_DATA: R2Bucket;
  MODEL_ASSETS: R2Bucket;
  GOOGLE_WEB_CLIENT_ID: string;
  REVENUECAT_PROJECT_ID: string;
  REVENUECAT_SECRET_KEY: string;
  /** Optional override for `PRO_ENTITLEMENT_ID` — set it if the Pro entitlement
   *  is ever recreated in the RevenueCat dashboard. */
  REVENUECAT_PRO_ENTITLEMENT_ID?: string;
  /** JSON key for a Play Console service account with order/purchase access. */
  GOOGLE_PLAY_SERVICE_ACCOUNT_JSON: string;
  /** App Store Server API (iOS purchases): an In-App Purchase key from App
   *  Store Connect. Without all three, /v1/apple/* answer 503. */
  APPLE_IAP_KEY_ID?: string;
  APPLE_IAP_ISSUER_ID?: string;
  APPLE_IAP_PRIVATE_KEY?: string;
  FAL_KEY: string;
  /** Explicit rollout/circuit-breaker switch. Unset leaves paid generation off. */
  AI_RENDER_ENABLED?: string;
  /** Workers AI, used only by the Model Studio metadata assistant. */
  AI: Ai;
  /** Claude, for the designer review and the voice-tour script. Absent means
   *  both features are off and the client hides them. */
  ANTHROPIC_API_KEY?: string;
  /** The website's free design chat (src/design-chat.ts). Anything but 'true' is off. */
  DESIGN_CHAT_ENABLED?: string;
  /** ElevenLabs, for the voice-tour narration. Absent means no voice tour. */
  ELEVENLABS_API_KEY?: string;
  /** Optional narration voice from the ElevenLabs account's library. */
  ELEVENLABS_VOICE_ID?: string;
  MODEL_ADMIN_EMAIL: string;
  MODEL_ADMIN_SUBJECT?: string;
  MODEL_CATALOG_PUBLIC_BASE: string;
  USER_READ_LIMITER: RateLimit;
  USER_WRITE_LIMITER: RateLimit;
  /** Forum storage. D1, not R2 — see migrations/0001_community.sql. */
  COMMUNITY: D1Database;
  /** Bootstrap forum moderator, by verified Google email. */
  COMMUNITY_ADMIN_EMAIL: string;
  /** Card checkout for point packs. Absent means the web rail is simply off --
   *  Play keeps working, and the client hides card checkout rather than
   *  offering a button that 500s. */
  STRIPE_SECRET_KEY?: string;
  /** `whsec_...`, from the Stripe dashboard endpoint. Without it no webhook is
   *  trusted, so a missing value fails closed rather than crediting freely. */
  STRIPE_WEBHOOK_SECRET?: string;
  /** HMAC key for the email unsubscribe links (src/email-consent.ts). Set once
   *  with `wrangler secret put` and never rotated: changing it kills every link
   *  already sent. Absent means the unsubscribe routes answer 503. */
  UNSUBSCRIBE_SECRET?: string;
  /** Owner dashboard (src/owner.ts): verified Google emails, comma-separated.
   *  Unset or empty means nobody, and /v1/owner/dashboard is a plain 404. */
  OWNER_EMAILS?: string;
  /** HMAC key the owner's PC signs sales snapshots with (tools/owner-snapshot.py).
   *  Unset (or under 32 characters) means /v1/owner/snapshot is a plain 404. */
  OWNER_SNAPSHOT_SECRET?: string;
}

interface AuthIdentity {
  subject: string;
  email: string | null;
  emailVerified: boolean;
}

interface ProjectRecord {
  id: string;
  name: string;
  updatedAt: number;
  thumbnail?: string;
  snapshot: unknown;
}

interface Tombstone {
  id: string;
  updatedAt: number;
}

const googleKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const allowedOrigins = new Set([
  'https://localhost',
  'capacitor://localhost',
  'https://homedesignerapp.com',
  'https://www.homedesignerapp.com',
  'https://justlinkit1.github.io',
]);

function cors(request: Request): HeadersInit {
  const origin = request.headers.get('Origin') ?? '';
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Max-Age': '86400',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    Vary: 'Origin',
  };
  if (allowedOrigins.has(origin)) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}

function json(request: Request, body: unknown, status = 200, extraHeaders: HeadersInit = {}): Response {
  const headers = new Headers(cors(request));
  new Headers(extraHeaders).forEach((value, name) => headers.set(name, value));
  return Response.json(body, { status, headers });
}

async function authenticate(request: Request, env: Env): Promise<AuthIdentity> {
  const header = request.headers.get('Authorization') ?? '';
  if (!header.startsWith('Bearer ')) throw new Error('Unauthorized');
  const { payload } = await jwtVerify(header.slice(7), googleKeys, {
    audience: env.GOOGLE_WEB_CLIENT_ID,
    issuer: ['https://accounts.google.com', 'accounts.google.com'],
  });
  if (!payload.sub) throw new Error('Unauthorized');
  return {
    subject: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : null,
    emailVerified: payload.email_verified === true,
  };
}

function requireModelAdmin(identity: AuthIdentity, env: Env): void {
  const expectedEmail = env.MODEL_ADMIN_EMAIL?.trim().toLowerCase();
  const expectedSubject = env.MODEL_ADMIN_SUBJECT?.trim();
  if (
    !identity.emailVerified ||
    !expectedEmail ||
    identity.email?.toLowerCase() !== expectedEmail ||
    (expectedSubject && identity.subject !== expectedSubject)
  ) {
    throw new Error('Forbidden');
  }
}

function validId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{6,100}$/.test(id);
}

function validTime(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function isProject(value: unknown): value is ProjectRecord {
  if (!value || typeof value !== 'object') return false;
  const p = value as Partial<ProjectRecord>;
  return validId(p.id) && typeof p.name === 'string' && p.name.length <= 200 &&
    validTime(p.updatedAt) && p.snapshot !== undefined &&
    (p.thumbnail === undefined || (typeof p.thumbnail === 'string' && p.thumbnail.length <= 150_000));
}

function isTombstone(value: unknown): value is Tombstone {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<Tombstone>;
  return validId(item.id) && validTime(item.updatedAt);
}

async function readJson<T>(bucket: R2Bucket, key: string): Promise<T | null> {
  const object = await bucket.get(key);
  return object ? object.json<T>() : null;
}

async function listAll(bucket: R2Bucket, prefix: string): Promise<R2Object[]> {
  const objects: R2Object[] = [];
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ prefix, cursor, limit: 1000 });
    objects.push(...page.objects);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor && objects.length < 1250);
  return objects;
}

async function sync(request: Request, env: Env, subject: string): Promise<Response> {
  const length = Number(request.headers.get('Content-Length') ?? 0);
  if (length > 12_000_000) return json(request, { error: 'Payload too large' }, 413);
  const text = await request.text();
  if (text.length > 12_000_000) return json(request, { error: 'Payload too large' }, 413);
  const input = JSON.parse(text) as { projects?: unknown[]; tombstones?: unknown[] };
  const projects = (input.projects ?? []).filter(isProject).slice(0, 250);
  const tombstones = (input.tombstones ?? []).filter(isTombstone).slice(0, 250);
  const prefix = `users/${subject}/`;

  for (const project of projects) {
    const projectKey = `${prefix}projects/${project.id}.json`;
    const deletedKey = `${prefix}deleted/${project.id}.json`;
    const [stored, deleted] = await Promise.all([
      readJson<ProjectRecord>(env.USER_DATA, projectKey),
      readJson<Tombstone>(env.USER_DATA, deletedKey),
    ]);
    if ((!stored || project.updatedAt > stored.updatedAt) && (!deleted || project.updatedAt > deleted.updatedAt)) {
      await env.USER_DATA.put(projectKey, JSON.stringify(project), { httpMetadata: { contentType: 'application/json' } });
      if (deleted) await env.USER_DATA.delete(deletedKey);
    }
  }

  for (const deleted of tombstones) {
    const projectKey = `${prefix}projects/${deleted.id}.json`;
    const deletedKey = `${prefix}deleted/${deleted.id}.json`;
    const [stored, storedDeletion] = await Promise.all([
      readJson<ProjectRecord>(env.USER_DATA, projectKey),
      readJson<Tombstone>(env.USER_DATA, deletedKey),
    ]);
    if ((!storedDeletion || deleted.updatedAt > storedDeletion.updatedAt) && (!stored || deleted.updatedAt >= stored.updatedAt)) {
      await env.USER_DATA.put(deletedKey, JSON.stringify(deleted), { httpMetadata: { contentType: 'application/json' } });
      if (stored) await env.USER_DATA.delete(projectKey);
    }
  }

  const [projectObjects, deletionObjects] = await Promise.all([
    listAll(env.USER_DATA, `${prefix}projects/`),
    listAll(env.USER_DATA, `${prefix}deleted/`),
  ]);
  const mergedProjects = (await Promise.all(projectObjects.map((item) => readJson<ProjectRecord>(env.USER_DATA, item.key))))
    .filter((item): item is ProjectRecord => item !== null);
  const mergedTombstones = (await Promise.all(deletionObjects.map((item) => readJson<Tombstone>(env.USER_DATA, item.key))))
    .filter((item): item is Tombstone => item !== null);
  return json(request, { projects: mergedProjects, tombstones: mergedTombstones });
}

interface RevenueCatActiveEntitlements {
  items?: ActiveEntitlementItem[];
}

const PLAY_PACKAGE_NAME = 'com.homedesigner.app';
const PLAY_PRO_PRODUCTS = new Set(['pro_lifetime', 'pro_yearly', 'pro_monthly']);
const PLAY_VERIFY_CACHE_MS = 6 * 60 * 60 * 1000;

/**
 * Play consumable products for point packs, mapped to the pack they credit.
 *
 * **Why each pack needs TWO products.** Pro's 30% discount cannot be delivered
 * on Play as a discount. A Play "offer" on a one-time product never reaches the
 * app: the billing library reads only the singular
 * `getOneTimePurchaseOfferDetails()`, which Play leaves EMPTY when the price
 * lives on a purchase option -- confirmed at runtime on a Play-installed build,
 * and the cause of the priceless, unsellable Pro products fixed earlier. So the
 * only way a discounted price reaches an Android buyer is a separate product
 * carrying that price as its base price.
 *
 * Stripe has no such constraint and computes the discount server-side, which is
 * why the web rail needs no parallel SKUs.
 *
 * `pro: true` products are checked against the buyer's real entitlement before
 * crediting -- otherwise the discounted SKU is simply the cheap SKU for
 * everyone.
 */
const PLAY_POINT_PRODUCTS: ReadonlyMap<string, { packId: string; pro: boolean }> = new Map([
  ['points_2000', { packId: 'points_2000', pro: false }],
  ['points_6000', { packId: 'points_6000', pro: false }],
  ['points_15000', { packId: 'points_15000', pro: false }],
  ['points_2000_pro', { packId: 'points_2000', pro: true }],
  ['points_6000_pro', { packId: 'points_6000', pro: true }],
  ['points_15000_pro', { packId: 'points_15000', pro: true }],
]);

const PLAY_POINT_PRODUCT_IDS: ReadonlySet<string> = new Set(PLAY_POINT_PRODUCTS.keys());

interface PlayServiceAccount {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

interface PlayProductPurchaseV2 {
  productLineItem?: Array<{
    productId?: string;
    productOfferDetails?: { quantity?: number; consumptionState?: string };
  }>;
  purchaseStateContext?: { purchaseState?: string };
  orderId?: string;
  purchaseCompletionTime?: string;
  acknowledgementState?: string;
  obfuscatedExternalAccountId?: string;
}

async function boundedBody(source: Request | Response, max: number): Promise<ArrayBuffer> {
  const reader = source.body?.getReader();
  if (!reader) throw new RenderError('Empty image request.');
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > max) { await reader.cancel(); throw new RenderError('Image is too large.', 413); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; }
  return result.buffer;
}

interface PlaySubscriptionPurchaseV2 {
  subscriptionState?: string;
  acknowledgementState?: string;
  latestOrderId?: string;
  startTime?: string;
  lineItems?: Array<{ productId?: string; expiryTime?: string }>;
}

interface StoredPlayPurchase {
  purchase_token: string;
  product_id: string;
  account_subject: string | null;
  status: 'active' | 'revoked';
  last_verified_at: number;
}

let playAccessToken: { value: string; expiresAt: number } | null = null;

function validPurchaseToken(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 20 && value.length <= 4096
    && /^[A-Za-z0-9._:-]+$/.test(value);
}

async function playAccountId(subject: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`homedesigner-play:${subject}`),
  );
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function getPlayAccessToken(env: Env): Promise<string> {
  if (playAccessToken && playAccessToken.expiresAt > Date.now() + 60_000) {
    return playAccessToken.value;
  }
  let service: PlayServiceAccount;
  try {
    service = JSON.parse(env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON) as PlayServiceAccount;
  } catch {
    throw new Error('Play verification credentials are not configured');
  }
  if (!service.client_email || !service.private_key) {
    throw new Error('Play verification credentials are incomplete');
  }
  const tokenUri = service.token_uri || 'https://oauth2.googleapis.com/token';
  const now = Math.floor(Date.now() / 1000);
  const key = await importPKCS8(service.private_key, 'RS256');
  const assertion = await new SignJWT({
    scope: 'https://www.googleapis.com/auth/androidpublisher',
  })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(service.client_email)
    .setAudience(tokenUri)
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(key);
  const response = await fetch(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!response.ok) throw new Error('Google rejected the Play service account');
  const result = await response.json() as { access_token?: string; expires_in?: number };
  if (!result.access_token) throw new Error('Google returned no Play access token');
  playAccessToken = {
    value: result.access_token,
    expiresAt: Date.now() + Math.max(60, result.expires_in ?? 3600) * 1000,
  };
  return result.access_token;
}

async function acknowledgePlayPurchase(
  env: Env,
  accessToken: string,
  productId: string,
  purchaseToken: string,
): Promise<void> {
  const response = await fetch(
    `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PLAY_PACKAGE_NAME}` +
      `/purchases/products/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}:acknowledge`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: '{}',
    },
  );
  if (!response.ok) throw new Error(`Google Play acknowledgement failed (${response.status})`);
}

async function consumePlayPurchase(
  accessToken: string,
  productId: string,
  purchaseToken: string,
): Promise<void> {
  const response = await fetch(
    `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PLAY_PACKAGE_NAME}` +
      `/purchases/products/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}:consume`,
    { method: 'POST', headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!response.ok) throw new Error(`Google Play consumption failed (${response.status})`);
}

async function acknowledgePlaySubscription(
  accessToken: string,
  productId: string,
  purchaseToken: string,
): Promise<void> {
  const response = await fetch(
    `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PLAY_PACKAGE_NAME}` +
      `/purchases/subscriptions/${encodeURIComponent(productId)}/tokens/${encodeURIComponent(purchaseToken)}:acknowledge`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: '{}',
    },
  );
  if (!response.ok) throw new Error(`Google Play subscription acknowledgement failed (${response.status})`);
}

async function verifyPlayToken(
  env: Env,
  purchaseToken: string,
  // Which products this call is willing to recognise. Defaults to the Pro set
  // so every existing caller keeps its exact behaviour; the points rail passes
  // its own set. A receipt for a product outside the set reports inactive
  // rather than being trusted on the strength of Google saying "PURCHASED" --
  // that is what stops a points receipt being redeemed as a Pro unlock, and
  // vice versa.
  allowed: ReadonlySet<string> = PLAY_PRO_PRODUCTS,
  acknowledge = true,
): Promise<{
  active: boolean;
  productId: string | null;
  orderId: string | null;
  purchasedAt: number | null;
  obfuscatedAccountId: string | null;
  consumed: boolean;
  quantity: number;
}> {
  const accessToken = await getPlayAccessToken(env);
  const response = await fetch(
    `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PLAY_PACKAGE_NAME}` +
      `/purchases/productsv2/tokens/${encodeURIComponent(purchaseToken)}`,
    { headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' } },
  );
  // A subscription token is not present in productsv2. Only after that API
  // confirms it does not know the token do we try subscriptionsv2.
  if (response.status === 400 || response.status === 404) {
    const subscriptionResponse = await fetch(
      `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PLAY_PACKAGE_NAME}` +
        `/purchases/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`,
      { headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' } },
    );
    if (subscriptionResponse.status === 400 || subscriptionResponse.status === 404) {
      return {
        active: false, productId: null, orderId: null, purchasedAt: null,
        obfuscatedAccountId: null, consumed: false, quantity: 0,
      };
    }
    if (!subscriptionResponse.ok) {
      throw new Error(`Google Play subscription verification failed (${subscriptionResponse.status})`);
    }
    const subscription = await subscriptionResponse.json() as PlaySubscriptionPurchaseV2;
    const productId = activePlaySubscriptionProduct(subscription, allowed, Date.now());
    const active = productId !== null;
    if (active && subscription.acknowledgementState === 'ACKNOWLEDGEMENT_STATE_PENDING') {
      await acknowledgePlaySubscription(accessToken, productId, purchaseToken);
    }
    return {
      active,
      productId,
      orderId: subscription.latestOrderId ?? null,
      purchasedAt: subscription.startTime ? Date.parse(subscription.startTime) : null,
      obfuscatedAccountId: null,
      consumed: false,
      quantity: 1,
    };
  }
  if (!response.ok) throw new Error(`Google Play verification failed (${response.status})`);
  const purchase = await response.json() as PlayProductPurchaseV2;
  const lineItem = purchase.productLineItem
    ?.find((item) => typeof item.productId === 'string' && allowed.has(item.productId));
  const productId = lineItem?.productId ?? null;
  const active = purchase.purchaseStateContext?.purchaseState === 'PURCHASED' && productId !== null;
  if (active && acknowledge && purchase.acknowledgementState === 'ACKNOWLEDGEMENT_STATE_PENDING') {
    await acknowledgePlayPurchase(env, accessToken, productId, purchaseToken);
  }
  return {
    active,
    productId,
    orderId: purchase.orderId ?? null,
    purchasedAt: purchase.purchaseCompletionTime
      ? Date.parse(purchase.purchaseCompletionTime)
      : null,
    obfuscatedAccountId: purchase.obfuscatedExternalAccountId ?? null,
    consumed: lineItem?.productOfferDetails?.consumptionState === 'CONSUMPTION_STATE_CONSUMED',
    quantity: lineItem?.productOfferDetails?.quantity ?? 1,
  };
}

async function persistPlayVerification(
  env: Env,
  purchaseToken: string,
  result: Awaited<ReturnType<typeof verifyPlayToken>>,
): Promise<void> {
  const now = Date.now();
  if (result.active && result.productId) {
    await env.COMMUNITY.prepare(
      `INSERT INTO play_purchases
        (purchase_token, product_id, order_id, purchased_at, status, last_verified_at)
       VALUES (?, ?, ?, ?, 'active', ?)
       ON CONFLICT(purchase_token) DO UPDATE SET
         product_id = excluded.product_id,
         order_id = COALESCE(excluded.order_id, play_purchases.order_id),
         purchased_at = COALESCE(excluded.purchased_at, play_purchases.purchased_at),
         status = 'active',
         last_verified_at = excluded.last_verified_at`,
    ).bind(purchaseToken, result.productId, result.orderId, result.purchasedAt, now).run();
    return;
  }
  await env.COMMUNITY.prepare(
    `UPDATE play_purchases SET status = 'revoked', last_verified_at = ? WHERE purchase_token = ?`,
  ).bind(now, purchaseToken).run();
}

async function verifyAndPersistPlayPurchase(env: Env, purchaseToken: string) {
  const result = await verifyPlayToken(env, purchaseToken);
  await persistPlayVerification(env, purchaseToken, result);
  return result;
}

async function verifyPlayPurchaseRequest(request: Request, env: Env): Promise<Response> {
  const length = Number(request.headers.get('Content-Length') ?? 0);
  if (length > 8_000) return json(request, { error: 'Payload too large' }, 413);
  const body = await request.json().catch(() => ({})) as { purchaseToken?: unknown };
  if (!validPurchaseToken(body.purchaseToken)) {
    return json(request, { error: 'Invalid purchase token' }, 400);
  }
  const result = await verifyAndPersistPlayPurchase(env, body.purchaseToken);
  return json(request, { active: result.active, productId: result.productId });
}

async function linkPlayPurchaseRequest(
  request: Request,
  env: Env,
  subject: string,
): Promise<Response> {
  const body = await request.json().catch(() => ({})) as { purchaseTokens?: unknown };
  if (!Array.isArray(body.purchaseTokens) || body.purchaseTokens.length === 0 || body.purchaseTokens.length > 10
    || !body.purchaseTokens.every(validPurchaseToken)) {
    return json(request, { error: 'Invalid purchase tokens' }, 400);
  }
  let isPro = false;
  for (const purchaseToken of [...new Set(body.purchaseTokens)]) {
    const result = await verifyAndPersistPlayPurchase(env, purchaseToken);
    if (!result.active) continue;
    const linked = await env.COMMUNITY.prepare(
      `UPDATE play_purchases SET account_subject = ?, linked_at = ?
       WHERE purchase_token = ? AND (account_subject IS NULL OR account_subject = ?)`,
    ).bind(subject, Date.now(), purchaseToken, subject).run();
    if ((linked.meta.changes ?? 0) === 0) {
      return json(request, { error: 'This Play purchase is linked to another account.' }, 409);
    }
    isPro = true;
  }
  return json(request, { isPro });
}

// --- Web purchases made before sign-in ("pay first"). ---------------------------
// The website lets a visitor pay without an account. The paying browser makes
// its own RevenueCat customer id, `web:<32 hex>`, before the card form opens,
// and keeps Pro by that id for as long as RevenueCat says the id owns it.
// Nothing is moved inside RevenueCat. When the buyer signs in, the browser
// sends its id here and this table remembers which account it belongs to, so
// Pro follows the account to Android and to other browsers. RevenueCat is
// asked about the id on every Pro check (revenueCatEntitled), so a refund
// ends Pro here as well. The id is the buyer's only proof of the purchase
// until then: it is never logged.
const WEB_CUSTOMER_ID = /^web:[0-9a-f]{32}$/;
/** Claimed ids asked per Pro check. One buyer has one; this bounds the
 *  RevenueCat reads for an account that claimed several. */
const WEB_LINKS_CHECKED = 5;

async function webLinkEntitled(env: Env, subject: string): Promise<boolean> {
  const rows = await env.COMMUNITY.prepare(
    `SELECT web_customer_id FROM web_purchase_links
     WHERE account_subject = ? ORDER BY linked_at DESC LIMIT ?`,
  ).bind(subject, WEB_LINKS_CHECKED).all<{ web_customer_id: string }>().catch((error: unknown) => {
    // The table arrives with migration 0019. Where it is missing (this worker
    // deployed before the migration ran, or the database restored to a time
    // before it) no purchase was ever claimed: that is "none", not an outage,
    // and must not turn every Pro check into an error. Anything else throws.
    if (/no such table/i.test(String((error as { message?: unknown } | null)?.message ?? error))) return null;
    throw error;
  });
  if (!rows) return false;
  for (const row of rows.results) {
    if (await revenueCatCustomerEntitled(env, row.web_customer_id)) return true;
  }
  return false;
}

/** POST /v1/web/link { customerId }: the signed-in account claims the purchase
 *  its browser made before sign-in. The first account to claim an id keeps it;
 *  an id that never paid (or was refunded) is not stored and gives nothing.
 *  `hadPro` says the account already owned Pro before this purchase was
 *  claimed, which is how a buyer who paid twice is found and told. */
async function linkWebPurchaseRequest(
  request: Request,
  env: Env,
  subject: string,
): Promise<Response> {
  const length = Number(request.headers.get('Content-Length') ?? 0);
  if (length > 1_000) return json(request, { error: 'Payload too large' }, 413);
  // The header can be missing or wrong, so the body itself is read under the
  // same cap before anything is parsed.
  let body: { customerId?: unknown } | null;
  try {
    body = JSON.parse(new TextDecoder().decode(await boundedBody(request, 1_000))) as { customerId?: unknown } | null;
  } catch (error) {
    if (error instanceof RenderError && error.status === 413) return json(request, { error: 'Payload too large' }, 413);
    body = null;
  }
  const customerId = body?.customerId;
  if (typeof customerId !== 'string' || !WEB_CUSTOMER_ID.test(customerId)) {
    return json(request, { error: 'Invalid purchase id' }, 400);
  }
  const owner = () => env.COMMUNITY.prepare(
    'SELECT account_subject, had_pro FROM web_purchase_links WHERE web_customer_id = ?',
  ).bind(customerId).first<{ account_subject: string; had_pro: number }>();
  const taken = () => json(request, { error: 'This purchase is linked to another account.' }, 409);

  const existing = await owner();
  if (existing && existing.account_subject !== subject) return taken();
  let paid: boolean;
  try {
    paid = await revenueCatCustomerEntitled(env, customerId);
  } catch {
    return json(request, { error: 'Entitlement lookup failed' }, 502);
  }
  if (!paid) return json(request, { linked: false, hadPro: false });

  const now = Date.now();
  if (existing) {
    await env.COMMUNITY.prepare(
      'UPDATE web_purchase_links SET last_verified_at = ? WHERE web_customer_id = ? AND account_subject = ?',
    ).bind(now, customerId, subject).run();
    return json(request, { linked: true, hadPro: existing.had_pro === 1 });
  }
  // Read before the row exists, so this purchase cannot count as its own
  // "already had Pro". The flag is written once and never corrected, so an
  // outage must not be stored as "no" (isProSubject would do that): it answers
  // 502 and stores nothing, and the browser asks again on its next start.
  let hadPro: boolean;
  try {
    hadPro = await playEntitled(env, subject)
      || await appleEntitled(env, subject).catch(() => false)
      || await revenueCatEntitled(env, subject);
  } catch {
    return json(request, { error: 'Entitlement lookup failed' }, 502);
  }
  await env.COMMUNITY.prepare(
    `INSERT INTO web_purchase_links (web_customer_id, account_subject, linked_at, last_verified_at, had_pro)
     VALUES (?, ?, ?, ?, ?) ON CONFLICT(web_customer_id) DO NOTHING`,
  ).bind(customerId, subject, now, now, hadPro ? 1 : 0).run();
  // Two accounts asking at the same moment: the row that got in decides.
  const row = await owner();
  if (!row || row.account_subject !== subject) return taken();
  return json(request, { linked: true, hadPro: row.had_pro === 1 });
}

// --- App Store (iOS) purchases: the twin of the Play routes above. -------------

async function persistAppleVerification(env: Env, result: AppleVerification): Promise<void> {
  if (!result.originalTransactionId || !result.productId || !result.transactionId) return;
  const now = Date.now();
  await env.COMMUNITY.prepare(
    `INSERT INTO apple_purchases
      (original_transaction_id, transaction_id, product_id, purchased_at, expires_at, environment, status, last_verified_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(original_transaction_id) DO UPDATE SET
       transaction_id = excluded.transaction_id,
       product_id = excluded.product_id,
       purchased_at = COALESCE(apple_purchases.purchased_at, excluded.purchased_at),
       expires_at = excluded.expires_at,
       environment = excluded.environment,
       status = excluded.status,
       last_verified_at = excluded.last_verified_at`,
  ).bind(
    result.originalTransactionId, result.transactionId, result.productId, result.purchasedAt,
    result.expiresAt, result.environment, result.active ? 'active' : 'revoked', now,
  ).run();
}

async function verifyAndPersistApple(env: Env, transactionId: string): Promise<AppleVerification> {
  const result = await verifyAppleTransaction(env, transactionId);
  await persistAppleVerification(env, result);
  return result;
}

async function verifyApplePurchaseRequest(request: Request, env: Env): Promise<Response> {
  if (!appleConfigured(env)) return json(request, { error: 'App Store verification is not configured.' }, 503);
  const length = Number(request.headers.get('Content-Length') ?? 0);
  if (length > 2_000) return json(request, { error: 'Payload too large' }, 413);
  const body = await request.json().catch(() => ({})) as { transactionId?: unknown };
  if (!validTransactionId(body.transactionId)) return json(request, { error: 'Invalid transaction id' }, 400);
  const result = await verifyAndPersistApple(env, body.transactionId);
  return json(request, { active: result.active, productId: result.productId });
}

async function linkApplePurchaseRequest(request: Request, env: Env, subject: string): Promise<Response> {
  if (!appleConfigured(env)) return json(request, { error: 'App Store verification is not configured.' }, 503);
  const body = await request.json().catch(() => ({})) as { transactionIds?: unknown };
  if (!Array.isArray(body.transactionIds) || body.transactionIds.length === 0 || body.transactionIds.length > 10
    || !body.transactionIds.every(validTransactionId)) {
    return json(request, { error: 'Invalid transaction ids' }, 400);
  }
  let isPro = false;
  for (const transactionId of [...new Set(body.transactionIds as string[])]) {
    const result = await verifyAndPersistApple(env, transactionId);
    if (!result.active || !result.originalTransactionId) continue;
    const linked = await env.COMMUNITY.prepare(
      `UPDATE apple_purchases SET account_subject = ?, linked_at = ?
       WHERE original_transaction_id = ? AND (account_subject IS NULL OR account_subject = ?)`,
    ).bind(subject, Date.now(), result.originalTransactionId, subject).run();
    if ((linked.meta.changes ?? 0) === 0) {
      return json(request, { error: 'This App Store purchase is linked to another account.' }, 409);
    }
    isPro = true;
  }
  return json(request, { isPro });
}

async function appleEntitled(env: Env, subject: string): Promise<boolean> {
  const rows = await env.COMMUNITY.prepare(
    `SELECT original_transaction_id, transaction_id, last_verified_at, expires_at
     FROM apple_purchases WHERE account_subject = ? AND status = 'active'`,
  ).bind(subject).all<{ original_transaction_id: string; transaction_id: string; last_verified_at: number; expires_at: number | null }>();
  for (const row of rows.results) {
    const fresh = Date.now() - row.last_verified_at <= PLAY_VERIFY_CACHE_MS;
    const unexpired = row.expires_at == null || row.expires_at > Date.now();
    if (fresh && unexpired) return true;
    if (!appleConfigured(env)) return unexpired;
    try {
      if ((await verifyAndPersistApple(env, row.transaction_id)).active) return true;
    } catch {
      // Apple unavailable: keep the last verified grant rather than lock a buyer out.
      if (unexpired) return true;
    }
  }
  return false;
}

type FalEndpoint =
  | 'fal-ai/florence-2-large/more-detailed-caption'
  | 'fal-ai/hunyuan-3d/v3.1/pro/text-to-3d'
  | 'fal-ai/hunyuan-3d/v3.1/rapid/text-to-3d';

type StudioGeneratorId = 'hunyuan-v3.1-pro' | 'hunyuan-v3.1-rapid';

const STUDIO_GENERATOR_ENDPOINTS: Record<StudioGeneratorId, Exclude<FalEndpoint, 'fal-ai/florence-2-large/more-detailed-caption'>> = {
  'hunyuan-v3.1-pro': 'fal-ai/hunyuan-3d/v3.1/pro/text-to-3d',
  'hunyuan-v3.1-rapid': 'fal-ai/hunyuan-3d/v3.1/rapid/text-to-3d',
};

function isStudioGenerationEndpoint(
  value: FalEndpoint | undefined,
): value is Exclude<FalEndpoint, 'fal-ai/florence-2-large/more-detailed-caption'> {
  return value === STUDIO_GENERATOR_ENDPOINTS['hunyuan-v3.1-pro'] ||
    value === STUDIO_GENERATOR_ENDPOINTS['hunyuan-v3.1-rapid'];
}

interface FalTask {
  endpoint: FalEndpoint;
  requestId: string;
  status: 'queued' | 'running' | 'complete' | 'failed';
  error?: string;
}

interface StagedModel {
  key: string;
  bytes: number;
  sha256: string;
  optimized: boolean;
  sourceRequestId?: string;
  thumbnailKey?: string;
  thumbnailMime?: string;
  /** Legacy jobs may still hold Fal's temporary URL. New jobs copy it to R2. */
  thumbnailUrl?: string;
}

interface ModelStudioJob {
  version: 1;
  id: string;
  ownerSubject: string;
  createdAt: number;
  updatedAt: number;
  prompt: string;
  source?: {
    key: string;
    mime: string;
    bytes: number;
    falUrl: string;
  };
  captionTask?: FalTask;
  caption?: string;
  generationTask?: FalTask;
  generatedModel?: StagedModel;
  stagedModel?: StagedModel;
  renderModel?: StagedModel;
  published?: {
    type: string;
    modelKey: string;
    renderModelKey?: string;
    publishedAt: number;
  };
}

const JOB_PREFIX = 'admin/model-studio/jobs/';
const SOURCE_PREFIX = 'admin/model-studio/sources/';
const STAGING_PREFIX = 'staging/generated/';
const MAX_REFERENCE_BYTES = 8 * 1024 * 1024;
const MAX_MODEL_BYTES = 75 * 1024 * 1024;
const MAX_THUMBNAIL_BYTES = 4 * 1024 * 1024;
const allowedImageTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
const allowedShapes = new Set([
  'box', 'sofa', 'bed', 'chair', 'table', 'lamp', 'led_strip', 'cove_light',
  'sconce', 'spotlight', 'plant', 'rug', 'tv', 'fridge', 'toilet', 'bathtub',
  'bookshelf', 'pendant', 'ceiling_light', 'mirror', 'curtains', 'stove', 'sink',
  'cabinets', 'counter', 'dishwasher', 'washer', 'shower', 'vanity', 'stairs',
  'ottoman', 'side_table', 'crib', 'monitor', 'desk_lamp', 'wall_art', 'stool',
  'tree', 'hedge', 'parasol', 'lounger', 'bbq',
]);

function jobKey(id: string): string {
  return `${JOB_PREFIX}${id}.json`;
}

function publicAssetUrl(env: Env, key: string): string {
  return `${env.MODEL_CATALOG_PUBLIC_BASE.replace(/\/$/, '')}/${key}`;
}

async function writeModelJob(env: Env, job: ModelStudioJob): Promise<void> {
  job.updatedAt = Date.now();
  await env.USER_DATA.put(jobKey(job.id), JSON.stringify(job), {
    httpMetadata: { contentType: 'application/json' },
  });
}

async function readModelJob(env: Env, id: string, subject: string): Promise<ModelStudioJob | null> {
  if (!/^[a-f0-9-]{36}$/.test(id)) return null;
  const job = await readJson<ModelStudioJob>(env.USER_DATA, jobKey(id));
  return job?.ownerSubject === subject ? job : null;
}

function clientModelJob(request: Request, env: Env, job: ModelStudioJob) {
  const base = new URL(request.url);
  const sourceUrl = job.source
    ? `${base.origin}/v1/admin/models/jobs/${job.id}/source`
    : undefined;
  const activeModel = job.stagedModel ?? job.generatedModel;
  return {
    id: job.id,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    prompt: job.prompt,
    caption: job.caption,
    sourceUrl,
    captionTask: job.captionTask ? { status: job.captionTask.status } : undefined,
    generationTask: job.generationTask ? {
      status: job.generationTask.status,
      endpoint: job.generationTask.endpoint,
      requestId: job.generationTask.requestId,
      error: job.generationTask.error,
    } : undefined,
    model: activeModel ? {
      url: publicAssetUrl(env, activeModel.key),
      bytes: activeModel.bytes,
      sha256: activeModel.sha256,
      optimized: activeModel.optimized,
      thumbnailUrl: activeModel.thumbnailKey
        ? publicAssetUrl(env, activeModel.thumbnailKey)
        : activeModel.thumbnailUrl,
    } : undefined,
    renderModel: job.renderModel ? {
      url: publicAssetUrl(env, job.renderModel.key),
      bytes: job.renderModel.bytes,
      sha256: job.renderModel.sha256,
      optimized: job.renderModel.optimized,
    } : undefined,
    published: job.published,
  };
}

function configureFal(env: Env): void {
  if (!env.FAL_KEY?.trim()) throw new Error('Model generation is not configured');
  fal.config({ credentials: env.FAL_KEY });
}

async function submitFal(endpoint: FalEndpoint, input: Record<string, unknown>): Promise<FalTask> {
  let submitted: { request_id: string };
  if (endpoint === 'fal-ai/florence-2-large/more-detailed-caption') {
    submitted = await fal.queue.submit(endpoint, {
      input: { image_url: String(input.image_url ?? '') },
    });
  } else if (endpoint === 'fal-ai/hunyuan-3d/v3.1/pro/text-to-3d') {
    submitted = await fal.queue.submit(endpoint, {
      input: {
        prompt: String(input.prompt ?? ''),
        // Normal is the textured mode. Geometry is intentionally unavailable.
        generate_type: 'Normal',
        enable_pbr: input.enable_pbr === true,
        face_count: Number(input.face_count ?? 40_000),
      },
    });
  } else {
    submitted = await fal.queue.submit(endpoint, {
      input: {
        prompt: String(input.prompt ?? ''),
        enable_pbr: input.enable_pbr === true,
        // Rapid calls its untextured mode enable_geometry; keep it hard-disabled.
        enable_geometry: false,
      },
    });
  }
  return { endpoint, requestId: submitted.request_id, status: 'queued' };
}

async function falTaskStatus(task: FalTask): Promise<'queued' | 'running' | 'complete' | 'failed'> {
  const status = await fal.queue.status(task.endpoint, { requestId: task.requestId, logs: false });
  if (status.status === 'COMPLETED') return 'complete';
  if (status.status === 'IN_PROGRESS') return 'running';
  if (status.status === 'IN_QUEUE') return 'queued';
  return 'failed';
}

async function sha256(bytes: ArrayBuffer): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...digest].map((value) => value.toString(16).padStart(2, '0')).join('');
}

async function downloadGeneratedModel(
  env: Env,
  job: ModelStudioJob,
  modelUrl: string,
  thumbnailUrl?: string,
): Promise<StagedModel> {
  const response = await fetch(modelUrl, { redirect: 'follow' });
  if (!response.ok) throw new Error(`Generated model download failed (${response.status})`);
  const declared = Number(response.headers.get('Content-Length') ?? 0);
  if (declared > MAX_MODEL_BYTES) throw new Error('Generated model is too large');
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength < 20 || bytes.byteLength > MAX_MODEL_BYTES) throw new Error('Generated model is invalid');
  const magic = new Uint8Array(bytes, 0, 4);
  if (String.fromCharCode(...magic) !== 'glTF') throw new Error('Generated file is not a binary glTF');
  const hash = await sha256(bytes);
  const key = `${STAGING_PREFIX}${job.id}/${hash.slice(0, 16)}.glb`;
  await env.MODEL_ASSETS.put(key, bytes, {
    httpMetadata: {
      contentType: 'model/gltf-binary',
      cacheControl: 'public, max-age=300',
    },
  });
  let thumbnail: { key: string; mime: string } | undefined;
  if (thumbnailUrl?.startsWith('https://')) {
    try {
      const response = await fetch(thumbnailUrl, { redirect: 'follow' });
      const mime = response.headers.get('Content-Type')?.split(';')[0] ?? '';
      const declared = Number(response.headers.get('Content-Length') ?? 0);
      if (response.ok && allowedImageTypes.has(mime) && declared <= MAX_THUMBNAIL_BYTES) {
        const thumbnailBytes = await response.arrayBuffer();
        if (thumbnailBytes.byteLength > 0 && thumbnailBytes.byteLength <= MAX_THUMBNAIL_BYTES) {
          const extension = mime === 'image/png' ? 'png' : mime === 'image/jpeg' ? 'jpg' : 'webp';
          const thumbnailKey = `${STAGING_PREFIX}${job.id}/generated-thumbnail.${extension}`;
          await env.MODEL_ASSETS.put(thumbnailKey, thumbnailBytes, {
            httpMetadata: { contentType: mime, cacheControl: 'public, max-age=300' },
          });
          thumbnail = { key: thumbnailKey, mime };
        }
      }
    } catch {
      // A missing Fal preview must not discard an otherwise valid GLB.
    }
  }
  return {
    key,
    bytes: bytes.byteLength,
    sha256: hash,
    optimized: false,
    sourceRequestId: job.generationTask?.requestId,
    thumbnailKey: thumbnail?.key,
    thumbnailMime: thumbnail?.mime,
  };
}

async function refreshModelJob(env: Env, job: ModelStudioJob): Promise<ModelStudioJob> {
  configureFal(env);
  let changed = false;
  if (job.captionTask && !['complete', 'failed'].includes(job.captionTask.status)) {
    try {
      const status = await falTaskStatus(job.captionTask);
      job.captionTask.status = status;
      if (status === 'complete') {
        const result = await fal.queue.result(job.captionTask.endpoint, { requestId: job.captionTask.requestId });
        const caption = (result.data as { results?: unknown }).results;
        if (typeof caption === 'string') {
          job.caption = caption.trim().slice(0, 2000);
          if (!job.prompt) job.prompt = job.caption.slice(0, 1024);
        }
      }
      changed = true;
    } catch {
      job.captionTask.status = 'failed';
      job.captionTask.error = 'Caption generation failed';
      changed = true;
    }
  }
  if (job.generationTask && !['complete', 'failed'].includes(job.generationTask.status)) {
    try {
      const status = await falTaskStatus(job.generationTask);
      job.generationTask.status = status;
      if (status === 'complete') {
        const result = await fal.queue.result(job.generationTask.endpoint, {
          requestId: job.generationTask.requestId,
        });
        const data = result.data as {
          model_glb?: { url?: unknown };
          model_urls?: { glb?: { url?: unknown } };
          thumbnail?: { url?: unknown };
        };
        const modelUrl = data.model_glb?.url ?? data.model_urls?.glb?.url;
        if (typeof modelUrl !== 'string' || !modelUrl.startsWith('https://')) {
          throw new Error('Fal returned no GLB');
        }
        const thumbnailUrl = typeof data.thumbnail?.url === 'string' ? data.thumbnail.url : undefined;
        job.generatedModel = await downloadGeneratedModel(env, job, modelUrl, thumbnailUrl);
      }
      changed = true;
    } catch {
      job.generationTask.status = 'failed';
      job.generationTask.error = '3D generation failed';
      changed = true;
    }
  }
  if (changed) await writeModelJob(env, job);
  return job;
}

async function createModelJob(request: Request, env: Env, identity: AuthIdentity): Promise<Response> {
  const declared = Number(request.headers.get('Content-Length') ?? 0);
  if (declared > MAX_REFERENCE_BYTES + 200_000) return json(request, { error: 'Reference image is too large' }, 413);
  const form = await request.formData();
  const image = form.get('image');
  const promptValue = form.get('prompt');
  const prompt = typeof promptValue === 'string' ? promptValue.trim().slice(0, 1024) : '';
  if (!(image instanceof File) && !prompt) return json(request, { error: 'Add a prompt or reference image' }, 400);
  if (image instanceof File && (!allowedImageTypes.has(image.type) || image.size > MAX_REFERENCE_BYTES)) {
    return json(request, { error: 'Reference must be a JPG, PNG or WebP under 8 MB' }, 400);
  }

  configureFal(env);
  const now = Date.now();
  const id = crypto.randomUUID();
  const job: ModelStudioJob = {
    version: 1,
    id,
    ownerSubject: identity.subject,
    createdAt: now,
    updatedAt: now,
    prompt,
  };
  if (image instanceof File) {
    const key = `${SOURCE_PREFIX}${id}/${image.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-100) || 'reference'}`;
    const [falUrl] = await Promise.all([
      fal.storage.upload(image),
      env.USER_DATA.put(key, image.stream(), {
        httpMetadata: { contentType: image.type, cacheControl: 'private, no-store' },
      }),
    ]);
    job.source = { key, mime: image.type, bytes: image.size, falUrl };
    job.captionTask = await submitFal('fal-ai/florence-2-large/more-detailed-caption', { image_url: falUrl });
  }
  await writeModelJob(env, job);
  return json(request, { job: clientModelJob(request, env, job) }, 201);
}

async function listModelJobs(request: Request, env: Env, identity: AuthIdentity): Promise<Response> {
  const objects = (await listAll(env.USER_DATA, JOB_PREFIX))
    .sort((left, right) => right.uploaded.getTime() - left.uploaded.getTime())
    .slice(0, 40);
  const records = await Promise.all(objects.map((object) => readJson<ModelStudioJob>(env.USER_DATA, object.key)));
  const jobs = records
    .filter((job): job is ModelStudioJob => !!job && job.ownerSubject === identity.subject)
    .map((job) => clientModelJob(request, env, job));
  return json(request, { jobs });
}

async function serveModelSource(request: Request, env: Env, job: ModelStudioJob): Promise<Response> {
  if (!job.source) return json(request, { error: 'No reference image' }, 404);
  const source = await env.USER_DATA.get(job.source.key);
  if (!source) return json(request, { error: 'Reference image is unavailable' }, 404);
  return new Response(source.body, {
    headers: {
      ...cors(request),
      'Content-Type': job.source.mime,
      'Cache-Control': 'private, no-store',
    },
  });
}

async function startModelGeneration(
  request: Request,
  env: Env,
  job: ModelStudioJob,
): Promise<Response> {
  const body = await request.json() as { prompt?: unknown; enablePbr?: unknown; generator?: unknown };
  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
  if (prompt.length < 10 || prompt.length > 1024) {
    return json(request, { error: 'Prompt must be 10-1024 characters' }, 400);
  }
  if (job.generationTask && !['complete', 'failed'].includes(job.generationTask.status)) {
    return json(request, { error: 'A generation is already running' }, 409);
  }
  const generator = typeof body.generator === 'string' && Object.hasOwn(STUDIO_GENERATOR_ENDPOINTS, body.generator)
    ? body.generator as StudioGeneratorId
    : null;
  if (!generator) return json(request, { error: 'Choose a supported textured generation model' }, 400);
  if (generator === 'hunyuan-v3.1-rapid' && prompt.length > 200) {
    return json(request, { error: 'Hunyuan Rapid prompts are limited to 200 characters' }, 400);
  }
  configureFal(env);
  job.prompt = prompt;
  job.generationTask = await submitFal(STUDIO_GENERATOR_ENDPOINTS[generator], {
    prompt,
    generate_type: 'Normal',
    enable_pbr: body.enablePbr === true,
    // The custom 40k target costs more than the default but avoids delivering
    // a 500k-face model that is unsuitable for an Android furniture scene.
    face_count: 40_000,
  });
  await writeModelJob(env, job);
  return json(request, { job: clientModelJob(request, env, job) }, 202);
}

async function uploadOptimizedModel(request: Request, env: Env, job: ModelStudioJob): Promise<Response> {
  const declared = Number(request.headers.get('Content-Length') ?? 0);
  if (declared > MAX_MODEL_BYTES * 2 + 200_000) return json(request, { error: 'Model package is too large' }, 413);
  const form = await request.formData();
  const model = form.get('model');
  const renderModel = form.get('renderModel');
  if (
    !(model instanceof File) || model.size < 20 || model.size > MAX_MODEL_BYTES ||
    !(renderModel instanceof File) || renderModel.size < 20 || renderModel.size > MAX_MODEL_BYTES
  ) {
    return json(request, { error: 'Upload mobile and render GLBs under 75 MB each' }, 400);
  }
  const [modelBytes, renderBytes] = await Promise.all([model.arrayBuffer(), renderModel.arrayBuffer()]);
  if (
    String.fromCharCode(...new Uint8Array(modelBytes, 0, 4)) !== 'glTF' ||
    String.fromCharCode(...new Uint8Array(renderBytes, 0, 4)) !== 'glTF'
  ) {
    return json(request, { error: 'Files must be binary glTF models' }, 400);
  }
  const [hash, renderHash] = await Promise.all([sha256(modelBytes), sha256(renderBytes)]);
  const key = `${STAGING_PREFIX}${job.id}/${hash.slice(0, 16)}.glb`;
  const renderKey = `${STAGING_PREFIX}${job.id}/${renderHash.slice(0, 16)}.render.glb`;
  await Promise.all([
    env.MODEL_ASSETS.put(key, modelBytes, {
      httpMetadata: { contentType: 'model/gltf-binary', cacheControl: 'public, max-age=300' },
    }),
    env.MODEL_ASSETS.put(renderKey, renderBytes, {
      httpMetadata: { contentType: 'model/gltf-binary', cacheControl: 'public, max-age=300' },
    }),
  ]);
  if (job.stagedModel && job.stagedModel.key !== key) await env.MODEL_ASSETS.delete(job.stagedModel.key);
  if (job.renderModel && job.renderModel.key !== renderKey) await env.MODEL_ASSETS.delete(job.renderModel.key);
  job.stagedModel = {
    key,
    bytes: modelBytes.byteLength,
    sha256: hash,
    optimized: true,
    sourceRequestId: job.generationTask?.requestId,
    thumbnailKey: job.generatedModel?.thumbnailKey,
    thumbnailMime: job.generatedModel?.thumbnailMime,
    thumbnailUrl: job.generatedModel?.thumbnailUrl,
  };
  job.renderModel = {
    key: renderKey,
    bytes: renderBytes.byteLength,
    sha256: renderHash,
    optimized: true,
    sourceRequestId: job.generationTask?.requestId,
    thumbnailKey: job.generatedModel?.thumbnailKey,
    thumbnailMime: job.generatedModel?.thumbnailMime,
    thumbnailUrl: job.generatedModel?.thumbnailUrl,
  };
  await writeModelJob(env, job);
  return json(request, { job: clientModelJob(request, env, job) });
}

interface CatalogManifest {
  version: 1;
  entries: Record<string, unknown>[];
  overrides?: Record<string, unknown>[];
}

const allowedCatalogCategories = new Set([
  'Living', 'Bedroom', 'Dining', 'Kitchen', 'Bathroom', 'Office',
  'Lighting', 'Decor', 'Outdoor',
]);

function cleanString(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const clean = value.trim();
  return clean && clean.length <= max ? clean : null;
}

function cleanPositive(value: unknown, max = 2000): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= max ? value : null;
}

// --- catalogue metadata assistant -------------------------------------------
//
// Filling the publish card by hand is where wrong data enters the catalogue: a
// shower cubicle was landing as Living / box / 100x60x90 because the old
// client-side guess only recognised sofas, chairs and TVs. An instruct model
// knows what a shower cubicle is and how big one really is, so it fills the
// card and the owner only picks new-item vs replace-existing.
//
// Runs on Workers AI (same Cloudflare account as R2 — no extra key to manage).
// Everything it returns is re-validated here against the same allow-lists
// publishModel enforces, so a hallucinated category or a 90-metre wardrobe can
// never reach the manifest.
const METADATA_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

function metadataJsonSchema(): Record<string, unknown> {
  const str = { type: 'string' };
  const num = { type: 'number' };
  return {
    type: 'object',
    properties: {
      name: str,
      type: str,
      category: { type: 'string', enum: [...allowedCatalogCategories] },
      shape: { type: 'string', enum: [...allowedShapes] },
      width: num,
      depth: num,
      height: num,
      color: str,
      icon: str,
      placement: { type: 'string', enum: ['floor', 'surface', 'wall'] },
      mountY: num,
    },
    required: ['name', 'type', 'category', 'shape', 'width', 'depth', 'height', 'color', 'icon', 'placement'],
  };
}

/** JSON mode is best-effort on Workers AI, so accept an already-parsed object,
 *  a bare JSON string, or JSON wrapped in prose/code fences. */
function parseModelJson(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  if (typeof value !== 'string') return null;
  const start = value.indexOf('{');
  const end = value.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(value.slice(start, end + 1)) as unknown;
    return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function slugType(value: unknown, fallback: string): string {
  const raw = typeof value === 'string' ? value : '';
  const clean = raw.toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^[^a-z0-9]+|_+$/g, '')
    .slice(0, 60);
  return /^[a-z0-9][a-z0-9_-]*$/.test(clean) ? clean : fallback;
}

/**
 * Balance, prices and packs in one read. The client renders costs from *this*,
 * never from a bundled table -- guard G7: an old install must not be able to
 * charge last year's rate.
 *
 * The free grant is issued here rather than at sign-up because this is the
 * first authenticated call that proves a verified subject (G10).
 */
async function pointsState(request: Request, env: Env, identity: AuthIdentity): Promise<Response> {
  if (identity.emailVerified) await grantFreePoints(env.COMMUNITY, identity.subject, freeGrantFor(request.headers.get('Origin')));
  const isPro = await isProSubject(env, identity.subject);
  // Pro's ten AI plans arrive here too: this is the read every AI dialog makes
  // on opening, so the first one after the purchase shows them (1.22.86).
  if (isPro && identity.emailVerified) await grantProPoints(env.COMMUNITY, identity.subject);
  const account = await readAccount(env.COMMUNITY, identity.subject);
  return json(request, {
    balance: account.balance,
    lifetime: {
      granted: account.lifetimeGranted,
      purchased: account.lifetimePurchased,
      spent: account.lifetimeSpent,
    },
    features: Object.fromEntries(
      Object.entries(FEATURES).map(([id, price]) => [id, { points: price.points, label: price.label }]),
    ),
    isPro,
    // Which provider-backed tools this deployment can actually run. The client
    // hides the rest rather than offering a button that 503s.
    available: {
      design_review: !!env.ANTHROPIC_API_KEY,
      voice_tour: !!env.ANTHROPIC_API_KEY && !!env.ELEVENLABS_API_KEY,
      plan_design: !!env.ANTHROPIC_API_KEY,
      plan_chat: !!env.ANTHROPIC_API_KEY,
    },
    // Whether card checkout is available at all. The client hides the button
    // rather than offering one that 503s.
    cardCheckout: !!env.STRIPE_SECRET_KEY && !!env.STRIPE_WEBHOOK_SECRET,
    packs: PACKS.map((pack) => ({
      ...pack,
      proUsd: Number((pack.usd * (1 - PRO_DISCOUNT)).toFixed(2)),
      // The price this buyer actually pays, already discounted if they are
      // Pro. The client renders THIS and never derives a price itself (G7).
      priceCents: packPriceCents(pack, isPro),
      // Which Play SKU to buy. Pro's discount cannot be an offer on Play, so
      // the discount is a separate product and the server picks it -- see
      // PLAY_POINT_PRODUCTS.
      playProductId: isPro ? `${pack.id}_pro` : pack.id,
      // Packs are advertised in rooms, not points: "about 10 rooms" is a
      // figure someone can actually judge. Server-computed so an old install
      // cannot quote a stale one (G7).
      approxRooms: Math.floor(pack.points / TYPICAL_ROOM_POINTS),
      // Part 56: "Up to N AI plans or M AI edits". Additive; older apps ignore it.
      ...packWorkCounts(pack.points),
    })),
    typicalRoomPoints: TYPICAL_ROOM_POINTS,
    proDiscount: PRO_DISCOUNT,
    // What Pro adds to an account, once, in the same units as a pack: the app
    // says "Pro includes N AI plans" from THIS, never from a bundled number
    // (G7). Additive; older apps ignore it.
    proBundle: { points: PRO_BUNDLE_POINTS, ...packWorkCounts(PRO_BUNDLE_POINTS) },
  });
}

/** Pro status from either rail. Points pricing needs the same answer the
 *  entitlement endpoint gives, so it is derived the same way. */
async function isProSubject(env: Env, subject: string): Promise<boolean> {
  if (await playEntitled(env, subject)) return true;
  if (await appleEntitled(env, subject).catch(() => false)) return true;
  try {
    return await revenueCatEntitled(env, subject);
  } catch {
    // An entitlement outage must not silently charge a Pro member list price.
    // Refusing the discount is the wrong way to fail here, so treat the lookup
    // as non-authoritative and let the caller decide; today every caller wants
    // "not proven Pro" to mean list price, which is the safe commercial
    // direction and is recoverable by retrying checkout.
    return false;
  }
}

/**
 * Credits a Play consumable purchase.
 *
 * The client buys through Play Billing and sends the token here. This endpoint
 * verifies and account-binds the receipt, credits the ledger, then consumes it
 * on Google's backend so it can be bought again. Consuming before the credit
 * would destroy the retryable receipt while the buyer still holds no points.
 */
async function claimPlayPoints(request: Request, env: Env, identity: AuthIdentity): Promise<Response> {
  const body = await request.json().catch(() => ({})) as Record<string, unknown>;
  const purchaseToken = body.purchaseToken;
  if (!validPurchaseToken(purchaseToken)) {
    return json(request, { error: 'A valid purchaseToken is required' }, 400);
  }

  const verified = await verifyPlayToken(env, purchaseToken, PLAY_POINT_PRODUCT_IDS, false);
  if (!verified.active || !verified.productId) {
    return json(request, { error: 'Google Play did not confirm this purchase.' }, 402);
  }
  if (verified.obfuscatedAccountId !== await playAccountId(identity.subject)) {
    return json(request, { error: 'This Google Play purchase belongs to a different HomeDesigner account.' }, 409);
  }
  if (verified.quantity !== 1) {
    return json(request, { error: 'Point packs must be purchased one at a time.' }, 409);
  }

  const product = PLAY_POINT_PRODUCTS.get(verified.productId);
  const pack = product ? packById(product.packId) : null;
  if (!product || !pack) {
    return json(request, { error: 'That product does not map to a point pack.' }, 400);
  }

  // The discounted SKU is otherwise just the cheap SKU. Play cannot enforce
  // this for us -- it has no idea what Pro is.
  const prior = await env.COMMUNITY.prepare(
    'SELECT subject, delta, purchase_settled FROM point_ledger WHERE id = ?',
  ).bind(`purchase:play:${purchaseToken}`).first<{ subject: string; delta: number; purchase_settled: number }>();
  const alreadyCredited = prior?.subject === identity.subject && prior.delta === pack.points && prior.purchase_settled === 1;
  // A previously credited pack must remain consumable/restorable after Pro ends.
  if (product.pro && !alreadyCredited && !(await isProSubject(env, identity.subject))) {
    return json(request, { error: 'That pack is discounted for Pro members.' }, 403);
  }

  const credited = await creditPurchase(
    env.COMMUNITY,
    identity.subject,
    pack.id,
    'play',
    purchaseToken,
    packPriceCents(pack, product.pro),
  );
  if (!credited.ok) {
    if (credited.reason === 'unsettled') return json(request, { error: 'This earlier purchase needs reconciliation. Keep your receipt and contact support.' }, 503);
    if (credited.reason === 'receipt_reused') return json(request, { error: 'This receipt is already associated with a different account or pack.' }, 409);
    return json(request, { error: 'That pack is no longer sold.' }, 400);
  }

  // A replay can race the original credit, or come from a different account.
  // Never tell Android to consume a receipt before this account owns a settled
  // credit. An interrupted credit remains recoverable through reconciliation.
  const settled = await env.COMMUNITY.prepare('SELECT subject, purchase_settled FROM point_ledger WHERE id = ?')
    .bind(`purchase:play:${purchaseToken}`).first<{ subject: string; purchase_settled: number }>();
  if (settled?.subject !== identity.subject) {
    return json(request, { error: 'This purchase belongs to another account. Sign in to that account to restore it.' }, 409);
  }
  if (settled.purchase_settled !== 1) {
    return json(request, { error: 'Your points are still being credited. Keep the receipt and try restoring later; contact support if this persists.' }, 503);
  }

  if (!verified.consumed) {
    const accessToken = await getPlayAccessToken(env);
    try {
      await consumePlayPurchase(accessToken, verified.productId, purchaseToken);
    } catch (error) {
      // Concurrent restore requests can race after the one ledger credit. If
      // the other request consumed first, the purchase is already settled.
      const after = await verifyPlayToken(env, purchaseToken, PLAY_POINT_PRODUCT_IDS, false);
      if (!after.consumed) throw error;
    }
  }

  return json(request, {
    credited: credited.credited,
    balance: credited.balance,
    replay: credited.replay,
    consumed: true,
  });
}

/**
 * Opens a Stripe Checkout session for a point pack.
 *
 * The price is computed here, never accepted from the client (G7), and the
 * pack id travels in session metadata that only this Worker can set -- so the
 * webhook can trust what it reads back without re-deriving it from an amount.
 */
async function createPointsCheckout(request: Request, env: Env, identity: AuthIdentity): Promise<Response> {
  if (!env.STRIPE_SECRET_KEY || !env.STRIPE_WEBHOOK_SECRET) {
    return json(request, { error: 'Card checkout is not configured' }, 503);
  }
  const body = await request.json().catch(() => ({})) as Record<string, unknown>;
  const pack = packById(body.packId);
  if (!pack) return json(request, { error: 'Unknown pack' }, 400);

  const isPro = await isProSubject(env, identity.subject);
  const cents = packPriceCents(pack, isPro);
  // Fixed, not taken from the request. A caller-supplied return URL on a
  // payment flow is an open redirect with a card form in front of it.
  const origin = 'https://homedesignerapp.com/app/';

  const form = new URLSearchParams({
    mode: 'payment',
    success_url: `${origin}?points=success`,
    cancel_url: `${origin}?points=cancelled`,
    client_reference_id: identity.subject,
    'metadata[subject]': identity.subject,
    'metadata[packId]': pack.id,
    'metadata[pro]': String(isPro),
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': 'usd',
    'line_items[0][price_data][unit_amount]': String(cents),
    'line_items[0][price_data][product_data][name]':
      `${pack.points.toLocaleString('en-US')} AI points — ${pack.label}`,
  });
  if (identity.email) form.set('customer_email', identity.email);

  const response = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      // Re-opening checkout after a network blip must not strand duplicate
      // sessions against one intent.
      'Idempotency-Key': `checkout:${identity.subject}:${pack.id}:${Math.floor(Date.now() / 60_000)}`,
    },
    body: form,
  });
  if (!response.ok) return json(request, { error: 'Stripe could not open checkout.' }, 502);

  const session = await response.json() as { id?: string; url?: string };
  if (!session.url) return json(request, { error: 'Stripe returned no checkout URL.' }, 502);
  return json(request, { url: session.url, sessionId: session.id, amountCents: cents, isPro });
}

interface StripeCheckoutSession {
  id?: string;
  payment_status?: string;
  amount_total?: number;
  metadata?: { subject?: string; packId?: string };
}

/**
 * Stripe's completion webhook. PUBLIC by necessity -- Stripe cannot present a
 * Google identity -- so the signature is the only thing standing between this
 * route and free points, and it is checked before the body is even parsed.
 *
 * Always answers 200 for anything it recognises but chooses not to act on.
 * Stripe retries any non-2xx for days, and retrying an event we have
 * deliberately ignored never changes the outcome.
 */
async function stripeWebhook(request: Request, env: Env): Promise<Response> {
  if (!env.STRIPE_WEBHOOK_SECRET) return json(request, { error: 'Not configured' }, 503);
  const payload = await request.text();
  const valid = await stripeSignatureValid(
    payload,
    request.headers.get('Stripe-Signature'),
    env.STRIPE_WEBHOOK_SECRET,
  );
  if (!valid) return json(request, { error: 'Bad signature' }, 400);

  let event: { type?: string; data?: { object?: StripeCheckoutSession } };
  try {
    event = JSON.parse(payload) as typeof event;
  } catch {
    return json(request, { error: 'Bad payload' }, 400);
  }
  if (event.type !== 'checkout.session.completed' && event.type !== 'checkout.session.async_payment_succeeded') {
    return json(request, { ignored: true });
  }

  const session = event.data?.object;
  // `complete` is not `paid`: an async method can complete the session and
  // settle later. Crediting on completion alone gives points away on a payment
  // that has not cleared.
  if (!session?.id || session.payment_status !== 'paid') return json(request, { ignored: true });

  const subject = session.metadata?.subject;
  const packId = session.metadata?.packId;
  if (!subject || !packId) return json(request, { ignored: true });

  const credited = await creditPurchase(
    env.COMMUNITY,
    subject,
    packId,
    'stripe',
    session.id,
    // What Stripe actually settled, not what we quoted. Already in cents.
    session.amount_total ?? 0,
  );
  if (!credited.ok) {
    // A verified paid receipt that could not be credited must not be ACKed as
    // delivered. Keep provider retries and operational alerts available.
    return json(request, { error: `Purchase credit failed: ${credited.reason}` }, 503);
  }
  return json(request, { credited: credited.credited, replay: credited.replay });
}

/**
 * Room auto-naming: the first metered feature, deliberately the cheapest one.
 * It proves spend/refund end-to-end where a bug costs ~$0.0002 a call.
 */
async function suggestRoomNames(request: Request, env: Env, identity: AuthIdentity): Promise<Response> {
  if (!env.AI) return json(request, { error: 'AI features are not configured' }, 503);
  const body = await request.json().catch(() => ({})) as Record<string, unknown>;

  const rooms = validRoomSummaries(body.rooms);
  if (!rooms) {
    return json(request, { error: `Send between 1 and ${MAX_ROOMS_PER_CALL} rooms` }, 400);
  }
  // The key is the client's retry token. It must be per-attempt, not per-room-set:
  // reusing one across a refunded failure is refused rather than run for free.
  const key = cleanString(body.idempotencyKey, 100);
  if (!key || !/^[a-zA-Z0-9_:-]{8,100}$/.test(key)) {
    return json(request, { error: 'A valid idempotencyKey is required' }, 400);
  }

  const outcome = await runMetered(
    env.COMMUNITY,
    identity.subject,
    'room_naming',
    `room_naming:${identity.subject}:${key}`,
    () => generateRoomNames(env.AI, rooms),
  );

  if (!outcome.ok) {
    if (outcome.reason === 'insufficient') {
      return json(request, {
        error: 'Not enough points', balance: outcome.balance, required: outcome.required,
      }, 402);
    }
    if (outcome.reason === 'key_reused') {
      return json(request, {
        error: 'That request key has already been used. No new AI call was made.',
        balance: outcome.balance,
      }, 409);
    }
    // Refunded already; report the failure honestly rather than as a success
    // with no suggestions.
    return json(request, { error: outcome.error, balance: outcome.balance, refunded: true }, 502);
  }

  return json(request, {
    suggestions: outcome.result,
    charged: outcome.charged,
    balance: outcome.balance,
  });
}

function validAiKey(value: unknown): string | null {
  const key = cleanString(value, 100);
  return key && /^[a-zA-Z0-9_:-]{8,100}$/.test(key) ? key : null;
}

function meteredError(request: Request, outcome: Exclude<Awaited<ReturnType<typeof runMetered>>, { ok: true }>): Response {
  if (outcome.reason === 'insufficient') {
    return json(request, { error: 'Not enough points', balance: outcome.balance, required: outcome.required }, 402);
  }
  if (outcome.reason === 'key_reused') {
    return json(request, { error: 'That request key has already been used. No new AI call was made.', balance: outcome.balance }, 409);
  }
  return json(request, { error: outcome.error, balance: outcome.balance, refunded: true }, 502);
}

async function suggestColourScheme(request: Request, env: Env, identity: AuthIdentity): Promise<Response> {
  if (!env.AI) return json(request, { error: 'AI features are not configured' }, 503);
  const body = await request.json().catch(() => ({})) as Record<string, unknown>;
  const rooms = validRoomSummaries(body.rooms);
  const key = validAiKey(body.idempotencyKey);
  if (!rooms) return json(request, { error: `Send between 1 and ${MAX_ROOMS_PER_CALL} rooms` }, 400);
  if (!key) return json(request, { error: 'A valid idempotencyKey is required' }, 400);
  const preference = cleanString(body.preference, 120) ?? '';
  const outcome = await runMetered(
    env.COMMUNITY, identity.subject, 'colour_scheme',
    `colour_scheme:${identity.subject}:${key}`,
    () => generateColourScheme(env.AI, rooms, preference, body.language),
  );
  if (!outcome.ok) return meteredError(request, outcome);
  return json(request, { suggestion: outcome.result, charged: outcome.charged, balance: outcome.balance });
}

async function suggestListingDescription(request: Request, env: Env, identity: AuthIdentity): Promise<Response> {
  if (!env.AI) return json(request, { error: 'AI features are not configured' }, 503);
  const body = await request.json().catch(() => ({})) as Record<string, unknown>;
  const rooms = validRoomSummaries(body.rooms);
  const key = validAiKey(body.idempotencyKey);
  if (!rooms) return json(request, { error: `Send between 1 and ${MAX_ROOMS_PER_CALL} rooms` }, 400);
  if (!key) return json(request, { error: 'A valid idempotencyKey is required' }, 400);
  const projectName = cleanString(body.projectName, 100) ?? 'Home design';
  const outcome = await runMetered(
    env.COMMUNITY, identity.subject, 'listing_description',
    `listing_description:${identity.subject}:${key}`,
    () => generateListingDescription(env.AI, projectName, rooms, body.language),
  );
  if (!outcome.ok) return meteredError(request, outcome);
  return json(request, { copy: outcome.result, charged: outcome.charged, balance: outcome.balance });
}

/** Shared request parsing for the two Claude-backed tools. Everything that
 *  can be refused is refused here, before any points are spent. */
async function planRequest(request: Request, maxBytes: number): Promise<
  | { ok: false; error: string }
  | { ok: true; body: Record<string, unknown>; key: string; rooms: NonNullable<ReturnType<typeof validRoomSummaries>>; plan: string }
> {
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(new TextDecoder().decode(await boundedBody(request, maxBytes))) as Record<string, unknown>;
  } catch {
    return { ok: false, error: 'The request could not be read.' };
  }
  if (!body || typeof body !== 'object') return { ok: false, error: 'The request could not be read.' };
  const rooms = validRoomSummaries(body.rooms);
  if (!rooms) return { ok: false, error: `Send between 1 and ${MAX_ROOMS_PER_CALL} rooms` };
  const key = validAiKey(body.idempotencyKey);
  if (!key) return { ok: false, error: 'A valid idempotencyKey is required' };
  const plan = describePlan(rooms, roomLabels(body.roomNames, rooms));
  if (!plan) return { ok: false, error: 'This plan is too large for the AI designer. Try one level with fewer rooms.' };
  return { ok: true, body, key, rooms, plan };
}

/**
 * Designer review: Claude reads the plan (and a picture of it, when the app
 * sends one) and returns a score and a short list of concrete changes.
 * Open to every signed-in account; it is the tool points are bought for.
 */
async function reviewDesign(request: Request, env: Env, identity: AuthIdentity): Promise<Response> {
  const apiKey = env.ANTHROPIC_API_KEY;
  if (!apiKey) return json(request, { error: 'The AI designer is not available yet.' }, 503);
  const parsed = await planRequest(request, 1_300_000);
  if (!parsed.ok) return json(request, { error: parsed.error }, 400);
  const { body, key, rooms, plan } = parsed;
  const image = planImageBase64(body.image);
  if (image === null) return json(request, { error: 'The plan picture could not be used. Try again.' }, 400);
  const prompt = reviewPrompt(plan, reviewFocus(body.focus), body.language, !!image);
  const outcome = await runMetered(
    env.COMMUNITY, identity.subject, 'design_review',
    `design_review:${identity.subject}:${key}`,
    async () => validateReview(await claudeJson(apiKey, {
      ...prompt, imageBase64: image, schema: REVIEW_SCHEMA, maxTokens: REVIEW_MAX_TOKENS,
    }), rooms),
  );
  if (!outcome.ok) return meteredError(request, outcome);
  return json(request, { review: outcome.result, charged: outcome.charged, balance: outcome.balance });
}

/**
 * Voice tour: Claude writes a short narration from the plan, ElevenLabs
 * speaks it. Pro only, like AI render: it is the one tool here with a second
 * paid provider behind it, so the free grant cannot be spent on it.
 */
async function narrateTour(request: Request, env: Env, identity: AuthIdentity): Promise<Response> {
  const claudeKey = env.ANTHROPIC_API_KEY;
  const voiceKey = env.ELEVENLABS_API_KEY;
  if (!claudeKey || !voiceKey) return json(request, { error: 'Voice tours are not available yet.' }, 503);
  if (!identity.emailVerified || !(await isProSubject(env, identity.subject))) {
    return json(request, { error: 'Voice tours require a signed-in Pro account.' }, 403);
  }
  const parsed = await planRequest(request, 200_000);
  if (!parsed.ok) return json(request, { error: parsed.error }, 400);
  const { body, key, plan } = parsed;
  const projectName = cleanString(body.projectName, 100) ?? 'Home design';
  const voiceId = validVoiceId(env.ELEVENLABS_VOICE_ID) ? env.ELEVENLABS_VOICE_ID : DEFAULT_VOICE_ID;
  const prompt = tourPrompt(plan, projectName, body.language);
  const outcome = await runMetered(
    env.COMMUNITY, identity.subject, 'voice_tour',
    `voice_tour:${identity.subject}:${key}`,
    async () => {
      const script = validateTourScript(await claudeJson(claudeKey, {
        ...prompt, schema: TOUR_SCHEMA, maxTokens: TOUR_MAX_TOKENS,
      }));
      const audio = await elevenLabsSpeech(voiceKey, voiceId, script, speechLanguage(body.language));
      return { script, audio: toBase64(audio), mime: 'audio/mpeg' };
    },
  );
  if (!outcome.ok) return meteredError(request, outcome);
  return json(request, { tour: outcome.result, charged: outcome.charged, balance: outcome.balance });
}

/**
 * AI plan: a brief plus a description in plain words becomes a floor plan;
 * sending the plan back with a change request revises it. Each call is one
 * generation and costs the same. Open to every signed-in account, except that
 * more than one storey is a Pro feature here exactly as it is in the editor.
 */
async function designPlan(request: Request, env: Env, identity: AuthIdentity): Promise<Response> {
  const apiKey = env.ANTHROPIC_API_KEY;
  if (!apiKey) return json(request, { error: 'The AI planner is not available yet.' }, 503);
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(new TextDecoder().decode(await boundedBody(request, 60_000))) as Record<string, unknown>;
  } catch {
    return json(request, { error: 'The request could not be read.' }, 400);
  }
  if (!body || typeof body !== 'object') return json(request, { error: 'The request could not be read.' }, 400);
  const key = validAiKey(body.idempotencyKey);
  if (!key) return json(request, { error: 'A valid idempotencyKey is required' }, 400);
  const brief = planBrief(body.brief);
  if (!brief) return json(request, { error: 'Those answers do not fit together. Try a larger area or fewer rooms.' }, 400);

  let previous: PlanSource | undefined;
  let change: string | undefined;
  if (body.previous !== undefined || body.change !== undefined) {
    const wanted = planChange(body.change);
    if (!wanted) return json(request, { error: 'Describe the change in a few words (up to 300 characters).' }, 400);
    try {
      previous = sanitizePlan(body.previous);
    } catch {
      return json(request, { error: 'The current plan could not be read. Start a new plan.' }, 400);
    }
    if (JSON.stringify(previous).length > MAX_PREVIOUS_PLAN_CHARS) {
      return json(request, { error: 'This plan is too large to revise. Start a new plan.' }, 400);
    }
    change = wanted;
  }
  // The same gate the editor applies to adding a storey.
  const storeys = Math.max(brief.storeys, previous?.floors.length ?? 0);
  if (storeys > 1 && !(identity.emailVerified && await isProSubject(env, identity.subject))) {
    return json(request, { error: 'Plans with more than one storey require Pro.' }, 403);
  }

  const prompt = planPrompt(brief, body.language, previous, change);
  const appVersion = typeof body.appVersion === 'string' && /^\d+\.\d+\.\d+$/.test(body.appVersion) ? body.appVersion : null;
  // One ai_usage row per charged attempt (EXEC cycle 666): tokens, and for a
  // refunded failure one fixed label (planFailureLabel), never text.
  let usage: ClaudeUsage | null = null;
  let failure: PlanFailureLabel = 'other';
  let refusedAt: string | null = null;
  const outcome = await runMetered(
    env.COMMUNITY, identity.subject, 'plan_design',
    `plan_design:${identity.subject}:${key}`,
    async () => {
      try {
        return compilePlan(await claudeJson(apiKey, {
          ...prompt, schema: PLAN_SCHEMA, maxTokens: PLAN_MAX_TOKENS, effort: 'medium', timeoutMs: 85_000,
          onUsage: (u) => { usage = u; },
        }), brief, !!previous);
      } catch (error) {
        failure = planFailureLabel(error);
        refusedAt = unavailableDetail(error, request.cf?.colo);
        throw error;
      }
    },
  );
  // Refusals before any charge (insufficient points, a reused key) leave no row.
  if (outcome.ok || outcome.reason === 'failed') {
    await logAiUsage(env.COMMUNITY, 'plan_design', usage, {
      outcome: outcome.ok ? 'ok' : failure,
      charged: outcome.ok ? outcome.charged : 0,
      refunded: !outcome.ok,
      ops: 0,
      repair: false,
      appVersion,
      refusedAt,
    });
  }
  if (!outcome.ok) return meteredError(request, outcome);
  return json(request, { plan: outcome.result, charged: outcome.charged, balance: outcome.balance });
}

/**
 * One structured line per metered Claude call in the Workers Logs (observability
 * is on in wrangler.jsonc). No account id, no request text: tokens, the cost they
 * imply at CLAUDE_MODEL list rates ($4 in / $20 out per million), and what the
 * call was worth to the customer. `usage` is null when no reply came back
 * (network error, timeout).
 */
async function logAiUsage(
  db: D1Database,
  feature: string,
  usage: ClaudeUsage | null,
  extra: {
    outcome: string; charged: number; refunded: boolean; ops: number; repair: boolean; appVersion: string | null;
    /** unavailableDetail: only when the provider refused the call, so no reply and no stop reason of its own. */
    refusedAt?: string | null;
    /** Already worked out by a feature with more than one call or a cache. */
    costUsd?: number;
  },
): Promise<void> {
  let costUsd: number | null = null;
  const rate = feature === 'plan_chat' ? CHAT_USD_PER_TOKEN : { input: 4e-6, output: 20e-6 };
  try {
    // claudeJson sets no cache_control, so cache tokens are 0; if caching is ever
    // turned on, price reads and writes at their own rates here.
    costUsd = extra.costUsd !== undefined ? Number(extra.costUsd.toFixed(6)) : usage
      ? Number(((usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens) * rate.input + usage.outputTokens * rate.output).toFixed(6))
      : null;
    const tokens = usage ?? { inputTokens: null, outputTokens: null, cacheReadTokens: null, cacheWriteTokens: null, stopReason: null };
    console.log(JSON.stringify({ event: 'ai_usage', feature, ...tokens, ...extra, costUsd }));
  } catch {
    /* accounting must never fail the customer's request */
  }
  // The durable copy (migration 0016): Workers Logs expire before a two-week read.
  try {
    await db.prepare(
      `INSERT INTO ai_usage (feature, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, stop_reason,
         cost_usd, outcome, charged, refunded, ops, repair, app_version, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      feature, usage?.inputTokens ?? null, usage?.outputTokens ?? null, usage?.cacheReadTokens ?? null,
      usage?.cacheWriteTokens ?? null, usage?.stopReason ?? extra.refusedAt ?? null, costUsd, extra.outcome, extra.charged,
      extra.refunded ? 1 : 0, extra.ops, extra.repair ? 1 : 0, extra.appVersion, Date.now(),
    ).run();
  } catch (error) {
    console.error('ai_usage row was not written', error instanceof Error ? error.message : error);
  }
}

/**
 * "Ask AI to change the plan". The app sends one storey in words, what the app
 * can do, and the customer's request; the answer is a reply, edit operations
 * for the app to apply, and whatever was asked for that could not be done.
 *
 * A request that produces no edit and no answer to a question is not charged:
 * being told "I can't do that" is not something to pay for. Whatever could not
 * be done is logged for the team either way (ai-chat.ts, logUnmet).
 */
async function chatAboutPlan(request: Request, env: Env, identity: AuthIdentity): Promise<Response> {
  const apiKey = env.ANTHROPIC_API_KEY;
  if (!apiKey) return json(request, { error: 'The assistant is not available yet.' }, 503);
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(new TextDecoder().decode(await boundedBody(request, 40_000))) as Record<string, unknown>;
  } catch {
    return json(request, { error: 'The request could not be read.' }, 400);
  }
  if (!body || typeof body !== 'object') return json(request, { error: 'The request could not be read.' }, 400);
  const key = validAiKey(body.idempotencyKey);
  if (!key) return json(request, { error: 'A valid idempotencyKey is required' }, 400);
  const wanted = chatRequest(body.request);
  if (!wanted) return json(request, { error: 'Say what to change in a sentence (up to 300 characters).' }, 400);
  const plan = chatPlanText(body.plan);
  if (!plan) return json(request, { error: 'This storey is too large for the assistant. Try it on a smaller plan.' }, 400);
  const capabilities = chatCapabilityText(body.capabilities);
  if (!capabilities) return json(request, { error: 'The request could not be read.' }, 400);
  const language = chatLanguage(body.language);
  const appVersion = typeof body.appVersion === 'string' && /^\d+\.\d+\.\d+$/.test(body.appVersion) ? body.appVersion : null;
  const pro = identity.emailVerified && await isProSubject(env, identity.subject);

  // Apps from 1.22.66 send the last few turns and know the two layout operations.
  const newOps = knowsNewChatOps(appVersion);
  const prompt = chatPrompt(
    `${plan}\nThe customer ${pro ? 'has' : 'does not have'} Pro.`, capabilities, wanted, language, chatHistory(body.history), newOps,
  );
  // Real token use per call (cycle 544): checked against plan_chat.maxCostUsd and
  // the $0.049 a Pro buyer's 100 points net. One Claude call per edit; there is
  // no repair pass, so `repair` is always false and kept only to make that explicit.
  let usage: ClaudeUsage | null = null;
  const outcome = await runMetered(
    env.COMMUNITY, identity.subject, 'plan_chat',
    `plan_chat:${identity.subject}:${key}`,
    async () => {
      const answer = sanitizeChat(await claudeJson(apiKey, {
        ...prompt, schema: CHAT_SCHEMA, model: CHAT_MODEL, maxTokens: CHAT_MAX_TOKENS, effort: 'low', tooLongMessage: CHAT_TOO_LONG,
        onUsage: (u) => { usage = u; },
      }), newOps);
      await logUnmet(env.COMMUNITY, answer.unmet, language, appVersion);
      // Nothing changed and something was refused: refund, and let the reply be the message.
      if (answer.ops.length === 0 && answer.unmet.length > 0) {
        throw new Error(`${answer.reply} Your points were returned, and the team has been told what you asked for.`);
      }
      return answer;
    },
  );
  await logAiUsage(env.COMMUNITY, 'plan_chat', usage, {
    outcome: outcome.ok ? 'ok' : outcome.reason,
    charged: outcome.ok ? outcome.charged : 0,
    refunded: !outcome.ok && outcome.reason === 'failed',
    ops: outcome.ok ? outcome.result.ops.length : 0,
    repair: false,
    appVersion,
  });
  if (!outcome.ok) return meteredError(request, outcome);
  return json(request, {
    reply: outcome.result.reply, ops: outcome.result.ops, unmet: outcome.result.unmet.length,
    charged: outcome.charged, balance: outcome.balance,
  });
}

/**
 * The AI bar. One message about the whole home; the answer is edits, drawn
 * storeys, a question back or words (ai-assistant.ts). Points are taken first and
 * given back whenever the plan does not change.
 *
 * `again` names an earlier message whose edits the app partly refused: one more
 * go, already paid for. With `giveBack` the app says nothing changed in the end.
 */
async function assistant(request: Request, env: Env, identity: AuthIdentity): Promise<Response> {
  const apiKey = env.ANTHROPIC_API_KEY;
  if (!apiKey) return json(request, { error: 'The assistant is not available yet.' }, 503);
  const body = await boundedBody(request, 40_000).then((b) => JSON.parse(new TextDecoder().decode(b)) as Record<string, unknown>).catch(() => null);
  if (!body || typeof body !== 'object') return json(request, { error: 'The request could not be read.' }, 400);
  const db = env.COMMUNITY, subject = identity.subject, now = Date.now();
  const again = body.again !== undefined;
  const key = validAiKey(again ? body.again : body.idempotencyKey);
  if (!key) return json(request, { error: 'A valid idempotencyKey is required' }, 400);
  const id = `assist:${subject}:${key}`;
  const pro = identity.emailVerified && await isProSubject(env, subject);
  const free = async () => (await freeToday(db, subject, now)) < (pro ? MAX_FREE_PER_DAY_PRO : MAX_FREE_PER_DAY);
  const appVersion = typeof body.appVersion === 'string' && /^\d+\.\d+\.\d+$/.test(body.appVersion) ? body.appVersion : null;
  const pointsBack = async (cost: number) => { await noteCall(db, id, subject, cost, true, now); return refundPoints(db, subject, id); };

  if (again && body.giveBack === true) {
    const known = await db.prepare('SELECT 1 AS n FROM assist_calls WHERE id = ? AND subject = ? AND free = 0 AND created_at > ?').bind(id, subject, now - 10 * 60_000).first();
    if (!known || !(await free())) return json(request, { charged: null, balance: (await readAccount(db, subject)).balance });
    return json(request, { charged: 0, balance: (await pointsBack(0)).balance });
  }

  const input = readAssist(body);
  if (typeof input === 'string') return json(request, { error: input }, 400);
  input.home += `\nThe customer ${pro ? 'has' : 'does not have'} Pro.`;
  if (!again) input.failed = null;
  else if (!input.failed) return json(request, { error: 'The request could not be read.' }, 400);

  let budget: number = ASSIST_MAX_USD;
  let charged = 0;
  if (again) {
    budget = await takeSecondGo(db, id, subject, now);
    if (!budget) return json(request, { kind: 'none' });
  } else {
    if (!(await free())) return json(request, { error: 'That was a lot of questions for one day. Please come back tomorrow.' }, 429);
    const spend = await spendPoints(db, subject, 'plan_chat', id);
    if (!spend.ok) {
      return spend.reason === 'insufficient'
        ? json(request, { error: 'Not enough points', balance: spend.balance, required: spend.required }, 402)
        : json(request, { error: 'That request key has already been used. No new AI call was made.', balance: spend.balance }, 409);
    }
    if (spend.replay) return json(request, { error: 'That request key has already been used. No new AI call was made.', balance: spend.balance }, 409);
    charged = spend.charged;
  }

  const usage: AssistUsage = { cost: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, stop: null, calls: 0 };
  let outcome: AssistOutcome | null = null;
  let problem = 'The assistant could not work that out. Your points were returned; please try again or say it another way.';
  try {
    outcome = await assist(new Anthropic({ apiKey, maxRetries: 0, timeout: 60_000 }), input, usage, budget);
  } catch (error) {
    if (error instanceof AssistFailed) problem = error.message;
    else console.error('assistant failed', error instanceof Error ? error.message : error);
  }
  const changes = outcome?.kind === 'change';
  // The points stay spent when this answer changes the plan, or when the first one did.
  const keeps = changes || (again && body.applied === true);
  let balance: number;
  if (keeps) {
    await noteCall(db, id, subject, usage.cost, false, now);
    balance = (await readAccount(db, subject)).balance;
  } else {
    balance = (await pointsBack(usage.cost)).balance;
    charged = 0;
  }
  if (outcome?.unmet.length) await logUnmet(db, outcome.unmet, input.language, appVersion);
  await logAiUsage(db, 'plan_assist', usage.stop
    ? { inputTokens: usage.input, outputTokens: usage.output, cacheReadTokens: usage.cacheRead, cacheWriteTokens: usage.cacheWrite, stopReason: usage.stop } : null, {
    outcome: outcome ? 'ok' : 'failed', charged, refunded: !keeps, ops: outcome?.kind === 'change' ? outcome.ops.length + outcome.storeys.length : 0,
    repair: again || usage.calls > 1, appVersion, costUsd: usage.cost,
  });
  if (!outcome) return again ? json(request, { kind: 'none', balance }) : json(request, { error: problem, balance, refunded: true }, 502);
  const { unmet, ...answer } = outcome;
  return json(request, { ...answer, unmet: unmet.length, charged, balance });
}

async function suggestModelMetadata(request: Request, env: Env, job: ModelStudioJob): Promise<Response> {
  if (!env.AI) return json(request, { error: 'The metadata assistant is not configured' }, 503);
  const body = await request.json().catch(() => ({})) as Record<string, unknown>;
  const description = cleanString(body.description, 2000) ?? job.prompt ?? job.caption ?? '';
  if (description.trim().length < 3) return json(request, { error: 'Describe the model first' }, 400);

  // The mesh is only ever a proportion hint. Real-world size has to come from
  // the model's knowledge of the object — a generated GLB carries no units.
  const raw = Array.isArray(body.dimensions) ? body.dimensions : [];
  const dims = raw.length === 3 && raw.every((v) => typeof v === 'number' && Number.isFinite(v) && v > 0)
    ? raw as number[]
    : null;
  const proportions = dims
    ? `\n\nThe generated mesh measures ${(dims[0] / Math.max(...dims)).toFixed(2)} wide : ` +
      `${(dims[1] / Math.max(...dims)).toFixed(2)} tall : ${(dims[2] / Math.max(...dims)).toFixed(2)} deep ` +
      'relative to its longest side. Use this only to sanity-check which way up and which way round the object is; ' +
      'the mesh has no real-world units, so do not scale your answer from it.'
    : '';

  const system = [
    'You fill in catalogue metadata for one 3D furniture model in a home design app. Answer with JSON only.',
    '',
    '- width, depth and height are REAL-WORLD CENTIMETRES for this kind of object in a real home: the sizes a',
    '  manufacturer would print on the box. width is left-right, depth is front-back, height is floor to top.',
    '  A shower cubicle is about 90 x 90 x 200. A floor lamp is about 35 x 35 x 160. A double bed is about 150 x 200 x 50.',
    `- category: exactly one of ${[...allowedCatalogCategories].join(', ')}.`,
    `- shape: the closest renderer primitive, exactly one of ${[...allowedShapes].join(', ')}. Use "box" only when nothing fits.`,
    '- type: lower_snake_case slug, at most 60 characters, specific to this object.',
    '- name: a short Title Case label, at most 40 characters.',
    '- color: the dominant colour as #rrggbb.',
    '- icon: a single emoji.',
    '- placement: "wall" only for things fixed to a wall (TVs, wall art, sconces, upper cabinets),',
    '  "surface" for small things that sit on other furniture (table lamps, vases, books), otherwise "floor".',
    '- mountY: centimetres above the floor when placement is "wall", otherwise 0.',
  ].join('\n');

  let parsed: Record<string, unknown> | null;
  try {
    const result = await env.AI.run(METADATA_MODEL, {
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: `Describe this model as catalogue metadata:\n\n${description.trim()}${proportions}` },
      ],
      max_tokens: 400,
      response_format: { type: 'json_schema', json_schema: metadataJsonSchema() },
    }) as { response?: unknown };
    parsed = parseModelJson(result?.response);
  } catch {
    parsed = null;
  }
  if (!parsed) return json(request, { error: 'The metadata assistant could not read this model' }, 502);

  const name = cleanString(parsed.name, 40) ?? 'Generated furniture';
  const category = cleanString(parsed.category, 50);
  const shape = cleanString(parsed.shape, 40);
  const color = cleanString(parsed.color, 20);
  const icon = cleanString(parsed.icon, 12);
  const placement = parsed.placement === 'wall' || parsed.placement === 'surface' ? parsed.placement : 'floor';
  return json(request, {
    metadata: {
      type: slugType(parsed.type, slugType(name, 'generated_furniture')),
      name,
      category: category && allowedCatalogCategories.has(category) ? category : 'Living',
      shape: shape && allowedShapes.has(shape) ? shape : 'box',
      width: cleanPositive(parsed.width) ?? 100,
      depth: cleanPositive(parsed.depth) ?? 60,
      height: cleanPositive(parsed.height) ?? 90,
      color: color && /^#[a-f0-9]{6}$/i.test(color) ? color.toLowerCase() : '#8b7b6b',
      icon: icon ?? '▣',
      placement,
      mountY: placement === 'wall' ? cleanPositive(parsed.mountY, 400) ?? 90 : 0,
    },
  });
}

async function publishModel(request: Request, env: Env, job: ModelStudioJob): Promise<Response> {
  if (!job.stagedModel?.optimized || !job.renderModel?.optimized) {
    return json(request, { error: 'Optimize and upload both delivery tiers before publishing' }, 409);
  }
  const generationEndpoint = job.generationTask?.endpoint;
  if (!isStudioGenerationEndpoint(generationEndpoint)) {
    return json(request, { error: 'The model has no supported generation provenance' }, 409);
  }
  const body = await request.json() as Record<string, unknown>;
  const type = cleanString(body.type, 80);
  const name = cleanString(body.name, 100);
  const category = cleanString(body.category, 50);
  const shape = cleanString(body.shape, 40);
  const color = cleanString(body.color, 20);
  const width = cleanPositive(body.width);
  const depth = cleanPositive(body.depth);
  const height = cleanPositive(body.height);
  const mode = body.mode === 'override' ? 'override' : 'entry';
  const placement = body.placement === 'surface' || body.placement === 'wall' ? body.placement : 'floor';
  const mountY = typeof body.mountY === 'number' && Number.isFinite(body.mountY) && body.mountY >= 0 && body.mountY <= 2_000
    ? body.mountY
    : 0;
  if (
    !type || !/^[a-z0-9][a-z0-9_-]*$/.test(type) || !name || !category ||
    (mode === 'entry' && !allowedCatalogCategories.has(category)) ||
    !shape || !allowedShapes.has(shape) || !color || !/^#[a-f0-9]{6}$/i.test(color) ||
    !width || !depth || !height || body.rightsConfirmed !== true
  ) {
    return json(request, { error: 'Complete valid metadata and confirm reference rights' }, 400);
  }

  const [staged, stagedRender, stagedThumbnail] = await Promise.all([
    env.MODEL_ASSETS.get(job.stagedModel.key),
    env.MODEL_ASSETS.get(job.renderModel.key),
    job.stagedModel.thumbnailKey ? env.MODEL_ASSETS.get(job.stagedModel.thumbnailKey) : null,
  ]);
  if (!staged || !stagedRender) return json(request, { error: 'Staged model package is unavailable' }, 409);
  const finalKey = `models/generated/${type}/${job.stagedModel.sha256.slice(0, 16)}.glb`;
  const finalRenderKey = `models/generated/${type}/${job.renderModel.sha256.slice(0, 16)}.render.glb`;
  const thumbnailMime = job.stagedModel.thumbnailMime;
  const thumbnailExtension = thumbnailMime === 'image/png' ? 'png' : thumbnailMime === 'image/jpeg' ? 'jpg' : 'webp';
  const finalThumbnailKey = stagedThumbnail && thumbnailMime && allowedImageTypes.has(thumbnailMime)
    ? `models/generated/${type}/${job.stagedModel.sha256.slice(0, 16)}.thumbnail.${thumbnailExtension}`
    : null;
  await Promise.all([
    env.MODEL_ASSETS.put(finalKey, staged.body, {
      httpMetadata: {
        contentType: 'model/gltf-binary',
        cacheControl: 'public, max-age=31536000, immutable',
      },
    }),
    env.MODEL_ASSETS.put(finalRenderKey, stagedRender.body, {
      httpMetadata: {
        contentType: 'model/gltf-binary',
        cacheControl: 'public, max-age=31536000, immutable',
      },
    }),
    ...(finalThumbnailKey && stagedThumbnail && thumbnailMime ? [
      env.MODEL_ASSETS.put(finalThumbnailKey, stagedThumbnail.body, {
        httpMetadata: {
          contentType: thumbnailMime,
          cacheControl: 'public, max-age=31536000, immutable',
        },
      }),
    ] : []),
  ]);

  const manifestObject = await env.MODEL_ASSETS.get('catalog/v1/catalog.json');
  if (!manifestObject) return json(request, { error: 'Live catalogue manifest is unavailable' }, 503);
  const manifest = await manifestObject.json<CatalogManifest>();
  if (manifest.version !== 1 || !Array.isArray(manifest.entries)) {
    return json(request, { error: 'Live catalogue manifest is invalid' }, 503);
  }
  manifest.overrides ??= [];
  manifest.entries = manifest.entries.filter((entry) => entry.type !== type);
  manifest.overrides = manifest.overrides.filter((entry) => entry.type !== type);
  const model = {
    url: publicAssetUrl(env, finalKey),
    fit: body.fit === 'width' || body.fit === 'depth' || body.fit === 'height' || body.fit === 'stretch'
      ? body.fit
      : 'contain',
    yaw: typeof body.yaw === 'number' && Number.isFinite(body.yaw) ? body.yaw : 0,
    bytes: job.stagedModel.bytes,
    sha256: job.stagedModel.sha256,
    renderUrl: publicAssetUrl(env, finalRenderKey),
    renderBytes: job.renderModel.bytes,
    renderSha256: job.renderModel.sha256,
    ...(finalThumbnailKey ? { thumbnailUrl: publicAssetUrl(env, finalThumbnailKey) } : {}),
    source: {
      name: 'HomeDesigner AI-generated asset',
      url: `https://fal.ai/models/${generationEndpoint}`,
      author: 'HomeDesigner Model Studio',
      license: 'AI-generated',
      provider: 'fal.ai',
      model: generationEndpoint,
    },
  };
  if (mode === 'override') {
    manifest.overrides.push({ type, model });
  } else {
    manifest.entries.push({
      type, name, category, width, depth, height, color, shape,
      icon: cleanString(body.icon, 12) ?? '▣',
      pro: body.pro !== false,
      placement,
      ...(placement === 'wall' ? { mountY } : {}),
      model,
    });
  }
  await env.MODEL_ASSETS.put('catalog/v1/catalog.json', JSON.stringify(manifest, null, 2), {
    httpMetadata: { contentType: 'application/json', cacheControl: 'public, max-age=60' },
  });
  job.published = { type, modelKey: finalKey, renderModelKey: finalRenderKey, publishedAt: Date.now() };
  await writeModelJob(env, job);
  return json(request, { job: clientModelJob(request, env, job), modelUrl: publicAssetUrl(env, finalKey) });
}

/** Entitlement object ids carrying the Pro lookup key, resolved from the
 *  project catalogue. Cached per isolate: the catalogue changes about never,
 *  and this runs only when the configured id fails to match. */
let proEntitlementIdCache: Set<string> | null = null;

async function revenueCatFetch(env: Env, path: string): Promise<Response> {
  return fetch(
    `https://api.revenuecat.com/v2/projects/${encodeURIComponent(env.REVENUECAT_PROJECT_ID)}${path}`,
    {
      headers: {
        Authorization: `Bearer ${env.REVENUECAT_SECRET_KEY}`,
        Accept: 'application/json',
      },
    },
  );
}

async function proEntitlementIds(env: Env): Promise<Set<string>> {
  if (proEntitlementIdCache) return proEntitlementIdCache;
  const response = await revenueCatFetch(env, '/entitlements?limit=100');
  // Reading the catalogue needs `project_configuration:entitlements:read`,
  // which the customer-facing key may not carry. Failing here is not fatal:
  // the caller keeps whatever the configured id already decided.
  if (!response.ok) throw new Error('RevenueCat entitlement catalogue lookup failed');
  const result = await response.json() as { items?: CatalogueEntitlement[] };
  const ids = proIdsFromCatalogue(result.items);
  // An empty result means the catalogue read did not answer the question, so it
  // must not be remembered as "there is no Pro entitlement".
  if (ids.size > 0) proEntitlementIdCache = ids;
  return ids;
}

/** Pro on the web rail for a signed-in account: the account's own RevenueCat
 *  customer (`google:<sub>`), or a purchase made in a browser before sign-in
 *  that this account has since claimed (web_purchase_links). */
async function revenueCatEntitled(env: Env, subject: string): Promise<boolean> {
  if (await revenueCatCustomerEntitled(env, `google:${subject}`)) return true;
  return webLinkEntitled(env, subject);
}

/** Whether this RevenueCat customer holds Pro right now. Asked live every
 *  time, so a refund ends Pro on the next check. */
async function revenueCatCustomerEntitled(env: Env, appUserId: string): Promise<boolean> {
  const response = await revenueCatFetch(
    env,
    `/customers/${encodeURIComponent(appUserId)}/active_entitlements`,
  );
  // A customer RevenueCat has never seen is a normal free customer.
  if (response.status === 404) return false;
  if (!response.ok) throw new Error('RevenueCat entitlement lookup failed');
  const result = await response.json() as RevenueCatActiveEntitlements;
  const items = liveEntitlements(result.items, Date.now());
  if (items.length === 0) return false;

  const configuredId = env.REVENUECAT_PRO_ENTITLEMENT_ID?.trim() || PRO_ENTITLEMENT_ID;
  if (items.some((item) => matchesProEntitlement(item, configuredId))) return true;

  // This customer holds SOME active entitlement that is not the one we expect.
  // Either they hold an unrelated one (correctly not Pro) or the Pro entitlement
  // was recreated and the configured id is stale — which is the failure mode
  // that locks paying Android customers out, so it is worth one catalogue read
  // to rule out. Never reached for free customers: their item list is empty.
  const ids = await proEntitlementIds(env).catch(() => null);
  if (!ids) return false;
  return items.some((item) => typeof item.entitlement_id === 'string' && ids.has(item.entitlement_id));
}

async function playEntitled(env: Env, subject: string): Promise<boolean> {
  // Only 'active' rows grant Pro. Refunds (daily voided-purchases sync) and
  // failed re-verifies set 'revoked', which ends Pro for every Pro product.
  const rows = await env.COMMUNITY.prepare(PLAY_ENTITLED_ROWS_SQL)
    .bind(subject).all<StoredPlayPurchase>();
  if (rows.results.length === 0) return false;

  // Refunds must eventually revoke a cross-platform grant. Recheck stale
  // receipts against Play, but retain the last verified grant if Google is
  // temporarily unavailable rather than locking a buyer out on an outage.
  for (const row of rows.results) {
    if (Date.now() - row.last_verified_at <= PLAY_VERIFY_CACHE_MS) return true;
    try {
      const result = await verifyAndPersistPlayPurchase(env, row.purchase_token);
      if (result.active) return true;
    } catch {
      return true;
    }
  }
  return false;
}

/** Scheduled: switch refunded/charged-back Play purchases off Pro. Logs counts
 *  and error messages only; tokens and order ids never reach the logs. */
async function runPlayRefundSync(env: Env): Promise<void> {
  try {
    const accessToken = await getPlayAccessToken(env);
    const result = await syncPlayRefunds(env.COMMUNITY, fetch, accessToken, PLAY_PACKAGE_NAME);
    console.log(`play refund sync: ${result.voided} voided, ${result.switchedOff} switched off`);
  } catch (error) {
    console.error(`play refund sync failed: ${error instanceof Error ? error.message : 'unknown error'}`);
  }
}

async function entitlement(request: Request, env: Env, subject: string): Promise<Response> {
  const play = await playEntitled(env, subject);
  if (play) return json(request, { isPro: true, source: 'google_play' });
  const apple = await appleEntitled(env, subject).catch(() => false);
  if (apple) return json(request, { isPro: true, source: 'app_store' });
  try {
    const web = await revenueCatEntitled(env, subject);
    return json(request, { isPro: web, source: web ? 'web_billing' : null });
  } catch {
    return json(request, { error: 'Entitlement lookup failed' }, 502);
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(request) });
    const url = new URL(request.url);

    // A Play receipt must be verified and acknowledged even when the buyer has
    // not created an app account yet. The token is checked with Google before
    // any grant is returned; linking it to a person remains authenticated.
    // The App Store twin of /v1/play/verify: no sign-in, the transaction id is
    // checked with Apple before anything is recorded or returned.
    if (request.method === 'POST' && url.pathname === '/v1/apple/verify') {
      const ip = request.headers.get('CF-Connecting-IP') ?? 'anon';
      const { success } = await env.USER_WRITE_LIMITER.limit({ key: `ip:${ip}:apple-verify` });
      if (!success) return json(request, { error: 'Too many requests' }, 429, { 'Retry-After': '60' });
      try {
        return await verifyApplePurchaseRequest(request, env);
      } catch {
        return json(request, { error: 'The App Store could not verify this purchase.' }, 502);
      }
    }

    if (request.method === 'POST' && url.pathname === '/v1/play/verify') {
      const ip = request.headers.get('CF-Connecting-IP') ?? 'anon';
      const { success } = await env.USER_WRITE_LIMITER.limit({ key: `ip:${ip}:play-verify` });
      if (!success) return json(request, { error: 'Too many requests' }, 429, { 'Retry-After': '60' });
      try {
        return await verifyPlayPurchaseRequest(request, env);
      } catch {
        return json(request, { error: 'Google Play could not verify this purchase.' }, 502);
      }
    }

    // Stripe cannot present a Google identity, so this route is unavoidably
    // public and its HMAC signature is the whole of its authentication. It is
    // matched before authenticate() for that reason, and rate limiting is
    // deliberately NOT applied: throttling Stripe's retries would drop paid
    // purchases on the floor, and a forged request costs one HMAC to reject.
    if (request.method === 'POST' && url.pathname === '/v1/stripe/webhook') {
      try {
        return await stripeWebhook(request, env);
      } catch {
        // 500 so Stripe retries: a transient D1 failure here means a paying
        // customer has not been credited yet.
        return json(request, { error: 'Webhook processing failed' }, 500);
      }
    }

    // Which provider-backed AI tools this deployment can run. Public, so the
    // app can decide whether to offer "Create a plan with AI" before anyone
    // signs in. It says only whether features are switched on.
    if (request.method === 'GET' && url.pathname === '/v1/ai/capabilities') {
      return json(request, {
        design_review: !!env.ANTHROPIC_API_KEY,
        voice_tour: !!env.ANTHROPIC_API_KEY && !!env.ELEVENLABS_API_KEY,
        plan_design: !!env.ANTHROPIC_API_KEY,
        plan_chat: !!env.ANTHROPIC_API_KEY,
        plan_assist: !!env.ANTHROPIC_API_KEY,
      }, 200, { 'Cache-Control': 'public, max-age=300' });
    }

    // Anonymous first-session events. Public (no sign-in: the point is to see
    // what a newcomer does before any account exists). Validated, capped per
    // install id per UTC day, and stored without the IP address or the user
    // agent text (for the website a few coarse classes are kept instead:
    // hd-events.ts visitorClass). The site's own pages post here too.
    if (request.method === 'POST' && url.pathname === '/v1/events') {
      try {
        const result = await recordHdEvents(request, env.COMMUNITY);
        return json(request, result.body, result.status, result.headers);
      } catch {
        return json(request, { error: 'Events are unavailable right now.' }, 503);
      }
    }

    // The free design chat on the website. Public, so every message is counted
    // against the visitor's few free ones and the day's budget before Claude is
    // asked (design-chat-limits.ts). The address only feeds the limiter.
    if (request.method === 'POST' && url.pathname === '/v1/design-chat') {
      if (env.DESIGN_CHAT_ENABLED !== 'true' || !env.ANTHROPIC_API_KEY) return json(request, { error: 'off' }, 404);
      if (!allowedOrigins.has(request.headers.get('Origin') ?? '')) return json(request, { error: 'off' }, 403);
      const { success } = await env.USER_WRITE_LIMITER.limit({ key: `ip:${request.headers.get('CF-Connecting-IP') ?? 'anon'}:design-chat` });
      if (!success) return json(request, { error: 'slow_down' }, 429, { 'Retry-After': '60' });
      const body = await boundedBody(request, 40_000).then((b) => JSON.parse(new TextDecoder().decode(b)) as unknown).catch(() => null);
      const result = await answerDesignChat(body, env.COMMUNITY, env.ANTHROPIC_API_KEY, Date.now());
      return json(request, result.body, result.status);
    }

    // Email unsubscribe. Public: the person clicking a link in an email, or
    // their mail provider (RFC 8058 one-click POST), has no app sign-in. The
    // signed token is the whole credential, it can only ever unsubscribe, and a
    // forged one costs one HMAC to reject, so no rate limit: throttling a mail
    // provider's one-click POSTs would keep mailing people who said stop.
    if (url.pathname === '/v1/email/unsubscribe' && (request.method === 'GET' || request.method === 'POST')) {
      try {
        const result = request.method === 'GET'
          ? await unsubscribeLinkPage(url, env.COMMUNITY, env.UNSUBSCRIBE_SECRET)
          // A missing or oversized body reads as '' (one-click): boundedBody
          // throws on both, and a 503 there would keep mailing someone who said stop.
          : await unsubscribeOneClick(url, env.COMMUNITY, env.UNSUBSCRIBE_SECRET, Date.now(),
            new TextDecoder().decode(await boundedBody(request, 1024).catch(() => new ArrayBuffer(0))));
        return new Response(result.body, {
          status: result.status,
          headers: { ...UNSUBSCRIBE_HEADERS, 'Content-Type': result.contentType },
        });
      } catch {
        return new Response('Please try again later.', {
          status: 503,
          headers: { ...UNSUBSCRIBE_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' },
        });
      }
    }

    // Owner dashboard (src/owner.ts). Matched before authenticate() so every
    // failure -- no token, bad token, unverified or unlisted email, bad
    // signature, stale timestamp, oversized body -- answers the same 404 body
    // and headers as an unknown route, and no 401/403/429 hints the route exists.
    if (url.pathname === '/v1/owner/dashboard' || url.pathname === '/v1/owner/snapshot' || url.pathname === '/v1/owner/ask') {
      const notFound = () => json(request, { error: 'Not found' }, 404);
      try {
        if (request.method === 'GET' && url.pathname === '/v1/owner/dashboard') {
          const body = await ownerDashboard(request, {
            authenticate: (req) => authenticate(req, env),
            ownerEmails: env.OWNER_EMAILS,
            db: env.COMMUNITY,
            bucket: env.USER_DATA,
          });
          return body ? json(request, body) : notFound();
        }
        if (request.method === 'POST' && url.pathname === '/v1/owner/ask') {
          const apiKey = env.ANTHROPIC_API_KEY;
          const result = await ownerAsk(request, {
            authenticate: (req) => authenticate(req, env),
            ownerEmails: env.OWNER_EMAILS,
            db: env.COMMUNITY,
            bucket: env.USER_DATA,
            ask: apiKey ? (system, messages) => claudeText(apiKey, { system, messages }) : null,
          });
          return result ? json(request, result.body, result.status) : notFound();
        }
        if (request.method === 'POST' && url.pathname === '/v1/owner/snapshot') {
          const stored = await ownerSnapshotUpload(request, { secret: env.OWNER_SNAPSHOT_SECRET, bucket: env.USER_DATA });
          return stored ? json(request, { ok: true }) : notFound();
        }
      } catch {
        return notFound();
      }
      return notFound();
    }

    // A shared plan is opened by whoever holds its link, signed in or not: the
    // point of the link is that a newcomer sees their plan before being asked
    // for anything. The id in the path is the only credential.
    const sharedPlan = request.method === 'GET' ? url.pathname.match(SHARED_PLAN_PATH) : null;
    if (sharedPlan) {
      const ip = request.headers.get('CF-Connecting-IP') ?? 'anon';
      const { success } = await env.USER_READ_LIMITER.limit({ key: `ip:${ip}:shared-plan` });
      if (!success) return json(request, { error: 'Too many requests' }, 429, { 'Retry-After': '60' });
      try {
        const now = Date.now();
        const plan = await readSharedPlan(env.COMMUNITY, sharedPlan[1], now);
        if (!plan) return json(request, { error: 'This plan link has expired or was removed.' }, 404);
        ctx.waitUntil(countSharedPlanOpen(env.COMMUNITY, sharedPlan[1], now).catch(() => undefined));
        return json(request, { plan });
      } catch {
        return json(request, { error: 'Shared plans are unavailable right now.' }, 503);
      }
    }

    // Community reads are PUBLIC and are therefore matched before
    // authenticate(). A support forum only signed-in people can read is not a
    // support forum, and Google cannot index what it cannot fetch. Writes fall
    // through to the authenticated block below.
    if (request.method === 'GET' && url.pathname.startsWith('/v1/community/')) {
      try {
        // Anonymous readers have no subject to rate limit on, so the client IP
        // stands in. Cloudflare sets this header at the edge; a caller cannot
        // spoof it.
        const ip = request.headers.get('CF-Connecting-IP') ?? 'anon';
        const { success } = await env.USER_READ_LIMITER.limit({ key: `ip:${ip}:community` });
        if (!success) return json(request, { error: 'Too many requests' }, 429, { 'Retry-After': '60' });

        const image = url.pathname.match(/^\/v1\/community\/images\/([a-f0-9-]{36})$/);
        if (image) {
          const { object, mimeType } = await readCommunityImage(env, image[1]);
          const headers = new Headers(cors(request));
          headers.set('Content-Type', mimeType);
          headers.set('Cache-Control', 'public, max-age=31536000, immutable');
          if (object.httpEtag) headers.set('ETag', object.httpEtag);
          return new Response(object.body, { headers });
        }
        if (url.pathname === '/v1/community/threads') return json(request, await listThreads(env, url));
        const thread = url.pathname.match(/^\/v1\/community\/threads\/([a-f0-9-]{36})$/);
        if (thread) return json(request, await readThread(env, thread[1]));
        const profile = url.pathname.match(/^\/v1\/community\/profiles\/([A-Za-z0-9_-]{3,24})$/);
        if (profile) return json(request, await readProfile(env, profile[1]));
      } catch (error) {
        if (error instanceof CommunityError) return json(request, { error: error.message }, error.status);
        throw error;
      }
    }

    try {
      const identity = await authenticate(request, env);
      const limiter = request.method === 'GET' ? env.USER_READ_LIMITER : env.USER_WRITE_LIMITER;
      const { success } = await limiter.limit({ key: `${identity.subject}:${request.method}:${url.pathname}` });
      if (!success) {
        return json(request, { error: 'Too many requests' }, 429, { 'Retry-After': '60' });
      }
      if (request.method === 'GET' && url.pathname === '/v1/entitlement') {
        return await entitlement(request, env, identity.subject);
      }
      if (request.method === 'POST' && url.pathname === '/v1/play/link') {
        return await linkPlayPurchaseRequest(request, env, identity.subject);
      }
      if (request.method === 'POST' && url.pathname === '/v1/web/link') {
        return await linkWebPurchaseRequest(request, env, identity.subject);
      }
      if (request.method === 'POST' && url.pathname === '/v1/apple/link') {
        try {
          return await linkApplePurchaseRequest(request, env, identity.subject);
        } catch {
          return json(request, { error: 'The App Store could not verify this purchase.' }, 502);
        }
      }
      if (url.pathname === '/v1/email-consent' && (request.method === 'GET' || request.method === 'POST')) {
        const result = request.method === 'GET'
          ? await getEmailConsent(env.COMMUNITY, identity)
          : await postEmailConsent(request, env.COMMUNITY, identity);
        return json(request, result.body, result.status);
      }
      if (request.method === 'GET' && url.pathname === '/v1/points') {
        return await pointsState(request, env, identity);
      }
      if (url.pathname.startsWith('/v1/ai/renders')) {
        try {
          const renderKeys = { fal: env.FAL_KEY, elevenlabs: env.ELEVENLABS_API_KEY };
          const enabled = env.AI_RENDER_ENABLED === 'true' && renderAvailable(renderKeys);
          if (request.method === 'GET' && url.pathname === '/v1/ai/renders') {
            // A job stuck "reserved" would otherwise lock the account until its own id is polled.
            await sweepStaleRenders(env.COMMUNITY, identity.subject);
            const active = await env.COMMUNITY.prepare("SELECT * FROM ai_render_jobs WHERE subject = ? ORDER BY created_at DESC LIMIT 1")
              .bind(identity.subject).first<import('./ai-render').RenderJob>();
            const isPro = await isProSubject(env, identity.subject);
            return json(request, { enabled, isPro,
              freeAvailable: isPro && await freeRenderAvailable(env.COMMUNITY, identity.subject),
              styles: RENDER_STYLES,
              latest: active ? publicRender(active) : null });
          }
          if (request.method === 'POST' && url.pathname === '/v1/ai/renders') {
            // One 18 s deadline for the whole request, well inside the app's timeout (30 s on older apps)
            const deadline = Date.now() + RENDER_POST_DEADLINE_MS;
            if (!enabled) return json(request, { error: 'AI rendering is temporarily unavailable.' }, 503);
            if (!identity.emailVerified) {
              return json(request, { error: 'Sign in with a verified Google account to use AI rendering.' }, 403);
            }
            const bytes = await boundedBody(request, 2_810_000);
            let body: Record<string, unknown>;
            try { body = JSON.parse(new TextDecoder().decode(bytes)); }
            catch { return json(request, { error: 'Invalid render request.' }, 400); }
            if (!body || !validRenderId(body.id) || !validRenderImage(body.image) || !validRenderStyle(body.style)
              || !Number.isSafeInteger(body.expectedCharge) || Number(body.expectedCharge) < 0
              || (body.watermark !== undefined && typeof body.watermark !== 'boolean')) {
              return json(request, { error: 'Send a JPEG preview up to 2 MB and a unique request ID.' }, 400);
            }
            // Older apps never send `watermark`; a free account on one gets a clean render at the premium.
            const isPro = await isProSubject(env, identity.subject);
            await sweepStaleRenders(env.COMMUNITY, identity.subject);
            const { job, created } = await reserveRender(env.COMMUNITY, identity.subject, body.id, Number(body.expectedCharge), body.style,
              { isPro, watermark: body.watermark === true });
            if (!created) return json(request, publicRender(job), 202);
            // Dispatch before answering (waitUntil was cut off every time). On any
            // failure the job is already failed and refunded when this returns.
            // Older apps never say what the capture shows: a room, as it always was.
            const started = await dispatchRender(env.COMMUNITY, renderKeys, job, body.image,
              validRenderView(body.view) ? body.view : 'interior', deadline);
            // A failed start answers with an error status so the app shows job.error.
            return json(request, publicRender(started), started.status === 'failed' ? 502 : 202);
          }
          const match = url.pathname.match(/^\/v1\/ai\/renders\/([a-f0-9-]{36})(\/image)?$/);
          if (request.method === 'GET' && match) {
            let job = await readRender(env.COMMUNITY, identity.subject, match[1]);
            if (!job) return json(request, { error: 'Render not found.' }, 404);
            if (match[2]) {
              const delivery = await deliverRender(env.COMMUNITY, renderKeys, job);
              if (!delivery.ok) return json(request, { error: delivery.error }, delivery.status);
              return new Response(delivery.bytes, { headers: { ...cors(request), 'Content-Type': delivery.contentType, 'Cache-Control': 'no-store' } });
            }
            job = await refreshRender(env.COMMUNITY, renderKeys, job);
            return json(request, publicRender(job));
          }
          return json(request, { error: 'Not found.' }, 404);
        } catch (error) {
          if (error instanceof RenderError) return json(request, { error: error.message }, error.status);
          return json(request, { error: 'Could not check AI rendering. Please retry; no new render was requested.' }, 502);
        }
      }
      if (request.method === 'POST' && url.pathname === '/v1/points/play/claim') {
        try {
          return await claimPlayPoints(request, env, identity);
        } catch {
          // The receipt is still valid and unconsumed, so the client can retry.
          return json(request, { error: 'Google Play could not verify this purchase.' }, 502);
        }
      }
      if (request.method === 'POST' && url.pathname === '/v1/points/checkout') {
        return await createPointsCheckout(request, env, identity);
      }
      if (request.method === 'POST' && url.pathname === '/v1/ai/room-names') {
        return await suggestRoomNames(request, env, identity);
      }
      if (request.method === 'POST' && url.pathname === '/v1/ai/colour-scheme') {
        return await suggestColourScheme(request, env, identity);
      }
      if (request.method === 'POST' && url.pathname === '/v1/ai/listing-description') {
        return await suggestListingDescription(request, env, identity);
      }
      if (request.method === 'POST' && url.pathname === '/v1/ai/design-review') {
        return await reviewDesign(request, env, identity);
      }
      if (request.method === 'POST' && url.pathname === '/v1/ai/voice-tour') {
        return await narrateTour(request, env, identity);
      }
      if (request.method === 'POST' && url.pathname === '/v1/ai/plan') {
        return await designPlan(request, env, identity);
      }
      if (request.method === 'POST' && url.pathname === '/v1/ai/plan-chat') {
        return await chatAboutPlan(request, env, identity);
      }
      if (request.method === 'POST' && url.pathname === '/v1/ai/assistant') {
        return await assistant(request, env, identity);
      }
      if (request.method === 'POST' && url.pathname === '/v1/sync') return await sync(request, env, identity.subject);
      if (request.method === 'DELETE' && url.pathname === '/v1/account') {
        // listAll stops at about 1,250 objects, so sweep until the prefix is empty.
        let deletedObjects = 0;
        for (let pass = 0; pass < 50; pass += 1) {
          const objects = await listAll(env.USER_DATA, `users/${identity.subject}/`);
          if (objects.length === 0) break;
          for (let i = 0; i < objects.length; i += 1000) {
            await env.USER_DATA.delete(objects.slice(i, i + 1000).map((item) => item.key));
          }
          deletedObjects += objects.length;
        }
        // "Delete my account" has to mean the same thing everywhere. Leaving
        // someone's posts up after they erased their designs would make that
        // promise false — and the GDPR request unanswerable.
        await erasePerson(env, identity.subject);
        // Remove image links and direct identity, retaining pseudonymous usage
        // counts so account erasure cannot reset the provider-spend ceiling.
        await env.COMMUNITY.prepare("UPDATE ai_render_jobs SET subject = 'erased:' || allowance_key, result_url = NULL, request_id = NULL WHERE subject = ?")
          .bind(identity.subject).run();
        // The purchase remains valid on the Play account/device, but no longer
        // identifies the erased HomeDesigner account.
        await env.COMMUNITY.prepare(
          `UPDATE play_purchases SET account_subject = NULL, linked_at = NULL WHERE account_subject = ?`,
        ).bind(identity.subject).run();
        // web_purchase_links is left alone on purpose. Pro bought on the web
        // "stays linked to your Google account ... signing in again with the
        // same Google account brings it back" (site/delete-account), which is
        // how the purchases RevenueCat holds under `google:<sub>` behave too.
        // Points die with the account: the balance stops counting towards the
        // outstanding liability, because we no longer owe this person compute.
        // The ledger rows are detached rather than dropped (the financial
        // record of money taken must survive), and the raw sub inside their
        // ids/refs is replaced by a one-way tag. `grant:erased:<tag>` stays as
        // the "already had the free grant" marker.
        await erasePoints(env.COMMUNITY, identity.subject);
        await env.COMMUNITY.prepare('DELETE FROM assist_calls WHERE subject = ?').bind(identity.subject).run();
        // The email address and the whole consent history go too. With no
        // consent row nobody can be emailed, so nothing else is needed.
        await eraseEmailConsent(env.COMMUNITY, identity.subject);
        return json(request, { deleted: deletedObjects });
      }

      if (url.pathname.startsWith('/v1/community/')) {
        try {
          if (request.method === 'POST' && url.pathname === '/v1/community/images') {
            const kind = url.searchParams.get('kind');
            if (kind !== 'avatar' && kind !== 'post') {
              return json(request, { error: 'Choose avatar or post image.' }, 400);
            }
            return json(request, await uploadCommunityImage(env, identity, request, kind), 201);
          }
          const body = request.method === 'GET'
            ? {}
            : await request.json().catch(() => ({})) as Record<string, unknown>;
          if (request.method === 'GET' && url.pathname === '/v1/community/me') {
            return json(request, await readMe(env, identity));
          }
          if (request.method === 'POST' && url.pathname === '/v1/community/me') {
            return json(request, await updateMe(env, identity, body));
          }
          if (request.method === 'POST' && url.pathname === '/v1/community/avatar/remove') {
            return json(request, await removeAvatar(env, identity));
          }
          if (request.method === 'POST' && url.pathname === '/v1/community/threads') {
            return json(request, await createThread(env, identity, body), 201);
          }
          const reply = url.pathname.match(/^\/v1\/community\/threads\/([a-f0-9-]{36})\/posts$/);
          if (request.method === 'POST' && reply) {
            return json(request, await createPost(env, identity, reply[1], body), 201);
          }
          const post = url.pathname.match(/^\/v1\/community\/posts\/([a-f0-9-]{36})$/);
          if (request.method === 'POST' && post) {
            return json(request, await editPost(env, identity, post[1], body));
          }
          const report = url.pathname.match(/^\/v1\/community\/posts\/([a-f0-9-]{36})\/report$/);
          if (request.method === 'POST' && report) {
            return json(request, await reportPost(env, identity, report[1], body));
          }
          if (request.method === 'GET' && url.pathname === '/v1/community/reports') {
            return json(request, await listReports(env, identity));
          }
          if (request.method === 'POST' && url.pathname === '/v1/community/moderate') {
            return json(request, await moderate(env, identity, body));
          }
        } catch (error) {
          if (error instanceof CommunityError) return json(request, { error: error.message }, error.status);
          throw error;
        }
      }

      if (url.pathname.startsWith('/v1/admin/models')) {
        requireModelAdmin(identity, env);
        if (request.method === 'GET' && url.pathname === '/v1/admin/models/jobs') {
          return await listModelJobs(request, env, identity);
        }
        if (request.method === 'POST' && url.pathname === '/v1/admin/models/jobs') {
          return await createModelJob(request, env, identity);
        }
        const match = url.pathname.match(/^\/v1\/admin\/models\/jobs\/([a-f0-9-]{36})(?:\/(source|generate|optimized|metadata|publish))?$/);
        if (match) {
          const job = await readModelJob(env, match[1], identity.subject);
          if (!job) return json(request, { error: 'Model job not found' }, 404);
          const action = match[2];
          if (request.method === 'GET' && !action) {
            const refreshed = await refreshModelJob(env, job);
            return json(request, { job: clientModelJob(request, env, refreshed) });
          }
          if (request.method === 'GET' && action === 'source') return await serveModelSource(request, env, job);
          if (request.method === 'POST' && action === 'generate') {
            return await startModelGeneration(request, env, job);
          }
          if (request.method === 'POST' && action === 'optimized') {
            return await uploadOptimizedModel(request, env, job);
          }
          if (request.method === 'POST' && action === 'metadata') {
            return await suggestModelMetadata(request, env, job);
          }
          if (request.method === 'POST' && action === 'publish') {
            return await publishModel(request, env, job);
          }
        }
      }
      return json(request, { error: 'Not found' }, 404);
    } catch (error) {
      const unauthorized = error instanceof Error && /JWT|Unauthorized|signature|claim/i.test(error.message);
      const forbidden = error instanceof Error && error.message === 'Forbidden';
      return json(
        request,
        { error: unauthorized ? 'Unauthorized' : forbidden ? 'Forbidden' : 'Request failed' },
        unauthorized ? 401 : forbidden ? 403 : 400,
      );
    }
  },
  // Daily cron (wrangler.jsonc triggers.crons, 03:17 UTC): 13-month retention
  // for the anonymous app events, and Play refunds -> Pro off (last 3 days of
  // voided purchases, idempotent, so a refunded order loses Pro within 24 h).
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(purgeOldHdEvents(env.COMMUNITY));
    ctx.waitUntil(purgeAssistCalls(env.COMMUNITY, Date.now()));
    ctx.waitUntil(runPlayRefundSync(env));
  },
} satisfies ExportedHandler<Env>;
