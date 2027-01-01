import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { GLOW_FADE_MS, useChangeGlow } from '../../lib/changeGlow';
import { WALL_MS } from '../../lib/homeChange';

/**
 * The glow round the selected furniture in 3D, drawn round the model's own
 * shape.
 *
 * Just before each frame the selected pieces alone are drawn flat into a
 * picture of their own; one see-through rectangle, no bigger than they are on
 * screen, then lights up the pixels just outside that shape. It needs no
 * post-processing chain, so phones get the same picture as desktops.
 */

/** The groups of the pieces selected right now (Furniture3D adds itself). */
const selected = new Set<THREE.Object3D>();

/** Furniture3D's group `ref` glows while `on`. */
export function useSelectionGlow(ref: React.RefObject<THREE.Object3D>, on: boolean) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    const group = ref.current;
    if (!on || !group) return;
    selected.add(group);
    invalidate();
    return () => { selected.delete(group); invalidate(); };
  }, [ref, on, invalidate]);
}

/** The same light round what the AI bar has just changed; a new wall rises from the ground with it. */
export function useChangedGlow(ref: React.RefObject<THREE.Object3D>, id: string, others?: { id: string }[]) {
  const invalidate = useThree((s) => s.invalidate);
  const on = useChangeGlow((s) => s.ids.size > 0 && (s.ids.has(id) || !!others?.some((o) => s.ids.has(o.id))));
  const delay = useChangeGlow((s) => s.rising.get(id));
  useSelectionGlow(ref, on);
  useLayoutEffect(() => {
    const group = ref.current;
    if (delay === undefined || !group) return;
    const { since } = useChangeGlow.getState();
    let raf = 0;
    const step = () => {
      const p = Math.max(0, Math.min(1, (performance.now() - since - delay) / WALL_MS));
      group.scale.y = Math.max(0.004, 1 - (1 - p) ** 3);
      invalidate();
      if (p < 1) raf = requestAnimationFrame(step);
    };
    step();
    return () => { cancelAnimationFrame(raf); group.scale.y = 1; invalidate(); };
  }, [ref, delay, invalidate]);
}

/** What changed is lit from inside this long. */
const FLASH_MS = 1300;
/** How far the light reaches beyond the shape, in CSS pixels. */
const REACH = 26;
/** Only the main camera sees this layer: a polished floor does not mirror the glow. */
const LAYER = 5;

const vertexShader = /* glsl */ `
uniform vec4 box; // the rectangle on screen, 0..1: left, bottom, right, top
varying vec2 vUv;
void main() {
  vUv = mix(box.xy, box.zw, uv);
  gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0);
}`;

const fragmentShader = /* glsl */ `
uniform sampler2D mask;
uniform vec2 px; // one CSS pixel in uv
uniform vec3 accent;
uniform float strength;
uniform float flash;
varying vec2 vUv;
float ring(float r, float turn) {
  float s = 0.0;
  for (int i = 0; i < 12; i++) {
    float a = (float(i) + turn) * 0.5235988;
    s += texture2D(mask, vUv + vec2(cos(a), sin(a)) * r * px).a;
  }
  return s / 12.0;
}
void main() {
  float self = texture2D(mask, vUv).a;
  if (self > 0.99 && flash < 0.01) discard;
  float g = ring(2.5, 0.0) * 0.26 + ring(6.0, 0.5) * 0.24 + ring(11.0, 0.25) * 0.2 + ring(17.0, 0.75) * 0.17 + ring(24.0, 0.4) * 0.13;
  float a = min(1.0, g * 2.6);
  // What has just changed lights up as a whole for a moment.
  gl_FragColor = vec4(mix(accent, vec3(0.75, 0.88, 1.0), a * a * (1.0 - self)), (a * (1.0 - self) + self * flash) * strength);
  if (gl_FragColor.a < 0.004) discard;
  #include <colorspace_fragment>
}`;

/** The square is given only by its uv: a pass that swaps the materials (the
 *  normals of the post chain) then draws nothing of it. */
function screenRectangle(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

/** What a piece's own material looks like in the flat picture: the same holes
 *  (leaves cut out of a card) and the same cut (stairs), nothing else. */
function flat(own: THREE.Material, kept: WeakMap<THREE.Material, THREE.Material>, plain: THREE.Material): THREE.Material {
  const map = (own as THREE.MeshStandardMaterial).map;
  if (!(own.alphaTest > 0 && map) && !own.clippingPlanes?.length) return plain;
  let m = kept.get(own) as THREE.MeshBasicMaterial | undefined;
  if (!m) {
    m = plain.clone() as THREE.MeshBasicMaterial;
    if (own.alphaTest > 0 && map) { m.map = map; m.alphaTest = own.alphaTest; }
    kept.set(own, m);
  }
  m.clippingPlanes = own.clippingPlanes;
  return m;
}

export default function SelectionGlow() {
  const { gl, scene, camera, size, invalidate } = useThree();
  const quad = useRef<THREE.Mesh>(null);

  const kit = useMemo(() => {
    const target = new THREE.WebGLRenderTarget(1, 1, { samples: 4, depthBuffer: false });
    const stage = new THREE.Scene();
    stage.matrixWorldAutoUpdate = false;
    const plain = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false, fog: false, depthTest: false, depthWrite: false });
    const material = new THREE.ShaderMaterial({
      vertexShader, fragmentShader, transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
      uniforms: {
        mask: { value: target.texture }, box: { value: new THREE.Vector4() }, px: { value: new THREE.Vector2() },
        accent: { value: new THREE.Color('#4c8dff') }, strength: { value: 1 }, flash: { value: 0 },
      },
    });
    return { target, stage, plain, material, geometry: screenRectangle(), kept: new WeakMap<THREE.Material, THREE.Material>(),
      clear: new THREE.Color(), box: new THREE.Box3(), part: new THREE.Box3(), v: new THREE.Vector3() };
  }, []);
  useEffect(() => () => {
    kit.target.dispose(); kit.material.dispose(); kit.geometry.dispose(); kit.plain.dispose();
  }, [kit]);

  const fading = useChangeGlow((s) => s.fading);
  const since = useChangeGlow((s) => s.since);
  const fadeFrom = useRef(0);
  useEffect(() => { fadeFrom.current = performance.now(); if (fading) invalidate(); }, [fading, invalidate]);

  useFrame(() => {
    const mesh = quad.current;
    if (!mesh) return;
    mesh.visible = false;
    if (!selected.size) return;
    kit.material.uniforms.strength.value = fading ? Math.max(0, 1 - (performance.now() - fadeFrom.current) / GLOW_FADE_MS) : 1;
    kit.material.uniforms.flash.value = since ? 0.55 * Math.max(0, 1 - (performance.now() - since) / FLASH_MS) : 0;
    if (fading || kit.material.uniforms.flash.value > 0) invalidate();
    const pieces = [...selected].filter((o) => {
      let top: THREE.Object3D = o, seen = o.visible;
      while (top.parent) { top = top.parent; seen = seen && top.visible; }
      return seen && top === scene;
    });
    if (!pieces.length) return;

    camera.updateMatrixWorld();
    camera.layers.enable(LAYER);
    let [l, b, r, t] = [1, 1, -1, -1];
    const hidden: THREE.Object3D[] = [];
    const swapped: [THREE.Mesh, THREE.Material | THREE.Material[]][] = [];
    const leaveOut = (o: THREE.Object3D) => { o.visible = false; hidden.push(o); };
    const flatten = (o: THREE.Object3D) => {
      if (!o.visible) return;
      const m = o as THREE.Mesh;
      const own = m.isMesh ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
      // The shade on the floor and editor parts are not its shape, nor is
      // light: a flame, the halo of a lamp.
      if (o.userData.noGlow || o.userData.overlay || (o as THREE.Line).isLine || (o as THREE.Points).isPoints || (o as THREE.Sprite).isSprite
        || own.some((x) => x.blending === THREE.AdditiveBlending || (x as THREE.ShaderMaterial).isShaderMaterial)) { leaveOut(o); return; }
      if (own.some((x) => x.visible)) { // not the grab box
        if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
        kit.box.union(kit.part.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld));
        swapped.push([m, m.material]);
        m.material = Array.isArray(m.material) ? own.map((x) => flat(x, kit.kept, kit.plain)) : flat(own[0], kit.kept, kit.plain);
      }
      for (const child of o.children) flatten(child);
    };
    const before = gl.getRenderTarget(), alpha = gl.getClearAlpha(), shadows = gl.shadowMap.autoUpdate, auto = gl.autoClear;
    gl.getClearColor(kit.clear);
    try {
      for (const piece of pieces) {
        piece.updateWorldMatrix(true, true);
        kit.box.makeEmpty();
        flatten(piece);
        // Where it is on screen.
        const { min, max } = kit.box;
        if (kit.box.isEmpty()) continue;
        for (let i = 0; i < 8; i++) {
          kit.v.set(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z).applyMatrix4(camera.matrixWorldInverse);
          // A corner behind the eye has no place on screen: take all of it.
          if (kit.v.z > -0.05) { l = b = -1; r = t = 1; break; }
          kit.v.applyMatrix4(camera.projectionMatrix);
          l = Math.min(l, kit.v.x); r = Math.max(r, kit.v.x); b = Math.min(b, kit.v.y); t = Math.max(t, kit.v.y);
        }
      }
      const { px, box } = kit.material.uniforms;
      const [mx, my] = [REACH / size.width, REACH / size.height];
      px.value.set(1 / size.width, 1 / size.height);
      box.value.set(Math.max(0, l / 2 + 0.5 - mx), Math.max(0, b / 2 + 0.5 - my), Math.min(1, r / 2 + 0.5 + mx), Math.min(1, t / 2 + 0.5 + my));
      if (box.value.x >= box.value.z || box.value.y >= box.value.w) return; // out of view

      const ratio = Math.min(gl.getPixelRatio(), 2);
      const [w, h] = [Math.max(1, Math.round(size.width * ratio)), Math.max(1, Math.round(size.height * ratio))];
      if (kit.target.width !== w || kit.target.height !== h) kit.target.setSize(w, h);
      // Borrowed, not moved: they keep their place in the real scene.
      kit.stage.children = pieces;
      gl.shadowMap.autoUpdate = false;
      gl.autoClear = true;
      gl.setClearColor(0x000000, 0);
      gl.setRenderTarget(kit.target);
      gl.render(kit.stage, camera);
      mesh.visible = true;
    } finally {
      kit.stage.children = [];
      for (const [m, own] of swapped) m.material = own;
      for (const o of hidden) o.visible = true;
      gl.setRenderTarget(before);
      gl.setClearColor(kit.clear, alpha);
      gl.shadowMap.autoUpdate = shadows;
      gl.autoClear = auto;
    }
  });

  // Editor chrome: left out of saved renders (see CaptureBridge).
  return (
    <mesh
      ref={quad}
      visible={false}
      geometry={kit.geometry}
      material={kit.material}
      layers={LAYER}
      frustumCulled={false}
      renderOrder={9999}
      raycast={() => null}
      userData={{ overlay: true }}
    />
  );
}
