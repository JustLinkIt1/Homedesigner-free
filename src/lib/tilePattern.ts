import type { WallPanel } from '../types';
import { finishes, jointOf, patternTypes, type FinishKey } from './wallPanels';

// The ceramic patterns are drawn, not downloaded: once for the 3D wall
// (Viewer3D/panelMaterial.ts) and small for the pictures you tap in the app.
// No three.js in here, so the editor can show them without loading 3D.

type Look = Pick<WallPanel, 'finish' | 'width' | 'tileHeight' | 'joint' | 'color' | 'grout'>;

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const gamma = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
/** A hex colour made lighter or darker by a factor, as light would do it. */
function shaded(hex: string, factor: number): string {
  const n = /^#[0-9a-f]{6}$/i.test(hex) ? parseInt(hex.slice(1), 16) : 0xcccccc;
  const part = (shift: number) => Math.round(255 * Math.min(1, gamma(Math.max(0, linear(((n >> shift) & 255) / 255) * factor))));
  return `rgb(${part(16)},${part(8)},${part(0)})`;
}

/** The same number between 0 and 1 for the same tile, with no order to it. */
const chance = (n: number) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };

/** One repeat of a pattern: 4 tiles square, 8 for handmade ones, 12 across for the thin ones. */
export function drawCeramic(p: Look, relief: boolean, size = 512): { canvas: HTMLCanvasElement; widthCm: number; heightCm: number } {
  const pattern = finishes[p.finish][1];
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const weave = pattern === 'herringbone';
  const flute = pattern === 'flute';
  const handmade = pattern === 'handmade';
  const w = weave ? p.tileHeight : p.width;
  const h = p.tileHeight;
  // Handmade tiles differ one from the next, so more of them before it repeats.
  const cols = flute ? 12 : handmade ? 8 : 4;
  const rows = handmade ? 8 : 4;
  const sx = size / cols, sy = size / rows;
  const gx = (sx * p.joint) / (10 * w), gy = (sy * p.joint) / (10 * h);
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = relief ? '#222222' : p.grout;
    ctx.fillRect(0, 0, size, size);
    for (let y = -1; y < rows; y++) for (let x = -1; x < cols; x++) {
      const phase = (x + y + 4) % 4;
      if (weave && phase % 2) continue;
      const left = (x + (pattern === 'brick' && y % 2 ? 0.5 : 0)) * sx + gx / 2;
      const top = y * sy + gy / 2;
      const dx = (weave && phase === 0 ? 2 : 1) * sx - gx;
      const dy = (weave && phase === 2 ? 2 : 1) * sy - gy;
      const seed = chance((x + cols) % cols + cols * ((y + rows) % rows));
      const base = 1 + (seed * 2 - 1) * (handmade ? 0.21 : 0.045);
      const gradient = ctx.createLinearGradient(left, top, left + dx, top + (flute ? 0 : dy));
      const stops = flute ? [-0.38, 0.12, 0.21, -0.06, -0.38]
        : handmade ? [-0.18, 0.07, 0.13 * Math.cos(seed * 40), -0.09, 0.13, -0.16] : [-0.08, 0.03, 0, -0.04];
      stops.forEach((v, i) => gradient.addColorStop(i / (stops.length - 1), shaded(relief ? '#cccccc' : p.color, base * (1 + v))));
      ctx.fillStyle = gradient;
      ctx.beginPath();
      // Older phone browsers have no roundRect; a square corner does there.
      if (ctx.roundRect) ctx.roundRect(left, top, dx, dy, (handmade ? 4 : 1) * (size / 512));
      else ctx.rect(left, top, dx, dy);
      ctx.fill();
    }
  }
  return { canvas, widthCm: w * cols, heightCm: h * rows };
}

const swatches = new Map<FinishKey, string>();
/** A small picture of a ceramic finish, or null for the ones that are a photo or plain. */
export function tileSwatch(finish: FinishKey): string | null {
  const [, kind, width, tileHeight, color] = finishes[finish];
  if (!patternTypes.includes(kind)) return null;
  const known = swatches.get(finish);
  if (known) return known;
  const { canvas, widthCm, heightCm } = drawCeramic({ finish, width, tileHeight, color, grout: jointOf(finish).grout, joint: kind === 'grid' ? 8 : 4 }, false, 256);
  const out = document.createElement('canvas');
  out.width = out.height = 96;
  const ctx = out.getContext('2d');
  const fill = ctx?.createPattern(canvas, 'repeat');
  if (!ctx || !fill) return null;
  const scale = 96 / (kind === 'flute' ? tileHeight * 1.25 : Math.max(width, tileHeight) * 2.2); // px per cm
  if (kind === 'herringbone') ctx.rotate(Math.PI / 4);
  ctx.scale((widthCm * scale) / 256, (heightCm * scale) / 256);
  ctx.fillStyle = fill;
  ctx.fillRect(-2000, -2000, 4000, 4000);
  const url = out.toDataURL('image/png');
  swatches.set(finish, url);
  return url;
}
