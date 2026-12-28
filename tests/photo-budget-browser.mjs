// Photo-plan storage (1.22.61), browser half, in real Chromium:
//  1. A 4000x3000 noisy synthetic plan photo goes through the REAL import path
//     (renderPlanFile -> canvas -> encodeWithinBudget -> canvas JPEG) and must
//     come out <= MAX_BACKGROUND_CHARS; the project JSON holding it twice must
//     be < 5M chars and actually autosave (saveActive 'saved', no "couldn't
//     autosave" toast). Control: the old PNG background of the same photo must
//     hit the 'failed' branch, so this test can see a failure.
//  2. straighten / canUnstraighten / unstraighten with REAL IndexedDB.
//  3. Auto-trace on the same plan as PNG pixels vs the stored JPEG (reported).
//
//   node tests/photo-budget-browser.mjs   (set CHROMIUM_PATH if playwright has no browser)
import { writeFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { removeAtExit } from './temp-dir.mjs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { build } from 'esbuild';

const root = process.cwd().replaceAll('\\', '/');
const dir = mkdtempSync(join(tmpdir(), 'hdphotobrowser-'));
removeAtExit(dir);
writeFileSync(join(dir, 'entry.ts'), `
export { renderPlanFile } from '${root}/src/lib/pdfImport.ts';
export { MAX_BACKGROUND_CHARS, MAX_PHOTO_SIDE } from '${root}/src/lib/backgroundBudget.ts';
export { useDesign } from '${root}/src/store/designStore.ts';
export * as projects from '${root}/src/lib/projects.ts';
export { useToasts } from '${root}/src/lib/ui.ts';
export { traceWallsAuto } from '${root}/src/lib/wallTrace.ts';
export { segmentsToWalls } from '${root}/src/lib/wallBuilder.ts';
export { detectRooms } from '${root}/src/lib/roomDetection.ts';
`);
const out = join(dir, 'bundle.js');
await build({
  entryPoints: [join(dir, 'entry.ts')], bundle: true, format: 'iife', globalName: 'PB',
  platform: 'browser', outfile: out, logLevel: 'silent',
  define: { 'import.meta.env': '{}' },
  loader: { '.css': 'empty', '.png': 'dataurl', '.svg': 'dataurl', '.jpg': 'dataurl' },
  plugins: [{
    name: 'stub-pdfjs',
    setup(b) {
      b.onResolve({ filter: /^pdfjs-dist/ }, (a) => ({ path: a.path, namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const GlobalWorkerOptions = {}; export const getDocument = () => ({}); export default "";', loader: 'js' }));
    },
  }],
});

let fails = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` -- ${detail}` : ''}`);
  if (!ok) fails++;
};

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
try {
  const page = await browser.newPage();
  // A real http origin, so localStorage (with its real quota) and IndexedDB exist.
  await page.route('http://hd.test/**', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><canvas id="c"></canvas>' }));
  await page.goto('http://hd.test/');
  await page.addScriptTag({ content: readFileSync(out, 'utf8') });

  const r = await page.evaluate(async () => {
    const W = 4000, H = 3000;
    const c = document.getElementById('c');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    // The trace suite's 3-room plan, drawn like a phone photo: cream paper,
    // slight skew, heavy per-pixel noise (worst case for JPEG and for size).
    g.fillStyle = '#f4f1ea'; g.fillRect(0, 0, W, H);
    g.save();
    g.translate(W / 2, H / 2); g.rotate(1.5 * Math.PI / 180); g.translate(-W / 2, -H / 2);
    g.scale(W / 2000, W / 2000);
    const OX = 100, OY = 100, PW = 1800, PH = 1200;
    g.strokeStyle = '#20201e'; g.fillStyle = '#20201e'; g.lineWidth = 20;
    for (const [x1, y1, x2, y2] of [[OX, OY, OX + PW, OY], [OX + PW, OY, OX + PW, OY + PH], [OX + PW, OY + PH, OX, OY + PH], [OX, OY + PH, OX, OY], [OX + 700, OY, OX + 700, OY + PH], [OX + 700, OY + 600, OX + PW, OY + 600]]) {
      g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
    }
    g.font = '30px sans-serif';
    g.fillText('LIVING 24.5 m²', OX + 180, OY + 620); g.fillText('KITCHEN', OX + 900, OY + 320); g.fillText('BEDROOM 1', OX + 900, OY + 900);
    g.lineWidth = 2;
    for (const [dx, dy] of [[OX + 700, OY + 300], [OX + 700, OY + 900], [OX + 1200, OY + 600]]) { g.beginPath(); g.arc(dx, dy, 90, 0, Math.PI / 2); g.stroke(); }
    g.strokeRect(OX + 150, OY + 150, 300, 180);
    g.restore();
    const im = g.getImageData(0, 0, W, H);
    let seed = 7;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < im.data.length; i += 4) {
      const n = (rnd() - 0.5) * 26;
      im.data[i] += n; im.data[i + 1] += n; im.data[i + 2] += n;
    }
    g.putImageData(im, 0, 0);
    const pngChars = c.toDataURL('image/png').length;
    // What a phone hands over: a JPEG file.
    const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.92));
    const file = new File([blob], 'IMG_0001.jpg', { type: 'image/jpeg' });

    const t0 = performance.now();
    const rendered = await PB.renderPlanFile(file, 1);
    const encodeMs = Math.round(performance.now() - t0);
    const decoded = new Image();
    decoded.src = rendered.src;
    await decoded.decode();

    // --- autosave budget, as ImportDialog stores it ---
    const S = () => PB.useDesign.getState();
    S().newProject();
    const bgOf = (src) => ({ src, imgWidth: rendered.width, imgHeight: rendered.height, x: 0, y: 0, scale: 1200 / rendered.width, rotation: 0, opacity: 0.5 });
    S().setBackground(bgOf(rendered.src));
    const snap = { ...S() };
    const json = JSON.stringify({
      walls: snap.walls, rooms: snap.rooms, furniture: snap.furniture, openings: snap.openings, background: snap.background,
      projectName: snap.projectName, floors: snap.floors, floorGeom: snap.floorGeom, activeFloorId: snap.activeFloorId,
    });
    const srcCopies = json.split(rendered.src).length - 1;
    const saveResult = PB.projects.saveActive(JSON.parse(json));
    // Let the store's own debounced autosave run too, then look for its toast.
    window.dispatchEvent(new Event('pagehide'));
    const toastsAfterJpeg = JSON.stringify(PB.useToasts.getState());
    const storedChars = (localStorage.getItem(`homedesigner.project.${PB.projects.getActiveId()}`) ?? '').length;
    let lsTotal = 0;
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); lsTotal += k.length + (localStorage.getItem(k) ?? '').length; }

    // Control: the pre-1.22.61 PNG background of the same photo.
    const pngSrc = (() => { const cc = document.createElement('canvas'); cc.width = rendered.width; cc.height = rendered.height; cc.getContext('2d').putImageData(rendered.imageData, 0, 0); return cc.toDataURL('image/png'); })();
    const controlResult = PB.projects.saveActive({ ...JSON.parse(json), background: bgOf(pngSrc), floorGeom: { [snap.activeFloorId]: { ...snap.floorGeom[snap.activeFloorId], background: bgOf(pngSrc) } } });
    PB.projects.saveActive(JSON.parse(json)); // put the good one back

    // --- straighten with real IndexedDB ---
    const corners = [{ x: 200, y: 200 }, { x: 3800, y: 260 }, { x: 3760, y: 2800 }, { x: 240, y: 2740 }];
    const before = { ...S().background };
    const ts = performance.now();
    const sOk = await S().straightenBackground({ corners, widthCm: 1800, lengthCm: 1200 });
    const straightenMs = Math.round(performance.now() - ts);
    const warped = { ...S().background };
    const canAfter = await S().canUnstraighten();
    const reOk = await S().straightenBackground({ corners, widthCm: 1700, lengthCm: 1200 });
    const reWarped = { ...S().background };
    const unOk = await S().unstraightenBackground();
    const after = { ...S().background };
    const canAfterUn = await S().canUnstraighten();

    // --- auto-trace: PNG pixels vs the stored JPEG ---
    const traceOf = (img) => {
      const cmPerPx = 1200 / img.width;
      const segs = PB.traceWallsAuto(img, { minLength: 40 / cmPerPx });
      const walls = PB.segmentsToWalls(segs, cmPerPx, { x: 0, y: 0 }, { height: 270, thickness: 10 });
      return { walls: walls.length, rooms: PB.detectRooms(walls).length, w: img.width };
    };
    const pixelsOf = (src, w, h) => {
      const cc = document.createElement('canvas'); cc.width = w; cc.height = h;
      const gg = cc.getContext('2d'); gg.drawImage(src, 0, 0, w, h);
      return gg.getImageData(0, 0, w, h);
    };
    const pngFull = traceOf(rendered.imageData);
    const jpegNative = traceOf(pixelsOf(decoded, decoded.naturalWidth, decoded.naturalHeight));
    const pngSameSize = traceOf(pixelsOf(c, decoded.naturalWidth, decoded.naturalHeight));
    const jpegUpscaled = traceOf(pixelsOf(decoded, rendered.width, rendered.height));

    return {
      pngChars, encodeMs, renderedW: rendered.width, renderedH: rendered.height,
      jpegChars: rendered.src.length, jpegPrefix: rendered.src.slice(0, 23), jpegW: decoded.naturalWidth, jpegH: decoded.naturalHeight,
      jsonChars: json.length, srcCopies, saveResult, storedChars, lsTotal, controlResult,
      failedToast: toastsAfterJpeg.includes("Couldn't autosave"),
      sOk, straightenMs, warpedChars: warped.src.length, warpedPrefix: warped.src.slice(0, 23), warpedSize: [warped.imgWidth, warped.imgHeight],
      warpedKey: warped.straighten?.originalKey, canAfter, reOk, reFromOriginal: reWarped.straighten?.widthCm === 1700 && reWarped.straighten?.originalKey === warped.straighten?.originalKey,
      unOk, restored: after.src === before.src && after.imgWidth === before.imgWidth && after.imgHeight === before.imgHeight && after.scale === before.scale && !after.straighten,
      canAfterUn,
      trace: { pngFull, jpegNative, pngSameSize, jpegUpscaled },
    };
  });

  console.log(`  synthetic photo 4000x3000: PNG would be ${r.pngChars.toLocaleString()} chars`);
  check('photo import saves JPEG', r.jpegPrefix === 'data:image/jpeg;base64,', r.jpegPrefix);
  check('photo background <= 1.5M chars', r.jpegChars <= 1_500_000, `${r.jpegChars.toLocaleString()} chars, ${r.jpegW}x${r.jpegH} px, ${r.encodeMs} ms`);
  check('stored JPEG longest side <= 3000 px', Math.max(r.jpegW, r.jpegH) <= 3000, `${r.jpegW}x${r.jpegH}`);
  check('display size unchanged (trace px)', r.renderedW === 4000 && r.renderedH === 3000, `${r.renderedW}x${r.renderedH}`);
  check('project JSON stores the background twice', r.srcCopies === 2, `${r.srcCopies}`);
  check('project JSON < 5M chars', r.jsonChars < 5_000_000, `${r.jsonChars.toLocaleString()} chars`);
  check("real localStorage save: 'saved'", r.saveResult === 'saved' && r.storedChars === r.jsonChars, `${r.saveResult}, stored ${r.storedChars.toLocaleString()}, all keys ${r.lsTotal.toLocaleString()}`);
  check('autosave did not hit the failed branch (no toast)', !r.failedToast);
  check("control: the old PNG background hits 'failed'", r.controlResult === 'failed', r.controlResult);
  check('straighten with real IndexedDB', r.sOk && !!r.warpedKey && r.canAfter === true, `key=${r.warpedKey} ${r.straightenMs} ms`);
  check('straightened image is JPEG <= 1.5M', r.warpedPrefix === 'data:image/jpeg;base64,' && r.warpedChars <= 1_500_000, `${r.warpedChars.toLocaleString()} chars, ${r.warpedSize.join('x')}`);
  check('re-straighten keeps the same original', r.reOk && r.reFromOriginal);
  check('unstraighten restores the original (real IndexedDB)', r.unOk && r.restored);
  check('canUnstraighten false after unstraighten', r.canAfterUn === false);
  const t = r.trace;
  console.log(`  TRACE walls/rooms: PNG ${t.pngFull.w}px ${t.pngFull.walls}/${t.pngFull.rooms} | JPEG ${t.jpegNative.w}px ${t.jpegNative.walls}/${t.jpegNative.rooms} | PNG same size ${t.pngSameSize.w}px ${t.pngSameSize.walls}/${t.pngSameSize.rooms} | JPEG upscaled ${t.jpegUpscaled.w}px ${t.jpegUpscaled.walls}/${t.jpegUpscaled.rooms}`);
  check('trace on stored JPEG still finds the rooms', t.jpegNative.rooms >= 2 && t.jpegNative.walls <= 26, JSON.stringify(t.jpegNative));
} catch (err) {
  console.error(err);
  fails++;
} finally {
  await browser.close();
  rmSync(dir, { recursive: true, force: true });
}
console.log(fails ? `\nPHOTO BUDGET (browser): ${fails} FAILED` : '\nPHOTO BUDGET (browser): all green');
process.exit(fails ? 1 : 0);
