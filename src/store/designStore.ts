import { create } from 'zustand';
import type { WallAngleLock } from '../lib/snapping';
import { shapeFromPoints } from '../lib/shapeOutline';
import type {
  BackgroundPlan,
  CustomTexture,
  FloorGeom,
  FloorInfo,
  FurnitureItem,
  Opening,
  Point,
  Roof,
  FacadeStyle,
  Room,
  Selection,
  ToolMode,
  ViewMode,
  Wall,
  WallFaceRange,
} from '../types';
import { uid, dist, boundsOf, rotatePoint } from '../lib/geometry';
import { exteriorFaces } from '../lib/exteriorFaces';
import { withFaceFinish } from '../lib/wallFaces';
import { paintRoomFace } from '../lib/roomPlanner';
import { copyOffset } from '../lib/furnitureSnap';
import { chairsAround, isDiningTable, seatsAt } from '../lib/seating';
import { restyleHome } from '../lib/restyle';
import { carryAlong, swapPiece } from '../lib/swap';
import { CATALOG_BY_TYPE, DEFAULT_WALL_THICKNESS } from '../data/furnitureCatalog';
import { findKitchenCorner, kitchenRunUnits, kitchenUpperUnits, type CornerSpot } from '../lib/kitchenRun';
import { applyFrontColorToAll, applyHandlesToAll, applyWorktopToAll, swapUnit } from '../lib/kitchenUnits';
import { splitPolygonBySegment } from '../lib/roomSplit';
import { ROOM_STYLE_BY_ID } from '../data/roomStyles';
import { detectRooms, roomMatches, looseWallEnds, closeSmallGaps } from '../lib/roomDetection';
import { syncAutoRooms } from '../lib/autoRooms';
import { hasWork, type WallWork, type WorkView } from '../lib/wallWork';
import { structuralWalls, FENCE_HEIGHTS, DEFAULT_FENCE_STYLE, HALF_WALL_HEIGHT } from '../lib/fence';
import { DEFAULT_ROOF, normalizeRoofs, roofFloorId, roofOf } from '../lib/roof';
import { SAMPLE_BY_ID, SAMPLES } from '../data/samples';
import { toast } from '../lib/ui';
import { posed } from '../lib/motion';
import { t } from '../lib/i18n';
import * as haptics from '../lib/haptics';
import { recordRecent } from '../lib/recent';
import { useProStore } from './proStore';
import { sampleContentKey } from '../lib/sampleContent';
import * as projects from '../lib/projects';
import { heldFromSync } from '../lib/heldPlans';
import { notePathStep } from '../lib/path';
import { backgroundOriginals, originalKeyFor, type StoredOriginal } from '../lib/backgroundOriginals';
import { warpImageDataUrl } from '../lib/homography';
import { deviceDefaultUnits, type Units } from '../lib/units';

/**
 * The serializable part of the design (what we save / load / undo).
 *
 * Multi-floor model: the top-level walls/rooms/furniture/openings/background
 * always mirror the ACTIVE floor, so every component can keep reading them
 * directly. `floorGeom` holds the geometry for every storey (including the
 * active one, kept in sync by `commit`); `floors` is the ordered storey list.
 */
/** The geometry of a single storey plus the project name (no floor metadata). */
export interface GeomSnapshot {
  walls: Wall[];
  rooms: Room[];
  furniture: FurnitureItem[];
  openings: Opening[];
  background: BackgroundPlan | null;
  projectName: string;
}

export interface DesignSnapshot extends GeomSnapshot {
  floors: FloorInfo[];
  floorGeom: Record<string, FloorGeom>;
  activeFloorId: string;
}

/** A snapshot that may or may not yet carry multi-floor metadata. */
export type MaybeFloored = GeomSnapshot & Partial<Pick<DesignSnapshot, 'floors' | 'floorGeom' | 'activeFloorId'>>;

const STOREY_HEIGHT = 282; // default storey-to-storey rise in cm (wall + slab)

const emptyGeom = (): FloorGeom => ({
  walls: [],
  rooms: [],
  furniture: [],
  openings: [],
  background: null,
});

const geomOf = (s: DesignSnapshot): FloorGeom => ({
  walls: s.walls,
  rooms: s.rooms,
  furniture: s.furniture,
  openings: s.openings,
  background: s.background,
});

// Module-level furniture clipboard (copy/paste across the app).
let clipboard: FurnitureItem[] = [];

type HomeSnapshot = Pick<DesignSnapshot, 'floors' | 'floorGeom' | 'activeFloorId'>;
/** `styleTry.id` when it is the AI bar's change that is on trial. */
export const AI_TRY = 'ai';

interface DesignState extends DesignSnapshot {
  // View / interaction state (not part of undo history).
  tool: ToolMode;
  view: ViewMode;
  selection: Selection;
  zoom: number; // px per cm
  pan: Point; // px offset
  showGrid: boolean;
  /** 2D: floor textures and furniture photos. Off gives a plain line drawing. */
  showTextures: boolean;
  /** 2D: show (and snap to) the walls of the floor directly below the active
   *  one. Persisted setting, default on. View-only: never touches floor data. */
  showFloorBelow: boolean;
  gridSize: number; // cm
  /** How hard wall drawing straightens as you draw. Persisted setting. */
  wallAngleLock: WallAngleLock;
  showDimensions: boolean; // 2D: architectural dimension annotations
  dollhouse: boolean; // 3D: fade walls between camera and interior
  /** 3D: lift the storeys (and the roof) apart so every floor shows at once.
   *  View state only: never saved into the project or the undo history. */
  exploded: boolean;
  /** Counts up when the AI bar changes the number of lamps in the 3D view (Scene3D viewOf). */
  lampView: number;
  walkMode: boolean; // 3D: first-person walk-through mode
  /** Renovation: every wall with its marks, or the home before or after the work. Not saved. */
  workView: WorkView;
  setWorkView: (v: WorkView) => void;
  /** What a tap with the "Mark walls" tool makes of a wall. Not saved. */
  workBrush: WallWork | 'keep';
  setWorkBrush: (b: WallWork | 'keep') => void;
  markWall: (id: string, as: WallWork | 'keep') => void;
  /** Lock objects: selection still works but nothing can be dragged/moved, so
   *  the view can be navigated without accidentally shifting furniture. */
  moveLock: boolean;
  /** Move-floor picking: 'base' = waiting for the point to move from; a Point = base
   *  picked, waiting for where it should land; null = off. Not saved. */
  floorMovePick: null | 'base' | Point;
  sunTime: number; // 3D: time of day 0..24 driving sun angle/colour (renders)
  lightsOn: boolean; // 3D: artificial (lamp/LED) fixtures emit light
  street: boolean; // 3D: road, pavement, path, drive and fence in front of the house
  defaultWallHeight: number;
  defaultWallThickness: number;
  pendingFurnitureType: string | null;
  fitRequest: number; // bump to ask the 2D canvas to frame the design
  selectedIds: string[]; // multi-selected furniture ids
  /** Touch "Select more": each tapped piece joins or leaves the selection
   *  until Done. Shift does the same with a mouse. Not saved. */
  multiPick: boolean;
  savedTick: number; // bumped after each autosave (for the "Saved" cue)
  units: Units; // display units (metric/imperial); not part of undo history

  // history
  _past: DesignSnapshot[];
  _future: DesignSnapshot[];

  // actions
  setTool: (t: ToolMode) => void;
  setView: (v: ViewMode) => void;
  setZoom: (z: number) => void;
  setPan: (p: Point) => void;
  setViewport: (p: Point, z: number) => void;
  setShowGrid: (b: boolean) => void;
  setShowTextures: (b: boolean) => void;
  setShowFloorBelow: (b: boolean) => void;
  setWallAngleLock: (m: WallAngleLock) => void;
  setShowDimensions: (b: boolean) => void;
  setUnits: (u: Units) => void;
  setDollhouse: (b: boolean) => void;
  setExploded: (b: boolean) => void;
  setWalkMode: (b: boolean) => void;
  setMoveLock: (b: boolean) => void;
  setSunTime: (t: number) => void;
  setLightsOn: (b: boolean) => void;
  setStreet: (b: boolean) => void;
  requestFit: () => void;
  select: (sel: Selection) => void;
  clearSelection: () => void;
  setPendingFurniture: (type: string | null) => void;

  addWall: (start: Point, end: Point, kind?: 'wall' | 'half' | 'fence') => string;
  updateWall: (id: string, patch: Partial<Wall>) => void;
  /** Join every wall end that stops just short of another wall (see
   *  `looseWallEnds`) and floor the rooms that closes. Returns how many ends moved. */
  closeWallGaps: () => number;
  addRoom: (points: Point[]) => string;
  /** Create an enclosed room and its structural walls as one undo step. */
  addRoomWithWalls: (points: Point[]) => void;
  updateRoom: (id: string, patch: Partial<Room>) => void;
  /** All inside walls of a room in one colour or covering, with `styleId` its floor too. */
  finishRoom: (id: string, paint: string | { color: string; texture?: Room['texture'] }, styleId?: string) => void;
  /** Apply AI room-name suggestions in one undoable edit. Unknown ids are ignored. */
  renameRooms: (names: { id: string; name: string }[]) => void;
  addFurniture: (
    type: string,
    position: Point,
    placement?: Partial<Pick<FurnitureItem, 'rotation' | 'elevation'>>,
  ) => string;
  /** Turn drawn corner points into a user shape (a Block with that outline),
   *  select it and return its id; null when the points make no shape. */
  addShape: (points: Point[]) => string | null;
  /** Whether the kitchen-run tool also tiles wall cabinets above the base run. */
  kitchenUppers: boolean;
  setKitchenUppers: (v: boolean) => void;
  /** Tile a run of base cabinets from a→b (the kitchen-run tool). One undo step.
   *  Adds wall cabinets above when `kitchenUppers` is on. */
  addKitchenRun: (a: Point, b: Point) => void;
  /** Place the L-shaped corner unit a kitchen run prompt offered. */
  addKitchenCorner: (spot: CornerSpot) => void;
  /** Change a placed kitchen unit's type in place (cabinet↔appliance, within
   *  its base/tall/wall family), keeping its slot, facing, colour and worktop
   *  so the run stays aligned. See `swapUnit`. */
  swapFurnitureType: (id: string, newType: string) => void;
  /** Other models in the place of these pieces, as one step to undo. `again`:
   *  instead of the swap just made, so trying five sofas stays one step. */
  swapFurniture: (ids: string[], type: string, again?: boolean) => void;
  /** A look being tried on (data/homeStyles.ts). The saved home stays `base`
   *  until it is kept; `keeps`: any other change keeps it, else it goes back. */
  styleTry: { id: string; base: DesignSnapshot; keeps: boolean } | null;
  /** Shows the whole home in a style, always from the home as it was before the first try. */
  tryHomeStyle: (styleId: string, keeps: boolean) => void;
  /** Keeps the look as one step to undo, or puts the home back. */
  endHomeStyle: (keep: boolean) => void;
  /** Ends a try by the rule every other change follows (with Pro the style stays), and hands
   *  back the design as it may leave the app: in a project file, for one. */
  settledDesign: () => DesignSnapshot;
  /** Whole-kitchen finishes for the current floor, each one undo step: the
   *  worktop material, the front colour, and bar handles / handleless. */
  applyKitchenWorktop: (materialId: string) => void;
  applyKitchenColor: (color: string) => void;
  applyKitchenHandles: (handles: 'bar' | 'none') => void;
  /** Wall tiles and splashbacks, on one wall or several, as one step to undo. */
  setWallPanels: (changes: { id: string; panels: Wall['panels'] }[]) => void;
  updateFurniture: (id: string, patch: Partial<FurnitureItem>) => void;
  /** Moves a piece's own parts (lib/motion): a screen up, a sofa into a bed. */
  setPose: (id: string, pose: number) => void;
  /** Sets this many chairs around a table, in place of the ones there. Returns how many found a place. */
  setChairs: (tableId: string, count: number) => number;
  /** `type` is a catalog key (door, double_door, sliding_door, window, french_window…). */
  addOpening: (wallId: string, offset: number, type: string) => string;
  updateOpening: (id: string, patch: Partial<Opening>) => void;
  deleteSelected: () => void;
  deleteById: (kind: Selection['kind'], id: string | null) => void;

  // multi-select + clipboard + arrange
  setSelectedIds: (ids: string[]) => void;
  toggleSelected: (id: string) => void;
  setMultiPick: (on: boolean) => void;
  moveFurnitureGroup: (ids: string[], dx: number, dy: number) => void;
  alignSelected: (edge: 'left' | 'hcenter' | 'right' | 'top' | 'vmiddle' | 'bottom') => void;
  distributeSelected: (axis: 'h' | 'v') => void;
  /** Apply a coordinated style (wall paint + flooring) to one room or 'all'. */
  applyRoomStyle: (roomId: string | 'all', styleId: string, includeOutdoor?: boolean) => void;
  /** Finish every outward-facing wall face at once (exterior cladding). */
  applyExteriorFinish: (color: string, texture?: CustomTexture) => number;
  duplicateSelection: () => void;
  copySelection: () => void;
  paste: (at?: Point) => void;
  bringToFront: (id: string) => void;
  sendToBack: (id: string) => void;
  setProjectName: (name: string) => void;

  /** Uniformly scale the whole drawing's plan geometry (for calibration). */
  scaleDesign: (factor: number) => void;
  rotateDesign: (deg: number) => void;
  /** Shift everything on the ACTIVE floor (walls, rooms, openings, furniture,
   *  traced image) by dx/dy cm, e.g. to line an imported storey up with the one below. */
  moveFloor: (dx: number, dy: number) => void;
  setFloorMovePick: (v: null | 'base' | Point) => void;
  setGridSize: (cm: number) => void;
  /** Move every wall endpoint at `from` to `to` (a shared corner moves together). */
  moveCorner: (from: Point, to: Point, tol?: number) => void;

  // multi-floor (storeys)
  setActiveFloor: (id: string) => void;
  addFloor: () => void;
  cloneFloor: (direction: 'above' | 'below') => void;
  removeFloor: (id: string) => void;
  renameFloor: (id: string, name: string) => void;
  /** Show or hide a storey in 3D. The floor being edited always shows. */
  setFloorHidden: (id: string, hidden: boolean) => void;
  /** Add/adjust the roof (patch merges onto the current or default roof), or
   *  pass null to remove it. Always applies to the top storey. */
  setRoof: (patch: Partial<Roof> | null) => void;
  /** Trim on the outside walls of every storey, or null for plain walls. */
  setFacade: (style: FacadeStyle | null) => void;

  /** `clearFloor` also empties this floor of rooms and furniture: a whole new
   *  plan has arrived, and the old one's sofa does not belong in it. */
  importWalls: (walls: Wall[], replace?: boolean, openings?: Opening[], clearFloor?: boolean) => void;
  detectRoomsFromWalls: () => number;
  /** Square room of `sizeCm` per side, walls + detected room, as one undo step. */
  addStarterRoom: (sizeCm?: number) => void;
  setBackground: (bg: BackgroundPlan | null) => void;
  updateBackground: (patch: Partial<BackgroundPlan>) => void;
  /** Straighten (perspective-correct) the active floor's background: warp the
   *  quad `corners` (TL, TR, BR, BL, in the px of `straightenSource()`'s
   *  image) to a widthCm x lengthCm rectangle and replace the background
   *  (undoable). The first straighten keeps the original in IndexedDB; a
   *  re-straighten warps that original again, not the warped image. Resolves
   *  false when there is no background or it changed meanwhile; rejects only
   *  when the warp itself fails (degenerate corners, image won't load). */
  straightenBackground: (opts: { corners: [Point, Point, Point, Point]; widthCm: number; lengthCm: number }) => Promise<boolean>;
  /** Put the un-straightened original back (undoable). False when there is
   *  none. Never rejects. */
  unstraightenBackground: () => Promise<boolean>;
  /** True only if the background has `straighten` AND its original is still in
   *  IndexedDB. Never rejects. */
  canUnstraighten: () => Promise<boolean>;
  /** The image `straightenBackground` corners refer to: the kept original if
   *  there is one, else the current background. Null without a background. */
  straightenSource: () => Promise<{ src: string; imgWidth: number; imgHeight: number; corners?: [Point, Point, Point, Point] } | null>;

  newProject: () => void;
  loadSample: (sampleId?: string) => void;
  loadSnapshot: (s: MaybeFloored) => void;
  /** Replace the active storey's walls, rooms, openings and furniture in one undo step (the AI chat's edits). */
  applyPlanEdit: (geom: Pick<GeomSnapshot, 'walls' | 'rooms' | 'openings' | 'furniture'>) => void;
  /** The AI bar's edit: storeys, their plans and the one on screen, as one undo step. */
  applyHomeEdit: (home: HomeSnapshot) => void;
  /** The same, only to look at: the saved home stays as it was until endHomeStyle(true). For what Pro is needed to keep. */
  tryHomeEdit: (home: HomeSnapshot, keeps: boolean) => void;
  /** Show the active storey as given, with no undo step and no save: one frame of the AI bar's change animation. */
  previewGeom: (geom: PlayedGeom) => void;
  /** Where the change that is being played ends, while it is not there yet: what is on screen is a
   * picture on the way, never the plan. Everything that reads the plan to save it goes through
   * settlePreview first. */
  playing: PlayedGeom | null;
  startPlaying: (goal: PlayedGeom) => void;
  settlePreview: () => void;
  /** The same for the furniture alone. */
  previewFurniture: (furniture: FurnitureItem[]) => void;

  undo: () => void;
  redo: () => void;
  canUndo: () => boolean;
  canRedo: () => boolean;
}

const SETTINGS_KEY = 'homedesigner.settings.v1';

/** Load persisted display settings (units, lighting) from their own key — kept
 *  out of the undo snapshot so changing them never pollutes history. */
const loadSettings = (): { units: Units; sunTime: number; lightsOn: boolean; street: boolean; wallAngleLock: WallAngleLock; showGrid: boolean; showTextures: boolean; moveLock: boolean; showFloorBelow: boolean; gridSize: number } => {
  const def = { units: 'metric' as Units, sunTime: 15, lightsOn: true, street: true, wallAngleLock: '45' as WallAngleLock, showGrid: true, showTextures: true, moveLock: false, showFloorBelow: true, gridSize: 25 };
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) {
      const s = JSON.parse(raw);
      return {
        units: s.units === 'imperial' ? 'imperial' : 'metric',
        sunTime: typeof s.sunTime === 'number' ? Math.min(24, Math.max(0, s.sunTime)) : def.sunTime,
        lightsOn: typeof s.lightsOn === 'boolean' ? s.lightsOn : def.lightsOn,
        street: typeof s.street === 'boolean' ? s.street : def.street,
        // Anything unrecognised falls back to the historical 45° assist, so a
        // corrupt or older settings blob never leaves drawing unassisted.
        wallAngleLock: s.wallAngleLock === 'off' || s.wallAngleLock === '90' ? s.wallAngleLock : def.wallAngleLock,
        // B4 (IFC customer, 28 Nov): grid and lock used to reset every session.
        showGrid: typeof s.showGrid === 'boolean' ? s.showGrid : def.showGrid,
        // Off draws the 2D plan as a plain line drawing (no floor textures or photos).
        showTextures: typeof s.showTextures === 'boolean' ? s.showTextures : def.showTextures,
        moveLock: typeof s.moveLock === 'boolean' ? s.moveLock : def.moveLock,
        gridSize: typeof s.gridSize === 'number' && s.gridSize >= 1 && s.gridSize <= 500 ? s.gridSize : def.gridSize,
        // 1.22.59: the floor below is shown/snappable in 2D unless switched off.
        showFloorBelow: typeof s.showFloorBelow === 'boolean' ? s.showFloorBelow : def.showFloorBelow,
      };
    }
    // Part 57: a brand-new install starts in the device's units (imperial in
    // the US) and saves that at once, so it is decided exactly once. Anything
    // that already has data keeps today's metric default.
    if (isFirstRun()) {
      const first = { ...def, units: deviceDefaultUnits() };
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(first));
      return first;
    }
  } catch {
    /* ignore corrupt storage */
  }
  return def;
};

/** Keys any earlier session would have left behind (settings, projects, the
 *  language choice, the one-time intro). None of them → first run. */
const PRIOR_RUN_KEYS = [
  'homedesigner.projects.index.v1',
  'homedesigner.project.v1',
  'homedesigner.activeProject.v1',
  'homedesigner.projects.deleted.v1',
  'homedesigner.lang.v1',
  'hd-intro-first-played', // written until 29 Dec 2026, when the first-open video went
];
const isFirstRun = (): boolean => {
  if (PRIOR_RUN_KEYS.some((k) => localStorage.getItem(k) !== null)) return false;
  for (let i = 0; i < localStorage.length; i++) {
    if (localStorage.key(i)?.startsWith('homedesigner.project.')) return false;
  }
  return true;
};

/** Merge-write a settings patch so each setter keeps the others' values. */
const persistSettings = (patch: Partial<{ units: Units; sunTime: number; lightsOn: boolean; street: boolean; wallAngleLock: WallAngleLock; showGrid: boolean; showTextures: boolean; moveLock: boolean; showFloorBelow: boolean; gridSize: number }>) => {
  try {
    const cur = loadSettings();
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...cur, ...patch }));
  } catch {
    /* storage may be full / unavailable */
  }
};

const emptySnapshot = (): DesignSnapshot => {
  const id = uid();
  return {
    walls: [],
    rooms: [],
    furniture: [],
    openings: [],
    background: null,
    projectName: 'Untitled home',
    floors: [{ id, name: 'Ground floor', elevation: 0 }],
    floorGeom: { [id]: emptyGeom() },
    activeFloorId: id,
  };
};

const snapshotOf = (s: DesignState): DesignSnapshot => ({
  walls: s.walls,
  rooms: s.rooms,
  furniture: s.furniture,
  openings: s.openings,
  background: s.background,
  projectName: s.projectName,
  floors: s.floors,
  floorGeom: s.floorGeom,
  activeFloorId: s.activeFloorId,
});

/** Migrate legacy openings whose offset was an absolute cm value (> 1) to the
 *  new 0..1 fraction along their wall. New saves are already fractions. */
const fixOpenings = (g: FloorGeom): FloorGeom => {
  if (!g.openings.some((o) => o.offset > 1)) return g;
  return {
    ...g,
    openings: g.openings.map((o) => {
      if (o.offset <= 1) return o;
      const w = g.walls.find((x) => x.id === o.wallId);
      const len = w ? Math.hypot(w.end.x - w.start.x, w.end.y - w.start.y) : 0;
      return len > 0 ? { ...o, offset: Math.max(0, Math.min(1, o.offset / len)) } : o;
    }),
  };
};

/** Migrate only the exact original defaults of the first Studio publications.
 * User-resized objects are deliberately left alone. The corrected dimensions
 * preserve each audited GLB's bounding-box proportions in world axes. */
const fixFurnitureAxes = (g: FloorGeom): FloorGeom => {
  const replacement = (item: FurnitureItem): Pick<FurnitureItem, 'width' | 'depth' | 'height'> | null => {
    const is = (width: number, depth: number, height: number) =>
      item.width === width && item.depth === depth && item.height === height;
    if (item.type === 'wallmounttv' && (is(10, 210, 150) || is(210, 10, 150) || is(200, 10, 100))) {
      return { width: 200, depth: 17, height: 97 };
    }
    if (item.type === 'tv_media_unit' && is(210, 48, 145)) return { width: 210, depth: 58, height: 148 };
    if (item.type === 'dining6seatchairs' && is(185, 100, 90)) return { width: 185, depth: 140, height: 84 };
    if (item.type === 'diningtable' && is(185, 120, 90)) return { width: 185, depth: 152, height: 69 };
    // Repair the short-lived oversized override defaults from the proportion
    // audit. Overrides must stay inside their long-established catalogue slots.
    if (item.type === 'dining_chair' && is(58, 58, 90)) return { width: 45, depth: 50, height: 90 };
    if (item.type === 'wooden_dining_chair' && is(61, 62, 95)) return { width: 45, depth: 50, height: 95 };
    if (item.type === 'tv_stand' && is(130, 18, 91)) return { width: 130, depth: 12, height: 75 };
    if (item.type === 'bbq' && is(120, 56, 110)) return { width: 70, depth: 60, height: 110 };
    return null;
  };
  if (!g.furniture.some((item) => replacement(item))) return g;
  return {
    ...g,
    furniture: g.furniture.map((item) => {
      const next = replacement(item);
      return next ? { ...item, ...next } : item;
    }),
  };
};

/** What a played change draws frame by frame. */
export type PlayedGeom = Pick<GeomSnapshot, 'walls' | 'rooms' | 'openings' | 'furniture'>;

/** Fill in multi-floor fields for saves that predate storeys + fix openings. */
const withFloors = (snap: MaybeFloored): DesignSnapshot => {
  let result: DesignSnapshot;
  if (snap.floors && snap.floors.length && snap.activeFloorId && snap.floorGeom?.[snap.activeFloorId]) {
    const active = snap.floorGeom[snap.activeFloorId];
    // Trust the stored floors; make the top-level mirror the active storey.
    result = {
      ...snap,
      ...active,
      projectName: snap.projectName,
      floors: snap.floors,
      floorGeom: snap.floorGeom,
      activeFloorId: snap.activeFloorId,
    };
  } else {
    const id = uid();
    result = {
      ...snap,
      floors: [{ id, name: 'Ground floor', elevation: 0 }],
      floorGeom: { [id]: { walls: snap.walls, rooms: snap.rooms, furniture: snap.furniture, openings: snap.openings, background: snap.background } },
      activeFloorId: id,
    };
  }
  const floorGeom: Record<string, FloorGeom> = {};
  for (const fid in result.floorGeom) floorGeom[fid] = fixFurnitureAxes(fixOpenings(result.floorGeom[fid]));
  const active = floorGeom[result.activeFloorId];
  return {
    ...result,
    floors: normalizeRoofs(result.floors),
    floorGeom,
    openings: active ? active.openings : result.openings,
    furniture: active ? active.furniture : result.furniture,
  };
};

const loadInitial = (): DesignSnapshot => {
  try {
    const raw = projects.loadActive();
    if (raw) return withFloors({ ...emptySnapshot(), ...(raw as Partial<DesignSnapshot>) });
  } catch {
    /* ignore corrupt storage */
  }
  return emptySnapshot();
};

// Autosave failures used to be swallowed silently — a full/blocked storage
// meant quietly losing work. Warn the user (throttled: persist runs on every
// edit, one toast per minute is plenty).
let lastPersistWarning = 0;
const writeSnap = (snap: DesignSnapshot, id?: string) => {
  const result = projects.saveActive(snap, id);
  // A bundled sample opens free; its first saved edit makes it the user's own
  // project (decision 22 Nov). A free user who already has one sees the
  // project wall once; the edit is kept either way.
  if (result === 'saved') {
    const pid = id ?? projects.getActiveId();
    if (pid && projects.isSample(pid) && projects.noteSampleSave(pid, sampleContentKey(snap))) {
      const pro = useProStore.getState();
      // An import into a template says what it needs itself (lib/keepPlan.ts, off by default).
      if (!pro.isPro && !heldFromSync(pid)) {
        const own = projects.countOwnProjects();
        if (own > 1) pro.openUpsell('projects', 'projects:sample');
        // 1.23.10 (the Boss, 15 Dec: "be honest"): the sample just became the one
        // free project. Say so once, plainly, when it happens.
        else if (own === 1) toast.notice(t('This is now your free project.'));
      }
    }
  }
  if (result === 'deleted') {
    toast.error('This project was deleted in another tab and can no longer be saved.');
    return;
  }
  if (result === 'failed') {
    const now = Date.now();
    if (now - lastPersistWarning > 60_000) {
      lastPersistWarning = now;
      toast.error("Couldn't autosave — device storage is full. Export your project to keep a copy.");
    }
  }
};

// Coalesce autosaves. Writing the whole project JSON to localStorage
// synchronously on every edit commit stalled the Android WebView main thread
// during furniture drags / rapid edits. Debounce to the trailing edge, bind each
// queued write to the project it was captured for, and flush on background/close
// so nothing is ever lost.
let pendingPersist: { snap: DesignSnapshot; id: string; at: number } | null = null;
let persistTimer: ReturnType<typeof setTimeout> | null = null;
const flushPersist = () => {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  if (!pendingPersist) return;
  const { snap, id, at } = pendingPersist;
  pendingPersist = null;
  writeSnap(snap, projects.movedTo(id, at));
};
projects.projectHooks.beforeMove = flushPersist;
/** Off on the design chat page (src/chat): what is drawn there must never be
 * written over the visitor's own project. */
export const projectSaving = { on: true };
const persist = (snap: DesignSnapshot) => {
  if (!projectSaving.on) return;
  const id = projects.getActiveId();
  if (!id) {
    // First save ever mints the project — do it now so it exists immediately.
    writeSnap(snap);
    return;
  }
  // Queuing a different project than the one already pending? Write that one out
  // first so its edits can't be lost or land under the new id.
  if (pendingPersist && pendingPersist.id !== id) flushPersist();
  pendingPersist = { snap, id, at: Date.now() };
  if (!persistTimer) persistTimer = setTimeout(flushPersist, 600);
};
if (typeof window !== 'undefined') {
  const flush = () => flushPersist();
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
  });
}

/** The pixel warp straightenBackground uses (browser canvas). Swappable so the
 *  store logic can be tested in Node. */
export const straightenDeps: { warp: typeof warpImageDataUrl } = { warp: warpImageDataUrl };

/** Told of each step the user takes, and of a plan (`null`: an empty one) about to
 * be put in this one's place (src/lib/importEdits.ts sets them; the store needs
 * neither, and neither may throw). */
export const planHooks: { edited: (prev: DesignSnapshot, next: DesignSnapshot) => void; replaced: (plan: MaybeFloored | null) => void } =
  { edited: () => {}, replaced: () => {} };

export const useDesign = create<DesignState>((set, get) => {
  /** Wrap a mutation so it pushes onto the undo stack and persists. `by` is 'app'
   * for what the importer, the AI or the app writes, not the user's own hand. */
  const commit = (mutate: (draft: DesignSnapshot) => void, by: 'user' | 'app' = 'user') => {
    settleStyle();
    const prev = snapshotOf(get());
    const next: DesignSnapshot = {
      walls: [...prev.walls],
      rooms: [...prev.rooms],
      furniture: [...prev.furniture],
      openings: [...prev.openings],
      background: prev.background,
      projectName: prev.projectName,
      floors: prev.floors,
      floorGeom: prev.floorGeom,
      activeFloorId: prev.activeFloorId,
    };
    mutate(next);
    // Keep the active floor's stored geometry in sync with the top-level mirror
    // so every storey stays current for saving, undo and 3D stacking.
    next.floorGeom = { ...next.floorGeom, [next.activeFloorId]: geomOf(next) };
    // The roof belongs to the building, so it re-homes itself onto whatever
    // storey is now the top one (adding/removing floors must not bury it).
    next.floors = normalizeRoofs(next.floors);
    persist(next);
    set((s) => ({
      ...next,
      _past: [...s._past, prev].slice(-100),
      _future: [],
      savedTick: s.savedTick + 1,
    }));
    if (by === 'user') planHooks.edited(prev, next);
  };

  /** Before anything else is changed or saved: the style on trial is kept or gone. */
  const settleStyle = () => {
    get().settlePreview();
    const trying = get().styleTry;
    // Asked again here: Pro may have come while the style row was out of sight.
    if (trying) get().endHomeStyle(trying.keeps || useProStore.getState().isPro);
  };

  /** On a storey with marked walls, what is drawn now is to be built, unless they look at how it was. */
  const newWork = (walls: Wall[]): Pick<Wall, 'work'> => (hasWork(walls) && get().workView !== 'before' ? { work: 'new' } : {});

  /** Dollhouse was switched off by adding a roof, not by the user. */
  let roofHidDollhouse = false;

  return {
    ...loadInitial(),
    tool: 'select',
    view: '2d',
    selection: { kind: null, id: null },
    zoom: 0.35,
    pan: { x: 400, y: 300 },
    showGrid: loadSettings().showGrid,
    showTextures: loadSettings().showTextures,
    showFloorBelow: loadSettings().showFloorBelow,
    gridSize: loadSettings().gridSize,
    floorMovePick: null,
    showDimensions: true,
    dollhouse: true,
    exploded: false,
    walkMode: false,
    moveLock: loadSettings().moveLock,
    defaultWallHeight: 270,
    defaultWallThickness: DEFAULT_WALL_THICKNESS,
    pendingFurnitureType: null,
    fitRequest: 0,
    selectedIds: [],
    multiPick: false,
    savedTick: 0,
    styleTry: null,
    playing: null,
    workView: 'all',
    setWorkView: (workView) => set({ workView, selection: { kind: null, id: null }, selectedIds: [], multiPick: false }),
    workBrush: 'remove',
    setWorkBrush: (workBrush) => set({ workBrush }),
    markWall: (id, as) => {
      const work = as === 'keep' ? undefined : as;
      if (get().walls.find((w) => w.id === id)?.work === work) return;
      commit((d) => { d.walls = d.walls.map((w) => (w.id === id ? { ...w, work } : w)); });
      // With marks on show: a wall just marked must not vanish from the picture.
      set({ workView: 'all' });
    },
    wallAngleLock: loadSettings().wallAngleLock,
    units: loadSettings().units,
    sunTime: loadSettings().sunTime,
    lightsOn: loadSettings().lightsOn,
    street: loadSettings().street,
    _past: [],
    _future: [],

    setTool: (t) =>
      set((s) => ({
        tool: t,
        pendingFurnitureType: t === 'furniture' ? s.pendingFurnitureType : null,
        multiPick: t === 'select' && s.multiPick,
      })),
    setView: (v) => set({ view: v }),
    setZoom: (z) => set({ zoom: Math.max(0.05, Math.min(4, z)) }),
    setPan: (p) => set({ pan: p }),
    setViewport: (p, z) => set({ pan: p, zoom: Math.max(0.05, Math.min(4, z)) }),
    setShowGrid: (b) => {
      persistSettings({ showGrid: b });
      set({ showGrid: b });
    },
    setShowTextures: (b) => {
      persistSettings({ showTextures: b });
      set({ showTextures: b });
    },
    setShowFloorBelow: (b) => {
      persistSettings({ showFloorBelow: b });
      set({ showFloorBelow: b });
    },
    setWallAngleLock: (m) => {
      persistSettings({ wallAngleLock: m });
      set({ wallAngleLock: m });
    },
    setShowDimensions: (b) => set({ showDimensions: b }),
    setUnits: (u) => {
      persistSettings({ units: u });
      set({ units: u });
    },
    setDollhouse: (b) => {
      roofHidDollhouse = false; // a choice made by hand stands
      set({ dollhouse: b });
    },
    lampView: 0,
    setExploded: (b) => set({ exploded: b }),
    // Walking is at eye level inside the real house: the storeys settle back.
    setWalkMode: (b) => set(b ? { walkMode: true, exploded: false } : { walkMode: false }),
    setFloorMovePick: (v) => set({ floorMovePick: v }),
    setGridSize: (cm) => {
      if (!(cm >= 1 && cm <= 500)) return;
      persistSettings({ gridSize: cm });
      set({ gridSize: cm });
    },
    moveFloor: (dx, dy) => {
      if (!Number.isFinite(dx) || !Number.isFinite(dy) || (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01)) return;
      const mv = (p: Point): Point => ({ x: p.x + dx, y: p.y + dy });
      commit((d) => {
        d.walls = d.walls.map((w) => ({ ...w, start: mv(w.start), end: mv(w.end) }));
        d.rooms = d.rooms.map((r) => ({ ...r, points: r.points.map(mv) }));
        d.furniture = d.furniture.map((f) => ({ ...f, position: mv(f.position) }));
        // Openings sit at a 0..1 fraction along their wall, so they ride along.
        if (d.background) d.background = { ...d.background, x: d.background.x + dx, y: d.background.y + dy };
      });
    },
    setMoveLock: (b) => {
      persistSettings({ moveLock: b });
      set({ moveLock: b });
    },
    setSunTime: (t) => {
      const v = Math.min(24, Math.max(0, t));
      persistSettings({ sunTime: v });
      set({ sunTime: v });
    },
    setLightsOn: (b) => {
      persistSettings({ lightsOn: b });
      set({ lightsOn: b });
    },
    setStreet: (b) => {
      persistSettings({ street: b });
      set({ street: b });
    },
    requestFit: () => set((st) => ({ fitRequest: st.fitRequest + 1 })),
    select: (sel) => {
      if (get().multiPick) {
        // Choosing several pieces: a wall or a floor under the finger must not
        // throw the group away.
        if (sel.kind === 'furniture' && sel.id) get().toggleSelected(sel.id);
        return;
      }
      set({ selection: sel, selectedIds: sel.kind === 'furniture' && sel.id ? [sel.id] : [] });
    },
    clearSelection: () => set({ selection: { kind: null, id: null }, selectedIds: [], multiPick: false }),
    setMultiPick: (on) => {
      // Done with a single piece left is a normal selection again.
      set({ multiPick: on && get().tool === 'select' });
    },
    setPendingFurniture: (type) => {
      // Feed the catalog's "Recent" row — furniture only, never openings
      // (doors/windows arm from the dock flyout and would pollute the row).
      if (type && CATALOG_BY_TYPE[type] && !CATALOG_BY_TYPE[type].opening) recordRecent(type);
      set({ pendingFurnitureType: type, tool: type ? 'furniture' : get().tool, ...(type ? { multiPick: false } : {}) });
    },

    addWall: (start, end, kind) => {
      const id = uid();
      const { defaultWallHeight, defaultWallThickness } = get();
      const fence = kind === 'fence';
      const halfWall = kind === 'half';
      commit((d) => {
        d.walls.push({
          id,
          start,
          end,
          thickness: fence ? 10 : defaultWallThickness,
          height: fence ? FENCE_HEIGHTS[DEFAULT_FENCE_STYLE] : halfWall ? HALF_WALL_HEIGHT : defaultWallHeight,
          color: fence ? '#b98d5f' : '#ece6db',
          ...(fence ? { kind: 'fence' as const, fenceStyle: DEFAULT_FENCE_STYLE } : {}),
          ...(halfWall ? { halfWall: true } : {}),
          ...newWork(d.walls),
        });
        // A fence dropped across a lawn does not divide it into two rooms, so
        // only structural walls subdivide.
        if (fence) return;
        // A wall drawn across a room subdivides it: split the polygon so the
        // flooring stays bounded by the walls the user sees (each half keeps
        // the original finish; the smaller half becomes its own room).
        for (const room of [...d.rooms]) {
          const halves = splitPolygonBySegment(room.points, start, end);
          if (!halves) continue;
          const i = d.rooms.findIndex((r) => r.id === room.id);
          if (i < 0) continue;
          d.rooms[i] = { ...room, points: halves[0] };
          d.rooms.push({ ...room, id: uid(), name: 'Room', points: halves[1] });
        }
      });
      return id;
    },

    updateWall: (id, patch) =>
      commit((d) => {
        const i = d.walls.findIndex((w) => w.id === id);
        if (i < 0) return;
        d.walls[i] = { ...d.walls[i], ...patch };
        // A wall that moved (or stopped being a fence) can close an area that
        // had no floor: floors used to follow only walls being drawn, so a
        // room made by dragging walls together stayed bare and unselectable.
        if (patch.start || patch.end || 'kind' in patch) d.rooms = syncAutoRooms(d.rooms, d.walls).rooms;
      }),

    closeWallGaps: () => {
      const loose = looseWallEnds(get().walls);
      if (!loose.length) return 0;
      commit((d) => {
        d.walls = closeSmallGaps(d.walls);
        d.rooms = syncAutoRooms(d.rooms, d.walls).rooms;
      });
      return loose.length;
    },

    addRoom: (points) => {
      const id = uid();
      const count = get().rooms.length + 1;
      commit((d) => {
        d.rooms.push({
          id,
          name: `Room ${count}`,
          points,
          floorMaterial: 'oak',
          color: '#f3ede2',
        });
      });
      return id;
    },

    addRoomWithWalls: (points) => {
      if (points.length < 3) return;
      const { defaultWallHeight, defaultWallThickness } = get();
      commit((d) => {
        const work = newWork(d.walls);
        for (let i = 0; i < points.length; i++) {
          d.walls.push({
            id: uid(),
            start: points[i],
            end: points[(i + 1) % points.length],
            thickness: defaultWallThickness,
            height: defaultWallHeight,
            color: '#ece6db',
            ...work,
          });
        }
        d.rooms = syncAutoRooms(d.rooms, d.walls).rooms;
      });
    },

    finishRoom: (id, paint, styleId) => {
      const room = get().rooms.find(r => r.id === id);
      if (!room) return;
      const style = styleId && ROOM_STYLE_BY_ID[styleId];
      commit(d => {
        if (style) d.rooms = d.rooms.map(r => r.id === id
          ? { ...r, color: style.roomFill, floorMaterial: style.floorMaterial, texture: undefined } : r);
        d.walls = d.walls.map(w => paintRoomFace(w, room, paint));
      });
      notePathStep(3);
    },

    updateRoom: (id, patch) => {
      if ('floorMaterial' in patch || 'floorTexture' in patch) notePathStep(3);
      commit((d) => {
        const i = d.rooms.findIndex((r) => r.id === id);
        if (i >= 0) d.rooms[i] = { ...d.rooms[i], ...patch };
      });
    },

    renameRooms: (names) => {
      const byId = new Map(names.map(({ id, name }) => [id, name.trim().slice(0, 60)]));
      commit((d) => {
        d.rooms = d.rooms.map((room) => {
          const name = byId.get(room.id);
          return name ? { ...room, name } : room;
        });
      }, 'app');
      haptics.tapLight();
    },

    addFurniture: (type, position, placement) => {
      const id = uid();
      const entry = CATALOG_BY_TYPE[type];
      if (!entry) return id;
      notePathStep(3); // "Make it yours": the first piece placed
      commit((d) => {
        d.furniture.push({
          id,
          type,
          name: entry.name,
          position,
          rotation: placement?.rotation ?? 0,
          width: entry.width,
          depth: entry.depth,
          height: entry.height,
          ...(placement?.elevation != null ? { elevation: Math.max(0, placement.elevation) } : {}),
          color: entry.color,
        });
      });
      haptics.tapLight();
      return id;
    },

    addShape: (points) => {
      const shape = shapeFromPoints(points);
      const entry = CATALOG_BY_TYPE.shape_block;
      if (!shape || !entry) return null;
      const id = uid();
      commit((d) => {
        d.furniture.push({
          id,
          type: 'shape_block',
          name: 'Custom shape',
          position: shape.position,
          rotation: 0,
          width: shape.width,
          depth: shape.depth,
          height: entry.height,
          color: entry.color,
          outline: shape.outline,
        });
      });
      set({ selection: { kind: 'furniture', id } });
      haptics.tapLight();
      return id;
    },

    kitchenUppers: true,
    setKitchenUppers: (v) => set({ kitchenUppers: v }),

    addKitchenRun: (a, b) => {
      // Uppers are a Pro catalog item (wall_cabinet) — free runs place bases only.
      const withUppers = get().kitchenUppers && useProStore.getState().isPro;
      const fresh = new Set<string>();
      commit((d) => {
        const push = (type: string, u: { position: Point; rotation: number }) => {
          const entry = CATALOG_BY_TYPE[type];
          if (!entry) return;
          const id = uid();
          if (type === 'kitchen_base_cabinet') fresh.add(id);
          d.furniture.push({
            id,
            type,
            name: entry.name,
            position: u.position,
            rotation: u.rotation,
            width: entry.width,
            depth: entry.depth,
            height: entry.height,
            color: entry.color,
          });
        };
        for (const u of kitchenRunUnits(a, b, d.rooms, d.walls)) push('kitchen_base_cabinet', u);
        if (withUppers) for (const u of kitchenUpperUnits(a, b, d.rooms, d.walls)) push('wall_cabinet', u);
      });
      // Two runs meeting at a right angle: offer the L-shaped corner unit that
      // joins them, rather than leaving a gap or a clash in the corner.
      const spot = findKitchenCorner(get().furniture, fresh);
      if (!spot) return;
      const pro = useProStore.getState().isPro;
      toast.action(t('Join these runs with a corner unit?'), pro
        ? { label: t('Add corner unit'), onClick: () => get().addKitchenCorner(spot) }
        : { label: t('Add corner unit'), tone: 'pro', onClick: () => useProStore.getState().openUpsell('catalog', 'catalog:corner') });
    },

    addKitchenCorner: (spot) => {
      const entry = CATALOG_BY_TYPE['kitchen_corner_cabinet'];
      if (!entry) return;
      commit((d) => {
        const gone = new Set(spot.remove);
        // Match the run it joins: its fronts' colour, worktop and handles.
        const like = d.furniture.find((f) => gone.has(f.id))
          ?? d.furniture.find((f) => f.type === 'kitchen_base_cabinet');
        d.furniture = d.furniture.filter((f) => !gone.has(f.id));
        // Slide runs that stopped short of the corner up against it.
        for (const s of spot.shift) {
          const ids = new Set(s.ids);
          for (const f of d.furniture) {
            if (ids.has(f.id)) f.position = { x: f.position.x + s.dx, y: f.position.y + s.dy };
          }
        }
        d.furniture.push({
          id: uid(),
          type: 'kitchen_corner_cabinet',
          name: entry.name,
          position: spot.position,
          rotation: spot.rotation,
          width: entry.width,
          depth: entry.depth,
          height: entry.height,
          color: like?.color ?? entry.color,
          ...(like?.worktop ? { worktop: like.worktop } : {}),
          ...(like?.handles ? { handles: like.handles } : {}),
          ...(spot.mirrored ? { mirrored: true } : {}),
        });
      });
      haptics.tapLight();
    },

    swapFurnitureType: (id, newType) =>
      commit((d) => {
        const i = d.furniture.findIndex((f) => f.id === id);
        if (i < 0) return;
        const next = swapUnit(d.furniture[i], newType);
        if (next) d.furniture[i] = next;
      }),

    swapFurniture: (ids, type, again) => {
      const before = again ? get()._past[get()._past.length - 1] : undefined;
      if (before) {
        persist(before);
        set((s) => ({ ...before, _past: s._past.slice(0, -1), savedTick: s.savedTick + 1 }));
      }
      if (!get().furniture.some((f) => ids.includes(f.id) && f.type !== type)) return; // back to what it was
      commit((d) => {
        for (const id of ids) {
          const old = d.furniture.find((f) => f.id === id);
          if (!old) continue;
          const next = swapPiece(old, type, d.walls);
          const seats = isDiningTable(old) ? seatsAt(d.furniture, old) : [];
          d.furniture = carryAlong(old, next, d.furniture).map((f) => (f.id === id ? next : f));
          if (!seats.length || !isDiningTable(next)) continue;
          // The chairs come along to the new table: as many as fit around it.
          const plan = { walls: d.walls, rooms: d.rooms, openings: d.openings, furniture: d.furniture.map((f) => (seats.includes(f) ? { ...f, position: next.position } : f)) };
          const set2 = chairsAround(plan, id, seats.length);
          if (set2.placed) d.furniture = set2.furniture;
        }
      }, before ? 'app' : 'user'); // trying five sofas is one change, not five
    },

    tryHomeStyle: (styleId, keeps) => {
      get().settlePreview();
      const st = get();
      const base = st.styleTry?.base ?? snapshotOf(st);
      const floorGeom = restyleHome({ ...base.floorGeom, [base.activeFloorId]: geomOf(base) }, styleId);
      set({ floorGeom, ...floorGeom[base.activeFloorId], styleTry: { id: styleId, base, keeps }, selection: { kind: null, id: null }, selectedIds: [], multiPick: false });
    },

    endHomeStyle: (keep) => {
      get().settlePreview();
      const { styleTry } = get();
      if (!styleTry) return;
      const styled = snapshotOf(get());
      set({ ...styleTry.base, styleTry: null });
      if (keep) commit((d) => { Object.assign(d, styled); });
    },

    settledDesign: () => {
      settleStyle();
      return snapshotOf(get());
    },

    applyKitchenWorktop: (materialId) =>
      commit((d) => {
        d.furniture = applyWorktopToAll(d.furniture, materialId);
      }),

    applyKitchenColor: (color) =>
      commit((d) => {
        d.furniture = applyFrontColorToAll(d.furniture, color);
      }),

    applyKitchenHandles: (handles) =>
      commit((d) => {
        d.furniture = applyHandlesToAll(d.furniture, handles);
      }),

    setWallPanels: (changes) =>
      commit((d) => {
        const next = new Map(changes.map((c) => [c.id, c.panels]));
        d.walls = d.walls.map((w) => (next.has(w.id) ? { ...w, panels: next.get(w.id) } : w));
      }),

    updateFurniture: (id, patch) =>
      commit((d) => {
        const i = d.furniture.findIndex((f) => f.id === id);
        if (i >= 0) d.furniture[i] = { ...d.furniture[i], ...patch };
      }),

    setPose: (id, pose) =>
      commit((d) => {
        const i = d.furniture.findIndex((f) => f.id === id);
        if (i >= 0) d.furniture[i] = posed(d.furniture[i], pose);
      }, 'app'), // playing with it is not a change to the plan (free changes, import_edits)

    setChairs: (tableId, count) => {
      settleStyle(); // before the furniture is read: all of it is written back
      const { walls, rooms, openings, furniture } = get();
      const set = chairsAround({ walls, rooms, openings, furniture }, tableId, count);
      const before = furniture.filter((f) => !set.furniture.includes(f)).length;
      if (set.placed > 0 || before > 0) commit((d) => { d.furniture = set.furniture; });
      return set.placed;
    },

    addOpening: (wallId, offset, type) => {
      const id = uid();
      const entry = CATALOG_BY_TYPE[type];
      // `type` is a catalog key (door, double_door, french_window, …) whose
      // `opening` block gives the stored kind/style/sill.
      const def = entry?.opening ?? { kind: type as 'door' | 'window', style: undefined, sill: type === 'door' ? 0 : 90 };
      const w = get().walls.find((x) => x.id === wallId);
      const wallLen = w ? Math.hypot(w.end.x - w.start.x, w.end.y - w.start.y) : Infinity;
      const defW = entry?.width ?? (def.kind === 'door' ? 90 : 120);
      const width = Math.min(defW, Math.max(20, wallLen * 0.9)); // never wider than the wall
      // `offset` is a 0..1 fraction of the wall length; clamp so the opening fits.
      const halfFrac = wallLen > 0 && isFinite(wallLen) ? width / 2 / wallLen : 0.1;
      const off = Math.max(halfFrac, Math.min(1 - halfFrac, offset));
      commit((d) => {
        d.openings.push({
          id,
          wallId,
          type: def.kind,
          style: def.style,
          offset: off,
          width,
          height: entry?.height ?? (def.kind === 'door' ? 205 : 120),
          sill: def.sill,
        });
      });
      return id;
    },

    updateOpening: (id, patch) =>
      commit((d) => {
        const i = d.openings.findIndex((o) => o.id === id);
        if (i >= 0) d.openings[i] = { ...d.openings[i], ...patch };
      }),

    deleteById: (kind, id) => {
      if (!kind || !id) return;
      commit((d) => {
        if (kind === 'wall') {
          d.walls = d.walls.filter((w) => w.id !== id);
          d.openings = d.openings.filter((o) => o.wallId !== id); // openings can't outlive their wall
        }
        if (kind === 'room') d.rooms = d.rooms.filter((r) => r.id !== id);
        if (kind === 'furniture') d.furniture = d.furniture.filter((f) => f.id !== id);
        if (kind === 'opening') d.openings = d.openings.filter((o) => o.id !== id);
      });
      const sel = get().selection;
      if (sel.id === id) set({ selection: { kind: null, id: null } });
    },

    deleteSelected: () => {
      const { selection, selectedIds, deleteById } = get();
      // Offer a one-tap Undo on every delete — the commit-based history means
      // undo() reverts exactly this deletion.
      const undoable = (label: string) => {
        haptics.notify('warning');
        toast.action(label, { label: t('Undo'), onClick: () => get().undo() });
      };
      if (selectedIds.length > 1) {
        const ids = new Set(selectedIds);
        const count = ids.size;
        commit((d) => {
          d.furniture = d.furniture.filter((f) => !ids.has(f.id));
        });
        set({ selection: { kind: null, id: null }, selectedIds: [], multiPick: false });
        undoable(`${t('Deleted')} ${count}`);
        return;
      }
      if (!selection.kind || !selection.id) return;
      deleteById(selection.kind, selection.id);
      undoable(t('Deleted'));
    },

    setSelectedIds: (ids) =>
      set({
        selectedIds: ids,
        selection: ids.length ? { kind: 'furniture', id: ids[ids.length - 1] } : { kind: null, id: null },
      }),

    toggleSelected: (id) => {
      const cur = get().selectedIds;
      // Choosing several with taps: a dining table brings its chairs along.
      const table = get().multiPick && !cur.includes(id) ? get().furniture.find((f) => f.id === id && isDiningTable(f)) : undefined;
      const seats = table ? seatsAt(get().furniture, table).map((f) => f.id).filter((x) => !cur.includes(x)) : [];
      const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, ...seats, id];
      set({
        selectedIds: next,
        selection: next.length ? { kind: 'furniture', id: next[next.length - 1] } : { kind: null, id: null },
      });
    },

    moveFurnitureGroup: (ids, dx, dy) => {
      const set2 = new Set(ids);
      commit((d) => {
        d.furniture = d.furniture.map((f) =>
          set2.has(f.id) ? { ...f, position: { x: f.position.x + dx, y: f.position.y + dy } } : f,
        );
      });
    },

    // Align the selected furniture to a shared edge/centre of their combined
    // bounding box. Positions are centres; width/depth are footprints.
    alignSelected: (edge) => {
      const { selectedIds, furniture } = get();
      const sel = furniture.filter((f) => selectedIds.includes(f.id));
      if (sel.length < 2) return;
      const left = Math.min(...sel.map((f) => f.position.x - f.width / 2));
      const right = Math.max(...sel.map((f) => f.position.x + f.width / 2));
      const top = Math.min(...sel.map((f) => f.position.y - f.depth / 2));
      const bottom = Math.max(...sel.map((f) => f.position.y + f.depth / 2));
      const cx = (left + right) / 2;
      const cy = (top + bottom) / 2;
      const nx = (f: FurnitureItem): number => {
        if (edge === 'left') return left + f.width / 2;
        if (edge === 'right') return right - f.width / 2;
        if (edge === 'hcenter') return cx;
        return f.position.x;
      };
      const ny = (f: FurnitureItem): number => {
        if (edge === 'top') return top + f.depth / 2;
        if (edge === 'bottom') return bottom - f.depth / 2;
        if (edge === 'vmiddle') return cy;
        return f.position.y;
      };
      const ids = new Set(selectedIds);
      commit((d) => {
        d.furniture = d.furniture.map((f) =>
          ids.has(f.id) ? { ...f, position: { x: nx(f), y: ny(f) } } : f,
        );
      });
    },

    // Even out spacing between the selected items along one axis, keeping the
    // two extreme items fixed and distributing centres evenly between them.
    distributeSelected: (axis) => {
      const { selectedIds, furniture } = get();
      const sel = furniture.filter((f) => selectedIds.includes(f.id));
      if (sel.length < 3) return;
      const key = axis === 'h' ? 'x' : 'y';
      const sorted = [...sel].sort((a, b) => a.position[key] - b.position[key]);
      const first = sorted[0].position[key];
      const last = sorted[sorted.length - 1].position[key];
      const step = (last - first) / (sorted.length - 1);
      const target = new Map<string, number>();
      sorted.forEach((f, i) => target.set(f.id, first + step * i));
      commit((d) => {
        d.furniture = d.furniture.map((f) => {
          if (!target.has(f.id)) return f;
          const v = target.get(f.id)!;
          return { ...f, position: axis === 'h' ? { ...f.position, x: v } : { ...f.position, y: v } };
        });
      });
    },

    duplicateSelection: () => {
      settleStyle();
      const { selection, selectedIds, furniture, walls, openings } = get();
      const ids = selectedIds.length ? selectedIds : selection.kind === 'furniture' && selection.id ? [selection.id] : [];
      if (ids.length) {
        const newIds: string[] = [];
        const originals = furniture.filter((x) => ids.includes(x.id));
        // Beside the original, not half on top of it: on a phone a copy that
        // covers its original looks as if nothing happened.
        const by = copyOffset(originals, furniture, walls);
        commit((d) => {
          for (const f of originals) {
            const nid = uid();
            newIds.push(nid);
            d.furniture.push({ ...f, id: nid, position: { x: f.position.x + by.x, y: f.position.y + by.y } });
          }
        });
        if (newIds.length) set({ selectedIds: newIds, selection: { kind: 'furniture', id: newIds[newIds.length - 1] } });
        return;
      }
      if (selection.kind === 'wall' && selection.id) {
        const w = walls.find((x) => x.id === selection.id);
        if (w) {
          const nid = uid();
          commit((d) => d.walls.push({ ...w, id: nid, start: { x: w.start.x + 30, y: w.start.y + 30 }, end: { x: w.end.x + 30, y: w.end.y + 30 } }));
          set({ selection: { kind: 'wall', id: nid }, selectedIds: [] });
        }
      } else if (selection.kind === 'opening' && selection.id) {
        const o = openings.find((x) => x.id === selection.id);
        if (o) {
          const nid = uid();
          commit((d) => d.openings.push({ ...o, id: nid, offset: Math.min(0.95, o.offset + 0.12) }));
          set({ selection: { kind: 'opening', id: nid }, selectedIds: [] });
        }
      }
    },

    copySelection: () => {
      const { selection, selectedIds, styleTry } = get();
      // Copying changes nothing, so a try goes on; without Pro its pieces are copied as they really are.
      const { furniture } = styleTry && !styleTry.keeps ? styleTry.base : get();
      const ids = selectedIds.length ? selectedIds : selection.kind === 'furniture' && selection.id ? [selection.id] : [];
      clipboard = furniture.filter((f) => ids.includes(f.id)).map((f) => ({ ...f }));
    },

    paste: (at) => {
      if (clipboard.length === 0) return;
      // Paste at the cursor when a target is given (group centre lands there,
      // preserving relative layout); otherwise nudge by the classic +40 offset.
      const cx = clipboard.reduce((a, f) => a + f.position.x, 0) / clipboard.length;
      const cy = clipboard.reduce((a, f) => a + f.position.y, 0) / clipboard.length;
      const dx = at ? at.x - cx : 40;
      const dy = at ? at.y - cy : 40;
      const newIds: string[] = [];
      commit((d) => {
        for (const f of clipboard) {
          const nid = uid();
          newIds.push(nid);
          d.furniture.push({ ...f, id: nid, position: { x: f.position.x + dx, y: f.position.y + dy } });
        }
      });
      set({ selectedIds: newIds, selection: { kind: 'furniture', id: newIds[newIds.length - 1] } });
    },

    bringToFront: (id) =>
      commit((d) => {
        const i = d.furniture.findIndex((f) => f.id === id);
        if (i >= 0) d.furniture.push(d.furniture.splice(i, 1)[0]);
      }),

    sendToBack: (id) =>
      commit((d) => {
        const i = d.furniture.findIndex((f) => f.id === id);
        if (i >= 0) d.furniture.unshift(d.furniture.splice(i, 1)[0]);
      }),

    setProjectName: (name) => {
      settleStyle();
      const s = get();
      const snap = { ...snapshotOf(s), projectName: name || 'Untitled home' };
      persist(snap);
      set({ projectName: snap.projectName, savedTick: s.savedTick + 1 });
    },

    scaleDesign: (factor) => {
      if (!(factor > 0) || Math.abs(factor - 1) < 1e-6) return;
      const f = factor;
      const sp = (p: Point): Point => ({ x: p.x * f, y: p.y * f });
      const scaleGeom = (g: FloorGeom): FloorGeom => ({
        // Horizontal plan scales; vertical sizes (wall height, opening height,
        // sill, furniture dimensions) are real-world values and stay put.
        walls: g.walls.map((w) => ({ ...w, start: sp(w.start), end: sp(w.end), thickness: w.thickness * f })),
        rooms: g.rooms.map((r) => ({ ...r, points: r.points.map(sp) })),
        furniture: g.furniture.map((fi) => ({ ...fi, position: sp(fi.position) })),
        // offset is a 0..1 fraction (scale-invariant); only the width scales.
        openings: g.openings.map((o) => ({ ...o, width: o.width * f })),
        background: g.background
          ? { ...g.background, x: g.background.x * f, y: g.background.y * f, scale: g.background.scale * f }
          : null,
      });
      commit((d) => {
        const next: Record<string, FloorGeom> = {};
        for (const id in d.floorGeom) next[id] = scaleGeom(d.floorGeom[id]);
        d.floorGeom = next;
        // Overhang is a plan-space distance like wall thickness; the deck
        // thickness is a real-world vertical size and stays put.
        d.floors = d.floors.map((fl) =>
          fl.roof ? { ...fl, roof: { ...fl.roof, overhang: fl.roof.overhang * f } } : fl,
        );
        const a = next[d.activeFloorId];
        d.walls = a.walls;
        d.rooms = a.rooms;
        d.furniture = a.furniture;
        d.openings = a.openings;
        d.background = a.background;
      });
      set((s) => ({ selection: { kind: null, id: null }, selectedIds: [], multiPick: false, fitRequest: s.fitRequest + 1 }));
    },

    rotateDesign: (deg) => {
      const turn = ((deg % 360) + 360) % 360;
      if (turn === 0) return;
      const st = get();
      // One pivot for the WHOLE building, taken across every storey — rotating
      // each floor about its own centre would slide the storeys out of line.
      const pts: Point[] = [];
      for (const id in st.floorGeom) {
        const g = st.floorGeom[id];
        for (const w of g.walls) pts.push(w.start, w.end);
        for (const r of g.rooms) pts.push(...r.points);
        for (const f of g.furniture) pts.push(f.position);
        if (g.background) pts.push({ x: g.background.x, y: g.background.y });
      }
      if (!pts.length) return;
      const { min, max } = boundsOf(pts);
      const pivot = { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2 };
      const rp = (p: Point): Point => rotatePoint(p, turn, pivot);
      // Angles stay in [0, 360) like everywhere else that turns an item
      // (norm360 in editHandles), so the rotation field never reads "450°".
      const spinDeg = (a: number): number => (((a + turn) % 360) + 360) % 360;
      const spin = (g: FloorGeom): FloorGeom => ({
        walls: g.walls.map((w) => ({ ...w, start: rp(w.start), end: rp(w.end) })),
        rooms: g.rooms.map((r) => ({ ...r, points: r.points.map(rp) })),
        // Items turn with the building, so a sofa keeps facing the same wall.
        furniture: g.furniture.map((fi) => ({ ...fi, position: rp(fi.position), rotation: spinDeg(fi.rotation) })),
        // Openings ride their wall: `offset` is a 0..1 fraction along it and
        // the wall has already moved, so there is nothing to rotate here.
        openings: g.openings,
        // Konva rotates the traced plan about its own (x, y) anchor, so the
        // anchor rotates about the pivot and the image spins on top of that.
        background: g.background
          ? { ...g.background, ...rp({ x: g.background.x, y: g.background.y }), rotation: spinDeg(g.background.rotation) }
          : null,
      });
      commit((d) => {
        const next: Record<string, FloorGeom> = {};
        for (const id in d.floorGeom) next[id] = spin(d.floorGeom[id]);
        d.floorGeom = next;
        const a = next[d.activeFloorId];
        d.walls = a.walls;
        d.rooms = a.rooms;
        d.furniture = a.furniture;
        d.openings = a.openings;
        d.background = a.background;
      });
      // The roof is rebuilt from the wall outline every render, and pitch /
      // overhang / thickness are all rotation-invariant, so it follows for free.
      set((s) => ({ selection: { kind: null, id: null }, selectedIds: [], multiPick: false, fitRequest: s.fitRequest + 1 }));
    },

    moveCorner: (from, to, tol = 4) =>
      commit((d) => {
        d.walls = d.walls.map((w) => {
          const ns = dist(w.start, from) <= tol ? { x: to.x, y: to.y } : w.start;
          const ne = dist(w.end, from) <= tol ? { x: to.x, y: to.y } : w.end;
          return ns === w.start && ne === w.end ? w : { ...w, start: ns, end: ne };
        });
        d.rooms = syncAutoRooms(d.rooms, d.walls).rooms;
      }),

    // ---- storeys (multi-floor) ----
    setActiveFloor: (id) => {
      get().settlePreview();
      const st = get();
      if (id === st.activeFloorId || !st.floorGeom[id]) return;
      // The active floor's geometry is always synced into floorGeom by commit,
      // so we can just load the target floor into the top-level mirror.
      const g = st.floorGeom[id];
      const next: DesignSnapshot = { ...snapshotOf(st), ...g, activeFloorId: id };
      // Up the stairs with a style on trial: it goes along, and is still not saved.
      // (A storey that is itself on trial is not in the saved home.)
      const base = st.styleTry && (st.styleTry.base.floorGeom[id] ? { ...st.styleTry.base, ...st.styleTry.base.floorGeom[id], activeFloorId: id } : st.styleTry.base);
      persist(base ?? next);
      if (base) set({ styleTry: { ...st.styleTry!, base } });
      set((s) => ({
        ...next,
        selection: { kind: null, id: null },
        selectedIds: [],
        multiPick: false,
        fitRequest: s.fitRequest + 1,
      }));
    },

    addFloor: () => {
      const id = uid();
      const top = Math.max(...get().floors.map((f) => f.elevation), 0);
      const name = `Floor ${get().floors.length}`;
      // Adding a floor also switches to it (empty top-level mirror).
      commit((d) => {
        d.floors = [...d.floors, { id, name, elevation: top + STOREY_HEIGHT }];
        d.floorGeom = { ...d.floorGeom, [id]: emptyGeom() };
        d.activeFloorId = id;
        d.walls = [];
        d.rooms = [];
        d.furniture = [];
        d.openings = [];
        d.background = null;
      });
      set({ selection: { kind: null, id: null }, selectedIds: [], multiPick: false });
    },

    applyRoomStyle: (roomId, styleId, includeOutdoor = true) => {
      const style = ROOM_STYLE_BY_ID[styleId];
      if (!style) return;
      const { rooms, walls } = get();
      // A wall borders a room when a meaningful stretch of it runs along the
      // room polygon's boundary. Endpoint tests fail for shared perimeter
      // walls that extend past the room, so measure the colinear OVERLAP
      // between the wall and each polygon edge instead.
      const boundaryOverlap = (w: Wall, pts: Point[], tol: number): number => {
        let total = 0;
        for (let i = 0; i < pts.length; i++) {
          const a = pts[i];
          const b = pts[(i + 1) % pts.length];
          const ex = b.x - a.x;
          const ey = b.y - a.y;
          const len = Math.hypot(ex, ey);
          if (len < 1e-6) continue;
          // Perpendicular distance of both wall endpoints from the edge LINE.
          const dLine = (p: Point) => Math.abs(ex * (p.y - a.y) - ey * (p.x - a.x)) / len;
          if (dLine(w.start) > tol || dLine(w.end) > tol) continue;
          // Colinear: measure 1D overlap of the wall span with the edge span.
          const t = (p: Point) => (ex * (p.x - a.x) + ey * (p.y - a.y)) / len;
          const lo = Math.min(t(w.start), t(w.end));
          const hi = Math.max(t(w.start), t(w.end));
          total += Math.max(0, Math.min(hi, len) - Math.max(lo, 0));
        }
        return total;
      };
      const targets = (roomId === 'all' ? rooms : rooms.filter((r) => r.id === roomId))
        .filter(room => includeOutdoor || !room.outdoor);
      if (targets.length === 0) return;
      const wallIds = new Set<string>();
      if (roomId === 'all' && includeOutdoor) {
        for (const w of walls) wallIds.add(w.id);
      } else {
        for (const r of targets) {
          for (const w of walls) {
            const tol = w.thickness / 2 + 8;
            if (boundaryOverlap(w, r.points, tol) >= 40) wallIds.add(w.id);
          }
        }
      }
      const roomIds = new Set(targets.map((r) => r.id));
      commit((d) => {
        d.rooms = d.rooms.map((r) =>
          roomIds.has(r.id)
            ? { ...r, floorMaterial: style.floorMaterial, color: style.roomFill, texture: undefined }
            : r,
        );
        d.walls = d.walls.map((w) =>
          wallIds.has(w.id)
            ? { ...w, color: style.wallColor, texture: undefined, faceFinishes: undefined }
            : w,
        );
      });
      haptics.tapLight();
    },

    applyExteriorFinish: (color, texture) => {
      const { walls, rooms } = get();
      // Fences are not part of the building envelope, so cladding skips them.
      const faces = exteriorFaces(structuralWalls(walls), rooms);
      if (!faces.length) return 0;
      // Group by wall so a wall exterior on both sides is finished in one pass
      // (withFaceFinish returns a new list each call, so it must be chained).
      const byWall = new Map<string, WallFaceRange[]>();
      for (const f of faces) {
        const arr = byWall.get(f.wallId) ?? [];
        arr.push(f.face);
        byWall.set(f.wallId, arr);
      }
      commit((d) => {
        d.walls = d.walls.map((w) => {
          const ranges = byWall.get(w.id);
          if (!ranges) return w;
          let next = w;
          for (const face of ranges) {
            next = { ...next, faceFinishes: withFaceFinish(next, face, { color, texture }) };
          }
          return next;
        });
      });
      haptics.tapLight();
      return faces.length;
    },

    // Copy the active storey's shell (walls, their openings and rooms) onto a
    // new storey stacked directly above or below, so levels line up into a real
    // multi-storey house. Furniture is left off — the copy is a blank canvas to
    // furnish. Every id is regenerated and opening.wallId is remapped so the
    // clone is fully independent of the source floor.
    cloneFloor: (direction) => {
      settleStyle();
      const st = get();
      const src = st.floorGeom[st.activeFloorId] ?? geomOf(st);
      const wallIdMap = new Map<string, string>();
      const walls = src.walls.map((w) => {
        const nid = uid();
        wallIdMap.set(w.id, nid);
        return { ...w, id: nid };
      });
      const openings = src.openings.map((o) => ({
        ...o,
        id: uid(),
        wallId: wallIdMap.get(o.wallId) ?? o.wallId,
      }));
      const rooms = src.rooms.map((r) => ({
        ...r,
        id: uid(),
        points: r.points.map((p) => ({ ...p })),
      }));
      const clone: FloorGeom = { walls, rooms, furniture: [], openings, background: null };

      const id = uid();
      const elevations = st.floors.map((f) => f.elevation);
      const elevation =
        direction === 'above'
          ? Math.max(...elevations, 0) + STOREY_HEIGHT
          : Math.min(...elevations, 0) - STOREY_HEIGHT;
      const srcName = st.floors.find((f) => f.id === st.activeFloorId)?.name ?? 'Floor';
      const name = `${srcName} copy`;

      commit((d) => {
        d.floors = [...d.floors, { id, name, elevation }];
        d.floorGeom = { ...d.floorGeom, [id]: clone };
        d.activeFloorId = id;
        d.walls = clone.walls;
        d.rooms = clone.rooms;
        d.furniture = clone.furniture;
        d.openings = clone.openings;
        d.background = clone.background;
      });
      set((s) => ({ selection: { kind: null, id: null }, selectedIds: [], multiPick: false, fitRequest: s.fitRequest + 1 }));
    },

    removeFloor: (id) => {
      const st = get();
      if (st.floors.length <= 1) return; // always keep at least one storey
      const remaining = st.floors.filter((f) => f.id !== id);
      const fallback = remaining[0].id;
      const becomesActive = st.activeFloorId === id ? fallback : st.activeFloorId;
      commit((d) => {
        d.floors = remaining;
        const geom = { ...d.floorGeom };
        delete geom[id];
        d.floorGeom = geom;
        d.activeFloorId = becomesActive;
        const g = geom[becomesActive];
        d.walls = g.walls;
        d.rooms = g.rooms;
        d.furniture = g.furniture;
        d.openings = g.openings;
        d.background = g.background;
      });
      set({ selection: { kind: null, id: null }, selectedIds: [], multiPick: false, fitRequest: get().fitRequest + 1 });
    },

    renameFloor: (id, name) =>
      commit((d) => {
        d.floors = d.floors.map((f) => (f.id === id ? { ...f, name: name.slice(0, 40) || f.name } : f));
      }),

    setFloorHidden: (id, hidden) =>
      commit((d) => {
        d.floors = d.floors.map((f) => {
          if (f.id !== id) return f;
          const { hidden: _was, ...rest } = f;
          void _was;
          return hidden ? { ...rest, hidden: true } : rest;
        });
      }),

    setRoof: (patch) => {
      commit((d) => {
        const topId = roofFloorId(d.floors);
        if (!topId) return;
        const next = patch === null ? undefined : { ...DEFAULT_ROOF, ...roofOf(d.floors), ...patch };
        d.floors = d.floors.map((f) => {
          if (f.id !== topId) return f;
          if (!next) {
            const { roof: _drop, ...rest } = f;
            return rest;
          }
          return { ...f, roof: next };
        });
      });
      // Dollhouse lifts the roof off to look inside, so a roof picked there
      // never appeared, whatever type was chosen. Show what was just picked.
      if (patch !== null && get().view === '3d' && get().dollhouse) {
        set({ dollhouse: false });
        roofHidDollhouse = true;
        toast.info(t('Dollhouse is off so you can see the roof. Turn it back on to look inside.'));
      } else if (patch === null && roofHidDollhouse) {
        // The roof was the only reason Dollhouse went off. With it gone the
        // house would stay closed by flat ceilings that seem to come from
        // nowhere, so open it again.
        roofHidDollhouse = false;
        if (!get().dollhouse) set({ dollhouse: true });
      }
    },

    setFacade: (style) =>
      commit((d) => {
        d.floors = d.floors.map((f) => {
          if (style) return { ...f, facade: style };
          if (!f.facade) return f;
          const { facade: _drop, ...rest } = f;
          return rest;
        });
      }),

    importWalls: (walls, replace = false, openings, clearFloor = false) =>
      commit((d) => {
        if (replace) {
          d.walls = [];
          d.openings = [];
        }
        if (clearFloor) {
          d.rooms = [];
          d.furniture = [];
        }
        d.walls.push(...walls);
        // Openings reference wall ids, so they can only be imported alongside
        // the walls that carry them.
        if (openings?.length) {
          const ids = new Set(walls.map((w) => w.id));
          d.openings.push(...openings.filter((o) => ids.has(o.wallId)));
        }
      }, 'app'),

    /** Drop a ready-to-use square room into an empty project.
     *
     *  The "Start with a room" template: a blank canvas is a hard first step,
     *  and every competitor opens on something you can immediately furnish.
     *
     *  Everything happens in ONE commit so the whole room is a single undo —
     *  calling addWall four times and then detectRoomsFromWalls would leave the
     *  user pressing undo five times to get their blank canvas back. That means
     *  running the detection against the draft rather than through the public
     *  action, which does its own commit. */
    addStarterRoom: (sizeCm = 500) => {
      const { defaultWallHeight, defaultWallThickness } = get();
      const half = sizeCm / 2;
      // Centred on the origin, which is where the editor opens.
      const corners: Point[] = [
        { x: -half, y: -half },
        { x: half, y: -half },
        { x: half, y: half },
        { x: -half, y: half },
      ];
      commit((d) => {
        for (let i = 0; i < corners.length; i++) {
          d.walls.push({
            id: uid(),
            start: corners[i],
            end: corners[(i + 1) % corners.length],
            thickness: defaultWallThickness,
            height: defaultWallHeight,
            color: '#ece6db',
          });
        }
        for (const poly of detectRooms(structuralWalls(d.walls))) {
          if (d.rooms.some((r) => roomMatches(poly, r.points))) continue;
          d.rooms.push({
            id: uid(),
            name: `Room ${d.rooms.length + 1}`,
            points: poly,
            floorMaterial: 'oak',
            color: '#f3ede2',
            auto: true,
          });
        }
      }, 'app');
    },

    detectRoomsFromWalls: () => {
      // A fenced garden is not a room, so boundary runs never close a polygon
      // (syncAutoRooms leaves fences out).
      let added = 0;
      commit((d) => {
        const synced = syncAutoRooms(d.rooms, d.walls);
        d.rooms = synced.rooms;
        added = synced.added;
      }, 'app');
      return added;
    },

    setBackground: (bg) =>
      commit((d) => {
        d.background = bg;
      }, 'app'),

    updateBackground: (patch) =>
      commit((d) => {
        if (!d.background) return;
        const clean = { ...patch };
        if (clean.scale !== undefined && !(clean.scale > 0 && clean.scale < 1000)) delete clean.scale;
        if (clean.opacity !== undefined) clean.opacity = Math.max(0.05, Math.min(1, clean.opacity));
        d.background = { ...d.background, ...clean };
      }),

    straightenBackground: async ({ corners, widthCm, lengthCm }) => {
      const st = get();
      const bg = st.background;
      if (!bg || corners?.length !== 4) return false;
      const floorId = st.activeFloorId;
      const store = backgroundOriginals();
      let source: StoredOriginal = { src: bg.src, imgWidth: bg.imgWidth, imgHeight: bg.imgHeight, scale: bg.scale };
      let originalKey: string | undefined;
      if (bg.straighten) {
        // Re-straighten works from the kept original. Without one (it could not
        // be saved, or was cleared) the current image is all there is.
        const key = bg.straighten.originalKey;
        const orig = key ? await store.get(key) : null;
        if (key && orig) {
          source = orig;
          originalKey = key;
        }
      } else {
        const key = originalKeyFor(projects.getActiveId() ?? `unsaved-${uid()}`, floorId);
        if (await store.put(key, source)) originalKey = key;
      }
      const out = await straightenDeps.warp(source.src, corners, widthCm, lengthCm, {
        width: source.imgWidth,
        height: source.imgHeight,
      });
      // The user may have switched floor or replaced the plan while we worked.
      const now = get();
      if (now.activeFloorId !== floorId || !now.background || now.background.src !== bg.src) return false;
      commit((d) => {
        if (!d.background) return;
        d.background = {
          ...d.background,
          src: out.src,
          imgWidth: out.imgWidth,
          imgHeight: out.imgHeight,
          scale: out.scale,
          straighten: {
            corners: corners.map((p) => ({ x: p.x, y: p.y })) as [Point, Point, Point, Point],
            widthCm,
            lengthCm,
            ...(originalKey ? { originalKey } : {}),
          },
        };
      });
      return true;
    },

    unstraightenBackground: async () => {
      const st = get();
      const bg = st.background;
      const key = bg?.straighten?.originalKey;
      if (!bg || !key) return false;
      const orig = await backgroundOriginals().get(key);
      if (!orig) return false;
      const now = get();
      if (now.activeFloorId !== st.activeFloorId || now.background?.src !== bg.src) return false;
      commit((d) => {
        const cur = d.background;
        if (!cur?.straighten) return;
        // Carry over any rescale since straightening (scaleDesign, the trace
        // tool): the straightened scale is recomputed exactly as rectifiedSize did.
        const sw = cur.straighten;
        const warpScale = (sw.widthCm / cur.imgWidth + sw.lengthCm / cur.imgHeight) / 2;
        const f = warpScale > 0 && cur.scale > 0 ? cur.scale / warpScale : 1;
        const rest: BackgroundPlan = { ...cur };
        delete rest.straighten;
        d.background = {
          ...rest,
          src: orig.src,
          imgWidth: orig.imgWidth,
          imgHeight: orig.imgHeight,
          scale: Number.isFinite(f) && Math.abs(f - 1) > 1e-12 ? orig.scale * f : orig.scale,
        };
      });
      return true;
    },

    canUnstraighten: async () => {
      const key = get().background?.straighten?.originalKey;
      if (!key) return false;
      return (await backgroundOriginals().get(key)) !== null;
    },

    straightenSource: async () => {
      const bg = get().background;
      if (!bg) return null;
      const corners = bg.straighten?.corners;
      const key = bg.straighten?.originalKey;
      const orig = key ? await backgroundOriginals().get(key) : null;
      const img = orig ?? bg;
      return { src: img.src, imgWidth: img.imgWidth, imgHeight: img.imgHeight, ...(orig && corners ? { corners } : {}) };
    },

    newProject: () => {
      settleStyle();
      planHooks.replaced(null);
      const empty = emptySnapshot();
      persist(empty);
      set({
        ...empty,
        selection: { kind: null, id: null },
        selectedIds: [],
        multiPick: false,
        _past: [],
        workView: 'all',
        _future: [],
      });
    },

    loadSample: (sampleId) => {
      settleStyle();
      planHooks.replaced(null);
      const def = (sampleId && SAMPLE_BY_ID[sampleId]) || SAMPLES[0];
      const snap = withFloors(def.build());
      persist(snap);
      set((st) => ({
        ...snap,
        selection: { kind: null, id: null },
        selectedIds: [],
        multiPick: false,
        _past: [],
        workView: 'all',
        _future: [],
        view: '2d',
        fitRequest: st.fitRequest + 1,
      }));
    },

    applyPlanEdit: (geom) =>
      commit((d) => {
        d.walls = geom.walls;
        d.rooms = geom.rooms;
        d.openings = geom.openings;
        d.furniture = geom.furniture;
      }, 'app'),

    applyHomeEdit: ({ floors, floorGeom, activeFloorId }) => {
      commit((d) => {
        d.floors = floors;
        d.floorGeom = floorGeom;
        d.activeFloorId = activeFloorId;
        const { walls, rooms, furniture, openings, background } = floorGeom[activeFloorId];
        Object.assign(d, { walls, rooms, furniture, openings, background });
      }, 'app');
      set({ selection: { kind: null, id: null }, selectedIds: [], multiPick: false });
    },

    tryHomeEdit: ({ floors, floorGeom, activeFloorId }, keeps) => {
      get().settlePreview();
      const st = get();
      const base = st.styleTry?.base ?? snapshotOf(st);
      set({
        ...floorGeom[activeFloorId], floors: normalizeRoofs(floors), floorGeom, activeFloorId,
        styleTry: { id: AI_TRY, base, keeps }, selection: { kind: null, id: null }, selectedIds: [], multiPick: false,
      });
    },

    startPlaying: (goal) => set({ playing: goal }),

    settlePreview: () => {
      const goal = get().playing;
      if (!goal) return;
      get().previewGeom(goal);
      set({ playing: null });
    },

    previewGeom: ({ walls, rooms, openings, furniture }) =>
      set((s) => ({
        walls, rooms, openings, furniture,
        floorGeom: s.floorGeom[s.activeFloorId]
          ? { ...s.floorGeom, [s.activeFloorId]: { ...s.floorGeom[s.activeFloorId], walls, rooms, openings, furniture } }
          : s.floorGeom,
      })),

    previewFurniture: (furniture) =>
      set((s) => ({
        furniture,
        floorGeom: s.floorGeom[s.activeFloorId]
          ? { ...s.floorGeom, [s.activeFloorId]: { ...s.floorGeom[s.activeFloorId], furniture } }
          : s.floorGeom,
      })),

    loadSnapshot: (snap) => {
      settleStyle();
      planHooks.replaced(snap);
      // Tolerate older saves that predate some fields, and lift to multi-floor.
      const full = withFloors({
        walls: snap.walls ?? [],
        rooms: snap.rooms ?? [],
        furniture: snap.furniture ?? [],
        openings: snap.openings ?? [],
        background: snap.background ?? null,
        projectName: snap.projectName ?? 'Imported home',
        floors: snap.floors,
        floorGeom: snap.floorGeom,
        activeFloorId: snap.activeFloorId,
      });
      persist(full);
      set((st) => ({
        ...full,
        selection: { kind: null, id: null },
        selectedIds: [],
        multiPick: false,
        _past: [],
        workView: 'all',
        _future: [],
        fitRequest: st.fitRequest + 1,
      }));
    },

    undo: () => {
      get().settlePreview();
      if (get().styleTry) { get().endHomeStyle(false); return; }
      const { _past } = get();
      if (_past.length === 0) return;
      const prev = _past[_past.length - 1];
      const current = snapshotOf(get());
      persist(prev);
      set((s) => ({
        ...prev,
        _past: s._past.slice(0, -1),
        _future: [current, ...s._future].slice(0, 100),
        selection: { kind: null, id: null },
        selectedIds: [],
        multiPick: false,
      }));
    },

    redo: () => {
      settleStyle();
      const { _future } = get();
      if (_future.length === 0) return;
      const next = _future[0];
      const current = snapshotOf(get());
      persist(next);
      set((s) => ({
        ...next,
        _past: [...s._past, current].slice(-100),
        _future: s._future.slice(1),
        selection: { kind: null, id: null },
        selectedIds: [],
        multiPick: false,
      }));
    },

    canUndo: () => get()._past.length > 0 || !!get().styleTry,
    canRedo: () => get()._future.length > 0,
  };
});
