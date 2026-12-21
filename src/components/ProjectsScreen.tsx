import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  ChevronRight, Crown, Folder, Home, LayoutGrid, MessageCircle, PenTool, Ruler, Settings, Square, WandSparkles,
} from 'lucide-react';
import { useDesign, type MaybeFloored } from '../store/designStore';
import { confirmDialog, toast } from '../lib/ui';
import { openProjectFile } from '../lib/projectIO';
import { requirePro, type ReplaceExit } from '../lib/pro';
import { replaceSoleProject, reuseEmptyProject } from '../lib/projectReplace';
import { APP_NAME } from '../lib/appInfo';
import { useI18n } from '../lib/i18n';
import { useAiCapabilities } from '../lib/aiCapabilities';
import LanguagePicker from './LanguagePicker';
import AccountButton from './AccountButton';
import * as projects from '../lib/projects';
import { useProStore } from '../store/proStore';
import { useProEntryPrice } from './useProEntryPrice';
import {
  trackEvent, trackHomeAction, trackHomeCompetition, trackHomeNews, trackHomeTab, trackProWallDelete, trackProWallReplace, type ProWallReplaceFrom,
} from '../lib/events';
import { noteNotAnImport } from '../lib/appReview';
import { openCommunityForum } from '../lib/communityAccess';
import { dropCover, dropPath, noteCover } from '../lib/path';
import { setHomeBack } from '../lib/homeBack';
import type { FeedItem, FeedTarget } from '../lib/feed';
import { SHOWCASE_BY_ID, type ShowcaseHome } from '../data/showcase';
import HomeTab from './home/HomeTab';
import TemplatesTab, { TemplateDetail } from './home/TemplatesTab';
import ProjectsTab, { type StartWay } from './home/ProjectsTab';
import NewsArticle from './home/NewsArticle';
import Modal from './Modal';
import { CompetitionSheet, useCompetition } from './home/Competition';
import { competitionProjectId, rememberCompetitionProject } from '../lib/competition';
import { COMPETITION_PLAN_NAME, buildCompetitionPlan } from '../data/competitionPlan';
import ProTag from './ProTag';
import Onboarding from './Onboarding';
import { SAMPLE_BY_ID } from '../data/samples';
import { onboardingGate, requestOnboardingPro, shouldShowOnboarding } from '../lib/onboarding';
import { introSettled, subscribeIntro } from '../lib/introGate';

/** Whether the first-open questions are due (lib/onboarding.ts). Decided once per
 *  launch, here rather than in state, so StrictMode's double render and a
 *  remount after the editor cannot show them twice. They are written down as
 *  shown when they become visible (Onboarding.tsx), after the intro video. */
let onboardingUp: boolean | null = null;
function takeOnboarding(): boolean {
  if (onboardingUp === null) {
    onboardingUp = shouldShowOnboarding(onboardingGate(projects.listProjects().length));
  }
  return onboardingUp;
}

export type HomeTabId = 'home' | 'templates' | 'projects';
const TAB_IDS: HomeTabId[] = ['home', 'templates', 'projects'];

/** The tab the home screens were last on, so coming back from the editor
 *  returns to where you left. A link can open a tab directly with ?tab=. */
let lastTab: HomeTabId | null = null;
function initialTab(): HomeTabId {
  if (lastTab) return lastTab;
  try {
    const q = new URLSearchParams(window.location.search).get('tab');
    if (q && (TAB_IDS as string[]).includes(q)) return q as HomeTabId;
  } catch {
    /* no window (tests) */
  }
  return 'home';
}

/**
 * The app's home, in four tabs: Home (the plan you were on, and news),
 * Templates (finished homes), Projects (your plans and every way to start) and
 * Settings. Community and support live in Settings on a phone.
 */
export default function ProjectsScreen({
  onOpenEditor,
  onImport,
  onHelp,
  onSettings,
  onAiPlan,
}: {
  onOpenEditor: () => void;
  onImport: () => void;
  onHelp: () => void;
  onSettings: () => void;
  onAiPlan: () => void;
}) {
  // Only actions are needed here — select them individually so this screen
  // doesn't re-render on every design edit (actions are stable references).
  const loadSnapshot = useDesign((st) => st.loadSnapshot);
  const newProjectAction = useDesign((st) => st.newProject);
  const addStarterRoom = useDesign((st) => st.addStarterRoom);
  const loadSample = useDesign((st) => st.loadSample);
  const canPlan = useAiCapabilities((caps) => caps.plan_design === true);
  const t = useI18n();
  const [list, setList] = useState<projects.ProjectMeta[]>(() => projects.listProjects());
  const isPro = useProStore((state) => state.isPro);
  const proPrice = useProEntryPrice();
  // The projects gate is COUNT-based (`list.length >= 1 && requirePro`), not
  // per-template: your first project is free whichever card you pick. Deriving
  // the badge from the same expression is the only way it cannot lie — a static
  // badge would tell a brand-new user their free first project costs money.
  // Bundled samples don't count: only the user's own projects do.
  const ownCount = list.length ? projects.countOwnProjects() : 0;
  const projectsGated = ownCount >= 1 && !isPro;
  const [tab, setTabState] = useState<HomeTabId>(initialTab);
  const [detail, setDetail] = useState<ShowcaseHome | null>(null);
  const [article, setArticle] = useState<{ item: FeedItem; lang: string } | null>(null);
  const [opening, setOpening] = useState(false);
  // Home's "Start a new project" chooser (with AI, import a plan, from scratch).
  const [startOpen, setStartOpen] = useState(false);
  // The design competition (lib/competition.ts): its card on Home opens this sheet.
  const competition = useCompetition();
  const [competitionOpen, setCompetitionOpen] = useState(false);
  // First-open questions for a new install (off unless VITE_ONBOARDING is on).
  const [onboarding, setOnboardingState] = useState(takeOnboarding);
  // Never under the intro video: the questions wait until it has finished or been skipped.
  const introDone = useSyncExternalStore(subscribeIntro, introSettled);
  const endOnboarding = () => { onboardingUp = false; setOnboardingState(false); };
  const mainRef = useRef<HTMLDivElement>(null);
  const setTab = (next: HomeTabId) => {
    // Counted only when the tab changes: the tab the screen opens on is not sent.
    if (next !== tab) trackHomeTab(next);
    lastTab = next;
    setTabState(next);
    mainRef.current?.scrollTo({ top: 0 });
  };
  const refresh = () => setList(projects.listProjects());
  useEffect(() => {
    refresh();
    // Fired when a background write (e.g. the async thumbnail) lands.
    window.addEventListener('projects-updated', refresh);
    return () => window.removeEventListener('projects-updated', refresh);
  }, []);

  // Android back: close what is open, then go to Home, then let the app exit.
  useEffect(() => {
    setHomeBack(() => {
      // Back during the questions: today's start chooser, never a trap.
      if (onboarding && introDone) { endOnboarding(); return true; }
      if (startOpen) { setStartOpen(false); return true; }
      if (competitionOpen) { setCompetitionOpen(false); return true; }
      if (article) { setArticle(null); return true; }
      if (detail) { setDetail(null); return true; }
      if (tab !== 'home') { setTab('home'); return true; }
      return false;
    });
    return () => setHomeBack(null);
  });

  const openProject = (id: string) => {
    // readProject returns unvalidated storage JSON; loadSnapshot's
    // MaybeFloored contract tolerates missing multi-floor fields.
    const snap = projects.readProject(id) as MaybeFloored | null;
    if (!snap) {
      toast.error(t('Could not open that project — its data is missing.'));
      return;
    }
    projects.setActiveId(id);
    loadSnapshot(snap);
    onOpenEditor();
  };

  /** The free "Replace my current project" exit on the projects:new
   *  wall (part 59; not on import: replacing before a file is chosen would lose
   *  the old plan on a cancelled import, EXEC cycle 606), or undefined when it isn't offered: only
   *  a free user with exactly one own project gets it (a lapsed Pro with 2+ is
   *  not asked to pick one to wipe). The sheet calls it after its confirm step.
   *  replaceSoleProject empties that project in place (see there). */
  const replaceExit = (from: ProWallReplaceFrom, name: string, after: () => void) => {
    const id = projects.soleOwnProjectId();
    if (!id) return undefined;
    const exit: ReplaceExit = () => {
      if (!replaceSoleProject(id, name)) return;
      // Android only. Sent here, not by the sheet's button: one event per confirm.
      trackProWallReplace(from);
      // 1.23.10, web and Android: the delete choice was confirmed and the project emptied.
      trackProWallDelete('delete_confirm', from);
      onOpenEditor();
      after();
    };
    // 1.23.10: the confirm's "Open it to save a picture first". Deletes nothing:
    // the project opens as it is, where the free PNG/SVG export is.
    exit.openFirst = () => openProject(id);
    return exit;
  };

  const newProject = (then?: () => void) => {
    // An own project that is still empty is reused, never walled (EXEC cycle 662).
    if (reuseEmptyProject('Untitled home')) {
      onOpenEditor();
      then?.();
      return;
    }
    // Second-and-later projects are the Pro 'projects' feature.
    if (projects.countOwnProjects() >= 1 && !requirePro('projects', 'projects:new', replaceExit('projects:new', 'Untitled home', () => then?.()))) return;
    projects.createProject();
    newProjectAction();
    onOpenEditor();
    then?.();
  };

  const openSample = (sampleId: string, name: string) => {
    // Samples never open the Pro wall and don't count toward the free limit.
    trackEvent('template_chosen', sampleId, { once: true });
    noteCover(projects.createProject(name, { sample: true }), `sample:${sampleId}`);
    noteNotAnImport(); // a sample's first 3D frame is never a review moment
    loadSample(sampleId);
    onOpenEditor();
  };

  /** The competition home: the project this person already started it in, or
   *  a new one. Like a sample it never opens the Pro wall, so anyone can enter. */
  const competitionProject = competition ? competitionProjectId(competition) : null;
  const competitionStarted = !!competitionProject && list.some((p) => p.id === competitionProject);
  const openCompetitionHome = () => {
    if (!competition) return;
    trackHomeCompetition('home');
    setCompetitionOpen(false);
    if (competitionProject && competitionStarted) { openProject(competitionProject); return; }
    trackEvent('template_chosen', `competition:${competition.id}`, { once: true });
    rememberCompetitionProject(competition, projects.createProject(t(COMPETITION_PLAN_NAME), { sample: true }));
    noteNotAnImport();
    loadSnapshot(buildCompetitionPlan());
    onOpenEditor();
  };

  /** A showcase home opens like a sample: free, and not counted as a project
   *  of your own until you change it. Its plan is fetched on demand. */
  const openShowcase = async (home: ShowcaseHome) => {
    if (opening) return;
    setOpening(true);
    try {
      const snap = await home.load();
      trackEvent('template_chosen', home.id, { once: true });
      noteCover(projects.createProject(home.name, { sample: true }), `showcase:${home.id}`);
      noteNotAnImport();
      loadSnapshot(snap);
      setDetail(null);
      onOpenEditor();
    } catch {
      toast.error(t('Could not open that home. Check your connection and try again.'));
    } finally {
      setOpening(false);
    }
  };

  const openFile = async () => {
    const snap = await openProjectFile();
    if (snap) {
      projects.createProject(snap.projectName || 'Imported home');
      loadSnapshot(snap);
      onOpenEditor();
    }
  };

  // Every way to start a project of your own. The first is free from any of
  // them; after that each one asks for Pro, except the AI plan (it asks, then
  // replaces the plan a free account has) and templates (always open).
  const ways: StartWay[] = [
    ...(canPlan ? [{
      key: '__ai',
      title: t('Create a plan with AI'),
      sub: t('Describe your home in your own words'),
      icon: <WandSparkles className="icon" />,
      paid: false,
      recommended: true,
      onClick: onAiPlan,
    }] : []),
    {
      // A blank canvas is a hard first step. This drops in a room you can
      // furnish immediately, while '__blank' below still gives an empty page to
      // anyone who wants one.
      key: '__room',
      title: t('Start with a room'),
      sub: t('A 5 × 5 m room, ready to furnish'),
      icon: <Square className="icon" />,
      paid: true,
      onClick: () => newProject(() => addStarterRoom()),
    },
    {
      key: '__blank',
      title: t('Start from scratch'),
      sub: t('Draw walls and rooms yourself'),
      icon: <PenTool className="icon" />,
      paid: true,
      onClick: () => newProject(),
    },
    {
      key: '__import',
      title: t('Import a 2D plan'),
      sub: t('PDF / image / DXF'),
      icon: <Ruler className="icon" />,
      paid: true,
      onClick: () => {
        // An import starts a project of your own, so it is gated like New: the
        // first one is free from any card, a second asks for Pro (EXEC cycle 46).
        if (!reuseEmptyProject('Imported plan', { underlayOk: true })) { // retry: reuse the empty or image-only project (662, 1.23.3)
          // 1.23.10: the free delete choice here too, only after its confirm (Boss, 15 Dec).
          if (projects.nextProjectNeedsPro() && !requirePro('projects', 'projects:import', replaceExit('projects:import', 'Imported plan', () => onImport()))) return;
          projects.createProject('Imported plan');
          newProjectAction();
          // Keep the import's name: the store's default would rename the card
          // on its first autosave (cycle 694).
          useDesign.getState().setProjectName('Imported plan');
        }
        onOpenEditor();
        onImport();
      },
    },
  ];

  // Home's chooser asks one question with three answers, in this order.
  const startWays = ['__ai', '__import', '__blank']
    .map((key) => ways.find((w) => w.key === key))
    .filter((w): w is StartWay => !!w);

  // Use the ordinary gated import path for visitors from the file guides.
  // With existing work, let the user choose before starting another project.
  const startImport = ways.find(w => w.key === '__import')?.onClick;
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get('start') !== 'import' || url.searchParams.has('plan') ||
        url.searchParams.has('buy') || url.hash) return;
    url.searchParams.delete('start');
    window.history.replaceState(null, '', url.pathname + url.search);
    if (projects.listProjects().length) setStartOpen(true);
    else startImport?.();
  }, [startImport]);

  /** Where a news article's button or "Try it" row leads. */
  const followTarget = (target: FeedTarget) => {
    trackHomeAction(target);
    setArticle(null);
    // No feature, as before, so the wall shows the same generic Pro pitch; the
    // 'feed' trigger only names the wall in pro_wall_shown / pro_wall_action.
    if (target === 'pro') useProStore.getState().openUpsell(null, 'feed');
    else if (target === 'templates') setTab('templates');
    else if (target === 'projects') setTab('projects');
    else {
      setTab('templates');
      setDetail(SHOWCASE_BY_ID[target.slice('template:'.length)] ?? null);
    }
  };

  const recent = list.length ? [...list].sort((a, b) => b.updatedAt - a.updatedAt)[0] : null;
  const tabs: { id: HomeTabId; label: string; icon: JSX.Element }[] = [
    { id: 'home', label: t('Home'), icon: <Home className="icon" /> },
    { id: 'templates', label: t('Templates'), icon: <LayoutGrid className="icon" /> },
    { id: 'projects', label: t('Projects'), icon: <Folder className="icon" /> },
  ];
  const title = tab === 'home' ? '' : tabs.find((x) => x.id === tab)?.label ?? '';

  return (
    <div className="projects-screen hs" data-tab={tab}>
      <header className="ps-head">
        <div className="hs-brand">
          <img src={`${import.meta.env.BASE_URL}brand-icon.png`} alt="" width={32} height={32} />
          <span>{APP_NAME}</span>
        </div>
        <h1 className="hs-title">{title}</h1>
        <div className="ps-head-actions">
          {!isPro && (
            <button
              className={`hs-pro-btn ps-pro-btn${proPrice ? ' has-price' : ''}`}
              aria-label={proPrice ? `${t('Unlock Pro')} — ${proPrice}` : t('Unlock Pro')}
              onClick={() => useProStore.getState().openUpsell()}
            >
              <Crown className="icon" />
              {/* Narrow phones stack the price under "Pro" (index.css), so the
                  app name beside it never has to give way. */}
              <span>{proPrice ? <>Pro<span className="pro-entry-sep"> · </span><span className="pro-entry-price">{proPrice}</span></> : 'Pro'}</span>
            </button>
          )}
          <AccountButton />
          <button className="lang-btn ps-community-btn" onClick={() => void openCommunityForum()}>
            <MessageCircle className="icon" />
            <span>{t('Community & support')}</span>
          </button>
          <button className="lang-btn ps-settings-btn" onClick={() => { trackHomeTab('settings'); onSettings(); }}>
            <Settings className="icon" />
            <span>{t('Settings')}</span>
          </button>
          <span className="hs-lang"><LanguagePicker align="right" /></span>
        </div>
      </header>

      <main className="ps-main hs-paper" ref={mainRef}>
        {tab === 'home' && (
          <HomeTab
            recent={recent}
            onContinue={openProject}
            onShowcase={(id) => { setTab('templates'); setDetail(SHOWCASE_BY_ID[id] ?? null); }}
            onProjects={() => setTab('projects')}
            onStart={() => setStartOpen(true)}
            onArticle={(item, lang) => { trackHomeNews(item.id); setArticle({ item, lang }); }}
            competition={competition}
            onCompetition={() => { trackHomeCompetition('card'); setCompetitionOpen(true); }}
          />
        )}
        {tab === 'templates' && (
          <TemplatesTab
            onShowcase={(id) => setDetail(SHOWCASE_BY_ID[id] ?? null)}
            onSample={openSample}
            onProjects={() => setTab('projects')}
          />
        )}
        {tab === 'projects' && (
          <ProjectsTab
            list={list}
            ways={ways}
            gated={projectsGated}
            isPro={isPro}
            onOpen={openProject}
            onNew={() => newProject()}
            onTemplates={() => setTab('templates')}
            onOpenFile={() => void openFile()}
            onRename={(id, name) => { projects.renameProject(id, name); refresh(); }}
            onDuplicate={(id) => {
              if (!requirePro('projects', 'projects:duplicate')) return;
              if (projects.duplicateProject(id)) {
                refresh();
                toast.success(t('Project duplicated'));
              }
            }}
            onDelete={async (p) => {
              const ok = await confirmDialog(
                `${t('Delete')} “${p.name}”?`,
                t('This permanently removes the project from this device.'),
                { confirmLabel: t('Delete'), danger: true },
              );
              if (ok) {
                projects.deleteProject(p.id);
                dropPath(p.id);
                dropCover(p.id);
                refresh();
                toast.info(t('Project deleted'));
              }
            }}
            onHelp={onHelp}
            onWay={(way) => {
              trackEvent('template_chosen', way.key.replace(/^__/, ''), { once: true });
              way.onClick();
            }}
          />
        )}
      </main>

      {/* Four tabs on the screen edge — every one is a real destination. */}
      <nav className="ps-nav" aria-label={t('Main')}>
        {tabs.map((x) => (
          <button
            key={x.id}
            className={tab === x.id ? 'active' : ''}
            aria-current={tab === x.id ? 'page' : undefined}
            onClick={() => setTab(x.id)}
          >
            <span className="hs-tab-i">{x.icon}</span> <span>{x.label}</span>
          </button>
        ))}
        <button className="hs-tab-settings" onClick={() => { trackHomeTab('settings'); onSettings(); }}>
          <span className="hs-tab-i"><Settings className="icon" /></span> <span>{t('Settings')}</span>
        </button>
      </nav>

      <Modal open={startOpen} onClose={() => setStartOpen(false)} className="hs-newsheet" labelledBy="hs-new-title">
        <div className="modal-head" id="hs-new-title">{t('Start a new project')}</div>
        <div className="modal-body hs-new-body">
          {startWays.map((w) => (
            <button
              key={w.key}
              className={`tpl-card hs-way ${w.recommended ? 'is-rec' : ''}`}
              data-way={w.key.replace(/^__/, '')}
              onClick={() => {
                setStartOpen(false);
                trackEvent('template_chosen', w.key.replace(/^__/, ''), { once: true });
                w.onClick();
              }}
            >
              <span className="hs-way-ico">{w.icon}</span>
              <span className="hs-way-text">
                <b className="tpl-title">{w.title}</b>
                <span className="hs-cap tpl-sub">{w.sub}</span>
              </span>
              <ChevronRight className="icon hs-way-go" />
              {projectsGated && w.paid && <ProTag />}
            </button>
          ))}
          <button className="hs-btn is-quiet" onClick={() => setStartOpen(false)}>{t('Cancel')}</button>
        </div>
      </Modal>
      {onboarding && introDone && (
        <Onboarding
          onClose={endOnboarding}
          onImport={() => {
            // The chooser's own import path: a new install has no project, so no wall.
            endOnboarding();
            trackEvent('template_chosen', 'import', { once: true });
            startImport?.();
          }}
          onPlan={(sampleId) => {
            trackEvent('onboarding_plan', sampleId, { once: true });
            endOnboarding();
            // The Templates path: a sample, free and not counted until its first edit.
            openSample(sampleId, SAMPLE_BY_ID[sampleId]?.name ?? 'Untitled home');
            // Then the Pro screen once, dismissible, when App.tsx finds it due:
            // after the first-3D build animation, never over it. Its close runs
            // the usual close path (ProUpsellModal closeWall -> onProScreenClosed).
            requestOnboardingPro();
          }}
        />
      )}
      {competition && (
        <CompetitionSheet
          competition={competition}
          open={competitionOpen}
          started={competitionStarted}
          onClose={() => setCompetitionOpen(false)}
          onStart={openCompetitionHome}
        />
      )}
      {detail && (
        <TemplateDetail home={detail} busy={opening} onClose={() => setDetail(null)} onStart={() => void openShowcase(detail)} />
      )}
      {article && (
        <NewsArticle item={article.item} feedLang={article.lang} onClose={() => setArticle(null)} onTarget={followTarget} />
      )}
    </div>
  );
}
