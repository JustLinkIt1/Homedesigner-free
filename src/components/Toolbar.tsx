import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  Undo2,
  Redo2,
  Import,
  FolderOpen,
  Save,
  Grid3x3,
  Box,
  Check,
  Clock,
  Download,
  Ruler,
  Building2,
  FileImage,
  FileText,
  ClipboardList,
  Info,
  CircleHelp,
  Settings,
  MoreVertical,
  WandSparkles,
  Sparkles,
  MessageCircle,
  Crown,
} from 'lucide-react';
import { useDesign } from '../store/designStore';
import { exportProject, openProjectFile } from '../lib/projectIO';
import { exportPlanPNG, exportPlanPDF, exportPlanDXF, exportPlanIFC } from '../lib/planExport';
import { toast } from '../lib/ui';
import { isNative } from '../lib/native';
import { accountsAvailable } from '../lib/platform';
import { APP_NAME, APP_TAGLINE } from '../lib/appInfo';
import { requirePro } from '../lib/pro';
import { trackEvent } from '../lib/events';
import { useProStore } from '../store/proStore';
import { useProEntryPrice } from './useProEntryPrice';
import { useI18n } from '../lib/i18n';
import { useAiCapabilities } from '../lib/aiCapabilities';
import { capturePlanThumbnail } from '../lib/thumb';
import AccountButton from './AccountButton';
import { useAuthStore } from '../store/authStore';
import { usePointsStore } from '../store/pointsStore';
import { useConfirm } from '../lib/ui';
import { noteLeft3D } from '../lib/exit3dWall';
import { free3DLimited } from './Free3DClock';
import { reviewAskedThisSession } from '../lib/appReview';
import { isModelStudioOwner, openModelStudio } from '../lib/modelStudioAccess';
import { openCommunityForum } from '../lib/communityAccess';
import { useOpenPlanHeld } from './KeepPlanBar';
import { heldSince, isLockedFile, lockedCopyOf, noteOpenedFile, openKeepWall, visitIsOver } from '../lib/keepPlan';
import { createProject, getActiveId } from '../lib/projects';
import { KEEP_PLAN_WORDS } from '../lib/keepPlanWords';
import FloorSwitcher from './FloorSwitcher';
import { notePathStep } from '../lib/path';

const KitchenDrawings = lazy(() => import('./KitchenDrawings'));

function SavedBadge({ tick }: { tick: number }) {
  const [saving, setSaving] = useState(false);
  const first = useRef(true);
  const tr = useI18n();
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setSaving(true);
    const t = setTimeout(() => setSaving(false), 600);
    return () => clearTimeout(t);
  }, [tick]);
  // An imported plan that is not kept yet (lib/keepPlan.ts): "Saved" would promise too much.
  const held = useOpenPlanHeld();
  const label = saving ? tr('Saving…') : held ? tr(KEEP_PLAN_WORDS.notKept) : tr('Saved');
  const tip = held ? tr(KEEP_PLAN_WORDS.thenLocked) : undefined;
  return (
    // The label collapses to icon-only on phones (see .saved-badge in
    // index.css), so it has to stay reachable as an accessible name.
    <span className={`saved-badge ${saving ? 'saving' : ''}${held ? ' not-kept' : ''}`} role="status" aria-label={label} data-tip={tip}>
      {saving ? <span className="spin" style={{ width: 12, height: 12 }} /> : held ? <Clock className="icon" style={{ width: 13, height: 13 }} /> : <Check className="icon" style={{ width: 13, height: 13 }} />}
      <span className="saved-badge-text">{label}</span>
    </span>
  );
}

export default function Toolbar({
  exportAsked = 0,
  onImport,
  onAbout,
  onHelp,
  onShoppingList,
  onSettings,
  onAiDesign,
  onAiPlan,
  onHome,
}: {
  /** Goes up when someone arrives to export: opens the export choices. */
  exportAsked?: number;
  onImport: () => void;
  onAbout: () => void;
  onHelp: () => void;
  onShoppingList: () => void;
  onSettings: () => void;
  onAiDesign: () => void;
  onAiPlan: () => void;
  onHome: () => void;
}) {
  // The parts of the design are here so that the bar draws again when they change (a Home style on
  // trial saves nothing, but there is something to undo).
  const s = useDesign(useShallow((st) => ({
    activeFloorId: st.activeFloorId,
    background: st.background,
    floorGeom: st.floorGeom,
    floors: st.floors,
    furniture: st.furniture,
    openings: st.openings,
    projectName: st.projectName,
    rooms: st.rooms,
    savedTick: st.savedTick,
    view: st.view,
    walls: st.walls,
    canRedo: st.canRedo,
    canUndo: st.canUndo,
    clearSelection: st.clearSelection,
    loadSnapshot: st.loadSnapshot,
    redo: st.redo,
    setProjectName: st.setProjectName,
    setView: st.setView,
    undo: st.undo,
  })));
  const isPro = useProStore((st) => st.isPro);
  const proPrice = useProEntryPrice();
  const account = useAuthStore((st) => st.account);
  const canOpenModelStudio = isModelStudioOwner(account?.email);
  const t = useI18n();
  const canPlan = useAiCapabilities((caps) => caps.plan_design === true);
  const [exportOpen, setExportOpen] = useState(false);
  useEffect(() => { if (exportAsked) setExportOpen(true); }, [exportAsked]);
  const [drawing, setDrawing] = useState(false);
  const exportRef = useRef<HTMLDivElement>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);

  // Close the export menu on any outside click.
  useEffect(() => {
    if (!exportOpen) return;
    const onDoc = (e: MouseEvent) => {
      if (exportRef.current && !exportRef.current.contains(e.target as Node)) setExportOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [exportOpen]);

  // Close the "More" overflow menu on any outside click.
  useEffect(() => {
    if (!moreOpen) return;
    const onDoc = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) setMoreOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [moreOpen]);

  const saveToFile = async () => {
    try {
      const since = heldSince(getActiveId());
      // A Home style that is only being tried does not leave in the file: keeping one is Pro.
      const filename = await exportProject(useDesign.getState().settledDesign(), since);
      // Say where it went: "downloaded" alone left people hunting for it.
      // Android hands the file to the share sheet, so there the user chose.
      if (filename && !isNative()) {
        toast.success(`${t('Saved to your Downloads folder')}: ${filename}. ${t('Open it again from ⋮ → Open project file.')}${since === undefined ? '' : ` ${t(KEEP_PLAN_WORDS.fileNote)}`}`);
      } else if (filename) {
        toast.success(t('Project file saved'));
      }
    } catch {
      toast.error(t('Save failed'));
    }
  };

  const openFromFile = async () => {
    try {
      const snap = await openProjectFile();
      if (snap && isLockedFile(snap.heldSince)) {
        // An imported plan from an earlier visit: beside the open project, not over it.
        onHome();
        if (!lockedCopyOf(snap.heldSince)) {
          createProject(snap.projectName || 'Imported home');
          s.loadSnapshot(snap);
          noteOpenedFile(snap.heldSince);
        }
        openKeepWall('keepPlan:locked');
      } else if (snap) {
        // Opened before we knew about Pro, and locked: it is never written over.
        if (visitIsOver(getActiveId())) createProject(snap.projectName || 'Imported home');
        s.loadSnapshot(snap);
        noteOpenedFile(snap.heldSince);
        toast.success(t('Project opened'));
      }
    } catch {
      toast.error(t('Could not open that file'));
    }
  };

  const runExport = async (kind: 'png' | 'pdf' | 'dxf' | 'ifc') => {
    setExportOpen(false);
    // PDF, DXF and IFC export are Pro features (PNG stays free).
    if ((kind === 'pdf' || kind === 'dxf' || kind === 'ifc') && !requirePro('pdfExport', kind === 'pdf' ? 'pdfExport:pdf' : kind === 'dxf' ? 'pdfExport:dxf' : 'pdfExport:ifc')) return;
    // Clear selection so editing handles don't appear in the export, then let
    // React drop those nodes before we rasterise the stage.
    s.clearSelection();
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    try {
      if (kind === 'png') {
        const ok = await exportPlanPNG(s.projectName);
        if (ok) { toast.success(t('Plan exported as PNG')); trackEvent('export', 'png'); notePathStep(5); }
        else toast.info(t('Nothing to export yet — add walls or rooms first'));
      } else if (kind === 'dxf') {
        const ok = await exportPlanDXF(s.projectName);
        if (ok) { toast.success(t('Plan exported as a layered DXF drawing')); trackEvent('export', 'dxf'); notePathStep(5); }
        else toast.info(t('Nothing to export yet — add walls or rooms first'));
      } else if (kind === 'ifc') {
        const ok = await exportPlanIFC(s.projectName);
        if (ok) { toast.success(t('Plan exported as an IFC model')); trackEvent('export', 'ifc'); notePathStep(5); }
        else toast.info(t('Nothing to export yet — add walls or rooms first'));
      } else {
        const pages = await exportPlanPDF(s.projectName);
        if (pages > 0) {
          toast.success(`${t('Plan exported as PDF')} (${pages})`);
          trackEvent('export', 'pdf');
          notePathStep(5);
        } else toast.info(t('Nothing to export yet — add walls or rooms first'));
      }
    } catch {
      toast.error(t('Export failed'));
    }
  };

  return (
    <div className="toolbar">
      {drawing && <Suspense fallback={null}><KitchenDrawings close={()=>setDrawing(false)} /></Suspense>}
      <button className="brand" onClick={onHome} data-tip={t('Back to my projects')} aria-label={t('Back to my projects')}>
        <div className="brand-mark">
          <img src={`${import.meta.env.BASE_URL}brand-icon.png`} alt="" width={34} height={34} />
        </div>
        <div className="brand-name">
          {APP_NAME}
          <span className="sub">{APP_TAGLINE}</span>
        </div>
      </button>

      <div className="project">
        <input
          className="project-name"
          value={s.projectName}
          onChange={(e) => s.setProjectName(e.target.value)}
          onFocus={(e) => e.target.select()}
          aria-label={t('Project name')}
          spellCheck={false}
        />
      </div>
      {/* Outside `.project` on purpose: that wrapper is display:none on phones
          to reclaim toolbar width, which used to hide the save state on the
          platform where people most need reassurance their work is kept. */}
      <SavedBadge tick={s.savedTick} />

      <div className="tool-group">
        <button className="tbtn icon-only" disabled={!s.canUndo()} onClick={() => s.undo()} data-tip={`${t('Undo')} (⌘Z)`} aria-label={t('Undo')}>
          <Undo2 className="icon" />
        </button>
        <button className="tbtn icon-only" disabled={!s.canRedo()} onClick={() => s.redo()} data-tip={`${t('Redo')} (⇧⌘Z)`} aria-label={t('Redo')}>
          <Redo2 className="icon" />
        </button>
      </div>

      <div className="tool-group">
        <button className="tbtn ghost import-btn" onClick={onImport} data-tip={t('Import a 2D plan (PDF / DXF / image)')} aria-label={t('Import a 2D plan (PDF / DXF / image)')}>
          <Import className="icon" />
          <span>{t('Import plan')}</span>
        </button>
        {s.view === '2d' && (
          <div className="export-wrap export-btn-wrap" ref={exportRef}>
            <button
              className="tbtn ghost"
              data-tip={t('Export the plan as PNG, PDF, DXF or IFC')}
              aria-label={t('Export the plan as PNG, PDF, DXF or IFC')}
              aria-haspopup="menu"
              aria-expanded={exportOpen}
              onClick={() => setExportOpen((o) => !o)}
            >
              <Download className="icon" />
              <span>{t('Export')}</span>
            </button>
            {exportOpen && (
              <div className="export-menu" role="menu">
                <button role="menuitem" onClick={() => runExport('png')}>
                  <FileImage className="icon" /> {t('PNG image')}
                </button>
                <button role="menuitem" onClick={() => runExport('pdf')}>
                  <FileText className="icon" />
                  <span className="exp-what">{t('PDF document')}<small>{t('Plans, line drawings, kitchen, lists')}</small></span>
                  {!isPro && <span className="pro-tag">PRO</span>}
                </button>
                <button role="menuitem" onClick={() => { setExportOpen(false); setDrawing(true); }}>
                  <Ruler className="icon" /> {t('Kitchen drawings')}
                </button>
                <button role="menuitem" onClick={() => runExport('dxf')}>
                  <Ruler className="icon" /> {t('DXF for CAD')}
                  {!isPro && <span className="pro-tag">PRO</span>}
                </button>
                <button role="menuitem" onClick={() => runExport('ifc')}>
                  <Building2 className="icon" /> {t('IFC for BIM')}
                  {!isPro && <span className="pro-tag">PRO</span>}
                </button>
                <button
                  role="menuitem"
                  onClick={() => {
                    setExportOpen(false);
                    onShoppingList();
                  }}
                >
                  <ClipboardList className="icon" /> {t('Shopping list')}
                </button>
              </div>
            )}
          </div>
        )}
        <div className="floor-toolbar-slot">
          <FloorSwitcher variant="toolbar" />
        </div>
        <div className="export-wrap" ref={moreRef}>
          <button
            className="tbtn icon-only"
            data-tip={t('More')}
            aria-label={t('More')}
            aria-haspopup="menu"
            aria-expanded={moreOpen}
            onClick={() => setMoreOpen((o) => !o)}
          >
            <MoreVertical className="icon" />
          </button>
          {moreOpen && (
            <div className="export-menu more-menu" role="menu">
              {accountsAvailable() && (
                <button role="menuitem" onClick={() => { setMoreOpen(false); onAiDesign(); }}>
                  <WandSparkles className="icon" /> {t('AI design assistant')}
                </button>
              )}
              {canPlan && (
                <button role="menuitem" onClick={() => { setMoreOpen(false); onAiPlan(); }}>
                  <Sparkles className="icon" /> {t('Create a plan with AI')}
                </button>
              )}
              <button role="menuitem" onClick={() => { setMoreOpen(false); onSettings(); }}>
                <Settings className="icon" /> {t('Settings')}
              </button>
              <button role="menuitem" onClick={() => { setMoreOpen(false); onHelp(); }}>
                <CircleHelp className="icon" /> {t('Tips & shortcuts')}
              </button>
              <button role="menuitem" onClick={() => { setMoreOpen(false); void openCommunityForum(); }}>
                <MessageCircle className="icon" /> {t('Community & support')}
              </button>
              <button role="menuitem" onClick={() => { setMoreOpen(false); onAbout(); }}>
                <Info className="icon" /> {t('About')}
              </button>
              {canOpenModelStudio ? (
                <button role="menuitem" onClick={() => { setMoreOpen(false); void openModelStudio(); }}>
                  <WandSparkles className="icon" /> Model Studio
                </button>
              ) : null}
              <div className="menu-divider" role="separator" />
              <button role="menuitem" onClick={() => { setMoreOpen(false); openFromFile(); }}>
                <FolderOpen className="icon" /> {t('Open project file')}
              </button>
              <button role="menuitem" onClick={() => { setMoreOpen(false); saveToFile(); }}>
                <Save className="icon" /> {t('Save a copy')}
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="spacer" />

      <div className="toolbar-account">
        {/* Desktop entry point; phones get the canvas chip in App.tsx, where
            it cannot scroll out of the toolbar. */}
        {!isPro && (
          <button className="tbtn toolbar-pro" onClick={() => useProStore.getState().openUpsell()} aria-label={proPrice ? `${t('Unlock Pro')} — ${proPrice}` : t('Unlock Pro')} data-tip={t('Unlock Pro')}>
            <Crown className="icon" /><span>{proPrice ? `Pro · ${proPrice}` : 'Pro'}</span>
          </button>
        )}
        {accountsAvailable() && <button className="tbtn toolbar-ai" onClick={onAiDesign} aria-label={t('AI design assistant')} data-tip={t('AI design assistant')}><WandSparkles className="icon" /><span>AI</span></button>}
        <AccountButton onAiDesign={onAiDesign} />
      </div>

      <div className="view-toggle">
        <button
          className={s.view === '2d' ? 'active' : ''}
          aria-label={t('2D Plan')}
          data-tip={t('2D Plan')}
          onClick={() => {
            const from = s.view;
            s.setView('2d');
            // First exit from 3D on a free install: the Pro wall, once (lib/exit3dWall.ts).
            // Not on the web, where the wall comes when the free 3D time is up.
            if (free3DLimited()) return;
            const pro = useProStore.getState();
            noteLeft3D({
              from,
              isPro: pro.isPro,
              dialogOpen: pro.upsellOpen || usePointsStore.getState().walletOpen || useConfirm.getState().req !== null
                || !!document.querySelector('[aria-modal="true"]'),
              reviewAsked: reviewAskedThisSession(),
            }, () => pro.openUpsell(null, '3d_exit'));
          }}
        >
          <Grid3x3 className="icon" />
          <span>{t('2D Plan')}</span>
        </button>
        <button
          className={s.view === '3d' ? 'active' : ''}
          aria-label={t('3D View')}
          data-tip={t('3D View')}
          onClick={() => {
            // Stash a plan thumbnail while the 2D canvas is still mounted, so a
            // project the user only ever viewed in 3D still gets a preview.
            if (s.view === '2d') capturePlanThumbnail();
            s.setView('3d');
          }}
        >
          <Box className="icon" />
          <span>{t('3D View')}</span>
        </button>
      </div>
    </div>
  );
}
