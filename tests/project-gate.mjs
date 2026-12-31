// Free-project gate: bundled samples don't count toward the one free project,
// and a user's own 2nd project is still what hits the Pro wall.
//
//   node tests/project-gate.mjs
import { writeFileSync, mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { removeAtExit } from './temp-dir.mjs';
import { build } from 'esbuild';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const rootImport = root.replaceAll('\\', '/');
const dir = mkdtempSync(join(tmpdir(), 'hdgate-'));
removeAtExit(dir);
const entry = join(root, '.gate-entry.tmp.ts');
writeFileSync(entry, `export * from '${rootImport}/src/lib/projects.ts';
export * from '${rootImport}/src/lib/sampleContent.ts';`);
const out = join(dir, 'bundle.mjs');

// projects.ts touches localStorage at import time.
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { store.set(k, String(v)); },
  removeItem: (k) => { store.delete(k); },
  key: (i) => [...store.keys()][i] ?? null,
  get length() { return store.size; },
};
globalThis.window = { dispatchEvent() {} };
globalThis.CustomEvent = class { constructor(t) { this.type = t; } };

let mod;
try {
  await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: out });
  mod = await import(pathToFileURL(out).href);
} finally {
  rmSync(entry, { force: true });
}
const { soleOwnProjectId, nextProjectNeedsPro, createProject, countOwnProjects, listProjects, deleteProject, noteSampleSave, isSample, sampleContentKey } = mod;

let fails = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : ` — ${detail}`}`);
  if (!ok) fails++;
};

check('fresh install has no own projects', countOwnProjects() === 0);
check('zero own projects: no sole own project', soleOwnProjectId() === null);
createProject('Studio flat', { sample: true });
createProject('Family house', { sample: true });
check('opened samples are listed but not counted', listProjects().length === 2 && countOwnProjects() === 0);
// The gate in ProjectsScreen is `countOwnProjects() >= 1 && !isPro`.
check('a sample never trips the wall (first own project is free)', !(countOwnProjects() >= 1));
check('import with 0 own projects opens straight away (no Pro wall)', nextProjectNeedsPro() === false);
const own = createProject('My home');
check('first own project is counted', countOwnProjects() === 1);
check('one own project beside samples: soleOwnProjectId is its id', soleOwnProjectId() === own);
const second = createProject('Lapsed Pro second');
check('two own projects: no sole own project (no replace offered)', soleOwnProjectId() === null);
deleteProject(second);
check('back to one own project: its id again', soleOwnProjectId() === own);
check('import with 1 own project opens the Pro wall', nextProjectNeedsPro() === true);
check('the user\'s 2nd own project hits the wall', countOwnProjects() >= 1);
check('samples still do not count beside an own project', listProjects().length === 3 && countOwnProjects() === 1);
deleteProject(own);
check('deleting the own project frees the slot', countOwnProjects() === 0);
const samples = listProjects();
deleteProject(samples[0].id);
check('deleting a sample keeps the count right', countOwnProjects() === 0 && listProjects().length === 1);
check('sample id set is pruned on delete', JSON.parse(store.get('homedesigner.projects.samples.v1')).length === 1);

// Decision 22 Nov: a sample's first saved edit makes it the user's own project.
const sample = createProject('Loft', { sample: true });
const before = countOwnProjects();
check('opening a sample: the first save records it, nothing counted', noteSampleSave(sample, 'A') === false && countOwnProjects() === before);
check('re-saving the unchanged sample does not claim it', noteSampleSave(sample, 'A') === false && isSample(sample));
check('the first edit claims it', noteSampleSave(sample, 'B') === true && !isSample(sample) && countOwnProjects() === before + 1);
check('later saves of a claimed project do nothing', noteSampleSave(sample, 'C') === false && countOwnProjects() === before + 1);

// Looking at another floor is not an edit: the mirror changes, the key does not.
const ground = { walls: [{ id: 'w1' }], rooms: [], furniture: [], openings: [] };
const upper = { walls: [{ id: 'w2' }], rooms: [{ id: 'r2' }], furniture: [], openings: [] };
const floors = [{ id: 'g' }, { id: 'u' }];
const onGround = { ...ground, floors, floorGeom: { g: ground, u: upper }, activeFloorId: 'g' };
const onUpper = { ...upper, floors, floorGeom: { g: ground, u: upper }, activeFloorId: 'u' };
check('switching floors keeps the content key', sampleContentKey(onGround) === sampleContentKey(onUpper));
const moved = { ...onUpper, walls: [{ id: 'w2', x: 5 }] };
check('an edit on the floor on screen changes it', sampleContentKey(moved) !== sampleContentKey(onUpper));
const stale = { ...ground, floors, floorGeom: { g: { ...ground, walls: [] }, u: upper }, activeFloorId: 'g' };
check('the mirror wins over a stale stored copy of the same floor', sampleContentKey(stale) === sampleContentKey(onGround));
const gone = createProject('Gone', { sample: true });
noteSampleSave(gone, 'A');
deleteProject(gone);
check('deleting an unclaimed sample drops its recorded key', !(gone in JSON.parse(store.get('homedesigner.projects.sampleBase.v1') ?? '{}')));

const src = readFileSync(join(root, 'src/components/ProjectsScreen.tsx'), 'utf8');
check('openSample no longer calls requirePro', !/projects:sample'\)/.test(src) && !/openSample[\s\S]{0,300}requirePro/.test(src));
const importStart = src.slice(src.indexOf('const beginImport = '), src.indexOf('// Every way to start a project of your own'));
const importGate = importStart.indexOf("if (extra && !mayTryImport() && !requirePro('projects', 'projects:import')) return;");
check('an import is gated like New, before its project is made, except where it can be held (lib/keepPlan.ts)',
  importGate > 0 && importGate < importStart.indexOf("projects.createProject('Imported plan')") && importStart.includes('const extra = projects.nextProjectNeedsPro()'));
check('one that cannot be held after all does not stay', /if \(extra && mayTryImport\(\) && !holdExtraImport\(\)\) \{[^}]*deleteProject\(id\);[^}]*requirePro\('projects', 'projects:import'\)/.test(importStart));
{ const arrive = src.slice(src.indexOf("searchParams.get('start') !== 'import'"), src.indexOf("searchParams.get('start') !== 'import'") + 900);
  check('?start=import opens the import, never the chooser with its PRO tags', arrive.includes('importNow.current(') && !arrive.includes('setStartOpen')); }
{ const home = readFileSync(join(root, 'site/index.html'), 'utf8'), handoff = readFileSync(join(root, 'src/lib/planHandoff.ts'), 'utf8');
  const [, db, store, key] = handoff.match(/DB = '([^']+)';\s*const STORE = '([^']+)';\s*const KEY = '([^']+)'/);
  check("the homepage's upload box and the app name the waiting file alike", home.includes(`indexedDB.open('${db}', 1)`) && home.includes(`createObjectStore('${store}')`) && home.includes(`Date.now() }, '${key}')`) && home.includes("'&file=1' : '&file=0'") && home.includes('start=import&amp;utm_source=website&amp;utm_campaign=home-upload')); }
check('new project is gated on the own-project count (lib/keepPlan.ts drawingNeedsPro)', /drawingNeedsPro\(\) && !requirePro\('projects', 'projects:new', replaceExit\('projects:new', 'Untitled home', \(\) => then\?\.\(\)\)\)\)/.test(src));
// Part 59: the replace exit is offered only for one own project and never creates one.
const exit = src.slice(src.indexOf('const replaceExit = '), src.indexOf('const newProject = '));
check('the replace exit is offered only when soleOwnProjectId() is non-null', /const id = projects\.soleOwnProjectId\(\);\s*if \(!id\) return undefined;/.test(exit));
check('the replace exit never creates a project', !exit.includes('createProject'));
check('the replace exit sends replace:<wall> once, after the replace', exit.split('trackProWallReplace(').length === 2
  && exit.indexOf('trackProWallReplace(') > exit.indexOf('replaceSoleProject(id, name)'));

rmSync(dir, { recursive: true, force: true });
if (fails) { console.error(`\n${fails} check(s) failed`); process.exit(1); }
console.log('\nall project-gate checks passed');
