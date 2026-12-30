// Promo-code entitlement check.
//
// Google grants a promo-code redemption to the PLAY ACCOUNT: the user leaves
// the app, redeems in the Play Store, and comes back. Nothing pushes that to
// us, so `recheck()` runs on every return to the foreground. The rules it has
// to obey are easy to get wrong and expensive when wrong:
//
//   * it must NEVER clear an existing entitlement — a flaky read on resume
//     revoking a paid unlock is far worse than a promo code taking one more
//     resume to show up;
//   * it must not call syncPurchases() on lifecycle events: RevenueCat owns the
//     Billing integration and performs its own foreground purchase query;
//   * it must be rate limited, because resume fires on every screen unlock;
//   * a thrown provider (offline) must not burn the rate limit.
//
//   node tests/billing.mjs
import { writeFileSync, mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { removeAtExit } from './temp-dir.mjs';
import { build } from 'esbuild';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const rootImport = root.replaceAll('\\', '/');
const dir = mkdtempSync(join(tmpdir(), 'hdbilling-'));
removeAtExit(dir);
const entry = join(root, '.billing-entry.tmp.ts');
writeFileSync(entry, `
export { useProStore } from '${rootImport}/src/store/proStore.ts';
export { setProProvider, requirePro, playPackage, playStoreProduct, playPlansFromProducts, describeMissingProduct, webPlansFromOfferings, collectStoreDiagnostics, resolveWebEntitlement, isTransientPlayError, playFailureStage, playFailureKind, runPlayTries, isRetryableBeforeSheet, reachedPlaySheet, notePlaySheet, PLAY_MAX_TRIES, PLAY_RETRY_DELAYS_MS, PLAY_RETRY_BUDGET_MS, PLAY_RECONNECT_TIMEOUT_MS } from '${rootImport}/src/lib/pro.ts';
export { billingErrorDetail } from '${rootImport}/src/lib/events.ts';
export { purchaseFailureMessage, pendingPaymentNotice } from '${rootImport}/src/store/proStore.ts';
export { useConfirm, useToasts } from '${rootImport}/src/lib/ui.ts';
export { isPendingProPurchase } from '${rootImport}/src/lib/playBilling.ts';
`);

const out = join(dir, 'bundle.mjs');
let mod;
try {
  // esbuild JS API, not the bin shim: on Unix the installer replaces
  // node_modules/esbuild/bin/esbuild with the native binary, which `node`
  // cannot run. The API works on every platform. Same trick as
  // tests/geometry.mjs.
  await build({
    entryPoints: [entry], bundle: true, format: 'esm', platform: 'node',
    define: { 'import.meta.env': '{"BASE_URL":"/","DEV":false,"PROD":true}' },
    outfile: out,
  });
  // The store reads localStorage and Capacitor's platform probe at import time.
  const store = new Map();
  globalThis.localStorage ??= {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  globalThis.window ??= globalThis;
  globalThis.document ??= { documentElement: { lang: 'en' } };
  mod = await import(pathToFileURL(out));
} finally {
  rmSync(entry, { force: true });
}

const { useProStore, setProProvider, requirePro, playPackage, playStoreProduct, describeMissingProduct, webPlansFromOfferings, collectStoreDiagnostics, resolveWebEntitlement } = mod;

let failures = 0;
const check = (name, ok, detail = '') => {
  if (ok) {
    console.log(`PASS  ${name}`);
  } else {
    failures++;
    console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
};

{
  let cloudCalls = 0;
  const fromCloud = await resolveWebEntitlement(
    async () => false,
    async () => { cloudCalls++; return true; },
  );
  check('web account restore: cloud entitlement unlocks automatically', fromCloud && cloudCalls === 1);

  cloudCalls = 0;
  const fromWeb = await resolveWebEntitlement(
    async () => true,
    async () => { cloudCalls++; return false; },
  );
  check('web account restore: web entitlement avoids the fallback', fromWeb && cloudCalls === 0);

  const afterFailure = await resolveWebEntitlement(
    async () => { throw new Error('offline'); },
    async () => true,
  );
  check('web account restore: SDK failure still checks the verified account', afterFailure);
}

/** A provider that records what was asked of it. */
function fakeProvider({ entitled = false, synced = false, throws = false } = {}) {
  const calls = { init: 0, isEntitled: 0, sync: 0 };
  return {
    calls,
    async init() { calls.init++; if (throws) throw new Error('offline'); },
    async isEntitled() { calls.isEntitled++; return entitled; },
    async sync() { calls.sync++; return synced; },
    async getPrice() { return null; },
    async getPlans() { return []; },
    async purchase() { return false; },
    async restore() { return false; },
    async identify() { return false; },
    async disconnect() { return false; },
  };
}

// recheck() is rate limited against the wall clock, and the limiter is
// module-private by design. Drive time rather than reaching into the module:
// that also makes the throttle itself testable instead of untestable.
let clock = Date.now();
Date.now = () => clock;

/** Start a case: back past the rate limit, with a known entitlement. */
const reset = (isPro) => {
  clock += 10 * 60_000;
  useProStore.setState({ isPro, upsellFeature: null });
};

// --- a promo redeemed while the app was CLOSED --------------------------------
// RevenueCat performs its own Play query on foreground. refresh() must read the
// entitlement it publishes without starting a second manual sync.
{
  reset(false);
  const p = fakeProvider({ entitled: true, synced: true });
  setProProvider(p);
  await useProStore.getState().refresh();
  check('promo: a code redeemed while the app was closed is found on launch',
    useProStore.getState().isPro === true);
  check('promo: startup reads RevenueCat without forcing a manual sync',
    p.calls.isEntitled === 1 && p.calls.sync === 0);
}
{
  // …but the sync must not become the only signal: a provider without one still
  // has to fall back, and the price/plan lookups must still run either way.
  reset(false);
  const p = fakeProvider({ entitled: true });
  delete p.sync;
  setProProvider(p);
  await useProStore.getState().refresh();
  check('promo: startup still works for a provider that cannot sync',
    useProStore.getState().isPro === true && p.calls.isEntitled === 1);
}

// --- a promo code redeemed outside the app is picked up ---------------------
{
  reset(false);
  const p = fakeProvider({ entitled: true, synced: true });
  setProProvider(p);
  const unlocked = await useProStore.getState().recheck();
  check('promo: a purchase granted outside the app unlocks Pro', unlocked === true && useProStore.getState().isPro === true);
  check('promo: resume reads the foreground result without forcing a manual sync',
    p.calls.sync === 0 && p.calls.isEntitled === 1);
}

// --- nothing to find --------------------------------------------------------
{
  reset(false);
  const p = fakeProvider({ synced: false });
  setProProvider(p);
  const unlocked = await useProStore.getState().recheck();
  check('promo: no redemption leaves a free user free', unlocked === false && useProStore.getState().isPro === false);
}

// --- an existing entitlement is untouchable ---------------------------------
{
  reset(true);
  const p = fakeProvider({ synced: false });
  setProProvider(p);
  const unlocked = await useProStore.getState().recheck();
  check('promo: a Pro user is never downgraded by a resume check', unlocked === false && useProStore.getState().isPro === true);
  check('promo: a Pro user costs no store round trip at all', p.calls.init === 0 && p.calls.sync === 0);
}

// --- resume fires on every unlock; this must not hammer the store -----------
{
  reset(false);
  const p = fakeProvider({ synced: false });
  setProProvider(p);
  await useProStore.getState().recheck();
  await useProStore.getState().recheck();
  await useProStore.getState().recheck();
  check('promo: repeated resumes are rate limited to one check',
    p.calls.isEntitled === 1 && p.calls.sync === 0,
    `read called ${p.calls.isEntitled}×; sync called ${p.calls.sync}×`);
}

// --- offline must be retried, not silently swallowed for a minute -----------
{
  reset(false);
  const offline = fakeProvider({ throws: true });
  setProProvider(offline);
  const first = await useProStore.getState().recheck();
  const p = fakeProvider({ entitled: true, synced: true });
  setProProvider(p);
  const second = await useProStore.getState().recheck();
  check('promo: a failed check does not burn the rate limit', first === false && second === true, `retry gave ${second}`);
}

// --- a provider with no out-of-app redemption path still works --------------
{
  reset(false);
  const p = fakeProvider({ entitled: true });
  delete p.sync;
  setProProvider(p);
  const unlocked = await useProStore.getState().recheck();
  check('promo: a provider without sync() falls back to a plain read', unlocked === true && p.calls.isEntitled === 1);
}

// --- no native store call may be awaited without a bound --------------------
//
// Google Play Billing can leave a promise pending FOREVER when its service
// connection cannot be established (sideloaded build, wedged Play Services, no
// Play account). The plugin reports that as silence, not as an error, so an
// unguarded `await` is an unbounded hang: the buy button spins with Restore
// disabled beside it and the user has no way forward. Reported on 1.22.0 as
// "hit the buy subscription button and it hangs."
//
// A comment asking future code to remember this would not survive. This walks
// the real source instead: for every `Purchases.<method>(` call, it climbs the
// enclosing parentheses and fails unless one of them belongs to a
// `withTimeout(`. Verified by fault injection — unwrapping any single call
// makes this fail.
{
  const whole = readFileSync(join(root, 'src/lib/pro.ts'), 'utf8');
  // Only the NATIVE provider talks to Play Billing. The web provider is
  // RevenueCat Web Billing over Stripe — ordinary HTTP, which fails rather
  // than hangs — so policing it would be noise.
  const from = whole.indexOf('class DirectPlayProvider');
  const to = whole.indexOf('class WebRevenueCatProvider');
  if (from < 0 || to < 0 || to < from) throw new Error('pro.ts no longer has the two provider classes');
  const src = whole.slice(from, to);
  const GUARDED = /PlayBilling\.(connect|getProduct|purchase)\s*\(/g;

  /** True when `idx` sits inside the argument list of some `withTimeout(`. */
  const insideWithTimeout = (text, idx) => {
    let depth = 0;
    for (let i = idx - 1; i >= 0; i--) {
      const c = text[i];
      if (c === ')') depth++;
      else if (c === '(') {
        // An unbalanced '(' is a call we are nested inside. Whose is it?
        if (depth === 0) {
          if (/withTimeout\s*$/.test(text.slice(Math.max(0, i - 20), i))) return true;
        } else depth--;
      }
    }
    return false;
  };

  const unguarded = [];
  for (const m of src.matchAll(GUARDED)) {
    if (!insideWithTimeout(src, m.index)) {
      unguarded.push(`${m[1]} at char ${m.index}`);
    }
  }
  check('every native store call is wrapped in withTimeout()', unguarded.length === 0, unguarded.join(', '));

  // The purchase sheet is driven by a human typing a password, so its bound has
  // to be far longer than a read's — a short one would cancel real purchases.
  const purchaseBound = /export const PURCHASE_TIMEOUT_MS = ([\d_]+)/.exec(whole);
  const readBound = /const STORE_TIMEOUT_MS = ([\d_]+)/.exec(whole);
  const asNum = (m) => (m ? Number(m[1].replace(/_/g, '')) : 0);
  check('the purchase bound is far longer than the read bound',
    asNum(purchaseBound) >= 60_000 && asNum(purchaseBound) > asNum(readBound) * 4,
    `purchase ${asNum(purchaseBound)}ms vs read ${asNum(readBound)}ms`);

  // A timeout must not be reported to the user as a failed purchase: Promise
  // .race stops us waiting, it cannot cancel a transaction Play already took.
  check('a timed-out purchase re-checks entitlement before reporting failure',
    /!== PURCHASE_TIMEOUT[\s\S]{0,600}?this\.owned\(\)/.test(src));
}

// --- checkout identity and Android Activity contract -----------------------
// Google authentication must not sit in front of native Play checkout. A
// RevenueCat anonymous customer can purchase immediately and be linked later;
// web billing still requires the account used for cross-device access.
//
// RevenueCat's Capacitor Android integration also requires `standard` or
// `singleTop`: Play and banking apps can background HomeDesigner during a
// purchase, and `singleTask` can prevent the result reaching the SDK.
{
  const modal = readFileSync(join(root, 'src/components/ProUpsellModal.tsx'), 'utf8');
  check('native checkout reaches Play Billing without a Google sign-in gate',
    modal.includes('const requiresAccount = webBilling') &&
      modal.includes('const needsAccount = requiresAccount && !account') &&
      modal.includes('const onPrimaryAction = needsAccount ? signInFromWall : purchaseAndOfferLink'));
  check('anonymous buyers are offered cross-platform account linking after purchase',
    modal.includes('Pro is active on this device. Sign in to use it on web and other devices.') &&
      modal.includes("{ label: t('Sign in'), onClick: () => { void signIn(); } }"));
  check('web buyers can identify on Android without starting a Play purchase',
    modal.includes("native && !account") &&
      modal.includes("Bought on web? Sign in to unlock Pro") &&
      modal.includes("onClick={() => { void signIn(); }}"));
  check('native restore works without a Google account',
    modal.includes('{(native || (webBilling && account)) && ('));

  // Android now sells the same ladder as web, so the plan grid must not be
  // web-only — but a store offering only the lifetime unlock keeps the single
  // button rather than rendering a grid of one.
  check('the plan grid is offered on Android too',
    modal.includes('const showPlanChoices = (native || webBilling) && shownPlans.length > 1') &&
      readFileSync(join(root, 'src/lib/webCheckout.ts'), 'utf8').includes('if (i.native) return i.plans;'));

  const proProvider = readFileSync(join(root, 'src/lib/pro.ts'), 'utf8');
  check('native checkout bypasses offerings and package lookup end to end',
    proProvider.includes('new DirectPlayProvider()') &&
      proProvider.includes('PlayBilling.getProduct({ productId: plan.productId, productType: plan.productType })') &&
      proProvider.includes('PlayBilling.purchase({ productId: plan.productId, productType: plan.productType })'));

  // Monthly and Yearly were live in Play Console for months while the app
  // could only sell Lifetime: the provider returned one plan and refused any
  // other. These pin the ladder so that cannot silently come back.
  check('Android no longer refuses the subscription plans',
    !proProvider.includes('lifetime purchase only'));
  const playProduct = (identifier, priceString, priceAmountMicros) =>
    ({ identifier, title: identifier, description: '', priceString, priceAmountMicros, currencyCode: 'EUR' });
  const ladder = mod.playPlansFromProducts([
    playProduct('pro_monthly', '€1.99', 1_990_000),
    playProduct('pro_yearly', '€4.99', 4_990_000),
    playProduct('pro_lifetime', '€6.99', 6_990_000),
  ]);
  check('Android offers monthly, yearly and lifetime, in that order',
    ladder.map((plan) => plan.id).join() === 'monthly,yearly,lifetime' &&
      ladder.map((plan) => plan.priceLabel).join() === '€1.99,€4.99,€6.99' &&
      ladder.every((plan) => plan.currency === 'EUR' && plan.priceMicros > 0));
  const lifetimeOnly = mod.playPlansFromProducts([null, null, playProduct('pro_lifetime', '€6.99', 6_990_000)]);
  check('a country where Play withholds the subscriptions still sells lifetime',
    lifetimeOnly.length === 1 && lifetimeOnly[0].id === 'lifetime');
  check('a subscription Play lists without a price is not advertised',
    mod.playPlansFromProducts([
      { identifier: 'pro_monthly', title: '', description: '' },
      playProduct('pro_yearly', '€4.99', 4_990_000),
      null,
    ]).map((plan) => plan.id).join() === 'yearly');
  check('the release diagnostic uses the same direct Play product query',
    proProvider.includes('PlayBilling.getProduct({ productId: PLAY_PRO_PRODUCT_ID })') &&
      proProvider.includes('billing FAILED:') &&
      !proProvider.includes('window.alert(report)'));

  const nativePlugin = readFileSync(join(root,
    'android/app/src/main/java/com/homedesigner/app/PlayBillingPlugin.java'), 'utf8');
  check('native purchase launches Google BillingClient directly',
    nativePlugin.includes('billingClient.launchBillingFlow(getActivity(), flow)') &&
      nativePlugin.includes('@CapacitorPlugin(name = "PlayBilling")'));
  check('native product query uses one-time purchase offers',
    nativePlugin.includes('getOneTimePurchaseOfferDetailsList()') &&
      nativePlugin.includes('offer.getOfferToken()') &&
      nativePlugin.includes('.setOfferToken(offerToken)'));
  check('native checkout can query and buy a subscription base plan',
    nativePlugin.includes('.setProductType(billingType(productType))') &&
      nativePlugin.includes('getSubscriptionOfferDetails()') &&
      nativePlugin.includes('plan.getOfferToken()') &&
      nativePlugin.includes('if (offer.getOfferId() == null) return offer;'));
  check('a subscription is priced by its recurring phase',
    nativePlugin.includes('phases.get(phases.size() - 1)') &&
      nativePlugin.includes('phase.getFormattedPrice()'));
  check('point purchases are bound to the signed-in account',
    nativePlugin.includes('setObfuscatedAccountId(obfuscatedAccountId)'));
  check('native timeout invalidates late purchase callbacks',
    nativePlugin.includes('purchaseGeneration += 1;') &&
      nativePlugin.includes('isCurrentPurchase(call, generation)'));
  check('every queued native connection receives its own failure',
    nativePlugin.includes('List<ConnectionWaiter>') &&
      nativePlugin.includes('waiter.failed.fail(result)'));

  const playBridge = readFileSync(join(root, 'src/lib/playBilling.ts'), 'utf8');
  check('native ownership accepts lifetime and subscription Pro products',
    playBridge.includes("'pro_lifetime', 'pro_yearly', 'pro_monthly'") &&
      playBridge.includes('purchase.products.some') &&
      !playBridge.includes("'pro_unlock'"));
  check('native ownership queries one-time purchases and promo subscriptions',
    nativePlugin.includes('BillingClient.ProductType.INAPP') &&
      nativePlugin.includes('BillingClient.ProductType.SUBS') &&
      nativePlugin.includes('queryAllPurchases'));

  const worker = readFileSync(join(root, 'workers/design-sync/src/index.ts'), 'utf8');
  check('the Worker verifies and acknowledges Play receipts',
    worker.includes('/purchases/productsv2/tokens/') &&
      worker.includes(':acknowledge'));
  check('the Worker grants only the three live Pro products',
    worker.includes("const PLAY_PRO_PRODUCTS = new Set(['pro_lifetime', 'pro_yearly', 'pro_monthly']);"));
  check('the Worker verifies and acknowledges promo subscriptions',
    worker.includes('/purchases/subscriptionsv2/tokens/') &&
      worker.includes('/purchases/subscriptions/${encodeURIComponent(productId)}/tokens/') &&
      worker.includes('activePlaySubscriptionProduct'));
  const aiRender = readFileSync(join(root, 'src/lib/aiRender.ts'), 'utf8');
  check('the app and Worker derive the same private Play account binding',
    aiRender.includes('homedesigner-play:${subject}') &&
      aiRender.includes('const obfuscatedAccountId = await playAccountId(subject)') &&
      aiRender.includes('obfuscatedAccountId,') &&
      worker.includes('homedesigner-play:${subject}') &&
      worker.includes('verified.obfuscatedAccountId !== await playAccountId(identity.subject)'));
  check('point receipts are credited then consumed on the trusted backend',
    worker.includes('await creditPurchase(') &&
      worker.includes('/tokens/${encodeURIComponent(purchaseToken)}:consume') &&
      worker.indexOf('const credited = await creditPurchase(') < worker.indexOf('await consumePlayPurchase(') &&
      !nativePlugin.includes('consumePoints(PluginCall call)'));
  check('Stripe web and Play receipts feed one entitlement endpoint',
    worker.includes('const play = await playEntitled(env, subject)') &&
      worker.includes('const web = await revenueCatEntitled(env, subject)'));
  check('a linked Play purchase unlocks the web provider',
    proProvider.includes('return resolveWebEntitlement(async () => {') &&
      proProvider.includes('return hasProEntitlement(customerInfo);'));
  check('a signed-in Android purchase is linked immediately',
    /if \(this\.accountLinked\)[\s\S]{0,300}?linkPlayPurchases/.test(proProvider));

  // The buy button must not be gated on auth-store busy. `authBusy` also covers
  // BACKGROUND account sync, and while it was OR'd into the button's state a
  // sync that never settled left the primary button rendering a bare spinner
  // AND disabled. Reported with a screenshot of a spinning "Unlock Pro" and
  // "No but i never click anything": no purchase was ever started, so no Play
  // sheet could ever open and nothing ever timed out. Sign-in may wait on auth;
  // buying may not.
  check('the buy button is not disabled by background account sync',
    modal.includes('const actionBusy = checkoutHandoff || (needsAccount ? authBusy : busy);'),
    'actionBusy folds authBusy into checkout again');

  // The strand itself: unbounded network. Every `busy` flag clears in a
  // `finally`, which is worthless if the awaited promise never settles.
  const cloud = readFileSync(join(root, 'src/lib/cloudSync.ts'), 'utf8');
  check('every cloud request is bounded',
    !/[^h]\bfetch\(`\$\{SYNC_URL\}/.test(cloud) && cloud.includes('function fetchWithTimeout'),
    'a raw fetch() to the sync Worker can hang forever');
  const auth = readFileSync(join(root, 'src/store/authStore.ts'), 'utf8');
  check('no auth path awaits an unbounded promise',
    !/await Promise\.allSettled/.test(auth) && !/await signInWithGoogle\(\)/.test(auth),
    'an unbounded await can strand busy and freeze the Pro sheet');

  const manifest = readFileSync(join(root, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
  check('Android uses purchase-result-safe singleTop launch mode',
    manifest.includes('android:launchMode="singleTop"') && !manifest.includes('android:launchMode="singleTask"'));
}

// --- Android must only ever be handed a package Play can sell ---------------
//
// A RevenueCat package holds one product PER app, so one offering can carry a
// Play product, a Web Billing product and a Test Store product side by side.
// This project's CURRENT offering (`default`) carries only the latter two; the
// Play `pro_unlock` sits in a different, non-current offering. Selecting
// `availablePackages[0]` therefore picks a product Play has never heard of —
// and Play does not report that as an error. No sheet opens, the promise never
// settles, and the buy button spins until the 180s bound: reported twice as
// "clicking on the 'unlock pro' button hangs ... 'still waiting for the play
// store'", with $0 ever reaching RevenueCat.
//
// Fault-injected: reverting either call site to firstAvailablePackage fails
// this, and so does dropping the identifier match.
{
  const whole = readFileSync(join(root, 'src/lib/pro.ts'), 'utf8');
  const from = whole.indexOf('class RevenueCatProvider');
  const to = whole.indexOf('class WebRevenueCatProvider');
  const native = whole.slice(from, to);

  check('Android selects its package by Play product id, not by position',
    /const PLAY_PLAN_PRODUCTS/.test(whole) && /function playPackage\(/.test(whole));
  check('Android checkout never falls back to a positional package',
    !/firstAvailablePackage/.test(native),
    'firstAvailablePackage still reachable from the native provider');
  check('every Play plan maps to a distinct product id',
    new Set(['pro_monthly', 'pro_yearly', 'pro_lifetime']
      .filter((id) => whole.includes(`productID: '${id}'`))).size === 3);
  // pro_unlock is promo-only: Google will not reprice a product with a live
  // promotion, so it must never be offered for sale again — while still
  // granting Pro to everyone who already holds it, via the entitlement.
  check('the promo-only pro_unlock is never sellable',
    !/productID: 'pro_unlock'/.test(whole));

  // Play appends the purchase option / base plan to a product id, so an exact
  // match alone would miss `pro_unlock:prounlock`.
  check('the Play product match tolerates the purchase-option suffix',
    /startsWith\(`\$\{productID\}:`\)/.test(whole));

  // Exercise the real selector against the shape the dashboard actually serves.
  // A real package always carries a price; `priceless` below covers the case
  // where Play could not supply one.
  const pkgs = (...ids) => ({
    availablePackages: ids.map((id) => ({ product: { identifier: id, priceString: '$64.99' } })),
  });
  const webOnlyCurrent = {
    current: pkgs('pro_monthly_web'),
    all: { default: pkgs('pro_monthly_web'), 'Pro unlcok': pkgs('pro_lifetime') },
  };
  check('a web-only current offering still resolves to the Play product',
    playPackage(webOnlyCurrent)?.product.identifier === 'pro_lifetime');
  check('a suffixed Play product id still resolves',
    playPackage({ all: { o: pkgs('pro_lifetime:prolifetime') } })?.product.identifier === 'pro_lifetime:prolifetime');
  check('no Play product means no purchase attempt at all',
    playPackage({ current: webOnlyCurrent.current, all: { default: webOnlyCurrent.all.default } }) === null);

  // The ladder: each plan must resolve to ITS OWN product, never a neighbour's —
  // charging for the wrong tier is the one outcome worse than not selling.
  const ladder = { current: pkgs('pro_monthly', 'pro_yearly', 'pro_lifetime'), all: {} };
  check('each plan buys its own Play product',
    playPackage(ladder, 'monthly')?.product.identifier === 'pro_monthly' &&
      playPackage(ladder, 'yearly')?.product.identifier === 'pro_yearly' &&
      playPackage(ladder, 'lifetime')?.product.identifier === 'pro_lifetime');
  check('an unnamed plan defaults to lifetime, not to the first package',
    playPackage(ladder)?.product.identifier === 'pro_lifetime');
  check('a plan whose product is missing never silently buys another',
    playPackage({ current: pkgs('pro_lifetime'), all: {} }, 'yearly') === null);

  const directProducts = ['pro_monthly', 'pro_yearly', 'pro_lifetime'].map((identifier) => ({
    identifier,
    priceString: '$6.99',
    productCategory: 'NON_SUBSCRIPTION',
  }));
  check('direct Play products default to the lifetime unlock',
    playStoreProduct(directProducts)?.identifier === 'pro_lifetime');
  check('direct Play products preserve the selected plan',
    playStoreProduct(directProducts, 'monthly')?.identifier === 'pro_monthly' &&
      playStoreProduct(directProducts, 'yearly')?.identifier === 'pro_yearly');
  check('direct checkout refuses a missing or priceless product',
    playStoreProduct(directProducts.filter((p) => p.identifier !== 'pro_yearly'), 'yearly') === null &&
      playStoreProduct([{ identifier: 'pro_lifetime', priceString: '' }]) === null);

  // RevenueCat reads a one-time product's price from Play's backwards-compatible
  // purchase option alone (getOneTimePurchaseOfferDetails, singular). When Play
  // has none to report the package still arrives — just priceless — and handing
  // that to purchasePackage opens no sheet and never settles: the 180-second
  // spinner reported as "infinite spin before I even get a buy button".
  // getPlans already refuses to advertise a priceless product; checkout has to
  // refuse to buy one, or the two disagree about what is sellable.
  const priceless = { current: { availablePackages: [{ product: { identifier: 'pro_lifetime' } }] }, all: {} };
  check('a priceless Play package is never handed to checkout',
    playPackage(priceless) === null && playPackage(priceless, 'lifetime') === null);
  check('an empty price string is refused as well as a missing one',
    playPackage({ current: { availablePackages: [{ product: { identifier: 'pro_lifetime', priceString: '' } }] }, all: {} },
      'lifetime') === null);
  // A priceless package must be SKIPPED, not abort the search: the sellable
  // product may sit behind it in another offering.
  check('a priceless package does not mask a sellable one behind it',
    playPackage({
      current: { availablePackages: [{ product: { identifier: 'pro_lifetime' } }] },
      all: { 'Pro unlcok': pkgs('pro_lifetime') },
    }, 'lifetime')?.product.priceString === '$64.99');
  check('checkout and the plan list agree on what is sellable',
    /priceString/.test(whole.slice(whole.indexOf('function playPackageForProduct'),
      whole.indexOf('export function playPackage'))),
    'playPackageForProduct no longer requires a price');

  // With device logs unavailable for anyone but us, and multiple users hitting
  // this at once, the "not available" error has to name its own cause. The three
  // causes have completely different fixes and were previously indistinguishable.
  check('an empty store says the store returned nothing',
    /returned no products/.test(describeMissingProduct({ current: null, all: {} })));
  check('a store offering only foreign products says so',
    / 1 product\(s\), none of them the one this app sells/.test(
      describeMissingProduct({ current: pkgs('pro_unlock'), all: {} })));
  check('a priceless but correct product is reported as priceless, not missing',
    /without a price/.test(describeMissingProduct(
      { current: { availablePackages: [{ product: { identifier: 'pro_lifetime' } }] }, all: {} })));
  check('the cause is named per plan, not just for the default',
    /without a price/.test(describeMissingProduct(
      { current: { availablePackages: [{ product: { identifier: 'pro_yearly' } }] }, all: {} }, 'yearly')));

  // --- web price and customer-entered discount codes -----------------------
  // The offering is now the only price source. Discounts are entered and
  // validated by RevenueCat checkout instead of being mirrored as unprovable
  // arithmetic in the app.
  const webPkg = (identifier, formattedPrice, amountMicros) => ({
    lifetime: { webBillingProduct: { identifier, price: { formattedPrice, amountMicros, currency: 'USD' } } },
  });
  const aligned = webPlansFromOfferings({ current: webPkg('pro_lifetime_web_v3', '$6.99', 6990000), all: {} })[0];
  check('the web offering price is rendered without client-side price invention',
    aligned?.originalPriceLabel === undefined && aligned?.priceLabel === '$6.99' && aligned?.priceMicros === 6990000);
  check('web checkout exposes RevenueCat discount-code entry',
    /showDiscountCodeField:\s*true/.test(whole));
  check('campaign links can pre-apply a RevenueCat discount code',
    /get\('discount_code'\)/.test(whole));

  // --- the pasteable store diagnostic ---------------------------------------
  // Users paste diagnostics into public forums, and the affordance is
  // discoverable no matter how it is hidden. Safety comes from CONTENT: store
  // configuration only, never identity and never a credential. A leaked Google
  // ID token is replayable against the sync Worker until it expires.
  {
    const p = fakeProvider({});
    p.getPlans = async () => [{ id: 'lifetime', label: 'Lifetime', priceLabel: '$30.00' }];
    setProProvider(p);
    const report = await collectStoreDiagnostics();
    check('the diagnostic reports the store configuration',
      /app \d/.test(report) && /platform /.test(report) && /lifetime=\$30\.00/.test(report),
      JSON.stringify(report));
    // The safety promise, asserted rather than trusted to review.
    const leaks = ['@', 'token', 'jwt', 'Bearer', 'subject', 'appUserID', 'google:', 'email'];
    const found = leaks.filter((needle) => report.toLowerCase().includes(needle.toLowerCase()));
    check('the diagnostic carries no identity, account or credential data',
      found.length === 0, `leaked: ${found.join(', ')}`);
  }

  // The legacy unlock must not be resellable even when the store still offers it.
  check('a lingering pro_unlock package is never selected',
    playPackage({ current: pkgs('pro_unlock'), all: {} }) === null &&
      playPackage({ current: pkgs('pro_unlock'), all: {} }, 'lifetime') === null);
}

// --- the buy button must always stop spinning -------------------------------
// `busy` gates the spinner and disables Restore. Whatever the provider does,
// it has to come back.
{
  reset(false);
  setProProvider({
    ...fakeProvider({}),
    purchase: () => Promise.reject(new Error('Play Store unavailable')),
  });
  await useProStore.getState().purchase();
  check('a rejected purchase clears busy', useProStore.getState().busy === false);

  reset(false);
  setProProvider({
    ...fakeProvider({}),
    restore: () => Promise.reject(new Error('Play Store unavailable')),
  });
  await useProStore.getState().restore();
  check('a rejected restore clears busy', useProStore.getState().busy === false);
}

// --- a purchase the Play sheet never reported back on ----------------------
//
// The billing sheet takes over the screen, so the app is backgrounded for it.
// Android can destroy the host Activity behind that sheet, and a PENDING
// purchase never calls back at all — either way the promise the buy button is
// waiting on never settles. Resume is the only moment we can tell, and until
// 1.22.2 nothing on that path cleared `busy`, so the button kept spinning.
{
  // Stranded, and the purchase had in fact gone through.
  reset(false);
  const p = fakeProvider({ synced: true });
  p.purchase = () => new Promise(() => {}); // never settles, exactly like Play
  setProProvider(p);
  void useProStore.getState().purchase();
  await new Promise((r) => setTimeout(r, 20));
  check('a stranded purchase leaves the button busy until resume', useProStore.getState().busy === true);

  const freed = await useProStore.getState().settleStranded();
  check('resume frees a stranded buy button', useProStore.getState().busy === false);
  check('resume claims the purchase Play never reported', freed === true && useProStore.getState().isPro === true);
}
{
  // Stranded, and nothing was actually bought: free the button, grant nothing.
  reset(false);
  const p = fakeProvider({ synced: false });
  p.purchase = () => new Promise(() => {});
  setProProvider(p);
  void useProStore.getState().purchase();
  await new Promise((r) => setTimeout(r, 20));
  const freed = await useProStore.getState().settleStranded();
  check('an unpaid stranded purchase still frees the button',
    useProStore.getState().busy === false && freed === false && useProStore.getState().isPro === false);
}
{
  // The store being unreachable must not strand the user either — a spinner
  // they cannot dismiss is worse than one they can retry.
  reset(false);
  const p = fakeProvider({ throws: true });
  p.purchase = () => new Promise(() => {});
  setProProvider(p);
  void useProStore.getState().purchase();
  await new Promise((r) => setTimeout(r, 20));
  await useProStore.getState().settleStranded();
  check('an offline resume still frees the button', useProStore.getState().busy === false);
}
{
  // Nothing in flight: resume must not touch entitlement or invent a toast.
  reset(false);
  const p = fakeProvider({ synced: true });
  setProProvider(p);
  const freed = await useProStore.getState().settleStranded();
  check('resume is a no-op when no purchase is in flight',
    freed === false && p.calls.sync === 0 && useProStore.getState().isPro === false);
}

// --- per-wall paywall copy: the trigger rides with the feature ----------------
{
  reset(false);
  const closed = requirePro('catalog', 'catalog:uppers');
  const st = useProStore.getState();
  check('trigger: requirePro opens the sheet with feature and trigger on the store',
    closed === false && st.upsellOpen && st.upsellFeature === 'catalog' && st.upsellTrigger === 'catalog:uppers');
  st.closeUpsell();
  check('trigger: closing the sheet clears the trigger',
    useProStore.getState().upsellTrigger === null && useProStore.getState().upsellFeature === null);
  requirePro('catalog');
  check('trigger: a wall with no trigger key leaves it null (falls back to feature copy)',
    useProStore.getState().upsellFeature === 'catalog' && useProStore.getState().upsellTrigger === null);
  requirePro('pdfExport', 'pdfExport:ifc');
  check('trigger: an IFC tap by a free user reports pdfExport:ifc (what pro_wall_shown sends as its detail)',
    useProStore.getState().upsellOpen && useProStore.getState().upsellFeature === 'pdfExport' && useProStore.getState().upsellTrigger === 'pdfExport:ifc');
  useProStore.getState().closeUpsell();
  {
    const modalSrc = readFileSync(join(root, 'src/components/ProUpsellModal.tsx'), 'utf8');
    // 1.22.72 (accepted EXEC cycle 611): the IFC wall has its own copy, no longer the PDF pitch.
    const trig = modalSrc.match(/'pdfExport:ifc': \{ title: '([^']*)', blurb: '([^']*)' \}/);
    check('trigger: the IFC wall says IFC, not PDF', trig && trig[1] === 'Export this plan as IFC' && trig[2] === 'Open your plan in BIM software. PNG export stays free.');
    for (const lang of ['de', 'es', 'fr', 'it', 'ja', 'ko', 'nl', 'pl', 'pt', 'ru', 'tr', 'zh']) {
      const cat = readFileSync(join(root, `src/locales/${lang}.ts`), 'utf8');
      check(`trigger: IFC wall copy translated in ${lang}`, trig && cat.includes(`'${trig[1]}':`) && cat.includes(`'${trig[2]}':`));
    }
    const toolbar = readFileSync(join(root, 'src/components/Toolbar.tsx'), 'utf8');
    check('trigger: the IFC export row is gated with the pdfExport:ifc trigger', toolbar.includes("'pdfExport:ifc'") && toolbar.includes("kind === 'ifc'"));
  }
  useProStore.getState().openUpsell();
  check('trigger: a direct open has neither feature nor trigger',
    useProStore.getState().upsellFeature === null && useProStore.getState().upsellTrigger === null);
  useProStore.getState().closeUpsell();
  reset(true);
  check('trigger: Pro users pass the gate without opening anything',
    requirePro('pdfExport', 'pdfExport:dxf') === true && !useProStore.getState().upsellOpen);
  reset(false);
}

// Every trigger key has copy, and every translated locale carries it.
{
  const pro = readFileSync(join(root, 'src/lib/pro.ts'), 'utf8');
  const keys = [...pro.match(/export type ProTrigger =([^;]+);/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  const modal = readFileSync(join(root, 'src/components/ProUpsellModal.tsx'), 'utf8');
  const block = modal.match(/export const TRIGGER_COPY[^=]*=\s*\{([\s\S]*?)\n\};/)[1];
  const unq = (v) => v.replace(/\'/g, "'");
  const q = String.raw`((?:[^'\\]|\\.)*)`;
  const entry = new RegExp(String.raw`'([^']+)': \{ title: '${q}', blurb: '${q}' \}`, 'g');
  const copy = new Map([...block.matchAll(entry)].map((m) => [m[1], { title: unq(m[2]), blurb: unq(m[3]) }]));
  // Triggers that open with no feature and show the generic Pro pitch on purpose.
  const generic = ['3d_exit', 'feed'];
  // Switched off, words not final: their copy is in lib/keepPlanWords.ts, untranslated until it may go live.
  const keepPlan = ['keepPlan:edits', 'keepPlan:shown', 'keepPlan:bar', 'keepPlan:locked'];
  check('trigger copy: every ProTrigger key has a headline and blurb',
    keys.length === 24 && keepPlan.every((k) => keys.includes(k) && !copy.has(k)) && keys.every((k) => copy.has(k) || generic.includes(k) || keepPlan.includes(k)), keys.filter((k) => !copy.has(k) && !generic.includes(k) && !keepPlan.includes(k)).join(', '));
  check('trigger copy: generic triggers carry no copy of their own', generic.every((k) => keys.includes(k) && !copy.has(k)));
  for (const lang of ['es', 'pt', 'pl', 'tr']) {
    const src = readFileSync(join(root, 'src/locales', lang + '.ts'), 'utf8');
    const missing = [...copy.values()].flatMap((c) => [c.title, c.blurb])
      .filter((en) => !src.includes(`'${en.replace(/'/g, "\'")}':`));
    check(`trigger copy: ${lang} translates every headline and blurb`, missing.length === 0, missing[0]);
  }
}

// --- a purchase that fails before the Play sheet ------------------------------
// 18 of the first 52 Android buy taps ended in a Play error (30 Nov to 7 Dec
// 2026), nearly all NETWORK_ERROR within two seconds of the tap. The app tried
// once and showed Play's raw text. It now tries again, and says what to do.
{
  const playError = (operation, code) => Object.assign(new Error(`${operation} failed (Play ${code} debug text)`), { code: String(code) });
  const { isTransientPlayError, playFailureStage, playFailureKind, purchaseFailureMessage } = mod;

  check('play errors: network, disconnect, unavailable-service and timeout codes are worth another try',
    ['12', '-1', '2', '-3'].every((c) => isTransientPlayError(playError('Product query', c)))
    && isTransientPlayError(Object.assign(new Error('Timed out'), { code: 'STORE_TIMEOUT' })));
  check('play errors: billing-unavailable, old Play Store, a cancel and a missing product are not retried',
    ['3', '-2', '1', '4', '5', '7'].every((c) => !isTransientPlayError(playError('Purchase', c)))
    && !isTransientPlayError(Object.assign(new Error('x'), { code: 'PRODUCT_NOT_FOUND' }))
    && !isTransientPlayError(new Error('no code')));
  check('play errors: the failed step is read from the plugin message',
    playFailureStage(playError('Store connection', 3)) === 'connect'
    && playFailureStage(playError('Product query', 12)) === 'query'
    && playFailureStage(playError('Purchase launch', 12)) === 'launch'
    && playFailureStage(playError('Purchase', 12)) === 'purchase'
    && playFailureStage(new Error('Purchase cancelled.')) === null);
  // The plugin source must still start its rejections with those names.
  const plugin = readFileSync(join(root, 'android/app/src/main/java/com/homedesigner/app/PlayBillingPlugin.java'), 'utf8');
  check('play errors: the plugin still names the step first in every Play rejection',
    plugin.includes('call.reject(operation + " failed (Play "')
    && ['"Store connection"', '"Product query"', '"Purchase launch"', '"Purchase"'].every((name) => plugin.includes(`reject(call, ${name}, `)));
  check('play errors: kinds for the buyer message',
    playFailureKind(playError('Product query', 12)) === 'network'
    && playFailureKind(playError('Store connection', 3)) === 'unavailable'
    && playFailureKind(playError('Product query', -2)) === 'outdated'
    && playFailureKind(playError('Purchase', 7)) === null);

  // 1.23.13: a buy tap's own quiet retry before the Play sheet (runPlayTries).
  // The behaviour end to end, with a fake Play plugin, is in tests/billing-retry.mjs.
  {
    const { runPlayTries, isRetryableBeforeSheet, PLAY_MAX_TRIES, PLAY_RETRY_DELAYS_MS, PLAY_RETRY_BUDGET_MS, PLAY_RECONNECT_TIMEOUT_MS, billingErrorDetail } = mod;
    const coded = (code, message) => Object.assign(new Error(message), { code });
    const empty3 = (op) => coded('3', `${op} failed (Play 3 )`);
    check('retry 1.23.13: three tries, waits of 0.5 and 1.5 s, no try starts after 6 s by default, a reconnect gets 2 s',
      PLAY_MAX_TRIES === 3 && PLAY_RETRY_DELAYS_MS.join() === '500,1500' && PLAY_RETRY_BUDGET_MS === 6_000 && PLAY_RECONNECT_TIMEOUT_MS === 2_000);
    // The four failures live telemetry showed, and the two other network codes.
    const repeatable = {
      '-1 at the query': playError('Product query', -1),
      '12 at connect': playError('Store connection', 12),
      '12 at launch': playError('Purchase launch', 12),
      'store_timeout': coded('STORE_TIMEOUT', 'Timed out loading the Google Play product.'),
      '3:empty at connect': empty3('Store connection'),
      '3:empty (null) at the query': coded('3', 'Product query failed (Play 3 null)'),
      '2 at the query': playError('Product query', 2),
      '-3 at connect': playError('Store connection', -3),
    };
    for (const [name, err] of Object.entries(repeatable)) check(`retry 1.23.13: ${name} is repeated`, isRetryableBeforeSheet(err));
    const never = {
      'a cancel (USER_CANCELED)': coded('USER_CANCELED', 'Purchase cancelled.'),
      'Play code 1 at launch': playError('Purchase launch', 1),
      '12 from the open sheet': playError('Purchase', 12),
      '-1 from the open sheet': playError('Purchase', -1),
      '3:empty from the open sheet': empty3('Purchase'),
      '3 with a reason (signed out)': coded('3', 'Store connection failed (Play 3 User is not signed in)'),
      '3 blocked': coded('3', 'Product query failed (Play 3 Play Store is blocked)'),
      'the sheet timeout sentinel': new Error('homedesigner:purchase-timeout'),
      'PURCHASE_TIMEOUT': coded('PURCHASE_TIMEOUT', 'x'),
      'PURCHASE_IN_PROGRESS': coded('PURCHASE_IN_PROGRESS', 'Another purchase is already in progress'),
      'PURCHASE_PENDING': coded('PURCHASE_PENDING', 'pending'),
      'PRODUCT_NOT_FOUND': coded('PRODUCT_NOT_FOUND', 'x'),
      '-1 without a step': coded('-1', 'no step'),
      'code 4 at the query': playError('Product query', 4),
      'a non-Error': 'boom',
    };
    for (const [name, err] of Object.entries(never)) check(`retry 1.23.13: ${name} is never repeated`, !isRetryableBeforeSheet(err));

    // A fake clock: each try takes `cost` ms, each wait the time it says.
    const run = async (outcomes, { cost = 200, reconnect, started } = {}) => {
      let t = 0;
      const log = { tries: 0, waits: [], reconnects: 0, retries: 0, rescued: [], value: undefined, error: undefined };
      try {
        const res = await runPlayTries(async () => {
          t += cost;
          const next = outcomes[log.tries++];
          if (next instanceof Error) throw next;
          return next;
        }, {
          sleep: async (ms) => { log.waits.push(ms); t += ms; },
          now: () => t,
          started,
          onRetry: () => { log.retries++; },
          reconnect: reconnect ?? (async () => { log.reconnects++; }),
          onRescued: (err, n) => { log.rescued.push([err, n]); },
        });
        log.value = res.value;
        log.result = res;
      } catch (e) { log.error = e; }
      log.elapsed = t;
      return log;
    };
    for (const [name, err] of Object.entries({
      '-1:query': playError('Product query', -1), 'store_timeout': coded('STORE_TIMEOUT', 'Timed out'),
      '3:empty': empty3('Store connection'), '12': playError('Purchase launch', 12),
    })) {
      const r = await run([err, 'sheet']);
      check(`retry 1.23.13: ${name} then the sheet: two tries, one 0.5 s wait, one reconnect, the purchase resolves`,
        r.value === 'sheet' && r.tries === 2 && r.waits.join() === '500' && r.reconnects === 1 && r.retries === 1 && r.error === undefined);
      check(`retry 1.23.13: ${name} rescued on try 2 is reported once, with the error it repeated`,
        r.rescued.length === 1 && r.rescued[0][0] === err && r.rescued[0][1] === 2 && r.result.tries === 2 && r.result.retriedAfter === err);
    }
    {
      const r = await run(['sheet']);
      check('retry 1.23.13: a first try that works waits, reconnects and reports nothing', r.value === 'sheet' && r.tries === 1
        && r.waits.length === 0 && r.reconnects === 0 && r.retries === 0 && r.rescued.length === 0);
    }
    {
      const last = playError('Product query', -1);
      const r = await run([playError('Store connection', 12), playError('Product query', -1), last, 'never']);
      check('retry 1.23.13: every try fails: three tries, waits 0.5 then 1.5 s, two reconnects, then one error', r.tries === 3
        && r.waits.join() === '500,1500' && r.reconnects === 2 && r.retries === 2 && r.error === last && r.rescued.length === 0);
      check('retry 1.23.13: the final error carries its try count, and its event says billing_error:-1:query:t3',
        r.error.playTries === 3 && billingErrorDetail(r.error) === 'billing_error:-1:query:t3');
      check('retry 1.23.13: the whole failed tap stays well under 8 s', r.elapsed < 8_000);
    }
    {
      const cancel = coded('USER_CANCELED', 'Purchase cancelled.');
      const r = await run([cancel, 'never']);
      check('retry 1.23.13: a cancel is never repeated, never reconnects, and sends no event', r.tries === 1 && r.reconnects === 0
        && r.error === cancel && billingErrorDetail(r.error) === null);
      const sheet = playError('Purchase', 12);
      const s = await run([sheet, 'never']);
      check('retry 1.23.13: a failure after the sheet opened is never repeated (no double purchase)', s.tries === 1 && s.reconnects === 0
        && s.error === sheet && s.error.playTries === 1 && billingErrorDetail(s.error) === 'billing_error:12');
      const timeout = new Error('homedesigner:purchase-timeout');
      const u = await run([timeout, 'never']);
      check('retry 1.23.13: a sheet that never answered is never repeated', u.tries === 1 && u.reconnects === 0 && u.error === timeout);
      const blocked = coded('3', 'Store connection failed (Play 3 Play Store is blocked)');
      const b = await run([blocked, 'never']);
      check('retry 1.23.13: code 3 with a reason is not repeated', b.tries === 1 && billingErrorDetail(b.error) === 'billing_error:3:blocked');
    }
    {
      // Try 2 reached the sheet and the buyer cancelled: a rescue (the sheet opened), no error event, no third try.
      const first = playError('Product query', -1);
      const r = await run([first, coded('USER_CANCELED', 'Purchase cancelled.'), 'never']);
      check('retry 1.23.13: a sheet reached on try 2 counts as a rescue even when the buyer cancels on it', r.tries === 2
        && r.rescued.length === 1 && r.rescued[0][0] === first && r.rescued[0][1] === 2 && billingErrorDetail(r.error) === null);
      // Try 2 failed differently (not repeatable): stop, with its count.
      const r2 = await run([first, playError('Product query', 4), 'never']);
      check('retry 1.23.13: a failure that is not repeatable on try 2 ends the tap with :t2', r2.tries === 2 && r2.rescued.length === 0
        && billingErrorDetail(r2.error) === 'billing_error:4:t2');
    }
    {
      // Slow failures: each try uses its whole 4 s lookup. Try 2 starts at 4.5 s; a third would start
      // after 6 s, so it is not made and the buyer sees the error at about 8.5 s at the very worst.
      const r = await run([coded('STORE_TIMEOUT', 'Timed out'), coded('STORE_TIMEOUT', 'Timed out'), 'never'], { cost: 4_000 });
      check('retry 1.23.13: slow failures are bounded: no try starts after 6 s', r.tries === 2 && r.waits.join() === '500'
        && billingErrorDetail(r.error) === 'billing_error:store_timeout:query:t2');
      const late = await run([playError('Product query', -1), 'never'], { started: -5_800 });
      check('retry 1.23.13: a tap already 6 s in is not repeated', late.tries === 1 && billingErrorDetail(late.error) === 'billing_error:-1:query:t1');
    }
    {
      let reconnects = 0;
      const r = await run([playError('Product query', -1), 'sheet'], { reconnect: async () => { reconnects++; throw coded('PURCHASE_IN_PROGRESS', 'busy'); } });
      check('retry 1.23.13: a reconnect that fails does not stop the next try', r.value === 'sheet' && reconnects === 1 && r.tries === 2);
      let thrown = 0;
      const t = await runPlayTries(async () => { thrown++; if (thrown < 2) throw playError('Product query', -1); return 'ok'; },
        { sleep: async () => {}, onRetry: () => { throw new Error('ui broke'); }, onRescued: () => { throw new Error('measurement broke'); } });
      check('retry 1.23.13: callbacks that throw change nothing', t.value === 'ok' && t.tries === 2);
    }

    const src = readFileSync(join(root, 'src/lib/pro.ts'), 'utf8');
    const direct = src.slice(src.indexOf('class DirectPlayProvider'), src.indexOf('class WebRevenueCatProvider'));
    const dbuy = direct.slice(direct.indexOf('async purchase('), direct.indexOf('async restore('));
    check('loader 1.23.17: the buy tap waits for its plan first, then runs the purchase call inside one runPlayTries, reconnecting through the loader',
      dbuy.split('runPlayTries(').length === 2 && dbuy.indexOf('this.loader.waitFor(') >= 0 && dbuy.indexOf('this.loader.waitFor(') < dbuy.indexOf('runPlayTries(')
      && dbuy.indexOf('opts.isGivenUp?.()') < dbuy.indexOf('PlayBilling.purchase(') && dbuy.indexOf('runPlayTries(') < dbuy.indexOf('opts.isGivenUp?.()')
      && dbuy.includes('reconnect: () => this.loader.reconnect()') && dbuy.includes('onRetry: opts.onRetrying'));
    check('loader 1.23.17: only the loader looks plans up or replaces the connection',
      direct.split('PlayBilling.getProduct(').length === 2 && direct.split('PlayBilling.reconnect(').length === 2
      && direct.includes('reconnect: () => withTimeout(PlayBilling.reconnect(), PLAY_RECONNECT_TIMEOUT_MS,'));
    check('retry 1.23.13: the purchase call keeps its long sheet timeout, and a timed-out sheet keeps its try count',
      /PlayBilling\.purchase\(\{ productId: plan\.productId, productType: plan\.productType \}\),\s*PURCHASE_TIMEOUT_MS,\s*PURCHASE_TIMEOUT,/.test(dbuy)
      && /throw markPlayTries\(\s*codedError\("The Play Store didn't answer\.[^\n]*'PURCHASE_TIMEOUT'\),\s*playTries\(error\) \?\? 1,/.test(dbuy));
    const plugin = readFileSync(join(root, 'android/app/src/main/java/com/homedesigner/app/PlayBillingPlugin.java'), 'utf8');
    const reconnectBody = plugin.slice(plugin.indexOf('public void reconnect(PluginCall call)'), plugin.indexOf('private static String billingType('));
    check('plugin 1.23.13: reconnect() refuses while a purchase call is open, before touching the client',
      /synchronized \(this\) \{\s*if \(pendingPurchaseCall != null\) \{\s*call\.reject\("Another purchase is already in progress", "PURCHASE_IN_PROGRESS"\);\s*return;\s*\}/.test(reconnectBody)
      && reconnectBody.indexOf('pendingPurchaseCall != null') < reconnectBody.indexOf('newClient()'));
    check('plugin 1.23.13: reconnect() swaps in a fresh client (unless one is connecting), ends the old one, and connects',
      /if \(!connecting\) \{\s*stale = billingClient;\s*billingClient = newClient\(\);\s*\}/.test(reconnectBody)
      && reconnectBody.includes('end(stale);') && plugin.includes('stale.endConnection();')
      && /withReady\(\(\) -> call\.resolve\(new JSObject\(\)\.put\("ready", true\)\),\s*result -> reject\(call, "Store connection", result\)\);/.test(reconnectBody));
    check('plugin 1.23.13: the client field is volatile and load() uses the same builder',
      plugin.includes('private volatile BillingClient billingClient;') && /public void load\(\) \{\s*billingClient = newClient\(\);\s*\}/.test(plugin));
    const ts = readFileSync(join(root, 'src/lib/playBilling.ts'), 'utf8');
    check('plugin 1.23.13: the TypeScript plugin interface has reconnect()', ts.includes('reconnect(): Promise<{ ready: boolean }>;'));

    const purchaseBody = plugin.slice(plugin.indexOf('public void purchase(PluginCall call)'), plugin.indexOf('private void queryAndLaunch('));
    // It makes isReady() always true, so nothing would wait for the connection (PlayBillingConnectionTest.java).
    check('plugin 1.23.19: auto service reconnection is off', !plugin.includes('.enableAutoServiceReconnection()'));
    check('plugin 1.23.11: details are cached for 30 min, by type and product', plugin.includes('DETAILS_MAX_AGE_MS = 30L * 60L * 1000L')
      && plugin.includes('return billingType(productType) + ":" + productId;') && plugin.includes('cacheDetails(key, products.get(0));'));
    check('plugin 1.23.11: purchase launches with cached details and looks up only without them',
      /ProductDetails cached = cachedDetails\(key\);\s*if \(cached != null\) \{[\s\S]{0,160}launchPurchase\(call, generation, productId, productType, obfuscatedAccountId, cached, true\);\s*return;\s*\}\s*queryAndLaunch\(/.test(purchaseBody));
    check('plugin 1.23.11: a second purchase call is refused while one is open (no double purchase from a retry)',
      /if \(pendingPurchaseCall != null\) \{\s*call\.reject\("Another purchase is already in progress", "PURCHASE_IN_PROGRESS"\);/.test(purchaseBody));
    check('plugin 1.23.11: getProduct answers from the cache only when asked to',
      /if \(Boolean\.TRUE\.equals\(call\.getBoolean\("preferCache", false\)\)\) \{\s*ProductDetails cached = cachedDetails/.test(plugin));
    const launchBody = plugin.slice(plugin.indexOf('private void launchPurchase('), plugin.indexOf('private void relaunchWithFreshDetails('));
    check('plugin 1.23.11: a stale-looking launch with cached details frees the call before one fresh lookup, posted behind Play\'s own callback',
      /\} else if \(fromCache && mayBeStaleDetails\(code\)\) \{\s*forgetDetails\(key\);[\s\S]{0,420}if \(!clearCurrentPurchase\(call, generation\)\) return;[\s\S]{0,200}new Handler\(Looper\.getMainLooper\(\)\)\.post\(/.test(launchBody)
      && /relaunchWithFreshDetails[\s\S]{0,800}queryAndLaunch\(call, generation, productId, productType, obfuscatedAccountId\)/.test(plugin.slice(plugin.indexOf('private void relaunchWithFreshDetails('))));
    check('plugin 1.23.11: the fresh launch is never from the cache, so there is at most one extra lookup',
      plugin.includes('details -> launchPurchase(call, generation, productId, productType, obfuscatedAccountId, details, false)')
      && (plugin.match(/, true\);/g) || []).length === 1);
    check('plugin 1.23.11: a network-type launch failure is not treated as stale (the JS side retries it)',
      /mayBeStaleDetails\(int code\) \{\s*return code == BillingClient\.BillingResponseCode\.ITEM_UNAVAILABLE\s*\|\| code == BillingClient\.BillingResponseCode\.DEVELOPER_ERROR\s*\|\| code == BillingClient\.BillingResponseCode\.ERROR;/.test(plugin));
    check('plugin 1.23.11: onPurchasesUpdated (entitlement path) is unchanged',
      plugin.includes('Purchase purchase = findPurchase(purchases, requestedProduct);')
      && plugin.includes('call.resolve(new JSObject().put("purchase", purchaseJson(purchase)));'));

    const modal = readFileSync(join(root, 'src/components/ProUpsellModal.tsx'), 'utf8');
    check('wall 1.23.11: the buy buttons say "Connecting to Google Play…" while the store retries',
      modal.includes("const connectingLabel = actionBusy && connecting ? t('Connecting to Google Play…') : null;")
      && modal.includes('connectingLabel ? <><span className="spin" />{connectingLabel}</> : <span className="spin" />')
      && modal.includes("? connectingLabel ?? t('Processing {plan}"));
  }

  const net = purchaseFailureMessage(playError('Product query', 12), false);
  const offline = purchaseFailureMessage(playError('Product query', 12), true);
  const off = purchaseFailureMessage(playError('Store connection', 3), false);
  const old = purchaseFailureMessage(playError('Product query', -2), false);
  check('messages: a network failure says to check the connection and that nothing was charged',
    /connection/.test(net) && /not charged/.test(net) && !/Play 12|failed \(/.test(net));
  check('messages: offline says the checkout will open by itself', /offline/.test(offline) && /open by itself/.test(offline));
  check('messages: billing-unavailable points at the Play Store', /Play Store/.test(off) && /signed in/.test(off));
  check('messages: an old Play Store says to update it', /Update the Play Store/.test(old));
  check('messages: any other error keeps its own text', purchaseFailureMessage(playError('Purchase', 7), false) === null
    && purchaseFailureMessage(new Error('Purchase cancelled.'), false) === null);

  // 1.23.11: the store shows "connecting" while the provider retries, and clears it after.
  {
    let during = null;
    const retrying = { ...fakeProvider(), async purchase(_plan, opts) { opts.onRetrying?.(); during = useProStore.getState().connecting; throw playError('Store connection', 12); } };
    setProProvider(retrying);
    useProStore.setState({ isPro: false, busy: false, connecting: false, upsellOpen: true });
    await useProStore.getState().purchase('lifetime');
    check('store 1.23.11: connecting is true while the provider retries before the sheet', during === true);
    check('store 1.23.11: connecting and busy are cleared when the purchase ends', useProStore.getState().connecting === false && useProStore.getState().busy === false);
    let plain = null;
    setProProvider({ ...fakeProvider(), async purchase() { plain = useProStore.getState().connecting; return false; } });
    await useProStore.getState().purchase('lifetime');
    check('store 1.23.11: a purchase without retries never shows connecting', plain === false && useProStore.getState().connecting === false);
  }
  // The store: a failing provider must free the button and never throw.
  const failing = { ...fakeProvider(), async purchase() { throw playError('Product query', 12); } };
  setProProvider(failing);
  useProStore.setState({ isPro: false, busy: false, upsellOpen: true });
  await useProStore.getState().purchase('lifetime');
  check('store: a Play network failure frees the buy button and leaves the sheet open',
    useProStore.getState().busy === false && useProStore.getState().upsellOpen === true && useProStore.getState().isPro === false);
  const storeSrc = readFileSync(join(root, 'src/store/proStore.ts'), 'utf8');
  check('store: a resumed checkout is not counted as a second buy tap',
    storeSrc.includes("if (!opts.resumed) trackProWallBuyTap("));
  check('store: without askStore (iPhone) the checkout resumes only offline, once, and while the sheet is open',
    storeSrc.includes("const willResume = offlineNow && !canAsk && !opts.resumed && Capacitor.isNativePlatform() && playFailureKind(err) === 'network';")
    && storeSrc.includes('state.busy || state.isPro || !state.upsellOpen'));
  useProStore.setState({ upsellOpen: false });
}

// 1.22.85: "the Play sheet was reached" (pro_wall_action sheet:<wall>, ai_points
// pack_sheet:<dialog>). Measurement only, and it must be the same for every
// outcome on the sheet, so it can never tell a purchase from a cancel.
{
  const { reachedPlaySheet, notePlaySheet } = mod;
  const playError = (operation, code) => Object.assign(new Error(`${operation} failed (Play ${code} debug text)`), { code: String(code) });
  const coded = (code, message) => Object.assign(new Error(message), { code });
  const rejected = (reason) => reachedPlaySheet({ status: 'rejected', reason });
  const reached = {
    'resolved (bought, pending or owned)': reachedPlaySheet({ status: 'fulfilled' }),
    'USER_CANCELED': rejected(coded('USER_CANCELED', 'Purchase cancelled.')),
    'code 1': rejected(coded('1', 'x')),
    'numeric code 1': rejected(coded(1, 'x')),
    'PURCHASE_PENDING': rejected(coded('PURCHASE_PENDING', 'Payment is pending in Google Play.')),
    'PURCHASE_MISSING': rejected(coded('PURCHASE_MISSING', 'Google Play completed without returning the purchase.')),
    'Purchase failed (Play 6)': rejected(playError('Purchase', 6)),
    'Purchase failed (Play 12) from the open sheet': rejected(playError('Purchase', 12)),
    'Purchase failed (Play 7)': rejected(playError('Purchase', 7)),
  };
  const notReached = {
    'Store connection failed': rejected(playError('Store connection', 3)),
    'Product query failed': rejected(playError('Product query', 12)),
    'Purchase launch failed': rejected(playError('Purchase launch', 12)),
    'Purchase launch failed with code 1': rejected(playError('Purchase launch', 1)),
    'Purchase launch failed with code 7 (owned)': rejected(playError('Purchase launch', 7)),
    'PURCHASE_IN_PROGRESS': rejected(coded('PURCHASE_IN_PROGRESS', 'Another purchase is already in progress')),
    'PRODUCT_NOT_FOUND': rejected(coded('PRODUCT_NOT_FOUND', 'Google Play did not return x')),
    'PLAN_NOT_SOLD': rejected(coded('PLAN_NOT_SOLD', 'That plan is not sold on Google Play.')),
    'OFFER_NOT_FOUND': rejected(coded('OFFER_NOT_FOUND', 'without a purchasable offer.')),
    'STORE_TIMEOUT': rejected(coded('STORE_TIMEOUT', 'Timed out')),
    'the PURCHASE_TIMEOUT sentinel': rejected(new Error('homedesigner:purchase-timeout')),
    'the plugin PURCHASE_TIMEOUT reset': rejected(coded('PURCHASE_TIMEOUT', 'Purchase result timed out; ownership will be checked directly.')),
    "the packs' own timeout": rejected(new Error('Purchase is still pending. Use Restore point purchases before buying again.')),
    'Owned purchase query failed': rejected(playError('Owned purchase query', 6)),
    'productId is required': rejected(new Error('productId is required')),
    'a non-Error': rejected('boom'),
    'null': rejected(null),
  };
  for (const [name, value] of Object.entries(reached)) check(`sheet: ${name} -> reached`, value === true);
  for (const [name, value] of Object.entries(notReached)) check(`sheet: ${name} -> not reached`, value === false);

  let calls = 0;
  notePlaySheet({ status: 'fulfilled' }, () => { calls++; });
  notePlaySheet({ status: 'rejected', reason: coded('USER_CANCELED', 'x') }, () => { calls++; });
  notePlaySheet({ status: 'rejected', reason: playError('Product query', 12) }, () => { calls++; });
  notePlaySheet({ status: 'fulfilled' }, undefined);
  let threw = false;
  try { notePlaySheet({ status: 'fulfilled' }, () => { throw new Error('measurement broke'); }); } catch { threw = true; }
  check('sheet: notePlaySheet calls back only when reached, with no arguments, and swallows a throwing callback', calls === 2 && !threw);

  const whole = readFileSync(join(root, 'src/lib/pro.ts'), 'utf8');
  const direct = whole.slice(whole.indexOf('class DirectPlayProvider'), whole.indexOf('class WebRevenueCatProvider'));
  const dbuy = direct.slice(direct.indexOf('async purchase('), direct.indexOf('async restore('));
  const call = dbuy.indexOf('PlayBilling.purchase(');
  const rej = dbuy.indexOf("notePlaySheet({ status: 'rejected', reason: error }, opts.onSheet);");
  const sentinel = dbuy.indexOf('error.message !== PURCHASE_TIMEOUT) throw error;');
  const ok = dbuy.indexOf("notePlaySheet({ status: 'fulfilled' }, opts.onSheet);");
  const pending = dbuy.indexOf("'PURCHASE_PENDING'");
  check('sheet: the Play provider decides once, right after the retried purchase call settles, before any outcome is handled',
    /async purchase\(planID\?: ProPlanID, opts: ProPurchaseOpts = \{\}\)/.test(dbuy)
    && call >= 0 && rej > call && sentinel > rej && ok > sentinel && pending > ok
    && dbuy.split('opts.onSheet').length - 1 === 2 && dbuy.split('notePlaySheet(').length - 1 === 2);
  const owned = dbuy.slice(sentinel, ok);
  check('sheet: a timed-out sheet later found owned is not counted', owned.includes('this.owned()') && !owned.includes('notePlaySheet') && !owned.includes('onSheet'));
  const web = whole.slice(whole.indexOf('export class WebRevenueCatProvider'), whole.indexOf('export function applePlansFromProducts'));
  const rc = whole.slice(whole.indexOf('class RevenueCatProvider'), whole.indexOf('class DirectPlayProvider'));
  check('sheet: neither the web provider nor the legacy RevenueCat provider calls onSheet', !web.includes('onSheet') && !rc.includes('onSheet'));
  check('sheet: onSheet takes no arguments, so it cannot carry an outcome', /onSheet\?: \(\) => void;/.test(whole));

  // The store passes an onSheet that is safe on web (a no-op there) and does not change the outcome.
  let seen = null;
  const sheetProvider = { ...fakeProvider(), async purchase(_plan, opts) { seen = opts; opts?.onSheet?.(); throw Object.assign(new Error('Purchase cancelled.'), { code: 'USER_CANCELED' }); } };
  setProProvider(sheetProvider);
  useProStore.setState({ isPro: false, busy: false, upsellOpen: true, upsellTrigger: 'projects:new', upsellFeature: 'projects' });
  await useProStore.getState().purchase('lifetime');
  check('sheet: the store hands the provider an onSheet, and a cancelled sheet still frees the button and leaves Pro locked',
    typeof seen?.onSheet === 'function' && useProStore.getState().busy === false && useProStore.getState().isPro === false);
  useProStore.setState({ upsellOpen: false, upsellTrigger: null, upsellFeature: null });
}

// A payment the store holds for the buyer's approval (India: UPI AutoPay /
// card e-mandate) is not a failure. 12 Dec 2026: ₹230 monthly orders sat
// "pending" in Play Console and were cancelled days later because buyers were
// only told "Payment is pending", in English, in an error toast.
{
  const { useProStore, setProProvider, pendingPaymentNotice, useConfirm, useToasts, isPendingProPurchase } = mod;
  const play = pendingPaymentNotice('android');
  check('pending: the Play notice tells the buyer to approve the request in their UPI or bank app',
    /approve/i.test(play.title) && /UPI or bank app/.test(play.message) && /AutoPay/.test(play.message) && /not charged/.test(play.message));
  const ios = pendingPaymentNotice('ios');
  check('pending: iOS keeps its Ask to Buy wording (no UPI)', !/UPI/.test(ios.message) && /approval/.test(ios.message));
  check('pending: only a PENDING Pro purchase counts',
    isPendingProPurchase({ products: ['pro_monthly'], purchaseState: 2, purchaseToken: 't', acknowledged: false, purchaseTime: 0 })
    && !isPendingProPurchase({ products: ['pro_monthly'], purchaseState: 1, purchaseToken: 't', acknowledged: false, purchaseTime: 0 })
    && !isPendingProPurchase({ products: ['points_100'], purchaseState: 2, purchaseToken: 't', acknowledged: false, purchaseTime: 0 }));

  useToasts.setState({ toasts: [] });
  useConfirm.setState({ req: null });
  setProProvider({ ...fakeProvider(), async purchase() {
    throw Object.assign(new Error('Payment is pending in Google Play. Pro will unlock when payment completes.'), { code: 'PURCHASE_PENDING' });
  } });
  useProStore.setState({ isPro: false, busy: false });
  await useProStore.getState().purchase('monthly');
  const req = useConfirm.getState().req;
  check('pending: a pending purchase opens a one-button notice, not an error toast',
    req?.notice === true && typeof req.message === 'string' && req.message.length > 40
    && !useToasts.getState().toasts.some((x) => x.kind === 'error'));
  check('pending: the button is freed and Pro stays locked', useProStore.getState().busy === false && useProStore.getState().isPro === false);
  useConfirm.getState().answer(true);
}

rmSync(dir, { recursive: true, force: true });
if (failures) {
  console.log(`\nBILLING: ${failures} failing`);
  process.exit(1);
}
console.log('\nBILLING: all green');
