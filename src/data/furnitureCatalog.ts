// Furniture catalog. Each entry defines default dimensions (cm) and how the
// item is rendered in 3D. Keeping this data-driven makes it trivial to grow.

export type Shape3D =
  | 'box' // simple block (table top, cabinet)
  | 'slab' // a user shape: its item.outline (or a rectangle) extruded to its height
  | 'disc' // a user shape: an ellipse filling width x depth, extruded to its height
  | 'sofa'
  | 'bed'
  | 'chair'
  | 'table'
  | 'lamp'
  | 'led_strip'
  | 'cove_light'
  | 'sconce'
  | 'radiator'
  | 'ext_wall_light'
  | 'ext_bollard'
  | 'ext_uplight'
  | 'spotlight'
  | 'elec_socket'
  | 'elec_socket_double'
  | 'elec_switch'
  | 'elec_data'
  | 'elec_light'
  | 'elec_panel'
  | 'plant'
  | 'rug'
  | 'tv'
  | 'fridge'
  | 'toilet'
  | 'bathtub'
  | 'door'
  | 'window'
  // newly added richer shapes
  | 'bookshelf'
  | 'pendant'
  | 'ceiling_light'
  | 'hung' // a model built with its top at the ceiling: a beam, a pendant on its own cord
  | 'mirror'
  | 'curtains'
  | 'stove'
  | 'sink'
  | 'cabinets'
  | 'counter'
  | 'dishwasher'
  // modular kitchen units (plan symbols; their 3D is KitchenUnit3D)
  | 'oven'
  | 'microwave'
  | 'hood'
  | 'kitchen_corner'
  | 'kitchen_upper_corner'
  | 'exhaust_fan'
  | 'ac_split'
  | 'ac_outdoor'
  | 'shoe_rack'
  | 'showcase'
  | 'shelf'
  | 'washer'
  | 'shower'
  | 'vanity'
  | 'stairs'
  | 'stairs_l'
  | 'stairs_u'
  | 'stairs_spiral'
  | 'ottoman'
  | 'side_table'
  | 'crib'
  | 'monitor'
  | 'desk_lamp'
  | 'wall_art'
  | 'stool'
  // garden shapes (procedural — see getFoliageTexture)
  | 'tree'
  | 'hedge'
  | 'parasol'
  | 'lounger'
  | 'bbq'
  // opening variants (sidebar icons / ghosts only — they place wall openings)
  | 'door_double'
  | 'door_sliding'
  | 'door_pocket'
  | 'door_bifold'
  | 'door_passage'
  | 'door_arch'
  | 'window_french'
  | 'window_sliding'
  | 'window_casement';

/** How the parts of a model move, from the way it is put down (0) to the other end (1). */
export interface ModelMotion {
  /** Names the button: a screen goes up and down, a bed folds out of a sofa. */
  does: 'screen' | 'bed';
  /** From one end to the other. */
  seconds: number;
  /** A clip in the model, played from its start to `seconds`... */
  clip?: string;
  /** ...or named parts, each over its own stretch of the time (seconds). */
  parts?: { node: string; property: 'position.x' | 'position.y' | 'position.z' | 'rotation.x' | 'rotation.y' | 'rotation.z'; from: number; to: number; start: number; end: number }[];
  /** How much further forward (cm) it reaches at the other end. */
  reach?: number;
  /** Seen from straight above at the other end, for the 2D plan. */
  topUrl?: string;
}

export interface CatalogEntry {
  type: string;
  name: string;
  category: string;
  /** default width (X), depth (Y), height (Z) in cm */
  width: number;
  depth: number;
  height: number;
  color: string;
  shape: Shape3D;
  icon: string; // emoji used in the 2D palette / sidebar
  /** Present when this entry places a wall opening instead of furniture. */
  opening?: { kind: 'door' | 'window'; style: import('../types').OpeningStyle; sill: number };
  /** Pro-catalog item: visible to everyone, placement requires the unlock.
   *  Rendering of already-placed pro items is NEVER gated. */
  pro?: true;
  /** Wall-mounted items rest their base this many cm above the floor instead of
   *  on it (e.g. upper kitchen cabinets at 140). Ceiling fixtures use their own
   *  logic and ignore this. */
  mountY?: number;
  /** Preferred placement target. Surface items may rest on furniture; wall
   * items snap to a wall face and use mountY (or the tapped height). */
  placement?: 'floor' | 'surface' | 'wall';
  /** Stands on the floor with its back to a wall, whatever its shape says. */
  back?: true;
  /** Optional reviewed aliases used only for catalogue search. */
  searchTerms?: readonly string[];
  /** Optional real model. Remote catalog entries use an absolute R2 URL while
   *  bundled entries continue to resolve through GltfFurniture's local map. */
  model?: {
    url: string;
    yaw?: number;
    /** Scaling policy. 'contain'/'width'/'depth' scale uniformly (keep the
     *  model's proportions); 'stretch' fills width×depth×height independently —
     *  right for boxy cabinetry authored at the wrong size. */
    fit?: 'contain' | 'width' | 'depth' | 'height' | 'stretch';
    /** Vertical correction in centimetres after grounding the model. */
    offsetY?: number;
    bytes?: number;
    sha256?: string;
    /** Optional higher-detail tier, fetched only by explicit render workflows. */
    renderUrl?: string;
    renderBytes?: number;
    renderSha256?: string;
    /** The model seen from straight above, for the 2D plan. */
    topUrl?: string;
    /** Lightweight catalogue tile rendered from the real cloud model. */
    thumbnailUrl?: string;
    /** Moving parts, and what they do. */
    motion?: ModelMotion;
    source?: {
      name: string;
      url: string;
      author?: string;
      /** 'Original' = drawn for HomeDesigner, not taken from any library. */
      license: 'CC0' | 'AI-generated' | 'Original';
      provider?: 'fal.ai';
      model?: 'fal-ai/hunyuan-3d/v3.1/pro/text-to-3d' | 'fal-ai/hunyuan-3d/v3.1/rapid/text-to-3d';
    };
  };
  /** Set only for entries loaded from the signed-off cloud manifest. */
  cloud?: true;
}

/** Alternate catalog navigation that cuts across rooms. Keep this derived so
 * existing project/catalog data stays backward compatible as the library grows. */
export const CATALOG_GROUP_ORDER = [
  'Seating',
  'Tables',
  'Storage',
  'Beds',
  'Kitchen',
  'Bathroom fixtures',
  'Workspace',
  'Lighting',
  'Electrical',
  'Decor',
  'Outdoor',
  'Shapes',
  'Other',
] as const;

export type CatalogGroup = (typeof CATALOG_GROUP_ORDER)[number];

const SEATING_SHAPES = new Set<Shape3D>(['sofa', 'chair', 'ottoman', 'stool']);
const DECOR_TYPES = new Set([
  'rug', 'round_rug', 'plant', 'large_plant', 'clay_planter', 'mirror',
  'floor_mirror', 'curtains', 'wall_art', 'throw_pillows', 'tv_stand',
]);

export function catalogGroupFor(entry: CatalogEntry): CatalogGroup {
  if (entry.category === 'Shapes') return 'Shapes';
  if (entry.category === 'Outdoor') return 'Outdoor';
  if (entry.category === 'Office') return 'Workspace';
  if (entry.category === 'Lighting') return 'Lighting';
  if (entry.category === 'Electrical') return 'Electrical';
  if (entry.category === 'Bathroom') return 'Bathroom fixtures';
  if (entry.category === 'Kitchen' && !SEATING_SHAPES.has(entry.shape)) return 'Kitchen';
  if (entry.shape === 'bed' || entry.shape === 'crib') return 'Beds';
  if (SEATING_SHAPES.has(entry.shape)) return 'Seating';
  if (entry.shape === 'table' || entry.shape === 'side_table') return 'Tables';
  if (
    entry.shape === 'bookshelf' || entry.shape === 'shoe_rack' || entry.shape === 'showcase' ||
    ['nightstand', 'wardrobe', 'dresser', 'display_cabinet', 'sideboard', 'chest_of_drawers',
      'low_media_console', 'tv_media_unit'].includes(entry.type)
  ) return 'Storage';
  if (DECOR_TYPES.has(entry.type) || entry.category === 'Decor') return 'Decor';
  return 'Other';
}

export const FURNITURE_CATALOG: CatalogEntry[] = [
  // Living room
  { type: 'sofa', name: 'Sofa', category: 'Living', width: 200, depth: 90, height: 80, color: '#6b7a8f', shape: 'sofa', icon: '🛋️' },
  { type: 'armchair', pro: true, name: 'Armchair', category: 'Living', width: 80, depth: 80, height: 80, color: '#8a9bb0', shape: 'chair', icon: '🪑' },
  { type: 'coffee_table', name: 'Coffee Table', category: 'Living', width: 110, depth: 60, height: 40, color: '#9c6b3f', shape: 'table', icon: '🪵' },
  { type: 'tv_stand', name: 'TV', category: 'Living', width: 160, depth: 40, height: 125, color: '#6a4a34', shape: 'tv', icon: '📺', searchTerms: ['television', 'media unit', 'tv stand'] },
  { type: 'rug', name: 'Rug', category: 'Living', width: 200, depth: 140, height: 1, color: '#c98f6a', shape: 'rug', icon: '🟫' },
  { type: 'plant', name: 'Plant', category: 'Living', width: 40, depth: 40, height: 120, color: '#3f7d4f', shape: 'plant', icon: '🪴' },
  { type: 'floor_lamp', name: 'Floor Lamp', category: 'Living', width: 35, depth: 35, height: 160, color: '#d9c27a', shape: 'lamp', icon: '💡' },
  { type: 'bookshelf', name: 'Bookshelf', category: 'Living', width: 90, depth: 30, height: 200, color: '#8a5a30', shape: 'bookshelf', icon: '📚' },
  { type: 'ottoman', name: 'Ottoman', category: 'Living', width: 70, depth: 70, height: 42, color: '#7d8aa0', shape: 'ottoman', icon: '🟦' },
  { type: 'side_table', name: 'Side Table', category: 'Living', width: 45, depth: 45, height: 55, color: '#9c6b3f', shape: 'side_table', icon: '🛋️' },
  { type: 'console', pro: true, name: 'Console Table', category: 'Living', width: 120, depth: 35, height: 80, color: '#7a5a3a', shape: 'table', icon: '🪵' },
  { type: 'lounge_chair', pro: true, name: 'Lounge Chair', category: 'Living', width: 75, depth: 80, height: 75, color: '#7f8a72', shape: 'chair', icon: '🪑' },

  // Bedroom
  { type: 'bed_double', name: 'Double Bed', category: 'Bedroom', width: 160, depth: 210, height: 50, color: '#b6a98f', shape: 'bed', icon: '🛏️' },
  { type: 'bed_single', name: 'Single Bed', category: 'Bedroom', width: 100, depth: 200, height: 50, color: '#b6a98f', shape: 'bed', icon: '🛏️' },
  { type: 'bed_king_upholstered', name: 'Upholstered King Bed', category: 'Bedroom', width: 206, depth: 215, height: 110, color: '#d9cfc0', shape: 'bed', icon: '🛏️', searchTerms: ['king bed', 'headboard', 'boucle bed'] },
  { type: 'bed_platform_oak', name: 'Oak Platform Bed', category: 'Bedroom', width: 170, depth: 215, height: 95, color: '#d4b183', shape: 'bed', icon: '🛏️', searchTerms: ['wooden bed', 'low bed', 'japandi bed'] },
  { type: 'bed_single_upholstered', name: 'Upholstered Single Bed', category: 'Bedroom', width: 111, depth: 205, height: 100, color: '#8fa37e', shape: 'bed', icon: '🛏️', searchTerms: ['kids bed', 'guest bed', 'twin bed'] },
  { type: 'nightstand', name: 'Nightstand', category: 'Bedroom', width: 45, depth: 40, height: 50, color: '#9c6b3f', shape: 'box', icon: '🗄️' },
  { type: 'wardrobe', name: 'Wardrobe', category: 'Bedroom', width: 150, depth: 60, height: 210, color: '#7a5a3a', shape: 'box', icon: '🚪' },
  { type: 'dresser', name: 'Dresser', category: 'Bedroom', width: 120, depth: 50, height: 80, color: '#9c6b3f', shape: 'box', icon: '🗄️' },
  { type: 'crib', pro: true, name: 'Crib', category: 'Bedroom', width: 75, depth: 130, height: 95, color: '#e3d8c4', shape: 'crib', icon: '👶' },
  { type: 'mirror', pro: true, name: 'Wall Mirror', category: 'Bedroom', width: 70, depth: 4, height: 120, color: '#cfe6ef', shape: 'mirror', icon: '🪞' },
  { type: 'curtains', pro: true, name: 'Curtains', category: 'Bedroom', width: 140, depth: 12, height: 220, color: '#cdb89a', shape: 'curtains', icon: '🪟' },

  // Dining / Kitchen
  { type: 'dining_table', name: 'Dining Table', category: 'Dining', width: 160, depth: 90, height: 75, color: '#8a5a30', shape: 'table', icon: '🍽️' },
  { type: 'round_dining_table', pro: true, name: 'Round Table', category: 'Dining', width: 120, depth: 120, height: 75, color: '#9c6b3f', shape: 'table', icon: '🍽️' },
  { type: 'dining_chair', name: 'Dining Chair', category: 'Dining', width: 45, depth: 50, height: 90, color: '#6e5236', shape: 'chair', icon: '🪑' },
  { type: 'fridge', name: 'Refrigerator', category: 'Kitchen', width: 70, depth: 70, height: 180, color: '#d6d9dd', shape: 'fridge', icon: '🧊' },
  { type: 'counter', name: 'Counter', category: 'Kitchen', width: 200, depth: 60, height: 90, color: '#cfd2d6', shape: 'counter', icon: '🍳' },
  { type: 'island', pro: true, name: 'Kitchen Island', category: 'Kitchen', width: 180, depth: 90, height: 90, color: '#bfc3c8', shape: 'counter', icon: '🍳' },
  { type: 'stove', name: 'Stove / Oven', category: 'Kitchen', width: 60, depth: 60, height: 90, color: '#cfd2d6', shape: 'stove', icon: '🍳' },
  { type: 'kitchen_sink', name: 'Kitchen Sink', category: 'Kitchen', width: 90, depth: 60, height: 90, color: '#cfd2d6', shape: 'sink', icon: '🚰' },
  { type: 'cabinets', name: 'Kitchen Cabinets', category: 'Kitchen', width: 120, depth: 35, height: 70, color: '#e6e2da', shape: 'cabinets', icon: '🗄️' },
  // Modular base units — place in a row to build a custom kitchen run (each
  // is a single cabinet whose worktop joins its neighbours').
  { type: 'kitchen_base_cabinet', name: 'Base Cabinet', category: 'Kitchen', width: 55, depth: 60, height: 90, color: '#cfd2d6', shape: 'counter', icon: '🗄️' },
  { type: 'kitchen_drawer_cabinet', pro: true, name: 'Drawer Unit', category: 'Kitchen', width: 55, depth: 60, height: 90, color: '#cfd2d6', shape: 'counter', icon: '🗄️' },
  { type: 'kitchen_corner_cabinet', pro: true, name: 'Corner Cabinet', category: 'Kitchen', width: 90, depth: 90, height: 90, color: '#cfd2d6', shape: 'kitchen_corner', icon: '🗄️', searchTerms: ['L corner unit', 'L-shaped corner', 'corner unit', 'blind corner', 'carousel corner'] },
  { type: 'wall_cabinet', pro: true, name: 'Wall Cabinet', category: 'Kitchen', width: 80, depth: 35, height: 60, color: '#cfd2d6', shape: 'cabinets', icon: '🗄️', mountY: 120 },
  { type: 'kitchen_upper_corner', pro: true, name: 'Corner Wall Cabinet', category: 'Kitchen', width: 60, depth: 60, height: 60, color: '#cfd2d6', shape: 'kitchen_upper_corner', icon: '🗄️', mountY: 145, searchTerms: ['upper corner cupboard', 'L-shaped wall unit'] },
  { type: 'dishwasher', pro: true, name: 'Dishwasher', category: 'Kitchen', width: 60, depth: 60, height: 90, color: '#cfd2d6', shape: 'dishwasher', icon: '🧼' },
  // Modular kitchen units. Every type listed in lib/kitchenUnits.ts renders
  // through one parametric renderer (KitchenUnit3D): `color` is the fronts,
  // and base units carry a worktop whose material is the item's `worktop`.
  { type: 'kitchen_hob_induction', pro: true, name: 'Induction Hob Unit', category: 'Kitchen', width: 60, depth: 60, height: 90, color: '#cfd2d6', shape: 'stove', icon: '🍳' },
  { type: 'kitchen_hob_gas', pro: true, name: 'Gas Hob Unit', category: 'Kitchen', width: 60, depth: 60, height: 90, color: '#cfd2d6', shape: 'stove', icon: '🔥' },
  { type: 'kitchen_oven', pro: true, name: 'Built-under Oven', category: 'Kitchen', width: 60, depth: 60, height: 90, color: '#cfd2d6', shape: 'oven', icon: '♨️' },
  { type: 'kitchen_range_gas', pro: true, name: 'Oven with Gas Hob', category: 'Kitchen', width: 60, depth: 60, height: 90, color: '#cfd2d6', shape: 'stove', icon: '🔥' },
  { type: 'kitchen_fridge_tall', pro: true, name: 'Integrated Fridge-Freezer', category: 'Kitchen', width: 60, depth: 60, height: 210, color: '#cfd2d6', shape: 'fridge', icon: '🧊' },
  { type: 'kitchen_oven_tower', pro: true, name: 'Oven Tower', category: 'Kitchen', width: 60, depth: 60, height: 210, color: '#cfd2d6', shape: 'oven', icon: '♨️' },
  { type: 'kitchen_larder', pro: true, name: 'Larder Unit', category: 'Kitchen', width: 60, depth: 60, height: 210, color: '#cfd2d6', shape: 'cabinets', icon: '🗄️' },
  { type: 'kitchen_wall_microwave', pro: true, name: 'Microwave Wall Cabinet', category: 'Kitchen', width: 60, depth: 35, height: 60, color: '#cfd2d6', shape: 'microwave', icon: '📟', mountY: 120 },
  { type: 'kitchen_hood', pro: true, name: 'Extractor Hood', category: 'Kitchen', width: 60, depth: 50, height: 75, color: '#b9bcc0', shape: 'hood', icon: '💨', mountY: 155, searchTerms: ['chimney', 'kitchen chimney', 'blower', 'range hood', 'cooker hood', 'cooker extractor'] },
  { type: 'exhaust_fan', name: 'Exhaust Fan', category: 'Kitchen', width: 30, depth: 14, height: 30, color: '#e8e9eb', shape: 'exhaust_fan', icon: '🌀', mountY: 190, placement: 'wall', searchTerms: ['extractor fan', 'ventilation fan', 'vent fan', 'bathroom fan', 'exhaust'] },
  { type: 'ac_split', name: 'AC Unit', category: 'Living', width: 90, depth: 24, height: 30, color: '#f4f5f6', shape: 'ac_split', icon: '❄️', mountY: 215, placement: 'wall', searchTerms: ['air conditioner', 'air conditioning', 'aircon', 'split ac', 'ac', 'heat pump', 'climate'] },
  { type: 'shoe_rack', name: 'Shoe Rack', category: 'Living', width: 80, depth: 32, height: 100, color: '#8a5a30', shape: 'shoe_rack', icon: '👟', searchTerms: ['shoe unit', 'shoe cabinet', 'shoe stand', 'shoe storage', 'shoes', 'entryway', 'hallway'] },
  { type: 'crockery_unit', name: 'Crockery Unit', category: 'Living', width: 100, depth: 40, height: 190, color: '#7a5a3a', shape: 'showcase', icon: '🍽️', searchTerms: ['showcase', 'display unit', 'display cabinet', 'china cabinet', 'crockery', 'glass cabinet', 'dresser', 'hutch', 'vitrine'] },
  { type: 'crockery_unit_wall', name: 'Wall Crockery Unit', category: 'Living', width: 100, depth: 32, height: 80, color: '#7a5a3a', shape: 'showcase', icon: '🍽️', mountY: 130, placement: 'wall', searchTerms: ['showcase', 'display unit', 'wall display', 'wall mounted', 'china cabinet', 'crockery', 'glass cabinet', 'vitrine'] },
  { type: 'ac_outdoor', name: 'AC Outdoor Unit', category: 'Outdoor', width: 80, depth: 32, height: 58, color: '#e6e7e8', shape: 'ac_outdoor', icon: '🌬️', searchTerms: ['air conditioner', 'aircon', 'condenser', 'compressor', 'ac', 'heat pump', 'outdoor unit'] },
  { type: 'kitchen_open_shelf', name: 'Open Shelf', category: 'Kitchen', width: 90, depth: 25, height: 45, color: '#b98a56', shape: 'shelf', icon: '🪵', mountY: 120 },
  { type: 'kitchen_open_niche', name: 'Open Niche', category: 'Kitchen', width: 60, depth: 35, height: 45, color: '#b98a56', shape: 'shelf', icon: '🪵', mountY: 120 },
  { type: 'bar_stool', pro: true, name: 'Bar Stool', category: 'Kitchen', width: 38, depth: 38, height: 75, color: '#4a3a28', shape: 'stool', icon: '🪑' },

  // Bathroom
  { type: 'toilet', name: 'Toilet', category: 'Bathroom', width: 40, depth: 65, height: 75, color: '#f2f4f6', shape: 'toilet', icon: '🚽' },
  { type: 'bathtub', name: 'Bathtub', category: 'Bathroom', width: 170, depth: 75, height: 55, color: '#eef1f4', shape: 'bathtub', icon: '🛁' },
  { type: 'sink', name: 'Sink', category: 'Bathroom', width: 60, depth: 45, height: 85, color: '#f2f4f6', shape: 'sink', icon: '🚰' },
  { type: 'shower', name: 'Shower', category: 'Bathroom', width: 90, depth: 90, height: 200, color: '#d4e6ee', shape: 'shower', icon: '🚿' },
  { type: 'vanity', pro: true, name: 'Sink Vanity', category: 'Bathroom', width: 90, depth: 50, height: 85, color: '#7a5a3a', shape: 'vanity', icon: '🪞' },
  { type: 'washer', pro: true, name: 'Washing Machine', category: 'Bathroom', width: 60, depth: 60, height: 85, color: '#e6e8ea', shape: 'washer', icon: '🧺' },

  // Office
  { type: 'desk', name: 'Desk', category: 'Office', width: 140, depth: 70, height: 75, color: '#7a5a3a', shape: 'table', icon: '🖥️' },
  { type: 'office_chair', name: 'Office Chair', category: 'Office', width: 60, depth: 60, height: 110, color: '#2c2c33', shape: 'chair', icon: '🪑' },
  { type: 'office_bookshelf', pro: true, name: 'Office Shelf', category: 'Office', width: 90, depth: 30, height: 200, color: '#8a5a30', shape: 'bookshelf', icon: '📚' },
  { type: 'monitor', pro: true, name: 'Monitor', category: 'Office', width: 60, depth: 18, height: 40, color: '#15151a', shape: 'monitor', icon: '🖥️' },
  { type: 'desk_lamp', pro: true, name: 'Desk Lamp', category: 'Office', width: 18, depth: 18, height: 45, color: '#2c2c33', shape: 'desk_lamp', icon: '💡' },
  { type: 'filing_cabinet', pro: true, name: 'Filing Cabinet', category: 'Office', width: 45, depth: 55, height: 110, color: '#9aa0a6', shape: 'box', icon: '🗄️' },

  // Lighting
  { type: 'pendant', pro: true, name: 'Pendant Light', category: 'Lighting', width: 30, depth: 30, height: 40, color: '#3a3a40', shape: 'pendant', icon: '💡' },
  { type: 'ceiling_light', name: 'Ceiling Light', category: 'Lighting', width: 50, depth: 50, height: 12, color: '#f4f0e4', shape: 'ceiling_light', icon: '💡' },
  { type: 'table_lamp', name: 'Table Lamp', category: 'Lighting', width: 28, depth: 28, height: 55, color: '#e8d49a', shape: 'desk_lamp', icon: '💡' },
  { type: 'spotlight', name: 'Recessed Spotlight', category: 'Lighting', width: 12, depth: 12, height: 8, color: '#fff4e0', shape: 'spotlight', icon: '🔆' },
  { type: 'led_strip', pro: true, name: 'LED Strip', category: 'Lighting', width: 120, depth: 4, height: 3, color: '#ffd9a0', shape: 'led_strip', icon: '➖' },
  // Electrical points: plan symbols for a builder or electrician. The footprint
  // is the size of the SYMBOL on the plan; the 3D plate is drawn at real size.
  { type: 'elec_socket', name: 'Socket', category: 'Electrical', width: 32, depth: 32, height: 9, color: '#f4f4f2', shape: 'elec_socket', icon: '🔌', mountY: 30, placement: 'wall', searchTerms: ['outlet', 'power point', 'plug'] },
  { type: 'elec_socket_double', name: 'Double Socket', category: 'Electrical', width: 32, depth: 32, height: 9, color: '#f4f4f2', shape: 'elec_socket_double', icon: '🔌', mountY: 30, placement: 'wall', searchTerms: ['double outlet', 'twin socket'] },
  { type: 'elec_switch', name: 'Light Switch', category: 'Electrical', width: 32, depth: 32, height: 9, color: '#f4f4f2', shape: 'elec_switch', icon: '🔘', mountY: 105, placement: 'wall' },
  { type: 'elec_data', name: 'Data Point', category: 'Electrical', width: 32, depth: 32, height: 9, color: '#f4f4f2', shape: 'elec_data', icon: '🌐', mountY: 30, placement: 'wall', searchTerms: ['network', 'ethernet', 'internet', 'TV point'] },
  { type: 'elec_light', name: 'Ceiling Light Point', category: 'Electrical', width: 32, depth: 32, height: 4, color: '#f4f4f2', shape: 'elec_light', icon: '💡', searchTerms: ['ceiling rose', 'light fitting'] },
  { type: 'elec_panel', name: 'Fuse Box', category: 'Electrical', width: 40, depth: 12, height: 55, color: '#d9dbde', shape: 'elec_panel', icon: '⚡', mountY: 140, placement: 'wall', searchTerms: ['consumer unit', 'breaker panel', 'distribution board'] },
  { type: 'cove_light', pro: true, name: 'Cove / Niche Light', category: 'Lighting', width: 90, depth: 14, height: 10, color: '#ffe6c0', shape: 'cove_light', icon: '🔅' },
  { type: 'wall_sconce', pro: true, name: 'Wall Sconce', category: 'Lighting', width: 18, depth: 14, height: 30, color: '#ffe9c0', shape: 'sconce', icon: '💡' },
  // Exterior lighting: comes up at dusk with the Lights switch (see Viewer3D/ExteriorLights.tsx).
  { type: 'ext_wall_light', name: 'Outdoor Wall Light', category: 'Lighting', width: 12, depth: 14, height: 24, color: '#2b2e33', shape: 'ext_wall_light', icon: '💡', mountY: 190, placement: 'wall', searchTerms: ['exterior light', 'up down light', 'facade light', 'porch light'] },
  { type: 'ext_bollard', name: 'Bollard Light', category: 'Lighting', width: 14, depth: 14, height: 65, color: '#2b2e33', shape: 'ext_bollard', icon: '💡', searchTerms: ['path light', 'driveway light', 'garden light'] },
  { type: 'ext_uplight', name: 'Garden Uplight', category: 'Lighting', width: 16, depth: 16, height: 9, color: '#2b2e33', shape: 'ext_uplight', icon: '💡', searchTerms: ['spike light', 'tree light', 'ground light', 'spotlight outdoor'] },

  // Decor
  // Hung at eye level. It used to have no mounting height, so every picture stood on the floor.
  { type: 'wall_art', pro: true, name: 'Wall Art', category: 'Decor', width: 80, depth: 4, height: 60, color: '#b0795a', shape: 'wall_art', icon: '🖼️', mountY: 120, placement: 'wall' },
  { type: 'radiator', name: 'Radiator', category: 'Living', width: 100, depth: 10, height: 55, color: '#f1f1ee', shape: 'radiator', icon: '♨️', mountY: 12, placement: 'wall', searchTerms: ['heater', 'heating', 'panel radiator', 'central heating'] },
  { type: 'floor_mirror', pro: true, name: 'Floor Mirror', category: 'Decor', width: 60, depth: 5, height: 170, color: '#cfe6ef', shape: 'mirror', icon: '🪞' },
  { type: 'large_plant', name: 'Large Plant', category: 'Decor', width: 55, depth: 55, height: 170, color: '#346b41', shape: 'plant', icon: '🪴' },
  { type: 'round_rug', pro: true, name: 'Round Rug', category: 'Decor', width: 160, depth: 160, height: 1, color: '#c0738f', shape: 'rug', icon: '🟣' },

  // Stairs. Their geometry lives in src/lib/stairs.ts; the type doubles as the
  // shape so `isStairs(item)` can tell from the type alone.
  { type: 'stairs', name: 'Straight Stairs', category: 'Stairs', width: 100, depth: 250, height: 280, color: '#9aa0a6', shape: 'stairs', icon: '🪜' },
  { type: 'stairs_l', name: 'L-shaped Stairs', category: 'Stairs', width: 240, depth: 320, height: 280, color: '#9aa0a6', shape: 'stairs_l', icon: '🪜' },
  { type: 'stairs_u', name: 'U-shaped Stairs', category: 'Stairs', width: 220, depth: 290, height: 280, color: '#9aa0a6', shape: 'stairs_u', icon: '🪜' },
  { type: 'stairs_spiral', name: 'Spiral Stairs', category: 'Stairs', width: 160, depth: 160, height: 280, color: '#7d848c', shape: 'stairs_spiral', icon: '🌀' },
  // Shapes: plain blocks the user sizes, thickens and lifts (a roof slab over a
  // terrace, a plinth, a shelf, a column). Height is the thickness; "Height
  // above floor" lifts it. Draw shape (tool 'shape') makes any outline.
  { type: 'shape_block', name: 'Block', category: 'Shapes', width: 200, depth: 200, height: 20, color: '#c9c5bd', shape: 'slab', icon: '⬛',
    searchTerms: ['shape', 'slab', 'square', 'rectangle', 'box', 'plinth', 'platform', 'roof slab', 'canopy', 'extrude'] },
  { type: 'shape_round', name: 'Round block', category: 'Shapes', width: 100, depth: 100, height: 20, color: '#c9c5bd', shape: 'disc', icon: '⚪',
    searchTerms: ['shape', 'circle', 'round', 'disc', 'cylinder', 'column', 'pillar', 'extrude'] },

  // Outdoor
  { type: 'patio_table', pro: true, name: 'Bistro Set', category: 'Outdoor', width: 110, depth: 180, height: 90, color: '#8a6f4f', shape: 'table', icon: '🪑' },
  { type: 'patio_chair', name: 'Garden Chair', category: 'Outdoor', width: 55, depth: 55, height: 85, color: '#d8d4c8', shape: 'chair', icon: '🪑' },
  { type: 'bench', name: 'Garden Bench', category: 'Outdoor', width: 150, depth: 50, height: 80, color: '#6e5236', shape: 'sofa', icon: '🪑' },
  // --- Garden set. Procedural shapes (tree/hedge/parasol/lounger/bbq) cost no
  // APK bytes; the rest are CC0 Poly Haven models fetched by fetch-models.mjs.
  { type: 'tree', name: 'Tree', category: 'Outdoor', width: 320, depth: 320, height: 480, color: '#4a7c46', shape: 'tree', icon: '🌳' },
  { type: 'tree_small', name: 'Small Tree', category: 'Outdoor', width: 180, depth: 180, height: 260, color: '#57874f', shape: 'tree', icon: '🌳' },
  { type: 'hedge', name: 'Hedge', category: 'Outdoor', width: 200, depth: 60, height: 120, color: '#3f6b3a', shape: 'hedge', icon: '🌿' },
  { type: 'planter_box', name: 'Planter Box', category: 'Outdoor', width: 90, depth: 40, height: 40, color: '#7a5e40', shape: 'plant', icon: '🪴' },
  { type: 'planter_box_long', pro: true, name: 'Long Planter', category: 'Outdoor', width: 120, depth: 40, height: 40, color: '#7a5e40', shape: 'plant', icon: '🪴' },
  { type: 'parasol', pro: true, name: 'Parasol', category: 'Outdoor', width: 250, depth: 250, height: 240, color: '#c4553f', shape: 'parasol', icon: '⛱️' },
  { type: 'sun_lounger', pro: true, name: 'Sun Lounger', category: 'Outdoor', width: 70, depth: 195, height: 65, color: '#d8d2c4', shape: 'lounger', icon: '🛋️' },
  { type: 'bbq', pro: true, name: 'Barbecue', category: 'Outdoor', width: 70, depth: 60, height: 110, color: '#3f4247', shape: 'bbq', icon: '🔥' },
  { type: 'fire_pit', pro: true, name: 'Fire Pit', category: 'Outdoor', width: 140, depth: 140, height: 40, color: '#6b6660', shape: 'box', icon: '🔥' },
  { type: 'tree_stump', pro: true, name: 'Tree Stump Seat', category: 'Outdoor', width: 60, depth: 60, height: 45, color: '#6f5233', shape: 'box', icon: '🪵' },
  { type: 'garden_lamp', pro: true, name: 'Garden Lamp', category: 'Outdoor', width: 38, depth: 38, height: 190, color: '#4a4a4a', shape: 'lamp', icon: '💡' },
  { type: 'outdoor_bin', pro: true, name: 'Outdoor Bin', category: 'Outdoor', width: 45, depth: 45, height: 70, color: '#6e6e72', shape: 'box', icon: '🗑️' },
  { type: 'watering_can', pro: true, name: 'Watering Can', category: 'Outdoor', width: 30, depth: 20, height: 30, color: '#9aa0a6', shape: 'box', icon: '🪣' },
  { type: 'garden_gnome', pro: true, name: 'Garden Gnome', category: 'Outdoor', width: 25, depth: 25, height: 40, color: '#a8603f', shape: 'box', icon: '🧙' },

  // Realistic CC0 model pack (Poly Haven) — extra furnishings across rooms.
  { type: 'accent_chair', pro: true, name: 'Accent Chair', category: 'Living', width: 70, depth: 72, height: 80, color: '#7f8a72', shape: 'chair', icon: '🪑' },
  { type: 'rocking_chair', pro: true, name: 'Rocking Chair', category: 'Living', width: 62, depth: 95, height: 105, color: '#7a5a3a', shape: 'chair', icon: '🪑' },
  { type: 'round_coffee_table', pro: true, name: 'Round Coffee Table', category: 'Living', width: 90, depth: 90, height: 42, color: '#9c6b3f', shape: 'table', icon: '🪵' },
  { type: 'tall_side_table', pro: true, name: 'Tall Side Table', category: 'Living', width: 42, depth: 42, height: 62, color: '#8a5a30', shape: 'side_table', icon: '🪵' },
  { type: 'accent_table', pro: true, name: 'Accent Table', category: 'Living', width: 60, depth: 60, height: 52, color: '#9c6b3f', shape: 'table', icon: '🪵' },
  { type: 'modern_sofa', pro: true, name: 'Modern Sofa', category: 'Living', width: 200, depth: 92, height: 80, color: '#8a8f96', shape: 'sofa', icon: '🛋️' },
  // HomeDesigner's own sofa and bed pack (tools/blender/furniture_pack.py):
  // built at real-world size, so the footprint fit leaves them at true scale.
  { type: 'sofa_sectional_l', name: 'L-shaped Sectional', category: 'Living', width: 280, depth: 170, height: 82, color: '#d9cfc0', shape: 'sofa', icon: '🛋️', searchTerms: ['L-shaped couch', 'L couch', 'corner sofa', 'sectional', 'chaise'] },
  { type: 'sofa_three_seat', name: 'Three-seat Sofa', category: 'Living', width: 220, depth: 95, height: 82, color: '#55585c', shape: 'sofa', icon: '🛋️', searchTerms: ['couch', '3 seater'] },
  { type: 'sofa_loveseat', name: 'Loveseat', category: 'Living', width: 160, depth: 92, height: 82, color: '#8fa37e', shape: 'sofa', icon: '🛋️', searchTerms: ['two-seat sofa', '2 seater', 'small couch'] },
  { type: 'sofa_leather', name: 'Leather Sofa', category: 'Living', width: 210, depth: 95, height: 86, color: '#b5622f', shape: 'sofa', icon: '🛋️', searchTerms: ['leather couch', 'tan sofa'] },
  { type: 'sofa_bed', name: 'Sofa Bed', category: 'Living', width: 200, depth: 100, height: 89, color: '#55585c', shape: 'sofa', icon: '🛋️', searchTerms: ['couch bed', 'sleeper sofa', 'futon', 'daybed'] },
  { type: 'display_cabinet', pro: true, name: 'Display Cabinet', category: 'Living', width: 100, depth: 45, height: 120, color: '#7a5a3a', shape: 'box', icon: '🗄️' },
  { type: 'sideboard', pro: true, name: 'Sideboard', category: 'Living', width: 120, depth: 45, height: 88, color: '#b7b0a0', shape: 'box', icon: '🗄️' },
  // Luxury pack (3 Dec 2026): modelled in forma (tools/forma), finished in Blender with
  // our own textures (tools/blender/forma_finish.py). Pro, by the Boss's order.
  { type: 'wood_stove', pro: true, name: 'Wood Stove', category: 'Living', width: 60, depth: 50, height: 110, color: '#2a2a2d', shape: 'box', icon: '🔥', searchTerms: ['wood burner', 'log burner', 'fire', 'heater'] },
  { type: 'fireplace_modern', pro: true, name: 'Linear Fireplace', category: 'Living', width: 160, depth: 39, height: 120, color: '#3a3c40', shape: 'box', icon: '🔥', searchTerms: ['fire', 'chimney', 'hearth'] },
  { type: 'piano_upright', pro: true, name: 'Upright Piano', category: 'Living', width: 150, depth: 61, height: 125, color: '#151517', shape: 'box', icon: '🎹', searchTerms: ['music', 'keyboard'] },
  { type: 'wine_cabinet', pro: true, name: 'Wine Cabinet', category: 'Dining', width: 80, depth: 42, height: 180, color: '#5c3a22', shape: 'box', icon: '🍷', searchTerms: ['wine rack', 'bar', 'drinks cabinet'] },
  { type: 'dressing_table', pro: true, name: 'Dressing Table', category: 'Bedroom', width: 110, depth: 45, height: 140, color: '#5c3a22', shape: 'box', icon: '🪞', searchTerms: ['vanity table', 'make-up table', 'mirror'] },
  { type: 'bathtub_freestanding', pro: true, name: 'Freestanding Bath', category: 'Bathroom', width: 170, depth: 88, height: 95, color: '#f2f2f0', shape: 'bathtub', icon: '🛁', searchTerms: ['oval bath', 'soaking tub', 'luxury bath'] },
  { type: 'vanity_double', pro: true, name: 'Double Vanity', category: 'Bathroom', width: 142, depth: 52, height: 97, color: '#b8905e', shape: 'vanity', icon: '🚰', searchTerms: ['his and hers', 'twin basin', 'double sink'] },
  { type: 'hot_tub', pro: true, name: 'Hot Tub', category: 'Outdoor', width: 210, depth: 245, height: 90, color: '#9a6a42', shape: 'box', icon: '♨️', searchTerms: ['jacuzzi', 'spa', 'whirlpool'] },
  { type: 'pergola', pro: true, name: 'Pergola', category: 'Outdoor', width: 300, depth: 300, height: 250, color: '#9e7347', shape: 'box', icon: '⛩️', searchTerms: ['arbour', 'gazebo', 'shade'] },
  { type: 'outdoor_sofa', pro: true, name: 'Outdoor Sofa', category: 'Outdoor', width: 200, depth: 85, height: 74, color: '#9e7347', shape: 'sofa', icon: '🛋️', searchTerms: ['garden sofa', 'patio sofa', 'lounge'] },
  // Spanish pack (6 Dec 2026): each piece was first drawn alone by the AI render model
  // from a finished render, then modelled to match (tools/blender/spanish_pack.py).
  { type: 'rope_chair', pro: true, name: 'Rope Dining Chair', category: 'Outdoor', width: 62, depth: 61, height: 83, color: '#d9c9a8', shape: 'chair', icon: '🪑', searchTerms: ['outdoor chair', 'garden armchair', 'patio chair', 'teak chair', 'woven chair'] },
  { type: 'teak_table', pro: true, name: 'Teak Dining Table', category: 'Outdoor', width: 220, depth: 100, height: 75, color: '#c9a878', shape: 'table', icon: '🪑', searchTerms: ['outdoor table', 'garden table', 'patio table', 'table for eight'] },
  { type: 'porch', pro: true, name: 'Covered Porch', category: 'Outdoor', width: 400, depth: 289, height: 274, color: '#5a4030', shape: 'box', icon: '⛩️', searchTerms: ['porche', 'veranda', 'loggia', 'canopy', 'lean-to', 'pergola'] },
  { type: 'terracotta_urn', pro: true, name: 'Terracotta Urn', category: 'Outdoor', width: 75, depth: 61, height: 66, color: '#c9825c', shape: 'box', icon: '🏺', searchTerms: ['pot', 'planter', 'amphora', 'clay pot'] },
  { type: 'olive_tree_pot', pro: true, name: 'Olive Tree in Pot', category: 'Outdoor', width: 130, depth: 130, height: 190, color: '#8a9a78', shape: 'tree', icon: '🫒', searchTerms: ['olive', 'potted tree', 'mediterranean'] },
  { type: 'lavender', pro: true, name: 'Lavender', category: 'Outdoor', width: 80, depth: 77, height: 60, color: '#8a70b8', shape: 'plant', icon: '🪻', searchTerms: ['bush', 'shrub', 'flowers', 'mediterranean'] },
  { type: 'feather_grass', pro: true, name: 'Feather Grass', category: 'Outdoor', width: 92, depth: 95, height: 115, color: '#cdbf9a', shape: 'plant', icon: '🌾', searchTerms: ['ornamental grass', 'pampas', 'stipa'] },
  { type: 'wall_lantern', pro: true, name: 'Wall Lantern', category: 'Lighting', width: 24, depth: 27, height: 56, color: '#1c1c1e', shape: 'ext_wall_light', icon: '🏮', mountY: 165, placement: 'wall', searchTerms: ['porch light', 'exterior light', 'coach lamp', 'sconce outdoor'] },
  { type: 'path_light', pro: true, name: 'Path Light', category: 'Lighting', width: 13, depth: 13, height: 56, color: '#1c1c1e', shape: 'ext_bollard', icon: '💡', searchTerms: ['bollard', 'garden light', 'driveway light'] },
  { type: 'rush_chair', pro: true, name: 'Rush Seat Chair', category: 'Dining', width: 44, depth: 51, height: 104, color: '#4a3020', shape: 'chair', icon: '🪑', searchTerms: ['ladder back chair', 'farmhouse chair', 'woven seat'] },
  // Modern pack (7 Dec 2026): what a flat-roofed modern house stands in, seen in
  // the AI render and modelled to match (tools/blender/modern_pack.py).
  { type: 'stone_pier', pro: true, name: 'Stone Pier', category: 'Outdoor', width: 60, depth: 60, height: 275, color: '#aca9a4', shape: 'box', icon: '🧱', searchTerms: ['column', 'pillar', 'porch post', 'stacked stone', 'ledgestone'] },
  { type: 'boulder', pro: true, name: 'Boulder', category: 'Outdoor', width: 95, depth: 72, height: 52, color: '#6a6866', shape: 'box', icon: '🪨', searchTerms: ['rock', 'stone', 'landscape rock', 'basalt'] },
  { type: 'boxwood_ball', pro: true, name: 'Boxwood Ball', category: 'Outdoor', width: 75, depth: 75, height: 70, color: '#3f5a36', shape: 'plant', icon: '🌳', searchTerms: ['shrub', 'bush', 'topiary', 'buxus', 'hedge ball'] },
  { type: 'planter_grass', pro: true, name: 'Grass Planter', category: 'Outdoor', width: 161, depth: 76, height: 120, color: '#2a2b2e', shape: 'box', icon: '🌾', searchTerms: ['trough', 'planter box', 'ornamental grass', 'modern planter'] },
  // Spanish interior pack (6 Dec 2026): the pieces of the AI render's living room, dining
  // room and kitchen, modelled to match (tools/blender/interior_pack.py).
  { type: 'slipcover_sofa', pro: true, name: 'Linen Slipcover Sofa', category: 'Living', width: 180, depth: 95, height: 86, color: '#55585c', shape: 'sofa', icon: '🛋️', searchTerms: ['couch', 'loose cover sofa', 'two seater', 'loveseat', 'grey sofa'] },
  { type: 'woven_pendant', pro: true, name: 'Woven Pendant', category: 'Lighting', width: 54, depth: 54, height: 110, color: '#c8964f', shape: 'hung', icon: '💡', searchTerms: ['rattan lamp', 'wicker pendant', 'hanging lamp', 'lantern'] },
  { type: 'brass_pendant', pro: true, name: 'Brass Dome Pendant', category: 'Lighting', width: 47, depth: 47, height: 100, color: '#b8873a', shape: 'hung', icon: '💡', searchTerms: ['hanging lamp', 'island light', 'gold pendant'] },
  { type: 'ceiling_beam', pro: true, name: 'Ceiling Beam', category: 'Decor', width: 400, depth: 20, height: 22, color: '#3c2a1c', shape: 'hung', icon: '🪵', searchTerms: ['timber beam', 'exposed beam', 'rafter', 'joist', 'viga'] },
  { type: 'oak_table', pro: true, name: 'Oak Dining Table', category: 'Dining', width: 220, depth: 95, height: 76, color: '#c9a878', shape: 'table', icon: '🪑', searchTerms: ['table for eight', 'farmhouse table', 'wooden table'] },
  { type: 'rush_bar_stool', pro: true, name: 'Rush Bar Stool', category: 'Kitchen', width: 40, depth: 40, height: 66, color: '#4a3020', shape: 'stool', icon: '🪑', searchTerms: ['counter stool', 'island stool', 'woven stool'] },
  { type: 'shaker_island', pro: true, name: 'Shaker Island', category: 'Kitchen', width: 180, depth: 90, height: 92, color: '#bdbdb5', shape: 'counter', icon: '🍳', searchTerms: ['kitchen island', 'marble island', 'breakfast bar'] },
  { type: 'walnut_console', pro: true, name: 'Walnut Media Console', category: 'Living', width: 180, depth: 45, height: 50, color: '#5a3b26', shape: 'box', icon: '🗄️', searchTerms: ['tv unit', 'sideboard', 'lowboard', 'tv stand'] },
  { type: 'walnut_coffee_table', pro: true, name: 'Walnut Coffee Table', category: 'Living', width: 110, depth: 70, height: 34, color: '#5a3b26', shape: 'table', icon: '🪵', searchTerms: ['low table', 'centre table'] },
  { type: 'retro_fridge', pro: true, name: 'Retro Fridge', category: 'Kitchen', width: 60, depth: 68, height: 172, color: '#e4dcc6', shape: 'fridge', icon: '🧊', searchTerms: ['refrigerator', 'fridge freezer', 'fifties fridge', 'cream fridge'] },
  { type: 'worn_bookshelf', pro: true, name: 'Rustic Bookshelf', category: 'Living', width: 90, depth: 30, height: 180, color: '#8a5a30', shape: 'bookshelf', icon: '📚' },
  { type: 'tea_table', pro: true, name: 'Tea Table', category: 'Living', width: 100, depth: 60, height: 38, color: '#6f4b2e', shape: 'table', icon: '🪵' },
  { type: 'wooden_dining_chair', pro: true, name: 'Wooden Chair', category: 'Dining', width: 45, depth: 50, height: 95, color: '#8a5a30', shape: 'chair', icon: '🪑' },
  { type: 'bar_chair', pro: true, name: 'Bar Chair', category: 'Kitchen', width: 40, depth: 40, height: 98, color: '#6e6e72', shape: 'stool', icon: '🪑' },
  { type: 'wooden_stool', pro: true, name: 'Wooden Stool', category: 'Kitchen', width: 35, depth: 35, height: 46, color: '#9c6b3f', shape: 'stool', icon: '🪑' },
  { type: 'metal_stool', pro: true, name: 'Metal Stool', category: 'Kitchen', width: 36, depth: 36, height: 66, color: '#6e6e72', shape: 'stool', icon: '🪑' },
  { type: 'chest_of_drawers', pro: true, name: 'Chest of Drawers', category: 'Bedroom', width: 90, depth: 45, height: 95, color: '#7a5a3a', shape: 'box', icon: '🗄️' },
  { type: 'day_bed', pro: true, name: 'Day Bed', category: 'Bedroom', width: 100, depth: 200, height: 60, color: '#b6a98f', shape: 'bed', icon: '🛏️' },
  { type: 'metal_desk', pro: true, name: 'Metal Desk', category: 'Office', width: 140, depth: 70, height: 75, color: '#6e6e72', shape: 'table', icon: '🪵' },
  { type: 'throw_pillows', pro: true, name: 'Throw Pillows', category: 'Decor', width: 55, depth: 45, height: 22, color: '#cbb89a', shape: 'box', icon: '🛋️' },
  { type: 'clay_planter', pro: true, name: 'Clay Planter', category: 'Decor', width: 40, depth: 40, height: 45, color: '#a5673f', shape: 'plant', icon: '🪴' },
  { type: 'picnic_table', pro: true, name: 'Picnic Table', category: 'Outdoor', width: 150, depth: 140, height: 75, color: '#9c7a4f', shape: 'table', icon: '🪑' },

  // Openings (placed on walls)
  { type: 'door', name: 'Door', category: 'Openings', width: 90, depth: 12, height: 205, color: '#a9744f', shape: 'door', icon: '🚪', opening: { kind: 'door', style: 'single', sill: 0 } },
  // Front doors are shown closed and are real models (public/models/doors,
  // built by tools/blender/front_doors.py). Free: every house needs one.
  { type: 'front_door', name: 'Front Door', category: 'Openings', width: 95, depth: 12, height: 210, color: '#ececea', shape: 'door', icon: '🚪', opening: { kind: 'door', style: 'front', sill: 0 } },
  { type: 'front_door_glazed', name: 'Glazed Front Door', category: 'Openings', width: 95, depth: 12, height: 210, color: '#80502a', shape: 'door', icon: '🚪', opening: { kind: 'door', style: 'front_glazed', sill: 0 } },
  { type: 'front_door_modern', name: 'Modern Front Door', category: 'Openings', width: 100, depth: 12, height: 215, color: '#2a2c2f', shape: 'door', icon: '🚪', opening: { kind: 'door', style: 'front_modern', sill: 0 } },
  // Six oak panels and a black iron lever (tools/blender/spanish_door.py). Pro, with the rest of the Spanish pack.
  { type: 'front_door_spanish', pro: true, name: 'Spanish Oak Front Door', category: 'Openings', width: 95, depth: 12, height: 210, color: '#a8743c', shape: 'door', icon: '🚪', searchTerms: ['wooden', 'wood', 'rustic', 'farmhouse', 'mediterranean', 'entrance'], opening: { kind: 'door', style: 'front_spanish', sill: 0 } },
  { type: 'double_door', pro: true, name: 'Double Door', category: 'Openings', width: 160, depth: 12, height: 205, color: '#a9744f', shape: 'door_double', icon: '🚪', opening: { kind: 'door', style: 'double', sill: 0 } },
  { type: 'sliding_door', pro: true, name: 'Sliding Door', category: 'Openings', width: 180, depth: 12, height: 210, color: '#9db4c4', shape: 'door_sliding', icon: '🚪', opening: { kind: 'door', style: 'sliding', sill: 0 } },
  // The door onto a patio/deck. Free on purpose: the outdoor areas and the
  // garden set are free, so the way OUT to them must not be paywalled.
  { type: 'patio_slider', name: 'Patio Slider', category: 'Openings', width: 300, depth: 12, height: 220, color: '#bfe3f2', shape: 'door_sliding', icon: '🚪', opening: { kind: 'door', style: 'sliding', sill: 0 } },
  { type: 'passage', name: 'Open Passage', category: 'Openings', width: 100, depth: 12, height: 205, color: '#e8e2d5', shape: 'door_passage', icon: '⬜', opening: { kind: 'door', style: 'passage', sill: 0 } },
  { type: 'archway', pro: true, name: 'Archway', category: 'Openings', width: 120, depth: 12, height: 215, color: '#e8e2d5', shape: 'door_arch', icon: '⛩️', opening: { kind: 'door', style: 'arch', sill: 0 } },
  { type: 'pocket_door', pro: true, name: 'Pocket Door', category: 'Openings', width: 90, depth: 12, height: 205, color: '#b9a58c', shape: 'door_pocket', icon: '🚪', opening: { kind: 'door', style: 'pocket', sill: 0 } },
  { type: 'bifold_door', pro: true, name: 'Bifold Door', category: 'Openings', width: 90, depth: 12, height: 205, color: '#a9744f', shape: 'door_bifold', icon: '🚪', opening: { kind: 'door', style: 'bifold', sill: 0 } },
  { type: 'window', name: 'Window', category: 'Openings', width: 120, depth: 12, height: 120, color: '#bfe3f2', shape: 'window', icon: '🪟', opening: { kind: 'window', style: 'standard', sill: 90 } },
  // A bay projects from the outside wall; see src/lib/bayWindow.ts.
  { type: 'bay_window', name: 'Bay Window', category: 'Openings', width: 220, depth: 12, height: 135, color: '#bfe3f2', shape: 'window', icon: '🪟', opening: { kind: 'window', style: 'bay', sill: 85 } },
  { type: 'french_window', pro: true, name: 'French Window', category: 'Openings', width: 180, depth: 12, height: 220, color: '#bfe3f2', shape: 'window_french', icon: '🪟', opening: { kind: 'window', style: 'french', sill: 0 } },
  { type: 'sliding_window', pro: true, name: 'Sliding Window', category: 'Openings', width: 150, depth: 12, height: 120, color: '#bfe3f2', shape: 'window_sliding', icon: '🪟', opening: { kind: 'window', style: 'sliding', sill: 90 } },
  { type: 'casement_window', pro: true, name: 'Casement Window', category: 'Openings', width: 60, depth: 12, height: 120, color: '#bfe3f2', shape: 'window_casement', icon: '🪟', opening: { kind: 'window', style: 'casement', sill: 90 } },
];

/** Values accepted by the private Model Studio for new furniture. Derive these
 * from the shipped catalogue so the production tool cannot drift into a room
 * category or renderer shape that the app does not already understand. */
// User shapes are drawn, not modelled: they are no publishing target.
const publishable = (entry: CatalogEntry) => !entry.opening && entry.category !== 'Shapes';
export const PUBLISHABLE_CATALOG_CATEGORIES = [
  ...new Set(FURNITURE_CATALOG.filter(publishable).map((entry) => entry.category)),
] as readonly string[];

export const PUBLISHABLE_CATALOG_SHAPES = [
  ...new Set(FURNITURE_CATALOG.filter(publishable).map((entry) => entry.shape)),
] as readonly Shape3D[];

/** A user shape (Block, Round block or a drawn outline). */
export function isUserShape(type: string): boolean {
  return CATALOG_BY_TYPE[type]?.category === 'Shapes';
}

/** Default wall thickness (cm) — single source for the store default and the
 *  bundled samples, so a future change can't make them diverge. */
export const DEFAULT_WALL_THICKNESS = 12;

export const CATALOG_BY_TYPE: Record<string, CatalogEntry> = Object.fromEntries(
  FURNITURE_CATALOG.map((e) => [e.type, e]),
);

export type FloorKind = 'wood' | 'tile' | 'carpet' | 'concrete' | 'marble';

export interface FloorMaterial {
  id: string;
  name: string;
  color: string;
  kind: FloorKind;
  /** Photoreal texture id in public/textures (see data/materials.ts) — drives
   *  both the 3D surface and the 2D plan fill. Omitted for carpets, which read
   *  cleaner as a flat colour top-down than as a stretched fibre photo. */
  texture?: string;
  /** Outdoor hardscape surface (Phase C). Rendered procedurally from
   *  `GroundKind` rather than a bundled photo, and only offered for rooms
   *  flagged `outdoor`. */
  ground?: 'grass' | 'gravel' | 'paving' | 'decking' | 'asphalt';
}

export const FLOOR_MATERIALS: FloorMaterial[] = [
  { id: 'oak', name: 'Oak Wood', color: '#c9a36b', kind: 'wood', texture: 'wood_floor' },
  { id: 'walnut', name: 'Walnut', color: '#6f4b2e', kind: 'wood', texture: 'dark_wooden_planks' },
  { id: 'tile_white', name: 'White Tile', color: '#e8e8ea', kind: 'tile', texture: 'floor_tiles_06' },
  { id: 'tile_grey', name: 'Grey Tile', color: '#b9bcc0', kind: 'tile', texture: 'interior_tiles' },
  { id: 'concrete', name: 'Concrete', color: '#9a9ca0', kind: 'concrete', texture: 'concrete_floor_worn_02' },
  { id: 'carpet_beige', name: 'Beige Carpet', color: '#d8cab0', kind: 'carpet' },
  { id: 'carpet_grey', name: 'Grey Carpet', color: '#9c9ea3', kind: 'carpet' },
  { id: 'marble', name: 'Marble', color: '#eceef0', kind: 'marble', texture: 'marble_01' },
];

/** Outdoor hardscape surfaces for rooms flagged `outdoor` (Phase C). Kept in the
 *  same shape as FLOOR_MATERIALS so the 2D plan fill, the swatch grid and
 *  `room.floorMaterial` all keep working with no special cases. */
export const OUTDOOR_MATERIALS: FloorMaterial[] = [
  { id: 'out_paving', name: 'Paving', color: '#c9c5bd', kind: 'tile', ground: 'paving' },
  { id: 'out_deck', name: 'Decking', color: '#9c7a52', kind: 'wood', ground: 'decking' },
  { id: 'out_gravel', name: 'Gravel', color: '#d3cab8', kind: 'concrete', ground: 'gravel' },
  { id: 'out_asphalt', name: 'Asphalt', color: '#4a4a4d', kind: 'concrete', ground: 'asphalt' },
  { id: 'out_lawn', name: 'Lawn', color: '#7c9455', kind: 'concrete', ground: 'grass' },
];

export const OUTDOOR_BY_ID: Record<string, FloorMaterial> =
  Object.fromEntries(OUTDOOR_MATERIALS.map((m) => [m.id, m]));

export const FLOOR_BY_ID: Record<string, FloorMaterial> =
  Object.fromEntries([...FLOOR_MATERIALS, ...OUTDOOR_MATERIALS].map((m) => [m.id, m]));
