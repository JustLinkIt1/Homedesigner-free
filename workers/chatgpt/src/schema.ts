import { PLAN_ROOM_TYPES } from '../../design-sync/src/ai-plan';
import { CHOICES } from './interior';
import { KITCHEN_CHOICES } from './kitchen';

type Json = Record<string, unknown>;
const text = (description: string, maxLength?: number): Json => ({ type: 'string', description, ...(maxLength ? { maxLength } : {}) });
const metres = (description: string): Json => ({ type: 'number', description });
const object = (properties: Json, required = Object.keys(properties), description?: string): Json =>
  ({ type: 'object', properties, required, additionalProperties: false, ...(description ? { description } : {}) });
const list = (items: Json, description?: string, extra: Json = {}): Json => ({ type: 'array', items, ...(description ? { description } : {}), ...extra });

const ROOM_TYPE: Json = { type: 'string', enum: [...PLAN_ROOM_TYPES], description: 'open_living is living, dining and kitchen in one space.' };
const UNITS: Json = { type: 'string', enum: ['metric', 'imperial'], description: 'Units to show the person. Sizes you send are always in metres.' };
const FURNISHED: Json = { type: 'boolean', description: 'Place furniture in the rooms. Default true.' };
const DOORS = list(
  object({ a: text('Room id'), b: text('Room id'), kind: { type: 'string', enum: ['door', 'open'], description: 'open is a wide opening without a door.' } }),
  'Pairs of rooms that connect. Two rooms can only connect where they share at least 1.2 m of wall.',
);

const LOOK: Json = {
  beds: { type: 'string', enum: CHOICES.beds, description: 'low_oak: low modern platform bed (the usual one). upholstered: soft headboard. four_poster: classic bed with high posts.' },
  sofa: { type: 'string', enum: CHOICES.sofa },
  floor: { type: 'string', enum: CHOICES.floor },
  walls: text('Wall colour as a hex code, for example #f3efe6', 7),
};
const INTERIOR = object({
  ...LOOK,
  rooms: list(object({ room: text('Room id', 12), ...LOOK }, ['room']), 'Rooms that differ from the rest of the home'),
}, [], 'Beds, sofa, floors and wall colours, for the whole home and for single rooms. This is all that can be chosen; leave out what should stay as it is usually done. A floor given for the whole home goes into living rooms, bedrooms and halls; name kitchens and bathrooms under rooms.');

const pick = (key: keyof typeof KITCHEN_CHOICES, description: string): Json => ({ type: 'string', enum: KITCHEN_CHOICES[key], description });
const FITTINGS: Json = {
  layout: pick('layout', 'Shape of the kitchen. straight: one wall. galley: two facing walls. l_shape: two walls that meet. u_shape: three walls. Leave out to let the room decide.'),
  middle: pick('middle', 'island with bar stools, a dining table, or nothing. An island needs a room of about 3.6 x 3.6 m or more.'),
  fronts: text('Colour of the doors and drawers as a hex code, for example #526e66', 7),
  upper_fronts: text('Colour of the wall cabinets, when they differ', 7),
  island_fronts: text('Colour of the island, when it differs', 7),
  worktop: pick('worktop', 'Worktop material. butcher_block_oak, walnut_slab and dark_wooden_planks are wood.'),
  handles: pick('handles', 'bar handles, or none for handleless fronts'),
  wall_units: pick('wall_units', 'What hangs above the worktop'),
  lights: { type: 'boolean', description: 'Light strips under the wall cabinets. Default true.' },
  hob: pick('hob', 'Kind of cooker top'),
  oven: pick('oven', 'under_hob, or tower for an oven and microwave at eye level'),
  fridge: pick('fridge', 'Behind a kitchen front, or freestanding'),
  dishwasher: { type: 'boolean', description: 'Default true' },
  larder: { type: 'boolean', description: 'A tall cupboard for food. Default false.' },
};
const KITCHEN = object({ room: text('Room id. Default: the kitchen, or the open living room.', 12), ...FITTINGS }, [],
  'A fitted kitchen in this home: units along the walls, appliances, worktop and colours. Send it when the person talks about how the kitchen looks or works, even with only one of these set.');

const roomPart = object({
  size: metres('Width in a row, depth in a column, in metres'),
  room: object({ id: text('Unique across all floors: r1, r2, ...', 12), type: ROOM_TYPE, name: text('Short name in the person\'s language', 30) }),
});
const splitOf = (part: Json) => object({ direction: { type: 'string', enum: ['row', 'column'] }, parts: list(part, undefined, { minItems: 1, maxItems: 6 }) });
const innerPart: Json = { anyOf: [roomPart, object({ size: metres('Size in metres'), split: splitOf(roomPart) })] };
const outerPart: Json = { anyOf: [roomPart, object({ size: metres('Size in metres'), split: splitOf(innerPart) })] };

export const DESIGN_INPUT = object({
  title: text('Short name for the home', 50),
  units: UNITS,
  furnished: FURNISHED,
  width_m: metres('Outside width of the building, left to right, 3 to 40'),
  depth_m: metres('Outside depth of the building, back to front, 3 to 40'),
  floors: list(object({ layout: splitOf(outerPart) }), 'Ground floor first. Every floor uses the same outside size.', { minItems: 1, maxItems: 3 }),
  doors: DOORS,
  entrance: text('Id of the ground-floor room the front door opens into. It needs an outside wall.', 12),
  interior: INTERIOR,
  kitchen: KITCHEN,
}, ['title', 'width_m', 'depth_m', 'floors', 'doors', 'entrance']);

export const MEASURED_INPUT = object({
  title: text('Short name for the home', 50),
  units: UNITS,
  furnished: FURNISHED,
  floors: list(object({
    rooms: list(object({
      id: text('Unique across all floors: r1, r2, ...', 12), type: ROOM_TYPE, name: text('The name written on the plan', 30),
      x: metres('Left edge, metres from the left of the plan'), y: metres('Top edge, metres from the top of the plan'),
      width: metres('Left to right, in metres'), depth: metres('Top to bottom, in metres'),
    }), 'Every room as one rectangle, including halls and closets', { minItems: 1, maxItems: 30 }),
    doors: DOORS,
    windows: list(object({ room: text('Room id'), side: { type: 'string', enum: ['top', 'bottom', 'left', 'right'] } }),
      'Outside walls that have windows on the plan. Leave empty if the plan does not show them.'),
  }, ['rooms', 'doors']), 'Ground floor first. All floors measured from the same corner.', { minItems: 1, maxItems: 3 }),
  entrance: object({ room: text('Room id'), side: { type: 'string', enum: ['top', 'bottom', 'left', 'right'] } }, ['room'], 'Where the front door is'),
  interior: INTERIOR,
  kitchen: KITCHEN,
}, ['title', 'floors']);

const SIDE: Json = { type: 'string', enum: ['top', 'bottom', 'left', 'right'] };
const gap = (extra: Json = {}) => object({
  side: SIDE, middle_m: metres('Middle of it, in metres from the left end of a top or bottom wall, or from the top end of a left or right wall. Default: the middle of the wall.'),
  width_m: metres('Its width in metres'), ...extra,
}, ['side']);
export const KITCHEN_INPUT = object({
  title: text('Short name for the kitchen', 50),
  units: UNITS,
  width_m: metres('Inside width of the room, left to right, 1.6 to 12'),
  depth_m: metres('Inside depth of the room, top to bottom, 1.6 to 12'),
  doors: list(gap({ kind: { type: 'string', enum: ['door', 'open'], description: 'open is an opening without a door' } }), 'Every door and opening of the room'),
  windows: list(gap(), 'Every window. An empty list means the room has none.'),
  kitchen: object(FITTINGS, [], 'How the kitchen should be. Leave out what the person did not say.'),
  floor: { type: 'string', enum: CHOICES.floor },
  walls: text('Wall colour as a hex code', 7),
}, ['title', 'width_m', 'depth_m']);

const roomOut = object({
  id: text('Room id'), name: text('Room name'), type: text('Room type'),
  width: { type: 'number' }, depth: { type: 'number' }, area: { type: 'number' },
  furniture: list({ type: 'string' }, 'What really stands in the room'), floor: text('The floor chosen, or standard'), walls: text('The wall colour chosen, or standard'),
});
export const PLAN_OUTPUT = object({
  title: text('Name of the home'), units: text('Units of every size here'),
  outside_width: { type: 'number' }, outside_depth: { type: 'number' }, total_area: { type: 'number' },
  floors: list(object({ rooms: list(roomOut) })),
  kitchen: object({
    room: text('Room id'), layout: text('The shape that was fitted'), worktop_length_m: { type: 'number' },
    units: list(object({ place: text('Wall, seen from above'), items: list({ type: 'string' }, 'Units from left to right, or from top to bottom') })),
    worktop: text('Worktop'), fronts: text('Colour of the fronts'), handles: text('Handles'), wall_units: text('What hangs on the wall'), extras: list({ type: 'string' }),
  }, undefined, 'The fitted kitchen, when one was asked for'),
  remarks: list({ type: 'string' }, 'Things that were changed or need checking'),
}, ['title', 'units', 'outside_width', 'outside_depth', 'total_area', 'floors', 'remarks']);
