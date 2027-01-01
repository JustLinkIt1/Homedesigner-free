// A change of the AI bar that only Pro can keep, put aside while its owner is away to
// pay (src/lib/aiTry.ts): back on the plan it was tried on, and never over another one.
// Every "page" here is the app loaded afresh, with the storage the one before left.
//
//   node tests/ai-try.mjs
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { removeAtExit } from './temp-dir.mjs';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = mkdtempSync(join(tmpdir(), 'hd-aitry-'));
removeAtExit(dir);
const outfile = join(dir, 'app.mjs');
await build({
  stdin: { contents: "export * from './src/lib/aiTry'; export { applyHome } from './src/lib/aiHome'; export { homeNow } from './src/lib/homeNow'; export { SAMPLES } from './src/data/samples'; export { useDesign } from './src/store/designStore'; export * as projects from './src/lib/projects';", resolveDir: process.cwd(), loader: 'ts' },
  define: { 'import.meta.env': '{"BASE_URL":"/"}', __APP_VERSION__: '"test"' }, bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'error', loader: { '.png': 'dataurl', '.webp': 'dataurl', '.svg': 'dataurl', '.jpg': 'dataurl' },
});
const storage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, String(v)), removeItem: (k) => void m.delete(k), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; } }; };
let pages = 0;
const page = async () => { const file = join(dir, `page${pages++}.mjs`); copyFileSync(outfile, file); return import(pathToFileURL(file).href); };

let passed = 0;
const check = async (name, run) => { await run(); passed += 1; console.log(`ok - ${name}`); };
/** Plans are saved a moment after a change. */
const wrote = () => new Promise((r) => setTimeout(r, 700));
const floors = (A) => A.useDesign.getState().floors.length;
const saved = (A) => JSON.stringify(A.projects.readProject(A.projects.getActiveId()));

/** A saved home with an extra storey on trial, left for the payment; then the app again. */
const away = async (sample) => {
  globalThis.localStorage = storage(); globalThis.sessionStorage = storage();
  const A = await page();
  A.projects.createProject('Mine');
  A.useDesign.getState().loadSnapshot(sample.build());
  await wrote(); // the plan is on the device before anything is tried on it
  const edit = A.applyHome(A.homeNow(), { ops: [{ op: 'copy_storey', where: 'above', name: 'Extra' }], storeys: [] }, { allowPro: false });
  assert.equal(edit.needsPro, 'storey');
  const own = floors(A);
  A.useDesign.getState().tryHomeEdit(edit.home, false);
  assert.equal(floors(A), own + 1);
  A.keepTry(A.projects.getActiveId());
  return { own, back: await page() };
};
const first = await (async () => { globalThis.localStorage = storage(); globalThis.sessionStorage = storage(); return page(); })();
const homes = first.SAMPLES.filter((s) => s.build().rooms.length);
const one = homes[homes.length - 1];

await check(`back on the plan it was tried on, in every home of ours (${homes.length})`, async () => {
  for (const s of homes) { const { own, back } = await away(s); assert.equal(floors(back), own, s.id); assert.equal(back.takeTry(back.projects.getActiveId())?.floors.length, own + 1, s.id); }
});
await check('left a second time before Pro is there: it still waits', async () => {
  const { own, back } = await away(one); back.keepTry(back.projects.getActiveId());
  const again = await page(); assert.equal(again.takeTry(again.projects.getActiveId())?.floors.length, own + 1);
  const later = await page(); later.keepTry(null); assert.equal((await page()).takeTry(later.projects.getActiveId()), null, 'handed out once');
});
await check('another plan in its place, with no step to undo: it stays that plan', async () => {
  const { back } = await away(one); const w = (id, x1, y1, x2, y2) => ({ id, start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 12, height: 260 });
  back.useDesign.getState().loadSnapshot({ projectName: 'New', walls: [w('a', 0, 0, 500, 0), w('b', 500, 0, 500, 400), w('c', 500, 400, 0, 400), w('d', 0, 400, 0, 0)], rooms: [], furniture: [], openings: [], background: null }); await wrote();
  const before = saved(back); assert.equal(JSON.parse(before).walls.length, 4); assert.equal(back.takeTry(back.projects.getActiveId()), null); assert.equal(saved(back), before);
});
await check('the plan changed elsewhere, in another tab or on a phone: the newer plan stays', async () => {
  const { back } = await away(one), id = back.projects.getActiveId(), plan = back.projects.readProject(id);
  const floor = plan.floorGeom?.[plan.activeFloorId] ?? plan; floor.furniture = floor.furniture.slice(1); back.useDesign.getState().loadSnapshot({ ...plan, furniture: floor.furniture });
  assert.equal(back.takeTry(id), null);
});
await check('only the picture under the plan is another one: the try comes back, over the new picture', async () => {
  const { own, back } = await away(one), id = back.projects.getActiveId(), plan = back.projects.readProject(id), picture = { src: 'data:,new', x: 0, y: 0, width: 10, height: 10, opacity: 1, scale: 1, rotation: 0, locked: true };
  back.useDesign.getState().loadSnapshot({ ...plan, background: picture, floorGeom: plan.floorGeom && { ...plan.floorGeom, [plan.activeFloorId]: { ...plan.floorGeom[plan.activeFloorId], background: picture } } });
  const home = back.takeTry(id); assert.equal(home?.floors.length, own + 1); assert.equal(home.floorGeom[plan.activeFloorId].background?.src, 'data:,new');
});
await check('a change by hand, taken back or not, and another project: forgotten', async () => {
  const a = (await away(one)).back; a.useDesign.getState().addFurniture('sofa', { x: 100, y: 100 }); a.useDesign.getState().undo(); assert.equal(a.takeTry(a.projects.getActiveId()), null);
  const b = (await away(one)).back; assert.equal(b.takeTry('someone-else'), null);
});
console.log(`AI try: ${passed} checks passed`);
process.exit(0);
