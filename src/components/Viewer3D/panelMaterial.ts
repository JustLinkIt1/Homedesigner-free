import * as THREE from 'three';
import { MATERIAL_BY_ID, materialUrl } from '../../data/materials';
import type { WallPanel } from '../../types';
import { finishes, patternTypes } from '../../lib/wallPanels';

// One repeat per panel, independent of the number of tiles and opening cuts.
function ceramic(p: WallPanel, relief: boolean) {
  const pattern = finishes[p.finish][1];
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const weave = pattern === 'herringbone';
  const w = weave ? p.tileHeight : p.width, h = p.tileHeight;
  const cols = pattern === 'flute' ? 12 : 4;
  const rows = 4;
  const sx = 512 / cols, sy = 512 / rows;
  const gx = sx * p.joint / (10*w), gy = sy * p.joint / (10*h);
  ctx.fillStyle = relief ? '#222' : p.grout;
  ctx.fillRect(0,0,512,512);
  for (let y=-1; y<rows; y++) for (let x=-1; x<cols; x++) {
    const phase = (x+y+4)%4;
    if (weave && phase%2) continue;
    const left = (x + (pattern==='brick' && y%2 ? 0.5 : 0))*sx + gx/2;
    const top = y*sy + gy/2;
    const dx = (weave && phase===0 ? 2 : 1)*sx-gx;
    const dy = (weave && phase===2 ? 2 : 1)*sy-gy;
    const seed = ((x+cols)%cols + cols*((y+rows)%rows))*437;
    const handmade = pattern==='handmade';
    const base = new THREE.Color(relief ? '#ccc' : p.color);
    base.multiplyScalar(1+Math.sin(seed)*(handmade ? 0.21 : 0.045));
    const gradient = ctx.createLinearGradient(left,top,left+dx,top+(pattern==='flute' ? 0 : dy));
    const stops = pattern==='flute' ? [-0.38,0.12,0.21,-0.06,-0.38] :
      handmade ? [-0.18,0.07,0.13*Math.cos(seed),-0.09,0.13,-0.16] : [-0.08,0.03,0,-0.04];
    stops.forEach((v,i)=>gradient.addColorStop(i/(stops.length-1),base.clone().multiplyScalar(1+v).getStyle()));
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.roundRect(left,top,dx,dy,handmade ? 4 : 1);
    ctx.fill();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.repeat.set(100/(w*cols),100/(h*rows));
  return map;
}

export function panelMaterial(p: WallPanel, image: string | undefined, relief: boolean, invalidate: ()=>void) {
  const [,kind,,,,roughness] = finishes[p.finish];
  const id = image ?? kind;
  const entry = MATERIAL_BY_ID[id];
  const mat = new THREE.MeshStandardMaterial({
    roughness: entry?.roughness ?? roughness,
    metalness: entry?.metalness ?? (p.finish==='bronze' ? 0.82 : 0),
    color: kind==='solid' ? p.color : '#ffffff',
  });
  if (patternTypes.includes(kind)) {
    mat.map = ceramic(p,false);
    if (relief) {
      mat.bumpMap = ceramic(p,true);
      mat.bumpScale = kind==='flute' ? 0.005 : 0.002;
    }
  } else if (entry) {
    mat.map = new THREE.TextureLoader().load(materialUrl(id),()=>invalidate());
    mat.map.repeat.setScalar(100/entry.scaleCm);
  }
  if (mat.map) mat.map.colorSpace = THREE.SRGBColorSpace;
  for (const map of [mat.map,mat.bumpMap]) {
    if (!map) continue;
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.rotation = (p.vertical ? Math.PI/2 : 0) + (kind==='herringbone' ? Math.PI/4 : 0);
    map.anisotropy = 4;
    mat.addEventListener('dispose',()=>map.dispose());
  }
  return mat;
}
