// The photographed surfaces of the 3D scene (tools/make-scene-textures.py): the
// lawn, clipped hedge leaves, stone paving, a woven rug and the tree line on the horizon.
//
// Each texture starts as a single pixel of its own average colour and swaps to
// the picture when it arrives. The material's shader is the same before and
// after, so nothing recompiles, and a slow connection shows a plain green lawn
// rather than a black one.
import * as THREE from 'three';
import { activeTier } from './perfTier';

const AVERAGE = {
  lawn: 'rgb(111,121,74)',
  hedge: 'rgb(57,74,45)',
  weave: 'rgb(204,204,204)',
  paving: 'rgb(179,172,161)',
  treeline: 'rgba(70,90,55,0)',
} as const;
export type SceneTexture = keyof typeof AVERAGE;

/** Sharpness at a low angle. The lawn fills half a phone screen, so a weak GPU
 *  gets fewer samples of it. */
const ANISOTROPY = activeTier() === 'low' ? 3 : 8;

const cache = new Map<string, THREE.Texture>();
const listeners = new Set<() => void>();
/** Called each time a picture arrives, so a sleeping view draws once more. */
export function onSceneTexture(f: () => void): () => void {
  listeners.add(f);
  return () => { listeners.delete(f); };
}
export const announceTexture = () => listeners.forEach((f) => f());

/** The photographed lawn's own green, for grass that has to match it. */
export const LAWN_GREEN = '#6f794a';

/** A picture that fails on a patchy connection is asked for again, a little
 *  later each time, instead of leaving a flat lawn until the page is reloaded. */
const RETRY_MS = [2000, 6000, 15000, 40000];

export const sceneTextureUrl = (name: SceneTexture) => `${import.meta.env.BASE_URL}textures/scene_${name}.webp`;

/** `use` separates callers that need their own repeat; they share the picture. */
export function sceneTexture(name: SceneTexture, use: string, repeatX: number, repeatY = repeatX): THREE.Texture {
  const key = `${name}:${use}`;
  let tex = cache.get(key);
  if (!tex) {
    const dot = document.createElement('canvas');
    dot.width = dot.height = 1;
    const ctx = dot.getContext('2d');
    if (ctx) { ctx.fillStyle = AVERAGE[name]; ctx.fillRect(0, 0, 1, 1); }
    const t = new THREE.Texture(dot);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = name === 'treeline' ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
    t.anisotropy = ANISOTROPY;
    t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    const img = new Image();
    let tries = 0;
    img.onerror = () => {
      if (tries < RETRY_MS.length) setTimeout(() => { img.src = `${sceneTextureUrl(name)}?retry=${tries}`; }, RETRY_MS[tries++]);
    };
    img.onload = () => {
      t.dispose(); // the GPU copy is one pixel; its size cannot change in place
      t.image = img;
      t.needsUpdate = true;
      announceTexture();
    };
    img.src = sceneTextureUrl(name);
    cache.set(key, (tex = t));
  }
  tex.repeat.set(repeatX, repeatY);
  return tex;
}
