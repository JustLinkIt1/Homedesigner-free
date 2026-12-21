// First-open onboarding (src/lib/onboarding.ts, src/components/Onboarding.tsx).
//
//   * answers -> one SAMPLES id, as a table, skips included;
//   * flag off (VITE_ONBOARDING unset) = no onboarding; existing installs and
//     installs with projects never get it; a link that opens something else wins;
//   * the import answer goes to the import picker with no plan and no Pro screen;
//   * after the starter plan, the Pro screen opens once (trigger 'onboarding'),
//     and its close runs the usual second-offer close path;
//   * the starter step lasts as long as the work, capped at 3 s, never padded;
//   * the events, on the client and in the worker allowlist.
//
//   node tests/onboarding.mjs
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { build } from 'esbuild';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const rootImport = root.replaceAll('\\', '/');
const dir = mkdtempSync(join(tmpdir(), 'hdonboarding-'));
let checks = 0;
const check = (ok, label) => { assert.ok(ok, label); checks++; console.log(`PASS  ${label}`); };
const read = (p) => readFileSync(join(root, p), 'utf8');

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: (k) => { store.delete(k); },
};
globalThis.document = { visibilityState: 'visible', addEventListener: () => {}, referrer: '' };
globalThis.window = { setTimeout, clearTimeout, addEventListener: () => {} };
const sent = [];
globalThis.fetch = async (url, init) => { sent.push(JSON.parse(init.body)); return { status: 202 }; };

try {
  const mk = async (name, env) => {
    const entry = join(root, `.onboarding-entry-${name}.tmp.ts`);
    writeFileSync(entry, `export * from '${rootImport}/src/lib/onboarding.ts';\nexport { trackEvent, initEvents } from '${rootImport}/src/lib/events.ts';\n`);
    const out = join(dir, `${name}.mjs`);
    try {
      await build({
        entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: out,
        define: {
          'import.meta.env': JSON.stringify({ VITE_CLOUD_SYNC_URL: 'https://sync.example.test/', ...env }),
          __APP_VERSION__: '"1.23.10"',
        },
      });
    } finally {
      rmSync(entry, { force: true });
    }
    return import(pathToFileURL(out).href);
  };
  const off = await mk('off', {});
  const on = await mk('on', { VITE_ONBOARDING: '1' });

  // ---- Answers -> sample ---------------------------------------------------------
  const sampleIds = [...read('src/data/samples.ts').matchAll(/^\s{4}id: '([a-z0-9-]+)',$/gm)].map((m) => m[1]);
  check(sampleIds.length === 6, `found the six SAMPLES ids (${sampleIds.join(', ')})`);
  check(on.DEFAULT_STARTER === sampleIds[0], 'skipping everything opens SAMPLES[0] (open-plan), the loadSample default');
  check(on.STARTER_SAMPLES.every((id) => sampleIds.includes(id)), 'every sample the table returns exists in SAMPLES');
  check(on.STARTER_SAMPLES.length === 6, 'the table can reach all six samples');

  const S = null;
  const table = [
    // q1, q2, q3 -> sample
    [S, S, S, 'open-plan'],
    ['new_home', S, S, 'open-plan'],
    ['renovation', S, S, 'open-plan'],
    [S, S, 'small', 'city-studio'],
    [S, S, 'mid', 'open-plan'],
    [S, S, 'large', 'family-house'],
    [S, 'modern', S, 'modern-villa'],
    [S, 'modern', 'small', 'city-studio'],
    [S, 'modern', 'mid', 'city-studio'],
    ['new_home', 'modern', 'large', 'modern-villa'],
    [S, 'classic', S, 'suburban-classic'],
    ['renovation', 'classic', 'small', 'terrace-house'],
    [S, 'classic', 'mid', 'terrace-house'],
    [S, 'classic', 'large', 'suburban-classic'],
    [S, 'cosy', S, 'open-plan'],
    [S, 'cosy', 'small', 'open-plan'],
    ['new_home', 'cosy', 'mid', 'open-plan'],
    [S, 'cosy', 'large', 'family-house'],
    // One room: Q3 is not asked; the plan is the small one of the style.
    ['one_room', S, S, 'city-studio'],
    ['one_room', 'modern', S, 'city-studio'],
    ['one_room', 'classic', S, 'terrace-house'],
    ['one_room', 'cosy', S, 'open-plan'],
    ['one_room', 'cosy', 'large', 'open-plan'],
  ];
  for (const [q1, q2, q3, want] of table) {
    check(on.starterSampleFor({ q1, q2, q3 }) === want, `answers ${q1 ?? 'skip'} / ${q2 ?? 'skip'} / ${q3 ?? 'skip'} -> ${want}`);
  }
  // Every combination gives a real sample.
  for (const q1 of [...on.Q1_ANSWERS.filter((a) => a !== 'import'), null]) for (const q2 of [...on.Q2_ANSWERS, null]) for (const q3 of [...on.Q3_ANSWERS, null]) {
    assert.ok(sampleIds.includes(on.starterSampleFor({ q1, q2, q3 })));
  }
  check(true, 'all 72 non-import answer combinations give a bundled sample');

  // ---- Steps ---------------------------------------------------------------------
  const none = on.NO_ANSWERS;
  check(on.nextOnboardingStep(none, 1, 'import').kind === 'import', 'Q1 "import" goes straight to the import picker');
  const afterImport = on.nextOnboardingStep(none, 1, 'import');
  check(!('sampleId' in afterImport) && !('step' in afterImport), 'the import answer builds no plan and asks nothing more');
  let s = on.nextOnboardingStep(none, 1, null);
  check(s.kind === 'ask' && s.step === 'q2' && s.answers.q1 === null, 'Skip on Q1 moves on to Q2 with no answer');
  s = on.nextOnboardingStep(s.answers, 2, null);
  check(s.kind === 'ask' && s.step === 'q3', 'Skip on Q2 moves on to Q3');
  s = on.nextOnboardingStep(s.answers, 3, null);
  check(s.kind === 'build' && s.sampleId === 'open-plan', 'skipping all three builds the default sample');
  s = on.nextOnboardingStep(on.nextOnboardingStep(none, 1, 'one_room').answers, 2, 'classic');
  check(s.kind === 'build' && s.sampleId === 'terrace-house', 'One room skips Q3 and builds after Q2');
  s = on.nextOnboardingStep(none, 1, 'mansion');
  check(s.kind === 'ask' && s.answers.q1 === null, 'an unknown answer counts as a skip');

  // ---- Who gets it ---------------------------------------------------------------
  const gate = (over) => ({ enabled: true, freshLaunch: true, state: 'pending', projectCount: 0, search: '', hash: '', ...over });
  check(on.shouldShowOnboarding(gate({})), 'a new install with no project and the flag on gets it');
  check(!on.shouldShowOnboarding(gate({ enabled: false })), 'flag off: no onboarding');
  check(!on.shouldShowOnboarding(gate({ freshLaunch: false })), 'not the launch that created the install: no onboarding');
  check(!on.shouldShowOnboarding(gate({ state: 'skip' })), 'an existing install (state skip): no onboarding');
  check(!on.shouldShowOnboarding(gate({ state: 'done' })), 'already shown once: never again');
  check(!on.shouldShowOnboarding(gate({ state: null })), 'no state written: no onboarding');
  check(!on.shouldShowOnboarding(gate({ projectCount: 1 })), 'a user with a project: no onboarding');
  for (const [search, hash] of [['?plan=abc', ''], ['?buy=pro', ''], ['?start=import', ''], ['', '#room=xyz'], ['', '#kitchen=1']]) {
    check(!on.shouldShowOnboarding(gate({ search, hash })), `opened for something else (${search || hash}): no onboarding`);
  }
  check(on.shouldShowOnboarding(gate({ search: '?utm_source=reddit&tab=home' })), 'a campaign tag alone does not stop it');

  check(off.ONBOARDING_ENABLED === false && on.ONBOARDING_ENABLED === true, 'VITE_ONBOARDING=1 turns it on; unset leaves it off');
  for (const v of ['true', 'on', 'yes', 'TRUE']) {
    const m = await mk(`v-${v.toLowerCase()}`, { VITE_ONBOARDING: v });
    assert.ok(m.ONBOARDING_ENABLED);
  }
  check(true, 'true / on / yes also switch it on (like VITE_SECOND_OFFER)');
  check(!/^\s*VITE_ONBOARDING\s*=/m.test(read('.env.production')), '.env.production does not switch it on (off in this build)');

  // Storage, through initEvents (the same launch that sends app_first_open).
  store.clear();
  off.initEvents();
  check(store.get('homedesigner.onboarding.v1') === 'skip', 'flag off: even a brand-new install is written down as skip');
  check(!off.shouldShowOnboarding(off.onboardingGate(0)), 'flag off: the app gate says no');

  store.clear();
  on.initEvents();
  check(store.get('homedesigner.firstOpen.v1') === '1' && store.get('homedesigner.onboarding.v1') === 'pending', 'flag on, brand-new install: pending on the first-open launch');
  check(on.shouldShowOnboarding(on.onboardingGate(0)), 'flag on, new install, no project: the app gate says yes');
  check(!on.shouldShowOnboarding(on.onboardingGate(1)), '... but not once a project exists');
  check(on.markOnboardingShown() && store.get('homedesigner.onboarding.v1') === 'done', 'shown is written down at once');
  check(!on.shouldShowOnboarding(on.onboardingGate(0)), 'and then it never shows again');

  // An update of an install from before (projects already stored): an existing user.
  const upgrade = await mk('upgrade', { VITE_ONBOARDING: '1' });
  store.clear();
  store.set('homedesigner.projects.index.v1', '[]');
  upgrade.initEvents();
  check(store.get('homedesigner.firstOpen.v1') === 'upgrade' && store.get('homedesigner.onboarding.v1') === 'skip', 'an existing install updated to this version is written down as skip');
  check(!upgrade.shouldShowOnboarding(upgrade.onboardingGate(0)), 'an existing install never gets it, even with no project now');

  // A later launch of an install that first opened before the flag was on.
  const later = await mk('later', { VITE_ONBOARDING: '1' });
  store.clear();
  store.set('homedesigner.firstOpen.v1', '1');
  later.initEvents();
  check(store.get('homedesigner.onboarding.v1') === 'skip' && !later.shouldShowOnboarding(later.onboardingGate(0)), 'an install past its first launch is skip when the flag turns on');

  // ---- The starter step: as long as the work, capped, never padded -----------------
  {
    let slow = 0;
    const t0 = Date.now();
    await on.runStarterWork(() => {}, () => { slow++; }, 3000);
    check(Date.now() - t0 < 100 && slow === 0, 'quick work: the step ends with the work (no padding)');
    await on.runStarterWork(() => new Promise((r) => setTimeout(r, 60)), () => { slow++; }, 20);
    check(slow === 1, 'slow work: the cap fires (the step closes) and the work still finishes');
    check(on.STARTER_CAP_MS === 3000, 'the cap is 3 s');
    let thrown = false;
    try { await on.runStarterWork(() => { throw new Error('x'); }, () => {}, 3000); } catch { thrown = true; }
    check(thrown, 'a failed plan is reported to the caller (the screen falls back to the start chooser)');
  }

  // ---- Events --------------------------------------------------------------------
  {
    sent.length = 0;
    on.trackEvent('onboarding_shown');
    for (const d of on.ONBOARDING_ANSWER_DETAILS) on.trackEvent('onboarding_answer', d);
    on.trackEvent('onboarding_answer', 'q1:my house');
    on.trackEvent('onboarding_answer', 'q4:skip');
    on.trackEvent('onboarding_answer');
    on.trackEvent('onboarding_plan', 'terrace-house');
    on.trackEvent('onboarding_plan', 'not-a-sample');
    on.trackEvent('onboarding_import');
    on.trackEvent('onboarding_import', 'something');
    on.trackEvent('pro_wall_shown', 'onboarding');
    on.trackEvent('pro_wall_action', 'close:onboarding');
    on.trackEvent('pro_wall_action', 'offer_shown:onboarding');
    // The queue goes out on its batch timer (2 s), 20 events a request.
    for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 2200));
    const evs = sent.flatMap((b) => b.events);
    const of = (name) => evs.filter((e) => e.event === name);
    check(of('onboarding_shown').length === 1 && !('detail' in of('onboarding_shown')[0]), 'onboarding_shown is sent, with no detail');
    check(of('onboarding_answer').map((e) => e.detail).join() === on.ONBOARDING_ANSWER_DETAILS.join(), 'onboarding_answer sends only the thirteen fixed q<n>:<answer> details');
    check(on.ONBOARDING_ANSWER_DETAILS.includes('q1:new_home') && on.ONBOARDING_ANSWER_DETAILS.includes('q2:skip'), 'details look like q1:new_home and q2:skip');
    check(of('onboarding_plan').map((e) => e.detail).join() === 'terrace-house', 'onboarding_plan sends only a bundled sample id');
    check(of('onboarding_import').length === 1 && !('detail' in of('onboarding_import')[0]), 'onboarding_import is sent, with no detail');
    check(of('pro_wall_shown').some((e) => e.detail === 'onboarding'), 'pro_wall_shown onboarding is sent');
    check(of('pro_wall_action').map((e) => e.detail).join() === 'close:onboarding,offer_shown:onboarding', 'close and second-offer details carry the onboarding wall');
  }
  {
    const worker = read('workers/design-sync/src/hd-events.ts');
    const setOf = (name) => {
      const m = worker.match(new RegExp(`${name}: new Set\\(\\[([^\\]]*)\\]\\)`));
      return m ? [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]).sort().join() : null;
    };
    check(['onboarding_shown', 'onboarding_answer', 'onboarding_plan', 'onboarding_import'].every((e) => worker.includes(`  '${e}',`)), 'the worker accepts the four onboarding event names');
    check(setOf('onboarding_answer') === [...on.ONBOARDING_ANSWER_DETAILS].sort().join(), 'the worker allows exactly the app\'s onboarding_answer details');
    check(setOf('onboarding_plan') === [...on.STARTER_SAMPLES].sort().join(), 'the worker allows exactly the samples the table can return');
    check(['later', 'close', 'buy_tap', 'sheet', 'offer_shown', 'offer_buy_tap', 'offer_dismiss'].every((st) => worker.includes(`'${st}:onboarding'`)), 'the worker accepts pro_wall_action details for the onboarding wall');
  }

  // ---- Wiring --------------------------------------------------------------------
  {
    const ev = read('src/lib/events.ts');
    check(/initFirst3D\(first\);[^\n]*\n\s*initOnboarding\(first\);/.test(ev), 'events.ts decides it on the same launch and the same test as first-3D and app_first_open');
    const pro = read('src/lib/pro.ts');
    check(/\| 'onboarding';\s*export type ProPlanID/.test(pro), "'onboarding' is a ProTrigger");

    const ps = read('src/components/ProjectsScreen.tsx');
    const plan = ps.slice(ps.indexOf('onPlan={(sampleId) => {'), ps.indexOf('/>', ps.indexOf('onPlan={(sampleId) => {')));
    check(plan.includes('openSample(sampleId, SAMPLE_BY_ID[sampleId]?.name'), 'the starter plan opens through openSample, the same path as a Templates card');
    check(plan.split("openUpsell(null, 'onboarding')").length === 2 && plan.includes('!pro.isPro && !pro.upsellOpen'), 'after the plan, the Pro screen opens once with trigger onboarding (not for Pro users)');
    check(plan.includes("trackEvent('onboarding_plan', sampleId"), 'onboarding_plan carries the sample id');
    const imp = ps.slice(ps.indexOf('onImport={() => {', ps.indexOf('<Onboarding')), ps.indexOf('onPlan={(sampleId)'));
    check(imp.includes('startImport?.()') && !imp.includes('openUpsell') && !imp.includes('openSample'), 'the import answer runs the start chooser\'s import path, with no plan and no Pro screen');
    const openSample = ps.slice(ps.indexOf('const openSample = '), ps.indexOf('};', ps.indexOf('const openSample = ')));
    check(openSample.includes('createProject(name, { sample: true })') && !openSample.includes('requirePro'), 'openSample makes a sample project (free, not counted) and never opens the projects wall');
    check(/if \(onboarding\) \{ endOnboarding\(\); return true; \}/.test(ps), 'Android back during the questions returns to the start chooser');
    check(/onboardingUp = shouldShowOnboarding\(onboardingGate\(projects\.listProjects\(\)\.length\)\) && markOnboardingShown\(\);/.test(ps), 'shown only if "shown" can be stored, decided once per launch');

    const ob = read('src/components/Onboarding.tsx');
    check(/onClose=\{\(\) => \{ if \(!building\) onClose\(\); \}\}/.test(ob) && ob.includes('onClick={onClose}'), 'Close, backdrop and Escape leave the questions for the start chooser');
    check(ob.split("t('Skip')").length === 2 && ob.includes('answer(current.q, null)'), 'every question has Skip');
    check(ob.includes('.catch(() => onClose())'), 'a failed starter plan falls back to the start chooser');
    const words = [...ob.matchAll(/t\('([^']+)'\)/g)].map((m) => m[1]);
    check(words.length >= 13 && words.every((w) => !/\bAI\b|artificial|intelligen/i.test(w)), 'no "AI" wording anywhere in the onboarding');
    check(!/\bAI\b/.test(read('src/lib/onboarding.ts').replace(/\/\/.*$/gm, '')), 'no AI wording in the onboarding logic either');

    const modal = read('src/components/ProUpsellModal.tsx');
    const close = modal.slice(modal.indexOf('const closeWall = () => {'), modal.indexOf('};', modal.indexOf('const closeWall = () => {')));
    check(close.includes("void onProScreenClosed(upsellTrigger ?? upsellFeature ?? 'direct');") && !close.includes("'onboarding'"),
      'closing the Pro screen runs the second-offer close path for every trigger, onboarding included');
    const flow = read('src/lib/secondOfferFlow.ts');
    check(/enabled: SECOND_OFFER_ENABLED,/.test(flow) && /if \(!secondOfferEligible\(currentGate\(\)\)\) return false;/.test(flow), 'that close path still checks its own flag (VITE_SECOND_OFFER) and native first');
  }

  const pkg = JSON.parse(read('package.json'));
  check(pkg.scripts.test.includes('node tests/onboarding.mjs') && pkg.scripts['test:ci'].includes('node tests/onboarding.mjs'), 'in npm test and test:ci');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(`onboarding: ${checks} checks passed`);
