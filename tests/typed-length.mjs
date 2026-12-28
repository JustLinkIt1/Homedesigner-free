// 1.22.60: typed wall length without a hardware keyboard, and Measure that
// reads a distance before it offers to rescale anything.
//
// lib/typedLength.ts is pure, so it is bundled with esbuild and run in plain
// Node (same approach as tests/geometry.mjs). The wiring in Canvas2D / App is
// checked at source level: both input paths must go through the one commit,
// and the second Measure tap must land on the result card, not calibration.
//
//   node tests/typed-length.mjs
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { removeAtExit } from './temp-dir.mjs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = process.cwd();
const sourceRoot = root.replaceAll('\\', '/');
const dir = mkdtempSync(join(tmpdir(), 'hdtyped-'));
removeAtExit(dir);
const entry = join(root, '.typed-length-entry.tmp.ts');
writeFileSync(entry, `export * from '${sourceRoot}/src/lib/typedLength.ts';\n`);
const out = join(dir, 'bundle.mjs');
try {
  await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'silent' });
} finally {
  rmSync(entry, { force: true });
}
const {
  parseTypedLength, typedLengthDirection, typedLengthPoint, resolveTypedLength, TYPED_DIR_MIN_CM,
  measureReducer, MEASURE_IDLE,
} = await import(pathToFileURL(out).href);

let fails = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : ` — ${detail}`}`);
  if (!ok) fails++;
};
const near = (a, b, tol = 1e-6) => Math.abs(a - b) <= tol;
const nearPt = (p, q, tol = 1e-6) => !!p && !!q && near(p.x, q.x, tol) && near(p.y, q.y, tol);
const P = (x, y) => ({ x, y });
const fmt = (p) => JSON.stringify(p);

// ---- parsing --------------------------------------------------------------
check('parse: metres to cm', parseTypedLength('4.5', 'metric') === 450);
check('parse: feet to cm', near(parseTypedLength('10', 'imperial'), 304.8));
check('parse: decimal comma from a soft keyboard', parseTypedLength('2,5', 'metric') === 250);
check('parse: surrounding spaces ignored', parseTypedLength(' 3 ', 'metric') === 300);
for (const bad of ['', '0', '-2', 'abc', '.', '0.0', ' ']) {
  check(`parse: ${JSON.stringify(bad)} is not a length`, parseTypedLength(bad, 'metric') === null);
}

// ---- direction rule -------------------------------------------------------
const last = P(100, 100);
// 1. a cursor more than 1 cm away wins, as the keyboard path always did
check('dir: toward the cursor when it is > 1 cm away',
  nearPt(typedLengthDirection({ last, before: P(0, 100), target: P(100, 400), lock: '45' }), P(0, 1)));
check('dir: cursor direction is used as given (snaps already applied upstream)',
  nearPt(typedLengthDirection({ last, before: null, target: P(103, 104), lock: '90' }), P(0.6, 0.8)));
// 2. cursor on (or within 1 cm of) the last point: continue the previous segment
check('dir: cursor on the last point falls back to the previous segment',
  nearPt(typedLengthDirection({ last, before: P(100, 0), target: P(100, 100), lock: '45' }), P(0, 1)));
check(`dir: cursor ${TYPED_DIR_MIN_CM} cm away still counts as "on the point"`,
  nearPt(typedLengthDirection({ last, before: P(0, 100), target: P(100, 101), lock: '45' }), P(1, 0)));
check('dir: no cursor at all (touch) continues the previous segment',
  nearPt(typedLengthDirection({ last, before: P(0, 100), target: null, lock: '45' }), P(1, 0)));
{
  // A 30 degree previous segment: '45' keeps it (outside the 12 degree window),
  // '90' straightens it onto the nearest axis, 'off' leaves it.
  const a = (30 * Math.PI) / 180;
  const before = P(last.x - Math.cos(a) * 200, last.y - Math.sin(a) * 200);
  const d45 = typedLengthDirection({ last, before, target: null, lock: '45' });
  const d90 = typedLengthDirection({ last, before, target: null, lock: '90' });
  const dOff = typedLengthDirection({ last, before, target: null, lock: 'off' });
  check('dir: previous segment at 30 deg kept under the 45 lock', nearPt(d45, P(Math.cos(a), Math.sin(a))), fmt(d45));
  check('dir: previous segment at 30 deg locked to the axis under the 90 lock', nearPt(d90, P(1, 0)), fmt(d90));
  check('dir: previous segment at 30 deg untouched with the lock off', nearPt(dOff, P(Math.cos(a), Math.sin(a))), fmt(dOff));
  // 40 degrees is within 12 of 45: the 45 lock pulls it onto the diagonal.
  const b = (40 * Math.PI) / 180;
  const before40 = P(last.x - Math.cos(b) * 200, last.y - Math.sin(b) * 200);
  const d = typedLengthDirection({ last, before: before40, target: null, lock: '45' });
  check('dir: previous segment at 40 deg snapped to 45 under the 45 lock', nearPt(d, P(Math.SQRT1_2, Math.SQRT1_2)), fmt(d));
}
// 3. nothing to go on: +x
check('dir: first segment with no cursor runs along +x',
  nearPt(typedLengthDirection({ last, before: null, target: null, lock: '45' }), P(1, 0)));
check('dir: degenerate previous segment and cursor on the point runs along +x',
  nearPt(typedLengthDirection({ last, before: P(100, 100.5), target: P(100.2, 100), lock: '90' }), P(1, 0)));
for (const lock of ['off', '45', '90']) {
  const d = typedLengthDirection({ last, before: P(37, 12), target: P(260, -80), lock });
  check(`dir: always a unit vector (${lock})`, near(Math.hypot(d.x, d.y), 1));
}

// ---- the shared commit ----------------------------------------------------
check('point: lenCm along the direction', nearPt(typedLengthPoint(P(10, 20), P(0, -1), 250), P(10, -230)));
{
  const draft = [P(0, 0), P(400, 0)];
  // Keyboard path, unchanged: toward the cursor, at the typed distance.
  check('commit: keyboard path places toward the cursor',
    nearPt(resolveTypedLength({ raw: '3', units: 'metric', draft, target: P(400, 50), lock: '45' }), P(400, 300)));
  check('commit: feet',
    nearPt(resolveTypedLength({ raw: '10', units: 'imperial', draft, target: P(400, 50), lock: '45' }), P(400, 304.8)));
  // Touch path, finger lifted on the last point: continue straight on.
  check('commit: touch with the pointer on the last point continues the wall',
    nearPt(resolveTypedLength({ raw: '2.5', units: 'metric', draft, target: P(400, 0), lock: '45' }), P(650, 0)));
  check('commit: first segment with no pointer goes +x',
    nearPt(resolveTypedLength({ raw: '1', units: 'metric', draft: [P(5, 5)], target: null, lock: '90' }), P(105, 5)));
  check('commit: invalid text places nothing',
    resolveTypedLength({ raw: 'x', units: 'metric', draft, target: P(400, 50), lock: '45' }) === null);
  check('commit: zero places nothing',
    resolveTypedLength({ raw: '0', units: 'metric', draft, target: P(400, 50), lock: '45' }) === null);
  check('commit: negative places nothing',
    resolveTypedLength({ raw: '-1', units: 'metric', draft, target: P(400, 50), lock: '45' }) === null);
  check('commit: empty draft places nothing',
    resolveTypedLength({ raw: '3', units: 'metric', draft: [], target: P(400, 50), lock: '45' }) === null);
}

// ---- measure flow ---------------------------------------------------------
{
  const A = P(0, 0);
  const B = P(300, 0);
  let st = MEASURE_IDLE;
  check('measure: starts idle', st.phase === 'idle' && st.a === null && st.seg === null);
  st = measureReducer(st, { type: 'tap', p: A });
  check('measure: first tap holds A', st.phase === 'placing' && nearPt(st.a, A) && st.seg === null);
  st = measureReducer(st, { type: 'tap', p: B });
  check('measure: second tap shows the RESULT, not calibration',
    st.phase === 'result' && st.a === null && nearPt(st.seg?.a, A) && nearPt(st.seg?.b, B), fmt(st));
  const result = st;
  st = measureReducer(result, { type: 'setScale' });
  check('measure: Set scale opens calibration on the same segment',
    st.phase === 'calibrate' && st.seg === result.seg, fmt(st));
  check('measure: Dismiss from calibration clears', measureReducer(st, { type: 'dismiss' }) === MEASURE_IDLE);
  check('measure: Dismiss from the result clears', measureReducer(result, { type: 'dismiss' }) === MEASURE_IDLE);
  check('measure: reset (tool change / Esc) clears', measureReducer(result, { type: 'reset' }) === MEASURE_IDLE);
  const again = measureReducer(result, { type: 'tap', p: P(9, 9) });
  check('measure: a tap with the result open starts a new measurement',
    again.phase === 'placing' && nearPt(again.a, P(9, 9)) && again.seg === null);
  check('measure: Set scale does nothing without a result',
    measureReducer(MEASURE_IDLE, { type: 'setScale' }) === MEASURE_IDLE
    && measureReducer({ phase: 'placing', a: A, seg: null }, { type: 'setScale' }).phase === 'placing');
}

// ---- wiring (source level) ------------------------------------------------
const canvas = readFileSync(join(root, 'src', 'components', 'Editor2D', 'Canvas2D.tsx'), 'utf8');
const app = readFileSync(join(root, 'src', 'App.tsx'), 'utf8');
check('wiring: keyboard Enter commits through commitTypedLength(lengthInput)',
  /chaining && lengthInput\)\s*\{\s*\/\/[^\n]*\n\s*commitTypedLength\(lengthInput\);\s*setLengthInput\(''\);/.test(canvas));
check('wiring: touch field commits through the same commitTypedLength',
  /commitTypedLength\(lengthEntry\)/.test(canvas));
check('wiring: commitTypedLength goes through resolveTypedLength with the wall angle lock',
  /resolveTypedLength\(\{ raw, units, draft, target, lock: wallAngleLock \}\)/.test(canvas));
check('wiring: Length field is a decimal text input', /type="text"\s+inputMode="decimal"/.test(canvas));
check('wiring: measure taps go through the reducer', /dispatchMeasure\(\{ type: 'tap', p: snapped \}\)/.test(canvas));
check('wiring: calibration card only in the calibrate phase',
  /measureSeg && measure\.phase === 'calibrate' && \(\s*\r?\n\s*<div className="measure-card">/.test(canvas));
check('wiring: result card offers Set scale and Dismiss',
  /measure\.phase === 'result'[\s\S]{0,600}tr\('Set scale'\)[\s\S]{0,200}tr\('Dismiss'\)/.test(canvas));
check('wiring: tip bubble still hidden while a measure card is open',
  /const on = tool === 'measure' && \(!!measureSeg \|\| !!scaleCheck\);\s*useDraw\.getState\(\)\.setCalibrating\(on\);/.test(canvas));
check('wiring: plain Measure hint is the tap / click pair',
  app.includes("t('Measure tool: tap two points to read a distance')")
  && app.includes("t('Measure tool: click two points to read a distance')"));
check('wiring: Measure toolbar tooltip is "Measure distance"',
  app.includes("data-tip={t('Measure distance')}") && !app.includes("t('Measure a wall to scale the drawing')"));

console.log(fails ? `\nTYPED LENGTH: ${fails} FAILED` : '\nTYPED LENGTH: all green');
rmSync(dir, { recursive: true, force: true });
process.exit(fails ? 1 : 0);
