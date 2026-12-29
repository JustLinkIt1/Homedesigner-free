// Client side of the anonymous first-session events: install id, source,
// once-per-session rules, batching and the offline queue.
//
//   node tests/events.mjs
import assert from 'node:assert/strict';
import { removeAtExit } from './temp-dir.mjs';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { build } from 'esbuild';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const rootImport = root.replaceAll('\\', '/');
const dir = mkdtempSync(join(tmpdir(), 'hdevents-'));
removeAtExit(dir);
const entry = join(root, '.events-entry.tmp.ts');
writeFileSync(entry, `export * from '${rootImport}/src/lib/events.ts';`);
const out = join(dir, 'bundle.mjs');

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: (k) => { store.delete(k); },
};
const listeners = {};
globalThis.document = { visibilityState: 'visible', addEventListener: (n, f) => { listeners[n] = f; }, removeEventListener: (n, f) => { if (listeners[n] === f) delete listeners[n]; } };
globalThis.window = { setTimeout, clearTimeout, addEventListener: () => {} };
const sent = [];
let online = true;
globalThis.fetch = async (url, init) => {
  if (!online) throw new TypeError('offline');
  sent.push({ url, body: JSON.parse(init.body) });
  return { status: 202 };
};

let mod;
try {
  await build({
    entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: out,
    define: { 'import.meta.env.VITE_CLOUD_SYNC_URL': '"https://sync.example.test/"', __APP_VERSION__: '"1.23.0"' },
  });
  mod = await import(pathToFileURL(out).href);
} finally {
  rmSync(entry, { force: true });
}
const { sourceFromReferrer, trackEvent, initEvents, flush } = mod;

let checks = 0;
const check = (v, label) => { assert.ok(v, label); checks++; };

check(sourceFromReferrer('') === 'organic', 'empty referrer is organic');
check(sourceFromReferrer('utm_source=google-play&utm_medium=organic') === 'organic', 'Play organic referrer is organic');
check(sourceFromReferrer('utm_source=google-play&utm_campaign=Spring Sale') === 'google-play:spring-sale', 'source:campaign, slugged');
check(sourceFromReferrer('utm_source=newsletter') === 'newsletter', 'source alone');
// Cycle 699: a Google Ads App campaign install reaches Play with a click id and
// no utm_source. It is "google-ads", and the click id itself is never kept.
check(sourceFromReferrer('gclid=Cj0KCQiA_test-123') === 'google-ads', 'gclid alone is google-ads');
check(sourceFromReferrer('gbraid=0AAAAA_test') === 'google-ads', 'gbraid is google-ads');
check(sourceFromReferrer('wbraid=ClkKCQ_test') === 'google-ads', 'wbraid is google-ads');
check(sourceFromReferrer('gclid=Cj0KCQiA_test-123&utm_campaign=Wrong Wall US') === 'google-ads:wrong-wall-us', 'gclid with a campaign keeps the campaign');
check(!sourceFromReferrer('gclid=Cj0KCQiA_test-123').includes('Cj0K'), 'the click id is not in the source');
check(sourceFromReferrer('utm_source=newsletter&gclid=x') === 'newsletter', 'an explicit utm_source still wins');
check(sourceFromReferrer('gclid=&utm_medium=organic') === 'organic', 'an empty click id is not an ad click');
// In-app Play links (src/lib/appInfo.ts playStoreUrl): Play hands back the
// decoded `referrer` parameter of the store URL.
for (const campaign of ['pro-wall', 'share']) {
  const url = new URL(`https://play.google.com/store/apps/details?id=com.homedesigner.app&referrer=${encodeURIComponent(`utm_source=webapp&utm_medium=webapp&utm_campaign=${campaign}`)}`);
  check(url.searchParams.get('id') === 'com.homedesigner.app' && sourceFromReferrer(url.searchParams.get('referrer')) === `webapp:${campaign}`,
    `in-app Play link (${campaign}) is stored as webapp:${campaign}`);
}
{
  const src = readFileSync('src/lib/appInfo.ts', 'utf8');
  check(src.includes("`${PLAY_STORE_URL}&referrer=${encodeURIComponent(referrer)}`")
    && src.includes('utm_source=webapp&utm_medium=webapp&utm_campaign=${campaign}'), 'playStoreUrl builds that same URL');
  check(readFileSync('src/lib/pro.ts', 'utf8').includes("playStoreUrl('pro-wall')")
    && readFileSync('src/lib/native.ts', 'utf8').includes("playStoreUrl('share')"), 'pro wall and share text use the tagged links');
}
check(sourceFromReferrer('utm_source=(not set)&utm_medium=(not set)') === 'organic', '(not set) is organic');
check(sourceFromReferrer('utm_source=' + 'a'.repeat(200)).length <= 64, 'capped at 64');

initEvents();
check(store.get('homedesigner.firstOpen.v1') === '1', 'first open remembered');
trackEvent('template_chosen', 'Open Plan', { once: true });
trackEvent('template_chosen', 'family-house', { once: true });
trackEvent('editor_opened', undefined, { once: true });
trackEvent('editor_opened', undefined, { once: true });
trackEvent('view_3d_opened', undefined, { once: true });
trackEvent('import_result', 'ok');
trackEvent('pro_wall_shown', 'projects:new');
trackEvent('pro_wall_shown', 'projects:new');
for (const kind of ['png', 'pdf', 'dxf', 'ifc']) trackEvent('export', kind);
await flush();
check(sent.length === 1, 'one batched request');
const body = sent[0].body;
check(sent[0].url === 'https://sync.example.test/v1/events', 'posts to the worker base URL');
check(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(body.install) && body.install === store.get('homedesigner.install.v1'), 'v4 install id, stored');
check(body.app_version === '1.23.0' && body.source === 'web', 'version and web source');
check(mod.webSourceFor(false, 'homedesignerapp.com') === 'web', 'production web host reports web');
check(mod.webSourceFor(false, 'localhost') === 'web-dev' && mod.webSourceFor(false, '127.0.0.1') === 'web-dev', 'local dev hosts report web-dev');
check(mod.webSourceFor(true, 'homedesignerapp.com') === 'web-dev', 'a Vite dev build reports web-dev');
check(mod.webLanding('?utm_source=reddit&utm_campaign=j6', '', 'homedesignerapp.com') === 'reddit:j6', 'a tagged web link reports source:campaign');
check(mod.webLanding('?utm_source=reddit', 'https://www.reddit.com/r/x/comments/abc', 'homedesignerapp.com') === 'reddit', 'utm without campaign reports the source; the tag beats the referrer');
check(mod.webLanding('', 'https://www.reddit.com/r/SideProject/comments/abc/', 'homedesignerapp.com') === 'ref:reddit.com', 'an untagged visit from another site reports only its host');
check(mod.webLanding('', 'https://homedesignerapp.com/floor-plans/', 'homedesignerapp.com') === undefined, 'our own landing pages are not a source');
check(mod.webLanding('?plan=kl1', '', 'homedesignerapp.com') === undefined, 'no tag and no referrer reports nothing');
check(mod.webLanding('?utm_source=Bad Value!&utm_campaign=x y', '', 'h') === 'bad-value-:x-y', 'tags are slugged to the worker detail charset');
check(mod.webLanding('?ref=G2', '', 'homedesignerapp.com') === 'ref:g2', 'a ?ref= directory link reports ref:<name>');
check(mod.webLanding('?utm_source=youtube&ref=g2', '', 'homedesignerapp.com') === 'youtube', 'a utm tag beats ?ref=');
{
  const now = 1_800_000_000_000;
  const rec = (s, r, age) => JSON.stringify({ s, r, t: now - age });
  check(mod.siteLanding('homedesignerapp.com', rec('utm_source=youtube&utm_campaign=promo-v3', '', 1000), now) === 'youtube:promo-v3', 'the site arrival tag is read back');
  check(mod.siteLanding('homedesignerapp.com', rec('ref=capterra', '', 1000), now) === 'ref:capterra', 'a site ?ref= arrival is read back');
  check(mod.siteLanding('homedesignerapp.com', rec('', 'https://www.g2.com/', 1000), now) === 'ref:g2.com', 'a site referrer host is read back');
  check(mod.siteLanding('homedesignerapp.com', rec('gclid=1', '', 1000), now) === 'google-ads', 'an ad click on the site reads google-ads');
  check(mod.siteLanding('homedesignerapp.com', rec('utm_source=youtube', '', 31 * 86_400_000), now) === undefined, 'an arrival older than 30 days is ignored');
  check(mod.siteLanding('homedesignerapp.com', rec('utm_source=youtube', '', -5000), now) === undefined, 'a future timestamp is ignored');
  check(mod.firstOpenLanding('website:home-hero', 'youtube:promo-v3') === 'youtube:promo-v3', 'the site arrival beats the site button tag');
  check(mod.firstOpenLanding('seo:floor-plans', undefined) === 'seo:floor-plans', 'with no arrival the button tag stays');
  check(mod.firstOpenLanding('youtube', 'ref:reddit.com') === 'youtube', 'an outside tag on the app link beats an older site arrival');
  check(mod.firstOpenLanding(undefined, 'ref:g2') === 'ref:g2' && mod.firstOpenLanding(undefined, undefined) === undefined, 'an untagged app open takes the site arrival');
  check(mod.siteLanding('homedesignerapp.com', 'not json', now) === undefined && mod.siteLanding('homedesignerapp.com', null, now) === undefined, 'bad or missing records report nothing');
}
const names = body.events.map((e) => e.event);
check(names.join() === 'app_first_open,template_chosen,editor_opened,view_3d_opened,import_result,pro_wall_shown,pro_wall_shown,export,export,export,export', 'once-per-session steps fire once; import/pro wall/export are not deduped');
check(body.events.slice(-4).map((e) => e.detail).join() === 'png,pdf,dxf,ifc', 'export carries its kind as the detail');
check(body.events[1].detail === 'open-plan', 'detail is slugged');
check(Object.keys(body).sort().join() === 'app_version,events,install,source', 'body carries nothing else');

// A second launch keeps the install id and does not repeat app_first_open.
const id = store.get('homedesigner.install.v1');
sent.length = 0;
initEvents();
check(store.get('homedesigner.install.v1') === id, 'install id is stable');
await flush();
check(sent.length === 0, 'no second app_first_open');

// Offline: events wait, then go out; the queue is capped at 50.
online = false;
for (let i = 0; i < 70; i++) trackEvent('import_result', 'fail');
await flush();
check(sent.length === 0, 'offline sends nothing and does not throw');
online = true;
await flush();
await flush();
await flush();
const total = sent.reduce((n, r) => n + r.body.events.length, 0);
check(total === 50 && sent.every((r) => r.body.events.length <= 20), 'queue capped at 50, requests at 20 events');
// The first launch after an update (projects already on the phone) is an
// upgrade: remembered, not reported as app_first_open.
sent.length = 0;
store.delete('homedesigner.firstOpen.v1');
store.set('homedesigner.projects.index.v1', '[]');
initEvents();
// The page's own listener: the harness keeps one per name, and proShown takes its place for a while.
const pageVisibility = listeners.visibilitychange;
await flush();
check(store.get('homedesigner.firstOpen.v1') === 'upgrade', 'upgrade remembered as such');
check(!sent.some((r) => r.body.events.some((e) => e.event === 'app_first_open')), 'an upgrade sends no app_first_open');

// More than one request's worth queued: the rest goes out without another event.
sent.length = 0;
for (let i = 0; i < 50; i++) trackEvent('import_result', 'ok');
await flush();
await new Promise((resolve) => setTimeout(resolve, 3_400)); // the pending 2 s flush, then the re-armed one
check(sent.reduce((n, r) => n + r.body.events.length, 0) === 50, 'a long queue drains on its own');
// The Pro checkout funnel: one event name, the stage as the detail, nothing else.
sent.length = 0;
const { trackProCheckout, PRO_CHECKOUT_STAGES } = mod;
for (const stage of PRO_CHECKOUT_STAGES) trackProCheckout(stage);
trackEvent('pro_checkout', 'yearly');
trackEvent('pro_checkout', '9.99-eur');
trackEvent('pro_checkout', 'google:12345');
trackEvent('pro_checkout');
await flush();
const funnel = sent.flatMap((r) => r.body.events).filter((e) => e.event === 'pro_checkout');
check(funnel.map((e) => e.detail).join() === 'signin_click,signin_ok,checkout_open,paid,cancel,signin_turned_back,signin_google_error,signin_not_valid,keep_click,link_ok,link_other,link_fail,double_pro,form_ready,form_not_loaded', 'pro_checkout sends the fifteen stages and drops anything else');
check(funnel.every((e) => Object.keys(e).sort().join() === 'detail,event'), 'a pro_checkout event is only { event, detail }');
// Photo mode: one event name, the stage as the detail, nothing else.
sent.length = 0;
const { trackPhoto, PHOTO_STAGES } = mod;
check(PHOTO_STAGES.join() === 'trace_start,trace_first_sample,trace_timer_fallback,trace_unsupported,trace_lost,raster_start,trace_saved,raster_saved', 'photo has the eight stages');
for (const stage of PHOTO_STAGES) trackPhoto(stage);
trackEvent('photo', 'my-house.png');
trackEvent('photo', 'intel-hd-graphics-530');
trackEvent('photo', 'TRACE_START');
trackEvent('photo');
await flush();
const photo = sent.flatMap((r) => r.body.events).filter((e) => e.event === 'photo');
check(photo.map((e) => e.detail).join() === PHOTO_STAGES.join(), 'photo sends the eight stages and drops anything else');
check(photo.every((e) => Object.keys(e).sort().join() === 'detail,event'), 'a photo event is only { event, detail }');
// Email opt-in: one event name, one of six fixed details, nothing else (no email, no account id).
sent.length = 0;
const { trackEmailOptin, EMAIL_OPTIN_DETAILS } = mod;
check(EMAIL_OPTIN_DETAILS.join() === 'shown:signin,shown:settings,yes:signin,no:signin,yes:settings,no:settings', 'email_optin has the six details');
for (const detail of EMAIL_OPTIN_DETAILS) trackEmailOptin(detail);
trackEvent('email_optin', 'someone@example.com');
trackEvent('email_optin', '109876543210987654321');
trackEvent('email_optin', 'YES:SIGNIN');
trackEvent('email_optin');
await flush();
const optin = sent.flatMap((r) => r.body.events).filter((e) => e.event === 'email_optin');
check(optin.map((e) => e.detail).join() === EMAIL_OPTIN_DETAILS.join(), 'email_optin sends the six details and drops anything else');
check(optin.every((e) => Object.keys(e).sort().join() === 'detail,event'), 'an email_optin event is only { event, detail }');
{
  const server = readFileSync('workers/design-sync/src/hd-events.ts', 'utf8');
  check(EMAIL_OPTIN_DETAILS.every((d) => server.includes(`'${d}'`)) && server.includes("'email_optin'"), 'the worker accepts the same email_optin details');
}
// 3D "Time of day" slider (1.22.79): sun carries only 'moved', once per app session.
{
  sent.length = 0;
  trackEvent('sun', 'moved', { once: true });
  trackEvent('sun', 'moved', { once: true });
  trackEvent('sun', '12.5');
  trackEvent('sun', '06:30');
  trackEvent('sun', 'MOVED');
  trackEvent('sun');
  await flush();
  const sun = sent.flatMap((r) => r.body.events).filter((e) => e.event === 'sun');
  check(sun.length === 1 && sun[0].detail === 'moved' && Object.keys(sun[0]).sort().join() === 'detail,event',
    'sun sends { event, detail: moved } once per session and drops any other detail');
  const server = readFileSync('workers/design-sync/src/hd-events.ts', 'utf8');
  check(/^\s*'sun',$/m.test(server) && server.includes("sun: new Set(['moved'])"), 'the worker accepts sun with the detail moved');
  const app = readFileSync('src/App.tsx', 'utf8');
  const sliders = [...app.matchAll(/<label className="sun-slider"[\s\S]*?<\/label>/g)].map((m) => m[0]);
  check(sliders.length === 2 && sliders.every((s) => s.includes("trackEvent('sun', 'moved', { once: true })")),
    'both Time of day sliders (desktop bar and phone View popover) send sun moved, once');
  check(!/trackEvent\('sun', (?!'moved', \{ once: true \}\))/.test(app), 'nothing sends sun with another detail or without once');
}
// Exploded view: view_exploded carries only floors:1..4, every toggle-on.
{
  sent.length = 0;
  trackEvent('view_exploded', 'floors:2');
  trackEvent('view_exploded', 'floors:2');
  trackEvent('view_exploded', 'floors:4');
  trackEvent('view_exploded', 'floors:5plus');
  trackEvent('view_exploded', 'floors:5+');
  trackEvent('view_exploded', 'floors:0');
  trackEvent('view_exploded', 'my house');
  trackEvent('view_exploded');
  await flush();
  const ex = sent.flatMap((r) => r.body.events).filter((e) => e.event === 'view_exploded');
  check(ex.map((e) => e.detail).join() === 'floors:2,floors:2,floors:4,floors:5plus' && ex.every((e) => Object.keys(e).sort().join() === 'detail,event'),
    'view_exploded sends floors:1..4 and floors:5plus on every toggle-on and drops anything else (floors:5+ would slug to floors:5-)');
  const server = readFileSync('workers/design-sync/src/hd-events.ts', 'utf8');
  check(/^\s*'view_exploded',$/m.test(server) && server.includes("view_exploded: new Set(['floors:1', 'floors:2', 'floors:3', 'floors:4', 'floors:5plus'])"), 'the worker lists view_exploded and its details');
  const app = readFileSync('src/App.tsx', 'utf8');
  check(app.split("trackEvent('view_exploded', explodedFloorsDetail(floorCount))").length === 2 && app.split('toggleExploded(e.target.checked)').length === 3,
    'both Exploded view toggles (desktop bar and phone View popover) go through the one tracked handler');
}
// AI point packs (1.22.73): ai_points carries only <short|packs_open|pack_tap>:<dialog>.
{
  sent.length = 0;
  const { trackAiPoints, AI_POINTS_DETAILS, AI_POINTS_SOURCES } = mod;
  check(AI_POINTS_SOURCES.join() === 'plan,chat,design,render,account', 'ai_points has the five dialogs');
  check(AI_POINTS_DETAILS.length === 20 && AI_POINTS_DETAILS.every((d) => /^(short|packs_open|pack_tap|pack_sheet):(plan|chat|design|render|account)$/.test(d)), 'ai_points has the twenty details (pack_sheet: 1.22.85)');
  check(mod.AI_POINTS_KINDS.join() === 'short,packs_open,pack_tap,pack_sheet', 'ai_points kinds: no cancel, pending or purchase kind');
  for (const source of AI_POINTS_SOURCES) {
    trackAiPoints('short', source); trackAiPoints('short', source);
    trackAiPoints('packs_open', source); trackAiPoints('packs_open', source);
    trackAiPoints('pack_tap', source); trackAiPoints('pack_tap', source);
    trackAiPoints('pack_sheet', source); // web: never sent (no Play sheet)
    trackEvent('ai_points', `pack_sheet:${source}`); trackEvent('ai_points', `pack_sheet:${source}`); // what Android sends
  }
  trackEvent('ai_points', 'pack_sheet:plan:p500');
  trackEvent('ai_points', 'pack_cancel:plan');
  trackEvent('ai_points', 'pack_paid:plan');
  trackEvent('ai_points', 'pack_tap:plan:p500');
  trackEvent('ai_points', 'short:shop');
  trackEvent('ai_points', 'PACK_TAP:PLAN:4.99');
  trackEvent('ai_points', 'balance:120');
  trackEvent('ai_points');
  for (let i = 0; i < 4; i++) await flush();
  const ai = sent.flatMap((r) => r.body.events).filter((e) => e.event === 'ai_points');
  const counted = (d) => ai.filter((e) => e.detail === d).length;
  check(ai.every((e) => AI_POINTS_DETAILS.includes(e.detail) && Object.keys(e).sort().join() === 'detail,event'), 'ai_points sends only its fixed details and drops anything else');
  check(AI_POINTS_SOURCES.every((s) => counted(`short:${s}`) === 1 && counted(`packs_open:${s}`) === 1),
    'short and packs_open go once per session per dialog (a reopened dialog does not spam)');
  check(AI_POINTS_SOURCES.every((s) => counted(`pack_tap:${s}`) === 2), 'every pack_tap is sent');
  check(AI_POINTS_SOURCES.every((s) => counted(`pack_sheet:${s}`) === 2), 'pack_sheet passes the allowlist and is never deduplicated (the web trackAiPoints call sent nothing)');
  {
    const ev = readFileSync('src/lib/events.ts', 'utf8');
    check(/if \(kind === 'pack_sheet' && !Capacitor\.isNativePlatform\(\)\) return;/.test(ev), 'trackAiPoints sends pack_sheet on Android only');
    check(/const every = kind === 'pack_tap' \|\| kind === 'pack_sheet';/.test(ev), 'every pack_sheet is sent, like pack_tap');
  }
  const server = readFileSync('workers/design-sync/src/hd-events.ts', 'utf8');
  check(AI_POINTS_DETAILS.every((d) => server.includes(`'${d}'`)) && server.includes("'ai_points'"), 'the worker accepts the same ai_points details');
  // Wiring (source scan): AiPointPacks sends pack_tap with its source before the purchase, and packs_open when shown.
  const packs = readFileSync('src/components/AiPointPacks.tsx', 'utf8');
  check(/source: AiPointsSource;/.test(packs), 'AiPointPacks takes a required source');
  check(/trackAiPoints\('pack_tap', source\);\s*run\(\(\) => buy\(pack\)\);/.test(packs), 'a pack tap sends pack_tap:<source> before the purchase flow');
  check(/onToggle=\{\(event\) => \{\s*if \(event\.currentTarget\.open\) trackAiPoints\('packs_open', source\);/.test(packs)
    && /if \(expanded \|\| short\) trackAiPoints\('packs_open', source\);/.test(packs), 'packs_open fires when the list is opened or rendered open');
  // 1.22.82: the plan dialog's short card is a fixed section (no fold), so its packs_open comes from the mount effect alone.
  check(/if \(short\) return <section className="ai-packs-short">/.test(packs) && packs.split("trackAiPoints('packs_open', source)").length - 1 === 2
    && packs.split("trackAiPoints('pack_tap', source)").length - 1 === 1, 'the short card shares the one pack_tap and the mount packs_open');
  check(/source="plan" short=\{short\}/.test(readFileSync('src/components/AiPlanDialog.tsx', 'utf8')), 'the plan dialog renders the short card when short');
  check(!/trackAiPoints\([^)]*(pack\.|price|points\.)/.test(packs), 'no pack id, price or balance rides on ai_points');
  // 1.22.85: the native buy passes a no-argument callback that sends pack_sheet:<source>, nothing else.
  check(/if \(native\) \{[\s\S]{0,300}buyPlayPoints\(pack, \(\) => trackAiPoints\('pack_sheet', source\)\)/.test(packs)
    && packs.split("trackAiPoints('pack_sheet'").length - 1 === 1, 'the native pack buy sends pack_sheet:<source> only through buyPlayPoints');
  {
    const ai = readFileSync('src/lib/aiRender.ts', 'utf8');
    const buy = ai.slice(ai.indexOf('export async function buyPlayPoints'), ai.indexOf('export async function restorePlayPoints'));
    check(/export async function buyPlayPoints\(pack: PointPack, onSheet\?: \(\) => void\)/.test(buy), 'buyPlayPoints takes an argument-less onSheet');
    const call = buy.indexOf('PlayBilling.purchase(');
    const rej = buy.indexOf("notePlaySheet({ status: 'rejected', reason: error }, onSheet);");
    const ok = buy.indexOf("notePlaySheet({ status: 'fulfilled' }, onSheet);");
    const claim = buy.indexOf('claimPack(');
    check(call >= 0 && rej > call && ok > rej && claim > ok && buy.split('onSheet').length - 1 === 3,
      'pack_sheet is decided right after PlayBilling.purchase settles, by the shared rule, before the claim');
  }
  const callers = { plan: 'AiPlanDialog', chat: 'AiChatDialog', design: 'AiDesignDialog', render: 'AiRenderDialog', account: 'AccountPointsDialog' };
  for (const [source, file] of Object.entries(callers)) {
    const tsx = readFileSync(`src/components/${file}.tsx`, 'utf8');
    check(tsx.includes(`source="${source}"`), `${file} passes source="${source}"`);
    const shorts = tsx.split(`trackAiPoints('short', '${source}')`).length - 1;
    check(shorts === (['plan', 'chat', 'render'].includes(source) ? 1 : 0), `${file} ${shorts ? 'sends' : 'has no single cost, so no'} short:${source}`);
  }
}
// Android Pro wall (1.22.58, EXEC cycle 417): buy_tap or the Play response code, never purchase data.
{
  const { billingErrorDetail, trackProWallAction, PRO_WALL_ACTIONS, PRO_WALL_FROM } = mod;
  const coded = (code, message = 'Purchase failed (Play 6 Error)') => Object.assign(new Error(message), { code });
  // A cancel is never sent, however it is reported.
  check(billingErrorDetail(coded('USER_CANCELED', 'Purchase cancelled.')) === null, 'USER_CANCELED sends nothing');
  check(billingErrorDetail(coded('USER_CANCELED', 'x')) === null, 'USER_CANCELED sends nothing even without "cancel" in the message');
  check(billingErrorDetail(coded('1')) === null, 'Play code 1 (USER_CANCELED) sends nothing');
  check(billingErrorDetail(new Error('Purchase was cancelled by the user')) === null, 'a cancel message without a code sends nothing');
  check(billingErrorDetail(coded('6', 'User canceled the flow')) === null, 'a cancel message beats a numeric code');
  // A pending payment is not an error either.
  check(billingErrorDetail(coded('PURCHASE_PENDING', 'Payment is pending in Google Play.')) === null, 'pending sends nothing');
  // Numeric Play BillingResponseCodes.
  for (const n of [-3, -2, -1, 0, 2, 4, 5, 6, 7, 8, 12]) {
    check(billingErrorDetail(coded(String(n))) === `billing_error:${n}`, `Play code ${n} -> billing_error:${n}`);
  }
  check(billingErrorDetail(coded(-1)) === 'billing_error:-1', 'a numeric (not string) code is read too');
  // Code 3 (1.22.86): Play's reason as a fixed slug picked on the phone, never Play's text.
  {
    const { playUnavailableReason, PLAY_UNAVAILABLE_REASONS } = mod;
    const at = (debug) => `Store connection failed (Play 3 ${debug})`;
    check(billingErrorDetail(coded('3', at('Google Play In-app Billing API version is less than 3'))) === 'billing_error:3:api_v3', 'code 3, "API version is less than 3" -> api_v3, not store_old');
    check(billingErrorDetail(coded('3', at('The Play Store app on this device is blocked'))) === 'billing_error:3:blocked', 'code 3, Play Store blocked -> blocked');
    check(billingErrorDetail(coded('3', at('Please update the Google Play Store app'))) === 'billing_error:3:store_old', 'code 3, a real update message -> store_old');
    check(billingErrorDetail(coded('3', at('Play Store is blocked; please update'))) === 'billing_error:3:blocked', 'code 3, blocked beats store_old');
    check(billingErrorDetail(coded('3', at('unblocked token'))) !== 'billing_error:3:blocked', 'code 3, "unblocked" is not blocked');
    check(billingErrorDetail(coded('3', at('Billing service unavailable on device.'))) === 'billing_error:3:no_service', 'code 3, no service -> no_service');
    check(billingErrorDetail(coded('3', at('Billing is not available for this account in your country'))) === 'billing_error:3:country', 'code 3, country beats account');
    check(billingErrorDetail(coded('3', at('User is not signed in'))) === 'billing_error:3:signed_out', 'code 3, signed out');
    check(billingErrorDetail(coded(3, 'Purchase failed (Play 3 )')) === 'billing_error:3:empty', 'code 3, no message -> empty');
    check(billingErrorDetail(coded('3', 'no parenthesis at all')) === 'billing_error:3:other', 'code 3, unknown -> other');
    const secret = at('Unavailable for jane.doe@gmail.com token=abc123 in Narnia');
    const leaked = billingErrorDetail(coded('3', secret));
    check(/^billing_error:3:[a-z_]+$/.test(leaked) && !/jane|gmail|abc123|narnia/i.test(leaked), 'code 3 never carries text from Play');
    for (const r of PLAY_UNAVAILABLE_REASONS) check(PRO_WALL_ACTIONS.includes(`billing_error:3:${r}`), `allowlist has billing_error:3:${r}`);
    for (const raw of ['', 'x', 'version 2', 'sign in', 'country', 'already', 'bind', 'zzz', null, 7]) {
      check(PLAY_UNAVAILABLE_REASONS.includes(playUnavailableReason(raw)), `reason for ${JSON.stringify(raw)} is a fixed slug`);
    }
  }
  check(billingErrorDetail(coded('9')) === 'billing_error:other' && billingErrorDetail(coded('99')) === 'billing_error:other'
    && billingErrorDetail(coded('-4')) === 'billing_error:other', 'codes Play does not define -> other');
  // 1.23.11: a network-type failure names its step (connect, query, launch),
  // read from the plugin's message; from the open sheet, or with no step, the
  // plain code as before. Never Play's text.
  {
    const at = (op, n, debug = 'Network error jane.doe@gmail.com') => coded(String(n), `${op} failed (Play ${n} ${debug})`);
    for (const n of [12, -1, 2, -3]) {
      check(billingErrorDetail(at('Store connection', n)) === `billing_error:${n}:connect`, `code ${n} at connect -> billing_error:${n}:connect`);
      check(billingErrorDetail(at('Product query', n)) === `billing_error:${n}:query`, `code ${n} at the product query -> :query`);
      check(billingErrorDetail(at('Purchase launch', n)) === `billing_error:${n}:launch`, `code ${n} at launch -> :launch`);
      check(billingErrorDetail(at('Purchase', n)) === `billing_error:${n}`, `code ${n} from the open sheet stays plain`);
      check(billingErrorDetail(coded(String(n), 'no plugin step')) === `billing_error:${n}`, `code ${n} without a step stays plain`);
    }
    check(billingErrorDetail(coded(12, 'Product query failed (Play 12 x)')) === 'billing_error:12:query', 'a numeric 12 gets its stage too');
    for (const n of [4, 5, 6, 7, 8, -2, 0]) {
      check(billingErrorDetail(at('Product query', n)) === `billing_error:${n}`, `code ${n} is not network-type: no stage`);
    }
    check(billingErrorDetail(at('Store connection', 3, 'blocked')) === 'billing_error:3:blocked', 'code 3 keeps its reason, not a stage');
    check(billingErrorDetail(coded('STORE_TIMEOUT', 'Timed out loading the Google Play product.')) === 'billing_error:store_timeout:query',
      'our own product lookup timeout is the query step');
    check(billingErrorDetail(coded('PURCHASE_TIMEOUT', 'Purchase launch failed (Play 12 x)')) === 'billing_error:timeout', 'a sheet timeout never gets a stage');
    for (const c of ['12', '-1', '2', '-3', 'store_timeout']) for (const s of ['connect', 'query', 'launch']) {
      check(PRO_WALL_ACTIONS.includes(`billing_error:${c}:${s}`), `allowlist has billing_error:${c}:${s}`);
    }
  }
  // 1.23.13: the buy tap repeats a failure before the sheet itself (src/lib/pro.ts
  // runPlayTries) and marks the error it finally throws with its try count.
  {
    const { billingRetryOkDetail } = mod;
    const at = (op, n, debug = 'Network error jane.doe@gmail.com') => coded(String(n), `${op} failed (Play ${n} ${debug})`);
    const tried = (err, n) => Object.assign(err, { playTries: n });
    check(billingErrorDetail(tried(at('Product query', -1), 3)) === 'billing_error:-1:query:t3', 'retry 1.23.13: -1 at the query after 3 tries -> billing_error:-1:query:t3');
    check(billingErrorDetail(tried(at('Store connection', 12), 2)) === 'billing_error:12:connect:t2', 'retry 1.23.13: 12 at connect after 2 tries -> :connect:t2');
    check(billingErrorDetail(tried(at('Purchase launch', 2), 3)) === 'billing_error:2:launch:t3', 'retry 1.23.13: 2 at launch -> :launch:t3');
    check(billingErrorDetail(tried(coded('STORE_TIMEOUT', 'Timed out loading the Google Play product.'), 3)) === 'billing_error:store_timeout:query:t3', 'retry 1.23.13: store_timeout -> :query:t3');
    check(billingErrorDetail(tried(coded('3', 'Store connection failed (Play 3 )'), 3)) === 'billing_error:3:empty:connect:t3', 'retry 1.23.13: 3 with no message at connect -> 3:empty:connect:t3');
    check(billingErrorDetail(tried(coded('3', 'Product query failed (Play 3 null)'), 1)) === 'billing_error:3:empty:query:t1', 'retry 1.23.13: 3:empty not repeated (budget) -> :t1');
    check(billingErrorDetail(tried(at('Store connection', 3, 'User is not signed in'), 2)) === 'billing_error:3:signed_out:t2', 'retry 1.23.13: 3 with a reason keeps the reason and only the count');
    check(billingErrorDetail(tried(at('Purchase', 12), 2)) === 'billing_error:12:t2', 'retry 1.23.13: 12 from the open sheet on try 2 -> no step, count only');
    check(billingErrorDetail(tried(at('Product query', 4), 2)) === 'billing_error:4:t2', 'retry 1.23.13: another code after a repeat -> :t2');
    check(billingErrorDetail(tried(at('Product query', 4), 1)) === 'billing_error:4', 'retry 1.23.13: a first-try failure the tap does not repeat stays as before');
    check(billingErrorDetail(tried(coded('PURCHASE_TIMEOUT', 'The Play Store did not answer.'), 2)) === 'billing_error:timeout:t2', 'retry 1.23.13: a sheet timeout after a repeat -> timeout:t2');
    check(billingErrorDetail(tried(coded('USER_CANCELED', 'Purchase cancelled.'), 2)) === null && billingErrorDetail(tried(coded('1', 'x'), 3)) === null, 'retry 1.23.13: a cancel still sends nothing');
    check(billingErrorDetail(tried(coded('PURCHASE_PENDING', 'Payment is pending'), 2)) === null, 'retry 1.23.13: pending still sends nothing');
    check(billingErrorDetail(tried(at('Product query', -1), 9)) === 'billing_error:-1:query', 'retry 1.23.13: an impossible count is not sent');
    check(billingErrorDetail(at('Product query', -1)) === 'billing_error:-1:query', 'retry 1.23.13: without a count (older paths) the detail is unchanged');
    check(billingRetryOkDetail(at('Product query', -1), 2) === 'billing_retry_ok:-1:query:t2', 'retry 1.23.13: rescue after -1 at the query on try 2');
    check(billingRetryOkDetail(coded('STORE_TIMEOUT', 'Timed out'), 3) === 'billing_retry_ok:store_timeout:query:t3', 'retry 1.23.13: rescue after a lookup timeout on try 3');
    check(billingRetryOkDetail(coded('3', 'Store connection failed (Play 3 )'), 2) === 'billing_retry_ok:3:empty:connect:t2', 'retry 1.23.13: rescue after 3:empty');
    check(billingRetryOkDetail(at('Product query', -1), 1) === null && billingRetryOkDetail(at('Product query', -1), 4) === null
      && billingRetryOkDetail(at('Purchase', 12), 2) === null && billingRetryOkDetail(at('Product query', 4), 2) === null
      && billingRetryOkDetail(null, 2) === null, 'retry 1.23.13: no rescue detail for a first try, a sheet failure or a code the tap does not repeat');
    const samples = [];
    for (const n of [1, 2, 3]) for (const op of ['Store connection', 'Product query', 'Purchase launch', 'Purchase']) {
      for (const c of [12, -1, 2, -3, 3, 4, 5, 6, 7, 8, -2, 0]) samples.push(billingErrorDetail(tried(at(op, c, ''), n)), billingRetryOkDetail(at(op, c, ''), n));
      for (const c of ['STORE_TIMEOUT', 'PURCHASE_TIMEOUT', 'PRODUCT_NOT_FOUND', 'PURCHASE_IN_PROGRESS', 'OFFER_NOT_FOUND', 'PURCHASE_MISSING', 'X']) {
        samples.push(billingErrorDetail(tried(coded(c, 'x'), n)), billingRetryOkDetail(coded(c, 'x'), n));
      }
      samples.push(billingErrorDetail(tried(coded('3', `${op} failed (Play 3 the account is blocked)`), n)));
    }
    check(samples.filter(Boolean).every((d) => PRO_WALL_ACTIONS.includes(d)), 'retry 1.23.13: every detail the mappers return for a counted error is allowlisted');
    check(PRO_WALL_ACTIONS.filter((d) => /:t[123]$/.test(d)).length === 146, 'retry 1.23.13: 146 counted details (54 + 56 + 36)');
  }
  // Named codes from the plugin and src/lib/pro.ts.
  const named = {
    PURCHASE_IN_PROGRESS: 'in_progress', PRODUCT_NOT_FOUND: 'no_product', PLAN_NOT_SOLD: 'no_product',
    OFFER_NOT_FOUND: 'no_offer', PURCHASE_MISSING: 'no_purchase', PURCHASE_TIMEOUT: 'timeout', STORE_TIMEOUT: 'store_timeout',
  };
  for (const [code, slug] of Object.entries(named)) {
    // STORE_TIMEOUT is only our product lookup timing out: the query step (1.23.11).
    const want = code === 'STORE_TIMEOUT' ? 'billing_error:store_timeout:query' : `billing_error:${slug}`;
    check(billingErrorDetail(coded(code, 'some message')) === want, `${code} -> ${want}`);
  }
  // Unknown -> other; the message never leaks into the detail.
  check(billingErrorDetail(new Error('productId is required')) === 'billing_error:other', 'an error without a code -> other');
  check(billingErrorDetail(coded('UNIMPLEMENTED')) === 'billing_error:other', 'an unknown named code -> other');
  check(billingErrorDetail(coded('toString')) === 'billing_error:other', 'an Object.prototype name is not a known code');
  check(billingErrorDetail('boom') === 'billing_error:other' && billingErrorDetail(null) === 'billing_error:other'
    && billingErrorDetail(undefined) === 'billing_error:other', 'a non-Error throw -> other');
  check(billingErrorDetail(coded('GPA.3345-1234-5678-90123')) === 'billing_error:other', 'an order-id-like code -> other');
  check(billingErrorDetail(coded('pro_lifetime')) === 'billing_error:other', 'a product-id-like code -> other');
  // Every detail the mapper can return is in the client allowlist, and the allowlist is exact.
  check(PRO_WALL_ACTIONS.join() === ['buy_tap', ...PRO_WALL_FROM.map((f) => `buy_tap:${f}`), 'buy_tap:other', 'billing_error:-3,billing_error:-2,billing_error:-1,billing_error:0,billing_error:2,billing_error:3,billing_error:4,billing_error:5,billing_error:6,billing_error:7,billing_error:8,billing_error:12,billing_error:3:blocked,billing_error:3:api_v3,billing_error:3:store_old,billing_error:3:signed_out,billing_error:3:country,billing_error:3:no_service,billing_error:3:busy,billing_error:3:empty,billing_error:3:other,billing_error:in_progress,billing_error:no_product,billing_error:no_offer,billing_error:no_purchase,billing_error:timeout,billing_error:store_timeout,billing_error:other',
    ...['apple_network', 'apple_unavailable', 'apple_not_found', 'apple_not_entitled', 'apple_not_allowed', 'apple_unverified', 'apple_system', 'apple_store', 'apple_rejected', 'apple_unknown'].map((s) => `billing_error:${s}`),
    ...['12', '-1', '2', '-3', 'store_timeout'].flatMap((c) => ['connect', 'query', 'launch'].map((s) => `billing_error:${c}:${s}`)),
    ...['12', '-1', '2', '-3', 'store_timeout', '3:empty'].flatMap((c) => ['connect', 'query', 'launch'].flatMap((s) => [1, 2, 3].map((n) => `billing_error:${c}:${s}:t${n}`))),
    ...['-3', '-2', '-1', '0', '2', '3', '4', '5', '6', '7', '8', '12', '3:blocked', '3:api_v3', '3:store_old', '3:signed_out', '3:country', '3:no_service', '3:busy', '3:empty', '3:other',
      'in_progress', 'no_product', 'no_offer', 'no_purchase', 'timeout', 'store_timeout', 'other'].flatMap((d) => [`billing_error:${d}:t2`, `billing_error:${d}:t3`]),
    ...['12', '-1', '2', '-3', 'store_timeout', '3:empty'].flatMap((c) => ['connect', 'query', 'launch'].flatMap((s) => [2, 3].map((n) => `billing_retry_ok:${c}:${s}:t${n}`))),
    ...PRO_WALL_FROM.map((f) => `later:${f}`), 'later:other', ...PRO_WALL_FROM.map((f) => `close:${f}`), 'close:other', 'replace:projects:new', 'replace:projects:import',
    'delete_shown:projects:new', 'delete_shown:projects:import', 'delete_tap:projects:new', 'delete_tap:projects:import', 'delete_confirm:projects:new', 'delete_confirm:projects:import',
    ...PRO_WALL_FROM.map((f) => `sheet:${f}`), 'sheet:other', 'open_play_store'].join(),
    'pro_wall_action has exactly the 341 details (plain buy_tap kept for old apps; feed wall and blocked/api_v3 since 1.22.95; delete choice since 1.23.10; close since cycle 701; network stage since 1.23.11; try count and rescues since 1.23.13; open_play_store since 1.23.15)');
  check(PRO_WALL_ACTIONS.filter((d) => d.startsWith('sheet:')).length === 34, 'sheet:<wall> covers the same 34 walls as buy_tap');
  check([...PRO_WALL_ACTIONS, ...mod.AI_POINTS_DETAILS].every((d) => !/cancel|paid|success|pending|bought|purchased|refund|price|lifetime|monthly|yearly/i.test(d)),
    'no pro_wall_action or ai_points detail names a cancel, a purchase result, a plan or a price');
  check(mod.PRO_WALL_REPLACE_FROM.join() === 'projects:new,projects:import', 'replace:<wall> only for the projects:new and projects:import walls');
  check(PRO_WALL_FROM.length === 33 && PRO_WALL_FROM.includes('feed'), 'later covers 33 walls (feed since 1.22.95)');
  {
    // PRO_WALL_FROM must match what pro_wall_shown can carry: every ProTrigger, every ProFeature, and 'direct'.
    const proSrc = readFileSync('src/lib/pro.ts', 'utf8');
    const lits = (name) => [...proSrc.match(new RegExp(`export type ${name} =([^;]*);`))[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    const shown = [...lits('ProTrigger'), ...lits('ProFeature'), 'direct'].sort().join();
    check([...PRO_WALL_FROM].sort().join() === shown, 'later:<wall> covers exactly the ProTrigger + ProFeature + direct values');
    const modal = readFileSync('src/components/ProUpsellModal.tsx', 'utf8');
    check(modal.includes("trackProWallLater(upsellTrigger ?? upsellFeature ?? 'direct');")
      && modal.includes("trackEvent('pro_wall_shown', upsellTrigger ?? upsellFeature ?? 'direct')"), 'Maybe later reports the same wall value pro_wall_shown does');
  }
  check(!PRO_WALL_ACTIONS.includes('billing_error:1'), 'no cancel detail exists');
  // 25 Dec 2026: every code the iPhone plugin can give has its own name, read from the Swift itself.
  {
    const swift = readFileSync('native/app-store-billing/ios/Sources/AppStoreBillingPlugin/AppStoreBillingPlugin.swift', 'utf8');
    const fn = swift.slice(swift.indexOf('static func code(for error'));
    const codes = new Set([...[...fn.matchAll(/return "([A-Z_]+)"/g)].map((m) => m[1]), 'NOT_FOUND', 'UNVERIFIED']);
    check(codes.size >= 10 && codes.has('CANCELLED') && codes.has('SYSTEM_ERROR'), 'the Swift codes are found');
    for (const code of codes) {
      const detail = billingErrorDetail(coded(code, 'The purchase did not complete: Der Kauf ist fehlgeschlagen'));
      if (code === 'CANCELLED') check(detail === null, 'an Apple cancel thrown as an error, in any language, is not an error');
      else check(/^billing_error:apple_[a-z_]+$/.test(detail) && PRO_WALL_ACTIONS.includes(detail), `Apple ${code} -> ${detail}`);
    }
  }
  check(PRO_WALL_ACTIONS.every((d) => /^[A-Za-z0-9][A-Za-z0-9:_.-]*$/.test(d) && d.length <= 64), 'every detail passes the worker DETAIL check');
  // The client sanitiser: only allowlisted details ride on pro_wall_action.
  sent.length = 0;
  // The client queue holds 50 and a request carries 20: send them 20 at a time.
  for (let i = 0; i < PRO_WALL_ACTIONS.length; i += 20) {
    for (const detail of PRO_WALL_ACTIONS.slice(i, i + 20)) trackEvent('pro_wall_action', detail);
    await flush();
  }
  trackEvent('pro_wall_action', 'billing_error:1');
  trackEvent('pro_wall_action', 'pro_lifetime');
  trackEvent('pro_wall_action', 'GPA.3345-1234-5678-90123');
  trackEvent('pro_wall_action', 'billing_error:9.99');
  trackEvent('pro_wall_action', 'BUY_TAP');
  trackEvent('pro_wall_action', 'buy_tap:pro_lifetime');
  trackEvent('pro_wall_action', 'replace:catalog:item');
  trackEvent('pro_wall_action', 'purchase_success');
  trackEvent('pro_wall_action', 'sheet:projects:new:cancel');
  trackEvent('pro_wall_action', 'sheet_paid:direct');
  trackEvent('pro_wall_action', 'sheet:pro_lifetime');
  trackEvent('pro_wall_action');
  for (let i = 0; i < 4; i++) await flush(); // 20 per request
  const wall = sent.flatMap((r) => r.body.events).filter((e) => e.event === 'pro_wall_action');
  check(wall.map((e) => e.detail).join() === PRO_WALL_ACTIONS.map((d) => d.toLowerCase()).join(), 'pro_wall_action sends every allowlisted detail (slugged to lowercase) and drops anything else');
  check(wall.every((e) => Object.keys(e).sort().join() === 'detail,event'), 'a pro_wall_action event is only { event, detail }');
  // Web: later and close are sent (EXEC cycle 701); an unknown wall is `other`.
  sent.length = 0;
  mod.trackProWallLater('projects:new');
  mod.trackProWallLater('somethingNew');
  mod.trackProWallClose('3d_exit');
  mod.trackProWallClose('somethingNew');
  await flush();
  check(sent.flatMap((r) => r.body.events).filter((e) => e.event === 'pro_wall_action').map((e) => e.detail).join() === 'later:projects:new,later:other,close:3d_exit,close:other',
    'web sends later:<wall> and close:<wall>, unknown walls as other');
  // Web: trackProWallAction is a no-op (the web keeps pro_checkout).
  sent.length = 0;
  trackProWallAction('buy_tap');
  trackProWallAction('billing_error:6');
  mod.trackProWallBuyTap('projects:new');
  mod.trackProWallReplace('projects:import');
  mod.trackProWallSheet('projects:new');
  mod.trackProWallSheet('somethingNew');
  await flush();
  check(sent.length === 0, 'trackProWallAction sends nothing on web');
  {
    const ev = readFileSync('src/lib/events.ts', 'utf8');
    check(/function proWallSlug\(from: string\): string \{\s*return \(PRO_WALL_FROM as readonly string\[\]\)\.includes\(from\) \? from : 'other';/.test(ev), 'an unknown wall is slugged to other');
    check(/export function trackProWallLater\(from: string\): void \{\s*trackEvent\('pro_wall_action', `later:\$\{proWallSlug\(from\)\}`\);/.test(ev), 'an unknown wall is sent as later:other, on web too');
    check(/export function trackProWallClose\(from: string\): void \{\s*trackEvent\('pro_wall_action', `close:\$\{proWallSlug\(from\)\}`\);/.test(ev), 'an unknown wall is sent as close:other, on web too');
    const modalSrc = readFileSync('src/components/ProUpsellModal.tsx', 'utf8');
    check(/const closeWall = \(\) => \{\s*if \(confirmingReplace\.current\) return;\s*trackProWallClose\(upsellTrigger \?\? upsellFeature \?\? 'direct'\);\s*closeUpsell\(\);/.test(modalSrc), 'backdrop/Escape close sends close:<wall> (not while the delete confirm is up)');
    const appSrc = readFileSync('src/App.tsx', 'utf8');
    check(/if \(!useProStore\.getState\(\)\.isPro\) trackProWallClose\(upsellTrigger \?\? upsellFeature \?\? 'direct'\);\s*useProStore\.getState\(\)\.closeUpsell\(\);/.test(appSrc), 'Android back on the wall sends close:<wall>, not after Pro arrived');
    check(/export function trackProWallBuyTap\(from: string\): void \{\s*trackProWallAction\(`buy_tap:\$\{proWallSlug\(from\)\}`\);/.test(ev), 'an unknown wall is sent as buy_tap:other');
    check(/export function trackProWallSheet\(from: string\): void \{\s*trackProWallAction\(`sheet:\$\{proWallSlug\(from\)\}`\);/.test(ev), 'an unknown wall is sent as sheet:other, through the native-only trackProWallAction');
    check(/export function trackProWallReplace\(from: ProWallReplaceFrom\): void \{\s*trackProWallAction\(`replace:\$\{from\}`\);/.test(ev), 'replace:<wall> is typed to the two replace walls');
    check(!/purchase_success|purchase_done|paid/.test(ev.slice(ev.indexOf('PRO_WALL_ACTIONS'), ev.indexOf('];', ev.indexOf('PRO_WALL_ACTIONS')))), 'no purchase-success detail on Android (Play Purchase history)');
  }
  const server = readFileSync('workers/design-sync/src/hd-events.ts', 'utf8');
  // The worker builds its 1.23.13 retry details with flatMap, so compare its
  // real (transpiled) allowlist, not its source text, with the client's.
  {
    const ts = (await import('typescript')).default;
    const wfile = join(dir, 'worker-hd-events.mjs');
    writeFileSync(wfile, ts.transpileModule(server, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText);
    const worker = await import(pathToFileURL(wfile).href);
    check(PRO_WALL_ACTIONS.every((d) => worker.HD_EVENT_DETAILS.pro_wall_action.has(d.toLowerCase())) && server.includes("'pro_wall_action'"), 'the worker accepts the same pro_wall_action details');
    check([...worker.HD_EVENT_DETAILS.pro_wall_action].sort().join() === PRO_WALL_ACTIONS.map((d) => d.toLowerCase()).sort().join(),
      'retry 1.23.13: the worker allows exactly the client pro_wall_action details (a batch with an unknown one is dropped whole)');
  }
  // Wiring in proStore.purchase: buy_tap after the busy guard and before the provider call; errors mapped.
  const ps = readFileSync('src/store/proStore.ts', 'utf8');
  const body = ps.slice(ps.indexOf('purchase: async (planID, opts = {}) => {'), ps.indexOf('restore: async () => {'));
  const guard = body.indexOf('if (get().busy) return;');
  const tapCall = "trackProWallBuyTap(upsellTrigger ?? upsellFeature ?? 'direct');";
  const tap = body.indexOf(tapCall);
  const buy = body.indexOf('getProProvider().purchase(planID');
  check(guard >= 0 && tap > guard && buy > tap && body.split('trackProWallBuyTap(').length === 2 && !body.includes("'buy_tap"),
    'buy_tap:<wall> fires once, after the busy guard, before the purchase');
  // A checkout the app reopens by itself after an offline failure (1.22.83) is the same tap, so it is not sent again.
  check(/const \{ upsellTrigger, upsellFeature \} = get\(\);\s*if \(!opts\.resumed\) trackProWallBuyTap/.test(body), 'buy_tap carries the wall pro_wall_shown and later: name (trigger ?? feature ?? direct), and is not repeated for a resumed checkout');
  // 1.22.85: the provider's onSheet sends sheet:<same wall as buy_tap>, also for a resumed checkout (a real sheet).
  // (The web-only options, payFirst and onLatePayment, come last in the same object.)
  // 1.23.11: onRetrying (the "Connecting to Google Play…" label) follows it and sends nothing.
  check(/getProProvider\(\)\.purchase\(planID, \{\s*onSheet: \(\) => trackProWallSheet\(upsellTrigger \?\? upsellFeature \?\? 'direct'\),\s*(\/\/[^\n]*\s*)?onRetrying: \(\) => \{ if \(get\(\)\.busy\) set\(\{ connecting: true \}\); \},\s*(\/\/[^\n]*\s*)?onRetryOk: \(retriedAfter, tries\) => \{\s*const rescued = billingRetryOkDetail\(retriedAfter, tries\);\s*if \(rescued\) trackProWallAction\(rescued\);\s*\},\s*(\/\/[^\n]*\s*)*onPurchased: \(\) => notePurchaseFinished\(get\(\)\.isPro\),\s/.test(body)
    && body.split('trackProWallSheet(').length === 2 && !/opts\.resumed[^\n]*trackProWallSheet/.test(body), 'sheet:<wall> uses the buy_tap wall, once per attempt, resumed or not');
  check(/catch \(err\) \{[\s\S]*?const detail = billingErrorDetail\(err\);\s*if \(detail\) trackProWallAction\(detail\);/.test(body), 'a failed purchase sends billingErrorDetail(err) when it is not null');
  check(body.split('billingErrorDetail(').length === 2 && body.split('billingRetryOkDetail(').length === 2,
    'retry 1.23.13: one billing_error per failed tap (the provider retries inside one purchase call) and one rescue detail at most');
}
// HD 12314: pro_buy_tap, the web Buy / Continue tap on the Pro wall, by wall only.
{
  const { PRO_BUY_TAP_DETAILS, PRO_WALL_FROM, trackProBuyTap } = mod;
  check(PRO_BUY_TAP_DETAILS.join() === [...PRO_WALL_FROM, 'other'].join(), 'pro_buy_tap details are the walls and other');
  sent.length = 0;
  trackProBuyTap('projects:new');
  trackProBuyTap('projects:new');
  trackProBuyTap('catalog:item');
  trackProBuyTap('lifetime');
  trackEvent('pro_buy_tap', 'yearly');
  trackEvent('pro_buy_tap', 'projects:new:lifetime');
  trackEvent('pro_buy_tap');
  for (let i = 0; i < 3; i++) await flush();
  const taps = sent.flatMap((r) => r.body.events).filter((e) => e.event === 'pro_buy_tap');
  check(taps.map((e) => e.detail).join() === 'projects:new,projects:new,catalog:item,other', 'pro_buy_tap sends every tap with its wall, an unknown wall as other, and drops a plan or no detail');
  check(taps.every((e) => Object.keys(e).sort().join() === 'detail,event'), 'a pro_buy_tap event is only { event, detail }');
  const ev = readFileSync('src/lib/events.ts', 'utf8');
  check(/export function trackProBuyTap\(from: string\): void \{\s*if \(Capacitor\.isNativePlatform\(\)\) return;/.test(ev), 'trackProBuyTap is web only (Android has pro_wall_action buy_tap)');
  const ts = (await import('typescript')).default;
  const server = readFileSync('workers/design-sync/src/hd-events.ts', 'utf8');
  const wfile = join(dir, 'worker-hd-events-buytap.mjs');
  writeFileSync(wfile, ts.transpileModule(server, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText);
  const worker = await import(pathToFileURL(wfile).href);
  check(worker.HD_EVENT_NAMES.has('pro_buy_tap') && [...worker.HD_EVENT_DETAILS.pro_buy_tap].sort().join() === PRO_BUY_TAP_DETAILS.map((d) => d.toLowerCase()).sort().join(),
    'the worker allows exactly the client pro_buy_tap details');
  const modal = readFileSync('src/components/ProUpsellModal.tsx', 'utf8');
  check(modal.includes("const wallFrom = upsellTrigger ?? upsellFeature ?? 'direct';") && modal.split('trackProBuyTap(wallFrom)').length === 3,
    'the wall sends pro_buy_tap from its two buy buttons, with the wall pro_wall_shown names');
}
// HD 12314: pro_shown_after_purchase, seconds from a completed purchase to Pro on screen, bucketed.
{
  const { PRO_SHOWN_DETAILS, PRO_SHOWN_PLATFORMS, PRO_SHOWN_BUCKETS, PRO_SHOWN_NEVER_MS, proShownBucket, trackProShownAfterPurchase } = mod;
  check(PRO_SHOWN_PLATFORMS.join() === 'android,web,ios' && PRO_SHOWN_BUCKETS.join() === 's0-2,s3-5,s6-10,s11-30,s31-120,s120plus,never', 'pro_shown platforms and buckets');
  check(PRO_SHOWN_DETAILS.length === 21 && PRO_SHOWN_DETAILS.every((d) => /^(android|web|ios):(s0-2|s3-5|s6-10|s11-30|s31-120|s120plus|never)$/.test(d)), 'pro_shown_after_purchase details are the 21 platform:bucket slugs');
  check(PRO_SHOWN_NEVER_MS === 120_000, 'never after 120 s');
  const cases = [[0, 's0-2'], [2999, 's0-2'], [3000, 's3-5'], [5999, 's3-5'], [6000, 's6-10'], [10_999, 's6-10'], [11_000, 's11-30'], [30_999, 's11-30'],
    [31_000, 's31-120'], [120_999, 's31-120'], [121_000, 's120plus'], [3_600_000, 's120plus'], [-5000, 's0-2'], [NaN, 's0-2'], [Infinity, 's0-2']];
  check(cases.every(([ms, b]) => proShownBucket(ms) === b), 'bucket edges: whole seconds 0-2, 3-5, 6-10, 11-30, 31-120, then 120plus; a negative or broken time is s0-2');
  check(PRO_SHOWN_DETAILS.every((d) => d === d.toLowerCase()), 'details survive the lowercase slug unchanged');
  sent.length = 0;
  trackEvent('pro_shown_after_purchase', 'android:7');
  trackEvent('pro_shown_after_purchase', '7432');
  trackEvent('pro_shown_after_purchase', 'android:s0-2:lifetime');
  trackEvent('pro_shown_after_purchase');
  trackProShownAfterPurchase('android', 4200); // the Android app sends nothing (EXEC, 24 Dec 2026: Data safety)
  trackProShownAfterPurchase('ios', 4200);
  trackProShownAfterPurchase('web', null);
  for (let i = 0; i < 3; i++) await flush();
  const got = sent.flatMap((r) => r.body.events).filter((e) => e.event === 'pro_shown_after_purchase');
  check(got.map((e) => e.detail).join() === 'ios:s3-5', 'pro_shown_after_purchase: only allowlisted slugs, never a raw time; once per app session');
  check(got.every((e) => Object.keys(e).sort().join() === 'detail,event'), 'a pro_shown_after_purchase event is only { event, detail }');
  const ev = readFileSync('src/lib/events.ts', 'utf8');
  check(/'pro_buy_tap' \| 'view_exploded' \| 'pro_shown_after_purchase' \| 'import_edits' \| 'session_time' \| 'import_step'\s*\| 'design_chat';/.test(ev) && /one of twenty-two fixed event names/.test(ev), 'twenty-two client event names');
  check(/trackEvent\('pro_shown_after_purchase', `\$\{platform\}:\$\{ms === null \? 'never' : proShownBucket\(ms\)\}`, \{ once: true \}\);/.test(ev), 'one pro_shown_after_purchase per app session');
  // The worker copy in this worktree accepts exactly these details.
  const ts = (await import('typescript')).default;
  const server = readFileSync('workers/design-sync/src/hd-events.ts', 'utf8');
  const wfile = join(dir, 'worker-hd-events-shown.mjs');
  writeFileSync(wfile, ts.transpileModule(server, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText);
  const worker = await import(pathToFileURL(wfile).href);
  check(worker.HD_EVENT_NAMES.size === 21 && worker.HD_EVENT_NAMES.has('pro_shown_after_purchase')
    && [...worker.HD_EVENT_DETAILS.pro_shown_after_purchase].sort().join() === [...PRO_SHOWN_DETAILS].sort().join(), 'the worker allows exactly the client pro_shown_after_purchase details');

  // src/lib/proShown.ts, each scenario on a fresh copy (one event per app session).
  const shownEntry = join(root, '.proshown-entry.tmp.ts');
  writeFileSync(shownEntry, `export * from '${rootImport}/src/lib/proShown.ts';\nexport { flush } from '${rootImport}/src/lib/events.ts';`);
  let copies = 0;
  const fresh = async () => {
    const o = join(dir, `proshown-${copies++}.mjs`);
    await build({ entryPoints: [shownEntry], bundle: true, format: 'esm', platform: 'node', outfile: o, logLevel: 'error',
      define: { 'import.meta.env.VITE_CLOUD_SYNC_URL': '"https://sync.example.test/"', __APP_VERSION__: '"1.23.0"' } });
    return import(pathToFileURL(o).href);
  };
  const realNow = Date.now;
  const realSetTimeout = globalThis.setTimeout;
  let clock = 1_000_000;
  let timers = [];
  const startWatch = (m, ...args) => {
    globalThis.setTimeout = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
    try { m.notePurchaseFinished(...args); } finally { globalThis.setTimeout = realSetTimeout; }
  };
  const run = async (scenario) => {
    const m = await fresh();
    timers = [];
    sent.length = 0;
    Date.now = () => clock;
    try { await scenario(m); } finally { Date.now = realNow; }
    for (let i = 0; i < 3; i++) await m.flush();
    return sent.flatMap((r) => r.body.events).filter((e) => e.event === 'pro_shown_after_purchase').map((e) => e.detail).join();
  };
  try {
    check(await run(async (m) => { check(m.proShownPlatform() === 'web', 'node (not native) is the web platform'); startWatch(m, false); clock += 4_000; m.noteProShown(); clock += 200_000; m.noteProShown(); timers.forEach((t) => t.fn()); }) === 'web:s3-5',
      'purchase done, Pro shows 4 s later: web:s3-5, once; the never timer then sends nothing');
    check(timers.length === 1 && timers[0].ms === 120_000, 'one never timer, at 120 s');
    check(await run(async (m) => { startWatch(m, false, 'ios'); clock += 120_000; timers.forEach((t) => t.fn()); m.noteProShown(); }) === 'ios:never',
      'Pro never shown in 120 s: ios:never at the timer, and a later flip sends nothing more');
    check(await run(async (m) => { m.noteProShown(); clock += 1000; m.noteProShown(); }) === '', 'an isPro flip with no completed purchase (startup cache, restore, promo code) sends nothing');
    check(await run(async (m) => { startWatch(m, true, 'ios'); clock += 5_000; m.noteProShown(); }) === 'ios:s0-2', 'Pro already on screen when the purchase reports complete (a resume found it first): s0-2');
    check(await run(async (m) => {
      startWatch(m, false, 'ios'); clock += 1_000; document.visibilityState = 'hidden'; m.noteProShown();
      clock += 11_000; document.visibilityState = 'visible'; listeners.visibilitychange?.();
    }) === 'ios:s11-30' && !listeners.visibilitychange, 'isPro flipped while the app was in the background: counted when it is back in view (12 s), listener removed');
    check(await run(async (m) => {
      startWatch(m, false, 'ios'); clock += 2_000; m.noteProShown(); startWatch(m, false, 'ios'); clock += 50_000; m.noteProShown(); timers.forEach((t) => t.fn());
    }) === 'ios:s0-2', 'a second purchase in the same session sends nothing more');
    check(await run(async (m) => { startWatch(m, false, 'android'); clock += 4_000; m.noteProShown(); }) === ''
      && await run(async (m) => { startWatch(m, false, 'android'); clock += 120_000; timers.forEach((t) => t.fn()); }) === '',
    'the Android app sends no pro_shown_after_purchase, shown or never');
  } finally {
    globalThis.setTimeout = realSetTimeout;
    document.visibilityState = 'visible';
    rmSync(shownEntry, { force: true });
  }

  // Wiring: the store starts the clock when the store reports the purchase, and every isPro flip ends it.
  const ps = readFileSync('src/store/proStore.ts', 'utf8');
  const pbody = ps.slice(ps.indexOf('purchase: async (planID, opts = {}) => {'), ps.indexOf('restore: async () => {'));
  check(/onPurchased: \(\) => notePurchaseFinished\(get\(\)\.isPro\),/.test(pbody), 'proStore.purchase hands the provider onPurchased');
  check(/if \(ok\) \{\s*(\/\/[^\n]*\s*)*notePurchaseFinished\(get\(\)\.isPro\);\s*(\/\/[^\n]*\s*)*const alreadyKnown = get\(\)\.isPro;\s*set\(\{ isPro: true/.test(pbody), 'a provider that resolved true without onPurchased still starts the clock, before isPro flips');
  check(/useProStore\.subscribe\(\(state, prev\) => \{\s*if \(state\.isPro && !prev\.isPro\) noteProShown\(\);\s*\}\);/.test(ps), 'every isPro false -> true flip reports Pro shown');
  check(ps.split('notePurchaseFinished(').length === 3 && ps.split('noteProShown(').length === 2, 'no other start or end');
  const pro = readFileSync('src/lib/pro.ts', 'utf8');
  check(pro.split('notePurchased(opts);').length === 6, 'five purchase-complete points call onPurchased: Play (sheet, timeout found it), web (paid), App Store (purchased, timeout found it)');
  check(/if \(!isCompletedProPurchase\(purchase\)\) return false;\s*notePurchased\(opts\);\s*await this\.verifyOwned\(\[purchase\]\);/.test(pro), 'Play: the clock starts at PURCHASED, before the server check');
  check(/if \(paid\) \{\s*notePurchased\(opts\);[^}]*this\.ownPaid\(buyer\);\s*else this\.accountPaid\(buyer\);/.test(pro), 'web: the clock starts with the paid step');
  check(/const transaction = result\.transaction;\s*notePurchased\(opts\);\s*await this\.verifyOwned\(\[transaction\]\);/.test(pro), 'App Store: the clock starts at purchased, before the server check');
  check(/function notePurchased\(opts: ProPurchaseOpts\): void \{\s*try \{ opts\.onPurchased\?\.\(\); \} catch/.test(pro), 'a throwing onPurchased cannot change how the purchase ends');
  const shownSrc = readFileSync('src/lib/proShown.ts', 'utf8');
  check(!/localStorage|Preferences|sessionStorage/.test(shownSrc), 'nothing is kept across launches, so a relaunch cannot send it again');
}

// landing_path on app_first_open (EXEC 21 Dec): the landing page's path only.
{
  const P = mod.landingPathOf;
  check(P('/upload-floor-plan-free/') === '/upload-floor-plan-free/' && P('/de/grundriss-erstellen/') === '/de/grundriss-erstellen/' && P('/app/') === '/app/' && P('/') === '/', 'a clean path is kept as it is');
  check(P('/floor-plans/?utm_source=chatgpt.com&gclid=abc') === '/floor-plans/' && P('/kitchen-planner/#faq') === '/kitchen-planner/' && P('/x/?a=1#b') === '/x/', 'query and hash are cut off');
  check(P('/app/index.html') === '/app/' && P('/Floor-Plans/') === '/floor-plans/' && P('//app//') === '/app/', 'index.html dropped, lowercased, double slashes folded');
  check(P('/' + 'a'.repeat(200)).length === 80 && mod.LANDING_PATH_MAX === 80, 'capped at 80 characters');
  check([undefined, null, 42, '', 'app/', 'https://homedesignerapp.com/app/', '/caf%C3%A9/', '/a b/', '/x.html', '/<script>/', '/\u00fc/'].every((v) => P(v) === undefined), 'junk (host, no leading slash, %-encoding, spaces, dots, markup, non-ASCII) is rejected');

  const now = 1_800_000_000_000;
  const own = 'homedesignerapp.com';
  const page = (search, pathname, referrer) => ({ search, pathname, referrer, ownHost: own });
  const rec = (fields, age = 1000) => JSON.stringify({ ...fields, t: now - age });
  const L = (raw, pg) => mod.firstOpenLandingPath(raw, pg, now);
  check(L(rec({ s: '', r: '', p: '/upload-floor-plan-free/' }), page('?utm_source=website&utm_campaign=hero', '/app/', 'https://homedesignerapp.com/upload-floor-plan-free/')) === '/upload-floor-plan-free/', 'the site landing path is sent for a site button open');
  check(L(rec({ s: 'utm_source=youtube', r: '', p: '/de/' }), page('', '/app/', 'https://homedesignerapp.com/de/')) === '/de/', 'a tagged site record sends its path');
  check(L(rec({ s: 'utm_source=youtube', r: '' }), page('', '/app/', 'https://homedesignerapp.com/')) === undefined, 'an old record without a path sends no landing_path');
  check(L(rec({ s: '', r: '', p: '/bad path/?x' }), page('', '/app/', 'https://homedesignerapp.com/')) === undefined, 'a junk stored path sends none');
  check(L(rec({ s: '', r: '', p: '/floor-plans/' }, 31 * 86_400_000), page('', '/app/', '')) === '/app/', 'a record older than 30 days is ignored: direct /app/ landing');
  check(L(null, page('', '/app/', '')) === '/app/' && L(null, page('', '/app/index.html', 'https://chatgpt.com/')) === '/app/', 'a direct or outside-referred /app/ landing sends /app/');
  check(L(rec({ s: '', r: '', p: '/floor-plans/' }), page('', '/app/', 'https://chatgpt.com/')) === '/app/', 'an outside source on the app link wins, with the app path (same winner as the detail)');
  check(L(rec({ s: '', r: '', p: '/floor-plans/' }), page('?utm_source=newsletter', '/app/', '')) === '/app/', 'an outside tag on the app link sends the app path');
  check(L(null, page('?utm_source=website', '/app/', 'https://homedesignerapp.com/floor-plans/')) === undefined, 'an app open from a site page with no record sends none');
  check(L('not json', page('', '/app/', '')) === '/app/', 'a broken record counts as none');

  sent.length = 0;
  trackEvent('app_first_open', 'ref:chatgpt.com', { landingPath: '/app/?plan=kl1#x' });
  trackEvent('export', 'png', { landingPath: '/app/' });
  trackEvent('app_first_open', undefined, { landingPath: 'https://evil.example/' });
  await flush();
  const evs = sent.flatMap((r) => r.body.events);
  check(evs.length === 3 && evs[0].event === 'app_first_open' && evs[0].detail === 'ref:chatgpt.com' && evs[0].landing_path === '/app/', 'app_first_open carries the cleaned landing_path');
  check(evs[1].event === 'export' && !('landing_path' in evs[1]), 'no other event carries landing_path');
  check(evs[2].event === 'app_first_open' && !('landing_path' in evs[2]), 'a junk landing path is not sent');
}
// HD 12314: pro_buy_tap, the web Buy / Continue tap on the Pro wall, by wall only.
{
  const { PRO_BUY_TAP_DETAILS, PRO_WALL_FROM, trackProBuyTap } = mod;
  check(PRO_BUY_TAP_DETAILS.join() === [...PRO_WALL_FROM, 'other'].join(), 'pro_buy_tap details are the walls and other');
  sent.length = 0;
  trackProBuyTap('projects:new');
  trackProBuyTap('projects:new');
  trackProBuyTap('catalog:item');
  trackProBuyTap('lifetime');
  trackEvent('pro_buy_tap', 'yearly');
  trackEvent('pro_buy_tap', 'projects:new:lifetime');
  trackEvent('pro_buy_tap');
  for (let i = 0; i < 3; i++) await flush();
  const taps = sent.flatMap((r) => r.body.events).filter((e) => e.event === 'pro_buy_tap');
  check(taps.map((e) => e.detail).join() === 'projects:new,projects:new,catalog:item,other', 'pro_buy_tap sends every tap with its wall, an unknown wall as other, and drops a plan or no detail');
  check(taps.every((e) => Object.keys(e).sort().join() === 'detail,event'), 'a pro_buy_tap event is only { event, detail }');
  const ev = readFileSync('src/lib/events.ts', 'utf8');
  check(/export function trackProBuyTap\(from: string\): void \{\s*if \(Capacitor\.isNativePlatform\(\)\) return;/.test(ev), 'trackProBuyTap is web only (Android has pro_wall_action buy_tap)');
  const ts = (await import('typescript')).default;
  const server = readFileSync('workers/design-sync/src/hd-events.ts', 'utf8');
  const wfile = join(dir, 'worker-hd-events-buytap.mjs');
  writeFileSync(wfile, ts.transpileModule(server, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText);
  const worker = await import(pathToFileURL(wfile).href);
  check(worker.HD_EVENT_NAMES.has('pro_buy_tap') && [...worker.HD_EVENT_DETAILS.pro_buy_tap].sort().join() === PRO_BUY_TAP_DETAILS.map((d) => d.toLowerCase()).sort().join(),
    'the worker allows exactly the client pro_buy_tap details');
  const modal = readFileSync('src/components/ProUpsellModal.tsx', 'utf8');
  check(modal.includes("const wallFrom = upsellTrigger ?? upsellFeature ?? 'direct';") && modal.split('trackProBuyTap(wallFrom)').length === 3,
    'the wall sends pro_buy_tap from its two buy buttons, with the wall pro_wall_shown names');
}
// Who visits the website and what they do there (27 Dec 2026): session_time
// and `auto` in the web app, and the site pages' own events.
{
  const ts = (await import('typescript')).default;
  const wfile = join(dir, 'worker-hd-events-visitors.mjs');
  writeFileSync(wfile, ts.transpileModule(readFileSync('workers/design-sync/src/hd-events.ts', 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText);
  const worker = await import(pathToFileURL(wfile).href);
  const ev = readFileSync('src/lib/events.ts', 'utf8');
  {
    // session_time: on-screen time in the web app, as it passes five steps.
    const { SESSION_TIME_DETAILS, SESSION_TIME_STEPS_S, startSessionClock } = mod;
    check(SESSION_TIME_DETAILS.join() === 's10,m1,m3,m10,m30' && SESSION_TIME_STEPS_S.join() === '10,60,180,600,1800', 'five steps: 10 seconds, 1, 3, 10 and 30 minutes');
    check(worker.HD_EVENT_NAMES.has('session_time') && [...worker.HD_EVENT_DETAILS.session_time].join() === SESSION_TIME_DETAILS.join(), 'the worker allows exactly the client session_time details');
    sent.length = 0;
    trackEvent('session_time', 'm1');
    trackEvent('session_time', 'm2');
    trackEvent('session_time', '5m');
    trackEvent('session_time');
    for (let i = 0; i < 3; i++) await flush();
    check(sent.flatMap((r) => r.body.events).map((e) => `${e.event}=${e.detail}`).join() === 'session_time=m1', 'only one of the five steps can be sent');
    // session_time travels alone and last. A server that does not know the name
    // (an older worker during a release, or after a rollback) refuses the whole
    // request it is in, and that must never cost another event.
    {
      const realFetch = globalThis.fetch;
      const got = [];
      globalThis.fetch = async (url, init) => {
        const body = JSON.parse(init.body);
        const status = body.events.some((e) => e.event === 'session_time') ? 400 : 202;
        got.push({ status, events: body.events.map((e) => `${e.event}=${e.detail}`).join() });
        return { status };
      };
      try {
        trackEvent('session_time', 's10');
        trackEvent('export', 'png');
        trackEvent('session_time', 'm1');
        trackEvent('export', 'png');
        for (let i = 0; i < 4; i++) await flush();
        check(got.length === 2 && got[0].status === 202 && got[0].events === 'export=png,export=png', 'the other events go first, in a request without session_time');
        check(got[1].status === 400 && got[1].events === 'session_time=s10,session_time=m1', 'session_time follows in a request of its own, so an older server can refuse only that');
        trackEvent('export', 'png');
        for (let i = 0; i < 2; i++) await flush();
        check(got.length === 3 && got[2].events === 'export=png', 'and the refused steps are not sent again');
      } finally {
        globalThis.fetch = realFetch;
      }
    }
    check(/export function startSessionClock\(\): void \{\s*try \{\s*if \(Capacitor\.isNativePlatform\(\) \|\| /.test(ev)
      && /if \(event === 'session_time' && \(Capacitor\.isNativePlatform\(\) \|\| !SESSION_TIME_DETAILS\.includes\(detail \?\? ''\)\)\) return;/.test(ev)
      && /window\.addEventListener\('online', \(\) => scheduleFlush\(500\)\);\s*startSessionClock\(\);/.test(ev),
      'session_time is web only, and initEvents starts the clock');

    // The clock, with time and the browser's ticks in the test's hands.
    const realNow = Date.now;
    let clock = 1_800_000_000_000;
    let tick = null; let every = 0; let cleared = 0;
    Date.now = () => clock;
    window.setInterval = (fn, ms) => { tick = fn; every = ms; return 7; };
    window.clearInterval = (id) => { if (id === 7) { cleared += 1; tick = null; } };
    const run = (seconds) => { for (let s = 0; s < seconds; s += 5) { clock += 5000; tick?.(); } };
    const steps = async () => {
      for (let i = 0; i < 3; i++) await flush();
      return sent.flatMap((r) => r.body.events).filter((e) => e.event === 'session_time').map((e) => e.detail).join();
    };
    try {
      sent.length = 0;
      document.visibilityState = 'visible';
      startSessionClock();
      check(typeof tick === 'function' && every === 5000, 'the clock ticks every 5 seconds');
      run(5);
      check((await steps()) === '', 'nothing before 10 seconds');
      run(5);
      check((await steps()) === 's10', '10 seconds on screen sends s10');
      // A hidden tab: the page's own visibility listener stops the count.
      document.visibilityState = 'hidden'; pageVisibility();
      clock += 20 * 60_000; tick(); tick();
      document.visibilityState = 'visible'; pageVisibility();
      run(45);
      check((await steps()) === 's10', 'twenty minutes in a hidden tab count for nothing (55 seconds on screen so far)');
      run(5);
      check((await steps()) === 's10,m1', 'one minute on screen sends m1');
      // A sleeping laptop: one tick an hour late counts as two ticks at most.
      clock += 3_600_000; tick();
      check((await steps()) === 's10,m1', 'a gap between two ticks is not time spent (70 seconds so far)');
      run(110);
      check((await steps()) === 's10,m1,m3', 'three minutes sends m3');
      run(420);
      check((await steps()) === 's10,m1,m3,m10', 'ten minutes sends m10');
      run(1195);
      check((await steps()) === 's10,m1,m3,m10' && cleared === 0, 'not yet thirty minutes');
      run(5);
      check((await steps()) === 's10,m1,m3,m10,m30' && cleared === 1 && tick === null, 'thirty minutes sends m30 and stops the clock');
      startSessionClock();
      check(tick === null, 'the clock does not start again in the same page load');
      check(sent.flatMap((r) => r.body.events).filter((e) => e.event === 'session_time').every((e) => Object.keys(e).sort().join() === 'detail,event'), 'a session_time event is only { event, detail }');
    } finally {
      Date.now = realNow;
      delete window.setInterval;
      delete window.clearInterval;
      document.visibilityState = 'visible';
    }
  }
  {
    // `auto`: an automated browser says so, and nothing else changes.
    const real = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    const browser = (webdriver) => Object.defineProperty(globalThis, 'navigator', { value: { webdriver, userAgent: 'x' }, configurable: true, writable: true });
    try {
      browser(true);
      sent.length = 0;
      trackEvent('export', 'png');
      await flush();
      check(sent.length === 1 && sent[0].body.auto === true && Object.keys(sent[0].body).sort().join() === 'app_version,auto,events,install,source', 'an automated browser adds auto: true to its batch');
      for (const webdriver of [false, undefined, 'true', 1]) {
        browser(webdriver);
        sent.length = 0;
        trackEvent('export', 'png');
        await flush();
        check(sent.length === 1 && Object.keys(sent[0].body).sort().join() === 'app_version,events,install,source', `any other browser (webdriver ${String(webdriver)}) sends the four fields it always sent`);
      }
      // `pad`: an iPad that presents itself as a Mac says it is a tablet.
      const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15';
      for (const [name, userAgent, maxTouchPoints, pad] of [['an iPad as a Mac', MAC, 5, true], ['a Mac', MAC, 0, false], ['a Mac that says nothing', MAC, undefined, false],
        ['an iPhone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1', 5, false],
        ['a Windows touch screen', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', 10, false]]) {
        Object.defineProperty(globalThis, 'navigator', { value: { webdriver: false, userAgent, maxTouchPoints }, configurable: true, writable: true });
        sent.length = 0;
        trackEvent('export', 'png');
        await flush();
        check(sent.length === 1 && Object.keys(sent[0].body).sort().join() === (pad ? 'app_version,events,install,pad,source' : 'app_version,events,install,source') && (!pad || sent[0].body.pad === true), `${name} ${pad ? 'says it is a tablet' : 'sends no pad'}`);
      }
    } finally {
      if (real) Object.defineProperty(globalThis, 'navigator', real); else delete globalThis.navigator;
    }
    check(/function padHint\(\): boolean \{\s*try \{\s*return !Capacitor\.isNativePlatform\(\) && /.test(ev), 'the Android and iPhone apps never send pad');
    check(/return !Capacitor\.isNativePlatform\(\) && typeof navigator !== 'undefined' && navigator\.webdriver === true;/.test(ev), 'the Android and iPhone apps never send it');
  }
  {
    // The site pages' own events (site/assets/site-menu.js), run as a browser would.
    const vm = await import('node:vm');
    const raw = readFileSync('site/assets/site-menu.js', 'utf8');
    const PLACEHOLDER = '__HD_SYNC_URL__';
    check(raw.split(PLACEHOLDER).length === 2 && readFileSync('scripts/assemble-web.mjs', 'utf8').includes(`const SYNC_PLACEHOLDER = '${PLACEHOLDER}';`), 'the site script has one placeholder, which the site build fills in');
    const filled = raw.replaceAll(PLACEHOLDER, 'https://sync.example.test');
    const own = 'homedesignerapp.com';
    const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
    const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
    const page = ({ code = filled, href = `https://${own}/`, referrer = '', webdriver = false, ua = CHROME, stored = {}, storage = true, beacon = true, prerendering = false, crypto = globalThis.crypto, clock = null, touch = 0, visibility = 'visible' } = {}) => {
      const url = new URL(href);
      const data = new Map(Object.entries(stored));
      const beacons = []; const fetches = []; const handlers = {}; const timers = []; const cleared = [];
      const localStorage = storage
        ? { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => { data.set(k, String(v)); } }
        : { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
      const navigator = { webdriver, userAgent: ua, maxTouchPoints: touch };
      if (beacon !== null) navigator.sendBeacon = (to, body) => { if (beacon) beacons.push({ url: to, body }); return beacon; };
      const document = { referrer, prerendering, visibilityState: visibility, querySelector: () => null, addEventListener: (name, f, o) => { handlers[name] = { f, o }; } };
      const window = {
        location: { hostname: url.hostname, pathname: url.pathname, search: url.search, href: url.href }, navigator, localStorage, URLSearchParams, crypto,
        fetch: (to, init) => { fetches.push({ url: to, init }); return Promise.resolve({ status: 202 }); },
        setInterval: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
        clearInterval: (id) => { cleared.push(id); },
      };
      const sandbox = { window, document, URL, URLSearchParams };
      if (clock) sandbox.Date = { now: () => clock.t };
      let error = null;
      try { vm.runInNewContext(code, sandbox); } catch (e) { error = e; }
      const bodies = () => [...beacons.map((b) => b.body), ...fetches.map((f) => f.init.body)].map((b) => JSON.parse(b));
      const events = () => bodies().map((b) => b.events[0]);
      const click = (to) => handlers.click.f({ target: { closest: (selector) => (selector === 'a[href]' && to ? { href: to } : null) } });
      return { data, beacons, fetches, handlers, timers, cleared, bodies, events, click, error, document };
    };

    // A first visit that another site sent.
    let p = page({ href: `https://${own}/upload-floor-plan-free/`, referrer: 'https://chatgpt.com/' });
    let got = p.bodies();
    check(p.error === null && p.beacons.length === 1 && p.fetches.length === 0 && p.beacons[0].url === 'https://sync.example.test/v1/events' && typeof p.beacons[0].body === 'string', 'a page view is sent once, as a plain-text beacon to the events server');
    check(got.length === 1 && Object.keys(got[0]).sort().join() === 'events,install,source' && got[0].source === worker.HD_SITE_SOURCE && V4.test(got[0].install) && !p.data.has('homedesigner.install.v1'), 'with a random number made for this page view, which is kept nowhere');
    check(JSON.stringify(got[0].events) === '[{"event":"site_view","detail":"ref:chatgpt.com","landing_path":"/upload-floor-plan-free/"}]', "and only the page's path and the other site's host");
    check(!p.data.has('homedesigner.firstOpen.v1') && p.data.has('homedesigner.landing.v1'), 'the app still sees its own first open, and the arrival record is written as before');
    const mine = '3f2b8c1e-5a47-4d9b-8e21-0c6f7a9d1b34';
    p = page({ stored: { 'homedesigner.install.v1': mine } });
    check(V4.test(p.bodies()[0].install) && p.bodies()[0].install !== mine && p.data.get('homedesigner.install.v1') === mine, "a site page never sends the web app's id, and leaves it alone");
    check(page().bodies()[0].install !== page().bodies()[0].install, 'two page views have nothing in common');
    p = page({ crypto: { getRandomValues: (a) => globalThis.crypto.getRandomValues(a) } });
    check(p.error === null && V4.test(p.bodies()[0].install), 'an older browser still gets a proper random number');
    p = page({ storage: false });
    check(p.error === null && p.bodies().length === 1 && V4.test(p.bodies()[0].install), 'a browser that refuses storage is counted too: nothing is stored');
    // The switch that would keep an id in the browser is off. Switched on, a
    // page uses the web app's own id and says so.
    check(raw.split('const KEEP_ID = false;').length === 2 && !raw.includes('KEEP_ID = true'), 'the site script ships with no stored id');
    const keeping = filled.replace('const KEEP_ID = false;', 'const KEEP_ID = true;');
    p = page({ code: keeping });
    check(Object.keys(p.bodies()[0]).sort().join() === 'events,install,kept,source' && p.bodies()[0].kept === true && V4.test(p.bodies()[0].install)
      && p.data.get('homedesigner.install.v1') === p.bodies()[0].install, "switched on, a page makes the web app's id and says it is a kept one");
    p = page({ code: keeping, stored: { 'homedesigner.install.v1': mine } });
    check(p.bodies()[0].install === mine && p.bodies()[0].kept === true, 'and uses the one the browser has');
    p = page({ code: keeping, storage: false });
    check(p.error === null && p.bodies().length === 0 && p.timers.length === 0, 'and sends nothing where storage is refused');

    // Where from: named as the app names a first open.
    for (const [search, referrer] of [
      ['?utm_source=chatgpt.com', ''], ['?utm_source=reddit&utm_campaign=j6', 'https://www.reddit.com/r/x/'], ['?gclid=Cj0KCQiA_test-123', ''],
      ['?gbraid=0AAA&utm_campaign=Wrong Wall US', ''], ['?utm_source=google&utm_medium=organic', 'https://www.google.com/'], ['?ref=G2', ''],
      ['?utm_source=youtube&ref=g2', ''], ['', 'https://www.bing.com/search?q=x'], ['', 'https://duckduckgo.com/'], ['?utm_source=(not set)', 'https://t.co/abc'],
      ['?utm_source=Bad Value!&utm_campaign=x y', ''], ['?utm_source=!!!', 'https://www.google.com/'], [`?utm_source=${'a'.repeat(200)}`, ''],
    ]) {
      p = page({ href: `https://${own}/floor-plans/${search}`, referrer });
      const detail = p.events()[0].detail;
      check(detail === mod.webLanding(search, referrer, own) && worker.HD_SITE_EVENT_DETAILS.site_view.test(detail), `the site names a source as the app does: ${(search || referrer).slice(0, 40)} -> ${detail}`);
    }
    p = page({ href: `https://${own}/floor-plans/` });
    check(p.events()[0].detail === 'direct' && mod.webLanding('', '', own) === undefined, 'no tag and no other site is "direct"');
    p = page({ href: `https://www.${own}/de/`, referrer: `https://${own}/` });
    check(p.events()[0].detail === 'in' && p.events()[0].landing_path === '/de/', 'a move from one of our pages to another is "in"');
    p = page({ href: `https://${own}/?gclid=Cj0KCQiA_test-123&utm_campaign=Promo&email=a@b.co` });
    check(p.events()[0].detail === 'google-ads:promo' && !/Cj0K|a@b\.co|\?|=/.test(JSON.stringify(p.bodies())), 'a click id or anything else in the address is never sent');
    p = page({ href: `https://${own}/Upload-Floor-Plan-Free/index.html` });
    check(p.events()[0].landing_path === '/upload-floor-plan-free/', 'the path is cleaned as the app cleans it');
    p = page({ href: `https://${own}/x.html` });
    check(p.events().length === 1 && !('landing_path' in p.events()[0]), 'a path the server would refuse is left out');

    // Who is not counted.
    const silent = (options, label) => {
      const q = page(options);
      check(q.error === null && q.beacons.length === 0 && q.fetches.length === 0 && q.timers.length === 0 && !q.data.has('homedesigner.install.v1'), label);
    };
    silent({ code: raw }, 'the unbuilt script (placeholder not filled in) sends nothing');
    silent({ code: raw.replaceAll(PLACEHOLDER, '') }, 'a build without a server address sends nothing');
    silent({ code: raw.replaceAll(PLACEHOLDER, 'http://sync.example.test') }, 'an address that is not https sends nothing');
    silent({ href: 'https://homedesigner.pages.dev/' }, 'a copy of the site on another host sends nothing');
    silent({ href: 'http://localhost:4173/' }, 'a local preview sends nothing');
    silent({ webdriver: true }, 'an automated browser sends nothing');
    silent({ ua: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' }, 'a crawler sends nothing');
    silent({ ua: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36' }, 'a headless browser sends nothing');
    silent({ ua: 'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.69 Mobile Safari/537.36 (compatible; GoogleOther)' }, "Google's other crawler sends nothing");

    // How it is sent.
    p = page({ beacon: false });
    check(p.beacons.length === 0 && p.fetches.length === 1 && p.fetches[0].url === 'https://sync.example.test/v1/events' && p.fetches[0].init.method === 'POST'
      && p.fetches[0].init.keepalive === true && Object.keys(p.fetches[0].init).sort().join() === 'body,keepalive,method' && p.events()[0].event === 'site_view',
      'when the beacon is refused the same body goes by fetch, with no headers (so no preflight)');
    p = page({ beacon: null });
    check(p.fetches.length === 1 && p.events()[0].event === 'site_view', 'and so it does in a browser without beacons');
    p = page({ prerendering: true });
    check(p.bodies().length === 0 && p.timers.length === 0 && typeof p.handlers.prerenderingchange?.f === 'function', 'a page loaded ahead of time is not counted yet');
    p.handlers.prerenderingchange.f();
    check(p.bodies().length === 1 && p.timers.length === 1, 'it is counted when it is shown');
    p = page({ visibility: 'hidden' });
    check(p.error === null && p.bodies().length === 0 && p.timers.length === 0 && p.handlers.visibilitychange?.o?.once === true, 'a page loaded in a background tab, or ahead of time by Safari, is not counted yet');
    p.document.visibilityState = 'visible'; p.handlers.visibilitychange.f();
    check(p.bodies().length === 1 && p.events()[0].event === 'site_view' && p.timers.length === 1, 'it is counted when it is first on screen');
    p = page({ prerendering: true, visibility: 'hidden' });
    p.handlers.prerenderingchange.f();
    check(p.bodies().length === 0 && p.timers.length === 0 && typeof p.handlers.visibilitychange?.f === 'function', 'a page loaded ahead of time and then opened in a hidden tab still waits');
    // An iPad presents itself as a Mac; a Mac has no touch screen.
    const MAC_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15';
    p = page({ ua: MAC_UA, touch: 5 });
    check(p.bodies()[0].pad === true && Object.keys(p.bodies()[0]).sort().join() === 'events,install,pad,source', 'an iPad that presents itself as a Mac says it is a tablet');
    check(!('pad' in page({ ua: MAC_UA, touch: 0 }).bodies()[0]) && !('pad' in page({ ua: CHROME, touch: 10 }).bodies()[0]) && !('pad' in page({ ua: MAC_UA, touch: undefined }).bodies()[0]), 'a Mac, or a touch screen on any other system, does not');

    // Taps on the buttons that lead on.
    p = page({ href: `https://${own}/upload-floor-plan-free/` });
    check(p.handlers.click.o === true, 'taps are read before the page handles them');
    const taps = [
      [`https://${own}/app/?utm_source=seo&utm_campaign=upload-free&start=import`, 'app:seo:upload-free'],
      [`https://${own}/app/`, 'app'],
      [`https://www.${own}/app/?plan=fp3bedhouse13x9&utm_source=website&utm_campaign=home-example`, 'app:website:home-example'],
      [`https://${own}/app/index.html?utm_source=seo`, 'app:seo'],
      [`https://${own}/app/?utm_campaign=${'c'.repeat(90)}`, `app:${'c'.repeat(60)}`],
      ['https://play.google.com/store/apps/details?id=com.homedesigner.app&referrer=utm_source%3Dwebsite', 'play'],
      ['https://apps.apple.com/app/home-designer-floor-plans-3d/id6845379900', 'appstore'],
      [`https://${own}/buy/`, 'buy'],
      [`https://${own}/app/?buy=pro`, 'pay'],
      [`https://www.${own}/app/index.html?buy=pro&utm_source=website&utm_campaign=buy-page`, 'pay'],
      [`https://${own}/app/?buy=later&utm_source=website`, 'app:website'],
    ];
    for (const [to] of taps) p.click(to);
    for (const to of [`https://${own}/floor-plans/`, `https://${own}/app/model-studio/`, `https://${own}/community/`, 'https://www.youtube.com/watch?v=x', 'https://evil.example/app/', 'https://evil.example/buy/', 'mailto:x@example.com', null]) p.click(to);
    got = p.events().slice(1);
    check(got.map((e) => e.detail).join() === taps.map((t) => t[1]).join(), 'a tap on an app, store, buy or checkout link sends which kind, and any other link nothing');
    check(got.every((e) => e.event === 'site_cta' && e.landing_path === '/upload-floor-plan-free/' && worker.HD_SITE_EVENT_DETAILS.site_cta.test(e.detail) && Object.keys(e).sort().join() === 'detail,event,landing_path'), 'each with the page it was on, in a form the server takes');
    check(!/fp3bedhouse|http|start=|import/.test(JSON.stringify(got)), 'never the address that was tapped');

    // Time on the page.
    const clock = { t: 1_800_000_000_000 };
    p = page({ href: `https://${own}/room-planner/`, clock });
    check(p.timers.length === 1 && p.timers[0].ms === 5000 && typeof p.handlers.visibilitychange?.f === 'function', 'the page counts its time on screen every 5 seconds');
    const run = (seconds) => { for (let s = 0; s < seconds; s += 5) { clock.t += 5000; p.timers[0].fn(); } };
    const stays = () => p.events().filter((e) => e.event === 'site_stay').map((e) => e.detail).join();
    run(5);
    check(stays() === '', 'nothing before 10 seconds');
    run(5);
    check(stays() === 's10', '10 seconds on screen sends s10');
    p.document.visibilityState = 'hidden'; p.handlers.visibilitychange.f();
    clock.t += 600_000; p.timers[0].fn();
    p.document.visibilityState = 'visible'; p.handlers.visibilitychange.f();
    run(15);
    check(stays() === 's10', 'ten minutes in a hidden tab count for nothing (25 seconds so far)');
    run(5);
    check(stays() === 's10,s30', '30 seconds sends s30');
    clock.t += 3_600_000; p.timers[0].fn();
    check(stays() === 's10,s30', 'a gap between two ticks is not time on the page (40 seconds so far)');
    run(20);
    check(stays() === 's10,s30,m1', 'one minute sends m1');
    run(115);
    check(stays() === 's10,s30,m1' && p.cleared.length === 0, 'not yet three minutes');
    run(5);
    check(stays() === 's10,s30,m1,m3' && p.cleared.length === 1, 'three minutes is the last step, and the counting stops');
    run(600);
    check(stays() === 's10,s30,m1,m3' && p.events().filter((e) => e.event === 'site_view').length === 1, 'nothing more is sent however long the page stays open');
    check(p.events().filter((e) => e.event === 'site_stay').every((e) => e.landing_path === '/room-planner/' && worker.HD_SITE_EVENT_DETAILS.site_stay.test(e.detail)), 'each step carries the page, in a form the server takes');
    check(new Set(p.bodies().map((b) => b.install)).size === 1, "one page view's events share its random number");
    // A hidden page that is closed: the time up to then is still reported.
    const clock2 = { t: 1_800_000_000_000 };
    p = page({ href: `https://${own}/kitchen-planner/`, clock: clock2 });
    clock2.t += 9000;
    p.document.visibilityState = 'hidden'; p.handlers.visibilitychange.f();
    check(p.events().length === 1, 'a visitor who leaves after 9 seconds sent only the page view');
    p = page({ href: `https://${own}/kitchen-planner/`, clock: clock2 });
    clock2.t += 5000; p.timers[0].fn(); clock2.t += 5000;
    p.document.visibilityState = 'hidden'; p.handlers.visibilitychange.f();
    check(p.events().map((e) => e.event).join() === 'site_view,site_stay', 'one who leaves at 10 seconds is counted as having stayed that long');
  }
}
console.log(`events: ${checks} checks passed`);
