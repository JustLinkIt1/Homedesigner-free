// stallTolerantTimeout: a frozen page does not use up the catalog's network timeout (1.22.65).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const src = ts.transpileModule(readFileSync('src/lib/stallTimeout.ts', 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText;
const { stallTolerantTimeout } = await import('data:text/javascript,' + encodeURIComponent(src));
const freeze = (ms) => { const end = Date.now() + ms; while (Date.now() < end) { /* the page is busy compiling */ } };
const after = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0; const ok = (v, label) => { assert.ok(v, label); n++; };

// 1. Nothing frozen: fires on time.
{ const t0 = Date.now(); let at = null; stallTolerantTimeout(300, () => { at = Date.now() - t0; }, { lateMs: 100 }); await after(600); ok(at !== null && at >= 290 && at < 500, `fires on time when nothing is frozen (${at} ms)`); }
// 2. Frozen past the deadline: not fired at the first chance, re-armed, fires one full wait after the freeze.
{ const t0 = Date.now(); let at = null; stallTolerantTimeout(300, () => { at = Date.now() - t0; }, { lateMs: 100 }); freeze(700); await after(50);
  ok(at === null, 'a timer that was due during a freeze does not fire on the frozen time');
  await after(500); ok(at !== null && at >= 950, `it fires one full wait after the freeze ended (${at} ms)`); }
// 3. A reply that lands during the freeze wins: cancel before the re-armed timer.
{ let fired = false; const cancel = stallTolerantTimeout(300, () => { fired = true; }, { lateMs: 100 }); freeze(700); await after(10); cancel(); await after(500); ok(!fired, 'a reply handled right after the freeze cancels it'); }
// 4. The cap still ends it: repeated freezes cannot extend past capMs.
{ const t0 = Date.now(); let at = null; stallTolerantTimeout(200, () => { at = Date.now() - t0; }, { lateMs: 50, capMs: 600 }); freeze(400); await after(20); freeze(400); await after(400);
  ok(at !== null && at < 1400, `the total wait is capped (${at} ms)`); }
// 5. Cancel before it is due: never fires.
{ let fired = false; const cancel = stallTolerantTimeout(200, () => { fired = true; }); cancel(); await after(400); ok(!fired, 'cancel stops it'); }
console.log(`STALL TIMEOUT: ${n} checks passed`);
