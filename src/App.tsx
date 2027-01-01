import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOutsidePress, guardedToggle, isActivationKey, newToggleGuard, notePress } from './lib/outsidePress';
import { flushSync } from 'react-dom';
import { useShallow } from 'zustand/react/shallow';
import { Minus, Plus, Maximize2, Grid3x3, Ruler, House, Footprints, Image as ImageIcon, Camera, ChevronDown, Sofa, SlidersHorizontal, Lightbulb, Fence, Sun, Moon, PenTool, X, Crown, Sparkles, RotateCcw, RotateCw, Play, Layers2, Palette, Trophy, UnfoldVertical, ListChecks } from 'lucide-react';
import Toolbar from './components/Toolbar';
import { floorBelowId } from './lib/floorUnderlay';
import ToolDock from './components/ToolDock';
import BuildSheet from './components/BuildSheet';
import CatalogSidebar from './components/CatalogSidebar';
import PropertiesPanel from './components/PropertiesPanel';
import Canvas2D from './components/Editor2D/Canvas2D';
import FloorSwitcher from './components/FloorSwitcher';
import AboutDialog from './components/AboutDialog';
import HelpPanel from './components/HelpPanel';
import SettingsDialog from './components/SettingsDialog';
import CoachMarks from './components/CoachMarks';
import View3DNudge, { hasSeen3D, markSeen3D } from './components/View3DNudge';
import KeepPlanBar, { KeepPlanLocked, useOpenPlanHeld } from './components/KeepPlanBar';
import Free3DClock, { free3DLimited, free3DUsedUp, open3DWall } from './components/Free3DClock';
import { skipFirst3D, takeFirst3D, wasAuto3D } from './lib/first3d';
import { nudgeWatermarkedExport } from './lib/watermarkNudge';
import WelcomeTour from './components/WelcomeTour';
import ShoppingList from './components/ShoppingList';
import ProUpsellModal from './components/ProUpsellModal';
import ProjectsScreen from './components/ProjectsScreen';
import { notePathStep } from './lib/path';
import { runHomeBack } from './lib/homeBack';
import IntroVideo from './components/IntroVideo';
import FurnitureLockIcon from './components/FurnitureLockIcon';
import MobileSelectionDock from './components/MobileSelectionDock';
import SwapPicker from './components/SwapPicker';
import TryBar from './components/TryBar';
import WorkBar from './components/WorkBar';
import { anyWork } from './lib/wallWork';
import { chatLines, startAiTalk, assistantOf, useAiSide, wantsReopen } from './lib/aiTalk';
import { walkStart } from './lib/walkView';
import StylePicker, { StyleLaunch, closeStylePicker } from './components/StylePicker';
import { toggleMultiPick } from './lib/multiPick';
import { useSwapPick } from './lib/swapPick';
import MobileMaterialStrip from './components/MobileMaterialStrip';
import { useProStore } from './store/proStore';
import { useProEntryPrice } from './components/useProEntryPrice';
import { usePointsStore } from './store/pointsStore';
import { useAuthStore } from './store/authStore';
import { requirePro } from './lib/pro';
import { ownPurchaseFound, reloadIfReturnedFromSignIn, remindToKeepPro, resumeCheckout } from './lib/webCheckout';
import { Toaster, ConfirmHost } from './components/Overlays';
import UpdateBanner from './components/UpdateBanner';
import EmailOptinCard from './components/EmailOptinCard';
import TooltipHost from './components/TooltipHost';
import { AI_TRY, useDesign } from './store/designStore';
import { CATALOG_BY_TYPE } from './data/furnitureCatalog';
import { TOOLS } from './data/tools';
import { isStairShape } from './lib/stairs';
import { sceneCapture } from './lib/renderBridge';
import { capturePlanThumbnail } from './lib/thumb';
import { useDraw, drawBridge, useConfirm, confirmDialog, toast, useStraightenUi } from './lib/ui';
import StraightenOverlay from './components/StraightenOverlay';
import * as projects from './lib/projects';
import { drawingNeedsPro, dropUnusedImport, mayOpenProject, proKnown, useSurelyNotPro, visitIsOver } from './lib/keepPlan';
import { initNative, isNative } from './lib/native';
import type { HandedPlan } from './lib/planHandoff';
import { noteAppOpened, noteNotAnImport } from './lib/appReview';
import { loadAiCapabilities, useAiCapabilities } from './lib/aiCapabilities';
import { keepTry, takeTry } from './lib/aiTry';
import { isWebGLAvailable } from './lib/webgl';
import { orbitZoom, buildReplay } from './lib/renderBridge';
import { buildAnimationAllowed } from './lib/buildPlay';
import { useI18n, t as translate } from './lib/i18n';
import { trackEvent, trackHomeCompetition, trackProWallClose } from './lib/events';
import { explodedFloorsDetail } from './lib/explodedView';
import { useCompetition } from './components/home/Competition';
import { competitionEntryUrl, competitionProjectId, competitionStage, openForumPage } from './lib/competition';
import { accountsAvailable } from './lib/platform';
import { takeReturnedImport, type ReturnedImport } from './lib/importReturn';
import { projectForReturnedImport } from './lib/returnedProject';

// Heavy modules loaded on demand to keep the 2D-first experience light:
//  - Scene3D pulls in three + drei + postprocessing
//  - ImportDialog pulls in pdfjs (+ its worker) and dxf-parser
//  - PhotoMode pulls in the GPU path tracer
const loadScene3D = () => import('./components/Viewer3D/Scene3D');
const Scene3D = lazy(loadScene3D);
const RoomPlanner = lazy(() => import('./components/RoomPlanner'));
const ImportDialog = lazy(() => import('./components/ImportDialog'));
const PhotoMode = lazy(() => import('./components/Viewer3D/PhotoMode'));
const AiRenderDialog = lazy(() => import('./components/AiRenderDialog'));
const AiDesignDialog = lazy(() => import('./components/AiDesignDialog'));
const AiPlanDialog = lazy(() => import('./components/AiPlanDialog'));
const AiBar = lazy(() => import('./components/AiBar'));

export default function App() {
  const {
    view, setView, walls, tool, setTool, zoom, showGrid, showTextures, setShowTextures, setZoom, setShowGrid,
    showDimensions, setShowDimensions, dollhouse, setDollhouse, exploded, setExploded, floorCount,
    walkMode, setWalkMode, pendingFurnitureType, setPendingFurniture, selection,
    units, setUnits,
    sunTime, setSunTime, lightsOn, setLightsOn, street, setStreet,
    kitchenUppers, setKitchenUppers,
    moveLock, setMoveLock,
    background, updateBackground,
    rotateDesign,
    showFloorBelow, setShowFloorBelow, multiFloor, hasFloorBelow,
  } = useDesign(useShallow((s) => ({
    showFloorBelow: s.showFloorBelow,
    setShowFloorBelow: s.setShowFloorBelow,
    // Floor-below toggle: offered once the project has a second storey, and
    // inert on the lowest one (nothing underneath to show).
    multiFloor: s.floors.length > 1,
    hasFloorBelow: floorBelowId(s.floors, s.activeFloorId) !== null,
    view: s.view,
    setView: s.setView,
    walls: s.walls,
    tool: s.tool,
    setTool: s.setTool,
    zoom: s.zoom,
    showGrid: s.showGrid,
    showTextures: s.showTextures,
    setShowTextures: s.setShowTextures,
    setZoom: s.setZoom,
    setShowGrid: s.setShowGrid,
    showDimensions: s.showDimensions,
    setShowDimensions: s.setShowDimensions,
    dollhouse: s.dollhouse,
    setDollhouse: s.setDollhouse,
    exploded: s.exploded,
    setExploded: s.setExploded,
    floorCount: s.floors.length,
    walkMode: s.walkMode,
    setWalkMode: s.setWalkMode,
    pendingFurnitureType: s.pendingFurnitureType,
    setPendingFurniture: s.setPendingFurniture,
    selection: s.selection,
    units: s.units,
    setUnits: s.setUnits,
    sunTime: s.sunTime,
    setSunTime: s.setSunTime,
    lightsOn: s.lightsOn,
    setLightsOn: s.setLightsOn,
    street: s.street,
    setStreet: s.setStreet,
    kitchenUppers: s.kitchenUppers,
    setKitchenUppers: s.setKitchenUppers,
    moveLock: s.moveLock,
    background: s.background,
    updateBackground: s.updateBackground,
    setMoveLock: s.setMoveLock,
    rotateDesign: s.rotateDesign,
  })));
  const t = useI18n();
  // Warm the heavy 3D code after startup without mounting a hidden WebGL
  // canvas or allocating GPU resources. React.lazy reuses the imported module.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadScene3D().catch(() => {
        // Suspense retries normally when the user opens 3D.
      });
    }, 1200);
    return () => window.clearTimeout(timer);
  }, []);
  const selectedCount = useDesign((s) => s.selectedIds.length);
  const picking = useDesign((s) => s.multiPick);
  // Opened from the Edit sheet of a phone: the sheet makes way for the row of models.
  const swapping = useSwapPick((s) => s.open);
  useEffect(() => { if (swapping) setDrawer(null); }, [swapping]);
  const selectedFurnitureType = useDesign((s) =>
    s.selection.kind === 'furniture'
      ? s.furniture.find((item) => item.id === s.selection.id)?.type ?? null
      : null,
  );
  const isPro = useProStore((st) => st.isPro);
  const proPrice = useProEntryPrice();
  const [showImport, setImportOpen] = useState(false);
  // Android closed the app behind the import's file window: carry on there (1.23.18).
  const [returnedImport, setReturnedImport] = useState<ReturnedImport | null>(null);
  const setShowImport = (open: boolean) => { setReturnedImport(null); setImportOpen(open); };
  useEffect(() => {
    let live = true;
    void takeReturnedImport().then((back) => {
      if (!live || !back) return;
      if (!projectForReturnedImport(back.project)) { trackEvent('import_step', back.read ? 'back:lost' : 'back:no_file', { once: 'detail' }); return; }
      setScreen('editor');
      setReturnedImport(back);
      setImportOpen(true);
    });
    return () => { live = false; };
  }, []);
  /** The file the import window opens with (the homepage's upload box). */
  const [importFile, setImportFile] = useState<HandedPlan>();
  const openImport = (file?: HandedPlan) => { setImportFile(file); setShowImport(true); };
  /** `kept`: it closed with a plan or a picture. If not, a project made only for this upload goes again. */
  const closeImport = (kept: boolean) => {
    setShowImport(false);
    setImportFile(undefined);
    if (!kept && dropUnusedImport()) setScreen('projects');
  };
  const [showAbout, setShowAbout] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showList, setShowList] = useState(false);
  const [photoMode, setPhotoMode] = useState(false);
  const [aiRenderOpen, setAiRenderOpen] = useState(false);
  const [reference, setReference] = useState<import('./lib/walkPhotos').WalkPhoto>();
  const closeRender = () => { setAiRenderOpen(false); setReference(undefined); };
  const [aiDesignOpen, setAiDesignOpen] = useState(false);
  const [aiPlanOpen, setAiPlanOpen] = useState(false);
  const [aiChatOpen, setAiChatOpen] = useState(false);
  useEffect(() => { loadAiCapabilities(); }, []);
  // Pro bought from the AI plan dialog's "Pro includes N AI plans" card: the
  // dialog closed to make room for the Pro sheet, so bring it back. Its first
  // read of the balance is what adds Pro's AI plans to the account.
  useEffect(() => useProStore.subscribe((state, before) => {
    if (state.isPro && !before.isPro && before.upsellTrigger === 'aiPlans:short') setAiPlanOpen(true);
  }), []);
  const [rendering, setRendering] = useState(false);
  const [renderScale, setRenderScale] = useState(3); // supersample factor for captures
  const [renderMenuOpen, setRenderMenuOpen] = useState(false);
  const renderMenuRef = useRef<HTMLDivElement>(null);
  const [lightingOpen, setLightingOpen] = useState(false);
  const lightingRef = useRef<HTMLDivElement>(null);
  const [viewOpen, setViewOpen] = useState(false); // phone "View" popover (dollhouse/walk/lighting)
  // Exploded view (3D): view state only. Logged once per toggle-on, with the
  // storey count; it does not touch the web 3D time limit.
  const toggleExploded = (on: boolean) => {
    setExploded(on);
    if (on) trackEvent('view_exploded', explodedFloorsDetail(floorCount));
  };
  const viewRef = useRef<HTMLDivElement>(null);
  const [drawer, setDrawer] = useState<null | 'catalog' | 'props' | 'build'>(null);
  // Re-probed on demand. isWebGLAvailable() caches only SUCCESS, so it will
  // happily succeed later — but nothing re-renders on its own after a GPU
  // hiccup, which stranded a tester on a permanent "not available" screen.
  const [glRetry, setGlRetry] = useState(0);
  // Projects home first — the editor opens a specific project.
  const [screen, setScreen] = useState<'projects' | 'editor'>('projects');
  /** The AI bar beside the plan. It makes way for a walk through the home. */
  const aiBar = aiChatOpen && !walkMode;
  const aiCan = useAiCapabilities((s) => s.plan_assist === true) && accountsAvailable();
  const aiSide = useAiSide((s) => s.side);
  /** Open it as soon as the editor and the server's word are there: after a chat elsewhere, or the way to Google and back. */
  const [aiWanted, setAiWanted] = useState(wantsReopen);
  useEffect(() => {
    if (!aiWanted || !aiCan || screen !== 'editor') return;
    setAiWanted(false);
    openAiBar('card');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiWanted, aiCan, screen]);
  const openAiBar = (from: 'bar' | 'card' | 'toast') => {
    if (!aiChatOpen) trackEvent('ai_chat_opened', from);
    setDrawer(null);
    setViewOpen(false);
    if (useDesign.getState().tool === 'mark') useDesign.getState().setTool('select'); // its bar makes room for this one
    setAiChatOpen(true);
  };
  useEffect(() => { if (screen !== 'editor') setAiChatOpen(false); }, [screen]);
  // Pro has come while a change of the AI bar was on trial, with the bar open or not: it stays.
  // Or they are back from paying, and it waited for them.
  useEffect(() => {
    if (!isPro || screen !== 'editor') return;
    const st = useDesign.getState();
    if (st.styleTry?.id === AI_TRY) { st.endHomeStyle(true); return; }
    const waiting = takeTry(projects.getActiveId());
    if (waiting) st.applyHomeEdit(waiting);
  }, [isPro, screen]);
  useEffect(() => {
    if (isNative()) return; // there the payment never leaves the app
    const leaving = () => keepTry(projects.getActiveId());
    window.addEventListener('pagehide', leaving);
    return () => window.removeEventListener('pagehide', leaving);
  }, []);
  // Lifting storeys apart needs at least two, and every home opens in one piece.
  useEffect(() => { if (floorCount < 2 || screen !== 'editor') setExploded(false); }, [floorCount, screen, setExploded]);
  const [exportAsked, setExportAsked] = useState(0);
  // Every way into the editor: an imported plan from an earlier visit needs Pro
  // (lib/keepPlan.ts). Asked again once we know whether the account has it.
  const notPro = useSurelyNotPro();
  useEffect(() => {
    const id = projects.getActiveId();
    if (screen === 'editor' && id && !mayOpenProject(id)) setScreen('projects');
  }, [screen, notPro]);
  // Its free changes are used: once the Pro screen that said so is closed, the plan closes too.
  const planLocked = useOpenPlanHeld()?.state === 'locked';
  const upsellOpen = useProStore((s) => s.upsellOpen);
  useEffect(() => {
    if (planLocked && !upsellOpen) setScreen('projects');
  }, [planLocked, upsellOpen]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- glRetry is the probe trigger
  const webglOk = useMemo(() => isWebGLAvailable(), [glRetry]);
  const drawing = useDraw((s) => s.active);
  const calibrating = useDraw((s) => s.calibrating);
  const straightenOpen = useStraightenUi((s) => s.open);
  // One-time first-run tour + dismissible tip bar.
  const [showTour, setShowTour] = useState(false);
  const [offerTour, setOfferTour] = useState(false);
  const [tipsDismissed, setTipsDismissed] = useState(() => {
    try {
      return localStorage.getItem('homedesigner.tips.v1') === 'dismissed';
    } catch {
      return false;
    }
  });

  // Touch selections stay in the plan and expose a reachable quick-action dock.
  const coarsePointer = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
  // Regular furniture uses Claude's object-anchored SelectionRing. The dock is
  // reserved for stairs/openings/structure, where contextual actions such as
  // reverse, hinge and swing cannot be expressed by the generic ring.
  const contextualDockSelection =
    selection.kind !== 'furniture' || isStairShape(selectedFurnitureType ?? undefined);

  // Anonymous funnel events: the editor reached, and 3D opened (once a session each).
  useEffect(() => {
    if (screen === 'editor') trackEvent('editor_opened', undefined, { once: true });
  }, [screen]);
  // A new install's first project with walls opens in 3D, once (lib/first3d.ts).
  // Declared before the event below so the flag is set when that one reads it.
  useEffect(() => {
    if (screen !== 'editor') return;
    if (!free3DUsedUp() && takeFirst3D(useDesign.getState().walls.length)) {
      noteNotAnImport(); // the first-3D auto-open (a sample, a reopened project) is never a review moment
      markSeen3D(); // no "try 3D" nudge for someone who is already there
      setView('3d');
    }
  }, [screen, setView]);
  useEffect(() => {
    if (screen === 'editor' && view === '3d' && !free3DUsedUp()) {
      trackEvent('view_3d_opened', wasAuto3D() ? 'auto' : 'user', { once: true });
      notePathStep(2);
    }
  }, [screen, view]);

  // First-run tour: only on entering the editor with a truly blank project
  // (the sample home loads walls before onOpenEditor, so it never shows).
  useEffect(() => {
    if (screen !== 'editor') return;
    try {
      if (localStorage.getItem('homedesigner.tour.v1')) return;
      if (useDesign.getState().walls.length === 0) {
        localStorage.setItem('homedesigner.tour.v1', 'shown'); // never re-nag
        setOfferTour(true); // opt-in: offer the tour rather than forcing it
      }
    } catch {
      /* storage unavailable — skip the tour */
    }
  }, [screen]);

  // Phones only: the 3D switch there is an unlabelled icon. Offered once, a
  // moment after a plan with walls is on screen, and never again once 3D has
  // been opened.
  const [nudge3d, setNudge3d] = useState(false);
  useEffect(() => {
    if (view === '3d') markSeen3D();
    if (screen !== 'editor' || view !== '2d' || showImport || !(coarsePointer || free3DLimited()) || hasSeen3D()) {
      setNudge3d(false);
      return;
    }
    const id = window.setTimeout(() => {
      if (useDesign.getState().walls.length > 0) setNudge3d(true);
    }, 1800);
    return () => window.clearTimeout(id);
  }, [screen, view, coarsePointer, showImport]);
  const dismissNudge3d = useCallback(() => {
    markSeen3D();
    setNudge3d(false);
  }, []);

  const replayTour = () => {
    try {
      localStorage.removeItem('homedesigner.tour.v1');
      localStorage.removeItem('homedesigner.tips.v1');
    } catch {
      /* best-effort */
    }
    setTipsDismissed(false);
    setShowHelp(false);
    setOfferTour(false);
    // Take the user to where the tour can actually run before showing it.
    // CoachMarks renders only in the editor's 2D view, and every step it points
    // at (.tool-dock, .view-toggle, .mobile-tabs) exists nowhere else — so
    // "Show intro again" pressed from the projects screen, or from 3D, used to
    // set a flag that nothing rendered and appeared to do nothing at all.
    setScreen('editor');
    if (useDesign.getState().view !== '2d') useDesign.getState().setView('2d');
    setShowTour(true);
  };

  // Keep latest UI state for the hardware back-button handler.
  const rooms = useDesign(s => s.rooms);
  const plannable = useMemo(() => rooms.filter(r => !r.outdoor && r.points.length >= 3), [rooms]);
  const [plannerId, setPlannerId] = useState('');
  const plannerRoom = plannable.find(r => r.id === plannerId);
  const closePlanner = () => { setPlannerId(''); useDesign.getState().clearSelection(); };
  /** A walk that begins in a certain room, or from the 2D plan, goes back to where it came from. */
  const walkFrom = (start: { roomId?: string; camera?: boolean } = {}) => {
    const st = useDesign.getState(), was = st.view, planner = plannerId;
    walkStart.roomId = start.roomId;
    walkStart.camera = start.camera;
    walkStart.back = () => {
      if (was === '2d') useDesign.getState().setView('2d');
      if (planner && start.roomId) setPlannerId(start.roomId);
    };
    setPlannerId('');
    setViewOpen(false);
    setDrawer(null);
    st.clearSelection();
    st.setView('3d');
    st.setWalkMode(true);
  };
  const walked = useRef(false);
  useEffect(() => {
    if (walked.current && !walkMode) {
      const { back } = walkStart;
      walkStart.roomId = walkStart.camera = walkStart.back = undefined;
      back?.();
    }
    walked.current = walkMode;
  }, [walkMode]);
  const stateRef = useRef({ plannerRoom, photoMode, aiRenderOpen, aiDesignOpen, aiPlanOpen, aiChatOpen, showImport, walkMode, screen, showHelp, showAbout, showList, showSettings });
  stateRef.current = { plannerRoom, photoMode, aiRenderOpen, aiDesignOpen, aiPlanOpen, aiChatOpen, showImport, walkMode, screen, showHelp, showAbout, showList, showSettings };

  // Going home: capture the plan synchronously (the canvas may unmount right
  // after), switch screens immediately so the tap feels instant, and finish
  // the thumbnail downscale in the background — the projects screen refreshes
  // itself when the write lands.
  const goHome = () => {
    // A style that is only being tried does not go into the project's picture.
    flushSync(() => { closeStylePicker(); });
    // Capture the plan while the 2D canvas is still mounted, THEN switch screens.
    capturePlanThumbnail();
    setScreen('projects');
  };

  // Leaving the 3D view always exits walk mode (e.g. switching to 2D).
  useEffect(() => {
    if (view !== '3d' && walkMode) setWalkMode(false);
  }, [view, walkMode, setWalkMode]);

  // A plan handed over by link (`/app/?plan=<id>`): fetch it, build and furnish
  // it the way an AI plan is built, and open it in 3D, which is what the
  // person was shown (an unfurnished plan, an empty room to arrange, opens in
  // 2D instead: S2b). The parameter is dropped once the link has an answer so a
  // refresh does not ask again; after a network failure it stays, so a refresh
  // retries. The plan code is loaded on demand: most visits carry no link.
  useEffect(() => {
    const starterHash = /^(#room=|#kitchen=)/.test(window.location.hash) ? window.location.hash : '';
    // A whole plan in the address, from the assistant plugin (lib/planLink.ts).
    const packedPlan = window.location.hash.startsWith('#plan=') ? window.location.hash.slice(6) : '';
    if (!starterHash && !packedPlan && !new URLSearchParams(window.location.search).has('plan')) return;
    let cancelled = false;
    void (async () => {
      const [{ sharedPlanId, fetchSharedPlan, parseSharedPlan, sharedPlanView }, { blueprintToSnapshot }] = await Promise.all([
        import('./lib/sharedPlan'),
        import('./lib/aiPlan'),
      ]);
      const starter = starterHash ? (await import('./lib/starterPlan')).starterPlan(starterHash) : null;
      const id = !starterHash && !packedPlan && sharedPlanId(window.location.search);
      const linked = packedPlan ? await (await import('./lib/planLink')).unpackPlan(packedPlan) : null;
      const unpacked = linked && parseSharedPlan(linked);
      const result = starter ? { ok: true as const, plan: starter.plan }
        : unpacked ? { ok: true as const, plan: unpacked }
        : id ? await fetchSharedPlan(id) : ({ ok: false, reason: 'gone' } as const);
      if (cancelled) return;
      if (!result.ok && result.reason === 'failed') {
        toast.error(translate('Could not load the shared plan. Check your connection and open the link again.'));
        return;
      }
      const params = new URLSearchParams(window.location.search);
      params.delete('plan');
      // The assistant's Export button: open the export choices once the plan is in.
      const wantsExport = !!packedPlan && params.get('do') === 'export';
      params.delete('do');
      const from = packedPlan ? params.get('ref') : null;
      const query = params.toString();
      window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}${starterHash || packedPlan ? '' : window.location.hash}`);
      if (!result.ok) {
        toast.error(translate('This plan link has expired or was removed.'));
        return;
      }
      await proKnown(); // a locked plan is never written over
      if (cancelled) return;
      const { blueprint, exterior, roof, units: planUnits } = result.plan;
      const pro = useProStore.getState().isPro;
      const design = useDesign.getState();
      const drawn = blueprintToSnapshot(blueprint, {
        allowPro: pro,
        floorName: (name) => (name === 'Upper floor 2' ? `${translate('Upper floor')} 2` : translate(name)),
        exterior, roof, groundFurniture: starter?.furniture,
      });
      const snapshot = unpacked && linked?.changes
        ? (await import('./lib/planChanges')).withPlanChanges(drawn, linked.changes) : drawn;
      if (cancelled) return;
      const active = projects.getActiveId();
      const empty = starter && projects.emptyOwnProjectId(design);
      // Only a clearly identified active project may be replaced. Do not
      // overwrite samples, underlays, or another project selected mid-prompt.
      if (starter && !pro && drawingNeedsPro() && !empty &&
          (!active || projects.soleOwnProjectId() !== active)) {
        requirePro('projects', 'projects:new');
        return;
      }
      const hasWork = starter ? !empty : !projects.isEmptyDesign(design);
      if ((starter && !drawingNeedsPro()) || projects.listProjects().length === 0 || !active) {
        projects.createProject(blueprint.title);
      } else if (hasWork) {
        if (pro || (visitIsOver(active) && !drawingNeedsPro())) {
          projects.createProject(blueprint.title);
        } else if (visitIsOver(active)) {
          requirePro('projects', 'projects:new'); // a locked plan is never written over
          return;
        } else {
          // A free account has one project. Never overwrite it without asking.
          const ok = await confirmDialog(
            translate('Replace the current design?'),
            translate('The shared plan will replace the plan you have now. With Pro it opens as a new project and you keep both.'),
            { confirmLabel: translate('Replace'), danger: true },
          );
          if (!ok || cancelled || active !== projects.getActiveId()) return;
        }
      }
      if (starter && active && active === projects.getActiveId()) projects.resetProjectCard(active, blueprint.title);
      useDesign.getState().loadSnapshot(snapshot);
      useDesign.getState().setDollhouse(false);
      // Frame single-room website projects on the furniture, with the
      // room editing controls ready. Done returns to the whole building.
      if (starter) setPlannerId(snapshot.rooms[0].id);
      // A plan drawn from someone's own measurements says which units they
      // used, so their sizes read the way they wrote them.
      if (planUnits) useDesign.getState().setUnits(planUnits);
      // Furnished plans open in 3D (what the person was shown); empty rooms
      // from the kitchen-layout pages open in 2D, where units are placed.
      // Setting the view here is not a toolbar exit from 3D, so it never
      // opens the exit-3D Pro wall (lib/exit3dWall.ts). On a new install the
      // first-3D auto-open (lib/first3d.ts) would flip a 2D entry back to 3D
      // when the editor opens below, so it is used up first.
      // Someone coming from a chat has just seen the plan in 3D and comes here
      // to change it, so it opens in 2D, where walls are edited.
      const planView = unpacked ? '2d' : sharedPlanView(result.plan);
      if (planView === '2d') skipFirst3D();
      useDesign.getState().setView(planView);
      setScreen('editor');
      // Begun in a chat: it goes on here, with what was said (ours) or at least where the home comes from.
      const said = from === 'web-chat' ? chatLines() : [], assistant = assistantOf(from);
      if (said.length || assistant) {
        startAiTalk(projects.getActiveId() ?? '', said.length ? said : [{ who: 'ai', before: true, text: translate('This is the home you designed in {app}. Tell me what to change and I do it here.').replace('{app}', assistant ?? '') }]);
        if (!wantsExport) setAiWanted(true);
      }
      if (wantsExport) setExportAsked((n) => n + 1);
      toast.success(translate('Your plan is ready to edit'));
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // `/buy` on the marketing site sends buyers to `/app/?buy=pro`. Open the Pro
  // sheet on arrival so the checkout they were promised is the first thing they
  // see, and drop the parameter so a refresh or a shared link does not reopen
  // it. Nothing to do for someone who already owns Pro — the sheet would not
  // render anyway (`upsellOpen && !isPro`), so just clean the URL.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('buy') !== 'pro') return;
    if (!useProStore.getState().isPro) useProStore.getState().openUpsell();
    params.delete('buy');
    const query = params.toString();
    window.history.replaceState(
      null,
      '',
      `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`,
    );
  }, []);

  useEffect(() => {
    initNative(() => {
      const st = stateRef.current;
      // Close any open modal/overlay FIRST so hardware-back dismisses it
      // instead of falling through and exiting the app. (Reported: pressing
      // back on the Pro unlock sheet closed the whole app.)
      if (useConfirm.getState().req) {
        useConfirm.getState().answer(false);
        return true;
      }
      if (useProStore.getState().upsellOpen) {
        const { upsellTrigger, upsellFeature } = useProStore.getState();
        // Pro may have arrived with the sheet still flagged open but hidden: no close then.
        if (!useProStore.getState().isPro) trackProWallClose(upsellTrigger ?? upsellFeature ?? 'direct');
        useProStore.getState().closeUpsell();
        return true;
      }
      // After the Pro screen: "See Pro" opens that one over it.
      if (usePointsStore.getState().walletOpen) {
        usePointsStore.getState().closeWallet();
        return true;
      }
      if (st.showHelp) {
        setShowHelp(false);
        return true;
      }
      if (st.showAbout) {
        setShowAbout(false);
        return true;
      }
      if (st.showList) {
        setShowList(false);
        return true;
      }
      if (st.showSettings) {
        setShowSettings(false);
        return true;
      }
      const closeDrawing = document.querySelector<HTMLButtonElement>('.kd .modal-head button');
      if (closeDrawing) { closeDrawing.click(); return true; }
      if (st.plannerRoom) { if (st.aiChatOpen) setAiChatOpen(false); else closePlanner(); return true; }
      if (st.aiRenderOpen) { closeRender(); return true; }
      if (st.walkMode) {
        const close = document.querySelector<HTMLButtonElement>('.close-gallery') ?? document.querySelector<HTMLButtonElement>('.close-camera');
        if (close) { close.click(); return true; }
        setWalkMode(false);
        return true;
      }
      if (st.aiPlanOpen) { setAiPlanOpen(false); return true; }
      if (st.aiDesignOpen) { setAiDesignOpen(false); return true; }

      if (st.photoMode) {
        setPhotoMode(false);
        return true;
      }
      if (st.showImport) {
        setShowImport(false);
        if (dropUnusedImport()) setScreen('projects');
        return true;
      }
      // The bar stays open under the windows above, so it comes after them.
      if (st.aiChatOpen) { setAiChatOpen(false); return true; }
      if (closeStylePicker()) return true;
      const { selection: sel, multiPick, selectedIds, styleTry, tool, view, endHomeStyle, setTool } = useDesign.getState();
      // A change of the AI bar on trial: back to the original first, in sight, not by leaving.
      if (st.screen === 'editor' && styleTry?.id === AI_TRY) { endHomeStyle(useProStore.getState().isPro); return true; }
      if (st.screen === 'editor' && tool === 'mark') { setTool('select'); if (view === '2d') return true; } // in 3D its bar isn't there to close
      if (sel.id || multiPick || selectedIds.length > 0) {
        useDesign.getState().clearSelection();
        return true;
      }
      if (st.screen === 'projects' && runHomeBack()) return true;
      if (st.screen === 'editor') {
        // Editor → projects home instead of exiting the app.
        goHome();
        return true;
      }
      return false;
    }, () => {
      noteAppOpened();
      // Back in the foreground, which is the only moment two different things
      // become knowable.
      //
      // First: a purchase whose result Play never delivered. The billing sheet
      // takes over the screen, so the app was backgrounded for it; if we are
      // still `busy` now that the user is back, no callback is coming and the
      // buy button would otherwise spin until the provider's timeout.
      // Second: a Play promo code redeemed in the Play Store app. RevenueCat
      // performs its own foreground purchase query; recheck() reads the
      // resulting entitlement without starting a competing syncPurchases().
      //
      // settleStranded() runs first and no-ops unless a flow is actually in
      // flight; recheck() then covers the promo case and is rate limited.
      void useProStore.getState().settleStranded().then((freed) => {
        if (freed) toast.success(translate('Pro unlocked — thank you!'));
        return useProStore.getState().recheck();
      }).then((unlocked) => {
        if (unlocked) toast.success(translate('Pro unlocked — thank you!'));
      });
    });
    noteAppOpened();
    // Resolve the Pro entitlement (billing on Android, mock on web).
    const sessionRestored = useProStore.getState().refresh()
      .finally(() => useAuthStore.getState().restoreSession());
    // Android: a buy tap left waiting for Google Play. After the sign-in is
    // back: it may bring Pro bought on the web.
    const offerWaitingBuy = () => useProStore.getState().offerWaitingBuy();
    void sessionRestored.then(offerWaitingBuy, offerWaitingBuy);
    // Web: a purchase that left for Google's sign-in page carries on here.
    void resumeCheckout(sessionRestored);
    // Web: Pro bought here without an account lives in this browser only.
    void sessionRestored.then(remindToKeepPro, remindToKeepPro);
    // Web: a payment made here that the look above could not see yet (booked a
    // little late, or no answer from the payment service): it is looked for
    // again, and Pro comes on without a reload.
    const lookAgain = () => useProStore.getState().watchOwnPurchase(ownPurchaseFound);
    void sessionRestored.then(lookAgain, lookAgain);
    window.addEventListener('pageshow', reloadIfReturnedFromSignIn);
    // Mount-once by design: the handler reads live state via refs/getState.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Close the 3D view's menus on a press outside them (pointerdown: see
  // src/lib/outsidePress.ts for the iPad menu that closed itself).
  useOutsidePress(renderMenuOpen, renderMenuRef, () => setRenderMenuOpen(false));
  useOutsidePress(lightingOpen, lightingRef, () => setLightingOpen(false));
  useOutsidePress(viewOpen, viewRef, () => setViewOpen(false));
  // When each was last opened, so one tap delivered twice cannot close it again.
  const renderMenuGuard = useRef(newToggleGuard());
  const lightingGuard = useRef(newToggleGuard());
  const viewGuard = useRef(newToggleGuard());

  /** A photo or an AI render is of the home after the work, not of the marks on its walls. */
  const asFinished = (open: () => void) => {
    const st = useDesign.getState();
    if (st.workView !== 'all' || !anyWork(st.floorGeom)) return open();
    st.setWorkView('after');
    setTimeout(open, 300); // the 3D view draws it first
  };

  /** Renders and saves the 3D picture; true when it was saved. */
  const handleRender = async (scale = renderScale): Promise<boolean> => {
    if (rendering) return false;
    const capture = sceneCapture.current;
    if (!capture) { toast.error(t('The 3D view is not ready. Try again in a moment.')); return false; }
    setRenderScale(scale); // remember the last-used quality
    setRendering(true);
    // Let the spinner paint before the synchronous high-res render blocks.
    await new Promise((r) => setTimeout(r, 30));
    try {
      if (capture !== sceneCapture.current) throw new Error(t('The 3D view is not ready. Try again in a moment.'));
      const saved = await capture(scale);
      nudgeWatermarkedExport();
      return saved;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('Render failed — try a lower quality'));
      return false;
    } finally {
      setRendering(false);
    }
  };

  // The design competition's Submit entry (1.23.6, R20 rec 1): only in the
  // competition home's 3D view. One tap saves the 3D picture (Standard, the
  // Render image pipeline) and opens the Showcase new-post page, where the
  // forum asks for the Google sign-in. No upload from the app.
  const competition = useCompetition();
  // Entries open only, and only the competition home itself: both ids must exist
  // (a new user has neither, and null === null must not show it; build-manager review).
  const competitionHomeId = competition ? competitionProjectId(competition) : null;
  const inCompetitionHome = !!competition && competitionStage(competition) === 'open' && !!competitionHomeId
    && screen === 'editor' && projects.getActiveId() === competitionHomeId;
  const onCompetitionHome = inCompetitionHome && view === '3d';
  const submitCompetitionEntry = async () => {
    if (!competition) return;
    trackHomeCompetition('submit');
    if (await handleRender(2)) void openForumPage(competitionEntryUrl(competition));
  };

  const tip = drawing
    ? null // the Finish affordance takes over while actively drawing
    : tool === 'wall'
    ? t('Click to add wall points — or type a length (e.g. 4.5) and press Enter for exact walls')
    : tool === 'halfWall'
    ? t('Click to add low divider points — ideal for kitchens, stairs and open-plan spaces')
    : tool === 'fence'
    ? t('Click to run a fence line — pick its style and height in Properties once drawn')
    : tool === 'room'
    ? t('Click corners to outline a room · click the first point to close it')
    : tool === 'shape'
    ? t('Click corners to draw a shape · click the first point to close it')
    : tool === 'kitchen'
    ? t('Click along a wall, then click again — base cabinets tile the run and face the room')
    : tool === 'furniture' && pendingFurnitureType
    ? t('Click in the plan to place it · switch to Select to move & rotate')
    : tool === 'erase'
    ? t('Click any wall, room or object to delete it')
    : tool === 'measure'
    ? calibrating
      ? null // the result / scale-calibration card takes over the top-centre slot
      // Plain Measure only reads a distance (1.22.60): the scale step is
      // opt-in from the result card, so the hint no longer talks about it.
      // Same tap/click pair as HelpPanel's 'Measure & scale' row.
      : coarsePointer
        ? t('Measure tool: tap two points to read a distance')
        : t('Measure tool: click two points to read a distance')
    : tool === 'select' && walls.length === 0
    ? t('Pick a tool to start — try ✏️ Draw walls')
    : null;
  const pendingEntry = pendingFurnitureType ? CATALOG_BY_TYPE[pendingFurnitureType] : undefined;
  const activeBuildTool = TOOLS.find(
    (entry) => entry.id === tool && entry.id !== 'select' && entry.id !== 'pan',
  );
  const buildModeActive = !!activeBuildTool || !!pendingEntry?.opening;
  const placementAvailable = !!pendingEntry && (view === '2d' || !pendingEntry.opening);

  const cancelPlacement = () => {
    setPendingFurniture(null);
    setTool('select');
  };

  const toggleObjects = () => setDrawer(drawer === 'catalog' ? null : 'catalog');

  if (screen === 'projects') {
    return (
      <div className="app">
        <IntroVideo />
        <ProjectsScreen
          onOpenEditor={() => setScreen('editor')}
          onImport={openImport}
          onHelp={() => setShowHelp(true)}
          onSettings={() => setShowSettings(true)}
          onAiPlan={() => setAiPlanOpen(true)}
        />
        {aiPlanOpen && <Suspense fallback={null}><AiPlanDialog onClose={() => setAiPlanOpen(false)} onApplied={() => setScreen('editor')} onAiChat={() => { openAiBar('toast'); }} /></Suspense>}
        {showImport && (
          <Suspense fallback={null}>
            <ImportDialog key={returnedImport ? 'returned' : 'new'} file={importFile} onClose={closeImport} returned={returnedImport} />
          </Suspense>
        )}
        <AboutDialog open={showAbout} onClose={() => setShowAbout(false)} />
        <HelpPanel open={showHelp} onClose={() => setShowHelp(false)} onReplayTour={replayTour} />
        <SettingsDialog
          open={showSettings}
          onClose={() => setShowSettings(false)}
          onReplayTour={() => {
            setShowSettings(false);
            replayTour();
          }}
        />
        {!showImport && !aiPlanOpen && <KeepPlanLocked />}
        <ProUpsellModal />
        <UpdateBanner />
        <EmailOptinCard />
        <Toaster />
        <ConfirmHost />
        <TooltipHost />
      </div>
    );
  }

  if (plannerRoom) return <Suspense fallback={<div className="stage-loading"><span className="spin" /></div>}>
    <RoomPlanner room={plannerRoom} rooms={plannable} choose={setPlannerId} close={closePlanner} webgl={webglOk} unlimited3D={inCompetitionHome}
      walk={walkFrom} ai={aiCan ? aiChatOpen : null} setAi={(on) => { if (on) openAiBar('bar'); else setAiChatOpen(false); }} />
    <ProUpsellModal />
  </Suspense>;

  return (
    <div
      className={walkMode ? 'app walking' : 'app'}
      style={{
        // How far the toast must sit above the bottom edge. A delete raises a
        // 6s Undo toast at 132px, which lands INSIDE the Objects sheet (58vh)
        // and paints over the grid at z-index 200 vs the sheet's 75 — so taps
        // meant for objects hit the toast instead, and its onTouchStart even
        // freezes the auto-dismiss. Lifting it clear keeps Undo reachable
        // without blocking the thing you are trying to tap.
        ['--toast-lift' as string]: drawer === 'catalog' ? 'calc(58vh + 12px)'
          : drawer === 'build' ? 'calc(42vh + 12px)'
          : undefined,
      }}
    >
      <IntroVideo />
      <Toolbar
        exportAsked={exportAsked}
        onImport={() => openImport()}
        onAbout={() => setShowAbout(true)}
        onHelp={() => setShowHelp(true)}
        onShoppingList={() => setShowList(true)}
        onSettings={() => setShowSettings(true)}
        onAiDesign={() => { if (useAiCapabilities.getState().plan_assist) openAiBar('bar'); else setAiDesignOpen(true); }}
        onAiPlan={() => setAiPlanOpen(true)}
        onHome={goHome}
      />
      {!walkMode && !photoMode && !showImport && <KeepPlanBar />}
      <div className={`body${aiBar ? ` ai-open ai-${aiSide}` : ''}`}>
        {!walkMode && (
          <CatalogSidebar
            open={drawer === 'catalog'}
            // Furniture mode docks the catalog in — but not while an opening
            // (door/window) is the armed type: those place from the build-mode
            // dock flyout and shouldn't reflow the canvas with the catalog.
            docked={tool === 'furniture' && !CATALOG_BY_TYPE[pendingFurnitureType ?? '']?.opening}
            onClose={() => setDrawer(null)}
          />
        )}
        <div className="stage-wrap">
          {view === '2d' ? (
            <Canvas2D
              onEditSelection={() => {
                setDrawer('props');
              }}
            />
          ) : !webglOk ? (
            <div className="stage-loading webgl-missing">
              <p>
                {t(
                  "3D view isn't available right now — the graphics driver didn't hand out a 3D canvas. This is often temporary. The 2D editor still works fully.",
                )}
              </p>
              {/* isWebGLAvailable() caches only SUCCESS, so it retries on every
                  call — but nothing re-renders this branch on its own, which
                  left the user staring at a permanent dead end after a GPU
                  hiccup. Reported by a tester whose device recovers if the app
                  is restarted. Bumping the key re-runs the probe. */}
              <button className="btn primary" onClick={() => setGlRetry((n) => n + 1)}>
                {t('Try again')}
              </button>
            </div>
          ) : walls.length === 0 ? (
            <div className="stage-loading stage-empty">
              <h3>{t('Nothing to show in 3D yet')}</h3>
              <p>{t('Draw some walls in the 2D plan, then switch back here to walk through your home.')}</p>
              <button className="btn primary" onClick={() => setView('2d')}>
                {t('Go to 2D plan')}
              </button>
            </div>
          ) : photoMode ? (
            // Photo mode covers the whole screen with its OWN WebGL canvas, so
            // keeping this one alive underneath bought nothing and cost a
            // second live context: measured 1 canvas / 3 contexts → 2 / 6 the
            // moment photo mode opened. On a phone that doubling is what a
            // tester hit as "the app was blocked when I tried photo mode", and
            // it is the same VRAM pressure that makes a mobile GPU drop the
            // context outright. Releasing it here means one heavy renderer at a
            // time; the scene remounts from cache when photo mode closes.
            <div className="stage-loading"><span className="spin" /></div>
          ) : (
            <Suspense fallback={<div className="stage-loading"><span className="spin" /> {t('Loading 3D…')}</div>}>
              <Scene3D
                onRender={photo => { setReference(photo); asFinished(() => setAiRenderOpen(true)); }}
                onEditSelection={() => {
                  setDrawer('props');
                }}
              />
            </Suspense>
          )}

          {/* Free 3D time on the web (lib/free3d.ts). The competition home is not
              limited: its entry is a 3D picture, and entering is free. */}
          <Free3DClock
            active={screen === 'editor' && view === '3d' && walls.length > 0 && !inCompetitionHome}
            onSpent={() => {
              setPhotoMode(false);
              setView('2d');
              open3DWall();
            }}
          />
          {view === '2d' && <ToolDock />}
          {view === '2d' && tip && !tipsDismissed && (
            <div className="tip">
              <span>{tip}</span>
              <button
                className="tip-x"
                aria-label={t('Hide tips')}
                onClick={() => {
                  setTipsDismissed(true);
                  try {
                    localStorage.setItem('homedesigner.tips.v1', 'dismissed');
                  } catch {
                    /* best-effort */
                  }
                }}
              >
                ✕
              </button>
            </div>
          )}
          {/* Trace mode: the imported plan is the thing being manipulated, so
              it gets the same pill treatment as a draw in progress. */}
          {view === '2d' && tool === 'trace' && background && (
            <div className="draw-affordance">
              <span>
                {coarsePointer
                  ? t('Drag the plan to position it · pinch to scale and turn')
                  : t('Drag the plan to position it')}
              </span>
              <label className="draw-toggle" title={t('Stop the plan moving by accident')}>
                <input
                  type="checkbox"
                  checked={!!background.locked}
                  onChange={(e) => updateBackground({ locked: e.target.checked })}
                />
                {t('Lock plan')}
              </label>
              <button className="finish-btn" onClick={() => setTool('select')}>
                ✓ {t('Done')}
              </button>
            </div>
          )}

          {drawing && (
            // `chain`: the pill that carries undo-point / Finish / cancel. On
            // phones (<= 480 px) it drops the hint and the undo label so it
            // stays one row of controls; see .draw-affordance.chain in CSS.
            <div className={`draw-affordance${tool === 'wall' || tool === 'halfWall' || tool === 'fence' || tool === 'shape' || (view === '3d' && tool === 'room') ? ' chain' : ''}`}>
              <span className="draw-hint">
                {view === '2d' && tool === 'room'
                  ? t('Drag to size the room')
                  : coarsePointer
                  ? tool === 'room' || tool === 'shape'
                    ? t('Drag or tap · close on the first point, or finish')
                    : t('Drag or tap to place corners, then finish')
                  : `${tool === 'room' || tool === 'shape' ? t('Click the first point or') : t('Double-click or')} ${t('press Enter to finish')}`}
              </span>
              {/* Exact dimensions in 3D ("beginner to architect"): retype the
                  just-drawn segment to a precise length. 2D keeps its inline
                  keyboard flow. */}
              {view === '3d' && (tool === 'wall' || tool === 'halfWall' || tool === 'fence' || tool === 'room') && (
                <span className="draw-length">
                  <input
                    type="number"
                    inputMode="decimal"
                    min={0.1}
                    step={0.1}
                    placeholder={units === 'imperial' ? '10' : '3.5'}
                    aria-label={t('Exact length')}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter') return;
                      const v = parseFloat(e.currentTarget.value);
                      if (v > 0) {
                        drawBridge.setLength?.(units === 'imperial' ? v * 30.48 : v * 100);
                        e.currentTarget.value = '';
                      }
                    }}
                  />
                  {units === 'imperial' ? 'ft' : 'm'}
                </span>
              )}
              {tool === 'kitchen' && (
                <label className="draw-toggle" data-tip={t('Also add wall cabinets above the counter')} aria-label={t('Also add wall cabinets above the counter')}>
                  <input
                    type="checkbox"
                    checked={kitchenUppers && isPro}
                    onChange={(e) => {
                      // Uppers place Pro wall cabinets — gate behind the upsell.
                      if (e.target.checked && !requirePro('catalog', 'catalog:uppers')) return;
                      setKitchenUppers(e.target.checked);
                    }}
                  />
                  {t('Wall cabinets')}
                  {!isPro && <Crown className="icon pro-pill" style={{ width: 12, height: 12 }} />}
                </label>
              )}
              {(tool === 'wall' || tool === 'halfWall' || tool === 'fence' || tool === 'shape' || (view === '3d' && tool === 'room')) && (
                <button className="undo-point-btn" onClick={() => drawBridge.undoPoint?.()} aria-label={t('Undo last point')} title={t('Undo last point')}>
                  <RotateCcw className="icon" /> <span className="undo-label">{t('Undo point')}</span>
                </button>
              )}
              {!(view === '2d' && tool === 'room') && (
                <button className="finish-btn" onClick={() => drawBridge.finish?.()}>
                  ✓ {tool === 'room' ? t('Finish room') : t('Finish')}
                </button>
              )}
              <button className="cancel-btn" onClick={() => drawBridge.cancel?.()} aria-label={coarsePointer ? t('Cancel') : 'Cancel drawing'}>
                {coarsePointer ? '✕' : 'Esc'}
              </button>
            </div>
          )}

          {placementAvailable && !drawing && (
            <div className={`placement-affordance ${view === '3d' ? 'in-3d' : ''}`} role="status">
              <Sofa className="icon" />
              <span>
                {view === '3d'
                  ? t('Tap a floor to place {item}').replace('{item}', t(pendingEntry.name))
                  : pendingEntry.opening
                    ? t('Tap a wall to place {item}').replace('{item}', t(pendingEntry.name))
                    : t('Tap the plan to place {item}').replace('{item}', t(pendingEntry.name))}
              </span>
              <button onClick={cancelPlacement} aria-label={t('Cancel placement')} data-tip={t('Cancel placement')}>
                <X className="icon" />
              </button>
            </div>
          )}

          {view === '2d' && (
            <div className="hud hud-2d">
              <div className="pill">
                <label className="toggle" data-tip={t('Grid')} aria-label={t('Grid')}>
                  <input type="checkbox" checked={showGrid} onChange={(e) => setShowGrid(e.target.checked)} />
                  <Grid3x3 className="icon" style={{ width: 15, height: 15 }} /> <span className="hud-txt">{t('Grid')}</span>
                </label>
                <label className="toggle" data-tip={t('Dimensions')} aria-label={t('Dimensions')}>
                  <input type="checkbox" checked={showDimensions} onChange={(e) => setShowDimensions(e.target.checked)} />
                  <Ruler className="icon" style={{ width: 15, height: 15 }} /> <span className="hud-txt">{t('Dimensions')}</span>
                </label>
                <label className="toggle" data-tip={t('Textures')} aria-label={t('Textures')}>
                  <input type="checkbox" checked={showTextures} onChange={(e) => setShowTextures(e.target.checked)} />
                  <Palette className="icon" style={{ width: 15, height: 15 }} /> <span className="hud-txt">{t('Textures')}</span>
                </label>
                {multiFloor && (
                  <label
                    className={`toggle${hasFloorBelow ? '' : ' is-disabled'}`}
                    data-tip={t('Show floor below')} aria-label={t('Show floor below')}
                  >
                    <input
                      type="checkbox"
                      checked={showFloorBelow && hasFloorBelow}
                      disabled={!hasFloorBelow}
                      onChange={(e) => setShowFloorBelow(e.target.checked)}
                    />
                    <Layers2 className="icon" style={{ width: 15, height: 15 }} /> <span className="hud-txt">{t('Floor below')}</span>
                  </label>
                )}
                <button
                  className={`toggle ${tool === 'measure' ? 'on' : ''}`}
                  data-tip={t('Measure distance')} aria-label={t('Measure distance')}
                  onClick={() => setTool(tool === 'measure' ? 'select' : 'measure')}
                  aria-pressed={tool === 'measure'}
                >
                  <Ruler className="icon" style={{ width: 15, height: 15 }} /> <span className="hud-txt">{t('Measure')}</span>
                </button>
                <button className={`toggle pick-several ${picking || selectedCount > 1 ? 'on' : ''}`} aria-pressed={picking || selectedCount > 1} onClick={toggleMultiPick}
                  data-tip={t('Choose several objects and move them together')} aria-label={t('Select several')}>
                  <ListChecks className="icon" style={{ width: 15, height: 15 }} /> <span className="hud-txt">{t('Select several')}</span>
                </button>
                <label className="toggle" data-tip={t('Lock objects so they cannot be moved')} aria-label={t('Lock objects so they cannot be moved')}>
                  <input type="checkbox" checked={moveLock} onChange={(e) => setMoveLock(e.target.checked)} />
                  <FurnitureLockIcon style={{ width: 15, height: 15 }} /> <span className="hud-txt">{t('Lock')}</span>
                </label>
              </div>
              <div className="pill units-pill" role="group" aria-label={t('Display units')}>
                <button
                  className={units === 'metric' ? 'unit active' : 'unit'}
                  onClick={() => setUnits('metric')}
                  aria-pressed={units === 'metric'}
                  data-tip={t('Metric (m / cm)')} aria-label={t('Metric (m / cm)')}
                >
                  m
                </button>
                <button
                  className={units === 'imperial' ? 'unit active' : 'unit'}
                  onClick={() => setUnits('imperial')}
                  aria-pressed={units === 'imperial'}
                  data-tip={t('Imperial (ft / in)')} aria-label={t('Imperial (ft / in)')}
                >
                  ft
                </button>
              </div>
            </div>
          )}

          {/* 2D zoom on the right edge (mirrors 3D) so the bottom HUD row isn't
              crowded and the units pill no longer clips off-screen. */}
          {view === '2d' && (
            <div className="zoom-buttons" role="group" aria-label={t('Zoom')}>
              <button onClick={() => setZoom(zoom * 1.2)} aria-label={t('Zoom in')} data-tip={t('Zoom in')}>
                <Plus className="icon" />
              </button>
              <button onClick={() => setZoom(zoom / 1.2)} aria-label={t('Zoom out')} data-tip={t('Zoom out')}>
                <Minus className="icon" />
              </button>
              <button onClick={() => useDesign.getState().requestFit()} aria-label={t('Fit to view')} data-tip={t('Fit to view')}>
                <Maximize2 className="icon" />
              </button>
            </div>
          )}

          {view === '3d' && !walkMode && isWebGLAvailable() && (
            <>
              <div className="hud hud-3d">
                {/* Desktop: Dollhouse/Walk + Lighting shown inline. On phones
                    these fold into the single "View" popover below so the HUD
                    is one compact pill that can't run off the screen edge. */}
                <div className="hud-inline">
                <div className="pill">
                  <label className="toggle">
                    <input type="checkbox" checked={dollhouse} onChange={(e) => setDollhouse(e.target.checked)} />
                    <House className="icon" style={{ width: 15, height: 15 }} /> {t('Dollhouse')}
                  </label>
                  {floorCount > 1 && (
                    <label className="toggle">
                      <input type="checkbox" checked={exploded} onChange={(e) => toggleExploded(e.target.checked)} />
                      <UnfoldVertical className="icon" style={{ width: 15, height: 15 }} /> {t('Exploded view')}
                    </label>
                  )}
                  <button className="toggle" onClick={() => setWalkMode(true)} style={{ fontWeight: 600 }}>
                    <Footprints className="icon" style={{ width: 16, height: 16 }} /> {t('Walk through')}
                  </button>
                  <button className={`toggle pick-several ${picking || selectedCount > 1 ? 'on' : ''}`} aria-pressed={picking || selectedCount > 1} onClick={toggleMultiPick}
                    data-tip={t('Choose several objects and move them together')} aria-label={t('Select several')}>
                    <ListChecks className="icon" style={{ width: 15, height: 15 }} /> {t('Select several')}
                  </button>
                  <label className="toggle" data-tip={t('Lock objects so they cannot be moved')} aria-label={t('Lock objects so they cannot be moved')}>
                    <input type="checkbox" checked={moveLock} onChange={(e) => setMoveLock(e.target.checked)} />
                    <FurnitureLockIcon style={{ width: 15, height: 15 }} /> {t('Lock')}
                  </label>
                  {walls.length > 0 && buildAnimationAllowed() && (
                    <button className="toggle icon-only" onClick={() => buildReplay.current?.()} data-tip={t('Watch it build')} aria-label={t('Watch it build')}>
                      <Play className="icon" style={{ width: 15, height: 15 }} />
                    </button>
                  )}
                </div>
                {/* Lighting folds the lamps toggle + time-of-day slider into a
                    popover so the HUD stays compact on phones (it used to run
                    off the right edge). */}
                <div className="pill light-pill export-wrap" ref={lightingRef}>
                  <button
                    className="toggle"
                    aria-haspopup="menu"
                    aria-expanded={lightingOpen}
                    onPointerDown={() => notePress(lightingGuard.current)}
                    onKeyDown={(e) => { if (isActivationKey(e.key)) notePress(lightingGuard.current); }}
                    onClick={() => setLightingOpen(guardedToggle(lightingOpen, lightingGuard.current))}
                    data-tip={t('Lighting')} aria-label={t('Lighting')}
                  >
                    {sunTime < 6 || sunTime >= 20 ? (
                      <Moon className="icon" style={{ width: 15, height: 15 }} />
                    ) : (
                      <Sun className="icon" style={{ width: 15, height: 15 }} />
                    )}
                    {t('Lighting')}
                  </button>
                  {lightingOpen && (
                    <div className="export-menu lighting-menu" role="menu">
                      <button
                        className={`toggle ${lightsOn ? 'on' : ''}`}
                        onClick={() => setLightsOn(!lightsOn)}
                      >
                        <Lightbulb className="icon" style={{ width: 15, height: 15 }} /> {t('Lights')}
                      </button>
                      <button
                        className={`toggle ${street ? 'on' : ''}`}
                        onClick={() => setStreet(!street)}
                      >
                        <Fence className="icon" style={{ width: 15, height: 15 }} /> {t('Street')}
                      </button>
                      <label className="sun-slider" data-tip={t('Time of day')} aria-label={t('Time of day')}>
                        {sunTime < 6 || sunTime >= 20 ? (
                          <Moon className="icon" style={{ width: 15, height: 15 }} />
                        ) : (
                          <Sun className="icon" style={{ width: 15, height: 15 }} />
                        )}
                        <input
                          type="range"
                          min={0}
                          max={24}
                          step={0.5}
                          value={sunTime}
                          onChange={(e) => { setSunTime(Number(e.target.value)); trackEvent('sun', 'moved', { once: true }); }}
                          aria-label={t('Time of day')}
                        />
                        <span className="sun-time">{`${String(Math.floor(sunTime)).padStart(2, '0')}:${sunTime % 1 ? '30' : '00'}`}</span>
                      </label>
                    </div>
                  )}
                </div>
                </div>

                {/* Phones: one grouped "View" pill folds Dollhouse + Walk +
                    Lighting into a single popover so the 3D HUD is one compact
                    control that fits beside the Edit tab (was clipping before). */}
                <div className="pill view-pill export-wrap" ref={viewRef}>
                  <button
                    className="toggle"
                    aria-haspopup="menu"
                    aria-expanded={viewOpen}
                    onPointerDown={() => notePress(viewGuard.current)}
                    onKeyDown={(e) => { if (isActivationKey(e.key)) notePress(viewGuard.current); }}
                    onClick={() => setViewOpen(guardedToggle(viewOpen, viewGuard.current))}
                    data-tip={t('View')} aria-label={t('View')}
                  >
                    <House className="icon" style={{ width: 15, height: 15 }} /> {t('View')}
                    <ChevronDown className="icon caret" style={{ width: 14, height: 14 }} />
                  </button>
                  {viewOpen && (
                    <div className="export-menu view-menu" role="menu">
                      <label className="toggle">
                        <input type="checkbox" checked={dollhouse} onChange={(e) => setDollhouse(e.target.checked)} />
                        <House className="icon" style={{ width: 15, height: 15 }} /> {t('Dollhouse')}
                      </label>
                      {floorCount > 1 && (
                        <label className="toggle">
                          <input type="checkbox" checked={exploded} onChange={(e) => toggleExploded(e.target.checked)} />
                          <UnfoldVertical className="icon" style={{ width: 15, height: 15 }} /> {t('Exploded view')}
                        </label>
                      )}
                      <label className="toggle">
                        <input type="checkbox" checked={moveLock} onChange={(e) => setMoveLock(e.target.checked)} />
                        <FurnitureLockIcon style={{ width: 15, height: 15 }} /> {t('Lock objects')}
                      </label>
                      <button
                        className="toggle"
                        onClick={() => { setViewOpen(false); setWalkMode(true); }}
                      >
                        <Footprints className="icon" style={{ width: 16, height: 16 }} /> {t('Walk through')}
                      </button>
                      {walls.length > 0 && buildAnimationAllowed() && (
                        <button
                          className="toggle"
                          onClick={() => { setViewOpen(false); buildReplay.current?.(); }}
                        >
                          <Play className="icon" style={{ width: 15, height: 15 }} /> {t('Watch it build')}
                        </button>
                      )}
                      <div className="view-menu-sep" />
                      {/* Rotating the plan lives in Properties, which in 3D on a
                          phone is behind the Edit tab AND only shows with
                          nothing selected — so in practice it was unreachable
                          here. Surface it where you actually are. */}
                      <div className="view-menu-row">
                        <span className="view-menu-label">{t('Rotate plan')}</span>
                        <span className="view-menu-actions">
                          <button
                            data-tip={t('Rotate 90° left')}
                            aria-label={t('Rotate 90° left')}
                            onClick={() => rotateDesign(-90)}
                          >
                            <RotateCcw className="icon" style={{ width: 15, height: 15 }} />
                          </button>
                          <button
                            data-tip={t('Rotate 90° right')}
                            aria-label={t('Rotate 90° right')}
                            onClick={() => rotateDesign(90)}
                          >
                            <RotateCw className="icon" style={{ width: 15, height: 15 }} />
                          </button>
                        </span>
                      </div>
                      <div className="view-menu-sep" />
                      <button
                        className={`toggle ${lightsOn ? 'on' : ''}`}
                        onClick={() => setLightsOn(!lightsOn)}
                      >
                        <Lightbulb className="icon" style={{ width: 15, height: 15 }} /> {t('Lights')}
                      </button>
                      <button
                        className={`toggle ${street ? 'on' : ''}`}
                        onClick={() => setStreet(!street)}
                      >
                        <Fence className="icon" style={{ width: 15, height: 15 }} /> {t('Street')}
                      </button>
                      <label className="sun-slider" data-tip={t('Time of day')} aria-label={t('Time of day')}>
                        {sunTime < 6 || sunTime >= 20 ? (
                          <Moon className="icon" style={{ width: 15, height: 15 }} />
                        ) : (
                          <Sun className="icon" style={{ width: 15, height: 15 }} />
                        )}
                        <input
                          type="range"
                          min={0}
                          max={24}
                          step={0.5}
                          value={sunTime}
                          onChange={(e) => { setSunTime(Number(e.target.value)); trackEvent('sun', 'moved', { once: true }); }}
                          aria-label={t('Time of day')}
                        />
                        <span className="sun-time">{`${String(Math.floor(sunTime)).padStart(2, '0')}:${sunTime % 1 ? '30' : '00'}`}</span>
                      </label>
                    </div>
                  )}
                </div>
                {/* Phones: Lock stays directly visible beside View — buried in
                    the popover alone, testers reported "no lock button in 3D". */}
                <div className="pill lock-pill-3d">
                  <button className={`toggle pick-several ${picking || selectedCount > 1 ? 'on' : ''}`} aria-pressed={picking || selectedCount > 1} onClick={toggleMultiPick}
                    data-tip={t('Choose several objects and move them together')} aria-label={t('Select several')}>
                    <ListChecks className="icon" style={{ width: 15, height: 15 }} /> {t('Select')}
                  </button>
                  <label className="toggle" data-tip={t('Lock objects so they cannot be moved')} aria-label={t('Lock objects so they cannot be moved')}>
                    <input type="checkbox" checked={moveLock} onChange={(e) => setMoveLock(e.target.checked)} />
                    <FurnitureLockIcon style={{ width: 15, height: 15 }} /> {t('Lock')}
                  </label>
                </div>
              </div>
              <div className={`render-actions ${onCompetitionHome ? 'has-submit' : ''}`}>
                {walls.length > 0 && <button className="walk-start" aria-label={t('Walk through')}
                  onClick={() => { setViewOpen(false); setDrawer(null); setWalkMode(true); }}>
                  <Footprints size={18} /><span>{t('Walk through')}</span>
                </button>}
                <button
                  className={`render-btn objects3d-btn ${tool === 'furniture' ? 'active' : ''}`}
                  onClick={() => {
                    if (tool === 'furniture') cancelPlacement();
                    else {
                      setTool('furniture');
                      setDrawer('catalog');
                      // The bar stands where the objects list does, unless there is room for both.
                      if (window.innerWidth < 1500) setAiChatOpen(false);
                    }
                  }}
                  aria-pressed={tool === 'furniture'}
                >
                  <Sofa className="icon" />
                  <span>{t('Objects')}</span>
                </button>
                <div className="export-wrap" ref={renderMenuRef}>
                  <button
                    className="render-btn"
                    onPointerDown={() => notePress(renderMenuGuard.current)}
                    onKeyDown={(e) => { if (isActivationKey(e.key)) notePress(renderMenuGuard.current); }}
                    onClick={() => setRenderMenuOpen(guardedToggle(renderMenuOpen, renderMenuGuard.current))}
                    disabled={rendering}
                    aria-haspopup="menu"
                    aria-expanded={renderMenuOpen}
                    data-tip={t('Render image')} aria-label={t('Render image')}
                  >
                    {rendering ? <span className="spin" /> : <ImageIcon className="icon" />}
                    <span>{rendering ? t('Rendering…') : t('Render image')}</span>
                    {!rendering && <ChevronDown className="icon caret" />}
                  </button>
                  {renderMenuOpen && (
                    <div className="export-menu render-menu" role="menu">
                      {accountsAvailable() && <button role="menuitem" onClick={() => {
                        setRenderMenuOpen(false);
                        // Open to every account: the dialog prices it (watermark or not) and offers Pro.
                        asFinished(() => setAiRenderOpen(true));
                      }}><Sparkles className="icon" /> {t('AI render')}</button>}
                      {/* Photo mode folded in here as the top quality tier —
                          it used to be its own button next to this one. */}
                      <button
                        role="menuitem"
                        onClick={() => {
                          setRenderMenuOpen(false);
                          asFinished(() => setPhotoMode(true));
                        }}
                      >
                        <Camera className="icon" /> {t('Photo mode')}
                      </button>
                      {([[2, 'Standard'], [3, 'High'], [4, 'Ultra']] as const).map(([scale, label]) => (
                        <button
                          key={scale}
                          role="menuitem"
                          className={renderScale === scale ? 'active' : ''}
                          onClick={() => {
                            setRenderMenuOpen(false);
                            handleRender(scale);
                          }}
                        >
                          <ImageIcon className="icon" /> {t(label)}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {/* The design competition's call to action: only in the
                    competition home's 3D view. Phones get the short label. */}
                {onCompetitionHome && (
                  <button
                    className="render-btn competition-submit"
                    data-competition-submit
                    onClick={() => void submitCompetitionEntry()}
                    disabled={rendering}
                    data-tip={t('Submit entry')} aria-label={t('Submit entry')}
                  >
                    {rendering ? <span className="spin" /> : <Trophy className="icon" />}
                    <span className="label-full">{t('Submit entry')}</span>
                    <span className="label-short">{t('Submit')}</span>
                  </button>
                )}
              </div>
              {/* Zoom the orbit camera (matches the 2D plan's zoom buttons). */}
              <div className="zoom-buttons" role="group" aria-label={t('Zoom')}>
                <button onClick={() => orbitZoom.current?.(0.8)} aria-label={t('Zoom in')} data-tip={t('Zoom in')}>
                  <Plus className="icon" />
                </button>
                <button onClick={() => orbitZoom.current?.(1.25)} aria-label={t('Zoom out')} data-tip={t('Zoom out')}>
                  <Minus className="icon" />
                </button>
              </div>
            </>
          )}

          {!walkMode && !drawing && drawer === null && <SwapPicker />}
          {!walkMode && !drawing && drawer === null && <StylePicker />}
          {!walkMode && !aiChatOpen && <TryBar />}
          {!walkMode && !drawing && drawer === null && <WorkBar view={view} />}
          {!coarsePointer && !walkMode && !drawing && (picking || selectedCount > 1) && <MobileSelectionDock onMore={() => setDrawer('props')} />}
          {/* Hidden while actively drawing: the floor buttons sit top-left and
              the centered "Tap points / Finish" pill would otherwise collide
              with them on phones (and you never switch floors mid-draw). */}
          {/* Hidden while drawing AND while a draw tool is armed in 2D: the
              armed-tool tip bubble renders top-centre and collided with the
              top-left floor pills on phones (tester screenshot, v1.0.53). */}
          {!walkMode && !drawing &&
            !(view === '2d' && (tool === 'wall' || tool === 'halfWall' || tool === 'fence' || tool === 'room' || tool === 'shape' || tool === 'kitchen') && !tipsDismissed) && (
            <>
              <FloorSwitcher variant="floating" />
              {plannable.length > 0 && !pendingFurnitureType && !drawer && tool === 'select' && (
                <div className="launch-row">
                <button className="room-launch" onClick={() => {
                  const target = plannable.find(r => selection.kind === 'room' && r.id === selection.id) ?? plannable[0];
                  useDesign.getState().clearSelection();
                  setViewOpen(false);
                  setPlannerId(target.id);
                }}><Sofa size={17} />{t('Room planner')}</button>
                <StyleLaunch />
                {view === '2d' && walls.length > 0 && webglOk && (
                  <button className="room-launch walk-launch" onClick={() => walkFrom()}><Footprints size={17} />{t('Walk through')}</button>
                )}
                </div>
              )}
            </>
          )}
          {/* Phones: the one standing way into Pro from inside the editor. The
              toolbar scrolls there, so it lives on the canvas corner instead. */}
          {!isPro && !walkMode && !drawing && !nudge3d && (
            <button className="pro-chip" onClick={() => useProStore.getState().openUpsell()} aria-label={proPrice ? `${t('Unlock Pro')} — ${proPrice}` : t('Unlock Pro')}>
              <Crown className="icon" /> <span>{proPrice ? `Pro · ${proPrice}` : 'Pro'}</span>
            </button>
          )}
        </div>
        <PropertiesPanel open={drawer === 'props'} />
        {aiBar && <Suspense fallback={null}><AiBar onClose={() => setAiChatOpen(false)} onMore={() => setAiDesignOpen(true)} /></Suspense>}
        <BuildSheet open={drawer === 'build'} onClose={() => setDrawer(null)} limited={view === '3d'} />

        {/* The Objects catalog opens as a partial-height bottom sheet, so no
            backdrop — the plan stays visible above it and tappable for placing
            furniture (Planner-5D style). Props/Build keep their modal backdrop. */}
        {/* Always mounted and toggled by class, exactly like .build-sheet and
            .sidebar. Conditional rendering gave it no enter transition, so the
            scrim used to hard-cut in while the sheet it dims slid over 0.24s —
            the mismatch was very visible. */}
        <div
          className={`drawer-backdrop${drawer && drawer !== 'catalog' ? ' open' : ''}`}
          onClick={() => {
            setDrawer(null);
          }}
        />
        <div className="mobile-tabs">
          <button
            className={drawer === 'build' || buildModeActive ? 'active' : ''}
            onClick={() => setDrawer(drawer === 'build' ? null : 'build')}
            aria-pressed={drawer === 'build' || buildModeActive}
          >
            <PenTool className="icon" />{' '}
            <span className="mt-label">
              {t(activeBuildTool?.label ?? (pendingEntry?.opening ? pendingEntry.name : 'Build'))}
            </span>
          </button>
          <button
            className={drawer === 'catalog' || tool === 'furniture' ? 'active' : ''}
            onClick={toggleObjects}
            aria-pressed={drawer === 'catalog' || tool === 'furniture'}
          >
            <Sofa className="icon" /> <span className="mt-label">{t('Objects')}</span>
          </button>
          <button
            className={drawer === 'props' ? 'active' : ''}
            onClick={() => {
              if (drawer === 'props') {
                setDrawer(null);
              } else {
                setDrawer('props');
              }
            }}
          >
            <SlidersHorizontal className="icon" /> <span className="mt-label">{t('Edit')}</span>
          </button>
          {aiCan && (
            <button className="mt-ai" onClick={() => openAiBar('bar')} aria-label={t('AI assistant')}>
              <Sparkles className="icon" /> <span className="mt-label">{t('AI')}</span>
            </button>
          )}
        </div>
        {coarsePointer && !walkMode && !drawing && drawer === null && (picking || selectedCount > 1 ||
          (selection.id && selection.kind && contextualDockSelection && (view === '2d' || selection.kind !== 'furniture'))) && (
          <MobileSelectionDock
            onMore={() => {
              setDrawer('props');
            }}
          />
        )}
        {/* Paint and materials for the selected wall or floor, right above the
            dock: one sideways row instead of the Edit sheet (2D and 3D). */}
        {coarsePointer && !walkMode && !drawing && drawer === null && selection.id && selectedCount <= 1 &&
          (selection.kind === 'wall' || selection.kind === 'room') && (
          <MobileMaterialStrip />
        )}
      </div>

      {showImport && (
        <Suspense fallback={null}>
          <ImportDialog key={returnedImport ? 'returned' : 'new'} file={importFile} onClose={closeImport} returned={returnedImport} />
        </Suspense>
      )}

      <AboutDialog open={showAbout} onClose={() => setShowAbout(false)} />
      <HelpPanel open={showHelp} onClose={() => setShowHelp(false)} onReplayTour={replayTour} />
      <ShoppingList open={showList} onClose={() => setShowList(false)} />
      <SettingsDialog
        open={showSettings}
        onClose={() => setShowSettings(false)}
        onReplayTour={() => {
          setShowSettings(false);
          replayTour();
        }}
      />

      {/* Only while the plan is blank: an import that filled it leads on to 3D. */}
      {offerTour && walls.length === 0 && view === '2d' && !showImport && !photoMode && (
        <WelcomeTour
          onStart={() => {
            setOfferTour(false);
            setShowTour(true);
          }}
          onSkip={() => setOfferTour(false)}
        />
      )}

      {nudge3d && !(offerTour && walls.length === 0) && !showTour && !showImport && !photoMode && drawer === null && !selection.id && (
        <View3DNudge freeMinutes={!isPro && free3DLimited()} onOpen={() => { dismissNudge3d(); setView('3d'); }} onDismiss={dismissNudge3d} />
      )}
      {showTour && view === '2d' && !showImport && !photoMode && (
        <CoachMarks
          onDone={() => {
            try {
              localStorage.setItem('homedesigner.tour.v1', 'done');
            } catch {
              /* best-effort */
            }
            setShowTour(false);
          }}
        />
      )}

      {photoMode && isWebGLAvailable() && (
        <Suspense
          fallback={
            <div className="photo-overlay photo-loading">
              <span className="spin" /> Loading photorealistic renderer…
            </div>
          }
        >
          <PhotoMode onClose={() => setPhotoMode(false)} />
        </Suspense>
      )}
      {aiRenderOpen && <Suspense fallback={null}><AiRenderDialog initialPhoto={reference} onClose={closeRender} /></Suspense>}
      {aiDesignOpen && <Suspense fallback={null}><AiDesignDialog onClose={() => setAiDesignOpen(false)} onAiPlan={() => { setAiDesignOpen(false); setAiPlanOpen(true); }} onAiChat={() => { setAiDesignOpen(false); openAiBar('card'); }} /></Suspense>}
      {aiPlanOpen && <Suspense fallback={null}><AiPlanDialog onClose={() => setAiPlanOpen(false)} onApplied={() => setScreen('editor')} onAiChat={() => { openAiBar('toast'); }} /></Suspense>}

      <ProUpsellModal />
      <UpdateBanner />
      <EmailOptinCard />
      {straightenOpen && background && <StraightenOverlay />}
      <Toaster />
      <ConfirmHost />
      <TooltipHost />
    </div>
  );
}
