// lib/stageSize.ts: a 0-area container measurement never shrinks the 2D Stage
// to 0 (the "drawImage … width or height of 0" crash, cycle 171).
//   node tests/stage-size.mjs
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const src = ts.transpileModule(readFileSync('src/lib/stageSize.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 } }).outputText;
const { nextStageSize } = await import('data:text/javascript,' + encodeURIComponent(src));
let failures = 0;
const check = (name, ok) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); if (!ok) failures += 1; };
const prev = { w: 800, h: 600 };
check('0 x 0 keeps the previous size', nextStageSize(prev, 0, 0) === prev);
check('0 width keeps the previous size', nextStageSize(prev, 0, 500) === prev);
check('0 height keeps the previous size', nextStageSize(prev, 500, 0) === prev);
check('sub-pixel keeps the previous size', nextStageSize(prev, 0.4, 300) === prev);
check('NaN keeps the previous size', nextStageSize(prev, NaN, 300) === prev);
check('a real size is taken', JSON.stringify(nextStageSize(prev, 360, 740)) === '{"w":360,"h":740}');
check('the same size returns prev (no re-render)', nextStageSize(prev, 800, 600) === prev);
check('Canvas2D measures through nextStageSize', /setSize\(\(prev\) => nextStageSize\(prev, el\.clientWidth, el\.clientHeight\)\)/.test(readFileSync('src/components/Editor2D/Canvas2D.tsx', 'utf8')));
process.exit(failures ? 1 : 0);
