// Architectural top-view plan symbols for every furniture shape, as SVG path
// data in a normalized 100×100 viewbox (y=0 is the item's back, matching the
// 3D meshes' orientation). One source of truth rendered two ways: Konva
// <Path> on the plan canvas and plain <svg> in the catalog sidebar — replacing
// the emoji icons that made the 2D editor read as a toy.

import type { Shape3D } from '../data/furnitureCatalog';
import { stairIconPaths } from './stairs';
import { cornerArm, cornerFootprint } from './kitchenUnits';

/** Base-run depth the corner unit's arms match, cm. */
export const CORNER_RUN_DEPTH = 60;

/**
 * L-shaped corner unit, drawn at its real size: the outline, the worktop's
 * front edge along both inside faces, and a pull on each door. Coordinates are
 * centred on the unit; `s`, `ox`, `oy` map them into another box (the icon).
 */
export function cornerSymbolPaths(w: number, d: number, mirrored = false, s = 1, ox = 0, oy = 0, run = CORNER_RUN_DEPTH): SymbolPath[] {
  const sx = mirrored ? -1 : 1;
  const P = (x: number, y: number) => `${(ox + x * sx * s).toFixed(2)},${(oy + y * s).toFixed(2)}`;
  const a = cornerArm(w, d, run);
  const xl = -w / 2, xr = w / 2, yb = -d / 2, yf = d / 2;
  const xi = xl + a, yi = yb + a;
  const e = Math.min(8, a * 0.14); // worktop overhang line, inset from the edge
  const outline = cornerFootprint(w, d, run)
    .map((p, i) => `${i ? 'L' : 'M'}${P(p.x, p.y)}`).join(' ') + ' Z';
  const pull = Math.min(14, (xr - xi) * 0.35, (yf - yi) * 0.35);
  return [
    { d: outline },
    { d: `M${P(xr, yi - e)} L${P(xi - e, yi - e)} L${P(xi - e, yf)}`, sw: 2 },
    { d: `M${P(xi + 6, yi - e / 2)} L${P(xi + 6 + pull, yi - e / 2)} M${P(xi - e / 2, yi + 6)} L${P(xi - e / 2, yi + 6 + pull)}`, sw: 2 },
  ];
}

export interface SymbolPath {
  d: string;
  /** Filled (with low opacity) instead of stroked. */
  fill?: boolean;
  /** Stroke width in viewbox units for the sidebar SVG (default 3). */
  sw?: number;
}

const rect = (x: number, y: number, w: number, h: number, r = 0): string =>
  r > 0
    ? `M${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h - r} Q${x + w},${y + h} ${x + w - r},${y + h} H${x + r} Q${x},${y + h} ${x},${y + h - r} V${y + r} Q${x},${y} ${x + r},${y} Z`
    : `M${x},${y} H${x + w} V${y + h} H${x} Z`;

const circle = (cx: number, cy: number, r: number): string =>
  `M${cx - r},${cy} A${r},${r} 0 1 0 ${cx + r},${cy} A${r},${r} 0 1 0 ${cx - r},${cy} Z`;

export const SYMBOLS: Partial<Record<Shape3D, SymbolPath[]>> = {
  sofa: [
    { d: rect(4, 4, 92, 92, 10) },
    { d: 'M4,28 H96' }, // backrest
    { d: 'M18,28 V96 M82,28 V96' }, // arms
    { d: 'M50,28 V96' }, // cushion split
  ],
  bed: [
    { d: rect(4, 4, 92, 92) },
    { d: rect(12, 10, 34, 18, 4) }, // pillows
    { d: rect(54, 10, 34, 18, 4) },
    { d: 'M4,40 H96' }, // blanket edge
  ],
  chair: [
    { d: rect(10, 6, 80, 16, 4) }, // backrest
    { d: rect(14, 24, 72, 68, 8) }, // seat
  ],
  stool: [{ d: circle(50, 50, 44) }],
  ottoman: [
    { d: rect(6, 6, 88, 88, 14) },
    { d: 'M36,36 L64,64 M64,36 L36,64' },
  ],
  side_table: [{ d: circle(50, 50, 44) }, { d: circle(50, 50, 6) }],
  table: [
    { d: rect(4, 4, 92, 92, 4) },
    { d: rect(14, 14, 72, 72, 2), sw: 2 },
  ],
  lamp: [{ d: circle(50, 50, 40) }, { d: 'M50,10 V90 M10,50 H90', sw: 2 }],
  plant: [
    { d: circle(50, 50, 44) },
    { d: 'M50,10 V90 M18,32 Q50,52 82,32 M18,68 Q50,48 82,68', sw: 2 },
  ],
  rug: [
    { d: rect(3, 3, 94, 94) },
    { d: rect(13, 13, 74, 74), sw: 2 },
  ],
  // Garden shapes. Plans draw planting as an outline broken up by lobes rather
  // than a clean circle, which is how a canopy is distinguished from a table.
  tree: [
    { d: 'M50,4 Q74,8 82,28 Q96,42 88,62 Q80,84 58,90 Q50,96 42,90 Q20,84 12,62 Q4,42 18,28 Q26,8 50,4 Z' },
    { d: circle(50, 50, 9), sw: 2 },
  ],
  hedge: [
    { d: rect(3, 3, 94, 94) },
    // Scalloped clipping along the run reads as foliage, not a crate.
    { d: 'M3,26 Q18,12 33,26 Q48,12 63,26 Q78,12 94,26', sw: 2 },
    { d: 'M3,74 Q18,60 33,74 Q48,60 63,74 Q78,60 94,74', sw: 2 },
  ],
  parasol: [
    { d: circle(50, 50, 46) },
    // Canopy ribs — the giveaway that this is a parasol and not a round table.
    { d: 'M50,4 V96 M4,50 H96 M18,18 L82,82 M82,18 L18,82', sw: 2 },
    { d: circle(50, 50, 6) },
  ],
  lounger: [
    { d: rect(16, 4, 68, 92, 8) },
    { d: 'M16,34 H84', sw: 2 }, // backrest hinge
    { d: 'M24,12 H76 M24,22 H76', sw: 2 }, // raised back slats
  ],
  bbq: [
    { d: circle(50, 46, 40) },
    { d: circle(50, 46, 26), sw: 2 },
    { d: rect(38, 86, 24, 10, 3), sw: 2 }, // side shelf / handle
  ],
  tv: [
    { d: rect(4, 20, 92, 60, 4) },
    { d: rect(12, 30, 76, 40), sw: 2 },
  ],
  fridge: [
    { d: rect(6, 4, 88, 92, 4) },
    { d: 'M6,56 H94' }, // door split
    { d: 'M20,66 V82 M80,66 V82', sw: 2 }, // handles
  ],
  toilet: [
    { d: rect(20, 4, 60, 24, 4) }, // cistern
    { d: 'M50,32 C74,32 84,48 84,62 C84,82 68,94 50,94 C32,94 16,82 16,62 C16,48 26,32 50,32 Z' },
  ],
  bathtub: [
    { d: rect(4, 4, 92, 92, 14) },
    { d: rect(14, 14, 72, 74, 24), sw: 2 },
    { d: circle(50, 28, 4), sw: 2 },
  ],
  door: [
    { d: 'M12,92 V12' },
    { d: 'M12,12 A80,80 0 0 1 92,92', sw: 2 },
  ],
  window: [{ d: 'M4,36 H96 M4,50 H96 M4,64 H96', sw: 2.5 }],
  door_double: [
    { d: 'M4,92 V46' },
    { d: 'M4,46 A46,46 0 0 1 50,92', sw: 2 },
    { d: 'M96,92 V46' },
    { d: 'M96,46 A46,46 0 0 0 50,92', sw: 2 },
  ],
  door_sliding: [
    { d: rect(4, 36, 58, 13) },
    { d: rect(38, 54, 58, 13) },
    { d: 'M14,86 H50 M14,86 L22,80 M14,86 L22,92', sw: 2 },
  ],
  window_french: [
    { d: 'M4,34 H96 M4,66 H96', sw: 2.5 },
    { d: 'M33,34 V66 M50,34 V66 M67,34 V66', sw: 2 },
  ],
  door_passage: [
    { d: 'M4,42 H24 M76,42 H96 M4,58 H24 M76,58 H96', sw: 3 },
    { d: 'M30,50 H70', sw: 1.5 },
  ],
  door_arch: [
    // Elevation view reads instantly as an arched opening.
    { d: 'M22,92 V52 A28,28 0 0 1 78,52 V92', sw: 2.5 },
    { d: 'M10,92 H90', sw: 2 },
  ],
  door_pocket: [
    { d: rect(6, 42, 38, 16) }, // leaf tucked in the wall cavity
    { d: 'M52,50 H88 M80,44 L88,50 L80,56', sw: 2 },
    { d: 'M48,36 V64 M92,36 V64', sw: 2.5 },
  ],
  door_bifold: [
    { d: 'M6,74 L28,42 L50,74 L72,42 L94,74', sw: 2.5 },
    { d: 'M6,74 H94', sw: 1.5 },
  ],
  window_sliding: [
    { d: 'M4,38 H96 M4,62 H96', sw: 2 },
    { d: rect(8, 41, 50, 8) },
    { d: rect(42, 51, 50, 8) },
    { d: 'M32,82 H68 M60,76 L68,82 L60,88', sw: 2 },
  ],
  window_casement: [
    { d: 'M4,50 H96', sw: 2.5 },
    { d: 'M24,50 V22', sw: 2 },
    { d: 'M24,22 A28,28 0 0 1 52,50', sw: 1.5 },
  ],
  bookshelf: [
    { d: rect(4, 8, 92, 84) },
    { d: 'M20,8 V92 M36,8 V92 M52,8 V92 M68,8 V92 M84,8 V92', sw: 2 },
  ],
  crib: [
    { d: rect(4, 4, 92, 92, 8) },
    { d: rect(16, 16, 68, 68, 6), sw: 2 },
  ],
  pendant: [{ d: circle(50, 50, 38), sw: 2 }, { d: circle(50, 50, 14) }],
  ceiling_light: [
    { d: circle(50, 50, 34) },
    { d: 'M50,4 V16 M50,84 V96 M4,50 H16 M84,50 H96', sw: 2 },
  ],
  desk_lamp: [
    { d: circle(32, 70, 16) },
    { d: 'M32,70 L68,32', sw: 2.5 },
    { d: circle(70, 30, 12) },
  ],
  spotlight: [{ d: circle(50, 50, 30), sw: 2 }, { d: circle(50, 50, 12) }],
  led_strip: [{ d: 'M6,50 H94', sw: 6 }, { d: 'M14,42 V58 M34,42 V58 M54,42 V58 M74,42 V58 M90,42 V58', sw: 1.5 }],
  cove_light: [{ d: rect(8, 40, 84, 20, 4) }, { d: 'M18,50 H82', sw: 3 }],
  sconce: [{ d: 'M28,20 H72 L82,80 H18 Z', sw: 2 }, { d: 'M40,20 A10,10 0 0 1 60,20', sw: 2 }],
  radiator: [{ d: rect(4, 14, 92, 72, 3), sw: 4 }, { d: 'M20,14 V86 M36,14 V86 M52,14 V86 M68,14 V86 M84,14 V86', sw: 3 }],
  // Exterior lights. The wall light backs onto the top edge and throws rays out.
  ext_wall_light: [{ d: 'M30,0 H70 V28 H30 Z', fill: true }, { d: 'M50,40 V78 M30,38 L12,66 M70,38 L88,66', sw: 4 }],
  ext_bollard: [{ d: circle(50, 50, 30), sw: 4 }, { d: circle(50, 50, 11), fill: true }],
  ext_uplight: [{ d: circle(50, 50, 34), sw: 4 }, { d: 'M50,26 L71,64 L29,64 Z', fill: true }],
  // Electrical drawing symbols. The wall is at the top edge.
  elec_socket: [{ d: 'M50,0 V32', sw: 3 }, { d: 'M18,32 H82', sw: 3 }, { d: 'M18,32 A32,32 0 0 0 82,32', sw: 3 }],
  elec_socket_double: [{ d: 'M38,0 V32 M62,0 V32', sw: 3 }, { d: 'M18,32 H82', sw: 3 }, { d: 'M18,32 A32,32 0 0 0 82,32', sw: 3 }],
  elec_switch: [{ d: circle(40, 62, 14), sw: 3 }, { d: 'M50,52 L86,14 M86,14 L96,24', sw: 3 }],
  elec_data: [{ d: 'M50,8 L88,74 L12,74 Z', sw: 3 }, { d: 'M50,30 L70,66 L30,66 Z', fill: true }],
  elec_light: [{ d: circle(50, 50, 36), sw: 3 }, { d: 'M25,25 L75,75 M75,25 L25,75', sw: 3 }],
  elec_panel: [{ d: rect(6, 8, 88, 84, 2), sw: 3 }, { d: 'M6,92 L94,8 V92 Z', fill: true }, { d: 'M6,92 L94,8', sw: 2 }],
  mirror: [
    { d: rect(4, 26, 92, 48, 4) },
    { d: 'M30,66 L52,34 M46,66 L68,34', sw: 2 },
  ],
  wall_art: [
    { d: rect(4, 22, 92, 56) },
    { d: rect(16, 32, 68, 36), sw: 2 },
  ],
  curtains: [
    { d: 'M4,50 Q13,26 22,50 Q31,74 40,50 Q49,26 58,50 Q67,74 76,50 Q85,26 96,50', sw: 2.5 },
  ],
  stove: [
    { d: rect(4, 4, 92, 92, 4) },
    { d: circle(30, 30, 13), sw: 2 },
    { d: circle(70, 30, 13), sw: 2 },
    { d: circle(30, 70, 13), sw: 2 },
    { d: circle(70, 70, 13), sw: 2 },
  ],
  sink: [
    { d: rect(4, 4, 92, 92, 4) },
    { d: rect(18, 26, 64, 58, 12), sw: 2 },
    { d: circle(50, 14, 5), sw: 2 },
  ],
  vanity: [
    { d: rect(4, 4, 92, 92, 4) },
    { d: 'M50,30 C68,30 78,42 78,56 C78,72 66,80 50,80 C34,80 22,72 22,56 C22,42 32,30 50,30 Z', sw: 2 },
    { d: circle(50, 20, 4), sw: 2 },
  ],
  cabinets: [
    { d: rect(4, 4, 92, 92) },
    { d: 'M50,4 V96' },
    { d: 'M40,74 V86 M60,74 V86', sw: 2 },
  ],
  dishwasher: [
    { d: rect(4, 4, 92, 92, 4) },
    { d: 'M4,20 H96', sw: 2 },
    { d: circle(50, 58, 24), sw: 2 },
  ],
  washer: [
    { d: rect(4, 4, 92, 92, 4) },
    { d: 'M4,20 H96', sw: 2 },
    { d: circle(50, 58, 28), sw: 2 },
    { d: circle(50, 58, 15), sw: 2 },
  ],
  shower: [
    { d: rect(4, 4, 92, 92, 6) },
    { d: 'M4,4 L38,38 M96,4 L62,38 M4,96 L38,62 M96,96 L62,62', sw: 2 },
    { d: circle(50, 50, 7), sw: 2 },
  ],
  monitor: [
    { d: rect(4, 24, 92, 44, 4) },
    { d: 'M35,80 H65', sw: 2.5 },
  ],
  // Stairs are generated from the same geometry as the 3D model (lib/stairs.ts)
  // at their catalog sizes; the plan itself draws them at their real size.
  stairs: stairIconPaths('stairs', 100, 250, 280),
  stairs_l: stairIconPaths('stairs_l', 240, 320, 280),
  stairs_u: stairIconPaths('stairs_u', 220, 290, 280),
  stairs_spiral: stairIconPaths('stairs_spiral', 160, 160, 280),
  // Kitchen worktop / base cabinet: outline + front-edge line (the worktop
  // overhang) + a centred pull. Backs sit at y=0 like the 3D meshes.
  counter: [
    { d: rect(4, 4, 92, 92) },
    { d: 'M4,82 H96', sw: 2 },
    { d: 'M40,90 H60', sw: 2 },
  ],
  // L-shaped corner unit at its catalog size (90 x 90), fitted to the box.
  kitchen_corner: cornerSymbolPaths(90, 90, false, 92 / 90, 50, 50),
  kitchen_upper_corner: cornerSymbolPaths(60, 60, false, 92 / 60, 50, 50, 35),
  // Wall exhaust fan: the square housing, the round grille and three blades.
  exhaust_fan: [
    { d: rect(4, 4, 92, 92, 6) },
    { d: circle(50, 50, 34), sw: 2 },
    { d: 'M50,50 Q62,26 50,18 M50,50 Q30,62 23,54 M50,50 Q60,74 72,70', sw: 2 },
    { d: circle(50, 50, 5), sw: 2 },
  ],
  // Split AC indoor unit: the long body, the outlet slot along the front and
  // a dashed airflow line out into the room.
  ac_split: [
    { d: rect(2, 8, 96, 84, 14) },
    { d: 'M10,74 H90', sw: 2 },
    { d: 'M22,96 V100 M50,96 V100 M78,96 V100', sw: 1.5 },
  ],
  // Shoe rack: the frame, two shelf lines and a pair of shoes.
  shoe_rack: [
    { d: rect(4, 10, 92, 80, 4) },
    { d: 'M4,37 H96 M4,63 H96', sw: 2 },
    { d: rect(18, 43, 12, 14, 5), sw: 1.5 },
    { d: rect(34, 43, 12, 14, 5), sw: 1.5 },
  ],
  // Crockery unit: the carcass, the glass front and two plates behind it.
  showcase: [
    { d: rect(4, 10, 92, 80) },
    { d: 'M4,76 H96 M50,76 V90', sw: 2 },
    { d: circle(28, 44, 13), sw: 1.5 },
    { d: circle(72, 44, 13), sw: 1.5 },
  ],
  // Outdoor condenser: the cabinet with its round fan and a louvre panel.
  ac_outdoor: [
    { d: rect(4, 4, 92, 92, 4) },
    { d: circle(34, 50, 26), sw: 2 },
    { d: 'M16,32 L52,68 M52,32 L16,68', sw: 1.5 },
    { d: 'M68,26 H90 M68,38 H90 M68,50 H90 M68,62 H90 M68,74 H90', sw: 1.5 },
  ],
  // Built-in oven: the cavity, the door line and the bar handle at the front.
  oven: [
    { d: rect(4, 4, 92, 92, 4) },
    { d: rect(20, 18, 60, 46, 5), sw: 2 },
    { d: 'M4,78 H96', sw: 2 },
    { d: 'M26,88 H74', sw: 2.5 },
  ],
  // Built-in microwave: door window and two dials.
  microwave: [
    { d: rect(4, 4, 92, 92, 4) },
    { d: rect(13, 20, 52, 60, 4), sw: 2 },
    { d: circle(81, 36, 5), sw: 2 },
    { d: circle(81, 60, 5), sw: 2 },
  ],
  // Extractor hood: canopy outline, chimney at the wall, grease-filter lines.
  // Drawn dashed on the plan like every unit that hangs above the worktop.
  hood: [
    { d: rect(4, 4, 92, 92) },
    { d: rect(30, 4, 40, 46), sw: 2 },
    { d: 'M18,66 H82 M18,80 H82', sw: 2 },
  ],
  // Open shelf / niche: outline and the brackets.
  shelf: [
    { d: rect(4, 4, 92, 92) },
    { d: 'M20,4 V96 M80,4 V96', sw: 1.5 },
  ],
  // Generic closed volume (chests, boxes): outline + light diagonals so it
  // doesn't read as an unstyled fallback rectangle.
  box: [
    { d: rect(4, 4, 92, 92, 4) },
    { d: 'M4,4 L96,96 M96,4 L4,96', sw: 1.2 },
  ],
};

/** Sidebar/canvas fallback for shapes without dedicated art (plain box). */
export const FALLBACK_SYMBOL: SymbolPath[] = [{ d: rect(8, 8, 84, 84, 6) }];
