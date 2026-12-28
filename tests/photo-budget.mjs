// Photo-plan storage (1.22.61), Node half: the JPEG size loop (with a fake
// encoder), the "is this a photo" decision, the IndexedDB originals wrapper,
// and the store's straighten / unstraighten / canUnstraighten actions with a
// fake storage and a fake warp. The browser half (real JPEG encoder, autosave
// budget, trace PNG vs JPEG) is tests/photo-budget-browser.mjs.
//
//   node tests/photo-budget.mjs
import { build } from 'esbuild';
import { removeAtExit } from './temp-dir.mjs';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
  clear: () => mem.clear(),
  key: (i) => [...mem.keys()][i] ?? null,
  get length() { return mem.size; },
};

const root = process.cwd().replaceAll('\\', '/');
const dir = mkdtempSync(join(tmpdir(), 'hdphotobudget-'));
removeAtExit(dir);
writeFileSync(join(dir, 'entry.ts'), `
export * from '${root}/src/lib/backgroundBudget.ts';
export * from '${root}/src/lib/backgroundOriginals.ts';
export { useDesign, straightenDeps } from '${root}/src/store/designStore.ts';
`);
const outfile = join(dir, 'bundle.mjs');
await build({ entryPoints: [join(dir, 'entry.ts')], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent', define: { 'import.meta.env': '{}' } });
const M = await import(pathToFileURL(outfile).href);

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : ` -- ${detail}`}`);
  if (!ok) failures++;
};

try {
  // --- encodeWithinBudget --------------------------------------------------
  check('MAX_BACKGROUND_CHARS is 1.5M', M.MAX_BACKGROUND_CHARS === 1_500_000);
  // Fake encoder: size ~ pixels x bytes-per-pixel(quality).
  const fake = (bpp) => {
    const calls = [];
    const enc = (w, h, q) => {
      calls.push({ w, h, q });
      return 'x'.repeat(Math.round(w * h * bpp(q)));
    };
    return { enc, calls };
  };
  {
    // Small enough at the first quality: one call, 0.85, size kept.
    const { enc, calls } = fake(() => 0.05);
    const r = M.encodeWithinBudget(2000, 1500, enc);
    check('fits at once: single encode at q=0.85', calls.length === 1 && r.quality === 0.85 && r.width === 2000 && r.height === 1500, JSON.stringify(calls));
  }
  {
    // 4000x3000 is capped to 3000 px before any encode.
    const { enc, calls } = fake(() => 0.01);
    const r = M.encodeWithinBudget(4000, 3000, enc);
    check('longest side capped to 3000 px', calls.every((c) => Math.max(c.w, c.h) <= 3000) && r.width === 3000 && r.height === 2250, `${r.width}x${r.height}`);
  }
  {
    // Fits at 0.75 but not 0.85: stops at 0.75, no downscale.
    const { enc, calls } = fake((q) => (q > 0.8 ? 0.3 : 0.2));
    const r = M.encodeWithinBudget(3000, 2250, enc); // 6.75M px: 0.85 -> 2.0M, 0.75 -> 1.35M
    check('stops at the first quality within budget (0.75)', r.quality === 0.75 && calls.length === 2 && r.width === 3000 && r.dataUrl.length <= 1_500_000, JSON.stringify(calls));
  }
  {
    // Nothing fits at full size: walks 0.85, 0.75, 0.6, then downscales at 0.6.
    const { enc, calls } = fake((q) => q * 0.6);
    const r = M.encodeWithinBudget(4000, 3000, enc);
    const qs = calls.map((c) => c.q);
    const firstShrink = calls.findIndex((c) => c.w < 3000);
    check('quality ladder 0.85 -> 0.75 -> 0.6 before downscaling', isDeepStrictEqual(qs.slice(0, 3), [0.85, 0.75, 0.6]) && firstShrink === 3, JSON.stringify(qs));
    check('downscales at q=0.6 in x0.85 steps', calls.slice(3).every((c, i, a) => c.q === 0.6 && (i === 0 ? c.w === Math.floor(3000 * 0.85) : c.w < a[i - 1].w)), JSON.stringify(calls.slice(3)));
    check('downscale ends within budget, aspect kept', r.withinBudget && r.dataUrl.length <= 1_500_000 && Math.abs(r.width / r.height - 4 / 3) < 0.01, `${r.width}x${r.height} ${r.dataUrl.length}`);
    // ...and stops at the FIRST size that fits.
    const prev = calls[calls.length - 2];
    check('stops at the first size that fits', prev.w * prev.h * 0.36 > 1_500_000, JSON.stringify(prev));
  }
  {
    const { enc } = fake(() => 0.05);
    const r = M.encodeWithinBudget(1200, 6000, enc);
    check('tall image: height capped to 3000', r.height === 3000 && r.width === 600, `${r.width}x${r.height}`);
  }

  // --- photo vs PDF decision ----------------------------------------------
  const fmt = (name, type) => M.backgroundFormatFor({ name, type });
  check('PDF (by MIME) stays PNG', fmt('plan', 'application/pdf') === 'png');
  check('PDF (by extension) stays PNG', fmt('Plan.PDF', '') === 'png');
  check('JPEG photo -> JPEG', fmt('IMG_1.jpg', 'image/jpeg') === 'jpeg');
  check('PNG image file -> JPEG (a photo by source type)', fmt('scan.png', 'image/png') === 'jpeg');
  check('HEIC -> JPEG', fmt('IMG_2.HEIC', 'image/heic') === 'jpeg');
  check('WebP -> JPEG', fmt('a.webp', 'image/webp') === 'jpeg');

  // --- originals storage wrappers -----------------------------------------
  {
    const s = M.safeOriginalsStorage(M.idbOriginalsStorage(null));
    check('no IndexedDB: get -> null', (await s.get('a:b')) === null);
    check('no IndexedDB: put -> false', (await s.put('a:b', { src: 'x', imgWidth: 1, imgHeight: 1, scale: 1 })) === false);
    const throwingFactory = { open() { throw new Error('SecurityError'); } };
    const t = M.safeOriginalsStorage(M.idbOriginalsStorage(throwingFactory));
    check('IndexedDB open throws: get -> null, put -> false', (await t.get('k')) === null && (await t.put('k', { src: 'x', imgWidth: 1, imgHeight: 1, scale: 1 })) === false);
    const errFactory = { open() { const req = {}; setTimeout(() => req.onerror?.()); return req; } };
    const e = M.safeOriginalsStorage(M.idbOriginalsStorage(errFactory));
    check('IndexedDB open errors (private mode): get -> null', (await e.get('k')) === null);
    check('originalKeyFor = projectId:floorId', M.originalKeyFor('p1', 'f1') === 'p1:f1');
  }

  // --- store actions ------------------------------------------------------
  const memStore = (opts = {}) => {
    const m = new Map();
    return {
      m,
      get: async (k) => { if (opts.getThrows) throw new Error('boom'); return m.has(k) ? structuredClone(m.get(k)) : null; },
      put: async (k, v) => { if (opts.putThrows) throw new DOMException('QuotaExceededError'); m.set(k, structuredClone(v)); return true; },
      remove: async (k) => { m.delete(k); },
    };
  };
  const warpCalls = [];
  M.straightenDeps.warp = async (src, corners, widthCm, lengthCm, logical) => {
    warpCalls.push({ src, corners, widthCm, lengthCm, logical });
    const w = 1000;
    const h = Math.round((1000 * lengthCm) / widthCm);
    return { src: `data:image/jpeg;base64,WARPED(${src.length}:${widthCm}x${lengthCm})`, imgWidth: w, imgHeight: h, scale: (widthCm / w + lengthCm / h) / 2 };
  };
  const C = [{ x: 100, y: 120 }, { x: 900, y: 100 }, { x: 950, y: 700 }, { x: 60, y: 680 }];
  const ORIGINAL = { src: 'data:image/jpeg;base64,ORIGINALPHOTO', imgWidth: 4000, imgHeight: 3000, x: 10, y: -20, scale: 0.3, rotation: 0, opacity: 0.5 };

  let fakeStore = memStore();
  M.setBackgroundOriginalsStorage(fakeStore);
  const S = () => M.useDesign.getState();
  S().newProject();
  S().setBackground({ ...ORIGINAL });
  const floorId = S().activeFloorId;

  check('canUnstraighten false before straightening', (await S().canUnstraighten()) === false);
  const ok1 = await S().straightenBackground({ corners: C, widthCm: 500, lengthCm: 400 });
  let bg = S().background;
  check('straighten resolves true and replaces the image', ok1 === true && bg.src.includes('WARPED') && bg.imgWidth === 1000 && bg.imgHeight === 800);
  check('plan keeps placement, gets straighten{corners,widthCm,lengthCm,originalKey}',
    bg.x === 10 && bg.y === -20 && bg.opacity === 0.5 && isDeepStrictEqual(bg.straighten.corners, C) && bg.straighten.widthCm === 500 && bg.straighten.lengthCm === 400 && bg.straighten.originalKey?.endsWith(`:${floorId}`),
    JSON.stringify(bg.straighten));
  check('no image data in the plan field', !JSON.stringify(bg.straighten).includes('data:'));
  check('original saved to storage under projectId:floorId', isDeepStrictEqual(fakeStore.m.get(bg.straighten.originalKey), { src: ORIGINAL.src, imgWidth: 4000, imgHeight: 3000, scale: 0.3 }));
  check('warp got the original logical size', isDeepStrictEqual(warpCalls[0].logical, { width: 4000, height: 3000 }));
  check('floorGeom mirror carries straighten', isDeepStrictEqual(S().floorGeom[floorId].background.straighten, bg.straighten));
  check('canUnstraighten true after straighten', (await S().canUnstraighten()) === true);
  const src1 = await S().straightenSource();
  check('straightenSource gives the original + corners', src1.src === ORIGINAL.src && src1.imgWidth === 4000 && isDeepStrictEqual(src1.corners, C));

  // Undo via the existing history.
  S().undo();
  check('undo straighten restores the exact original', isDeepStrictEqual(S().background, ORIGINAL), JSON.stringify(S().background));
  S().redo();
  check('redo straighten', S().background.src.includes('WARPED'));

  // Re-straighten works from the original, not from the warped image.
  const key1 = S().background.straighten.originalKey;
  const C2 = C.map((p) => ({ x: p.x + 5, y: p.y + 5 }));
  await S().straightenBackground({ corners: C2, widthCm: 600, lengthCm: 300 });
  bg = S().background;
  check('re-straighten warps the ORIGINAL', warpCalls[1].src === ORIGINAL.src && isDeepStrictEqual(warpCalls[1].logical, { width: 4000, height: 3000 }), warpCalls[1].src);
  check('re-straighten keeps the same original + key', bg.straighten.originalKey === key1 && fakeStore.m.size === 1 && fakeStore.m.get(key1).src === ORIGINAL.src);
  check('re-straighten stores the new corners/sizes', isDeepStrictEqual(bg.straighten.corners, C2) && bg.straighten.widthCm === 600 && bg.straighten.lengthCm === 300);

  // Unstraighten restores the exact original.
  check('unstraighten resolves true', (await S().unstraightenBackground()) === true);
  check('unstraighten restores the exact original background', isDeepStrictEqual(S().background, ORIGINAL), JSON.stringify(S().background));
  check('after unstraighten: canUnstraighten false', (await S().canUnstraighten()) === false);
  S().undo();
  check('unstraighten is undoable', S().background.straighten?.originalKey === key1);
  S().redo();

  // Straighten survives scaleDesign / rotateDesign / moveFloor.
  await S().straightenBackground({ corners: C, widthCm: 500, lengthCm: 400 });
  const st0 = structuredClone(S().background.straighten);
  const warpedScale = S().background.scale;
  S().scaleDesign(2);
  check('scaleDesign keeps straighten (top level + floorGeom)', isDeepStrictEqual(S().background.straighten, st0) && isDeepStrictEqual(S().floorGeom[floorId].background.straighten, st0));
  S().rotateDesign(90);
  check('rotateDesign keeps straighten', isDeepStrictEqual(S().background.straighten, st0) && S().background.rotation === 90);
  S().moveFloor(50, -30);
  check('moveFloor keeps straighten', isDeepStrictEqual(S().background.straighten, st0) && isDeepStrictEqual(S().floorGeom[floorId].background.straighten, st0));
  check('canUnstraighten still true after those', (await S().canUnstraighten()) === true);
  await S().unstraightenBackground();
  bg = S().background;
  check('unstraighten after scaleDesign(2) carries the x2 onto the original scale', Math.abs(bg.scale - 0.6) < 1e-12 && bg.src === ORIGINAL.src && !bg.straighten && Math.abs(warpedScale * 2 - S()._past.at(-1).background.scale) < 1e-12, `${bg.scale}`);

  // A saved project (JSON) with straighten loads back with it.
  await S().straightenBackground({ corners: C, widthCm: 500, lengthCm: 400 });
  const json = JSON.parse(JSON.stringify({ ...S(), _past: [], _future: [] }));
  S().loadSnapshot(json);
  check('straighten survives JSON save + loadSnapshot', isDeepStrictEqual(S().background.straighten, json.background.straighten) && (await S().canUnstraighten()) === true);

  // Storage empty (other device / cleared site data): no Undo.
  M.setBackgroundOriginalsStorage(memStore());
  check('canUnstraighten false when storage is empty', (await S().canUnstraighten()) === false);
  check('unstraighten resolves false when the original is gone', (await S().unstraightenBackground()) === false);
  // Storage throws on read.
  M.setBackgroundOriginalsStorage(memStore({ getThrows: true }));
  let threw = false;
  let can;
  try { can = await S().canUnstraighten(); } catch { threw = true; }
  check('canUnstraighten false (no throw) when storage throws', !threw && can === false);
  // Saving the original fails: straighten still works, without an originalKey.
  S().setBackground({ ...ORIGINAL });
  M.setBackgroundOriginalsStorage(memStore({ putThrows: true }));
  threw = false;
  let ok2;
  try { ok2 = await S().straightenBackground({ corners: C, widthCm: 500, lengthCm: 400 }); } catch { threw = true; }
  bg = S().background;
  check('quota on save: straighten still works, no originalKey', !threw && ok2 === true && bg.src.includes('WARPED') && bg.straighten && !('originalKey' in bg.straighten));
  check('quota on save: canUnstraighten false', (await S().canUnstraighten()) === false);
  // Real IndexedDB absent in Node: the default storage never throws either.
  M.setBackgroundOriginalsStorage(null);
  S().setBackground({ ...ORIGINAL });
  threw = false;
  try { ok2 = await S().straightenBackground({ corners: C, widthCm: 500, lengthCm: 400 }); can = await S().canUnstraighten(); } catch { threw = true; }
  check('no IndexedDB at all: straighten works, canUnstraighten false', !threw && ok2 === true && can === false);
  // No background: nothing to do.
  S().setBackground(null);
  check('straighten without a background resolves false', (await S().straightenBackground({ corners: C, widthCm: 500, lengthCm: 400 })) === false);
} catch (err) {
  console.error(err);
  failures++;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log(failures ? `\nPHOTO BUDGET: ${failures} failure(s)` : '\nPHOTO BUDGET: all green');
process.exit(failures ? 1 : 0);
