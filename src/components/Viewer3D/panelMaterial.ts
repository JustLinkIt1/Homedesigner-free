import * as THREE from 'three';
import { MATERIAL_BY_ID, materialUrl } from '../../data/materials';
import type { WallPanel } from '../../types';
import { drawCeramic } from '../../lib/tilePattern';
import { finishes, patternTypes } from '../../lib/wallPanels';

// One repeat per panel, independent of the number of tiles and opening cuts.
function ceramic(p: WallPanel, relief: boolean) {
  const { canvas, widthCm, heightCm } = drawCeramic(p, relief);
  const map = new THREE.CanvasTexture(canvas);
  map.repeat.set(100 / widthCm, 100 / heightCm);
  return map;
}

/** The 3D surface of a tiled or clad wall. `image` is the worktop, for "Match worktop". */
export function panelMaterial(p: WallPanel, image: string | undefined, relief: boolean, invalidate: () => void) {
  const [, kind, , , , roughness] = finishes[p.finish];
  const id = image ?? kind;
  const entry = MATERIAL_BY_ID[id];
  const mat = new THREE.MeshStandardMaterial({
    roughness: entry?.roughness ?? roughness,
    metalness: entry?.metalness ?? (p.finish === 'bronze' ? 0.82 : 0),
    color: kind === 'solid' ? p.color : '#ffffff',
  });
  if (patternTypes.includes(kind)) {
    mat.map = ceramic(p, false);
    if (relief) {
      mat.bumpMap = ceramic(p, true);
      mat.bumpScale = kind === 'flute' ? 0.005 : 0.002;
    }
  } else if (entry) {
    mat.map = new THREE.TextureLoader().load(materialUrl(id), () => invalidate());
    mat.map.repeat.setScalar(100 / entry.scaleCm);
  }
  if (mat.map) mat.map.colorSpace = THREE.SRGBColorSpace;
  for (const map of [mat.map, mat.bumpMap]) {
    if (!map) continue;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.rotation = (p.vertical ? Math.PI / 2 : 0) + (kind === 'herringbone' ? Math.PI / 4 : 0);
    map.anisotropy = 4;
    mat.addEventListener('dispose', () => map.dispose());
  }
  return mat;
}
