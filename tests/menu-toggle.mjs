// Menu buttons (Render image, View, Lighting): one tap delivered twice must not
// open and close the menu, however late the duplicate arrives; a real second
// tap or key still closes it (EXEC cycle 684; smoke.mjs:928 went red twice on
// 13 Dec when the duplicate came later than 1.23.0's 400 ms window).
//
//   node tests/menu-toggle.mjs
import { removeAtExit } from './temp-dir.mjs';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'hdmenutoggle-'));
removeAtExit(dir);
const out = join(dir, 'b.mjs');
await build({ entryPoints: [join(root, 'src/lib/outsidePress.ts')], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error' });
const { guardedToggle, newToggleGuard, notePress, isActivationKey, isCloseKey } = await import(pathToFileURL(out).href);

let n = 0;
const check = (ok, name) => { assert.ok(ok, name); n++; };

// A tiny button: press = pointerdown (or Enter/Space), then the click.
const button = () => {
  const g = newToggleGuard();
  let open = false;
  return {
    tap() { notePress(g); open = guardedToggle(open, g); },        // a real tap: press, then click
    duplicateClick() { open = guardedToggle(open, g); },            // the same tap's click delivered again
    key(k) { if (isActivationKey(k)) notePress(g); open = guardedToggle(open, g); },
    outside() { open = false; },                                    // useOutsidePress closes on pointerdown outside
    get open() { return open; },
  };
};

const b = button();
b.tap(); check(b.open, 'a tap opens the menu');
b.duplicateClick(); check(b.open, 'its duplicated click right away leaves it open');
for (let i = 0; i < 3; i++) b.duplicateClick();
check(b.open, 'more duplicates, however late (no clock is read), leave it open');
b.tap(); check(!b.open, 'a real second tap closes it');
b.tap(); check(b.open, 'and a third opens it again');
b.duplicateClick(); check(b.open, '...with its own duplicate ignored again');
b.outside(); check(!b.open, 'a press outside closes it');
b.duplicateClick(); check(b.open, 'a click while closed opens it, as a click should');

const k = button();
k.key('Enter'); check(k.open, 'Enter opens');
k.key(' '); check(!k.open, 'Space closes (keyboard users can still close the menu)');
check(!isActivationKey('Tab') && !isActivationKey('a'), 'other keys are not presses');

// 1.23.5: Escape closes an open menu (screen readers' clicks carry no press).
check(isCloseKey('Escape') && isCloseKey('Esc') && !isCloseKey('Enter') && !isCloseKey(' '), 'Escape closes; Enter and Space do not');
const hook = readFileSync(join(root, 'src/lib/outsidePress.ts'), 'utf8');
check(/addEventListener\('keydown', onKey\)/.test(hook) && /removeEventListener\('keydown', onKey\)/.test(hook) && /isCloseKey\(e\.key\)\) closeRef\.current\(\)/.test(hook),
  'useOutsidePress closes on Escape and removes its key listener (all three menus use it)');

// No timer is left in the guard, and all three menu buttons press-and-toggle through it.
const src = readFileSync(join(root, 'src/lib/outsidePress.ts'), 'utf8');
check(!/performance\.now|Date\.now|REOPEN_GUARD_MS/.test(src), 'the guard reads no clock');
const app = readFileSync(join(root, 'src/App.tsx'), 'utf8');
for (const g of ['renderMenuGuard', 'lightingGuard', 'viewGuard']) {
  check(app.includes(`onPointerDown={() => notePress(${g}.current)}`) && app.includes(`guardedToggle(`) && app.includes(`${g}.current))}`),
    `${g}: the button notes its own press and toggles through the guard`);
}
console.log(`MENU TOGGLE: all green (${n} checks)`);
