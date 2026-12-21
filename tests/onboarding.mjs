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
    writeFileSync(entry, `export * from '${rootImport}/src/lib/onboarding.ts';\nexport { trackEvent, initEvents } from '${rootImport}/src/lib/events.ts';\n`
      + `export { getBuildStatus, setBuildStatus, subscribeBuildStatus } from '${rootImport}/src/lib/buildPlay.ts';\n`
      + `export { shouldShowExit3DWall, noteLeft3D } from '${rootImport}/src/lib/exit3dWall.ts';\n`
      + `export { introSettled, markIntroSettled, subscribeIntro } from '${rootImport}/src/lib/introGate.ts';\n`);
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
    check(plan.includes('requestOnboardingPro();') && !plan.includes('openUpsell'), 'after the plan, the Pro screen is asked for (App.tsx opens it when due), not opened on the spot');
    check(plan.includes("trackEvent('onboarding_plan', sampleId"), 'onboarding_plan carries the sample id');
    const imp = ps.slice(ps.indexOf('onImport={() => {', ps.indexOf('<Onboarding')), ps.indexOf('onPlan={(sampleId)'));
    check(imp.includes('startImport?.()') && !imp.includes('openUpsell') && !imp.includes('openSample'), 'the import answer runs the start chooser\'s import path, with no plan and no Pro screen');
    const openSample = ps.slice(ps.indexOf('const openSample = '), ps.indexOf('};', ps.indexOf('const openSample = ')));
    check(openSample.includes('createProject(name, { sample: true })') && !openSample.includes('requirePro'), 'openSample makes a sample project (free, not counted) and never opens the projects wall');
    check(/if \(onboarding && introDone\) \{ endOnboarding\(\); return true; \}/.test(ps), 'Android back during the questions returns to the start chooser');
    check(/onboardingUp = shouldShowOnboarding\(onboardingGate\(projects\.listProjects\(\)\.length\)\);/.test(ps), 'decided once per launch');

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

  // ---- Follow-up 1: the Pro screen waits for the build animation ------------------
  {
    const base = { pending: true, screen: 'editor', view: '3d', build: 'idle', webgl: true, upsellOpen: false, isPro: false };
    const due = (over) => on.onboardingProDue({ ...base, ...over });
    check(due({ pending: false }) === 'wait', 'nothing asked for: nothing happens');
    check(due({ build: 'running' }) === 'wait', 'in 3D while the build animation plays: wait, never over it');
    check(due({ build: 'none' }) === 'wait', 'in 3D before the 3D view is up (still loading): wait');
    check(due({ build: 'idle' }) === 'open', 'in 3D once the animation has ended (or never started): open');
    check(due({ screen: 'projects' }) === 'wait', 'left the editor before it was due: wait for the return to the editor');
    check(due({ view: '2d', build: 'none' }) === 'open', 'in the 2D editor (left 3D, or no first-3D): open');
    check(due({ webgl: false, build: 'none' }) === 'open', 'no WebGL: no animation to wait for');
    check(due({ upsellOpen: true }) === 'drop', 'another Pro screen already open: dropped (one per first session)');
    check(due({ isPro: true }) === 'drop', 'a Pro user: dropped');

    // The build status signal Scene3D reports.
    let calls = 0;
    const unsub = on.subscribeBuildStatus(() => { calls++; });
    check(on.getBuildStatus() === 'none', 'build status starts as none (no 3D view)');
    on.setBuildStatus('running'); on.setBuildStatus('running'); on.setBuildStatus('idle');
    check(on.getBuildStatus() === 'idle' && calls === 2, 'build status changes notify once per change');
    unsub(); on.setBuildStatus('none');
    check(calls === 2, 'unsubscribed listeners hear nothing');

    // A whole first session: plan opens, 3D loads, the animation plays and ends, Pro opens once.
    store.clear();
    let opened = 0;
    const open = () => { opened++; };
    const step = (inputs) => {
      const d = on.onboardingProDue({ ...base, pending: on.onboardingProPending(), ...inputs });
      if (d === 'drop') on.dropOnboardingPro();
      else if (d === 'open') on.openOnboardingPro(open);
      return d;
    };
    check(!on.onboardingProSeenOrPending(), 'before the plan: no onboarding Pro screen seen or pending');
    on.requestOnboardingPro();
    check(on.onboardingProSeenOrPending(), 'once asked for, it counts as pending');
    step({ view: '3d', build: 'none' });
    step({ view: '3d', build: 'running' });
    check(opened === 0, 'not opened while 3D loads or the animation plays');
    step({ screen: 'projects', build: 'none' });
    check(opened === 0, 'left for the home screen mid-animation: not opened there');
    step({ screen: 'editor', view: '3d', build: 'idle' });
    check(opened === 1 && !on.onboardingProPending(), 'opened on the return to the editor, once no animation is playing');
    step({ view: '3d', build: 'idle' });
    on.openOnboardingPro(open);
    check(opened === 1, 'never opened twice');
    check(store.get('homedesigner.onboardingPro.v1') === 'shown' && on.onboardingProSeenOrPending(), 'written down as shown for this install');

    // Leaving 3D for 2D mid-animation: no 3d_exit wall; the onboarding one opens in the 2D editor.
    store.clear();
    opened = 0;
    on.requestOnboardingPro();
    step({ view: '3d', build: 'running' });
    const free = { from: '3d', isPro: false, dialogOpen: false, reviewAsked: false };
    let exitOpens = 0;
    check(!on.noteLeft3D({ ...free, onboardingPro: on.onboardingProSeenOrPending() }, () => { exitOpens++; }) && exitOpens === 0,
      'leaving 3D while the onboarding Pro screen is pending: no 3d_exit wall');
    check(!store.has('homedesigner.exit3dWall.v1'), 'and the 3d_exit wall is not used up either');
    step({ view: '2d', build: 'none' });
    check(opened === 1, 'the onboarding Pro screen then opens in the 2D editor');
    check(!on.shouldShowExit3DWall(false, { ...free, onboardingPro: on.onboardingProSeenOrPending() }), 'an install shown the onboarding Pro screen never gets the 3d_exit wall');
    check(on.shouldShowExit3DWall(false, { ...free, onboardingPro: false }) && on.shouldShowExit3DWall(false, free), 'other installs still get the 3d_exit wall as before');

    // Another wall got there first: drop ours.
    store.clear();
    opened = 0;
    on.requestOnboardingPro();
    step({ upsellOpen: true });
    check(opened === 0 && !on.onboardingProPending(), 'a Pro screen already open: the onboarding one is dropped, not stacked');

    const tb = read('src/components/Toolbar.tsx');
    check(/reviewAsked: reviewAskedThisSession\(\),\s*onboardingPro: onboardingProSeenOrPending\(\),\s*\}, \(\) => pro\.openUpsell\(null, '3d_exit'\)\);/.test(tb), 'the 2D toggle passes onboardingProSeenOrPending to the 3d_exit rule');
    const sc = read('src/components/Viewer3D/Scene3D.tsx');
    check(sc.includes("if (!scope) setBuildStatus(buildOn && !walkMode ? 'running' : 'idle');") && sc.includes("useEffect(() => () => { if (!scope) setBuildStatus('none'); }, [scope]);"),
      'Scene3D reports running while BuildAnimation is on, idle after its onDone, none when it unmounts');
    check(/onDone=\{\(\) => setBuildOn\(false\)\}/.test(sc), 'the end of the animation is BuildAnimation onDone (buildOn false)');
    const app = read('src/App.tsx');
    const first3d = app.indexOf('if (takeFirst3D(useDesign.getState().walls.length))');
    const hook = app.indexOf('const due = onboardingProDue({');
    check(first3d > 0 && hook > first3d, 'App decides after the first-3D switch, in the same tick');
    check(app.slice(hook, hook + 400).includes('view: useDesign.getState().view,'), 'App reads the view live, so the starter plan\'s flip to 3D is seen');
    check(app.includes("else if (due === 'open') openOnboardingPro(() => useProStore.getState().openUpsell(null, 'onboarding'));"), 'App opens it with trigger onboarding');
  }

  // ---- Follow-up 2: the questions wait for the intro video -------------------------
  {
    let heard = 0;
    on.subscribeIntro(() => { heard++; });
    check(!on.introSettled(), 'at launch the intro is not settled');
    on.markIntroSettled(); on.markIntroSettled();
    check(on.introSettled() && heard === 1, 'finished or skipped: settled, announced once');
    const iv = read('src/components/IntroVideo.tsx');
    check(/useEffect\(\(\) => \{\s*if \(!show\) markIntroSettled\(\);\s*\}, \[show\]\);/.test(iv), 'IntroVideo settles once it is gone: video ended, skipped, or never shown');
    const ps = read('src/components/ProjectsScreen.tsx');
    check(ps.includes('const introDone = useSyncExternalStore(subscribeIntro, introSettled);') && ps.includes('{onboarding && introDone && ('), 'the questions mount only once the intro is settled');
    const ob = read('src/components/Onboarding.tsx');
    check(/useEffect\(\(\) => \{\s*markOnboardingShown\(\);\s*trackEvent\('onboarding_shown', undefined, \{ once: true \}\);\s*\}, \[\]\);/.test(ob), 'onboarding_shown is sent (and shown written down) when the questions are visible');
  }

  const pkg = JSON.parse(read('package.json'));
  check(pkg.scripts.test.includes('node tests/onboarding.mjs') && pkg.scripts['test:ci'].includes('node tests/onboarding.mjs'), 'in npm test and test:ci');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(`onboarding: ${checks} checks passed`);
