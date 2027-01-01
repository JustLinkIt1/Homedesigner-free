// Export the 2D plan as a PNG image or a titled PDF plan pack.
// The framed PNG is produced by Canvas2D via the `planCapture` bridge; the PDF
// gets one auto-oriented A4 page PER STOREY (title block, true scale bar,
// floor area) plus a summary page with a per-room area schedule, the total
// living area and a doors & windows schedule.
import { planCapture, type PlanShot } from './renderBridge';
import { saveImage, saveText } from './native';
import { notePositiveMoment } from './appReview';
import { slugify as slug, APP_NAME } from './appInfo';
import { applyWatermark } from './watermark';
import { withWorkLegend } from './workLegend';
import { usePaper } from '../components/Editor2D/useCanvasColors';
import { hasWork, shownFloors, workLengths, WORK_VIEWS, type WorkView } from './wallWork';
import { useProStore } from '../store/proStore';
import { useDesign } from '../store/designStore';
import { formatArea, formatLength, type Units } from './units';
import { buildFloorSchedules, buildOpeningSchedule } from './planSchedule';
import { buildBom } from './bom';
import { kitchenSheets, drawSheet, type Sheet } from './kitchenSheets';
import { kitchenFaces } from './kitchenDrawing';
import { isKitchenUnit } from './kitchenUnits';
import { isolateRoom } from './roomPlanner';
import { pointInPolygon } from './geometry';
import type { FloorGeom } from '../types';
import { buildDxf } from './dxfExport';
import type { buildIfc as BuildIfc } from './ifcExport';
import { t, useLang } from './i18n';

/** Capture the current design as a framed PNG data URL (null if empty). */
export function capturePlanDataUrl(): string | null {
  return planCapture.current?.()?.url ?? null;
}

/** Save the framed plan as a PNG (web download / Android share). */
export async function exportPlanPNG(projectName: string): Promise<boolean> {
  usePaper.setState({ on: true });
  await nextFrames(2);
  let url: string | null;
  try { url = capturePlanDataUrl(); } finally { usePaper.setState({ on: false }); }
  if (!url) return false;
  const st = useDesign.getState();
  if (st.workView === 'all' && hasWork(st.walls)) url = await withWorkLegend(url);
  if (!useProStore.getState().isPro) url = await applyWatermark(url);
  if (await saveImage(url, `${slug(projectName)}-plan.png`)) notePositiveMoment();
  return true;
}

// jsPDF's built-in Helvetica only encodes cp1252, so translated PDF text is
// limited to locales that fit it; the rest keep the English labels (mojibake
// would be worse). UI strings are unaffected.
const CP1252_LANGS = new Set(['en', 'fr', 'es', 'de', 'it', 'pt', 'nl']);
const tp = (en: string): string => (CP1252_LANGS.has(useLang.getState().lang) ? t(en) : en);

const nextFrames = (n: number) =>
  new Promise<void>((resolve) => {
    const step = (k: number) => (k <= 0 ? resolve() : requestAnimationFrame(() => step(k - 1)));
    step(n);
  });

async function decode(url: string): Promise<HTMLImageElement> {
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('image decode failed'));
    img.src = url;
  });
  return img;
}

/** Re-encode over white as JPEG for a compact PDF (jsPDF stores PNG huge). */
function toJpeg(img: HTMLImageElement): { data: string; format: 'PNG' | 'JPEG' } {
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const cctx = canvas.getContext('2d');
  if (!cctx) return { data: img.src, format: 'PNG' };
  cctx.fillStyle = '#ffffff';
  cctx.fillRect(0, 0, canvas.width, canvas.height);
  cctx.drawImage(img, 0, 0);
  return { data: canvas.toDataURL('image/jpeg', 0.92), format: 'JPEG' };
}

/** Largest "round" bar length whose printed width stays modest. */
function pickScaleBarCm(ptPerCm: number): number {
  const candidates = [1000, 500, 300, 200, 100, 50];
  for (const cm of candidates) if (cm * ptPerCm <= 150) return cm;
  return 50;
}

// Layout constants shared by the floor pages (pt).
const MARGIN = 36;
const TITLE_H = 30;
const FOOT_H = 30; // scale-bar row + dated footer

interface JsPdf {
  addPage: (format: string, orientation: 'landscape' | 'portrait') => void;
  addImage: (data: string, format: string, x: number, y: number, w: number, h: number) => void;
  line: (x1: number, y1: number, x2: number, y2: number) => void;
  text: (txt: string, x: number, y: number, opts?: { align?: 'right' | 'center' }) => void;
  setFontSize: (n: number) => void;
  setTextColor: (n: number) => void;
  setDrawColor: (n: number) => void;
  setFont: (name: string, style: 'normal' | 'bold') => void;
  internal: { pageSize: { getWidth: () => number; getHeight: () => number } };
  output: (kind: 'datauristring') => string;
}

function drawFloorPage(
  pdf: JsPdf,
  shot: { name: string; img: HTMLImageElement; pxPerCm: number; areaCm2: number },
  projectName: string,
  pageLabel: string,
  units: Units,
  date: string,
) {
  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const availW = pageW - MARGIN * 2;
  const availH = pageH - MARGIN * 2 - TITLE_H - FOOT_H;
  const scale = Math.min(availW / shot.img.width, availH / shot.img.height);
  const w = shot.img.width * scale;
  const h = shot.img.height * scale;
  const x = (pageW - w) / 2;
  const y = MARGIN + TITLE_H + (availH - h) / 2;

  // Title block: project left; floor + page right; rule.
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(16);
  pdf.setTextColor(20);
  pdf.text(projectName || 'Home plan', MARGIN, MARGIN + 14);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10);
  pdf.setTextColor(120);
  pdf.text(pageLabel, pageW - MARGIN, MARGIN + 14, { align: 'right' });
  pdf.setDrawColor(200);
  pdf.line(MARGIN, MARGIN + TITLE_H - 6, pageW - MARGIN, MARGIN + TITLE_H - 6);

  const { data, format } = toJpeg(shot.img);
  pdf.addImage(data, format, x, y, w, h);

  // Scale bar (true paper scale) bottom-left + floor area bottom-right.
  const ptPerCm = scale * shot.pxPerCm;
  const barCm = pickScaleBarCm(ptPerCm);
  const barW = barCm * ptPerCm;
  const barY = pageH - MARGIN - 10;
  pdf.setDrawColor(60);
  pdf.line(MARGIN, barY, MARGIN + barW, barY);
  pdf.line(MARGIN, barY - 4, MARGIN, barY + 4);
  pdf.line(MARGIN + barW, barY - 4, MARGIN + barW, barY + 4);
  pdf.setFontSize(9);
  pdf.setTextColor(60);
  pdf.text(formatLength(barCm, units), MARGIN + barW + 6, barY + 3);
  // Paper ratio, e.g. "≈ 1:75" (1 pt of paper is 2.54/72 cm).
  const ratio = Math.round(1 / ptPerCm / (2.54 / 72) / 5) * 5;
  if (ratio >= 5) pdf.text(`~ 1:${ratio}`, MARGIN, barY - 8);
  if (shot.areaCm2 > 0) {
    pdf.text(
      `${tp('Floor area')}: ${formatArea(shot.areaCm2, units)}`,
      pageW - MARGIN,
      barY + 3,
      { align: 'right' },
    );
  }

  pdf.setFontSize(9);
  pdf.setTextColor(150);
  pdf.text(`${APP_NAME} · ${date}`, pageW - MARGIN, pageH - MARGIN + 24, { align: 'right' });
}

/** Table writer for the summary page: handles pagination + column layout. */
class SummaryWriter {
  y = MARGIN + TITLE_H;
  constructor(
    private pdf: JsPdf,
    private title: string,
  ) {}
  private ensure(rowH: number) {
    const pageH = this.pdf.internal.pageSize.getHeight();
    if (this.y + rowH <= pageH - MARGIN) return;
    this.pdf.addPage('a4', 'portrait');
    this.y = MARGIN;
  }
  head() {
    const pageW = this.pdf.internal.pageSize.getWidth();
    this.pdf.setFont('helvetica', 'bold');
    this.pdf.setFontSize(16);
    this.pdf.setTextColor(20);
    this.pdf.text(this.title, MARGIN, MARGIN + 14);
    this.pdf.setDrawColor(200);
    this.pdf.line(MARGIN, MARGIN + TITLE_H - 6, pageW - MARGIN, MARGIN + TITLE_H - 6);
  }
  section(label: string) {
    this.ensure(40);
    this.y += 20;
    this.pdf.setFont('helvetica', 'bold');
    this.pdf.setFontSize(12);
    this.pdf.setTextColor(20);
    this.pdf.text(label, MARGIN, this.y);
    this.y += 6;
  }
  /** Three columns: name (left), size (middle), value (right). */
  row(name: string, size: string, value: string, opts?: { bold?: boolean; rule?: boolean }) {
    this.ensure(16);
    const pageW = this.pdf.internal.pageSize.getWidth();
    this.y += 15;
    if (opts?.rule) {
      this.pdf.setDrawColor(225);
      this.pdf.line(MARGIN, this.y - 10, pageW - MARGIN, this.y - 10);
    }
    this.pdf.setFont('helvetica', opts?.bold ? 'bold' : 'normal');
    this.pdf.setFontSize(10);
    this.pdf.setTextColor(opts?.bold ? 20 : 60);
    this.pdf.text(name, MARGIN, this.y);
    if (size) this.pdf.text(size, pageW - MARGIN - 110, this.y, { align: 'right' });
    this.pdf.text(value, pageW - MARGIN, this.y, { align: 'right' });
  }
}

/** The drawings of every kitchen in the home: top view and the front of each wall with units. */
function homeKitchens(floors: { id: string; name: string }[], geom: Record<string, FloorGeom>, units: Units): Sheet[] {
  return floors.flatMap((f) => {
    const g = geom[f.id];
    if (!g) return [];
    return g.rooms
      .filter((r) => g.furniture.some((i) => isKitchenUnit(i.type) && pointInPolygon(i.position, r.points)))
      .flatMap((r) => kitchenSheets(kitchenFaces(isolateRoom(r, g)), units, `${tp(f.name)}    /    ${tp(r.name)}`));
  });
}

/**
 * Save the plan as a PDF plan pack — one titled A4 page per storey (plan
 * image, true scale bar, floor area), the same storeys as line drawings, the
 * kitchen drawings and a summary page (room schedule with
 * areas, total living area, doors & windows). Floors are captured by
 * switching the active storey through the store and rasterising each via
 * planCapture; the original storey is restored afterwards. Returns the page
 * count (0 = nothing to export).
 */
export async function exportPlanPDF(projectName: string): Promise<number> {
  const st = useDesign.getState();
  const floors = [...st.floors].sort((a, b) => a.elevation - b.elevation);
  const original = st.activeFloorId;
  const units = st.units;
  // The lists are of the home as it will be: without what comes out.
  const later = shownFloors(st.floorGeom, 'after'), view = st.workView;
  const textures = st.showTextures, measures = st.showDimensions;
  const schedules = buildFloorSchedules(st.floors, later);
  const openings = buildOpeningSchedule(st.floors, later);
  const areaByFloor = new Map(schedules.map((s) => [s.floorName, s.totalArea]));

  usePaper.setState({ on: true });
  await nextFrames(2);
  const shots: { name: string; title: string; img: HTMLImageElement; pxPerCm: number; areaCm2: number }[] = [];
  try {
    for (const f of floors) {
      if (useDesign.getState().activeFloorId !== f.id) {
        st.setActiveFloor(f.id);
        await nextFrames(3); // let Konva draw the newly active storey
      }
      // A storey with marked walls gets three pages: with the marks, before and after.
      const renovated = hasWork(st.floorGeom[f.id]?.walls);
      const pagesOf: (WorkView | null)[] = renovated ? WORK_VIEWS.map((v) => v.id) : [null];
      for (const page of pagesOf) {
        const want = page ?? 'all';
        if (useDesign.getState().workView !== want) {
          useDesign.setState({ workView: want });
          await nextFrames(3);
        }
        const shot: PlanShot | null = planCapture.current?.() ?? null;
        if (shot) {
          shots.push({
            name: f.name,
            title: page ? `${tp(f.name)}  ·  ${tp(page === 'all' ? 'Renovation' : page === 'before' ? 'Before' : 'After')}` : tp(f.name),
            img: await decode(page ? await withWorkLegend(shot.url, page !== 'all') : shot.url),
            pxPerCm: shot.pxPerCm,
            areaCm2: areaByFloor.get(f.name) ?? 0,
          });
        }
      }
    }
    // The same storeys once more as line drawings, always with their measurements.
    // After the coloured pages: the textures would have to load again in between.
    if (textures) {
      useDesign.setState({ showTextures: false, showDimensions: true });
      for (const f of floors) {
        if (useDesign.getState().activeFloorId !== f.id) st.setActiveFloor(f.id);
        if (useDesign.getState().workView !== 'all') useDesign.setState({ workView: 'all' });
        await nextFrames(4);
        const shot = planCapture.current?.(true) ?? null;
        if (shot) {
          shots.push({
            name: f.name,
            title: `${tp(f.name)}  ·  ${tp('Line drawing')}`,
            img: await decode(hasWork(st.floorGeom[f.id]?.walls) ? await withWorkLegend(shot.url) : shot.url),
            pxPerCm: shot.pxPerCm,
            areaCm2: areaByFloor.get(f.name) ?? 0,
          });
        }
      }
    }
  } finally {
    usePaper.setState({ on: false });
    useDesign.setState({ workView: view, showTextures: textures, showDimensions: measures });
    if (useDesign.getState().activeFloorId !== original) {
      st.setActiveFloor(original);
    }
  }
  if (shots.length === 0) return 0;

  const { jsPDF } = await import('jspdf');
  const date = new Date().toLocaleDateString();
  const orient = (img: HTMLImageElement): 'landscape' | 'portrait' =>
    img.width >= img.height ? 'landscape' : 'portrait';
  const pdf = new jsPDF({ orientation: orient(shots[0].img), unit: 'pt', format: 'a4' }) as unknown as JsPdf;

  const kitchens = homeKitchens(floors, later, units);
  const pages = shots.length + kitchens.length + 1;
  shots.forEach((shot, i) => {
    if (i > 0) pdf.addPage('a4', orient(shot.img));
    const pageLabel = `${shot.title}  ·  ${i + 1} / ${pages}`;
    drawFloorPage(pdf, shot, projectName, pageLabel, units, date);
  });
  for (const sheet of kitchens) {
    pdf.addPage('a4', 'landscape');
    drawSheet(pdf as unknown as Parameters<typeof drawSheet>[0], sheet);
  }
  // The kitchen drawings leave their own line style behind.
  (pdf as unknown as Parameters<typeof drawSheet>[0]).setLineWidth(0.57).setLineDashPattern([], 0);

  // Summary page: room schedule per storey, total living area, openings.
  pdf.addPage('a4', 'portrait');
  const sum = new SummaryWriter(pdf, `${projectName || 'Home plan'} — ${tp('Summary')}`);
  sum.head();
  const dims = (w: number, d: number) => `${formatLength(w, units)} × ${formatLength(d, units)}`;
  let living = 0;
  for (const floor of schedules) {
    if (floor.rooms.length === 0) continue;
    living += floor.totalArea;
    sum.section(tp(floor.floorName));
    for (const r of floor.rooms) {
      sum.row(tp(r.name), dims(r.width, r.depth), formatArea(r.area, units), { rule: true });
    }
    if (floor.wallLength > 0) {
      sum.row(tp('Wall length'), '', formatLength(floor.wallLength, units), { rule: true });
    }
    sum.row(tp('Floor total'), '', formatArea(floor.totalArea, units), { bold: true, rule: true });
  }
  if (living > 0) {
    sum.section('');
    sum.row(tp('Total living area'), '', formatArea(living, units), { bold: true });
  }
  const work = workLengths(st.floorGeom);
  if (work.remove + work.new > 0) {
    sum.section(tp('Renovation'));
    if (work.remove > 0) sum.row(tp('Walls that come out'), '', formatLength(work.remove, units), { rule: true });
    if (work.new > 0) sum.row(tp('New walls'), '', formatLength(work.new, units), { rule: true });
  }
  if (openings.length > 0) {
    sum.section(tp('Doors & windows'));
    for (const o of openings) {
      sum.row(`${o.tag}  ${tp(o.label)}`, dims(o.width, o.height), `× ${o.count}`, { rule: true });
    }
  }
  // Furniture shopping list — same aggregation as the in-app panel.
  const bom = buildBom(st.floors, st.floorGeom);
  if (bom.length > 0) {
    sum.section(tp('Shopping list'));
    for (const b of bom) {
      sum.row(tp(b.name), dims(b.width, b.depth), `× ${b.count}`, { rule: true });
    }
  }
  {
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.setTextColor(150);
    pdf.text(`${APP_NAME} · ${date}`, pageW - MARGIN, pageH - MARGIN + 24, { align: 'right' });
  }

  // Route through the same save path as images (web download / Android share).
  const dataUri = pdf.output('datauristring');
  if (await saveImage(dataUri, `${slug(projectName)}-plan.pdf`)) notePositiveMoment();
  return pages;
}

/**
 * Save the design as a layered DXF CAD drawing — one set of AIA-style layers
 * per storey, walls drawn as faces with the openings cut out, and furniture as
 * wireframe plan symbols. Returns false when there is nothing to export.
 */
export async function exportPlanDXF(projectName: string): Promise<boolean> {
  const s = useDesign.getState();
  const geom: Parameters<typeof buildDxf>[0]['geom'] = {};
  let anything = false;
  for (const f of s.floors) {
    const g = s.floorGeom[f.id];
    if (!g) continue;
    if (g.walls.length || g.rooms.length || g.furniture.length) anything = true;
    geom[f.id] = { walls: g.walls, rooms: g.rooms, furniture: g.furniture, openings: g.openings };
  }
  if (!anything) return false;
  const dxf = buildDxf({ projectName, floors: s.floors, geom });
  if (await saveText(dxf, `${slug(projectName)}.dxf`, 'application/dxf')) notePositiveMoment();
  return true;
}

/**
 * Save the design as an IFC4 building model: storeys, walls with their doors
 * and windows cut in, and a space per indoor room. Returns false when there is
 * nothing to export.
 */
export async function exportPlanIFC(projectName: string): Promise<boolean> {
  const s = useDesign.getState();
  const geom: Parameters<typeof BuildIfc>[0]['geom'] = {};
  let anything = false;
  for (const f of s.floors) {
    const g = s.floorGeom[f.id];
    if (!g) continue;
    if (g.walls.length || g.rooms.length) anything = true;
    geom[f.id] = { walls: g.walls, rooms: g.rooms, openings: g.openings, furniture: g.furniture };
  }
  if (!anything) return false;
  // Loaded on the first export: it brings the 3D engine with it (stair holes, roofs).
  const { buildIfc } = await import('./ifcExport');
  const ifc = buildIfc({ projectName, floors: s.floors, geom });
  if (await saveText(ifc, `${slug(projectName)}.ifc`, 'application/x-step')) notePositiveMoment();
  return true;
}
