import { Component, Suspense, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useCompileBeforeDraw } from './compileAsync';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import type { FurnitureItem } from '../../types';
import { atRest, partAt, poseOf } from '../../lib/motion';
import { useLivePose } from '../../lib/usePieceMotion';
import { CATALOG_BY_TYPE, type CatalogEntry } from '../../data/furnitureCatalog';
import { MODEL_CORRECTIONS, MODEL_FILE, MODEL_YAW, MODEL_FIT } from '../../data/furnitureModels';

const M = 0.01; // cm -> m
/** A pendant reaches this many times its own height up to the ceiling: shade and cord. */
export const PENDANT_REACH = 1.9;

/**
 * Manifest of real glTF furniture models, keyed by catalog type. Only types
 * listed here load a model; everything else uses the procedural mesh. Models
 * live in /public/models and are fetched lazily (their own network request),
 * so they never weigh down the initial bundle. `yaw` corrects a model whose
 * "front" doesn't face +Z. Drop in a new pack by adding entries here.
 */
const U = (f: string) => `${import.meta.env.BASE_URL}models/${f}.glb`;

// Built from the shared MODEL_FILE map (src/data/furnitureModels.ts) so the 3D
// viewer and the 2D top-down sprites always load the same glTF per type.
// NB: no pendant/tv model — the fitter rests bases on the floor, which is wrong
// for hanging lights, and the procedural TV reads better than a flat panel.
export const FURNITURE_MODELS: Record<
  string,
  { url: string; yaw?: number; fit?: 'contain' | 'width' | 'depth' | 'height' | 'stretch' }
> = Object.fromEntries(
  Object.entries(MODEL_FILE).map(([type, file]) => [
    type,
    { url: U(file), yaw: MODEL_YAW[type], fit: MODEL_FIT[type] },
  ]),
);

export function modelDefinition(
  type: string,
  preferRender = false,
): NonNullable<CatalogEntry['model']> | undefined {
  const base: NonNullable<CatalogEntry['model']> | undefined =
    CATALOG_BY_TYPE[type]?.model ?? FURNITURE_MODELS[type];
  // A client-side correction beats the manifest: a published model with wrong
  // yaw/fit can then be fixed by an app release instead of a republish.
  const correction = MODEL_CORRECTIONS[type];
  const definition = base && correction ? { ...base, ...correction } : base;
  if (!definition || !preferRender || !definition.renderUrl) return definition;
  return {
    ...definition,
    url: definition.renderUrl,
    bytes: definition.renderBytes,
    sha256: definition.renderSha256,
  };
}

export function hasModel(type: string): boolean {
  return !!modelDefinition(type);
}

/** Hundredths of a centimetre: the same piece keeps the same size through every pose. */
const near = (n: number) => Math.round(n * 100) / 100;
const REDUCED = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Shows a model at a pose, 0 to 1: its own clip, or its named parts. */
function poser(node: THREE.Object3D, motion: NonNullable<NonNullable<CatalogEntry['model']>['motion']>, clips: THREE.AnimationClip[]): (pose: number) => void {
  const clip = motion.clip ? clips.find((c) => c.name === motion.clip) : undefined;
  const mixer = clip && new THREE.AnimationMixer(node);
  if (mixer) { const action = mixer.clipAction(clip); action.setLoop(THREE.LoopOnce, 1); action.clampWhenFinished = true; action.play(); }
  const parts = (motion.parts ?? []).flatMap((part) => {
    const at = node.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(part.node));
    return at ? [{ part, at }] : [];
  });
  return (pose) => {
    mixer?.setTime(pose * motion.seconds);
    for (const { part, at } of parts) {
      const [what, axis] = part.property.split('.') as ['position' | 'rotation', 'x' | 'y' | 'z'];
      at[what][axis] = partAt(part, pose, motion.seconds);
    }
  };
}

/**
 * Renders a real glTF model normalized to the item's footprint: uniformly
 * scaled to fit width×depth (aspect preserved), recentred, and dropped so its
 * base sits on the floor. The parent group owns world position + rotation.
 */
export default function GltfFurniture({ item: placed, preferRender = false }: { item: FurnitureItem; preferRender?: boolean }) {
  const def = modelDefinition(placed.type, preferRender)!;
  // A model with moving parts is fitted once, as it is put down: measured again
  // while it moves, a screen would leave its ceiling and a sofa its wall.
  const rest = atRest(placed);
  const item = def.motion ? { ...rest, width: near(rest.width), depth: near(rest.depth), height: near(rest.height) } : placed;
  const { scene, animations } = useGLTF(def.url);

  const { node, owned } = useMemo(() => {
    const owned: THREE.Material[] = [];
    const clone = scene.clone(true);
    const box = new THREE.Box3().setFromObject(clone);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    // Dimensions are expressed in world-facing axes. A quarter-turn yaw swaps
    // the model's local X/Z targets; accounting for that here prevents a thin
    // TV from treating its 200 cm screen width as its 10 cm depth.
    const yaw = def.yaw ?? 0;
    const quarterTurn = Math.abs(Math.sin(yaw)) > Math.abs(Math.cos(yaw));
    const localWidth = quarterTurn ? item.depth : item.width;
    const localDepth = quarterTurn ? item.width : item.depth;
    const sx = (localWidth * M) / (size.x || 1);
    const sy = (item.height * M) / (size.y || 1);
    const sz = (localDepth * M) / (size.z || 1);
    if (item.resized || def.fit === 'stretch') {
      // Fill width×depth×height independently — for boxy cabinetry whose model
      // is authored at the wrong size, so it reaches true counter/upper height.
      clone.scale.set(sx, sy, sz);
      clone.position.set(
        -center.x * sx,
        -box.min.y * sy + (def.offsetY ?? 0) * M,
        -center.z * sz,
      );
    } else {
      // Uniform scale fitting both footprint dimensions (keeps proportions).
      // Contain is a footprint policy: furniture must fill its plan width/depth
      // while retaining the model's proportions. Including catalogue height in
      // this minimum made beds and baths shrink to toy size when a source GLB
      // used a different vertical unit/proportion.
      //
      // 'height' is the escape hatch for models whose bounding box is inflated
      // by something that carries no real footprint — a floor lamp's trailing
      // cable makes the box four times wider than the shade, and 'contain'
      // then draws a 160cm lamp at 44cm. Height is what the eye judges and is
      // immune to anything lying on the floor, so scale by it instead.
      const scale = def.fit === 'width' ? sx
        : def.fit === 'depth' ? sz
          : def.fit === 'height' ? sy
            : Math.min(sx, sz);
      clone.scale.setScalar(scale);
      // Recentre horizontally and rest the base on y = 0.
      clone.position.set(
        -center.x * scale,
        -box.min.y * scale + (def.offsetY ?? 0) * M,
        -center.z * scale,
      );
    }

    // A pendant hangs: whatever drop its model was built with, its top belongs at
    // the ceiling, not its foot at a set height. The catalogue's standard one is
    // 24 cm shorter than its box and floated that far under the ceiling.
    if (CATALOG_BY_TYPE[item.type]?.shape === 'pendant') {
      const top = clone.position.y + box.max.y * clone.scale.y;
      clone.position.y += item.height * M * PENDANT_REACH - top;
    }

    // A rug whose colour was chosen (a showcase home's, or one recoloured in
    // the editor) is painted in it: the model's own colours are baked in, so
    // without this every rug is the same pink. The border is the same colour,
    // a step darker. A rug left at its catalogue colour keeps the model's look.
    const entry = CATALOG_BY_TYPE[item.type];
    const rug = entry?.shape === 'rug';
    const tint = item.tinted || (rug && item.color && item.color.toLowerCase() !== entry.color.toLowerCase())
      ? new THREE.Color(item.color)
      : null;
    clone.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = true;
        m.receiveShadow = true;
        if (tint) {
          const border = /_1$/.test(m.name);
          const paint = (mat: THREE.Material) => {
            const original = mat as THREE.MeshStandardMaterial;
            if (!original.color || (!rug && (original.metalness > 0.6 || original.opacity < 0.8))) return mat;
            const next = mat.clone() as THREE.MeshStandardMaterial;
            owned.push(next);
            next.color.copy(tint).multiplyScalar(rug && border ? 0.82 : 1);
            return next;
          };
          m.material = Array.isArray(m.material) ? m.material.map(paint) : paint(m.material);
        }
      }
    });
    return { node: clone, owned };
  }, [scene, item.type, item.color, item.width, item.depth, item.height, item.tinted, item.resized, def.fit, def.offsetY, def.yaw]);
  // The cache owns the original materials and textures. Dispose only our copies.
  useEffect(() => () => { owned.forEach(material => material.dispose()); }, [owned]);

  // Every copy moves on its own; frames are asked for only while it does.
  const show = useMemo(() => (def.motion ? poser(node, def.motion, animations) : null), [node, def.motion, animations]);
  const live = useLivePose((s) => (s.id === placed.id ? s.pose : null));
  const want = live ?? poseOf(placed);
  const now = useRef(want);
  const invalidate = useThree((s) => s.invalidate);
  useLayoutEffect(() => { if (live != null) now.current = live; show?.(now.current); }, [show, live]);
  useEffect(() => { if (show) invalidate(); }, [show, want, invalidate]);
  useFrame((_, delta) => {
    if (!show || !def.motion || now.current === want) return;
    const step = REDUCED ? 1 : Math.min(delta, 0.1) / def.motion.seconds;
    now.current = want > now.current ? Math.min(want, now.current + step) : Math.max(want, now.current - step);
    show(now.current);
    if (now.current !== want) invalidate();
  });

  useCompileBeforeDraw(node, def.url);

  return (
    // Folded out, the piece's middle lies further forward; its back stays on the wall.
    <group position={[0, 0, def.motion ? (rest.depth - placed.depth) * M / 2 : 0]} rotation={[0, def.yaw ?? 0, 0]}>
      <primitive object={node} />
    </group>
  );
}

class ModelBoundary extends Component<
  { resetKey: string; fallback: ReactNode; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidUpdate(previous: Readonly<{ resetKey: string }>) {
    if (this.state.failed && previous.resetKey !== this.props.resetKey) {
      this.setState({ failed: false });
    }
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** Load a bundled or R2 model without allowing a missing/corrupt cloud object
 * to take down the whole 3D view. The procedural representation stays usable
 * while loading and becomes the permanent fallback on error. */
export function ResilientGltfFurniture({
  item,
  fallback,
  preferRender = false,
}: {
  item: FurnitureItem;
  fallback: ReactNode;
  preferRender?: boolean;
}) {
  const definition = modelDefinition(item.type, preferRender);
  if (!definition) return fallback;
  return (
    <ModelBoundary resetKey={definition.url} fallback={fallback}>
      <Suspense fallback={fallback}>
        <GltfFurniture item={item} preferRender={preferRender} />
      </Suspense>
    </ModelBoundary>
  );
}

// Deliberately do not preload a fixed "common" set here. Importing this module
// happens both when the main 3D scene opens and when the first catalog preview
// opens; eager preloads made either action decode models the current design did
// not use. Each mounted GltfFurniture still loads and caches its own URL, so
// duplicate objects share the normal useGLTF cache without front-loading I/O.
