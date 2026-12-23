// Optional online check: node tests/trace-examples.mjs
// Downloads five pinned PNGs from grebtsew/FloorplanToBlender3d.
// Manual wall centreline references in source pixels, including openings.
// This measures wall length only. It cannot certify scale or room topology.
import { build } from 'esbuild';
import { chromium } from 'playwright';

const base = 'https://raw.githubusercontent.com/grebtsew/FloorplanToBlender3d/2da4c9532e9866b025c67aee17f87ff7e0b8db98/Images/Examples/';
const references = [
  // example.png
  [
    [236, 82, 871, 86],
    [236, 82, 236, 554],
    [236, 554, 1052, 554],
    [1052, 554, 1055, 234],
    [871, 234, 1055, 234],
    [871, 86, 871, 234],
    [548, 86, 548, 240],
    [542, 240, 542, 300],
    [236, 300, 542, 300],
    [548, 240, 871, 240],
    [663, 86, 663, 240],
    [775, 376, 902, 376],
    [972, 370, 1055, 370],
    [94, 260, 236, 260],
    [94, 260, 94, 550],
    [94, 550, 236, 550],
  ],
  // example2.png
  [
    [94, 47, 357, 50],
    [94, 47, 91, 377],
    [357, 50, 355, 190],
    [266, 50, 266, 185],
    [266, 185, 355, 187],
    [92, 234, 286, 236],
    [91, 377, 274, 376],
    [275, 284, 273, 494],
    [178, 377, 178, 410],
    [187, 493, 383, 495],
    [187, 493, 185, 639],
    [185, 639, 379, 641],
    [380, 495, 377, 734],
    [377, 734, 716, 735],
    [337, 190, 690, 195],
    [334, 190, 332, 357],
    [332, 357, 403, 358],
    [338, 412, 336, 495],
    [338, 412, 399, 413],
    [399, 413, 398, 493],
    [336, 488, 398, 491],
    [380, 533, 485, 534],
    [536, 536, 534, 735],
    [536, 536, 718, 539],
    [690, 195, 684, 386],
    [688, 260, 838, 262],
    [838, 195, 836, 467],
    [838, 195, 875, 197],
    [685, 436, 836, 438],
    [685, 436, 685, 466],
    [580, 465, 685, 466],
    [717, 539, 715, 735],
    [602, 604, 650, 604],
    [602, 604, 601, 669],
    [601, 669, 650, 670],
    [650, 604, 649, 670],
    [86, 377, 86, 558],
    [86, 558, 186, 559],
    [842, 539, 842, 733],
    [750, 537, 750, 644],
    [717, 537, 750, 537],
    [717, 644, 750, 644],
    [717, 587, 750, 587],
    [816, 644, 872, 645],
    [842, 540, 871, 541],
    [836, 467, 872, 468],
  ],
  // example3.png
  [
    [22, 263, 22, 395],
    [22, 263, 141, 263],
    [22, 395, 144, 395],
    [141, 201, 141, 263],
    [141, 201, 262, 201],
    [262, 183, 262, 201],
    [262, 183, 357, 183],
    [357, 137, 357, 183],
    [357, 137, 467, 137],
    [467, 137, 467, 183],
    [467, 183, 560, 183],
    [560, 183, 560, 201],
    [560, 201, 665, 201],
    [665, 201, 665, 414],
    [665, 414, 467, 414],
    [467, 414, 467, 429],
    [467, 429, 357, 429],
    [357, 414, 357, 429],
    [357, 414, 217, 414],
    [217, 414, 217, 429],
    [217, 429, 144, 429],
    [144, 395, 144, 429],
    [148, 263, 148, 429],
    [148, 264, 250, 264],
    [187, 201, 187, 264],
    [250, 201, 250, 306],
    [213, 306, 264, 306],
    [213, 264, 213, 306],
    [346, 183, 346, 306],
    [346, 306, 358, 306],
    [466, 183, 466, 306],
    [466, 306, 559, 306],
    [559, 201, 559, 414],
    [602, 201, 602, 309],
    [559, 309, 665, 309],
    [148, 334, 559, 334],
    [214, 334, 214, 414],
    [280, 334, 280, 414],
    [293, 334, 293, 414],
    [359, 334, 359, 414],
    [466, 334, 466, 414],
    [517, 334, 517, 414],
  ],
  // example4.png
  [
    [130, 15, 520, 15],
    [130, 15, 130, 389],
    [130, 389, 520, 389],
    [520, 15, 520, 389],
    [130, 159, 375, 159],
    [262, 15, 262, 115],
    [262, 115, 375, 115],
    [375, 15, 375, 190],
    [375, 190, 520, 190],
    [130, 250, 262, 250],
    [262, 250, 262, 283],
    [296, 15, 296, 54],
    [342, 15, 342, 54],
    [296, 52, 342, 52],
  ],
  // example5.png
  [
    [99, 62, 99, 1016],
    [99, 62, 269, 62],
    [269, 62, 269, 406],
    [164, 62, 164, 205],
    [99, 205, 269, 205],
    [99, 406, 511, 406],
    [511, 406, 511, 1016],
    [351, 406, 351, 1016],
    [351, 636, 511, 636],
    [99, 702, 351, 702],
    [351, 803, 511, 803],
    [99, 1016, 152, 1016],
    [152, 1016, 195, 1044],
    [195, 1044, 260, 1044],
    [260, 1044, 300, 1016],
    [300, 1016, 511, 1016],
  ],
];

function coverage(source, target) {
  let total = 0;
  let matched = 0;
  for (const [x, y, x2, y2] of source) {
    const length = Math.ceil(Math.hypot(x2 - x, y2 - y));
    for (let step = 0; step < length; step++) {
      total++;
      const px = x + (x2 - x) * step / length;
      const py = y + (y2 - y) * step / length;
      const hit = target.some(([a, b, u, v]) => {
        const dx = u - a;
        const dy = v - b;
        // Don't count perpendicular crossings. Allow roughly 9 degrees.
        if (Math.abs((x - x2) * dy - (y - y2) * dx) > 0.15 * length * Math.hypot(dx, dy)) return false;
        const projection = ((px - a) * dx + (py - b) * dy) / (dx * dx + dy * dy || 1);
        const t = Math.max(0, Math.min(1, projection));
        return Math.hypot(px - a - t * dx, py - b - t * dy) <= 5;
      });
      if (hit) matched++;
    }
  }
  return 100 * matched / (total || 1);
}

const { outputFiles } = await build({
  stdin: {
    contents: `export { traceWallsAuto } from './src/lib/wallTrace.ts';
               export { segmentsToPlan } from './src/lib/wallBuilder.ts';`,
    resolveDir: process.cwd(),
  },
  bundle: true, write: false, format: 'iife', globalName: 'TR', platform: 'browser',
});
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
try {
  const page = await browser.newPage();
  await page.addScriptTag({ content: outputFiles[0].text });
  // Speed limit (EXEC, 22 Dec 2026): every sample plan traces in under 15 s with
  // the CPU slowed 4x, a stand-in for a weak phone.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const MAX_MS = 15000;
  // Floors = the 22 Dec 2026 web release (coverage / precision 100/96.5,
  // 90.4/94.0, 73.3/93.5, 87.4/100, 94.9/99.9) minus 2 points, rounded down (EXEC).
  const minimum = [[98, 94], [88, 92], [71, 91], [85, 98], [92, 97]];
  for (const [i, reference] of references.entries()) {
    const name = `example${i ? i + 1 : ''}.png`;
    const response = await fetch(base + name, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`);
    const data = Buffer.from(await response.arrayBuffer()).toString('base64');
    const { walls, ms } = await page.evaluate(async (png) => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + png;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const scale = 1200 / canvas.width;
      const t0 = performance.now();
      const segments = TR.traceWallsAuto(pixels, { minLength: 40 / scale });
      const plan = TR.segmentsToPlan(segments, scale, { x: 0, y: 0 }, { height: 270, thickness: 10 });
      const ms = performance.now() - t0;
      return { ms, walls: plan.walls.map(({ start, end }) =>
        [start.x, start.y, end.x, end.y].map((v) => Math.round(v / scale))) };
    }, data);
    const recall = coverage(reference, walls);
    const precision = coverage(walls, reference);
    console.log(`${name}  coverage ${recall.toFixed(1)}%  precision ${precision.toFixed(1)}%  ${(ms / 1000).toFixed(1)} s at 4x CPU`);
    if (recall < minimum[i][0] || precision < minimum[i][1]) process.exitCode = 1;
    if (ms > MAX_MS) { console.log(`FAIL  ${name} took ${(ms / 1000).toFixed(1)} s at 4x CPU (limit 15 s)`); process.exitCode = 1; }
  }
} finally {
  await browser.close();
}
