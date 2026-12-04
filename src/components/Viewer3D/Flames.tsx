import { useContext, useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { useRetainedTexture } from './sharedTexture';
import * as THREE from 'three';
import { GroundPool, useNightGlow } from './ExteriorLights';
import { ReflectionsContext } from './reflections';

/**
 * Where the fire burns inside a model, in metres in the model's own frame at
 * its catalogue size (x across, y up from the floor, z towards the front).
 */
export interface FireSpec { width: number; height: number; base: number; z: number }
export const FIRES: Record<string, FireSpec> = {
  wood_stove: { width: 0.3, height: 0.25, base: 0.33, z: 0.058 },
  fireplace_modern: { width: 1.0, height: 0.32, base: 0.445, z: 0.03 },
};

const NO_RAYCAST = () => null;

const VERTEX = /* glsl */ `
attribute float seed;
varying vec2 vUv;
varying float vSeed;
void main() {
  vUv = uv;
  vSeed = seed;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

// Flames as a shape, not a picture: a row of tongues whose height wanders, eaten
// from above by noise that scrolls upwards, leaning further the higher they go.
// Colour follows heat: white-yellow low in the middle, orange, then deep red at
// the tips and edges where a real flame is coolest.
const FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uAspect;
uniform float uStrength;
varying vec2 vUv;
varying float vSeed;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + vec2(17.0, 9.0); a *= 0.5; }
  return s;
}
void main() {
  float t = uTime;
  float x = vUv.x * uAspect * 2.4 + vSeed * 13.0;
  x += (fbm(vec2(vUv.y * 2.5 - t * 1.1, vSeed * 7.0)) - 0.5) * 0.9 * vUv.y;
  float top = 0.3 + 0.95 * fbm(vec2(x * 1.5, t * 0.85 + vSeed * 3.0));
  float eat = fbm(vec2(x * 3.2, vUv.y * 3.6 - t * 2.7 + vSeed * 5.0));
  float d = vUv.y / top + (eat - 0.5) * 0.6;
  float body = 1.0 - smoothstep(0.5, 1.0, d);
  body *= smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x) * smoothstep(0.0, 0.05, vUv.y);
  float heat = clamp(body * (1.0 - 0.85 * clamp(d, 0.0, 1.0)) * 1.25, 0.0, 1.0);
  vec3 col = mix(vec3(0.85, 0.1, 0.02), vec3(1.0, 0.42, 0.05), smoothstep(0.0, 0.35, heat));
  col = mix(col, vec3(1.0, 0.78, 0.3), smoothstep(0.3, 0.7, heat));
  col = mix(col, vec3(1.0, 0.96, 0.82), smoothstep(0.72, 1.0, heat));
  gl_FragColor = vec4(col * uStrength, body);
  #include <colorspace_fragment>
}`;

/** One clock for every fire in the scene. */
const TIME = { value: 0 };

/** Three sheets of flame a few centimetres apart, the outer two turned a little,
 *  so the fire has depth from the side instead of being a picture on a card. */
function sheets(width: number, height: number): THREE.BufferGeometry {
  const parts: number[] = [], uvs: number[] = [], seeds: number[] = [], index: number[] = [];
  const add = (dz: number, yaw: number, w: number, h: number, seed: number) => {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const at = parts.length / 3;
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      const lx = (u - 0.5) * w;
      parts.push(lx * c, v * h, dz - lx * s);
      uvs.push(u, v);
      seeds.push(seed);
    }
    index.push(at, at + 1, at + 2, at, at + 2, at + 3);
  };
  add(0, 0, width, height, 0.13);
  add(-0.035, 0.22, width * 0.92, height * 0.9, 0.57);
  add(0.035, -0.22, width * 0.86, height * 0.78, 0.91);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(parts, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('seed', new THREE.Float32BufferAttribute(seeds, 1));
  g.setIndex(index);
  return g;
}

let still: THREE.CanvasTexture | null = null;
/** A painted flame for the path tracer, which cannot run the shader: it becomes
 *  a real light source there, so the fire lights the room in a traced photo. */
function stillFlame(): THREE.CanvasTexture {
  if (still) return still;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.globalCompositeOperation = 'lighter';
  const tongue = (cx: number, w: number, h: number) => {
    const grad = g.createRadialGradient(cx, 128, 2, cx, 128 - h * 0.35, h);
    grad.addColorStop(0, 'rgba(255,245,210,1)');
    grad.addColorStop(0.25, 'rgba(255,190,70,0.95)');
    grad.addColorStop(0.55, 'rgba(255,100,15,0.7)');
    grad.addColorStop(1, 'rgba(200,30,0,0)');
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(cx - w, 128);
    g.bezierCurveTo(cx - w, 128 - h * 0.5, cx - w * 0.2, 128 - h * 0.7, cx + w * 0.15, 128 - h);
    g.bezierCurveTo(cx + w * 0.3, 128 - h * 0.6, cx + w, 128 - h * 0.45, cx + w, 128);
    g.fill();
  };
  [[40, 26, 78], [86, 30, 112], [128, 28, 92], [170, 32, 120], [214, 26, 84], [62, 18, 56], [150, 18, 60], [196, 16, 50]]
    .forEach(([cx, w, h]) => tongue(cx, w, h));
  still = new THREE.CanvasTexture(c);
  still.colorSpace = THREE.SRGBColorSpace;
  return still;
}

/**
 * The fire in a stove or fireplace. It moves whenever the view is being
 * redrawn anyway (orbiting, walking through); it never asks for frames of its
 * own, so a house with a fire in it costs nothing extra while it sits still.
 */
export default function Flames({ spec, scale }: { spec: FireSpec; scale: number }) {
  const shader = useContext(ReflectionsContext).glass; // false only in the path-traced photo
  const night = useNightGlow();
  const width = spec.width * scale, height = spec.height * scale;
  const geometry = useMemo(() => sheets(width, height), [width, height]);
  const material = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    uniforms: { uTime: TIME, uAspect: { value: width / height }, uStrength: { value: 1.6 } },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  }), [width, height]);
  // Both are handed to the mesh as props, which R3F leaves alone on unmount.
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);
  useRetainedTexture(shader ? null : stillFlame());
  useFrame(() => { TIME.value = (performance.now() / 1000) % 3600; });

  if (!shader) {
    return (
      <mesh position={[0, spec.base * scale + height / 2, spec.z * scale]} raycast={NO_RAYCAST}>
        <planeGeometry args={[width, height]} />
        <meshStandardMaterial map={stillFlame()} emissiveMap={stillFlame()} emissive="#ffffff" emissiveIntensity={6} color="#000000" transparent alphaTest={0.08} side={THREE.DoubleSide} />
      </mesh>
    );
  }
  return (
    <group>
      <mesh geometry={geometry} material={material} position={[0, spec.base * scale, spec.z * scale]} renderOrder={4} raycast={NO_RAYCAST} userData={{ fire: true }} />
      {/* The glow a fire throws on the floor in front of it: faint by day, the
          light of the room once the sun is down. */}
      <GroundPool y={0.012} z={spec.z * scale + 0.75} radius={0.9 + width * 0.6} color="#ff9440" glow={0.1 + 0.5 * night} />
    </group>
  );
}
