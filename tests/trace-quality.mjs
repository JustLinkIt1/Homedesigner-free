// Wall-tracing quality regression.
//
// tests/trace.mjs asks whether a plan comes back at all. This asks whether it
// comes back RIGHT: a small raster plan used to return its straight outer
// walls as diagonals, partitions out of line with the walls they met, and the
// same wall twice. The causes were spread over the whole pipeline (see
// wallTrace.ts and wallBuilder.ts), so the plan below carries what set each of
// them off: furniture filled in a tone between wall and paper and pushed up
// against the walls, a dark block in a corner, a worktop along a wall, a stray
// stroke by a corner, tiles, door swings, labels printed across a doorway and
// dimension chains.
//
// Controls keep the fix honest: a real wall at an angle must stay at its
// angle, a scan a little off square must stay off square, and a doorway must
// stay open while its room closes.

import { writeFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { removeAtExit } from './temp-dir.mjs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { build } from 'esbuild';

const sourceRoot = process.cwd().replaceAll('\\', '/');
const dir = mkdtempSync(join(tmpdir(), 'hdtraceq-'));
removeAtExit(dir);
const entry = join(dir, 'entry.ts');
writeFileSync(entry, `
export { traceWallsAuto, traceWallsV2 } from '${sourceRoot}/src/lib/wallTrace.ts';
export { segmentsToPlan, joinSegments } from '${sourceRoot}/src/lib/wallBuilder.ts';
export { detectRooms } from '${sourceRoot}/src/lib/roomDetection.ts';
`);
const bundleFile = join(dir, 'bundle.js');
await build({ entryPoints: [entry], bundle: true, format: 'iife', globalName: 'TR', platform: 'browser', outfile: bundleFile, logLevel: 'error' });

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--no-sandbox'],
});
const page = await browser.newPage();
await page.setContent('<canvas id="c"></canvas>');
await page.addScriptTag({ content: readFileSync(bundleFile, 'utf8') });

const rows = await page.evaluate(() => {
  const c = document.getElementById('c');
  const g = c.getContext('2d', { willReadFrequently: true });
  const WALL = '#454545';
  const PAPER = '#fbf3dc';
  const FILL = '#d98a3d'; // furniture: between the walls and the paper

  // Authored on a 600 x 600 sheet. Outer walls on the square 100..500 (14
  // thick), partitions 8 thick:
  //   P1  x=300, y 100..320, doorway y 200..240 (a label printed across it)
  //   P2  y=320, x 300..500
  //   P3  y=320, x 100..255 - it stops at a doorway that runs to P1 (255..296)
  // Windows (a break with glazing lines): top x 190..250, left y 250..330,
  // bottom x 340..410.
  function draw(o) {
    const k = o.k;
    c.width = c.height = Math.round(600 * k);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = PAPER;
    g.fillRect(0, 0, c.width, c.height);
    g.save();
    g.scale(k, k);
    if (o.rot) { g.translate(300, 300); g.rotate((o.rot * Math.PI) / 180); g.translate(-300, -300); }
    const rect = (x, y, w, h, col) => { g.fillStyle = col; g.fillRect(x, y, w, h); };
    const line = (x1, y1, x2, y2, w = 1, col = '#222') => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); };

    // Tiles and furniture first, so the walls are drawn over them.
    for (let x = 320; x < 490; x += 14) line(x, 340, x, 490, 1, '#6b5a3a');
    for (let y = 340; y < 490; y += 14) line(310, y, 490, y, 1, '#6b5a3a');
    rect(262, 115, 34, 70, FILL); rect(304, 115, 30, 70, FILL); // both faces of P1
    rect(110, 468, 185, 25, FILL); line(110, 468, 295, 468, 1, '#5a3a1a'); // worktop along the bottom wall
    rect(140, 150, 90, 50, FILL); g.strokeStyle = '#5a3a1a'; g.lineWidth = 1; g.strokeRect(140, 150, 90, 50);
    rect(380, 150, 70, 110, '#e8dccb'); g.strokeRect(380, 150, 70, 110);
    rect(120, 340, 60, 90, FILL); g.strokeRect(120, 340, 60, 90);

    // Walls.
    rect(93, 93, 414, 14, WALL); rect(93, 493, 414, 14, WALL);
    rect(93, 93, 14, 414, WALL); rect(493, 93, 14, 414, WALL);
    rect(296, 100, 8, 224, WALL); rect(300, 316, 200, 8, WALL); rect(100, 316, 155, 8, WALL);
    if (o.diagonal) {
      // A real wall at an angle: (100,385) -> (300,500), about 30 degrees.
      g.save(); g.translate(100, 385); g.rotate(Math.atan2(115, 200));
      rect(0, -5, Math.hypot(200, 115), 10, WALL); g.restore();
    }
    // Openings.
    rect(296, 200, 8, 40, PAPER);
    const win = (x, y, w, h) => {
      rect(x, y, w, h, '#ffffff');
      // On pixel centres, so the lines are as dark as they are drawn.
      if (w > h) for (const d of [1.5, h / 2 + 0.5, h - 1.5]) line(x, y + d, x + w, y + d, 1, '#333');
      else for (const d of [1.5, w / 2 + 0.5, w - 1.5]) line(x + d, y, x + d, y + h, 1, '#333');
    };
    win(190, 93, 60, 14); win(93, 250, 14, 80); win(340, 493, 70, 14);

    // Everything else a plan carries.
    rect(304, 300, 16, 16, '#2a2a2a'); // a flue in the corner of two walls
    g.strokeStyle = '#333'; g.lineWidth = 1;
    g.beginPath(); g.arc(304, 200, 40, 0, Math.PI / 2); g.stroke(); line(304, 200, 344, 200);
    g.beginPath(); g.arc(255, 324, 41, 0, Math.PI / 2); g.stroke(); line(255, 324, 255, 365);
    line(118, 120, 160, 138, 2, '#222'); // a leader ending by the corner
    g.fillStyle = '#222'; g.font = '11px sans-serif';
    g.fillText('90', 293, 218); g.fillText('2.03', 288, 232); // across the doorway
    g.fillText('Wohnen 25.7', 150, 250); g.fillText('KÃ¼che', 390, 420); g.fillText('BÃ¼ro', 400, 130);
    for (const y of [40, 60]) { line(93, y, 507, y); for (const x of [93, 190, 250, 300, 507]) line(x - 4, y + 4, x + 4, y - 4); }
    for (const x of [40, 60]) { line(x, 93, x, 507); for (const y of [93, 250, 330, 507]) line(x - 4, y + 4, x + 4, y - 4); }
    g.fillText('8.55', 280, 34); g.fillText('4.13', 180, 56);
    g.restore();
    return g.getImageData(0, 0, c.width, c.height);
  }

  function run(o) {
    const img = draw(o);
    const cmPerPx = 1200 / img.width; // the dialog's default: a 12 m sheet
    const minLength = 40 / cmPerPx;
    const segs = o.threshold
      ? TR.traceWallsV2(img, { threshold: o.threshold, minLength })
      : TR.traceWallsAuto(img, { minLength });
    const plan = TR.segmentsToPlan(segs, cmPerPx, { x: 0, y: 0 }, { height: 270, thickness: 10 });
    // Back to the 600-unit sheet, whatever the resolution.
    const u = cmPerPx * o.k;
    const walls = plan.walls.map((w) => ({ id: w.id, x1: w.start.x / u, y1: w.start.y / u, x2: w.end.x / u, y2: w.end.y / u }));
    const openings = plan.openings.map((p) => {
      const w = walls.find((q) => q.id === p.wallId);
      return { type: p.type, x: w.x1 + (w.x2 - w.x1) * p.offset, y: w.y1 + (w.y2 - w.y1) * p.offset, width: p.width / u };
    });
    return { walls, openings, rooms: TR.detectRooms(plan.walls).length };
  }

  // The joining rule on its own: no image, so nothing but the rule is tested.
  const sq = (x1, y1, x2, y2, thickness = 8) => ({ x1, y1, x2, y2, thickness });
  const joined = TR.joinSegments([
    sq(104, 100, 396, 100), sq(400, 104, 400, 396), sq(396, 400, 104, 400), sq(100, 396, 100, 104),
    sq(250, 104, 250, 396, 6), // a partition, stopping at the faces of the walls it meets
    sq(110, 112, 170, 150, 3), // a stray stroke ending by a corner
    sq(120, 103, 380, 103, 4), // the top wall traced a second time
  ], 45).map((w) => [w.x1, w.y1, w.x2, w.y2]);

  // A T junction at the near side of a corridor must not extend across
  // it. In the control cases a real 72 cm doorway precedes the junction.
  function corridor(k, gap, door, flip) {
    const size = 600 * k;
    const data = new Uint8ClampedArray(size * size * 4).fill(255);
    function rect(x, y, w, h) {
      if (flip) x = 600 - x - w;
      for (let row = y * k; row < (y + h) * k; row++) {
        for (let col = x * k; col < (x + w) * k; col++) {
          const i = (row * size + col) * 4;
          data[i] = data[i + 1] = data[i + 2] = 40;
        }
      }
    }
    rect(94, 94, 412, 12);
    rect(94, 494, 412, 12);
    rect(94, 106, 12, 388);
    rect(494, 106, 12, 388);
    rect(296, 106, 8, 388);
    rect(296 + gap, 106, 8, 388);
    rect(106, 296, door ? 154 : 190, 8);
    const segs = TR.traceWallsV2({ data, width: size, height: size }, { threshold: 150, minLength: 20 * k });
    const plan = TR.segmentsToPlan(segs, 2 / k, { x: 0, y: 0 }, { height: 270, thickness: 10 });
    const partition = plan.walls.find((w) => Math.abs(w.start.y - 600) < 6 && Math.abs(w.end.y - 600) < 6);
    const end = partition && (flip ? Math.min : Math.max)(partition.start.x, partition.end.x);
    const opening = plan.openings[0];
    const ok = plan.walls.length === 7 && Math.abs(end - 600) < 5 && plan.openings.length === Number(door)
      && (!door || (opening.wallId === partition.id && opening.type === 'door' && Math.abs(opening.width - 72) <= 6));
    return { k, gap, door, flip, end, openings: plan.openings, ok };
  }
  function importSample(kind) {
    const size = 480;
    const data = new Uint8ClampedArray(size * size * 4).fill(255);
    const rect = (x, y, w, h, tone = 40) => {
      for (let r = y; r < y + h; r++) {
        for (let c = x; c < x + w; c++) {
          const i = (r * size + c) * 4;
          data[i] = data[i + 1] = data[i + 2] = tone;
        }
      }
    };
    const box = (x, y, w, h, t, tone) => {
      rect(x, y, w, t, tone);
      rect(x, y + h - t, w, t, tone);
      rect(x, y, t, h, tone);
      rect(x + w - t, y, t, h, tone);
    };
    if (kind === 'swing' || kind === 'post' || kind === 'scan') {
      box(40, 40, 400, 400, 12, 40);
      if (kind === 'swing') {
        // A sill line alone looks like a window. An open leaf and
        // quarter-circle on the inside identify the drawn door.
        rect(205, 40, 60, 12, 255);
        rect(205, 46, 60, 1);
        rect(205, 52, 1, 60);
        for (let j = 0; j <= 120; j++) {
          const a = j * Math.PI / 240;
          rect(205 + Math.round(60 * Math.cos(a)), 52 + Math.round(60 * Math.sin(a)), 1, 1);
        }
      } else if (kind === 'post') {
        rect(175, 40, 130, 12, 255);
        rect(175, 46, 130, 1);
        rect(235, 40, 10, 12);
      } else {
        rect(160, 40, 160, 12, 255);
        // Both thin rails are broken by scan noise. Neither line
        // on its own runs far enough to pass the glazing check.
        for (let x = 160; x < 320; x++) {
          if (x % 28) rect(x, 41, 1, 1, 100);
          if ((x + 7) % 28) rect(x, 51, 1, 1, 130);
        }
      }
    } else if (kind === 'glazedCorner' || kind === 'openCorner') {
      box(40, 40, 400, 400, 12, 40);
      rect(428, 300, 12, 128, 255);
      rect(46, 288, 394, 12);
      // A single adjacent line can be a stair tread. Two rails are
      // required to continue the exterior past this existing corner.
      rect(430, 300, 1, 128);
      if (kind === 'glazedCorner') rect(438, 300, 1, 128);
    } else if (kind === 'fine') {
      box(40, 40, 400, 400, 12, 40);
      rect(160, 52, 6, 376);
      rect(166, 230, 262, 4);
      rect(70, 90, 60, 1);
    } else if (kind === 'return') {
      box(40, 40, 200, 400, 8, 40);
      rect(340, 90, 8, 250);
      rect(340, 90, 40, 8);
      rect(320, 395, 35, 8);
    } else if (kind === 'even' || kind === 'odd') {
      box(40, 40, 400, 400, 12, 40);
      rect(155, 40, 170, 12, 255);
      rect(155, kind === 'even' ? 44 : 45, 170, 1);
    } else if (kind === 'grey') {
      box(40, 40, 400, 400, 8, 155);
      rect(236, 40, 8, 400, 155);
      box(80, 80, 80, 50, 1, 45);
      rect(310, 200, 65, 2);
    } else if (kind === 'mixed' || kind === 'cad') {
      box(40, 40, 400, 400, 2, 40);
      if (kind === 'mixed') rect(40, 40, 260, 8);
      rect(220, 40, 2, 400);
      rect(234, 40, 2, 400);
    } else if (kind === 'window' || kind === 'faint' || kind === 'fill') {
      box(100, 100, 280, 280, 8, 40);
      rect(155, 100, 170, 8, 255);
      if (kind === 'window') rect(155, 104, 170, 1);
      if (kind === 'faint') {
        rect(155, 104, 170, 1, 180);
        rect(240, 104, 2, 1, 255);
      }
      if (kind === 'fill') rect(155, 100, 170, 8, 180);
    } else {
      box(50, 80, 170, 320, 2, 40);
      rect(50, 236, 170, 2);
      box(270, 121, 160, 230, 2, 40);
      rect(270, 277, 160, 2);
      box(5, 5, 470, 470, 1, 40);
    }
    const img = { data, width: size, height: size };
    if (kind === 'even' || kind === 'odd') {
      const scaled = TR.traceWallsV2(img, { threshold: 135, maxDim: 384, minLength: 16 });
      return TR.segmentsToPlan(scaled, 2.5, { x: 0, y: 0 }, { height: 270, thickness: 10 });
    }
    const segs = kind === 'faint' || kind === 'fill'
      ? TR.traceWallsV2(img, { threshold: 135, minLength: 16 })
      : TR.traceWallsAuto(img, { minLength: 16 });
    return TR.segmentsToPlan(segs, 2.5, { x: 0, y: 0 }, { height: 270, thickness: 10 });
  }

  const corridors = [];
  for (const k of [1, 2]) {
    for (const gap of [40, 50, 100]) {
      for (const flip of [false, true]) {
        for (const door of [false, true]) corridors.push(corridor(k, gap, door, flip));
      }
    }
  }

  return {
    glazedCorner: importSample('glazedCorner'),
    openCorner: importSample('openCorner'),
    swing: importSample('swing'),
    post: importSample('post'),
    scan: importSample('scan'),
    fine: importSample('fine'),
    corner: importSample('return'),
    even: importSample('even'),
    odd: importSample('odd'),
    mixed: importSample('mixed'),
    cad: importSample('cad'),
    faint: importSample('faint'),
    fill: importSample('fill'),
    grey: importSample('grey'),
    windowPlan: importSample('window'),
    wings: importSample('wings'),
    corridors,
    joined,
    plain: run({ k: 1 }),
    large: run({ k: 2.5 }),
    manual: run({ k: 1, threshold: 150 }),
    diagonal: run({ k: 1, diagonal: true }),
    rotated: run({ k: 1, rot: 2 }),
    rotatedLarge: run({ k: 2.5, rot: -1.5 }),
  };
});
await browser.close();

let fails = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : ` â€” ${detail}`}`);
  if (!ok) fails++;
};
const len = (w) => Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
/** Degrees off the nearest sheet axis, 0..45. */
const offAxis = (w, rot = 0) => {
  let a = (Math.atan2(w.y2 - w.y1, w.x2 - w.x1) * 180) / Math.PI - rot;
  a = ((a % 90) + 90) % 90;
  return Math.min(a, 90 - a);
};
const toSeg = (px, py, w) => {
  const dx = w.x2 - w.x1, dy = w.y2 - w.y1;
  const t = Math.max(0, Math.min(1, ((px - w.x1) * dx + (py - w.y1) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (w.x1 + t * dx), py - (w.y1 + t * dy));
};
/** Rotate a sheet point about the centre, as the scan was. */
const spin = (x, y, rot) => {
  const r = (rot * Math.PI) / 180;
  return [300 + (x - 300) * Math.cos(r) - (y - 300) * Math.sin(r), 300 + (x - 300) * Math.sin(r) + (y - 300) * Math.cos(r)];
};

const TRUE_WALLS = [
  ['top', 100, 100, 500, 100], ['right', 500, 100, 500, 500], ['bottom', 500, 500, 100, 500], ['left', 100, 500, 100, 100],
  ['P1', 300, 100, 300, 320], ['P2', 300, 320, 500, 320], ['P3', 100, 320, 300, 320],
];
/** How much of the true wall a..b is covered by traced walls lying on it. */
const covered = (walls, ax, ay, bx, by) => {
  const L = Math.hypot(bx - ax, by - ay);
  const ux = (bx - ax) / L, uy = (by - ay) / L;
  const spans = [];
  for (const w of walls) {
    const on = (x, y) => Math.abs((x - ax) * uy - (y - ay) * ux) <= 3;
    if (!on(w.x1, w.y1) || !on(w.x2, w.y2)) continue;
    const p = (w.x1 - ax) * ux + (w.y1 - ay) * uy, q = (w.x2 - ax) * ux + (w.y2 - ay) * uy;
    spans.push([Math.max(0, Math.min(p, q)), Math.min(L, Math.max(p, q))]);
  }
  spans.sort((p, q) => p[0] - q[0]);
  let got = 0, at = 0;
  for (const [p, q] of spans) { if (q > Math.max(p, at)) { got += q - Math.max(p, at); at = q; } }
  return got / L;
};
const TRUE_OPENINGS = [
  ['doorway in P1', 'door', 300, 220, 40], ['doorway at the end of P3', 'door', 275.5, 320, 41],
  ['top window', 'window', 220, 100, 60], ['left window', 'window', 100, 290, 80], ['bottom window', 'window', 375, 500, 70],
];

function judge(label, r, { rot = 0, extra = [], rooms = 3 } = {}) {
  const d = `walls=${r.walls.length} rooms=${r.rooms} openings=${r.openings.length}`;
  const truth = [...TRUE_WALLS, ...extra];
  // Straight walls stay straight: every wall on the plan's axes (the scan's
  // own, when it is rotated), bar a wall that is really at an angle.
  const angled = r.walls.filter((w) => offAxis(w, rot) > 0.6);
  check(`${label}: straight walls stay straight`, angled.length === extra.length,
    angled.map((w) => `${offAxis(w, rot).toFixed(1)}Â° len ${len(w).toFixed(0)}`).join(', ') || d);
  // Each true wall is there, on its line, end to end.
  for (const [name, x1, y1, x2, y2] of truth) {
    const [ax, ay] = spin(x1, y1, rot);
    const [bx, by] = spin(x2, y2, rot);
    const share = covered(r.walls, ax, ay, bx, by);
    check(`${label}: ${name} wall traced on its line, end to end`, share >= 0.985, `${(share * 100).toFixed(0)}% — ${d}`);
  }
  // Stray duplicates are suppressed: nothing but the true walls, each once.
  // (Two walls in one line may come back as one wall or as two that meet.)
  const lines = truth.map(([, x1, y1, x2, y2]) => [...spin(x1, y1, rot), ...spin(x2, y2, rot)]);
  const stray = r.walls.filter((w) => !lines.some(([ax, ay, bx, by]) => {
    const v = { x1: ax, y1: ay, x2: bx, y2: by };
    return toSeg(w.x1, w.y1, v) <= 3 && toSeg(w.x2, w.y2, v) <= 3 || covered([w], ax, ay, bx, by) > 0;
  }));
  const twice = r.walls.filter((w, i) => r.walls.some((v, j) => j !== i && len(v) >= len(w) &&
    toSeg(w.x1, w.y1, v) <= 6 && toSeg(w.x2, w.y2, v) <= 6 && !(len(v) === len(w) && j > i)));
  check(`${label}: no stray or duplicate walls`, stray.length === 0 && twice.length === 0 && r.walls.length <= truth.length,
    `${d} — ${[...stray, ...twice].map((w) => [w.x1, w.y1, w.x2, w.y2].map(Math.round).join(',')).join(' | ')}`);
  // Partitions snap where they meet: every end is on another wall.
  const loose = r.walls.flatMap((w) => [[w.x1, w.y1], [w.x2, w.y2]].filter(([x, y]) =>
    !r.walls.some((v) => v !== w && toSeg(x, y, v) <= 1)));
  check(`${label}: every wall end meets another wall`, loose.length === 0,
    loose.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' '));
  // Rooms close, and the ways into them stay open.
  check(`${label}: rooms close`, r.rooms === rooms, d);
  for (const [name, type, x, y, width] of TRUE_OPENINGS) {
    const [ox, oy] = spin(x, y, rot);
    const hit = r.openings.find((p) => Math.hypot(p.x - ox, p.y - oy) <= 10);
    check(`${label}: ${name} kept open as a ${type}`, !!hit && hit.type === type && Math.abs(hit.width - width) <= 14,
      hit ? `${hit.type} ${hit.width.toFixed(0)} wide (want ${type} ${width})` : `none there â€” ${d}`);
  }
  check(`${label}: no opening where there is none`, r.openings.length === TRUE_OPENINGS.length,
    r.openings.map((p) => `${p.type}@${p.x.toFixed(0)},${p.y.toFixed(0)}`).join(' '));
}

{
  const { grey, windowPlan, wings } = rows;
  const partition = grey.walls.find((w) =>
    Math.abs(w.start.x - 600) < 5 && Math.abs(w.end.x - 600) < 5 && Math.abs(w.start.y - w.end.y) > 965);
  check('flat grey walls survive darker furniture and labels', grey.walls.length === 5 && !!partition, JSON.stringify(grey));
  const [glass] = windowPlan.openings;
  check('glazing supports a window longer than half its wall',
    windowPlan.walls.length === 4 && windowPlan.openings.length === 1 && glass.type === 'window' &&
    Math.abs(glass.width - 425) < 5, JSON.stringify(windowPlan));
  const left = wings.walls.filter((w) => Math.max(w.start.x, w.end.x) < 575);
  const right = wings.walls.filter((w) => Math.min(w.start.x, w.end.x) > 625);
  check('two outlined wings retained without the sheet border',
    wings.walls.length === 10 && left.length === 5 && right.length === 5 &&
    wings.walls.every((w) => [w.start, w.end].every((p) => Math.min(p.x, p.y, 1200 - p.x, 1200 - p.y) > 100)),
    JSON.stringify(wings));
}
{
  const { mixed, cad, faint, fill } = rows;
  const verticalAt = (plan, x) => plan.walls.some((w) =>
    Math.abs(w.start.x - x * 2.5) < 6 && Math.abs(w.end.x - x * 2.5) < 6 && Math.abs(w.end.y - w.start.y) > 950);
  check('mixed line weights preserve close partitions',
    mixed.walls.length === 6 && verticalAt(mixed, 220) && verticalAt(mixed, 234), JSON.stringify(mixed));
  check('double-line CAD still merges wall faces',
    cad.walls.length === 5 && verticalAt(cad, 227), JSON.stringify(cad));
  check('faint glazing with two missing pixels keeps the opening',
    faint.walls.length === 4 && faint.openings.length === 1 && faint.openings[0].type === 'window' &&
    Math.abs(faint.openings[0].width - 425) < 5, JSON.stringify(faint));
  check('uniform grey fill does not bridge an empty span',
    fill.openings.length === 0 && !fill.walls.some((w) => w.start.y < 300 && w.end.y < 300 &&
      Math.abs(w.start.x - w.end.x) > 600), JSON.stringify(fill));
}
{
  const { swing, post, scan, fine, corner, even, odd } = rows;
  const singleWindow = (plan, width) => plan.walls.length === 4 && plan.openings.length === 1 &&
    plan.openings[0].type === 'window' && Math.abs(plan.openings[0].width - width * 2.5) <= 6;
  check('a drawn leaf and swing override the sill line', swing.openings.length === 1 &&
    swing.openings[0].type === 'door' && Math.abs(swing.openings[0].width - 150) <= 5, JSON.stringify(swing));
  check('the post between adjacent windows stays solid', post.openings.length === 2 &&
    post.openings.every((o) => o.type === 'window' && Math.abs(o.width - 150) <= 5) &&
    post.openings[0].wallId === post.openings[1].wallId &&
    Math.abs(post.openings[1].offset - post.openings[0].offset) * 389 >= 67, JSON.stringify(post));
  check('two interrupted glazing rails still support a window', singleWindow(scan, 160), JSON.stringify(scan));
  check('a fine partition between thick walls survives the dark pass', fine.walls.length === 6 &&
    fine.walls.some((w) => Math.abs(w.start.y - 580) < 5 && Math.abs(w.end.y - 580) < 5 &&
      Math.abs(w.start.x - w.end.x) > 650), JSON.stringify(fine));
  check('a disconnected long wall keeps its short return but not an isolated stroke', corner.walls.length === 6 &&
    corner.walls.some((w) => Math.abs(w.start.y - 234) < 6 && Math.abs(w.end.y - 234) < 6 &&
      Math.abs(w.start.x - w.end.x) > 80), JSON.stringify(corner));
  check('fractional downsampling retains a single glazing line on either row',
    singleWindow(even, 170) && singleWindow(odd, 170), JSON.stringify({ even, odd }));
}
{
  const { glazedCorner, openCorner } = rows;
  const fullSide = (plan) => plan.walls.some((w) => Math.min(w.start.x, w.end.x) > 1050 &&
    Math.abs(w.end.y - w.start.y) > 950);
  check('paired glazing continues an exterior at a corner', fullSide(glazedCorner) &&
    glazedCorner.openings.length === 1 && glazedCorner.openings[0].type === 'window' &&
    Math.abs(glazedCorner.openings[0].width - 320) < 6, JSON.stringify(glazedCorner));
  check('a lone line past the corner cannot extend the wall',
    !fullSide(openCorner) && openCorner.openings.length === 0, JSON.stringify(openCorner));
}

for (const r of rows.corridors) {
  check(`corridor at ${r.k}x, spacing ${r.gap}, mirrored=${r.flip}, door=${r.door}: partition stops at first wall`,
    r.ok, JSON.stringify(r));
}

judge('plan', rows.plain);
judge('plan at 1500px', rows.large);
judge('plan, sensitivity 150', rows.manual);
// A real wall at an angle keeps its angle and its ends; the room it cuts off counts.
judge('with an angled wall', rows.diagonal, { extra: [['angled', 100, 385, 300, 500]], rooms: 4 });
{
  const w = rows.diagonal.walls.find((q) => offAxis(q) > 5);
  const want = (Math.atan2(115, 200) * 180) / Math.PI;
  check('with an angled wall: it keeps its angle', !!w && Math.abs(offAxis(w) - want) <= 1.5,
    w ? `${offAxis(w).toFixed(2)}Â° (drawn at ${want.toFixed(2)}Â°)` : 'not traced');
}
// A scan a little off square stays off square: walls at the scan's angle,
// square to each other, not forced onto the sheet's axes.
judge('scan turned 2Â°', rows.rotated, { rot: 2 });
judge('1500px scan turned -1.5Â°', rows.rotatedLarge, { rot: -1.5 });
for (const [label, r, rot] of [['scan turned 2Â°', rows.rotated, 2], ['1500px scan turned -1.5Â°', rows.rotatedLarge, -1.5]]) {
  const worst = Math.max(...r.walls.map((w) => offAxis(w, rot)));
  const flat = r.walls.filter((w) => offAxis(w) < 0.3).length;
  check(`${label}: walls keep the scan's angle`, worst <= 0.6 && flat === 0, `worst ${worst.toFixed(2)}Â° off the scan, ${flat} squared to the sheet`);
}

// The joining rule alone. The square's corners are exact, its walls exactly
// on axis, the second trace of the top wall is gone, and the stray stroke by
// the corner has moved nothing.
{
  const j = rows.joined;
  const has = (x1, y1, x2, y2) => j.some((w) =>
    (Math.hypot(w[0] - x1, w[1] - y1) < 1e-6 && Math.hypot(w[2] - x2, w[3] - y2) < 1e-6) ||
    (Math.hypot(w[0] - x2, w[1] - y2) < 1e-6 && Math.hypot(w[2] - x1, w[3] - y1) < 1e-6));
  check('joining: corners meet exactly, walls unbent',
    has(100, 100, 400, 100) && has(400, 100, 400, 400) && has(400, 400, 100, 400) && has(100, 400, 100, 100), JSON.stringify(j));
  check('joining: a partition runs to the centreline of the walls it meets', has(250, 100, 250, 400), JSON.stringify(j));
  check('joining: a second trace of a wall is dropped', j.length === 6, `${j.length} walls`);
}

console.log(fails ? `\nTRACE QUALITY: ${fails} FAILED` : '\nTRACE QUALITY: all green');
process.exit(fails ? 1 : 0);
