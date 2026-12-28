// Check plan: the findings lib/planCheck.ts reports, on made-up plans and on
// every bundled sample. Pure logic, no browser.
//
//   node tests/plan-check.mjs
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { removeAtExit } from './temp-dir.mjs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'hd-plancheck-'));
removeAtExit(dir);
const sourceRoot = root.replaceAll('\\', '/');
const entry = join(root, '.plancheck-entry.tmp.ts');
writeFileSync(entry, `
export * from '${sourceRoot}/src/lib/planCheck.ts';
export { SAMPLES } from '${sourceRoot}/src/data/samples.ts';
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
const { checkPlan, SAMPLES } = await import(pathToFileURL(bundle).href);
rmSync(dir, { recursive: true, force: true });

let failed = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : ` -- ${detail}`}`);
  if (!ok) failed++;
};

const wall = (id, a, b) => ({ id, start: { x: a[0], y: a[1] }, end: { x: b[0], y: b[1] }, thickness: 12, height: 275, color: '#fff' });
const box = [wall('n', [0, 0], [400, 0]), wall('e', [400, 0], [400, 300]), wall('s', [400, 300], [0, 300]), wall('w', [0, 300], [0, 0])];
const room = { id: 'r', name: 'Room', points: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 0, y: 300 }], floorMaterial: 'oak', color: '#fff' };
const door = (id, wallId, offset, width = 90) => ({ id, wallId, type: 'door', offset, width, height: 210, sill: 0 });
const sofa = (x, y) => ({ id: 'f', type: 'sofa', name: 'Sofa', position: { x, y }, rotation: 0, width: 200, depth: 90, height: 80, color: '#888' });
const codes = (plan) => checkPlan(plan).map((f) => f.code).sort().join(',');

check('a room with a clear door has nothing to report',
  codes({ walls: box, rooms: [room], openings: [door('d', 's', 0.5)], furniture: [sofa(200, 60)] }) === '');
check('a sealed room has no door',
  codes({ walls: box, rooms: [room], openings: [], furniture: [] }) === 'room_no_door');
check('a sofa in front of the door blocks it',
  codes({ walls: box, rooms: [room], openings: [door('d', 'n', 0.5)], furniture: [sofa(200, 55)] }) === 'door_blocked');
check('a wall light over the door does not block it',
  codes({ walls: box, rooms: [room], openings: [door('d', 'n', 0.5)], furniture: [{ ...sofa(200, 20), type: 'wall_sconce', width: 18, depth: 14 }] }) === '');
check('a door wider than its wall runs past the end',
  codes({ walls: box, rooms: [room], openings: [door('d', 'n', 0.05, 90)], furniture: [] }) === 'opening_past_wall');
check('two doors on the same stretch overlap',
  codes({ walls: box, rooms: [room], openings: [door('a', 'n', 0.5), door('b', 'n', 0.55)], furniture: [] }) === 'opening_overlap');
check('a 50 cm door is narrow',
  codes({ walls: box, rooms: [room], openings: [door('d', 'n', 0.5, 50)], furniture: [] }) === 'door_narrow');
check('an inside wall that stops 15 cm short is a gap',
  codes({ walls: [...box, wall('i', [200, 0], [200, 285])], rooms: [room], openings: [door('d', 'n', 0.25)], furniture: [] }) === 'wall_gap');
check('an inside wall that meets the far wall is not',
  codes({ walls: [...box, wall('i', [200, 0], [200, 300])], rooms: [], openings: [], furniture: [] }) === '');
check('a room with an open side needs no door',
  codes({ walls: box.slice(0, 3), rooms: [room], openings: [], furniture: [] }) === '');

// The bundled samples are the showcase: they must come out clean.
for (const s of SAMPLES) {
  const built = s.build();
  const floors = built.floorGeom ? Object.values(built.floorGeom) : [built];
  const found = floors.flatMap((g) => checkPlan(g).map((f) => {
    const item = f.target.kind === 'furniture' ? g.furniture.find((x) => x.id === f.target.id) : null;
    return item ? `${f.code}:${item.type}@${Math.round(item.position.x)},${Math.round(item.position.y)}` : `${f.code}:${f.target.kind}`;
  }));
  check(`${s.id}: nothing to report`, found.length === 0, [...new Set(found)].join(' '));
}

console.log(failed ? `\nPLAN CHECK: ${failed} FAILED` : '\nPLAN CHECK: all green');
process.exit(failed ? 1 : 0);
