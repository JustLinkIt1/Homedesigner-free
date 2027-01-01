// Part 56 (EXEC cycles 594/595/597): point packs shown as "Up to {plans} AI
// plans or {edits} AI edits", plus the free-grant line.
//
// Pins the counts the accepted copy was written for (6/20/50 plans, 20/60/150
// edits), the worker and the app agreeing on them, and the rendered pl/ru
// strings. The pl/ru catalog rows use the "many" plural form; if a pack size or
// a points price changes so a count needs another form, this fails.
//
//   node tests/point-pack-counts.mjs
import assert from 'node:assert/strict';
import { removeAtExit } from './temp-dir.mjs';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = process.cwd();
const dir = mkdtempSync(join(root, '.point-pack-counts-'));
removeAtExit(dir);
let checks = 0;
const check = (ok, message) => { assert.ok(ok, message); checks++; };
const load = async (src, name) => {
  const out = join(dir, `${name}.mjs`);
  writeFileSync(out, ts.transpileModule(readFileSync(join(root, src), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 },
  }).outputText);
  return import(pathToFileURL(out).href);
};

try {
  const worker = await load('workers/design-sync/src/points.ts', 'points');
  const app = await load('src/lib/pointPackCounts.ts', 'pointPackCounts');
  const { RU } = await load('src/locales/ru.ts', 'ru');
  const { PL } = await load('src/locales/pl.ts', 'pl');

  // --- the worker's figures ------------------------------------------------
  const expected = [
    { id: 'points_2000', plans: 6, edits: 20 },
    { id: 'points_6000', plans: 20, edits: 60 },
    { id: 'points_15000', plans: 50, edits: 150 },
  ];
  check(worker.PACKS.length === expected.length, 'three packs');
  for (const [i, want] of expected.entries()) {
    const pack = worker.PACKS[i];
    const got = worker.packWorkCounts(pack.points);
    check(pack.id === want.id, `pack ${i} is ${want.id}`);
    check(got.approxPlans === want.plans, `${pack.id}: ${got.approxPlans} plans, want ${want.plans}`);
    check(got.approxEdits === want.edits, `${pack.id}: ${got.approxEdits} edits, want ${want.edits}`);
  }
  // Plans round down (300 does not divide 2,000): never more than the pack buys.
  check(worker.packWorkCounts(2_000).approxPlans * worker.FEATURES.plan_design.points <= 2_000, 'plans floor');

  // /v1/points spreads the counts into every pack; nothing else about packs changed.
  const index = readFileSync(join(root, 'workers/design-sync/src/index.ts'), 'utf8');
  check(/approxRooms:[^\n]*\n[^\n]*\n\s*\.\.\.packWorkCounts\(pack\.points\),/.test(index), '/v1/points packs carry approxPlans/approxEdits');

  // --- the app: worker fields first, same constants as fallback, else hidden
  const features = { plan_design: { points: worker.FEATURES.plan_design.points }, plan_chat: { points: worker.FEATURES.plan_chat.points } };
  for (const [i, want] of expected.entries()) {
    const pack = { ...worker.PACKS[i], ...worker.packWorkCounts(worker.PACKS[i].points) };
    check(JSON.stringify(app.packWork(pack, features)) === JSON.stringify({ plans: want.plans, edits: want.edits }), `app reads worker counts for ${pack.id}`);
    const old = { ...worker.PACKS[i] }; // older worker: no approx fields
    check(JSON.stringify(app.packWork(old, features)) === JSON.stringify({ plans: want.plans, edits: want.edits }), `old worker: app computes the same for ${pack.id}`);
  }
  check(app.packWork({ points: 2000, approxPlans: 9, approxEdits: 30 }, features).plans === 9, 'worker figure wins over the local sum');
  check(app.packWork({ points: 2000 }, {}) === null, 'no counts and no prices: line hidden');
  check(app.packWork({ points: 2000 }, undefined) === null, 'no features block: line hidden');
  check(app.packWork({ points: 2000, approxPlans: '6', approxEdits: 20 }, {}) === null, 'malformed worker count is not shown');
  check(app.packWork({ points: 200 }, features) === null, 'a pack too small for one plan shows no "Up to 0"');

  // --- rendered strings ----------------------------------------------------
  const en = 'Up to {plans} AI plans or {edits} AI edits';
  const line = (dict, w) => app.packWorkLine(dict ? dict[en] : en, { plans: w.plans, edits: w.edits });
  const wantRu = ['До 6 ИИ-планов или 20 изменений', 'До 20 ИИ-планов или 60 изменений', 'До 50 ИИ-планов или 150 изменений'];
  const wantPl = ['Do 6 planów AI lub 20 zmian AI', 'Do 20 planów AI lub 60 zmian AI', 'Do 50 planów AI lub 150 zmian AI'];
  const wantEn = ['Up to 6 AI plans or 20 AI edits', 'Up to 20 AI plans or 60 AI edits', 'Up to 50 AI plans or 150 AI edits'];
  for (const [i, w] of expected.entries()) {
    check(line(null, w) === wantEn[i], `en: ${line(null, w)}`);
    check(line(RU, w) === wantRu[i], `ru: ${line(RU, w)}`);
    check(line(PL, w) === wantPl[i], `pl: ${line(PL, w)}`);
    // planów/zmian and планов/изменений are the "many" forms; 6, 20, 50, 60, 150 all take it.
    for (const n of [w.plans, w.edits]) {
      check(new Intl.PluralRules('ru').select(n) === 'many', `ru: ${n} takes the "many" form`);
      check(new Intl.PluralRules('pl').select(n) === 'many', `pl: ${n} takes the "many" form`);
    }
  }
  check(RU['Free points: 1 AI plan or 3 AI changes'] === 'Бесплатные баллы: 1 ИИ-план или 3 изменения', 'ru free-grant line');
  check(PL['Free points: 1 AI plan or 3 AI changes'] === 'Darmowe punkty: 1 plan AI lub 3 zmiany', 'pl free-grant line');
  // 'points' follows pack sizes and every AI cost: one "many" form, so every
  // pack size and worker price must take it (1.22.74).
  check(RU.points === 'баллов' && PL.points === 'punktów', 'ru/pl points use the "many" form');
  for (const n of [...worker.PACKS.map((p) => p.points), ...Object.values(worker.FEATURES).map((f) => f.points)]) {
    check(new Intl.PluralRules('ru').select(n) === 'many', `ru: ${n} ${RU.points}`);
    check(new Intl.PluralRules('pl').select(n) === 'many', `pl: ${n} ${PL.points}`);
  }

  // --- the free-grant line: only on the untouched 400 ----------------------
  check(app.FREE_GRANTS.includes(worker.FREE_GRANT_POINTS) && app.FREE_GRANTS.includes(worker.APP_GRANT_POINTS), 'app and worker agree on the grant');
  check(worker.FEATURES.plan_design.points === worker.FREE_GRANT_POINTS && worker.FEATURES.plan_chat.points * 3 === worker.FREE_GRANT_POINTS, 'grant = 1 plan or 3 changes');
  const fresh = { balance: 400, features, lifetime: { granted: 400, purchased: 0, spent: 0 } };
  check(app.isUntouchedFreeGrant(fresh), 'fresh grant shows the line');
  check(!app.isUntouchedFreeGrant({ ...fresh, balance: 300, lifetime: { granted: 400, purchased: 0, spent: 100 } }), 'after an edit: hidden');
  check(!app.isUntouchedFreeGrant({ ...fresh, balance: 2400, lifetime: { granted: 400, purchased: 2000, spent: 0 } }), 'after a purchase: hidden');
  check(!app.isUntouchedFreeGrant({ ...fresh, balance: 400, lifetime: { granted: 400, purchased: 2000, spent: 2000 } }), 'back at 400 after spending: hidden');
  check(!app.isUntouchedFreeGrant({ balance: 400, features }), 'no lifetime block: hidden');
  check(!app.isUntouchedFreeGrant({ ...fresh, features: { plan_design: { points: 350 }, plan_chat: { points: 100 } } }), 'prices no longer one plan or three changes: hidden');
  check(app.isUntouchedFreeGrant({ ...fresh, balance: 300, lifetime: { granted: 300, purchased: 0, spent: 0 } }), 'a newer account with 300: shown');
  check(!app.isUntouchedFreeGrant({ ...fresh, balance: 200, lifetime: { granted: 300, purchased: 0, spent: 100 } }), '300, after an edit: hidden');
  check(!app.isUntouchedFreeGrant(null), 'no points state: hidden');
  check(!app.isUntouchedFreeGrant({ balance: 0, features, lifetime: { granted: 0, purchased: 0, spent: 0 } }), 'no grant yet: hidden');

  // --- wired into the UI with literal keys (so tests/i18n.mjs covers them) --
  const packs = readFileSync(join(root, 'src/components/AiPointPacks.tsx'), 'utf8');
  check(packs.includes("packWorkLine(t('Up to {plans} AI plans or {edits} AI edits'), work)"), 'pack button renders the work line');
  // 1.22.82: the plan dialog's short card leads with the work line; everywhere else the price stays on top.
  check(packs.includes('<span className="ai-pack-lead">{workLine}</span><span className="ai-pack-price">{price}</span>'), 'short card: work line first, points and price under it');
  check(packs.includes('<span>{price}</span>{work && <span className="ai-pack-work">{workLine}</span>}'), 'folded list: price first, work line under it');
  check(packs.includes('{short && work'), 'short card without counts keeps the single price line');
  for (const file of ['AccountPointsDialog', 'AiBar', 'AiDesignDialog', 'AiRenderDialog']) {
    check(!/<AiPointPacks.*\sshort\b/.test(readFileSync(join(root, `src/components/${file}.tsx`), 'utf8')), `${file} keeps the folded pack list`);
  }
  const plan = readFileSync(join(root, 'src/components/AiPlanDialog.tsx'), 'utf8');
  check(plan.includes("isUntouchedFreeGrant(points) && <p className=\"ai-fineprint\">{t('Free points: 1 AI plan or 3 AI changes')}</p>"), 'AI plan dialog shows the grant line');

  // 1.22.86: AI plans come with Pro. The count is the server's.
  check(app.proBundlePlans({ features: worker.FEATURES, proBundle: { points: worker.PRO_BUNDLE_POINTS, ...worker.packWorkCounts(worker.PRO_BUNDLE_POINTS) } }) === 10, 'Pro bundle: 10 AI plans from the worker counts');
  check(app.proBundlePlans({ features: worker.FEATURES, proBundle: { points: worker.PRO_BUNDLE_POINTS } }) === 10, 'Pro bundle: 10 AI plans computed from the worker prices');
  check(app.proBundlePlans({ features: worker.FEATURES }) === null && app.proBundlePlans(null) === null, 'Pro bundle: an older worker makes no claim');
  check(app.proBundlePlans({ features: worker.FEATURES, proBundle: { points: 200 } }) === null, 'Pro bundle: under one plan makes no claim');
  check(app.proBundlePlans({ proBundle: { points: 'many' } }) === null, 'Pro bundle: a malformed reply makes no claim');
  // 1 Jan 2027: without Pro the one way to more AI is Pro; packs are the top-up for its owners.
  check(packs.indexOf('if (!isPro) return <section') > 0 && packs.indexOf('if (!isPro) return <section') < packs.indexOf('const packList = <>'), 'without Pro the packs are never drawn');
  check(/if \(!isPro\) return <section[\s\S]*?<AiProOffer points=\{points\} onSeePro=\{onSeePro\} \/>\s*\{restore\}\s*<\/section>;/.test(packs), 'without Pro: the Pro offer, and points bought earlier can still be restored');
  check(packs.includes('const work = bundle && packWork(bundle, points.features);') && packs.includes('{work && <span>'), 'the Pro offer counts only what the server says');
  check(packs.includes('if (!native || !packs || !isPro) return;') && packs.includes("if (isPro && (expanded || short)) trackAiPoints('packs_open', source);"), 'no store prices asked and no packs_open counted where no pack is shown');
  check(plan.includes("const seePro = () => { onClose(); requirePro('aiPlans', 'aiPlans:short'); };") && plan.includes('onSeePro={seePro}'), 'AI plan dialog: See Pro closes it and comes back with Pro');
  const bar = readFileSync(join(root, 'src/components/AiBar.tsx'), 'utf8');
  check(/short && !busy && \(isPro\s*\? <AiPointPacks[\s\S]{0,160}: <AiProOffer/.test(bar), 'assistant: packs with Pro, the Pro offer without');
  const modal = readFileSync(join(root, 'src/components/ProUpsellModal.tsx'), 'utf8');
  check(modal.includes("...(bundlePlans !== null ? [{ icon: WandSparkles, label: '{plans} AI plans included', feature: 'aiPlans' as const, plans: bundlePlans }] : []),"), 'Pro wall: the AI plans bullet needs a server count');
  const appSrc = readFileSync(join(root, 'src/App.tsx'), 'utf8');
  check(appSrc.includes("if (state.isPro && !before.isPro && before.upsellTrigger === 'aiPlans:short') setAiPlanOpen(true);"), 'the AI plan dialog reopens when Pro arrives from its wall');
  for (const lang of ['pl', 'ru']) {
    const src = readFileSync(join(root, 'src/locales', `${lang}.ts`), 'utf8');
    check(/'Pro includes \{n\} AI changes, or \{plans\} whole AI plans.': '[^']*(zmian|изменений)[^']*(planów|планов)[^']*'/.test(src) && /'\{plans\} AI plans included': '[^']*(planów|планов)[^']*'/.test(src), `${lang}: the Pro bundle lines use the "many" form (right for 10 and 30)`);
  }

  console.log(`Point pack counts: ${checks} checks passed`);
} finally { rmSync(dir, { recursive: true, force: true }); }
