import * as THREE from 'three';
import type { FloorKind } from '../data/furnitureCatalog';
import { announceTexture } from './sceneTextures';
import { SIZE, GENERATORS, GROUND_GENERATORS, ROOF_GENERATORS, foliageTexture, barkTexture, rng, type GroundKind, type RoofKind } from './texturePaint';

export { GROUND_DEFAULTS, ROOF_COVERINGS, floorThumbnail, prepareTextureImage, type GroundKind, type RoofKind } from './texturePaint';

// Procedural floor textures generated on a canvas and cached. Each texture
// represents a fixed real-world patch (PATCH_M metres square) and is tiled via
// RepeatWrapping; floor UVs are in metres, so repeat = 1 / PATCH_M.
const PATCH_M = 2;
const cache = new Map<string, THREE.CanvasTexture>();

export const floorRepeat = 1 / PATCH_M;

/** Cached foliage/bark maps for the procedural garden shapes. */
export function getFoliageTexture(color: string): THREE.CanvasTexture {
  const key = `foliage:${color}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  foliageTexture(canvas.getContext('2d')!, color);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}

export function getBarkTexture(color: string): THREE.CanvasTexture {
  const key = `bark:${color}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  barkTexture(canvas.getContext('2d')!, color);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}

/**
 * Texture for the big outdoor ground plane. `patchM` is the real-world size one
 * tile covers; the caller sets `repeat` from the plane size so it tiles at scale.
 */
export function getGroundTexture(kind: GroundKind, color: string, patchM = 4): THREE.CanvasTexture {
  const key = `ground:${kind}:${color}:${patchM}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d')!;
  GROUND_GENERATORS[kind](ctx, color);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}

/**
 * Broad light/dark drift for the site lawn, used as the ground material's
 * aoMap at a ~40 m repeat. The grass tile only holds fine detail (see
 * grassTexture), so on its own a large lawn is one even tone; this lays soft
 * patches a few metres across over it. It rides the ao slot because that is a
 * stock, already-compiled path in the standard material: one more fetch from
 * a 128 px texture, no shader patch, no extra pass.
 */
export function getGroundMacroTexture(): THREE.CanvasTexture {
  const key = 'ground-macro';
  const hit = cache.get(key);
  if (hit) return hit;
  const N = 128;
  const canvas = document.createElement('canvas');
  canvas.width = N;
  canvas.height = N;
  const ctx = canvas.getContext('2d')!;
  const rand = rng(211);
  // ao reads the red channel: 255 is untouched, lower is shaded.
  ctx.fillStyle = 'rgb(214,214,214)';
  ctx.fillRect(0, 0, N, N);
  for (let i = 0; i < 90; i++) {
    const x = rand() * N;
    const y = rand() * N;
    const rad = 7 + rand() * 24;
    const up = rand() < 0.45;
    const a = up ? 0.1 + rand() * 0.2 : 0.08 + rand() * 0.2;
    for (const ox of [-N, 0, N]) {
      for (const oy of [-N, 0, N]) {
        if (x + ox < -rad || x + ox > N + rad || y + oy < -rad || y + oy > N + rad) continue;
        const grd = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, rad);
        grd.addColorStop(0, up ? `rgba(255,255,255,${a})` : `rgba(96,96,96,${a})`);
        grd.addColorStop(1, up ? 'rgba(255,255,255,0)' : 'rgba(96,96,96,0)');
        ctx.fillStyle = grd;
        ctx.fillRect(0, 0, N, N);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  cache.set(key, tex);
  return tex;
}

/** One tile of a roof covering, sized to a 1 m patch by the caller's `repeat`. */
export function getRoofTexture(kind: RoofKind, color: string): THREE.CanvasTexture {
  const key = `roof:${kind}:${color}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d')!;
  ROOF_GENERATORS[kind](ctx, color);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}

export function getFloorTexture(kind: FloorKind, color: string): THREE.CanvasTexture {
  const key = `${kind}:${color}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d')!;
  GENERATORS[kind](ctx, color);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(floorRepeat, floorRepeat);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  cache.set(key, tex);
  return tex;
}

/** Reasonable roughness per material so reflections read correctly. */
export const FLOOR_ROUGHNESS: Record<FloorKind, number> = {
  wood: 0.6,
  tile: 0.35,
  carpet: 0.95,
  concrete: 0.85,
  marble: 0.25,
};

// ---------------------------------------------------------------------------
// Custom user textures
//
// Users can upload any image as a wall paint or floor covering. We downscale
// aggressively before storing (project JSON persists to localStorage, so a
// raw 4K photo would blow past quota after a couple of walls) and cache the
// resulting THREE.Texture keyed by data URL.
// ---------------------------------------------------------------------------

// Data-URL -> THREE.Texture cache. Textures live for the app's lifetime; when
// a wall/floor swaps its image the old dataURL is dropped from the design and
// its cache entry stays until page reload — that's fine, they're cheap to hold.
const customCache = new Map<string, THREE.Texture>();

/** Fetch (or build) the THREE.Texture for a user-imported image. */
export function customTexture(src: string): THREE.Texture {
  const hit = customCache.get(src);
  if (hit) return hit;
  const img = new Image();
  const tex = new THREE.Texture(img);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  img.onload = () => {
    tex.needsUpdate = true;
    announceTexture(); // the 3D view draws on demand: without this a new floor stays black on phones
  };
  img.src = src;
  customCache.set(src, tex);
  return tex;
}

/**
 * Rewrite the front/back-face UVs of a BoxGeometry so a repeat-wrapped
 * texture with `repeat=1/patternMetres` tiles at real scale regardless of
 * how large or small the wall span is. Only the two large faces (front and
 * back of the wall) need scaling — the thin side edges look fine at 0..1.
 */
export function paintedBoxGeometry(
  spanWidth: number,
  spanHeight: number,
  thickness: number,
): THREE.BoxGeometry {
  const geo = new THREE.BoxGeometry(spanWidth, spanHeight, thickness);
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  // BoxGeometry vertex order is +x, -x, +y, -y, +z, -z, four verts each.
  // The wall paint faces are +z (indices 16-19) and -z (indices 20-23).
  for (let f = 4; f <= 5; f++) {
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      uv.setXY(i, uv.getX(i) * spanWidth, uv.getY(i) * spanHeight);
    }
  }
  uv.needsUpdate = true;
  return geo;
}

// ---------------------------------------------------------------------------
// Derived normal maps
// ---------------------------------------------------------------------------
// Our material library is albedo-only (public/textures/*.webp). Shipping Poly
// Haven's real _nor_gl/_rough maps alongside them would roughly triple texture
// bytes in the APK, which isn't worth it for a phone app. Instead we treat
// luminance as a height field and run a Sobel filter over it to synthesise a
// tangent-space normal map. That's not physically correct — luminance and height
// only correlate — but on the materials this app actually uses (brick, plaster,
// stone, gravel, timber, shingle) it reads convincingly and costs nothing to ship.

const normalCache = new Map<string, THREE.Texture>();

/** Flat-normal fill (128,128,255) so a texture is valid before the source loads. */
function flatNormalCanvas(size = 4): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = 'rgb(128,128,255)';
  ctx.fillRect(0, 0, size, size);
  return c;
}

/** Sobel the luminance of `img` into a tangent-space normal map, in place. */
function sobelNormals(img: HTMLImageElement, strength: number): HTMLCanvasElement {
  // Cap the working size: normal detail past ~512 is invisible at our texel
  // densities and the O(n²) pass would stall the main thread on large uploads.
  const n = Math.min(512, Math.max(16, img.naturalWidth || 256));
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(img, 0, 0, n, n);
  const src = ctx.getImageData(0, 0, n, n);
  const lum = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) {
    const o = i * 4;
    lum[i] = (src.data[o] * 0.299 + src.data[o + 1] * 0.587 + src.data[o + 2] * 0.114) / 255;
  }
  const out = ctx.createImageData(n, n);
  const at = (x: number, y: number) => lum[((y + n) % n) * n + ((x + n) % n)]; // wrap: textures tile
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const dx =
        at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1) -
        (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1));
      const dy =
        at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1) -
        (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1));
      // Normalise (dx, dy, 1/strength) into the 0..255 encoding.
      const nz = 1 / Math.max(0.05, strength);
      const len = Math.hypot(dx, dy, nz) || 1;
      const o = (y * n + x) * 4;
      out.data[o] = ((dx / len) * 0.5 + 0.5) * 255;
      out.data[o + 1] = ((dy / len) * 0.5 + 0.5) * 255;
      out.data[o + 2] = ((nz / len) * 0.5 + 0.5) * 255;
      out.data[o + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
  return c;
}

/**
 * A normal map synthesised from an albedo image URL. Returns immediately with a
 * flat normal and swaps in the real one once the source decodes, so callers
 * never have to await. Cached per (src, strength).
 */
export function derivedNormalTexture(src: string, strength = 1): THREE.Texture {
  const key = `${src}|${strength}`;
  const hit = normalCache.get(key);
  if (hit) return hit;

  const tex = new THREE.CanvasTexture(flatNormalCanvas());
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  // Normal maps are data, not colour — must stay linear.
  tex.colorSpace = THREE.NoColorSpace;
  normalCache.set(key, tex);

  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    try {
      const relief = sobelNormals(img, strength);
      tex.dispose(); // drawn already, its GPU copy is 4 x 4 and cannot grow in place
      tex.image = relief;
      tex.needsUpdate = true;
      announceTexture();
    } catch {
      /* tainted canvas or decode failure — keep the flat normal */
    }
  };
  img.src = src;
  return tex;
}
