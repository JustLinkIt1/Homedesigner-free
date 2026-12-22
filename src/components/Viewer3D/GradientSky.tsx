import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

/**
 * Art-directed sky: a zenith-to-horizon gradient with a soft sun (or moon)
 * glow. It replaces the physical Preetham sky, whose horizon burned out to
 * flat white at midday and gave a muddy brown dusk. A gradient costs one cheap
 * draw call on every tier, and its horizon colour is handed to the scene fog,
 * so the lawn fades into the sky with no visible edge.
 */
export interface SkyPalette {
  zenith: string;
  horizon: string;
  /** Sky tint for the hemisphere light, so fill light matches the sky. */
  hemi: string;
}

const KEYS = {
  noon: { zenith: '#5f97d3', horizon: '#dbe9f3', hemi: '#f4f7fb' },
  dusk: { zenith: '#465a92', horizon: '#f6b785', hemi: '#ffdcba' },
  night: { zenith: '#070b17', horizon: '#18233d', hemi: '#2a3654' },
} as const;

const WHITE = new THREE.Color('#ffffff');

const mixHex = (a: string, b: string, t: number) =>
  `#${new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString()}`;

/** `day` and `moon` come from sunModel(): dusk at the hand-over between them. */
export function skyPalette(day: number, moon: number): SkyPalette {
  const to = day > 0 ? KEYS.noon : KEYS.night;
  const x = day > 0 ? Math.min(1, day / 0.5) : moon;
  const t = x * x * (3 - 2 * x);
  return {
    zenith: mixHex(KEYS.dusk.zenith, to.zenith, t),
    horizon: mixHex(KEYS.dusk.horizon, to.horizon, t),
    hemi: mixHex(KEYS.dusk.hemi, to.hemi, t),
  };
}

const TREES = new THREE.Color('#2f4a2c');
/** The far tree line before haze: dark by night, full green by mid-morning. */
const treeLineColor = (day: number, moon: number) =>
  TREES.clone().multiplyScalar(moon > 0 ? 0.12 : 0.3 + 0.7 * Math.min(1, day * 2));

/**
 * The colour the ground should fade to in the distance: the hazed tree line it
 * runs up to, not the pale sky above it (which left a white band between the
 * lawn and the trees). Use it as the scene fog colour.
 */
export function horizonHaze(palette: SkyPalette, day: number, moon: number): string {
  return `#${treeLineColor(day, moon).lerp(new THREE.Color(palette.horizon), 0.58).getHexString()}`;
}

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  // Pin to the far plane: always behind the scene, whatever the dome radius.
  gl_Position.z = gl_Position.w;
}`;

const FRAG = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uGlowDir;
uniform vec3 uGlowColor;
uniform float uGlow;
uniform float uDisc;
uniform float uCloud;
uniform vec3 uCloudColor;
uniform vec3 uTreeColor;
const float TREE_HAZE = 0.58;
varying vec3 vDir;
// Value noise, four octaves: loose fair-weather cloud. Fixed, not animated, so a
// still frame and the next one match.
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + vec2(17.0, 9.0); a *= 0.5; }
  return v;
}
void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, 0.0, 1.0);
  vec3 col = mix(uHorizon, uZenith, 1.0 - pow(1.0 - h, 2.5));
  float s = max(dot(d, uGlowDir), 0.0);
  col += uGlowColor * uGlow * (pow(s, uDisc) * 3.0 + pow(s, 40.0) * 0.22 + pow(s, 6.0) * 0.07);
  if (uCloud > 0.0 && d.y > 0.02) {
    // A flat cloud deck seen from below: project the view ray onto it.
    vec2 p = d.xz / (d.y + 0.12) * 1.15;
    // Drawn out along one axis and broken up by a finer layer: wisps, not blobs.
    vec2 q = vec2(p.x * 0.62 + p.y * 0.2, p.y * 1.5);
    float n = fbm(q + vec2(3.7, 1.3)) * 0.72 + fbm(q * 4.3 + vec2(9.1, 4.7)) * 0.28;
    float cover = smoothstep(0.47, 0.8, n);
    // Thin out to nothing at the horizon (haze) and a little overhead.
    cover *= smoothstep(0.02, 0.2, d.y) * (1.0 - 0.35 * smoothstep(0.6, 1.0, d.y));
    // Lit side toward the sun, a grey base away from it.
    float lit = 0.82 + 0.18 * smoothstep(0.0, 1.0, s) + 0.1 * (n - 0.65);
    col = mix(col, uCloudColor * lit, cover * uCloud);
  }
  // A far tree line: woods and hedgerows a long way off, hazed toward the sky.
  // Without it the lawn meets the sky on a ruled line.
  float az = atan(d.z, d.x);
  float top = 0.008 + 0.011 * noise(vec2(az * 14.0, 2.0)) + 0.006 * noise(vec2(az * 70.0, 7.0)) + 0.003 * noise(vec2(az * 260.0, 3.0));
  float trees = 1.0 - smoothstep(top - 0.002, top + 0.0015, d.y);
  col = mix(col, mix(uTreeColor, uHorizon, TREE_HAZE), trees);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function GradientSky({
  palette,
  glowDir,
  glowColor,
  day,
  moon,
}: {
  palette: SkyPalette;
  /** Direction to the sun by day, the moon by night. */
  glowDir: [number, number, number];
  glowColor: string;
  day: number;
  moon: number;
}) {
  const ref = useRef<THREE.Mesh>(null);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: FRAG,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          uZenith: { value: new THREE.Color() },
          uHorizon: { value: new THREE.Color() },
          uGlowDir: { value: new THREE.Vector3(0, 1, 0) },
          uGlowColor: { value: new THREE.Color() },
          uGlow: { value: 0 },
          uDisc: { value: 900 },
          uCloud: { value: 0 },
          uCloudColor: { value: new THREE.Color() },
          uTreeColor: { value: new THREE.Color() },
        },
      }),
    [],
  );
  useEffect(() => () => material.dispose(), [material]);

  const u = material.uniforms;
  u.uZenith.value.set(palette.zenith);
  u.uHorizon.value.set(palette.horizon);
  u.uGlowDir.value.set(glowDir[0], glowDir[1], glowDir[2]).normalize();
  u.uGlowColor.value.set(glowColor);
  // The sun fades out as it sets; the moon is a smaller, dimmer disc.
  u.uGlow.value = moon > 0 ? moon * 0.55 : Math.min(1, day * 5);
  u.uDisc.value = moon > 0 ? 2600 : 900;
  // Fair-weather cloud: white by day, warmed by the low sun, a faint grey veil at night.
  u.uCloud.value = moon > 0 ? 0.22 * moon : 0.35 + 0.5 * Math.min(1, day * 2);
  u.uTreeColor.value.copy(treeLineColor(day, moon));
  u.uCloudColor.value.set(palette.horizon).lerp(WHITE, moon > 0 ? 0.1 : 0.35 + 0.6 * Math.min(1, day * 1.5));

  // Keep the dome centred on the camera so it never shows parallax.
  useFrame(({ camera }) => {
    ref.current?.position.copy(camera.position);
  });

  return (
    <mesh ref={ref} material={material} frustumCulled={false} renderOrder={-1000}>
      <sphereGeometry args={[100, 32, 16]} />
    </mesh>
  );
}
