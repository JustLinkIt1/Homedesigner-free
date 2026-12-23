// Three free minutes of 3D on the web (lib/free3d.ts): what counts, what is
// remembered, and that nothing opens 3D around it.
//
//   node tests/free3d.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const store = new Map();
let down = false;
globalThis.localStorage = {
  getItem: (k) => { if (down) throw new Error('down'); return store.has(k) ? store.get(k) : null; },
  setItem: (k, v) => { if (down) throw new Error('down'); store.set(k, String(v)); },
};
const js = ts.transpileModule(readFileSync('src/lib/free3d.ts', 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 },
}).outputText;
let n = 0;
/** A fresh visit: module memory gone, storage kept. */
const visit = () => import('data:text/javascript;base64,' + Buffer.from(`${js}\n//${n++}`).toString('base64'));

let f = await visit();
assert.equal(f.free3DLeft(), 180_000, 'three minutes to begin with');
assert.equal(f.spendFree3D(60_000), 120_000);
f = await visit();
assert.equal(f.free3DLeft(), 120_000, 'the next visit goes on where this one stopped');
store.set('homedesigner.projects', '[]');
assert.equal(f.free3DLeft(), 120_000, 'a new project does not start the time again');
assert.equal(f.spendFree3D(-5000), 120_000, 'time is never given back');
assert.equal(f.spendFree3D(500_000), 0);
f = await visit();
assert.equal(f.free3DLeft(), 0, 'used up stays used up');

store.clear();
store.set('homedesigner.free3d.v1', 'garbage');
f = await visit();
assert.equal(f.free3DLeft(), 180_000, 'an unreadable value is not a wall');

down = true;
f = await visit();
assert.equal(f.spendFree3D(1000), 179_000, 'without storage it still counts, for this visit');
down = false;

const web = { native: false, canBuy: true, webdriver: false };
assert.ok(f.limits3D(web));
assert.ok(!f.limits3D({ ...web, native: true }), 'Android and iPhone keep 3D as it is');
assert.ok(!f.limits3D({ ...web, canBuy: false }), 'no wall where Pro cannot be bought');
assert.ok(!f.limits3D({ ...web, webdriver: true }));
assert.equal(f.clockText(30_000), '0:30');
assert.equal(f.clockText(400), '0:01');
assert.equal(f.clockText(120_000), '2:00');

// Wiring: every place that shows the 3D scene has the clock beside it.
const app = readFileSync('src/App.tsx', 'utf8');
const planner = readFileSync('src/components/RoomPlanner.tsx', 'utf8');
for (const [name, src] of [['App', app], ['RoomPlanner', planner]]) {
  assert.ok(src.includes('<Scene3D') && src.includes('<Free3DClock'), `${name} counts its 3D time`);
}
assert.match(app, /active=\{[^}]*!inCompetitionHome\}/, 'the competition home is not limited');
const clock = readFileSync('src/components/Free3DClock.tsx', 'utf8');
assert.ok(clock.includes('!isPro && free3DLimited()'), 'Pro is never limited');
// The wall reports as 3d_exit, a name the events server already accepts.
assert.ok(clock.includes("openUpsell(null, '3d_exit')"));
const modal = readFileSync('src/components/ProUpsellModal.tsx', 'utf8');
assert.ok(modal.includes('limited3D ? FREE_LINE_WEB : FREE_LINE'), 'the web wall does not promise free 3D');
console.log('free3d: PASS');
