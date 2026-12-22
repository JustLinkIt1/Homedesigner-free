import { useMemo } from 'react';
import * as THREE from 'three';
import { sceneTexture } from '../../lib/sceneTextures';
import { PLOT_HAZE } from './plotHaze';

const noRay = () => null;
const HEIGHT = 9.5;
/** Width of the picture over its height. */
const RATIO = 1024 / 384;

/**
 * Trees and shrubs all round, a little way past the plot: what a window looks
 * out on, and what the lawn runs up to. One open cylinder drawn from its inside
 * only, so orbiting outside it never puts a tree between you and the house, and
 * it costs one draw call and very few pixels.
 */
export default function Treeline({ center, radius, day, moon, indoors = false }: { center: readonly number[]; radius: number; day: number; moon: number; /** Seen from a room, where an eye set for indoors finds the garden bright. */ indoors?: boolean }) {
  const r = radius * 1.8 + 14;
  const turns = Math.max(3, Math.round((2 * Math.PI * r) / (HEIGHT * RATIO)));
  const map = useMemo(() => sceneTexture('treeline', 'ring', turns, 1), [turns]);
  const color = useMemo(() => new THREE.Color(moon > 0 ? '#1b2736' : '#ffffff').multiplyScalar(moon > 0 ? 1 : (0.35 + 0.6 * Math.min(1, day * 1.8)) * (indoors ? 1.5 : 0.5)), [day, moon, indoors]);
  return (
    <mesh name="treeline" position={[center[0], HEIGHT / 2 - 0.35, center[2]]} raycast={noRay}>
      <cylinderGeometry args={[r, r, HEIGHT, 48, 1, true]} />
      <meshBasicMaterial map={map} color={color} side={THREE.BackSide} alphaTest={0.4} {...PLOT_HAZE} />
    </mesh>
  );
}
