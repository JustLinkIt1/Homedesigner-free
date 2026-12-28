// 1.22.61 (EXEC cycle 481): after a photo import whose scale came from the
// width typed in the import dialog, the second-length check is offered. Not
// for PDF pages or CAD files; 'Not now' clears the offer. Pure UI state
// (src/lib/importScaleCheck.ts), bundled with esbuild and run in Node.
//
//   node tests/import-scale-check.mjs
import { build } from 'esbuild';
import { removeAtExit } from './temp-dir.mjs';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = mkdtempSync(join(tmpdir(), 'hdimportcheck-'));
removeAtExit(dir);
let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : ` -- ${detail}`}`);
  if (!ok) failures++;
};

try {
  const outfile = join(dir, 'importScaleCheck.mjs');
  await build({ entryPoints: ['src/lib/importScaleCheck.ts'], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent' });
  const M = await import(pathToFileURL(outfile).href);
  const S = () => M.useImportScaleCheck.getState();
  const photo = { name: 'plan.jpg', type: 'image/jpeg' };
  const png = { name: 'scan.PNG', type: 'image/png' };
  const pdf = { name: 'plan.pdf', type: 'application/pdf' };
  const pdfNoType = { name: 'Plan.PDF', type: '' };
  const dxf = { name: 'house.dxf', type: '' };

  check('no offer before any import', S().offerFor === null);

  S().noteImport(photo, true, 'data:photo-1');
  check('photo import with a typed width sets the offer', S().offerFor === 'data:photo-1', String(S().offerFor));

  S().clear();
  check("skipping ('Not now') clears the offer", S().offerFor === null);
  S().clear();
  check('clearing twice is harmless', S().offerFor === null);

  S().noteImport(pdf, true, 'data:pdf-1');
  check('PDF import with a typed width does not set the offer', S().offerFor === null, String(S().offerFor));
  S().noteImport(pdfNoType, true, 'data:pdf-2');
  check('PDF known only by its file name does not set the offer', S().offerFor === null);

  S().noteImport(png, true, 'data:photo-2');
  check('a PNG image counts as a photo', S().offerFor === 'data:photo-2');
  S().noteImport(pdf, true, 'data:pdf-3');
  check('a later PDF import withdraws a pending photo offer', S().offerFor === null);

  S().noteImport(photo, false, 'data:photo-3');
  check('photo import with the width left at its placeholder does not set the offer', S().offerFor === null);

  check('DXF / DWG never offer the check', !M.offersImportScaleCheck(dxf, true) && !M.offersImportScaleCheck({ name: 'a.dwg', type: '' }, true));

  // Wiring: the dialog notes both raster exits, the canvas consumes the offer,
  // and nothing reaches saved project data.
  const dlg = readFileSync('src/components/ImportDialog.tsx', 'utf8');
  const canvas = readFileSync('src/components/Editor2D/Canvas2D.tsx', 'utf8');
  const store = readFileSync('src/store/designStore.ts', 'utf8');
  check('ImportDialog notes the import on both raster exits (trace, tracing background)', (dlg.match(/offerScaleCheck\(\);/g) || []).length === 2);
  check('the DXF import path does not note it', !/importDxfWalls = \(\) => \{[\s\S]*?offerScaleCheck\(\)[\s\S]*?\n  \};\r?\n\r?\n  return/.test(dlg));
  check('Canvas2D consumes the offer and Not now clears it', /useImportScaleCheck\(\(st\) => st\.offerFor\)/.test(canvas) && (canvas.match(/setScaleCheck\(null\); useImportScaleCheck\.getState\(\)\.clear\(\);/g) || []).length === 2);
  check('the design store (saved data) knows nothing about it', !/importScaleCheck|offerFor/i.test(store));
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log(failures ? `\nIMPORT-SCALE-CHECK: ${failures} FAILED` : '\nIMPORT-SCALE-CHECK: all green');
process.exit(failures ? 1 : 0);
