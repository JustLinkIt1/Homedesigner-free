// Standing grass on drawn lawns: thousands of small cut-out tufts in one draw
// call. The lawn underneath stays the painted texture; the tufts give it a pile
// you can see at the edges, against paving, and close to the camera.
//
// Only drawn where the full effects run (the same switch as floor reflections).
import { useContext, useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { pointInPolygon, polygonArea } from '../../lib/geometry';
import type { Point } from '../../types';
import { ReflectionsContext } from './reflections';

const M = 0.01; // cm -> m
const PER_M2 = 48;
const MAX_TUFTS = 20000;
const TUFT_W = 0.13;
const TUFT_H = 0.055;

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let blades: THREE.CanvasTexture | null = null;
/** A row of grass blades on a clear background, light at the tips. Tinted by the material. */
function bladeTexture(): THREE.CanvasTexture {
  if (blades) return blades;
  const W = 128, H = 64;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d')!;
  const rand = rng(7);
  for (let i = 0; i < 22; i++) {
    const x = 5 + rand() * (W - 10);
    const h = H * (0.5 + rand() * 0.5);
    const lean = (rand() - 0.5) * 20;
    const half = 2.2 + rand() * 2.2;
    const v = Math.round(205 + rand() * 50);
    const fill = g.createLinearGradient(0, H, 0, H - h);
    fill.addColorStop(0, `rgb(${Math.round(v * 0.86)},${Math.round(v * 0.87)},${Math.round(v * 0.84)})`);
    fill.addColorStop(1, `rgb(${v},${v},${Math.round(v * 0.94)})`);
    g.fillStyle = fill;
    g.beginPath();
    g.moveTo(x - half, H);
    g.quadraticCurveTo(x - half * 0.4 + lean * 0.4, H - h * 0.6, x + lean, H - h);
    g.quadraticCurveTo(x + half * 0.6 + lean * 0.4, H - h * 0.6, x + half, H);
    g.closePath();
    g.fill();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  blades = t;
  return t;
}

let tuft: THREE.BufferGeometry | null = null;
/** Three upright cards crossed through one point. Normals point up, so a tuft is
 *  lit exactly like the lawn it stands on and never reads as a dark card. */
function tuftGeometry(): THREE.BufferGeometry {
  if (tuft) return tuft;
  const pos: number[] = [], uv: number[] = [], nrm: number[] = [], idx: number[] = [];
  for (let k = 0; k < 3; k++) {
    const a = (k * Math.PI) / 3;
    const dx = (Math.cos(a) * TUFT_W) / 2, dz = (Math.sin(a) * TUFT_W) / 2;
    const base = pos.length / 3;
    pos.push(-dx, 0, -dz, dx, 0, dz, dx, TUFT_H, dz, -dx, TUFT_H, -dz);
    uv.push(0, 0, 1, 0, 1, 1, 0, 1);
    nrm.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    // Both windings, drawn single-sided: a double-sided material would flip the
    // normal on the back of each card and light it from underneath (black grass).
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3, base, base + 2, base + 1, base, base + 3, base + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  tuft = g;
  return g;
}

/** `lawns` are the outlines of this storey's grass areas, in plan centimetres. */
export default function GrassTufts({ lawns, color }: { lawns: Point[][]; color: string }) {
  const on = useContext(ReflectionsContext).floors;
  const mesh = useMemo(() => {
    if (!on || lawns.length === 0) return null;
    const areas = lawns.map((p) => polygonArea(p) * M * M);
    const total = areas.reduce((a, b) => a + b, 0);
    if (total < 0.5) return null;
    const density = Math.min(PER_M2, MAX_TUFTS / total);
    const material = new THREE.MeshStandardMaterial({
      map: bladeTexture(), color, alphaTest: 0.45, roughness: 1, metalness: 0,
    });
    // Blades only where the eye can pick them out. Past a few metres they turn
    // into a speckle over the lawn texture, so each tuft shrinks away at its own
    // distance (8 to 22 m): no pop, and far lawn stays the clean painted grass.
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 tuftAt = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          float tuftSeed = fract(sin(dot(tuftAt.xz, vec2(12.9898, 78.233))) * 43758.5453);
          float tuftFar = distance(cameraPosition, tuftAt) - tuftSeed * 10.0;
          transformed *= 1.0 - smoothstep(8.0, 12.0, tuftFar);
        #endif`);
    };
    const count = Math.max(1, Math.floor(total * density));
    const m = new THREE.InstancedMesh(tuftGeometry(), material, count);
    const at = new THREE.Object3D();
    const tint = new THREE.Color();
    let n = 0;
    lawns.forEach((poly, li) => {
      const xs = poly.map((p) => p.x), ys = poly.map((p) => p.y);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const rand = rng(Math.round(x0 * 7 + y0 * 13 + x1 * 3 + y1) + li);
      const want = Math.floor(areas[li] * density);
      for (let made = 0, tries = 0; made < want && n < count && tries < want * 6; tries++) {
        const p = { x: x0 + rand() * (x1 - x0), y: y0 + rand() * (y1 - y0) };
        if (!pointInPolygon(p, poly)) continue;
        const s = 0.7 + rand() * 0.75;
        at.position.set(p.x * M, 0.002, p.y * M);
        at.rotation.set(0, rand() * Math.PI, 0);
        at.scale.set(s, 0.75 + rand() * 0.7, s);
        at.updateMatrix();
        m.setMatrixAt(n, at.matrix);
        // A little lighter, darker or more straw-coloured from tuft to tuft.
        const v = 0.98 + rand() * 0.22;
        const straw = rand() < 0.08 ? 0.07 : 0;
        m.setColorAt(n, tint.setRGB(v + straw, v + straw * 0.5, v - straw));
        n++;
        made++;
      }
    });
    m.count = n;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.receiveShadow = true;
    m.frustumCulled = false; // one mesh spans every lawn; its own bounds are a single tuft
    m.raycast = () => {}; // taps go through to the lawn
    return m;
  }, [on, lawns, color]);
  useEffect(() => () => {
    if (!mesh) return;
    (mesh.material as THREE.Material).dispose();
    mesh.dispose();
  }, [mesh]);
  return mesh ? <primitive object={mesh} /> : null;
}
