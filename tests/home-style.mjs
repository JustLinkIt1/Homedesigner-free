// The whole home in another style, tried on and kept or put back; and televisions
// in our own homes that look at their couch. No browser.
//
//   node tests/home-style.mjs
import { build } from 'esbuild';
import { removeAtExit } from './temp-dir.mjs';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

let fails = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : ` — ${JSON.stringify(detail)}`}`);
  if (!ok) fails++;
};
const dir = mkdtempSync(join(tmpdir(), 'hd-style-'));
removeAtExit(dir);
const outfile = join(dir, 'style.mjs');
await build({
  stdin: { contents: "export * from './src/lib/restyle'; export { HOME_STYLES } from './src/data/homeStyles'; export { MATERIAL_BY_ID } from './src/data/materials'; export { canStand } from './src/lib/placement'; export { roomFaces } from './src/lib/roomPlanner'; export { seatsAt, isDiningTable } from './src/lib/seating'; export { pointInPolygon } from './src/lib/geometry'; export { SAMPLES, SHOWCASE } from './src/data/samples'; export { CATALOG_BY_TYPE } from './src/data/furnitureCatalog'; export { useDesign, planHooks } from './src/store/designStore';", resolveDir: process.cwd(), loader: 'ts' },
  define: { 'import.meta.env': '{"BASE_URL":"/"}' }, bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'error', loader: { '.png': 'dataurl', '.webp': 'dataurl', '.svg': 'dataurl', '.jpg': 'dataurl' },
});
const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), key: () => null, length: 0 };
const m = await import(pathToFileURL(outfile).href);
const { HOME_STYLES, CATALOG_BY_TYPE: C, MATERIAL_BY_ID: M, SAMPLES, restyleHome, styleKind, roomUse, canStand, seatsAt, isDiningTable, useDesign } = m;
const storeys = (d) => d.floorGeom ?? { only: d };

// --- what the styles are made of ---
const mats = HOME_STYLES.flatMap((s) => [s.floor, s.wetFloor, s.kitchenFloor, s.accent.material, s.worktop].filter((x) => x && !M[x]).map((x) => `${s.id}:${x}`));
check('every floor, wallpaper and worktop exists', mats.length === 0, mats);
check('every worktop is one', HOME_STYLES.every((s) => M[s.worktop].worktop));
const odd = HOME_STYLES.flatMap((s) => Object.entries(s.pieces).flatMap(([kind, list]) => list.filter((t) => C[t] && styleKind(C[t]) !== kind).map((t) => `${s.id} ${kind}: ${t} is ${styleKind(C[t])}`)));
check('every piece stands in the list of its own kind', odd.length === 0, odd);
check('every style has its picture', HOME_STYLES.every((s) => existsSync(`public/styles/${s.id}.webp`)));

// --- our own homes in every style ---
const FLOOR = (f) => C[f.type] && f.elevation == null && !/rug|curtain|lamp|light|pendant|art|mirror|sconce|panel/.test(`${C[f.type].shape} ${styleKind(f)}`);
for (const sample of SAMPLES.filter((s) => s.build().rooms.length)) {
  const own = storeys(sample.build());
  const before = JSON.stringify(own);
  const bad = [];
  let least = Infinity;
  for (const style of HOME_STYLES) {
    const now = restyleHome(own, style.id);
    let changed = 0;
    for (const [id, geom] of Object.entries(own)) {
      const next = now[id];
      if (next.furniture.length !== geom.furniture.length) bad.push(`${style.id}: ${geom.furniture.length} pieces became ${next.furniture.length}`);
      changed += next.furniture.filter((f) => geom.furniture.find((g) => g.id === f.id)?.type !== f.type).length;
      const blocked = (g) => g.furniture.filter((f) => FLOOR(f) && !canStand(g, f)).length;
      if (blocked(next) > blocked(geom) + 2) bad.push(`${style.id}: ${blocked(geom)} pieces in the way became ${blocked(next)}`);
      for (const t of geom.furniture.filter(isDiningTable)) {
        const u = next.furniture.find((f) => f.id === t.id);
        if (!u || seatsAt(next.furniture, u).length < seatsAt(geom.furniture, t).length) bad.push(`${style.id}: a table lost chairs`);
      }
      if (next.openings !== geom.openings) bad.push('openings');
      if (next.furniture.some((f) => C[geom.furniture.find((g) => g.id === f.id)?.type]?.category === 'Outdoor' && !geom.furniture.some((g) => g.id === f.id && g.type === f.type))) bad.push(`${style.id}: garden furniture changed`);
    }
    least = Math.min(least, changed);
  }
  check(`${sample.name}: nothing lost, chairs stay at their tables, the garden is left alone`, bad.length === 0, bad.slice(0, 4));
  check(`${sample.name}: the original is not touched, and enough changes (${least}+)`, JSON.stringify(own) === before && least >= 4, least);
}
{
  const own = storeys(SAMPLES.find((s) => s.id === 'open-plan').build()), geom = Object.values(own)[0];
  const deco = Object.values(restyleHome(own, 'art-deco'))[0];
  const bath = geom.rooms.findIndex((r) => roomUse(r, geom.furniture) === 'wet'), living = geom.rooms.findIndex((r) => roomUse(r, geom.furniture) === 'living');
  check('the bathroom gets its own floor, the living room the parquet', /checkered/.test(deco.rooms[bath].texture.src) && /herringbone/.test(deco.rooms[living].texture.src));
  const papered = (i) => deco.walls.flatMap((w) => m.roomFaces(w, deco.rooms[i]).map((face) => w.faceFinishes?.find((f) => f.side === face.side && f.start <= face.start + 1e-3 && f.end >= face.end - 1e-3))).filter((f) => /paper_fan/.test(f?.texture?.src ?? '')).length;
  check('one wall of the living room is papered, none of the bathroom', papered(living) === 1 && papered(bath) === 0, [papered(living), papered(bath)]);
  check('walls keep their place, height and outside look', deco.walls.every((w, i) => w.start === geom.walls[i].start && w.height === geom.walls[i].height && w.color === geom.walls[i].color && w.texture === geom.walls[i].texture));
  check('an unknown style changes nothing', restyleHome(own, 'nope') === own);
}

// --- trying one on ---
const st = () => useDesign.getState();
const saved = () => JSON.stringify([...mem.values()]);
let edits = 0;
m.planHooks.edited = () => { edits++; };
st().loadSample('open-plan');
const base = st().furniture, walls = st().walls;
await new Promise((r) => setTimeout(r, 700));
const disk = saved();
st().tryHomeStyle('art-deco', false);
check('a try shows the style', st().styleTry.id === 'art-deco' && st().furniture !== base);
st().tryHomeStyle('scandinavian', false);
const direct = Object.values(restyleHome({ a: { walls, rooms: st().styleTry.base.rooms, openings: st().openings, furniture: base, background: null } }, 'scandinavian'))[0];
check('the second style starts from the original, not from the first', st().furniture.map((f) => f.type).join() === direct.furniture.map((f) => f.type).join());
await new Promise((r) => setTimeout(r, 700));
check('nothing is saved, counted or put on the undo list meanwhile', saved() === disk && edits === 0 && st()._past.length === 0, [edits, st()._past.length]);
check('undo ends the try', st().canUndo());
st().undo();
check('and the home is as it was', st().styleTry === null && st().furniture === base && st().walls === walls && st()._past.length === 0);
st().tryHomeStyle('country', false);
st().updateFurniture(base[0].id, { rotation: 45 });
check('without Pro another change is made to the original', st().styleTry === null && st().furniture.filter((f, i) => f.type !== base[i].type).length === 0 && st().furniture.find((f) => f.id === base[0].id).rotation === 45);
st().undo();
edits = 0;
st().tryHomeStyle('art-deco', true);
st().endHomeStyle(true);
const deco = st().furniture;
check('kept, it is one change and one step', edits === 1 && st()._past.length === 1 && st().styleTry === null && deco !== base, [edits, st()._past.length]);
st().undo();
check('one undo brings the old home back', st().furniture === base && st().walls === walls);
st().redo();
check('and redo the style', st().furniture === deco);
st().tryHomeStyle('japandi', true);
st().updateFurniture(base[0].id, { rotation: 45 });
check('with Pro another change keeps the style on trial', st().styleTry === null && st()._past.length === 3, st()._past.length);
st().loadSample('suburban-classic');
const up = st().floors.find((f) => f.id !== st().activeFloorId).id, upBefore = st().floorGeom[up].furniture;
st().tryHomeStyle('industrial', false);
check('all storeys change', st().floorGeom[up].furniture !== upBefore);
st().setActiveFloor(up);
check('the try goes along up the stairs', st().styleTry?.id === 'industrial' && st().furniture === st().floorGeom[up].furniture && st().furniture !== upBefore);
st().endHomeStyle(false);
check('and ends there with the original', st().furniture === upBefore && st().activeFloorId === up);
// A project file that is saved during a try (31 Dec 2026): opened again, it must not bring the style along for free.
const types = (d) => d.furniture.map((f) => f.type).join(), all = (d) => JSON.stringify([d.walls, d.rooms, d.furniture, d.floorGeom]);
const own = all(st());
st().tryHomeStyle('industrial', false);
check('(the try changes the home)', all(st()) !== own);
const freeFile = st().settledDesign();
check('without Pro the project file has the home in its own style, on every storey, and the try is over', all(freeFile) === own && st().styleTry === null && all(st()) === own && st().furniture === upBefore);
const steps = st()._past.length;
st().tryHomeStyle('industrial', true);
const tried = types(st()), proFile = st().settledDesign();
check('with Pro the file keeps the style, and so does the home, as one step to undo', types(proFile) === tried && types(st()) === tried && all(proFile) !== own && st().styleTry === null && st()._past.length === steps + 1);
st().undo();
const quiet = st()._past.length, plain = st().settledDesign();
check('with nothing on trial the file is the home as it stands, and nothing changes', all(plain) === own && st()._past.length === quiet);
// The other ways out: each of these used to write the tried furniture back as the user's own.
st().loadSample('open-plan');
const mine = st().furniture, table = mine.find((f) => m.isDiningTable(f)), sofa = mine.find((f) => /sofa/.test(f.type));
const styled = (list) => list.filter((f) => { const o = mine.find((x) => x.id === f.id); return o ? o.type !== f.type : !mine.some((x) => x.type === f.type); }).length;
const trial = () => { st().tryHomeStyle('industrial', false); if (!styled(st().furniture)) check('(the try changes this home)', false); };
trial(); st().setChairs(table.id, 2);
check('Chairs during a try: no tried piece stays', st().styleTry === null && styled(st().furniture) === 0, styled(st().furniture));
trial(); useDesign.setState({ selectedIds: mine.map((f) => f.id) }); st().duplicateSelection();
check('Duplicate during a try: the copies are of the real pieces', st().styleTry === null && st().furniture.length > mine.length && styled(st().furniture) === 0, styled(st().furniture));
trial(); useDesign.setState({ selectedIds: [sofa.id], selection: { kind: 'furniture', id: sofa.id } }); st().copySelection();
check('Copy lets the try go on', st().styleTry?.id === 'industrial'); st().paste();
check('and pastes the real piece', st().styleTry === null && st().furniture.at(-1).type === sofa.type && styled(st().furniture) === 0, st().furniture.at(-1).type);
{ const n = st()._past.length, k = st().furniture.length; useDesign.setState({ selectedIds: ['gone'], selection: { kind: 'furniture', id: 'gone' } }); st().duplicateSelection();
  check('Duplicate on a piece the real home does not have: no empty step, nothing selected', st()._past.length === n && st().furniture.length === k && !st().selection.id && !st().selectedIds.length); }
const look = (r) => `${r.texture?.src} ${r.color}`;
const laid = new Set(st().rooms.map(look));
trial(); check('(the try lays other floors)', st().rooms.some((r) => !laid.has(look(r)))); st().cloneFloor('above');
check('Copy storey takes the real walls and floors', st().floors.length === 2 && Object.values(st().floorGeom).every((g) => g.rooms.length && g.rooms.every((r) => laid.has(look(r)))));
st().loadSample('open-plan');
{ // the AI chat: what it reads and what it writes back is the settled design
  st().tryHomeStyle('industrial', false); const seen = st().settledDesign(); check('the AI chat reads the real home', st().styleTry === null && seen.furniture.every((f, i) => f.type === st().furniture[i].type) && styled(seen.furniture) === 0);
  const chat = readFileSync('src/components/AiChatDialog.tsx', 'utf8');
  check('both times it reads', chat.split('useDesign.getState().settledDesign()').length === 3 && !/walls: useDesign\.getState\(\)/.test(chat)); }
const bar = readFileSync('src/components/Toolbar.tsx', 'utf8');
check('the only way to a project file asks for the settled design', bar.includes('exportProject(useDesign.getState().settledDesign(), since)') && bar.split('exportProject(').length === 2);
st().tryHomeStyle('industrial', false);
st().loadSample('open-plan');
check('another home ends the try', st().styleTry === null && st().floors.length === 1);

// --- "TVs should by default face towards a couch" ---
const away = [];
for (const home of [...SAMPLES, ...(m.SHOWCASE ?? [])]) {
  const d = home.build?.();
  if (!d) continue;
  for (const g of Object.values(storeys(d))) for (const tv of g.furniture.filter((f) => C[f.type]?.shape === 'tv')) {
    const room = g.rooms.find((r) => m.pointInPolygon(tv.position, r.points));
    const couches = g.furniture.filter((f) => C[f.type]?.shape === 'sofa' && room && m.pointInPolygon(f.position, room.points));
    if (!couches.length) continue;
    const a = (tv.rotation * Math.PI) / 180;
    if (!couches.some((c) => (-Math.sin(a) * (c.position.x - tv.position.x) + Math.cos(a) * (c.position.y - tv.position.y)) / Math.hypot(c.position.x - tv.position.x, c.position.y - tv.position.y) > 0.5)) away.push(`${home.id} ${room.name}`);
  }
}
check('every TV in our own homes looks at a couch', away.length === 0, away);

console.log(fails ? `\n${fails} failed` : '\nHome styles passed');
process.exit(fails ? 1 : 0);
