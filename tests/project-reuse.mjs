// EXEC cycle 662: a new start (Import a 2D plan, Start from scratch, Start with
// a room) reuses an own project that is still empty instead of creating a
// second one. Closing the import dialog before a file is chosen leaves an empty
// "Imported plan"; a retry must not meet the "Start a second design" Pro wall
// for it, while a project with real work in it still does. Bundles the real
// projects lib, the reuse helper and the design store with a fake localStorage.
//
//   node tests/project-reuse.mjs
import { build } from 'esbuild';
import { removeAtExit } from './temp-dir.mjs';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd().replaceAll('\\', '/');
const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
  key: (i) => [...mem.keys()][i] ?? null,
  get length() { return mem.size; },
  clear: () => mem.clear(),
};
globalThis.window = { dispatchEvent() {}, addEventListener() {}, removeEventListener() {} };
globalThis.document = { addEventListener() {}, visibilityState: 'visible' };
globalThis.CustomEvent = class { constructor(t) { this.type = t; } };

const dir = mkdtempSync(join(tmpdir(), 'hdreuse-'));
removeAtExit(dir);
const entry = join(dir, 'entry.ts');
const outfile = join(dir, 'bundle.mjs');
writeFileSync(entry, `export * as projects from '${root}/src/lib/projects.ts';
export { reuseEmptyProject } from '${root}/src/lib/projectReplace.ts';
export { useDesign } from '${root}/src/store/designStore.ts';`);

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : ` -- ${detail}`}`);
  if (!ok) failures++;
};
const settle = () => new Promise((r) => setTimeout(r, 750)); // the store's autosave debounce is 600 ms

try {
  await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent', define: { 'import.meta.env': '{}' } });
  const { projects, reuseEmptyProject, useDesign } = await import(pathToFileURL(outfile).href);
  const design = () => useDesign.getState();

  // The free import tap exactly as ProjectsScreen's '__import' runs it: reuse an
  // empty own project, else the gate (a wall when a second project needs Pro),
  // else a new "Imported plan". Returns what the user met.
  const importTap = () => {
    if (reuseEmptyProject('Imported plan', { underlayOk: true })) return 'reused';
    if (projects.nextProjectNeedsPro()) return 'wall';
    projects.createProject('Imported plan');
    design().newProject();
    design().setProjectName('Imported plan');
    return 'created';
  };

  // A showcase home opened first (a sample: free, not counted).
  const sample = projects.createProject('Courtyard home', { sample: true });
  design().newProject();
  design().addStarterRoom();
  await settle();

  check('first import tap creates the free project', importTap() === 'created' && projects.countOwnProjects() === 1);
  const first = projects.getActiveId();
  await settle();
  // The user closes the import dialog without choosing a file: nothing is drawn.
  check('closing the dialog leaves an empty own project', projects.isEmptyDesign(projects.readProject(first)));

  check('import again after closing the dialog: no Pro wall, the empty project is reused', importTap() === 'reused');
  check('reuse keeps one own project and creates none', projects.countOwnProjects() === 1 && projects.listProjects().length === 2);
  check('the reused project is the active one, named Imported plan',
    projects.getActiveId() === first && design().projectName === 'Imported plan'
    && projects.listProjects().find((p) => p.id === first)?.name === 'Imported plan');
  check('the sample is untouched', !projects.isEmptyDesign(projects.readProject(sample)));

  // An import that lands puts work in the project; the next start is a real second project.
  design().addStarterRoom();
  await settle();
  check('a filled project still meets the Pro wall', importTap() === 'wall' && projects.countOwnProjects() === 1);

  // An edit still waiting for its autosave counts as work: never reused, so it can't be lost.
  const fresh = projects.createProject('Untitled home'); // e.g. a Pro account's second start
  design().newProject();
  await settle();
  design().addStarterRoom(); // not saved yet (600 ms debounce)
  check('an unsaved edit in the active project blocks reuse', reuseEmptyProject('Imported plan') === false);
  await settle();
  check('...and the edit is kept', !projects.isEmptyDesign(projects.readProject(fresh)));

  // Only the active project, and only one created on this device this session.
  const other = projects.createProject('Imported plan');
  design().newProject();
  await settle();
  projects.setActiveId(sample);
  check('an empty project that is not the active one is not reused', reuseEmptyProject('Untitled home') === false && projects.getActiveId() === sample);
  projects.setActiveId(other);
  check('the active empty project created this session is reused', reuseEmptyProject('Untitled home') === true && projects.getActiveId() === other);
  // A project that arrived by sync (not created here) is never reused, even if empty here.
  const synced = 'synced-from-another-device';
  localStorage.setItem('homedesigner.projects.index.v1', JSON.stringify([{ id: synced, name: 'Kitchen', updatedAt: 1 }, ...projects.listProjects()]));
  projects.setActiveId(synced);
  check('an empty synced project is not reused (its newer copy may still be on the way)', reuseEmptyProject('Imported plan') === false);

  // 1.22.97: an app restart (Android can kill the app while the file picker is open)
  // must not lose the empty project. A fresh copy of the modules is a fresh launch;
  // localStorage carries over, as on the phone.
  const left = projects.createProject('Imported plan');
  design().newProject();
  await settle();
  const relaunch = await import(pathToFileURL(outfile).href + '?relaunch');
  check('after a restart, the empty project this device created is still reused (no Pro wall)',
    relaunch.reuseEmptyProject('Imported plan') === true && relaunch.projects.getActiveId() === left);
  relaunch.projects.setActiveId(synced);
  check('after a restart, a synced project is still never reused', relaunch.reuseEmptyProject('Imported plan') === false);

  // 1.23.3: picking a file puts the plan image in at once (ImportDialog), before
  // tracing ends. Leaving then left an underlay-only project, and the retried
  // import met the Pro wall (two web installs, 12 Dec). An import retry reuses it;
  // Start from scratch / with a room never do (they would keep someone's image).
  const half = projects.createProject('Imported plan');
  design().newProject();
  design().setBackground({ src: 'data:image/png;base64,AA==', imgWidth: 10, imgHeight: 10, x: 0, y: 0, scale: 1, rotation: 0, opacity: 0.5 });
  await settle();
  check('a new start does not reuse a project holding a plan image', reuseEmptyProject('Untitled home') === false && projects.getActiveId() === half);
  check('an import retry reuses a project holding only an unfinished import image (no Pro wall)', importTap() === 'reused' && projects.getActiveId() === half);
  check('...and starts it clean (the old image is gone)', !design().background);
  design().setBackground({ src: 'data:image/png;base64,AA==', imgWidth: 10, imgHeight: 10, x: 0, y: 0, scale: 1, rotation: 0, opacity: 0.5 });
  projects.renameProject(half, 'Our flat');
  await settle();
  check('an image-only project the user renamed is theirs: the import retry meets the wall', importTap() === 'wall' && !!design().background);
  projects.renameProject(half, 'Imported plan');
  check('...under the import name it is reused again', importTap() === 'reused');
  // Cycle 694: before 1.23.8 the import's first autosave renamed the card to the
  // store default 'Untitled home', so a file picked, the dialog closed and Import
  // tapped again met the wall (6 web installs, 13-14 Dec). That name is a default
  // too: the unfinished import must not use up the free project.
  design().setBackground({ src: 'data:image/png;base64,AA==', imgWidth: 10, imgHeight: 10, x: 0, y: 0, scale: 1, rotation: 0, opacity: 0.5 });
  design().setProjectName('Untitled home'); // what builds before 1.23.8 left in the store
  projects.renameProject(half, 'Untitled home');
  await settle();
  check('(setup) the card and the stored plan are Untitled home with only an image', projects.listProjects().find((p) => p.id === half)?.name === 'Untitled home' && !!projects.readProject(half)?.background);
  check('an unfinished import whose card autosaved as Untitled home is reused (no Pro wall)', importTap() === 'reused' && projects.getActiveId() === half && !design().background);
  check('...and the import keeps its own name in the store, so autosave cannot rename it', design().projectName === 'Imported plan');
  design().setBackground({ src: 'data:image/png;base64,AA==', imgWidth: 10, imgHeight: 10, x: 0, y: 0, scale: 1, rotation: 0, opacity: 0.5 });
  design().importWalls([{ id: 'w1', a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, thickness: 10, height: 250 }], true, []);
  await settle();
  check('an image with walls traced on it is real work: the import retry meets the wall', importTap() === 'wall' && design().walls.length === 1);

  // What counts as content.
  check('an underlay alone counts as empty only for an import retry', projects.isEmptyDesign({ walls: [], rooms: [], furniture: [], openings: [], background: { src: 'x' }, floorGeom: {} }, { underlayOk: true }));
  check('null (never saved) is empty', projects.isEmptyDesign(null));
  check('an array or other odd shape is not empty (never overwritten)', !projects.isEmptyDesign([]) && !projects.isEmptyDesign('x'));
  check('an underlay alone is content', !projects.isEmptyDesign({ walls: [], rooms: [], furniture: [], openings: [], background: { src: 'x' }, floorGeom: {} }));
  check('furniture on an upper floor is content', !projects.isEmptyDesign({ walls: [], rooms: [], furniture: [], openings: [], background: null,
    floorGeom: { a: { walls: [], rooms: [], furniture: [], openings: [], background: null }, b: { walls: [], rooms: [], furniture: [{}], openings: [], background: null } } }));
} finally {
  rmSync(dir, { recursive: true, force: true });
}

// The screen calls the reuse before the gate, for import and for the New ways.
{
  const screen = readFileSync(new URL('../src/components/ProjectsScreen.tsx', import.meta.url), 'utf8');
  const imp = screen.indexOf("reuseEmptyProject('Imported plan', { underlayOk: true })");
  check('import tries the reuse before the projects:import wall', imp > 0 && imp < screen.indexOf("requirePro('projects', 'projects:import'"));
  const created = screen.indexOf("projects.createProject('Imported plan');");
  check('a new import sets the store name after newProject (autosave keeps "Imported plan")',
    created > 0 && screen.indexOf("setProjectName('Imported plan')", created) > screen.indexOf('newProjectAction();', created));
  const blank = screen.indexOf("reuseEmptyProject('Untitled home')");
  check('Start from scratch / with a room try the reuse before the projects:new wall', blank > 0 && blank < screen.indexOf("requirePro('projects', 'projects:new'"));
}
if (failures) { console.error(`\n${failures} check(s) failed`); process.exit(1); }
console.log('\nall project-reuse checks passed');
process.exit(0);
