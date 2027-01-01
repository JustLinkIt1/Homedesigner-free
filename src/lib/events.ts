// Anonymous first-session events (see workers/design-sync/src/hd-events.ts).
//
// What is sent: a random install id this module makes for itself on first run,
// the app version, where the install came from (Play campaign / organic / web)
// and one of twenty-two fixed event names with a short slug. What is NEVER used: the
// Android ID, the advertising ID, an account id or an email. On the web only,
// `auto: true` rides along when the browser reports that automation software
// is driving it, so the reads can leave such visits out, and `pad: true` when
// an iPad presents itself as a Mac, so it is counted as the tablet it is.
//
// Everything here is fire-and-forget: `trackEvent` never throws, never awaits
// in the caller and never touches the UI. Offline, events wait in a small queue
// (50 at most, oldest dropped) and go out on the next flush.
import { Capacitor, registerPlugin } from '@capacitor/core';
import { randomUuid } from './randomUuid';
import { APP_VERSION } from './appInfo';
import { initFirst3D } from './first3d';
import { playFailureStage, playTries } from './playFailure';

export type HdEventName =
  | 'app_first_open' | 'template_chosen' | 'editor_opened'
  | 'view_3d_opened' | 'pro_wall_shown' | 'import_result' | 'export' | 'pro_checkout' | 'photo'
  | 'email_optin' | 'pro_wall_action' | 'ai_chat_opened' | 'ai_points' | 'sun' | 'home'
  | 'pro_buy_tap' | 'view_exploded' | 'pro_shown_after_purchase' | 'import_edits' | 'session_time' | 'import_step'
  | 'design_chat';

// `design_chat` (web only, 29 Dec 2026): the design chat at /app/?chat was opened,
// a message was sent, what came of it, and whether the visitor took the design to
// the app. Never a word of what was typed or drawn. The worker keeps the same list.
export const DESIGN_CHAT_DETAILS: readonly string[] = [
  'open', 'sent', 'home', 'kitchen', 'change', 'answer',
  'failed', 'slow_down', 'busy_day', 'used_up', 'to_app', 'export',
];

// `import_edits` (web only, EXEC 26 Dec 2026): how many changes a visitor made to
// the first plan they imported, as they reach 0 (it is on the canvas), 1, 10 and
// 50; `own` for their own file, `sample` for ours (src/lib/importEdits.ts). Never
// what was changed, the plan or its name.
export const IMPORT_EDIT_STEPS = [1, 10, 50] as const;
export const IMPORT_EDITS_DETAILS: readonly string[] = ['own', 'sample'].flatMap((kind) => [0, ...IMPORT_EDIT_STEPS].map((n) => `${kind}:${n}`));

// `session_time` (web only, 27 Dec 2026): how long the app has been on screen
// in this visit, sent as it passes 10 seconds, 1, 3, 10 and 30 minutes. Only
// that step; never what was done in that time. The worker keeps the same list.
export const SESSION_TIME_STEPS_S = [10, 60, 180, 600, 1800] as const;
export const SESSION_TIME_DETAILS: readonly string[] = ['s10', 'm1', 'm3', 'm10', 'm30'];

// `import_step` (the Android app since 1.23.18, the website and the iPhone
// app since 28 Dec 2026): how far an import
// got, and for a failure one fixed reason (src/lib/importSteps.ts). `left:` is the
// window closed without a plan, at that screen; `back:` is the app started again
// after Android had closed it behind the file window. Never the file, its name,
// its size, an error's own text or the plan.
export const IMPORT_STEP_DETAILS: readonly string[] = [
  'open', 'file_window', 'no_file', 'sample',
  'file:pdf', 'file:image', 'file:heic', 'file:dxf', 'file:dwg', 'file:other',
  'preview:plan', 'preview:cad', 'walls_found', 'trace', 'background', 'result',
  'fail:password', 'fail:no_access', 'fail:empty_file', 'fail:dwg_convert', 'fail:no_walls', 'fail:sample',
  'fail:pdf', 'fail:image', 'fail:heic', 'fail:dxf', 'fail:dwg', 'fail:other',
  'left:pick', 'left:busy', 'left:raster', 'left:dxf',
  'back:file', 'back:no_file', 'back:lost',
];

// `view_exploded` (HD exploded view): the 3D Exploded view toggle was turned on,
// once per toggle-on, with how many storeys the project has: `floors:1` to
// `floors:4`, or `floors:5plus` for five or more (no `+`: the slug below would
// turn it into `-`). Never the plan or anything the user named.
export const VIEW_EXPLODED_DETAILS: readonly string[] = ['floors:1', 'floors:2', 'floors:3', 'floors:4', 'floors:5plus'];

// `pro_shown_after_purchase` (HD 12314): how long after the store reported a
// completed Pro purchase the app first showed Pro (the isPro flip, with the
// app in view), as `<platform>:<bucket>`; `<platform>:never` when Pro had not
// shown 120 s after the purchase and the app was still running. At most once
// per app session (src/lib/proShown.ts). Never an order id, product, plan,
// price, amount or any id of the user.

// `pro_buy_tap` (HD 12314, web only): a Buy / Continue tap on the web Pro wall,
// with the wall it came from (as pro_wall_shown names it; an unknown wall is
// `other`). Never a plan, product, price or user id. Android keeps
// `pro_wall_action` buy_tap:<wall> for the same tap.

// `home` (1.22.95, EXEC cycle 653): use of the home screen added in 1.22.88.
// Only fixed shapes: `tab:<tab>` (the user moved to that tab; not the tab the
// app opened on), `news:<article id>` (a news card was opened; the id comes from
// our own feed file, public/feed/v1/<lang>.json, never from the user),
// `action:<target>` (an article's button or "Try it" row was tapped; one of
// FeedTarget in src/lib/feed.ts). Never text the user typed, a project name or
// any id of the user. The five-step path (src/components/home/Path.tsx) has no
// tappable step, so nothing is sent for it.
/** The home screen tabs `home` may name (Settings opens the settings screen). */
export const HOME_TABS = ['home', 'templates', 'projects', 'settings'] as const;
export type HomeTab = typeof HOME_TABS[number];
/** Where an article's button or "Try it" row can lead: FeedTarget in src/lib/feed.ts. */
export const HOME_ACTION_TARGETS = ['templates', 'projects', 'pro', 'template:courtyard', 'template:modern'] as const;
export type HomeActionTarget = typeof HOME_ACTION_TARGETS[number];
/** The design competition (1.23.5, EXEC cycle 685): `competition:card` = its
 * card on Home opened the rules sheet, `competition:home` = the competition home
 * was opened in the editor (started or reopened), `competition:submit` = its
 * 3D view's Submit entry button was tapped (1.23.6). Nothing about the entry. */
export const HOME_COMPETITION = ['card', 'home', 'submit'] as const;
export type HomeCompetition = typeof HOME_COMPETITION[number];
/** An article id `news:<id>` may carry (after slug); any other id is sent as `news:other`. */
export const HOME_NEWS_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
/** The fixed `home` details; `news:<id>` is the one patterned detail (HOME_NEWS_ID). */
export const HOME_DETAILS: readonly string[] = [
  ...HOME_TABS.map((tab) => `tab:${tab}`),
  'news:other',
  ...HOME_ACTION_TARGETS.map((target) => `action:${target}`),
  ...HOME_COMPETITION.map((what) => `competition:${what}`),
];
/** Whether `detail` may ride on `home`. The worker checks the same. */
export function isHomeDetail(detail: string): boolean {
  return HOME_DETAILS.includes(detail) || (detail.startsWith('news:') && HOME_NEWS_ID.test(detail.slice('news:'.length)));
}

/** The only details `pro_checkout` may carry: the step reached on the web Pro
 * checkout, never a price, plan, id, email or account. */
export const PRO_CHECKOUT_STAGES = [
  'signin_click', 'signin_ok', 'checkout_open', 'paid', 'cancel',
  // Back from Google without an account, and which of three fixed reasons.
  'signin_turned_back', 'signin_google_error', 'signin_not_valid',
  // Pay first, sign in after (web): the buyer chose to sign in after paying;
  // our server tied the browser's purchase to their account, found it tied to
  // another account, or could not be asked; the account already had Pro.
  'keep_click', 'link_ok', 'link_other', 'link_fail', 'double_pro',
  // The card fields appeared, or the form had not loaded and a message said so.
  'form_ready', 'form_not_loaded',
] as const;
export type ProCheckoutStage = typeof PRO_CHECKOUT_STAGES[number];

/** The only details `photo` may carry: which Photo path started, failed or saved
 * (path-traced or raster). Never the picture, the plan, the GPU name or a file name. */
export const PHOTO_STAGES = [
  'trace_start', 'trace_first_sample', 'trace_timer_fallback', 'trace_unsupported', 'trace_lost',
  'raster_start', 'trace_saved', 'raster_saved',
] as const;
export type PhotoStage = typeof PHOTO_STAGES[number];

/** The dialogs that show AI point packs (1.22.73): AiPlanDialog, AiChatDialog,
 * AiDesignDialog, AiRenderDialog, AccountPointsDialog. */
export const AI_POINTS_SOURCES = ['plan', 'chat', 'design', 'render', 'account'] as const;
export type AiPointsSource = typeof AI_POINTS_SOURCES[number];
/** What `ai_points` says happened: the balance was below the tool's cost when
 * the dialog opened, the pack list became visible, a pack buy was tapped, or
 * (Android, 1.22.85) that tap reached the Google Play purchase sheet. `pack_sheet`
 * is sent the same whether the user then paid, cancelled, got a pending payment
 * or hit an error on the sheet, so it says nothing about the outcome. */
export const AI_POINTS_KINDS = ['short', 'packs_open', 'pack_tap', 'pack_sheet'] as const;
export type AiPointsKind = typeof AI_POINTS_KINDS[number];
/** The only details `ai_points` may carry: `<kind>:<dialog>`. Never a pack id,
 * price, balance, cost, cancel or purchase result. */
export const AI_POINTS_DETAILS: readonly string[] = AI_POINTS_KINDS.flatMap(
  (kind) => AI_POINTS_SOURCES.map((source) => `${kind}:${source}`),
);

/** The only details `email_optin` may carry: where the opt-in was shown or
 * answered. Never the email address or the account id. */
export const EMAIL_OPTIN_DETAILS = [
  'shown:signin', 'shown:settings', 'yes:signin', 'no:signin', 'yes:settings', 'no:settings',
] as const;
export type EmailOptinDetail = typeof EMAIL_OPTIN_DETAILS[number];

// `pro_wall_action` (Android only, 1.22.58, EXEC cycle 417): did the user tap
// buy on the Pro wall, and if Play then failed, with which Play response code;
// or did they tap "Maybe later", and on which wall (cycle 418); and (1.22.85)
// did that tap reach the Google Play purchase sheet (`sheet:<wall>`), sent the
// same whatever happened on the sheet (paid, cancelled, pending or an error).
// Measurement only: never an order id, product id, SKU, plan, price or amount.
// A user cancel is not an error and is never sent; neither is a pending payment
// nor a purchase success (Purchase history is not declared on Data safety).
/** Play BillingResponseCode values a failed purchase can carry, -3
 * (SERVICE_TIMEOUT) to 12 (NETWORK_ERROR). 1 is USER_CANCELED: never sent. */
export const PLAY_BILLING_ERROR_CODES = [-3, -2, -1, 0, 2, 3, 4, 5, 6, 7, 8, 12] as const;
/** Named (non-numeric) error codes the purchase path can throw, and their slug. */
const BILLING_ERROR_SLUG_BY_CODE: Record<string, string> = {
  PURCHASE_IN_PROGRESS: 'in_progress', // plugin: another purchase is already running
  PRODUCT_NOT_FOUND: 'no_product', // plugin or src/lib/pro.ts: Play returned no product
  PLAN_NOT_SOLD: 'no_product', // src/lib/pro.ts: the plan has no Play product
  OFFER_NOT_FOUND: 'no_offer', // plugin: product without a purchasable offer
  PURCHASE_MISSING: 'no_purchase', // plugin: Play said OK but returned no purchase
  PURCHASE_TIMEOUT: 'timeout', // src/lib/pro.ts: the Play sheet never answered
  STORE_TIMEOUT: 'store_timeout', // src/lib/pro.ts: the product lookup before the sheet timed out
  // iPhone (AppStoreBillingPlugin.swift, code(for:)): all of these were 'other'
  // until 25 Dec 2026. Only the fixed name goes out, never Apple's text.
  NETWORK: 'apple_network',
  NOT_AVAILABLE: 'apple_unavailable', // not sold in this buyer's store
  NOT_FOUND: 'apple_not_found', // Apple returned no product
  NOT_ENTITLED: 'apple_not_entitled', // the build may not sell
  NOT_ALLOWED: 'apple_not_allowed', // purchases switched off on the device
  UNVERIFIED: 'apple_unverified', // Apple's signature did not check out
  SYSTEM_ERROR: 'apple_system',
  STORE_ERROR: 'apple_store', // any other StoreKitError
  PURCHASE_ERROR: 'apple_rejected', // any other Product.PurchaseError
  UNKNOWN: 'apple_unknown',
};
/** Why Play Billing is unavailable (code 3), as one fixed slug (1.22.86, EXEC cycle 649; the
 * same set as Battle Crew 0.2.81). Play's debug message is read on the phone and NEVER sent.
 * blocked: Google's "Play Store is blocked" message; api_v3: Play's "API version is less than 3"
 * text, also seen with an up-to-date Play Store (both checked before store_old; R15, EXEC cycle 664,
 * the same as Battle Crew 0.2.83);
 * store_old: Play Store too old; signed_out: no Google account in Play;
 * country: billing not offered in the account's country; no_service: the billing service
 * could not be bound (Play Store missing or disabled); busy: already connecting;
 * empty: Play gave no message; other: anything else. */
export const PLAY_UNAVAILABLE_REASONS = ['blocked', 'api_v3', 'store_old', 'signed_out', 'country', 'no_service', 'busy', 'empty', 'other'] as const;
export type PlayUnavailableReason = typeof PLAY_UNAVAILABLE_REASONS[number];
export function playUnavailableReason(message: unknown): PlayUnavailableReason {
  const raw = typeof message === 'string' ? message : '';
  // PlayBillingPlugin.reject: "<operation> failed (Play 3 <debug message>)".
  const m = /\(Play\s+-?\d+\s*([\s\S]*)\)\s*$/.exec(raw);
  const text = (m ? m[1] : raw).trim();
  if (!text || text === 'null') return 'empty';
  if (/(^|[^a-z])blocked([^a-z]|$)/i.test(text)) return 'blocked';
  if (/api version is less than 3|billing api version/i.test(text)) return 'api_v3';
  if (/version|less than|update|outdated/i.test(text)) return 'store_old';
  if (/countr|region|location/i.test(text)) return 'country';
  if (/sign(ed)?[ -]?in|log(ged)?[ -]?in|account|authenticat/i.test(text)) return 'signed_out';
  if (/already|in the process/i.test(text)) return 'busy';
  if (/service unavailable|unavailable on device|bind|not (installed|available)/i.test(text)) return 'no_service';
  return 'other';
}
export const BILLING_ERROR_SLUGS = ['in_progress', 'no_product', 'no_offer', 'no_purchase', 'timeout', 'store_timeout', 'other'] as const;
/** The App Store's own. The iPhone's buy tap does not repeat, so no :t2/:t3. */
export const APPLE_ERROR_SLUGS = [
  'apple_network', 'apple_unavailable', 'apple_not_found', 'apple_not_entitled', 'apple_not_allowed',
  'apple_unverified', 'apple_system', 'apple_store', 'apple_rejected', 'apple_unknown',
] as const;
/** The network-type failures (1.23.11): Play 12 NETWORK_ERROR, -1
 * SERVICE_DISCONNECTED, 2 SERVICE_UNAVAILABLE, -3 SERVICE_TIMEOUT, and our own
 * product lookup that timed out. These carry the step they failed at, read by
 * playFailureStage, so the numbers say whether connecting, the product lookup
 * or the launch of the sheet failed. Plain billing_error:<code> stays valid
 * for older apps and for a failure from the open sheet ('purchase' stage). */
export const PLAY_NETWORK_ERROR_CODES = ['12', '-1', '2', '-3', 'store_timeout'] as const;
export const PLAY_NETWORK_ERROR_STAGES = ['connect', 'query', 'launch'] as const;
/** 1.23.13: a buy tap repeats a failure before the Play sheet by itself (up
 * to 3 tries, src/lib/pro.ts runPlayTries). The failures it repeats, as the
 * key the event names them by: the network-type codes above, and code 3 with
 * no message from Play (3:empty). */
export const PLAY_RETRY_KEYS = [...PLAY_NETWORK_ERROR_CODES, '3:empty'] as const;
/** The try counts a final billing_error can name: `:t1` to `:t3`. */
export const PLAY_TRY_COUNTS = [1, 2, 3] as const;
/** Every billing_error detail without a step: the plain codes, code 3 with its
 * reason and the named slugs. After a repeated try (t2, t3) any of them can be
 * the final failure, and then carries the count. */
const BILLING_ERROR_PLAIN_DETAILS: readonly string[] = [
  ...PLAY_BILLING_ERROR_CODES.map((code) => `billing_error:${code}`),
  ...PLAY_UNAVAILABLE_REASONS.map((reason) => `billing_error:3:${reason}`),
  ...BILLING_ERROR_SLUGS.map((slug) => `billing_error:${slug}`),
];
/** Every value `pro_wall_shown` can carry (ProUpsellModal: trigger ?? feature ??
 * 'direct'): each ProTrigger, each ProFeature and 'direct'. A "Maybe later" tap
 * sends `later:<one of these>` (EXEC cycle 418). tests/events.mjs keeps this in
 * step with the ProTrigger / ProFeature types in src/lib/pro.ts. */
export const PRO_WALL_FROM = [
  'projects:new', 'projects:import', 'projects:sample', 'projects:duplicate',
  'multiFloor:add', 'multiFloor:clone', 'multiFloor:aiPlan',
  'pdfExport:pdf', 'pdfExport:dxf', 'pdfExport:ifc',
  'catalog:item', 'catalog:opening', 'catalog:appliance', 'catalog:uppers', 'catalog:corner', 'catalog:style',
  'cleanExport:saved', 'cleanExport:render', 'aiPlans:short', '3d_exit', 'feed',
  'keepPlan:edits', 'keepPlan:shown', 'keepPlan:bar', 'keepPlan:locked',
  'multiFloor', 'pdfExport', 'catalog', 'projects', 'aiRender', 'cleanExport', 'voiceTour', 'aiPlans',
  'direct',
] as const;
/** The only details `pro_buy_tap` may carry: the wall, or `other`. */
export const PRO_BUY_TAP_DETAILS: readonly string[] = [...PRO_WALL_FROM, 'other'];
/** `pro_shown_after_purchase` platforms: the Android app (Play), the web app,
 * the iOS app (App Store). */
export const PRO_SHOWN_PLATFORMS = ['android', 'web', 'ios'] as const;
export type ProShownPlatform = (typeof PRO_SHOWN_PLATFORMS)[number];
/** Seconds from the completed purchase to Pro on screen, in buckets, and
 * `never` (not within PRO_SHOWN_NEVER_MS). Never the raw number. */
export const PRO_SHOWN_BUCKETS = ['s0-2', 's3-5', 's6-10', 's11-30', 's31-120', 's120plus', 'never'] as const;
export type ProShownBucket = (typeof PRO_SHOWN_BUCKETS)[number];
/** Pro not on screen this long after the purchase: `<platform>:never`. */
export const PRO_SHOWN_NEVER_MS = 120_000;
/** The only details `pro_shown_after_purchase` may carry: `<platform>:<bucket>`. */
export const PRO_SHOWN_DETAILS: readonly string[] = PRO_SHOWN_PLATFORMS.flatMap(
  (platform) => PRO_SHOWN_BUCKETS.map((bucket) => `${platform}:${bucket}`),
);
/** The bucket for `ms` milliseconds (whole seconds, rounded down): 0-2, 3-5,
 * 6-10, 11-30, 31-120, then more than 120. A negative or broken time (the clock
 * moved, or Pro was already on screen) counts as 0. */
export function proShownBucket(ms: number): Exclude<ProShownBucket, 'never'> {
  const s = Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0;
  if (s <= 2) return 's0-2';
  if (s <= 5) return 's3-5';
  if (s <= 10) return 's6-10';
  if (s <= 30) return 's11-30';
  if (s <= 120) return 's31-120';
  return 's120plus';
}
/** The walls that offer the free "Replace my current project" exit (part 59). */
export const PRO_WALL_REPLACE_FROM = ['projects:new', 'projects:import'] as const;
export type ProWallReplaceFrom = (typeof PRO_WALL_REPLACE_FROM)[number];
/** The free "Delete <name> and start a new one" choice on those walls (1.23.10,
 *  the Boss's order of 15 Dec): offered, tapped, confirmed. */
export const PRO_WALL_DELETE_STAGES = ['delete_shown', 'delete_tap', 'delete_confirm'] as const;
export type ProWallDeleteStage = (typeof PRO_WALL_DELETE_STAGES)[number];
/** The only details `pro_wall_action` may carry. */
export const PRO_WALL_ACTIONS: readonly string[] = [
  'buy_tap', // old apps (before part 58) send the buy tap without its wall
  ...PRO_WALL_FROM.map((from) => `buy_tap:${from}`),
  'buy_tap:other',
  ...PLAY_BILLING_ERROR_CODES.map((code) => `billing_error:${code}`),
  // Code 3 with its reason (1.22.86); plain billing_error:3 stays for older apps.
  ...PLAY_UNAVAILABLE_REASONS.map((reason) => `billing_error:3:${reason}`),
  ...BILLING_ERROR_SLUGS.map((slug) => `billing_error:${slug}`),
  ...APPLE_ERROR_SLUGS.map((slug) => `billing_error:${slug}`),
  // A network-type failure with the step it failed at (1.23.11).
  ...PLAY_NETWORK_ERROR_CODES.flatMap((code) => PLAY_NETWORK_ERROR_STAGES.map((stage) => `billing_error:${code}:${stage}`)),
  // 1.23.13: the final failure of a buy tap after the app's own tries, with
  // the step and the try count (t1-t3) for a failure it repeats...
  ...PLAY_RETRY_KEYS.flatMap((key) => PLAY_NETWORK_ERROR_STAGES.flatMap((stage) =>
    PLAY_TRY_COUNTS.map((n) => `billing_error:${key}:${stage}:t${n}`))),
  // ...and the count alone for any other failure that came after a repeat.
  ...BILLING_ERROR_PLAIN_DETAILS.flatMap((detail) => [`${detail}:t2`, `${detail}:t3`]),
  // 1.23.13: a repeated try reached the Play sheet: what it repeated, and on
  // which try. The same whatever then happened on the sheet.
  ...PLAY_RETRY_KEYS.flatMap((key) => PLAY_NETWORK_ERROR_STAGES.flatMap((stage) =>
    [2, 3].map((n) => `billing_retry_ok:${key}:${stage}:t${n}`))),
  ...PRO_WALL_FROM.map((from) => `later:${from}`),
  'later:other',
  // The wall closed without a choice: backdrop or Escape (web close logging, EXEC cycle 701).
  ...PRO_WALL_FROM.map((from) => `close:${from}`),
  'close:other',
  // The wall's free "Replace my current project" exit, confirmed (part 59).
  ...PRO_WALL_REPLACE_FROM.map((from) => `replace:${from}`),
  // The free delete choice, by stage and wall (1.23.10), on web and Android.
  ...PRO_WALL_DELETE_STAGES.flatMap((stage) => PRO_WALL_REPLACE_FROM.map((from) => `${stage}:${from}`)),
  // The buy tap reached the Play purchase sheet (1.22.85), by wall. Never the
  // outcome: see reachedPlaySheet in src/lib/pro.ts.
  ...PRO_WALL_FROM.map((from) => `sheet:${from}`),
  'sheet:other',
  // 1.23.15: "Open Play Store" tapped after billing_error:-2 (Play Store too old).
  'open_play_store',
];

/** The buyer closed the sheet, which is no error. Apple usually answers
 * "cancelled", but can also throw it (CANCELLED), with a text in the phone's
 * own language: until 25 Dec 2026 that was logged as 'other' and shown as an
 * error message. */
export function isPurchaseCancel(err: unknown): boolean {
  const raw = err !== null && typeof err === 'object' ? (err as { code?: unknown }).code : undefined;
  const code = typeof raw === 'string' || typeof raw === 'number' ? String(raw).trim() : '';
  return code === 'USER_CANCELED' || code === 'CANCELLED' || code === '1' || /cancel/i.test(err instanceof Error ? err.message : '');
}

/**
 * The `pro_wall_action` detail for an error thrown by a purchase, or null when
 * nothing may be sent: a user cancel (code USER_CANCELED or 1, or a message
 * that says cancel) or a pending payment. Reads the error's `code`; the message
 * is used only for the cancel test and, for code 3 (BILLING_UNAVAILABLE, 1.22.86),
 * to pick one of PLAY_UNAVAILABLE_REASONS on the phone, and for a network-type
 * failure (1.23.11) to name the step, one of PLAY_NETWORK_ERROR_STAGES. No text
 * from Play or the product ever leaves the device.
 */
export function billingErrorDetail(err: unknown): string | null {
  const detail = baseBillingErrorDetail(err);
  // 1.23.13: a buy tap's final failure names its try count (src/lib/pro.ts
  // runPlayTries); a failure the tap repeats also names its step.
  const tries = playTries(err);
  if (detail === null || tries === null || tries > PLAY_TRY_COUNTS.length) return detail;
  const retried = playRetryKey(err);
  if (retried) return `billing_error:${retried.key}:${retried.stage}:t${tries}`;
  return tries >= 2 ? `${detail}:t${tries}` : detail;
}

/** The `pro_wall_action` detail for a buy tap whose repeated try (the
 * `tries`-th, 2 or 3) reached the Play sheet after `retriedAfter` failed
 * (1.23.13): `billing_retry_ok:<key>:<stage>:t<n>`, or null when that error is
 * not one the tap repeats. Nothing about the sheet's outcome. */
export function billingRetryOkDetail(retriedAfter: unknown, tries: number): string | null {
  const retried = playRetryKey(retriedAfter);
  if (!retried || !Number.isInteger(tries) || tries < 2 || tries > PLAY_TRY_COUNTS.length) return null;
  return `billing_retry_ok:${retried.key}:${retried.stage}:t${tries}`;
}

/** The PLAY_RETRY_KEYS key and the step of a failure before the Play sheet
 * that the buy tap repeats, or null for any other error. Mirrors
 * isRetryableBeforeSheet in src/lib/pro.ts. */
function playRetryKey(err: unknown): { key: string; stage: string } | null {
  const raw = err !== null && typeof err === 'object' ? (err as { code?: unknown }).code : undefined;
  const code = typeof raw === 'string' || typeof raw === 'number' ? String(raw).trim() : '';
  const message = err instanceof Error ? err.message : '';
  const stage = playFailureStage(err) ?? (code === 'STORE_TIMEOUT' ? 'query' : null);
  if (!stage || !(PLAY_NETWORK_ERROR_STAGES as readonly string[]).includes(stage)) return null;
  if (code === 'STORE_TIMEOUT') return { key: 'store_timeout', stage };
  if ((PLAY_NETWORK_ERROR_CODES as readonly string[]).includes(code)) return { key: code, stage };
  if (code === '3' && playUnavailableReason(message) === 'empty') return { key: '3:empty', stage };
  return null;
}

function baseBillingErrorDetail(err: unknown): string | null {
  const raw = err !== null && typeof err === 'object' ? (err as { code?: unknown }).code : undefined;
  const code = typeof raw === 'string' || typeof raw === 'number' ? String(raw).trim() : '';
  const message = err instanceof Error ? err.message : '';
  if (isPurchaseCancel(err)) return null;
  if (code === 'PURCHASE_PENDING') return null;
  if (/^-?\d+$/.test(code)) {
    const n = Number(code);
    if (n === 3) return `billing_error:3:${playUnavailableReason(message)}`;
    if (!(PLAY_BILLING_ERROR_CODES as readonly number[]).includes(n)) return 'billing_error:other';
    return withNetworkStage(`billing_error:${n}`, String(n), err);
  }
  const slug = Object.prototype.hasOwnProperty.call(BILLING_ERROR_SLUG_BY_CODE, code) ? BILLING_ERROR_SLUG_BY_CODE[code] : 'other';
  return withNetworkStage(`billing_error:${slug}`, slug, err);
}

/** `detail` plus `:<stage>` for a network-type failure before the Play sheet;
 * `detail` alone otherwise. STORE_TIMEOUT is only ever set on the product
 * lookup before the sheet (src/lib/pro.ts), whose own timeout message names no
 * plugin step, so it is the 'query' step. */
function withNetworkStage(detail: string, key: string, err: unknown): string {
  if (!(PLAY_NETWORK_ERROR_CODES as readonly string[]).includes(key)) return detail;
  const stage = playFailureStage(err) ?? (key === 'store_timeout' ? 'query' : null);
  return stage && (PLAY_NETWORK_ERROR_STAGES as readonly string[]).includes(stage) ? `${detail}:${stage}` : detail;
}

const BASE = (import.meta.env.VITE_CLOUD_SYNC_URL ?? '').replace(/\/$/, '');
const INSTALL_KEY = 'homedesigner.install.v1';
const SOURCE_KEY = 'homedesigner.installSource.v1';
const FIRST_OPEN_KEY = 'homedesigner.firstOpen.v1';
// Data an install from before this module already has (src/lib/projects.ts).
// Found on the first launch after an update: that is an upgrade, not a first
// open, and is not reported (a release-day flood would fake the baseline).
const EARLIER_DATA_KEYS = ['homedesigner.projects.index.v1', 'homedesigner.project.v1', 'homedesigner.activeProject.v1'];
const MAX_QUEUE = 50;
const MAX_PER_REQUEST = 20;
const FLUSH_DELAY_MS = 2_000;
const SEND_TIMEOUT_MS = 10_000;
const REFERRER_TIMEOUT_MS = 2_000;

interface QueuedEvent { event: HdEventName; detail?: string; landing_path?: string }
interface InstallReferrerPlugin { getReferrer(): Promise<{ ok?: boolean; referrer: string }> }
const InstallReferrer = registerPlugin<InstallReferrerPlugin>('InstallReferrer');

let queue: QueuedEvent[] = [];
let flushTimer: number | null = null;
let sending = false;
let sourcePromise: Promise<string> | null = null;
const firedThisSession = new Set<string>();

const slug = (value: string, max: number): string =>
  value.toLowerCase().replace(/[^a-z0-9:_.-]+/g, '-').replace(/^[^a-z0-9]+/, '').slice(0, max);

export function installId(): string | null {
  try {
    const stored = localStorage.getItem(INSTALL_KEY);
    if (stored && stored.length === 36) return stored;
    const id = randomUuid();
    localStorage.setItem(INSTALL_KEY, id);
    return id;
  } catch {
    return null; // no storage: an id that changes every launch would only mislead
  }
}

/** Web only: the browser says automation software is driving it (our own smoke
 * runs, monitors, AI agents). Sent as `auto` so the reads can leave such visits
 * out. The Android and iPhone apps never send it. */
function automated(): boolean {
  try {
    return !Capacitor.isNativePlatform() && typeof navigator !== 'undefined' && navigator.webdriver === true;
  } catch {
    return false;
  }
}

/** Web only: iPadOS presents itself to websites as a Mac, and only the page
 * can tell them apart (a Mac has no touch screen). Sent as `pad` so the
 * visitor is counted as a tablet. The Android and iPhone apps never send it. */
function padHint(): boolean {
  try {
    return !Capacitor.isNativePlatform() && typeof navigator !== 'undefined'
      && /Macintosh/.test(navigator.userAgent ?? '') && navigator.maxTouchPoints > 1;
  } catch {
    return false;
  }
}

/** Play referrer string -> "utm_source:utm_campaign", "google-ads", or "organic".
 *  A Google Ads click reaches Play with a click id (gclid, or gbraid/wbraid)
 *  and no utm_source, so those installs read as organic until 1.23.9: every
 *  Android first open of the 1-10 Dec India App campaign did (cycle 699). Only
 *  the fact of an ad click is kept as "google-ads"; the click id never is. */
export function sourceFromReferrer(referrer: string): string {
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(referrer);
  } catch {
    return 'organic';
  }
  const src = (params.get('utm_source') ?? '').trim();
  const campaign = (params.get('utm_campaign') ?? '').trim();
  const medium = (params.get('utm_medium') ?? '').trim().toLowerCase();
  const notSet = (v: string) => !v || /^\(?not set\)?$/i.test(v);
  const adClick = ['gclid', 'gbraid', 'wbraid'].some((k) => !notSet((params.get(k) ?? '').trim()));
  if (notSet(src) && adClick) return slug(notSet(campaign) ? 'google-ads' : `google-ads:${campaign}`, 64) || 'google-ads';
  if (notSet(src) || medium === 'organic') return 'organic';
  const joined = notSet(campaign) ? src : `${src}:${campaign}`;
  return slug(joined, 64) || 'organic';
}

/**
 * The `source` a web session reports. Our own dev servers (smoke runs, the
 * floor-plan and promo recordings) post to the production events worker; they
 * report `web-dev` so the daily reads can leave them out (EXEC cycle 275).
 * Production web stays `web`.
 */
export function webSourceFor(dev: boolean, host: string): string {
  return dev || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(host) ? 'web-dev' : 'web';
}

/**
 * Where a web first open came from, carried on `app_first_open` as its detail
 * (the session `source` stays `web`, which the daily reads rely on). A tagged
 * link wins (`?utm_source=reddit&utm_campaign=j6` -> "reddit:j6"); otherwise
 * another site's referrer host ("ref:reddit.com"); otherwise nothing. Only the
 * host of a referrer is kept, never its path.
 */
export function webLanding(search: string, referrer: string, ownHost: string): string | undefined {
  const query = search.replace(/^\?/, '');
  const tagged = sourceFromReferrer(query);
  if (tagged !== 'organic') return tagged;
  // `?ref=g2` (directory and partner links): "ref:g2".
  try {
    const ref = (new URLSearchParams(query).get('ref') ?? '').trim();
    if (ref) return slug(`ref:${ref}`, 64) || undefined;
  } catch { /* bad query */ }
  try {
    const host = new URL(referrer).hostname.toLowerCase().replace(/^www\./, '');
    const own = ownHost.toLowerCase().replace(/^www\./, '');
    if (host && host !== own) return slug(`ref:${host}`, 64) || undefined;
  } catch { /* no or bad referrer */ }
  return undefined;
}

const SITE_LANDING_KEY = 'homedesigner.landing.v1';
const SITE_LANDING_MAX_AGE_MS = 30 * 86_400_000;

interface SiteLandingRecord { s?: unknown; r?: unknown; p?: unknown; t?: unknown }

/** The site's landing record if it is there and under 30 days old. */
function readSiteLanding(raw: string | null | undefined, now: number): SiteLandingRecord | undefined {
  try {
    const stored = raw === undefined ? localStorage.getItem(SITE_LANDING_KEY) : raw;
    if (!stored) return undefined;
    const v = JSON.parse(stored) as SiteLandingRecord | null;
    if (!v || typeof v.t !== 'number' || !(now - v.t >= 0 && now - v.t < SITE_LANDING_MAX_AGE_MS)) return undefined;
    return v;
  } catch {
    return undefined;
  }
}

/**
 * Where the visitor first reached the website (stored by site/assets/site-menu.js:
 * only the tag fields, the other site's host and the landing page's path, for
 * 30 days). It wins over the app link's own tag, which is the site button's ("website:home-hero"), because
 * the arrival is what YouTube, directory and email reads need (EXEC cycle 710).
 */
export function siteLanding(ownHost: string, raw?: string | null, now = Date.now()): string | undefined {
  const v = readSiteLanding(raw, now);
  if (!v) return undefined;
  return webLanding(typeof v.s === 'string' ? v.s : '', typeof v.r === 'string' ? v.r : '', ownHost);
}

export const LANDING_PATH_MAX = 80;

/**
 * A page path fit to send as `landing_path`: the path only (a query or hash is
 * cut off, `index.html` dropped, lowercased), at most 80 characters, and only
 * a-z 0-9 / _ -. Anything else (a host, a %-encoded or odd character) is junk:
 * undefined, never a cleaned-up guess.
 */
export function landingPathOf(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const path = raw.split(/[?#]/, 1)[0].toLowerCase().replace(/\/{2,}/g, '/').replace(/index\.html$/, '');
  if (!/^\/[a-z0-9/_-]*$/.test(path)) return undefined;
  return path.slice(0, LANDING_PATH_MAX);
}

/**
 * `landing_path` for app_first_open (EXEC 21 Dec): where the visitor landed,
 * following the same winner as firstOpenLanding(). When the app link itself
 * names an outside source (a direct /app/ landing from chatgpt.com, a tagged
 * link), it is the app page's own path. Otherwise it is the first site page
 * from the site's landing record; a record from before the site stored paths
 * sends none. With no record, an app page reached from outside the site sends
 * its own path, and one reached from a site page sends none (the real landing
 * is unknown).
 */
export function firstOpenLandingPath(
  raw: string | null | undefined,
  page: { search: string; pathname: string; referrer: string; ownHost: string },
  now = Date.now(),
): string | undefined {
  const app = webLanding(page.search, page.referrer, page.ownHost);
  if (app && !/^(website|seo)(:|$)/.test(app)) return landingPathOf(page.pathname);
  const v = readSiteLanding(raw, now);
  if (v) return landingPathOf(v.p);
  try {
    const host = new URL(page.referrer).hostname.toLowerCase().replace(/^www\./, '');
    if (host && host === page.ownHost.toLowerCase().replace(/^www\./, '')) return undefined;
  } catch { /* no or bad referrer: a direct landing */ }
  return landingPathOf(page.pathname);
}

/** The app link's own landing wins when it names an outside source; the
 *  site's buttons (`website:*`, `seo:*`) and an untagged open give way to where
 *  the visitor reached the site. */
export function firstOpenLanding(app: string | undefined, site: string | undefined): string | undefined {
  if (app && !/^(website|seo)(:|$)/.test(app)) return app;
  return site ?? app;
}

function readSource(): Promise<string> {
  if (!sourcePromise) {
    sourcePromise = (async () => {
      if (!Capacitor.isNativePlatform()) {
        const host = typeof location !== 'undefined' ? location.hostname : '';
        return webSourceFor(Boolean((import.meta as { env?: { DEV?: boolean } }).env?.DEV), host);
      }
      // The App Store has no install referrer: every iOS install is 'ios'.
      if (Capacitor.getPlatform() === 'ios') return 'ios';
      try {
        const cached = localStorage.getItem(SOURCE_KEY);
        if (cached) return cached;
      } catch { /* ignore */ }
      try {
        const { ok, referrer } = await Promise.race([
          InstallReferrer.getReferrer(),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), REFERRER_TIMEOUT_MS)),
        ]);
        if (ok === false) return 'unknown'; // Play could not answer: retried next launch, not cached
        const source = sourceFromReferrer(String(referrer ?? ''));
        // The plugin answers "" when Play has no referrer to give; that is
        // organic, while a failed or slow read stays "unknown" and is retried
        // next launch rather than cached.
        try { localStorage.setItem(SOURCE_KEY, source); } catch { /* ignore */ }
        return source;
      } catch {
        return 'unknown';
      }
    })();
  }
  return sourcePromise;
}

function scheduleFlush(delay = FLUSH_DELAY_MS): void {
  if (flushTimer !== null || queue.length === 0) return;
  flushTimer = window.setTimeout(() => { flushTimer = null; void flush(); }, delay);
}

/** Send what is queued. Never throws. `keepalive` lets it survive a tab hide. */
export async function flush(keepalive = false): Promise<void> {
  if (sending || queue.length === 0 || !/^https:\/\//.test(BASE)) return;
  sending = true;
  let sent = false;
  try {
    const install = installId();
    if (!install) { queue = []; return; }
    const source = await readSource();
    // session_time never shares a request with another event, and the others
    // go first: a server that does not know the name yet (an older worker
    // during a release, or after a rollback) refuses the whole request, and
    // that must never cost an event the funnels are built on.
    const others = queue.filter((e) => e.event !== 'session_time');
    const batch = (others.length > 0 ? others : queue).slice(0, MAX_PER_REQUEST);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
    try {
      const response = await fetch(`${BASE}/v1/events`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ install, app_version: slug(APP_VERSION, 24), source, ...(automated() ? { auto: true } : {}), ...(padHint() ? { pad: true } : {}), events: batch }),
        signal: controller.signal,
        keepalive,
      });
      // 2xx stored; 4xx (invalid / over the daily cap) will not improve on a
      // retry, so drop. Only a server/network failure keeps the batch.
      if (response.status < 500) queue = queue.filter((e) => !batch.includes(e));
      sent = true;
    } finally {
      window.clearTimeout(timer);
    }
  } catch {
    /* offline or timed out: keep the queue for the next flush */
  } finally {
    sending = false;
    if (queue.length > MAX_QUEUE) queue = queue.slice(-MAX_QUEUE);
    // More than one request's worth was waiting: send the rest too.
    if (sent && queue.length > 0) scheduleFlush(500);
  }
}

/** Queue one event. `once: true` limits it to the first call per app session;
 * `once: 'detail'` to the first call per app session for that event and detail. */
export function trackEvent(event: HdEventName, detail?: string, opts: { once?: boolean | 'detail'; landingPath?: string } = {}): void {
  try {
    if (!/^https:\/\//.test(BASE)) return;
    // Belt and braces for the privacy promise: nothing but a stage name may ride on pro_checkout.
    if (event === 'pro_checkout' && !(PRO_CHECKOUT_STAGES as readonly string[]).includes(detail ?? '')) return;
    // Same for photo: only a Photo stage name.
    if (event === 'photo' && !(PHOTO_STAGES as readonly string[]).includes(detail ?? '')) return;
    // And for email_optin: only one of its six fixed details.
    if (event === 'email_optin' && !(EMAIL_OPTIN_DETAILS as readonly string[]).includes(detail ?? '')) return;
    // And for pro_wall_action: buy_tap[:<wall>], later:<wall>, replace:<wall> or a billing_error code, never purchase data.
    if (event === 'pro_wall_action' && !PRO_WALL_ACTIONS.includes(detail ?? '')) return;
    // And for pro_buy_tap (12314): only the wall slug.
    if (event === 'pro_buy_tap' && !PRO_BUY_TAP_DETAILS.includes(detail ?? '')) return;
    // And for pro_shown_after_purchase (12314): only <platform>:<bucket>, never a time, order or product.
    if (event === 'pro_shown_after_purchase' && !PRO_SHOWN_DETAILS.includes(detail ?? '')) return;
    // And for ai_chat_opened: only where the plan chat was opened from.
    if (event === 'ai_chat_opened' && detail !== 'toast' && detail !== 'card') return;
    // And for ai_points: only <short|packs_open|pack_tap>:<dialog>.
    if (event === 'ai_points' && !AI_POINTS_DETAILS.includes(detail ?? '')) return;
    // And for sun (1.22.79): only that the 3D "Time of day" slider was moved, never the time.
    if (event === 'sun' && detail !== 'moved') return;
    // And for import_step: only one of its fixed steps or reasons.
    if (event === 'import_step' && !IMPORT_STEP_DETAILS.includes(detail ?? '')) return;
    // And for view_exploded: only floors:<1-4>, the project's storey count.
    if (event === 'view_exploded' && !VIEW_EXPLODED_DETAILS.includes(detail ?? '')) return;
    // And for import_edits: only <own|sample>:<0|1|10|50>.
    if (event === 'import_edits' && !IMPORT_EDITS_DETAILS.includes(detail ?? '')) return;
    // And for session_time: web only, and only one of its five steps.
    if (event === 'session_time' && (Capacitor.isNativePlatform() || !SESSION_TIME_DETAILS.includes(detail ?? ''))) return;
    // And for design_chat: web only, and only one of its fixed details.
    if (event === 'design_chat' && (Capacitor.isNativePlatform() || !DESIGN_CHAT_DETAILS.includes(detail ?? ''))) return;
    // And for home (1.22.95): only tab:/news:/action: in their fixed shapes, never free text.
    if (event === 'home' && !isHomeDetail(detail ?? '')) return;
    if (opts.once) {
      const key = opts.once === 'detail' ? `${event}|${detail ?? ''}` : event;
      if (firedThisSession.has(key)) return;
      firedThisSession.add(key);
    }
    const clean = detail ? slug(detail, 64) : '';
    const item: QueuedEvent = clean ? { event, detail: clean } : { event };
    // Only app_first_open carries where the visitor landed, and only a clean path.
    const landingPath = event === 'app_first_open' ? landingPathOf(opts.landingPath) : undefined;
    if (landingPath) item.landing_path = landingPath;
    queue.push(item);
    if (queue.length > MAX_QUEUE) queue = queue.slice(-MAX_QUEUE);
    scheduleFlush();
  } catch {
    /* analytics must never break the app */
  }
}

/** One step of the web Pro checkout funnel. Web only: the Android purchase path never calls this. */
export function trackProCheckout(stage: ProCheckoutStage): void {
  // Web only (EXEC cycle 130): a 'paid' step tied to the install id inside the Android app could
  // count as Play's Purchase history data type, which the Data safety form doesn't declare.
  if (Capacitor.isNativePlatform()) return;
  trackEvent('pro_checkout', stage);
}

/** A tap on buy, or how Play failed it, on the Android Pro wall. Android only:
 * the web keeps its own `pro_checkout` funnel. */
export function trackProWallAction(detail: string): void {
  if (!Capacitor.isNativePlatform()) return;
  trackEvent('pro_wall_action', detail);
}

/** The Pro wall `from` as a pro_wall_action suffix: a wall not in
 * PRO_WALL_FROM becomes `other`. */
function proWallSlug(from: string): string {
  return (PRO_WALL_FROM as readonly string[]).includes(from) ? from : 'other';
}

/** The buy tap on the Pro wall `from` (trigger ?? feature ?? 'direct', as
 * pro_wall_shown sends it). Android only; one event per tap (part 58). */
export function trackProWallBuyTap(from: string): void {
  trackProWallAction(`buy_tap:${proWallSlug(from)}`);
}

/** A Buy / Continue tap on the web Pro wall `from` (12314). Web only: on
 * Android the same tap is pro_wall_action buy_tap:<wall>. One event per tap. */
export function trackProBuyTap(from: string): void {
  if (Capacitor.isNativePlatform()) return;
  trackEvent('pro_buy_tap', proWallSlug(from));
}

/** Pro first showed `ms` after a completed purchase on `platform`, or (`ms`
 * null) had not shown PRO_SHOWN_NEVER_MS after it. Web and iOS. At most one
 * per app session, whichever comes first (src/lib/proShown.ts). The Android app
 * sends nothing: the event reveals a purchase, and Play's Data safety form does
 * not list Purchase history yet (EXEC, 24 Dec 2026). */
export function trackProShownAfterPurchase(platform: ProShownPlatform, ms: number | null): void {
  if (platform === 'android') return;
  trackEvent('pro_shown_after_purchase', `${platform}:${ms === null ? 'never' : proShownBucket(ms)}`, { once: true });
}

/** The buy tap on the Pro wall `from` reached the Google Play purchase sheet
 * (src/lib/pro.ts reachedPlaySheet). Android only; at most once per purchase
 * attempt, and the same whatever the user then did on the sheet (1.22.85). */
export function trackProWallSheet(from: string): void {
  trackProWallAction(`sheet:${proWallSlug(from)}`);
}

/** The user confirmed the free "Replace my current project" exit on the Pro
 * wall `from`. Android only. Sent by the onReplace wrappers in ProjectsScreen,
 * so the sheet's button must not send it too (part 59). */
export function trackProWallReplace(from: ProWallReplaceFrom): void {
  trackProWallAction(`replace:${from}`);
}

/** One step of the free "Delete <name> and start a new one" choice on the
 * Pro wall `from` (1.23.10). Unlike the other wall actions this is sent on the
 * web too: the read needs both platforms (EXEC, 15 Dec). Never the name. */
export function trackProWallDelete(stage: ProWallDeleteStage, from: ProWallReplaceFrom): void {
  trackEvent('pro_wall_action', `${stage}:${from}`);
}

/** "Maybe later" tapped on the Pro wall `from` (the value pro_wall_shown sent).
 * Web and Android (web since EXEC cycle 701). An unknown wall is `later:other`. */
export function trackProWallLater(from: string): void {
  trackEvent('pro_wall_action', `later:${proWallSlug(from)}`);
}

/** The Pro wall `from` closed without a choice (backdrop tap or Escape).
 * Web and Android (EXEC cycle 701). An unknown wall is `close:other`. */
export function trackProWallClose(from: string): void {
  trackEvent('pro_wall_action', `close:${proWallSlug(from)}`);
}

/** One step of Photo mode (path-traced vs raster), on web and Android. */
export function trackPhoto(stage: PhotoStage): void {
  trackEvent('photo', stage);
}

/** AI point packs (1.22.73): `short` and `packs_open` go once per app session
 * per dialog, so reopening a dialog does not spend the install's daily event
 * cap; every `pack_tap` is sent (each is a separate buy intent), and so is
 * every `pack_sheet` (that tap reached the Play sheet; Android only, 1.22.85). */
export function trackAiPoints(kind: AiPointsKind, source: AiPointsSource): void {
  // Only the Android app opens a Play sheet; the web never sends pack_sheet.
  if (kind === 'pack_sheet' && !Capacitor.isNativePlatform()) return;
  const every = kind === 'pack_tap' || kind === 'pack_sheet';
  trackEvent('ai_points', `${kind}:${source}`, every ? {} : { once: 'detail' });
}

/** The email opt-in was shown or answered (src/store/emailConsentStore.ts). */
export function trackEmailOptin(detail: EmailOptinDetail): void {
  trackEvent('email_optin', detail);
}

/** The `home` detail for opening the news article `id`: `news:<id>` when the
 * slugged id matches HOME_NEWS_ID, else `news:other`. */
export function homeNewsDetail(id: string): string {
  const clean = slug(typeof id === 'string' ? id : '', 64);
  return HOME_NEWS_ID.test(clean) ? `news:${clean}` : 'news:other';
}

/** The user moved to a home screen tab. Once per tab per app session, so
 * switching back and forth cannot use up the install's daily event cap. */
export function trackHomeTab(tab: HomeTab): void {
  trackEvent('home', `tab:${tab}`, { once: 'detail' });
}

/** A news article was opened. Once per article per app session. */
export function trackHomeNews(id: string): void {
  trackEvent('home', homeNewsDetail(id), { once: 'detail' });
}

/** An article's button or "Try it" row was tapped. Every tap is sent. */
export function trackHomeAction(target: HomeActionTarget): void {
  trackEvent('home', `action:${target}`);
}

/** The competition card was opened, or the competition home. Every open is sent. */
export function trackHomeCompetition(what: HomeCompetition): void {
  trackEvent('home', `competition:${what}`);
}

const SESSION_TICK_MS = 5_000;
let sessionVisibleMs = 0;
/** When the visible stretch now running was last counted; null while hidden. */
let sessionSince: number | null = null;
let sessionStep = 0;
let sessionTimer: number | null = null;

/** Adds the visible time since the last count and sends each step passed. A gap
 * longer than two ticks (a sleeping laptop, a held-back timer) counts as two
 * ticks, so time away never reads as time spent. */
function sessionTick(): void {
  const now = Date.now();
  if (sessionSince !== null) {
    sessionVisibleMs += Math.max(0, Math.min(now - sessionSince, 2 * SESSION_TICK_MS));
    sessionSince = now;
  }
  while (sessionStep < SESSION_TIME_STEPS_S.length && sessionVisibleMs >= SESSION_TIME_STEPS_S[sessionStep] * 1000) {
    trackEvent('session_time', SESSION_TIME_DETAILS[sessionStep]);
    sessionStep += 1;
  }
  if (sessionStep >= SESSION_TIME_STEPS_S.length && sessionTimer !== null) {
    window.clearInterval(sessionTimer);
    sessionTimer = null;
  }
}

/** The page was hidden or shown: time counts only while it is on screen. */
export function sessionVisibilityChanged(): void {
  try {
    if (sessionTimer === null) return;
    if (document.visibilityState === 'hidden') {
      sessionTick();
      sessionSince = null;
    } else if (sessionSince === null) {
      sessionSince = Date.now();
    }
  } catch {
    /* analytics must never break the app */
  }
}

/** Starts counting on-screen time for `session_time`. Web only, once per page
 * load; the Android and iPhone apps never count it. */
export function startSessionClock(): void {
  try {
    if (Capacitor.isNativePlatform() || sessionTimer !== null || sessionStep > 0) return;
    if (typeof window.setInterval !== 'function') return;
    sessionSince = document.visibilityState === 'hidden' ? null : Date.now();
    sessionTimer = window.setInterval(sessionTick, SESSION_TICK_MS);
  } catch {
    /* analytics must never break the app */
  }
}

/** Call once at startup: records the first launch and wires background flushes. */
export function initEvents(): void {
  try {
    void readSource(); // start the (2 s bounded) referrer read early
    let first = false;
    try {
      if (!localStorage.getItem(FIRST_OPEN_KEY)) {
        const upgrade = EARLIER_DATA_KEYS.some((key) => localStorage.getItem(key) !== null);
        localStorage.setItem(FIRST_OPEN_KEY, upgrade ? 'upgrade' : '1');
        first = !upgrade;
      }
    } catch { /* no storage: never claim a first open we cannot remember */ }
    initFirst3D(first); // only the launch that creates an install may get first-project-in-3D
    if (first) {
      let landing: string | undefined;
      let landingPath: string | undefined;
      try {
        if (!Capacitor.isNativePlatform()) {
          landing = firstOpenLanding(webLanding(location.search, document.referrer, location.hostname), siteLanding(location.hostname));
          landingPath = firstOpenLandingPath(undefined, { search: location.search, pathname: location.pathname, referrer: document.referrer, ownHost: location.hostname });
        }
      } catch { /* ignore */ }
      trackEvent('app_first_open', landing, { landingPath });
    }
    document.addEventListener('visibilitychange', () => {
      sessionVisibilityChanged();
      if (document.visibilityState === 'hidden') void flush(true);
    });
    window.addEventListener('online', () => scheduleFlush(500));
    startSessionClock();
  } catch {
    /* ignore */
  }
}
