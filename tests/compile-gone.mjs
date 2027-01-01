// The 3D view waits for shaders. A piece swapped or removed meanwhile must not
// leave that wait hanging (31 Dec 2026: three's own version never settled).
//
//   node tests/compile-gone.mjs
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { removeAtExit } from './temp-dir.mjs';

const dir = mkdtempSync(join(tmpdir(), 'hd-compile-'));
removeAtExit(dir);
const outfile = join(dir, 'c.mjs');
await build({
  stdin: { contents: "export { compileAsync } from './src/components/Viewer3D/compileAsync';", resolveDir: process.cwd() },
  bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'error',
  plugins: [{ name: 'stub', setup(b) { b.onResolve({ filter: /^(react|@react-three\/fiber)$/ }, () => ({ path: 'stub', namespace: 's' })); b.onLoad({ filter: /.*/, namespace: 's' }, () => ({ contents: 'export const useLayoutEffect = () => {}, useThree = () => {};' })); } }],
});
const { compileAsync } = await import(pathToFileURL(outfile).href);

for (const parallel of [true, false]) {
  let asked = 0;
  const slow = { id: 'slow' }, gone = { id: 'gone' };
  const programs = new Map([[slow, { isReady: () => ++asked > 3 }], [gone, { isReady: () => false }]]);
  const materials = new Set([slow, gone]);
  const gl = {
    getRenderTarget: () => null, compile: () => materials,
    extensions: { has: () => parallel },
    properties: { get: (m) => ({ currentProgram: programs.get(m) }) },
  };
  let done = false;
  const job = compileAsync(gl, {}, {}).then(() => { done = true; });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(done, false, 'waits for the shaders');
  programs.delete(gone); // the piece was taken out of the plan
  await Promise.race([job, new Promise((_, no) => setTimeout(() => no(new Error('the wait never ended')), 3000))]);
  assert.ok(asked > 3, 'still waited for the others');
  assert.equal(materials.size, 2, 'the list of the renderer is left alone');
}
console.log('Waiting for shaders: all good');
