// Reflections for the 3D view.
//
//  - Glass: a thin additive layer that mirrors a painted sky. It follows the
//    viewing angle the way real glass does (faint face on, bright at a glancing
//    angle), costs nothing extra to draw, and so runs on every device.
//  - Polished floors: one mirrored render of the scene per storey, laid over the
//    gloss tiles as a soft, angle-dependent reflection. It costs a second scene
//    render, so it is only switched on where the full effects already run.
//
// The path tracer makes its own reflections; both are switched off there.
import { createContext, useContext, useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Shared glass and floor rendering options for every storey. */
export const ReflectionsContext = createContext({ glass: true, floors: false, transmission: true });

// ---- the sky that glass mirrors ---------------------------------------------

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

let skyMap: THREE.Texture | null = null;

/** A painted sky (blue to a pale horizon, loose cloud, a tree line, dull ground below:
 *  a green one turned every window green)
 *  as a panorama, used only as what glass reflects. Built once. */
export function skyReflectionMap(): THREE.Texture {
  if (skyMap) return skyMap;
  const W = 1024, H = 512;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d')!;
  const sky = g.createLinearGradient(0, 0, 0, H / 2);
  sky.addColorStop(0, '#3d6db3');
  sky.addColorStop(0.55, '#7fa8dc');
  sky.addColorStop(1, '#dbe8f5');
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H / 2);
  const ground = g.createLinearGradient(0, H / 2, 0, H);
  ground.addColorStop(0, '#55544d');
  ground.addColorStop(1, '#2b2a27');
  g.fillStyle = ground;
  g.fillRect(0, H / 2, W, H / 2);
  const rand = rng(41);
  // Cloud: soft white puffs in loose banks, wider than tall.
  for (let bank = 0; bank < 9; bank++) {
    const bx = rand() * W, by = H * (0.16 + rand() * 0.26);
    for (let i = 0; i < 14; i++) {
      const x = bx + (rand() - 0.5) * 190, y = by + (rand() - 0.5) * 26;
      const r = 22 + rand() * 40;
      for (const dx of [-W, 0, W]) { // wrap, so the panorama has no seam
        const puff = g.createRadialGradient(x + dx, y, 0, x + dx, y, r);
        puff.addColorStop(0, 'rgba(255,255,255,0.5)');
        puff.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = puff;
        g.save();
        g.translate(x + dx, y);
        g.scale(1.9, 0.55);
        g.translate(-(x + dx), -y);
        g.fillRect(x + dx - r, y - r, r * 2, r * 2);
        g.restore();
      }
    }
  }
  // A tree line on the horizon: what a real window shows against the sky.
  g.fillStyle = '#39402f';
  g.beginPath();
  g.moveTo(0, H / 2 + 2);
  let h = 6;
  for (let x = 0; x <= W; x += 6) {
    h = Math.max(2, Math.min(11, h + (rand() - 0.5) * 5));
    const edge = Math.min(x, W - x) / 60; // meet at the seam
    g.lineTo(x, H / 2 - (edge < 1 ? 6 + (h - 6) * edge : h));
  }
  g.lineTo(W, H / 2 + 2);
  g.closePath();
  g.fill();
  const t = new THREE.CanvasTexture(cv);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  skyMap = t;
  return t;
}

const SHEEN_GAIN = 2.0;
const PANE_GAIN = 1.5;
let sheen: THREE.MeshPhysicalMaterial | null = null;
let pane: THREE.MeshStandardMaterial | null = null;
let nightPane: THREE.MeshStandardMaterial | null = null;
let daylight = 1;

/** The reflective layer over a sheet of glass: black, so it only ever adds light. */
export function glassSheenMaterial(): THREE.MeshPhysicalMaterial {
  if (!sheen) {
    sheen = new THREE.MeshPhysicalMaterial({
      // A high index stands in for the two faces (and the coating) of real glazing.
      color: '#000000', roughness: 0.03, metalness: 0, ior: 2.3,
      envMap: skyReflectionMap(), envMapIntensity: SHEEN_GAIN * daylight,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    });
  }
  return sheen;
}

/** The dark, mirror-ish backing that makes a window read as glass from outside. */
export function outsideGlassMaterial(): THREE.MeshStandardMaterial {
  if (!pane) {
    pane = new THREE.MeshStandardMaterial({
      color: '#2b2f32', transparent: true, opacity: 0.8, roughness: 0.08, metalness: 0.55,
      envMap: skyReflectionMap(), envMapIntensity: PANE_GAIN * daylight, depthWrite: false,
    });
  }
  return pane;
}

/** The same pane for an opening that stands open by day (a casement with its
 *  sash swung out has no backing pane): not drawn at all in daylight, and from
 *  dusk it fades in to match the other windows, so the opening glows with them. */
export function nightGlassMaterial(): THREE.MeshStandardMaterial {
  if (!nightPane) {
    nightPane = outsideGlassMaterial().clone();
    nightPane.opacity = 0;
    nightPane.visible = false;
  }
  return nightPane;
}

/** Lit rooms behind the glass: from dusk, with the Lights switch on, every
 *  outside window pane glows warm. `glow` is 0 by day, 1 at night. */
export function setWindowGlow(glow: number) {
  const m = outsideGlassMaterial();
  m.emissive.set('#ffbf7a');
  m.emissiveIntensity = 1.5 * glow;
  const n = nightGlassMaterial();
  n.emissive.copy(m.emissive);
  n.emissiveIntensity = m.emissiveIntensity;
  n.opacity = m.opacity * Math.min(1, glow * 3);
  n.visible = glow > 0;
}

/** Follow the clock: glass mirrors a bright sky by day and next to nothing at night. */
export function setReflectionDaylight(day: number) {
  daylight = 0.06 + 0.94 * Math.max(0, Math.min(1, day));
  if (sheen) sheen.envMapIntensity = SHEEN_GAIN * daylight;
  if (pane) pane.envMapIntensity = PANE_GAIN * daylight;
  if (nightPane) nightPane.envMapIntensity = PANE_GAIN * daylight;
}

/** Sky reflection on the outside face of a pane. `outSide` is the wall's outdoor side. */
export function GlassSheenPlane({ x, y, z, w, h, outSide }: { x: number; y: number; z: number; w: number; h: number; outSide: 1 | -1 }) {
  const on = useContext(ReflectionsContext).glass;
  if (!on) return null;
  return (
    <mesh position={[x, y, z]} rotation={[0, outSide === 1 ? 0 : Math.PI, 0]} material={glassSheenMaterial()} renderOrder={3}>
      <planeGeometry args={[w, h]} />
    </mesh>
  );
}

/** Sky reflection over a glass sheet seen from both sides (a balustrade). */
export function GlassSheenMesh({ geometry }: { geometry: THREE.BufferGeometry }) {
  const on = useContext(ReflectionsContext).glass;
  if (!on) return null;
  return <mesh geometry={geometry} material={glassSheenMaterial()} renderOrder={3} />;
}

// ---- polished floors -----------------------------------------------------------

/** Roughness at or below this counts as polished and takes a reflection. */
export const GLOSS_ROUGHNESS = 0.42;
/** 0 (just polished) to 1 (mirror-polished marble) from a material's roughness. */
export const glossOf = (roughness: number) => Math.max(0, Math.min(1, (0.46 - roughness) / 0.26));

const FLOOR_SHADER = {
  name: 'FloorGloss',
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
    texel: { value: new THREE.Vector2(1 / 1024, 1 / 640) },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    attribute float gloss;
    varying vec4 vUv;
    varying vec3 vWorld;
    varying float vGloss;
    void main() {
      vUv = textureMatrix * vec4(position, 1.0);
      vec4 world = modelMatrix * vec4(position, 1.0);
      vWorld = world.xyz;
      vGloss = gloss;
      gl_Position = projectionMatrix * viewMatrix * world;
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 texel;
    varying vec4 vUv;
    varying vec3 vWorld;
    varying float vGloss;
    void main() {
      vec2 uv = vUv.xy / vUv.w;
      // A polished tile is not a mirror: soften, more so the less polished it is.
      float spread = mix(5.0, 1.6, vGloss);
      vec3 sum = vec3(0.0);
      for (int i = -2; i <= 2; i++) {
        for (int j = -2; j <= 2; j++) {
          sum += min(texture2D(tDiffuse, uv + vec2(float(i), float(j)) * texel * spread).rgb, vec3(3.0));
        }
      }
      vec3 mirrored = sum / 25.0;
      // Fresnel for a floor: next to nothing looking straight down, strong at a glancing angle.
      float facing = clamp(normalize(cameraPosition - vWorld).y, 0.0, 1.0);
      // (Lifted above bare physics, the way a sealed or waxed floor is.)
      float fresnel = 0.12 + 0.88 * pow(1.0 - facing, 4.0);
      float amount = clamp(fresnel * (0.5 + 0.9 * vGloss), 0.0, 0.25 + 0.35 * vGloss);
      gl_FragColor = vec4(mirrored, amount);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};

/**
 * The reflection over one storey's polished floors. `rooms` are floor outlines
 * in metres (x, plan y) with how polished each is; the layer lies a hair above
 * the floor at the group's own height.
 */
export function FloorGloss({ rooms }: { rooms: { shape: THREE.Shape; gloss: number }[] }) {
  const on = useContext(ReflectionsContext).floors;
  const mirror = useMemo(() => {
    if (!on || rooms.length === 0) return null;
    const parts = rooms.map(({ shape, gloss }) => {
      const geo = new THREE.ShapeGeometry(shape);
      // Plan y runs down the page; the mirror must face up, so flip it here and
      // lay the mesh down the other way round.
      geo.scale(1, -1, 1);
      geo.setAttribute('gloss', new THREE.Float32BufferAttribute(new Array(geo.attributes.position.count).fill(gloss), 1));
      return geo;
    });
    const geometry = mergeGeometries(parts, false);
    parts.forEach((p) => p.dispose());
    if (!geometry) return null;
    // No clip bias: the cut must stay above the floor itself (2 mm up), or the
    // mirror sees nothing but the underside of the tiles.
    const m = new Reflector(geometry, { textureWidth: 1024, textureHeight: 640, clipBias: 0, shader: FLOOR_SHADER, multisample: 0 });
    const material = m.material as THREE.ShaderMaterial;
    material.transparent = true;
    material.depthWrite = false;
    material.side = THREE.DoubleSide; // the flip above reversed the winding
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.006;
    m.renderOrder = 2;
    // Depth, normal and shadow passes draw the scene with one override material.
    // Mirroring the scene for those would be wasted work, and would leave the
    // wrong picture in the mirror.
    const render = m.onBeforeRender;
    m.onBeforeRender = function (renderer, scene, camera, ...rest) {
      if (scene.overrideMaterial) return;
      render.call(this, renderer, scene, camera, ...rest);
    };
    return m;
  }, [on, rooms]);
  useEffect(() => () => {
    if (!mirror) return;
    mirror.geometry.dispose();
    mirror.dispose();
  }, [mirror]);
  return mirror ? <primitive object={mirror} /> : null;
}
