// The name plates of rooms on the 2D plan (src/lib/roomLabel.ts), laid out by the real
// Konva text, with a browser that measures a hair wider at the real size than at 100 px.
// Safari does, at about every second zoom: "Room 1" stood on the plan as "R…" (1 Jan 2027).
//
//   node tests/room-label.mjs
import { build } from 'esbuild';
import { removeAtExit } from './temp-dir.mjs';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** How much wider text comes out at its real size than at 100 px. */
let wider = 0;
const ctx = new Proxy({ font: '10px Arial' }, {
  get: (t, k) => (k === 'measureText' ? (text) => {
    const px = Number(/([\d.e+-]+)px/.exec(t.font)[1]);
    const ems = [...text].reduce((w, ch) => w + (/[^\u0000-ӿ…]/.test(ch) ? 1 : ch === ' ' ? 0.28 : /[ilI1.,]/.test(ch) ? 0.3 : /[mwMW]/.test(ch) ? 0.9 : 0.58), 0);
    return { width: ems * px * (px === 100 ? 1 : 1 + wider) };
  } : k in t ? t[k] : () => {}),
  set: (t, k, v) => { t[k] = v; return true; },
});
globalThis.document = { createElement: () => ({ style: {}, getContext: () => ctx }) };
globalThis.window = globalThis; globalThis.addEventListener = () => {};

const root = process.cwd().replaceAll('\\', '/');
const dir = mkdtempSync(join(tmpdir(), 'hdroomlabel-'));
removeAtExit(dir);
const entry = join(dir, 'entry.ts');
writeFileSync(entry, `export { layoutRoomLabel, NAME_LINE_H } from '${root}/src/lib/roomLabel.ts';
export { Text } from '${root}/node_modules/konva/lib/shapes/Text.js';`);
const outfile = join(dir, 'out.mjs');
await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'error', define: { 'import.meta.env': '{}' } });
const { layoutRoomLabel, NAME_LINE_H, Text } = await import(pathToFileURL(outfile));

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : ` -- ${detail}`}`);
  if (!ok) failures++;
};
const room = (w, h) => [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
/** The lines Canvas2D's <Text> shows for a plate, in a text box of this width. */
const lines = (l, width) => new Text({ text: l.nameText, fontSize: l.nameFs, width, height: l.nameH, lineHeight: NAME_LINE_H, fontStyle: 'bold', wrap: 'word', ellipsis: true }).textArr.map((x) => x.text);
const area = (l) => new Text({ text: l.areaText, fontSize: l.areaFs, width: l.boxW, wrap: 'none', ellipsis: true }).textArr.map((x) => x.text).join();

const NAMES = ['Room 1', 'Bath', 'Courtyard', 'Primary Bedroom', 'Kitchen & Dining', 'Wohnzimmer', 'Living Room', '寝室', '主卧室', 'Спальня'];
const ZOOMS = Array.from({ length: 60 }, (_, i) => 0.08 * 1.06 ** i);
const each = (fn) => { for (const name of NAMES) for (const zoom of ZOOMS) for (const w of [180, 400, 1000]) { const l = layoutRoomLabel(room(w, 420), name, zoom, 'metric'); if (l) fn(l, `${name} zoom ${zoom.toFixed(3)} room ${w}`); } };

for (const [what, by] of [['Chrome', 0], ['Safari, a hair wider', 1e-7], ['Chrome on a Mac, Chinese and Japanese names', 0.018]]) {
  wider = by;
  let n = 0, two = 0; const cut = [], out = [];
  each((l, at) => {
    n++; const shown = lines(l, l.boxW); if (shown.length > 1) two++;
    if (shown.join(' ') !== l.nameText) cut.push(`${at}: ${shown.join(' / ')}`);
    if (l.withArea && area(l) !== l.areaText) cut.push(`${at}: ${area(l)}`);
    if (l.boxW > l.plateW) out.push(at);
  });
  check(`${what}: every name is shown in full (${n} plates, ${two} on two lines)`, n > 900 && two > 20 && cut.length === 0, `${cut.length} cut, ${cut[0]}`);
  check(`${what}: the text box stays inside the plate`, out.length === 0, out[0]);
}
{
  wider = 1e-7; const l = layoutRoomLabel(room(600, 90), 'Room 1', 0.4, 'metric');
  check('the fault itself: a box of exactly the measured width cuts "Room 1" to "R…"', lines(l, (l.boxW / 1.03)).join() === 'R…', lines(l, l.boxW / 1.03).join());
}
{
  wider = 0; const moved = [];
  each((l, at) => { const exact = Math.max(l.boxW / 1.03, l.boxW - 6 * (l.nameFs / 13)); if (lines(l, exact + 1e-6).length !== lines(l, l.boxW).length) moved.push(at); });
  check('where the width was right before, the name breaks as it did', moved.length === 0, `${moved.length}: ${moved[0]}`);
}
for (const name of ['ウォークインクローゼット 1', 'マスターベッドルーム 1', '客厅 餐厅']) {
  wider = 0.018; let n = 0; const cut = [];
  for (let w = 34; w < 220; w += 0.25) { const l = layoutRoomLabel(room(w, 90), name, 1, 'metric'); if (!l) continue; n++; const shown = lines(l, l.boxW).join(' '); if (shown !== name) cut.push(`${w}: ${shown}`); }
  check(`${name}: in full at every width, measured 1.8% wider (${n} plates)`, n > 300 && cut.length === 0, `${cut.length}: ${cut[0]}`);
}
for (const by of [0, 1e-7, -1e-7]) {
  wider = by; let n = 0; const wrong = [];
  for (const name of [...NAMES, 'Garden path', 'Sala de estar', 'Kitchen & Dining Room']) for (const zoom of ZOOMS) for (let w = 160; w <= 1000; w += 40) {
    const l = layoutRoomLabel(room(w, 420), name, zoom, 'metric'); if (!l) continue;
    n++; const planned = Math.round(l.nameH / l.nameFs / NAME_LINE_H), drawn = lines(l, l.boxW).length; if (planned !== drawn) wrong.push(`${name} zoom ${zoom.toFixed(3)} room ${w}: ${planned} planned, ${drawn} drawn`);
  }
  check(`the plate has as many lines as the name takes (${n} plates, measured ${by} wider)`, n > 9000 && wrong.length === 0, `${wrong.length}: ${wrong[0]}`);
}
const canvas = readFileSync('src/components/Editor2D/Canvas2D.tsx', 'utf8');
const plates = canvas.slice(canvas.indexOf('{roomLabels.map('), canvas.indexOf('Ghost preview of the object'));
check('the plan draws name and area in that box', plates.split('width={boxW}').length === 3 && plates.split('x={c.x - boxW / 2}').length === 3);
if (failures) { console.log(`\nROOM LABEL: ${failures} failing`); process.exit(1); }
console.log('\nROOM LABEL: all green');
process.exit(0);
