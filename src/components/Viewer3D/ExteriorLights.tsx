// Exterior lighting for dusk and night views: wall lights that wash the facade
// up and down, bollards that pool light on the path, and an in-ground uplight.
//
// The beams and pools are painted, not lit: additive cards carrying a soft
// gradient. A facade with eight wall lights would otherwise need sixteen spot
// lights, each one a cost in every material in the scene. Painted light costs a
// few triangles, runs on a phone, and can be shaped to look the way an
// architectural photograph does. They come up as the daylight goes, with the
// Lights switch.
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import * as THREE from 'three';
import { useDesign } from '../../store/designStore';
import { sunModel } from '../../lib/sun';
import { useRetainedTexture } from './sharedTexture';

/** 0 in daylight, 1 from dusk on, 0 whenever the Lights switch is off. */
export function useNightGlow(): number {
  const on = useDesign((s) => s.lightsOn);
  const sunTime = useDesign((s) => s.sunTime);
  if (!on) return 0;
  const day = sunModel(sunTime).day;
  const t = Math.max(0, Math.min(1, (day - 0.06) / 0.3));
  const glow = 1 - t * t * (3 - 2 * t);
  return glow < 0.03 ? 0 : glow;
}

let beamTex: THREE.CanvasTexture | null = null;
/** A cone of light on a wall: brightest at the fitting (bottom middle), widening
 *  and fading as it travels. */
function beamTexture(): THREE.CanvasTexture {
  if (beamTex) return beamTex;
  const W = 128, H = 256;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d')!;
  const img = g.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    const t = 1 - y / (H - 1); // 0 at the fitting, 1 at the far end
    const half = 0.07 + 0.42 * t; // the cone widens
    const along = Math.pow(1 - t, 1.6) * (0.35 + 0.65 * Math.min(1, t * 9)); // fades with distance, soft at the source
    for (let x = 0; x < W; x++) {
      const u = (x / (W - 1) - 0.5) / half;
      const v = Math.round(255 * along * Math.exp(-u * u * 2.2));
      const i = (y * W + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  beamTex = new THREE.CanvasTexture(cv);
  beamTex.colorSpace = THREE.SRGBColorSpace;
  return beamTex;
}

let poolTex: THREE.CanvasTexture | null = null;
/** A pool of light on the ground: bright in the middle, gone at the rim. */
function poolTexture(): THREE.CanvasTexture {
  if (poolTex) return poolTex;
  const S = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d')!;
  const fill = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  fill.addColorStop(0, 'rgb(255,255,255)');
  fill.addColorStop(0.25, 'rgb(170,170,170)');
  fill.addColorStop(0.6, 'rgb(46,46,46)');
  fill.addColorStop(1, 'rgb(0,0,0)');
  g.fillStyle = fill;
  g.fillRect(0, 0, S, S);
  poolTex = new THREE.CanvasTexture(cv);
  poolTex.colorSpace = THREE.SRGBColorSpace;
  return poolTex;
}

function useGlowMaterial(map: THREE.Texture, color: string, strength: number): THREE.MeshBasicMaterial {
  const material = useMemo(
    () => new THREE.MeshBasicMaterial({
      map, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      toneMapped: false, fog: false, side: THREE.DoubleSide,
    }),
    [map, color],
  );
  // Passed to meshes as a prop, so R3F does not dispose it: free it here, and
  // hold the shared painted map for as long as this light is on screen.
  useEffect(() => () => material.dispose(), [material]);
  useRetainedTexture(map);
  material.opacity = strength;
  return material;
}

/**
 * Light washing a wall from a fitting on it. Local space: the wall is the plane
 * z = `wallZ`, the fitting spans y = 0..`h`. `up` / `down` are the beam lengths
 * in metres (0 for none).
 */
export function WallWash({ wallZ, h, up, down, width, color, glow }: {
  wallZ: number; h: number; up: number; down: number; width: number; color: string; glow: number;
}) {
  const material = useGlowMaterial(beamTexture(), color, glow);
  if (glow <= 0) return null;
  const z = wallZ + 0.006;
  return (
    <>
      {up > 0 && (
        <mesh position={[0, h + up / 2, z]} material={material} renderOrder={4}>
          <planeGeometry args={[width, up]} />
        </mesh>
      )}
      {down > 0 && (
        <mesh position={[0, -down / 2, z]} rotation={[0, 0, Math.PI]} material={material} renderOrder={4}>
          <planeGeometry args={[width, down]} />
        </mesh>
      )}
    </>
  );
}

/** A pool of light lying on the ground at local height `y`. */
export function GroundPool({ y, radius, color, glow, z = 0 }: { y: number; radius: number; color: string; glow: number; z?: number }) {
  const material = useGlowMaterial(poolTexture(), color, glow);
  if (glow <= 0) return null;
  return (
    <mesh position={[0, y, z]} rotation={[-Math.PI / 2, 0, 0]} material={material} renderOrder={4}>
      <planeGeometry args={[radius * 2, radius * 2]} />
    </mesh>
  );
}

const HOUSING = '#2b2e33';
const WARM = '#ffd7a1';

/** Lens or diffuser: dull by day, glowing (and blooming) once the lights are up. */
function Lens({ glow, children, ...mesh }: { glow: number; children: React.ReactNode } & JSX.IntrinsicElements['mesh']) {
  return (
    <mesh {...mesh}>
      {children}
      <meshStandardMaterial color="#f3ead8" emissive={WARM} emissiveIntensity={0.25 + 3.2 * glow} roughness={0.4} />
    </mesh>
  );
}

/**
 * Up-and-down wall light: a slim cylinder on a back plate. Local space is the
 * item's own box (w x h x d), base at y = 0, backing onto the wall at z = -d/2.
 * `floorDrop` is how far below the base the ground is (m).
 */
export function ExtWallLight({ w, d, h, floorDrop }: { w: number; d: number; h: number; floorDrop: number }) {
  const glow = useNightGlow();
  const r = Math.min(w, d) * 0.36;
  const z = -d / 2 + r + 0.025;
  const drop = floorDrop > 0.3 ? floorDrop : 1.9;
  return (
    <group>
      <mesh position={[0, h / 2, -d / 2 + 0.012]} castShadow>
        <boxGeometry args={[w * 0.7, h * 0.5, 0.024]} />
        <meshStandardMaterial color={HOUSING} roughness={0.5} metalness={0.6} />
      </mesh>
      <mesh position={[0, h / 2, z]} castShadow>
        <cylinderGeometry args={[r, r, h, 20]} />
        <meshStandardMaterial color={HOUSING} roughness={0.45} metalness={0.65} />
      </mesh>
      <Lens glow={glow} position={[0, h + 0.002, z]}><cylinderGeometry args={[r * 0.8, r * 0.8, 0.004, 20]} /></Lens>
      <Lens glow={glow} position={[0, -0.002, z]}><cylinderGeometry args={[r * 0.8, r * 0.8, 0.004, 20]} /></Lens>
      <WallWash wallZ={-d / 2} h={h} up={1.5} down={Math.min(2.1, drop)} width={1.15} color={WARM} glow={glow * 0.9} />
      <GroundPool y={-drop + 0.02} z={-d / 2 + 0.55} radius={1.0} color={WARM} glow={glow * 0.5} />
    </group>
  );
}

/** Exterior lights whose fitting is a model (public/models) rather than drawn here:
 *  which painted light goes with each. */
export const MODEL_GLOW: Record<string, 'wall' | 'post'> = { wall_lantern: 'wall', path_light: 'post' };

/** The painted light of a model fitting. Same local space as the fittings above. */
export function ModelGlow({ kind, d, h, floorDrop }: { kind: 'wall' | 'post'; d: number; h: number; floorDrop: number }) {
  const glow = useNightGlow();
  if (kind === 'post') return <GroundPool y={0.02} radius={1.5} color={WARM} glow={glow * 0.75} />;
  const drop = floorDrop > 0.3 ? floorDrop : 1.9;
  return (
    <>
      <WallWash wallZ={-d / 2} h={h} up={1.1} down={Math.min(2.1, drop)} width={1.35} color={WARM} glow={glow * 0.9} />
      <GroundPool y={-drop + 0.02} z={-d / 2 + 0.55} radius={1.15} color={WARM} glow={glow * 0.55} />
    </>
  );
}

/** Bollard: a short post with a lit band under its cap, pooling light around its foot. */
export function ExtBollard({ w, h }: { w: number; h: number }) {
  const glow = useNightGlow();
  const r = w * 0.36;
  return (
    <group>
      <mesh position={[0, h * 0.39, 0]} castShadow>
        <cylinderGeometry args={[r, r, h * 0.78, 20]} />
        <meshStandardMaterial color={HOUSING} roughness={0.45} metalness={0.65} />
      </mesh>
      <Lens glow={glow} position={[0, h * 0.85, 0]}><cylinderGeometry args={[r * 0.86, r * 0.86, h * 0.14, 20]} /></Lens>
      <mesh position={[0, h * 0.96, 0]} castShadow>
        <cylinderGeometry args={[r * 1.08, r * 1.08, h * 0.08, 20]} />
        <meshStandardMaterial color={HOUSING} roughness={0.45} metalness={0.65} />
      </mesh>
      <GroundPool y={0.02} radius={1.7} color={WARM} glow={glow * 0.75} />
    </group>
  );
}

/**
 * Real lights for in-ground uplights, capped. Every point light in the scene is
 * a cost in every lit material, and changing how many there are makes three.js
 * rebuild every shader — which is what stuttered when the Time of day slider
 * crossed dusk and the uplights' lights mounted and unmounted together.
 * So the first UPLIGHT_LIGHTS uplights to mount each keep one light for as long
 * as they are mounted (dark by day, intensity follows the glow), and the rest
 * light their tree with the painted shaft only. The light count then never
 * changes with the time of day.
 */
export const UPLIGHT_LIGHTS = 4;
const uplightSlots = new Set<symbol>();
/**
 * Whether uplights in this canvas may claim a real light. The catalog preview
 * sets it false: previewing an uplight there must not take a slot that a placed
 * uplight in the main 3D view should have (build-manager review, finding b).
 * Provided inside the preview's <Canvas>, next to the content it applies to.
 */
export const UplightSlotsContext = createContext(true);
function useUplightSlot(): boolean {
  const allowed = useContext(UplightSlotsContext);
  const [has, setHas] = useState(false);
  useEffect(() => {
    if (!allowed || uplightSlots.size >= UPLIGHT_LIGHTS) return undefined;
    const id = Symbol('uplight');
    uplightSlots.add(id);
    setHas(true);
    return () => {
      uplightSlots.delete(id);
      setHas(false);
    };
  }, [allowed]);
  return has;
}

/** In-ground uplight: lights what stands over it (a tree, a wall, a column). */
export function ExtUplight({ w, h }: { w: number; h: number }) {
  const glow = useNightGlow();
  const beam = useGlowMaterial(beamTexture(), WARM, glow * 0.28);
  const lit = useUplightSlot();
  const r = w * 0.45;
  return (
    <group>
      <mesh position={[0, h / 2, 0]} castShadow>
        <cylinderGeometry args={[r, r * 1.1, h, 20]} />
        <meshStandardMaterial color={HOUSING} roughness={0.5} metalness={0.6} />
      </mesh>
      <Lens glow={glow} position={[0, h + 0.002, 0]}><cylinderGeometry args={[r * 0.78, r * 0.78, 0.004, 20]} /></Lens>
      {glow > 0 && (
        <>
          {/* The shaft of light, as two crossed cards so it reads from any side. */}
          {[0, Math.PI / 2].map((turn) => (
            <mesh key={turn} position={[0, h + 1.3, 0]} rotation={[0, turn, 0]} material={beam} renderOrder={4}>
              <planeGeometry args={[1.3, 2.6]} />
            </mesh>
          ))}
        </>
      )}
      {/* One real light, so the leaves and the wall above it are actually lit.
          Mounted for the uplight's whole life (dark by day) so dusk never
          changes the scene's light count; see UPLIGHT_LIGHTS. */}
      {lit && <pointLight position={[0, h + 0.5, 0]} intensity={7 * glow} distance={6} decay={1.6} color={WARM} />}
      <GroundPool y={0.02} radius={0.7} color={WARM} glow={glow * 0.5} />
    </group>
  );
}
