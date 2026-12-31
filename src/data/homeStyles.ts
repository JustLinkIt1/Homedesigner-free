// "Change out all the furniture placed in the house in one go, by style: an art
// deco home, and then see it in Scandinavian" (the Boss, 31 Dec 2026). What each
// look is made of; src/lib/restyle.ts puts it into a home. Every list starts
// with the piece that says the style best. A piece the online list does not
// have (offline, an old copy) is passed over.

export interface HomeStyle {
  id: string;
  name: string;
  /** Paint for every indoor wall face. */
  wall: string;
  /** Wallpaper, brick or paint for one wall in the living room and each bedroom. */
  accent: { material?: string; color: string };
  /** Material ids: rooms, bathrooms, kitchens (absent: like the other rooms). */
  floor: string;
  wetFloor: string;
  kitchenFloor?: string;
  /** 2D plan tint of the dry rooms. */
  plan: string;
  fronts: string;
  worktop: string;
  /** Paint for the plain rugs and curtains. */
  rug: string;
  curtain: string;
  /** Kind of piece (lib/restyle.ts `styleKind`) to models, best first. */
  pieces: Record<string, readonly string[]>;
}

export const HOME_STYLES: readonly HomeStyle[] = [
  {
    id: 'scandinavian', name: 'Scandinavian', wall: '#f4f2ed', accent: { material: 'paper_ripple', color: '#cee0d9' },
    floor: 'laminate_floor_02', wetFloor: 'floor_tiles_06', plan: '#f6f1e5', fronts: '#f3f2ee', worktop: 'butcher_block_oak', rug: '#ddd7ca', curtain: '#eeeae0',
    pieces: {
      sofa: ['sofa', 'sofa_three_seat', 'sofa_loveseat'], 'corner sofa': ['sofa_sectional_l'], armchair: ['accent_chair', 'pear_swivel'],
      pouf: ['ticking_stack'], bench: ['hall_bench', 'spindle_settle'], stool: ['rush_bar_stool', 'wooden_stool'],
      bed: ['bed_platform_oak', 'bed_king_upholstered'], 'single bed': ['bed_single_upholstered', 'bed_single'], 'bedside table': ['side_table', 'nightstand'],
      'coffee table': ['tripod_nog', 'round_coffee_table'], 'dining chair': ['dining_chair', 'wooden_dining_chair'], 'dining table': ['oak_table', 'dining_table', 'keel_dining'],
      'round table': ['petal_bistro'], desk: ['desk'], 'desk chair': ['office_chair'], console: [],
      storage: ['three_drawer_chest', 'chest_of_drawers', 'six_drawer_dresser', 'spa_linen'], bookcase: ['bookshelf', 'compact_bookshelf'], wardrobe: ['wardrobe'],
      tv: ['tv_media_unit', 'tv_stand'], 'tv unit': ['low_media_console'], 'dressing table': ['dressing_table'], mirror: ['suite_mirror', 'dome_mirror'], 'floor mirror': ['cheval_mirror', 'floor_mirror'],
      'room divider': ['folding_screen'], fireplace: ['wood_stove'], basin: ['maison_lave', 'pedestal_basin'], 'double basin': ['floating_vanity', 'twin_trough'], bathtub: ['bathtub_freestanding', 'freestanding_bathtub'],
      rug: ['rug', 'rug_strand'], 'round rug': ['round_rug'], curtains: ['curtains', 'drape_sage'], wall_art: ['art_estuary', 'art_folds', 'art_vessels'],
      'ceiling light': ['woven_pendant', 'petal_cane', 'pendant'], 'floor lamp': ['cantilever_reader', 'floor_lamp'], 'table lamp': ['table_lamp', 'celery_pleat'], 'wall light': ['wall_sconce', 'shell_uplight'], 'wall panel': ['dune_arch'],
    },
  },
  {
    id: 'art-deco', name: 'Art Deco', wall: '#eadfca', accent: { material: 'paper_fan', color: '#183c3c' },
    floor: 'herringbone_parquet', wetFloor: 'checkered_pavement_tiles', plan: '#efe3cc', fronts: '#1f4342', worktop: 'marble_calacatta', rug: '#1f4a4a', curtain: '#5a1f2b',
    pieces: {
      sofa: ['truffle_pit', 'modern_sofa', 'pavilion_settee'], 'corner sofa': ['truffle_pit', 'modern_wide_sofa'], armchair: ['boudoir_shell', 'valance_chair'],
      pouf: ['saffron_pouf', 'lily_ottoman'], bench: ['channel_banquette', 'boucle_end'], stool: ['saddle_counter'],
      bed: ['cocoon_wing', 'bronze_canopy'], 'single bed': [], 'bedside table': ['tall_side_table', 'bedside_cantilever'],
      'coffee table': ['round_coffee_table', 'accent_table'], 'dining chair': ['rattan_medallion', 'upholstered_dining_chair'], 'dining table': ['keel_dining'],
      'round table': ['petal_bistro', 'round_dining_table'], desk: ['letter_bureau'], 'desk chair': ['harbour_task'], console: [],
      storage: ['marquetry_chest', 'linen_chiffonier', 'curve_end', 'dresser'], bookcase: ['gallery_cupboard', 'worn_bookshelf'], wardrobe: ['dressing_wall', 'cane_armoire'],
      tv: ['tv_stand', 'tv_media_unit'], 'tv unit': ['walnut_console', 'vinyl_console'], 'dressing table': ['deco_powder'], mirror: ['dome_mirror'], 'floor mirror': ['mirror', 'cheval_mirror'],
      'room divider': ['ink_screen'], fireplace: ['classic_fireplace'], basin: ['onyx_column'], 'double basin': ['floating_vanity', 'twin_trough'], bathtub: ['copper_slipper', 'bathtub_freestanding'],
      rug: ['rug', 'bordered_rug'], 'round rug': ['rug_solstice'], curtains: ['drape_suite', 'curtains'], wall_art: ['art_eclipse', 'art_frond', 'wall_swifts'],
      'ceiling light': ['deco_prism', 'brass_pendant', 'cascade_pendant'], 'floor lamp': ['cantilever_reader'], 'table lamp': ['travertine_mushroom', 'lacquer_cap'], 'wall light': ['tiered_fan', 'opal_sconce'], 'wall panel': ['sunburst_inlay'],
    },
  },
  {
    id: 'mid-century', name: 'Mid-century', wall: '#f0e7d6', accent: { material: 'paper_arch', color: '#e6c6ab' },
    floor: 'laminate_floor_03', wetFloor: 'terrazzo_tiles', plan: '#eedfc6', fronts: '#9a6440', worktop: 'quartz_white', rug: '#c9853b', curtain: '#cf9a45',
    pieces: {
      sofa: ['two_seat_sofa', 'cushioned_two_seat_sofa', 'sofa_leather'], 'corner sofa': ['modern_wide_sofa'], armchair: ['lounge_chair', 'armchair'],
      pouf: ['saffron_pouf'], bench: ['hall_bench'], stool: ['saddle_counter', 'bar_stool'],
      bed: ['king_bed', 'bed_double'], 'single bed': ['single_bed_modern', 'bed_single'], 'bedside table': ['floating_bedbox', 'side_table'],
      'coffee table': ['nesting_ovals', 'walnut_coffee_table'], 'dining chair': ['dining_chair', 'modern_dining_chair'], 'dining table': ['keel_dining', 'dining_table'],
      'round table': ['round_dining_table'], desk: ['letter_bureau'], 'desk chair': ['harbour_task'], console: [],
      storage: ['three_drawer_chest', 'marquetry_chest', 'linen_chiffonier', 'curve_end'], bookcase: ['gallery_cupboard', 'worn_bookshelf'], wardrobe: ['dressing_wall', 'cane_armoire'],
      tv: ['tv_stand', 'tv_media_unit'], 'tv unit': ['vinyl_console', 'walnut_console'], 'dressing table': ['dressing_table'], mirror: ['suite_mirror'], 'floor mirror': ['cheval_mirror'],
      'room divider': ['folding_screen'], fireplace: ['hearth_wall'], basin: ['vanity', 'maison_lave'], 'double basin': ['vanity_double', 'twin_trough'], bathtub: ['bathtub_freestanding'],
      rug: ['oxbow_rug', 'rug'], 'round rug': ['rug_solstice', 'round_rug'], curtains: ['curtains'], wall_art: ['art_tapestry', 'art_vessels', 'art_eclipse'],
      'ceiling light': ['constellation_drop', 'brass_pendant', 'pendant'], 'floor lamp': ['cantilever_reader'], 'table lamp': ['lacquer_cap', 'travertine_mushroom'], 'wall light': ['copper_moon', 'gallery_beam'], 'wall panel': ['chevron_marquetry'],
    },
  },
  {
    id: 'industrial', name: 'Industrial', wall: '#cfcdc8', accent: { material: 'brick_wall_001', color: '#9c5a44' },
    floor: 'concrete_floor_worn_02', wetFloor: 'granite_tile', plan: '#dcdcda', fronts: '#303437', worktop: 'butcher_block_oak', rug: '#4c4f54', curtain: '#6b6e72',
    pieces: {
      sofa: ['sofa_leather', 'cushioned_wide_sofa', 'slipcover_sofa'], 'corner sofa': ['sectional_sofa'], armchair: ['lounge_chair', 'loop_sling'],
      pouf: ['ottoman'], bench: ['bench'], stool: ['metal_stool', 'bar_chair'],
      bed: ['king_bed', 'bed_double'], 'single bed': ['single_bed_modern'], 'bedside table': ['bedside_cantilever'],
      'coffee table': ['coffee_table', 'accent_table'], 'dining chair': ['modern_dining_chair', 'slat_dining_chair'], 'dining table': ['dining_table', 'teak_table'],
      'round table': ['round_dining_table'], desk: ['metal_desk'], 'desk chair': ['office_chair'], console: [],
      storage: ['wide_drawer_chest', 'chest_of_drawers'], bookcase: ['worn_bookshelf', 'gallery_cupboard'], wardrobe: ['dressing_wall'],
      tv: ['tv_media_unit', 'tv_stand'], 'tv unit': ['walnut_console'], 'dressing table': ['dressing_table'], mirror: ['dome_mirror'], 'floor mirror': ['floor_mirror'],
      'room divider': [], fireplace: ['wood_stove', 'fireplace_modern'], basin: ['vanity', 'maison_lave'], 'double basin': ['vanity_double'], bathtub: ['freestanding_bathtub', 'bathtub_freestanding'],
      rug: ['rug', 'woven_rug'], 'round rug': ['round_rug'], curtains: ['curtains'], wall_art: ['wall_regulator', 'wall_art'],
      'ceiling light': ['brass_pendant', 'orbit_pendant'], 'floor lamp': ['cantilever_reader'], 'table lamp': ['desk_lamp'], 'wall light': ['gallery_beam', 'maison_barre'], 'wall panel': ['bookmatch_stone'],
    },
  },
  {
    id: 'japandi', name: 'Japandi', wall: '#ebe4d7', accent: { material: 'paper_linen', color: '#ceba9b' },
    floor: 'wood_floor', wetFloor: 'travertine', plan: '#eee5d2', fronts: '#cdb591', worktop: 'travertine', rug: '#c9bda5', curtain: '#e2d8c4',
    pieces: {
      sofa: ['sofa_bed', 'slipcover_sofa', 'cushioned_two_seat_sofa'], 'corner sofa': ['sofa_sectional_l'], armchair: ['loop_sling', 'reading_chaise'],
      pouf: ['ticking_stack'], bench: ['boucle_end', 'hall_bench'], stool: ['rush_bar_stool', 'wooden_stool'],
      bed: ['tatami_island', 'bed_platform_oak'], 'single bed': ['bed_single'], 'bedside table': ['floating_bedbox', 'side_table'],
      'coffee table': ['tripod_nog', 'nesting_ovals'], 'dining chair': ['rope_chair', 'rattan_medallion', 'wooden_dining_chair'], 'dining table': ['keel_dining', 'oak_table'],
      'round table': ['petal_bistro'], desk: ['desk'], 'desk chair': ['office_chair'], console: [],
      storage: ['tea_tansu', 'spa_linen', 'chest_of_drawers', 'three_drawer_chest'], bookcase: ['bookshelf', 'gallery_cupboard'], wardrobe: ['cane_armoire', 'wardrobe'],
      tv: ['tv_media_unit', 'tv_stand'], 'tv unit': ['low_media_console'], 'dressing table': ['dressing_table'], mirror: ['suite_mirror'], 'floor mirror': ['cheval_mirror'],
      'room divider': ['folding_screen'], fireplace: ['hearth_wall', 'fireplace_modern'], basin: ['vanity', 'maison_lave'], 'double basin': ['floating_vanity', 'twin_trough'], bathtub: ['cedar_soak', 'freestanding_bathtub'],
      rug: ['rug', 'rug_shoal'], 'round rug': ['rug_shoal', 'round_rug'], curtains: ['drape_roman', 'curtains'], wall_art: ['art_folds', 'art_frond', 'art_estuary'],
      'ceiling light': ['petal_cane', 'woven_pendant'], 'floor lamp': ['washi_beacon', 'rice_stack'], 'table lamp': ['travertine_mushroom', 'table_lamp'], 'wall light': ['shell_uplight', 'opal_sconce'], 'wall panel': ['shoji_inset', 'reed_panel'],
    },
  },
  {
    id: 'country', name: 'Country', wall: '#f1ead9', accent: { material: 'paper_meadow', color: '#f4e9d8' },
    floor: 'wood_floor_worn', wetFloor: 'brown_floor_tiles', plan: '#f0e4cd', fronts: '#93a48c', worktop: 'butcher_block_oak', rug: '#a9b496', curtain: '#b9c4a8',
    pieces: {
      sofa: ['pavilion_settee', 'sofa_loveseat', 'slipcover_sofa'], 'corner sofa': ['sofa_sectional_l'], armchair: ['valance_chair', 'accent_chair', 'rocking_chair'],
      pouf: ['ticking_stack'], bench: ['spindle_settle', 'window_drawers', 'bench'], stool: ['rush_bar_stool', 'wooden_stool'],
      bed: ['bed_king_upholstered', 'bed_platform_oak'], 'single bed': ['bed_single_upholstered', 'day_bed'], 'bedside table': ['nightstand', 'side_table'],
      'coffee table': ['tea_table', 'accent_table'], 'dining chair': ['rush_chair', 'slat_dining_chair', 'wooden_dining_chair'], 'dining table': ['teak_table', 'oak_table'],
      'round table': ['round_dining_table'], desk: ['letter_bureau'], 'desk chair': ['office_chair'], console: [],
      storage: ['sideboard', 'spice_hutch', 'display_cabinet', 'dresser'], bookcase: ['worn_bookshelf', 'compact_bookshelf'], wardrobe: ['cane_armoire', 'wardrobe'],
      tv: ['tv_stand', 'tv_media_unit'], 'tv unit': ['walnut_console'], 'dressing table': ['dressing_table'], mirror: ['dome_mirror'], 'floor mirror': ['cheval_mirror', 'mirror'],
      'room divider': ['folding_screen'], fireplace: ['wood_stove', 'classic_fireplace'], basin: ['pedestal_basin'], 'double basin': ['floating_vanity', 'twin_trough'], bathtub: ['copper_slipper', 'bathtub_freestanding'],
      rug: ['rug_strand', 'rug_kilim', 'rug'], 'round rug': ['round_rug'], curtains: ['drape_sage', 'drape_pelmet', 'curtains'], wall_art: ['wall_faience', 'art_vessels', 'wall_regulator'],
      'ceiling light': ['woven_pendant', 'cascade_pendant', 'pendant'], 'floor lamp': ['floor_lamp'], 'table lamp': ['celery_pleat'], 'wall light': ['opal_sconce', 'gallery_beam'], 'wall panel': ['salon_panel', 'library_dado'],
    },
  },
];

export const HOME_STYLE_BY_ID: Record<string, HomeStyle> = Object.fromEntries(HOME_STYLES.map((s) => [s.id, s]));
