// Built-in photoreal material library, grouped into families
// like Planner 5D. These are real image textures in public/textures/ (fetched +
// downscaled by scripts/fetch-textures.mjs). Applied to floors via room.texture
// and to walls via wall.texture — the same path as user-uploaded custom images,
// so nothing new is needed to render them.
// Most of the older ones are CC0 from Poly Haven. Those marked "laid" were made for HomeDesigner:
// tools/lay-textures.py cuts boards and tiles from pictures of the bare material and lays them at
// true size. After any change in public/textures run tools/make-swatches.py.

export type MaterialGroup =
  | 'Wood' | 'Tile' | 'Marble & Stone' | 'Concrete' | 'Brick' | 'Plaster' | 'Metal' | 'Wallpaper' | 'Carpet';

export interface Material {
  id: string; // basename in public/textures (no extension)
  name: string;
  group: MaterialGroup;
  target: 'floor' | 'wall' | 'both';
  scaleCm: number; // real-world size the image tiles at
  roughness: number;
  metalness: number;
  color: string; // representative flat colour (2D plan fill + swatch fallback)
  /** Offered as a kitchen worktop (FurnitureItem.worktop) as well. */
  worktop?: true;
  /** The image's grain or boards run down it (along Y) rather than across. A
   *  worktop turns such an image a quarter so the grain follows the run. */
  grainY?: true;
}

/** Resolve a material image to a URL under the app base (relative for Capacitor). */
export const materialUrl = (id: string) => `${import.meta.env.BASE_URL}textures/${id}.webp`;
/** The same image very small, for the pickers. */
export const swatchUrl = (id: string) => `${import.meta.env.BASE_URL}textures/s/${id}.webp`;
/** What a room or a wall face stores for a material. */
export const materialTexture = (m: Material) => ({ src: materialUrl(m.id), scaleCm: m.scaleCm, roughness: m.roughness, metalness: m.metalness });

export const MATERIALS: Material[] = [
  // Wood
  // laid
  { id: 'oak_natural_wide', name: 'Wide Natural Oak', group: 'Wood', target: 'floor', scaleCm: 192, roughness: 0.6, metalness: 0, color: '#c8aa84', grainY: true },
  { id: 'panel_oak', name: 'Oak Wall Panels', group: 'Wood', target: 'wall', scaleCm: 180, roughness: 0.6, metalness: 0, color: '#ccad87', grainY: true },
  { id: 'panel_walnut', name: 'Walnut Wall Panels', group: 'Wood', target: 'wall', scaleCm: 180, roughness: 0.55, metalness: 0, color: '#674833', grainY: true },
  { id: 'fluted_white', name: 'White Fluted Panel', group: 'Wood', target: 'wall', scaleCm: 60, roughness: 0.75, metalness: 0, color: '#e3e0db' },
  { id: 'oak_pale_boards', name: 'Pale Oak Boards', group: 'Wood', target: 'floor', scaleCm: 160, roughness: 0.6, metalness: 0, color: '#dbcab3', grainY: true },
  { id: 'oak_pale_herringbone', name: 'Pale Oak Herringbone', group: 'Wood', target: 'floor', scaleCm: 155.6, roughness: 0.6, metalness: 0, color: '#d8c7af', grainY: true },
  { id: 'oak_pale_chevron', name: 'Pale Oak Chevron', group: 'Wood', target: 'floor', scaleCm: 168, roughness: 0.6, metalness: 0, color: '#d8c6af', grainY: true },
  { id: 'oak_grey_boards', name: 'Grey Oak Boards', group: 'Wood', target: 'floor', scaleCm: 160, roughness: 0.65, metalness: 0, color: '#aba399', grainY: true },
  { id: 'oak_smoked_boards', name: 'Smoked Oak Boards', group: 'Wood', target: 'floor', scaleCm: 160, roughness: 0.6, metalness: 0, color: '#584a3b', grainY: true },
  { id: 'oak_smoked_herringbone', name: 'Smoked Oak Herringbone', group: 'Wood', target: 'floor', scaleCm: 155.6, roughness: 0.6, metalness: 0, color: '#55483a', grainY: true },
  { id: 'walnut_boards', name: 'Walnut Boards', group: 'Wood', target: 'floor', scaleCm: 160, roughness: 0.5, metalness: 0, color: '#6f4c36', grainY: true },
  { id: 'walnut_chevron', name: 'Walnut Chevron', group: 'Wood', target: 'floor', scaleCm: 168, roughness: 0.5, metalness: 0, color: '#684833', grainY: true },
  { id: 'ash_white_boards', name: 'White Ash Boards', group: 'Wood', target: 'floor', scaleCm: 160, roughness: 0.65, metalness: 0, color: '#e5e4df', grainY: true },
  { id: 'barn_boards', name: 'Reclaimed Boards', group: 'Wood', target: 'both', scaleCm: 150, roughness: 0.85, metalness: 0, color: '#877666', grainY: true },
  { id: 'slats_oak', name: 'Oak Slats', group: 'Wood', target: 'wall', scaleCm: 110, roughness: 0.65, metalness: 0, color: '#9a8162', grainY: true },
  { id: 'slats_walnut', name: 'Walnut Slats', group: 'Wood', target: 'wall', scaleCm: 110, roughness: 0.6, metalness: 0, color: '#4e3728', grainY: true },
  { id: 'shiplap_white', name: 'White Wall Boards', group: 'Wood', target: 'wall', scaleCm: 112, roughness: 0.7, metalness: 0, color: '#e0ddd7' },
  // older
  { id: 'wood_floor', name: 'Oak Boards', group: 'Wood', target: 'floor', scaleCm: 200, roughness: 0.6, metalness: 0, color: '#b98d5a', worktop: true, grainY: true },
  { id: 'wood_floor_worn', name: 'Worn Oak', group: 'Wood', target: 'floor', scaleCm: 200, roughness: 0.65, metalness: 0, color: '#a67c4e' },
  { id: 'laminate_floor_02', name: 'Light Laminate', group: 'Wood', target: 'floor', scaleCm: 200, roughness: 0.55, metalness: 0, color: '#c8a877' },
  { id: 'laminate_floor_03', name: 'Walnut Laminate', group: 'Wood', target: 'floor', scaleCm: 200, roughness: 0.55, metalness: 0, color: '#9c7550' },
  { id: 'herringbone_parquet', name: 'Herringbone', group: 'Wood', target: 'floor', scaleCm: 130, roughness: 0.5, metalness: 0, color: '#b07f4e' },
  { id: 'diagonal_parquet', name: 'Diagonal Parquet', group: 'Wood', target: 'floor', scaleCm: 130, roughness: 0.5, metalness: 0, color: '#bb8a58' },
  { id: 'rectangular_parquet', name: 'Block Parquet', group: 'Wood', target: 'floor', scaleCm: 130, roughness: 0.5, metalness: 0, color: '#a97c4d' },
  { id: 'dark_wooden_planks', name: 'Dark Planks', group: 'Wood', target: 'both', scaleCm: 200, roughness: 0.6, metalness: 0, color: '#6f4b2e', worktop: true },
  { id: 'brown_planks_09', name: 'Timber Panel', group: 'Wood', target: 'wall', scaleCm: 200, roughness: 0.7, metalness: 0, color: '#7d5a38' },
  { id: 'butcher_block_oak', name: 'Oak Butcher Block', group: 'Wood', target: 'both', scaleCm: 120, roughness: 0.5, metalness: 0, color: '#c69a62', worktop: true, grainY: true },
  { id: 'walnut_slab', name: 'Walnut', group: 'Wood', target: 'both', scaleCm: 160, roughness: 0.5, metalness: 0, color: '#6b4630', worktop: true },
  // Tile
  // laid
  { id: 'porcelain_white_large', name: 'Large White Tile', group: 'Tile', target: 'both', scaleCm: 240, roughness: 0.35, metalness: 0.02, color: '#e8e6e1' },
  { id: 'porcelain_grey_large', name: 'Large Light Grey Tile', group: 'Tile', target: 'both', scaleCm: 240, roughness: 0.45, metalness: 0.02, color: '#bcbbb7' },
  { id: 'porcelain_greige_large', name: 'Large Greige Tile', group: 'Tile', target: 'both', scaleCm: 240, roughness: 0.45, metalness: 0.02, color: '#c2b7a8' },
  { id: 'tile_white_stack', name: 'White Stacked Tile', group: 'Tile', target: 'both', scaleCm: 90, roughness: 0.4, metalness: 0.03, color: '#eae9e5' },
  { id: 'tile_greige_stack', name: 'Greige Stacked Tile', group: 'Tile', target: 'both', scaleCm: 90, roughness: 0.45, metalness: 0.03, color: '#c3b7a6' },
  { id: 'tile_black_stack', name: 'Black Stacked Tile', group: 'Tile', target: 'both', scaleCm: 90, roughness: 0.45, metalness: 0.03, color: '#37383b' },
  { id: 'zellige_white', name: 'White Zellige', group: 'Tile', target: 'both', scaleCm: 80, roughness: 0.25, metalness: 0.04, color: '#e8e5df' },
  { id: 'zellige_blue', name: 'Blue Zellige', group: 'Tile', target: 'both', scaleCm: 80, roughness: 0.25, metalness: 0.04, color: '#365a7a' },
  { id: 'zellige_blush', name: 'Blush Zellige', group: 'Tile', target: 'both', scaleCm: 80, roughness: 0.25, metalness: 0.04, color: '#e2cabf' },
  { id: 'tile_sage_stack', name: 'Sage Stacked Tile', group: 'Tile', target: 'both', scaleCm: 90, roughness: 0.28, metalness: 0.04, color: '#9bad95' },
  { id: 'tile_finger_white', name: 'White Finger Mosaic', group: 'Tile', target: 'both', scaleCm: 60, roughness: 0.3, metalness: 0.04, color: '#dedcd7' },
  { id: 'tile_scale_teal', name: 'Teal Fish Scale Tile', group: 'Tile', target: 'both', scaleCm: 80, roughness: 0.25, metalness: 0.04, color: '#376f6a' },
  { id: 'terracotta_hex', name: 'Terracotta Hex', group: 'Tile', target: 'both', scaleCm: 100, roughness: 0.75, metalness: 0, color: '#bb7454' },
  { id: 'terracotta_square', name: 'Terracotta Squares', group: 'Tile', target: 'floor', scaleCm: 120, roughness: 0.75, metalness: 0, color: '#be7655' },
  { id: 'tile_star_blue', name: 'Blue Star Cement Tile', group: 'Tile', target: 'both', scaleCm: 80, roughness: 0.7, metalness: 0, color: '#a2a8ab' },
  { id: 'tile_petal_black', name: 'Black Petal Cement Tile', group: 'Tile', target: 'both', scaleCm: 80, roughness: 0.7, metalness: 0, color: '#8a8781' },
  { id: 'tile_leaf_sage', name: 'Garden Cement Tile', group: 'Tile', target: 'both', scaleCm: 80, roughness: 0.7, metalness: 0, color: '#b1a791' },
  { id: 'tile_anthracite', name: 'Anthracite Tile', group: 'Tile', target: 'both', scaleCm: 120, roughness: 0.45, metalness: 0.02, color: '#56595e' },
  // older
  { id: 'floor_tiles_02', name: 'Stone Tile', group: 'Tile', target: 'floor', scaleCm: 60, roughness: 0.35, metalness: 0.05, color: '#cfc9bf' },
  { id: 'floor_tiles_06', name: 'Cream Tile', group: 'Tile', target: 'floor', scaleCm: 60, roughness: 0.35, metalness: 0.05, color: '#d8d4cc' },
  { id: 'long_white_tiles', name: 'Subway White', group: 'Tile', target: 'both', scaleCm: 30, roughness: 0.3, metalness: 0.05, color: '#e8e6e0' },
  { id: 'interior_tiles', name: 'Matte Tile', group: 'Tile', target: 'floor', scaleCm: 60, roughness: 0.4, metalness: 0.04, color: '#c7c2b8' },
  // One 600 x 600 mm tile per image, with its grout joint, so it lays at true size.
  { id: 'porcelain_600', name: 'Large Porcelain Tile', group: 'Tile', target: 'floor', scaleCm: 60, roughness: 0.3, metalness: 0.03, color: '#cbc7c0' },
  { id: 'checkered_pavement_tiles', name: 'Checkerboard', group: 'Tile', target: 'floor', scaleCm: 40, roughness: 0.4, metalness: 0.03, color: '#cfccc6' },
  { id: 'brown_floor_tiles', name: 'Terracotta', group: 'Tile', target: 'floor', scaleCm: 60, roughness: 0.45, metalness: 0.02, color: '#9e7a55' },
  { id: 'hex_tile_white', name: 'White Hex Tile', group: 'Tile', target: 'both', scaleCm: 40, roughness: 0.3, metalness: 0.05, color: '#e9e8e3' },
  { id: 'zellige_green', name: 'Green Zellige', group: 'Tile', target: 'wall', scaleCm: 40, roughness: 0.25, metalness: 0.06, color: '#4f7a66' },
  // Marble & Stone
  // laid
  { id: 'stone_grey_large', name: 'Large Grey Stone', group: 'Marble & Stone', target: 'both', scaleCm: 240, roughness: 0.65, metalness: 0, color: '#8e8e8c' },
  { id: 'marble_checker_green', name: 'Green Marble Checkerboard', group: 'Marble & Stone', target: 'floor', scaleCm: 120, roughness: 0.25, metalness: 0.05, color: '#889289' },
  { id: 'marble_green', name: 'Green Marble', group: 'Marble & Stone', target: 'both', scaleCm: 160, roughness: 0.22, metalness: 0.06, color: '#2d4337' },
  { id: 'marble_rose', name: 'Rose Marble', group: 'Marble & Stone', target: 'both', scaleCm: 160, roughness: 0.25, metalness: 0.05, color: '#d8bbb7' },
  { id: 'marble_gold', name: 'Calacatta Gold', group: 'Marble & Stone', target: 'both', scaleCm: 160, roughness: 0.22, metalness: 0.05, color: '#e3e2dd' },
  { id: 'limestone_flags', name: 'Limestone Flags', group: 'Marble & Stone', target: 'both', scaleCm: 180, roughness: 0.7, metalness: 0, color: '#cdc4b6' },
  // older
  { id: 'marble_01', name: 'White Marble', group: 'Marble & Stone', target: 'both', scaleCm: 120, roughness: 0.22, metalness: 0.08, color: '#ece9e4', worktop: true },
  { id: 'marble_mosaic_tiles', name: 'Marble Mosaic', group: 'Marble & Stone', target: 'floor', scaleCm: 60, roughness: 0.25, metalness: 0.08, color: '#d9d4cc' },
  { id: 'terrazzo_tiles', name: 'Terrazzo', group: 'Marble & Stone', target: 'floor', scaleCm: 90, roughness: 0.4, metalness: 0.03, color: '#d7d2c8' },
  { id: 'granite_tile', name: 'Granite', group: 'Marble & Stone', target: 'floor', scaleCm: 80, roughness: 0.3, metalness: 0.06, color: '#8f8a86' },
  { id: 'granite_tile_02', name: 'Pale Granite', group: 'Marble & Stone', target: 'floor', scaleCm: 80, roughness: 0.3, metalness: 0.06, color: '#a29d98' },
  { id: 'quartz_white', name: 'White Quartz', group: 'Marble & Stone', target: 'both', scaleCm: 120, roughness: 0.3, metalness: 0.04, color: '#ecebe7', worktop: true },
  { id: 'granite_black', name: 'Black Granite', group: 'Marble & Stone', target: 'both', scaleCm: 100, roughness: 0.25, metalness: 0.1, color: '#26272a', worktop: true },
  { id: 'marble_calacatta', name: 'Calacatta Marble', group: 'Marble & Stone', target: 'both', scaleCm: 160, roughness: 0.2, metalness: 0.06, color: '#efece6', worktop: true },
  { id: 'marble_nero', name: 'Nero Marble', group: 'Marble & Stone', target: 'both', scaleCm: 160, roughness: 0.2, metalness: 0.08, color: '#1f1f22', worktop: true },
  { id: 'travertine', name: 'Travertine', group: 'Marble & Stone', target: 'both', scaleCm: 140, roughness: 0.5, metalness: 0.02, color: '#d9c9ad', worktop: true },
  { id: 'slate_dark', name: 'Dark Slate', group: 'Marble & Stone', target: 'both', scaleCm: 120, roughness: 0.6, metalness: 0.04, color: '#3d4247', worktop: true },
  { id: 'terrazzo_slab', name: 'Terrazzo Slab', group: 'Marble & Stone', target: 'both', scaleCm: 110, roughness: 0.35, metalness: 0.03, color: '#dcd6cb', worktop: true },
  // Concrete
  // laid
  { id: 'microcement_white', name: 'White Microcement', group: 'Concrete', target: 'both', scaleCm: 220, roughness: 0.65, metalness: 0, color: '#e5e2dc' },
  { id: 'microcement_grey', name: 'Grey Microcement', group: 'Concrete', target: 'both', scaleCm: 220, roughness: 0.65, metalness: 0, color: '#adadab' },
  { id: 'microcement_charcoal', name: 'Charcoal Microcement', group: 'Concrete', target: 'both', scaleCm: 220, roughness: 0.65, metalness: 0, color: '#6b6c6f' },
  { id: 'microcement', name: 'Microcement', group: 'Concrete', target: 'both', scaleCm: 220, roughness: 0.65, metalness: 0, color: '#beb2a3' },
  { id: 'concrete_board', name: 'Board-Marked Concrete', group: 'Concrete', target: 'wall', scaleCm: 170, roughness: 0.9, metalness: 0, color: '#9b9b99' },
  // older
  { id: 'concrete_floor_worn_02', name: 'Polished Concrete', group: 'Concrete', target: 'both', scaleCm: 200, roughness: 0.8, metalness: 0, color: '#9a9793', worktop: true },
  { id: 'garage_floor', name: 'Sealed Concrete', group: 'Concrete', target: 'floor', scaleCm: 200, roughness: 0.7, metalness: 0.02, color: '#a8a6a2' },
  { id: 'granular_concrete', name: 'Raw Concrete', group: 'Concrete', target: 'both', scaleCm: 200, roughness: 0.9, metalness: 0, color: '#9d9a95' },
  { id: 'concrete_smooth', name: 'Smooth Concrete', group: 'Concrete', target: 'both', scaleCm: 200, roughness: 0.6, metalness: 0.02, color: '#b3b1ad', worktop: true },
  // Brick
  { id: 'brick_wall_001', name: 'Red Brick', group: 'Brick', target: 'wall', scaleCm: 120, roughness: 0.9, metalness: 0, color: '#9c5a44' },
  { id: 'brick_wall_10', name: 'Rustic Brick', group: 'Brick', target: 'wall', scaleCm: 120, roughness: 0.9, metalness: 0, color: '#a86a4e' },
  { id: 'brown_brick_02', name: 'Brown Brick', group: 'Brick', target: 'wall', scaleCm: 120, roughness: 0.9, metalness: 0, color: '#7c5240' },
  // Drawn, not photographed (tools/make-brick-textures.py): a real brick and
  // joint size in stretcher bond, 4 bricks by 12 courses to the image, so 90 cm.
  // Even-toned, for cladding a whole elevation without it turning to noise.
  { id: 'brick_red_stock', name: 'Red Stock Brick', group: 'Brick', target: 'wall', scaleCm: 90, roughness: 0.9, metalness: 0, color: '#a65840' },
  { id: 'brick_buff_stock', name: 'Buff Stock Brick', group: 'Brick', target: 'wall', scaleCm: 90, roughness: 0.9, metalness: 0, color: '#c9aa7a' },
  { id: 'brick_grey_stock', name: 'Grey Stock Brick', group: 'Brick', target: 'wall', scaleCm: 90, roughness: 0.9, metalness: 0, color: '#847f7a' },
  // Drawn (tools/make-modern-textures.py) for the modern flat-roofed house:
  // dry-stacked ledger stone for piers and feature walls, 120 cm to the image,
  // and horizontal cedar boards with a shadow gap, eight boards to 100 cm.
  { id: 'ledgestone', name: 'Stacked Stone', group: 'Marble & Stone', target: 'wall', scaleCm: 120, roughness: 0.95, metalness: 0, color: '#aca9a4' },
  { id: 'cedar_cladding', name: 'Cedar Cladding', group: 'Wood', target: 'wall', scaleCm: 100, roughness: 0.8, metalness: 0, color: '#a87046' },
  { id: 'charred_cladding', name: 'Charred Timber', group: 'Wood', target: 'wall', scaleCm: 100, roughness: 0.72, metalness: 0, color: '#2e2c2b' },
  // Measured from the image: this one is BLUE-painted brick. The swatch shows
  // the photo so users always saw that, but `color` (the untextured fallback)
  // claimed a warm off-white, which is a different hue entirely.
  { id: 'painted_brick', name: 'Painted Brick', group: 'Brick', target: 'wall', scaleCm: 120, roughness: 0.85, metalness: 0, color: '#779ea9' },
  // Plaster
  // laid
  { id: 'limewash_white', name: 'White Limewash', group: 'Plaster', target: 'wall', scaleCm: 260, roughness: 0.95, metalness: 0, color: '#eae5db' },
  { id: 'limewash_greige', name: 'Greige Limewash', group: 'Plaster', target: 'wall', scaleCm: 260, roughness: 0.95, metalness: 0, color: '#c1b6a6' },
  { id: 'limewash_sand', name: 'Sand Limewash', group: 'Plaster', target: 'wall', scaleCm: 260, roughness: 0.95, metalness: 0, color: '#d8c5a7' },
  { id: 'limewash_terracotta', name: 'Terracotta Limewash', group: 'Plaster', target: 'wall', scaleCm: 260, roughness: 0.95, metalness: 0, color: '#cf9983' },
  { id: 'limewash_sage', name: 'Sage Limewash', group: 'Plaster', target: 'wall', scaleCm: 260, roughness: 0.95, metalness: 0, color: '#a2ad97' },
  { id: 'limewash_blue', name: 'Blue Limewash', group: 'Plaster', target: 'wall', scaleCm: 260, roughness: 0.95, metalness: 0, color: '#7e94a5' },
  { id: 'limewash_charcoal', name: 'Charcoal Limewash', group: 'Plaster', target: 'wall', scaleCm: 260, roughness: 0.95, metalness: 0, color: '#6a6b6f' },
  // older
  { id: 'beige_wall_001', name: 'Beige Plaster', group: 'Plaster', target: 'wall', scaleCm: 250, roughness: 0.92, metalness: 0, color: '#ded5c4' },
  { id: 'grey_plaster', name: 'Grey Plaster', group: 'Plaster', target: 'wall', scaleCm: 250, roughness: 0.92, metalness: 0, color: '#b8b4ac' },
  { id: 'plaster_grey_04', name: 'Concrete Plaster', group: 'Plaster', target: 'wall', scaleCm: 250, roughness: 0.92, metalness: 0, color: '#c3bfb7' },
  // Metal
  { id: 'steel_brushed', name: 'Brushed Steel', group: 'Metal', target: 'both', scaleCm: 100, roughness: 0.35, metalness: 0.85, color: '#b9bcc0', worktop: true },
  // Wallpaper: prints drawn for HomeDesigner, one full repeat per image. The id starts
  // with paper_, which DesignScene uses to keep the print lined up around openings.
  { id: 'paper_jungle', name: 'Jungle', group: 'Wallpaper', target: 'wall', scaleCm: 130, roughness: 0.89, metalness: 0, color: '#385b39' },
  { id: 'paper_dreams', name: 'Sleepy Forest', group: 'Wallpaper', target: 'wall', scaleCm: 95, roughness: 0.89, metalness: 0, color: '#e9ddcb' },
  { id: 'paper_crane', name: 'Cranes and Peonies', group: 'Wallpaper', target: 'wall', scaleCm: 140, roughness: 0.89, metalness: 0, color: '#b9c5bf' },
  { id: 'paper_olive', name: 'Olive Branch', group: 'Wallpaper', target: 'wall', scaleCm: 106, roughness: 0.89, metalness: 0, color: '#eee5d3' },
  { id: 'paper_fan', name: 'Green Art Deco Fans', group: 'Wallpaper', target: 'wall', scaleCm: 90, roughness: 0.89, metalness: 0, color: '#183c3c' },
  { id: 'paper_arch', name: 'Terracotta Arches', group: 'Wallpaper', target: 'wall', scaleCm: 155, roughness: 0.89, metalness: 0, color: '#e6c6ab' },
  { id: 'paper_linen', name: 'Grasscloth', group: 'Wallpaper', target: 'wall', scaleCm: 104, roughness: 0.89, metalness: 0, color: '#ceba9b' },
  { id: 'paper_riviera', name: 'Blue Stripes', group: 'Wallpaper', target: 'wall', scaleCm: 70, roughness: 0.89, metalness: 0, color: '#f1e8d8' },
  { id: 'paper_plaid', name: 'Rose Check', group: 'Wallpaper', target: 'wall', scaleCm: 86, roughness: 0.89, metalness: 0, color: '#eee3d7' },
  { id: 'paper_hills', name: 'Blue Hills', group: 'Wallpaper', target: 'wall', scaleCm: 310, roughness: 0.89, metalness: 0, color: '#e6dec9' },
  { id: 'paper_meadow', name: 'Little Flowers', group: 'Wallpaper', target: 'wall', scaleCm: 106, roughness: 0.89, metalness: 0, color: '#f4e9d8' },
  { id: 'paper_ink', name: 'Indigo Flowers', group: 'Wallpaper', target: 'wall', scaleCm: 81, roughness: 0.89, metalness: 0, color: '#24394d' },
  { id: 'paper_ripple', name: 'Pale Green Waves', group: 'Wallpaper', target: 'wall', scaleCm: 125, roughness: 0.89, metalness: 0, color: '#cee0d9' },
  { id: 'paper_reed', name: 'Fine Reed Stripes', group: 'Wallpaper', target: 'wall', scaleCm: 97, roughness: 0.89, metalness: 0, color: '#e5daca' },
  { id: 'paper_orchard', name: 'Fig Garden', group: 'Wallpaper', target: 'wall', scaleCm: 131, roughness: 0.89, metalness: 0, color: '#4c323c' },
  // Carpet (laid)
  { id: 'carpet_plush_greige', name: 'Soft Greige Carpet', group: 'Carpet', target: 'floor', scaleCm: 90, roughness: 1, metalness: 0, color: '#b8aea0' },
  { id: 'carpet_plush_charcoal', name: 'Charcoal Carpet', group: 'Carpet', target: 'floor', scaleCm: 90, roughness: 1, metalness: 0, color: '#545559' },
  { id: 'carpet_wool_loop', name: 'Wool Loop Carpet', group: 'Carpet', target: 'floor', scaleCm: 60, roughness: 1, metalness: 0, color: '#c8b9a4' },
  { id: 'carpet_plush_grey', name: 'Soft Grey Carpet', group: 'Carpet', target: 'floor', scaleCm: 90, roughness: 1, metalness: 0, color: '#a19f9e' },
  { id: 'carpet_plush_sand', name: 'Soft Sand Carpet', group: 'Carpet', target: 'floor', scaleCm: 90, roughness: 1, metalness: 0, color: '#cbb89b' },
  { id: 'carpet_plush_green', name: 'Moss Green Carpet', group: 'Carpet', target: 'floor', scaleCm: 90, roughness: 1, metalness: 0, color: '#5e725f' },
  { id: 'carpet_plush_blue', name: 'Denim Blue Carpet', group: 'Carpet', target: 'floor', scaleCm: 90, roughness: 1, metalness: 0, color: '#506985' },
  { id: 'carpet_sisal', name: 'Sisal', group: 'Carpet', target: 'floor', scaleCm: 60, roughness: 1, metalness: 0, color: '#af9069' },
];

export const MATERIAL_GROUPS: MaterialGroup[] = ['Wood', 'Tile', 'Marble & Stone', 'Carpet', 'Concrete', 'Brick', 'Plaster', 'Metal', 'Wallpaper'];

export const MATERIAL_BY_ID: Record<string, Material> =
  Object.fromEntries(MATERIALS.map((m) => [m.id, m]));

export const floorMaterials = () => MATERIALS.filter((m) => m.target !== 'wall');
export const wallMaterials = () => MATERIALS.filter((m) => m.target !== 'floor');
/** How the AI bar writes a material: its English name in one word, which says more than some file names do. */
export const materialWord = (m: Material) => m.name.toLowerCase().replace(/[^a-z]+/g, '_');
/** The material a word, a name or a file name stands for. */
export const materialByWord = (text: string | null | undefined): Material | undefined => {
  const want = (text ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_');
  return want ? MATERIAL_BY_ID[want] ?? MATERIALS.find((m) => materialWord(m) === want) : undefined;
};
/** The library material a stored texture shows, if it is one. */
export const materialOfTexture = (src: string | undefined): Material | undefined =>
  MATERIAL_BY_ID[/textures\/([a-z0-9_]+)\.webp$/.exec(src ?? '')?.[1] ?? ''];
/** Materials offered for kitchen worktops, in library order. */
export const worktopMaterials = () => MATERIALS.filter((m) => m.worktop);

/** Single shared wall-paint palette (was duplicated in PropertiesPanel + Scene3D). */
export const WALL_PAINTS = [
  '#ece6db', '#ffffff', '#f5efe3', '#e9d8c3', '#dfe5dc', '#cfdce2',
  '#d7c4b7', '#c9cdd4', '#b9c7b3', '#e6c9c9', '#f0d9a8', '#4a5568',
];
