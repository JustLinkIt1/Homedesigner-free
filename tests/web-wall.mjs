// Signed-out web Pro wall (W1) and the pro_checkout funnel event (E1).
//
//   * a signed-out web visitor sees real prices when the public catalogue loads,
//     and today's plain sign-in button when it does not;
//   * the anonymous catalogue id can never reach the purchase SDK: only a
//     `google:<sub>` id, or the browser's own `web:<32 hex>` purchase id, can buy;
//   * pay first (27 Dec 2026): Continue opens checkout at once with no account,
//     Pro is on in that browser, and signing in afterwards ties the purchase to
//     the account. A payment is never lost to a closed tab, an SDK error or a
//     late booking, and never taken twice for the same browser. Only the
//     signed-out wall's Continue sells without an account, and only the
//     one-time plan;
//   * sign-in first, as before, where Pro was on in the browser already:
//     Continue -> Google sign-in -> checkout for the chosen plan, with the plan
//     kept when sign-in fails, and no checkout for an account that owns Pro;
//   * pro_checkout carries one of fifteen stage strings and nothing else.
//
// No real checkout is ever opened: the purchase SDK is replaced by a stub, and
// RevenueCat's customer read and our own link route are faked.
//
//   node tests/web-wall.mjs
import assert from 'node:assert/strict';
import { removeAtExit } from './temp-dir.mjs';
import { writeFileSync, mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import { build } from 'esbuild';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const rootImport = root.replaceAll('\\', '/');
const dir = mkdtempSync(join(tmpdir(), 'hdwebwall-'));
removeAtExit(dir);
const entry = join(root, '.web-wall-entry.tmp.ts');
writeFileSync(entry, `
export { useProStore } from '${rootImport}/src/store/proStore.ts';
export { useAuthStore } from '${rootImport}/src/store/authStore.ts';
export { setProProvider, WebRevenueCatProvider, isGoogleCustomerId, webPlansFromCatalogue, loadSignedOutWebPlans, subscriberHasPro, loadWebPurchasePro, LATE_PAYMENT_CHECKS_MS } from '${rootImport}/src/lib/pro.ts';
export { browserClearsSiteData } from '${rootImport}/src/lib/platform.ts';
export { wallPlans, entryPriceLabel, isSignedOutPlanWall, continueWithPlan, signInFromWall, resumeCheckout, reloadIfReturnedFromSignIn, canPayFirst, proInThisBrowserOnly, remindToKeepPro, ownPurchaseFound } from '${rootImport}/src/lib/webCheckout.ts';
export { tryCheckoutAgain } from '${rootImport}/src/lib/checkoutNote.ts';
export { WEB_PURCHASE_KEY, readWebPurchase, ensureWebPurchaseId, isWebPurchaseId, canKeepWebPurchase } from '${rootImport}/src/lib/webPurchase.ts';
export { PRO_SEEN_KEY } from '${rootImport}/src/lib/proSeen.ts';
export { useConfirm, useToasts } from '${rootImport}/src/lib/ui.ts';
export { SUPPORT_EMAIL } from '${rootImport}/src/lib/appInfo.ts';
export { finishStrandedGooglePopup } from '${rootImport}/src/lib/googleAuth.ts';
export { flush, trackEvent, PRO_CHECKOUT_STAGES } from '${rootImport}/src/lib/events.ts';
`);

// A stand-in for @revenuecat/purchases-js. It records every customer id it is
// configured with and every purchase, and never opens anything.
const sdkStub = `
const rc = globalThis.__rc;
const pkg = (id, price) => ({ identifier: id, webBillingProduct: { price: { formattedPrice: price, amountMicros: 1, currency: 'EUR' } } });
export class Purchases {
  constructor(id) { this.id = id; }
  static configure({ appUserId }) { rc.configs.push(appUserId); return new Purchases(appUserId); }
  getAppUserId() { return this.id; }
  async changeUser(id) { rc.configs.push(id); this.id = id; }
  async setAttributes() {}
  async getCustomerInfo() {
    rc.infos++;
    // The answer can be slow, and says what is true when it arrives.
    if (rc.infoDelay) await new Promise((r) => setTimeout(r, rc.infoDelay));
    return { entitlements: { active: rc.owned ? { Pro: {} } : {} } };
  }
  async getOfferings() {
    // Something else happens while the offer loads (a sign-in lands, say).
    if (rc.onOfferings) { const run = rc.onOfferings; rc.onOfferings = null; await run(this); }
    return { current: { monthly: pkg('m', '€4.99'), annual: pkg('a', '€29.99'), lifetime: pkg('l', '€69.99') }, all: {} };
  }
  async purchase({ rcPackage, skipSuccessPage, customerEmail }) {
    rc.purchases.push({ user: this.id, pkg: rcPackage.identifier, skip: skipSuccessPage === true, email: customerEmail ?? null });
    if (rc.next === 'fail') throw new Error('Checkout could not be opened');
    if (rc.next === 'cancel') throw Object.assign(new Error('The user cancelled the purchase'), { errorCode: 1 });
    // The card was charged: RevenueCat has the purchase from here on.
    if (this.id.startsWith('web:')) rc.webOwned.add(this.id); else rc.owned = true;
    // ...and the SDK can still report a failure (it stops waiting) or a cancel
    // (Back on its last page).
    if (rc.next === 'paid-then-fail') throw new Error('Unknown error');
    if (rc.next === 'paid-then-cancel') throw Object.assign(new Error('The user cancelled the purchase'), { errorCode: 1 });
    return { customerInfo: { entitlements: { active: { Pro: {} } } } };
  }
}
`;

// owned: the signed-in account's own Pro. webOwned: browser purchase ids that
// RevenueCat says own Pro. asked / links: every customer read and link call.
// down: RevenueCat's customer read fails. link: how our link route answers.
// infos: how often the SDK was asked about the signed-in customer; infoDelay: how slowly it answers (ms).
globalThis.__rc = { configs: [], purchases: [], owned: false, next: 'pay', webOwned: new Set(), asked: [], links: [], down: false, link: 'ok', infos: 0, infoDelay: 0 };
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: (k) => { store.delete(k); },
};
globalThis.window = globalThis;
globalThis.location = { search: '' };
globalThis.addEventListener = () => {};
globalThis.document = { visibilityState: 'visible', documentElement: { lang: 'en' }, addEventListener: () => {} };

// RevenueCat public catalogue fixture + the events endpoint.
const offeringsBody = {
  current_offering_id: 'default',
  offerings: [{
    identifier: 'default',
    packages: [
      { identifier: '$rc_monthly', platform_product_identifier: 'prod_m' },
      { identifier: '$rc_annual', platform_product_identifier: 'prod_y' },
      { identifier: '$rc_six_month', platform_product_identifier: 'prod_6' },
      { identifier: '$rc_lifetime', platform_product_identifier: 'prod_l' },
    ],
  }],
};
const productBodies = {
  prod_m: { product_details: [{ current_price: { amount_micros: 4_990_000, currency: 'EUR' } }] },
  prod_y: { product_details: [{ default_purchase_option_id: 'o', purchase_options: { o: { base_price: { amount_micros: 29_990_000, currency: 'EUR' } } } }] },
  prod_l: { product_details: [{ current_price: { amount_micros: 69_990_000, currency: 'EUR' } }] },
};
const fetched = [];
const sentBodies = [];
/** Every address asked for, events included: the purchase id must be in none but RevenueCat's customer read. */
const everyUrl = [];
/** Every event body ever sent, as text. */
const everyEventText = [];
let catalogueDown = false;
const WEB_CUSTOMER = /^https:\/\/api\.revenuecat\.com\/v1\/subscribers\/(web%3A[0-9a-f]{32})$/;
globalThis.fetch = async (url, init = {}) => {
  url = String(url);
  everyUrl.push(url);
  if (url.includes('/v1/events')) { sentBodies.push(JSON.parse(init.body)); everyEventText.push(String(init.body)); return { status: 202, ok: true, json: async () => ({}) }; }
  const rc = globalThis.__rc;
  // RevenueCat's public customer record for a browser's own purchase id.
  const own = url.match(WEB_CUSTOMER);
  if (own) {
    const id = decodeURIComponent(own[1]);
    rc.asked.push({ id, method: init.method ?? 'GET', headers: init.headers });
    if (rc.down) throw new TypeError('offline');
    const pro = rc.webOwned.has(id);
    return { ok: true, status: pro ? 200 : 201, json: async () => ({
      request_date_ms: Date.now(),
      subscriber: {
        original_app_user_id: id,
        entitlements: pro ? { Pro: { expires_date: null, product_identifier: 'prod_l', purchase_date: '2026-12-27T00:00:00Z' } } : {},
        non_subscriptions: pro ? { prod_l: [{ id: 'n1', purchase_date: '2026-12-27T00:00:00Z', store: 'rc_billing' }] } : {},
        subscriptions: {},
      },
    }) };
  }
  // Our own server: the signed-in account claims the browser's purchase.
  if (url === 'https://sync.example.test/v1/web/link') {
    const body = JSON.parse(init.body);
    rc.links.push({ id: body.customerId, method: init.method, auth: init.headers?.Authorization });
    if (rc.link === 'down') throw new TypeError('offline');
    if (rc.link === 'taken') return { ok: false, status: 409, json: async () => ({ error: 'This purchase is linked to another account.' }) };
    if (rc.link === 'error') return { ok: false, status: 502, json: async () => ({ error: 'Entitlement lookup failed' }) };
    const linked = rc.webOwned.has(body.customerId);
    return { ok: true, status: 200, json: async () => ({ linked, hadPro: linked && rc.link === 'hadPro' }) };
  }
  fetched.push({ url, method: init.method ?? 'GET', headers: init.headers });
  if (catalogueDown) throw new TypeError('offline');
  if (url.includes('/offerings')) return { ok: true, status: 200, json: async () => offeringsBody };
  const id = new URL(url).searchParams.get('id');
  return productBodies[id]
    ? { ok: true, status: 200, json: async () => productBodies[id] }
    : { ok: false, status: 404, json: async () => ({}) };
};

let mod;
try {
  await build({
    entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: join(dir, 'bundle.mjs'),
    define: {
      'import.meta.env': JSON.stringify({
        BASE_URL: '/', DEV: false, PROD: true,
        VITE_REVENUECAT_WEB_KEY: 'rcb_test_key', VITE_CLOUD_SYNC_URL: 'https://sync.example.test',
      }),
      __APP_VERSION__: '"1.22.63"',
    },
    plugins: [{
      // The cloud entitlement read needs a real Google token; with none, the cloud says "not Pro".
      name: 'cloud-entitlement-stub',
      setup(b) {
        b.onLoad({ filter: /[\\/]cloudSync\.ts$/ }, (args) => ({
          contents: readFileSync(args.path, 'utf8').replace(
            'export async function getCloudProEntitlement(): Promise<boolean> {',
            'export async function getCloudProEntitlement(): Promise<boolean> { if (globalThis.__rc) return false;')
            // The link call sends the Google token; here it is a fixed test word.
            .replace("import { getGoogleIdToken } from './googleAuth';", "const getGoogleIdToken = async (): Promise<string> => 'test-token';"),
          loader: 'ts',
        }));
      },
    }, {
      name: 'rc-stub',
      setup(b) {
        b.onResolve({ filter: /^@revenuecat\/purchases-js$/ }, () => ({ path: 'rc-stub', namespace: 'rc-stub' }));
        b.onLoad({ filter: /.*/, namespace: 'rc-stub' }, () => ({ contents: sdkStub, loader: 'js' }));
      },
    }],
  });
  mod = await import(pathToFileURL(join(dir, 'bundle.mjs')).href);
} finally {
  rmSync(entry, { force: true });
}
const {
  useProStore, useAuthStore, setProProvider, WebRevenueCatProvider, isGoogleCustomerId, webPlansFromCatalogue,
  loadSignedOutWebPlans, wallPlans, entryPriceLabel, isSignedOutPlanWall, continueWithPlan, signInFromWall, tryCheckoutAgain, resumeCheckout, reloadIfReturnedFromSignIn, finishStrandedGooglePopup, flush, trackEvent, PRO_CHECKOUT_STAGES,
  subscriberHasPro, loadWebPurchasePro, canPayFirst, proInThisBrowserOnly, remindToKeepPro, ownPurchaseFound, LATE_PAYMENT_CHECKS_MS, browserClearsSiteData,
  WEB_PURCHASE_KEY, readWebPurchase, ensureWebPurchaseId, isWebPurchaseId, canKeepWebPurchase, PRO_SEEN_KEY, useConfirm, useToasts, SUPPORT_EMAIL,
} = mod;
const WEB_ID = /^web:[0-9a-f]{32}$/;
// No look-out for a late payment unless a case below sets its own short times:
// the real ones (5 to 90 seconds) would fire into later cases.
LATE_PAYMENT_CHECKS_MS.length = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Pretend to be another browser (platform.ts reads navigator). */
const realNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
const browser = (userAgent, maxTouchPoints = 0) => Object.defineProperty(globalThis, 'navigator', { value: { userAgent, maxTouchPoints }, configurable: true, writable: true });
const ownBrowser = () => { if (realNavigator) Object.defineProperty(globalThis, 'navigator', realNavigator); else delete globalThis.navigator; };
const UA = {
  safariMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
  chromeMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  chromeWin: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  edgeWin: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  firefoxWin: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
  firefoxMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0',
  operaWin: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 OPR/115.0.0.0',
  safariPhone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
  chromePhone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  firefoxPad: 'Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15',
  // A page opened inside another iPhone app: no "Safari" in its name at all.
  inAppPhone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/450.0.0.38.108]',
  inAppPad: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
  chromeAndroid: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  samsung: 'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36',
  firefoxAndroid: 'Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0',
  oldAndroid: 'Mozilla/5.0 (Linux; U; Android 4.0.3; en-us) AppleWebKit/534.30 (KHTML, like Gecko) Version/4.0 Mobile Safari/534.30',
};
/** A browser that has never bought here and never had Pro: no purchase id, no "Pro was here" note. */
const freshBrowser = () => {
  const rc = globalThis.__rc;
  store.delete(WEB_PURCHASE_KEY); store.delete(PRO_SEEN_KEY);
  rc.webOwned.clear(); rc.asked.length = 0; rc.links.length = 0; rc.down = false; rc.link = 'ok';
  useConfirm.setState({ req: null }); useToasts.setState({ toasts: [] });
};
/** Pro was on in this browser before (proSeen.ts): the wall then signs in first, as it always did. */
const hadProBefore = () => { freshBrowser(); store.set(PRO_SEEN_KEY, '1'); };

let failures = 0;
const check = (label, ok, detail = '') => {
  if (ok) { console.log(`  ok   ${label}`); return; }
  failures++;
  console.log(`  FAIL ${label}${detail ? `\n         ${detail}` : ''}`);
};
const rejects = async (fn) => { try { await fn(); return null; } catch (e) { return e instanceof Error ? e.message : String(e); } };

/** The pro_checkout events sent so far, then cleared. */
const drain = async () => {
  await flush();
  const out = sentBodies.flatMap((b) => b.events).filter((e) => e.event === 'pro_checkout');
  sentBodies.length = 0;
  return out;
};
const stagesOf = (events) => events.map((e) => e.detail).join();
const tick = () => new Promise((r) => setTimeout(r, 0));
const until = async (fn) => {
  for (let i = 0; i < 500 && !fn(); i++) await new Promise((r) => setTimeout(r, 1));
  if (!fn()) throw new Error('waited too long');
};

// ---- Catalogue: prices without an account --------------------------------
{
  console.log('signed-out catalogue');
  check('only a google: id counts as a purchasing customer',
    isGoogleCustomerId('google:1234') && !isGoogleCustomerId('homedesignerapp-web-pricing') && !isGoogleCustomerId('')
    && !isGoogleCustomerId(null) && !isGoogleCustomerId(undefined) && !isGoogleCustomerId('google:') && !isGoogleCustomerId('$RCAnonymousID:abc'));

  const plans = await loadSignedOutWebPlans();
  check('loads monthly, yearly and lifetime, in that order', plans.map((p) => p.id).join() === 'monthly,yearly,lifetime', plans.map((p) => p.id).join());
  check('prices come from the catalogue (current_price and purchase_options both read)',
    /4[.,]99/.test(plans[0].priceLabel) && /29[.,]99/.test(plans[1].priceLabel) && /69[.,]99/.test(plans[2].priceLabel),
    plans.map((p) => p.priceLabel).join(' | '));
  check('micros and currency are kept for the saving comparison', plans[1].priceMicros === 29_990_000 && plans[1].currency === 'EUR');
  check('the six-month package is not offered', !plans.some((p) => p.label.includes('6')));
  check('the catalogue is read with plain GETs and nothing else',
    fetched.length === 4 && fetched.every((f) => f.method === 'GET' && f.url.startsWith('https://api.revenuecat.com/')),
    fetched.map((f) => f.method + ' ' + f.url).join('\n'));
  check('the catalogue is read for the fixed pricing placeholder, never a customer id',
    fetched.every((f) => f.url.includes('/subscribers/homedesignerapp-web-pricing/')));

  const partial = webPlansFromCatalogue(offeringsBody, { prod_y: productBodies.prod_y });
  check('a rung without a price is left out, not shown blank', partial.map((p) => p.id).join() === 'yearly');
  check('no catalogue at all gives no plans', webPlansFromCatalogue(null, {}).length === 0 && webPlansFromCatalogue({ offerings: [] }, {}).length === 0);

  catalogueDown = true;
  const failure = await rejects(() => loadSignedOutWebPlans());
  catalogueDown = false;
  check('a network failure rejects (the caller then falls back)', !!failure);
  const http500 = await rejects(() => loadSignedOutWebPlans(async () => ({ ok: false, status: 500, json: async () => ({}) })));
  check('an HTTP error rejects', !!http500);
}

// ---- The wall: grid when prices load, today's button when they do not ----
{
  console.log('wall layout');
  const three = (await loadSignedOutWebPlans());
  const base = { native: false, webBilling: true, signedIn: false, handoff: false, plans: [], signedOutPlans: three };
  check('signed-out web with prices shows the three-plan grid', wallPlans(base).length === 3 && isSignedOutPlanWall(base));
  check('signed-out web without prices has no grid (plain sign-in button, as before)',
    wallPlans({ ...base, signedOutPlans: [] }).length <= 1);
  check('one lone rung is not a grid either', wallPlans({ ...base, signedOutPlans: three.slice(0, 1) }).length <= 1);
  const own = three.slice(0, 2);
  check('signed in: the account ladder, unchanged', wallPlans({ ...base, signedIn: true, plans: own }) === own && !isSignedOutPlanWall({ ...base, signedIn: true }));
  check('signed in with no account ladder yet and no handoff: nothing (as before)', wallPlans({ ...base, signedIn: true }).length === 0);
  check('mid-handoff, signed in, ladder not back yet: the grid stays', wallPlans({ ...base, signedIn: true, handoff: true }) === three);
  check('native Android: its own ladder, never the catalogue', wallPlans({ ...base, native: true, plans: own }) === own && !isSignedOutPlanWall({ ...base, native: true }));
  check('web without a billing key: no grid', wallPlans({ ...base, webBilling: false }).length === 0 && !isSignedOutPlanWall({ ...base, webBilling: false }));

  // The store side: loads once, retries after a failure.
  let calls = 0;
  let fail = true;
  setProProvider({
    async init() {}, async isEntitled() { return false; }, async getPrice() { return null; }, async getPlans() { return []; },
    async getSignedOutPlans() { calls++; if (fail) throw new Error('offline'); return three; },
    async purchase() { return false; }, async restore() { return false; }, async identify() { return false; }, async disconnect() { return false; },
  });
  await useProStore.getState().loadSignedOutPlans();
  check('a failed catalogue load leaves the wall on the plain button', useProStore.getState().signedOutPlans.length === 0);
  fail = false;
  await useProStore.getState().loadSignedOutPlans();
  check('it retries the next time the wall opens', useProStore.getState().signedOutPlans.length === 3 && calls === 2);
  await useProStore.getState().loadSignedOutPlans();
  check('and does not refetch once loaded', calls === 2);
  useProStore.setState({ signedOutPlans: [] });
}

// ---- The anonymous id can never buy ---------------------------------------
{
  console.log('anonymous id');
  const rc = globalThis.__rc;
  const provider = new WebRevenueCatProvider();
  const priced = await provider.getSignedOutPlans();
  check('the provider lists signed-out plans', priced.length === 3);
  check('listing signed-out plans never configures the purchase SDK', rc.configs.length === 0);
  check('signed-out getPlans stays empty (the account ladder needs an account)', (await provider.getPlans()).length === 0);

  // A browser that cannot keep a purchase id is never sold to signed out.
  freshBrowser();
  const realSet = globalThis.localStorage.setItem;
  globalThis.localStorage.setItem = () => { throw new Error('storage blocked'); };
  check('no storage: this browser cannot keep a purchase', canKeepWebPurchase() === false && canPayFirst() === false && ensureWebPurchaseId() === null);
  const e1 = await rejects(() => provider.purchase('yearly', { payFirst: true }));
  check('purchase signed out without storage is refused', /Sign in with Google/.test(e1 ?? ''), String(e1));
  globalThis.localStorage.setItem = realSet;
  // With storage, but not from the signed-out wall's pay-first tap: refused
  // before anything is made, asked or opened. Every other buy button is a
  // signed-in one, and may be on screen for an account whose session is not
  // confirmed yet.
  const e0 = await rejects(() => provider.purchase('lifetime'));
  const e0b = await rejects(() => provider.purchase('lifetime', { payFirst: false }));
  check('a buy tap with no account and no pay-first flag is refused, and makes no purchase id',
    /Sign in with Google/.test(e0 ?? '') && /Sign in with Google/.test(e0b ?? '') && readWebPurchase() === null, String(e0));
  const e2 = await rejects(() => provider.identify('homedesignerapp-web-pricing', null, null));
  check('identify refuses the anonymous catalogue id', /Sign in with Google/.test(e2 ?? ''), String(e2));
  check('the SDK was never configured nor asked to buy so far', rc.configs.length === 0 && rc.purchases.length === 0 && rc.asked.length === 0);

  // Signed out with storage: the browser buys with its own id, made and saved first.
  check('a fresh browser has no purchase id until a checkout starts', readWebPurchase() === null && canPayFirst() === true);
  check('signed out, it has no Pro and nothing is asked', await provider.isEntitled() === false && rc.asked.length === 0);
  check('signed-out purchase: paid', await provider.purchase('yearly', { payFirst: true }) === true);
  const own = readWebPurchase()?.id;
  check('the id is web:<32 hex>, random, and saved in the browser', WEB_ID.test(own ?? '') && isWebPurchaseId(own) && ensureWebPurchaseId() === own, String(own).slice(0, 4));
  check('the checkout was opened for that id and for nothing else',
    rc.purchases.length === 1 && rc.purchases[0].user === own && rc.purchases[0].pkg === 'a' && rc.configs.every((id) => id === own), JSON.stringify(rc.configs.map((id) => id.slice(0, 4))));
  check('no email is passed (the card form asks) and RevenueCat\'s closing page is skipped', rc.purchases[0].email === null && rc.purchases[0].skip === true);
  check('the payment is noted in the browser', readWebPurchase().paidAt > 0);
  check('the browser now has Pro by its own id', await provider.isEntitled() === true);
  check('only a google: id or a web: id ever reaches the SDK', rc.configs.length > 0 && rc.configs.every((id) => isGoogleCustomerId(id) || WEB_ID.test(id))
    && !rc.configs.includes('homedesignerapp-web-pricing'));
  check('nothing but web:<32 lower-case hex> counts as a purchase id',
    ['web:', 'web:xyz', `web:${'A'.repeat(32)}`, `web:${'a'.repeat(31)}`, `web:${'a'.repeat(33)}`, ` web:${'a'.repeat(32)}`, `web:${'a'.repeat(32)}/`,
      'google:1', 'homedesignerapp-web-pricing', '$RCAnonymousID:abc', '', null, undefined, 7].every((bad) => !isWebPurchaseId(bad)));

  // A note that was tampered with is not believed.
  freshBrowser();
  rc.configs.length = 0; rc.purchases.length = 0;
  check('a forged or broken note is not read as a purchase', ['google:sub-1', 'homedesignerapp-web-pricing', 'web:short', `WEB:${'a'.repeat(32)}`, '', 7, null].every((forged) => {
    store.set(WEB_PURCHASE_KEY, JSON.stringify({ id: forged, at: 1, paidAt: 1, linked: true }));
    return readWebPurchase() === null;
  }) && (store.set(WEB_PURCHASE_KEY, '{broken'), readWebPurchase() === null) && (store.set(WEB_PURCHASE_KEY, 'null'), readWebPurchase() === null));
  store.set(WEB_PURCHASE_KEY, JSON.stringify({ id: 'google:sub-1', at: 1, paidAt: 1 }));
  const forged = new WebRevenueCatProvider();
  check('it gives no Pro and RevenueCat is never asked about it', await forged.isEntitled() === false && rc.asked.length === 0);
  await forged.purchase('yearly', { payFirst: true });
  check('a purchase then uses a fresh id, never the forged one', rc.purchases.length === 1 && WEB_ID.test(rc.purchases[0].user) && rc.configs.every((c) => WEB_ID.test(c))
    && readWebPurchase().id === rc.purchases[0].user);
  store.set(WEB_PURCHASE_KEY, JSON.stringify({ id: rc.purchases[0].user, at: 'x', paidAt: 'soon', linked: 'yes', remindedAt: null }));
  check('odd values beside a good id are dropped, the id is kept', readWebPurchase().id === rc.purchases[0].user && readWebPurchase().at === 0
    && readWebPurchase().paidAt === undefined && readWebPurchase().linked === undefined);

  // Signed in, the account buys as before.
  freshBrowser();
  rc.configs.length = 0; rc.purchases.length = 0;
  const signedIn = new WebRevenueCatProvider();
  await signedIn.identify('google:sub-1', 'a@example.test', 'A');
  await signedIn.purchase('yearly');
  check('signed in, no purchase id is made for the browser and our link route is not called', readWebPurchase() === null && rc.links.length === 0 && rc.asked.length === 0);
  check('signed in, the purchase is made for google:<sub>, with its email and RevenueCat\'s own closing page',
    rc.purchases.length === 1 && rc.purchases[0].user === 'google:sub-1' && rc.purchases[0].email === 'a@example.test' && rc.purchases[0].skip === false,
    JSON.stringify(rc.purchases));
  rc.owned = false;
  check('after sign-out the account\'s Pro is gone from this browser', await signedIn.disconnect() === false && await signedIn.isEntitled() === false);

  // Signed in, and the browser holds a purchase id that owns Pro already (a
  // payment this page never saw finish): no second checkout.
  freshBrowser();
  rc.configs.length = 0; rc.purchases.length = 0; rc.owned = false;
  const earlier = ensureWebPurchaseId();
  rc.webOwned.add(earlier);
  const both = new WebRevenueCatProvider();
  check('signed in with a paid purchase id in the browser: Pro is on', await both.identify('google:sub-2', null, null) === true);
  check('and a buy tap finds that purchase instead of opening a checkout', await both.purchase('lifetime') === true && rc.purchases.length === 0);
  // The same while RevenueCat cannot be asked about that id: never a blind sale.
  const blind = new WebRevenueCatProvider();
  rc.down = true;
  await rejects(() => blind.identify('google:sub-2', null, null));
  const e4 = await rejects(() => blind.purchase('lifetime'));
  check('signed in, the id cannot be asked about: no checkout, and the buyer is told nothing was charged',
    /Could not check whether this browser already has Pro/.test(e4 ?? '') && /Nothing new was charged/.test(e4 ?? '') && rc.purchases.length === 0, String(e4));
  rc.down = false;

  // Sign-in, sign-out and checkout share one SDK customer. If it is switched
  // while the offer loads, the card form would charge the wrong one.
  freshBrowser();
  rc.configs.length = 0; rc.purchases.length = 0; rc.owned = false;
  const racing = new WebRevenueCatProvider();
  rc.onOfferings = () => racing.identify('google:sub-3', null, null);
  const e5 = await rejects(() => racing.purchase('lifetime', { payFirst: true }));
  check('a sign-in that lands while the guest checkout is opening stops it: nobody is charged', /sign-in changed/.test(e5 ?? '') && rc.purchases.length === 0, String(e5));
  freshBrowser();
  const switched = new WebRevenueCatProvider();
  rc.onOfferings = (sdk) => sdk.changeUser('google:someone-else');
  const e6 = await rejects(() => switched.purchase('lifetime', { payFirst: true }));
  check('so does any switch of the SDK\'s customer', /sign-in changed/.test(e6 ?? '') && rc.purchases.length === 0, String(e6));
  freshBrowser();
  const leaving = new WebRevenueCatProvider();
  await leaving.identify('google:sub-4', null, null);
  rc.onOfferings = () => leaving.disconnect();
  const e7 = await rejects(() => leaving.purchase('lifetime'));
  check('and a sign-out while the account\'s checkout is opening', /sign-in changed/.test(e7 ?? '') && rc.purchases.length === 0, String(e7));
  const again = new WebRevenueCatProvider();
  await again.identify('google:sub-4', null, null);
  check('with nothing switching, the same account buys as usual', await again.purchase('lifetime') === true && rc.purchases.length === 1 && rc.purchases[0].user === 'google:sub-4');
  rc.owned = false;

  rc.configs.length = 0; rc.purchases.length = 0;
  freshBrowser();
  await drain();
}

// ---- RevenueCat's customer record: who has Pro --------------------------------
{
  console.log('customer record');
  const sub = (entitlements, extra = {}) => ({ request_date_ms: Date.parse('2026-12-27T12:00:00Z'), subscriber: { entitlements, ...extra } });
  check('a one-time purchase (no expiry) is Pro', subscriberHasPro(sub({ Pro: { expires_date: null, product_identifier: 'prod_l' } })) === true);
  check('a running subscription is Pro', subscriberHasPro(sub({ Pro: { expires_date: '2027-01-27T12:00:00Z' } })) === true);
  check('an ended subscription is not', subscriberHasPro(sub({ Pro: { expires_date: '2026-12-27T11:59:59Z' } })) === false);
  check('it is judged by RevenueCat\'s clock, not the visitor\'s', subscriberHasPro({ subscriber: { entitlements: { Pro: { expires_date: '2026-12-27T12:00:01Z' } } } }, Date.parse('2026-12-27T12:00:00Z')) === true
    && subscriberHasPro({ subscriber: { entitlements: { Pro: { expires_date: '2026-12-27T12:00:01Z' } } } }, Date.parse('2026-12-27T12:00:02Z')) === false);
  check('no entitlement, another entitlement, or a refund (entitlement gone) is not Pro',
    !subscriberHasPro(sub({})) && !subscriberHasPro(sub({ Other: { expires_date: null } })) && !subscriberHasPro(sub({ pro: { expires_date: null } })));
  check('an unreadable date or record is not Pro', !subscriberHasPro(sub({ Pro: { expires_date: 'soon' } })) && !subscriberHasPro(null) && !subscriberHasPro({}) && !subscriberHasPro({ subscriber: null }) && !subscriberHasPro(sub({ Pro: 'yes' })));
  const rc = globalThis.__rc;
  freshBrowser();
  const id = `web:${'0123456789abcdef'.repeat(2)}`;
  check('an unpaid id: one GET, with the public key, answers no', await loadWebPurchasePro(id) === false && rc.asked.length === 1 && rc.asked[0].method === 'GET'
    && rc.asked[0].headers.Authorization === 'Bearer rcb_test_key' && rc.asked[0].headers['X-Platform'] === 'web');
  rc.webOwned.add(id);
  check('a paid id answers yes', await loadWebPurchasePro(id) === true);
  rc.down = true;
  check('RevenueCat unreachable: it rejects, which is "unknown" and never "no"', !!(await rejects(() => loadWebPurchasePro(id))));
  rc.down = false;
  check('an HTTP error rejects too', !!(await rejects(() => loadWebPurchasePro(id, async () => ({ ok: false, status: 500, json: async () => ({}) })))));
  rc.asked.length = 0;
  check('anything that is not a purchase id is never sent', await loadWebPurchasePro('google:sub-1') === false && await loadWebPurchasePro('homedesignerapp-web-pricing') === false && rc.asked.length === 0);
  freshBrowser();
}

// ---- Sign-in -> checkout handoff, end to end -------------------------------
// The path every signed-out web buyer took until 27 Dec 2026. It is still the
// path where Pro was on in the browser before (they most likely own it on an
// account, and must not be sold it twice), so every case below still holds.
{
  console.log('handoff (sign-in first: Pro was on in this browser before)');
  const rc = globalThis.__rc;
  const realAccount = { subject: 'sub-9', email: 'b@example.test', name: 'B', imageUrl: null };
  const pro = () => useProStore.getState();
  const reset = () => {
    hadProBefore();
    rc.configs.length = 0; rc.purchases.length = 0; rc.owned = false; rc.next = 'pay';
    setProProvider(new WebRevenueCatProvider());
    useProStore.setState({ isPro: false, busy: false, plans: [], signedOutPlans: [], pendingPlanID: null, checkoutHandoff: false, upsellOpen: true, upsellFeature: 'multiFloor', upsellTrigger: 'multiFloor:add' });
    useAuthStore.setState({ account: null, busy: false, purchasesLinked: false });
  };
  /** A sign-in that behaves like authStore.signIn on success: account set, then linkAccount. */
  const goodSignIn = async () => {
    useAuthStore.setState({ account: realAccount, purchasesLinked: false });
    await pro().linkAccount({ appUserID: `google:${realAccount.subject}`, email: realAccount.email, displayName: realAccount.name });
    useAuthStore.setState({ purchasesLinked: true });
  };

  reset();
  useAuthStore.setState({ signIn: goodSignIn });
  check('Pro was on here before: this browser is not sold Pro without an account', canPayFirst() === false);
  await continueWithPlan('lifetime');
  check('sign-in then checkout opens for the CHOSEN plan, no extra tap',
    rc.purchases.length === 1 && rc.purchases[0].user === 'google:sub-9' && rc.purchases[0].pkg === 'l', JSON.stringify(rc.purchases));
  check('no purchase id was made for the browser on this path', readWebPurchase() === null && rc.asked.length === 0 && rc.links.length === 0);
  check('and it paid, so Pro is on', pro().isPro === true);
  check('the handoff flag is released', pro().checkoutHandoff === false);
  check('funnel: signin_click, signin_ok, checkout_open, paid', stagesOf(await drain()) === 'signin_click,signin_ok,checkout_open,paid');

  // Sheet closed without paying.
  reset();
  rc.next = 'cancel';
  await continueWithPlan('monthly');
  check('closing the checkout sheet ends in cancel and leaves the user not Pro', pro().isPro === false && pro().busy === false && pro().checkoutHandoff === false);
  check('funnel: signin_click, signin_ok, checkout_open, cancel', stagesOf(await drain()) === 'signin_click,signin_ok,checkout_open,cancel');

  // Failed or closed sign-in.
  reset();
  useAuthStore.setState({ signIn: async () => { /* popup closed: no account */ } });
  await continueWithPlan('lifetime');
  check('failed sign-in: no checkout, no SDK, sheet still open', rc.purchases.length === 0 && rc.configs.length === 0 && pro().upsellOpen === true);
  check('failed sign-in: the chosen plan survives', pro().pendingPlanID === 'lifetime' && pro().checkoutHandoff === false);
  check('funnel: signin_click only', stagesOf(await drain()) === 'signin_click');

  // Account already owns Pro.
  reset();
  rc.owned = true;
  useAuthStore.setState({ signIn: goodSignIn });
  await continueWithPlan('yearly');
  check('an account that owns Pro gets no checkout', rc.purchases.length === 0 && pro().isPro === true);
  check('the sheet is closed (existing owned state)', pro().upsellOpen === false);
  check('funnel: signin_click, signin_ok', stagesOf(await drain()) === 'signin_click,signin_ok');

  // Signed in but linking failed: ownership unknown, so do not sell.
  reset();
  useAuthStore.setState({ signIn: async () => { useAuthStore.setState({ account: realAccount, purchasesLinked: false }); } });
  await continueWithPlan('yearly');
  check('signed in but purchases not linked: no blind checkout', rc.purchases.length === 0 && pro().checkoutHandoff === false);
  await drain();

  // Visitor closed the sheet while Google was open.
  reset();
  useAuthStore.setState({ signIn: async () => { pro().closeUpsell(); await goodSignIn(); } });
  await continueWithPlan('yearly');
  check('sheet dismissed during sign-in: no checkout appears out of nowhere', rc.purchases.length === 0);
  await drain();

  // The plain button (no prices): sign-in events, no auto checkout.
  reset();
  useAuthStore.setState({ signIn: goodSignIn });
  await signInFromWall();
  check('fallback sign-in button: signin_click, signin_ok and no checkout', rc.purchases.length === 0 && stagesOf(await drain()) === 'signin_click,signin_ok');

  // Existing signed-in web path is measured too.
  reset();
  await goodSignIn();
  await pro().purchase('yearly');
  check('signed-in path: checkout_open, paid', stagesOf(await drain()) === 'checkout_open,paid' && rc.purchases[0].user === 'google:sub-9');
}

// ---- The real web sign-in: the page leaves for Google and comes back --------
// The tests above replace signIn with one that returns. Live it never does.
{
  console.log('checkout after the Google redirect');
  const KEY = 'homedesigner.checkout-resume.v1';
  const rc = globalThis.__rc;
  const acct = { subject: 'sub-r', email: null, name: null, imageUrl: null };
  const pro = () => useProStore.getState();
  /** Tap Continue; the page is then gone, so signIn never settles. */
  const leave = async (tap) => {
    hadProBefore();
    rc.configs.length = 0; rc.purchases.length = 0; rc.owned = false; rc.next = 'pay';
    store.delete(KEY);
    setProProvider(new WebRevenueCatProvider());
    useProStore.setState({ isPro: false, busy: false, plans: [], signedOutPlans: [], pendingPlanID: null, checkoutHandoff: false, upsellOpen: true, upsellFeature: 'multiFloor', upsellTrigger: 'multiFloor:add' });
    useAuthStore.setState({ account: null, busy: false, purchasesLinked: false, signIn: () => new Promise(() => {}) });
    void tap();
    await new Promise((r) => setTimeout(r, 0));
  };
  /** The page loads again: fresh stores, the account cached by the callback.
   * The stub's account owns Pro once it has paid; each load starts it without,
   * as every case below did before the stub kept purchases. */
  const load = (account) => {
    rc.owned = false;
    setProProvider(new WebRevenueCatProvider());
    useProStore.setState({ isPro: false, busy: false, plans: [], pendingPlanID: null, checkoutHandoff: false, upsellOpen: false, upsellFeature: null, upsellTrigger: null });
    useAuthStore.setState({ account, purchasesLinked: false });
  };
  const link = async () => {
    await pro().linkAccount({ appUserID: 'google:sub-r', email: null, displayName: null });
    useAuthStore.setState({ purchasesLinked: true });
  };
  await drain();

  await leave(() => continueWithPlan('yearly'));
  check('before leaving, the plan and the wall are noted', JSON.parse(store.get(KEY)).planID === 'yearly' && JSON.parse(store.get(KEY)).trigger === 'multiFloor:add');
  load(acct);
  let restored; const gate = new Promise((r) => { restored = r; });
  const run = resumeCheckout(gate);
  check('back from Google: the sheet is open at once, same wall and plan, and waits',
    pro().upsellOpen && pro().upsellTrigger === 'multiFloor:add' && pro().pendingPlanID === 'yearly' && pro().checkoutHandoff && rc.purchases.length === 0);
  await link(); restored(); await run;
  check('then checkout opens for the chosen plan and the signed-in account, once',
    rc.purchases.length === 1 && rc.purchases[0].user === 'google:sub-r' && rc.purchases[0].pkg === 'a' && pro().isPro, JSON.stringify(rc.purchases));
  check('funnel: signin_click, signin_ok, checkout_open, paid', stagesOf(await drain()) === 'signin_click,signin_ok,checkout_open,paid');
  load(acct);
  await resumeCheckout(link());
  check('a reload does not open checkout a second time', rc.purchases.length === 1 && !pro().upsellOpen && !store.has(KEY));

  await leave(() => continueWithPlan('yearly'));
  load(acct); rc.owned = true;
  await resumeCheckout(link());
  check('the account already owns Pro: no checkout, sheet closed', rc.purchases.length === 0 && pro().isPro && !pro().upsellOpen);

  await leave(() => continueWithPlan('yearly'));
  load(acct);
  await resumeCheckout(Promise.resolve());
  check('ownership unknown: no blind checkout, the sheet stays', rc.purchases.length === 0 && pro().upsellOpen && !pro().checkoutHandoff);

  await leave(() => continueWithPlan('yearly'));
  load(acct);
  let known; const closing = resumeCheckout(new Promise((r) => { known = r; }));
  pro().closeUpsell();
  await link(); known(); await closing;
  check('sheet closed while waiting: no checkout', rc.purchases.length === 0 && !pro().upsellOpen);

  await leave(() => continueWithPlan('yearly'));
  load(acct);
  await resumeCheckout(Promise.reject(new Error('offline')));
  check('a failed restore: no checkout, button released', rc.purchases.length === 0 && !pro().checkoutHandoff);

  await leave(() => continueWithPlan('yearly'));
  load(null);
  await resumeCheckout(Promise.resolve());
  check('turned back at Google: the sheet with the plan, no checkout', rc.purchases.length === 0 && pro().upsellOpen && pro().pendingPlanID === 'yearly' && !pro().checkoutHandoff);

  // Why they came back without an account: three fixed words, never Google's own.
  {
    const session = new Map(), realSession = globalThis.sessionStorage, realLocation = globalThis.location, realHistory = globalThis.history;
    const define = (k, value) => Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
    define('sessionStorage', { getItem: (k) => session.get(k) ?? null, setItem: (k, v) => session.set(k, String(v)), removeItem: (k) => session.delete(k) });
    let cleaned = null; define('history', { replaceState: (a, b, to) => { cleaned = to; } });
    const back = async (hash, state = { version: 1, nonce: 'n1', returnTo: '/app/' }) => {
      await leave(() => continueWithPlan('yearly'));
      let went = null;
      define('location', { pathname: '/app/', search: '', origin: 'https://homedesignerapp.com', replace: (to) => { went = to; },
        hash: hash === null ? '' : `#${hash}${state ? `&state=${encodeURIComponent(JSON.stringify(state))}` : ''}` });
      await drain(); cleaned = null;
      const finished = finishStrandedGooglePopup();
      load(null);
      await resumeCheckout(Promise.resolve());
      const events = await drain();
      return { finished, went, cleaned, stages: stagesOf(events), text: JSON.stringify(events) };
    };
    const old = store.get('social_login_oauth_pending'); store.delete('social_login_oauth_pending');
    let r = await back(null);
    check('Back button, no answer from Google: turned back', r.stages === 'signin_turned_back' && !r.finished, JSON.stringify(r));
    r = await back('error=access_denied');
    check('declined on Google\'s page: turned back', r.stages === 'signin_turned_back' && r.went === '/app/', JSON.stringify(r));
    r = await back('error=server_error&error_description=someone%40example.test');
    check('Google reports an error: google_error, without its text', r.stages === 'signin_google_error' && !/server_error|example/.test(r.text), JSON.stringify(r));
    r = await back('error=interaction_required', null);
    check('an error without our return address is named too', r.stages === 'signin_google_error' && r.cleaned === '/app/', JSON.stringify(r));
    r = await back('access_token=a&id_token=x.eyJzdWIiOiJzZWNyZXQtc3ViIn0.y');
    check('an answer that fails our checks: not_valid, nothing about the account', r.stages === 'signin_not_valid' && r.cleaned === '/app/' && !/secret|eyJ/.test(r.text), JSON.stringify(r));
    r = await back(null);
    check('the reason is used once: the next trip is judged by itself', r.stages === 'signin_turned_back', JSON.stringify(r));
    await leave(() => continueWithPlan('yearly'));
    load(acct); await drain();
    await resumeCheckout((async () => { await new Promise((r) => setTimeout(r, 5)); useAuthStore.setState({ account: null }); await pro().unlinkAccount(); })());
    check('Google\'s session check failed: not_valid', stagesOf(await drain()) === 'signin_not_valid');
    if (old !== undefined) store.set('social_login_oauth_pending', old);
    define('sessionStorage', realSession); define('location', realLocation); define('history', realHistory);
  }

  await leave(() => signInFromWall());
  load(acct);
  await resumeCheckout(link());
  check('plain sign-in button: the sheet returns, no checkout without a plan', rc.purchases.length === 0 && pro().upsellOpen);

  await leave(() => continueWithPlan('yearly'));
  store.set(KEY, JSON.stringify({ ...JSON.parse(store.get(KEY)), at: Date.now() - 11 * 60_000 }));
  load(acct);
  await resumeCheckout(link());
  check('older than 10 minutes: forgotten', rc.purchases.length === 0 && !pro().upsellOpen && !store.has(KEY));
  store.set(KEY, '{broken');
  await resumeCheckout(Promise.resolve());
  check('an unreadable note is ignored', rc.purchases.length === 0 && !pro().upsellOpen);

  await leave(() => continueWithPlan('yearly'));
  load(acct);
  const never = resumeCheckout(new Promise(() => {}));
  await link(); await never;
  check('project sync still running: checkout does not wait for it', rc.purchases.length === 1);

  await leave(() => continueWithPlan('yearly'));
  load(acct);
  await resumeCheckout((async () => { useAuthStore.setState({ account: null }); await pro().unlinkAccount(); })());
  check('Google\'s session check failed: the sheet comes back signed out, no checkout',
    rc.purchases.length === 0 && pro().upsellOpen && pro().pendingPlanID === 'yearly' && !pro().checkoutHandoff);

  await leave(() => continueWithPlan('yearly'));
  load(acct);
  const failing = resumeCheckout((async () => {
    await new Promise((r) => setTimeout(r, 5));
    useAuthStore.setState({ account: null }); await pro().unlinkAccount();
  })());
  pro().closeUpsell();
  await failing;
  check('closed by the visitor before the session check failed: it stays closed', !pro().upsellOpen);

  await leave(() => continueWithPlan('yearly'));
  load(acct);
  let go; const later = new Promise((r) => { go = r; });
  const other = resumeCheckout(later);
  pro().closeUpsell(); pro().openUpsell('catalog', 'catalog:item');
  await link(); go(); await other;
  check('another Pro sheet opened meanwhile: no checkout', rc.purchases.length === 0 && pro().upsellOpen);

  const realTimer = globalThis.setTimeout;
  await leave(() => continueWithPlan('yearly'));
  load(acct);
  globalThis.setTimeout = (fn, ms, ...a) => realTimer(fn, ms === 30_000 ? 5 : ms, ...a);
  await resumeCheckout(new Promise(() => {}));
  globalThis.setTimeout = realTimer;
  check('the account never answers: the buy button is given back', rc.purchases.length === 0 && !pro().checkoutHandoff && pro().upsellOpen);

  // EXEC, 25 Dec: at most one checkout per Continue tap, also after Back.
  await leave(() => continueWithPlan('yearly'));
  load(acct); rc.next = 'cancel';
  await resumeCheckout(link());
  load(acct);
  await resumeCheckout(link());
  load(acct);
  await resumeCheckout(link());
  check('checkout closed, then Back and a reload: still the one checkout of that tap', rc.purchases.length === 1 && !pro().upsellOpen);

  await leave(() => continueWithPlan('yearly'));
  load(acct);
  let ready; const both = new Promise((r) => { ready = r; });
  const twice = [resumeCheckout(both), resumeCheckout(both)];
  await link(); ready(); await Promise.all(twice);
  check('started twice at once: one checkout', rc.purchases.length === 1);

  // EXEC, 25 Dec: the button works again when checkout fails to open.
  await leave(() => continueWithPlan('yearly'));
  load(acct); rc.next = 'fail';
  await resumeCheckout(link());
  check('checkout fails to open: the sheet stays and the button is free',
    rc.purchases.length === 1 && pro().upsellOpen && !pro().busy && !pro().checkoutHandoff && !pro().isPro);
  rc.next = 'pay';
  await pro().purchase('yearly');
  check('and a second tap buys', rc.purchases.length === 2 && pro().isPro);

  let reloads = 0;
  globalThis.location.reload = () => { reloads++; };
  await leave(() => signInFromWall());
  useAuthStore.setState({ busy: true }); // as authStore.signIn leaves it
  reloadIfReturnedFromSignIn({ persisted: false });
  check('a normal page show does not reload', reloads === 0);
  reloadIfReturnedFromSignIn({ persisted: true });
  check('Back from Google to a frozen page reloads it', reloads === 1);
  useAuthStore.setState({ busy: false });
  reloadIfReturnedFromSignIn({ persisted: true });
  check('Back from anywhere else does not', reloads === 1);
  await drain();
}

// ---- Pay first, sign in after (27 Dec 2026) ------------------------------------
// A new visitor taps Continue and the card form opens: no account, no Google.
{
  console.log('pay first');
  const rc = globalThis.__rc;
  const pro = () => useProStore.getState();
  const acct = { subject: 'sub-p', email: 'p@example.test', name: 'P', imageUrl: null };
  let signIns = 0;
  /** A sign-in that returns, like authStore.signIn on success: account, then purchases linked. */
  const goodSignIn = async () => {
    signIns++;
    useAuthStore.setState({ account: acct, purchasesLinked: false });
    await pro().linkAccount({ appUserID: 'google:sub-p', email: acct.email, displayName: acct.name });
    useAuthStore.setState({ purchasesLinked: true });
  };
  /** A page load: a new provider and the stores as the web starts them (no Pro cache). */
  const page = (account = null) => {
    setProProvider(new WebRevenueCatProvider());
    useProStore.setState({ isPro: false, busy: false, plans: [], signedOutPlans: [], pendingPlanID: null, checkoutHandoff: false, upsellOpen: true, upsellFeature: 'multiFloor', upsellTrigger: 'multiFloor:add' });
    useAuthStore.setState({ account, busy: false, purchasesLinked: false, signIn: goodSignIn });
    useConfirm.setState({ req: null }); useToasts.setState({ toasts: [] });
    rc.configs.length = 0; rc.purchases.length = 0; rc.owned = false; rc.next = 'pay'; rc.asked.length = 0; rc.links.length = 0;
  };
  const visitor = () => { freshBrowser(); signIns = 0; page(); };
  const toasts = () => useToasts.getState().toasts.map((x) => x.message);
  const dialog = () => useConfirm.getState().req;
  const later = async () => { useConfirm.getState().answer(false); await tick(); await drain(); useToasts.setState({ toasts: [] }); };
  await drain();

  // -- The purchase.
  visitor();
  check('a new visitor is sold Pro without an account', canPayFirst() === true && proInThisBrowserOnly() === false);
  await continueWithPlan('lifetime');
  const id = readWebPurchase()?.id;
  check('Continue opens checkout at once: no sign-in, no Google', signIns === 0 && rc.purchases.length === 1 && rc.purchases[0].pkg === 'l', JSON.stringify(rc.purchases.map((x) => x.pkg)));
  check('the buyer is the browser\'s own id, saved before checkout opened', WEB_ID.test(id ?? '') && rc.purchases[0].user === id && rc.configs.every((c) => c === id));
  check('Pro is on in this browser straight away', pro().isPro && !pro().busy && !pro().checkoutHandoff);
  check('thanked once', toasts().filter((m) => m === 'Pro unlocked — thank you!').length === 1, JSON.stringify(toasts()));
  check('funnel: checkout_open, paid (no sign-in step)', stagesOf(await drain()) === 'checkout_open,paid');
  check('Pro lives in this browser only for now', proInThisBrowserOnly() === true && rc.links.length === 0);
  let q = dialog();
  check('one question follows: save Pro to the Google account, or maybe later',
    !!q && q.title === 'Save Pro to your Google account' && q.confirmLabel === 'Sign in with Google' && q.cancelLabel === 'Maybe later' && !q.danger && !q.altLabel && !q.notice);
  check('it says what signing in is for, and promises nothing else', /this browser only/.test(q.message) && /Android/.test(q.message) && !/free|trial|iPhone|all your devices/i.test(q.message));
  check('and it says plainly how this Pro can be lost', /browser data is cleared/.test(q.message) && /Safari/.test(q.message) && /Pro goes with it/.test(q.message));
  useConfirm.getState().answer(false);
  await tick();
  check('"Maybe later": no sign-in, Pro stays, nothing more is sent', signIns === 0 && pro().isPro && stagesOf(await drain()) === '' && rc.links.length === 0);

  // -- The next visits, still signed out.
  page();
  await pro().refresh();
  check('next visit, signed out: Pro is on again from the browser\'s id alone',
    pro().isPro === true && rc.asked.length === 1 && rc.asked[0].id === id && rc.configs.length === 0 && rc.purchases.length === 0);
  check('and the sale is not counted a second time', stagesOf(await drain()) === '');

  // -- They sign in later (the reminder, Settings, or the wall).
  await goodSignIn();
  check('signing in ties the purchase to the account: one call to our server, the id in the body, the Google token in the header',
    rc.links.length === 1 && rc.links[0].id === id && rc.links[0].method === 'POST' && rc.links[0].auth === 'Bearer test-token');
  check('Pro stays on and the buyer is told it is saved', pro().isPro && readWebPurchase().linked === true && !proInThisBrowserOnly()
    && toasts().filter((m) => /saved to your Google account/.test(m)).length === 1, JSON.stringify(toasts()));
  check('funnel: link_ok', stagesOf(await drain()) === 'link_ok');
  page(acct);
  await pro().refresh();
  await goodSignIn();
  check('later starts ask the server again (it answers the same) and say nothing more',
    rc.links.length === 1 && stagesOf(await drain()) === '' && toasts().length === 0 && dialog() === null && pro().isPro);
  await pro().unlinkAccount(); useAuthStore.setState({ account: null });
  check('signing out: the account goes, the browser keeps the Pro it paid for', pro().isPro === true && !proInThisBrowserOnly());

  // -- "Sign in with Google" straight from the question.
  visitor();
  await continueWithPlan('lifetime');
  await drain();
  useConfirm.getState().answer(true);
  await until(() => useAuthStore.getState().purchasesLinked);
  check('the question\'s sign-in button signs in and saves the purchase', signIns === 1 && rc.links.length === 1 && readWebPurchase().linked === true && pro().isPro);
  check('funnel: keep_click, link_ok', stagesOf(await drain()) === 'keep_click,link_ok');

  // -- Checkout closed without paying.
  visitor();
  rc.next = 'cancel';
  await continueWithPlan('lifetime');
  const kept = readWebPurchase()?.id;
  check('checkout closed without paying: not Pro, the sheet stays, no question, the button is free',
    !pro().isPro && pro().upsellOpen && dialog() === null && !pro().busy && !pro().checkoutHandoff && toasts().length === 0);
  check('RevenueCat was asked whether the payment went through after all', rc.asked.length === 1 && rc.asked[0].id === kept);
  check('funnel: checkout_open, cancel', stagesOf(await drain()) === 'checkout_open,cancel');
  check('the id is kept, unpaid', WEB_ID.test(kept ?? '') && !readWebPurchase().paidAt && !proInThisBrowserOnly());
  rc.next = 'fail';
  await continueWithPlan('lifetime');
  check('checkout failed to open: an error is shown, nothing is noted as paid', !pro().isPro && toasts().length === 1 && !readWebPurchase().paidAt && readWebPurchase().id === kept);
  check('the error says what happens if the card was charged, not the SDK\'s own words',
    /If your card was charged, Pro switches on here within a minute/.test(toasts()[0]) && !/Checkout could not be opened/.test(toasts()[0]), toasts()[0]);
  rc.next = 'pay';
  await continueWithPlan('lifetime');
  check('the next tap buys with the SAME id', rc.purchases.length === 3 && rc.purchases.every((x) => x.user === kept) && readWebPurchase().id === kept && pro().isPro);
  await later();

  // -- "Try again" on a card form that did not load: the page is loaded afresh,
  //    and exactly one new form opens, for the same browser id.
  {
    visitor();
    rc.next = 'cancel';
    await continueWithPlan('lifetime');
    const id = readWebPurchase().id; await drain();
    let reloads = 0; const was = globalThis.location;
    globalThis.location = { search: '', reload: () => { reloads++; } };
    tryCheckoutAgain({ planID: 'lifetime', feature: null, trigger: 'direct' });
    globalThis.location = was;
    pro().closeUpsell(); rc.purchases.length = 0; rc.next = 'pay';
    check('"Try again": one reload, no form opened in the old page', reloads === 1 && rc.purchases.length === 0);
    await resumeCheckout(Promise.resolve());
    const steps = stagesOf(await drain());
    check('  after the reload: one form, same id, paid, Pro on', rc.purchases.length === 1 && rc.purchases[0].user === id && pro().isPro && !pro().checkoutHandoff, JSON.stringify(rc.purchases));
    check('  not counted as someone back from Google', steps === 'checkout_open,paid', steps);
    await later();
    rc.purchases.length = 0;
    await resumeCheckout(Promise.resolve());
    check('  the note is used once: the next load opens nothing', rc.purchases.length === 0);
  }

  // -- The card was charged and the SDK said otherwise.
  for (const [how, label] of [['paid-then-fail', 'the SDK stopped waiting'], ['paid-then-cancel', 'Back was pressed on its last page']]) {
    visitor();
    rc.next = how;
    await continueWithPlan('lifetime');
    check(`card charged, then ${label}: the payment is found and Pro is on`, pro().isPro && readWebPurchase().paidAt > 0 && rc.purchases.length === 1);
    check('  no error is shown, and the question follows as usual', toasts().join() === 'Pro unlocked — thank you!' && dialog()?.title === 'Save Pro to your Google account', JSON.stringify(toasts()));
    check('  funnel: checkout_open, paid (never cancel)', stagesOf(await drain()) === 'checkout_open,paid');
    await later();
  }
  // The same for a signed-in buyer.
  visitor();
  await goodSignIn(); await drain();
  rc.next = 'paid-then-fail';
  await pro().purchase('lifetime');
  check('signed in, card charged, SDK error: the payment is found on the account', pro().isPro && rc.purchases.length === 1 && rc.purchases[0].user === 'google:sub-p'
    && readWebPurchase() === null && stagesOf(await drain()) === 'checkout_open,paid');

  // -- The payment is booked only after the checkout has ended. RevenueCat's
  //    checkout stops waiting after about ten seconds; the buyer is then on
  //    its error page, and leaves it with Back (a cancel) or "Try again".
  for (const [how, label] of [['cancel', 'Back was pressed'], ['fail', 'the SDK reported an error']]) {
    visitor();
    LATE_PAYMENT_CHECKS_MS.splice(0, Infinity, 40, 220);
    rc.next = how;
    await continueWithPlan('lifetime');
    const late = readWebPurchase().id;
    check(`payment booked late (${label}): nothing is claimed at first`, !pro().isPro && pro().upsellOpen && dialog() === null && !readWebPurchase().paidAt && !pro().busy);
    if (how === 'fail') check('  the buyer reads that Pro switches on if the card was charged', toasts().length === 1 && /within a minute/.test(toasts()[0]), JSON.stringify(toasts()));
    else check('  a closed sheet says nothing', toasts().length === 0);
    useToasts.setState({ toasts: [] });
    await sleep(110);
    check('  it is looked for again, and not found yet', rc.asked.length === 2 && !pro().isPro, String(rc.asked.length));
    rc.webOwned.add(late);
    await until(() => pro().isPro);
    await tick();
    check('  then it is found: Pro is on without a reload, thanked once, the sheet is closed',
      readWebPurchase().paidAt > 0 && toasts().join() === 'Pro unlocked — thank you!' && rc.purchases.length === 1 && pro().upsellFeature === null, JSON.stringify(toasts()));
    check('  and the question about keeping Pro follows', dialog()?.title === 'Save Pro to your Google account');
    check(`  funnel: checkout_open, ${how === 'cancel' ? 'cancel, ' : ''}paid`, stagesOf(await drain()) === (how === 'cancel' ? 'checkout_open,cancel,paid' : 'checkout_open,paid'));
    await later();
    const askedThen = rc.asked.length;
    await sleep(260);
    check('  nothing is asked after that', rc.asked.length === askedThen && toasts().length === 0 && dialog() === null);
  }
  // Another question is open when the payment is found: it is not replaced.
  visitor();
  LATE_PAYMENT_CHECKS_MS.splice(0, Infinity, 40);
  rc.next = 'cancel';
  await continueWithPlan('lifetime');
  rc.webOwned.add(readWebPurchase().id);
  useConfirm.setState({ req: { title: 'Delete this floor?', message: '', confirmLabel: 'Delete', danger: true, resolve: () => {} } });
  await until(() => pro().isPro);
  await tick();
  check('a late payment found while another question is open: that question stays, and a line with Sign in says the rest',
    dialog()?.title === 'Delete this floor?' && toasts().some((m) => /saved in this browser only/.test(m)) && toasts().includes('Pro unlocked — thank you!'), JSON.stringify(toasts()));
  useConfirm.setState({ req: null });
  await drain();
  // The buyer signed in before the payment was booked.
  visitor();
  LATE_PAYMENT_CHECKS_MS.splice(0, Infinity, 90, 300);
  rc.next = 'cancel';
  await continueWithPlan('lifetime');
  const lateId = readWebPurchase().id;
  await goodSignIn();
  check('guest pays, signs in before the payment is booked: nothing yet', !pro().isPro && rc.links.length === 1 && !readWebPurchase().linked);
  rc.webOwned.add(lateId);
  await until(() => pro().isPro && readWebPurchase().linked === true);
  check('  then Pro comes on and the account gets the purchase at once', rc.links.length === 2 && rc.links[1].id === lateId && dialog() === null && toasts().includes('Pro unlocked — thank you!'));
  check('  funnel: checkout_open, cancel, paid, link_ok', stagesOf(await drain()) === 'checkout_open,cancel,paid,link_ok');
  await pro().unlinkAccount(); useAuthStore.setState({ account: null });
  // A signed-in buyer.
  visitor();
  await goodSignIn(); await drain(); useToasts.setState({ toasts: [] });
  LATE_PAYMENT_CHECKS_MS.splice(0, Infinity, 40, 220);
  rc.next = 'fail';
  await pro().purchase('lifetime');
  check('signed in, payment booked late: the error first', !pro().isPro && toasts().length === 1 && /within a minute/.test(toasts()[0]) && rc.purchases[0].user === 'google:sub-p');
  useToasts.setState({ toasts: [] });
  rc.owned = true;
  await until(() => pro().isPro);
  await tick();
  check('  then it is found on the account: Pro on, thanked, and no question about the browser', toasts().join() === 'Pro unlocked — thank you!' && dialog() === null && readWebPurchase() === null);
  check('  funnel: checkout_open, paid', stagesOf(await drain()) === 'checkout_open,paid');
  // They signed out before it was booked: the account's Pro is not shown here.
  visitor();
  await goodSignIn(); await drain(); useToasts.setState({ toasts: [] });
  LATE_PAYMENT_CHECKS_MS.splice(0, Infinity, 40);
  rc.next = 'fail';
  await pro().purchase('lifetime');
  await pro().unlinkAccount(); useAuthStore.setState({ account: null });
  rc.owned = true;
  await sleep(150);
  check('signed out before the late payment was booked: the signed-out browser is not given the account\'s Pro',
    !pro().isPro && stagesOf(await drain()) === 'checkout_open');
  rc.owned = false;
  LATE_PAYMENT_CHECKS_MS.length = 0;
  useToasts.setState({ toasts: [] });

  // -- One payment is one sale, however many attempts came before it. A
  //    signed-in buyer closes the card form and pays on the next try, while
  //    the first try's look-out is still running (second review, 27 Dec).
  for (const [how, label] of [['pay', 'paid'], ['paid-then-fail', 'charged, with an SDK error,']]) {
    visitor();
    await goodSignIn(); await drain(); useToasts.setState({ toasts: [] });
    LATE_PAYMENT_CHECKS_MS.splice(0, Infinity, 60, 140);
    rc.next = 'cancel';
    await pro().purchase('lifetime');
    rc.next = how;
    await pro().purchase('lifetime');
    const readsThen = rc.infos;
    await sleep(220);
    check(`signed in: card form closed, then ${label} on the second try: Pro on, thanked once`,
      pro().isPro && rc.purchases.length === 2 && toasts().join() === 'Pro unlocked — thank you!', JSON.stringify(toasts()));
    check('  the look-out of the first try stops: the account is not asked about again', rc.infos === readsThen, `${rc.infos} / ${readsThen}`);
    check('  funnel: one sale (checkout_open, cancel, checkout_open, paid)', stagesOf(await drain()) === 'checkout_open,cancel,checkout_open,paid');
    await pro().unlinkAccount(); useAuthStore.setState({ account: null }); rc.owned = false;
  }
  // The same when a look was already on its way to RevenueCat as the second try was paid.
  visitor();
  await goodSignIn(); await drain(); useToasts.setState({ toasts: [] });
  LATE_PAYMENT_CHECKS_MS.splice(0, Infinity, 20);
  rc.next = 'cancel';
  await pro().purchase('lifetime');
  rc.infoDelay = 150;
  await sleep(50);
  rc.infoDelay = 0; rc.next = 'pay';
  await pro().purchase('lifetime');
  await sleep(200);
  check('  and a look that was already under way does not count the sale a second time',
    pro().isPro && stagesOf(await drain()) === 'checkout_open,cancel,checkout_open,paid');
  await pro().unlinkAccount(); useAuthStore.setState({ account: null }); rc.owned = false;
  LATE_PAYMENT_CHECKS_MS.length = 0;
  useToasts.setState({ toasts: [] });

  // -- The page is loaded again before the payment is booked (a phone's browser
  //    does that when the buyer comes back from their bank's app). The look at
  //    start says "not paid", and it must not be the only look of the visit.
  visitor();
  rc.next = 'cancel';
  await continueWithPlan('lifetime');
  const reloaded = readWebPurchase().id;
  check('a card form opened for this browser is remembered with its time', readWebPurchase().openedAt > 0 && !readWebPurchase().paidAt);
  await drain();
  page();
  LATE_PAYMENT_CHECKS_MS.splice(0, Infinity, 40, 220);
  await pro().refresh();
  check('page loaded again before the payment was booked: the look at start finds nothing', !pro().isPro && rc.asked.length === 1, String(rc.asked.length));
  pro().watchOwnPurchase(ownPurchaseFound);
  await sleep(110);
  check('  it is looked for again, and not found yet', rc.asked.length === 2 && !pro().isPro, String(rc.asked.length));
  rc.webOwned.add(reloaded);
  await until(() => pro().isPro);
  await tick();
  check('  then it is found: Pro is on without another reload, thanked once',
    readWebPurchase().paidAt > 0 && toasts().join() === 'Pro unlocked — thank you!' && rc.purchases.length === 0, JSON.stringify(toasts()));
  check('  and the question about keeping Pro follows', dialog()?.title === 'Save Pro to your Google account');
  check('  funnel: the sale is counted (paid)', stagesOf(await drain()) === 'paid');
  await later();
  const askedAfter = rc.asked.length;
  await sleep(260);
  check('  nothing is asked after that', rc.asked.length === askedAfter && toasts().length === 0 && dialog() === null);

  // -- RevenueCat gives no answer when the page starts. Unknown is never "yes",
  //    and it must not stay "no" for the whole visit either.
  visitor();
  await continueWithPlan('lifetime');
  await later();
  store.set(WEB_PURCHASE_KEY, JSON.stringify({ ...readWebPurchase(), remindedAt: Date.now() - 25 * 60 * 60_000 }));
  page();
  LATE_PAYMENT_CHECKS_MS.splice(0, Infinity, 40, 220);
  rc.down = true;
  await pro().refresh();
  check('no answer from RevenueCat at start: Pro is not shown', !pro().isPro && rc.asked.length === 1, String(rc.asked.length));
  pro().watchOwnPurchase(ownPurchaseFound);
  await sleep(110);
  check('  asked again, and still no answer', rc.asked.length === 2 && !pro().isPro, String(rc.asked.length));
  rc.down = false;
  await until(() => pro().isPro);
  await tick();
  check('  when the answer comes, Pro is back without a reload: no second thank-you, the usual reminder',
    toasts().join() === 'Pro is saved in this browser only. Sign in with Google to keep it.' && dialog() === null, JSON.stringify(toasts()));
  check('  and no second sale is counted', stagesOf(await drain()) === '');
  useToasts.setState({ toasts: [] });

  // -- No reason to look again: the answer at start was a plain "no".
  for (const [label, note] of [
    ['a card form opened long ago and never paid', { openedAt: Date.now() - 31 * 60_000 }],
    ['a purchase id from before card forms were timed', {}],
    ['a purchase that was paid before and is not now (a refund)', { openedAt: Date.now() - 60_000, paidAt: Date.now() - 50_000 }],
  ]) {
    visitor();
    ensureWebPurchaseId();
    store.set(WEB_PURCHASE_KEY, JSON.stringify({ ...readWebPurchase(), ...note }));
    page();
    LATE_PAYMENT_CHECKS_MS.splice(0, Infinity, 20, 60);
    await pro().refresh();
    pro().watchOwnPurchase(ownPurchaseFound);
    await sleep(120);
    check(`${label}: asked once at start and not again`, rc.asked.length === 1 && !pro().isPro, String(rc.asked.length));
  }
  visitor();
  LATE_PAYMENT_CHECKS_MS.splice(0, Infinity, 20);
  await pro().refresh();
  pro().watchOwnPurchase(ownPurchaseFound);
  await sleep(60);
  check('a browser that never opened a card form: nothing is asked at all', rc.asked.length === 0 && readWebPurchase() === null);
  // Pro was found at start: there is nothing to look for.
  visitor();
  LATE_PAYMENT_CHECKS_MS.length = 0;
  await continueWithPlan('lifetime');
  await later();
  page();
  LATE_PAYMENT_CHECKS_MS.splice(0, Infinity, 20);
  await pro().refresh();
  const askedOn = rc.asked.length;
  pro().watchOwnPurchase(ownPurchaseFound);
  await sleep(60);
  check('Pro found at start: no look-out', pro().isPro && rc.asked.length === askedOn, String(rc.asked.length));
  check('the app starts that second look once the session is known',
    /const lookAgain = \(\) => useProStore\.getState\(\)\.watchOwnPurchase\(ownPurchaseFound\);\s+void sessionRestored\.then\(lookAgain, lookAgain\);/
      .test(readFileSync(join(root, 'src/App.tsx'), 'utf8')));
  LATE_PAYMENT_CHECKS_MS.length = 0;
  await drain(); useToasts.setState({ toasts: [] }); useConfirm.setState({ req: null });

  // -- What the checkout says about the buyer's money stays long enough to read.
  visitor();
  const pushed = [];
  const realPush = useToasts.getState().push;
  useToasts.setState({ push: (...args) => { pushed.push(args); return realPush(...args); } });
  rc.next = 'fail';
  await continueWithPlan('lifetime');
  useToasts.setState({ push: realPush });
  check('the checkout error stays for 12 seconds, not the usual 3.4',
    pushed.length === 1 && /within a minute/.test(pushed[0][0]) && pushed[0][1] === 'error' && pushed[0][3] >= 12_000, JSON.stringify(pushed));
  await drain(); useToasts.setState({ toasts: [] });

  // -- The signed-in buy button with no confirmed session behind it: an account
  //    is on screen from the last visit, the provider has not been told who it
  //    is (the first moments of a page load, or a session check that failed).
  visitor();
  useAuthStore.setState({ account: acct, purchasesLinked: false });
  await pro().purchase('lifetime');
  check('remembered account, session not confirmed: the buy button sells nothing and makes no purchase id',
    rc.purchases.length === 0 && rc.configs.length === 0 && rc.asked.length === 0 && readWebPurchase() === null && !pro().isPro && !pro().busy
    && toasts().length === 1 && /Sign in with Google/.test(toasts()[0]), JSON.stringify(toasts()));
  check('  and no checkout is counted', stagesOf(await drain()) === '');
  useAuthStore.setState({ account: null });

  // -- Only the one-time plan is sold without an account.
  visitor();
  check('pay first is for the one-time plan only', canPayFirst() && canPayFirst('lifetime') && !canPayFirst('yearly') && !canPayFirst('monthly'));
  await continueWithPlan('yearly');
  check('a subscription signs in first, as before, and is bought by the account',
    signIns === 1 && rc.purchases.length === 1 && rc.purchases[0].user === 'google:sub-p' && rc.purchases[0].pkg === 'a' && readWebPurchase() === null && pro().isPro);
  check('  funnel: signin_click, signin_ok, checkout_open, paid', stagesOf(await drain()) === 'signin_click,signin_ok,checkout_open,paid');
  await pro().unlinkAccount(); useAuthStore.setState({ account: null });

  // -- The tab was closed on the last step: this page never saw the payment.
  visitor();
  const lost = ensureWebPurchaseId();
  rc.webOwned.add(lost);
  page();
  await pro().refresh();
  check('tab closed while paying: the next visit finds the payment and turns Pro on', pro().isPro && readWebPurchase().paidAt > 0 && readWebPurchase().id === lost);
  check('and counts the sale once', stagesOf(await drain()) === 'paid');
  remindToKeepPro();
  let found = useToasts.getState().toasts;
  check('that buyer was never asked to save Pro, so the line with Sign in shows on this visit',
    found.length === 1 && /saved in this browser only/.test(found[0].message) && found[0].actions?.[0]?.label === 'Sign in' && readWebPurchase().remindedAt > 0);
  remindToKeepPro();
  check('once', useToasts.getState().toasts.length === 1);
  page();
  await pro().refresh();
  remindToKeepPro();
  check('not again on the visit after', pro().isPro && stagesOf(await drain()) === '' && toasts().length === 0);

  // -- RevenueCat cannot be reached on a later visit.
  page(); rc.down = true;
  await pro().refresh();
  check('RevenueCat unreachable: Pro is not known, so it is not shown', pro().isPro === false);
  await continueWithPlan('lifetime');
  check('a tap on Continue then opens NO checkout: this browser is never charged twice',
    rc.purchases.length === 0 && !pro().isPro && toasts().some((m) => /Could not check whether this browser already has Pro/.test(m) && /Nothing new was charged/.test(m)) && dialog() === null, JSON.stringify(toasts()));
  rc.down = false;
  await continueWithPlan('lifetime');
  check('once RevenueCat answers, the tap finds the purchase instead of selling again', rc.purchases.length === 0 && pro().isPro);
  await later();

  // -- A refund ends it.
  rc.webOwned.clear();
  page();
  await pro().refresh();
  check('refunded: no Pro on the next visit', pro().isPro === false && !proInThisBrowserOnly());

  // -- Signing in with an account that already had Pro: a second payment.
  visitor();
  await continueWithPlan('lifetime');
  await later();
  rc.link = 'hadPro'; rc.owned = true;
  await goodSignIn();
  q = dialog();
  check('the account already had Pro: the buyer is told at once, with where to write for the refund',
    !!q && q.title === 'This Google account already had Pro' && q.notice === true && q.message.includes(SUPPORT_EMAIL) && /refund the extra payment/.test(q.message) && !/48 hours/.test(q.message) && !q.message.includes('{email}'));
  check('funnel: link_ok, double_pro', stagesOf(await drain()) === 'link_ok,double_pro');
  useConfirm.getState().answer(true);
  page(acct); rc.link = 'hadPro'; rc.owned = true;
  await goodSignIn();
  check('told once, not on every start', dialog() === null && toasts().length === 0 && stagesOf(await drain()) === '' && pro().isPro);

  // -- The purchase already belongs to another account.
  visitor();
  await continueWithPlan('lifetime');
  await later();
  rc.link = 'taken';
  await goodSignIn();
  check('claimed by another account: sign-in works, Pro stays on here, and it is said once',
    useAuthStore.getState().purchasesLinked && pro().isPro && !readWebPurchase().linked && toasts().filter((m) => /another Google account/.test(m)).length === 1, JSON.stringify(toasts()));
  check('funnel: link_other', stagesOf(await drain()) === 'link_other');
  page(acct); rc.link = 'taken';
  await pro().refresh();
  await goodSignIn();
  check('not said again, Pro still on', pro().isPro && toasts().length === 0 && dialog() === null && stagesOf(await drain()) === '');

  // -- Our own server cannot be reached, or answers an error.
  for (const how of ['down', 'error']) {
    visitor();
    await continueWithPlan('lifetime');
    await later();
    rc.link = how;
    await goodSignIn();
    check(`our server ${how === 'down' ? 'unreachable' : 'in trouble'}: sign-in still works and Pro stays on`,
      useAuthStore.getState().purchasesLinked && pro().isPro && !readWebPurchase().linked && toasts().length === 0 && dialog() === null);
    check('  funnel: link_fail', stagesOf(await drain()) === 'link_fail');
    await pro().linkAccount({ appUserID: 'google:sub-p', email: null, displayName: null });
    check('  tried again on the same page, counted once', rc.links.length === 2 && stagesOf(await drain()) === '');
    rc.link = 'ok';
    page(acct);
    await pro().refresh();
    await goodSignIn();
    check('  the next start ties it', readWebPurchase().linked === true && stagesOf(await drain()) === 'link_ok');
  }

  // -- An id that never paid ties nothing.
  visitor();
  rc.next = 'cancel';
  await continueWithPlan('lifetime');
  await drain();
  await goodSignIn();
  check('signing in with an unpaid id: asked, nothing tied, nothing said, no Pro',
    rc.links.length === 1 && !readWebPurchase().linked && !pro().isPro && toasts().length === 0 && dialog() === null && stagesOf(await drain()) === '');

  // -- The reminder for a browser whose Pro no account has claimed.
  visitor();
  await continueWithPlan('lifetime');
  await later();
  remindToKeepPro();
  check('no reminder right after the question', toasts().length === 0);
  const day = 24 * 60 * 60_000;
  const age = (ms) => { const n = JSON.parse(store.get(WEB_PURCHASE_KEY)); store.set(WEB_PURCHASE_KEY, JSON.stringify({ ...n, paidAt: n.paidAt - ms, remindedAt: n.remindedAt - ms })); };
  age(day - 60_000);
  remindToKeepPro();
  check('nor within a day', toasts().length === 0);
  age(2 * 60_000);
  remindToKeepPro();
  let shown = useToasts.getState().toasts;
  check('a day later: one line, with a Sign in button', shown.length === 1 && /saved in this browser only/.test(shown[0].message) && shown[0].actions?.length === 1 && shown[0].actions[0].label === 'Sign in');
  remindToKeepPro();
  check('once a day at most', useToasts.getState().toasts.length === 1);
  await drain();
  shown[0].actions[0].onClick();
  await until(() => useAuthStore.getState().purchasesLinked);
  check('its button signs in and saves the purchase', signIns === 1 && readWebPurchase().linked === true && stagesOf(await drain()) === 'keep_click,link_ok');
  useToasts.setState({ toasts: [] });
  age(3 * day);
  remindToKeepPro();
  check('signed in: no reminder', toasts().length === 0);
  await pro().unlinkAccount(); useAuthStore.setState({ account: null });
  remindToKeepPro();
  check('saved to an account, then signed out: Pro stays and there is no reminder', toasts().length === 0 && pro().isPro);
  visitor();
  remindToKeepPro();
  check('a visitor who never bought gets none', toasts().length === 0);

  // -- Safari, and every browser on iPhone and iPad, delete a site's data by
  //    themselves. There the reminder is the question itself, not a line.
  const clears = (ua, touch) => { browser(ua, touch); const yes = browserClearsSiteData(); ownBrowser(); return yes; };
  check('Safari on the Mac, and any browser on iPhone or iPad, count as clearing site data',
    clears(UA.safariMac) && clears(UA.safariPhone) && clears(UA.chromePhone) && clears(UA.firefoxPad) && clears(UA.safariMac, 5)
    && clears(UA.inAppPhone) && clears(UA.inAppPad, 5) && !clears(UA.inAppPad, 0));
  check('Chrome, Edge, Firefox, Opera and the Android browsers do not',
    !clears(UA.chromeMac) && !clears(UA.chromeWin) && !clears(UA.edgeWin) && !clears(UA.firefoxWin) && !clears(UA.firefoxMac) && !clears(UA.operaWin)
    && !clears(UA.chromeAndroid) && !clears(UA.samsung) && !clears(UA.firefoxAndroid) && !clears(UA.oldAndroid) && !clears(UA.chromeWin, 10) && !browserClearsSiteData());
  visitor();
  await continueWithPlan('lifetime');
  await later();
  browser(UA.safariPhone);
  remindToKeepPro();
  check('Safari, right after the question: nothing more', dialog() === null && toasts().length === 0);
  age(day + 60_000);
  remindToKeepPro();
  q = dialog();
  check('Safari, a day later: the question is asked again, not a line that fades',
    q?.title === 'Save Pro to your Google account' && q.confirmLabel === 'Sign in with Google' && q.cancelLabel === 'Maybe later' && toasts().length === 0
    && Date.now() - readWebPurchase().remindedAt < 60_000);
  useConfirm.getState().answer(false);
  await tick();
  remindToKeepPro();
  check('  once a day at most, and "Maybe later" is still a full answer', dialog() === null && toasts().length === 0 && pro().isPro && signIns === 0);
  age(day + 60_000);
  useConfirm.setState({ req: { title: 'Another question', message: '', confirmLabel: 'OK', danger: false, resolve: () => {} } });
  remindToKeepPro();
  check('  never over another open question: then it is the line', dialog()?.title === 'Another question' && toasts().length === 1 && /saved in this browser only/.test(toasts()[0]));
  useConfirm.setState({ req: null }); useToasts.setState({ toasts: [] });
  age(day + 60_000);
  remindToKeepPro();
  await drain();
  useConfirm.getState().answer(true);
  await until(() => useAuthStore.getState().purchasesLinked);
  check('  its sign-in button signs in and saves the purchase', signIns === 1 && readWebPurchase().linked === true && stagesOf(await drain()) === 'keep_click,link_ok');
  ownBrowser();
  await pro().unlinkAccount(); useAuthStore.setState({ account: null });
  useToasts.setState({ toasts: [] });

  // -- Signing out while RevenueCat cannot be reached: "could not ask" is not "no".
  visitor();
  const held = new WebRevenueCatProvider();
  setProProvider(held);
  await continueWithPlan('lifetime');
  await later();
  await goodSignIn(); await drain(); useToasts.setState({ toasts: [] });
  // The last yes is older than the provider trusts without asking again.
  held.ownSeen = { id: readWebPurchase().id, at: Date.now() - 10 * 60_000 };
  rc.down = true;
  await pro().unlinkAccount(); useAuthStore.setState({ account: null });
  check('signing out with RevenueCat unreachable: the browser keeps the Pro it was last seen to own', pro().isPro === true && rc.asked.length > 0);
  rc.down = false;
  visitor();
  const never = new WebRevenueCatProvider();
  setProProvider(never);
  rc.next = 'cancel';
  await continueWithPlan('lifetime');
  await goodSignIn(); await drain();
  rc.down = true;
  await pro().unlinkAccount(); useAuthStore.setState({ account: null });
  check('  an id that was last seen unpaid gives nothing then', pro().isPro === false);
  rc.down = false;
  useToasts.setState({ toasts: [] });

  // -- The purchase id is a claim ticket.
  const withId = everyUrl.filter((u) => /web(:|%3A)[0-9a-f]{6}/i.test(u));
  check('the id is in no address but RevenueCat\'s customer read', withId.length > 0 && withId.every((u) => WEB_CUSTOMER.test(u)), withId.find((u) => !WEB_CUSTOMER.test(u))?.slice(0, 60));
  check('and in no event', everyEventText.length > 0 && !everyEventText.some((text) => /web(:|%3A)[0-9a-f]{6}/i.test(text)));
  const src = (file) => readFileSync(join(root, file), 'utf8');
  check('webPurchase.ts never logs, tracks or sends anything', !/console\.|trackEvent|trackPro|fetch\(/.test(src('src/lib/webPurchase.ts')));
  const provider = src('src/lib/pro.ts').slice(src('src/lib/pro.ts').indexOf('export class WebRevenueCatProvider'));
  check('the provider never logs', !/console\./.test(provider.slice(0, provider.indexOf('\nexport ', 10) > 0 ? provider.indexOf('\nexport ', 10) : provider.length)));
  check('RevenueCat\'s closing page is skipped for a signed-out buyer only', provider.includes('...(guest ? { skipSuccessPage: true } : {})'));
  check('the provider sells without an account only when it is told to', provider.includes("if (guest && !opts.payFirst) throw new Error('Sign in with Google before buying Pro.');"));
  const askers = readdirSync(join(root, 'src'), { recursive: true }).map((f) => String(f).replaceAll('\\', '/'))
    .filter((f) => /\.tsx?$/.test(f) && /payFirst:\s*true/.test(src(`src/${f}`)));
  check('and one place tells it to: the signed-out wall\'s Continue', askers.join() === 'lib/webCheckout.ts', askers.join());
  freshBrowser();
  useAuthStore.setState({ account: null, purchasesLinked: false });
}

// ---- One plan on sale (live today: Lifetime only) -----------------------------
{
  console.log('single plan');
  const rc = globalThis.__rc;
  const lifetimeOnly = { ...offeringsBody, offerings: [{ ...offeringsBody.offerings[0], packages: [{ identifier: '$rc_lifetime', platform_product_identifier: 'prod_l' }] }] };
  const one = await loadSignedOutWebPlans(async (url) => String(url).includes('/offerings')
    ? { ok: true, status: 200, json: async () => lifetimeOnly }
    : { ok: true, status: 200, json: async () => productBodies.prod_l });
  check('a Lifetime-only catalogue yields exactly one plan with its price', one.length === 1 && one[0].id === 'lifetime' && /69[.,]99/.test(one[0].priceLabel));
  const input = { native: false, webBilling: true, signedIn: false, handoff: false, plans: [], signedOutPlans: one };
  check('the wall gets that one plan (price + Continue button), not an empty list', wallPlans(input).length === 1 && isSignedOutPlanWall(input));
  const modal = readFileSync(join(root, 'src/components/ProUpsellModal.tsx'), 'utf8');
  check('the sheet shows Continue for one signed-out plan, a grid only for two or more',
    modal.includes('shownPlans.length === 1 && (!signedIn || checkoutHandoff)') && modal.includes('shownPlans.length > 1')
    && modal.includes('showContinue && selectedPlan') && modal.includes('!showSingleSignedOutPlan && ('));
  check('zero plans keeps the plain sign-in button', wallPlans({ ...input, signedOutPlans: [] }).length === 0);
  check('under the button the sheet says which way this browser buys',
    modal.includes('const payFirst = useMemo(() => signedOutWall && canPayFirst(), [signedOutWall, open]);')
    && modal.includes("{payFirst && selectedPlan.id === 'lifetime'")
    && modal.includes("? t('Pay by card, no account needed. Sign in afterwards to use Pro on Android and other browsers.')")
    && modal.includes(": t('Sign in with Google to pay by card. Pro then works on web and Android.')"));
  check('and someone who owns Pro already can sign in instead of paying',
    modal.includes('{signedOutWall && showContinue && (') && modal.includes('onClick={() => { void signInFromWall(); }}') && modal.includes("t('Already have Pro? Sign in')"));
  check('the plain button of the price-less wall still signs in', modal.includes('const onPrimaryAction = needsAccount ? signInFromWall : purchaseAndOfferLink;'));

  // Pro entry buttons (toolbar, canvas chip, home screen): "Pro · <price>" on
  // the web only, and today's plain "Pro" whenever there is no single price.
  const entry = { native: false, webBilling: true, signedIn: false, plans: [], signedOutPlans: one };
  check('entry button: one web plan loaded -> its formatted price', entryPriceLabel(entry) === one[0].priceLabel && /69[.,]99/.test(entryPriceLabel(entry)));
  check('entry button: no price loaded (offline / fetch failed) -> unchanged button', entryPriceLabel({ ...entry, signedOutPlans: [] }) === null);
  check('entry button: several plans on sale -> unchanged button', entryPriceLabel({ ...entry, signedOutPlans: [...one, { ...one[0], id: 'yearly' }] }) === null);
  check('entry button: Android/iOS -> unchanged, even with a plan', entryPriceLabel({ ...entry, native: true, plans: one }) === null);
  check('entry button: web without a billing key -> unchanged', entryPriceLabel({ ...entry, webBilling: false, plans: one }) === null);
  check('entry button: blank price string -> unchanged', entryPriceLabel({ ...entry, signedOutPlans: [{ ...one[0], priceLabel: ' ' }] }) === null);
  check('entry button: signed in reads the account ladder', entryPriceLabel({ ...entry, signedIn: true, signedOutPlans: [], plans: one }) === one[0].priceLabel
    && entryPriceLabel({ ...entry, signedIn: true }) === null);
  const hook = readFileSync(join(root, 'src/components/useProEntryPrice.ts'), 'utf8');
  check('entry button hook is web-only and loads lazily, once', /!native && isWebBillingConfigured\(\)/.test(hook)
    && /useEffect\(/.test(hook) && /entryLoadStarted/.test(hook) && /loadSignedOutPlans\(\)/.test(hook) && !/trackEvent|trackPro/.test(hook));
  for (const [file, cls] of [['src/components/Toolbar.tsx', 'toolbar-pro'], ['src/App.tsx', 'pro-chip'], ['src/components/ProjectsScreen.tsx', 'ps-pro-btn']]) {
    const src = readFileSync(join(root, file), 'utf8');
    const at = src.indexOf(cls);
    const button = src.slice(at, src.indexOf('</button>', at));
    check(`${cls}: plain "Pro" + "Unlock Pro" when there is no price`, src.includes('useProEntryPrice()')
      && button.includes(": t('Unlock Pro')") && button.includes(": 'Pro'"));
  }

  // Pay first: a new visitor buys the single plan with no account.
  freshBrowser();
  rc.configs.length = 0; rc.purchases.length = 0; rc.owned = false; rc.next = 'pay';
  setProProvider(new WebRevenueCatProvider());
  useProStore.setState({ isPro: false, busy: false, plans: [], signedOutPlans: one, pendingPlanID: null, checkoutHandoff: false, upsellOpen: true });
  let googleOpened = 0;
  useAuthStore.setState({ account: null, busy: false, purchasesLinked: false, signIn: async () => { googleOpened++; } });
  await drain();
  await continueWithPlan(one[0].id);
  check('a new visitor buys the single plan with no sign-in, for the browser\'s own id, never the placeholder id',
    googleOpened === 0 && rc.purchases.length === 1 && WEB_ID.test(rc.purchases[0].user) && rc.purchases[0].pkg === 'l'
    && !rc.configs.includes('homedesignerapp-web-pricing') && useProStore.getState().isPro);
  check('funnel: checkout_open, paid', stagesOf(await drain()) === 'checkout_open,paid');
  useConfirm.getState().answer(false);

  // Sign-in first, where Pro was on in the browser before: as it always was.
  hadProBefore();
  rc.configs.length = 0; rc.purchases.length = 0; rc.owned = false; rc.next = 'pay';
  setProProvider(new WebRevenueCatProvider());
  useProStore.setState({ isPro: false, busy: false, plans: [], signedOutPlans: one, pendingPlanID: null, checkoutHandoff: false, upsellOpen: true });
  const acct = { subject: 'sub-1p', email: null, name: null, imageUrl: null };
  useAuthStore.setState({ account: null, busy: false, purchasesLinked: false, signIn: async () => {
    useAuthStore.setState({ account: acct });
    await useProStore.getState().linkAccount({ appUserID: 'google:sub-1p', email: null, displayName: null });
    useAuthStore.setState({ purchasesLinked: true });
  } });
  await drain();
  await continueWithPlan(one[0].id);
  check('after sign-in the single plan is bought for google:<sub>, never the placeholder id',
    rc.purchases.length === 1 && rc.purchases[0].user === 'google:sub-1p' && rc.purchases[0].pkg === 'l'
    && !rc.configs.includes('homedesignerapp-web-pricing'), JSON.stringify(rc));
  check('funnel stages are the same as for the grid', stagesOf(await drain()) === 'signin_click,signin_ok,checkout_open,paid');
  freshBrowser();
}

// ---- pro_checkout carries a stage and nothing else ---------------------------
{
  console.log('pro_checkout payload');
  check('fifteen stages, exactly', PRO_CHECKOUT_STAGES.join() === 'signin_click,signin_ok,checkout_open,paid,cancel,signin_turned_back,signin_google_error,signin_not_valid,keep_click,link_ok,link_other,link_fail,double_pro,form_ready,form_not_loaded');
  await drain();
  trackEvent('pro_checkout', 'yearly');
  trackEvent('pro_checkout', 'price:29.99');
  trackEvent('pro_checkout', 'google:sub-9');
  trackEvent('pro_checkout', 'a@example.test');
  trackEvent('pro_checkout');
  for (const stage of PRO_CHECKOUT_STAGES) trackEvent('pro_checkout', stage);
  const events = await drain();
  check('anything that is not a stage is dropped; each stage goes out once', stagesOf(events) === PRO_CHECKOUT_STAGES.join(), stagesOf(events));
  check('each event is exactly { event, detail }', events.every((e) => Object.keys(e).sort().join() === 'detail,event'));

  // Every pro_checkout call in the source passes a literal stage.
  const sources = ['src/lib/pro.ts', 'src/lib/webCheckout.ts', 'src/components/ProUpsellModal.tsx', 'src/store/proStore.ts', 'src/store/authStore.ts']
    .map((p) => [p, readFileSync(join(root, p), 'utf8')]);
  const calls = sources.flatMap(([p, text]) => [...text.matchAll(/trackProCheckout\(([^)]*)\)/g)].map((m) => [p, m[1]]));
  check('every trackProCheckout call passes a literal stage',
    calls.length >= 6 && calls.every(([, arg]) => PRO_CHECKOUT_STAGES.some((s) => arg === `'${s}'`)), JSON.stringify(calls));
  check("nothing else sends 'pro_checkout'", sources.every(([, text]) => !/trackEvent\(\s*'pro_checkout'/.test(text)));
  const pro = sources[0][1];
  const playStart = pro.indexOf('class DirectPlayProvider');
  const webStart = pro.indexOf('class WebRevenueCatProvider');
  check('the Android purchase path never fires pro_checkout', !/trackProCheckout/.test(pro.slice(playStart, webStart)));
  const ev = readFileSync(join(root, 'src/lib/events.ts'), 'utf8');
  const fn = ev.slice(ev.indexOf('export function trackProCheckout'), ev.indexOf('export function initEvents'));
  check('trackProCheckout returns on a native platform before sending (EXEC cycle 130, web only)',
    /if \(Capacitor\.isNativePlatform\(\)\) return;/.test(fn) && fn.indexOf('isNativePlatform') < fn.indexOf("trackEvent('pro_checkout'"));
}

rmSync(dir, { recursive: true, force: true });
if (failures) {
  console.log(`\nWEB WALL: ${failures} failing`);
  process.exit(1);
}
console.log('\nWEB WALL: all green');
process.exit(0);
