import { useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useWalkDoors } from '../../lib/walkDoors';
import { useDesign } from '../../store/designStore';

/** Seconds a door takes from shut to open. */
const SWING = 0.75;
const REDUCED = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** One moving part of a door. `pose` sets the group for 0 (shut) to 1 (open);
 *  `rest` is how the door is drawn while nobody has touched it. */
export function DoorPart({ id, rest, pose, children }: { id: string; rest: number; pose: (group: THREE.Group, open: number) => void; children: ReactNode }) {
  const group = useRef<THREE.Group>(null);
  const moved = useWalkDoors((s) => s.moved[id]);
  const invalidate = useThree((s) => s.invalidate);
  const want = moved == null ? rest : moved ? 1 : 0;
  const now = useRef(rest);
  const show = (t: number) => { if (group.current) pose(group.current, t * t * (3 - 2 * t)); };
  // Back to the drawing at once when the walk ends; every other change is seen.
  if (moved == null) now.current = rest;
  useLayoutEffect(() => { show(now.current); });
  useEffect(() => { invalidate(); }, [want, invalidate]);
  useFrame((_, delta) => {
    if (now.current === want) return;
    const step = REDUCED ? 1 : Math.min(delta, 0.2) / SWING;
    now.current = want > now.current ? Math.min(want, now.current + step) : Math.max(want, now.current - step);
    show(now.current);
    if (now.current !== want) invalidate();
  });
  return <group ref={group}>{children}</group>;
}

const HANDLE = { color: '#b9bcc0', roughness: 0.3, metalness: 0.85 } as const;
/** What an indoor leaf shows close up, on both sides: two panels and a lever.
 *  From above nobody sees them, so they are only there on a walk. */
export function DoorFace({ w, h }: { w: number; h: number }) {
  const walking = useDesign((s) => s.walkMode);
  if (!walking) return null;
  const x = w - 0.065, y = Math.min(1.02, h * 0.5), pw = w - 0.26;
  return (
    <>
      {[1, -1].map((side) => (
        <group key={`p${side}`}>
          {[[0.16, y - 0.13], [y + 0.13, h - 0.17]].map(([from, to]) => pw > 0.1 && (
            <group key={from} position={[w / 2, (from + to) / 2, side * 0.021]}>
              <mesh><boxGeometry args={[pw, to - from, 0.004]} /><meshStandardMaterial color="#8a5c3c" roughness={0.65} /></mesh>
              <mesh position={[0, 0, side * 0.002]}><boxGeometry args={[pw - 0.035, to - from - 0.035, 0.006]} /><meshStandardMaterial color="#b07b55" roughness={0.6} /></mesh>
            </group>
          ))}
        </group>
      ))}
      {[1, -1].map((side) => (
        <group key={side} position={[x, y, side * 0.02]}>
          <mesh position={[0, 0, side * 0.004]}>
            <boxGeometry args={[0.045, 0.17, 0.008]} />
            <meshStandardMaterial {...HANDLE} />
          </mesh>
          <mesh position={[0, 0.03, side * 0.028]}>
            <boxGeometry args={[0.02, 0.02, 0.045]} />
            <meshStandardMaterial {...HANDLE} />
          </mesh>
          <mesh position={[-0.05, 0.03, side * 0.05]}>
            <boxGeometry args={[0.12, 0.018, 0.014]} />
            <meshStandardMaterial {...HANDLE} />
          </mesh>
        </group>
      ))}
    </>
  );
}

/** The hinge line of the front door models: their -x jamb, on the indoor face. */
export const MODEL_HINGE = { x: -0.39, z: -0.03 };

/** The door models are one mesh, frame and leaf together. Sort its pieces into
 *  the two: what lies wholly inside the frame swings, the frame and the
 *  threshold stay. */
export function useSplitDoor(model: THREE.Object3D): { frame: THREE.Group; leaf: THREE.Group } {
  const split = useMemo(() => {
    const frame = new THREE.Group(), leaf = new THREE.Group();
    // A copy on its own: the shown door hangs in its wall, and its world place would be added twice.
    const loose = model.clone(true);
    loose.updateMatrixWorld(true);
    loose.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh) return;
      const [still, swings] = splitGeometry(mesh.geometry, mesh.matrixWorld);
      for (const [geometry, group] of [[still, frame], [swings, leaf]] as const) {
        if (!geometry) continue;
        const part = new THREE.Mesh(geometry, mesh.material);
        part.castShadow = part.receiveShadow = true;
        group.add(part);
      }
    });
    return { frame, leaf };
  }, [model]);
  useEffect(() => () => {
    for (const g of [split.frame, split.leaf]) g.children.forEach((c) => (c as THREE.Mesh).geometry.dispose());
  }, [split]);
  return split;
}

/** [stays, swings]: the triangles of each, as whole connected pieces. */
export function splitGeometry(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4): [THREE.BufferGeometry | null, THREE.BufferGeometry | null] {
  const position = geometry.getAttribute('position');
  const count = position.count;
  const index = geometry.index ? Array.from(geometry.index.array) : Array.from({ length: count }, (_, i) => i);
  // Corners at one point belong together even where the normals split them.
  const at = new Map<string, number>();
  const parent = Array.from({ length: count }, (_, i) => i);
  const root = (i: number): number => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const points: THREE.Vector3[] = [];
  for (let i = 0; i < count; i++) {
    const p = new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(matrix);
    points.push(p);
    const key = `${Math.round(p.x * 1e4)},${Math.round(p.y * 1e4)},${Math.round(p.z * 1e4)}`;
    const same = at.get(key);
    if (same == null) at.set(key, i);
    else parent[root(i)] = root(same);
  }
  for (let i = 0; i < index.length; i += 3) {
    parent[root(index[i])] = root(index[i + 1]);
    parent[root(index[i + 1])] = root(index[i + 2]);
  }
  const boxes = new Map<number, THREE.Box3>();
  points.forEach((p, i) => {
    const r = root(i);
    let box = boxes.get(r);
    if (!box) boxes.set(r, (box = new THREE.Box3()));
    box.expandByPoint(p);
  });
  const inside = (b: THREE.Box3) => b.min.x > -0.41 && b.max.x < 0.41 && b.max.y < 2.06 && b.min.y > 0.015;
  const parts: [number[], number[]] = [[], []];
  for (let i = 0; i < index.length; i += 3) {
    parts[inside(boxes.get(root(index[i]))!) ? 1 : 0].push(index[i], index[i + 1], index[i + 2]);
  }
  return parts.map((tris) => {
    if (!tris.length) return null;
    const g = geometry.clone();
    g.setIndex(tris);
    g.applyMatrix4(matrix);
    return g;
  }) as [THREE.BufferGeometry | null, THREE.BufferGeometry | null];
}
