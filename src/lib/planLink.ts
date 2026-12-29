// A whole plan inside a link: homedesignerapp.com/app/#plan=<packed plan>.
//
// Used by the assistant plugin (workers/chatgpt). The plan travels in the part
// of the address after "#", which a browser never sends to a server, so nothing
// is stored anywhere: whoever has the link has the plan, and nobody else does.
//
// The Worker packs, the app unpacks. The app then runs the result through
// parseSharedPlan like any other plan that arrives by link: this file only
// deals with the packing.
//
// The shapes are written out here rather than imported, so that the Worker,
// which shares this file, does not pull in the app.

type PlanRoomType = 'living' | 'open_living' | 'kitchen' | 'dining' | 'bedroom' | 'bathroom' | 'toilet'
  | 'hallway' | 'office' | 'utility' | 'storage' | 'garage' | 'stairwell' | 'playroom';
interface BlueprintOpening {
  kind: 'door' | 'open' | 'entrance' | 'garage' | 'window' | 'small_window' | 'bay';
  x: number; y: number; vertical: boolean; width: number; rooms: string[];
}
interface Blueprint {
  title: string; notes: string; widthCm: number; depthCm: number; furnished: boolean; source: unknown;
  floors: { rooms: { id: string; type: PlanRoomType; name: string; x: number; y: number; w: number; h: number }[]; openings: BlueprintOpening[] }[];
}

/** Order matters: a link stores positions in these lists. Only ever append. */
const TYPES: readonly PlanRoomType[] = [
  'living', 'open_living', 'kitchen', 'dining', 'bedroom', 'bathroom', 'toilet',
  'hallway', 'office', 'utility', 'storage', 'garage', 'stairwell', 'playroom',
];
const KINDS: readonly BlueprintOpening['kind'][] = ['door', 'open', 'entrance', 'garage', 'window', 'small_window', 'bay'];

const VERSION = 1;
/** Longest packed plan accepted. A 40-room house is about 1,600 characters. */
export const MAX_PACKED_CHARS = 12_000;
/** Longest unpacked plan, so a tiny link cannot inflate into a huge one. */
const MAX_UNPACKED_BYTES = 60_000;

export type LinkUnits = 'metric' | 'imperial';
/** `changes`: furniture and paint someone altered by hand (lib/planChanges.ts). */
export interface LinkedPlan { blueprint: Blueprint; units: LinkUnits; changes?: unknown }

async function pipe(bytes: Uint8Array, through: CompressionStream | DecompressionStream, limit: number): Promise<Uint8Array> {
  const reader = new Blob([bytes as BlobPart]).stream()
    .pipeThrough(through as unknown as ReadableWritablePair<Uint8Array, Uint8Array>).getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) { void reader.cancel(); throw new Error('plan too large'); }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
}

const toText = (bytes: Uint8Array) =>
  btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const toBytes = (text: string) =>
  Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export async function packPlan({ blueprint, units, changes }: LinkedPlan): Promise<string> {
  const floors = blueprint.floors.map((floor) => {
    const index = new Map(floor.rooms.map((room, i) => [room.id, i]));
    return [
      floor.rooms.map((r) => [TYPES.indexOf(r.type), r.name, r.x, r.y, r.w, r.h]),
      floor.openings.map((o) => [KINDS.indexOf(o.kind), o.x, o.y, o.vertical ? 1 : 0, o.width, ...o.rooms.map((id) => index.get(id) ?? 0)]),
    ];
  });
  const row = [VERSION, blueprint.title, blueprint.widthCm, blueprint.depthCm, blueprint.furnished ? 1 : 0, units === 'imperial' ? 1 : 0, floors, ...(changes ? [changes] : [])];
  return toText(await pipe(new TextEncoder().encode(JSON.stringify(row)), new CompressionStream('deflate-raw'), MAX_UNPACKED_BYTES));
}

/**
 * The plan in a link, or null when it is not one of ours. The shape is rebuilt
 * here; every number and name is still checked by parseSharedPlan afterwards.
 */
export async function unpackPlan(packed: string): Promise<(Blueprint & { units: LinkUnits; changes?: unknown }) | null> {
  if (!packed || packed.length > MAX_PACKED_CHARS || !/^[A-Za-z0-9_-]+$/.test(packed)) return null;
  try {
    const row = JSON.parse(new TextDecoder().decode(
      await pipe(toBytes(packed), new DecompressionStream('deflate-raw'), MAX_UNPACKED_BYTES),
    )) as [number, string, number, number, number, number, [unknown[][], unknown[][]][], unknown];
    if (!Array.isArray(row) || row[0] !== VERSION || !Array.isArray(row[6])) return null;
    const [, title, widthCm, depthCm, furnished, imperial, floors, changes] = row;
    return {
      title, notes: '', widthCm, depthCm, furnished: furnished === 1, source: null,
      units: imperial === 1 ? 'imperial' : 'metric', changes,
      floors: floors.map(([rooms, openings], level) => {
        const id = (i: unknown) => `f${level}r${Number(i)}`;
        return {
          rooms: rooms.map(([type, name, x, y, w, h], i) => ({
            id: id(i), type: TYPES[type as number], name: name as string,
            x: x as number, y: y as number, w: w as number, h: h as number,
          })),
          openings: openings.map(([kind, x, y, vertical, width, ...inRooms]) => ({
            kind: KINDS[kind as number], x: x as number, y: y as number, vertical: vertical === 1,
            width: width as number, rooms: inRooms.map(id),
          })),
        };
      }),
    };
  } catch {
    return null;
  }
}
