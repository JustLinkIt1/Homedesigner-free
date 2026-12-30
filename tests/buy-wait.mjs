// A buy tap that cannot reach Google Play waits for it (src/lib/buyWait.ts):
// the note with the box on the Pro screen, the payment window that opens when
// Play answers, and the one offer after the Pro screen or the app was closed.
// Drives the real provider and store against a fake PlayBilling, like
// tests/billing-retry.mjs. Google's window is only ever opened by purchase().
//
//   node tests/buy-wait.mjs
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { build } from 'esbuild';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd().replaceAll('\\', '/');
const dir = mkdtempSync(join(tmpdir(), 'hdbuywait-'));
const entry = join(dir, 'entry.ts');
const fakePlay = join(dir, 'fake-play.ts');
const fakeCore = join(dir, 'fake-core.ts');
writeFileSync(entry, `
export { useProStore, namedPlan } from '${root}/src/store/proStore.ts';
export { useToasts, useConfirm } from '${root}/src/lib/ui.ts';
export { flush } from '${root}/src/lib/events.ts';
export { useAuthStore } from '${root}/src/store/authStore.ts';
export { readWish, WISH_MAX_AGE_MS } from '${root}/src/lib/buyWait.ts';
`);
writeFileSync(fakePlay, `
export * from '${root}/src/lib/playBilling.ts';
import { isCompletedProPurchase } from '${root}/src/lib/playBilling.ts';
export const PlayBilling = (globalThis as any).__fakePlayBilling;
// The real one calls the real plugin of its own module.
export const ownedProPurchases = async () => (await PlayBilling.getPurchases()).purchases.filter(isCompletedProPurchase);
`);
writeFileSync(fakeCore, `
import { Capacitor as real } from '${root}/node_modules/@capacitor/core/dist/index.js';
export * from '${root}/node_modules/@capacitor/core/dist/index.js';
export const Capacitor = new Proxy(real, { get(target, key) {
  if (key === 'isNativePlatform') return () => true;
  if (key === 'getPlatform') return () => 'android';
  return Reflect.get(target, key);
} });
`);

let failures = 0;
let passes = 0;
const check = (name, ok, detail = '') => {
  if (ok) { passes++; console.log(`PASS  ${name}`); } else { failures++; console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`); }
};
const wait = (ms) => new Promise((go) => { setTimeout(go, ms); });
const until = async (test, ms = 9_000) => { for (let i = 0; i < ms / 25 && !test(); i++) await wait(25); return !!test(); };

const playError = (operation, code) => Object.assign(new Error(`${operation} failed (Play ${code} text)`), { code: String(code) });
const cancel = () => Object.assign(new Error('Purchase cancelled.'), { code: 'USER_CANCELED' });
const bought = { products: ['pro_lifetime'], purchaseToken: 'token-1', purchaseState: 1, acknowledged: false, purchaseTime: 1 };
const play = { up: true, sheets: [], owned: [], only: null, refuse: false, answer: async () => ({ purchase: bought }) };
globalThis.__fakePlayBilling = {
  connect: async () => ({ ready: true }),
  reconnect: async () => ({ ready: true }),
  getProduct: async ({ productId }) => {
    if (play.refuse) throw playError('Product query', 3);
    if (!play.up || (play.only && !productId.includes(play.only))) throw playError('Product query', 12);
    return { product: { identifier: productId, title: 'Pro', description: 'Pro', priceString: '$9.99', priceAmountMicros: 9_990_000, currencyCode: 'USD', offerToken: 'tok' } };
  },
  purchase: async ({ productId }) => {
    if (!play.up) throw playError('Store connection', 2);
    play.sheets.push(productId);
    return play.answer();
  },
  getPurchases: async () => { if (!play.up) throw playError('Owned purchase query', 12); return { purchases: play.owned }; },
  resetPurchaseFlow: async () => {},
};

const saved = new Map();
globalThis.localStorage = {
  getItem: (k) => (saved.has(k) ? saved.get(k) : null),
  setItem: (k, v) => { saved.set(k, String(v)); },
  removeItem: (k) => { saved.delete(k); },
};
const win = new EventTarget();
const doc = new EventTarget();
globalThis.window = globalThis;
globalThis.addEventListener = win.addEventListener.bind(win);
globalThis.removeEventListener = win.removeEventListener.bind(win);
globalThis.document = Object.assign(doc, { documentElement: { lang: 'en' }, visibilityState: 'visible' });
const online = () => win.dispatchEvent(new Event('online'));
const show = (state) => { doc.visibilityState = state; doc.dispatchEvent(new Event('visibilitychange')); };
const sent = [];
globalThis.fetch = async (url, init) => {
  if (String(url).includes('/v1/events')) sent.push(...JSON.parse(init.body).events);
  return { ok: true, status: 202, json: async () => ({}), text: async () => '' };
};

const out = join(dir, 'bundle.mjs');
await build({
  entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error',
  plugins: [{ name: 'fakes', setup(b) {
    b.onResolve({ filter: /^@capacitor\/core$/ }, (a) => (a.importer === fakeCore ? undefined : { path: fakeCore }));
    b.onResolve({ filter: /(^|\/)playBilling(\.ts)?$/ }, (a) => (a.importer === fakePlay ? undefined : { path: fakePlay }));
  } }],
  define: { 'import.meta.env': '{"BASE_URL":"/","DEV":false,"PROD":true,"VITE_CLOUD_SYNC_URL":"https://sync.example.test"}', __APP_VERSION__: '"0.0.0-test"' },
});
const { useProStore, namedPlan, useAuthStore, useToasts, useConfirm, flush, readWish, WISH_MAX_AGE_MS } = await import(pathToFileURL(out));
console.warn = () => {};
const S = () => useProStore.getState();
const net = (on) => Object.defineProperty(globalThis, 'navigator', { value: { onLine: on, language: 'en' }, configurable: true });
const waits = async () => { for (let i = 0; i < 4; i++) await flush(); return sent.filter((e) => e.event === 'pro_wall_action' && e.detail.startsWith('buy_wait')).map((e) => e.detail.slice(9)).join(); };
const taps = () => sent.filter((e) => e.event === 'pro_wall_action' && e.detail.startsWith('buy_tap')).length;

// Every lookup starts too old to be fresh: the clock turns an hour per case.
const realNow = Date.now;
let turned = 0;
Date.now = () => realNow() + turned;
/** A tap with Google Play down (it fails at once when the phone is offline). */
async function failedTap({ offline = true } = {}) {
  S().closeUpsell();
  useProStore.setState({ isPro: true }); useProStore.setState({ isPro: false, busy: false }); // ends any wait
  turned += 3_600_000;
  saved.clear(); play.sheets = []; play.owned = []; play.only = null; play.refuse = false; play.answer = async () => ({ purchase: bought });
  useToasts.setState({ toasts: [] }); useConfirm.setState({ req: null });
  play.up = false; net(!offline);
  S().openUpsell('projects', 'projects:new');
  await wait(5);
  await flush(); sent.length = 0;
  await S().purchase('lifetime');
}
const back = () => { play.up = true; net(true); online(); };

await failedTap({ offline: false });
check('Play not reachable, phone online: the note, its box not ticked, no toast', S().buyWait?.auto === false && useToasts.getState().toasts.length === 0 && S().upsellOpen && !S().busy, JSON.stringify(S().buyWait));
check('nothing is remembered until the box is ticked', readWish() === null);
back();
check('box not ticked: Play is back, the note says so and no window opens', await until(() => S().buyWait?.back) && play.sheets.length === 0);
await S().purchase('lifetime');
check('and the next tap buys', S().isPro && play.sheets.join() === 'pro_lifetime' && S().buyWait === null);

await failedTap({ offline: false });
S().setBuyWaitAuto(true);
check('ticking the box remembers the plan', readWish() === 'lifetime');
play.up = true; // no online event: the app finds out by asking
check('box ticked: the window opens by itself once Play answers', await until(() => S().isPro) && play.sheets.length === 1);
check('and the wish is gone', readWish() === null && S().buyWait === null);
check('events: shown, tick, open, and one buy tap in all', (await waits()) === 'shown,tick,open' && taps() === 1, `${await waits()} taps ${taps()}`);

await failedTap();
check('phone offline: the box starts ticked, as the app reopened the checkout before', S().buyWait?.auto === true);
play.answer = async () => { throw cancel(); };
back();
check('a cancel in Google\'s window ends it: one window, no Pro, nothing remembered', await until(() => play.sheets.length === 1 && !S().busy) && !S().isPro && S().buyWait === null && readWish() === null);
online(); await wait(2_000);
check('and it never opens again by itself', play.sheets.length === 1);

await failedTap();
S().setBuyWaitAuto(false);
check('unticking forgets it', readWish() === null);
S().closeUpsell();
check('closing the screen without the tick ends the wait', S().buyWait === null);
back(); await wait(2_000);
check('no window and no offer after that', play.sheets.length === 0 && useToasts.getState().toasts.length === 0);

await failedTap();
show('hidden');
back(); await wait(2_200);
check('app in the background: no window', play.sheets.length === 0 && S().buyWait !== null);
show('visible');
check('back in front: the window opens', await until(() => play.sheets.length === 1));

await failedTap();
S().closeUpsell();
back();
check('Pro screen closed with the tick: an offer with a button, never a window over the plan', await until(() => useToasts.getState().toasts.length === 1) && play.sheets.length === 0);
useToasts.getState().toasts[0].actions[0].onClick();
check('one tap on it opens the Pro screen and Google\'s window', await until(() => S().isPro) && play.sheets.length === 1);
check('events: shown, offer, offer_tap', (await waits()) === 'shown,offer,offer_tap', await waits());

// The next app start: only the stored wish is left.
const nextStart = async (up) => {
  await failedTap();
  const wish = [...saved];
  useProStore.setState({ isPro: true }); useProStore.setState({ isPro: false });
  S().closeUpsell();
  saved.clear(); for (const [k, v] of wish) saved.set(k, v);
  play.up = up; net(true);
};
await nextStart(true);
S().offerWaitingBuy(); online();
check('next app start: asked once, in a dialog', await until(() => useConfirm.getState().req) && play.sheets.length === 0 && useConfirm.getState().req.title === 'Finish getting Pro?');
useConfirm.getState().answer(false); await wait(20);
check('"Cancel" forgets it for good', readWish() === null && S().buyWait === null);
await nextStart(true);
S().offerWaitingBuy(); online();
await until(() => useConfirm.getState().req); useConfirm.getState().answer(true);
check('"Continue" goes to Google\'s window', await until(() => S().isPro) && play.sheets.length === 1);
await nextStart(true);
turned += WISH_MAX_AGE_MS + 60_000;
S().offerWaitingBuy(); online(); await wait(2_000);
check('after three days it is not offered any more', !useConfirm.getState().req && readWish() === null);
await nextStart(true);
useProStore.setState({ isPro: true });
S().offerWaitingBuy(); online(); await wait(2_000);
check('a Pro user is never asked', !useConfirm.getState().req);
useProStore.setState({ isPro: false });

await failedTap();
back(); play.up = false; await wait(2_200);
check('online but Play still down: it goes on waiting', S().buyWait !== null && play.sheets.length === 0);
useProStore.setState({ isPro: true });
check('Pro from anywhere else ends the wait', S().buyWait === null && readWish() === null);

// ---- What the review found: a second window, a second payment, the wrong plan ----
await failedTap({ offline: false });
S().setBuyWaitAuto(true);
play.answer = async () => { net(false); throw playError('Purchase', 12); };
back();
await until(() => play.sheets.length === 1 && !S().busy); back(); await wait(2_500);
check('the line drops while Google\'s window is open: it is not opened a second time', play.sheets.length === 1 && S().buyWait === null && readWish() === null, JSON.stringify(play.sheets));

await failedTap();
play.owned = [bought]; back();
check('Pro already owned (the start was offline): Pro is unlocked, no window', await until(() => S().isPro) && play.sheets.length === 0 && S().buyWait === null);

await failedTap();
play.owned = [{ ...bought, purchaseState: 2 }]; back();
check('a payment still waits for approval: no second one, the wait is over', await until(() => S().buyWait === null) && play.sheets.length === 0 && readWish() === null && !S().isPro);

await failedTap();
useAuthStore.setState({ busy: true }); back(); await wait(2_300);
check('a sign-in is running: no window', play.sheets.length === 0 && S().buyWait !== null);
useAuthStore.setState({ busy: false }); online();
check('and it opens after the sign-in', await until(() => play.sheets.length === 1));

await failedTap();
S().setBuyWaitPlan('monthly'); back();
check('another plan chosen while waiting: that one is opened', await until(() => play.sheets.length === 1) && play.sheets[0].includes('monthly'), play.sheets.join());

await failedTap();
let launches = 0;
play.answer = async () => { launches++; throw playError('Purchase launch', 2); };
back();
check('lookups work but the window will not open: the app gives up after two goes', await until(() => S().buyWait?.back === true, 40_000) && S().buyWait.auto === false && launches === 6, `${launches} launches`);
await wait(6_000);
check('and stays quiet then', launches === 6);

await nextStart(true);
S().offerWaitingBuy(); S().openUpsell('projects', 'projects:new'); online();
check('next start, Pro screen opened by the buyer first: no window by itself', await until(() => S().buyWait?.back === true) && play.sheets.length === 0 && !useConfirm.getState().req);
S().closeUpsell();
check('and closing it ends the wait', S().buyWait === null);

await failedTap({ offline: false });
S().setBuyWaitAuto(true);
await S().purchase('lifetime');
check('the buyer taps again with Play still down: the tick stays', S().buyWait?.auto === true && readWish() === 'lifetime');

await failedTap({ offline: false });
await wait(10); play.up = true; play.only = 'lifetime'; online();
await until(() => S().buyWait?.back === true); play.only = null;
check('asking for one plan does not stop the others from loading', await until(() => S().plans.length === 3), String(S().plans.length));

await failedTap({ offline: false });
play.up = true; play.refuse = true; online(); await wait(3_500);
check('box not ticked and Play refuses to sell: the note never says it is back', S().buyWait === null && play.sheets.length === 0, JSON.stringify(S().buyWait));

await failedTap({ offline: false });
await wait(10); turned += 11 * 60_000; await wait(5_500); // the ten minutes of asking are over
play.up = true; S().setBuyWaitAuto(true);
check('ticking the box after ten minutes starts the asking again', await until(() => S().isPro) && play.sheets.length === 1);

await failedTap();
void useConfirm.getState().ask({ title: 'Delete project?', message: '', confirmLabel: 'Delete' });
back(); await wait(2_500);
check('another question is open: no window over it', play.sheets.length === 0 && S().buyWait !== null);
useConfirm.setState({ req: null });
check('and it opens once that is answered', await until(() => play.sheets.length === 1));

{
  await failedTap(); S().closeUpsell(); useProStore.setState({ isPro: true }); useProStore.setState({ isPro: false });
  await S().purchase('lifetime'); // the Pro screen is not open, so nobody saw a box
  check('no box on screen: nothing is remembered', S().buyWait === null && readWish() === null, JSON.stringify(S().buyWait));
}

const modal = readFileSync('src/components/ProUpsellModal.tsx', 'utf8');
{ // an offer for Monthly was accepted and failed; then the single button (Lifetime) is tapped
  await failedTap({ offline: false });
  S().setPendingPlan('monthly'); await S().purchase('lifetime');
  check('the waiting plan wins over an older offer', S().buyWait?.planID === 'lifetime' && namedPlan(S()) === 'lifetime', JSON.stringify([S().buyWait, S().pendingPlanID]));
  S().setBuyWaitAuto(true); play.answer = async () => { shown = namedPlan(S()); throw cancel(); }; let shown = null;
  play.up = true; online();
  check('and stays on screen while its window is open', await until(() => play.sheets.length === 1 && shown) && shown === 'lifetime' && play.sheets[0] === 'pro_lifetime', String(shown));
}
{ // closed with the tick, and opened again by the buyer before Play is back
  await failedTap({ offline: false }); S().setBuyWaitAuto(true); S().closeUpsell(); S().openUpsell();
  check('Pro screen opened again while waiting: it shows the waiting plan', namedPlan(S()) === 'lifetime' && S().pendingPlanID === null);
  play.answer = async () => { shown = namedPlan(S()); throw cancel(); }; let shown = null;
  play.up = true; online();
  check('and still does while the window is open', await until(() => play.sheets.length === 1 && shown) && shown === 'lifetime', String(shown));
  await failedTap({ offline: false });
  S().setPendingPlan(null); S().setBuyWaitPlan('monthly'); // what choosePlan does
  check('a plan chosen while waiting is the one shown', namedPlan(S()) === 'monthly');
}
check('the Pro screen selects the plan that is waiting', /namedPlanID = useProStore\(namedPlan\)/.test(modal) && /setSelectedPlanID\(namedPlanID\)/.test(modal));

rmSync(dir, { recursive: true, force: true });
console.log(failures ? `\nBUY WAIT: ${failures} failing, ${passes} passing` : `\nBUY WAIT: all ${passes} green`);
process.exit(failures ? 1 : 0);
