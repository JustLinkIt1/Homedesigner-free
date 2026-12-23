// Robust wall tracing for real architectural plans.
//
// The first-generation tracer only found axis-aligned dark bands, so it failed
// on the two things real plans always have: walls drawn at a slight angle
// (skewed / tapered footprints) and lots of thin furniture / hatching / text
// that looks like ink. This version fixes both:
//
//   1. Binarize (Otsu auto-threshold) — handles black OR grey walls.
//   2. Distance transform → keep only THICK ink. Walls are thick strokes;
//      furniture outlines, dimension lines, tile hatching, stairs and door
//      arcs are thin, so a thickness floor removes them cleanly.
//   3. Hough transform → detect straight wall segments at ANY angle. For
//      filled walls it votes with the CENTRELINE of the thick ink, never its
//      area: a line through a filled shape is a chord at whatever angle the
//      shape allows, and that is how a sofa became six diagonal "walls".
//
// Output is the same PixelSegment[] the wall builder already consumes (it can
// already merge + corner-snap arbitrary-angle segments).

import type { PixelSegment } from './autoTrace';
import { autoThreshold } from './autoTrace';
import { cleanPhoto, type CleanPhoto } from './photoPlan';
import { traceStrokes, type Stroke } from './strokeTrace';
import { wallsFromStrokes } from './photoWalls';
import { findSwings, type Swing } from './photoOpenings';

export interface TraceConfig {
  /** Luminance threshold 0..255; pixels darker than this are ink. */
  threshold: number;
  /** Minimum wall length in source px. */
  minLength: number;
  /** Minimum wall HALF-thickness in source px (rejects thin furniture/lines).
   *  Lower this for plans that draw exterior walls as a thin single stroke. */
  minHalfThickness: number;
  /** Largest processed dimension; the image is downscaled to this. */
  maxDim: number;
}

export const DEFAULT_CONFIG: TraceConfig = {
  threshold: 150,
  minLength: 40,
  minHalfThickness: 2.5,
  maxDim: 1000,
};

interface Bin {
  data: Uint8Array; // 1 = ink
  /** How dark each cell is (0 black - 255 paper), before thresholding. */
  lum: Uint8Array;
  w: number;
  h: number;
  scale: number; // source px per processed px
}

/**
 * Downscale and binarize.
 *
 * The downsample MIN-pools (darkest source pixel in each cell) rather than
 * point-sampling. Point sampling only looks at one source pixel per output
 * pixel, so on a high-resolution scan a 2-3px CAD line is hit on some rows and
 * missed on others: a continuous wall arrives at the Hough stage as a dashed
 * line and comes back as a dozen short fragments instead of one segment. Taking
 * the darkest pixel in the cell is the standard fix for binarizing line art —
 * a thin dark stroke can never fall between samples.
 */
function binarize(img: ImageData, threshold: number, maxDim: number): Bin {
  const scale = Math.max(1, Math.max(img.width, img.height) / maxDim);
  const w = Math.round(img.width / scale);
  const h = Math.round(img.height / scale);
  const data = new Uint8Array(w * h);
  const tone = new Uint8Array(w * h);
  const src = img.data;
  // Sample each cell's actual pixel extent. At non-integer scales,
  // round(scale) taps can skip a whole row containing a one-pixel
  // window or door leaf. Cap the work on unusually large originals.
  for (let y = 0; y < h; y++) {
    const top = Math.round(y * scale);
    const bottom = y + 1 === h ? img.height : Math.round((y + 1) * scale);
    const rows = Math.min(4, bottom - top);
    for (let x = 0; x < w; x++) {
      const left = Math.round(x * scale);
      const right = x + 1 === w ? img.width : Math.round((x + 1) * scale);
      const cols = Math.min(4, right - left);
      let lum = 255;
      for (let ty = 0; ty < rows; ty++) {
        const sy = top + Math.floor(ty * (bottom - top) / rows);
        for (let tx = 0; tx < cols; tx++) {
          const sx = left + Math.floor(tx * (right - left) / cols);
          const i = (sy * img.width + sx) * 4;
          // Transparent pixels are background (255), never ink.
          const l = src[i + 3] < 10 ? 255 : 0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2];
          if (l < lum) lum = l;
        }
      }
      data[y * w + x] = lum < threshold ? 1 : 0;
      tone[y * w + x] = lum;
    }
  }
  return { data, lum: tone, w, h, scale };
}

/**
 * Chamfer (3,4) distance transform: distance from each ink pixel to the nearest
 * background pixel, in units of ~3 per orthogonal step. Returns a Float array.
 */
function distanceTransform(bin: Bin): Float32Array {
  const { data, w, h } = bin;
  const INF = 1e9;
  const d = new Float32Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = data[i] ? INF : 0;
  // forward pass
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (d[i] === 0) continue;
      let m = d[i];
      if (x > 0) m = Math.min(m, d[i - 1] + 3);
      if (y > 0) m = Math.min(m, d[i - w] + 3);
      if (x > 0 && y > 0) m = Math.min(m, d[i - w - 1] + 4);
      if (x < w - 1 && y > 0) m = Math.min(m, d[i - w + 1] + 4);
      d[i] = m;
    }
  }
  // backward pass
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      if (d[i] === 0) continue;
      let m = d[i];
      if (x < w - 1) m = Math.min(m, d[i + 1] + 3);
      if (y < h - 1) m = Math.min(m, d[i + w] + 3);
      if (x < w - 1 && y < h - 1) m = Math.min(m, d[i + w + 1] + 4);
      if (x > 0 && y < h - 1) m = Math.min(m, d[i + w - 1] + 4);
      d[i] = m;
    }
  }
  return d;
}

/** Ink pixels whose stroke is at least `minHalf` px thick (the wall body). */
function thickMask(bin: Bin, dist: Float32Array, minHalf: number): Uint8Array {
  const out = new Uint8Array(bin.w * bin.h);
  const floor = minHalf * 3; // chamfer units
  for (let i = 0; i < out.length; i++) out[i] = dist[i] >= floor ? 1 : 0;
  return out;
}

/**
 * The centreline of the thick ink: pixels where the distance transform peaks
 * across the stroke, in at least one of the four directions.
 *
 * For a wall, which is a ribbon, that is one line down its middle at the wall's
 * own angle. For a filled shape that is NOT a ribbon (furniture, a stair
 * block, a north arrow) it is a short spine and four spurs to the corners, so
 * the shape can no longer vote for the long chords that cross its area.
 */
function ridgeMask(dist: Float32Array, w: number, h: number, minHalf: number): Uint8Array {
  const out = new Uint8Array(w * h);
  const floor = minHalf * 3; // chamfer units
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : dist[y * w + x]);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const d = dist[y * w + x];
      if (d < floor) continue;
      for (const [dx, dy] of RIDGE_DIRS) {
        const a = at(x - dx, y - dy);
        const b = at(x + dx, y + dy);
        // A peak, or one of the two equal middle pixels of an even-width stroke.
        if (d >= a && d >= b && (d > a || d > b)) {
          out[y * w + x] = 1;
          break;
        }
      }
    }
  }
  return out;
}
const RIDGE_DIRS: [number, number][] = [[1, 0], [0, 1], [1, 1], [1, -1]];

/**
 * Hough line-segment detection. Votes every mask pixel into a (theta, rho)
 * accumulator, finds peak lines, then for each peak gathers the mask pixels on
 * that line and splits them into segments (allowing small gaps). Pixels are
 * consumed as segments are taken so near-duplicate peaks don't re-detect the
 * same wall.
 *
 * With `dist` (the distance transform), `mask` is a centreline: each run is
 * then refitted by least squares, carries the stroke's measured thickness, and
 * is lengthened to the ink's own end.
 */
function houghSegments(
  mask: Uint8Array,
  w: number,
  h: number,
  scale: number,
  cfg: TraceConfig,
  baseThickness?: number,
  dist?: Float32Array,
): PixelSegment[] {
  const pts: number[] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (mask[y * w + x]) {
        pts.push(x, y);
      }
    }
  }
  if (pts.length === 0) return [];

  const numTheta = 180;
  const cosT = new Float32Array(numTheta);
  const sinT = new Float32Array(numTheta);
  for (let t = 0; t < numTheta; t++) {
    const a = (t * Math.PI) / numTheta;
    cosT[t] = Math.cos(a);
    sinT[t] = Math.sin(a);
  }
  const rhoMax = Math.ceil(Math.hypot(w, h));
  const rhoBins = 2 * rhoMax + 1;
  const acc = new Int32Array(numTheta * rhoBins);
  for (let p = 0; p < pts.length; p += 2) {
    const x = pts[p];
    const y = pts[p + 1];
    for (let t = 0; t < numTheta; t++) {
      const rho = Math.round(x * cosT[t] + y * sinT[t]) + rhoMax;
      acc[t * rhoBins + rho]++;
    }
  }

  // Candidate peaks: locally-maximal accumulator cells above a vote floor.
  const minVotes = Math.max(12, cfg.minLength / scale / 1.4);
  const peaks: { t: number; rho: number; v: number }[] = [];
  const tWin = 2;
  const rWin = 8;
  for (let t = 0; t < numTheta; t++) {
    for (let r = 0; r < rhoBins; r++) {
      const v = acc[t * rhoBins + r];
      if (v < minVotes) continue;
      let isMax = true;
      for (let dt = -tWin; dt <= tWin && isMax; dt++) {
        const tt = (t + dt + numTheta) % numTheta;
        for (let dr = -rWin; dr <= rWin; dr++) {
          const rr = r + dr;
          if (rr < 0 || rr >= rhoBins) continue;
          if (acc[tt * rhoBins + rr] > v) {
            isMax = false;
            break;
          }
        }
      }
      if (isMax) peaks.push({ t, rho: r - rhoMax, v });
    }
  }
  peaks.sort((a, b) => b.v - a.v);

  // Consume pixels as segments are extracted.
  const consumed = new Uint8Array(w * h);
  const idx = (x: number, y: number) => y * w + x;
  const minLenPx = cfg.minLength / scale;
  const maxGap = Math.max(6, minLenPx * 0.35);
  const tol = 1.6; // perpendicular distance to count a pixel on the line
  const segments: PixelSegment[] = [];

  for (const pk of peaks) {
    if (segments.length > 400) break;
    const ct = cosT[pk.t];
    const st = sinT[pk.t];
    // Line direction (perpendicular to the (ct,st) normal).
    const dx = -st;
    const dy = ct;
    // Gather on-line, not-yet-consumed pixels, keyed by their position along dir.
    const onLine: { s: number; x: number; y: number }[] = [];
    for (let p = 0; p < pts.length; p += 2) {
      const x = pts[p];
      const y = pts[p + 1];
      if (consumed[idx(x, y)]) continue;
      if (Math.abs(x * ct + y * st - pk.rho) <= tol) {
        onLine.push({ s: x * dx + y * dy, x, y });
      }
    }
    if (onLine.length < minLenPx * 0.5) continue;
    onLine.sort((a, b) => a.s - b.s);
    // Split into runs separated by gaps larger than maxGap.
    let runStart = 0;
    const flushRun = (a: number, b: number) => {
      const first = onLine[a];
      const last = onLine[b];
      const len = Math.hypot(last.x - first.x, last.y - first.y);
      if (dist) {
        const run = followStroke(onLine.slice(a, b + 1), pts, consumed, w, maxGap, tol);
        const seg = centrelineSegment(run, 0, run.length - 1, dx, dy, dist, w, scale, minLenPx);
        if (!seg) return;
        for (const p of run) consumed[idx(p.x, p.y)] = 1;
        segments.push(seg);
        return;
      }
      if (len < minLenPx) return;
      for (let k = a; k <= b; k++) consumed[idx(onLine[k].x, onLine[k].y)] = 1;
      segments.push({
        x1: first.x * scale,
        y1: first.y * scale,
        x2: last.x * scale,
        y2: last.y * scale,
        thickness: baseThickness ?? Math.max(4, cfg.minHalfThickness * 2 * scale),
      });
    };
    for (let k = 1; k < onLine.length; k++) {
      if (onLine[k].s - onLine[k - 1].s > maxGap) {
        flushRun(runStart, k - 1);
        runStart = k;
      }
    }
    flushRun(runStart, onLine.length - 1);
  }

  return segments;
}

/**
 * One wall from a run of centreline pixels.
 *
 * The Hough peak only says the pixels lie within a pixel or two of a line at a
 * whole number of degrees, and taking the run's first and last pixel as the
 * wall's ends tilts it by whatever those two happen to be off. A least-squares
 * fit through ALL of them gives the wall's real line.
 *
 * A centreline stops half a wall short of the wall's end (the ridge needs ink
 * on both sides), so each end is pushed out to the ink's edge: a door or a
 * window then measures jamb to jamb.
 *
 * Returns null for a run that is not a wall: too short, no longer than it is
 * thick (the corner spurs of a filled shape, and its stubby spine), or not one
 * straight stroke at all (see `crossesStrokes`). A refused run leaves its
 * pixels for the peaks that follow.
 */
function centrelineSegment(
  onLine: { s: number; x: number; y: number }[],
  a: number,
  b: number,
  dirX: number,
  dirY: number,
  dist: Float32Array,
  w: number,
  scale: number,
  minLenPx: number,
): Seg2 | null {
  const n = b - a + 1;
  if (n < 3) return null;
  let mx = 0;
  let my = 0;
  for (let k = a; k <= b; k++) {
    mx += onLine[k].x;
    my += onLine[k].y;
  }
  mx /= n;
  my /= n;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  const halves: number[] = [];
  for (let k = a; k <= b; k++) {
    const px = onLine[k].x - mx;
    const py = onLine[k].y - my;
    sxx += px * px;
    sxy += px * py;
    syy += py * py;
    halves.push(dist[onLine[k].y * w + onLine[k].x] / 3);
  }
  const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  let ux = Math.cos(ang);
  let uy = Math.sin(ang);
  if (ux * dirX + uy * dirY < 0) {
    ux = -ux;
    uy = -uy;
  }
  if (crossesStrokes(onLine, a, b, ang)) return null;
  let lo = Infinity;
  let hi = -Infinity;
  let loHalf = 0;
  let hiHalf = 0;
  for (let k = a; k <= b; k++) {
    const t = (onLine[k].x - mx) * ux + (onLine[k].y - my) * uy;
    const half = dist[onLine[k].y * w + onLine[k].x] / 3;
    if (t < lo) {
      lo = t;
      loHalf = half;
    }
    if (t > hi) {
      hi = t;
      hiHalf = half;
    }
  }
  // A filled wall has a centreline pixel at every step along it. Blobs in a
  // row - where the hatching of a poche wall meets its faces - have one in
  // every few, and are the marks of an outlined wall, not a wall's body.
  const steps = new Set<number>();
  for (let k = a; k <= b; k++) steps.add(Math.round((onLine[k].x - mx) * ux + (onLine[k].y - my) * uy));
  if (steps.size < 0.75 * (hi - lo + 1)) return null;
  halves.sort((p, q) => p - q);
  const median = halves[halves.length >> 1];
  // The stroke's width where it is widest for any length: a spur ramps from
  // nothing up to the shape's half-width, so this is what exposes it.
  const widest = halves[Math.min(halves.length - 1, Math.floor(halves.length * 0.9))];
  // Out to the ink's edge, but by no more than the wall's own half-width: at a
  // junction the distance transform swells with the wall being met.
  lo -= Math.max(0, Math.min(loHalf, median) - 0.5);
  hi += Math.max(0, Math.min(hiHalf, median) - 0.5);
  const len = hi - lo;
  if (len < minLenPx) return null;
  if (len < 1.25 * (2 * widest - 1)) return null;
  return {
    x1: (mx + ux * lo) * scale,
    y1: (my + uy * lo) * scale,
    x2: (mx + ux * hi) * scale,
    y2: (my + uy * hi) * scale,
    thickness: Math.max(1, 2 * median - 1) * scale,
    widest: Math.max(1, 2 * widest - 1) * scale,
  };
}

/**
 * Follow a stroke past the end of the Hough line that found it.
 *
 * A peak's line is at a whole number of degrees and takes the pixels within a
 * pixel or two of it. A centreline one pixel wide on a scan 1.5 degrees off
 * square stays inside that band for a third of a long wall, and the peaks
 * either side of it are suppressed as the same line: the rest of the wall was
 * never traced. So fit the pixels found, gather again along the FITTED line,
 * and repeat until the stroke stops growing - it is then followed at its own
 * angle, whatever that is.
 */
function followStroke(
  seed: { s: number; x: number; y: number }[],
  pts: number[],
  consumed: Uint8Array,
  w: number,
  maxGap: number,
  tol: number,
): { s: number; x: number; y: number }[] {
  let run = seed;
  for (let pass = 0; pass < 6 && run.length >= 3; pass++) {
    let mx = 0;
    let my = 0;
    for (const p of run) {
      mx += p.x;
      my += p.y;
    }
    mx /= run.length;
    my /= run.length;
    const ang = fitAngle(run, 0, run.length - 1);
    const ux = Math.cos(ang);
    const uy = Math.sin(ang);
    const near: { s: number; x: number; y: number }[] = [];
    for (let p = 0; p < pts.length; p += 2) {
      const x = pts[p];
      const y = pts[p + 1];
      if (consumed[y * w + x]) continue;
      if (Math.abs((y - my) * ux - (x - mx) * uy) <= tol) near.push({ s: (x - mx) * ux + (y - my) * uy, x, y });
    }
    near.sort((p, q) => p.s - q.s);
    // The unbroken stretch around the middle of what we already have.
    let at = 0;
    for (let k = 1; k < near.length; k++) if (Math.abs(near[k].s) < Math.abs(near[at].s)) at = k;
    let lo = at;
    let hi = at;
    while (lo > 0 && near[lo].s - near[lo - 1].s <= maxGap) lo--;
    while (hi + 1 < near.length && near[hi + 1].s - near[hi].s <= maxGap) hi++;
    if (hi - lo + 1 <= run.length) break;
    run = near.slice(lo, hi + 1);
  }
  return run;
}

/** Direction of the least-squares line through pixels a..b of a run. */
function fitAngle(onLine: { x: number; y: number }[], a: number, b: number): number {
  const n = b - a + 1;
  let mx = 0;
  let my = 0;
  for (let k = a; k <= b; k++) {
    mx += onLine[k].x;
    my += onLine[k].y;
  }
  mx /= n;
  my /= n;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let k = a; k <= b; k++) {
    const px = onLine[k].x - mx;
    const py = onLine[k].y - my;
    sxx += px * px;
    sxy += px * py;
    syy += py * py;
  }
  return 0.5 * Math.atan2(2 * sxy, sxx - syy);
}

/**
 * Whether a run is a line laid ACROSS two strokes instead of along one.
 *
 * A Hough line takes every pixel within a pixel or two of it. Two parallel
 * strokes a little out of line with each other - a wall that jogs sideways, a
 * wall and the worktop edge beyond its end - both fit inside the band of a
 * line tilted from one to the other, and that line outvotes either stroke.
 * It came back as a wall a few degrees off true through neither.
 *
 * One stroke runs the way its line does from end to end. Here each half runs
 * its own way, both turned to the same side of the whole, by more than pixels
 * alone could account for over that length.
 */
function crossesStrokes(onLine: { x: number; y: number }[], a: number, b: number, ang: number): boolean {
  const n = b - a + 1;
  if (n < 12) return false;
  const mid = a + (n >> 1);
  const turn = (half: number) => {
    let d = half - ang;
    while (d > Math.PI / 2) d -= Math.PI;
    while (d <= -Math.PI / 2) d += Math.PI;
    return d;
  };
  const d1 = turn(fitAngle(onLine, a, mid - 1));
  const d2 = turn(fitAngle(onLine, mid, b));
  // Never finer than the Hough's own one-degree steps: on a scan a degree or
  // so off square the band of a peak cuts a long wall's centreline on a
  // slant, and each half of what it cut leans a little the same way.
  const tol = Math.max(Math.atan2(1.5, n / 2), (1.5 * Math.PI) / 180);
  return d1 * d2 > 0 && Math.abs(d1) > tol && Math.abs(d2) > tol;
}

/**
 * Drop filled shapes that are not walls, by the plan's own ruler.
 *
 * A sofa or a worktop drawn as a filled block has a spine like a short, fat
 * wall. Nothing in its shape says otherwise, but the plan does: its walls have
 * a thickness, and the long ribbons (six times longer than thick, which only
 * a wall is) say what it is. Anything much fatter than the fattest of those,
 * and not long itself, is furniture.
 *
 * "Fatter" is judged where the stroke is WIDEST. The spurs of a filled shape
 * run from a corner, where the shape is thin, to its middle, where it is not;
 * on average they look like a wall, and two of them corner to corner make a
 * long diagonal one. A wall is as wide at its widest as anywhere else, bar the
 * modest swelling where it meets another wall.
 */
function dropOddWidths(segs: Seg2[]): Seg2[] {
  const ribbons = segs.filter((s) => segLen(s) >= 6 * s.thickness);
  if (ribbons.length === 0) return segs;
  // Length-weighted 90th percentile: one freak ribbon does not set the ruler.
  const wall = byLength90(ribbons.map((s) => ({ value: s.thickness, length: segLen(s) })));
  // And the other way: no wall is a seventh as thick as the plan's main walls.
  // A stroke that thin is a line - the edge of a worktop, a tread, a frame -
  // that happened to be drawn heavily enough to measure.
  return segs.filter((s) => {
    const widest = s.widest ?? s.thickness;
    const length = segLen(s);
    // A short stroke that flares out along much of its length is
    // usually the spine of a fitting. Uniform short jambs stay.
    if (widest > 1.6 * s.thickness && length < 2.5 * widest) return false;
    return s.thickness >= 0.15 * wall && (widest <= 1.6 * wall || length >= 6 * s.thickness);
  });
}

/** The value 90% of the total length lies at or below. */
function byLength90(items: { value: number; length: number }[]): number {
  const ranked = [...items].sort((p, q) => p.value - q.value);
  let total = 0;
  for (const r of ranked) total += r.length;
  let run = 0;
  for (const r of ranked) {
    run += r.length;
    if (run >= total * 0.9) return r.value;
  }
  return ranked[ranked.length - 1].value;
}

/**
 * Walls are drawn in one tone, and the long ribbons say which. A threshold has
 * to sit above it, so whatever is filled in a tone between the walls and the
 * paper comes through as thick ink too: a worktop, a sofa, a shaded shower
 * tray. This is the palest a cell can be and still count as wall: halfway
 * from the walls' tone to the threshold - past that it has more in common
 * with what the threshold only just let in.
 */
function palestWall(segs: Seg2[], bin: Bin, threshold: number): number {
  const ribbons = segs.filter((s) => segLen(s) >= 6 * s.thickness);
  if (ribbons.length === 0) return threshold;
  const wall = byLength90(ribbons.map((s) => ({ value: strokeTone(bin, s), length: segLen(s) })));
  return wall + 0.5 * (threshold - wall);
}

/**
 * Strokes clearly paler than the walls are filled furniture, however long: a
 * worktop along a wall is as long for its width as the wall is. The walls set
 * the tone by length, so a plan that draws its partitions lighter than its
 * outer walls keeps them as long as they are a tenth of what is drawn.
 */
function dropPaleStrokes(segs: Seg2[], bin: Bin, palest: number): Seg2[] {
  return segs.filter((s) => strokeTone(bin, s) <= palest);
}

/** The sheet with only what is as dark as the walls left on it. */
function wallToned(bin: Bin, palest: number): Bin {
  const data = new Uint8Array(bin.data.length);
  for (let i = 0; i < data.length; i++) data[i] = bin.data[i] && bin.lum[i] <= palest ? 1 : 0;
  return { ...bin, data };
}

/**
 * Whether the filled strokes amount to a building: ribbons adding up to half
 * the way round everything drawn on the sheet. A plan with filled walls but
 * a great deal of thin ink besides - dimension chains, tiles, furniture - has
 * a small SHARE of thick ink and walls all the same.
 */
function networkShare(segs: Seg2[], bin: Bin): number {
  let x0 = bin.w;
  let y0 = bin.h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < bin.h; y++) {
    for (let x = 0; x < bin.w; x++) {
      if (!bin.data[y * bin.w + x]) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < x0) return 0;
  let ribbons = 0;
  for (const s of segs) if (segLen(s) >= 6 * s.thickness) ribbons += segLen(s);
  return ribbons / Math.max(1, (x1 - x0 + (y1 - y0)) * bin.scale);
}

/** Median darkness along a stroke's centreline. */
function strokeTone(bin: Bin, s: Seg2): number {
  const sc = bin.scale;
  const n = Math.max(2, Math.round(segLen(s) / sc));
  const tones: number[] = [];
  for (let k = 0; k <= n; k++) {
    const x = Math.round((s.x1 + ((s.x2 - s.x1) * k) / n) / sc);
    const y = Math.round((s.y1 + ((s.y2 - s.y1) * k) / n) / sc);
    if (x >= 0 && y >= 0 && x < bin.w && y < bin.h) tones.push(bin.lum[y * bin.w + x]);
  }
  if (tones.length === 0) return 255;
  tones.sort((p, q) => p - q);
  return tones[tones.length >> 1];
}

interface Seg2 {
  x1: number; y1: number; x2: number; y2: number; thickness: number;
  /** Stretches of this segment with no ink under them, as fractions along it
   *  (x1,y1 -> x2,y2): what merging bridged. */
  gaps?: [number, number][];
  /** Filled walls only, before merging: the stroke's width where it is widest. */
  widest?: number;
}

const segLen = (s: Seg2) => Math.hypot(s.x2 - s.x1, s.y2 - s.y1);
/** Angle of a segment in [0, π) (undirected). */
function segAngle(s: Seg2): number {
  let a = Math.atan2(s.y2 - s.y1, s.x2 - s.x1);
  if (a < 0) a += Math.PI;
  if (a >= Math.PI) a -= Math.PI;
  return a;
}
function angleDiff(a: number, b: number): number {
  let d = Math.abs(a - b);
  if (d > Math.PI / 2) d = Math.PI - d;
  return d;
}

/**
 * Collapse the many fragments Hough produces (both edges of a wall, broken
 * runs) into one clean centreline per wall: cluster segments that are nearly
 * parallel, close perpendicular (within ~a wall thickness) and overlapping
 * along their shared direction, then refit each cluster to a single segment.
 */
function mergeColinear(
  segs: Seg2[],
  angleTol: number,
  perpTol: number | ((a: Seg2, b: Seg2) => number),
  gapTol: number,
  /** Both ends of a member must lie on the base line, not just its middle. */
  wholeOnLine = false,
  /** Whether a break wider than `gapTol` (up to four times it) may be bridged. */
  glazed?: (gap: Seg2) => boolean,
): Seg2[] {
  const perpOf = typeof perpTol === 'number' ? () => perpTol : perpTol;
  // The stretches of a segment that have ink under them, along `proj`.
  const inked = (s: Seg2, proj: (x: number, y: number) => number): [number, number][] => {
    const p1 = proj(s.x1, s.y1);
    const p2 = proj(s.x2, s.y2);
    const cuts = [0, ...(s.gaps ?? []).flat(), 1];
    const out: [number, number][] = [];
    for (let k = 0; k + 1 < cuts.length; k += 2) {
      const a = p1 + (p2 - p1) * cuts[k];
      const b = p1 + (p2 - p1) * cuts[k + 1];
      if (Math.abs(b - a) > 1e-6) out.push([Math.min(a, b), Math.max(a, b)]);
    }
    return out;
  };
  const used = new Array(segs.length).fill(false);
  // Longest first so clusters seed on the strongest evidence.
  const order = segs.map((_, i) => i).sort((a, b) => segLen(segs[b]) - segLen(segs[a]));
  const out: Seg2[] = [];

  for (const i of order) {
    if (used[i]) continue;
    used[i] = true;
    const base = segs[i];
    const ang = segAngle(base);
    const dx = Math.cos(ang);
    const dy = Math.sin(ang);
    // Normal of the base line, and its offset, used to test perpendicular gap.
    const nx = -dy;
    const ny = dx;
    const baseOff = base.x1 * nx + base.y1 * ny;
    const cluster = [base];

    // Project a point onto the base direction.
    const proj = (x: number, y: number) => x * dx + y * dy;
    let lo = Math.min(proj(base.x1, base.y1), proj(base.x2, base.y2));
    let hi = Math.max(proj(base.x1, base.y1), proj(base.x2, base.y2));
    // Member spans along the line, to measure how much of the final segment is
    // actually backed by ink (vs bridged across empty space).
    const spans: [number, number][] = inked(base, proj);
    const hasGlazing = (a: number, b: number, thickness: number) => {
      if (!glazed) return false;
      const origin = proj(base.x1, base.y1);
      return glazed({
        x1: base.x1 + dx * (a - origin), y1: base.y1 + dy * (a - origin),
        x2: base.x1 + dx * (b - origin), y2: base.y1 + dy * (b - origin),
        thickness,
      });
    };

    let grew = true;
    while (grew) {
      grew = false;
      for (const j of order) {
        if (used[j]) continue;
        const s = segs[j];
        if (angleDiff(ang, segAngle(s)) > angleTol) continue;
        // perpendicular distance of both endpoints to the base line
        const o1 = s.x1 * nx + s.y1 * ny - baseOff;
        const o2 = s.x2 * nx + s.y2 * ny - baseOff;
        // A measured centreline is on the base's line with both its ends or it
        // is another wall: judged by its middle, a short stroke a few degrees
        // off true reached across a room for a wall five pixels to one side,
        // and the two came back as one long wall on the short one's slant.
        const away = wholeOnLine ? Math.max(Math.abs(o1), Math.abs(o2)) : Math.abs((o1 + o2) / 2);
        if (away > perpOf(base, s)) continue;
        const p1 = proj(s.x1, s.y1);
        const p2 = proj(s.x2, s.y2);
        const slo = Math.min(p1, p2);
        const shi = Math.max(p1, p2);
        // overlapping or within gapTol along the line
        if (shi < lo - gapTol || slo > hi + gapTol) {
          if (!glazed || shi < lo - 4 * gapTol || slo > hi + 4 * gapTol) continue;
          // The break itself, on the base's line.
          const [g0, g1] = shi < lo ? [shi, lo] : [hi, slo];
          if (!hasGlazing(g0, g1, Math.max(base.thickness, s.thickness))) continue;
        }
        used[j] = true;
        cluster.push(s);
        spans.push(...inked(s, proj));
        lo = Math.min(lo, slo);
        hi = Math.max(hi, shi);
        grew = true;
      }
    }

    // Coverage: union of member spans vs the full extent. A real wall is mostly
    // covered; a line bridged across empty space (a false merge of far, aligned
    // fragments) is not — drop those.
    spans.sort((a, b) => a[0] - b[0]);
    let covered = 0;
    let cs = spans[0][0];
    let ce = spans[0][1];
    // What the merge bridges: the stretches between inked spans.
    const gaps: [number, number][] = [];
    for (let k = 1; k < spans.length; k++) {
      if (spans[k][0] <= ce) ce = Math.max(ce, spans[k][1]);
      else {
        covered += ce - cs;
        gaps.push([ce, spans[k][0]]);
        [cs, ce] = spans[k];
      }
    }
    covered += ce - cs;
    // A wide window can occupy most of its wall. Its glazing supports
    // the join even though the gap must remain open in the final plan.
    if (glazed && covered < (hi - lo) / 2) {
      for (const [a, b] of gaps) {
        if (hasGlazing(a, b, base.thickness)) covered += b - a;
      }
    }
    if (hi - lo > 1 && covered / (hi - lo) < 0.5) {
      // Reject the bridge, not the measured wall sections on either side.
      if (wholeOnLine) out.push(...cluster);
      continue;
    }

    // Refit: centreline = average perpendicular offset, extent = [lo, hi].
    let offSum = 0;
    let wSum = 0;
    let thick = 0;
    let offMin = Infinity;
    let offMax = -Infinity;
    for (const s of cluster) {
      const w = segLen(s) || 1;
      const o = ((s.x1 * nx + s.y1 * ny) + (s.x2 * nx + s.y2 * ny)) / 2;
      offSum += o * w;
      wSum += w;
      thick = Math.max(thick, s.thickness);
      offMin = Math.min(offMin, o);
      offMax = Math.max(offMax, o);
    }
    const off = offSum / wSum;
    // Perpendicular spread of the cluster measures the real wall thickness:
    // for a filled wall it's the band width Hough sampled; for a CAD-style
    // double-line wall it's the gap between the two strokes.
    const spread = offMax - offMin;
    if (spread > thick) thick = spread + Math.min(4, thick);
    // A point on the centreline: base point shifted to the averaged offset.
    const cx = base.x1 + nx * (off - baseOff);
    const cy = base.y1 + ny * (off - baseOff);
    const originProj = proj(cx, cy);
    const merged: Seg2 = {
      x1: cx + dx * (lo - originProj),
      y1: cy + dy * (lo - originProj),
      x2: cx + dx * (hi - originProj),
      y2: cy + dy * (hi - originProj),
      thickness: thick,
    };
    if (gaps.length && hi - lo > 1e-6) {
      merged.gaps = gaps.map(([g0, g1]) => [(g0 - lo) / (hi - lo), (g1 - lo) / (hi - lo)]);
    }
    out.push(merged);
  }
  return out;
}

/**
 * Snap segments to the plan's dominant rotation frame. Scans and photos are
 * rarely perfectly square; walls that are really parallel/perpendicular come
 * out of Hough a degree or two apart, which leaves sloppy corners. Fold all
 * angles mod 90°, find the plan's rotation, and rotate every segment (about
 * its midpoint) whose angle is within `tolDeg` of one of the frame's two axes
 * onto that axis exactly.
 *
 * The rotation is the MODE of the folded angles, not their mean. A mean is
 * dragged by everything that is not a wall: thirty short strokes at assorted
 * angles moved it 1.5° on a plan drawn dead square, and since every true wall
 * was then "within tolerance of the frame", every one of them was rotated by
 * 1.5° - a 5 m wall ended 13 cm out of line with its own ink. The mode is
 * where the length is: the walls agree with each other and nothing else does.
 */
function rectifyAngles(segs: Seg2[], tolDeg = 4): { segs: Seg2[]; theta0: number } {
  if (segs.length === 0) return { segs, theta0: 0 };
  const theta0 = dominantFrame(segs);
  const tol = (tolDeg * Math.PI) / 180;
  const snapped = segs.map((s) => {
    const a = segAngle(s);
    let best = a;
    let bestD = Infinity;
    for (let k = 0; k < 2; k++) {
      const cand = (theta0 + (k * Math.PI) / 2) % Math.PI;
      const d = angleDiff(a, cand);
      if (d < bestD) {
        bestD = d;
        best = cand;
      }
    }
    if (bestD < 1e-6 || bestD > tol) return s;
    const mx = (s.x1 + s.x2) / 2;
    const my = (s.y1 + s.y2) / 2;
    const half = segLen(s) / 2;
    let dx = Math.cos(best);
    let dy = Math.sin(best);
    // Preserve the segment's original direction sense.
    if ((s.x2 - s.x1) * dx + (s.y2 - s.y1) * dy < 0) {
      dx = -dx;
      dy = -dy;
    }
    return { ...s, x1: mx - dx * half, y1: my - dy * half, x2: mx + dx * half, y2: my + dy * half };
  });
  return { segs: snapped, theta0 };
}

/**
 * The plan's rotation in [0, π/2): the direction most wall length agrees on,
 * folded mod 90°.
 */
function dominantFrame(segs: Seg2[]): number {
  const BINS = 360; // quarter-degree bins over the 90° fold
  const hist = new Float64Array(BINS);
  const folded = (s: Seg2) => {
    const d = ((segAngle(s) * 180) / Math.PI) % 90;
    return d < 0 ? d + 90 : d;
  };
  for (const s of segs) hist[Math.min(BINS - 1, Math.floor(folded(s) * 4))] += segLen(s);
  // Smooth over +-1.5° (circular) and take the heaviest window.
  let best = 0;
  let bestSum = -1;
  for (let i = 0; i < BINS; i++) {
    let sum = 0;
    for (let k = -6; k <= 6; k++) sum += hist[(i + k + BINS) % BINS];
    if (sum > bestSum) {
      bestSum = sum;
      best = i;
    }
  }
  if (bestSum <= 0) return 0;
  const centre = (best + 0.5) / 4;
  // Refine: length-weighted mean of the segments within 2° of that peak.
  let sum = 0;
  let weight = 0;
  for (const s of segs) {
    let off = folded(s) - centre;
    if (off > 45) off -= 90;
    if (off < -45) off += 90;
    if (Math.abs(off) > 2) continue;
    sum += off * segLen(s);
    weight += segLen(s);
  }
  let deg = centre + (weight > 0 ? sum / weight : 0);
  deg = ((deg % 90) + 90) % 90;
  // Under 0.3° either way is the sheet's own axes: that is below what a traced
  // wall's angle can be trusted to, and a drawing exported square should give
  // walls that are exactly horizontal and vertical. A real scan tilt is larger.
  if (deg < 0.3 || deg > 89.7) return 0;
  return (deg * Math.PI) / 180;
}

/**
 * Count how many perpendicular offset rows around a segment carry ink.
 * A single-stroke wall lights 2-3 rows, an outlined (double-line) wall two
 * small groups, but a row of TEXT smears ink across most of the band — that's
 * the tell that lets lines-mode drop label rows it can't distinguish by
 * length or connectivity.
 */
function activeProfileRows(bin: Bin, s: Seg2, radius = 10): number {
  const sc = bin.scale;
  const x1 = s.x1 / sc;
  const y1 = s.y1 / sc;
  const x2 = s.x2 / sc;
  const y2 = s.y2 / sc;
  const len = Math.hypot(x2 - x1, y2 - y1);
  if (len < 4) return 0;
  const ux = (x2 - x1) / len;
  const uy = (y2 - y1) / len;
  const nx = -uy;
  const ny = ux;
  const counts = new Array(2 * radius + 1).fill(0);
  const step = Math.max(1, len / 200);
  for (let t = 0; t <= len; t += step) {
    const bx = x1 + ux * t;
    const by = y1 + uy * t;
    for (let o = -radius; o <= radius; o++) {
      const x = Math.round(bx + nx * o);
      const y = Math.round(by + ny * o);
      if (x < 0 || y < 0 || x >= bin.w || y >= bin.h) continue;
      if (bin.data[y * bin.w + x]) counts[o + radius]++;
    }
  }
  const max = Math.max(...counts);
  if (max === 0) return 0;
  let active = 0;
  for (const c of counts) if (c > max * 0.3) active++;
  return active;
}

/** Perpendicular distance from a point to a segment (clamped to its extent). */
function pointToSeg(px: number, py: number, s: Seg2): number {
  const dx = s.x2 - s.x1;
  const dy = s.y2 - s.y1;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-6) return Math.hypot(px - s.x1, py - s.y1);
  let t = ((px - s.x1) * dx + (py - s.y1) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (s.x1 + t * dx), py - (s.y1 + t * dy));
}

/**
 * Keep the main wall network and discard small disconnected islands. Walls form
 * one big connected component (perimeter + interior all meet); furniture, label
 * text and stray dimension marks form their own little clusters that don't touch
 * the walls. Group segments by touch, then keep the component with the most
 * total length, plus other groups anchored by strong wall evidence.
 */
function networkCleanup(segs: Seg2[], tol: number, keepLong: number): Seg2[] {
  const n = segs.length;
  if (n === 0) return segs;
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (a: number): number => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]];
      a = parent[a];
    }
    return a;
  };
  const touch = (a: Seg2, b: Seg2, limit = tol): boolean =>
    pointToSeg(a.x1, a.y1, b) <= limit ||
    pointToSeg(a.x2, a.y2, b) <= limit ||
    pointToSeg(b.x1, b.y1, a) <= limit ||
    pointToSeg(b.x2, b.y2, a) <= limit;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (find(i) !== find(j) && touch(segs[i], segs[j])) parent[find(i)] = find(j);
    }
  }
  // Total length per component; pick the heaviest as the wall network.
  const lenByRoot = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    lenByRoot.set(r, (lenByRoot.get(r) ?? 0) + segLen(segs[i]));
  }
  let bestRoot = -1;
  let bestLen = -1;
  for (const [r, l] of lenByRoot) {
    if (l > bestLen) {
      bestLen = l;
      bestRoot = r;
    }
  }
  const keep = new Set<number>([bestRoot]);
  if (Number.isFinite(keepLong)) {
    // When the drawing splits across openings, a long wall is an anchor
    // for the short returns meeting it, just as in the largest component.
    for (let i = 0; i < n; i++) {
      if (segLen(segs[i]) >= keepLong) keep.add(find(i));
    }
  } else {
    // Keep a nearby outlined wing with substantial connected linework.
    // A rectangular sheet border alone has just four strokes.
    const main = segs.filter((_, i) => find(i) === bestRoot);
    for (const [root, length] of lenByRoot) {
      if (root === bestRoot || length < bestLen * 0.4) continue;
      const wing = segs.filter((_, i) => find(i) === root);
      if (wing.length >= 5 && wing.some((s) => main.some((m) => touch(s, m, 3 * tol)))) keep.add(root);
    }
  }
  return segs.filter((_, i) => keep.has(find(i)));
}

/**
 * Turn what merging bridged into doors and windows, so a wall drawn through an
 * opening closes its room without sealing the opening.
 *
 * Only for filled walls: there a break in the thick ink is a break in the wall.
 * In an outlined plan every stroke is thin, a break can be a label printed
 * over the line, and nothing measures the wall - those are bridged as before.
 *
 * Glazing is drawn: a window keeps a line running along the wall from one
 * side of the gap to the other, a doorway does not (its leaf and swing lie
 * outside the wall). Any ink will not do as the test - the width printed over
 * a doorway is ink between the wall's faces too. A break narrower than the
 * wall is thick is not an opening at all.
 */
function markOpenings(
  segs: Seg2[],
  bin: Bin,
  cfg: TraceConfig,
  mode: 'solid' | 'lines',
  palest: number,
): PixelSegment[] {
  return segs.map((s) => {
    const { gaps, ...wall } = s;
    if (!gaps?.length || mode !== 'solid') return wall;
    const len = segLen(s);
    const least = Math.max(1.5 * s.thickness, 0.5 * cfg.minLength);
    const openings: NonNullable<PixelSegment['openings']> = [];
    for (const gap of gaps) {
      for (const [from, to] of clearStretches(bin, s, gap[0], gap[1], palest, least)) {
        if ((to - from) * len < least) continue;
        const glazed = tracesWindow(bin, s, from, to) && !hasDoorSwing(bin, s, from, to);
        openings.push({ from, to, kind: glazed ? 'window' : 'door' });
      }
    }
    return openings.length ? { ...wall, openings } : wall;
  });
}

/**
 * A bridged stretch is not all opening. Where furniture in a paler tone lies
 * against both faces of a wall, the wall is lost inside one wide blob and its
 * centreline is not found there, though the wall is plainly drawn. Walk in
 * from each end of the stretch for as long as the wall's body is there - a
 * band of its own tone through its middle - and keep what is left. A window's
 * glazing lines are a pixel or two wide and do not pass for a body; nor is the
 * measured thickness asked for in full, since the furniture that hid the wall
 * is what padded that measurement.
 */
function clearStretches(
  bin: Bin, s: Seg2, from: number, to: number, palest: number, minOpening = Infinity,
): [number, number][] {
  const sc = bin.scale;
  const len = segLen(s) / sc;
  if (len < 1) return [[from, to]];
  const ux = (s.x2 - s.x1) / sc / len;
  const uy = (s.y2 - s.y1) / sc / len;
  const half = Math.max(1, Math.round(s.thickness / sc / 2));
  const need = Math.max(3, Math.round((0.4 * s.thickness) / sc));
  const dark = (bx: number, by: number, o: number) => {
    const x = Math.round(bx - uy * o);
    const y = Math.round(by + ux * o);
    return x >= 0 && y >= 0 && x < bin.w && y < bin.h && bin.lum[y * bin.w + x] <= palest;
  };
  const body = (t: number, width = need): boolean => {
    const bx = s.x1 / sc + ux * t;
    const by = s.y1 / sc + uy * t;
    // The widest unbroken dark band across the wall that passes within a
    // pixel of its centreline.
    let best = 0;
    for (let o = -half; o <= half; ) {
      if (!dark(bx, by, o)) {
        o++;
        continue;
      }
      let end = o;
      while (end + 1 <= half && dark(bx, by, end + 1)) end++;
      if (o <= 1 && end >= -1) best = Math.max(best, end - o + 1);
      o = end + 1;
    }
    return best >= width;
  };
  let a = from * len;
  let b = to * len;
  while (a < b && body(a)) a += 1;
  while (b > a && body(b)) b -= 1;
  // A thin glazing stroke can prolong a ridge into the opening when a
  // scan is tilted. Recover the jamb only if solid wall ink resumes
  // within one thickness. Never extend a gap beyond the traced wall.
  if (sc > 1 && b - a >= minOpening / sc && tracesWindow(bin, s, a / len, b / len)) {
    const limit = Math.ceil(s.thickness / sc);
    // Keep an extension on its own side of any intervening pier.
    const left = s.gaps?.some(([, end]) => end <= from && (from - end) * len <= 2 * limit);
    const right = s.gaps?.some(([start]) => start >= to && (start - to) * len <= 2 * limit);
    for (let d = 1; !left && d <= limit && a - d >= 0; d++) {
      if (body(a - d)) {
        if (d >= 4 && lineAcross(bin, s, (a - d) / len, a / len) >= 0.8) a -= d - 1;
        break;
      }
    }
    for (let d = 1; !right && d <= limit && b + d <= len; d++) {
      if (body(b + d)) {
        if (d >= 4 && lineAcross(bin, s, b / len, (b + d) / len) >= 0.8) b += d - 1;
        break;
      }
    }
  }
  // A post or the end of a partition can be shorter than the minimum
  // wall length. The merge will have bridged it along with both windows.
  // Require sustained wall-depth ink, not a label or a glazing line.
  const ranges: [number, number][] = [];
  const minGap = minOpening / sc;
  const postDepth = Math.max(4, Math.ceil(0.7 * s.thickness / sc));
  const postWidth = Math.max(4, Math.ceil(0.6 * s.thickness / sc));
  for (let t = a + minGap; t <= b - minGap - postWidth; t++) {
    if (!body(t, postDepth)) continue;
    const start = t;
    while (t < b && body(t, postDepth)) t++;
    if (t - start < postWidth || b - t < minGap) continue;
    ranges.push([a / len, start / len]);
    a = t;
    t += minGap - 1;
  }
  ranges.push([a / len, b / len]);
  return ranges;
}

/**
 * Run a filled wall on to the wall it is heading for, when what lies between
 * is an opening or the wall itself.
 *
 * A wall's centreline stops where a doorway begins, and also where furniture
 * in a paler tone swallows the wall into one wide blob. Either way the room
 * behind it is left open. The stretch from the wall's end to the face of the
 * wall ahead is read from the image: where the wall's body is drawn it is
 * wall, and what is left clear is the opening. Spans beyond a doorway
 * require visible glazing and cannot be longer than the wall itself.
 */
function reachAcross(segs: Seg2[], bin: Bin, palest: number, reach: number): Seg2[] {
  return segs.map((s) => {
    let out = s;
    for (const end of [1, 2] as const) out = reachFrom(out, end, s, segs, bin, palest, reach);
    return out;
  });
}

function reachFrom(
  s: Seg2,
  end: 1 | 2,
  self: Seg2,
  segs: Seg2[],
  bin: Bin,
  palest: number,
  reach: number,
): Seg2 {
  const len = segLen(s);
  if (len < 1e-6) return s;
  const ex = end === 1 ? s.x1 : s.x2;
  const ey = end === 1 ? s.y1 : s.y2;
  const ux = ((end === 1 ? s.x1 - s.x2 : s.x2 - s.x1)) / len;
  const uy = ((end === 1 ? s.y1 - s.y2 : s.y2 - s.y1)) / len;
  let atCorner = false;
  let best: { m: number; face: number } | null = null;
  for (const v of segs) {
    if (v === self) continue;
    const vl = segLen(v);
    if (vl < 1e-6) continue;
    const vx = (v.x2 - v.x1) / vl;
    const vy = (v.y2 - v.y1) / vl;
    const cross = ux * vy - uy * vx;
    if (Math.abs(cross) < 0.94) continue; // heading squarely for it, or not at all
    const m = ((v.x1 - ex) * vy - (v.y1 - ey) * vx) / cross;
    if (m > 3 * reach) continue;
    // On the wall ahead, or just past its end: two walls of a corner both
    // stop short of the point they share.
    const tv = (ex + ux * m - v.x1) * vx + (ey + uy * m - v.y1) * vy;
    const past = s.thickness + v.thickness;
    if (tv < -past || tv > vl + past) continue;
    // Stop at a T junction so a wall across the hall cannot pull this
    // partition through it. At a corner, check for glazing below.
    if (m < -(past + 2)) continue;
    if (m <= past + 2) {
      if (Math.min(tv, vl - tv) > past) return s;
      atCorner = true;
      continue;
    }
    if (!best || m < best.m) best = { m, face: Math.max(0, m - v.thickness / 2) };
  }
  if (!best) return s;
  const m = best.m;
  const ahead: Seg2 = { x1: ex, y1: ey, x2: ex + ux * m, y2: ey + uy * m, thickness: s.thickness };
  const [[a, b]] = clearStretches(bin, ahead, 0, best.face / m, palest);
  const clear = (b - a) * m;
  if (clear > len) return s;
  // A wall that already ends at a corner may continue along a glazed
  // facade. Require two drawn rails: a single line can be a door leaf
  // or a stair tread. The same safeguard applies to oversized gaps.
  if ((atCorner || clear > reach) && (clear < 2 * s.thickness || !pairedGlazing(bin, ahead, a, b))) return s;
  const total = len + m;
  const gaps: [number, number][] = (s.gaps ?? []).map(([g0, g1]) =>
    end === 2 ? [(g0 * len) / total, (g1 * len) / total] : [(g0 * len + m) / total, (g1 * len + m) / total],
  );
  if (clear > 0) {
    gaps.push(end === 2 ? [(len + a * m) / total, (len + b * m) / total] : [(m - b * m) / total, (m - a * m) / total]);
    gaps.sort((p, q) => p[0] - q[0]);
  }
  const moved = end === 1 ? { x1: ahead.x2, y1: ahead.y2 } : { x2: ahead.x2, y2: ahead.y2 };
  return { ...s, ...moved, ...(gaps.length ? { gaps } : {}) };
}

/**
 * On a scan the rails of a window may each be broken into short runs.
 * Sample across the gap, requiring ink on both sides and light paper
 * between for almost its full length. Ignore the ink of the jambs.
 */
function pairedGlazing(bin: Bin, s: Seg2, from: number, to: number): boolean {
  const sc = bin.scale;
  const len = segLen(s) / sc;
  const a = from * len + 1.5;
  const b = to * len - 1.5;
  const n = Math.floor(b - a) + 1;
  const half = Math.round(s.thickness / sc / 2);
  if (n < 15 || half < 2) return false;
  const ux = (s.x2 - s.x1) / sc / len;
  const uy = (s.y2 - s.y1) / sc / len;
  const radius = Math.min(half + Math.max(3, Math.ceil(half * 0.75)), 16);
  const profile = new Uint8Array(2 * radius + 1);
  let paired = 0;
  for (let t = a; t <= b; t += 1) {
    const bx = s.x1 / sc + ux * t;
    const by = s.y1 / sc + uy * t;
    for (let o = -radius; o <= radius; o++) {
      const x = Math.round(bx - uy * o);
      const y = Math.round(by + ux * o);
      profile[o + radius] = x >= 0 && y >= 0 && x < bin.w && y < bin.h ? bin.lum[y * bin.w + x] : 255;
    }
    let left = 255;
    let right = 255;
    let paper = 0;
    for (let j = 0; j < radius; j++) {
      left = Math.min(left, profile[j]);
      right = Math.min(right, profile[2 * radius - j]);
    }
    for (let j = -1; j <= 1; j++) paper = Math.max(paper, profile[radius + j]);
    // A doorway also has thin threshold lines on both faces.
    // For a faint pair require evidence of a third, central stroke.
    if (left >= 215 || right >= 215 || paper < Math.max(left, right) + 32) continue;
    if (Math.min(left, right) < 160) {
      paired++;
      continue;
    }
    for (let j = radius - 1; j <= radius + 1; j++) {
      const mid = profile[j];
      if (mid < 215 && Math.max(profile[j - 1], profile[j - 2]) >= mid + 22 &&
        Math.max(profile[j + 1], profile[j + 2]) >= mid + 22) {
        paired++;
        break;
      }
    }
  }
  return paired >= 0.9 * n;
}

/**
 * Thin sill lines can also be the threshold of a door. Require both the
 * open leaf and a quarter-circle about the same hinge, with clear space
 * inside the arc. Work in the wall's local frame, on either face.
 */
function hasDoorSwing(bin: Bin, s: Seg2, from: number, to: number): boolean {
  const sc = bin.scale;
  const length = segLen(s);
  const width = (to - from) * length / sc;
  if (width < 18) return false;
  const ux = (s.x2 - s.x1) / length;
  const uy = (s.y2 - s.y1) / length;
  const ink = (x: number, y: number) => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    for (let r = iy - 1; r <= iy + 1; r++) {
      for (let c = ix - 1; c <= ix + 1; c++) {
        if (r >= 0 && c >= 0 && r < bin.h && c < bin.w && bin.lum[r * bin.w + c] < 210) return 1;
      }
    }
    return 0;
  };
  for (const side of [-1, 1]) {
    const nx = -uy * side;
    const ny = ux * side;
    for (const end of [from, to]) {
      const dir = end === from ? 1 : -1;
      const px = (s.x1 + ux * length * end) / sc;
      const py = (s.y1 + uy * length * end) / sc;
      // Allow a small reveal between the measured jamb and the hinge.
      for (const inset of [0, 2]) {
        const x = px + nx * s.thickness / (2 * sc) + ux * dir * inset;
        const y = py + ny * s.thickness / (2 * sc) + uy * dir * inset;
        let leaf = 0;
        for (let j = 1; j <= 10; j++) {
          const d = width * j / 11;
          leaf += ink(x + nx * d, y + ny * d);
        }
        if (leaf < 8) continue;
        for (const radius of [width + 2, width - inset, width - inset - 2, width - inset - 4]) {
          let arc = 0;
          let inside = 0;
          for (let j = 1; j <= 12; j++) {
            const angle = j * Math.PI / 26;
            const along = dir * Math.cos(angle);
            const across = Math.sin(angle);
            const dx = ux * along + nx * across;
            const dy = uy * along + ny * across;
            arc += ink(x + dx * radius, y + dy * radius);
            inside += ink(x + dx * radius * 0.75, y + dy * radius * 0.75);
          }
          if (arc >= 11 && inside <= 3) return true;
        }
      }
    }
  }
  return false;
}

function tracesWindow(bin: Bin, s: Seg2, from: number, to: number): boolean {
  return lineAcross(bin, s, from, to) >= 0.8 || pairedGlazing(bin, s, from, to);
}

/** The longest unbroken line of ink running along the wall through the
 *  stretch [from, to], between the wall's two faces, as a share of it. */
function lineAcross(bin: Bin, s: Seg2, from: number, to: number): number {
  const sc = bin.scale;
  const len = segLen(s) / sc;
  if (len < 1) return 0;
  const ux = (s.x2 - s.x1) / sc / len;
  const uy = (s.y2 - s.y1) / sc / len;
  const half = Math.max(1, Math.round(s.thickness / sc / 2));
  // Stay clear of the jambs, whose own ink would count as glazing.
  const a = from * len + 1.5;
  const b = to * len - 1.5;
  if (b <= a) return 0;
  const dx = Math.round(uy);
  const dy = Math.round(ux);
  const delta = dy * bin.w - dx;
  const inked = (x: number, y: number, offset: number) => {
    if (x < 0 || y < 0 || x >= bin.w || y >= bin.h) return false;
    const i = y * bin.w + x;
    if (bin.data[i]) return true;
    // Anti-aliased glazing can be lighter than the wall threshold. Only
    // count a thin local trough, never a uniform grey room or furnishing.
    // A light stroke near the outside face can belong to a floor
    // pattern or an adjacent object. Require central glazing evidence.
    if (Math.abs(offset) > Math.ceil(half * 0.6)) return false;
    if (x < Math.abs(dx) || x >= bin.w - Math.abs(dx) || y < Math.abs(dy) || y >= bin.h - Math.abs(dy)) return false;
    const tone = bin.lum[i];
    return tone <= 210 && bin.lum[i - delta] >= tone + 22 && bin.lum[i + delta] >= tone + 22;
  };
  let best = 0;
  let n = 0;
  for (let o = -half; o <= half; o++) {
    let run = 0;
    let longest = 0;
    let hits = 0;
    n = 0;
    for (let t = a; t <= b; t += 1) {
      const bx = s.x1 / sc + ux * t;
      const by = s.y1 / sc + uy * t;
      // Two cells deep, so a line on a slightly tilted scan is not broken
      // where it steps from one row of cells to the next.
      const on =
        inked(Math.round(bx - uy * o), Math.round(by + ux * o), o) ||
        inked(Math.round(bx - uy * (o + 1)), Math.round(by + ux * (o + 1)), o + 1);
      if (on) hits++;
      run = on ? run + 1 : 0;
      if (run > longest) longest = run;
      n++;
    }
    // Allow up to two lost samples in an otherwise continuous long line.
    if (n >= 60 && hits >= n - 2) longest = hits;
    if (longest > best) best = longest;
  }
  return n ? best / n : 0;
}

/**
 * Run the pipeline and return every intermediate stage (not just the final
 * result) — useful for diagnosing why a specific wall on a hard plan didn't
 * survive tracing (which stage dropped it).
 */
export function traceWallsStages(img: ImageData, options: Partial<TraceConfig> = {}) {
  const cfg = { ...DEFAULT_CONFIG, ...options };
  const bin = binarize(img, cfg.threshold, cfg.maxDim);
  const dist = distanceTransform(bin);
  // minHalfThickness is specified in source px; convert to the downscaled
  // processed-px units the distance transform works in.
  //
  // The floor is clamped because the distance transform cannot resolve below
  // one processed pixel: on a 3500px scan (scale 3.5) the raw conversion gives
  // 0.7px, and since every ink pixel bordering background already measures 1px,
  // NOTHING got filtered — every plan was classified 'solid' and text, door
  // arcs, dimension lines and furniture all reached the Hough stage. 1.2px is
  // the smallest floor that still rejects a one-pixel stroke.
  const halfFloor = Math.max(1.2, cfg.minHalfThickness / bin.scale);
  const mask = thickMask(bin, dist, halfFloor);

  // Mode pick: plans either FILL their walls (thick ink bands — the mask keeps
  // them and drops thin furniture/text) or OUTLINE them (CAD/PDF exports draw
  // each wall as two thin parallel strokes; scans often use one thin stroke).
  // Outlined plans leave the thick mask nearly empty, so fall back to tracing
  // ALL ink — the colinear merge then fuses stroke pairs into centrelines.
  let inkCount = 0;
  for (let i = 0; i < bin.data.length; i++) inkCount += bin.data[i];
  let thickCount = 0;
  for (let i = 0; i < mask.length; i++) thickCount += mask[i];
  // Filled walls vote with their centreline and are measured, so a filled
  // shape that is not a wall can be told apart; outlined walls have no body to
  // measure and vote with all their ink.
  const strokesOf = (b: Bin, d: Float32Array, floor: number): Seg2[] =>
    dropOddWidths(houghSegments(ridgeMask(d, b.w, b.h, floor), b.w, b.h, b.scale, cfg, undefined, d));
  let palest = cfg.threshold;
  const filled = (): Seg2[] => {
    const first = strokesOf(bin, dist, halfFloor);
    palest = palestWall(first, bin, cfg.threshold);
    const kept = dropPaleStrokes(first, bin, palest);
    if (kept.length === 0 || palest > cfg.threshold - 2) return kept;
    // The walls' tone is known now, so trace them again in it. Under the
    // threshold a wall and the furniture standing against it are one blob,
    // whose centreline is the blob's and not the wall's: the wall came back
    // shifted, short, or not at all.
    const core = wallToned(bin, palest);
    // On scans a partition can alternate between four and five dark
    // pixels as the ink crosses pixel rows. At the default radius only
    // the five-pixel parts survive. Relax by half a pixel on the dark
    // pass only when long thick walls and fine partitions coexist.
    const mixedWidths =
      options.minHalfThickness === undefined && halfFloor > 2 &&
      kept.some((s) => s.thickness <= 2 * halfFloor * bin.scale && segLen(s) >= 6 * s.thickness) &&
      kept.some((s) => s.thickness >= 4 * halfFloor * bin.scale && segLen(s) >= 6 * s.thickness) &&
      networkShare(kept, bin) >= 1;
    return dropPaleStrokes(strokesOf(core, distanceTransform(core), mixedWidths ? 2 : halfFloor), bin, palest);
  };
  // The share of thick ink alone says little. On a busy sheet the same plan
  // was 'solid' at one sensitivity and 'lines' a few steps lower, where every
  // tile, tread and dimension line then voted and lines through all of it came
  // back as walls at any angle; and the blobs where hatching meets the faces
  // of an outlined wall are thick ink too. What settles it is whether the
  // filled strokes, measured, amount to a building.
  const strokes = thickCount >= 60 ? filled() : [];
  const filledShare = networkShare(strokes, bin);
  const mode: 'solid' | 'lines' = filledShare >= 0.5 ? 'solid' : 'lines';
  // Mixed-weight plans can contain both substantial wall bands and
  // fine partitions. Short jambs anchor longer walls across openings.
  const mixed = mode === 'lines' && filledShare >= 0.15 && thickCount >= 0.08 * inkCount;
  let raw = strokes;
  if (mode === 'lines') {
    palest = cfg.threshold;
    const seedConfig = mixed ? { ...cfg, minLength: cfg.minLength * 0.65 } : cfg;
    raw = houghSegments(bin.data, bin.w, bin.h, bin.scale, seedConfig, 3 * bin.scale);
  }

  // Merge fragments/edges into clean centrelines. perpTol must be wide enough to
  // fuse the two faces of a thick wall, but below the spacing of parallel walls;
  // gapTol bridges door/window breaks along a wall — real plans interrupt the
  // wall's ink at every opening, and doors/patio windows commonly span
  // 70-200cm, so this needs to be generous (still far below a room's size).
  // In lines mode perpTol also has to swallow the stroke-pair gap of an
  // outlined wall, so it runs slightly wider.
  //
  // A filled wall arrives as ONE centreline carrying its own thickness, so two
  // of them are the same wall only when they lie within about that thickness.
  // The old fixed 14px was there to fuse the two faces Hough used to find on a
  // thick wall; on a small image it also fused a wall with whatever ran
  // parallel a few pixels away and moved the wall to their average.
  const angleTol = (10 * Math.PI) / 180;
  const perpTol =
    mode === 'solid'
      ? (a: Seg2, b: Seg2) => {
          // A thin stroke along the face of a thick wall can be a
          // window rail or a fitting. Don't let it seal the gap.
          const thick = Math.max(a.thickness, b.thickness);
          const thin = Math.min(a.thickness, b.thickness);
          return Math.max(2 * bin.scale, (thin < 0.5 * thick ? 0.35 : 0.75) * thick);
        }
      : mixed
        ? Math.max(7 * bin.scale, Math.min(18 * bin.scale, 0.45 * cfg.minLength))
        : Math.max(18, 14 * bin.scale);
  const gapTol = Math.max(cfg.minLength, 70 * bin.scale);
  // A window is drawn, and a drawn window says the wall goes on: a filled wall
  // is carried across a break of any plausible width that has glazing in it.
  const glazed = mode === 'solid' ? (g: Seg2) => tracesWindow(bin, g, 0, 1) : undefined;
  const merged1 = mergeColinear(raw, angleTol, perpTol, gapTol, mode === 'solid', glazed);
  const merged2 = mergeColinear(merged1, angleTol, perpTol, gapTol, mode === 'solid', glazed);
  // Square up to the plan's dominant rotation before length filtering, so
  // corner-snapping downstream meets at true right angles.
  const { segs: rectified, theta0 } = rectifyAngles(merged2);
  let lenFiltered = rectified.filter((s) => segLen(s) >= cfg.minLength);
  const offTol = (6 * Math.PI) / 180;
  const onFrame = (s: Seg2) => {
    const a = segAngle(s);
    return angleDiff(a, theta0) <= offTol || angleDiff(a, theta0 + Math.PI / 2) <= offTol;
  };
  if (mode === 'solid') {
    // The spine of a filled blob (a chimney, a column, a dark fitting against
    // a wall) runs corner to corner, at whatever angle its shape gives it, and
    // is about as long as the blob is wide. A wall at an angle is a stroke:
    // several times longer than thick, and no shorter than the outlined plans
    // below ask of one. On the plan's own axes a short stub is left alone - a
    // pier or a jamb is one.
    lenFiltered = lenFiltered.filter(
      (s) => onFrame(s) || segLen(s) >= Math.max(3 * s.thickness, cfg.minLength * 2.5),
    );
  }
  if (mode === 'lines') {
    // Tracing ALL ink lets door-swing arcs through as short diagonal chords.
    // Real walls overwhelmingly sit on the plan's frame axes; drop short
    // off-frame strokes (a genuinely long diagonal wall still survives).
    lenFiltered = lenFiltered.filter((s) => onFrame(s) || segLen(s) >= cfg.minLength * 2.5);
    // Drop text rows: ink across most of the perpendicular band, and short
    // enough that it can't be a filled wall in an otherwise outlined plan.
    lenFiltered = lenFiltered.filter(
      (s) => segLen(s) >= cfg.minLength * 5 || activeProfileRows(bin, s) < 8,
    );
  }
  // Remove furniture / label / dimension leftovers: short + isolated strokes.
  // Solid mode may keep a lone long stroke (an isolated wall drawn thick is
  // never furniture); in lines mode length proves nothing — dimension lines
  // and text rows are long too — so membership in the network is required.
  const joinTol = Math.max(cfg.minLength * 0.8, 22 * bin.scale);
  const keepLong = mode === 'solid' ? cfg.minLength * 3 : Infinity;
  // A thin drawing border can outweigh either wing on its own. Only
  // exclude a complete four-sided frame tight to the page, with a
  // substantial drawing inside and no wall touching the frame.
  if (mode === 'lines' && lenFiltered.length >= 9) {
    const { width, height } = img;
    const edge = (s: Seg2) => {
      const dx = Math.abs(s.x2 - s.x1);
      const dy = Math.abs(s.y2 - s.y1);
      if (dx >= 0.96 * width && dy < 0.02 * height) {
        if (Math.max(s.y1, s.y2) <= 0.02 * height) return 'top';
        if (Math.min(s.y1, s.y2) >= 0.98 * height) return 'bottom';
      }
      if (dy >= 0.96 * height && dx < 0.02 * width) {
        if (Math.max(s.x1, s.x2) <= 0.02 * width) return 'left';
        if (Math.min(s.x1, s.x2) >= 0.98 * width) return 'right';
      }
      return null;
    };
    const frame = lenFiltered.filter(edge);
    if (frame.length === 4 && new Set(frame.map(edge)).size === 4) {
      const inner = lenFiltered.filter((s) => !edge(s));
      if (
        inner.reduce((sum, s) => sum + segLen(s), 0) >= width + height &&
        inner.every((s) => frame.every((f) =>
          pointToSeg(s.x1, s.y1, f) > joinTol && pointToSeg(s.x2, s.y2, f) > joinTol,
        ))
      ) lenFiltered = inner;
    }
  }
  const network = networkCleanup(lenFiltered, joinTol, keepLong);
  // How far a wall may be run on across an opening: a wide doorway.
  const reach = Math.max(cfg.minLength * 2.25, 45 * bin.scale);
  const final = markOpenings(
    mode === 'solid' ? reachAcross(network, bin, palest, reach) : network,
    bin,
    cfg,
    mode,
    palest,
  );
  return { cfg, bin, mode, raw, merged1, merged2, lenFiltered, final, dbg: { thickShare: thickCount / Math.max(1, inkCount), network: filledShare } };
}

/** Detect wall segments (any angle) in a raster plan. Coords in source px. */
export function traceWallsV2(img: ImageData, options: Partial<TraceConfig> = {}): PixelSegment[] {
  return traceWallsStages(img, options).final;
}

/**
 * Auto-pick the threshold then trace. Otsu occasionally lands ON the wall
 * class instead of between ink and paper (e.g. grey walls over a faint grid),
 * leaving zero ink — when that happens, retry across a small threshold ladder
 * and keep the first that yields walls.
 */
export function traceWallsAuto(img: ImageData, options: Partial<TraceConfig> = {}): PixelSegment[] {
  if (options.threshold === undefined) {
    const photo = tracePhoto(img, options);
    if (photo) return photo;
  }
  const first = options.threshold ?? autoThreshold(img);
  let best = traceWallsV2(img, { ...options, threshold: first });
  if (best.length > 0) return best;
  for (const th of [200, 170, 120]) {
    if (Math.abs(th - first) < 10) continue;
    best = traceWallsV2(img, { ...options, threshold: th });
    if (best.length > 0) return best;
  }
  return best;
}

/** The dialog traces the same picture again for every slider step and once
 *  more on import; what does not depend on the options is kept with it. */
const photos = new WeakMap<ImageData, { clean: CleanPhoto; strokes: Stroke[]; swings: Swing[]; walls: Map<number, PixelSegment[]> } | null>();

/** The middle of the dialog's sensitivity slider: where auto stands. */
export const MID_SENSITIVITY = 150;

/** The dialog's slider: on a photo it works on the cleaned-up picture, where
 *  more sensitive means that paler lines count as walls too. */
export function traceWallsManual(img: ImageData, sensitivity: number, minLength: number): PixelSegment[] {
  return tracePhoto(img, { minLength }, sensitivity) ?? traceWallsV2(img, { threshold: sensitivity, minLength });
}

/**
 * A photographed sheet: evened out and cleaned first (lib/photoPlan.ts), then
 * read by its pen strokes when its walls are outlined, or by the general
 * tracer when they are filled in. Null when the picture is not a photo.
 */
function tracePhoto(
  img: ImageData,
  options: Partial<TraceConfig>,
  sensitivity = MID_SENSITIVITY,
): PixelSegment[] | null {
  let photo = photos.get(img);
  if (photo === undefined) {
    const clean = cleanPhoto(img);
    if (clean) {
      const { dark, filled, image: { width, height } } = clean;
      const strokes = filled ? [] : traceStrokes(dark, width, height, 0.012 * Math.max(width, height));
      photo = { clean, strokes, swings: findSwings(strokes, { dark, w: width, h: height }), walls: new Map() };
    } else photo = null;
    photos.set(img, photo);
  }
  if (!photo) return null;
  const { width: w, height: h } = photo.clean.image;
  const { clean, strokes, swings, walls: known } = photo;
  const read = (at: number): PixelSegment[] => {
    let walls = known.get(at);
    if (!walls) {
      walls = clean.filled
        ? []
        : wallsFromStrokes(strokes, { dark: clean.dark, w, h }, 1.35 ** ((MID_SENSITIVITY - at) / 50), swings);
      known.set(at, walls);
    }
    return walls;
  };
  // A building, or a few lines that happened to run side by side? Asked where
  // auto stands, so the slider never swaps the way the plan is read.
  const usual = read(MID_SENSITIVITY);
  const outlined = usual.length >= 4 &&
    usual.reduce((sum, s) => sum + Math.hypot(s.x2 - s.x1, s.y2 - s.y1), 0) >= 0.8 * Math.max(w, h);
  const k = clean.scale;
  const minLength = options.minLength ?? DEFAULT_CONFIG.minLength;
  // Stray stubs are already off an outlined plan: what is short there is the
  // jog between two walls, and without it neither of them closes a room.
  const found = outlined
    ? read(sensitivity).filter((s) => Math.hypot(s.x2 - s.x1, s.y2 - s.y1) * k >= 0.6 * minLength)
    : traceWallsV2(clean.image as ImageData, {
        // Already thinned of small marks and cut to size, so finer strokes count
        // here than on a raw image.
        minHalfThickness: 2, maxDim: 1200, ...options,
        threshold: 200 + (sensitivity - MID_SENSITIVITY) / 2, minLength: minLength / k,
      });
  return found.length === 0 && !outlined ? null : found.map((s) => ({
    ...s, x1: s.x1 * k, y1: s.y1 * k, x2: s.x2 * k, y2: s.y2 * k, thickness: s.thickness * k,
  }));
}
