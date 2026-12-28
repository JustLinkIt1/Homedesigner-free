// Downgrade compatibility for the 1.22.61 plan fields (EXEC condition): a
// project saved by the new code -- a garage door and a rolling shutter (door
// styles from 45a7e84) plus a background carrying the new `straighten` field --
// is loaded by the 1.22.60 code (commit 8836e4a, extracted from git into a
// temp dir; nothing in the repo is touched).
//
// What it proves: the 1.22.60 STORE accepts the project through both of its
// load paths (autosave slot via loadActive at start-up, and loadSnapshot as
// used by file import / cloud pull), keeps every wall, opening and the
// background (straighten included), and its edit paths (scaleDesign,
// rotateDesign, a background edit, undo; moveFloor does not exist there yet) and autosave run on it
// without throwing and write `straighten` back out unchanged; the 1.22.60
// schedule and DXF export run on it. It does NOT render React (2D canvas, 3D
// scene): those read only src/imgWidth/imgHeight/x/y/scale/rotation/opacity
// of the background, and unknown door styles there predate this change.
//
//   node tests/photo-compat.mjs   (needs git history with 8836e4a; SKIPs otherwise)
import { build } from 'esbuild';
import { removeAtExit } from './temp-dir.mjs';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';

const OLD = '8836e4a';
const root = process.cwd();
if (spawnSync('git', ['cat-file', '-e', `${OLD}^{commit}`], { cwd: root }).status !== 0) {
  console.log(`SKIP  photo-compat: commit ${OLD} not in this clone`);
  process.exit(0);
}

const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
  clear: () => mem.clear(),
  key: (i) => [...mem.keys()][i] ?? null,
  get length() { return mem.size; },
};

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : ` -- ${detail}`}`);
  if (!ok) failures++;
};

const dir = mkdtempSync(join(tmpdir(), 'hdcompat-'));
removeAtExit(dir);
try {
  // Extract 1.22.60's src/ (read-only use of git; the work tree is untouched).
  const a = spawnSync('git', ['archive', '--format=tar', OLD, 'src', 'package.json'], { cwd: root, maxBuffer: 1 << 30 });
  if (a.status !== 0) throw new Error(`git archive failed: ${a.stderr}`);
  const old = join(dir, 'old');
  mkdirSync(old);
  const x = spawnSync('tar', ['-xf', '-'], { cwd: old, input: a.stdout, maxBuffer: 1 << 30 });
  if (x.status !== 0) throw new Error(`tar failed: ${x.stderr}`);
  const oldSrc = join(old, 'src').replaceAll('\\', '/');
  const entry = join(dir, 'entry.ts');
  writeFileSync(entry, `
export { useDesign } from '${oldSrc}/store/designStore.ts';
export * as projects from '${oldSrc}/lib/projects.ts';
export { buildFloorSchedules, buildOpeningSchedule } from '${oldSrc}/lib/planSchedule.ts';
export { buildDxf } from '${oldSrc}/lib/dxfExport.ts';
`);
  const outfile = join(dir, 'old.mjs');
  await build({
    entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent',
    nodePaths: [join(root, 'node_modules')], define: { 'import.meta.env': '{}' },
    loader: { '.css': 'empty', '.png': 'dataurl', '.svg': 'dataurl', '.jpg': 'dataurl' },
  });
  const pkg = JSON.parse(readFileSync(join(old, 'package.json'), 'utf8'));
  check('old code under test is 1.22.60', pkg.version === '1.22.60', pkg.version);

  // The project as 1.22.61 saves it.
  const F = 'floor1abc';
  const walls = [
    { id: 'w1abcd', start: { x: 0, y: 0 }, end: { x: 600, y: 0 }, thickness: 20, height: 270, color: '#fff' },
    { id: 'w2abcd', start: { x: 600, y: 0 }, end: { x: 600, y: 500 }, thickness: 20, height: 270, color: '#fff' },
    { id: 'w3abcd', start: { x: 600, y: 500 }, end: { x: 0, y: 500 }, thickness: 20, height: 270, color: '#fff' },
    { id: 'w4abcd', start: { x: 0, y: 500 }, end: { x: 0, y: 0 }, thickness: 20, height: 270, color: '#fff' },
  ];
  const openings = [
    { id: 'o1abcd', wallId: 'w1abcd', type: 'door', style: 'garage', offset: 0.5, width: 250, height: 220, sill: 0 },
    { id: 'o2abcd', wallId: 'w3abcd', type: 'door', style: 'shutter', offset: 0.4, width: 200, height: 210, sill: 0 },
  ];
  const background = {
    src: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ', imgWidth: 3181, imgHeight: 2121, x: 0, y: 0, scale: 0.566, rotation: 0, opacity: 0.5,
    straighten: { corners: [{ x: 200, y: 200 }, { x: 3800, y: 260 }, { x: 3760, y: 2800 }, { x: 240, y: 2740 }], widthCm: 1800, lengthCm: 1200, originalKey: 'proj1abc:floor1abc' },
  };
  const geom = { walls, rooms: [], furniture: [], openings, background };
  const project = {
    ...geom, projectName: 'Compat', floors: [{ id: F, name: 'Ground floor', elevation: 0 }], floorGeom: { [F]: geom }, activeFloorId: F,
  };
  const json = JSON.stringify(project);

  // Path 1: start-up from the autosave slot.
  const P = 'proj1abc';
  const OM = await import(pathToFileURL(outfile).href);
  // Write through the old module's own keys so whatever key scheme it uses is honoured.
  OM.projects.setActiveId(P);
  mem.set(`homedesigner.project.${P}`, json);
  const OM2 = await import(`${pathToFileURL(outfile).href}?fresh=1`);
  let s = OM2.useDesign.getState();
  check('1.22.60 start-up load (loadActive) keeps walls + garage/shutter doors', s.walls.length === 4 && isDeepStrictEqual(s.openings.map((o) => o.style), ['garage', 'shutter']), `${s.walls.length} walls, ${JSON.stringify(s.openings.map((o) => o.style))}`);
  check('1.22.60 start-up load keeps background incl. straighten', isDeepStrictEqual(s.background, background) && isDeepStrictEqual(s.floorGeom[F].background, background));

  // Path 2: loadSnapshot (file import / cloud pull).
  let threw = null;
  try {
    s.loadSnapshot(JSON.parse(json));
  } catch (e) { threw = e; }
  s = OM2.useDesign.getState();
  check('1.22.60 loadSnapshot does not throw', !threw, String(threw));
  check('1.22.60 loadSnapshot keeps doors + straighten', s.openings.length === 2 && isDeepStrictEqual(s.background.straighten, background.straighten));

  // Edit paths run on it and keep the field.
  threw = null;
  try {
    s.scaleDesign(1.5);
    OM2.useDesign.getState().rotateDesign(90);
    // moveFloor arrived after 1.22.60 (45a7e84); call it only where it exists.
    OM2.useDesign.getState().moveFloor?.(10, 20);
    OM2.useDesign.getState().updateBackground({ opacity: 0.8 });
    OM2.useDesign.getState().undo();
  } catch (e) { threw = e; }
  s = OM2.useDesign.getState();
  check('1.22.60 scale/rotate/updateBackground/undo run without error', !threw, String(threw));
  check('1.22.60 edits keep straighten (top level + floorGeom)', isDeepStrictEqual(s.background.straighten, background.straighten) && isDeepStrictEqual(s.floorGeom[F].background.straighten, background.straighten));

  // Its autosave writes the field back out.
  const r = OM2.projects.saveActive(JSON.parse(JSON.stringify({ ...s, _past: undefined, _future: undefined })));
  const saved = JSON.parse(mem.get(`homedesigner.project.${OM2.projects.getActiveId()}`) ?? 'null');
  check('1.22.60 autosave keeps straighten', r === 'saved' && isDeepStrictEqual(saved?.background?.straighten, background.straighten), r);

  // Schedule + DXF export.
  threw = null;
  let dxf = '';
  try {
    OM2.buildFloorSchedules(s.floors, s.floorGeom);
    OM2.buildOpeningSchedule(s.floors, s.floorGeom);
    dxf = OM2.buildDxf({ projectName: s.projectName, floors: s.floors, geom: s.floorGeom });
  } catch (e) { threw = e; }
  check('1.22.60 schedule + DXF export run', !threw && dxf.includes('EOF'), String(threw));
} catch (err) {
  console.error(err);
  failures++;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(failures ? `\nPHOTO COMPAT: ${failures} failure(s)` : '\nPHOTO COMPAT: all green');
process.exit(failures ? 1 : 0);
