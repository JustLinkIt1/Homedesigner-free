// Part 59 (EXEC cycle 603): the free "Replace my current project" exit on the
// projects:new / projects:import Pro walls empties the user's one own project
// in place. Bundles the real projects lib and design store with a fake
// localStorage and checks the stored project afterwards: new content, new name,
// no old thumbnail, no extra project, and a queued autosave of the old plan
// never lands on top.
//
//   node tests/project-replace.mjs
import { build } from 'esbuild';
import { removeAtExit } from './temp-dir.mjs';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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

const dir = mkdtempSync(join(tmpdir(), 'hdreplace-'));
removeAtExit(dir);
const entry = join(dir, 'entry.ts');
const outfile = join(dir, 'bundle.mjs');
writeFileSync(entry, `export * as projects from '${root}/src/lib/projects.ts';
export { replaceSoleProject } from '${root}/src/lib/projectReplace.ts';
export { useDesign } from '${root}/src/store/designStore.ts';`);

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : ` -- ${detail}`}`);
  if (!ok) failures++;
};
const settle = () => new Promise((r) => setTimeout(r, 750)); // the store's autosave debounce is 600 ms

try {
  await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent', define: { 'import.meta.env': '{}' } });
  const { projects, replaceSoleProject, useDesign } = await import(pathToFileURL(outfile).href);
  const design = () => useDesign.getState();
  const hasWork = (snap) => Object.values(snap?.floorGeom ?? {}).some((g) => g.walls.length || g.rooms.length || g.furniture.length)
    || (snap?.walls?.length ?? 0) > 0 || (snap?.rooms?.length ?? 0) > 0;

  // A sample and the user's one own project, with a plan and a thumbnail.
  projects.createProject('Studio flat', { sample: true });
  const own = projects.createProject('My home');
  design().newProject();
  design().addStarterRoom();
  design().setProjectName('My home');
  await settle();
  projects.setThumbnail(own, 'data:image/jpeg;base64,OLD');
  check('setup: the own project holds a plan', hasWork(projects.readProject(own)));
  check('setup: it is the sole own project', projects.soleOwnProjectId() === own);
  const listBefore = projects.listProjects().length;

  // Replace for "Start from scratch" (projects:new).
  check('replace returns true for the sole own project', replaceSoleProject(own, 'Untitled home') === true);
  await settle();
  const after = projects.readProject(own);
  const meta = projects.listProjects().find((p) => p.id === own);
  check('the old plan is gone from the project', !hasWork(after), JSON.stringify(after?.walls));
  check('the stored snapshot carries the new name', after?.projectName === 'Untitled home');
  check('the card carries the new name', meta?.name === 'Untitled home');
  check('the old thumbnail is dropped', meta && !('thumbnail' in meta));
  check('no project was created (free count stays at 1)', projects.listProjects().length === listBefore && projects.countOwnProjects() === 1);
  check('the replaced project is the active one', projects.getActiveId() === own);
  check('the editor shows the empty design', design().walls.length === 0 && design().projectName === 'Untitled home');

  // An edit of the old plan still queued (debounce not yet fired) must not be
  // written back over the replacement (projects:import).
  design().addStarterRoom();
  projects.setThumbnail(own, 'data:image/jpeg;base64,OLD2');
  check('replace with a queued autosave of the old plan', replaceSoleProject(own, 'Imported plan') === true);
  await settle();
  const after2 = projects.readProject(own);
  const meta2 = projects.listProjects().find((p) => p.id === own);
  check('the queued old plan is not written back', !hasWork(after2));
  check('import replace: snapshot and card are named Imported plan', after2?.projectName === 'Imported plan' && meta2?.name === 'Imported plan');
  check('import replace: no thumbnail', meta2 && !('thumbnail' in meta2));
  check('import replace: still one own project', projects.countOwnProjects() === 1);

  // The exit refuses when the project is no longer the sole own one.
  const second = projects.createProject('Second');
  check('two own projects: replace refuses and changes nothing', replaceSoleProject(own, 'Untitled home') === false
    && projects.getActiveId() === second && projects.listProjects().length === listBefore + 1);
  check('a project that is gone: replace refuses', replaceSoleProject('nonexistent-id', 'Untitled home') === false);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
// The import wall has no replace exit (EXEC cycle 606: a cancelled import would lose the
// old plan). 1.23.10 put a large delete button on both walls; EXEC took it off again on
// 28 Dec 2026. The new-project wall keeps the small link and the confirm step.
{
  const { readFileSync } = await import('node:fs');
  const screen = readFileSync(new URL('../src/components/ProjectsScreen.tsx', import.meta.url), 'utf8');
  const sheet = readFileSync(new URL('../src/components/ProUpsellModal.tsx', import.meta.url), 'utf8');
  check('the import wall offers no exit', screen.includes("!requirePro('projects', 'projects:import')) return;") && !screen.includes("replaceExit('projects:import'"));
  check('the sheet shows the small link under "Maybe later", not the button',
    sheet.indexOf('className="pro-replace"') > sheet.indexOf("t('Maybe later')") && !sheet.includes('pro-delete'));
  check('the link still asks first and offers to open the project', sheet.includes("t('Delete and start new')") && sheet.includes("t('Open it to save a picture first')"));
  check('both walls are counted, with or without the link',
    sheet.includes("if (projectWall && projects.soleOwnProjectId()) trackProWallDelete('delete_shown', projectWall);"));
  check('a confirmed delete is counted on web and Android (1.23.10)', screen.includes("trackProWallDelete('delete_confirm', from)"));
  check('the new-project wall still offers the replace exit', screen.includes("replaceExit('projects:new'"));
}
if (failures) { console.error(`\n${failures} check(s) failed`); process.exit(1); }
console.log('\nall project-replace checks passed');
process.exit(0);
