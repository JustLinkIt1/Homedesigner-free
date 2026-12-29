import { PLAN_ROOM_TYPES } from '../../design-sync/src/ai-plan';
import { CHOICES } from './interior';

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
}, ['title', 'floors']);

const roomOut = object({
  id: text('Room id'), name: text('Room name'), type: text('Room type'),
  width: { type: 'number' }, depth: { type: 'number' }, area: { type: 'number' },
  furniture: list({ type: 'string' }, 'What really stands in the room'), floor: text('The floor chosen, or standard'), walls: text('The wall colour chosen, or standard'),
});
export const PLAN_OUTPUT = object({
  title: text('Name of the home'), units: text('Units of every size here'),
  outside_width: { type: 'number' }, outside_depth: { type: 'number' }, total_area: { type: 'number' },
  floors: list(object({ rooms: list(roomOut) })),
  remarks: list({ type: 'string' }, 'Things that were changed or need checking'),
});
