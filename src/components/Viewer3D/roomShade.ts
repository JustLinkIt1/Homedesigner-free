// Corner shade and window daylight for walls, floors and ceilings, read from
// the storey's top-down map (lib/roomField.ts).
//
// One texture fetch and a few lines of arithmetic in the material's own pass:
// no shadow map, no extra draw, no screen-space effect. That is what a phone
// can afford, and phones get neither shadows (low tier) nor ambient occlusion
// (any touch tier). On desktop the composer's AO already darkens corners, so
// there only the daylight part is switched on.
import { createContext, useContext, useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { roomField, FIELD_REACH, type RoomField } from '../../lib/roomField';
import type { FloorGeom } from '../../types';

/** 'full' = corners + daylight, 'light' = daylight only, 'off' = leave materials alone. */
export type RoomShadeMode = 'off' | 'light' | 'full';

interface ShadeUniforms {
  uShadeMap: { value: THREE.Texture };
  /** World x, z of the map's corner and 1 / its size. */
  uShadeRect: { value: THREE.Vector4 };
  /** Floor height, ceiling height (world m), corner strength, daylight strength. */
  uShade: { value: THREE.Vector4 };
  /** 1 when a ceiling closes the room, and 1 on the storey that meets the ground. */
  uShadeRoom: { value: THREE.Vector2 };
}

export interface RoomShade {
  /** Spread onto a <meshStandardMaterial>, or passed to `applyRoomShade`. */
  props: Pick<THREE.Material, 'onBeforeCompile' | 'customProgramCacheKey'>;
  /** The storey's map itself, so a painted shadow can stop at a wall. */
  field: RoomField | null;
}

const VERTEX_HEAD = /* glsl */ `
varying vec3 vShadeAt;
varying vec3 vShadeN;
varying float vShadeFace;`;
const VERTEX_MAIN = /* glsl */ `
#include <begin_vertex>
vShadeAt = (modelMatrix * vec4(position, 1.0)).xyz;
vShadeN = mat3(modelMatrix) * objectNormal;
vShadeFace = abs(objectNormal.z);`;

// A crease darkens over two scales: a tight line where the surfaces meet and a
// broad, faint fall-off beyond it.
const FRAGMENT_HEAD = /* glsl */ `
varying vec3 vShadeAt;
varying vec3 vShadeN;
varying float vShadeFace;
uniform sampler2D uShadeMap;
uniform vec4 uShadeRect;
uniform vec4 uShade;
uniform vec2 uShadeRoom;
float shadeCrease(float d) { return 0.26 * exp(-d * 8.0) + 0.3 * exp(-d * 2.0); }
vec4 shadeField(vec2 p) { return texture2D(uShadeMap, (p - uShadeRect.xy) * uShadeRect.zw); }`;
const FRAGMENT_MAIN = /* glsl */ `
#include <aomap_fragment>
{
  vec3 sN = normalize(vShadeN);
  bool upright = abs(sN.y) < 0.5;
  // A wall looks at the map half a metre into its room: what is close there is
  // the next wall round the corner. A floor or ceiling reads its own spot.
  vec4 f = shadeField(vShadeAt.xz + (upright ? sN.xz * 0.5 : vec2(0.0)));
  float d = f.r * ${FIELD_REACH.toFixed(2)};
  float room = smoothstep(0.15, 0.45, f.g);
  float open = 1.0;
  float lit = 1.0;
  bool overhead = !upright && vShadeAt.y > uShade.x + 0.3;
  // A ceiling looked at from above is the lid of the house: its other side has
  // nothing to do with the light in the rooms.
  if (overhead && cameraPosition.y > vShadeAt.y) room = 0.0;
  if (upright) {
    // Only the wall's two long faces turn a corner; the reveal in a doorway or
    // round a window does not.
    if (vShadeFace > 0.5) open -= shadeCrease(d) - shadeCrease(0.5);
    open *= 1.0 - shadeCrease(max(0.0, vShadeAt.y - uShade.x)) * mix(uShadeRoom.y, 1.0, room);
    open *= 1.0 - shadeCrease(max(0.0, uShade.y - vShadeAt.y)) * 1.1 * uShadeRoom.x * room;
  } else if (!overhead || cameraPosition.y <= vShadeAt.y) {
    open -= shadeCrease(d);
  }
  vec2 day = f.ba * 2.0 - 1.0;
  float reach = clamp(f.g * 2.0 - 1.0, 0.0, 1.0);
  // A wall facing the window takes its light straight on; the window's own
  // wall only gets what the room sends back.
  lit = upright ? reach * 0.4 + 0.75 * max(0.0, -dot(sN.xz, day)) : reach * 0.9;
  vec3 daylight = mix(vec3(0.72, 0.7, 0.68), vec3(1.1, 1.1, 1.1), smoothstep(0.0, 0.95, lit));
  if (!upright) {
    // By day the ceiling only gets what comes back up off the floor.
    daylight *= overhead ? mix(1.0, 1.7, uShadeRoom.x) : mix(1.0, 1.02, uShadeRoom.x);
  } else {
    // Big pale surfaces light each other over and over; furniture does not get
    // that, so it is given to the room itself and the furniture keeps its contrast.
    daylight *= mix(1.0, 1.42, uShadeRoom.x);
  }
  open = mix(1.0, clamp(open, 0.0, 1.0), uShade.z);
  // Light bounces out of a pale corner more than a dark one (Jimenez 2016).
  vec3 alb = clamp(diffuseColor.rgb, 0.0, 1.0);
  vec3 a = 2.0404 * alb - 0.3324, b = -4.7951 * alb + 0.6417, c = 2.7552 * alb + 0.6903;
  vec3 shade = mix(vec3(open), max(vec3(open), ((open * a + b) * open + c) * open), 0.45);
  shade *= mix(vec3(1.0), daylight, uShade.w * room);
  // A polished floor catches the windows at a low angle: a soft pale sheen
  // toward the light, not a mirror.
  if (sN.y * sN.y > 0.5 && uShadeRoom.x > 0.0) {
    float graze = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 3.0);
    reflectedLight.indirectSpecular += vec3(0.95, 0.98, 1.0) * graze * reach * open * uShade.w * room * 0.42 * clamp(1.05 - material.roughness, 0.0, 1.0) * step(vShadeAt.y, uShade.x + 0.2);
  }
  reflectedLight.directDiffuse *= shade;
  reflectedLight.indirectDiffuse *= shade;
  reflectedLight.directSpecular *= open;
  reflectedLight.indirectSpecular *= open * open;
}`;

/** The same key for every storey: the program is shared, only uniforms differ. */
const KEY = () => 'room-shade';

function shadeProps(uniforms: ShadeUniforms): RoomShade['props'] {
  return {
    customProgramCacheKey: KEY,
    onBeforeCompile: (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>${VERTEX_HEAD}`)
        .replace('#include <begin_vertex>', VERTEX_MAIN);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>${FRAGMENT_HEAD}`)
        .replace('#include <aomap_fragment>', FRAGMENT_MAIN);
    },
  };
}

export const RoomShadeContext = createContext<RoomShade | null>(null);
const NO_PROPS = {};
/** Props for a wall, floor or ceiling material in this storey. */
export const useRoomShadeProps = (): Partial<RoomShade['props']> => useContext(RoomShadeContext)?.props ?? NO_PROPS;

/** Bakes the storey's map and keeps the shader's inputs up to date. */
export function useRoomShade(geom: FloorGeom | undefined, opts: {
  mode: RoomShadeMode;
  elevation: number;
  /** Floor to ceiling, metres. */
  ceiling: number;
  /** A ceiling (or the storey above) closes the rooms. */
  closed: boolean;
  ground: boolean;
  /** 0 at night, 1 by day: windows only light a room while there is daylight. */
  daylight: number;
}): RoomShade | null {
  const { mode, elevation, ceiling, closed, ground, daylight } = opts;
  const field = useMemo(
    () => (mode === 'off' || !geom ? null : roomField(geom.walls, geom.openings, geom.rooms)),
    [mode, geom?.walls, geom?.openings, geom?.rooms] // eslint-disable-line react-hooks/exhaustive-deps,
  );
  const texture = useMemo(() => {
    if (!field) return null;
    const t = new THREE.DataTexture(field.data, field.width, field.height, THREE.RGBAFormat);
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
  }, [field]);
  useEffect(() => () => texture?.dispose(), [texture]);
  // One set of uniforms for the storey's lifetime, so an edit never recompiles:
  // not even the one that takes the last wall away or draws the first.
  const { props, uniforms } = useMemo(() => {
    const u: ShadeUniforms = {
      uShadeMap: { value: new THREE.Texture() },
      uShadeRect: { value: new THREE.Vector4() },
      uShade: { value: new THREE.Vector4() },
      uShadeRoom: { value: new THREE.Vector2() },
    };
    return { uniforms: u, props: shadeProps(u) };
  }, []);
  const shade = useMemo(() => ({ props, field }), [props, field]);
  if (mode === 'off' || !geom) return null;
  if (!field || !texture) {
    uniforms.uShade.value.set(0, 0, 0, 0);
    uniforms.uShadeRoom.value.set(0, 0);
    return shade;
  }
  uniforms.uShadeMap.value = texture;
  uniforms.uShadeRect.value.set(field.x, field.z, 1 / field.w, 1 / field.d);
  // With the roof off the sky lights the room from above and evens it out.
  uniforms.uShade.value.set(elevation, elevation + ceiling, mode === 'full' ? 1 : 0, daylight * (closed ? 1 : 0.45));
  uniforms.uShadeRoom.value.set(closed ? 1 : 0, ground ? 1 : 0);
  return shade;
}
