// Anonymous first-session events (POST /v1/events). The app sends a random
// install id it made for itself, never an account or device id. Nothing about
// the request (IP, user agent) is stored. The whole request is validated first
// and either stored or refused: a partial write would skew the funnel.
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
  // Web, 26 Dec 2026: how many changes a visitor made to the first plan they
  // imported, as they reach 0 (imported), 1, 10 and 50. Only <own|sample>:<that
  // number>; never what was changed, the plan or its name.
  'import_edits',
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
  ai_chat_opened: new Set(['toast', 'card']),
  sun: new Set(['moved']),
  // App src/lib/events.ts IMPORT_STEP_DETAILS keeps the same list.
  import_step: new Set([
    'open', 'file_window', 'no_file', 'sample',
    'file:pdf', 'file:image', 'file:heic', 'file:dxf', 'file:dwg', 'file:other',
    'preview:plan', 'preview:cad', 'walls_found', 'trace', 'background', 'result',
    'fail:password', 'fail:no_access', 'fail:empty_file', 'fail:dwg_convert', 'fail:no_walls', 'fail:sample',
    'fail:pdf', 'fail:image', 'fail:heic', 'fail:dxf', 'fail:dwg', 'fail:other',
    'left:pick', 'left:busy', 'left:raster', 'left:dxf',
    'back:file', 'back:no_file', 'back:lost',
  ]),
  import_edits: new Set(['own:0', 'own:1', 'own:10', 'own:50', 'sample:0', 'sample:1', 'sample:10', 'sample:50']),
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
    'catalog:item', 'catalog:opening', 'catalog:appliance', 'catalog:uppers', 'catalog:corner',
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
    // The App Store's own error, by fixed name (iPhone, 25 Dec 2026): never Apple's text.
    'billing_error:apple_network',
    'billing_error:apple_unavailable',
    'billing_error:apple_not_found',
    'billing_error:apple_not_entitled',
    'billing_error:apple_not_allowed',
    'billing_error:apple_unverified',
    'billing_error:apple_system',
    'billing_error:apple_store',
    'billing_error:apple_rejected',
    'billing_error:apple_unknown',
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
    'later:catalog:item', 'later:catalog:opening', 'later:catalog:appliance', 'later:catalog:uppers', 'later:catalog:corner',
    'later:cleanexport:saved', 'later:cleanexport:render', 'later:aiplans:short', 'later:3d_exit', 'later:feed',
    'later:keepplan:edits', 'later:keepplan:shown', 'later:keepplan:bar', 'later:keepplan:locked',
    'later:multifloor', 'later:pdfexport', 'later:catalog', 'later:projects', 'later:airender', 'later:cleanexport',
    'later:voicetour', 'later:aiplans', 'later:direct', 'later:other',
    // The wall closed without a choice (backdrop or Escape), by wall (EXEC cycle 701, web and Android).
    'close:projects:new', 'close:projects:import', 'close:projects:sample', 'close:projects:duplicate',
    'close:multifloor:add', 'close:multifloor:clone', 'close:multifloor:aiplan',
    'close:pdfexport:pdf', 'close:pdfexport:dxf', 'close:pdfexport:ifc',
    'close:catalog:item', 'close:catalog:opening', 'close:catalog:appliance', 'close:catalog:uppers', 'close:catalog:corner',
    'close:cleanexport:saved', 'close:cleanexport:render', 'close:aiplans:short', 'close:3d_exit', 'close:feed',
    'close:keepplan:edits', 'close:keepplan:shown', 'close:keepplan:bar', 'close:keepplan:locked',
    'close:multifloor', 'close:pdfexport', 'close:catalog', 'close:projects', 'close:airender', 'close:cleanexport',
    'close:voicetour', 'close:aiplans', 'close:direct', 'close:other',
    // The buy tap, by the wall it came from (part 58); plain 'buy_tap' above
    // stays for apps from before it.
    'buy_tap:projects:new', 'buy_tap:projects:import', 'buy_tap:projects:sample', 'buy_tap:projects:duplicate',
    'buy_tap:multifloor:add', 'buy_tap:multifloor:clone', 'buy_tap:multifloor:aiplan',
    'buy_tap:pdfexport:pdf', 'buy_tap:pdfexport:dxf', 'buy_tap:pdfexport:ifc',
    'buy_tap:catalog:item', 'buy_tap:catalog:opening', 'buy_tap:catalog:appliance', 'buy_tap:catalog:uppers', 'buy_tap:catalog:corner',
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
    'sheet:catalog:item', 'sheet:catalog:opening', 'sheet:catalog:appliance', 'sheet:catalog:uppers', 'sheet:catalog:corner',
    'sheet:cleanexport:saved', 'sheet:cleanexport:render', 'sheet:aiplans:short', 'sheet:3d_exit', 'sheet:feed',
    'sheet:keepplan:edits', 'sheet:keepplan:shown', 'sheet:keepplan:bar', 'sheet:keepplan:locked',
    'sheet:multifloor', 'sheet:pdfexport', 'sheet:catalog', 'sheet:projects', 'sheet:airender', 'sheet:cleanexport',
    'sheet:voicetour', 'sheet:aiplans', 'sheet:direct', 'sheet:other',
    // 1.23.15: "Open Play Store" tapped on the "Play Store is too old" message (after billing_error:-2).
    'open_play_store',
    // 1.23.17: with each Android buy tap, whether the plan's details were at hand.
    'buy_ready:cached', 'buy_ready:loading', 'buy_ready:none',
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

interface Parsed {
  install: string;
  appVersion: string | null;
  source: string | null;
  events: { event: string; detail: string | null; landingPath: string | null }[];
}

/**
 * Why a batch was refused, counted per UTC day in hd_event_refusals:
 * `size` body over MAX_BODY_CHARS or more than HD_EVENTS_PER_REQUEST events;
 * `parse` not JSON, or a bad shape / install / app_version / source / event entry;
 * `name` an event name the route does not accept; `detail` a detail failing
 * the DETAIL pattern, the 64-char limit or the event's allowlist;
 * `cap` the per-install daily cap.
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
  const events: Parsed['events'] = [];
  for (const item of body.events) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return no('parse');
    const e = item as Record<string, unknown>;
    if (typeof e.event !== 'string') return no('parse');
    if (!HD_EVENT_NAMES.has(e.event)) return no('name');
    let detail: string | null = null;
    if (e.detail != null) {
      if (typeof e.detail !== 'string' || e.detail.length > 64 || !DETAIL.test(e.detail)) return no('detail');
      detail = e.detail;
    }
    const allowed = HD_EVENT_DETAILS[e.event];
    const pattern = HD_EVENT_DETAIL_PATTERNS[e.event];
    if (allowed && (detail === null || (!allowed.has(detail) && !(pattern && pattern.test(detail))))) return no('detail');
    const landingPath = e.event === 'app_first_open' && typeof e.landing_path === 'string' && LANDING_PATH.test(e.landing_path)
      ? e.landing_path
      : null;
    events.push({ event: e.event, detail, landingPath });
  }
  return { ok: true, parsed: { install: body.install.toLowerCase(), appVersion, source, events } };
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

  const used = await db.prepare('SELECT COUNT(*) AS n FROM hd_events WHERE install = ? AND day = ?')
    .bind(parsed.install, day).first<{ n: number }>();
  if ((used?.n ?? 0) + parsed.events.length > HD_EVENTS_PER_INSTALL_PER_DAY) {
    await countRefusal(db, day, 'cap');
    return { status: 429, body: { error: 'Too many events' }, headers: { 'Retry-After': '3600' } };
  }
  await db.batch(parsed.events.map((e) => db.prepare(
    'INSERT INTO hd_events (install, event, detail, app_version, source, day, created_at, landing_path) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  ).bind(parsed.install, e.event, e.detail, parsed.appVersion, parsed.source, day, now, e.landingPath)));
  return { status: 202, body: { ok: true, stored: parsed.events.length } };
}

/** Anonymous events are kept for 13 months (396 days), then deleted. */
export const HD_EVENTS_RETENTION_DAYS = 396;

/** Deletes events older than the retention window. Returns the rows removed. */
export async function purgeOldHdEvents(db: D1Database, now = Date.now()): Promise<number> {
  const cutoff = Math.floor(now / 86_400_000) - HD_EVENTS_RETENTION_DAYS;
  const result = await db.prepare('DELETE FROM hd_events WHERE day < ?').bind(cutoff).run();
  return result.meta?.changes ?? 0;
}
