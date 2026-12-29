// What the web app downloads before it can start.
//
// On 28 Dec 2026 the owner reported that the web app "loads its CSS slowly". The
// CSS was fine: the app fetched the whole 3D engine, all twelve dictionaries and
// a 2.3 MB intro clip first, and showed a bare text page, then a black one,
// meanwhile. All of that came in through one careless import each, so this test
// walks the static imports from src/main.tsx and names the one that does it.
//
//   node tests/first-load.mjs
import { build } from 'esbuild';
import { readFileSync, statSync } from 'node:fs';

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : `\n      ${detail}`}`);
  if (!ok) failures++;
};

const ENTRY = 'src/main.tsx';
const { metafile } = await build({
  entryPoints: [ENTRY], bundle: true, write: false, metafile: true, splitting: true, format: 'esm', outdir: 'out', jsx: 'automatic', logLevel: 'error',
  external: ['node:*', '/fonts/*', '*?url', '*?worker', '*?raw', '*?worker&url'],
  define: { 'import.meta.env.DEV': 'false', 'import.meta.env.BASE_URL': '"./"', __APP_VERSION__: '"test"' },
  loader: Object.fromEntries(['.png', '.webp', '.jpg', '.svg', '.woff2', '.wasm', '.mp4', '.mp3', '.webm', '.glb', '.hdr'].map((e) => [e, 'empty'])),
});
const from = new Map([[ENTRY, null]]);
for (const file of from.keys()) {
  for (const i of metafile.inputs[file]?.imports ?? []) {
    if (i.kind === 'import-statement' && !i.external && !from.has(i.path)) from.set(i.path, file);
  }
}
const chain = (file) => {
  const out = [];
  for (let f = file; f; f = from.get(f)) out.push(f.replace(/^.*node_modules\//, ''));
  return out.join(' <- ');
};
const reached = (re) => [...from.keys()].filter((f) => re.test(f));

check('the walk covers the app', from.has('src/App.tsx') && from.size > 200, `${from.size} files`);
const three = reached(/node_modules\/(three|three-stdlib|three-mesh-bvh|postprocessing|@react-three)\//);
check('the 3D engine is not needed to start', three.length === 0, three.slice(0, 2).map(chain).join('\n      '));
const words = reached(/src\/locales\/[a-z]{2}\.ts$/);
check('no dictionary is loaded before it is known to be needed', words.length === 0, words.slice(0, 2).map(chain).join('\n      '));
const heavy = reached(/node_modules\/(pdfjs-dist|dxf-parser|jspdf|@gltf-transform)\//);
check('plan import and export tools wait for their first use', heavy.length === 0, heavy.slice(0, 2).map(chain).join('\n      '));

// --- the loading screen and the intro -------------------------------------------
const html = readFileSync('index.html', 'utf8');
const screen = /<main class="boot-copy">([\s\S]*?)<\/main>/.exec(html)?.[1] ?? '';
check('the loading screen keeps its words for readers without JavaScript', /You import a floor plan \(PDF, image or DXF\)/.test(screen) && (screen.match(/<a href="https:\/\/homedesignerapp\.com\//g) ?? []).length === 5);
check('the loading screen needs no other file', !/<img[^>]+src="(?!data:)/.test(screen) && /<style>[\s\S]*\.boot-copy \{/.test(html));
check('without JavaScript nothing pretends to load', /<noscript><style>\.boot-bar \{ display: none; \}<\/style><\/noscript>/.test(html));
check('the intro clip stays small', statSync('public/intro.mp4').size < 400_000, `${statSync('public/intro.mp4').size} bytes`);
const start = readFileSync('src/lib/introStart.ts', 'utf8');
check('the website waits for the intro for under a second', Number(/CLIP_WAIT_MS = (\d+)/.exec(start)?.[1]) < 1000);

console.log(failures ? `\nFIRST LOAD: ${failures} failed` : '\nFIRST LOAD: all green');
process.exit(failures ? 1 : 0);
