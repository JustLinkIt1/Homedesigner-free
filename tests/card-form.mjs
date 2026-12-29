// The web card form that never loads (src/lib/cardFormWatch.ts), run through the
// real web provider in src/lib/pro.ts with a stand-in for RevenueCat's SDK.
//   * fields appear        -> form_ready once, no message, then or ever after
//   * 20 s without fields  -> form_not_loaded once, message with "Try again"
//   * fields arrive late   -> the message goes away, form_ready
//   * "Try again"          -> the caller is asked for a fresh page, once (what
//                             happens then is in tests/web-wall.mjs)
//   * RevenueCat's own error page -> form_not_loaded, no second message
//   * nothing closes or reopens by itself
//
//   node tests/card-form.mjs
import assert from 'node:assert/strict';
import { removeAtExit } from './temp-dir.mjs';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = process.cwd();
const src = root.replaceAll('\\', '/');
const dir = mkdtempSync(join(tmpdir(), 'hdcardform-'));
removeAtExit(dir);
const entry = join(root, '.card-form-entry.tmp.ts');
writeFileSync(entry, `
export { WebRevenueCatProvider } from '${src}/src/lib/pro.ts';
export { cardFormState, CARD_FORM_SLOW_MS } from '${src}/src/lib/cardFormWatch.ts';
export { flush } from '${src}/src/lib/events.ts';
`);

const sdkStub = `
const rc = globalThis.__rc;
const pkg = (id) => ({ identifier: id, webBillingProduct: { price: { formattedPrice: 'x', amountMicros: 1, currency: 'EUR' } } });
export class Purchases {
  constructor(id) { this.id = id; }
  static configure({ appUserId }) { return new Purchases(appUserId); }
  getAppUserId() { return this.id; }
  async changeUser(id) { this.id = id; }
  async setAttributes() {}
  async getCustomerInfo() { return { entitlements: { active: {} } }; }
  async getOfferings() { return { current: { lifetime: pkg('l') }, all: {} }; }
  purchase() {
    rc.opened.push(this.id); rc.open++;
    return new Promise((resolve, reject) => {
      const over = (f) => () => { rc.open--; rc.form = null; f(); };
      rc.close = over(() => reject(Object.assign(new Error('The user cancelled the purchase'), { errorCode: 1 })));
      rc.pay = over(() => resolve({ customerInfo: { entitlements: { active: { Pro: {} } } } }));
      rc.form = { state: 'loading' };
    });
  }
}
`;
const rc = globalThis.__rc = { opened: [], open: 0, again: 0, form: null, close: null, pay: null };

// ---- a page small enough to read: the form's four looks, and our message ----
const boxes = [];
class El {
  constructor(tag) { this.tag = tag; this.kids = []; this.on = {}; }
  setAttribute(k, v) { this[k] = v; }
  addEventListener(k, f) { this.on[k] = f; }
  append(...e) { this.kids.push(...e); }
  remove() { boxes.splice(boxes.indexOf(this), 1); }
}
const inForm = (sel) => {
  const s = rc.form?.state;
  if (sel === '#payment-element iframe') return s === 'loading' || s === 'frame' ? { getBoundingClientRect: () => ({ height: s === 'frame' ? 212 : 2 }) } : null;
  if (sel === '[data-testid="PayButton"]') return s === 'loading' || s === 'button' || s === 'frame' ? {} : null;
  if (sel === '.rcb-modal-loader') return s === 'loading' ? {} : null;
  if (sel === '.rcb-modal-message') return s === 'error' ? {} : null;
  throw new Error(`unexpected selector ${sel}`);
};
const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { store.set(k, String(v)); }, removeItem: (k) => { store.delete(k); } };
globalThis.window = globalThis;
globalThis.location = { search: '' };
globalThis.addEventListener = () => {};
globalThis.document = {
  visibilityState: 'visible', documentElement: { lang: 'en' }, addEventListener: () => {},
  createElement: (tag) => new El(tag),
  body: { append: (e) => { boxes.push(e); } },
  querySelector: (sel) => {
    if (!rc.form) return null;
    if (sel === '.rcb-ui-container') return { querySelector: inForm };
    throw new Error(`unexpected selector ${sel}`);
  },
};
const sent = [];
globalThis.fetch = async (url, init) => {
  if (String(url).includes('/v1/events')) { sent.push(...JSON.parse(init.body).events); return new Response('{}', { status: 202 }); }
  return new Response(JSON.stringify({ subscriber: { entitlements: {} } }), { status: 200, headers: { 'content-type': 'application/json' } });
};

const outfile = join(dir, 'm.mjs');
await build({
  entryPoints: [entry], bundle: true, format: 'esm', platform: 'neutral', outfile, logLevel: 'error',
  mainFields: ['module', 'main'], loader: { '.css': 'empty' },
  define: { 'import.meta.env': JSON.stringify({ BASE_URL: '/', VITE_REVENUECAT_WEB_KEY: 'rcb_test_key', VITE_CLOUD_SYNC_URL: 'https://sync.example.test', PROD: true, DEV: false }) },
  plugins: [{ name: 'sdk', setup(b) {
    b.onResolve({ filter: /^@revenuecat\/purchases-js$/ }, () => ({ path: 'sdk', namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: sdkStub, loader: 'js' }));
  } }],
});
const { WebRevenueCatProvider, CARD_FORM_SLOW_MS, flush } = await import(pathToFileURL(outfile).href);

// ---- time only moves when the test says so -----------------------------------
const real = { setInterval: globalThis.setInterval, clearInterval: globalThis.clearInterval, now: Date.now };
let clock = real.now();
const loops = new Map(); let loopId = 0;
Date.now = () => clock;
globalThis.setInterval = (f, ms) => { loops.set(++loopId, [f, ms]); return loopId; };
globalThis.clearInterval = (id) => { loops.delete(id); };
const pass = (ms) => { for (let left = ms; left > 0; left -= 250) { clock += 250; for (const [f, every] of [...loops.values()]) if (every === 250) f(); } };
const settle = async () => { for (let i = 0; i < 40; i++) await new Promise((r) => setTimeout(r, 0)); };
const until = async (f) => { for (let i = 0; i < 400 && !f(); i++) await new Promise((r) => setTimeout(r, 5)); assert(f(), 'timed out waiting'); };
const stages = async () => { await settle(); await flush(); await settle(); return sent.splice(0).filter((e) => e.event === 'pro_checkout').map((e) => e.detail).join(); };

let bad = 0;
/** The funnel so far is exactly this. */
const funnel = async (name, want) => { const got = await stages(); check(name, got === want, got); };
const check = (name, ok, more = '') => { console.log(`${ok ? '  ok ' : 'FAIL '} ${name}${ok ? '' : ` ${more}`}`); if (!ok) bad++; };
/** A signed-out buyer opens the form. */
async function open() {
  store.clear(); boxes.length = 0; sent.length = 0;
  Object.assign(rc, { opened: [], open: 0, again: 0, form: null });
  const provider = new WebRevenueCatProvider();
  const done = provider.purchase('lifetime', { payFirst: true, onTryAgain: () => { rc.again++; } }).then((paid) => ({ paid }), (err) => ({ err }));
  await until(() => rc.form);
  return done;
}

try {
  check('the message waits 20 seconds', CARD_FORM_SLOW_MS === 20_000);

  for (const look of ['frame', 'button']) {
    const done = open(); await until(() => rc.form); await settle();
    pass(12_000); check(`slow connection, 12 s (${look}): no message yet`, boxes.length === 0);
    rc.form.state = look; pass(250);
    rc.form.state = 'loading'; pass(120_000);
    check('  once the fields have appeared the message never shows', boxes.length === 0);
    rc.pay(); const r = await done;
    check('  paid, in one form', r.paid === true && rc.opened.length === 1); await funnel('  form_ready logged once', 'checkout_open,form_ready,paid');
  }

  {
    const done = open(); await until(() => rc.form); await settle();
    pass(19_500); check('19.5 s without fields: nothing', boxes.length === 0);
    pass(750); check('after 20 s: one message, with the text and one button', boxes.length === 1 && boxes[0].role === 'alert' && /isn’t loading/.test(boxes[0].kids[0].textContent) && boxes[0].kids[1].textContent === 'Try again');
    pass(120_000); check('left alone: still one message, and the form is not closed or reopened', boxes.length === 1 && rc.open === 1 && rc.opened.length === 1);
    rc.form.state = 'frame'; pass(250); check('fields arrive after all: the message is gone', boxes.length === 0);
    rc.pay(); await done;
    await funnel('  form_not_loaded, then form_ready, each once', 'checkout_open,form_not_loaded,form_ready,paid');
  }

  {
    const done = open(); await until(() => rc.form); await settle();
    pass(20_250); check('nobody pressed "Try again" yet', rc.again === 0);
    boxes[0].kids[1].on.click();
    check('"Try again" asks for a fresh page, once; no second form in this one', rc.again === 1 && boxes[0].kids[1].disabled === true && rc.opened.length === 1 && rc.open === 1);
    pass(60_000); check('  and nothing more by itself', rc.again === 1 && rc.opened.length === 1);
    rc.close(); await done; await funnel('  funnel', 'checkout_open,form_not_loaded,cancel');
  }

  {
    const done = open(); await until(() => rc.form); await settle();
    pass(20_250); rc.close(); const r = await done;
    check('closed with the X while the message shows: a cancel, message gone, nothing reopens', !!r.err && boxes.length === 0 && rc.opened.length === 1 && loops.size === 0);
    await funnel('  funnel', 'checkout_open,form_not_loaded,cancel');
  }

  {
    const done = open(); await until(() => rc.form); await settle();
    rc.form.state = 'error'; pass(250); pass(60_000);
    check("RevenueCat's own error page: logged once, no second message", boxes.length === 0);
    rc.form.state = 'loading'; pass(250); rc.form.state = 'frame'; pass(250); rc.pay(); await done;
    await funnel('  its own "Try again" worked: form_ready', 'checkout_open,form_not_loaded,form_ready,paid');
  }

  {
    const done = open(); await until(() => rc.form); await settle();
    clock += 600_000; for (const [f] of loops.values()) f();
    check('phone asleep for ten minutes: no message on waking', boxes.length === 0);
    rc.close(); await done; await stages();
  }
} finally {
  Object.assign(globalThis, { setInterval: real.setInterval, clearInterval: real.clearInterval }); Date.now = real.now;
  rmSync(dir, { recursive: true, force: true }); rmSync(entry, { force: true });
}
if (bad) { console.error(`${bad} failed`); process.exit(1); }
console.log('card form: all good');
process.exit(0);
