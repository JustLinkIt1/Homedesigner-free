import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import pkg from './package.json';

/**
 * Emit `version.json` beside the build.
 *
 * The web app is a plain SPA on GitHub Pages: a tab left open for a week keeps
 * running whatever bundle it loaded, with no way to learn that a new one
 * shipped. This is the smallest thing that can tell it — a file the running app
 * can poll and compare against the version compiled into it. Deliberately not a
 * service worker: that would add an install/activate lifecycle and a whole new
 * class of stale-cache bug to an app that currently has none.
 */
function versionManifest(assetBuildId: string): Plugin {
  return {
    name: 'homedesigner-version-manifest',
    apply: 'build',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: JSON.stringify(
          { version: pkg.version, assetBuildId, builtAt: new Date().toISOString() },
          null,
          2,
        ),
      });
    },
  };
}

/**
 * Put the app's stylesheet after the loading screen.
 *
 * In <head> it held back the first paint until all of it had arrived. The loading
 * screen in index.html carries its own styles, so it can show at once; the app
 * still never appears unstyled, because a stylesheet also holds back the module
 * scripts that come after it.
 */
function styleAfterLoadingScreen(): Plugin {
  return {
    name: 'homedesigner-style-after-loading-screen',
    apply: 'build',
    enforce: 'post',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const links = html.match(/[ \t]*<link rel="stylesheet"[^>]*>\r?\n?/g) ?? [];
        if (links.length !== 1 || !html.includes('</body>')) throw new Error(`index.html: expected one stylesheet, found ${links.length}`);
        return html.replace(links[0], '').replace('</body>', `${links[0].trim()}\n  </body>`);
      },
    },
  };
}

// Content hashes alone are not enough to recover a browser after a hosting
// fallback has accidentally cached HTML at an asset URL: unchanged vendor
// chunks would keep the poisoned URL forever. Give every deployment a unique
// namespace so even byte-identical chunks receive fresh URLs. CI can supply a
// traceable ID; local builds use the UTC timestamp including milliseconds.
const assetBuildId =
  process.env.HOMEDESIGNER_ASSET_BUILD_ID?.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)
  || new Date().toISOString().replace(/\D/g, '');

// https://vitejs.dev/config/
export default defineConfig({
  // Relative asset URLs so the build also runs inside the Capacitor
  // Android bundle (file/https origin) — harmless for the web deployment.
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  plugins: [react(), versionManifest(assetBuildId), styleAfterLoadingScreen()],
  resolve: {
    // A single three instance is essential — three-mesh-bvh / the path tracer
    // do instanceof + BVH checks that break if three is duplicated.
    dedupe: ['three', 'three-mesh-bvh'],
  },
  optimizeDeps: {
    // The 3D stack is pre-bundled at dev-server start (dev only; the production build is
    // unaffected). Discovered lazily on the first 3D view, Vite re-optimized these mid-session
    // and reloaded the page ("optimized dependencies changed. reloading"), which failed the
    // smoke's catalog 3D preview check on cold runs of 1.22.62 and 1.22.63 alike (EXEC cycle 524).
    include: [
      'pdfjs-dist/legacy/build/pdf.mjs',
      '@react-three/fiber',
      '@react-three/drei',
      '@react-three/postprocessing',
      'postprocessing',
      'three', // found late too, since nothing needs it at the start any more (28 Dec 2026)
      'three/examples/jsm/objects/Reflector.js',
      'three/examples/jsm/utils/BufferGeometryUtils.js',
    ],
    // The path tracer + BVH ship large modules; pre-bundling avoids dev hiccups.
    // libredwg ships an emscripten wasm next to its glue; optimizing it would
    // relocate the glue away from the wasm (404 → HTML → magic-word crash).
    exclude: ['three-gpu-pathtracer', '@react-three/gpu-pathtracer', '@mlightcad/libredwg-web'],
  },
  build: {
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        // Put every asset in this deployment's namespace. This retains safe
        // immutable caching while guaranteeing a new URL after every deploy.
        entryFileNames: `assets/${assetBuildId}/[name]-[hash].js`,
        chunkFileNames: `assets/${assetBuildId}/[name]-[hash].js`,
        assetFileNames: `assets/${assetBuildId}/[name]-[hash][extname]`,
        // Split stable vendor groups into their own long-cached chunks.
        // The first group holds the small things both the app and the 3D engine
        // use (React, zustand, the loaders' helpers). They are named here on
        // purpose: left to Rollup they were packed into three-vendor, and every
        // visitor downloaded the whole 3D engine before the app could start.
        // tests/first-load.mjs fails when that comes back.
        manualChunks(id) {
          if (id.startsWith('\0')) return id.includes('preload-helper') || id.includes('commonjsHelpers') ? 'react-vendor' : undefined;
          const pkg = /node_modules\/((?:@[^/]+\/)?[^/]+)\/(?!.*node_modules\/)/.exec(id.replace(/\\/g, '/'))?.[1];
          if (!pkg) return undefined;
          if (['react', 'react-dom', 'scheduler', 'zustand', 'use-sync-external-store', 'its-fine', 'react-reconciler'].includes(pkg)) return 'react-vendor';
          if (pkg === 'konva' || pkg === 'react-konva') return 'konva-vendor';
          // Motion is used by overlays only: its own chunk, cached apart from the app.
          if (['framer-motion', 'motion-dom', 'motion-utils'].includes(pkg)) return 'motion-vendor';
          if (['three', '@react-three/fiber', '@react-three/drei', '@react-three/postprocessing', 'postprocessing'].includes(pkg)) return 'three-vendor';
          return undefined;
        },
      },
    },
  },
});
