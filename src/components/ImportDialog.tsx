import { useEffect, useRef, useState } from 'react';
import { Ruler, UploadCloud, Wand2, SlidersHorizontal, Minus, Plus, ScanLine } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useDesign } from '../store/designStore';
import { getActiveId, isEmptyDesign } from '../lib/projects';
import { keepOffSync } from '../lib/heldPlans';
import { useI18n } from '../lib/i18n';
import { renderPlanFile, isHeic, type RenderedPlan } from '../lib/pdfImport';
import { importDxf } from '../lib/dxfImport';
import { pointInPolygon } from '../lib/geometry';
import { autoThreshold } from '../lib/autoTrace';
import { traceWallsManual, traceWallsAuto, MID_SENSITIVITY } from '../lib/wallTrace';
import { planLines, segmentsToPlan, type PlanLine } from '../lib/wallBuilder';
import { toast } from '../lib/ui';
import { scanToPlan } from '../lib/roomScan';
import { roomScanSupported, scanRoom } from '../lib/roomScanNative';
import { trackEvent } from '../lib/events';
import { DWG_CONVERT_ERROR, importFailure, importFileKind, importStep, importWallsFound } from '../lib/importSteps';
import { noteDrawMyself } from '../lib/importDraw';
import { noteImportDone } from '../lib/appReview';
import { holdImportEdits, noteFirstImport } from '../lib/importEdits';
import { noteImportToHold, useWouldHoldImport } from '../lib/keepPlan';
import { KEEP_PLAN_WORDS } from '../lib/keepPlanWords';
import type { HandedPlan } from '../lib/planHandoff';
import { openFirst3DAfterImport, skipFirst3D } from '../lib/first3d';
import { free3DLimited } from './Free3DClock';
import { forgetSeen3D } from './View3DNudge';
import { useImportScaleCheck } from '../lib/importScaleCheck';
import { IMPORT_WIDTH_FT, IMPORT_WIDTH_M, feetFromMetres, initialImportWidthM, metresFromFeet } from '../lib/units';
import { expectImportFile, type ReturnedImport } from '../lib/importReturn';
import { isAndroidApp, isPhoneWallsStep } from '../lib/platform';
import { App } from '@capacitor/app';
import ImportPickPhone from './ImportPickPhone';
import Modal from './Modal';

type Stage = 'pick' | 'raster' | 'dxf' | 'busy';

/** On the web a fresh import shows in 2D with the way to 3D pointed out: 3D
 *  time is limited there, and it starts when they ask for it. */
function viewAfterImport(): '2d' | '3d' {
  if (free3DLimited()) {
    skipFirst3D();
    forgetSeen3D();
    return '2d';
  }
  return openFirst3DAfterImport(useDesign.getState().walls.length) ? '3d' : '2d';
}

/** How long after the file window closed a chosen file may still take to arrive. */
const NO_FILE_WAIT_MS = 2000;

/** Nothing drawn on this floor yet: only then does the canvas frame the picture itself. */
const isBare = (d: { walls: unknown[]; rooms: unknown[]; furniture: unknown[] }) => d.walls.length + d.rooms.length + d.furniture.length === 0;

export default function ImportDialog({ file: chosen, onClose: onLeave, returned }: {
  /** Chosen before this window opened, in the homepage's upload box. */
  file?: HandedPlan;
  /** `kept`: with a plan, or its picture to draw over. */
  onClose: (kept: boolean) => void;
  /** Android closed the app behind the file window: what was chosen there. */
  returned?: ReturnedImport | null;
}) {
  const finished = useRef(false);
  const phone = isAndroidApp();
  // The walls step as phones have it: one button, and a link to draw the walls yourself.
  const phoneWalls = isPhoneWallsStep();
  const onClose = () => onLeave(finished.current);
  // Narrow selection: this dialog only needs defaults + actions, so it must
  // not re-render on every design edit (it used to subscribe to everything).
  const s = useDesign(useShallow((st) => ({
    defaultWallHeight: st.defaultWallHeight,
    defaultWallThickness: st.defaultWallThickness,
    setBackground: st.setBackground,
    updateBackground: st.updateBackground,
    importWalls: st.importWalls,
    detectRoomsFromWalls: st.detectRoomsFromWalls,
    addFloor: st.addFloor,
    requestFit: st.requestFit,
    setView: st.setView,
    units: st.units,
  })));
  // Part 57: the width is shown and set in feet for imperial users; the scale
  // is always worked out from metres.
  const imperial = s.units === 'imperial';
  const widthRange = imperial ? IMPORT_WIDTH_FT : IMPORT_WIDTH_M;
  const t = useI18n();
  const fileRef = useRef<HTMLInputElement>(null);
  const [stage, setStage] = useState<Stage>(returned?.read ? 'busy' : 'pick');
  const [drag, setDrag] = useState(false);
  const [error, setError] = useState<string | null>(() => (chosen === 'lost' ? t('The plan could not be read. Please try again.') : null));
  // Android app: the file window was closed without choosing a file.
  const [noFile, setNoFile] = useState(false);

  // raster (pdf/image) state
  const [rendered, setRendered] = useState<RenderedPlan | null>(null);
  const [realWidthM, setRealWidthM] = useState(() => initialImportWidthM(useDesign.getState().units));
  // True once the user has set the width themselves (12 m / 40 ft is only a placeholder).
  const [widthTyped, setWidthTyped] = useState(false);
  const [autoMode, setAutoMode] = useState(true); // Otsu auto-threshold (default)
  const [sensitivity, setSensitivity] = useState(MID_SENSITIVITY); // manual slider
  const [minLenCm, setMinLenCm] = useState(40);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [traceInfo, setTraceInfo] = useState<string | null>(null);
  // Live preview of what auto-trace will produce.
  const [preview, setPreview] = useState<PlanLine[]>([]);
  const [tracing, setTracing] = useState(false);
  // Multi-page PDF: which page is shown (1-based) and the file to re-render.
  const [planFile, setPlanFile] = useState<File | null>(null);
  const [pageNo, setPageNo] = useState(1);
  const [pageBusy, setPageBusy] = useState(false);

  // dxf state
  const [dxfText, setDxfText] = useState<string | null>(null);
  const [excludeDemolished, setExcludeDemolished] = useState(false);
  const [dxfInfo, setDxfInfo] = useState<{ count: number; unit: number; floors: number; layerAware: boolean; dimensions: number; demolished: number } | null>(null);

  const cmPerPx = rendered ? (realWidthM * 100) / rendered.width : 1;

  // LiDAR room scan: iPhone/iPad Pro in the iOS app only (src/lib/roomScan.ts).
  const [canScan, setCanScan] = useState(false);
  useEffect(() => {
    let live = true;
    void roomScanSupported().then((ok) => { if (live) setCanScan(ok); });
    return () => { live = false; };
  }, []);

  // Effective binarization threshold: Otsu when in auto mode, else the slider.
  const effThreshold =
    rendered && autoMode ? autoThreshold(rendered.imageData) : sensitivity;

  // Recompute the live wall preview whenever inputs change. Auto mode may
  // retry across a threshold ladder when Otsu's first pick finds nothing.
  //
  // Debounced: a trace is 0.2-1.5s of straight-line main-thread work on a
  // desktop and several seconds on a phone, and these inputs include a text
  // field — running it per keystroke froze the dialog hard enough to look like
  // the import had hung.
  useEffect(() => {
    if (stage !== 'raster' || !rendered) return;
    setTracing(true);
    const id = setTimeout(() => {
      const segs = autoMode
        ? traceWallsAuto(rendered.imageData, { minLength: minLenCm / cmPerPx })
        : traceWallsManual(rendered.imageData, sensitivity, minLenCm / cmPerPx);
      const lines = planLines(segmentsToPlan(segs, cmPerPx, { x: 0, y: 0 }, {
        height: s.defaultWallHeight,
        thickness: s.defaultWallThickness,
      }), cmPerPx);
      setPreview(lines);
      wallsSeen.current = lines.filter((l) => l.kind === 'wall').length;
      // With no wall the Trace button stays off, so this is where such an import ends.
      importStep(lines.some((l) => l.kind === 'wall') ? 'walls_found' : 'fail:no_walls');
      setTraceInfo(null);
      setTracing(false);
    }, 260);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, rendered, autoMode, effThreshold, minLenCm, realWidthM]);

  const count = (kind: PlanLine['kind']) => preview.filter((l) => l.kind === kind).length;

  const HEIC_MESSAGE = t('iPhone photo format: save it as JPG and try again.');

  /** The Android app names the way on in every language; a library's own words go to the log only. */
  const phoneError = (file: File, err: unknown): string => {
    const name = err instanceof Error ? err.name : '';
    if (name === 'PasswordException') return t('This PDF has a password. Try a screenshot of the plan instead.');
    if (name === DWG_CONVERT_ERROR) return (err as Error).message;
    if (isHeic(file)) return t('This photo is in HEIC format. Take a screenshot of it and choose that.');
    return t("We couldn't read this file. Try a PDF, a JPG or PNG photo, or a DXF or DWG file.");
  };

  // Show another page of a multi-page PDF. The background and the preview both
  // come from the new render, so scale (cm/px) is recomputed from its width.
  const changePage = async (next: number) => {
    if (!planFile || !rendered?.pageCount || pageBusy) return;
    const n = Math.min(Math.max(1, next), rendered.pageCount);
    if (n === pageNo) return;
    setPageBusy(true);
    try {
      const r = await renderPlanFile(planFile, n);
      setPageNo(n);
      setPreview([]);
      wallsSeen.current = null;
      setRendered(r);
      s.setBackground({
        src: r.src,
        imgWidth: r.width,
        imgHeight: r.height,
        x: 0,
        y: 0,
        scale: (realWidthM * 100) / r.width,
        rotation: 0,
        opacity: 0.5,
      });
    } catch (err) {
      console.error(err);
      setTraceInfo(t('Could not read that file.'));
    } finally {
      setPageBusy(false);
    }
  };

  const sampleRequest = useRef<AbortController | null>(null);
  /** The plan being imported is our sample PDF, not the visitor's own file. */
  const isSample = useRef(false);
  useEffect(() => () => sampleRequest.current?.abort(), []);
  // Whatever changes the plan while this dialog is open is the import's doing.
  useEffect(() => holdImportEdits(), []);
  /** Keeping this plan will need Pro (lib/keepPlan.ts; always false while that is off). Said before the import. */
  const keepNeedsPro = useWouldHoldImport(useDesign.getState());
  useEffect(() => {
    const id = getActiveId();
    return keepNeedsPro && id ? keepOffSync(id) : undefined;
  }, [keepNeedsPro]);
  /** isSample, for what is on screen: our sample is never held, so the line is not about it. */
  const [sampleShown, setSampleShown] = useState(false);

  /** The window is gone while a file is still being read: what follows was not seen. */
  const closed = useRef(false);
  /** Does a step still count? The Android app counts it either way, as it always has (its counts run on). */
  const seen = () => phone || !closed.current;
  /** The walls found in this file, as last shown. null: not looked yet. */
  const wallsSeen = useRef<number | null>(null);
  const handleFile = async (file: File, sample?: AbortSignal) => {
    isSample.current = sample !== undefined;
    setSampleShown(isSample.current);
    setError(null);
    setNoFile(false);
    wallsSeen.current = null;
    importStep(sample ? 'sample' : `file:${importFileKind(file)}`);
    const isDxf = /\.dxf$/i.test(file.name);
    const isDwg = /\.dwg$/i.test(file.name);
    try {
      if (isDxf || isDwg) {
        let text: string;
        if (isDwg) {
          // DWG is a proprietary binary format — convert to DXF in the browser
          // via LibreDWG (WASM, ~lazy-loaded only here) and reuse the whole DXF
          // pipeline below unchanged.
          setStage('busy');
          const { LibreDwg } = await import('@mlightcad/libredwg-web');
          const lib = await LibreDwg.create();
          const dxfBytes = lib.dwg_write_dxf(await file.arrayBuffer());
          if (!dxfBytes) throw Object.assign(new Error(t('Could not convert this DWG file. Try exporting it as DXF from your CAD app.')), { name: DWG_CONVERT_ERROR });
          text = new TextDecoder('utf-8').decode(dxfBytes);
        } else {
          text = await file.text();
        }
        setDxfText(text);
        const res = importDxf(text, {
          wallHeight: s.defaultWallHeight,
          wallThickness: s.defaultWallThickness,
        });
        setDxfInfo({
          count: res.walls.length,
          unit: res.unitScale,
          floors: res.storeys.filter((st) => st.walls.length > 0).length,
          layerAware: res.layerAware,
          dimensions: res.kindCounts.dimension ?? 0,
          demolished: res.demolishedCount,
        });
        setStage('dxf');
        wallsSeen.current = res.walls.length;
        if (seen()) importStep('preview:cad');
        if (seen()) importStep(res.walls.length > 0 ? 'walls_found' : 'fail:no_walls');
      } else {
        // HEIC is not refused up front: Safari can decode it. Where decoding fails,
        // the catch below names the format (EXEC cycle 77).
        setStage('busy');
        const r = await renderPlanFile(file, 1);
        if (sample?.aborted) return;
        if (sample) setRealWidthM(12);
        setPlanFile(file);
        setWidthTyped(false);
        setPageNo(1);
        setRendered(r);
        // Default placement & calibration.
        s.setBackground({
          src: r.src,
          imgWidth: r.width,
          imgHeight: r.height,
          x: 0,
          y: 0,
          scale: (12 * 100) / r.width,
          rotation: 0,
          opacity: 0.5,
        });
        setStage('raster');
        if (seen()) importStep('preview:plan');
      }
    } catch (err) {
      console.error(err);
      if (seen()) importStep(sample ? 'fail:sample' : importFailure(file, err));
      // HEIC failures are counted on their own: HEIC conversion is built in only if
      // they reach 10% of import attempts over 28 days (EXEC cycle 77).
      trackEvent('import_result', isHeic(file) ? 'fail_heic' : 'fail');
      setError(
        phone ? phoneError(file, err) : isHeic(file)
          ? HEIC_MESSAGE
          : err instanceof Error
            ? err.message
            : t('Could not read that file.'),
      );
      setStage('pick');
    }
  };

  const trySample = async () => {
    const request = new AbortController();
    sampleRequest.current = request;
    setStage('busy');
    try {
      const response = await fetch('./sample-floor-plan.pdf', { signal: request.signal });
      if (!response.ok) throw new Error();
      const file = new File([await response.blob()], 'sample-floor-plan.pdf', { type: 'application/pdf' });
      if (!request.signal.aborted) await handleFile(file, request.signal);
    } catch {
      if (request.signal.aborted) return;
      importStep('fail:sample');
      setError(t('Could not open that home. Check your connection and try again.'));
      setStage('pick');
    }
  };

  const onPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = ''; // choosing the same file again must count as a choice
    stopWaiting();
    if (f) handleFile(f);
  };

  /** The browser's own file window. It says `cancel` when it is closed without a file. */
  const chooseFile = () => {
    const input = fileRef.current;
    if (!input) return;
    importStep('file_window');
    input.oncancel = () => { if (!input.files?.length) importStep('no_file'); };
    input.click();
  };

  // Coming back from Android's file window without a file. Newer web views say so
  // with a `cancel` event; for the others, no file soon after the app is in front again.
  const waiting = useRef<(() => void) | null>(null);
  const stopWaiting = () => { waiting.current?.(); waiting.current = null; };
  useEffect(() => () => waiting.current?.(), []);
  const chooseOnPhone = () => {
    const input = fileRef.current;
    if (!input) return;
    stopWaiting();
    setError(null);
    setNoFile(false);
    importStep('file_window');
    expectImportFile(getActiveId());
    let timer = 0;
    const none = () => { stopWaiting(); setNoFile(true); importStep('no_file'); };
    const away = () => { window.clearTimeout(timer); timer = 0; };
    const front = () => {
      if (document.visibilityState !== 'visible') { away(); return; }
      if (!timer) timer = window.setTimeout(none, NO_FILE_WAIT_MS);
    };
    input.addEventListener('cancel', none);
    document.addEventListener('visibilitychange', front);
    // Android's own word for it, for web views that report neither.
    const app = App.addListener('appStateChange', ({ isActive }) => (isActive ? front() : away()));
    app.catch(() => { /* the listeners above remain */ });
    window.addEventListener('blur', away);
    window.addEventListener('focus', front);
    waiting.current = () => {
      window.clearTimeout(timer);
      input.removeEventListener('cancel', none);
      document.removeEventListener('visibilitychange', front);
      app.then((listener) => listener.remove()).catch(() => { /* never added */ });
      window.removeEventListener('blur', away);
      window.removeEventListener('focus', front);
    };
    input.click();
  };

  // The window's own start, once: a new import, or the one Android interrupted.
  const started = useRef(false);
  useEffect(() => { closed.current = false; return () => { closed.current = true; }; }, []);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (!returned) { importStep('open'); return; }
    if (!returned.read) { importStep('back:no_file'); setNoFile(true); return; }
    void returned.read().then((file) => {
      if (closed.current) return;
      importStep(file ? 'back:file' : 'back:lost');
      if (file) { void handleFile(file); return; }
      setError(t("We couldn't read this file. Try a PDF, a JPG or PNG photo, or a DXF or DWG file."));
      setStage('pick');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Closed without a plan, by whatever way: Cancel, the backdrop or the phone's back button.
  const stageNow = useRef(stage);
  stageNow.current = stage;
  useEffect(() => () => {
    if (!finished.current) importStep(`left:${stageNow.current}`);
    if (wallsSeen.current !== null) importWallsFound(wallsSeen.current);
  }, []);
  const taken = useRef(false);
  useEffect(() => {
    if (!chosen || chosen === 'lost' || taken.current) return;
    taken.current = true;
    void handleFile(chosen);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as the window opens
  }, [chosen]);

  const recalibrate = () => {
    if (rendered) s.updateBackground({ scale: cmPerPx });
  };

  // A photo whose scale came from the typed width: Canvas2D offers the
  // second-length check once the plan is on the canvas (lib/importScaleCheck.ts).
  const offerScaleCheck = () => {
    const bg = useDesign.getState().background;
    if (planFile && bg) useImportScaleCheck.getState().noteImport(planFile, widthTyped, bg.src);
  };

  const runTrace = (replace: boolean) => {
    if (!rendered) return;
    importStep('trace');
    recalibrate();
    const segs = autoMode
      ? traceWallsAuto(rendered.imageData, { minLength: minLenCm / cmPerPx })
      : traceWallsManual(rendered.imageData, sensitivity, minLenCm / cmPerPx);
    // With the doors and windows the tracer found as breaks in a wall: the
    // wall is drawn through, so its room closes, and the way in stays open.
    const { walls, openings } = segmentsToPlan(segs, cmPerPx, { x: 0, y: 0 }, {
      height: s.defaultWallHeight,
      thickness: s.defaultWallThickness,
    });
    if (walls.length === 0) {
      setShowAdvanced(true);
      setTraceInfo(t('No walls detected — try turning off Auto and lowering Min length, or raise Sensitivity.'));
      trackEvent('import_result', 'fail');
      return;
    }
    s.importWalls(walls, replace, openings);
    s.detectRoomsFromWalls(); // auto-create floors from the traced walls
    s.requestFit();
    s.setView(viewAfterImport());
    trackEvent('import_result', 'ok');
    importStep('result'); finished.current = true; noteDrawMyself(false);
    noteFirstImport(isSample.current);
    noteImportToHold(keepNeedsPro, isSample.current);
    noteImportDone();
    offerScaleCheck();
    onClose();
  };

  const startScan = async () => {
    setError(null);
    setStage('busy');
    try {
      const scan = await scanRoom();
      if (!scan) {
        setStage('pick');
        return;
      }
      const plan = scanToPlan(scan, { thickness: s.defaultWallThickness });
      if (plan.walls.length === 0) {
        setError(t('The scan found no walls. Scan again slowly, pointing at every wall.'));
        setStage('pick');
        trackEvent('import_result', 'fail');
        return;
      }
      // Like a traced plan, a scanned room replaces the walls on this floor.
      s.importWalls(plan.walls, true, plan.openings);
      s.detectRoomsFromWalls();
      s.requestFit();
      s.setView(viewAfterImport());
      trackEvent('import_result', 'ok');
      importStep('result'); finished.current = true; noteDrawMyself(false);
      noteFirstImport(isSample.current);
      noteImportToHold(keepNeedsPro, isSample.current);
      noteImportDone();
      toast.success(t('Room scanned'));
      onClose();
    } catch (err) {
      console.error(err);
      setError(t('The scan did not work. Please try again.'));
      setStage('pick');
      trackEvent('import_result', 'fail');
    }
  };

  const importDxfWalls = () => {
    if (!dxfText) return;
    importStep('trace');
    const res = importDxf(dxfText, {
      wallHeight: s.defaultWallHeight,
      wallThickness: s.defaultWallThickness,
      excludeDemolished,
    });
    // A CAD file names its storeys on the layers ("0._ _1_", "1._ _2_", ...),
    // and architects lay them out side by side in model space. Import each one
    // onto its own floor so the building stacks the way it is built.
    const storeys = res.storeys.filter((st) => st.walls.length > 0);
    storeys.forEach((st, i) => {
      if (i > 0) s.addFloor();
      // A CAD file is a whole plan, so it replaces what was on the floor
      // rather than leaving the old rooms and furniture standing beside it.
      s.importWalls(st.walls, true, st.openings, true);
      s.detectRoomsFromWalls(); // auto-create rooms from the imported walls
      // Carry the plan's own room names across: a label sitting inside a room
      // names it. "Living" and "Room" on two lines read top to bottom. A room
      // holding more than a few words is carrying notes, not a name.
      for (const room of useDesign.getState().rooms) {
        if (!room.auto) continue;
        const inside = st.labels
          .filter((l) => pointInPolygon(l.at, room.points))
          .sort((p, q) => p.at.y - q.at.y || p.at.x - q.at.x);
        if (inside.length === 0 || inside.length > 3) continue;
        useDesign.getState().updateRoom(room.id, { name: inside.map((l) => l.text).join(' ').slice(0, 40) });
      }
    });
    if (storeys.length > 1) {
      toast.success(`${t('Imported')} ${storeys.length} ${t('floors')}`);
    }
    s.requestFit();
    s.setView(viewAfterImport());
    trackEvent('import_result', 'ok');
    importStep('result'); finished.current = true; noteDrawMyself(false);
    noteFirstImport(isSample.current);
    noteImportToHold(keepNeedsPro, isSample.current);
    noteImportDone();
    onClose();
  };

  return (
    // `open` is hardcoded true: this dialog stays behind `{showImport && …}` in
    // App.tsx because it is lazy()-loaded to keep pdfjs and dxf-parser out of
    // the initial bundle. Keeping it permanently mounted just to animate its
    // exit would defeat that split, so it animates in but not out.
    <Modal open onClose={onClose} labelledBy="import-title">
      <>
        <div className="modal-head" id="import-title">
          <Ruler className="icon" /> {t('Import a 2D plan')}
        </div>
        <div className="modal-body">
          {stage === 'pick' && (
            <>
              {phone ? (
                <ImportPickPhone
                  onChoose={chooseOnPhone}
                  noFile={noFile}
                  error={error}
                  onSample={isEmptyDesign(useDesign.getState()) ? () => void trySample() : undefined}
                />
              ) : (<>
              <div
                className={`dropzone ${drag ? 'drag' : ''}`}
                onClick={chooseFile}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDrag(true);
                }}
                onDragLeave={() => setDrag(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDrag(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) handleFile(f);
                }}
              >
                <UploadCloud className="big" />
                <p>
                  <strong>{t('Drop a file here')}</strong> {t('or click to browse')}
                </p>
                <p className="muted">
                  {t('PDF & images → traced over with auto wall detection.')}<br />
                  {t('DXF / DWG (CAD) → walls imported automatically as real geometry.')}
                </p>
              </div>
              {/* Right here, not last: on a small phone it was below the edge. */}
              {error && <p style={{ color: 'var(--danger)', marginTop: 12 }}>{error}</p>}
              {keepNeedsPro && (
                <p className="keep-line"><b>{t(KEEP_PLAN_WORDS.importTitle)}</b> {t(KEEP_PLAN_WORDS.importText)} <small>{t(KEEP_PLAN_WORDS.importOwn)}</small></p>
              )}
              {isEmptyDesign(useDesign.getState()) && (
                <button className="btn" style={{ width: '100%', marginTop: 12 }} onClick={() => void trySample()}>
                  {t('Try a sample PDF')} · 12 m
                </button>
              )}
              {canScan && (
                <div style={{ marginTop: 12 }}>
                  <button className="btn primary" style={{ width: '100%' }} onClick={() => void startScan()}>
                    <ScanLine className="icon" /> {t('Scan a room with LiDAR')}
                  </button>
                  <p className="muted" style={{ marginTop: 6 }}>
                    {t('Walk slowly around the room: walls, doors and windows are measured for you.')}
                  </p>
                </div>
              )}
              </>)}
              <input
                ref={fileRef}
                type="file"
                // Android's file picker greys out anything whose type it cannot
                // match, and it has no type for .dxf or .dwg, so a CAD file
                // could be seen there but not chosen. No filter on Android.
                accept={/android/i.test(navigator.userAgent) ? undefined : '.pdf,.dxf,.dwg,image/*'}
                style={{ display: 'none' }}
                onChange={onPick}
              />
            </>
          )}

          {stage === 'busy' && (
            <div style={{ textAlign: 'center', padding: 30 }}>
              <span className="spin" /> <span className="muted">{t('Rendering plan…')}</span>
            </div>
          )}

          {stage === 'raster' && rendered && (
            <>
              {/* Preview with detected walls overlaid so the result is visible
                  before committing — the trace re-runs live as inputs change. */}
              {rendered.pageCount && rendered.pageCount > 1 && (
                <div className="ai-plan-row" style={{ marginBottom: 8 }}>
                  <span>{t('Page')} {pageNo}/{rendered.pageCount}</span>
                  <div className="ai-stepper">
                    <button
                      className="btn"
                      aria-label={t('Previous page')}
                      disabled={pageNo <= 1 || pageBusy}
                      onClick={() => changePage(pageNo - 1)}
                    >
                      <Minus className="icon" />
                    </button>
                    <button
                      className="btn"
                      aria-label={t('Next page')}
                      disabled={pageNo >= rendered.pageCount || pageBusy}
                      onClick={() => changePage(pageNo + 1)}
                    >
                      <Plus className="icon" />
                    </button>
                  </div>
                </div>
              )}
              <div className="trace-preview">
                <img className="preview-img" src={rendered.src} alt={t('plan preview')} />
                <svg
                  className="trace-overlay"
                  viewBox={`0 0 ${rendered.width} ${rendered.height}`}
                  preserveAspectRatio="xMidYMid meet"
                >
                  {preview.map((l, i) => (
                    <line
                      key={i}
                      className={`trace-${l.kind}`}
                      x1={l.x1}
                      y1={l.y1}
                      x2={l.x2}
                      y2={l.y2}
                      // Openings a little wider than their wall, and never a hairline:
                      // the picture is a few hundred pixels wide on a phone.
                      strokeWidth={Math.max(rendered.width / (l.kind === 'wall' ? 400 : 110), l.width)}
                    />
                  ))}
                </svg>
              </div>
              <div className="trace-status">
                <Wand2 className="icon" style={{ color: 'var(--brand)' }} />
                {tracing ? (
                  <span>{t('Reading the plan…')}</span>
                ) : count('wall') > 0 ? (
                  <span>
                    <strong>{count('wall')}</strong> {t('walls detected — ready to trace.')}
                    {count('door') + count('window') > 0 && (
                      <span className="trace-legend">
                        <i className="trace-key door" />{t('Doors')} <strong>{count('door')}</strong>
                        <i className="trace-key window" />{t('Windows')} <strong>{count('window')}</strong>
                      </span>
                    )}
                  </span>
                ) : (
                  <span>{t('No walls found yet — adjust the options below.')}</span>
                )}
              </div>

              <div className="field">
                <label>{t('Real-world width of the plan:')} <span className="field-val">{imperial ? `${feetFromMetres(realWidthM)} ft` : `${realWidthM} m`}</span></label>
                <input
                  type="range"
                  min={widthRange.min}
                  max={widthRange.max}
                  step={widthRange.step}
                  value={imperial ? feetFromMetres(realWidthM) : realWidthM}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setRealWidthM(imperial ? metresFromFeet(v) : v);
                    setWidthTyped(true);
                  }}
                  onMouseUp={recalibrate}
                />
                <p className="muted">{t('Sets the scale so dimensions come out correct')} (~{imperial ? `${(cmPerPx / 2.54).toFixed(2)} in/px` : `${cmPerPx.toFixed(1)} cm/px`}).</p>
              </div>

              <label className="auto-row">
                <input type="checkbox" checked={autoMode} onChange={(e) => setAutoMode(e.target.checked)} />
                <span><strong>{t('Auto sensitivity')}</strong> — {t('pick the best threshold automatically')}{autoMode ? ` (${effThreshold})` : ''}</span>
              </label>

              <button className="link-btn" onClick={() => setShowAdvanced((v) => !v)}>
                <SlidersHorizontal className="icon" style={{ width: 14, height: 14 }} />
                {showAdvanced ? t('Hide manual options') : t('Adjust manually')}
              </button>

              {showAdvanced && (
                <>
                  {/* Always there: moving it takes over from auto. */}
                  <div className="field">
                    <label>{t('Detection sensitivity:')} <span className="field-val">{autoMode ? t('Auto') : sensitivity}</span></label>
                    <input
                      type="range"
                      min={80}
                      max={220}
                      step={5}
                      value={sensitivity}
                      onChange={(e) => {
                        setSensitivity(Number(e.target.value));
                        setAutoMode(false);
                      }}
                    />
                  </div>
                  <div className="field">
                    <label>{t('Min wall length:')} <span className="field-val">{minLenCm} cm</span></label>
                    <input
                      type="range"
                      min={15}
                      max={150}
                      step={5}
                      value={minLenCm}
                      onChange={(e) => setMinLenCm(Number(e.target.value))}
                    />
                  </div>
                </>
              )}
              {traceInfo && <p style={{ color: 'var(--accent-2)' }}>{traceInfo}</p>}
            </>
          )}

          {stage === 'dxf' && dxfInfo && (
            <div>
              <p className="muted">
                {t('Parsed the DXF and found')} <strong style={{ color: 'var(--text)' }}>{dxfInfo.count}</strong>{' '}
                {t('wall segments.')}
              </p>
              <p className="muted">
                {t('Estimated unit scale:')} <strong style={{ color: 'var(--text)' }}>{dxfInfo.unit} cm</strong>{' '}
                {t('per drawing unit (auto-detected). Walls will be created as editable geometry.')}
              </p>
              {dxfInfo.layerAware && (
                <p className="muted">
                  {t('Layers recognised — using the wall layers only.')}
                  {dxfInfo.dimensions > 0 && ` ${t('Skipped')} ${dxfInfo.dimensions} ${t('dimension lines.')}`}
                </p>
              )}
              {dxfInfo.demolished > 0 && (
                <label className="auto-row" style={{ marginTop: 8 }}>
                  <input
                    type="checkbox"
                    checked={excludeDemolished}
                    onChange={(e) => setExcludeDemolished(e.target.checked)}
                  />
                  <span>
                    {t('Leave out the')} {dxfInfo.demolished}{' '}
                    {t('lines on demolition layers (shows the proposed state).')}
                  </span>
                </label>
              )}
              {dxfInfo.floors > 1 && (
                <p className="muted">
                  <strong style={{ color: 'var(--text)' }}>{dxfInfo.floors}</strong>{' '}
                  {t('storeys found — they will be stacked as separate floors.')}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Again right above the button that imports, outside the part that scrolls. */}
        {keepNeedsPro && !sampleShown && (stage === 'raster' || stage === 'dxf') && (
          <p className="keep-line is-foot"><b>{t(KEEP_PLAN_WORDS.importTitle)}</b> {t(KEEP_PLAN_WORDS.importText)}</p>
        )}

        {/* import-foot: below 600 px the actions go full width and Cancel becomes a text link (index.css). */}
        <div className={`modal-foot import-foot${phoneWalls && stage === 'raster' ? ' phone-walls' : ''}`}>
          <button className="btn import-cancel" onClick={onClose}>
            {t('Cancel')}
          </button>
          {stage === 'raster' && (
            <>
              {/* Phones: a text link that cannot be taken for the tracing itself; 8 of 29 people in the
                  Android app and 5 of 23 on the website took "Use as tracing background" first
                  (28 and 31 Dec 2026). It does the same thing. */}
              <button
                className={phoneWalls ? 'import-draw-self' : 'btn'}
                onClick={() => { finished.current = true; importStep('background'); noteDrawMyself(true); recalibrate(); offerScaleCheck(); if (phoneWalls && isBare(useDesign.getState())) s.requestFit(); onClose(); }}
              >
                {phoneWalls ? t('Draw the walls myself') : t('Use as tracing background')}
              </button>
              <button className="btn primary" onClick={() => runTrace(true)} disabled={count('wall') === 0}>
                {count('wall') > 0 ? t('Trace {n} walls').replace('{n}', String(count('wall'))) : t('Auto-trace walls')}
              </button>
            </>
          )}
          {stage === 'dxf' && (
            <button className="btn primary" onClick={importDxfWalls} disabled={!dxfInfo?.count}>
              {t('Import {n} walls').replace('{n}', String(dxfInfo?.count ?? 0))}
            </button>
          )}
        </div>
      </>
    </Modal>
  );
}
