// One-time web "second offer" after the Pro screen is closed (EXEC, 20 Dec 2026;
// shared/drafts/hd-second-offer-2026-12-20.md).
//
//   * off unless the build flag VITE_SECOND_OFFER is on, and off when the
//     RevenueCat offering `second_offer` (or its Lifetime price) is missing;
//   * never for Pro users, never on native, never after a purchase;
//   * shown once per install, persisted the moment it is shown, then never again;
//   * the UI only ever gets the offer's own price: no list price, no
//     originalPriceLabel, no strike-through or badges; the normal ladder never
//     sells the offer's package;
//   * offer_shown / offer_buy_tap / offer_dismiss ride on pro_wall_action with
//     the wall the Pro screen was opened from, and the worker accepts them;
//   * buying goes through the normal web purchase path with the offer package.
//
// No real checkout is ever opened: the purchase SDK is replaced by a stub.
//
//   node tests/second-offer.mjs
import { writeFileSync, mkdtempSync, rmSync, readFileSync, readdirSync } from 'node:fs';
import { build } from 'esbuild';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const rootImport = root.replaceAll('\\', '/');
const dir = mkdtempSync(join(tmpdir(), 'hdsecondoffer-'));

// ---- Fakes: purchases-js, RevenueCat catalogue, events endpoint, storage ----
const sdkStub = `
const rc = globalThis.__rc;
const pkg = (id, price, micros) => ({ identifier: id, packageType: id === 'l' || id === 'offer_l' ? '$rc_lifetime' : '$rc_custom',
  webBillingProduct: { price: { formattedPrice: price, amountMicros: micros, currency: 'EUR' } } });
export class Purchases {
  constructor(id) { this.id = id; }
  static configure({ appUserId }) { rc.configs.push(appUserId); return new Purchases(appUserId); }
  getAppUserId() { return this.id; }
  async changeUser(id) { rc.configs.push(id); this.id = id; }
  async setAttributes() {}
  async getCustomerInfo() { return { entitlements: { active: rc.owned ? { Pro: {} } : {} } }; }
  async getOfferings() {
    const current = { identifier: 'default', monthly: pkg('m', '€4.99', 4990000), annual: pkg('a', '€29.99', 29990000) };
    if (!rc.noCurrentLifetime) current.lifetime = pkg('l', '€9.99', 9990000);
    const all = { default: current };
    if (rc.offer) {
      const offerPkg = rc.offerNoPrice ? { identifier: 'offer_l', packageType: '$rc_lifetime', webBillingProduct: { price: {} } } : pkg('offer_l', '€7.49', 7490000);
      all.second_offer = { identifier: 'second_offer', lifetime: offerPkg, availablePackages: [offerPkg] };
    }
    return { current, all };
  }
  async purchase({ rcPackage }) {
    rc.purchases.push({ user: this.id, pkg: rcPackage.identifier });
    if (rc.next === 'cancel') throw Object.assign(new Error('The user cancelled the purchase'), { errorCode: 1 });
    return { customerInfo: { entitlements: { active: { Pro: {} } } } };
  }
}
`;
globalThis.__rc = { configs: [], purchases: [], owned: false, next: 'pay', offer: true, offerNoPrice: false, noCurrentLifetime: false };
const rc = globalThis.__rc;
const store = new Map();
let storageBroken = false;
globalThis.localStorage = {
  getItem: (k) => { if (storageBroken) throw new Error('blocked'); return store.has(k) ? store.get(k) : null; },
  setItem: (k, v) => { if (storageBroken) throw new Error('blocked'); store.set(k, String(v)); },
  removeItem: (k) => { store.delete(k); },
};
globalThis.window = globalThis;
globalThis.location = { search: '' };
globalThis.addEventListener = () => {};
globalThis.document = { visibilityState: 'visible', documentElement: { lang: 'en' }, addEventListener: () => {} };

const catalogue = () => ({
  current_offering_id: 'default',
  offerings: [
    { identifier: 'default', packages: [{ identifier: '$rc_lifetime', platform_product_identifier: 'prod_l' }] },
    ...(rc.offer ? [{ identifier: 'second_offer', packages: [{ identifier: '$rc_lifetime', platform_product_identifier: 'prod_offer' }] }] : []),
  ],
});
const productBodies = {
  prod_l: { product_details: [{ current_price: { amount_micros: 9_990_000, currency: 'EUR' } }] },
  prod_offer: { product_details: [{ current_price: { amount_micros: 7_490_000, currency: 'EUR' } }] },
};
const sentBodies = [];
const fetched = [];
globalThis.fetch = async (url, init = {}) => {
  url = String(url);
  if (url.includes('/v1/events')) { sentBodies.push(JSON.parse(init.body)); return { status: 202, ok: true, json: async () => ({}) }; }
  fetched.push(url);
  if (url.includes('/offerings')) return { ok: true, status: 200, json: async () => catalogue() };
  const id = new URL(url).searchParams.get('id');
  return productBodies[id] ? { ok: true, status: 200, json: async () => productBodies[id] } : { ok: false, status: 404, json: async () => ({}) };
};

async function bundle(name, extraEnv) {
  const entry = join(root, `.second-offer-${name}.tmp.ts`);
  writeFileSync(entry, `
export { useProStore } from '${rootImport}/src/store/proStore.ts';
export { useAuthStore } from '${rootImport}/src/store/authStore.ts';
export { setProProvider, WebRevenueCatProvider, webPlansFromOfferings, webPlansFromCatalogue, secondOfferPlanFromCatalogue } from '${rootImport}/src/lib/pro.ts';
export * from '${rootImport}/src/lib/secondOffer.ts';
export { onProScreenClosed, buySecondOffer, dismissSecondOffer, prefetchSecondOffer, resetSecondOfferLookup } from '${rootImport}/src/lib/secondOfferFlow.ts';
export { flush, PRO_WALL_ACTIONS } from '${rootImport}/src/lib/events.ts';
`);
  try {
    await build({
      entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: join(dir, `${name}.mjs`), logLevel: 'error',
      define: {
        'import.meta.env': JSON.stringify({
          BASE_URL: '/', DEV: false, PROD: true,
          VITE_REVENUECAT_WEB_KEY: 'rcb_test_key', VITE_CLOUD_SYNC_URL: 'https://sync.example.test', ...extraEnv,
        }),
        __APP_VERSION__: '"1.23.11"',
      },
      plugins: [{
        name: 'cloud-entitlement-stub',
        setup(b) {
          b.onLoad({ filter: /[\\/]cloudSync\.ts$/ }, (args) => ({
            contents: readFileSync(args.path, 'utf8').replace(
              'export async function getCloudProEntitlement(): Promise<boolean> {',
              'export async function getCloudProEntitlement(): Promise<boolean> { if (globalThis.__rc) return false;'),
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
  } finally {
    rmSync(entry, { force: true });
  }
  return import(pathToFileURL(join(dir, `${name}.mjs`)).href);
}

const off = await bundle('off', {});
const on = await bundle('on', { VITE_SECOND_OFFER: '1' });

let failures = 0;
const check = (label, ok, detail = '') => {
  if (ok) { console.log(`  ok   ${label}`); return; }
  failures++;
  console.log(`  FAIL ${label}${detail ? `\n         ${detail}` : ''}`);
};

const account = { subject: 'sub-7', email: 'c@example.test', name: 'C', imageUrl: null };
/** pro_wall_action details sent since the last call. */
async function wallEvents(mod) {
  await mod.flush();
  const out = sentBodies.flatMap((b) => b.events).filter((e) => e.event === 'pro_wall_action').map((e) => e.detail);
  sentBodies.length = 0;
  return out;
}
async function reset(mod, { signedIn = true } = {}) {
  store.clear();
  storageBroken = false;
  Object.assign(rc, { configs: [], purchases: [], owned: false, next: 'pay', offer: true, offerNoPrice: false, noCurrentLifetime: false });
  fetched.length = 0;
  mod.resetSecondOfferLookup();
  const provider = new mod.WebRevenueCatProvider();
  mod.setProProvider(provider);
  mod.useAuthStore.setState({ account: signedIn ? account : null, busy: false, purchasesLinked: signedIn });
  mod.useProStore.setState({ isPro: false, busy: false, checkoutHandoff: false, upsellOpen: false, upsellFeature: null, upsellTrigger: null, secondOffer: null });
  if (signedIn) await provider.identify(`google:${account.subject}`, account.email, account.name);
  rc.configs.length = 0;
  await wallEvents(mod);
}

// ---- Switch: off in this build ---------------------------------------------
{
  console.log('switch');
  const env = readFileSync(join(root, '.env.production'), 'utf8');
  check('.env.production does not switch it on (off in this build)', !/^\s*VITE_SECOND_OFFER\s*=/m.test(env));
  check('flag unset -> SECOND_OFFER_ENABLED is false', off.SECOND_OFFER_ENABLED === false);
  check('flag set to 1 -> SECOND_OFFER_ENABLED is true', on.SECOND_OFFER_ENABLED === true);
  check('offering id defaults to second_offer', on.SECOND_OFFER_OFFERING_ID === 'second_offer' && off.SECOND_OFFER_OFFERING_ID === 'second_offer');
  await reset(off);
  const shown = await off.onProScreenClosed('multiFloor:add');
  check('flag off: closing the Pro screen shows nothing', shown === false && off.useProStore.getState().secondOffer === null);
  check('flag off: nothing persisted, no offer lookup', !store.has(off.SECOND_OFFER_SHOWN_KEY) && rc.configs.length === 0 && fetched.length === 0);
  check('flag off: no offer event', (await wallEvents(off)).length === 0);
}

// ---- Pure gates ----------------------------------------------------------------
{
  console.log('gates');
  const g = { enabled: true, native: false, webBilling: true, isPro: false, alreadyShown: false, busy: false };
  const plan = { priceLabel: '€7.49' };
  check('all rules hold -> show', on.shouldShowSecondOffer({ ...g, plan }));
  check('flag off -> no', !on.shouldShowSecondOffer({ ...g, enabled: false, plan }));
  check('native (Android/iOS) -> no', !on.shouldShowSecondOffer({ ...g, native: true, plan }));
  check('no web billing key -> no', !on.shouldShowSecondOffer({ ...g, webBilling: false, plan }));
  check('Pro user -> no', !on.shouldShowSecondOffer({ ...g, isPro: true, plan }));
  check('already shown -> no', !on.shouldShowSecondOffer({ ...g, alreadyShown: true, plan }));
  check('purchase in flight -> no', !on.shouldShowSecondOffer({ ...g, busy: true, plan }));
  check('no offer plan -> no', !on.shouldShowSecondOffer({ ...g, plan: null }) && !on.shouldShowSecondOffer({ ...g, plan: { priceLabel: ' ' } }));
  check('unreadable storage counts as already shown', on.hasShownSecondOffer(null) === true
    && on.hasShownSecondOffer({ getItem() { throw new Error('x'); }, setItem() {} }) === true);
  check('unwritable storage refuses to mark (so it is not shown)', on.markSecondOfferShown({ getItem: () => null, setItem() { throw new Error('quota'); } }) === false);
}

// ---- Offer plan from offerings: price from RevenueCat only --------------------
{
  console.log('offer plan');
  const pkg = (id, price) => ({ identifier: id, packageType: '$rc_lifetime', webBillingProduct: { price: { formattedPrice: price, amountMicros: 1, currency: 'EUR' } } });
  const offerings = { current: { identifier: 'default', lifetime: pkg('l', '€9.99') }, all: { default: null, second_offer: { identifier: 'second_offer', lifetime: pkg('offer_l', '€7.49') } } };
  offerings.all.default = offerings.current;
  const plan = on.secondOfferPlanFromOfferings(offerings);
  check('offer price is the offer package\'s formatted price', plan?.priceLabel === '€7.49', JSON.stringify(plan));
  check('the plan carries only priceLabel (no originalPriceLabel, label, micros or currency)', Object.keys(plan).join() === 'priceLabel');
  check('missing offering -> null', on.secondOfferPlanFromOfferings({ current: offerings.current, all: { default: offerings.current } }) === null);
  check('offering without a Lifetime package -> null', on.secondOfferPlanFromOfferings({ all: { second_offer: { identifier: 'second_offer', availablePackages: [{ packageType: '$rc_annual', webBillingProduct: { price: { formattedPrice: '€1' } } }] } } }) === null);
  check('Lifetime package without a price -> null', on.secondOfferPlanFromOfferings({ all: { second_offer: { identifier: 'second_offer', lifetime: { webBillingProduct: { price: {} } } } } }) === null);
  check('a configurable offering id is honoured', on.secondOfferPlanFromOfferings({ all: { jan_offer: { identifier: 'jan_offer', lifetime: pkg('x', '€6.99') } } }, 'jan_offer')?.priceLabel === '€6.99');
  check('the current offering is never read as the offer', on.secondOfferPlanFromOfferings({ current: offerings.current, all: {} }) === null);
  // The normal ladder never sells the offer package.
  const ladder = on.webPlansFromOfferings(offerings);
  check('normal ladder Lifetime stays the current offering\'s price', ladder.find((p) => p.id === 'lifetime')?.priceLabel === '€9.99');
  const noCurrent = { current: { identifier: 'default' }, all: { default: { identifier: 'default' }, second_offer: offerings.all.second_offer } };
  check('even with no Lifetime in current, the ladder does not pick up the offer package', on.webPlansFromOfferings(noCurrent).length === 0);
  const cat = { current_offering_id: 'default', offerings: [{ identifier: 'second_offer', packages: [{ identifier: '$rc_lifetime', platform_product_identifier: 'prod_offer' }] }] };
  check('signed-out ladder never falls back to the offer offering', on.webPlansFromCatalogue({ ...cat, current_offering_id: 'nope' }, productBodies).length === 0);
  check('signed-out offer price comes from the catalogue', /7[.,]49/.test(on.secondOfferPlanFromCatalogue(cat, productBodies)?.priceLabel ?? ''));
  check('signed-out: offer missing from catalogue -> null', on.secondOfferPlanFromCatalogue({ offerings: [] }, productBodies) === null);
}

// ---- The flow, signed in ------------------------------------------------------
{
  console.log('flow (signed in)');
  const pro = () => on.useProStore.getState();

  await reset(on);
  rc.offer = false;
  check('offering missing: no offer, normal close', (await on.onProScreenClosed('multiFloor:add')) === false && pro().secondOffer === null);
  check('offering missing: not marked shown (it can still show once it exists)', !store.has(on.SECOND_OFFER_SHOWN_KEY));
  check('offering missing: no event', (await wallEvents(on)).length === 0);

  await reset(on);
  rc.offerNoPrice = true;
  check('offer package without a price: no offer', (await on.onProScreenClosed('multiFloor:add')) === false && !store.has(on.SECOND_OFFER_SHOWN_KEY));

  await reset(on);
  on.useProStore.setState({ isPro: true });
  check('Pro user: no offer', (await on.onProScreenClosed('multiFloor:add')) === false && pro().secondOffer === null && !store.has(on.SECOND_OFFER_SHOWN_KEY));

  await reset(on);
  on.useProStore.setState({ busy: true });
  check('closed while a purchase is in flight: no offer', (await on.onProScreenClosed('multiFloor:add')) === false);

  await reset(on);
  storageBroken = true;
  check('storage blocked: no offer (once cannot be guaranteed)', (await on.onProScreenClosed('multiFloor:add')) === false && pro().secondOffer === null);

  // Shown once, then never.
  await reset(on);
  on.prefetchSecondOffer();
  const routed = [];
  const first = await on.onProScreenClosed('multiFloor:add', (plan, from) => { routed.push({ plan, from }); pro().openSecondOffer(plan, from); });
  check('first close: offer shown through the onSecondOffer route', first === true && routed.length === 1 && routed[0].from === 'multiFloor:add');
  check('the route gets only the offer price', Object.keys(routed[0].plan).join() === 'priceLabel' && routed[0].plan.priceLabel === '€7.49');
  check('no full price reaches the UI state', !JSON.stringify(pro().secondOffer).includes('9.99') && !JSON.stringify(pro().secondOffer).includes('originalPriceLabel'));
  check('persisted the moment it was shown', store.has(on.SECOND_OFFER_SHOWN_KEY));
  check('offer_shown:<wall> sent', (await wallEvents(on)).join() === 'offer_shown:multifloor:add');
  on.dismissSecondOffer();
  check('dismiss closes it and sends offer_dismiss:<wall>', pro().secondOffer === null && (await wallEvents(on)).join() === 'offer_dismiss:multifloor:add');
  check('second close: never again', (await on.onProScreenClosed('projects:new')) === false && pro().secondOffer === null);
  check('second close: no event', (await wallEvents(on)).length === 0);
  // A new session (fresh lookup cache) on the same install still does not show it.
  on.resetSecondOfferLookup();
  check('a later session on the same install: never again', (await on.onProScreenClosed('feed')) === false);

  // Pro screen reopened while the lookup was in flight: no offer on top of it.
  await reset(on);
  const pending = on.onProScreenClosed('direct');
  on.useProStore.setState({ upsellOpen: true });
  check('Pro screen reopened before the price arrived: no offer', (await pending) === false && !store.has(on.SECOND_OFFER_SHOWN_KEY));

  // Buying from the offer: same web purchase path, offer package.
  await reset(on);
  await on.onProScreenClosed('pdfExport:pdf');
  await wallEvents(on);
  await on.buySecondOffer();
  check('buy: the SDK is asked to buy the OFFER package for the signed-in customer',
    rc.purchases.length === 1 && rc.purchases[0].pkg === 'offer_l' && rc.purchases[0].user === 'google:sub-7', JSON.stringify(rc.purchases));
  check('paid: Pro on, offer closed', pro().isPro === true && pro().secondOffer === null);
  const buyEvents = sentBodies.length;
  await on.flush();
  const allSent = sentBodies.flatMap((b) => b.events);
  sentBodies.length = 0;
  check('offer_buy_tap:<wall> sent, then the usual checkout funnel',
    allSent.filter((e) => e.event === 'pro_wall_action').map((e) => e.detail).join() === 'offer_buy_tap:pdfexport:pdf'
    && allSent.filter((e) => e.event === 'pro_checkout').map((e) => e.detail).join() === 'checkout_open,paid', JSON.stringify(allSent) + buyEvents);
  check('after buying, closing a Pro screen never shows it', (await on.onProScreenClosed('direct')) === false);

  // Offer offering removed between showing and buying: no sale at another price.
  await reset(on);
  await on.onProScreenClosed('direct');
  rc.offer = false;
  await on.buySecondOffer();
  check('offer gone at checkout: nothing bought (never the normal Lifetime instead)', rc.purchases.length === 0 && pro().isPro === false);
  await wallEvents(on);
}

// ---- The flow, signed out -----------------------------------------------------
{
  console.log('flow (signed out)');
  const pro = () => on.useProStore.getState();
  await reset(on, { signedIn: false });
  const shown = await on.onProScreenClosed('projects:new');
  check('signed out: offer price read from the public catalogue', shown === true && /7[.,]49/.test(pro().secondOffer?.plan.priceLabel ?? ''), JSON.stringify(pro().secondOffer));
  check('signed out: the purchase SDK was never configured to read it', rc.configs.length === 0);
  on.useAuthStore.setState({
    signIn: async () => {
      on.useAuthStore.setState({ account, purchasesLinked: false });
      await pro().linkAccount({ appUserID: `google:${account.subject}`, email: account.email, displayName: account.name });
      on.useAuthStore.setState({ purchasesLinked: true });
    },
  });
  await on.buySecondOffer();
  check('signed out: sign-in, then checkout for the offer package', rc.purchases.length === 1 && rc.purchases[0].pkg === 'offer_l' && pro().isPro === true, JSON.stringify(rc.purchases));
  await wallEvents(on);

  await reset(on, { signedIn: false });
  await on.onProScreenClosed('projects:new');
  rc.owned = true;
  await on.buySecondOffer();
  check('signed in to an account that already owns Pro: no checkout, offer gone', rc.purchases.length === 0 && pro().secondOffer === null);
  await wallEvents(on);
}

// ---- Nothing in the UI can show a full price ----------------------------------
{
  console.log('no full price');
  const modal = readFileSync(join(root, 'src/components/SecondOfferModal.tsx'), 'utf8');
  const code = modal.replace(/\/\*\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  check('SecondOfferModal never reads originalPriceLabel, plans or the normal price', !/originalPriceLabel|priceLabel\s*[,}]|\bplans\b|pro-offer-was|<s>|line-through/.test(code.replace(/offer\.plan\.priceLabel/g, '')));
  check('SecondOfferModal has no Save / Best value / Limited time badge', !/'Save'|Best value|Limited time|pro-plan-badge|pro-offer-badge/.test(code));
  check('SecondOfferModal shows one price, the offer\'s', code.split(".replace('{price}', price)").length === 3 && code.includes('offer.plan.priceLabel'));
  check('no price is typed in the offer code', !/\d+[.,]\d\d/.test(readFileSync(join(root, 'src/lib/secondOffer.ts'), 'utf8') + readFileSync(join(root, 'src/lib/secondOfferFlow.ts'), 'utf8') + code));
  const keys = ['Before you go', 'Get HomeDesigner Pro Lifetime for {price}. Keep as many projects as you like, add more floors and export to PDF. Pay once, keep it.',
    'This offer is shown only once.', 'Get Lifetime for {price}', 'No thanks', 'One-time payment. No subscription.'];
  const files = readdirSync(join(root, 'src/locales')).filter((f) => f !== 'index.ts');
  for (const f of files) {
    const src = readFileSync(join(root, 'src/locales', f), 'utf8');
    const lines = keys.map((k) => src.split('\n').find((l) => l.trimStart().startsWith(`'${k}':`)) ?? '');
    check(`${f}: all six offer strings translated`, lines.every(Boolean), keys.filter((_, i) => !lines[i]).join(' | '));
    check(`${f}: {price} kept in body and button`, lines[1].split('{price}').length === 3 && lines[3].split('{price}').length === 3);
    check(`${f}: no discount / was / free wording or a typed price`, !lines.some((l) => /\d+[.,]\d\d|%/.test(l.slice(l.indexOf(':') + 1))));
  }
  const ja = readFileSync(join(root, 'src/locales/ja.ts'), 'utf8');
  check('ja title is その前に (not お待ちください)', ja.includes("'Before you go': 'その前に',") && !ja.includes('お待ちください'));
}

// ---- Events allowlist: client and worker agree --------------------------------
{
  console.log('events');
  const worker = readFileSync(join(root, 'workers/design-sync/src/hd-events.ts'), 'utf8');
  const offer = on.PRO_WALL_ACTIONS.filter((d) => /^offer_/.test(d));
  check('90 offer details on the client (3 stages x 29 walls + other)', offer.length === 90);
  check('the worker accepts every offer detail', offer.every((d) => worker.includes(`'${d.toLowerCase()}'`)));
  check('no offer detail names a price, plan or result', offer.every((d) => !/price|paid|lifetime|cancel|\d+[.,]\d/.test(d)));
}

rmSync(dir, { recursive: true, force: true });
if (failures) {
  console.log(`\nSECOND OFFER: ${failures} failure(s)`);
  process.exit(1);
}
console.log('\nSECOND OFFER: all green');
