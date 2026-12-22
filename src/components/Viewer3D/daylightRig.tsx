// The daylight balance shared by the live 3D view and Photo mode, so a photo is
// lit the way the view it was framed in is. One place to tune: how hard the sun
// keys, how far the fill steps back by day, and how much light the ground
// bounces back up at walls and ceilings.
import { useMemo, useRef, useSyncExternalStore } from 'react';
import * as THREE from 'three';
import { Environment, Lightformer } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useDesign } from '../../store/designStore';
import { pointInPolygon } from '../../lib/geometry';
import { getGroundMacroTexture, GROUND_DEFAULTS } from '../../lib/textures';
import { sceneTexture } from '../../lib/sceneTextures';
import type { sunModel } from '../../lib/sun';

type Sun = ReturnType<typeof sunModel>;

export interface DaylightRig {
  /** 0 at night, 1 through the day: how far the daytime contrast is switched in. */
  keyed: number;
  ambient: number;
  ambientColor: string;
  hemi: number;
  /** Sky side of the hemisphere light, on top of the sky's own tint. */
  hemiSky: number;
  /** Ground side of the hemisphere light: by day, the bounce off sunlit ground. */
  hemiGround: THREE.Color;
  sun: number;
  shadow: number;
  /** Cool directional fill from the side opposite the sun. */
  skyFill: number;
  /** The windows' own light in a closed room (WindowLight); 0 elsewhere. */
  windowKey: number;
  /** Multiplier on the baked studio environment. */
  envGain: number;
  /** Tint for the site lawn, which sinks back at night. */
  groundTint: THREE.Color;
}

/** Light from above in a closed room comes off painted plaster, not the sky,
 *  which turned white linen blue. */
export const INDOOR_SKY = '#fffaf3';

/**
 * `outdoors`: looking AT the house with its roof on. The bounce that stands in
 * for second-hand light inside a room is far too much there (it lights the
 * shaded walls as brightly as the sunlit ones), so outdoors the fill steps
 * further back and the sun does the modelling.
 *
 * `enclosed`: the camera stands in a room with the roof and ceilings on. They
 * shut out the sun and the sky that light an open dollhouse, so the room reads
 * a stop darker than the same room seen from above; the fill comes up to make
 * up for it, the way an eye (or a camera) opens up indoors. By day only: after
 * dark the lamps light the room, as before.
 *
 * `shadowed`: a real shadow map is on. Indoors the sun then only reaches what
 * the windows let it reach, so it can be as strong as sunlight on a floor is.
 * Without one it shines through the roof, so in a room it is all but put out.
 */
export function daylightRig(sun: Sun, outdoors: boolean, enclosed = false, shadowed = false): DaylightRig {
  // After dark the white fill turns moonlit blue and the lawn sinks back, so
  // the lit rooms carry the picture.
  const nightMix = (to: string) => new THREE.Color('#ffffff').lerp(new THREE.Color(to), sun.moon);
  // By day the fill steps back and the key steps up; `keyed` fades the change
  // out toward dusk, so the evening and night balance stay as they were tuned.
  const keyed = Math.min(1, sun.day * 1.6);
  const hemi = (0.3 + sun.light * 0.46) * (1 - 0.45 * keyed);
  // The hemisphere light's ground side carries the bounce off sunlit floor and
  // lawn. It reaches walls, ceilings and the sides of furniture but not
  // upward-facing floors, which keeps walls bright while cast shadows on the
  // floor stay dark. Colour values above 1 are intentional.
  // Less than what comes from above, always: it was once seven times more, and
  // every chair was lit like a face over a torch, its seat darker than its front.
  const room = enclosed && !outdoors;
  const up = outdoors ? 0.6 : room ? 0.75 : 1.3;
  const down = room ? 1.15 : outdoors ? hemi : 0.7;
  const bounce = new THREE.Color('#fff4e8').multiplyScalar(up / hemi);
  return {
    keyed,
    ambient: (sun.ambient * 1.2 + 0.06) * (1 - (outdoors ? 0.55 : 0.4) * keyed) * (room ? 1 + 0.25 * keyed : 1),
    ambientColor: `#${nightMix('#a9bcee').getHexString()}`,
    hemi,
    hemiSky: 1 + (down / hemi - 1) * keyed,
    hemiGround: new THREE.Color('#4d4840').lerp(bounce, keyed * keyed),
    sun: sun.sunIntensity * (1 + (outdoors ? 0.6 : 0.38) * keyed) * (room ? 1 + (shadowed ? 1.1 : -0.8) * keyed : 1),
    shadow: 0.8 + 0.12 * keyed,
    skyFill: (0.1 + sun.light * 0.24) * (1 - 0.6 * keyed),
    windowKey: room ? 1.75 * keyed : 0,
    envGain: 1 - 0.6 * keyed,
    // The lawn's albedo is chosen for full daylight; the tint lifts it back as
    // the daylight contrast fades toward dusk.
    groundTint: nightMix('#7c87a6').multiplyScalar(1 + 0.7 * (1 - keyed)),
  };
}

// Whether the live view's camera stands in a room. Orbiting or zooming into the house
// with its roof on is an interior view: it takes the interior balance, like walking in.
let cameraInside = false;
const insideSubs = new Set<() => void>();
const subscribeInside = (f: () => void) => { insideSubs.add(f); return () => { insideSubs.delete(f); }; };

/** True while the live 3D camera stands inside a room, on any storey. */
export function useCameraInside(): boolean {
  return useSyncExternalStore(subscribeInside, () => cameraInside);
}

/** Lives in the live 3D canvas and keeps useCameraInside() current. */
export function CameraInsideProbe() {
  const floors = useDesign((st) => st.floors);
  const floorGeom = useDesign((st) => st.floorGeom);
  const tick = useRef(0);
  useFrame(({ camera }) => {
    // A few times a second is plenty, and keeps the room test off every frame.
    if (tick.current++ % 6) return;
    const p = { x: camera.position.x * 100, y: camera.position.z * 100 };
    const h = camera.position.y * 100;
    const now = floors.some((f) => {
      if (h < f.elevation || h > f.elevation + 300) return false;
      const rooms = floorGeom[f.id]?.rooms ?? [];
      return rooms.some((r) => !r.outdoor && r.points.length >= 3 && pointInPolygon(p, r.points));
    });
    if (now !== cameraInside) {
      cameraInside = now;
      insideSubs.forEach((f) => f());
    }
  });
  return null;
}

/** The tint drawn outdoor ground (lawn, paving, drive) takes at this hour: none by
 *  day, moonlit and sunk back at night, the same as the site lawn around it. */
export function outdoorGroundTint(sun: Sun): THREE.Color {
  return daylightRig(sun, true).groundTint;
}

/** Soft, fully-offline image-based lighting (no CDN HDR fetch). `day` (0..1)
 *  scales the sky-dome contribution so night actually reads dark and interior
 *  fixtures take over. Re-keyed on the day bucket so the env map rebakes. */
export function StudioEnvironment({ day, envResolution, gain }: { day: number; envResolution: number; gain: number }) {
  const k = 0.24 + day * 0.96; // keep a dim floor so nothing goes pure black
  return (
    // `gain` scales the baked map at use (scene.environmentIntensity), so it
    // can follow the clock continuously without re-baking the environment.
    <Environment resolution={envResolution} frames={1} environmentIntensity={gain}>
      <Lightformer intensity={1.35 * k} position={[0, 6, 0]} scale={[12, 12, 1]} rotation={[Math.PI / 2, 0, 0]} color="#ffffff" />
      <Lightformer intensity={0.95 * k} position={[7, 3, 3]} scale={[4, 8, 1]} color="#fff3e0" />
      <Lightformer intensity={0.7 * k} position={[-7, 3, -3]} scale={[4, 8, 1]} color="#cfe0ff" />
      <Lightformer intensity={0.3 * k} position={[0, -4, 0]} scale={[12, 12, 1]} rotation={[-Math.PI / 2, 0, 0]} color="#202225" />
    </Environment>
  );
}

/** Metres. Runs past the camera's far plane, so the lawn always reaches full
 *  fog (the sky's horizon colour) and never ends in a visible edge. */
const GROUND_SIZE = 2400;

// A single horizon-sized quad can lose enough depth precision after clipping
// to draw grass through the floors 12 mm above it (Spanish courtyard orbit).
// Keep the lawn in one draw call, with smaller triangles in both views.
export const LAWN_GEOMETRY: [number, number, number, number] = [GROUND_SIZE, GROUND_SIZE, 32, 32];

/** Textures for the lawn the plot sits in: a fine grass tile and a broad
 *  light/dark drift over it (37 m, deliberately not a multiple of the tile). */
export function useSiteLawn() {
  const map = useMemo(() => {
    const patchM = 3.4;
    // The plane's UVs are 0..1, so repeat = size / patch.
    return sceneTexture('lawn', 'site', GROUND_SIZE / patchM);
  }, []);
  const macro = useMemo(() => {
    const t = getGroundMacroTexture();
    t.repeat.set(GROUND_SIZE / 37, GROUND_SIZE / 37);
    return t;
  }, []);
  return { map, macro, roughness: GROUND_DEFAULTS.grass.roughness };
}
