// Core domain types for the home designer.
// All planar coordinates are in centimeters (cm). The 2D editor maps cm -> px
// via a zoom factor; the 3D scene maps cm -> meters (÷100).

export interface Point {
  x: number;
  y: number;
}

/** A user-uploaded texture image (data URL) applied to a wall or floor.
 *  `scaleCm` is the real-world size of one tile of the pattern along either
 *  axis, so a 30x30cm floor tile pattern set to 30 renders at real scale. */
export interface CustomTexture {
  src: string;
  scaleCm: number;
  /** PBR overrides for built-in material-library textures (user uploads leave
   *  these undefined and fall back to sensible per-surface defaults). */
  roughness?: number;
  metalness?: number;
}

/** A normalized stretch of one side of a structural wall. `side` is relative
 * to the wall's start -> end direction: +1 is the left face, -1 the right. */
export interface WallFaceRange {
  start: number;
  end: number;
  side: -1 | 1;
}

/** Paint override for one room-facing stretch of a wall. */
export interface WallFaceFinish extends WallFaceRange {
  color: string;
  texture?: CustomTexture;
}

export interface WallPanel extends WallFaceRange {
  finish: import("../lib/wallPanels").FinishKey;
  width: number;
  tileHeight: number;
  color: string;
  grout: string;
  joint: number; // mm
  bottom: number;
  top: number;
  auto: boolean;
  vertical: boolean;
}

/** How a fence run is built. Ignored unless the wall's `kind` is 'fence'. */
export type FenceStyle = 'picket' | 'privacy' | 'rail' | 'railing' | 'steel' | 'glass' | 'bars';

export interface Wall {
  id: string;
  start: Point;
  end: Point;
  /** Wall thickness in cm. */
  thickness: number;
  /** Wall height in cm. */
  height: number;
  color: string;
  /** Optional custom paint image — overrides `color` in the 3D view. */
  texture?: CustomTexture;
  /** Per-room/per-side finishes. Older projects omit this and keep using the
   * whole-wall color/texture above. */
  faceFinishes?: WallFaceFinish[];
  panels?: WallPanel[];
  /** A boundary run (garden fence, deck railing) rather than a building wall.
   * Absent means 'wall', so every existing project is unchanged. A fence never
   * encloses a room, never carries a roof and is never clad as an exterior
   * face — it renders as posts with slats or rails instead of a solid slab. */
  kind?: 'wall' | 'fence';
  /** Fence appearance. Ignored unless `kind` is 'fence'. */
  fenceStyle?: FenceStyle;
  /** A low structural wall (pony wall / half wall). It still participates in
   * room detection, roofs and walkthrough collision; the flag only changes
   * its editing/rendering behaviour. Older projects omit it and remain full
   * height walls. Mutually exclusive with `kind: 'fence'`. */
  halfWall?: boolean;
  /** Renovation: this wall comes out, or is to be built. Absent: it stays.
   * Nothing but a mark: every wall stays in the plan (src/lib/wallWork.ts). */
  work?: 'remove' | 'new';
}

export interface Room {
  id: string;
  name: string;
  /** Ordered polygon of corner points (cm). */
  points: Point[];
  floorMaterial: string;
  color: string;
  /** True when created by automatic room detection (so re-detection can refresh it). */
  auto?: boolean;
  /** Optional custom floor image — overrides `floorMaterial` in the 3D view. */
  texture?: CustomTexture;
  /**
   * An outdoor surface (patio, deck, driveway, path, lawn) rather than an
   * interior room. Same polygon primitive — it just renders on the ground with
   * no slab beneath and no ceiling above, and takes an outdoor material.
   */
  outdoor?: boolean;
  /** A flat roof slab over this area: a covered balcony, porch or entrance. */
  covered?: boolean;
}

/** Visual/behavioural variant of an opening.
 *  Doors: single (default) / double / sliding / pocket / bifold.
 *  Doorless interior openings (kind 'door', no leaf): passage / arch.
 *  Front doors (shown closed, modelled): front / front_glazed / front_modern / front_spanish.
 *  Windows: standard (default) / french / casement / bay; 'sliding' is shared. */
export type OpeningStyle =
  | 'front'
  | 'front_glazed'
  | 'front_modern'
  | 'front_spanish'
  | 'bay'
  | 'single'
  | 'double'
  | 'sliding'
  | 'pocket'
  | 'bifold'
  | 'garage'
  | 'shutter'
  | 'passage'
  | 'arch'
  | 'standard'
  | 'french'
  | 'casement';

/** A door or window cut into a wall. */
export interface Opening {
  id: string;
  wallId: string;
  type: 'door' | 'window';
  /** Variant: doors are single (default) / double / sliding; windows are
   *  standard (default) / french (full-height). */
  style?: OpeningStyle;
  /** Position of the opening centre along the wall as a 0..1 fraction
   *  (start→end). Stored relative so it survives wall moves, reversals and
   *  scaling. */
  offset: number;
  /** Opening width along the wall (cm). */
  width: number;
  /** Opening height (cm). */
  height: number;
  /** Height of the sill above the floor (cm) — 0 for doors. */
  sill: number;
  /** Bay windows only: how far the bay projects from the wall's centre line (cm). */
  depth?: number;
  /** Mirror a hinged/pocket/sliding opening to the opposite jamb/side. */
  flipHinge?: boolean;
  /** Swing the leaf toward the opposite side of the wall. */
  flipSwing?: boolean;
  /** Frame of a window or glazed door. Absent is the painted white frame;
   *  `black` is slim black steel with a grid of glazing bars; `slim` is black
   *  aluminium round large undivided panes. On a garage door either one makes
   *  it a glazed sectional door: frosted panels in a black grid. */
  frame?: 'black' | 'slim';
}

export interface FurnitureItem {
  id: string;
  /** Catalog key, e.g. "sofa", "bed". */
  type: string;
  name: string;
  /** Center position in plan space (cm). */
  position: Point;
  /** Rotation around the vertical axis, in degrees. */
  rotation: number;
  /** Footprint width (X) and depth (Y) in cm. */
  width: number;
  depth: number;
  /** Height in cm (for 3D). */
  height: number;
  /** Base height above the current floor in cm. Used by wall-mounted and
   * surface-snapped objects; omitted/zero keeps normal floor placement. */
  elevation?: number;
  color: string;
  /** Explicit overrides for models with baked materials and proportional sizing. */
  tinted?: boolean;
  resized?: boolean;
  /** Worktop material id (see data/materials.ts) for kitchen units that carry
   *  a worktop. Absent means the default (`DEFAULT_WORKTOP`). */
  worktop?: string;
  /** Integrated task lighting on a wall cabinet. */
  underLight?: boolean;
  /** Concealed extractor cassette in a wall unit, distinct from a chimney hood. */
  integratedHood?: boolean;
  /** Kitchen-unit fronts: bar handles (default) or handleless, which draws a
   *  dark shadow gap along the top of each front instead. */
  handles?: 'bar' | 'none';
  /** Turning stairs (L, U, spiral): true turns the other way. */
  mirrored?: boolean;
  /** Stairs: which sides carry a handrail, as you walk up. Absent means none,
   *  so stairs in older projects look as they did. */
  railing?: 'left' | 'right' | 'both';
  /** Stairs with a landing (L, U): false leaves out the posts under the
   *  landing, for a landing carried by a wall. Absent means the posts stand. */
  supports?: boolean;
  /** A drawn shape (catalog shape 'slab'): its outline as corner points in
   *  -0.5..0.5 of the item's own width/depth, so moving, rotating and resizing
   *  work exactly as for any object. Absent = the plain rectangle. */
  outline?: Point[];
  /** Pieces with moving parts (lib/motion): 0 or absent as put down, 1 the
   *  other end (a screen rolled up, a sofa folded out), anything between. */
  pose?: number;
}

/** A raster plan (from PDF or image) shown beneath the editor for tracing. */
export interface BackgroundPlan {
  /** Data URL of the rendered image. */
  src: string;
  /** Image natural size in px. */
  imgWidth: number;
  imgHeight: number;
  /** Placement in plan space (cm). */
  x: number;
  y: number;
  /** cm per image pixel — calibrates real-world scale. */
  scale: number;
  rotation: number;
  opacity: number;
  /** Frozen against the trace tool, so a stray tap can't undo a careful
   *  alignment. Purely a guard on trace mode — nothing else moves the plan. */
  locked?: boolean;
  /** Set when the image was straightened (perspective-corrected). The image
   *  itself is the warped one; the un-straightened original lives in
   *  IndexedDB under `originalKey` (absent when it could not be saved, then
   *  there is no "undo straighten"). No image data here. Absent on every
   *  plan saved before 1.22.61. */
  straighten?: BackgroundStraighten;
}

/** How a background was straightened. `corners` (TL, TR, BR, BL) are in the
 *  px of the image that was warped: the original when one was kept. */
export interface BackgroundStraighten {
  corners: [Point, Point, Point, Point];
  widthCm: number;
  lengthCm: number;
  originalKey?: string;
}

export type ToolMode =
  | 'select'
  | 'wall'
  | 'halfWall'
  | 'fence'
  | 'room'
  /** Click corners to draw any outline; it becomes a block you can lift and thicken. */
  | 'shape'
  | 'furniture'
  | 'kitchen'
  | 'pan'
  | 'erase'
  /** Tap walls to mark them: comes out, new, stays. */
  | 'mark'
  | 'measure'
  /** Position/scale/rotate an imported plan. Only offered once one is loaded. */
  | 'trace';

/** A storey: its own walls/rooms/furniture, stacked at `elevation` (cm). */
/** NB: the roof lives on FloorInfo, NOT FloorGeom. FloorGeom is rebuilt from
 *  explicit field lists in several places (geomOf, commit, scaleGeom, cloneFloor);
 *  a new field there would be silently dropped by any call site that missed it.
 *  FloorInfo is always spread whole, so an optional field survives for free. */
export interface FloorInfo {
  id: string;
  name: string;
  /** Base height of this storey above ground, in cm. */
  elevation: number;
  /** Roof sitting on this storey. Absent = no roof (all existing saves). */
  roof?: Roof;
  /** Trim on the outside walls. The same on every storey; absent = plain. */
  facade?: FacadeStyle;
  /** Hidden in 3D. The floor being edited always shows. */
  hidden?: boolean;
}

/** The editable geometry that belongs to a single storey. */
export interface FloorGeom {
  walls: Wall[];
  rooms: Room[];
  furniture: FurnitureItem[];
  openings: Opening[];
  background: BackgroundPlan | null;
}

export type ViewMode = '2d' | '3d';

export interface Selection {
  kind: 'wall' | 'room' | 'furniture' | 'opening' | null;
  id: string | null;
  /** Present when a wall was selected from a specific face in 3D. */
  wallFace?: WallFaceRange;
}

/** Outside wall trim: a plinth round the base, or a plinth and a band under
 *  the top of each storey. */
export type FacadeStyle = 'plinth' | 'bands';

/** Roof shape. `flat` is exact for any footprint and is the safe fallback. */
export type RoofType = 'flat' | 'shed' | 'gable' | 'hip';

/** Roof covering. Procedural (see `getRoofTexture`) — nothing bundled reads as
 *  roofing, and photographic roof sets would add real weight to the APK. */
export type RoofCovering = 'tile' | 'shingle' | 'slate' | 'metal' | 'plain';

export interface Roof {
  type: RoofType;
  /** Pitch in degrees (ignored by `flat`). */
  pitch: number;
  /** Eave overhang beyond the outer wall face, cm. */
  overhang: number;
  /** Deck/fascia thickness, cm. */
  thickness: number;
  covering: RoofCovering;
  /** Real-world size of one covering tile, cm. */
  coveringScaleCm: number;
  color: string;
  /** Roof windows on each slope of the main roof (a gable only). */
  windows?: number;
  /** Height of the parapet wall round a flat roof, cm above the slab. 0 = none. */
  parapet?: number;
  /**
   * Walls (by id) whose stretch of parapet is switched off (customer C).
   * Absent or empty = parapet on every edge, as before. Keyed by wall id so
   * adding or splitting a wall never moves the switch to another edge.
   */
  parapetOff?: string[];
  /**
   * What the fascia and soffit are finished in. Absent = painted off-white
   * boards, as every roof was before. 'roof' = the roof's own colour, which on
   * a flat roof is the deep dark metal fascia of a modern house; a covered
   * porch or patio then carries the same band on.
   */
  fascia?: 'roof';
  /**
   * What the underside of the eaves is lined with. Absent = the same paint as
   * the fascia. 'wood' = cedar boards, on the roof and on any covered porch or
   * patio beside it.
   */
  soffit?: 'wood';
  /** A user-supplied image, which wins over `covering` when present. */
  texture?: CustomTexture;
}
