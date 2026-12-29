// HomeDesigner inside ChatGPT (workers/chatgpt).
//
//   * the assistant's rooms become walls that never overlap, and a plan it got
//     wrong comes back with words it can act on;
//   * the server speaks the protocol, and never says a word about Pro or price
//     (OpenAI refuses plugins that sell);
//   * a design and what was changed by hand survive the trip through the link,
//     and a link somebody tampered with changes nothing.
//
//   node tests/chatgpt.mjs
import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { deflateRawSync } from 'node:zlib';
import { removeAtExit } from './temp-dir.mjs';

const dir = mkdtempSync(join(tmpdir(), 'hdchatgpt-'));
removeAtExit(dir);
const load = async (contents, name) => {
  const outfile = join(dir, name);
  await build({
    stdin: { contents, resolveDir: process.cwd(), loader: 'ts' }, bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent',
    define: { 'import.meta.env.BASE_URL': '"/app/"', 'import.meta.env.VITE_CLOUD_SYNC_URL': '""' },
  });
  return import(pathToFileURL(outfile).href);
};
let server, app;
try {
  [server, app] = await Promise.all([
    load("export { default as worker } from './workers/chatgpt/src/index.ts'; export * from './workers/chatgpt/src/plan.ts'; export * from './src/lib/kitchenFit.ts';", 'server.mjs'),
    load("export * from './src/lib/planLink.ts'; export * from './src/lib/planChanges.ts'; export { parseSharedPlan } from './src/lib/sharedPlan.ts'; export { blueprintToSnapshot } from './src/lib/aiPlan.ts'; export { FURNITURE_CATALOG } from './src/data/furnitureCatalog.ts';", 'app.mjs'),
  ]);
} finally { rmSync(dir, { recursive: true, force: true }); }

let checks = 0;
const check = (name, run) => { try { run(); checks += 1; } catch (error) { console.error(`FAIL ${name}\n${error.message}`); process.exitCode = 1; } };
const env = { PUBLIC_ORIGIN: 'https://plugin.example.com', WIDGET_VERSION: 'abc123', ASSETS: { fetch: async () => new Response('<html>window</html>') } };
const send = async (body, init = {}) => server.worker.fetch(new Request('https://plugin.example.com/mcp', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), ...init }), env);
const rpc = async (method, params, id = 1) => (await send({ jsonrpc: '2.0', id, method, params })).json();

const room = (id, type, name) => ({ id, type, name });
const cottage = {
  title: 'Cottage', width_m: 10.4, depth_m: 7.8, entrance: 'r5',
  floors: [{ layout: { direction: 'column', parts: [
    { size: 3.4, split: { direction: 'row', parts: [{ size: 3.9, room: room('r1', 'bedroom', 'Main bedroom') }, { size: 2.5, room: room('r2', 'bathroom', 'Bathroom') }, { size: 4, room: room('r3', 'bedroom', 'Bedroom 2') }] } },
    { size: 4.4, split: { direction: 'row', parts: [{ size: 7.6, room: room('r4', 'open_living', 'Living') }, { size: 2.8, room: room('r5', 'hallway', 'Entrance') }] } },
  ] } }],
  doors: [{ a: 'r4', b: 'r1', kind: 'door' }, { a: 'r4', b: 'r2', kind: 'door' }, { a: 'r5', b: 'r3', kind: 'door' }, { a: 'r4', b: 'r5', kind: 'open' }],
};
const box = (id, type, x, y, width, depth) => ({ id, type, name: id, x, y, width, depth });
// Inside sizes read off a drawing: the walls between rooms show up as gaps.
const flat = {
  title: 'Flat', units: 'imperial', entrance: { room: 'hall', side: 'right' },
  floors: [{
    rooms: [box('liv', 'living', 0, 0, 4.3, 5.1), box('kit', 'kitchen', 4.45, 0, 2.9, 3), box('hall', 'hallway', 4.45, 3.12, 2.9, 1.98), box('bed', 'bedroom', 0, 5.22, 4.3, 3.4), box('bath', 'bathroom', 4.45, 5.22, 2.1, 2.2)],
    doors: [{ a: 'hall', b: 'liv', kind: 'door' }, { a: 'hall', b: 'kit', kind: 'door' }, { a: 'hall', b: 'bath', kind: 'door' }, { a: 'liv', b: 'bed', kind: 'door' }],
    windows: [{ room: 'liv', side: 'left' }, { room: 'kit', side: 'top' }, { room: 'bed', side: 'bottom' }],
  }],
};
const overlaps = (rooms) => rooms.some((a, i) => rooms.slice(i + 1).some((b) => Math.min(a.x + a.w, b.x + b.w) > Math.max(a.x, b.x) && Math.min(a.y + a.h, b.y + b.h) > Math.max(a.y, b.y)));

// ---- plans
const designed = server.designedPlan(cottage);
const measured = server.measuredPlan(flat);
check('a described home fills its rectangle', () => {
  const { rooms } = designed.plan.floors[0];
  assert.equal(rooms.reduce((s, r) => s + r.w * r.h, 0), designed.plan.widthCm * designed.plan.depthCm);
  assert.ok(!overlaps(rooms));
});
check('the size asked for is the size drawn', () => { assert.ok(Math.abs(designed.plan.widthCm - 1040) <= 10 && Math.abs(designed.plan.depthCm - 780) <= 10); });
check('neighbours on a drawing share one wall', () => {
  const [liv, kit, hall, bed, bath] = measured.plan.floors[0].rooms;
  assert.equal(liv.x + liv.w, kit.x); assert.equal(kit.x, hall.x); assert.equal(hall.y, kit.y + kit.h); assert.equal(bed.y, liv.y + liv.h); assert.equal(bath.x, liv.w);
  assert.ok(!overlaps(measured.plan.floors[0].rooms));
});
check('doors, windows and front door as the drawing shows them', () => {
  const kinds = measured.plan.floors[0].openings.map((o) => o.kind);
  assert.equal(kinds.filter((k) => k === 'door').length, 4); assert.equal(kinds.filter((k) => k === 'entrance').length, 1); assert.ok(kinds.filter((k) => k === 'window').length >= 3);
  const front = measured.plan.floors[0].openings.find((o) => o.kind === 'entrance');
  assert.ok(front.vertical && front.x === measured.plan.floors[0].rooms[2].x + measured.plan.floors[0].rooms[2].w);
  assert.deepEqual(measured.remarks, []);
});
check('no window or front door opens into another room', () => {
  for (const { plan } of [designed, measured]) for (const o of plan.floors[0].openings.filter((x) => x.rooms.length === 1)) {
    const touching = plan.floors[0].rooms.filter((r) => (o.vertical ? (r.x === o.x || r.x + r.w === o.x) && o.y > r.y && o.y < r.y + r.h : (r.y === o.y || r.y + r.h === o.y) && o.x > r.x && o.x < r.x + r.w));
    assert.equal(touching.length, 1, `${o.kind} at ${o.x},${o.y}`);
  }
});
check('a room without a door gets one, and that is said', () => {
  const shut = structuredClone(flat); shut.floors[0].doors.pop();
  const drawn = server.measuredPlan(shut);
  assert.ok(drawn.remarks.some((r) => /Added a door/.test(r)));
});
const refused = (name, change, words, draw = server.measuredPlan, from = flat) => check(name, () => {
  const input = structuredClone(from); change(input);
  assert.throws(() => draw(input), (error) => error instanceof server.PlanProblem && words.test(error.message));
});
refused('overlapping rooms are named', (p) => { p.floors[0].rooms[1].x = 3; }, /kit.*overlap|overlap/);
refused('the same id twice', (p) => { p.floors[0].rooms[1].id = 'liv'; }, /used twice/);
refused('a room that is no number wide', (p) => { p.floors[0].rooms[0].width = 'wide'; }, /width of liv/);
refused('an unknown kind of room', (p) => { p.floors[0].rooms[0].type = 'dungeon'; }, /unknown type/);
refused('no rooms', (p) => { p.floors[0].rooms = []; }, /between 1 and 30/);
refused('a plan the size of a city', (p) => { p.width_m = 4000; }, /between 3 and 40/, server.designedPlan, cottage);
refused('a described plan without rooms', (p) => { p.floors[0].layout = {}; }, /does not work/, server.designedPlan, cottage);
check('no message speaks of points or paying', () => {
  for (const [draw, input] of [[server.designedPlan, { ...cottage, floors: [{}] }], [server.measuredPlan, { floors: [{}] }]]) {
    assert.throws(() => draw(input), (error) => !/point|paid|returned/i.test(error.message));
  }
});

// ---- the protocol
const hello = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
const tools = (await rpc('tools/list')).result.tools;
const drawn = (await rpc('tools/call', { name: 'design_floor_plan', arguments: cottage })).result;
const page = (await rpc('resources/read', { uri: tools[0]._meta.ui.resourceUri })).result.contents[0];
check('says hello in the version asked for', () => { assert.equal(hello.result.protocolVersion, '2025-06-18'); assert.ok(hello.result.capabilities.tools); });
check('every tool is marked as harmless and names its window', () => {
  assert.deepEqual(tools.map((t) => t.name), ['design_floor_plan', 'redraw_floor_plan', 'design_kitchen']);
  for (const t of tools) assert.deepEqual([t.annotations.readOnlyHint, t.annotations.destructiveHint, t.annotations.openWorldHint, t._meta.ui.resourceUri], [true, false, false, 'ui://homedesigner/plan-abc123.html']);
});
check('the window may only talk to its own server', () => {
  assert.equal(page.mimeType, 'text/html;profile=mcp-app');
  assert.deepEqual(page._meta.ui.csp, { connectDomains: [env.PUBLIC_ORIGIN], resourceDomains: [env.PUBLIC_ORIGIN] });
});
check('the answer matches the schema it promises', () => {
  const fits = (schema, value, at) => {
    if (schema.type === 'object') { assert.deepEqual(Object.keys(value).filter((k) => !schema.properties[k]), [], at); for (const k of schema.required) assert.ok(k in value, `${at}.${k}`); for (const k in value) fits(schema.properties[k], value[k], `${at}.${k}`); }
    else if (schema.type === 'array') value.forEach((v, i) => fits(schema.items, v, `${at}[${i}]`));
    else assert.equal(typeof value, schema.type, at);
  };
  fits(tools[0].outputSchema, drawn.structuredContent, 'plan');
});
check('nothing sells anything', () => {
  const said = JSON.stringify([hello, tools, drawn.content, drawn.structuredContent, page._meta]);
  // In the window's code `subscribe` is also the name of a function: there only the noun counts.
  const code = ['main', 'KitchenPanel'].map((f) => readFileSync(`workers/chatgpt/widget/${f}.tsx`, 'utf8')).join('\n').replace(/^\s*\/\/.*$/gm, '');
  assert.equal(/.{0,30}(?:\bpro\b|price|upgrade|subscri|trial|discount|lifetime|[$€]\s?\d).{0,30}/i.exec(said)?.[0], undefined);
  assert.equal(/.{0,30}(?:\bpro\b|price|upgrade|subscription|trial|discount|lifetime|[$€]\s?\d).{0,30}/i.exec(code)?.[0], undefined);
});
const wrong = (await rpc('tools/call', { name: 'design_floor_plan', arguments: {} })).result;
const unknown = await rpc('tools/call', { name: 'constructor', arguments: {} });
const nothing = await rpc('nope');
const statuses = [await send({ jsonrpc: '2.0', method: 'notifications/initialized' }), await send('{'), await send(`"${'x'.repeat(100_001)}"`),
  await server.worker.fetch(new Request('https://plugin.example.com/mcp'), env), await server.worker.fetch(new Request('https://plugin.example.com/.well-known/openai-apps-challenge'), env)].map((r) => r.status);
check('mistakes get an answer', () => {
  assert.equal(wrong.isError, true); assert.equal(unknown.error.code, -32602); assert.equal(nothing.error.code, -32601);
  assert.deepEqual(statuses, [202, 400, 413, 405, 404]);
});

// ---- the link into the app
const open = async (packed) => { const raw = await app.unpackPlan(packed); return { raw, shared: raw && app.parseSharedPlan(raw) }; };
const plain = await open(drawn._meta.plan);
const feet = await open(await app.packPlan({ blueprint: measured.plan, units: 'imperial' }));
check('the plan in the link is the plan that was drawn', () => {
  assert.equal(plain.shared.units, 'metric'); assert.equal(feet.shared.units, 'imperial');
  const bare = (p) => [p.title, p.widthCm, p.depthCm, p.floors.map((f) => [f.rooms.map((r) => [r.type, r.name, r.x, r.y, r.w, r.h]), f.openings.map((o) => [o.kind, o.x, o.y, o.vertical, o.width])])];
  assert.deepEqual(bare(plain.shared.blueprint), bare(designed.plan)); assert.deepEqual(bare(feet.shared.blueprint), bare(measured.plan));
});
const rebuild = (blueprint) => app.blueprintToSnapshot(blueprint, { allowPro: false });
const geoms = (snap) => snap.floors.map((f) => snap.floorGeom[f.id]);
const before = geoms(rebuild(plain.shared.blueprint));
const after = structuredClone(before);
after[0].furniture[0].rotation = 45; after[0].furniture[0].position.x += 12.3; after[0].furniture.pop();
after[0].rooms[0] = { ...after[0].rooms[0], color: '#123456', floorMaterial: '', texture: { src: '/app/textures/marble_01.webp', scaleCm: 120 } };
after[0].walls[1] = { ...after[0].walls[1], faceFinishes: [{ start: 0, end: 0.375, side: 1, color: '#abcdef' }] };
const changes = app.planChanges(before, after.map((g, i) => ({ ...g, rooms: g.rooms.map((r, k) => (k ? before[i].rooms[k] : r)), walls: g.walls.map((w, k) => (k === 1 ? w : before[i].walls[k])) })));
const edited = await app.packPlan({ blueprint: plain.shared.blueprint, units: 'metric', changes });
const again = await open(edited);
const arrived = geoms(app.withPlanChanges(rebuild(again.shared.blueprint), again.raw.changes))[0];
check('no changes, nothing extra', () => assert.equal(app.planChanges(before, before), null));
check('moved furniture and paint arrive', () => {
  assert.equal(arrived.furniture.length, before[0].furniture.length - 1);
  assert.equal(arrived.furniture[0].rotation, 45); assert.ok(Math.abs(arrived.furniture[0].position.x - after[0].furniture[0].position.x) < 0.06);
  assert.deepEqual([arrived.rooms[0].color, arrived.rooms[0].texture.src], ['#123456', '/app/textures/marble_01.webp']);
  assert.deepEqual([arrived.walls[1].faceFinishes[0].end, arrived.walls[1].faceFinishes[0].color], [0.375, '#abcdef']);
});
check('the link stays short enough to open anywhere', () => assert.ok(edited.length < 2500, String(edited.length)));
const proPiece = app.FURNITURE_CATALOG.find((e) => e.pro).type;
const base = [again.raw.changes[0]];
const bent = (change) => { const copy = structuredClone(base); change(copy[0]); return copy; };
for (const [name, set] of Object.entries({
  'a Pro piece': bent((f) => { f[0][0][0] = proPiece; }), 'a piece that does not exist': bent((f) => { f[0][0][0] = '__proto__'; }), 'a picture from elsewhere': bent((f) => { f[1][0][3] = '../../evil'; }),
  'a colour that is code': bent((f) => { f[0][0][8] = 'url(x)'; }), 'a piece at infinity': bent((f) => { f[0][0][1] = 1e9; }), 'a wall that is not there': bent((f) => { f[2][0][0] = 999; }),
  'a thousand pieces': bent((f) => { f[0] = Array(1000).fill(f[0][0]); }), 'another number of floors': [base[0], base[0]], 'plain nonsense': 'x',
})) check(`a link with ${name} changes nothing`, () => { const snap = rebuild(again.shared.blueprint); assert.equal(app.withPlanChanges(snap, set), snap); });

// ---- beds, sofa, floors, walls
const asked = async (interior, name = 'design_floor_plan', from = cottage) => (await rpc('tools/call', { name, arguments: { ...from, ...(interior && { interior }) } })).result;
const inApp = async (result) => { const got = await open(result._meta.plan); const snap = rebuild(got.shared.blueprint); const dressed = app.withPlanChanges(snap, got.raw.changes); return { snap, dressed, geoms: geoms(dressed), packed: result._meta.plan }; };
const pieces = (home) => home.geoms.flatMap((g) => g.furniture.map((f) => f.type));
const usual = await inApp(drawn);
const modern = { beds: 'low_oak', sofa: 'grey_three_seat', floor: 'light_wood', walls: '#f3efe6', rooms: [{ room: 'r2', floor: 'terrazzo' }, { room: 'r3', beds: 'upholstered', walls: '#c9d6cf' }] };
const restyled = await asked(modern);
const home = await inApp(restyled);
const posts = await inApp(await asked({ beds: 'four_poster' }));
const byId = (result) => Object.fromEntries(result.structuredContent.floors.flatMap((f) => f.rooms).map((r) => [r.id, r]));
check('nobody gets high-post beds without asking', () => { assert.ok(pieces(usual).some((t) => t.startsWith('bed_'))); assert.ok(!pieces(usual).includes('bed_double')); assert.ok(pieces(posts).includes('bed_double')); });
check('the choices reach the app through the link', () => {
  assert.notEqual(home.dressed, home.snap);
  assert.ok(pieces(home).includes('sofa_three_seat')); assert.ok(pieces(home).includes('bed_platform_oak')); assert.ok(!pieces(home).includes('sofa'));
  const [r1, r2, r3, r4] = home.geoms[0].rooms;
  assert.match(r1.texture.src, /laminate_floor_02/); assert.match(r2.texture.src, /terrazzo_tiles/); assert.match(r3.texture.src, /laminate_floor_02/); assert.match(r4.texture.src, /laminate_floor_02/);
  const colours = new Set(home.geoms[0].walls.flatMap((w) => (w.faceFinishes ?? []).map((f) => f.color)));
  assert.ok(colours.has('#f3efe6') && colours.has('#c9d6cf'), [...colours].join());
});
check('the outside of the house keeps its finish', () => {
  const outside = (h) => h.geoms[0].walls.flatMap((w) => (w.faceFinishes ?? []).filter((f) => f.color === '#e9e3d6')).length;
  assert.ok(outside(usual) > 0); assert.equal(outside(home), outside(usual));
});
check('the answer lists what stands in each room', () => {
  const said = byId(restyled);
  assert.ok(said.r1.furniture.includes('Oak Platform Bed')); assert.deepEqual([said.r1.floor, said.r1.walls, said.r2.floor, said.r3.walls], ['light_wood', '#f3efe6', 'terrazzo', '#c9d6cf']);
  assert.match(restyled.content[0].text, /In it now: .*low oak platform bed.*three-seat.*light wood.*#f3efe6.*Nothing else about the interior was changed/);
  assert.deepEqual([byId(drawn).r1.floor, byId(drawn).r1.walls], ['standard', 'standard']);
});
const wide = await asked({ sofa: 'tan_leather', rooms: [{ room: 'r9', beds: 'low_oak' }, { room: 'r2', beds: 'upholstered' }] });
const empty = await asked({ beds: 'upholstered' }, 'design_floor_plan', { ...cottage, furnished: false });
const bungalow = { title: 'Bungalow', width_m: 11.5, depth_m: 9.6, entrance: 'r6', doors: ['r1', 'r2', 'r3', 'r4', 'r7'].map((a) => ({ a, b: 'r5', kind: a === 'r7' ? 'open' : 'door' })).concat({ a: 'r6', b: 'r5', kind: 'open' }), interior: { sofa: 'grey_three_seat', beds: 'upholstered' },
  floors: [{ layout: { direction: 'column', parts: [
    { size: 4.2, split: { direction: 'row', parts: [{ size: 3.7, room: room('r1', 'bedroom', 'Main bedroom') }, { size: 3, room: room('r2', 'bedroom', 'Bedroom 2') }, { size: 3, room: room('r3', 'bedroom', 'Bedroom 3') }, { size: 1.8, room: room('r4', 'bathroom', 'Bathroom') }] } },
    { size: 1.2, room: room('r5', 'hallway', 'Hallway') },
    { size: 4.2, split: { direction: 'row', parts: [{ size: 7.5, room: room('r7', 'open_living', 'Living') }, { size: 4, room: room('r6', 'hallway', 'Entrance') }] } },
  ] } }] };
const tight = await asked(undefined, 'design_floor_plan', bungalow);
const tightHome = await inApp(tight);
check('the answer names the pieces that stand there, not the ones asked for', () => {
  const said = tight.content[0].text; const has = pieces(tightHome);
  for (const [type, words] of [['sofa_three_seat', 'grey three-seat sofa'], ['sofa', 'grey two-seat sofa'], ['bed_king_upholstered', 'wide upholstered bed'], ['bed_platform_oak', 'low oak platform bed']]) assert.equal(said.split('Nothing else')[0].includes(words), has.includes(type), words);
  if (!has.includes('sofa_three_seat')) assert.match(said, /Living got a grey two-seat sofa: the sofa asked for does not fit there/);
});
check('what could not be done is said', () => { assert.match(wide.content[0].text, /no room with that id/); assert.match(wide.content[0].text, /Bathroom has no bed/); });
check('no beds are claimed in a home without furniture', () => { assert.doesNotMatch(empty.content[0].text, /platform bed|upholstered/); assert.match(empty.content[0].text, /without furniture, so/); });
const measuredLook = await asked({ floor: 'oak' }, 'redraw_floor_plan', flat);
const refusals = await Promise.all([asked({ beds: 'bunk' }), asked({ walls: 'red' }), asked({ floor: 'constructor' }), asked({ rooms: [{ room: 'r1', sofa: 'x' }] })]);
check('a choice we do not have is refused, with the ones we have', () => { for (const r of refusals) assert.equal(r.isError, true); assert.match(refusals[0].content[0].text, /low_oak, upholstered, four_poster/); });
check('a drawing can be restyled too', () => assert.ok(!JSON.stringify(measuredLook.structuredContent).includes('Double Bed') && /Platform|Upholstered/.test(JSON.stringify(measuredLook.structuredContent))));
check('the assistant is told to say when nothing changed', () => { assert.match(hello.result.instructions, /only changes when a tool is called/); assert.match(hello.result.instructions, /has not changed/); });
const big = structuredClone(cottage); big.floors = [big.floors[0], structuredClone(big.floors[0])];
const bigRooms = JSON.parse(JSON.stringify(big.floors[1]).replaceAll('"r', '"u').replaceAll('"uoom"', '"room"').replaceAll('"uow"', '"row"')); big.floors[1] = bigRooms;
const twoFloors = await asked(modern, 'design_floor_plan', big);
check('a painted two-storey house still fits in a link', () => { if (twoFloors.isError) throw new Error(twoFloors.content[0].text); assert.ok(twoFloors._meta.plan.length < 6000, String(twoFloors._meta.plan.length)); });
// ---- the kitchen designer
const cook = async (args) => (await rpc('tools/call', { name: 'design_kitchen', arguments: args })).result;
const wish = { title: 'Kitchen', width_m: 5, depth_m: 4.4, windows: [{ side: 'top', middle_m: 2.5, width_m: 1.2 }], doors: [{ side: 'bottom', middle_m: 4 }],
  kitchen: { layout: 'l_shape', middle: 'island', fronts: '#2f4a5f', island_fronts: '#b98d5b', worktop: 'marble_calacatta', handles: 'none', oven: 'tower' } };
const cooked = await cook(wish);
const kitchenHome = await inApp(cooked);
const units = kitchenHome.geoms[0].furniture;
const kitchenRoom = (await open(cooked._meta.plan)).shared.blueprint.floors[0].rooms[0];
check('a kitchen is drawn with what was asked for', () => {
  const { kitchen, floors } = cooked.structuredContent;
  assert.equal(floors[0].rooms.length, 1); assert.equal(kitchen.layout, 'l_shape');
  const types = units.map((f) => f.type);
  for (const t of ['kitchen_sink', 'kitchen_hob_induction', 'dishwasher', 'kitchen_oven_tower', 'kitchen_fridge_tall', 'island', 'bar_stool']) assert.ok(types.includes(t), `${t}: ${types}`);
  assert.match(cooked.content[0].text, /Oven Tower/); assert.match(cooked.content[0].text, /Calacatta/);
});
check('fronts, worktop, handles and lights arrive in the app', () => {
  const base = units.find((f) => f.type === 'kitchen_sink');
  assert.deepEqual([base.color, base.worktop, base.handles], ['#2f4a5f', 'marble_calacatta', 'none']);
  assert.equal(units.find((f) => f.type === 'island').color, '#b98d5b');
  assert.ok(units.some((f) => f.underLight)); assert.ok(units.some((f) => f.integratedHood || f.type === 'range_hood'));
  assert.ok(cooked._meta.plan.length < 2500, String(cooked._meta.plan.length));
});
check('the window reads back the kitchen that was asked for', () => {
  const read = server.readKitchen(units, kitchenRoom);
  assert.deepEqual([read.layout, read.middle, read.fronts, read.island_fronts, read.worktop, read.handles, read.oven], ['l_shape', 'island', '#2f4a5f', '#b98d5b', 'marble_calacatta', 'none', 'tower']);
});
const kitchenLink = (await open(cooked._meta.plan)).raw.changes;
const kitchenSnap = kitchenHome.snap;
for (const [name, change] of Object.entries({
  'another Pro piece among the units': (f) => { f[0][0][0] = app.FURNITURE_CATALOG.find((e) => e.pro && !/kitchen|cabinet|counter|bar_stool|island|oven|hob|fridge|hood|dish|larder|drawer|washer|wall/.test(e.type)).type; },
  'a worktop we do not have': (f) => { f[0].find((p) => p[10])[10] = '../evil'; }, 'a mark that does not exist': (f) => { f[0][0][9] = 64; },
  'a hundred units': (f) => { const u = f[0].find((p) => p[0] === 'kitchen_oven_tower'); f[0] = Array(100).fill(u); },
})) check(`a kitchen link with ${name} changes nothing`, () => { const set = structuredClone(kitchenLink); change(set[0]); assert.equal(app.withPlanChanges(kitchenSnap, set), kitchenSnap); });
const inHome = await rpc('tools/call', { name: 'design_floor_plan', arguments: { ...cottage, kitchen: { fronts: '#3d4246', middle: 'island' } } });
check('a home can come with its kitchen', () => { if (inHome.result.isError) throw new Error(inHome.result.content[0].text); assert.ok(inHome.result.structuredContent.kitchen); assert.match(inHome.result.content[0].text, /kitchen \(/); });
check('a home without a kitchen wish says nothing about one', () => assert.equal(drawn.structuredContent.kitchen, undefined));
const spoilt = await Promise.all([{}, { ...wish, width_m: 0.5 }, { ...wish, kitchen: { layout: 'round' } }, { ...wish, kitchen: { fronts: 'url(x)' } }, { ...wish, kitchen: { worktop: 'constructor' } },
  { ...wish, doors: [{ side: 'top', middle_m: 2.5 }] }, { ...wish, windows: [{ side: 'roof' }] }].map(cook));
check('a kitchen that cannot be is refused in words', () => spoilt.forEach((r, i) => { assert.equal(r.isError, true, String(i)); assert.ok(r.content[0].text.length > 20); }));
const box2 = (f) => { const [w, d] = Math.round(f.rotation / 90) % 2 ? [f.depth, f.width] : [f.width, f.depth]; return [f.position.x - w / 2, f.position.y - d / 2, f.position.x + w / 2, f.position.y + d / 2]; };
check('units stay inside the room and out of each other, in every shape and size', () => {
  let fitted = 0;
  for (const [w, d] of [[200, 240], [240, 400], [300, 240], [360, 300], [500, 380], [900, 600]]) for (const layout of server.KITCHEN_LAYOUTS) for (const more of [{}, { middle: 'island', oven: 'tower', larder: true }, { middle: 'table', wall_units: 'shelves', fridge: 'freestanding', hob: 'gas' }]) {
    const at = `${w}x${d} ${layout} ${JSON.stringify(more)}`; let made;
    const openings = [{ kind: 'entrance', x: w - 66, y: d, vertical: false, width: 90, rooms: ['k'] }, { kind: 'window', x: w / 2, y: 0, vertical: false, width: 100, rooms: ['k'] }];
    try { made = server.fitKitchen({ rooms: [], openings }, { id: 'k', type: 'kitchen', name: 'K', x: 0, y: 0, w, h: d }, { ...server.DEFAULT_KITCHEN, layout, ...more }); } catch (error) { if (error instanceof server.KitchenProblem) continue; throw error; }
    fitted += 1;
    const floor = made.items.filter((f) => !f.elevation && f.type !== 'ceiling_light' && !/wall_cabinet|upper|shelf|hood/.test(f.type));
    for (const f of floor) { const b = box2(f); assert.ok(b[0] > 5.9 && b[1] > 5.9 && b[2] < w - 5.9 && b[3] < d - 5.9, `${at}: ${f.type} is in the wall`); }
    floor.forEach((f, i) => floor.slice(i + 1).forEach((g) => { if (/bar_stool|dining_chair/.test(f.type + g.type)) return; const a = box2(f), b = box2(g); assert.ok(Math.min(a[2], b[2]) - Math.max(a[0], b[0]) <= 1 || Math.min(a[3], b[3]) - Math.max(a[1], b[1]) <= 1, `${at}: ${f.type} in ${g.type}`); }));
  }
  assert.ok(fitted >= 60, String(fitted));
});
const pack = (value) => deflateRawSync(Buffer.from(JSON.stringify(value))).toString('base64url');
const bad = await Promise.all(['', 'x', '!!!', 'a'.repeat(12_001), pack([2]), pack({}), pack([1, 'T', 1, 1, 0, 0, null]), pack('a'.repeat(5_000_000))].map((p) => app.unpackPlan(p)));
check('a broken or swollen link is refused', () => assert.deepEqual(bad, bad.map(() => null)));

if (process.exitCode) console.error('chatgpt: failed'); else console.log(`chatgpt: ${checks} checks passed`);
