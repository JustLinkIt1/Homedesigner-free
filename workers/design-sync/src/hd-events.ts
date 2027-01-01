// Anonymous first-session events (POST /v1/events). The app sends a random
// install id it made for itself, never an account or device id. The IP address
// and the user agent text are never stored. For the website only (the `web`
// and `site` sources) a few coarse classes are worked out from the request and
// kept once per browser in hd_visitors: country, kind of device, operating
// system family, browser family and main language (visitorClass below). The
// whole request is validated first and either stored or refused: a partial
// write would skew the funnel. One exception: session_time, the web app's
// time-on-screen steps, is kept beside the site's page events and may be
// dropped on its own, so it can never cost another event. The other: past the
// 60 events of a day only a request's payment steps are stored (isPaymentEvent).
export const HD_EVENT_NAMES = new Set([
  'app_first_open',
  'template_chosen',
  'editor_opened',
  'view_3d_opened',
  'pro_wall_shown',
  'import_result',
  'export',
  'pro_checkout',
  'photo',
  'email_optin',
  'pro_wall_action',
  // 1.22.69 (EXEC cycle 591): the plan-chat panel was opened, from the AI-plan
  // "ready" toast or from the AI assistant card. Nothing else rides on it.
  'ai_chat_opened',
  // 1.22.73: AI point packs. Only <short|packs_open|pack_tap|pack_sheet>:<dialog>
  // (pack_sheet: 1.22.85, Android, the tap reached the Play sheet, sent the same
  // whatever the outcome); never a pack id, price, balance or purchase result.
  'ai_points',
  // 1.22.79: the 3D "Time of day" slider was moved, once per app session.
  // Only the fixed detail 'moved'; never the time chosen.
  'sun',
  // 1.22.95 (EXEC cycle 653): the home screen. Only tab:<tab>, news:<article id
  // from our own feed> or action:<feed target>; never user text or a user id.
  'home',
  // HD 12314: a Buy / Continue tap on the WEB Pro wall, by wall (Android sends
  // pro_wall_action buy_tap:<wall>). Only the wall slug; never a plan or price.
  'pro_buy_tap',
  // HD 12314: how long after a completed Pro purchase the app first showed Pro,
  // as <android|web|ios>:<s0-2|s3-5|s6-10|s11-30|s31-120|s120plus|never>.
  // Only that bucket; never a time, order id, product, plan, price or user id.
  'pro_shown_after_purchase',
  // Exploded view (EXEC 22 Dec): the 3D storeys were pulled apart, once per
  // toggle-on. Only the storey count (floors:1..floors:4, floors:5plus).
  'view_exploded',
  // Web, 27 Dec 2026: how long the app has been on screen in this visit, as it
  // passes 10 seconds, 1, 3, 10 and 30 minutes. Only that step (s10, m1, m3,
  // m10, m30); never what was done in that time. Kept in hd_site_events, not
  // in hd_events (recordSessionTime below).
  'session_time',
  // Web, 26 Dec 2026: how many changes a visitor made to the first plan they
  // imported, as they reach 0 (imported), 1, 10 and 50. Only <own|sample>:<that
  // number>; never what was changed, the plan or its name.
  'import_edits',
  // Web, 29 Dec 2026: the design chat (/app/?chat). Opened, a message sent, what
  // came of it, and whether the design was taken to the app. Never a word of
  // what was typed or drawn.
  'design_chat',
  // 1 Jan 2027: a Home style was tried, or furniture swapped, once per visit each.
  // Only that it happened; never which one, the home or its name.
  'design_tool',
  // The Android app, 1.23.18: how far an import got and, if it failed, one fixed
  // reason. Only the fixed details below; never the file, its name or the plan.
  'import_step',
]);
/** 1.23.13 pro_wall_action details from the buy tap's own retry (app
 * src/lib/events.ts PRO_WALL_ACTIONS keeps the same list; tests/hd-events.mjs
 * checks they match):
 * - `billing_error:<key>:<step>:t<1-3>`: the final failure was one the tap
 *   repeats (key: 12, -1, 2, -3, store_timeout or 3:empty) at connect, query or
 *   launch, after that many tries;
 * - `billing_error:<plain detail>:t<2-3>`: any other final failure that came
 *   after a repeated try (the plain code, code 3 with its reason, or the slug);
 * - `billing_retry_ok:<key>:<step>:t<2-3>`: a repeated try reached the Play
 *   sheet, whatever then happened on it. Never a purchase result. */
const RETRY_KEYS = ['12', '-1', '2', '-3', 'store_timeout', '3:empty'];
const RETRY_STEPS = ['connect', 'query', 'launch'];
const PLAIN_BILLING_ERRORS = [
  ...['-3', '-2', '-1', '0', '2', '3', '4', '5', '6', '7', '8', '12'],
  ...['blocked', 'api_v3', 'store_old', 'signed_out', 'country', 'no_service', 'busy', 'empty', 'other'].map((r) => `3:${r}`),
  'in_progress', 'no_product', 'no_offer', 'no_purchase', 'timeout', 'store_timeout', 'other',
].map((d) => `billing_error:${d}`);
const BILLING_RETRY_DETAILS: readonly string[] = [
  ...RETRY_KEYS.flatMap((k) => RETRY_STEPS.flatMap((s) => [1, 2, 3].map((n) => `billing_error:${k}:${s}:t${n}`))),
  ...PLAIN_BILLING_ERRORS.flatMap((d) => [`${d}:t2`, `${d}:t3`]),
  ...RETRY_KEYS.flatMap((k) => RETRY_STEPS.flatMap((s) => [2, 3].map((n) => `billing_retry_ok:${k}:${s}:t${n}`))),
];

/**
 * Events whose detail must be one of a fixed list (anything else, or no detail,
 * refuses the request). `email_optin` says only where the opt-in was shown or
 * answered: never the email address or the account id. `pro_wall_action`
 * (Android, 1.22.58) says only that buy was tapped, which wall "Maybe later" left, or the Play Billing response
 * code (or a fixed slug) a purchase failed with: never an order id, product,
 * plan or amount. 1 (USER_CANCELED) is absent: a cancel is never sent. Since
 * 1.22.85 it may also say `sheet:<wall>`: that buy tap reached the Google Play
 * purchase sheet, sent the same whether the user then paid, cancelled, got a
 * pending payment or an error, so it never says a purchase happened. `ai_points`
 * `pack_sheet:<dialog>` is the same signal for an AI point pack.
 */
export const HD_EVENT_DETAILS: Record<string, ReadonlySet<string>> = {
  // App src/lib/events.ts SESSION_TIME_DETAILS keeps the same list.
  session_time: new Set(['s10', 'm1', 'm3', 'm10', 'm30']),
  // App src/lib/events.ts DESIGN_CHAT_DETAILS keeps the same list.
  design_chat: new Set([
    'open', 'sent', 'home', 'kitchen', 'change', 'answer',
    'failed', 'slow_down', 'busy_day', 'used_up', 'to_app', 'export',
  ]),
  // App src/lib/events.ts DESIGN_TOOL_DETAILS keeps the same list.
  design_tool: new Set(['home_style', 'swap']),
  ai_chat_opened: new Set(['toast', 'card', 'bar']),
  sun: new Set(['moved']),
  import_edits: new Set(['own:0', 'own:1', 'own:10', 'own:50', 'sample:0', 'sample:1', 'sample:10', 'sample:50']),
  // App src/lib/events.ts IMPORT_STEP_DETAILS keeps the same list.
  import_step: new Set([
    'open', 'file_window', 'no_file', 'sample',
    'file:pdf', 'file:image', 'file:heic', 'file:dxf', 'file:dwg', 'file:other',
    'preview:plan', 'preview:cad', 'walls_found', 'trace', 'background', 'result',
    'fail:password', 'fail:no_access', 'fail:empty_file', 'fail:dwg_convert', 'fail:no_walls', 'fail:sample',
    'fail:pdf', 'fail:image', 'fail:heic', 'fail:dxf', 'fail:dwg', 'fail:other',
    'left:pick', 'left:busy', 'left:raster', 'left:dxf',
    'back:file', 'back:no_file', 'back:lost',
    // 1 Jan 2027, once per import: how many walls were found, in four steps and never the
    // number, and that the person then drew a first wall over the picture themselves.
    'walls:0', 'walls:1-5', 'walls:6-20', 'walls:21plus', 'drew_wall',
  ]),
  view_exploded: new Set(['floors:1', 'floors:2', 'floors:3', 'floors:4', 'floors:5plus']),
  // `news:<id>` beyond news:other is checked by HD_EVENT_DETAIL_PATTERNS.
  home: new Set([
    'tab:home', 'tab:templates', 'tab:projects', 'tab:settings',
    'news:other',
    'action:templates', 'action:projects', 'action:pro', 'action:template:courtyard', 'action:template:modern',
    'competition:card', 'competition:home', 'competition:submit',
  ]),
  ai_points: new Set([
    'short:plan', 'short:chat', 'short:design', 'short:render', 'short:account',
    'packs_open:plan', 'packs_open:chat', 'packs_open:design', 'packs_open:render', 'packs_open:account',
    'pack_tap:plan', 'pack_tap:chat', 'pack_tap:design', 'pack_tap:render', 'pack_tap:account',
    'pack_sheet:plan', 'pack_sheet:chat', 'pack_sheet:design', 'pack_sheet:render', 'pack_sheet:account',
  ]),
  // Lowercase: the app slugs every detail to lowercase before sending.
  pro_buy_tap: new Set([
    'projects:new', 'projects:import', 'projects:sample', 'projects:duplicate',
    'multifloor:add', 'multifloor:clone', 'multifloor:aiplan',
    'pdfexport:pdf', 'pdfexport:dxf', 'pdfexport:ifc',
    'catalog:item', 'catalog:opening', 'catalog:appliance', 'catalog:uppers', 'catalog:corner', 'catalog:style',
    'cleanexport:saved', 'cleanexport:render', 'aiplans:short', '3d_exit', 'feed',
    'keepplan:edits', 'keepplan:shown', 'keepplan:bar', 'keepplan:locked',
    'multifloor', 'pdfexport', 'catalog', 'projects', 'airender', 'cleanexport',
    'voicetour', 'aiplans', 'direct', 'other',
  ]),
  // HD 12314 (app src/lib/events.ts PRO_SHOWN_DETAILS): <platform>:<bucket>.
  pro_shown_after_purchase: new Set([
    'android:s0-2', 'android:s3-5', 'android:s6-10', 'android:s11-30', 'android:s31-120', 'android:s120plus', 'android:never',
    'web:s0-2', 'web:s3-5', 'web:s6-10', 'web:s11-30', 'web:s31-120', 'web:s120plus', 'web:never',
    'ios:s0-2', 'ios:s3-5', 'ios:s6-10', 'ios:s11-30', 'ios:s31-120', 'ios:s120plus', 'ios:never',
  ]),
  email_optin: new Set(['shown:signin', 'shown:settings', 'yes:signin', 'no:signin', 'yes:settings', 'no:settings']),
  pro_wall_action: new Set([
    'buy_tap',
    'billing_error:-3', 'billing_error:-2', 'billing_error:-1', 'billing_error:0', 'billing_error:2',
    'billing_error:3', 'billing_error:4', 'billing_error:5', 'billing_error:6', 'billing_error:7',
    'billing_error:8', 'billing_error:12',
    'billing_error:in_progress', 'billing_error:no_product', 'billing_error:no_offer',
    'billing_error:no_purchase', 'billing_error:timeout', 'billing_error:store_timeout',
    'billing_error:other',
    // Code 3 (BILLING_UNAVAILABLE) with the reason picked on the phone (1.22.86): never Play's text.
    'billing_error:3:blocked', 'billing_error:3:api_v3', // 1.22.95+ (R15, EXEC cycle 664)
    'billing_error:3:store_old', 'billing_error:3:signed_out', 'billing_error:3:country', 'billing_error:3:no_service',
    'billing_error:3:busy', 'billing_error:3:empty', 'billing_error:3:other',
    // A network-type failure with the step it failed at (1.23.11): connect,
    // the product lookup or the sheet's launch. The plain codes stay for older apps.
    'billing_error:12:connect', 'billing_error:12:query', 'billing_error:12:launch',
    'billing_error:-1:connect', 'billing_error:-1:query', 'billing_error:-1:launch',
    'billing_error:2:connect', 'billing_error:2:query', 'billing_error:2:launch',
    'billing_error:-3:connect', 'billing_error:-3:query', 'billing_error:-3:launch',
    'billing_error:store_timeout:connect', 'billing_error:store_timeout:query', 'billing_error:store_timeout:launch',
    // 1.23.13: the buy tap repeats a failure before the Play sheet by itself
    // (up to 3 tries). The final failure names its step and try count, and a
    // repeated try that reached the sheet is counted (billing_retry_ok).
    ...BILLING_RETRY_DETAILS,
    // "Maybe later" on the wall, by the wall's trigger (EXEC cycle 418); lowercase,
    // because the app slugs every detail to lowercase before sending.
    'later:projects:new', 'later:projects:import', 'later:projects:sample', 'later:projects:duplicate',
    'later:multifloor:add', 'later:multifloor:clone', 'later:multifloor:aiplan',
    'later:pdfexport:pdf', 'later:pdfexport:dxf', 'later:pdfexport:ifc',
    'later:catalog:item', 'later:catalog:opening', 'later:catalog:appliance', 'later:catalog:uppers', 'later:catalog:corner', 'later:catalog:style',
    'later:cleanexport:saved', 'later:cleanexport:render', 'later:aiplans:short', 'later:3d_exit', 'later:feed',
    'later:keepplan:edits', 'later:keepplan:shown', 'later:keepplan:bar', 'later:keepplan:locked',
    'later:multifloor', 'later:pdfexport', 'later:catalog', 'later:projects', 'later:airender', 'later:cleanexport',
    'later:voicetour', 'later:aiplans', 'later:direct', 'later:other',
    // The wall closed without a choice (backdrop or Escape), by wall (EXEC cycle 701, web and Android).
    'close:projects:new', 'close:projects:import', 'close:projects:sample', 'close:projects:duplicate',
    'close:multifloor:add', 'close:multifloor:clone', 'close:multifloor:aiplan',
    'close:pdfexport:pdf', 'close:pdfexport:dxf', 'close:pdfexport:ifc',
    'close:catalog:item', 'close:catalog:opening', 'close:catalog:appliance', 'close:catalog:uppers', 'close:catalog:corner', 'close:catalog:style',
    'close:cleanexport:saved', 'close:cleanexport:render', 'close:aiplans:short', 'close:3d_exit', 'close:feed',
    'close:keepplan:edits', 'close:keepplan:shown', 'close:keepplan:bar', 'close:keepplan:locked',
    'close:multifloor', 'close:pdfexport', 'close:catalog', 'close:projects', 'close:airender', 'close:cleanexport',
    'close:voicetour', 'close:aiplans', 'close:direct', 'close:other',
    // The buy tap, by the wall it came from (part 58); plain 'buy_tap' above
    // stays for apps from before it.
    'buy_tap:projects:new', 'buy_tap:projects:import', 'buy_tap:projects:sample', 'buy_tap:projects:duplicate',
    'buy_tap:multifloor:add', 'buy_tap:multifloor:clone', 'buy_tap:multifloor:aiplan',
    'buy_tap:pdfexport:pdf', 'buy_tap:pdfexport:dxf', 'buy_tap:pdfexport:ifc',
    'buy_tap:catalog:item', 'buy_tap:catalog:opening', 'buy_tap:catalog:appliance', 'buy_tap:catalog:uppers', 'buy_tap:catalog:corner', 'buy_tap:catalog:style',
    'buy_tap:cleanexport:saved', 'buy_tap:cleanexport:render', 'buy_tap:aiplans:short', 'buy_tap:3d_exit', 'buy_tap:feed',
    'buy_tap:keepplan:edits', 'buy_tap:keepplan:shown', 'buy_tap:keepplan:bar', 'buy_tap:keepplan:locked',
    'buy_tap:multifloor', 'buy_tap:pdfexport', 'buy_tap:catalog', 'buy_tap:projects', 'buy_tap:airender', 'buy_tap:cleanexport',
    'buy_tap:voicetour', 'buy_tap:aiplans', 'buy_tap:direct', 'buy_tap:other',
    // The wall's free "Replace my current project" exit, confirmed (part 59).
    'replace:projects:new', 'replace:projects:import',
    // 1.23.10: the free "Delete <name> and start a new one" choice, by stage and wall (web and Android).
    'delete_shown:projects:new', 'delete_shown:projects:import',
    'delete_tap:projects:new', 'delete_tap:projects:import',
    'delete_confirm:projects:new', 'delete_confirm:projects:import',
    // The buy tap reached the Play purchase sheet, by wall (1.22.85). The same
    // whatever the outcome: never a purchase, cancel, pending payment or product.
    'sheet:projects:new', 'sheet:projects:import', 'sheet:projects:sample', 'sheet:projects:duplicate',
    'sheet:multifloor:add', 'sheet:multifloor:clone', 'sheet:multifloor:aiplan',
    'sheet:pdfexport:pdf', 'sheet:pdfexport:dxf', 'sheet:pdfexport:ifc',
    'sheet:catalog:item', 'sheet:catalog:opening', 'sheet:catalog:appliance', 'sheet:catalog:uppers', 'sheet:catalog:corner', 'sheet:catalog:style',
    'sheet:cleanexport:saved', 'sheet:cleanexport:render', 'sheet:aiplans:short', 'sheet:3d_exit', 'sheet:feed',
    'sheet:keepplan:edits', 'sheet:keepplan:shown', 'sheet:keepplan:bar', 'sheet:keepplan:locked',
    'sheet:multifloor', 'sheet:pdfexport', 'sheet:catalog', 'sheet:projects', 'sheet:airender', 'sheet:cleanexport',
    'sheet:voicetour', 'sheet:aiplans', 'sheet:direct', 'sheet:other',
    // 1.23.15: "Open Play Store" tapped on the "Play Store is too old" message (after billing_error:-2).
    'open_play_store',
    // 1.23.17: with each Android buy tap, whether the plan's details were at hand.
    'buy_ready:cached', 'buy_ready:loading', 'buy_ready:none',
    // Android: a buy tap that waits for Google Play to come back (src/lib/buyWait.ts).
    'buy_wait:shown', 'buy_wait:tick', 'buy_wait:untick', 'buy_wait:open', 'buy_wait:offer', 'buy_wait:offer_tap',
  ]),
};
/**
 * A detail an event may carry besides its fixed list: `home` `news:<id>`, an
 * article id from our own feed file, slugged by the app and limited to this
 * shape (src/lib/events.ts HOME_NEWS_ID); anything else is sent as news:other.
 */
export const HD_EVENT_DETAIL_PATTERNS: Record<string, RegExp> = {
  home: /^news:[a-z0-9][a-z0-9-]{0,39}$/,
};
export const HD_EVENTS_PER_REQUEST = 20;
export const HD_EVENTS_PER_INSTALL_PER_DAY = 60;
/**
 * Past the 60, an install's payment steps are still stored, up to this many
 * events a day in all: a very active user is the likeliest buyer, and their Buy
 * tap must not go uncounted. Everything else past the 60 is dropped as before.
 */
export const HD_EVENTS_WITH_PAYMENT_PER_INSTALL_PER_DAY = 120;
/** A buy tap, the store or card form it reached, how it failed or ended. */
export function isPaymentEvent(event: string, detail: string | null): boolean {
  if (event === 'pro_buy_tap' || event === 'pro_checkout' || event === 'pro_shown_after_purchase') return true;
  if (event === 'pro_wall_action') return /^(?:buy_|billing_|sheet:|open_play_store$)/.test(detail ?? '');
  return event === 'ai_points' && /^pack_(?:tap|sheet)/.test(detail ?? '');
}
/**
 * A site page sends up to five events (the view and four steps of time), so a
 * visitor who reads through the floor plan pages needs more room in a day than
 * an app session does.
 */
export const HD_SITE_EVENTS_PER_INSTALL_PER_DAY = 300;
/**
 * session_time has its own daily count per browser. Past it a step is dropped,
 * never refused, and it never uses the room of the events above.
 */
export const HD_SESSION_TIME_PER_INSTALL_PER_DAY = 30;
const SITE_EVENT_INSERT = 'INSERT INTO hd_site_events (install, event, detail, path, day, created_at) VALUES (?, ?, ?, ?, ?, ?)';
/** The Android and iPhone apps load their pages from these origins (index.ts allows them for CORS). */
const NATIVE_APP_ORIGINS: ReadonlySet<string> = new Set(['https://localhost', 'capacitor://localhost']);
const MAX_BODY_CHARS = 8192;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DETAIL = /^[A-Za-z0-9][A-Za-z0-9:_.-]*$/;
const SOURCE = /^[A-Za-z0-9][A-Za-z0-9:_.-]*$/;
const VERSION = /^[A-Za-z0-9][A-Za-z0-9._+-]*$/;
/**
 * app_first_open's landing_path (EXEC 21 Dec, migration 0018): a site or app
 * page path only, as src/lib/events.ts landingPathOf() makes it. A missing or
 * malformed one is stored as NULL rather than refusing the batch, so a bad path
 * never costs the first open itself.
 */
const LANDING_PATH = /^\/[a-z0-9/_-]{0,79}$/;

/**
 * The site's own pages (site/assets/site-menu.js, 27 Dec 2026). They send
 * batches whose source is `site`, with these names only, and the rows go to
 * hd_site_events, never to hd_events: a site visitor who does not open the app
 * is not an app install, so no read of hd_events changes. `landing_path`
 * carries the page's own path on every site event.
 * - `site_view`: a page was opened. Detail: where from. `direct` (no other
 *   site and no tag), `in` (from another page of ours) or the slug
 *   app_first_open carries ("ref:google.com", "chatgpt.com", "reddit:j6").
 * - `site_stay`: the page has been on screen for 10 or 30 seconds, 1 or 3
 *   minutes (`s10`, `s30`, `m1`, `m3`). Hidden time does not count.
 * - `site_cta`: a button was tapped that opens the app (`app`, or `app:` and
 *   the link's own tag), a store page (`play`, `appstore`), the buy page
 *   (`buy`) or the checkout in the app (`pay`). Never the address tapped.
 * A site page keeps no id in the browser: its `install` is a random number
 * made for that one page view, unless the batch says `kept: true` (the page
 * used the web app's stored id; site/assets/site-menu.js KEEP_ID).
 */
export const HD_SITE_SOURCE = 'site';
/** The web app's source (src/lib/events.ts webSourceFor). */
export const HD_WEB_SOURCE = 'web';
export const HD_SITE_EVENT_DETAILS: Record<string, RegExp> = {
  site_view: /^[a-z0-9][a-z0-9:_.-]{0,63}$/,
  site_stay: /^(?:s10|s30|m1|m3)$/,
  site_cta: /^(?:app(?::[a-z0-9][a-z0-9:_.-]{0,59})?|play|appstore|buy|pay)$/,
};
export const HD_SITE_EVENT_NAMES: ReadonlySet<string> = new Set(Object.keys(HD_SITE_EVENT_DETAILS));

/**
 * Who a website visitor is, as a few coarse classes (27 Dec 2026, migration
 * 0020). Worked out from the request when a browser first sends a batch, and
 * only for the website (`web` and `site` sources): the Android and iPhone apps
 * never get a row. The IP address and the user agent text themselves are never
 * stored, logged or returned.
 */
export interface HdVisitorClass { device: string; os: string; browser: string }

// A crawler says so: its name ends in "bot/", it gives an address to read
// about it ("+https://..."), or it is a known fetcher or test runner.
const CRAWLER_UA = /\+https?:\/\/|bot\/|crawl|spider|slurp|headless|lighthouse|pagespeed|googleother|bingpreview|inspectiontool|chatgpt-user|oai-searchbot|claude-user|phantomjs|puppeteer|playwright|selenium|python|curl\/|wget\/|node-fetch|axios\/|go-http-client|okhttp/;

/** Device kind, operating system family and browser family for a user agent. */
export function visitorClass(userAgent: string | null): HdVisitorClass {
  const ua = (userAgent ?? '').toLowerCase().slice(0, 512);
  if (!ua.trim() || CRAWLER_UA.test(ua)) return { device: 'bot', os: 'other', browser: 'other' };
  const os = /windows nt/.test(ua) ? 'windows'
    : /android/.test(ua) ? 'android'
    : /iphone|ipad|ipod/.test(ua) ? 'ios'
    : /mac os x|macintosh/.test(ua) ? 'macos'
    : /\bcros\b/.test(ua) ? 'chromeos'
    : /linux|x11/.test(ua) ? 'linux'
    : 'other';
  const device = /ipad|tablet|kindle|silk\/|playbook/.test(ua) || (os === 'android' && !/mobile/.test(ua)) ? 'tablet'
    : /mobi|iphone|ipod|windows phone/.test(ua) ? 'mobile'
    : os === 'other' ? 'other'
    : 'desktop';
  // A page opened inside another app (its built-in browser) is named first:
  // such apps hide the site that sent the visitor, so this is the only trace.
  const browser = /fban|fbav|fb_iab|instagram/.test(ua) ? 'inapp-meta'
    : /tiktok|musical_ly|bytedance/.test(ua) ? 'inapp-tiktok'
    : /\bgsa\//.test(ua) ? 'inapp-google'
    : /; wv\)|snapchat|pinterest|linkedinapp|micromessenger|\bline\//.test(ua) || (os === 'ios' && !/safari\//.test(ua)) ? 'inapp-other'
    : /\bedg(?:e|a|ios)?\//.test(ua) ? 'edge'
    : /\bopr\/|opera/.test(ua) ? 'opera'
    : /samsungbrowser/.test(ua) ? 'samsung'
    : /firefox|fxios/.test(ua) ? 'firefox'
    : /chrome|crios|chromium/.test(ua) ? 'chrome'
    : /safari/.test(ua) ? 'safari'
    : 'other';
  return { device, os, browser };
}

/** Cloudflare's two-letter country for the request, or null (unknown, Tor, a test). */
export function visitorCountry(request: Request): string | null {
  const cf = (request as unknown as { cf?: { country?: unknown } }).cf;
  const country = cf && typeof cf.country === 'string' ? cf.country.toUpperCase() : '';
  return /^[A-Z]{2}$/.test(country) && country !== 'XX' ? country : null;
}

/** The first language of Accept-Language, main part only ("pt" for "pt-BR"). */
export function visitorLang(header: string | null): string | null {
  const first = (header ?? '').slice(0, 128).split(',', 1)[0].split(';', 1)[0].trim().toLowerCase();
  const main = first.split('-', 1)[0];
  return /^[a-z]{2,3}$/.test(main) ? main : null;
}

interface Parsed {
  install: string;
  appVersion: string | null;
  source: string | null;
  /** The batch came from a site page (source `site`): its rows go to hd_site_events. */
  site: boolean;
  /** Web only: the browser reported automation software (`auto: true` in the body). */
  auto: boolean;
  /** Web only: an iPad that presents itself as a Mac said so (`pad: true` in the body). */
  pad: boolean;
  /**
   * False for a site page that keeps no id in the browser: its `install` is a
   * random number made for one page view. True for the web app, and for a
   * site batch that says `kept: true`.
   */
  kept: boolean;
  events: { event: string; detail: string | null; landingPath: string | null }[];
}

/**
 * Why a batch was refused, counted per UTC day in hd_event_refusals:
 * `size` body over MAX_BODY_CHARS or more than HD_EVENTS_PER_REQUEST events;
 * `parse` not JSON, or a bad shape / install / app_version / source / event entry;
 * `name` an event name the route does not accept; `detail` a detail failing
 * the DETAIL pattern, the 64-char limit or the event's allowlist;
 * `cap` the per-install daily cap (also when only a batch's payment steps were stored).
 */
export type HdEventRefusal = 'parse' | 'name' | 'detail' | 'cap' | 'size';

function parse(raw: unknown): { ok: true; parsed: Parsed } | { ok: false; reason: HdEventRefusal } {
  const no = (reason: HdEventRefusal) => ({ ok: false as const, reason });
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return no('parse');
  const body = raw as Record<string, unknown>;
  if (typeof body.install !== 'string' || !UUID_V4.test(body.install)) return no('parse');
  let appVersion: string | null = null;
  if (body.app_version != null) {
    if (typeof body.app_version !== 'string' || body.app_version.length > 24 || !VERSION.test(body.app_version)) return no('parse');
    appVersion = body.app_version;
  }
  let source: string | null = null;
  if (body.source != null) {
    if (typeof body.source !== 'string' || body.source.length > 64 || !SOURCE.test(body.source)) return no('parse');
    source = body.source;
  }
  if (!Array.isArray(body.events) || body.events.length < 1) return no('parse');
  if (body.events.length > HD_EVENTS_PER_REQUEST) return no('size');
  // A batch is the site's or the app's, never both: that decides which names
  // it may carry and which table it goes to. A site page says `site` and sends
  // no version; the apps always send theirs, so an Android install whose Play
  // link happened to say utm_source=site is still an app.
  const site = source === HD_SITE_SOURCE && appVersion === null;
  const events: Parsed['events'] = [];
  for (const item of body.events) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return no('parse');
    const e = item as Record<string, unknown>;
    if (typeof e.event !== 'string') return no('parse');
    if (!(site ? HD_SITE_EVENT_NAMES : HD_EVENT_NAMES).has(e.event)) return no('name');
    let detail: string | null = null;
    if (e.detail != null) {
      if (typeof e.detail !== 'string' || e.detail.length > 64 || !DETAIL.test(e.detail)) return no('detail');
      detail = e.detail;
    }
    if (site) {
      if (detail === null || !HD_SITE_EVENT_DETAILS[e.event].test(detail)) return no('detail');
    } else {
      const allowed = HD_EVENT_DETAILS[e.event];
      const pattern = HD_EVENT_DETAIL_PATTERNS[e.event];
      if (allowed && (detail === null || (!allowed.has(detail) && !(pattern && pattern.test(detail))))) return no('detail');
    }
    // Every site event carries its page's path; in the app only the first open does.
    const landingPath = (site || e.event === 'app_first_open') && typeof e.landing_path === 'string' && LANDING_PATH.test(e.landing_path)
      ? e.landing_path
      : null;
    events.push({ event: e.event, detail, landingPath });
  }
  return { ok: true, parsed: { install: body.install.toLowerCase(), appVersion, source, site, auto: body.auto === true, pad: body.pad === true, kept: !site || body.kept === true, events } };
}

/**
 * Adds one to today's count for the reason. Best effort: a failed write (table
 * missing, D1 down) is swallowed so the refusal response never changes.
 */
async function countRefusal(db: D1Database, day: number, reason: HdEventRefusal): Promise<void> {
  try {
    await db.prepare(
      'INSERT INTO hd_event_refusals (day, reason, n) VALUES (?, ?, 1) ON CONFLICT(day, reason) DO UPDATE SET n = n + 1',
    ).bind(day, reason).run();
  } catch {
    // Counting must never turn a 400/429 into a 503.
  }
}

/**
 * Writes the id's hd_visitors row if it has none yet: one per web app browser
 * (kept = 1), and one per page view of a site page, which keeps no id
 * (kept = 0). Best effort: a failed write (the table is not there yet, D1 is
 * down) is swallowed, so the visitor row never costs the events themselves.
 */
async function recordVisitor(request: Request, db: D1Database, parsed: Parsed, day: number, now: number): Promise<void> {
  try {
    const seen = visitorClass(request.headers.get('User-Agent'));
    // iPadOS presents itself as a Mac. Only the page can tell (a Mac has no
    // touch screen), and it says so with `pad`.
    const { device, os, browser } = parsed.pad && seen.device === 'desktop' && seen.os === 'macos' ? { ...seen, device: 'tablet', os: 'ios' } : seen;
    await db.prepare(
      'INSERT OR IGNORE INTO hd_visitors (install, day, created_at, country, device, os, browser, lang, auto, kept) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).bind(parsed.install, day, now, visitorCountry(request), device, os, browser, visitorLang(request.headers.get('Accept-Language')), parsed.auto ? 1 : 0, parsed.kept ? 1 : 0).run();
  } catch {
    // Counting visitors must never turn a stored batch into a 503.
  }
}

/**
 * Keeps the web app's session_time steps beside the site's page events (path
 * NULL), up to the browser's daily count. Returns how many were stored. Best
 * effort: a failed write (the table is not there yet, D1 is down) drops the
 * steps and nothing else.
 */
async function recordSessionTime(db: D1Database, install: string, steps: Parsed['events'], day: number, now: number): Promise<number> {
  try {
    const used = await db.prepare("SELECT COUNT(*) AS n FROM hd_site_events WHERE install = ? AND day = ? AND event = 'session_time'")
      .bind(install, day).first<{ n: number }>();
    if ((used?.n ?? 0) + steps.length > HD_SESSION_TIME_PER_INSTALL_PER_DAY) return 0;
    await db.batch(steps.map((e) => db.prepare(SITE_EVENT_INSERT).bind(install, e.event, e.detail, null, day, now)));
    return steps.length;
  } catch {
    return 0;
  }
}

/** Returns the HTTP status and body for the route to send. */
export async function recordHdEvents(
  request: Request,
  db: D1Database,
  now = Date.now(),
): Promise<{ status: number; body: Record<string, unknown>; headers?: Record<string, string> }> {
  const day = Math.floor(now / 86_400_000);
  const invalid = async (reason: HdEventRefusal) => {
    await countRefusal(db, day, reason);
    return { status: 400, body: { error: 'Invalid events' } };
  };
  let text: string;
  try {
    text = await request.text();
  } catch {
    return invalid('parse');
  }
  if (text.length > MAX_BODY_CHARS) return invalid('size');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return invalid('parse');
  }
  const result = parse(raw);
  if (!result.ok) return invalid(result.reason);
  const parsed = result.parsed;

  const tooMany = async () => {
    await countRefusal(db, day, 'cap');
    return { status: 429, body: { error: 'Too many events' }, headers: { 'Retry-After': '3600' } };
  };
  // Website only: a request from inside the Android or iPhone app never gets a
  // visitor row and never stores session_time, whatever its source says.
  const website = (parsed.site || parsed.source === HD_WEB_SOURCE)
    && !NATIVE_APP_ORIGINS.has((request.headers.get('Origin') ?? '').toLowerCase());
  let stored = 0;
  if (parsed.site) {
    // The site's page events have their own table and their own daily count
    // (the web app's session_time rows share the table, not the count).
    const used = await db.prepare("SELECT COUNT(*) AS n FROM hd_site_events WHERE install = ? AND day = ? AND event <> 'session_time'")
      .bind(parsed.install, day).first<{ n: number }>();
    if ((used?.n ?? 0) + parsed.events.length > HD_SITE_EVENTS_PER_INSTALL_PER_DAY) return tooMany();
    await db.batch(parsed.events.map((e) => db.prepare(SITE_EVENT_INSERT).bind(parsed.install, e.event, e.detail, e.landingPath, day, now)));
    stored = parsed.events.length;
  } else {
    // session_time never reaches hd_events, so no read of that table changes.
    const steps = parsed.events.filter((e) => e.event === 'session_time');
    const others = parsed.events.filter((e) => e.event !== 'session_time');
    if (others.length > 0) {
      const used = await db.prepare('SELECT COUNT(*) AS n FROM hd_events WHERE install = ? AND day = ?')
        .bind(parsed.install, day).first<{ n: number }>();
      const before = used?.n ?? 0;
      const full = before + others.length > HD_EVENTS_PER_INSTALL_PER_DAY;
      const keep = full ? others.filter((e) => isPaymentEvent(e.event, e.detail)) : others;
      if (full && (keep.length === 0 || before + keep.length > HD_EVENTS_WITH_PAYMENT_PER_INSTALL_PER_DAY)) return tooMany();
      await db.batch(keep.map((e) => db.prepare(
        'INSERT INTO hd_events (install, event, detail, app_version, source, day, created_at, landing_path) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      ).bind(parsed.install, e.event, e.detail, parsed.appVersion, parsed.source, day, now, e.landingPath)));
      stored = keep.length;
      if (keep.length < others.length) await countRefusal(db, day, 'cap');
    }
    if (website && steps.length > 0) stored += await recordSessionTime(db, parsed.install, steps, day, now);
  }
  if (website) await recordVisitor(request, db, parsed, day, now);
  return { status: 202, body: { ok: true, stored } };
}

/** Anonymous events are kept for 13 months (396 days), then deleted. */
export const HD_EVENTS_RETENTION_DAYS = 396;

/** Deletes events older than the retention window. Returns the rows removed. */
export async function purgeOldHdEvents(db: D1Database, now = Date.now()): Promise<number> {
  const cutoff = Math.floor(now / 86_400_000) - HD_EVENTS_RETENTION_DAYS;
  const result = await db.prepare('DELETE FROM hd_events WHERE day < ?').bind(cutoff).run();
  // The website tables (migration 0020) keep the same 13 months. Best effort:
  // a missing table must not stop the purge above from being reported.
  for (const table of ['hd_site_events', 'hd_visitors']) {
    try {
      await db.prepare(`DELETE FROM ${table} WHERE day < ?`).bind(cutoff).run();
    } catch {
      // not there yet
    }
  }
  return result.meta?.changes ?? 0;
}
