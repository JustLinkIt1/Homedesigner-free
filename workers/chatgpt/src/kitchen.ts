/**
 * Kitchens, as the assistant asks for them.
 *
 * `design_kitchen` draws one room with its doors and windows; the other two
 * tools can fit a kitchen into the home they draw. Both use the app's own
 * fitter (src/lib/kitchenFit.ts), which decides where each unit stands, so the
 * answer can list what was really fitted and what had no room.
 */
import {
  DEFAULT_KITCHEN, KITCHEN_LAYOUTS, KITCHEN_WORKTOPS, KitchenProblem, replaceKitchen, usualLayout, type KitchenSpec, type ReplacedKitchen,
} from '../../../src/lib/kitchenFit';
import { MATERIAL_BY_ID } from '../../../src/data/materials';
import type { FurnitureItem } from '../../../src/types';
import type { BlueprintOpening } from '../../design-sync/src/ai-plan';
import { finite, PlanProblem, unitsOf, type Drawn } from './plan';

export const KITCHEN_CHOICES = {
  layout: [...KITCHEN_LAYOUTS], middle: ['island', 'table', 'none'], worktop: [...KITCHEN_WORKTOPS], handles: ['bar', 'none'],
  wall_units: ['cabinets', 'shelves', 'none'], hob: ['induction', 'gas'], oven: ['under_hob', 'tower'], fridge: ['integrated', 'freestanding'],
};
const COLOURS = ['fronts', 'upper_fronts', 'island_fronts'] as const;
const SWITCHES = ['lights', 'dishwasher', 'larder'] as const;

/** What was asked for, checked. Anything left out keeps its usual value. */
export function readSpec(value: unknown): Partial<KitchenSpec> {
  const row = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const spec: Record<string, unknown> = {};
  const given = (key: string) => row[key] !== undefined && row[key] !== null && row[key] !== '';
  for (const [key, choices] of Object.entries(KITCHEN_CHOICES)) {
    if (!given(key)) continue;
    if (!(choices as string[]).includes(row[key] as string)) throw new PlanProblem(`kitchen: ${key} must be one of ${choices.join(', ')}.`);
    spec[key] = row[key];
  }
  for (const key of COLOURS) {
    if (!given(key)) continue;
    if (typeof row[key] !== 'string' || !/^#[0-9a-f]{6}$/i.test(row[key])) throw new PlanProblem(`kitchen: ${key} must be a colour like #526e66.`);
    spec[key] = row[key];
  }
  for (const key of SWITCHES) if (typeof row[key] === 'boolean') spec[key] = row[key];
  return spec;
}

const WALL = { N: 'top wall', E: 'right wall', S: 'bottom wall', W: 'left wall', corner: 'corner', middle: 'middle of the room' } as const;
export interface KitchenSaid {
  room: string; layout: string; worktop_length_m: number; units: { place: string; items: string[] }[];
  worktop: string; fronts: string; handles: string; wall_units: string; extras: string[];
}
export interface Fitted { furniture: FurnitureItem[]; said: KitchenSaid; remarks: string[] }

/** The furniture of a floor with a fitted kitchen in one of its rooms. */
export function withKitchen(plan: Drawn['plan'], level: number, roomId: string, furniture: FurnitureItem[], asked: Partial<KitchenSpec>): Fitted {
  const floor = plan.floors[level];
  const room = floor.rooms.find((r) => r.id === roomId)!;
  const spec: KitchenSpec = { ...DEFAULT_KITCHEN, layout: usualLayout(room.type === 'open_living' ? Math.min(room.w, 340) : room.w, room.h), ...asked };
  let placed: ReplacedKitchen;
  try { placed = replaceKitchen(floor, room, furniture, spec); } catch (error) {
    if (error instanceof KitchenProblem) throw new PlanProblem(`${room.name}: ${error.message}`);
    throw error;
  }
  const { fitted } = placed;
  const { items } = fitted;
  const shown = items.filter((f) => f.type !== 'ceiling_light');
  const has = (type: string) => shown.some((f) => f.type === type);
  const extras = [
    ...(has('bar_stool') ? [`${shown.filter((f) => f.type === 'bar_stool').length} bar stools`] : []),
    ...(shown.some((f) => f.integratedHood) || has('kitchen_hood') ? ['extractor hood'] : []),
    ...(shown.some((f) => f.underLight) ? ['lights under the wall units'] : []),
  ];
  const above = shown.filter((f) => f.type === 'wall_cabinet' && !f.integratedHood).length + shown.filter((f) => f.type === 'kitchen_upper_corner').length;
  const shelves = shown.filter((f) => f.type === 'kitchen_open_shelf').length;
  return {
    furniture: placed.furniture, remarks: [...(asked.layout && fitted.instead ? [fitted.instead] : []), ...placed.remarks],
    said: {
      room: room.id, layout: fitted.layout, worktop_length_m: Number((fitted.worktopCm / 100).toFixed(1)),
      units: fitted.units.map((u) => ({ place: WALL[u.wall], items: u.names })),
      worktop: MATERIAL_BY_ID[spec.worktop].name, fronts: spec.fronts, handles: spec.handles === 'none' ? 'handleless' : 'bar handles',
      wall_units: above ? `${above} wall cabinets` : shelves ? `${shelves} open shelves` : 'none', extras,
    },
  };
}

/** One line for the answer: what stands in the kitchen now. */
export const kitchenLine = (k: KitchenSaid) => `a ${k.layout.replace('_', '-').replace('l-', 'L-').replace('u-', 'U-').replace('shape', 'shaped')} kitchen (${
  k.units.map((u) => `${u.place}: ${u.items.join(', ')}`).join('; ')}), ${k.worktop} worktop, fronts ${k.fronts}, ${k.handles}, wall units: ${k.wall_units}${k.extras.length ? `, ${k.extras.join(', ')}` : ''}`;

// ------------------------------------------------------------ one room of its own

const SIDES = ['top', 'bottom', 'left', 'right'] as const;
type Side = (typeof SIDES)[number];
/** Half a wall: rooms are drawn to the middle of their walls, people measure inside them. */
const INSET = 6;

function openings(value: unknown, what: 'door' | 'window', w: number, d: number): BlueprintOpening[] {
  return (Array.isArray(value) ? value.slice(0, 6) : []).map((entry) => {
    const row = (entry ?? {}) as Record<string, unknown>;
    const side = row.side as Side;
    if (!SIDES.includes(side)) throw new PlanProblem(`Every ${what} needs a side: top, bottom, left or right.`);
    const vertical = side === 'left' || side === 'right';
    const length = vertical ? d : w;
    const open = what === 'door' && row.kind === 'open';
    const width = Math.min(length - 30, row.width_m === undefined || row.width_m === null ? (what === 'door' ? (open ? 140 : 90) : 120) : finite(row.width_m, `width_m of a ${what}`, 0.4, 6) * 100);
    if (width < 40) throw new PlanProblem(`The ${side} wall is too short for a ${what}.`);
    const middle = row.middle_m === undefined || row.middle_m === null ? length / 2 : finite(row.middle_m, `middle_m of a ${what}`, 0, 20) * 100;
    const along = INSET + Math.min(length - 8 - width / 2, Math.max(8 + width / 2, middle));
    const at = side === 'left' || side === 'top' ? 0 : (vertical ? w : d) + 2 * INSET;
    return { kind: what === 'window' ? 'window' : open ? 'open' : 'door', x: Math.round(vertical ? at : along), y: Math.round(vertical ? along : at), vertical, width: Math.round(width), rooms: ['kitchen'] };
  });
}

export function kitchenPlan(input: Record<string, unknown>): Drawn {
  const w = finite(input.width_m, 'width_m', 1.6, 12) * 100;
  const d = finite(input.depth_m, 'depth_m', 1.6, 12) * 100;
  const remarks: string[] = [];
  const doors = openings(input.doors, 'door', w, d);
  if (!doors.length) {
    doors.push(...openings([{ side: 'bottom', middle_m: (w - 60) / 100 }], 'door', w, d));
    remarks.push('No door was given, so one was placed in the bottom wall on the right.');
  }
  const windows = openings(input.windows, 'window', w, d);
  if (!Array.isArray(input.windows)) {
    windows.push(...openings([{ side: 'top' }], 'window', w, d));
    remarks.push('No window was given, so one was placed in the middle of the top wall.');
  }
  const all = [...doors, ...windows];
  for (const [i, a] of all.entries()) for (const b of all.slice(i + 1)) {
    if (a.vertical !== b.vertical || (a.vertical ? a.x !== b.x : a.y !== b.y)) continue;
    if (Math.abs(a.vertical ? a.y - b.y : a.x - b.x) < (a.width + b.width) / 2 + 5) throw new PlanProblem('Two doors or windows on the same wall overlap. Check middle_m and width_m.');
  }
  // eslint-disable-next-line no-control-regex
  const title = (typeof input.title === 'string' ? input.title : '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 50) || 'Kitchen';
  const [widthCm, depthCm] = [Math.round(w) + 2 * INSET, Math.round(d) + 2 * INSET];
  return {
    plan: {
      title, notes: '', widthCm, depthCm, furnished: true, source: null,
      floors: [{ rooms: [{ id: 'kitchen', type: 'kitchen', name: 'Kitchen', x: 0, y: 0, w: widthCm, h: depthCm }], openings: all }],
    },
    units: unitsOf(input.units), remarks,
  };
}
