// The home screen's anonymous events (1.22.95, EXEC cycle 653): `home` with
// tab:<tab>, news:<feed article id> or action:<feed target>, and the `feed`
// Pro wall. Client shapes, client/worker parity, and the wiring in the screens.
//
//   node tests/home-events.mjs
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { build } from 'esbuild';
import ts from 'typescript';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const rootImport = root.replaceAll('\\', '/');
const dir = mkdtempSync(join(tmpdir(), 'hdhome-'));
const entry = join(root, '.home-events-entry.tmp.ts');
writeFileSync(entry, `export * from '${rootImport}/src/lib/events.ts';`);
const out = join(dir, 'bundle.mjs');

globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
globalThis.document = { visibilityState: 'visible', addEventListener: () => {} };
globalThis.window = { setTimeout, clearTimeout, addEventListener: () => {} };
const sent = [];
globalThis.fetch = async (url, init) => { sent.push(JSON.parse(init.body)); return { status: 202 }; };

let mod;
let worker;
try {
  await build({
    entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: out,
    define: { 'import.meta.env.VITE_CLOUD_SYNC_URL': '"https://sync.example.test/"', __APP_VERSION__: '"1.23.0"' },
  });
  mod = await import(pathToFileURL(out).href);
  const wsrc = readFileSync('workers/design-sync/src/hd-events.ts', 'utf8');
  writeFileSync(join(dir, 'hd-events.mjs'), ts.transpileModule(wsrc, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText);
  worker = await import(pathToFileURL(join(dir, 'hd-events.mjs')).href);
} finally {
  rmSync(entry, { force: true });
}

let checks = 0;
const check = (v, label) => { assert.ok(v, label); checks++; };
const {
  trackEvent, flush, HOME_TABS, HOME_ACTION_TARGETS, HOME_DETAILS, HOME_NEWS_ID, isHomeDetail, homeNewsDetail,
  trackHomeTab, trackHomeNews, trackHomeAction, PRO_WALL_FROM, PRO_WALL_ACTIONS,
} = mod;
const sentHome = () => sent.flatMap((r) => r.events).filter((e) => e.event === 'home');

try {
  // --- shapes ---------------------------------------------------------------
  check(HOME_TABS.join() === 'home,templates,projects,settings', 'four tabs: home, templates, projects, settings');
  const feedSrc = readFileSync('src/lib/feed.ts', 'utf8');
  const feedTargets = [...feedSrc.match(/export type FeedTarget =([^;]*);/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  const feedTargetList = [...feedSrc.match(/const TARGETS: FeedTarget\[\] = \[([^\]]*)\]/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  check(HOME_ACTION_TARGETS.join() === feedTargets.join() && feedTargets.join() === feedTargetList.join(), 'action targets are exactly FeedTarget (and the feed cleaner list)');
  check(HOME_DETAILS.join() === ['tab:home', 'tab:templates', 'tab:projects', 'tab:settings', 'news:other',
    'action:templates', 'action:projects', 'action:pro', 'action:template:courtyard', 'action:template:modern',
    'competition:card', 'competition:home', 'competition:submit'].join(), 'home has exactly thirteen fixed details (1.23.5 card/home, 1.23.6 submit)');
  check(!HOME_DETAILS.some((d) => d.startsWith('path:')), 'no path:<step> detail: the five-step path has no tappable step');
  check(String(HOME_NEWS_ID) === String(/^[a-z0-9][a-z0-9-]{0,39}$/), 'article ids are [a-z0-9][a-z0-9-]{0,39}');
  check(HOME_DETAILS.every((d) => /^(tab|news|action|competition):[a-z0-9:-]+$/.test(d) && d.length <= 64), 'every fixed detail is lowercase, fixed and passes the worker DETAIL check');

  // --- news ids -------------------------------------------------------------
  const feed = JSON.parse(readFileSync('public/feed/v1/en.json', 'utf8'));
  check(feed.items.length > 0 && feed.items.every((i) => homeNewsDetail(i.id) === `news:${i.id}`), 'every id in our own feed file is sent as is');
  check(homeNewsDetail('Styles 2026') === 'news:styles-2026', 'the id goes through the usual slug first');
  check(homeNewsDetail('-update') === 'news:update', 'a leading dash is dropped by the slug');
  for (const bad of ['', 'a_b', 'a.b', 'a:b', 'jane@example.com', `a${'b'.repeat(40)}`, '___', '..', 'https://x.test/a', null, undefined, 42]) {
    check(homeNewsDetail(bad) === 'news:other', `a non-matching article id ${JSON.stringify(bad)} becomes news:other`);
  }
  check(homeNewsDetail(`a${'b'.repeat(39)}`) === `news:a${'b'.repeat(39)}`, 'a 40-character id is kept');

  // --- client allowlist -------------------------------------------------------
  for (const d of ['tab:editor', 'tab:home:2', 'news:', 'news:Kitchen', 'news:a_b', 'news:a b', 'action:other', 'action:pro:yearly',
    'path:1', 'search:kitchen', 'project:my-house', 'My kitchen plan', '', undefined]) {
    check(!isHomeDetail(d ?? ''), `client refuses home detail ${JSON.stringify(d)}`);
  }
  // No detail can carry free text: everything accepted is a fixed value or news:<id> in the id shape.
  const corpus = ['tab:home', 'news:update-2026-12', 'news:other', 'action:pro', 'news:my kitchen', 'news:hello world', 'news:jane@example.com',
    'news:a.b', 'action:My Plan', 'tab:Home', 'news:' + 'x'.repeat(41)];
  check(corpus.filter(isHomeDetail).every((d) => HOME_DETAILS.includes(d) || /^news:[a-z0-9][a-z0-9-]{0,39}$/.test(d)), 'accepted details are fixed values or a news id, never free text');

  // --- client/worker parity ---------------------------------------------------
  check(worker.HD_EVENT_NAMES.has('home') && worker.HD_EVENT_NAMES.size === 16, 'the worker accepts home among its 16 events (pro_buy_tap is the 16th, 12314)');
  check([...worker.HD_EVENT_DETAILS.home].sort().join() === [...HOME_DETAILS].sort().join(), 'worker and client have the same fixed home details');
  check(String(worker.HD_EVENT_DETAIL_PATTERNS.home) === String(/^news:[a-z0-9][a-z0-9-]{0,39}$/), 'the worker news pattern is the client id rule');
  const workerOk = (d) => worker.HD_EVENT_DETAILS.home.has(d) || worker.HD_EVENT_DETAIL_PATTERNS.home.test(d);
  const probe = [...HOME_DETAILS, ...corpus, 'news:-x', 'news:a', 'news:a-', `news:a${'b'.repeat(39)}`, `news:a${'b'.repeat(40)}`, 'news:a:b', 'path:1', 'tab:', 'action:'];
  check(probe.every((d) => isHomeDetail(d) === workerOk(d)), 'client and worker agree on every probed home detail');
  check(Object.keys(worker.HD_EVENT_DETAIL_PATTERNS).join() === 'home', 'only home has a patterned detail');

  // --- tracking and once rules -----------------------------------------------------
  sent.length = 0;
  trackHomeTab('templates');
  trackHomeTab('templates');
  trackHomeTab('projects');
  trackHomeNews('update-2026-12');
  trackHomeNews('update-2026-12');
  trackHomeNews('Not_An_Id');
  trackHomeNews('also.bad');
  trackHomeAction('pro');
  trackHomeAction('pro');
  trackHomeAction('template:courtyard');
  trackEvent('home', 'news:My Kitchen');
  trackEvent('home', 'tab:editor');
  trackEvent('home', 'path:2');
  trackEvent('home');
  await flush();
  const home = sentHome();
  check(home.map((e) => e.detail).join() === 'tab:templates,tab:projects,news:update-2026-12,news:other,action:pro,action:pro,action:template:courtyard',
    'tab and news once per detail per session, every action tap, anything else dropped');
  check(home.every((e) => Object.keys(e).sort().join() === 'detail,event'), 'a home event is only { event, detail }');

  // --- the feed Pro wall --------------------------------------------------------
  check(PRO_WALL_FROM.includes('feed'), 'feed is a Pro wall source');
  check(['buy_tap:feed', 'later:feed', 'sheet:feed'].every((d) => PRO_WALL_ACTIONS.includes(d) && worker.HD_EVENT_DETAILS.pro_wall_action.has(d)), 'buy_tap:feed, later:feed and sheet:feed on client and worker');
  check(!worker.HD_EVENT_DETAILS.pro_wall_shown, 'the worker does not restrict pro_wall_shown, so feed is accepted there');
  check(/export type ProTrigger =[^;]*'feed'/.test(readFileSync('src/lib/pro.ts', 'utf8')), 'feed is a ProTrigger');
  const modal = readFileSync('src/components/ProUpsellModal.tsx', 'utf8');
  const triggerCopy = modal.match(/export const TRIGGER_COPY[^=]*=\s*\{([\s\S]*?)\n\};/)[1];
  // The article's Pro button opened the wall with no feature and no trigger (generic pitch, default plan).
  // With no feature resolveUpsellCopy returns null whatever the trigger, and feed has no copy of its own.
  check(!/^\s*'feed':/m.test(triggerCopy), 'feed has no trigger copy: the article opens the same generic Pro pitch');
  check(/if \(!featureCopy\) return null;/.test(modal), 'with no feature the wall shows the generic pitch whatever the trigger');

  // --- wiring -----------------------------------------------------------------------
  const screen = readFileSync('src/components/ProjectsScreen.tsx', 'utf8');
  check(/const setTab = \(next: HomeTabId\) => \{\s*\/\/[^\n]*\n\s*if \(next !== tab\) trackHomeTab\(next\);/.test(screen), 'setTab sends tab:<tab> only when the tab changes');
  check(!/useState<HomeTabId>\(initialTab\)[^\n]*track/.test(screen) && screen.split('trackHomeTab(').length - 1 === 3, 'the initial tab sends nothing; setTab and the two Settings buttons send tab');
  check((screen.match(/onClick=\{\(\) => \{ trackHomeTab\('settings'\); onSettings\(\); \}\}/g) ?? []).length === 2, 'both Settings buttons (header and tab bar) send tab:settings');
  check(screen.includes('onArticle={(item, lang) => { trackHomeNews(item.id); setArticle({ item, lang }); }}'), 'opening an article sends news:<id>');
  check(/const followTarget = \(target: FeedTarget\) => \{\s*trackHomeAction\(target\);/.test(screen), 'every article action / Try it tap sends action:<target>');
  check(screen.includes("if (target === 'pro') useProStore.getState().openUpsell(null, 'feed');"), 'an article opens the Pro wall with no feature and trigger feed');
  const article = readFileSync('src/components/home/NewsArticle.tsx', 'utf8');
  check(article.includes('onClick={() => onTarget(target)}') && article.includes('onClick={() => onTarget(item.action!.target)}'), 'the Try it row and the action button both go through onTarget');
  const homeTab = readFileSync('src/components/home/HomeTab.tsx', 'utf8');
  check(homeTab.includes('const open = () => onArticle(item, feed.lang);') && homeTab.split('onClick={open}').length - 1 === 2, 'both news card kinds open through onArticle');
  check(!/onClick|onPress|role="button"/.test(readFileSync('src/components/home/Path.tsx', 'utf8')), 'Path.tsx has no tappable step (why there is no path detail)');
  // 1.23.5: the competition card and the competition home count every open (cycle 685).
  check(screen.includes("onCompetition={() => { trackHomeCompetition('card'); setCompetitionOpen(true); }}"), 'opening the competition card sends home competition:card');
  const ch = screen.slice(screen.indexOf('const openCompetitionHome'), screen.indexOf('const openCompetitionHome') + 300);
  check(ch.indexOf("trackHomeCompetition('home')") > 0 && ch.indexOf("trackHomeCompetition('home')") < ch.indexOf('openProject('), 'opening the competition home sends competition:home, for a start and a reopen');
} finally {
  // 1.23.6: Submit entry, only in the competition home's 3D view (R20 rec 1).
  const app = readFileSync('src/App.tsx', 'utf8');
  check(/const inCompetitionHome = !!competition && competitionStage\(competition\) === 'open' && !!competitionHomeId\s*&& screen === 'editor' && projects\.getActiveId\(\) === competitionHomeId;\s*const onCompetitionHome = inCompetitionHome && view === '3d';/.test(app), 'Submit entry shows only while entries are open, in the competition home (its id must exist), in the editor, in 3D');
  const sub = app.slice(app.indexOf('const submitCompetitionEntry'), app.indexOf('const submitCompetitionEntry') + 260);
  check(sub.indexOf("trackHomeCompetition('submit')") > 0 && sub.indexOf("trackHomeCompetition('submit')") < sub.indexOf('handleRender(2)')
    && /if \(await handleRender\(2\)\) void openForumPage\(competitionEntryUrl\(competition\)\)/.test(sub), 'the tap is counted, saves the 3D picture, then opens the Showcase post page (only if saved)');
  check(/onCompetitionHome && \(?[\s\S]{0,200}data-competition-submit/.test(app) && /onClick=\{\(\) => void submitCompetitionEntry\(\)\}/.test(app), 'the button is rendered only behind onCompetitionHome and calls submitCompetitionEntry');
  const scene = readFileSync('src/components/Viewer3D/Scene3D.tsx', 'utf8');
  check(app.includes('const saved = await capture(scale);') && app.includes('return saved;')
    && scene.includes('const saved = await saveImage(dataUrl, ') && scene.includes('if (saved) notePositiveMoment();')
    && /return saved;\s*\};\s*return \(\) => \{\s*sceneCapture\.current = null;/.test(scene),
    'a cancelled save (share sheet closed) returns false, so Submit entry does not open the forum');
  rmSync(dir, { recursive: true, force: true });
}
console.log(`home-events: ${checks} checks passed`);
