// The walls step of the import window on phones (Android app, website, iPhone app; 31 Dec 2026):
// "Trace n walls" is the only button, "Draw the walls myself" a link, and then the
// picture is framed on the canvas. Desktop and tablets keep their two buttons.
// The real window is driven in tests/import-steps-web.mjs.
//
//   node tests/import-walls-step.mjs
import { build } from 'esbuild';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

let bad = 0;
const check = (name, ok, more = '') => { console.log(`${ok ? '  ok ' : 'FAIL '} ${name}${ok || !more ? '' : `  got: ${more}`}`); if (!ok) bad++; };
const read = (f) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const root = process.cwd().replaceAll('\\', '/');
const dir = mkdtempSync(join(tmpdir(), 'walls-step-'));
try {
  writeFileSync(join(dir, 'in.ts'), `export { backgroundCorners } from '${root}/src/lib/backgroundCorners.ts'; export { isPhoneWallsStep } from '${root}/src/lib/platform.ts';`);
  await build({
    entryPoints: [join(dir, 'in.ts')], outfile: join(dir, 'out.mjs'), bundle: true, format: 'esm', logLevel: 'error',
    plugins: [{ name: 'capacitor', setup(b) {
      b.onResolve({ filter: /^@capacitor\/core$/ }, () => ({ path: 'cap', namespace: 'cap' }));
      b.onLoad({ filter: /.*/, namespace: 'cap' }, () => ({ contents: 'export const Capacitor = { getPlatform: () => globalThis.PLATFORM };' }));
    } }],
  });
  const { backgroundCorners, isPhoneWallsStep } = await import(pathToFileURL(join(dir, 'out.mjs')));

  // A tiny matchMedia for the conditions the rule asks.
  const on = (platform, w, h, coarse) => {
    globalThis.PLATFORM = platform;
    globalThis.window = { matchMedia: (q) => ({ matches: q.split(',').some((part) => [...part.matchAll(/\(([^)]+)\)/g)].every(([, c]) => {
      const [k, v] = c.split(':').map((x) => x.trim());
      if (k === 'max-width') return w <= parseInt(v, 10);
      if (k === 'max-height') return h <= parseInt(v, 10);
      if (k === 'pointer') return v === 'coarse' && coarse;
      throw new Error(`unknown condition ${c}`);
    })) }) };
    return isPhoneWallsStep();
  };
  check('website on a phone, upright and sideways', on('web', 360, 640, true) && on('web', 390, 844, true) && on('web', 844, 390, true) && on('web', 932, 430, true));
  check('website on a desktop, also in a low window, and on a tablet: as before', !on('web', 1366, 768, false) && !on('web', 1366, 560, false) && !on('web', 768, 1024, true) && !on('web', 1024, 768, true) && !on('web', 960, 500, true));
  check('the iPhone app as on a phone, upright and sideways; the iPad keeps the two buttons', on('ios', 375, 667, true) && on('ios', 844, 390, true) && !on('ios', 744, 1133, true) && !on('ios', 1133, 744, true));
  check('the Android app: always', on('android', 360, 640, true) && on('android', 1024, 768, true));

  const c = (rotation) => backgroundCorners({ x: 10, y: 20, imgWidth: 200, imgHeight: 100, scale: 2, rotation }).map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).join(' ');
  check('the picture alone is framed: its four corners, also turned', c(0) === '10,20 410,20 410,220 10,220' && c(90) === '10,20 10,420 -190,420 -190,20', `${c(0)} | ${c(90)}`);

  const dialog = read('src/components/ImportDialog.tsx');
  check('the view is only moved when nothing is drawn on the floor yet', dialog.includes('if (phoneWalls && isBare(useDesign.getState())) s.requestFit(); onClose(); }}'));
  const canvas = read('src/components/Editor2D/Canvas2D.tsx');
  check('the canvas frames the picture only while nothing is drawn', /if \(pts\.length === 0 && background && isPhoneWallsStep\(\)\) \{\s*pts\.push\(\.\.\.backgroundCorners\(background\)\);\s*lastFit\.current\.picture = true;/.test(canvas));
  check('the keyboard over a length field does not move the view once a wall is drawn or being drawn', canvas.includes('if (f.picture && (draft.length > 0 || walls.length + rooms.length + furniture.length > 0)) return;'));
  check('the link has no button look and is 44 px high', /\.import-draw-self \{[^}]*height: 44px;[^}]*background: none;/.test(read('src/index.css')));
  const langs = ['de', 'es', 'fr', 'it', 'ja', 'ko', 'nl', 'pl', 'pt', 'ru', 'tr', 'zh'];
  const words = langs.map((l) => read(`src/locales/${l}.ts`).match(/'Draw the walls myself': '([^']+)'/)?.[1]);
  check('the link has its own words in all 13 languages', readdirSync('src/locales').length === langs.length + 1
    && words.every(Boolean) && new Set([...words, 'Draw the walls myself']).size === 13, words.join(' | '));
} finally { rmSync(dir, { recursive: true, force: true }); }
if (bad) { console.error(`${bad} failed`); process.exit(1); }
console.log('walls step on phones: all good');
