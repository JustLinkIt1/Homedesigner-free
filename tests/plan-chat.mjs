// The chat engine (src/lib/planChat.ts): the plan in words, the edit operations,
// and the capability list. Pure logic, no browser.
//
//   node tests/plan-chat.mjs
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { removeAtExit } from './temp-dir.mjs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'hd-planchat-'));
removeAtExit(dir);
const sourceRoot = root.replaceAll('\\', '/');
const entry = join(root, '.planchat-entry.tmp.ts');
writeFileSync(entry, `
export * from '${sourceRoot}/src/lib/planChat.ts';
export { checkPlan } from '${sourceRoot}/src/lib/planCheck.ts';
export { SAMPLES } from '${sourceRoot}/src/data/samples.ts';
export * from '${sourceRoot}/src/lib/planChangeAnimation.ts';
`);
const bundle = join(dir, 'app.mjs');
try {
  await build({
    entryPoints: [entry], bundle: true, format: 'esm', platform: 'node',
    define: { 'import.meta.env.BASE_URL': '"/"' }, outfile: bundle, logLevel: 'silent',
  });
} finally {
  rmSync(entry, { force: true });
}
const { describePlan, applyPlanOps, capabilityBrief, openingRefs, checkPlan, SAMPLES, changeTracks, frameAt, totalMs } = await import(pathToFileURL(bundle).href);
rmSync(dir, { recursive: true, force: true });

let failed = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : ` -- ${detail}`}`);
  if (!ok) failed++;
};

// Two rooms side by side: Kitchen (0..400) | Lounge (400..900), 300 deep, a door between, a front door.
const wall = (id, a, b) => ({ id, start: { x: a[0], y: a[1] }, end: { x: b[0], y: b[1] }, thickness: 12, height: 275, color: '#fff' });
const room = (id, name, x0, y0, x1, y1) => ({ id, name, points: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], floorMaterial: 'oak', color: '#fff' });
const house = () => ({
  walls: [wall('n', [0, 0], [900, 0]), wall('e', [900, 0], [900, 300]), wall('s', [900, 300], [0, 300]), wall('w', [0, 300], [0, 0]), wall('mid', [400, 0], [400, 300])],
  rooms: [room('k', 'Kitchen', 0, 0, 400, 300), room('l', 'Lounge', 400, 0, 900, 300)],
  openings: [
    { id: 'd1', wallId: 'mid', type: 'door', offset: 0.5, width: 90, height: 210, sill: 0 },
    { id: 'd2', wallId: 's', type: 'door', offset: 0.25, width: 90, height: 210, sill: 0 },
    { id: 'w1', wallId: 'n', type: 'window', offset: 0.75, width: 120, height: 120, sill: 90 },
  ],
  furniture: [{ id: 'f1', type: 'sofa', name: 'Sofa', position: { x: 650, y: 60 }, rotation: 0, width: 200, depth: 90, height: 80, color: '#888' }],
});
const run = (ops, plan = house(), options) => applyPlanOps(plan, ops, options);
const okAll = (r) => r.results.every((x) => x.ok);
const why = (r) => r.results.filter((x) => !x.ok).map((x) => x.message).join(' | ');

// --- the description
const text = describePlan(house(), 'Ground floor');
check('describes the storey size and compass', text.includes('9 m wide') && text.includes('3 m deep') && text.includes('North is the top'), text.split('\n')[0]);
check('describes each room with its size', /Kitchen: 4 x 3 m, 12\.0 m2/.test(text) && /Lounge: 5 x 3 m, 15\.0 m2/.test(text), text);
check('names the neighbours by side', text.includes('Kitchen') && /Kitchen.*Beside it: east: Lounge/.test(text) && /Lounge.*Beside it: west: Kitchen/.test(text));
check('gives every opening a reference', text.includes('door 1') && text.includes('door 2') && text.includes('window 1'));
check('says where a door leads', /door 1 \(0\.9 m, to Lounge\)/.test(text) && /door 2 \(0\.9 m, to outside\)/.test(text), text);
check('lists furniture by room, with a reference, size, centre and facing', /Lounge.*Furniture: sofa 1 \[\d+x\d+@\d+,\d+ [NSEW]\]/.test(text), text);
check('a big storey can be described without positions', !/\[/.test(describePlan(house(), 'Ground floor', { positions: false })) && describePlan(house(), 'Ground floor', { positions: false }).includes('sofa 1'));
check('an empty plan says so', describePlan({ walls: [], rooms: [], openings: [], furniture: [] }).includes('empty'));

// --- layout: exact placement, references, whole-room furnishing (1.22.66)
{
  let q = run([{ op: 'place_furniture', item: 'sofa 1', x: 650, y: 190, rotation: 180 }]);
  const sofa = q.plan.furniture.find((f) => f.id === 'f1');
  check('place_furniture moves a piece by its reference to an exact spot and turn', okAll(q) && sofa.position.x === 650 && sofa.position.y === 190 && sofa.rotation === 180, why(q));
  // 230 would put the sofa in front of the south door: it goes to the nearest spot that leaves the door clear.
  q = run([{ op: 'place_furniture', item: 'sofa 1', x: 650, y: 230, rotation: 180 }]);
  const clear = q.plan.furniture.find((f) => f.id === 'f1');
  check('place_furniture keeps a piece out of the way of a door', okAll(q) && checkPlan(q.plan).length === 0 && Math.hypot(clear.position.x - 650, clear.position.y - 230) <= 60, `${why(q)} ${JSON.stringify(clear.position)}`);
  // Nowhere clear within reach: the piece still goes where it was asked to, as before.
  q = run([{ op: 'place_furniture', item: 'sofa 1', x: 675, y: 250, rotation: 180 }], { ...house(), openings: ['0.1', '0.25', '0.4'].map((o, i) => ({ ...house().openings[1], id: `s${i}`, offset: +o })).concat(['0.6', '0.75', '0.9'].map((o, i) => ({ ...house().openings[1], id: `n${i}`, wallId: 'n', offset: +o }))) });
  check('a room with doors everywhere still takes the piece', okAll(q), why(q));
  q = run([{ op: 'place_furniture', item: 'side_table', x: 560, y: 150, rotation: 0 }]);
  const added = q.plan.furniture.find((f) => f.type === 'side_table');
  check('place_furniture adds a catalogue piece at a position', okAll(q) && added && Math.abs(added.position.x - 560) <= 1 && Math.abs(added.position.y - 150) <= 1, why(q));
  // At 500 the door from the kitchen would knock against it: a little further along it does not.
  q = run([{ op: 'place_furniture', item: 'side_table', x: 500, y: 150, rotation: 0 }]);
  const beside = q.plan.furniture.find((f) => f.type === 'side_table');
  check('a piece where a door swings open is set just clear of it', okAll(q) && beside.position.x >= 515 && beside.position.x <= 540 && Math.abs(beside.position.y - 150) <= 1, JSON.stringify(beside?.position));
  q = run([{ op: 'place_furniture', item: 'side_table', x: 650, y: 60, rotation: 0 }]);
  const nudged = q.plan.furniture.find((f) => f.type === 'side_table');
  check('a piece asked onto another is nudged to the nearest free spot', okAll(q) && nudged && Math.hypot(nudged.position.x - 650, nudged.position.y - 60) > 40, why(q));
  q = run([{ op: 'place_furniture', item: 'side_table', x: 2000, y: 2000 }]);
  check('a position outside every room is refused', !q.results[0].ok && /not inside a room/.test(q.results[0].message));
  q = run([{ op: 'place_furniture', item: 'armchair', x: 500, y: 150 }]);
  check('place_furniture keeps Pro pieces for Pro', !q.results[0].ok && /Pro/.test(q.results[0].message));
  q = run([{ op: 'remove_furniture', item: 'sofa 1' }]);
  check('remove_furniture takes a reference', okAll(q) && q.plan.furniture.length === 0, why(q));
  q = run([{ op: 'move_furniture', item: 'sofa 1', place: 'south' }]);
  check('move_furniture by reference needs no room', okAll(q) && q.plan.furniture[0].position.y > 150, why(q));
  q = run([{ op: 'furnish_room', room: 'Lounge', style: 'living' }]);
  const inLounge = q.plan.furniture.filter((f) => f.position.x > 400);
  check('furnish_room replaces a room\'s furniture with the app\'s own furnishing', okAll(q) && inLounge.length >= 3 && !q.plan.furniture.some((f) => f.id === 'f1'), why(q));
  q = run([{ op: 'furnish_room', room: 'Kitchen' }]);
  check('furnish_room guesses the type from the room name', okAll(q) && q.plan.furniture.some((f) => f.type === 'stove' || f.type === 'fridge'), why(q));
  const refsText = describePlan(applyPlanOps(house(), [{ op: 'add_furniture', item: 'sofa', room: 'Kitchen' }]).plan);
  check('references number each type in plan order', refsText.includes('sofa 1') && refsText.includes('sofa 2'));
}

// --- the change animation
{
  const before = house().furniture;
  const moved = { ...before[0], position: { x: 650, y: 230 }, rotation: 180 };
  const fresh = { id: 'n1', type: 'side_table', name: 'Side table', position: { x: 500, y: 150 }, rotation: 0, width: 50, depth: 50, height: 55, color: '#888' };
  const after = [moved, fresh];
  const tracks = changeTracks(before, after);
  check('animation: one track per changed piece, moves before additions', tracks.length === 2 && tracks[0].id === 'f1' && tracks[1].id === 'n1' && tracks[1].start > tracks[0].start);
  const first = frameAt(after, tracks, 0);
  check('animation: starts from the old layout, new pieces not yet shown', first.length === 1 && first[0].position.y === 60);
  const mid = frameAt(after, tracks, 250);
  const sofaMid = mid.find((f) => f.id === 'f1');
  check('animation: a moved piece slides between its old and new place', sofaMid.position.y > 60 && sofaMid.position.y < 230);
  check('animation: ends exactly on the committed plan', frameAt(after, tracks, totalMs(tracks)) === after);
  const removed = changeTracks(before, []);
  check('animation: a removed piece shrinks away then goes', frameAt([], removed, 100).length === 1 && frameAt([], removed, 100)[0].width < 200 && frameAt([], removed, totalMs(removed)).length === 0);
  const many = changeTracks([], Array.from({ length: 60 }, (_, i) => ({ ...fresh, id: `m${i}` })));
  check('animation: never longer than its cap however much changed', totalMs(many) <= 3200 + 1);
  check('animation: unchanged pieces keep their identity (no re-render)', changeTracks(before, before).length === 0);
}

// --- furniture
let r = run([{ op: 'add_furniture', item: 'bed_double', room: 'Kitchen', place: 'north' }], house(), { allowPro: false });
const bed = r.plan.furniture.find((f) => f.type === 'bed_double');
check('adds furniture against the named wall', okAll(r) && bed && bed.rotation === 0 && bed.position.y < 150 && bed.position.x > 0 && bed.position.x < 400, why(r));
check('the input plan is not changed', house().furniture.length === 1 && r.plan.furniture.length === 2);
r = run([{ op: 'add_furniture', item: 'armchair', room: 'Lounge' }]);
check('a Pro item is refused without Pro', !r.results[0].ok && /Pro/.test(r.results[0].message));
r = run([{ op: 'add_furniture', item: 'armchair', room: 'Lounge' }], house(), { allowPro: true });
check('and placed with Pro', okAll(r) && r.plan.furniture.length === 2, why(r));
r = run([{ op: 'add_furniture', item: 'teleporter', room: 'Lounge' }]);
check('an unknown item is refused with a reason', !r.results[0].ok && /catalogue/.test(r.results[0].message));
r = run([{ op: 'add_furniture', item: 'sofa', room: 'Garage' }]);
check('an unknown room is refused and the real rooms are listed', !r.results[0].ok && /Kitchen, Lounge/.test(r.results[0].message));
r = run([{ op: 'add_furniture', item: 'side_table', room: 'Lounge', place: 'north' }]);
const table = r.plan.furniture.find((f) => f.type === 'side_table');
check('a piece added on an occupied wall goes beside what is there, not on it', okAll(r) && table && Math.abs(table.position.x - 650) >= 100 + table.width / 2, why(r));
r = run([{ op: 'add_furniture', item: 'sofa', room: 'Lounge', place: 'north' }]);
check('a piece with no room left on that wall is refused', !r.results[0].ok && /no free space/.test(r.results[0].message), r.results[0].message);
r = run([{ op: 'move_furniture', item: 'sofa', room: 'Lounge', place: 'south' }]);
check('moves a piece to another wall and turns its back to it', okAll(r) && r.plan.furniture[0].position.y > 200 && r.plan.furniture[0].rotation === 180, why(r));
r = run([{ op: 'move_furniture', item: 'sofa', room: 'Lounge', room_b: 'Kitchen', place: 'west' }]);
check('moves a piece to another room', okAll(r) && r.plan.furniture[0].position.x < 400 && r.plan.furniture[0].rotation === 270, why(r));
r = run([{ op: 'rotate_furniture', item: 'sofa', room: 'Lounge', rotation: 90 }]);
check('turns a piece', okAll(r) && r.plan.furniture[0].rotation === 90);
r = run([{ op: 'remove_furniture', item: 'sofa', room: 'Lounge' }]);
check('removes a piece', okAll(r) && r.plan.furniture.length === 0);
r = run([{ op: 'remove_furniture', item: 'sofa', room: 'Kitchen' }]);
check('removing what is not there is refused', !r.results[0].ok);

// --- floors and names
r = run([{ op: 'set_floor', room: 'Kitchen', material: 'tile_white' }, { op: 'rename_room', room: 'Lounge', name: 'Living Room' }]);
check('changes a floor and a name', okAll(r) && r.plan.rooms[0].floorMaterial === 'tile_white' && r.plan.rooms[1].name === 'Living Room', why(r));
r = run([{ op: 'set_floor', room: 'Kitchen', material: 'lava' }]);
check('an unknown floor is refused and the choices listed', !r.results[0].ok && /oak/.test(r.results[0].message));

// --- the textured floors and wall finishes, by name, by word or by file name
const faces = (plan, id) => plan.walls.find((w) => w.id === id).faceFinishes ?? [];
r = run([{ op: 'set_floor', room: 'Kitchen', material: 'pale_oak_herringbone' }]);
check('lays a textured floor', okAll(r) && /oak_pale_herringbone\.webp$/.test(r.plan.rooms[0].texture?.src) && r.plan.rooms[0].texture.scaleCm > 100 && /floor Pale Oak Herringbone/.test(describePlan(r.plan)), why(r));
r = run([{ op: 'set_floor', room: 'Kitchen', material: 'pale_oak_herringbone' }, { op: 'set_floor', room: 'Kitchen', material: 'oak' }]);
check('a basic floor takes the texture away again', okAll(r) && !r.plan.rooms[0].texture && r.plan.rooms[0].floorMaterial === 'oak', why(r));
r = run([{ op: 'paint_walls', room: 'Kitchen', material: 'paper_jungle', side: 'west' }]);
check('one accent wall gets the wallpaper, the others stay', okAll(r) && faces(r.plan, 'w').some((f) => /paper_jungle/.test(f.texture?.src)) && r.plan.walls.filter((w) => w.faceFinishes?.length).length === 1 && /Walls: Jungle/.test(describePlan(r.plan)), why(r));
r = run([{ op: 'paint_walls', room: 'Kitchen', material: 'White Microcement' }]);
check('a finish on all walls of a room', okAll(r) && r.plan.walls.filter((w) => w.faceFinishes?.length).length >= 3, why(r));
r = run([{ op: 'paint_walls', room: 'Kitchen', material: 'jungle', side: 'west' }, { op: 'paint_walls', room: 'Kitchen', color: '#eeeeee' }]);
check('painting the room afterwards leaves the accent wall', okAll(r) && faces(r.plan, 'w').some((f) => /paper_jungle/.test(f.texture?.src)) && r.plan.walls.filter((w) => w.faceFinishes?.length).length >= 3, why(r));
r = run([{ op: 'paint_walls', room: 'Kitchen', color: '#aabbcc', side: 'west' }]);
check('one painted accent wall', okAll(r) && r.plan.walls.filter((w) => w.faceFinishes?.length).length === 1, why(r));
r = run([{ op: 'set_floor', room: 'Kitchen', material: 'jungle' }, { op: 'paint_walls', room: 'Kitchen', material: 'sisal' }, { op: 'paint_walls', room: 'Kitchen', material: 'lava' }]);
check('wallpaper on the floor, carpet on the wall and unknown finishes are refused', r.results.every((x) => !x.ok), why(r));

// --- openings
r = run([{ op: 'add_window', room: 'Kitchen', side: 'west', width: 100 }]);
check('adds a window on a named wall', okAll(r) && r.plan.openings.length === 4 && r.plan.openings[3].wallId === 'w' && r.plan.openings[3].sill === 90, why(r));
r = run([{ op: 'add_door', room: 'Lounge', side: 'east', style: 'sliding' }]);
check('adds a sliding door and sizes it', okAll(r) && r.plan.openings[3].style === 'sliding' && r.plan.openings[3].width === 180, why(r));
r = run([{ op: 'add_door', room: 'Kitchen', room_b: 'Lounge' }]);
check('a second door with no wall left between two rooms is refused', !r.results[0].ok && /no free stretch/.test(r.results[0].message), r.results[0].message);
r = run([{ op: 'remove_opening', ref: 'door 1' }, { op: 'add_door', room: 'Kitchen', room_b: 'Lounge', style: 'pocket' }]);
check('a door goes between two named rooms', okAll(r) && r.plan.openings.filter((o) => o.wallId === 'mid').length === 1 && r.plan.openings.at(-1).style === 'pocket', why(r));
r = run([{ op: 'add_window', room: 'Lounge', side: 'north' }]);
const wins = r.plan.openings.filter((o) => o.wallId === 'n');
check('a second window on a wall keeps clear of the first', okAll(r) && wins.length === 2 && Math.abs(wins[0].offset - wins[1].offset) * 900 >= 130, why(r));
r = run([{ op: 'add_window', room: 'Kitchen', side: 'north', width: 300 }, { op: 'add_window', room: 'Kitchen', side: 'north', width: 300 }]);
check('a window with no wall left for it is refused', r.results[0].ok && !r.results[1].ok, r.results.map((x) => x.message).join(' | '));
r = run([{ op: 'remove_opening', ref: 'window 1' }]);
check('removes an opening by reference', okAll(r) && r.plan.openings.length === 2 && !r.plan.openings.some((o) => o.id === 'w1'));
r = run([{ op: 'resize_opening', ref: 'door 2', width: 120 }]);
check('resizes an opening by reference', okAll(r) && r.plan.openings.find((o) => o.id === 'd2').width === 120);
r = run([{ op: 'resize_opening', ref: 'door 9', width: 120 }]);
check('an unknown reference is refused', !r.results[0].ok);
check('references follow plan order', [...openingRefs(house()).keys()].join(',') === 'door 1,door 2,window 1');

// --- walls and rooms
r = run([{ op: 'move_wall', room: 'Kitchen', side: 'east', by: 100 }]);
const kb = r.plan.rooms[0].points.map((p) => p.x), lb = r.plan.rooms[1].points.map((p) => p.x);
check('moving a shared wall grows one room and shrinks the other', okAll(r) && Math.max(...kb) === 500 && Math.min(...lb) === 500 && r.plan.walls.find((w) => w.id === 'mid').start.x === 500, why(r));
check('and leaves the plan sound', checkPlan(r.plan).length === 0, JSON.stringify(checkPlan(r.plan)));
r = run([{ op: 'move_wall', room: 'Kitchen', side: 'north', by: 100 }]);
check('moving an outside wall moves the whole line', okAll(r) && r.plan.rooms.every((x) => Math.min(...x.points.map((p) => p.y)) === -100) && r.plan.walls.find((w) => w.id === 'n').start.y === -100, why(r));
check('furniture against the moved wall goes with it', r.plan.furniture[0].position.y === -40, String(r.plan.furniture[0].position.y));
r = run([{ op: 'move_wall', room: 'Kitchen', side: 'east', by: 450 }]);
check('a move that would crush the next room is refused', !r.results[0].ok && /Lounge/.test(r.results[0].message), r.results[0].message);
r = run([{ op: 'move_wall', room: 'Kitchen', side: 'east', by: -320 }]);
check('a move that would crush the room itself is refused', !r.results[0].ok);
r = run([{ op: 'add_room', name: 'Utility', room_b: 'Kitchen', side: 'south', width: 300, depth: 250 }]);
const util = r.plan.rooms.find((x) => x.name === 'Utility');
check('adds a room against an existing wall', okAll(r) && util && r.plan.walls.length >= 8, why(r));
check('the new room has a door and the plan is sound', util && checkPlan(r.plan).length === 0, JSON.stringify(checkPlan(r.plan)));
check('the new room shows up in the description', describePlan(r.plan).includes('Utility: 3 x 2.5 m'), describePlan(r.plan));
{
  // A window sits in the middle of the wall the new room is built against: the door goes beside it.
  const withWindow = house();
  withWindow.openings.push({ id: 'w9', wallId: 's', type: 'window', offset: (900 - 200) / 900, width: 120, height: 120, sill: 90 });
  const built = run([{ op: 'add_room', name: 'Utility', room_b: 'Kitchen', side: 'south', width: 400, depth: 250 }], withWindow);
  const way = built.plan.openings.at(-1);
  check('a new room finds free wall for its door when a window is in the way', okAll(built) && way.type === 'door' && Math.abs(way.offset * 900 - 700) >= 110 && /door to Kitchen/.test(built.results[0].message) && checkPlan(built.plan).length === 0, built.results[0].message);
}
r = run([{ op: 'add_room', name: 'Study', room_b: 'Kitchen', side: 'east', width: 300, depth: 250 }]);
check('a new room on top of an existing one is refused', !r.results[0].ok && /Lounge/.test(r.results[0].message), r.results[0].message);

// --- mixed batches
r = run([{ op: 'frobnicate' }, { op: 'rename_room', room: 'Kitchen', name: 'Galley' }]);
check('an unknown operation is refused and the rest still apply', !r.results[0].ok && r.results[1].ok && r.plan.rooms[0].name === 'Galley');

// --- the capability list comes from the app's own data
const brief = capabilityBrief();
check('capabilities list furniture, floors and styles', /sofa/.test(brief) && /armchair\*/.test(brief) && /tile_white/.test(brief) && /out_lawn/.test(brief) && /sliding/.test(brief));
check('capabilities stay small enough to send with every request', brief.length < 5600, String(brief.length));

const homeBrief = capabilityBrief(true);
check('only the AI bar hears about the finishes', /^Carpet: .*sisal/m.test(homeBrief) && /jungle\^/.test(homeBrief) && !/FINISHES/.test(brief));

// --- every bundled sample can be described, and a harmless edit leaves it sound
for (const s of SAMPLES) {
  const built = s.build();
  const floors = built.floorGeom ? Object.values(built.floorGeom) : [built];
  const sizes = floors.map((g) => describePlan(g).length);
  check(`${s.id}: describes in under 7000 characters a storey`, sizes.every((n) => n > 40 && n < 7000), sizes.join(','));
  const g = floors[0];
  const indoor = g.rooms.find((x) => !x.outdoor);
  if (!indoor) continue;
  const out = applyPlanOps(g, [{ op: 'set_floor', room: indoor.name, material: 'walnut' }, { op: 'rename_room', room: indoor.name, name: 'Renamed' }]);
  check(`${s.id}: a floor change and a rename apply cleanly`, out.results.every((x) => x.ok) && checkPlan(out.plan).length === 0, out.results.map((x) => x.message).join(' | '));
}

// --- a re-arrangement: a piece that moves later in the same answer must not block an earlier one
// (part 52 replay: "rearrange terrace furniture more realistically" on the villa turned the
// patio table across the terrace, but the chairs it would land on only moved afterwards).
{
  const villa = SAMPLES.find((s) => s.id === 'modern-villa').build();
  const g = Object.values(villa.floorGeom ?? { a: villa }).find((f) => f.rooms.some((r) => r.name === 'Terrace'));
  const text = describePlan(g, 'Ground floor');
  const at = (ref) => { const i = text.indexOf(`${ref} [`); const m = i < 0 ? null : /@(-?[0-9]+),(-?[0-9]+)/.exec(text.slice(i)); return m ? { x: +m[1], y: +m[2] } : null; };
  const t = at('patio_table 1');
  check('re-arrange: the villa terrace table is in the description', !!t, text.slice(0, 80));
  if (t) {
    const ops = [
      { op: 'place_furniture', item: 'patio_table 1', x: t.x, y: t.y - 40, rotation: 90 },
      { op: 'place_furniture', item: 'patio_chair 1', x: t.x - 130, y: t.y - 40, rotation: 90 },
      { op: 'place_furniture', item: 'patio_chair 2', x: t.x + 130, y: t.y - 40, rotation: 270 },
      { op: 'place_furniture', item: 'patio_chair 3', x: t.x - 50, y: t.y + 80, rotation: 0 },
      { op: 'place_furniture', item: 'patio_chair 4', x: t.x + 50, y: t.y + 80, rotation: 0 },
    ];
    const out = applyPlanOps(g, ops);
    check('re-arrange: the table moves even though chairs stand there until their own step', out.results[0].ok, out.results[0].message);
    check('re-arrange: every piece of the set moves', out.results.every((r) => r.ok), out.results.map((r) => r.message).join(' | '));
    const fp = (f) => { const turned = ((f.rotation % 180) + 180) % 180 === 90; const w = turned ? f.depth : f.width; const d = turned ? f.width : f.depth; return [f.position.x - w / 2, f.position.y - d / 2, f.position.x + w / 2, f.position.y + d / 2]; };
    const moved = out.plan.furniture.filter((f) => /^patio_(table|chair)$/.test(f.type) && f.position.y < 760);
    let clash = '';
    for (let i = 0; i < moved.length; i++) for (let j = i + 1; j < moved.length; j++) {
      const a = fp(moved[i]); const b = fp(moved[j]);
      if (a[0] < b[2] - 10 && b[0] < a[2] - 10 && a[1] < b[3] - 10 && b[1] < a[3] - 10) clash += `${moved[i].type}/${moved[j].type} `;
    }
    check('re-arrange: all five pieces of the set are found', moved.length === 5, String(moved.length));
    check('re-arrange: the set ends with no two pieces overlapping', clash === '', clash);
    const lone = applyPlanOps(g, [{ op: 'place_furniture', item: 'patio_table 1', x: t.x, y: t.y - 40, rotation: 90 }]);
    check('re-arrange: a lone move still respects pieces that stay put', !lone.results[0].ok, lone.results[0].message);

    // If a lifted piece's own move is refused, it never left its spot: nothing may have been put on it.
    const table = g.furniture.find((f) => f.type === 'patio_table');
    // Only pieces this answer moved or added: the sample's own chairs already tuck under the table.
    const changedBy = (plan) => plan.furniture.filter((f) => {
      const before = g.furniture.find((x) => x.id === f.id);
      return !before || before.position.x !== f.position.x || before.position.y !== f.position.y;
    });
    const onTable = (plan) => changedBy(plan).filter((f) => f.id !== table.id).some((f) => {
      const a = fp(f); const b = fp(plan.furniture.find((x) => x.id === table.id));
      return a[0] < b[2] - 10 && b[0] < a[2] - 10 && a[1] < b[3] - 10 && b[1] < a[3] - 10;
    });
    const refusedLater = [
      ['off the plan', { op: 'place_furniture', item: 'patio_table 1', x: -5000, y: -5000 }],
      ['no position', { op: 'place_furniture', item: 'patio_table 1', x: null, y: null }],
    ];
    for (const [why, tableOp] of refusedLater) {
      for (const [what, first] of [
        ['a chair', { op: 'place_furniture', item: 'patio_chair 1', x: t.x, y: t.y, rotation: 0 }],
        ['a new piece', { op: 'place_furniture', item: 'planter_box', x: t.x, y: t.y, rotation: 0 }],
      ]) {
        const r = applyPlanOps(g, [first, tableOp]);
        check(`re-arrange: ${what} is never put on the table when the table's own move is refused (${why})`, !onTable(r.plan) && !r.results[1].ok, r.results.map((x) => `${x.ok}:${x.message}`).join(' | '));
      }
    }
  }
}

// --- the server half (workers/design-sync/src/ai-chat.ts): what goes to the model and what is accepted back
{
  const { readFileSync } = await import('node:fs');
  const dir2 = mkdtempSync(join(tmpdir(), 'hd-planchat-w-'));
  removeAtExit(dir2);
  const out = join(dir2, 'chat.mjs');
  await build({ entryPoints: [join(root, 'workers/design-sync/src/ai-chat.ts')], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'silent' });
  const chat = await import(pathToFileURL(out).href);
  rmSync(dir2, { recursive: true, force: true });

  const answer = chat.sanitizeChat({
    reply: 'Done.',
    ops: [
      { op: 'add_furniture', room: 'Kitchen', item: 'sofa', place: 'north', width: 99999, by: null },
      { op: 'drop_tables', room: 'Kitchen' },
      { op: 'move_wall', room: 'Kitchen', side: 'up', by: 5000 },
      'nonsense',
    ],
    unmet: [
      { kind: 'missing_feature', wanted: 'paint walls blue, call me on +44 7700 900123 or me@example.com see https://x.example/a' },
      { kind: 'made_up', wanted: 'x' },
    ],
  });
  const lineOp = chat.parseOpLine('place_furniture item="dining chair 2" x=310 y=240.5 rotation=90 colour=red');
  check('an operation line is read into fields', lineOp.op === 'place_furniture' && lineOp.item === 'dining chair 2' && lineOp.x === 310 && lineOp.y === 240.5 && lineOp.rotation === 90 && !('colour' in lineOp));
  const lines = chat.sanitizeChat({ reply: 'Done.', ops: ['place_furniture item=sofa x=310 y=240 rotation=180', 'furnish_room room="Main bedroom" style=bedroom', 'blow_up room=Kitchen'], unmet: [] });
  check('the server takes operation lines and drops unknown ones', lines.ops.length === 2 && lines.ops[0].x === 310 && lines.ops[0].rotation === 180 && lines.ops[1].room === 'Main bedroom');
  const legacy = chat.sanitizeChat({ reply: 'Done.', ops: ['place_furniture item=sofa x=1 y=1', 'set_floor room=Kitchen material=oak'], unmet: [] }, false);
  check('an app older than 1.22.66 never gets operations it does not know', legacy.ops.length === 1 && legacy.ops[0].op === 'set_floor');
  check('which app versions know the layout operations', chat.knowsNewChatOps('1.22.66') && chat.knowsNewChatOps('1.23.0') && !chat.knowsNewChatOps('1.22.65') && !chat.knowsNewChatOps(null));
  const hist = chat.chatHistory([...Array.from({ length: 9 }, (_, i) => ({ who: i % 2 ? 'ai' : 'you', text: `turn ${i}` })), { who: 'system', text: 'x' }, 'junk']);
  check('chat history keeps the last turns, in order, and drops anything malformed', hist.length === 6 && hist[0].text === 'turn 3' && hist[5].text === 'turn 8', JSON.stringify(hist));
  check('chat history is capped in characters', chat.chatHistory(Array.from({ length: 6 }, () => ({ who: 'you', text: 'x'.repeat(240) }))).reduce((n, t) => n + t.text.length, 0) <= chat.MAX_CHAT_HISTORY_CHARS);
  const withHistory = chat.chatPrompt('plan', 'caps', 'do it', 'en', [{ who: 'you', text: 'make the terrace realistic' }, { who: 'ai', text: 'Done.' }]);
  check('the prompt carries earlier turns before the request', /EARLIER IN THIS CHAT\nCustomer: make the terrace realistic\nYou: Done\.\n\nTHE REQUEST\ndo it$/.test(withHistory.user));
  check('the prompt tells the assistant to act rather than ask', /Act, do not ask/.test(withHistory.system) && /Never answer with only a question/.test(withHistory.system));
  check('an old app is not told about operations it lacks', !chat.chatPrompt('p', 'c', 'r', 'en', [], false).system.includes('place_furniture'));
  check('server keeps known operations and drops unknown ones', answer.ops.length === 2 && answer.ops[0].op === 'add_furniture' && answer.ops[1].op === 'move_wall');
  check('server clamps numbers and rejects unknown sides', answer.ops[0].width === 2000 && answer.ops[1].side === null && answer.ops[1].by === 1000);
  check('unmet requests are scrubbed of contact details', answer.unmet.length === 1 && !/@|7700|https/.test(answer.unmet[0].wanted) && /paint walls blue/.test(answer.unmet[0].wanted), answer.unmet[0]?.wanted);
  let threw = false;
  try { chat.sanitizeChat({ reply: '', ops: [], unmet: [] }); } catch { threw = true; }
  check('an answer with no reply is rejected', threw);
  check('requests are length-checked', chat.chatRequest('hi') === null && chat.chatRequest('x'.repeat(301)) === null && chat.chatRequest('make the kitchen wider') !== null);
  check('plan text over the cap is rejected', chat.chatPlanText('x'.repeat(chat.MAX_CHAT_PLAN_CHARS + 1)) === null);
  const prompt = chat.chatPrompt(describePlan(house()), capabilityBrief(), 'make the kitchen wider', 'de');
  check('the prompt carries the storey, the capability list and the request as data', prompt.user.includes('Kitchen: 4 x 3 m') && prompt.user.includes('FLOORS for rooms') && prompt.user.endsWith('make the kitchen wider'));
  check('the prompt asks for the reply in the language of the app', prompt.system.includes('German'));
  check('the prompt explains every operation the schema allows', chat.CHAT_OPS.every((op) => prompt.system.includes(op)));
  // The engine understands every operation the server lets through.
  const engineSource = readFileSync(join(root, 'src/lib/planChat.ts'), 'utf-8');
  check('server and app agree on the list of operations', chat.CHAT_OPS.every((op) => engineSource.includes(`case '${op}'`)));
  // Worst-case cost: the caps and the price have to agree (points.ts G1).
  const points = readFileSync(join(root, 'workers/design-sync/src/points.ts'), 'utf-8');
  const price = /plan_chat:\s*\{\s*points:\s*(\d+),\s*maxCostUsd:\s*([0-9.]+)/.exec(points);
  const usdPerPoint = Number(/USD_PER_POINT = ([0-9.]+)/.exec(points)[1]);
  check('the capability list the app sends fits the server cap with room to grow', capabilityBrief().length <= chat.MAX_CHAT_CAPABILITY_CHARS - 300, `${capabilityBrief().length}`);
  // 1.22.81 (EXEC cycle 639): room for about 40 more catalogue types (about 14 characters each) on top of the margin.
  check('the capability cap has room for 40 more catalogue types', chat.MAX_CHAT_CAPABILITY_CHARS - capabilityBrief().length >= 300 + 40 * 14, `${capabilityBrief().length} of ${chat.MAX_CHAT_CAPABILITY_CHARS}`);
  // The app asks the assistant (ai-assistant.ts); this route stays for the store apps that are already installed.
  const bar = readFileSync(join(root, 'src/components/AiBar.tsx'), 'utf-8'), assistant = readFileSync(join(root, 'workers/design-sync/src/ai-assistant.ts'), 'utf-8');
  const cap = (source, name) => Number(new RegExp(`${name} = ([0-9_]+);`).exec(source)?.[1].replaceAll('_', ''));
  check('the home the app sends fits the server, with room for the line about Pro', cap(bar, 'MAX_HOME_CHARS') <= cap(assistant, 'MAX_ASSIST_HOME_CHARS') - 60, `${cap(bar, 'MAX_HOME_CHARS')} of ${cap(assistant, 'MAX_ASSIST_HOME_CHARS')}`);
  check('the list with the finishes fits the server, with room for 60 more', capabilityBrief(true).length <= cap(assistant, 'MAX_ASSIST_CAPABILITY_CHARS') - 60 * 20, `${capabilityBrief(true).length}`);
  check('app and server agree on the length of a request', cap(bar, 'MAX_REQUEST_CHARS') === cap(assistant, 'MAX_ASSIST_REQUEST_CHARS'));
  // The instructions as sent, plus every capped input at its cap, plus labels and the Pro line.
  const system = chat.chatPrompt('', '', '', 'en', [], true).system.length;
  const inputTokens = (system + 200 + chat.MAX_CHAT_CAPABILITY_CHARS + chat.MAX_CHAT_PLAN_CHARS + chat.MAX_CHAT_REQUEST_CHARS + chat.MAX_CHAT_HISTORY_CHARS + 6 * 12) / 3.5;
  const worst = inputTokens * chat.CHAT_USD_PER_TOKEN.input + chat.CHAT_MAX_TOKENS * chat.CHAT_USD_PER_TOKEN.output;
  check('the chat is priced for the model it runs on', chat.CHAT_MODEL === 'claude-sonnet-5-6' && chat.CHAT_USD_PER_TOKEN.input === 2e-6 && chat.CHAT_USD_PER_TOKEN.output === 10e-6);
  check('there is room for a re-arrangement of a furnished home (measured 1,700 to 2,500 tokens)', chat.CHAT_MAX_TOKENS >= 2500, `${chat.CHAT_MAX_TOKENS}`);
  check('the chat price covers its worst case', price && Number(price[1]) * usdPerPoint >= Number(price[2]) && Number(price[2]) >= worst - 1e-9, `${price?.[1]} points, max ${price?.[2]}, worst ${worst.toFixed(4)}`);
  const worker = readFileSync(join(root, 'workers/design-sync/src/index.ts'), 'utf-8');
  check('the route is metered and logs what could not be done', worker.includes("url.pathname === '/v1/ai/plan-chat'") && /runMetered\([\s\S]{0,200}'plan_chat'/.test(worker) && worker.includes('logUnmet('));
  const migration = readFileSync(join(root, 'workers/design-sync/migrations/0015_chat_unmet.sql'), 'utf-8');
  check('the unmet table stores no account or install', /CREATE TABLE IF NOT EXISTS chat_unmet/.test(migration) && !/subject|install|email|\bip\b/i.test(migration.split('CREATE TABLE')[1]));
}

console.log(failed ? `\nPLAN CHAT: ${failed} FAILED` : '\nPLAN CHAT: all green');
process.exit(failed ? 1 : 0);
