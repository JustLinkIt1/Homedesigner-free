import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useChangeGlow } from '../../lib/changeGlow';

const EACH = 16;
const LIFE_MS = 1100;

/** Blue sparks where the AI bar puts something down. One draw call; slow phones are given none (lib/playPlanChange). */
export default function ChangeSparks() {
  const sparks = useChangeGlow((s) => s.sparks);
  const since = useChangeGlow((s) => s.since);
  return sparks.length ? <Burst key={since} /> : null;
}

function Burst() {
  const { sparks, since } = useChangeGlow.getState();
  const points = useRef<THREE.Points>(null);
  const kit = useMemo(() => {
    const n = sparks.length * EACH;
    const start = new Float32Array(n * 3), speed = new Float32Array(n * 3), delay = new Float32Array(n);
    sparks.forEach((s, i) => {
      for (let k = 0; k < EACH; k++) {
        const j = i * EACH + k, a = Math.random() * Math.PI * 2, r = 0.25 + Math.random() * 0.6;
        start.set([s.at.x / 100, s.elevation / 100 + 0.15, s.at.y / 100], j * 3);
        speed.set([Math.cos(a) * r, 0.9 + Math.random() * 1.1, Math.sin(a) * r], j * 3);
        delay[j] = s.delay + Math.random() * 120;
      }
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(start, 3));
    geometry.setAttribute('speed', new THREE.BufferAttribute(speed, 3));
    geometry.setAttribute('delay', new THREE.BufferAttribute(delay, 1));
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending,
      uniforms: { now: { value: 0 }, size: { value: 1 } },
      vertexShader: /* glsl */ `
        attribute vec3 speed; attribute float delay; uniform float now; uniform float size; varying float vLife;
        void main() {
          float t = (now - delay) / ${LIFE_MS.toFixed(1)};
          vLife = t < 0.0 || t > 1.0 ? 0.0 : 1.0 - t;
          float s = max(t, 0.0);
          vec4 p = modelViewMatrix * vec4(position + speed * s * (1.6 - 0.8 * s), 1.0);
          gl_Position = projectionMatrix * p;
          gl_PointSize = vLife > 0.0 ? size * (0.4 + vLife) / -p.z : 0.0;
        }`,
      fragmentShader: /* glsl */ `
        varying float vLife;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          if (d > 1.0 || vLife <= 0.0) discard;
          gl_FragColor = vec4(mix(vec3(0.3, 0.55, 1.0), vec3(0.85, 0.93, 1.0), 1.0 - d), (1.0 - d) * vLife);
        }`,
    });
    return { geometry, material, end: Math.max(...delay) + LIFE_MS };
  }, [sparks]);
  useEffect(() => () => { kit.geometry.dispose(); kit.material.dispose(); }, [kit]);
  useFrame(({ size, gl, invalidate }) => {
    const now = performance.now() - since;
    kit.material.uniforms.now.value = now;
    kit.material.uniforms.size.value = size.height * gl.getPixelRatio() * 0.11;
    if (points.current) points.current.visible = now < kit.end;
    if (now < kit.end) invalidate();
  });
  return <points ref={points} geometry={kit.geometry} material={kit.material} frustumCulled={false} raycast={() => null} userData={{ overlay: true, noGlow: true }} />;
}
