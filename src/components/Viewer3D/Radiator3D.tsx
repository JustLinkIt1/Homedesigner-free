// A panel radiator: fluted steel front, slotted top grille, side caps, a
// thermostatic valve and two pipes down to the floor. Hung low on the wall,
// usually under a window.
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Local space: the item's box (w x h x d), base at y = 0, backing onto the wall
 * at z = -d/2. `floorDrop` is how far below the base the floor is (m), for the
 * pipes.
 */
export default function Radiator({ w, d, h, color, floorDrop }: { w: number; d: number; h: number; color: string; floorDrop: number }) {
  const panel = Math.min(0.022, d * 0.25);
  const front = d / 2 - panel / 2;
  // The flutes: one merged mesh of slim rounded ribs across the front panel.
  const flutes = useMemo(() => {
    const pitch = 0.034;
    const n = Math.max(4, Math.round((w - 0.03) / pitch));
    const step = (w - 0.03) / n;
    const rib = new THREE.CylinderGeometry(step * 0.34, step * 0.34, h - 0.07, 8, 1, false, -Math.PI / 2, Math.PI);
    const parts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < n; i++) {
      const g = rib.clone();
      g.translate(-w / 2 + 0.015 + step * (i + 0.5), h / 2 - 0.004, 0);
      parts.push(g);
    }
    const merged = mergeGeometries(parts, false);
    parts.forEach((p) => p.dispose());
    rib.dispose();
    return merged;
  }, [w, h]);
  useEffect(() => () => flutes?.dispose(), [flutes]);

  const white = color || '#f1f1ee';
  const steel = <meshStandardMaterial color={white} roughness={0.42} metalness={0.12} />;
  const drop = floorDrop > 0.02 ? floorDrop : 0.12;
  const slots = Math.max(3, Math.round(w / 0.07));
  return (
    <group>
      {/* back and front panels with the convector space between */}
      <mesh position={[0, h / 2, -d / 2 + panel / 2 + 0.02]} castShadow>
        <boxGeometry args={[w, h - 0.02, panel]} />
        {steel}
      </mesh>
      <mesh position={[0, h / 2, front]} castShadow receiveShadow>
        <boxGeometry args={[w, h - 0.02, panel]} />
        {steel}
      </mesh>
      {flutes && (
        // Half-round ribs standing proud of the front panel.
        <mesh geometry={flutes} position={[0, 0, d / 2 - 0.002]} castShadow>
          {steel}
        </mesh>
      )}
      {/* side caps and the slotted grille on top */}
      {[-1, 1].map((k) => (
        <mesh key={k} position={[k * (w / 2 - 0.004), h / 2, 0.008]}>
          <boxGeometry args={[0.008, h - 0.02, d - 0.03]} />
          {steel}
        </mesh>
      ))}
      <mesh position={[0, h - 0.006, 0.008]}>
        <boxGeometry args={[w - 0.004, 0.012, d - 0.03]} />
        <meshStandardMaterial color="#c9cbc9" roughness={0.5} metalness={0.2} />
      </mesh>
      {Array.from({ length: slots }, (_, i) => (
        <mesh key={i} position={[-w / 2 + (w * (i + 0.5)) / slots, h + 0.0005, 0.008]}>
          <boxGeometry args={[(w / slots) * 0.62, 0.002, (d - 0.03) * 0.55]} />
          <meshStandardMaterial color="#3a3d40" roughness={0.8} />
        </mesh>
      ))}
      {/* thermostatic valve (right) and lockshield (left), each on a pipe to the floor */}
      {[-1, 1].map((k) => (
        <group key={k} position={[k * (w / 2 - 0.06), 0, 0.012]}>
          <mesh position={[0, -drop / 2 + 0.01, 0]}>
            <cylinderGeometry args={[0.008, 0.008, drop + 0.02, 10]} />
            <meshStandardMaterial color="#c8cdd2" roughness={0.3} metalness={0.85} />
          </mesh>
          <mesh position={[0, 0.03, 0]}>
            <cylinderGeometry args={[0.014, 0.014, 0.03, 12]} />
            <meshStandardMaterial color="#c8cdd2" roughness={0.3} metalness={0.85} />
          </mesh>
          {k === 1 && (
            <mesh position={[0.045, 0.03, 0]} rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.024, 0.021, 0.07, 16]} />
              <meshStandardMaterial color="#f4f4f2" roughness={0.5} />
            </mesh>
          )}
        </group>
      ))}
    </group>
  );
}
