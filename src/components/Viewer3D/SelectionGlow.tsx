import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useDesign } from '../../store/designStore';

/**
 * The selected furniture's outline in 3D, drawn round the model's own shape.
 *
 * Just before each frame the selected pieces alone are drawn flat white into a
 * small off-screen picture; one see-through rectangle, no bigger than they are
 * on screen, then draws a line or a glow where that shape ends. It needs no
 * post-processing chain, so phones get the same picture as desktops.
 */
export type SelectionLook = 'line' | 'glow' | 'tint' | 'floor';

/** How far beyond the shape anything is drawn, in CSS pixels. */
const REACH = 26;
const ACCENT = new THREE.Color('#4c8dff');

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
uniform int look;
varying vec2 vUv;
float ring(float r, float turn) {
  float s = 0.0;
  for (int i = 0; i < 12; i++) {
    float a = (float(i) + turn) * 0.5235988;
    s = max(s, texture2D(mask, vUv + vec2(cos(a), sin(a)) * r * px).r);
  }
  return s;
}
float soft(float r, float turn) {
  float s = 0.0;
  for (int i = 0; i < 12; i++) {
    float a = (float(i) + turn) * 0.5235988;
    s += texture2D(mask, vUv + vec2(cos(a), sin(a)) * r * px).r;
  }
  return s / 12.0;
}
void main() {
  float self = texture2D(mask, vUv).r;
  float line = max(ring(1.1, 0.0), ring(2.0, 0.5));
  float wide = max(line, ring(3.4, 0.25));
  vec4 c = vec4(0.0);
  if (look == 0) { // a white line with a blue edge: seen on light and dark
    c = mix(vec4(accent, wide), vec4(vec3(1.0), 1.0), line);
    c.a = wide * (1.0 - self);
  } else {
    float g = soft(2.5, 0.0) * 0.26 + soft(6.0, 0.5) * 0.24 + soft(11.0, 0.25) * 0.2 + soft(17.0, 0.75) * 0.17 + soft(24.0, 0.4) * 0.13;
    float a = min(1.0, g * 2.6);
    if (look == 1) c = vec4(mix(accent, vec3(0.75, 0.88, 1.0), a * a), a * (1.0 - self));
    else c = vec4(mix(vec3(0.62, 0.82, 1.0), accent, 1.0 - self), max(line * (1.0 - self), self * 0.3));
  }
  if (c.a < 0.004) discard;
  gl_FragColor = c;
}`;

/** The flat square is given only by its uv: a pass that swaps the materials
 *  (the normals of the post chain) then draws nothing of it. */
function screenRectangle(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

export default function SelectionGlow({ look = 'line' }: { look?: SelectionLook }) {
  const { gl, scene, camera, size, invalidate } = useThree();
  const quad = useRef<THREE.Mesh>(null);
  const selection = useDesign((s) => s.selection);
  const selectedIds = useDesign((s) => s.selectedIds);
  const ids = useMemo(() => {
    const all = new Set(selectedIds);
    if (selection.kind === 'furniture' && selection.id) all.add(selection.id);
    return all;
  }, [selection, selectedIds]);

  const kit = useMemo(() => {
    const target = new THREE.WebGLRenderTarget(1, 1, { samples: 4, depthBuffer: false });
    const stage = new THREE.Scene();
    stage.matrixWorldAutoUpdate = false;
    stage.overrideMaterial = new THREE.MeshBasicMaterial({ color: '#fff', side: THREE.DoubleSide, toneMapped: false, depthTest: false, depthWrite: false });
    const material = new THREE.ShaderMaterial({
      vertexShader, fragmentShader, transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
      uniforms: {
        mask: { value: target.texture }, box: { value: new THREE.Vector4() }, px: { value: new THREE.Vector2() },
        accent: { value: ACCENT }, look: { value: 0 },
      },
    });
    return { target, stage, material, geometry: screenRectangle() };
  }, []);
  useEffect(() => () => {
    kit.target.dispose(); kit.material.dispose(); kit.geometry.dispose();
    (kit.stage.overrideMaterial as THREE.Material).dispose();
  }, [kit]);
  useEffect(() => { invalidate(); }, [ids, look, invalidate]);

  const was = useMemo(() => ({ clear: new THREE.Color(), box: new THREE.Box3(), part: new THREE.Box3(), v: new THREE.Vector3() }), []);
  useFrame(() => {
    const mesh = quad.current;
    if (!mesh) return;
    mesh.visible = false;
    if (!ids.size) return;
    const pieces: THREE.Object3D[] = [];
    scene.traverseVisible((o) => { if (ids.has(o.userData.furnitureId)) pieces.push(o); });
    if (!pieces.length) return;

    // Where they are on screen.
    camera.updateMatrixWorld();
    let [l, b, r, t] = [1, 1, -1, -1];
    const hidden: THREE.Object3D[] = [];
    for (const piece of pieces) {
      piece.updateWorldMatrix(true, true);
      // Not the shape: shades on the floor and editor parts, with all in them.
      piece.traverseVisible((o) => { if (o.userData.noOutline || o.userData.overlay) hidden.push(o); });
      for (const o of hidden) o.visible = false;
      was.box.makeEmpty();
      piece.traverseVisible((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        // The grab box is not drawn either.
        const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.Material;
        if (!mat.visible) return;
        m.geometry.boundingBox ?? m.geometry.computeBoundingBox();
        was.box.union(was.part.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld));
      });
      const { min, max } = was.box;
      for (let i = 0; i < 8; i++) {
        was.v.set(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z).applyMatrix4(camera.matrixWorldInverse);
        // A corner behind the eye has no place on screen: take all of it.
        if (was.v.z > -0.05) { l = b = -1; r = t = 1; break; }
        was.v.applyMatrix4(camera.projectionMatrix);
        l = Math.min(l, was.v.x); r = Math.max(r, was.v.x); b = Math.min(b, was.v.y); t = Math.max(t, was.v.y);
      }
    }
    const u = kit.material.uniforms;
    u.px.value.set(1 / size.width, 1 / size.height);
    const [mx, my] = [REACH / size.width, REACH / size.height];
    u.box.value.set(Math.max(0, l / 2 + 0.5 - mx), Math.max(0, b / 2 + 0.5 - my), Math.min(1, r / 2 + 0.5 + mx), Math.min(1, t / 2 + 0.5 + my));
    if (u.box.value.x >= u.box.value.z || u.box.value.y >= u.box.value.w) { for (const o of hidden) o.visible = true; return; }

    const ratio = Math.min(gl.getPixelRatio(), 2);
    const [w, h] = [Math.round(size.width * ratio), Math.round(size.height * ratio)];
    if (kit.target.width !== w || kit.target.height !== h) kit.target.setSize(w, h);
    const before = gl.getRenderTarget(), alpha = gl.getClearAlpha(), shadows = gl.shadowMap.autoUpdate, auto = gl.autoClear;
    gl.getClearColor(was.clear);
    try {
      // Borrowed, not moved: they keep their place in the real scene.
      kit.stage.children = pieces;
      gl.shadowMap.autoUpdate = false;
      gl.autoClear = true;
      gl.setClearColor(0x000000, 0);
      gl.setRenderTarget(kit.target);
      gl.render(kit.stage, camera);
    } finally {
      kit.stage.children = [];
      gl.setRenderTarget(before);
      gl.setClearColor(was.clear, alpha);
      gl.shadowMap.autoUpdate = shadows;
      gl.autoClear = auto;
      for (const o of hidden) o.visible = true;
    }
    u.look.value = { line: 0, glow: 1, tint: 2, floor: 1 }[look];
    mesh.visible = true;
  });

  // Editor chrome: left out of saved renders (see CaptureBridge).
  return <mesh ref={quad} visible={false} geometry={kit.geometry} material={kit.material} frustumCulled={false} renderOrder={9999} userData={{ overlay: true }} raycast={() => null} />;
}
