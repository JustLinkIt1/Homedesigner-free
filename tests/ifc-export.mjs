// IFC4 export: write the bundled samples plus an angled-wall project, parse the
// files back with web-ifc (a devDependency, never shipped) and check the counts
// and the geometry.
//
//   node tests/ifc-export.mjs
//
// Sample files go to $IFC_OUT (or, on the Windows build box, the shared media
// folder). Elsewhere nothing is written.
import assert from 'node:assert/strict';
import { removeAtExit } from './temp-dir.mjs';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import * as WebIFC from 'web-ifc';

const root = process.cwd();
const rootImport = root.replaceAll('\\', '/');
const dir = mkdtempSync(join(tmpdir(), 'hdifc-'));
removeAtExit(dir);
const entry = join(root, '.ifc-entry.tmp.ts');
// Row 58 prefix proof: the writer as committed just before stairwell holes
// (3c22ec3: 1.22.51 with stairs, no holes), bundled beside the current one.
// Every file the current writer makes must start with that writer's file.
const PRE_ROW58_COMMIT = '3c22ec3';
let PRE_ROW58 = '.ifcExport-pre-row58.tmp.ts';
try {
  const src = execFileSync('git', ['show', `${PRE_ROW58_COMMIT}:src/lib/ifcExport.ts`], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  writeFileSync(join(root, 'src', 'lib', PRE_ROW58), src);
} catch {
  console.log(`ifc-export: NOTE commit ${PRE_ROW58_COMMIT} not available (shallow clone?), pre-hole prefix check skipped`);
  PRE_ROW58 = null;
}
writeFileSync(entry, `
export { SAMPLES } from '${rootImport}/src/data/samples.ts';
export { buildIfc } from '${rootImport}/src/lib/ifcExport.ts';
export { isFence } from '${rootImport}/src/lib/fence.ts';
export { parapetSegments, roofOutlines, roofParapetContext } from '${rootImport}/src/lib/roofGeometry.ts';
export { isStairs, stairPlanFor, stairRailsFor } from '${rootImport}/src/lib/stairs.ts';
export { stairCapY, stairHoleCut, stairHoleRooms } from '${rootImport}/src/lib/stairCut.ts';
${PRE_ROW58 ? `export { buildIfc as buildIfcPreHoles } from '${rootImport}/src/lib/${PRE_ROW58}';` : ''}
`);
const out = join(dir, 'bundle.mjs');
try {
  await build({
    entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: out,
    define: { 'import.meta.env.BASE_URL': '"/"' },
  });
} finally {
  rmSync(entry, { force: true });
  if (PRE_ROW58) rmSync(join(root, 'src', 'lib', PRE_ROW58), { force: true });
}
const { SAMPLES, buildIfc, isFence, parapetSegments, roofOutlines, roofParapetContext, isStairs, stairPlanFor, stairRailsFor, stairCapY, stairHoleCut, stairHoleRooms, buildIfcPreHoles } = await import(pathToFileURL(out).href);

let checks = 0;
const check = (v, label) => { assert.ok(v, label); checks++; };
const eq = (a, b, label) => { assert.equal(a, b, `${label}: got ${a}, expected ${b}`); checks++; };

const outDir = process.env.IFC_OUT ?? (process.platform === 'win32' ? 'C:\\Projects\\DeepBlue\\shared\\drafts\\media\\hd-ifc' : null);
if (outDir) mkdirSync(outDir, { recursive: true });

// ---- projects -----------------------------------------------------------------

/** Normalise a sample (single- or multi-floor) into the writer's input. */
function inputOf(name, built) {
  const floors = built.floors ?? [{ id: 'f1', name: 'Ground floor', elevation: 0 }];
  const geom = built.floorGeom ?? { [floors[0].id]: built };
  const slim = {};
  for (const f of floors) {
    const g = geom[f.id];
    slim[f.id] = { walls: g.walls, rooms: g.rooms, openings: g.openings, furniture: g.furniture ?? [] };
  }
  return { projectName: name, floors, geom: slim };
}

/** One storey with a 30 degree wall carrying a door and a window, a fence, an
 *  indoor room and an outdoor one. */
function angledProject() {
  const a = (30 * Math.PI) / 180;
  const L = 400;
  const S = { x: 100, y: 100 };
  const E = { x: S.x + L * Math.cos(a), y: S.y + L * Math.sin(a) };
  const wall = (id, s, e, extra = {}) => ({ id, start: s, end: e, thickness: 20, height: 260, color: '#fff', ...extra });
  const walls = [
    wall('w-angled', S, E),
    wall('w-down', E, { x: E.x, y: E.y + 300 }),
    wall('w-back', { x: E.x, y: E.y + 300 }, { x: S.x, y: S.y + 300 }),
    wall('w-left', { x: S.x, y: S.y + 300 }, S),
    wall('w-fence', { x: 0, y: 700 }, { x: 300, y: 720 }, { kind: 'fence', height: 110 }),
  ];
  const openings = [
    { id: 'o-door', wallId: 'w-angled', type: 'door', offset: 0.3, width: 90, height: 210, sill: 0 },
    { id: 'o-win', wallId: 'w-angled', type: 'window', offset: 0.7, width: 120, height: 120, sill: 90 },
    { id: 'o-fence-door', wallId: 'w-fence', type: 'door', offset: 0.5, width: 90, height: 100, sill: 0 },
  ];
  const rooms = [
    { id: 'r-in', name: 'Café & "den"', points: [S, E, { x: E.x, y: E.y + 300 }, { x: S.x, y: S.y + 300 }], floorMaterial: 'x', color: '#fff' },
    { id: 'r-out', name: 'Patio', outdoor: true, points: [{ x: 0, y: 500 }, { x: 200, y: 500 }, { x: 200, y: 650 }], floorMaterial: 'x', color: '#fff' },
  ];
  return { built: { floors: [{ id: 'f1', name: 'Ground', elevation: 0 }], floorGeom: { f1: { walls, rooms, furniture: [], openings, background: null } } }, S, E, a };
}

// ---- web-ifc ------------------------------------------------------------------

const api = new WebIFC.IfcAPI();
await api.Init();

const countOf = (model, type) => api.GetLineIDsWithType(model, type).size();
const ids = (model, type) => { const v = api.GetLineIDsWithType(model, type); return Array.from({ length: v.size() }, (_, i) => v.get(i)); };

/** World-space bounding box and triangle count of one product. */
function meshInfo(model, expressID) {
  const flat = api.GetFlatMesh(model, expressID);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  let tris = 0;
  for (let i = 0; i < flat.geometries.size(); i++) {
    const pg = flat.geometries.get(i);
    const geo = api.GetGeometry(model, pg.geometryExpressID);
    const verts = api.GetVertexArray(geo.GetVertexData(), geo.GetVertexDataSize());
    const idx = api.GetIndexArray(geo.GetIndexData(), geo.GetIndexDataSize());
    tris += idx.length / 3;
    const m = pg.flatTransformation;
    for (let v = 0; v < verts.length; v += 6) {
      const x = verts[v], y = verts[v + 1], z = verts[v + 2];
      // web-ifc hands meshes back Y-up: (x, z, -y) of the IFC frame. Undo it.
      const o = [
        m[0] * x + m[4] * y + m[8] * z + m[12],
        m[1] * x + m[5] * y + m[9] * z + m[13],
        m[2] * x + m[6] * y + m[10] * z + m[14],
      ];
      const w = [o[0], -o[2], o[1]];
      for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], w[k]); max[k] = Math.max(max[k], w[k]); }
    }
    geo.delete?.();
  }
  return { min, max, tris, parts: flat.geometries.size() };
}

/** Does a horizontal face of this product at height z cover plan point (x, y)?
 *  (World IFC frame, the same un-flip as meshInfo.) */
function coversPoint(model, expressID, x, y, z) {
  const flat = api.GetFlatMesh(model, expressID);
  let hit = false;
  for (let i = 0; i < flat.geometries.size() && !hit; i++) {
    const pg = flat.geometries.get(i);
    const geo = api.GetGeometry(model, pg.geometryExpressID);
    const verts = api.GetVertexArray(geo.GetVertexData(), geo.GetVertexDataSize());
    const idx = api.GetIndexArray(geo.GetIndexData(), geo.GetIndexDataSize());
    const m = pg.flatTransformation;
    const w = (k) => {
      const a = verts[k * 6], b = verts[k * 6 + 1], c = verts[k * 6 + 2];
      const o = [m[0] * a + m[4] * b + m[8] * c + m[12], m[1] * a + m[5] * b + m[9] * c + m[13], m[2] * a + m[6] * b + m[10] * c + m[14]];
      return [o[0], -o[2], o[1]];
    };
    for (let t = 0; t + 2 < idx.length && !hit; t += 3) {
      const tri = [w(idx[t]), w(idx[t + 1]), w(idx[t + 2])];
      if (tri.some((v) => Math.abs(v[2] - z) > 0.005)) continue;
      const side = (a, b) => (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
      const d = [side(tri[0], tri[1]), side(tri[1], tri[2]), side(tri[2], tri[0])];
      if (!(d.some((v) => v < 0) && d.some((v) => v > 0))) hit = true;
    }
    geo.delete?.();
  }
  return hit;
}
const slabChanges = [];

function verify(name, built, extra) {
  const input = inputOf(name, built);
  const text = buildIfc(input);
  check(buildIfc(input) === text, `${name}: same project gives byte-identical output`);
  check(text.startsWith('ISO-10303-21;') && text.includes("FILE_SCHEMA(('IFC4'))"), `${name}: STEP header`);
  if (outDir) writeFileSync(join(outDir, `${name}.ifc`), text);

  // What the input says should be there (independent of the writer).
  const floors = input.floors;
  const allWalls = floors.flatMap((f) => input.geom[f.id].walls);
  const solid = allWalls.filter((w) => !isFence(w));
  const solidIds = new Set(solid.map((w) => w.id));
  const openings = floors.flatMap((f) => input.geom[f.id].openings).filter((o) => solidIds.has(o.wallId));
  const doors = openings.filter((o) => o.type === 'door').length;
  const windows = openings.filter((o) => o.type === 'window').length;
  const spaces = floors.flatMap((f) => input.geom[f.id].rooms).filter((r) => !r.outdoor && r.points.length >= 3).length;

  const model = api.OpenModel(new TextEncoder().encode(text));
  eq(countOf(model, WebIFC.IFCPROJECT), 1, `${name}: IfcProject`);
  eq(countOf(model, WebIFC.IFCSITE), 1, `${name}: IfcSite`);
  eq(countOf(model, WebIFC.IFCBUILDING), 1, `${name}: IfcBuilding`);
  eq(countOf(model, WebIFC.IFCBUILDINGSTOREY), floors.length, `${name}: storeys = floors`);
  eq(countOf(model, WebIFC.IFCDOOR), doors, `${name}: IfcDoor`);
  eq(countOf(model, WebIFC.IFCWINDOW), windows, `${name}: IfcWindow`);
  // Stairwell holes (row 58): a stair whose footprint lies whole inside an
  // indoor room of the storey above (the 3D view's stairHoleCut rule).
  const byElev = [...floors].sort((a, b) => a.elevation - b.elevation);
  const holes = byElev.flatMap((f, i) => {
    const up = byElev[i + 1];
    if (!up) return [];
    const indoor = input.geom[up.id].rooms.filter((r) => !r.outdoor && r.points.length >= 3);
    return (input.geom[f.id].furniture ?? []).filter(isStairs)
      .filter((it) => indoor.some((room) => stairHoleCut(it, room)))
      .map((it) => ({ item: it, up }));
  });
  eq(countOf(model, WebIFC.IFCOPENINGELEMENT), doors + windows + holes.length, `${name}: IfcOpeningElement = doors + windows + stairwells`);
  eq(countOf(model, WebIFC.IFCRELVOIDSELEMENT), doors + windows + holes.length, `${name}: IfcRelVoidsElement = doors + windows + stairwells`);
  eq(countOf(model, WebIFC.IFCRELFILLSELEMENT), doors + windows, `${name}: IfcRelFillsElement`);
  eq(countOf(model, WebIFC.IFCSPACE), spaces, `${name}: IfcSpace = indoor rooms`);
  // v1 elements are untouched by the roof (v2): STANDARD walls = the plan's
  // walls, FLOOR slabs = storeys. The roof adds an IfcRoof, a ROOF slab and
  // PARAPET walls per roofed storey.
  const roofed = floors.filter((f) => f.roof).length;
  const typed = (type, pre) => ids(model, type).filter((id) => api.GetLine(model, id).PredefinedType?.value === pre);
  eq(typed(WebIFC.IFCWALL, 'STANDARD').length, solid.length, `${name}: STANDARD IfcWall = non-fence walls`);
  eq(typed(WebIFC.IFCSLAB, 'FLOOR').length, floors.length, `${name}: FLOOR IfcSlab = storeys`);
  eq(countOf(model, WebIFC.IFCROOF), roofed, `${name}: IfcRoof = roofed storeys`);
  // Canopies (HD B1): one ROOF IfcSlab per covered room, no IfcRoof.
  const canopies = floors.flatMap((f) => input.geom[f.id].rooms).filter((r) => r.covered && r.points.length >= 3).length;
  eq(typed(WebIFC.IFCSLAB, 'ROOF').length, roofed + canopies, `${name}: ROOF IfcSlab = roofed storeys + covered rooms`);
  const parapets = typed(WebIFC.IFCWALL, 'PARAPET').length;
  eq(countOf(model, WebIFC.IFCWALL), solid.length + parapets, `${name}: IfcWall = walls + parapets`);
  eq(countOf(model, WebIFC.IFCSLAB), floors.length + roofed + canopies, `${name}: IfcSlab = storeys + roofs + canopies`);
  // Stairs (1.22.51): one IfcStair per stair item, one IfcRailing per enabled rail.
  const stairItems = floors.flatMap((f) => (input.geom[f.id].furniture ?? []).filter(isStairs));
  const railCount = stairItems.reduce((n, it) => n + stairRailsFor(stairPlanFor(it), it.railing).length, 0);
  const stairs = countOf(model, WebIFC.IFCSTAIR);
  const railings = countOf(model, WebIFC.IFCRAILING);
  eq(stairs, stairItems.length, `${name}: IfcStair = stair items`);
  eq(railings, railCount, `${name}: IfcRailing = enabled handrails`);

  // Canopies (HD B1) are written last: the file without them (covered
  // flags dropped) is an exact prefix, and the prefix checks below run on it.
  const uncovered = { ...input, geom: Object.fromEntries(Object.entries(input.geom).map(([k, g]) => [k, { ...g, rooms: g.rooms.map(({ covered, ...r }) => r) }])) };
  const full = text;
  const core = canopies ? buildIfc(uncovered) : text;
  const TRAILER0 = 'ENDSEC;\nEND-ISO-10303-21;\n';
  check(full.startsWith(core.slice(0, -TRAILER0.length)), `${name}: canopy entities come after everything else`);
  if (!canopies) check(full === core, `${name}: no covered room, same file as before B1`);
  // Everything v1 wrote comes out line for line: the same project with its
  // roofs and stairs taken off is an exact prefix of the file with them; and
  // everything 1.22.50 wrote (roofs, no stairs) is a prefix too.
  const noFurniture = Object.fromEntries(Object.entries(uncovered.geom).map(([k, g]) => [k, { ...g, furniture: [] }]));
  const bare = buildIfc({ ...uncovered, floors: floors.map(({ roof, ...f }) => f), geom: noFurniture });
  const v150 = buildIfc({ ...uncovered, geom: noFurniture });
  const TRAILER = 'ENDSEC;\nEND-ISO-10303-21;\n';
  check(bare.endsWith(TRAILER) && v150.startsWith(bare.slice(0, -TRAILER.length)), `${name}: v1 lines unchanged, roof entities come after them`);
  check(v150.endsWith(TRAILER) && core.startsWith(v150.slice(0, -TRAILER.length)), `${name}: 1.22.50 lines unchanged, stair entities come after them`);
  if (!stairItems.length) eq(core, v150, `${name}: no stairs, same file as 1.22.50`);
  // Row 58: the file the 1.22.51 pre-hole writer (3c22ec3) makes is an exact
  // byte prefix; the only lines after it are one opening and one void per hole.
  let pre = null;
  if (buildIfcPreHoles) {
    pre = buildIfcPreHoles(uncovered);
    check(pre.endsWith(TRAILER) && core.startsWith(pre.slice(0, -TRAILER.length)), `${name}: 1.22.51 pre-hole lines unchanged, stairwells come after them`);
    check(pre.startsWith(v150.slice(0, -TRAILER.length)), `${name}: 1.22.50 is a prefix of the pre-hole file too`);
    const added = core.slice(pre.length - TRAILER.length, -TRAILER.length).split('\n').filter(Boolean);
    check(added.every((l) => /^#\d+=IFC[A-Z0-9]+\(.*\);$/.test(l)), `${name}: added lines are whole entity lines`);
    eq(added.filter((l) => l.includes('=IFCOPENINGELEMENT(')).length, holes.length, `${name}: one stairwell opening per hole after the prefix`);
    eq(added.filter((l) => l.includes('=IFCRELVOIDSELEMENT(')).length, holes.length, `${name}: one void per hole after the prefix`);
    if (!holes.length) eq(core, pre, `${name}: no stairwell, same file as before row 58`);
  }

  // Storey elevations (metres) match the floors, in order.
  const elevs = ids(model, WebIFC.IFCBUILDINGSTOREY).map((id) => api.GetLine(model, id).Elevation.value).sort((a, b) => a - b);
  const wantElevs = floors.map((f) => f.elevation / 100).sort((a, b) => a - b);
  check(elevs.every((e, i) => Math.abs(e - wantElevs[i]) < 1e-6), `${name}: storey elevations`);

  // GlobalIds: 22 characters, all different.
  const guids = [];
  for (const type of [WebIFC.IFCPROJECT, WebIFC.IFCBUILDINGSTOREY, WebIFC.IFCWALL, WebIFC.IFCDOOR, WebIFC.IFCWINDOW, WebIFC.IFCOPENINGELEMENT, WebIFC.IFCSPACE, WebIFC.IFCSTAIR, WebIFC.IFCRAILING]) {
    for (const id of ids(model, type)) guids.push(api.GetLine(model, id).GlobalId.value);
  }
  check(guids.every((g) => /^[0-3][0-9A-Za-z_$]{21}$/.test(g)), `${name}: GlobalIds are 22-char IFC base64`);
  eq(new Set(guids).size, guids.length, `${name}: GlobalIds unique`);

  // Slab tops sit at the storey elevations; slabs are 0.22 m thick.
  const slabIds = typed(WebIFC.IFCSLAB, 'FLOOR');
  const tops = slabIds.map((id) => meshInfo(model, id).max[2]).sort((a, b) => a - b);
  check(tops.every((z, i) => Math.abs(z - wantElevs[i]) < 0.01), `${name}: slab tops at storey elevations`);
  check(slabIds.every((id) => { const m = meshInfo(model, id); return Math.abs(m.max[2] - m.min[2] - 0.22) < 0.01; }), `${name}: slabs are 0.22 m thick`);

  // Every wall, door, window and space produces geometry; walls with openings
  // are cut (a plain 4-point prism is 12 triangles).
  const withHoles = new Set(openings.map((o) => o.wallId));
  let meshed = 0;
  for (const type of [WebIFC.IFCWALL, WebIFC.IFCDOOR, WebIFC.IFCWINDOW, WebIFC.IFCSPACE, WebIFC.IFCSLAB]) {
    for (const id of ids(model, type)) {
      const info = meshInfo(model, id);
      check(info.parts > 0 && info.tris >= 12, `${name}: express #${id} has geometry`);
      meshed++;
    }
  }
  let cutWalls = 0;
  for (const id of ids(model, WebIFC.IFCWALL)) {
    const line = api.GetLine(model, id);
    const hosted = ids(model, WebIFC.IFCRELVOIDSELEMENT).some((r) => api.GetLine(model, r).RelatingBuildingElement.value === id);
    if (hosted) {
      check(meshInfo(model, id).tris > 12, `${name}: wall #${line.expressID} with openings is cut`);
      cutWalls++;
    }
  }
  eq(cutWalls, withHoles.size, `${name}: every wall that hosts an opening is cut`);
  for (const id of [...typed(WebIFC.IFCSLAB, 'ROOF'), ...typed(WebIFC.IFCWALL, 'PARAPET')]) {
    check(meshInfo(model, id).tris >= 4, `${name}: roof part #${id} has geometry`);
  }
  for (const id of [...ids(model, WebIFC.IFCSTAIR), ...ids(model, WebIFC.IFCRAILING)]) {
    check(meshInfo(model, id).tris >= 4, `${name}: stair/rail #${id} has geometry`);
  }
  // The hole is really in web-ifc's slab mesh: at the stair's centre the upper
  // slab has no top or bottom face (before row 58 it had), and it gained triangles.
  if (holes.length) {
    const preModel = pre ? api.OpenModel(new TextEncoder().encode(pre)) : null;
    const slabAt = (m, z) => ids(m, WebIFC.IFCSLAB)
      .filter((id) => api.GetLine(m, id).PredefinedType?.value === 'FLOOR')
      .find((id) => Math.abs(meshInfo(m, id).max[2] - z) < 0.01);
    for (const { item, up } of holes) {
      const z = up.elevation / 100;
      const cx = item.position.x / 100, cy = -item.position.y / 100;
      const now = slabAt(model, z);
      check(now != null && !coversPoint(model, now, cx, cy, z) && !coversPoint(model, now, cx, cy, z - 0.22), `${name}: web-ifc cut the stairwell for ${item.id} in the slab at z ${z}`);
      if (preModel) {
        const before = slabAt(preModel, z);
        check(coversPoint(preModel, before, cx, cy, z), `${name}: before row 58 the slab covered ${item.id}`);
        const tb = meshInfo(preModel, before).tris, ta = meshInfo(model, now).tris;
        check(ta > tb, `${name}: slab at z ${z} gained triangles (${tb} -> ${ta})`);
        slabChanges.push(`${name} slab z=${z} ${item.id}: ${tb} -> ${ta} tris`);
      }
    }
    if (preModel) api.CloseModel(preModel);
  }
  check(text.length < 1024 * 1024, `${name}: file under 1 MB (${text.length} bytes)`);
  const res = { model, text, bare, v150, pre, input, meshed, counts: { storeys: floors.length, walls: solid.length, doors, windows, spaces, openings: doors + windows, roofs: roofed, parapets, stairs, railings, stairwells: holes.length } };
  if (!extra) api.CloseModel(model);
  return res;
}

// ---- bundled samples ----------------------------------------------------------
const summary = [];
for (const s of SAMPLES) {
  const r = verify(s.id, s.build());
  summary.push(`${s.id}: ${JSON.stringify(r.counts)} ${r.text.length} bytes (v1 ${r.bare.length}, roof +${r.v150.length - r.bare.length}, stairs+holes +${r.text.length - r.v150.length}${r.pre ? `, holes +${r.text.length - r.pre.length}` : ''})`);
}
check(SAMPLES.some((s) => s.id === 'family-house'), 'family-house sample exists');

// ---- angled wall --------------------------------------------------------------
{
  const { built, S, a } = angledProject();
  const r = verify('angled', built, true);
  eq(r.counts.walls, 4, 'angled: the fence is left out');
  eq(r.counts.doors, 1, 'angled: the door on the fence is left out');
  const { model } = r;
  // Expected world position of each opening centre: along the wall axis, in IFC
  // space (x/100, -y/100), at the right sill.
  const L = 400;
  const origin = { x: S.x / 100, y: -S.y / 100 };
  const dirI = { x: Math.cos(a), y: -Math.sin(a) };
  const probe = (type, off, width, sill, height, label) => {
    const [id] = ids(model, type);
    const info = meshInfo(model, id);
    const c = (off * L) / 100;
    const cx = origin.x + dirI.x * c;
    const cy = origin.y + dirI.y * c;
    const mx = (info.min[0] + info.max[0]) / 2;
    const my = (info.min[1] + info.max[1]) / 2;
    check(Math.abs(mx - cx) < 0.01 && Math.abs(my - cy) < 0.01, `angled: ${label} centre sits on the wall axis at its offset (got ${mx.toFixed(3)},${my.toFixed(3)} want ${cx.toFixed(3)},${cy.toFixed(3)})`);
    check(Math.abs(info.min[2] - sill / 100) < 0.01 && Math.abs(info.max[2] - (sill + height) / 100) < 0.01, `angled: ${label} sill and height`);
    // The leaf's footprint runs along the wall direction: its extent along the
    // wall is the width, across it is the leaf thickness.
    let lo = Infinity, hi = -Infinity;
    for (const [x, y] of [[info.min[0], info.min[1]], [info.max[0], info.min[1]], [info.min[0], info.max[1]], [info.max[0], info.max[1]]]) {
      const p = (x - cx) * dirI.x + (y - cy) * dirI.y; lo = Math.min(lo, p); hi = Math.max(hi, p);
    }
    check(hi - lo >= width / 100 - 0.01, `angled: ${label} is at least ${width} cm wide along the wall`);
  };
  probe(WebIFC.IFCDOOR, 0.3, 90, 0, 210, 'door');
  probe(WebIFC.IFCWINDOW, 0.7, 120, 90, 120, 'window');
  api.CloseModel(model);
  summary.push(`angled: ${JSON.stringify(r.counts)}`);
}

// ---- roofs --------------------------------------------------------------------
/** An 8 x 6 m box, walls 270 high and 20 thick, with the given roof. */
function roofProject(roof) {
  const P = (x, y) => ({ x, y });
  const pts = [P(0, 0), P(800, 0), P(800, 600), P(0, 600)];
  const walls = pts.map((p, i) => ({ id: `w${i}`, start: p, end: pts[(i + 1) % 4], thickness: 20, height: 270, color: '#fff' }));
  const rooms = [{ id: 'r', name: 'Room', points: pts, floorMaterial: 'x', color: '#fff' }];
  return { floors: [{ id: 'f1', name: 'Ground', elevation: 0, roof }], floorGeom: { f1: { walls, rooms, furniture: [], openings: [], background: null } } };
}
const ROOF = { pitch: 0, overhang: 15, thickness: 18, covering: 'tile', coveringScaleCm: 100, color: '#888' };
const near = (a, b, eps = 0.01) => Math.abs(a - b) <= eps;
{
  // Flat roof with a 94 cm parapet.
  const built = roofProject({ ...ROOF, type: 'flat', parapet: 94 });
  const r = verify('roof-flat-parapet', built, true);
  const { model } = r;
  const [roofId] = ids(model, WebIFC.IFCROOF);
  eq(api.GetLine(model, roofId).PredefinedType.value, 'FLAT_ROOF', 'flat: IfcRoof is FLAT_ROOF');
  const slab = ids(model, WebIFC.IFCSLAB).find((id) => api.GetLine(model, id).PredefinedType.value === 'ROOF');
  const s = meshInfo(model, slab);
  // Eave outline: outer wall face (-10..810, -610..10 in IFC y) plus 15 cm.
  check(near(s.min[0], -0.25) && near(s.max[0], 8.25) && near(s.min[1], -6.25) && near(s.max[1], 0.25), `flat: roof slab covers the eave outline (${s.min.map((v) => v.toFixed(3))} .. ${s.max.map((v) => v.toFixed(3))})`);
  check(near(s.min[2], 2.7) && near(s.max[2], 2.88), `flat: roof slab sits on the walls, 18 cm thick (z ${s.min[2].toFixed(3)}..${s.max[2].toFixed(3)})`);
  const walls = built.floorGeom.f1.walls;
  const o = roofOutlines(walls, 15, false);
  const segs = parapetSegments(o.wall, 2.7, roofParapetContext(walls));
  eq(r.counts.parapets, segs.length, 'flat: one parapet wall per parapet run');
  eq(segs.length, 4, 'flat: a plain box gets a parapet run on every edge');
  for (const id of ids(model, WebIFC.IFCWALL).filter((id) => api.GetLine(model, id).PredefinedType.value === 'PARAPET')) {
    const m = meshInfo(model, id);
    check(near(m.min[2], 2.7) && near(m.max[2], 2.7 + 0.18 + 0.94), `flat: parapet #${id} runs from the eave to above the deck (z ${m.min[2].toFixed(3)}..${m.max[2].toFixed(3)})`);
    check(m.min[0] >= -0.1 - 0.01 && m.max[0] <= 8.1 + 0.01 && m.min[1] >= -6.1 - 0.01 && m.max[1] <= 0.1 + 0.01, `flat: parapet #${id} stands on the walls, not on the overhang`);
  }
  api.CloseModel(model);
  summary.push(`roof-flat-parapet: ${JSON.stringify(r.counts)} ${r.text.length} bytes (v1 ${r.bare.length}, roof +${r.text.length - r.bare.length})`);
}
{
  // Gable roof, 35 degrees.
  const built = roofProject({ ...ROOF, type: 'gable', pitch: 35 });
  const r = verify('roof-gable', built, true);
  const { model } = r;
  const [roofId] = ids(model, WebIFC.IFCROOF);
  eq(api.GetLine(model, roofId).PredefinedType.value, 'GABLE_ROOF', 'gable: IfcRoof is GABLE_ROOF');
  eq(r.counts.parapets, 0, 'gable: no parapet');
  check(r.text.includes('IFCTRIANGULATEDFACESET('), 'gable: written as a triangulated face set');
  const slab = ids(model, WebIFC.IFCSLAB).find((id) => api.GetLine(model, id).PredefinedType.value === 'ROOF');
  const s = meshInfo(model, slab);
  check(s.tris >= 8, `gable: roof has triangles (${s.tris})`);
  check(near(s.min[0], -0.25, 0.03) && near(s.max[0], 8.25, 0.03) && near(s.min[1], -6.25, 0.03) && near(s.max[1], 0.25, 0.03), `gable: roof covers the eave outline in plan, right way up in y (${s.min.map((v) => v.toFixed(3))} .. ${s.max.map((v) => v.toFixed(3))})`);
  // The roof rises tan 35 x the half-span from the eave: 2.28 m (ridge along the 8 m side)
  // or 2.98 m (along the 6 m side, which is how buildRoofGeometry turns this box).
  check(s.min[2] > 2.3 && s.min[2] < 2.75 && s.max[2] > 2.7 + 2.2 && s.max[2] < 2.7 + 3.1, `gable: eave near the wall top, ridge 2.3-3 m above (z ${s.min[2].toFixed(3)}..${s.max[2].toFixed(3)})`);
  api.CloseModel(model);
  summary.push(`roof-gable: ${JSON.stringify(r.counts)} ${r.text.length} bytes (v1 ${r.bare.length}, roof +${r.text.length - r.bare.length})`);
}

{
  // Row 49: one wall raised to 4 m; the roof stays on the common 2.7 m and the
  // parapet stops at the tall wall, which covers a whole edge.
  const built = roofProject({ ...ROOF, type: 'flat', parapet: 94 });
  built.floorGeom.f1.walls[0].height = 400;
  const r = verify('roof-clamp', built, true);
  const { model } = r;
  const slab = ids(model, WebIFC.IFCSLAB).find((id) => api.GetLine(model, id).PredefinedType.value === 'ROOF');
  const s = meshInfo(model, slab);
  check(near(s.min[2], 2.7), `clamp: IFC roof on the common wall height, not the 4 m wall (z ${s.min[2].toFixed(3)})`);
  check(r.counts.parapets === 3, `clamp: the tall wall's edge gets no parapet (${r.counts.parapets} runs)`);
  api.CloseModel(model);
}

// ---- stairs and handrails (1.22.51) ----------------------------------------------
/** Two storeys, 8 x 6 m, 290 apart; one room upstairs over the whole plan
 *  (so a stair inside gets its stairwell), and the given stairs downstairs.
 *  `split` puts a room line upstairs at y = 300 instead (no stairwell). */
function stairProject(stairs, { split = false, roofTop = true, topStairs = [] } = {}) {
  const P = (x, y) => ({ x, y });
  const pts = [P(0, 0), P(800, 0), P(800, 600), P(0, 600)];
  const walls = (pre) => pts.map((p, i) => ({ id: `${pre}w${i}`, start: p, end: pts[(i + 1) % 4], thickness: 20, height: 270, color: '#fff' }));
  const room = (id, points) => ({ id, name: id, points, floorMaterial: 'x', color: '#fff' });
  const upRooms = split ? [room('u1', [P(0, 0), P(800, 0), P(800, 300), P(0, 300)]), room('u2', [P(0, 300), P(800, 300), P(800, 600), P(0, 600)])] : [room('u', pts)];
  const roof = roofTop ? { ...ROOF, type: 'flat', parapet: 94 } : undefined;
  return {
    floors: [{ id: 'g', name: 'Ground', elevation: 0 }, { id: 'u', name: 'Upper', elevation: 290, ...(roof ? { roof } : {}) }],
    floorGeom: {
      g: { walls: walls('g'), rooms: [room('g', pts)], furniture: stairs, openings: [], background: null },
      u: { walls: walls('u'), rooms: upRooms, furniture: topStairs, openings: [], background: null },
    },
  };
}
const stairItem = (id, type, x, y, extra = {}) => ({ id, type, name: 'Stairs', position: { x, y }, rotation: 0, width: 100, depth: 300, height: 290, color: '#fff', railing: 'both', ...extra });
{
  // A straight stair and a spiral, both in a proper stairwell: whole, not cut.
  const straight = stairItem('s-straight', 'stairs', 200, 200, { rotation: 90 });
  const spiral = stairItem('s-spiral', 'stairs_spiral', 600, 400, { width: 180, depth: 180, railing: 'right' });
  const r = verify('stairs-straight-spiral', stairProject([straight, spiral]), true);
  const { model, text } = r;
  eq(r.counts.stairs, 2, 'stairs: two IfcStair');
  eq(r.counts.railings, 3, 'stairs: straight has 2 rails, spiral 1');
  check(text.includes('.STRAIGHT_RUN_STAIR.') && text.includes('.SPIRAL_STAIR.'), 'stairs: predefined types');
  check(text.includes('IFCSWEPTDISKSOLID('), 'stairs: rails are swept disk solids');
  const byName = new Map(ids(model, WebIFC.IFCSTAIR).map((id) => [api.GetLine(model, id).ObjectType.value, id]));
  const sInfo = meshInfo(model, byName.get('stairs'));
  // 290 cm -> 16 steps of 18.125; rotated 90 deg, footprint 300 x 100 centred at (2, -2).
  check(near(sInfo.min[2], 0) && near(sInfo.max[2], 2.9), `stairs: straight climbs floor to floor (z ${sInfo.min[2].toFixed(3)}..${sInfo.max[2].toFixed(3)})`);
  check(near(sInfo.min[0], 0.5) && near(sInfo.max[0], 3.5) && near(sInfo.min[1], -2.5) && near(sInfo.max[1], -1.5), `stairs: straight footprint where the plan puts it (${sInfo.min.map((v) => v.toFixed(2))} .. ${sInfo.max.map((v) => v.toFixed(2))})`);
  eq(api.GetLine(model, byName.get('stairs')).Representation ? stairPlanFor(straight).treads.length : 0, 16, 'stairs: straight has 16 treads');
  const pInfo = meshInfo(model, byName.get('stairs_spiral'));
  check(near(pInfo.min[0], 5.1, 0.02) && near(pInfo.max[0], 6.9, 0.02) && near(pInfo.min[1], -4.9, 0.02) && near(pInfo.max[1], -3.1, 0.02), `stairs: spiral footprint (${pInfo.min.map((v) => v.toFixed(2))} .. ${pInfo.max.map((v) => v.toFixed(2))})`);
  check(near(pInfo.max[2], 2.9 + 0.9, 0.01), `stairs: spiral post up to the rail top, no cut in a stairwell (z max ${pInfo.max[2].toFixed(3)})`);
  for (const id of ids(model, WebIFC.IFCRAILING)) {
    const m = meshInfo(model, id);
    check(m.max[2] > 2.9 + 0.85 && m.max[2] < 2.9 + 0.9 + 0.2 + 0.03, `stairs: rail #${id} tops out ~0.9 m above the top tread (within a rise) (z ${m.max[2].toFixed(3)})`);
  }
  const rel = ids(model, WebIFC.IFCRELAGGREGATES).map((id) => api.GetLine(model, id)).filter((l) => byName.has('stairs') && [...byName.values()].includes(l.RelatingObject.value));
  eq(rel.reduce((n, l) => n + l.RelatedObjects.length, 0), 3, 'stairs: rails aggregated into their stairs');
  api.CloseModel(model);
  summary.push(`stairs-straight-spiral: ${JSON.stringify(r.counts)} ${text.length} bytes (stairs +${text.length - r.v150.length})`);
}
{
  // Every shape, rotated and mirrored, crossing a room line upstairs. Until
  // 1.23.2 such a stair was cut at the slab underside; now both rooms are cut
  // open for it (stairHoleCut), so it comes up whole through its stairwell.
  const items = ['stairs', 'stairs_l', 'stairs_u', 'stairs_spiral'].map((type, i) =>
    stairItem(`cut-${type}`, type, 120 + i * 180, 300, { width: 150, depth: 220, rotation: i * 30, mirrored: i % 2 === 1 }));
  const built = stairProject(items, { split: true });
  const r = verify('stairs-cut-slab', built, true);
  const { model } = r;
  eq(r.counts.stairs, 4, 'across: four IfcStair');
  eq(r.counts.stairwells, 4, 'across: a stairwell for each');
  for (const it of items) eq(stairCapY(it, { walls: built.floorGeom.g.walls, riseTo: 290, roomsAbove: built.floorGeom.u.rooms }), undefined, `across: ${it.type} is not capped`);
  for (const id of ids(model, WebIFC.IFCSTAIR)) {
    const m = meshInfo(model, id);
    check(m.max[2] >= 2.9 - 1e-6, `across: stair #${id} reaches the upper floor (z max ${m.max[2].toFixed(3)})`);
  }
  const slab = ids(model, WebIFC.IFCSLAB).filter((id) => api.GetLine(model, id).PredefinedType.value === 'FLOOR').find((id) => near(meshInfo(model, id).max[2], 2.9));
  // The straight stair stands at (120, 300), unrotated: x 45..195, y 190..410.
  check(!coversPoint(model, slab, 1.2, -2.5, 2.9) && !coversPoint(model, slab, 1.2, -3.5, 2.9), 'across: the slab is open on both sides of the room line');
  check(coversPoint(model, slab, 7.5, -0.5, 2.9), 'across: the slab is solid away from the stairs');
  api.CloseModel(model);
  summary.push(`stairs-cut-slab: ${JSON.stringify(r.counts)} ${r.text.length} bytes`);
}
{
  // A stair on the top storey under the flat roof: cut at the eave (2.7 m above that storey).
  const top = stairItem('s-top', 'stairs', 400, 300, { height: 300 });
  const built = stairProject([], { topStairs: [top] });
  const r = verify('stairs-cut-roof', built, true);
  const { model } = r;
  const [id] = ids(model, WebIFC.IFCSTAIR);
  const m = meshInfo(model, id);
  check(near(m.max[2], 2.9 + 2.7), `roof: top-storey stair cut at the eave (z max ${m.max[2].toFixed(3)})`);
  for (const rid of ids(model, WebIFC.IFCRAILING)) {
    check(meshInfo(model, rid).max[2] <= 2.9 + 2.7 + 0.021, `roof: rail #${rid} cut at the eave`);
  }
  api.CloseModel(model);
}

{
  // Row 58: stairwell in a storey split per room. The stair lies whole inside
  // the south room upstairs, so that room's slab extrusion is cut and the
  // north room's stays solid (one IfcSlab, one void).
  const s = stairItem('s-split', 'stairs', 400, 450, { rotation: 90 });
  const built = stairProject([s], { split: true });
  const r = verify('stairs-split-hole', built, true);
  const { model } = r;
  eq(r.counts.stairwells, 1, 'split: one stairwell');
  eq(stairCapY(s, { walls: built.floorGeom.g.walls, riseTo: 290, roomsAbove: built.floorGeom.u.rooms }), undefined, 'split: stair not capped (hole above)');
  const slab = ids(model, WebIFC.IFCSLAB).filter((id) => api.GetLine(model, id).PredefinedType.value === 'FLOOR').find((id) => near(meshInfo(model, id).max[2], 2.9));
  check(!coversPoint(model, slab, 4, -4.5, 2.9), 'split: hole at the stair (south room)');
  check(coversPoint(model, slab, 4, -1.5, 2.9), 'split: north room slab still solid');
  check(coversPoint(model, slab, 1, -4.5, 2.9), 'split: south room slab solid beside the hole');
  const voids = ids(model, WebIFC.IFCRELVOIDSELEMENT).map((id) => api.GetLine(model, id)).filter((l) => l.RelatingBuildingElement.value === slab);
  eq(voids.length, 1, 'split: the upper floor slab hosts the stairwell void');
  api.CloseModel(model);
  summary.push(`stairs-split-hole: ${JSON.stringify(r.counts)} ${r.text.length} bytes (holes +${r.pre ? r.text.length - r.pre.length : '?'})`);
}

{
  // Overlapping rooms upstairs. Room A covers the whole plan, room B
  // (x 450..800, y 350..600) overlaps it. The stair (x 250..550, y 400..500)
  // lies whole inside A and partly inside B. Since 1.23.2 every room the
  // footprint reaches into is cut, in 3D and here, so the storey keeps its one
  // slab and the stairwell is open right through. Either room order.
  const P = (x, y) => ({ x, y });
  const s = stairItem('s-overlap', 'stairs', 400, 450, { rotation: 90 });
  for (const order of ['AB', 'BA']) {
    const built = stairProject([s]);
    const A = { id: 'uA', name: 'A', points: [P(0, 0), P(800, 0), P(800, 600), P(0, 600)], floorMaterial: 'x', color: '#fff' };
    const B = { id: 'uB', name: 'B', points: [P(450, 350), P(800, 350), P(800, 600), P(450, 600)], floorMaterial: 'x', color: '#fff' };
    built.floorGeom.u.rooms = order === 'AB' ? [A, B] : [B, A];
    const rooms3d = built.floorGeom.u.rooms.filter((r) => stairHoleCut(s, r)).map((r) => r.id).sort();
    eq(JSON.stringify(rooms3d), '["uA","uB"]', `overlap ${order}: 3D cuts both rooms`);
    eq(JSON.stringify(stairHoleRooms(s, built.floorGeom.u.rooms).map((r) => r.id).sort()), '["uA","uB"]', `overlap ${order}: shared rule picks both`);
    const input = inputOf(`stairs-overlap-${order}`, built);
    const text = buildIfc(input);
    check(buildIfc(input) === text, `overlap ${order}: byte-identical on rebuild`);
    if (outDir) writeFileSync(join(outDir, `stairs-overlap-${order}.ifc`), text);
    const model = api.OpenModel(new TextEncoder().encode(text));
    const upper = ids(model, WebIFC.IFCSLAB).filter((id) => api.GetLine(model, id).PredefinedType.value === 'FLOOR').filter((id) => near(meshInfo(model, id).max[2], 2.9));
    eq(upper.length, 1, `overlap ${order}: upper storey keeps its single slab`);
    const voids = ids(model, WebIFC.IFCRELVOIDSELEMENT).map((id) => api.GetLine(model, id)).filter((l) => l.RelatingBuildingElement.value === upper[0]).length;
    eq(voids, 1, `overlap ${order}: the slab hosts the stairwell void`);
    eq(countOf(model, WebIFC.IFCOPENINGELEMENT), 1, `overlap ${order}: one stairwell opening`);
    check(!coversPoint(model, upper[0], 3, -4.5, 2.9), `overlap ${order}: open at the stair`);
    check(!coversPoint(model, upper[0], 5, -4.5, 2.9), `overlap ${order}: open where B overlaps the stair too`);
    check(coversPoint(model, upper[0], 1, -1, 2.9), `overlap ${order}: solid away from the stair`);
    eq(stairCapY(s, { walls: built.floorGeom.g.walls, riseTo: 290, roomsAbove: built.floorGeom.u.rooms }), undefined, `overlap ${order}: stair not capped`);
    api.CloseModel(model);
    summary.push(`stairs-overlap-${order}: ${text.length} bytes`);
  }
}

// ---- canopies (HD B1) -----------------------------------------------------------
// A covered porch gets a ROOF IfcSlab (no IfcRoof): the room widened by 15 cm,
// top at canopyTop (eave 270 + 14 - 0.3 = 283.7 cm with no roof), with a
// stair's footprint cut out as a void (wholly inside) or a notch (across the
// edge). The stair itself is not capped by it.
{
  const P = (x, y) => ({ x, y });
  const walls = [[0, 0], [800, 0], [800, 600], [0, 600]].map(([x, y], i, a) => ({ id: `cw${i}`, start: P(x, y), end: P(...a[(i + 1) % 4]), thickness: 20, height: 270, color: '#fff' }));
  const house = { id: 'c-house', name: 'House', points: [P(0, 0), P(800, 0), P(800, 600), P(0, 600)], floorMaterial: 'x', color: '#fff' };
  const porch = (covered) => ({ id: 'c-porch', name: 'Porch', outdoor: true, covered, points: [P(0, 600), P(400, 600), P(400, 800), P(0, 800)], floorMaterial: 'x', color: '#fff' });
  const project = (covered, stairs, roof) => ({ floors: [{ id: 'c', name: 'Ground', elevation: 0, ...(roof ? { roof } : {}) }], floorGeom: { c: { walls, rooms: [house, porch(covered)], furniture: stairs, openings: [], background: null } } });
  const canopyOf = (model) => ids(model, WebIFC.IFCSLAB).filter((id) => api.GetLine(model, id).PredefinedType.value === 'ROOF' && String(api.GetLine(model, id).Name?.value).startsWith('Canopy'));
  const stairMaxZ = (model) => meshInfo(model, ids(model, WebIFC.IFCSTAIR)[0]).max[2];
  const TOP = 2.837;

  {
    const r = verify('canopy-plain', project(true, []), true);
    const [c, ...more] = canopyOf(r.model);
    eq(more.length, 0, 'canopy plain: one canopy slab');
    eq(countOf(r.model, WebIFC.IFCROOF), 0, 'canopy plain: no IfcRoof');
    const m = meshInfo(r.model, c);
    check(near(m.min[0], -0.15) && near(m.max[0], 4.15) && near(m.min[1], -8.15) && near(m.max[1], -5.85), `canopy plain: room widened by 15 cm (${m.min.map((v) => v.toFixed(3))} .. ${m.max.map((v) => v.toFixed(3))})`);
    check(near(m.max[2], TOP, 1e-3) && near(m.max[2] - m.min[2], 0.14, 1e-3), `canopy plain: top at canopyTop, 14 cm thick (z ${m.min[2].toFixed(4)}..${m.max[2].toFixed(4)})`);
    check(coversPoint(r.model, c, 2, -7, TOP), 'canopy plain: covers the porch');
    check(!r.text.includes('IFCARBITRARYPROFILEDEFWITHVOIDS'), 'canopy plain: no voids');
    api.CloseModel(r.model);
  }
  {
    const r = verify('canopy-uncovered', project(false, []), true);
    eq(canopyOf(r.model).length, 0, 'canopy: none when the room is not covered');
    eq(ids(r.model, WebIFC.IFCSLAB).filter((id) => api.GetLine(r.model, id).PredefinedType.value === 'ROOF').length, 0, 'canopy: no ROOF slab at all when not covered');
    api.CloseModel(r.model);
  }
  {
    // Stair wholly inside the canopy: x 155..245, y 625..775 -> a void.
    const s = stairItem('c-stair-in', 'stairs', 200, 700, { width: 90, depth: 150, height: 320 });
    const r = verify('canopy-hole', project(true, [s]), true);
    const [c, ...more] = canopyOf(r.model);
    eq(more.length, 0, 'canopy hole: one canopy slab');
    check(r.text.includes('IFCARBITRARYPROFILEDEFWITHVOIDS'), 'canopy hole: profile with a void');
    check(!coversPoint(r.model, c, 2, -7, TOP), 'canopy hole: open over the stair');
    check(coversPoint(r.model, c, 0.5, -7, TOP) && coversPoint(r.model, c, 3.5, -7, TOP), 'canopy hole: solid either side of the stair');
    const plain = verify('canopy-hole-uncovered', project(false, [s]), true);
    check(near(stairMaxZ(r.model), stairMaxZ(plain.model), 1e-4) && stairMaxZ(r.model) > TOP, `canopy hole: stair not capped, passes through (z ${stairMaxZ(r.model).toFixed(3)})`);
    eq(stairCapY(s, { walls }), undefined, 'canopy hole: stairCapY unchanged (no roof, nothing above)');
    api.CloseModel(r.model);
    api.CloseModel(plain.model);
  }
  {
    // Stair across the canopy's far edge (y 705..855 past 815) -> a notch.
    const s = stairItem('c-stair-edge', 'stairs', 200, 780, { width: 90, depth: 150, height: 280 });
    const r = verify('canopy-notch', project(true, [s]), true);
    const [c, ...more] = canopyOf(r.model);
    eq(more.length, 0, 'canopy notch: one canopy slab');
    check(!r.text.includes('IFCARBITRARYPROFILEDEFWITHVOIDS'), 'canopy notch: no void, the outline changes');
    check(!coversPoint(r.model, c, 2, -7.6, TOP), 'canopy notch: open over the stair');
    check(coversPoint(r.model, c, 0.5, -8.1, TOP) && coversPoint(r.model, c, 2, -6.5, TOP), 'canopy notch: solid beside and in front of the stair');
    const m = meshInfo(r.model, c);
    check(near(m.min[1], -8.15), 'canopy notch: keeps its outer edge beside the stair');
    api.CloseModel(r.model);
  }
  {
    // Under a flat roof: canopy as thick as the roof. A stair INSIDE the house
    // is capped at the eave by the roof, and is not cut out of the canopy.
    const roof = { type: 'flat', pitch: 0, overhang: 15, thickness: 18, parapet: 0, covering: 'tile', coveringScaleCm: 100, color: '#888' };
    const s = stairItem('c-stair-roof', 'stairs', 200, 300, { width: 90, depth: 150, height: 320 });
    const r = verify('canopy-roof', project(true, [s], roof), true);
    const [c] = canopyOf(r.model);
    const m = meshInfo(r.model, c);
    check(near(m.max[2], 2.877, 1e-3) && near(m.max[2] - m.min[2], 0.18, 1e-3), `canopy roof: 18 cm thick, top at eave + 18 - 0.3 (z ${m.max[2].toFixed(4)})`);
    eq(stairCapY(s, { walls, roof }), 2.7, 'canopy roof: a stair inside the house is capped at the eave');
    check(!r.text.includes('IFCARBITRARYPROFILEDEFWITHVOIDS') && canopyOf(r.model).length === 1, 'canopy roof: a stair capped by the roof is not cut out of the canopy (as in 3D)');
    check(near(stairMaxZ(r.model), 2.7, 1e-3), `canopy roof: stair cut at the eave (z ${stairMaxZ(r.model).toFixed(3)})`);
    api.CloseModel(r.model);
  }
  {
    // 1.23.4: a stair OUTSIDE the house (here on the porch) is not under the
    // roof, so the roof no longer saws it and its handrail off at the eave. It
    // rises whole through a gap in the canopy, as it does with no roof at all.
    const roof = { type: 'flat', pitch: 0, overhang: 15, thickness: 18, parapet: 0, covering: 'tile', coveringScaleCm: 100, color: '#888' };
    const s = stairItem('c-stair-out', 'stairs', 200, 700, { width: 90, depth: 150, height: 320 });
    eq(stairCapY(s, { walls, roof }), undefined, 'outside stair: not capped by the roof');
    const r = verify('canopy-roof-outside', project(true, [s], roof), true);
    const [c] = canopyOf(r.model);
    check(r.text.includes('IFCARBITRARYPROFILEDEFWITHVOIDS') && !coversPoint(r.model, c, 2, -7, 2.877), 'outside stair: the canopy is open over it');
    check(near(stairMaxZ(r.model), 3.2, 1e-3), `outside stair: whole, to its own height (z ${stairMaxZ(r.model).toFixed(3)})`);
    // Beside the house, a few centimetres into the wall it runs along: still outside.
    const beside = stairItem('c-stair-beside', 'stairs', 850, 300, { width: 90, depth: 300, height: 280 });
    eq(stairCapY(beside, { walls, roof }), undefined, 'stair beside the house wall: not capped');
    // Half in, half out (through the wall line): under the roof.
    const across = stairItem('c-stair-across', 'stairs', 800, 300, { width: 90, depth: 300, height: 280 });
    eq(stairCapY(across, { walls, roof }), 2.7, 'stair half inside the house: capped at the eave');
    api.CloseModel(r.model);
  }
  {
    // A stair covering the whole canopy: no canopy slab at all.
    const s = stairItem('c-stair-big', 'stairs', 200, 700, { width: 600, depth: 400, height: 280 });
    const text = buildIfc(inputOf('canopy-full', project(true, [s])));
    check(!text.includes("'Canopy: Porch'"), 'canopy full cover: no canopy slab');
  }
}

// ---- text escaping ------------------------------------------------------------
{
  const { built } = angledProject();
  const text = buildIfc(inputOf('Étage "1" – it\'s', built));
  const model = api.OpenModel(new TextEncoder().encode(text));
  const names = ids(model, WebIFC.IFCSPACE).map((id) => api.GetLine(model, id).Name.value);
  check(names.includes('Café & "den"'), `non-ASCII room names survive a round trip (got ${JSON.stringify(names)})`);
  const project = api.GetLine(model, ids(model, WebIFC.IFCPROJECT)[0]);
  check(project.Name.value === 'Étage "1" – it\'s', `project name survives a round trip (got ${project.Name.value})`);
  api.CloseModel(model);
}

console.log(summary.join('\n'));
console.log(slabChanges.join('\n'));
console.log(`ifc-export: ${checks} checks passed`);
rmSync(dir, { recursive: true, force: true });
