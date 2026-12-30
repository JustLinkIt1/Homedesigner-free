// 1.23.13: the Android buy tap repeats a failure before the Google Play sheet
// by itself (src/lib/pro.ts runPlayTries): it reconnects Play and tries the
// lookup and the purchase call again, up to 3 tries, with the Pro wall kept
// open and busy, and shows the error (and sends one billing_error with its try
// count) only when every try failed.
//
// This drives the real DirectPlayProvider and proStore end to end against a
// fake PlayBilling plugin, on a faked Android platform. Real timers: the waits
// are 0.5 s and 1.5 s.
//
//   node tests/billing-retry.mjs
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { build } from 'esbuild';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const rootImport = root.replaceAll('\\', '/');
const dir = mkdtempSync(join(tmpdir(), 'hdbillingretry-'));
const entry = join(dir, 'entry.ts');
const fakePlay = join(dir, 'fake-play.ts');
const fakeCore = join(dir, 'fake-core.ts');
writeFileSync(entry, `
export { useProStore } from '${rootImport}/src/store/proStore.ts';
export { getProProvider } from '${rootImport}/src/lib/pro.ts';
export { useToasts, useConfirm } from '${rootImport}/src/lib/ui.ts';
export { flush } from '${rootImport}/src/lib/events.ts';
`);
// The real playBilling module, with PlayBilling swapped for the test's fake.
writeFileSync(fakePlay, `
export * from '${rootImport}/src/lib/playBilling.ts';
export const PlayBilling = (globalThis as any).__fakePlayBilling;
`);
// The real Capacitor core, reporting a native Android platform to the app.
writeFileSync(fakeCore, `
import { Capacitor as real } from '${rootImport}/node_modules/@capacitor/core/dist/index.js';
export * from '${rootImport}/node_modules/@capacitor/core/dist/index.js';
export const Capacitor = new Proxy(real, {
  get(target, key) {
    if (key === 'isNativePlatform') return () => true;
    if (key === 'getPlatform') return () => 'android';
    return Reflect.get(target, key);
  },
});
`);

const swap = {
  name: 'fake-play-and-android',
  setup(b) {
    b.onResolve({ filter: /^@capacitor\/core$/ }, (args) => (args.importer === fakeCore ? undefined : { path: fakeCore }));
    b.onResolve({ filter: /(^|\/)playBilling(\.ts)?$/ }, (args) => (args.importer === fakePlay ? undefined : { path: fakePlay }));
  },
};

let failures = 0;
let passes = 0;
const check = (name, ok, detail = '') => {
  if (ok) { passes++; console.log(`PASS  ${name}`); } else { failures++; console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`); }
};

// The fake plugin: each test scripts what getProduct and purchase answer, call by call.
const play = { lookups: [], purchases: [], reconnects: 0, purchaseCalls: 0, lookupCalls: 0, inFlight: 0, maxInFlight: 0, connectingAtReconnect: [], atPurchase: [], asked: [], lookup: null, monthly: null, bought: [], otherPrice: '$1.99' };
const product = { identifier: 'pro_lifetime', title: 'Pro', description: 'Pro', priceString: '$9.99', priceAmountMicros: 9_990_000, currencyCode: 'USD', offerToken: 'tok' };
const bought = { products: ['pro_lifetime'], purchaseToken: 'token-1', purchaseState: 1, acknowledged: false, purchaseTime: 1 };
const answer = (script, n) => {
  const step = script[Math.min(n, script.length - 1)];
  return step instanceof Error ? Promise.reject(step) : Promise.resolve(step);
};
let mod;
const useToastsNow = () => mod.useToasts.getState().toasts;
globalThis.__fakePlayBilling = {
  connect: async () => ({ ready: true }),
  // The scripts are about the plan that is bought (Lifetime); the other two always answer.
  getProduct: async ({ productId }) => {
    play.asked.push(productId);
    if (productId === 'pro_monthly' && play.monthly) return play.monthly();
    if (productId !== 'pro_lifetime') return { product: { ...product, identifier: productId, priceString: play.otherPrice } };
    if (play.lookup) { play.lookupCalls++; return play.lookup(); }
    return answer(play.lookups, play.lookupCalls++);
  },
  purchase: async ({ productId }) => {
    play.bought.push(productId);
    // What the buyer sees at the moment the plugin is asked to open the sheet.
    const s = mod.useProStore.getState();
    play.atPurchase.push({ open: s.upsellOpen, busy: s.busy, toasts: useToastsNow().map((x) => `${x.kind}:${x.message}`) });
    play.inFlight++;
    play.maxInFlight = Math.max(play.maxInFlight, play.inFlight);
    try { return await answer(play.purchases, play.purchaseCalls++); } finally { play.inFlight--; }
  },
  getPurchases: async () => ({ purchases: [] }),
  resetPurchaseFlow: async () => {},
  openPlayStore: async () => { play.storeOpens = (play.storeOpens ?? 0) + 1; if (play.storeAnswer instanceof Error) throw play.storeAnswer; return play.storeAnswer; },
  reconnect: async () => {
    play.reconnects++;
    const s = mod.useProStore.getState();
    play.connectingAtReconnect.push(s.busy && s.connecting && s.upsellOpen);
    return { ready: true };
  },
};

const store = new Map();
globalThis.localStorage ??= {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
globalThis.window ??= globalThis;
globalThis.addEventListener ??= () => {};
globalThis.removeEventListener ??= () => {};
globalThis.document ??= { documentElement: { lang: 'en' }, visibilityState: 'visible', addEventListener: () => {} };
const sent = [];
globalThis.fetch = async (url, init) => {
  if (String(url).includes('/v1/events')) sent.push(...JSON.parse(init.body).events);
  return { ok: true, status: 202, json: async () => ({}), text: async () => '' };
};

try {
  const out = join(dir, 'bundle.mjs');
  await build({
    entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: out, plugins: [swap],
    define: {
      'import.meta.env': '{"BASE_URL":"/","DEV":false,"PROD":true,"VITE_CLOUD_SYNC_URL":"https://sync.example.test"}',
      __APP_VERSION__: '"1.23.13"',
    },
    logLevel: 'error',
  });
  mod = await import(pathToFileURL(out));
} catch (err) {
  rmSync(dir, { recursive: true, force: true });
  throw err;
}
const { useProStore, getProProvider, useToasts, flush } = mod;
const origWarn = console.warn;
console.warn = () => {}; // the provider's launch breadcrumbs

const playError = (operation, code, debug = 'debug text') => Object.assign(new Error(`${operation} failed (Play ${code} ${debug})`), { code: String(code) });
const cancel = () => Object.assign(new Error('Purchase cancelled.'), { code: 'USER_CANCELED' });

const wait = (ms) => new Promise((go) => { setTimeout(go, ms); });
// A clock the tests can turn: every tap starts with details that are too old.
const realNow = Date.now;
let turned = 0;
Date.now = () => realNow() + turned;
const later = (ms) => { turned += ms; };

/** One buy tap with the given scripts, on a Pro screen that opened that moment. Returns what the buyer saw and what was sent. */
async function tap({ lookups, purchases = [{ purchase: bought }] }) {
  useProStore.setState({ upsellOpen: false, busy: false });
  await wait(5);
  later(60 * 60_000);
  play.lookup = null;
  play.monthly = null;
  Object.assign(play, { lookups, purchases, reconnects: 0, purchaseCalls: 0, lookupCalls: 0, inFlight: 0, maxInFlight: 0, connectingAtReconnect: [], atPurchase: [] });
  useToasts.setState({ toasts: [] });
  useProStore.setState({ isPro: false, busy: false, connecting: false, upsellOpen: true, upsellTrigger: 'projects:new', upsellFeature: 'projects' });
  sent.length = 0;
  return finish(useProStore.getState().purchase('lifetime'));
}

/** Wait for a tap to end, and tell what the buyer saw and what was sent. */
async function finish(purchase) {
  const started = Date.now();
  await purchase;
  const ms = Date.now() - started;
  for (let i = 0; i < 4; i++) await flush();
  const wall = sent.filter((e) => e.event === 'pro_wall_action').map((e) => e.detail);
  const toasts = useToasts.getState().toasts;
  const s = useProStore.getState();
  return { ms, wall, toasts, errors: toasts.filter((x) => x.kind === 'error'), isPro: s.isPro, busy: s.busy, connecting: s.connecting, open: s.upsellOpen };
}

check('setup: the app sees Android and uses the direct Play provider', getProProvider().constructor.name === 'DirectPlayProvider');

// Each failure seen in telemetry, then the sheet on try 2.
const rescues = [
  ['-1 at the product query', { lookups: [playError('Product query', -1), { product }] }, 'billing_retry_ok:-1:query:t2'],
  ['store_timeout (the lookup ran out of time)', { lookups: [Object.assign(new Error('Timed out loading the Google Play product.'), { code: 'STORE_TIMEOUT' }), { product }] }, 'billing_retry_ok:store_timeout:query:t2'],
  ['3:empty at connect', { lookups: [playError('Store connection', 3, ''), { product }] }, 'billing_retry_ok:3:empty:connect:t2'],
  ['12 at the sheet launch', { lookups: [{ product }], purchases: [playError('Purchase launch', 12), { purchase: bought }] }, 'billing_retry_ok:12:launch:t2'],
];
for (const [name, script, rescue] of rescues) {
  const r = await tap(script);
  check(`${name}: reconnects once and Pro unlocks on try 2, with no error shown`, play.reconnects === 1 && r.isPro && r.errors.length === 0,
    JSON.stringify({ reconnects: play.reconnects, isPro: r.isPro, errors: r.errors.map((e) => e.message) }));
  check(`${name}: the wall stayed open, busy and "connecting" while it retried, and is freed after`,
    play.connectingAtReconnect.length === 1 && play.connectingAtReconnect[0] && !r.busy && !r.connecting);
  check(`${name}: no billing_error is sent; the rescue is counted once (${rescue})`,
    !r.wall.some((d) => d.startsWith('billing_error')) && r.wall.filter((d) => d === rescue).length === 1
    && r.wall.filter((d) => d.startsWith('billing_retry_ok')).length === 1 && r.wall.includes('sheet:projects:new'), r.wall.join());
  check(`${name}: never two purchase calls at once`, play.maxInFlight === 1);
}

{
  // HD 12313 acceptance: exactly one -1 at the product query, then success.
  // The payment sheet opens on try 2 and the buyer is never shown an error:
  // no toast at all while the sheet is being opened, the Pro screen open and
  // busy, and afterwards only the "Pro unlocked" success toast.
  const r = await tap({ lookups: [playError('Product query', -1), { product }] });
  check('12313 -1:query then success: two lookups, one reconnect, the sheet opened exactly once',
    play.lookupCalls === 2 && play.reconnects === 1 && play.purchaseCalls === 1 && r.wall.filter((d) => d === 'sheet:projects:new').length === 1,
    JSON.stringify({ lookups: play.lookupCalls, reconnects: play.reconnects, purchases: play.purchaseCalls, wall: r.wall }));
  check('12313 -1:query then success: when the sheet opened, the Pro screen was open and busy and no message of any kind was showing',
    play.atPurchase.length === 1 && play.atPurchase[0].open && play.atPurchase[0].busy && play.atPurchase[0].toasts.length === 0,
    JSON.stringify(play.atPurchase));
  check('12313 -1:query then success: no error or info message afterwards, only the success toast; Pro screen still open, Pro unlocked',
    r.toasts.every((x) => x.kind === 'success') && r.toasts.length === 1 && r.errors.length === 0 && r.open && r.isPro && !r.busy && !r.connecting,
    JSON.stringify({ toasts: r.toasts.map((x) => `${x.kind}:${x.message}`), open: r.open, isPro: r.isPro }));
  check('12313 -1:query then success: no billing_error sent, the rescue counted as billing_retry_ok:-1:query:t2',
    !r.wall.some((d) => d.startsWith('billing_error')) && r.wall.includes('billing_retry_ok:-1:query:t2'), r.wall.join());
}
{
  // Every try fails: three tries, two reconnects, one error, one event with the count.
  const r = await tap({ lookups: [playError('Product query', -1)] });
  check('all fail: it keeps trying, a reconnect before each new lookup, no purchase call', play.lookupCalls >= 6 && play.reconnects === play.lookupCalls - 1 && play.purchaseCalls === 0,
    JSON.stringify({ lookups: play.lookupCalls, reconnects: play.reconnects, purchases: play.purchaseCalls }));
  check('all fail: the note shows on the wall, which stays open, and the button is freed', r.errors.length === 0 && useProStore.getState().buyWait?.auto === false && r.open && !r.busy && !r.connecting && !r.isPro);
  check('all fail: one billing_error, with its step and try count: billing_error:-1:query:t3',
    r.wall.filter((d) => d.startsWith('billing_error')).join() === 'billing_error:-1:query:t3' && !r.wall.some((d) => d.startsWith('billing_retry_ok')), r.wall.join());
  check('all fail: one error by 15 s', r.ms >= 14_900 && r.ms < 18_000, `${r.ms} ms`);
  check('all fail: "connecting" was on during every retry', play.connectingAtReconnect.length >= 5 && play.connectingAtReconnect.every(Boolean));
}
{
  const r = await tap({ lookups: [playError('Store connection', 3, '')] });
  check('all fail with 3:empty: billing_error:3:empty:connect:t3, shown once', r.errors.length === 1
    && r.wall.filter((d) => d.startsWith('billing_error')).join() === 'billing_error:3:empty:connect:t3', r.wall.join());
}
{
  // A cancel on the sheet: never repeated, nothing sent but the sheet itself.
  const r = await tap({ lookups: [{ product }], purchases: [cancel(), { purchase: bought }] });
  check('cancel: one purchase call, no error toast, no billing_error', play.purchaseCalls === 1
    && r.errors.length === 0 && !r.wall.some((d) => d.startsWith('billing_error') || d.startsWith('billing_retry_ok')) && !r.isPro, r.wall.join());
}
{
  // A network error from the open sheet: the sheet was up, so it is never repeated.
  const r = await tap({ lookups: [{ product }], purchases: [playError('Purchase', 12), { purchase: bought }] });
  check('after the sheet opened: one purchase call, no reconnect, the error shown once', play.purchaseCalls === 1 && play.reconnects === 0 && r.errors.length === 1 && !r.isPro);
  check('after the sheet opened: one billing_error:12 (first try, no step)', r.wall.filter((d) => d.startsWith('billing_error')).join() === 'billing_error:12', r.wall.join());
}
{
  // Try 1 fails before the sheet, try 2 reaches it and the buyer cancels: a rescue, no error, no third try.
  const r = await tap({ lookups: [playError('Product query', 12), { product }], purchases: [cancel(), { purchase: bought }] });
  check('cancel on try 2: no third try, no error, the rescue counted', play.purchaseCalls === 1 && play.reconnects === 1 && r.errors.length === 0
    && r.wall.includes('billing_retry_ok:12:query:t2') && !r.wall.some((d) => d.startsWith('billing_error')), r.wall.join());
}
{
  // A code 3 that says why (signed out) does not clear by trying again.
  const r = await tap({ lookups: [playError('Store connection', 3, 'User is not signed in')] });
  check('code 3 with a reason: one try, no reconnect, billing_error:3:signed_out', play.lookupCalls === 1 && play.reconnects === 0
    && r.wall.filter((d) => d.startsWith('billing_error')).join() === 'billing_error:3:signed_out', r.wall.join());
}

// 1.23.15: code -2 (the Play Store app is too old) asks in a dialog that can open the Play Store.
{
  const { useConfirm } = mod;
  const answerDialog = async (choice, storeAnswer) => {
    play.storeOpens = 0; play.storeAnswer = storeAnswer; sent.length = 0;
    useConfirm.getState().answer(choice);
    await new Promise((go) => { setTimeout(go, 20); });
    for (let i = 0; i < 4; i++) await flush();
    return sent.filter((e) => e.event === 'pro_wall_action').map((e) => e.detail);
  };
  for (const step of ['Product query', 'Purchase launch', 'Purchase']) {
    const failing = playError(step, -2);
    play.storeOpens = 0;
    const r = await tap(step === 'Product query' ? { lookups: [failing] } : { lookups: [{ product }], purchases: [failing] });
    const { req } = useConfirm.getState();
    check(`too old (${step}): a dialog instead of a toast, one billing_error:-2, the button is freed and the wall stays`,
      !!req && !req.danger && !req.notice && r.toasts.length === 0 && r.wall.filter((d) => d.startsWith('billing_error')).join() === 'billing_error:-2' && r.open && !r.busy && !r.connecting && !r.isPro,
      JSON.stringify({ req: !!req, wall: r.wall, toasts: r.toasts.length }));
    check(`too old (${step}): nothing is opened or counted before the buyer chooses`, !play.storeOpens && !r.wall.includes('open_play_store'));
    if (step === 'Product query') {
      const wall = await answerDialog(true, { opened: true });
      check('too old: the button opens the Play Store once and is counted once', play.storeOpens === 1 && wall.join() === 'open_play_store' && useToastsNow().length === 0, wall.join());
    } else if (step === 'Purchase launch') {
      const wall = await answerDialog(false, { opened: true });
      check('too old: Cancel opens and counts nothing', play.storeOpens === 0 && wall.length === 0);
    } else {
      await answerDialog(true, { opened: false });
      check('too old: a Play Store that can\'t be opened says so', useToastsNow().filter((x) => x.kind === 'error').length === 1);
      useToasts.setState({ toasts: [] });
      await tap({ lookups: [playError('Product query', -2)] });
      await answerDialog(true, new Error('"PlayBilling.openPlayStore()" is not implemented on android'));
      check('too old: so does a plugin without the call', useToastsNow().filter((x) => x.kind === 'error').length === 1);
    }
  }
}

// 1.23.17: the plans are looked up when the Pro screen opens, and a tap waits for that
// (src/lib/playPlanLoader.ts; notes/hd-android-lookup-plan-2026-12-26.md has the cases).
{
  const open = () => {
    Object.assign(play, { reconnects: 0, purchaseCalls: 0, lookupCalls: 0, inFlight: 0, maxInFlight: 0, connectingAtReconnect: [], atPurchase: [], asked: [], lookup: null, monthly: null, bought: [], purchases: [{ purchase: bought }] });
    useToasts.setState({ toasts: [] });
    sent.length = 0;
    useProStore.setState({ isPro: false, busy: false, connecting: false, upsellOpen: true, upsellTrigger: 'projects:new', upsellFeature: 'projects' });
  };
  const shut = async (age = 60 * 60_000) => { useProStore.setState({ upsellOpen: false, busy: false }); await wait(5); later(age); };
  const buy = () => useProStore.getState().purchase('lifetime');
  const plans = () => useProStore.getState().plans.map((p) => `${p.id} ${p.priceLabel}`).join();
  const ALL = 'monthly $1.99,yearly $1.99,lifetime $9.99';

  await shut();
  play.lookups = [playError('Product query', 12)];
  await useProStore.getState().refresh();
  later(5 * 60_000);
  useProStore.setState({ plans: [] });
  play.lookups = [{ product }];
  open();
  await wait(50);
  check('open: the Pro screen looks all three plans up and shows them', play.asked.slice().sort().join() === 'pro_lifetime,pro_monthly,pro_yearly' && plans() === ALL, `${play.asked} | ${plans()}`);
  let n = play.asked.length;
  let r = await finish(buy());
  check('first load failed, the screen loaded it: the tap opens one sheet at once, with no lookup of its own', play.asked.length === n && play.purchaseCalls === 1 && r.isPro && r.ms < 2_000 && r.errors.length === 0, JSON.stringify({ asked: play.asked.length - n, ms: r.ms }));
  check('buy_ready:cached goes out with the tap', r.wall.filter((d) => d.startsWith('buy_ready')).join() === 'buy_ready:cached', r.wall.join());

  await shut(31 * 60_000);
  open();
  await wait(50);
  check('details over 30 minutes old: opening the screen asks again', play.asked.length === 3);
  await shut(5_000);
  open();
  await wait(50);
  check('opened again within a minute: Play is not asked again', play.asked.length === 0);

  // EXEC's condition: a failed refresh never takes prices off the screen.
  await shut();
  play.lookups = [playError('Product query', 12)];
  open();
  play.lookup = () => Promise.reject(playError('Product query', 12));
  await wait(1_300);
  check('the refresh fails: prices and buttons stay', plans() === ALL && play.lookupCalls >= 2, `${plans()} after ${play.lookupCalls} lookups`);
  await shut();
  await useProStore.getState().refresh();
  check('a failed load at app start does not take them off either', plans() === ALL, plans());
  open();
  play.lookup = async () => ({ product: null });
  await wait(50);
  check('Play says "not sold here": that plan goes', plans() === 'monthly $1.99,yearly $1.99', plans());
  await wait(1_300);
  check('and is not asked for again', play.lookupCalls === 1);

  await shut();
  open();
  play.lookup = async () => { await wait(6_000); return { product }; };
  r = await finish(buy());
  check('a lookup that takes 6 s: the tap waits, one sheet, no error', play.purchaseCalls === 1 && play.lookupCalls === 1 && r.isPro && r.errors.length === 0 && r.ms >= 5_900 && r.ms < 7_000, JSON.stringify({ ms: r.ms, lookups: play.lookupCalls, sheets: play.purchaseCalls }));
  check('buy_ready:loading goes out with that tap', r.wall.includes('buy_ready:loading') && !r.wall.some((d) => d.startsWith('billing_')), r.wall.join());

  await shut();
  open();
  { const from = Date.now(); play.lookup = async () => { if (Date.now() - from < 5_000) throw playError('Product query', 12); return { product }; }; }
  r = await finish(buy());
  check('code 12 for 5 s, then success: one sheet, no error', play.purchaseCalls === 1 && r.isPro && r.errors.length === 0 && r.ms < 8_000, `${r.ms} ms`);
  check('the rescue is counted once, as the third try', r.wall.filter((d) => d.startsWith('billing_')).join() === 'billing_retry_ok:12:query:t3', r.wall.join());

  await shut();
  open();
  play.lookup = async () => { await wait(1_000); return { product }; };
  { const tapped = buy(); await wait(300); useProStore.getState().closeUpsell(); r = await finish(tapped); }
  await wait(1_200);
  check('the screen is closed while the tap waits: no sheet, no message, no error sent, the button is free', play.purchaseCalls === 0 && r.toasts.length === 0 && !r.busy && !r.wall.some((d) => d.startsWith('billing_') || d.startsWith('sheet')), JSON.stringify(r));

  // Back from another app while the tap waits: settleStranded frees the button, and the buyer taps again.
  await shut();
  open();
  play.lookup = async () => { await wait(800); return { product }; };
  { const first = useProStore.getState().purchase('monthly'); play.monthly = async () => { await wait(300); return { product }; };
    await wait(100); useProStore.setState({ busy: false, connecting: false }); const second = buy(); await first;
    check('the tap given up leaves the newer one its button', useProStore.getState().busy); r = await finish(second); }
  check('a tap that was given up for another opens nothing: one sheet, for the plan tapped last', play.bought.join() === 'pro_lifetime' && r.isPro && r.errors.length === 0, JSON.stringify({ sheets: play.purchaseCalls, errors: r.errors.map((e) => e.message) }));

  // One plan hangs; the other failed once.
  await shut();
  open();
  play.monthly = () => new Promise(() => {});
  { let m = 0; play.lookup = async () => { if (m++ === 0) throw playError('Product query', 12); return { product }; }; }
  r = await finish(buy());
  check('another plan hangs: the tapped plan is tried again without waiting for it', r.isPro && r.ms < 2_500, `${r.ms} ms`);

  // The sheet's launch fails once while another plan is still being looked up.
  await shut();
  open();
  play.monthly = () => new Promise(() => {});
  play.lookup = async () => ({ product });
  play.purchases = [playError('Purchase launch', 12), { purchase: bought }];
  r = await finish(buy());
  check('a failed launch reconnects at once, whatever the other plans do', r.isPro && play.reconnects === 1 && r.ms < 2_500, `${r.ms} ms, ${play.reconnects} reconnects`);

  // Pro turns up (a promo code, the account) between two launch tries.
  await shut();
  open();
  play.lookup = async () => ({ product });
  play.purchases = [playError('Purchase launch', 12), { purchase: bought }];
  { const tapped = buy(); await wait(200); useProStore.setState({ isPro: true }); r = await finish(tapped); }
  check('Pro is found between two tries: no further sheet, no error', play.purchaseCalls === 1 && r.isPro && r.errors.length === 0, JSON.stringify({ sheets: play.purchaseCalls, toasts: r.toasts.length }));

  // Signed out and opened again within a minute: the prices are known, so they show.
  await shut(5_000);
  useProStore.setState({ plans: [] });
  open();
  check('known prices show as the screen opens', plans().includes('lifetime $9.99'), plans());

  // Prices that arrive under a waiting tap do not change the screen until it is over.
  await shut();
  open();
  play.lookup = async () => { await wait(400); return { product: { ...product, priceString: '$8.99' } }; };
  { const tapped = buy(); await wait(100); const during = plans(); r = await finish(tapped); await wait(20);
    check('prices arrive while the tap waits: the screen changes only afterwards, and the tapped plan is bought', during.includes('lifetime $9.99') && play.purchaseCalls === 1 && r.isPro && plans().includes('lifetime $8.99'), `${during} | ${plans()}`); }

  await shut();
  open();
  play.lookup = () => new Promise(() => {});
  r = await finish(buy());
  check('Play never answers: the note by 15 s, the button works again', r.errors.length === 0 && useProStore.getState().buyWait !== null && !r.busy && r.open && play.purchaseCalls === 0 && r.ms >= 12_000 && r.ms < 18_000, `${r.ms} ms`);
  check('it is sent once, as a lookup that ran out of time', r.wall.filter((d) => d.startsWith('billing_error')).join() === 'billing_error:store_timeout:query:t1', r.wall.join());
  play.lookup = null; play.lookups = [{ product }];
  r = await finish(buy());
  check('and the next tap gets its sheet', play.purchaseCalls === 1 && r.isPro, JSON.stringify(r.wall));

  await shut();
  const nav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: false, language: 'en' }, configurable: true });
  open();
  play.lookup = () => Promise.reject(playError('Product query', 12));
  r = await finish(buy());
  check('offline: the note comes at once, its box ticked, not after 15 s', r.ms < 1_000 && r.errors.length === 0 && useProStore.getState().buyWait?.auto === true, `${r.ms} ms ${r.errors.map((e) => e.message)}`);
  if (nav) Object.defineProperty(globalThis, 'navigator', nav); else delete globalThis.navigator;
  await shut();
}

console.warn = origWarn;
rmSync(dir, { recursive: true, force: true });
if (failures) {
  console.log(`\nBILLING RETRY: ${failures} failing, ${passes} passing`);
  process.exit(1);
}
console.log(`\nBILLING RETRY: all ${passes} green`);
// withTimeout (src/lib/pro.ts) does not clear its 180 s purchase timer; do not
// keep test:ci waiting for it.
process.exit(0);
