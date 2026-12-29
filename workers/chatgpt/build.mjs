// Builds the window that shows a plan inside the conversation, into dist/.
//   node build.mjs [origin]
// It is the app's own 3D scene, compiled on its own. Everything it loads comes
// from this server, under a folder named after the build.
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const app = resolve(here, '../..');
const origin = (process.argv[2] ?? 'https://chatgpt.homedesignerapp.com').replace(/\/$/, '');
const dist = resolve(here, 'dist');
mkdirSync(dist, { recursive: true });

await build({
  root: resolve(here, 'widget'),
  configFile: false,
  // No .env files: the window must not know any other server of ours.
  envDir: false,
  base: `${origin}/window/`,
  publicDir: false,
  logLevel: 'warn',
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify('assistant') },
  resolve: {
    dedupe: ['three', 'three-mesh-bvh', 'react', 'react-dom'],
    // Nothing is sold in the window, so the payment library stays out of it.
    alias: { '@revenuecat/purchases-js': resolve(here, 'widget/nothing.ts') },
  },
  build: {
    outDir: resolve(dist, 'window'), emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 2500,
    modulePreload: { polyfill: false },
  },
});
for (const folder of ['models', 'textures', 'sprites']) cpSync(resolve(app, 'public', folder), resolve(dist, 'window', folder), { recursive: true });
writeFileSync(resolve(dist, '_headers'), [
  '/window/*', '  Access-Control-Allow-Origin: *', '  Cross-Origin-Resource-Policy: cross-origin', '  X-Robots-Tag: noindex', '  Cache-Control: public, max-age=86400',
  '/window/assets/*', '  ! Cache-Control', '  Cache-Control: public, max-age=31536000, immutable', '',
].join('\n'));
const page = readFileSync(resolve(dist, 'window/index.html'), 'utf8');
const version = /assets\/index-([\w-]+)\.js/.exec(page)?.[1];
if (!version) throw new Error('The window was built without its script.');
writeFileSync(resolve(dist, 'version.txt'), version);
console.log(`window ${version} for ${origin}`);
