import { panelMaterial } from './panelMaterial';
import { clipPanel, panelRects, soundPanels } from '../../lib/wallPanels';
import { Component, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { RoomScope } from '../RoomScope';
import { useFrame, useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import { useCompileBeforeDraw } from './compileAsync';
import { DoorFace, DoorPart, MODEL_HINGE, useSplitDoor } from './DoorMotion';
import { useWalkDoors } from '../../lib/walkDoors';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { useDesign } from '../../store/designStore';
import { FLOOR_BY_ID, isUserShape } from '../../data/furnitureCatalog';
import { MATERIAL_BY_ID, materialUrl } from '../../data/materials';
import { getFloorTexture, FLOOR_ROUGHNESS, customTexture, paintedBoxGeometry, derivedNormalTexture, getRoofTexture, getGroundTexture, GROUND_DEFAULTS } from '../../lib/textures';
import { activeTier, tierCaps } from '../../lib/perfTier';
import { dist, boundsOf, pointInPolygon } from '../../lib/geometry';
import { fitStairToStorey, isStairs } from '../../lib/stairs';
import { SLAB_T, canopyOutline, roomOutlineCut, stairCapY } from '../../lib/stairCut';
import { wallFaceAt, finishForFace } from '../../lib/wallFaces';
import { exteriorFaces, exteriorRanges, exteriorSideAt } from '../../lib/exteriorFaces';
import { bayParts, isBay } from '../../lib/bayWindow';
import { openingFloors } from '../../lib/openingFloors';
import { newWallPaint, shownFloors, viewNow, WORK_COLOR } from '../../lib/wallWork';
import { isFence, isHalfWall, structuralWalls, fenceRunBoxes, METAL_FENCES } from '../../lib/fence';
import { buildStoreyRoof, type RoofLight } from '../../lib/roofGeometry';
import { buildBarrelTiles, BARREL_TILE_HEIGHT } from '../../lib/roofTiles';
import { facadeOf, roofOf } from '../../lib/roof';
import { canopyTop, ceilingHeightAt, roofEaveHeight, roomCeilingHeights, storeyTop } from '../../lib/ceilings';
import { toast } from '../../lib/ui';
import { t as translate } from '../../lib/i18n';
import { useRemoteCatalog } from '../../lib/remoteCatalog';
import Furniture3D from './Furniture3D';
import GrassTufts from './GrassTufts';
import { outdoorGroundTint } from './daylightRig';
import { sunModel } from '../../lib/sun';
import { LAWN_GREEN, sceneTexture } from '../../lib/sceneTextures';
import { sameItems } from '../../lib/roomField';
import { cutOverRooms, roomsUnderRoof } from '../../lib/roofUnderside';
import { SITE_GAIN } from './plotHaze';
import Flues from './Flues';
import { useChangedGlow } from './SelectionGlow';
import { EXPLODE_GAP_MIN, easeInOut, explodeGap, explodeStep, explodedExtraHeight, explodedZoom, storeyOffsets } from '../../lib/explodedView';
import { ReflectionsContext, FloorGloss, GlassSheenMesh, GlassSheenPlane, GLOSS_ROUGHNESS, glossOf, outsideGlassMaterial, nightGlassMaterial, setWindowGlow } from './reflections';
import { useNightGlow } from './ExteriorLights';
import { RoomShadeContext, useRoomShade, useRoomShadeProps, type RoomShade, type RoomShadeMode } from './roomShade';
import type { CustomTexture, FloorGeom, FurnitureItem, Opening, Point, Roof, Room, Wall, WallFaceFinish, WallFaceRange } from '../../types';

export const M = 0.01; // cm -> m
const WHITE = new THREE.Color('#ffffff');
/** Real-world size one outdoor surface tile covers, in metres. Bigger than an
 *  indoor pattern so paving and decking read at garden scale, not doll scale. */
const OUTDOOR_PATCH_M = 2;
/** Whether to synthesise normal maps — resolved once, not per material. */
const RELIEF = tierCaps(activeTier()).derivedNormals;
const NO_FACE_FINISHES: WallFaceFinish[] = [];
/** Height of a skirting board (cm). */
const SKIRTING_CM = 9;
const NO_STAIRS: FurnitureItem[] = [];
const NORMAL_SCALE = new THREE.Vector2(0.5, 0.5);

interface Span {
  a: number; // start along wall (cm from start)
  b: number; // end (cm)
  y0: number; // bottom (cm)
  y1: number; // top (cm)
}

/** Solid wall pieces (full height between openings, sills, and headers). */
function wallSpans(wall: Wall, openings: Opening[], height = wall.height): Span[] {
  const len = dist(wall.start, wall.end);
  const t = wall.thickness;
  const H = height;
  const ops = openings
    .map((o) => ({ ...o, s: Math.max(0, o.offset * len - o.width / 2), e: Math.min(len, o.offset * len + o.width / 2) }))
    .filter((o) => o.e > o.s)
    .sort((p, q) => p.s - q.s);

  const spans: Span[] = [];
  let cursor = 0;
  for (const o of ops) {
    if (o.s > cursor) spans.push({ a: cursor, b: o.s, y0: 0, y1: H });
    // A bay is open to the floor: the room runs out into it.
    if (o.sill > 0 && !isBay(o)) spans.push({ a: o.s, b: o.e, y0: 0, y1: o.sill }); // under window
    const headerBottom = o.sill + o.height;
    if (headerBottom < H) spans.push({ a: o.s, b: o.e, y0: headerBottom, y1: H }); // lintel
    cursor = Math.max(cursor, o.e);
  }
  if (cursor < len) spans.push({ a: cursor, b: len, y0: 0, y1: H });
  if (spans.length === 0) spans.push({ a: 0, b: len, y0: 0, y1: H });

  // Extend the outermost pieces by half a thickness so corners stay solid.
  for (const s of spans) {
    if (s.a <= 0.01) s.a = -t / 2;
    if (s.b >= len - 0.01) s.b = len + t / 2;
  }
  return spans;
}

/** Flat in reality: paper, and polished stone, whose veins would glitter as bumps. */
const isFlat = (src: string) => /\/(paper|marble)_/.test(src);
const isPaper = (texture?: { src: string }) => !!texture?.src.includes('/paper_');

/** Per-wall fade data shared with the single dollhouse useFrame loop. */
export interface WallFade {
  mat: THREE.MeshStandardMaterial;
  /** Wallpaper goes away completely: even a faint print lies over the whole room. */
  print?: boolean;
  nx: number;
  nz: number;
  mx: number;
  mz: number;
}

/** Screen-space tap on a paintable surface (wall body or room floor). */
export type SurfaceTap = {
  kind: 'wall' | 'room' | 'opening';
  id: string;
  x: number;
  y: number;
  /** Plan-space position for direct placement on a room floor. */
  position?: Point;
  /** Exact height of the tapped point above this storey's floor, in cm. */
  elevation?: number;
  /** Exact room-facing stretch when a wall face was tapped. */
  wallFace?: WallFaceRange;
};

function wallMaterial(color: string, texture?: CustomTexture, shade?: Partial<RoomShade['props']>): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.92, metalness: 0 });
  Object.assign(material, shade);
  if (texture) {
    const map = customTexture(texture.src);
    const patternM = Math.max(0.02, texture.scaleCm * M);
    map.repeat.set(1 / patternM, 1 / patternM);
    material.map = map;
    material.roughness = texture.roughness ?? 0.92;
    material.metalness = texture.metalness ?? 0;
    // Synthesised relief (see textures.ts) — brick/plaster/stone gain real depth
    // for zero APK bytes. Skipped on the low tier, where the Sobel pass isn't
    // worth the CPU.
    if (RELIEF && !isFlat(texture.src)) {
      const nrm = derivedNormalTexture(texture.src, 1);
      nrm.repeat.copy(map.repeat);
      material.normalMap = nrm;
      material.normalScale = new THREE.Vector2(0.6, 0.6);
    }
  } else {
    material.color = new THREE.Color(color);
  }
  return material;
}

/** A single opaque wall body chunk. When the wall carries a custom paint
 *  image, we bake real-world UVs into the geometry so pattern scale is
 *  uniform across every span regardless of size. */
function WallSpan({
  position,
  material,
  spanW,
  spanH,
  thickness,
  textured,
  paper = false,
}: {
  paper?: boolean;
  position: [number, number, number];
  material: THREE.MeshStandardMaterial;
  spanW: number;
  spanH: number;
  thickness: number;
  textured: boolean;
}) {
  // Keep the print registered above and below openings on either side.
  const x = paper ? position[0] : 0;
  const y = paper ? position[1] : 0;
  const geometry = useMemo(() => {
    if (!textured) return new THREE.BoxGeometry(spanW, spanH, thickness);
    const geo = paintedBoxGeometry(spanW, spanH, thickness);
    if (paper) {
      const uv = geo.attributes.uv;
      for (let i=16; i<24; i++) {
        const start = (i<20 ? x : -x) - spanW/2;
        uv.setXY(i, uv.getX(i)+start, uv.getY(i)+y-spanH/2);
      }
    }
    return geo;
  }, [textured, spanW, spanH, thickness, paper, x, y]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <mesh position={position} geometry={geometry} material={material} castShadow receiveShadow />;
}

/** A paper-thin finish layer on one room-facing portion of a wall. Intersecting
 * it with the structural spans preserves door/window openings. */
function WallFaceSpan({
  position,
  material,
  spanW,
  spanH,
  side, u0 = 0, v0 = 0,
}: {
  u0?: number; v0?: number;
  position: [number, number, number];
  material: THREE.MeshStandardMaterial;
  spanW: number;
  spanH: number;
  side: -1 | 1;
}) {
  const geometry = useMemo(() => {
    const plane = new THREE.PlaneGeometry(spanW, spanH);
    const uv = plane.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * spanW, v0 + uv.getY(i) * spanH);
    uv.needsUpdate = true;
    return plane;
  }, [spanW, spanH, u0, v0]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh
      position={position}
      rotation={[0, side === 1 ? 0 : Math.PI, 0]}
      geometry={geometry}
      material={material}
      castShadow
      receiveShadow
    />
  );
}

/** A wall that comes out, in the view with the marks: a yellow pane where it stands. */
function ComesOut({ wall, rooms, onTap }: { wall: Wall; rooms: Room[]; onTap?: (tap: SurfaceTap) => void }) {
  const len = dist(wall.start, wall.end) * M, h = wall.height * M, t = wall.thickness * M * 0.9;
  const box = useMemo(() => new THREE.BoxGeometry(len, h, t), [len, h, t]);
  const edges = useMemo(() => new THREE.EdgesGeometry(box), [box]);
  useEffect(() => () => { box.dispose(); edges.dispose(); }, [box, edges]);
  return (
    <group
      position={[((wall.start.x + wall.end.x) / 2) * M, h / 2, ((wall.start.y + wall.end.y) / 2) * M]}
      rotation={[0, -Math.atan2(wall.end.y - wall.start.y, wall.end.x - wall.start.x), 0]}
    >
      <mesh geometry={box} renderOrder={3} onClick={onTap ? (e) => {
        if (e.delta > 4) return;
        e.stopPropagation();
        const position = { x: e.point.x / M, y: e.point.z / M };
        onTap({ kind: 'wall', id: wall.id, x: e.nativeEvent.clientX, y: e.nativeEvent.clientY, position, elevation: e.point.y / M, wallFace: wallFaceAt(wall, rooms, position) });
      } : undefined}>
        <meshBasicMaterial color={WORK_COLOR.remove} transparent opacity={0.34} depthWrite={false} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
      <lineSegments geometry={edges} renderOrder={4}><lineBasicMaterial color="#a16207" toneMapped={false} /></lineSegments>
    </group>
  );
}

function WallMesh({
  furniture,
  wall,
  rooms,
  openings,
  center,
  register,
  unregister,
  fadeable = true,
  fillTo,
  skirt = 0,
  outward,
  roofed = false,
  trim,
  onTap,
}: {
  furniture?: FurnitureItem[];
  wall: Wall;
  rooms: Room[];
  openings: Opening[];
  /** Height (cm) of the storey above, when one is drawn. The wall then runs
   * up to it with no dark cap, so from outside the storeys read as one skin
   * instead of showing the slab and a gap between them. */
  fillTo?: number;
  /** Depth (m) by which outdoor finishes run down past the floor. On an upper
   * storey that covers the edge of its own slab, which is bare wherever the
   * storey oversails the one below. */
  skirt?: number;
  /** The outdoor side, when the caller knows it and the rooms cannot tell (a bay). */
  outward?: 1 | -1;
  /** A roof sits on this wall, so its top is not a cut edge and takes no cap. */
  roofed?: boolean;
  /** Facade trim on the outdoor faces: a plinth at the base, a band under the top. */
  trim?: { plinth: boolean; band: boolean };
  center: [number, number, number];
  register: (id: string, f: WallFade) => void;
  unregister: (id: string) => void;
  /** Half walls are already below the sight line and stay visible so their
   * capped top and room-divider role remain legible in dollhouse mode. */
  fadeable?: boolean;
  onTap?: (tap: SurfaceTap) => void;
}) {
  const group = useRef<THREE.Group>(null);
  useChangedGlow(group, wall.id, openings);
  const dxCm = wall.end.x - wall.start.x;
  const dzCm = wall.end.y - wall.start.y;
  const angleY = -Math.atan2(dzCm, dxCm);
  const t = wall.thickness * M;
  const mx = ((wall.start.x + wall.end.x) / 2) * M;
  const mz = ((wall.start.y + wall.end.y) / 2) * M;

  const height = fillTo != null && fillTo > wall.height ? fillTo : wall.height;
  // The dark cap is 3cm on any normal wall. A half wall can be a few
  // centimetres high (a kerb, a step edge), and there it thins with the wall.
  const capT = Math.min(0.03, Math.max(0.004, wall.height * M * 0.2));
  const spans = useMemo(() => wallSpans(wall, openings, height), [wall, openings, height]);
  // The outdoor stretches of each face (cm along the wall). A stretch that
  // reaches a wall end runs on over the half-thickness corner overlap.
  const outdoors = useMemo(() => {
    const len = dist(wall.start, wall.end);
    const cm = (side: 1 | -1): [number, number][] =>
      exteriorRanges(wall, rooms, side).map(([from, to]) => [
        from <= 1e-4 ? -wall.thickness : from * len,
        to >= 1 - 1e-4 ? len + wall.thickness : to * len,
      ]);
    return { 1: cm(1), [-1]: cm(-1) } as Record<1 | -1, [number, number][]>;
  }, [wall, rooms]);

  const shade = useRoomShadeProps();
  // One material shared by every span of this wall (no per-span clones). When
  // the wall has a custom paint image, the material carries the map + the
  // per-span geometry has UVs baked in metres so pattern scale is uniform.
  const mat = useMemo(
    () => wallMaterial(wall.color, wall.texture, shade),
    [shade, wall.color, wall.texture?.src, wall.texture?.scaleCm, wall.texture?.roughness, wall.texture?.metalness], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const faceFinishes = wall.faceFinishes ?? NO_FACE_FINISHES;
  const invalidate = useThree(state => state.invalidate);
  const panels = useMemo(() => soundPanels({ panels: wall.panels }), [wall.panels]);
  const parts = useMemo(() => panels.flatMap((panel, layer) =>
    panelRects(wall, panel, furniture ?? []).map(rect => ({panel, layer, rect}))),
    [wall, panels, furniture]);
  // A hood can split one splashback into three spans. Share its texture,
  // and avoid recreating it when moving an unrelated piece of furniture.
  const surfaces = [...new Set(parts.map(({layer,rect}) => JSON.stringify([layer,rect.image])))];
  const surfaceKey = JSON.stringify(surfaces);
  const faceMats = useMemo(() => [
    ...faceFinishes.map(finish => wallMaterial(finish.color, finish.texture, shade)),
    ...(JSON.parse(surfaceKey) as string[]).map(key => {
      const [layer,image] = JSON.parse(key);
      return Object.assign(panelMaterial(panels[layer], image, RELIEF, invalidate), shade);
    }),
  ], [faceFinishes, shade, panels, surfaceKey, invalidate]);

  // Outward-facing horizontal normal (points away from the building centre).
  const normal = useMemo(() => {
    let nx = -dzCm;
    let nz = dxCm;
    const l = Math.hypot(nx, nz) || 1;
    nx /= l;
    nz /= l;
    if (nx * (mx - center[0]) + nz * (mz - center[2]) < 0) {
      nx = -nx;
      nz = -nz;
    }
    return { nx, nz };
  }, [dxCm, dzCm, mx, mz, center]);

  // The cut top of the wall. A pale plaster tone, as in an architect's model:
  // it still reads as a plan edge against any floor, and a dark one drew a
  // heavy outline round every room that no real wall has.
  // Registered with the fade loop so it disappears with its wall.
  const capMat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: '#d9d2c6', roughness: 0.8, metalness: 0 }),
    [],
  );

  // Facade trim: painted render for the band, stone grey for the plinth.
  const trimMats = useMemo(
    () => ({
      band: new THREE.MeshStandardMaterial({ color: '#f1efea', roughness: 0.7 }),
      plinth: new THREE.MeshStandardMaterial({ color: '#8b8780', roughness: 0.9 }),
    }),
    [],
  );
  useEffect(() => {
    if (fadeable) {
      register(`${wall.id}:band`, { mat: trimMats.band, nx: normal.nx, nz: normal.nz, mx, mz });
      register(`${wall.id}:plinth`, { mat: trimMats.plinth, nx: normal.nx, nz: normal.nz, mx, mz });
    }
    return () => {
      if (fadeable) {
        unregister(`${wall.id}:band`);
        unregister(`${wall.id}:plinth`);
      }
    };
  }, [wall.id, trimMats, normal, mx, mz, fadeable, register, unregister]);
  useEffect(() => () => {
    trimMats.band.dispose();
    trimMats.plinth.dispose();
  }, [trimMats]);

  // Register fade data with the parent's single loop.
  useEffect(() => {
    if (fadeable) {
      register(wall.id, { mat, print: isPaper(wall.texture), nx: normal.nx, nz: normal.nz, mx, mz });
      register(`${wall.id}:cap`, { mat: capMat, nx: normal.nx, nz: normal.nz, mx, mz });
      faceMats.forEach((finishMat, i) => {
        register(`${wall.id}:face:${i}`, { mat: finishMat, print: isPaper(faceFinishes[i]?.texture), nx: normal.nx, nz: normal.nz, mx, mz });
      });
    }
    return () => {
      if (fadeable) {
        unregister(wall.id);
        unregister(`${wall.id}:cap`);
      }
      faceMats.forEach((_, i) => {
        if (fadeable) unregister(`${wall.id}:face:${i}`);
      });
    };
  }, [wall.id, wall.texture, faceFinishes, mat, capMat, faceMats, normal, mx, mz, fadeable, register, unregister]);
  // Let go of a material only when it is replaced. Every edit moves the centre
  // of the plan by a new array, and disposing here with the effect above threw
  // the walls' shader away and compiled it again each time a chair moved.
  useEffect(() => () => mat.dispose(), [mat]);
  useEffect(() => () => capMat.dispose(), [capMat]);
  useEffect(() => () => faceMats.forEach((m) => m.dispose()), [faceMats]);

  return (
    <group
      ref={group}
      position={[wall.start.x * M, 0, wall.start.y * M]}
      rotation={[0, angleY, 0]}
      onClick={
        onTap
          ? (e) => {
              if (e.delta > 4) return; // an orbit drag ending here is not a tap
              // A dollhouse-faded wall is visually absent — let the tap fall
              // through to the floor behind it instead of painting a ghost.
              if (mat.opacity < 0.5) return;
              e.stopPropagation();
              const position = { x: e.point.x / M, y: e.point.z / M };
              onTap({
                kind: 'wall',
                id: wall.id,
                x: e.nativeEvent.clientX,
                y: e.nativeEvent.clientY,
                position,
                elevation: e.point.y / M,
                wallFace: wallFaceAt(wall, rooms, position),
              });
            }
          : undefined
      }
    >
      {/* Solid wall body — all spans share one fadeable material */}
      {spans.map((s, i) => (
        <WallSpan
          key={i}
          position={[((s.a + s.b) / 2) * M, ((s.y0 + s.y1) / 2) * M, 0]}
          material={mat}
          spanW={(s.b - s.a) * M}
          spanH={(s.y1 - s.y0) * M}
          thickness={t}
          textured={!!wall.texture}
          paper={isPaper(wall.texture)}
        />
      ))}
      {parts.flatMap(({panel, layer, rect}, i) => spans.map((span,j) => {
        const cut = clipPanel(rect,span);
        if (!cut) return null;
        const {a,b,y0,y1} = cut;
        return <WallFaceSpan key={'panel-'+i+'-'+j}
          position={[(a+b)*M/2,(y0+y1)*M/2,panel.side*(t/2+0.003+layer*0.0005)]}
          material={faceMats[faceFinishes.length + surfaces.indexOf(JSON.stringify([layer,rect.image]))]} side={panel.side}
          u0={(panel.side===1 ? a : -b)*M} v0={y0*M}
          spanW={(b-a)*M} spanH={(y1-y0)*M} />;
      }))}
      {faceFinishes.flatMap((finish: WallFaceFinish, finishIndex) => {
        // A finish that reaches the wall's end also covers the half-thickness
        // the wall runs on into the corner; otherwise every outside corner
        // shows a strip of bare wall.
        const from = finish.start <= 1e-4 ? -wall.thickness : Math.min(1, finish.start) * dist(wall.start, wall.end);
        const to = finish.end >= 1 - 1e-4 ? dist(wall.start, wall.end) + wall.thickness : Math.max(0, finish.end) * dist(wall.start, wall.end);
        return spans.flatMap((span, spanIndex) => {
          const a = Math.max(span.a, from);
          const b = Math.min(span.b, to);
          if (b - a <= 0.1) return [];
          return [
            <WallFaceSpan
              key={`face-${finishIndex}-${spanIndex}`}
              position={[
                ((a + b) / 2) * M,
                ((span.y0 + span.y1) / 2) * M,
                finish.side * (t / 2 + 0.0015),
              ]}
              material={faceMats[finishIndex]}
              spanW={(b - a) * M}
              spanH={(span.y1 - span.y0) * M}
              side={finish.side}
              u0={isPaper(finish.texture) ? (finish.side===1 ? a : -b)*M : 0}
              v0={isPaper(finish.texture) ? span.y0*M : 0}
            />,
          ];
        });
      })}
      {skirt > 0 && faceFinishes.flatMap((finish: WallFaceFinish, finishIndex) => {
        const len = dist(wall.start, wall.end);
        return outdoors[finish.side]
          .map(([from, to]): [number, number] => [
            Math.max(from, finish.start <= 1e-4 ? -wall.thickness : finish.start * len),
            Math.min(to, finish.end >= 1 - 1e-4 ? len + wall.thickness : finish.end * len),
          ])
          .filter(([a, b]) => b - a > 0.5)
          .map(([a, b], i) => (
            <WallFaceSpan
              key={`skirt-${finishIndex}-${i}`}
              position={[((a + b) / 2) * M, -skirt / 2, finish.side * (t / 2 + 0.0025)]}
              material={faceMats[finishIndex]}
              spanW={(b - a) * M}
              spanH={skirt}
              side={finish.side}
            />
          ));
      })}
      {/* Facade trim on the outdoor faces. Both pieces stand a little proud of
          the wall and run just past its ends, so they meet round a corner. */}
      {trim && ([1, -1] as const).flatMap((side) => {
        const len = dist(wall.start, wall.end);
        const lo = -wall.thickness / 2 - 4;
        const hi = len + wall.thickness / 2 + 4;
        return outdoors[side].flatMap(([from, to], i) => {
          const a = Math.max(from, lo);
          const b = Math.min(to, hi);
          if (b - a <= 1) return [];
          const pieces: ReactNode[] = [];
          if (trim.band) {
            pieces.push(
              <mesh
                key={`band-${side}-${i}`}
                position={[((a + b) / 2) * M, height * M - 0.35, side * (t / 2 + 0.018)]}
                material={trimMats.band}
                castShadow
              >
                <boxGeometry args={[(b - a) * M, 0.2, 0.04]} />
              </mesh>,
            );
          }
          if (trim.plinth) {
            // Only where the wall stands on the ground: not across a doorway.
            spans.filter((s) => s.y0 <= 0.01).forEach((s, k) => {
              const pa = Math.max(a, s.a <= 0.01 ? lo : s.a);
              const pb = Math.min(b, s.b >= len - 0.01 ? hi : s.b);
              const ph = Math.min(45, s.y1) * M;
              if (pb - pa <= 1 || ph <= 0.02) return;
              pieces.push(
                <mesh
                  key={`plinth-${side}-${i}-${k}`}
                  position={[((pa + pb) / 2) * M, ph / 2, side * (t / 2 + 0.023)]}
                  material={trimMats.plinth}
                  castShadow
                >
                  <boxGeometry args={[(pb - pa) * M, ph, 0.05]} />
                </mesh>,
              );
            });
          }
          return pieces;
        });
      })}
      {/* Dark top cap along the full wall (fades with the wall body). Left off
          where the storey above sits on this wall. */}
      {fillTo == null && !roofed && (
        <mesh
          position={[(dist(wall.start, wall.end) / 2) * M, wall.height * M + capT / 2, 0]}
          material={capMat}
          castShadow
        >
          <boxGeometry args={[dist(wall.start, wall.end) * M, capT, t + 0.016]} />
        </mesh>
      )}
      {/* Skirting boards on floor-level spans (skip headers; breaks at doors),
          one per face, and only where that face is indoors: a house has no
          skirting on its outside walls. */}
      {wall.height >= SKIRTING_CM + 3 && ([1, -1] as const).flatMap((side) =>
        spans
          .filter((s) => s.y0 <= 0.01 && s.b - s.a > 1)
          .flatMap((s, i) => {
            let pieces: [number, number][] = [[s.a, s.b]];
            for (const [from, to] of outdoors[side]) {
              pieces = pieces.flatMap(([a, b]): [number, number][] => {
                if (to <= a || from >= b) return [[a, b]];
                const kept: [number, number][] = [];
                if (from - a > 1) kept.push([a, from]);
                if (b - to > 1) kept.push([to, b]);
                return kept;
              });
            }
            return pieces.map(([a, b], j) => (
              <mesh key={`bb${side}-${i}-${j}`} position={[((a + b) / 2) * M, 0.045, side * (t / 2 + 0.004)]} castShadow receiveShadow>
                <boxGeometry args={[(b - a) * M, 0.09, 0.012]} />
                <meshStandardMaterial color="#efeae0" roughness={0.7} metalness={0} {...shade} />
              </mesh>
            ));
          }),
      )}
      {openings.map((o) => {
        const out = outward ?? exteriorSideAt(wall, rooms, o.offset);
        const mesh = <OpeningMesh opening={o} thickness={t} len={dist(wall.start, wall.end)} outSide={out ?? 1} exterior={out != null} />;
        // A tapped door or window selects itself, not the wall it sits in, so
        // it can be changed right there in 3D (OpeningPopover).
        return (
          <group
            key={o.id}
            onClick={
              onTap
                ? (e) => {
                    // Unlike the wall round it, a door stays solid when
                    // dollhouse fades its wall, so it can still be tapped.
                    if (e.delta > 4) return;
                    e.stopPropagation();
                    onTap({ kind: 'opening', id: o.id, x: e.nativeEvent.clientX, y: e.nativeEvent.clientY });
                  }
                : undefined
            }
          >
            {mesh}
          </group>
        );
      })}
    </group>
  );
}

/**
 * A boundary run — garden fence or deck railing — in place of a solid wall.
 *
 * Every box of the fence is merged into ONE geometry. A 10m picket fence is
 * ~90 posts, rails and slats; left as individual meshes that is 90 draw calls
 * for a single garden edge, which a phone GPU feels immediately. Merged, it is
 * one. The frame (posts and rails) is merged separately from the infill so the
 * two can be shaded differently without a second material on the same buffer.
 *
 * Openings reuse the same span splitter as walls, so a gate is simply a run
 * that stops and starts again — and because every run posts both its ends, a
 * gate always gets a post on each side instead of a slat floating in mid-air.
 */
function FenceMesh({
  wall,
  openings,
  onTap,
}: {
  wall: Wall;
  openings: Opening[];
  onTap?: (tap: SurfaceTap) => void;
}) {
  const dxCm = wall.end.x - wall.start.x;
  const dzCm = wall.end.y - wall.start.y;
  const angleY = -Math.atan2(dzCm, dxCm);
  const len = dist(wall.start, wall.end);
  const mx = ((wall.start.x + wall.end.x) / 2) * M;
  const mz = ((wall.start.y + wall.end.y) / 2) * M;

  const geos = useMemo(() => {
    const runs = wallSpans(wall, openings)
      // Fences have no lintels or sills: only full-height runs are real fence.
      .filter((s) => s.y0 <= 0.01 && s.y1 >= wall.height - 0.01)
      // wallSpans overhangs the ends by half a thickness to keep wall corners
      // solid; a fence post sticking out past its own corner just looks wrong.
      .map((s) => ({ a: Math.max(0, s.a), b: Math.min(len, s.b) }));

    const frame: THREE.BufferGeometry[] = [];
    const infill: THREE.BufferGeometry[] = [];
    for (const r of runs) {
      for (const b of fenceRunBoxes(r.a, r.b, wall.height, wall.fenceStyle)) {
        const g = new THREE.BoxGeometry(b.w * M, b.h * M, b.d * M);
        // Boxes come back in wall-local cm measured from the wall start; the
        // group below is centred on the wall, so shift by half its length.
        g.translate((b.x - len / 2) * M, b.y * M, b.z * M);
        (b.part === 'slat' ? infill : frame).push(g);
      }
    }
    const join = (list: THREE.BufferGeometry[]) => {
      if (!list.length) return null;
      const merged = mergeGeometries(list, false);
      for (const g of list) g.dispose();
      return merged;
    };
    return { frame: join(frame), infill: join(infill) };
  }, [wall, openings, len]);

  useEffect(
    () => () => {
      geos.frame?.dispose();
      geos.infill?.dispose();
    },
    [geos],
  );

  // The infill sits a shade darker than the frame so posts and rails read as
  // structure. Both derive from the wall colour, so painting a fence works
  // exactly like painting a wall.
  const mats = useMemo(() => {
    const base = new THREE.Color(wall.color);
    const style = wall.fenceStyle ?? 'picket';
    const metal = style === 'railing' || METAL_FENCES.has(style);
    const frame = new THREE.MeshStandardMaterial({
      color: base,
      roughness: metal ? 0.4 : 0.85,
      metalness: metal ? 0.65 : 0,
    });
    // A glass balustrade's sheets are glass whatever colour the frame is.
    const infill = style === 'glass'
      ? new THREE.MeshStandardMaterial({
          color: '#cfe3ea', roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.32, depthWrite: false,
        })
      : new THREE.MeshStandardMaterial({
          color: base.clone().multiplyScalar(0.88),
          roughness: metal ? 0.4 : 0.88,
          metalness: metal ? 0.65 : 0,
        });
    return { frame, infill };
  }, [wall.color, wall.fenceStyle]);

  useEffect(
    () => () => {
      mats.frame.dispose();
      mats.infill.dispose();
    },
    [mats],
  );

  return (
    <group
      position={[mx, 0, mz]}
      rotation={[0, angleY, 0]}
      onClick={(e) => {
        if (!onTap) return;
        e.stopPropagation();
        onTap({ kind: 'wall', id: wall.id, x: e.clientX ?? 0, y: e.clientY ?? 0 });
      }}
    >
      {geos.frame && <mesh geometry={geos.frame} material={mats.frame} castShadow receiveShadow />}
      {geos.infill && <mesh geometry={geos.infill} material={mats.infill} castShadow={wall.fenceStyle !== 'glass'} receiveShadow />}
      {geos.infill && wall.fenceStyle === 'glass' && <GlassSheenMesh geometry={geos.infill} />}
    </group>
  );
}

// Unit quarter-fillet (radius 1, depth 1) shared by every archway; scaled per
// instance so arch corners cost no per-opening geometry.
const ARCH_FILLET_GEO = (() => {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.lineTo(0, -1);
  s.absarc(1, -1, 1, Math.PI, Math.PI / 2, true);
  s.lineTo(0, 0);
  return new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false });
})();

/** Door leaf or window glass + frame, in wall-local coordinates. */
const FRONT_DOOR_MODELS: Partial<Record<NonNullable<Opening['style']>, string>> = {
  front: 'front_panel',
  front_glazed: 'front_glazed',
  front_modern: 'front_modern',
  front_spanish: 'front_spanish',
};
/** The opening the door models were built for (m): tools/blender/front_doors.py, spanish_door.py. */
const DOOR_MODEL_W = 0.9;
const DOOR_MODEL_H = 2.1;

/** Keeps a model that fails to load (offline, blocked) from taking the scene down. */
class DoorModelBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function FrontDoorModel({ id, file, w, h, outSide }: { id: string; file: string; w: number; h: number; outSide: 1 | -1 }) {
  const used = useWalkDoors((s) => s.moved[id] != null);
  const { scene } = useGLTF(`${import.meta.env.BASE_URL}models/doors/${file}.glb`);
  const model = useMemo(() => {
    const copy = scene.clone(true);
    copy.traverse((node) => {
      if ((node as THREE.Mesh).isMesh) {
        node.castShadow = true;
        node.receiveShadow = true;
      }
    });
    return copy;
  }, [scene]);
  useCompileBeforeDraw(model, file);
  // The models face +Z outdoors; turn the door round when outdoors is -Z.
  return (
    <group rotation={[0, outSide === 1 ? 0 : Math.PI, 0]}>
      {used
        ? <FrontDoorParts id={id} model={model} sx={w / DOOR_MODEL_W} sy={h / DOOR_MODEL_H} />
        : <group scale={[w / DOOR_MODEL_W, h / DOOR_MODEL_H, 1]}><primitive object={model} /></group>}
    </group>
  );
}

/** The same door once somebody has opened it: the leaf swings indoors from its hinge. */
function FrontDoorParts({ id, model, sx, sy }: { id: string; model: THREE.Object3D; sx: number; sy: number }) {
  const { frame, leaf } = useSplitDoor(model);
  const { x, z } = MODEL_HINGE;
  return (
    <>
      <group scale={[sx, sy, 1]}><primitive object={frame} /></group>
      <group position={[x * sx, 0, z]}>
        <DoorPart id={id} rest={0} pose={(g, open) => { g.rotation.y = open * 1.45; }}>
          <group scale={[sx, sy, 1]}><group position={[-x, 0, -z]}><primitive object={leaf} /></group></group>
        </DoorPart>
      </group>
    </>
  );
}

/** A front door: closed, in its frame. A plain closed leaf stands in while the model loads.
 *  The model is built hinged at its -x jamb and opening towards -Z (its hinge knuckles
 *  face indoors). Mirror it so the hinge jamb and the opening side follow the door's
 *  Hinge and In / out flags the same way the 2D plan symbol does: unflipped, hinged
 *  at the wall-start jamb and opening to the wall's -Z side. */
function FrontDoor({ id, file, cx, w, h, outSide, flipHinge, flipSwing }: { id: string; file: string; cx: number; w: number; h: number; outSide: 1 | -1; flipHinge?: boolean; flipSwing?: boolean }) {
  const native = outSide === 1 ? -1 : 1; // hinge x and opening z of the model once turned
  const sx = native === (flipHinge ? 1 : -1) ? 1 : -1;
  const sz = native === (flipSwing ? 1 : -1) ? 1 : -1;
  const plain = (
    <mesh position={[0, h / 2, 0]} castShadow>
      <boxGeometry args={[w * 0.96, h * 0.98, 0.045]} />
      <meshStandardMaterial color="#e8e8e4" roughness={0.5} />
    </mesh>
  );
  return (
    <group position={[cx, 0, 0]} scale={[sx, 1, sz]}>
      <DoorModelBoundary fallback={plain}>
        <Suspense fallback={plain}>
          <FrontDoorModel id={id} file={file} w={w} h={h} outSide={outSide} />
        </Suspense>
      </DoorModelBoundary>
    </group>
  );
}

const TRIM = '#eef0f2';
const STONE = '#d8d4cb';
/** Black steel glazing (Opening.frame === 'black'): slimmer than painted timber. */
const STEEL = '#1b1c1e';
const STEEL_MAT = { color: STEEL, roughness: 0.45, metalness: 0.4 } as const;

/** The grid a steel window is known by: thin glazing bars over a pane `w` x `h`
 *  centred on (x, y), splitting it into `cols` x `rows` lights. */
function GlazingBars({ x, y, w, h, cols, rows, depth }: { x: number; y: number; w: number; h: number; cols: number; rows: number; depth: number }) {
  const t = 0.02;
  return (
    <>
      {Array.from({ length: Math.max(0, cols - 1) }, (_, i) => (
        <mesh key={`v${i}`} position={[x - w / 2 + ((i + 1) * w) / cols, y, 0]} castShadow>
          <boxGeometry args={[t, h, depth]} />
          <meshStandardMaterial {...STEEL_MAT} />
        </mesh>
      ))}
      {Array.from({ length: Math.max(0, rows - 1) }, (_, i) => (
        <mesh key={`h${i}`} position={[x, y - h / 2 + ((i + 1) * h) / rows, 0]} castShadow>
          <boxGeometry args={[w, t, depth]} />
          <meshStandardMaterial {...STEEL_MAT} />
        </mesh>
      ))}
    </>
  );
}

/** Glass as it reads from outdoors in daylight: darker than the room behind it
 *  and mirror-like. The plain pane alone lets the lit room show through, and
 *  from the garden every window read as a pale blank board. One-sided, so the
 *  view out from indoors is unchanged. */
function OutsideGlass({ x, y, z, w, h, outSide, nightOnly = false }: { x: number; y: number; z: number; w: number; h: number; outSide: 1 | -1; nightOnly?: boolean }) {
  setWindowGlow(useNightGlow()); // one shared pane material: every window follows the clock together
  return (
    <>
      <mesh position={[x, y, z]} rotation={[0, outSide === 1 ? 0 : Math.PI, 0]} material={nightOnly ? nightGlassMaterial() : outsideGlassMaterial()}>
        <planeGeometry args={[w, h]} />
      </mesh>
      {!nightOnly && <GlassSheenPlane x={x} y={y} z={z + outSide * 0.002} w={w} h={h} outSide={outSide} />}
    </>
  );
}

/** What masonry does around a window: a sill that throws water clear of the
 *  wall below, and a head over the top. Without them a window is a hole
 *  punched in a texture. */
function WindowDressing({ cx, sill, w, h, thickness, outSide }: { cx: number; sill: number; w: number; h: number; thickness: number; outSide: 1 | -1 }) {
  const face = outSide * (thickness / 2);
  return (
    <>
      <mesh position={[cx, sill - 0.03, face + outSide * 0.02]} castShadow receiveShadow>
        <boxGeometry args={[w + 0.14, 0.055, 0.1]} />
        <meshStandardMaterial color={STONE} roughness={0.85} />
      </mesh>
      <mesh position={[cx, sill + h + 0.06, face + outSide * 0.008]} castShadow receiveShadow>
        <boxGeometry args={[w + 0.2, 0.12, 0.03]} />
        <meshStandardMaterial color={STONE} roughness={0.85} />
      </mesh>
    </>
  );
}

/** A glazed sectional garage door, shown shut: four rows of frosted panels in
 *  a black aluminium grid. The panels are milky by day and glow from dusk, as
 *  the windows do. `z` is the door plane and `face` the side it is seen from. */
function GlazedGarageDoor({ cx, w, h, z, face }: { cx: number; w: number; h: number; z: number; face: number }) {
  const glow = useNightGlow();
  const rows = 4;
  const cols = Math.max(2, Math.round(w / 1.0));
  const rail = 0.055;
  const cw = (w * 0.995 - rail) / cols;
  const rh = (h - rail) / rows;
  return (
    <group>
      <mesh position={[cx, h / 2, z]} castShadow receiveShadow>
        <boxGeometry args={[w * 0.995, h, 0.04]} />
        <meshStandardMaterial {...STEEL_MAT} />
      </mesh>
      {Array.from({ length: rows * cols }, (_, i) => {
        const c = i % cols, r = Math.floor(i / cols);
        return (
          <mesh key={i} position={[cx - (w * 0.995) / 2 + rail / 2 + cw * (c + 0.5), rail / 2 + rh * (r + 0.5), z + face * 0.012]}>
            <boxGeometry args={[cw - rail, rh - rail, 0.03]} />
            <meshStandardMaterial color="#dfe6e6" roughness={0.3} metalness={0.05} emissive="#ffd9a0" emissiveIntensity={glow * 0.9} />
          </mesh>
        );
      })}
    </group>
  );
}

/** One closed, glazed door leaf (a French door or a back door), centred on `x`. */
function GlazedLeaf({ x, w, h, outSide, steel = false, bars = steel }: { x: number; w: number; h: number; outSide: 1 | -1; steel?: boolean; bars?: boolean }) {
  const stile = steel ? 0.05 : 0.075;
  const top = steel ? 0.05 : 0.09;
  const bottom = steel ? 0.1 : 0.2;
  const d = 0.045;
  const glassH = h - top - bottom;
  const glassY = bottom + glassH / 2;
  const bar = (key: string, px: number, py: number, bw: number, bh: number) => (
    <mesh key={key} position={[px, py, 0]} castShadow>
      <boxGeometry args={[bw, bh, d]} />
      {steel ? <meshStandardMaterial {...STEEL_MAT} /> : <meshStandardMaterial color={TRIM} roughness={0.55} />}
    </mesh>
  );
  return (
    <group position={[x, 0, 0]}>
      {bars && <GlazingBars x={0} y={glassY} w={w - stile * 2} h={glassH} cols={2} rows={Math.max(2, Math.round(glassH / 0.5))} depth={d * 0.8} />}
      {bar('l', -w / 2 + stile / 2, h / 2, stile, h * 0.995)}
      {bar('r', w / 2 - stile / 2, h / 2, stile, h * 0.995)}
      {bar('t', 0, h - top / 2, w - stile * 2, top)}
      {bar('b', 0, bottom / 2, w - stile * 2, bottom)}
      <mesh position={[0, glassY, 0]}>
        <boxGeometry args={[w - stile * 2, glassH, 0.012]} />
        <meshStandardMaterial color="#bfe3f2" transparent opacity={0.3} roughness={0.05} metalness={0.1} />
      </mesh>
      <OutsideGlass x={0} y={glassY} z={outSide * 0.009} w={w - stile * 2} h={glassH} outSide={outSide} />
    </group>
  );
}

/** A garage door or shutter going up under its head. */
const rollUp = (g: THREE.Group, open: number) => { g.scale.y = 1 - 0.93 * open; };

function OpeningMesh({ opening: o, thickness, len, outSide, exterior = false }: { opening: Opening; thickness: number; len: number; outSide: 1 | -1; exterior?: boolean }) {
  const { transmission } = useContext(ReflectionsContext);
  const slid = useWalkDoors((s) => s.moved[o.id] != null); // a garden slider is drawn half open; opened by hand it goes all the way
  const centreCm = o.offset * len; // offset is a 0..1 fraction along the wall
  const cx = centreCm * M;
  const w = o.width * M;
  const h = o.height * M;
  const sill = o.sill * M;

  // A bay's glazing lives in its own three walls (lib/bayWindow.ts); the host
  // wall only has the gap.
  if (isBay(o)) return null;
  const frontDoor = o.type === 'door' && o.style ? FRONT_DOOR_MODELS[o.style] : undefined;
  if (frontDoor) return <FrontDoor id={o.id} file={frontDoor} cx={cx} w={w} h={h} outSide={outSide} flipHinge={o.flipHinge} flipSwing={o.flipSwing} />;
  // A door in an outside wall is a back door: shut, and half glazed. Drawn the
  // indoor way it was a bare slab standing open to the garden.
  if (o.type === 'door' && exterior && (!o.style || o.style === 'single')) {
    return <FrontDoor id={o.id} file="front_glazed" cx={cx} w={w} h={h} outSide={outSide} flipHinge={o.flipHinge} flipSwing={o.flipSwing} />;
  }

  // Both dark frames share the slim sections; only `black` carries glazing bars.
  const steel = o.frame === 'black' || o.frame === 'slim';
  const bars = o.frame === 'black';
  if (o.type === 'door') {
    const leftX = (centreCm - o.width / 2) * M;
    const rightX = (centreCm + o.width / 2) * M;
    // Steel frames belong to the glazed doors; a timber door keeps its casing.
    const steelDoor = steel && (o.style === 'sliding' || (o.style === 'double' && exterior));
    const casing = steelDoor ? STEEL_MAT : { color: '#e6e8ea', roughness: 0.8 };
    const jambs = (
      <>
        <mesh position={[leftX, h / 2, 0]} castShadow>
          <boxGeometry args={[0.04, h, thickness * 1.05]} />
          <meshStandardMaterial {...casing} />
        </mesh>
        <mesh position={[rightX, h / 2, 0]} castShadow>
          <boxGeometry args={[0.04, h, thickness * 1.05]} />
          <meshStandardMaterial {...casing} />
        </mesh>
      </>
    );

    if (o.style === 'passage' || o.style === 'arch') {
      // Doorless opening: cased jambs only; archways get rounded top corners.
      const r = Math.min(w * 0.3, 0.45);
      const td = thickness * 0.95;
      return (
        <group>
          {jambs}
          {o.style === 'arch' &&
            [
              { x: leftX, sx: r },
              { x: rightX, sx: -r },
            ].map((f, i) => (
              <mesh key={i} geometry={ARCH_FILLET_GEO} position={[f.x, h, -td / 2]} scale={[f.sx, r, td]} castShadow>
                <meshStandardMaterial color="#e6e8ea" roughness={0.8} side={THREE.DoubleSide} />
              </mesh>
            ))}
        </group>
      );
    }

    if (o.style === 'pocket') {
      // Leaf peeking out of the wall cavity + overhead track.
      const lw = w * 0.35;
      return (
        <group>
          {jambs}
          <mesh position={[cx, h + 0.02, 0]} castShadow>
            <boxGeometry args={[w, 0.04, thickness * 0.5]} />
            <meshStandardMaterial color="#c9cdd2" roughness={0.6} metalness={0.2} />
          </mesh>
          <group position={[o.flipHinge ? rightX : leftX, 0, 0]}>
            <DoorPart id={o.id} rest={1} pose={(g, open) => { g.scale.x = open + (1 - open) * (w / lw); }}>
              <mesh position={[(o.flipHinge ? -lw : lw) / 2, h / 2, 0]} castShadow>
                <boxGeometry args={[lw, h * 0.97, 0.035]} />
                <meshStandardMaterial color="#b9a58c" roughness={0.6} />
              </mesh>
            </DoorPart>
          </group>
        </group>
      );
    }

    if (o.style === 'garage' || o.style === 'shutter') {
      // Overhead doors, shown shut: a sectional garage door (four panels with
      // shallow grooves) or a slatted rolling shutter with its coil box at the
      // head. Set to the outdoor face when the wall has one.
      const garage = o.style === 'garage';
      const z = exterior ? outSide * (thickness / 2 - 0.035) : 0;
      const face = exterior ? outSide : 1;
      const curtainH = garage ? h : h - 0.18;
      const rows = garage ? 4 : Math.max(8, Math.round(curtainH / 0.1));
      if (garage && steel) {
        return (
          <group>
            {jambs}
            <group position={[0, curtainH, 0]}>
              <DoorPart id={o.id} rest={0} pose={rollUp}>
                <group position={[0, -curtainH, 0]}><GlazedGarageDoor cx={cx} w={w} h={curtainH} z={z} face={face} /></group>
              </DoorPart>
            </group>
          </group>
        );
      }
      return (
        <group>
          {jambs}
          <group position={[0, curtainH, 0]}>
          <DoorPart id={o.id} rest={0} pose={rollUp}>
          <group position={[0, -curtainH, 0]}>
          <mesh position={[cx, curtainH / 2, z]} castShadow receiveShadow>
            <boxGeometry args={[w * 0.995, curtainH, 0.04]} />
            <meshStandardMaterial color={garage ? '#e9e9e6' : '#b9bec4'} roughness={garage ? 0.55 : 0.4} metalness={garage ? 0.1 : 0.6} />
          </mesh>
          {Array.from({ length: rows - 1 }, (_, i) => (
            <mesh key={i} position={[cx, ((i + 1) * curtainH) / rows, z + face * 0.021]}>
              <boxGeometry args={[w * 0.99, garage ? 0.012 : 0.006, 0.004]} />
              <meshStandardMaterial color={garage ? '#c9cac7' : '#8f959c'} roughness={0.6} />
            </mesh>
          ))}
          </group>
          </DoorPart>
          </group>
          {!garage && (
            <mesh position={[cx, h - 0.09, z]} castShadow>
              <boxGeometry args={[w, 0.18, 0.2]} />
              <meshStandardMaterial color="#9aa0a6" roughness={0.45} metalness={0.5} />
            </mesh>
          )}
        </group>
      );
    }

    if (o.style === 'bifold') {
      // Two half-leaves folded into a V.
      const seg = w / 2;
      const fold = 0.85;
      return (
        <group>
          {jambs}
          <group position={[leftX, 0, 0]}>
            <DoorPart id={o.id} rest={1} pose={(g, open) => { g.rotation.y = -fold * open; g.scale.x = 1.04 - 0.04 * open; }}>
              <mesh position={[(seg * 0.96) / 2, h / 2, 0]} castShadow>
                <boxGeometry args={[seg * 0.96, h * 0.98, 0.035]} />
                <meshStandardMaterial color="#a9744f" roughness={0.6} />
              </mesh>
            </DoorPart>
          </group>
          <group position={[rightX, 0, 0]}>
            <DoorPart id={o.id} rest={1} pose={(g, open) => { g.rotation.y = Math.PI + fold * open; g.scale.x = 1.04 - 0.04 * open; }}>
              <mesh position={[(seg * 0.96) / 2, h / 2, 0]} castShadow>
                <boxGeometry args={[seg * 0.96, h * 0.98, 0.035]} />
                <meshStandardMaterial color="#96613f" roughness={0.6} />
              </mesh>
            </DoorPart>
          </group>
        </group>
      );
    }

    if (o.style === 'sliding') {
      // Two glazed leaves in a track, one slid open.
      //
      // The previous version drew a SOLID panel and then a smaller glass box
      // inside it, so the opaque panel hid the glazing completely and the door
      // read as a flat grey slab. A real slider is a slim frame around a pane,
      // so build the frame as four bars and let the glass be the whole leaf.
      const pw = w * 0.55;
      const ph = h * 0.98;
      const bar = Math.min(0.05, pw * 0.07); // stile/rail thickness
      const dz = thickness * 0.16;           // track offset per leaf
      const frameMat = steel
        ? <meshStandardMaterial {...STEEL_MAT} />
        : <meshStandardMaterial color="#8d949b" roughness={0.35} metalness={0.75} />;
      const track = steel ? STEEL : '#7d848b';
      const leaf = (i: number) => {
        const z = (i === 0 ? -1 : 1) * dz;
        const half = pw / 2;
        return (
          <DoorPart key={i} id={o.id} rest={1} pose={(g, open) => { g.position.set(cx + (i === 0 ? -w * 0.22 : w * (0.22 - open * (slid ? 0.42 : 0.12))), 0, z); }}>
            {/* glazing — the leaf itself, not a panel with a hole in it */}
            <mesh position={[0, ph / 2, 0]}>
              <boxGeometry args={[pw - bar * 2, ph - bar * 2, 0.012]} />
              {/* Even one transmissive pane makes Three render the entire
                  opaque scene again. On phones the sky sheen below and a
                  transparent pane give the glass its tint without that pass. */}
              {transmission ? (
                <meshPhysicalMaterial color="#dff1f8" transparent opacity={0.28} roughness={0.04} transmission={0.9} thickness={0.01} />
              ) : (
                <meshStandardMaterial color="#c0dfec" transparent opacity={0.16} roughness={0.14} depthWrite={false} />
              )}
            </mesh>
            {exterior && <GlassSheenPlane x={0} y={ph / 2} z={outSide * 0.008} w={pw - bar * 2} h={ph - bar * 2} outSide={outSide} />}
            {bars && <GlazingBars x={0} y={ph / 2} w={pw - bar * 2} h={ph - bar * 2} cols={2} rows={Math.max(2, Math.round(ph / 0.52))} depth={0.03} />}
            {/* stiles */}
            <mesh position={[-half + bar / 2, ph / 2, 0]} castShadow>
              <boxGeometry args={[bar, ph, 0.045]} />{frameMat}
            </mesh>
            <mesh position={[half - bar / 2, ph / 2, 0]} castShadow>
              <boxGeometry args={[bar, ph, 0.045]} />{frameMat}
            </mesh>
            {/* rails */}
            <mesh position={[0, bar / 2, 0]} castShadow>
              <boxGeometry args={[pw, bar, 0.045]} />{frameMat}
            </mesh>
            <mesh position={[0, ph - bar / 2, 0]} castShadow>
              <boxGeometry args={[pw, bar, 0.045]} />{frameMat}
            </mesh>
            {/* pull handle on the leading stile — the detail that reads as a
                slider rather than a fixed pane */}
            <mesh position={[(i === 0 ? half - bar : -half + bar), h * 0.45, 0.035]} castShadow>
              <boxGeometry args={[0.025, h * 0.16, 0.025]} />
              <meshStandardMaterial color="#3f4348" roughness={0.35} metalness={0.8} />
            </mesh>
          </DoorPart>
        );
      };
      return (
        <group>
          {jambs}
          {/* head track + sill track, so the leaves read as running in something */}
          <mesh position={[cx, ph + bar * 0.4, 0]} castShadow>
            <boxGeometry args={[w, bar * 0.8, thickness * 0.6]} />
            <meshStandardMaterial color={track} roughness={0.4} metalness={0.7} />
          </mesh>
          <mesh position={[cx, 0.012, 0]} receiveShadow>
            <boxGeometry args={[w, 0.024, thickness * 0.6]} />
            <meshStandardMaterial color={track} roughness={0.5} metalness={0.6} />
          </mesh>
          {[0, 1].map(leaf)}
        </group>
      );
    }

    if (o.style === 'double' && exterior) {
      // French doors to the garden: two glazed leaves, shut.
      const leaf = (w - 0.05) / 2;
      return (
        <group>
          {jambs}
          <mesh position={[cx, h + 0.02, 0]} castShadow>
            <boxGeometry args={[w + 0.04, 0.04, thickness * 1.05]} />
            <meshStandardMaterial {...casing} />
          </mesh>
          {([-1, 1] as const).map((side) => (
            <group key={side} position={[cx + side * (leaf + 0.003), 0, 0]}>
              <DoorPart id={o.id} rest={0} pose={(g, open) => { g.rotation.y = side * (o.flipSwing ? 1 : -1) * 1.45 * open; }}>
                <GlazedLeaf x={-side * leaf / 2} w={leaf} h={h} outSide={outSide} steel={steel} bars={bars} />
              </DoorPart>
            </group>
          ))}
        </group>
      );
    }

    if (o.style === 'double') {
      // Two half-width leaves, hinged at each jamb, both swung open.
      const leafLen = (w / 2) * 0.94;
      const swing = o.flipSwing ? 1 : -1; // unflipped opens to -Z, as the 2D symbol does
      return (
        <group>
          {jambs}
          <group position={[leftX, 0, 0]}>
            <DoorPart id={o.id} rest={1} pose={(g, open) => { g.rotation.y = (-Math.PI / 2.6) * swing * open; g.scale.x = 1.06 - 0.06 * open; }}>
              <mesh position={[leafLen / 2, h / 2, 0]} castShadow>
                <boxGeometry args={[leafLen, h * 0.99, 0.04]} />
                <meshStandardMaterial color="#a9744f" roughness={0.6} />
              </mesh>
              <DoorFace w={leafLen} h={h} />
            </DoorPart>
          </group>
          {/* right leaf: local +x points at the centre when closed (yaw PI),
              then swings open by the same angle in the opposite sense */}
          <group position={[rightX, 0, 0]}>
            <DoorPart id={o.id} rest={1} pose={(g, open) => { g.rotation.y = Math.PI + (Math.PI / 2.6) * swing * open; g.scale.x = 1.06 - 0.06 * open; }}>
              <mesh position={[leafLen / 2, h / 2, 0]} castShadow>
                <boxGeometry args={[leafLen, h * 0.99, 0.04]} />
                <meshStandardMaterial color="#a9744f" roughness={0.6} />
              </mesh>
              <DoorFace w={leafLen} h={h} />
            </DoorPart>
          </group>
        </group>
      );
    }

    const leafLen = w * 0.94;
    const hingeLeft = !o.flipHinge;
    const hingeX = hingeLeft ? leftX : rightX;
    const swing = o.flipSwing ? 1 : -1; // unflipped opens to -Z, as the 2D symbol does
    const openYaw = (hingeLeft ? -1 : 1) * swing * (Math.PI / 2.6);
    return (
      <group>
        {jambs}
        {/* swung-open leaf, hinged at one jamb */}
        <group position={[hingeX, 0, 0]}>
          <DoorPart id={o.id} rest={1} pose={(g, open) => { g.rotation.y = (hingeLeft ? 0 : Math.PI) + openYaw * open; g.scale.x = 1.04 - 0.04 * open; }}>
            <mesh position={[leafLen / 2, h / 2, 0]} castShadow>
              <boxGeometry args={[leafLen, h * 0.99, 0.04]} />
              <meshStandardMaterial color="#a9744f" roughness={0.6} />
            </mesh>
            <DoorFace w={leafLen} h={h} />
          </DoorPart>
        </group>
      </group>
    );
  }

  // window: frame ring + glazing (flat pane, sliding sashes, or open casement)
  const fr = steel ? 0.04 : 0.05; // frame section (m)
  const td = thickness * 0.6;
  const plain = o.style !== 'sliding' && o.style !== 'casement' && o.style !== 'french';
  // Lights no wider than a real casement, and a transom on a tall window.
  // Slim aluminium carries wide panes; timber and steel keep casement widths.
  const lights = (exterior || steel) && plain ? Math.max(1, Math.round(w / (steel && !bars ? 1.3 : 0.68))) : 1;
  // A steel window is divided by its glazing bars instead of a transom.
  const transom = !steel && exterior && plain && h >= 1.15;
  const fm = steel ? STEEL_MAT : { color: TRIM, roughness: 0.7 };
  const barRows = Math.max(2, Math.round(h / 0.42));
  return (
    <group>
      {/* A casement stands open, so it has no backing pane by day; from dusk it
          gets the same glowing pane as every other window. */}
      {exterior && (
        <OutsideGlass x={cx} y={sill + h / 2} z={outSide * (td * 0.25 + 0.004)} w={w} h={h} outSide={outSide} nightOnly={o.style === 'casement'} />
      )}
      {/* A slim aluminium window sits in the wall with no stone head or sill. */}
      {exterior && (bars || !steel) && <WindowDressing cx={cx} sill={sill} w={w} h={h} thickness={thickness} outSide={outSide} />}
      {Array.from({ length: lights - 1 }, (_, i) => (
        <mesh key={`mullion-${i}`} position={[cx - w / 2 + ((i + 1) * w) / lights, sill + h / 2, 0]} castShadow>
          <boxGeometry args={[0.04, h, td * 0.9]} />
          <meshStandardMaterial {...fm} />
        </mesh>
      ))}
      {bars && plain && Array.from({ length: lights }, (_, i) => (
        <GlazingBars key={`bars-${i}`} x={cx - w / 2 + ((i + 0.5) * w) / lights} y={sill + h / 2} w={w / lights} h={h} cols={w / lights > 0.5 ? 2 : 1} rows={barRows} depth={td * 0.7} />
      ))}
      {bars && o.style === 'french' && <GlazingBars x={cx} y={sill + h / 2} w={w} h={h} cols={1} rows={Math.max(2, Math.round(h / 0.52))} depth={td * 0.7} />}
      {transom && (
        <mesh position={[cx, sill + h * 0.72, 0]} castShadow>
          <boxGeometry args={[w, 0.04, td * 0.9]} />
          <meshStandardMaterial {...fm} />
        </mesh>
      )}
      {o.style !== 'sliding' && o.style !== 'casement' && (
        <mesh position={[cx, sill + h / 2, 0]}>
          <boxGeometry args={[w, h, td * 0.5]} />
          <meshStandardMaterial color="#bfe3f2" transparent opacity={0.35} roughness={0.05} metalness={0.1} />
        </mesh>
      )}
      {o.style === 'sliding' &&
        [0, 1].map((i) => (
          <group key={i}>
            <mesh position={[cx + (i === 0 ? -w * 0.24 : w * 0.24), sill + h / 2, (i === 0 ? -1 : 1) * thickness * 0.16]} castShadow>
              <boxGeometry args={[w * 0.55, h * 0.94, 0.03]} />
              {steel ? <meshStandardMaterial {...STEEL_MAT} /> : <meshStandardMaterial color="#dfe3e6" roughness={0.5} metalness={0.1} />}
            </mesh>
            <mesh position={[cx + (i === 0 ? -w * 0.24 : w * 0.24), sill + h / 2, (i === 0 ? -1 : 1) * thickness * 0.16]}>
              <boxGeometry args={[w * 0.47, h * 0.82, 0.02]} />
              <meshStandardMaterial color="#bfe3f2" transparent opacity={0.35} roughness={0.05} metalness={0.1} />
            </mesh>
          </group>
        ))}
      {o.style === 'casement' && (
        // Sash hinged at the left jamb, swung open.
        <group position={[cx - w / 2, 0, 0]} rotation={[0, -0.5, 0]}>
          <mesh position={[(w * 0.96) / 2, sill + h / 2, 0]} castShadow>
            <boxGeometry args={[w * 0.96, h * 0.94, 0.03]} />
            <meshStandardMaterial color="#bfe3f2" transparent opacity={0.45} roughness={0.1} metalness={0.1} />
          </mesh>
        </group>
      )}
      {/* frame: top, bottom, left, right */}
      <mesh position={[cx, sill + h, 0]} castShadow>
        <boxGeometry args={[w + fr, fr, td]} />
        <meshStandardMaterial {...fm} />
      </mesh>
      <mesh position={[cx, sill, 0]} castShadow>
        <boxGeometry args={[w + fr, fr, td]} />
        <meshStandardMaterial {...fm} />
      </mesh>
      <mesh position={[cx - w / 2, sill + h / 2, 0]} castShadow>
        <boxGeometry args={[fr, h, td]} />
        <meshStandardMaterial {...fm} />
      </mesh>
      <mesh position={[cx + w / 2, sill + h / 2, 0]} castShadow>
        <boxGeometry args={[fr, h, td]} />
        <meshStandardMaterial {...fm} />
      </mesh>
      {/* French window: vertical mullions splitting the glazing into panes */}
      {o.style === 'french' &&
        [-w / 6, w / 6].map((mx, i) => (
          <mesh key={i} position={[cx + mx, sill + h / 2, 0]} castShadow>
            <boxGeometry args={[fr * 0.7, h, td * 0.9]} />
            <meshStandardMaterial {...fm} />
          </mesh>
        ))}
    </group>
  );
}

/** The flat lead-grey roof over a bay window. `top` is its upper face (m). */
function BayCap({ points, top }: { points: Point[]; top: number }) {
  const geometry = useMemo(() => {
    // Oversail the bay walls a little, as a real cap does.
    const [a0, a1, b1, b0] = points;
    const al = Math.hypot(b0.x - a0.x, b0.y - a0.y) || 1;
    const ol = Math.hypot(a1.x - a0.x, a1.y - a0.y) || 1;
    const u = { x: ((b0.x - a0.x) / al) * 9, y: ((b0.y - a0.y) / al) * 9 };
    const n = { x: ((a1.x - a0.x) / ol) * 9, y: ((a1.y - a0.y) / ol) * 9 };
    const wide: Point[] = [
      { x: a0.x - u.x, y: a0.y - u.y },
      { x: a1.x - u.x + n.x, y: a1.y - u.y + n.y },
      { x: b1.x + u.x + n.x, y: b1.y + u.y + n.y },
      { x: b0.x + u.x, y: b0.y + u.y },
    ];
    return new THREE.ExtrudeGeometry(roomShape({ points: wide } as Room), { depth: 0.07, bevelEnabled: false });
  }, [points]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry} rotation={[Math.PI / 2, 0, 0]} position={[0, top, 0]} castShadow receiveShadow>
      <meshStandardMaterial color="#5b6067" roughness={0.55} metalness={0.25} />
    </mesh>
  );
}

/** A flat roof over a room of a lower storey that has no room above it (a
 * single-storey wing): without one the wing stands open to the sky. */
function WingRoof({ room, top }: { room: Room; top: number }) {
  const geometry = useMemo(() => {
    // Oversail the walls by pushing each corner out from the room's centre.
    const cx = room.points.reduce((sum, p) => sum + p.x, 0) / room.points.length;
    const cy = room.points.reduce((sum, p) => sum + p.y, 0) / room.points.length;
    const wide = room.points.map((p) => ({ x: p.x + Math.sign(p.x - cx) * 22, y: p.y + Math.sign(p.y - cy) * 22 }));
    return new THREE.ExtrudeGeometry(roomShape({ points: wide } as Room), { depth: 0.12, bevelEnabled: false });
  }, [room.points]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry} rotation={[Math.PI / 2, 0, 0]} position={[0, top, 0]} castShadow receiveShadow>
      <meshStandardMaterial color="#5b6067" roughness={0.6} metalness={0.15} />
    </mesh>
  );
}

/** A flat roof slab over one room: a covered balcony, porch or entrance.
 * `top` is its upper face and `depth` its thickness (m). It reaches
 * CANOPY_OVERHANG_CM past the room, and each of `stairs` that comes up into it
 * is cut out of it (canopyOutline, lib/stairCut.ts): a hole when the stair is
 * wholly under it, a notch when it crosses the edge, no slab at all when the
 * stair covers it. */
function CanopyRoof({ room, stairs, top, depth, color = '#e9e6df', boarded = false }: { room: Room; stairs: FurnitureItem[]; top: number; depth: number; color?: string; boarded?: boolean }) {
  const built = useMemo(() => {
    const ring = <T extends THREE.Path>(path: T, points: Point[]): T => {
      points.forEach((p, i) => {
        if (i === 0) path.moveTo(p.x * M, p.y * M);
        else path.lineTo(p.x * M, p.y * M);
      });
      path.closePath();
      return path;
    };
    const shapes = canopyOutline(room, stairs).map(({ outer, holes }) => {
      const shape = ring(new THREE.Shape(), outer);
      shape.holes = holes.map((hole) => ring(new THREE.Path(), hole));
      return shape;
    });
    if (!shapes.length) return null;
    return {
      slab: new THREE.ExtrudeGeometry(shapes, { depth, bevelEnabled: false }),
      // The lining under it: the same outline, flat, its UVs in plan metres.
      under: boarded ? new THREE.ShapeGeometry(shapes) : null,
    };
  }, [room.points, stairs, depth, boarded]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => {
    built?.slab.dispose();
    built?.under?.dispose();
  }, [built]);
  const boards = useMemo(() => (boarded ? soffitTexture() : null), [boarded]);
  if (!built) return null;
  return (
    <>
      <mesh geometry={built.slab} rotation={[Math.PI / 2, 0, 0]} position={[0, top, 0]} castShadow receiveShadow>
        <meshStandardMaterial color={color} roughness={0.8} metalness={0} />
      </mesh>
      {built.under && (
        <mesh geometry={built.under} rotation={[Math.PI / 2, 0, 0]} position={[0, top - depth - 0.004, 0]} receiveShadow>
          <meshStandardMaterial map={boards} roughness={0.8} side={THREE.DoubleSide} />
        </mesh>
      )}
    </>
  );
}

// SLAB_T: structural slab thickness between storeys (m), from lib/stairCut.ts.

/** Dollhouse: a user shape whose top is above this (cm) is drawn see-through. */
const DOLLHOUSE_GHOST_CM = 200;

/** Shared shape builder: a room polygon as THREE.Shapes in plan meters, with
 *  the stairs of the storey below cut out of it (a hole, or a notch where a
 *  stair crosses the room's edge: roomOutlineCut, lib/stairCut.ts, the rule
 *  the stair clip and the IFC export share). Usually one shape. */
function roomShape(room: Room, stairsBelow: FurnitureItem[] = []): THREE.Shape[] {
  const ring = (pts: Point[]) => pts.map((p) => new THREE.Vector2(p.x * M, p.y * M));
  const parts = stairsBelow.length ? roomOutlineCut(room, stairsBelow) : [{ outer: room.points, holes: [] as Point[][] }];
  return parts.map(({ outer, holes }) => {
    const shape = new THREE.Shape(ring(outer));
    shape.holes = holes.map((h) => new THREE.Path(ring(h)));
    return shape;
  });
}

/**
 * Structural slab rendered under an upper storey (its downside is the ceiling
 * of the storey below) — without it, stacked floors float and you see clean
 * through between storeys.
 */
function SlabMesh({ room, stairsBelow, shade }: { room: Room; stairsBelow: FurnitureItem[]; /** The storey below's: this slab is its ceiling. */ shade: RoomShade | null }) {
  const geometry = useMemo(() => {
    const geo = new THREE.ExtrudeGeometry(roomShape(room, stairsBelow), { depth: SLAB_T, bevelEnabled: false });
    return geo;
  }, [room.points, stairsBelow]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <mesh geometry={geometry} rotation={[Math.PI / 2, 0, 0]} position={[0, 0, 0]} castShadow receiveShadow>
      <meshStandardMaterial color="#ded9cf" roughness={0.9} metalness={0} {...shade?.props} />
    </mesh>
  );
}

/** When the ceiling last explained itself, so a few quick taps show one note. */
let ceilingNoteAt = 0;

/**
 * A tap on the closed top of the house. People who did not switch Dollhouse
 * off on purpose (adding a roof does it for them) see a slab they never drew
 * and cannot select or delete. Say what it is and offer the way back in.
 */
function explainCeiling() {
  const now = Date.now();
  if (now - ceilingNoteAt < 4000) return;
  ceilingNoteAt = now;
  toast.action(translate('This is the ceiling. Turn Dollhouse on to look inside.'), {
    label: translate('Turn on'),
    onClick: () => useDesign.getState().setDollhouse(true),
  });
}

/** Keeps the sun out of a room with no roof over it: only its shadow is seen. It
 *  lies just over the ceiling: any lower, and a line of sun gets in along the
 *  top of the walls. The ceiling takes no shadows itself, or it would lie in
 *  this one seen from above; from below the sun never reaches it. */
const UNSEEN = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide });
const CASTS = tierCaps(activeTier()).shadows;

/** Flat ceiling over a room at the given height (m), shown when not in dollhouse. */
function CeilingMesh({ room, height, interactive }: { room: Room; height: number; interactive: boolean }) {
  // The path tracer has no unseen materials (and no room shade): it gets the ceiling alone.
  const casts = !!useContext(RoomShadeContext) && CASTS;
  const shade = useRoomShadeProps();
  const geometry = useMemo(() => new THREE.ShapeGeometry(roomShape(room)), [room.points]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
    {casts && <mesh name="ceiling-shadow" geometry={geometry} material={UNSEEN} rotation={[Math.PI / 2, 0, 0]} position={[0, height + 0.05, 0]} castShadow raycast={() => null} />}
    <mesh
      geometry={geometry}
      rotation={[Math.PI / 2, 0, 0]}
      position={[0, height, 0]}
      onClick={interactive ? (e) => {
        if (e.delta > 4) return; // the end of an orbit drag, not a tap
        // Seen from inside the room it is just the ceiling overhead, and while
        // drawing or placing, the tap belongs to the floor underneath.
        if (e.ray.direction.y >= 0) return;
        const st = useDesign.getState();
        if (st.walkMode || st.tool !== 'select' || st.pendingFurnitureType) return;
        // Otherwise the tap went on through and selected a floor nobody can see.
        e.stopPropagation();
        explainCeiling();
      } : undefined}
    >
      <meshStandardMaterial color="#f4f1ea" roughness={0.95} metalness={0} side={THREE.DoubleSide} {...shade} />
    </mesh>
    </>
  );
}

/**
 * The building's roof, generated from the wall outline rather than drawn.
 *
 * Lives on the top storey and is hidden in dollhouse mode for the same reason
 * the ceiling is: you have to be able to look in from above.
 */
/**
 * The roof slab, split into what is roofing and what is joinery. Only the faces
 * that look at the sky carry the covering; the edges of the slab are fascia and
 * bargeboards and its underside is the soffit, and on a real house those are
 * painted boards. Drawn all in tiles, the roof read as one thick slab of clay.
 */
function splitRoof(source: THREE.BufferGeometry): { top: THREE.BufferGeometry; trim: THREE.BufferGeometry } {
  const geo = source.index ? source.toNonIndexed() : source;
  const pos = geo.getAttribute('position');
  const uv = geo.getAttribute('uv');
  const out = { top: { p: [] as number[], u: [] as number[] }, trim: { p: [] as number[], u: [] as number[] } };
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  // The slab is drawn double-sided, so its triangles wind whichever way they
  // were written and a face normal cannot say "up". Position can: of the faces
  // that are not edges, the covering is whichever has no other face above it.
  type Flat = { ax: number; ay: number; az: number; bx: number; by: number; bz: number; cx: number; cy: number; cz: number; mx: number; my: number; mz: number };
  const flats = new Map<number, Flat>();
  for (let i = 0; i + 2 < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    n.subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize();
    if (Math.abs(n.y) <= 0.25) continue; // an edge: fascia or bargeboard
    flats.set(i, {
      ax: a.x, ay: a.y, az: a.z, bx: b.x, by: b.y, bz: b.z, cx: c.x, cy: c.y, cz: c.z,
      mx: (a.x + b.x + c.x) / 3, my: (a.y + b.y + c.y) / 3, mz: (a.z + b.z + c.z) / 3,
    });
  }
  /** Height of triangle `f` over plan point (x, z), or null when it is not over it. */
  const heightAt = (f: Flat, x: number, z: number): number | null => {
    const det = (f.bz - f.cz) * (f.ax - f.cx) + (f.cx - f.bx) * (f.az - f.cz);
    if (Math.abs(det) < 1e-9) return null;
    const l1 = ((f.bz - f.cz) * (x - f.cx) + (f.cx - f.bx) * (z - f.cz)) / det;
    const l2 = ((f.cz - f.az) * (x - f.cx) + (f.ax - f.cx) * (z - f.cz)) / det;
    const l3 = 1 - l1 - l2;
    if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) return null;
    return l1 * f.ay + l2 * f.by + l3 * f.cy;
  };
  const all = [...flats.values()];
  for (let i = 0; i + 2 < pos.count; i += 3) {
    const f = flats.get(i);
    const covered = !f || all.some((g) => {
      if (g === f) return false;
      const y = heightAt(g, f.mx, f.mz);
      return y !== null && y > f.my + 1e-4;
    });
    const into = covered ? out.trim : out.top;
    for (let k = 0; k < 3; k++) {
      into.p.push(pos.getX(i + k), pos.getY(i + k), pos.getZ(i + k));
      if (uv) into.u.push(uv.getX(i + k), uv.getY(i + k));
    }
  }
  if (geo !== source) geo.dispose();
  const make = (part: { p: number[]; u: number[] }) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(part.p, 3));
    if (part.u.length) g.setAttribute('uv', new THREE.Float32BufferAttribute(part.u, 2));
    g.computeVertexNormals();
    return g;
  };
  return { top: make(out.top), trim: make(out.trim) };
}

/** Cedar boards for the underside of the eaves, one metre to the image. */
function soffitTexture(): THREE.Texture {
  const t = customTexture(materialUrl('cedar_cladding'));
  t.repeat.set(1, 1);
  return t;
}

/**
 * The trim, split again: the boards that stand on edge (fascia, bargeboards)
 * and the ones you look up at from under the eaves (the soffit). The soffit
 * gets plan-metre UVs so boards laid on it come out at their real width.
 */
function splitSoffit(source: THREE.BufferGeometry): { fascia: THREE.BufferGeometry; soffit: THREE.BufferGeometry } {
  const geo = source.index ? source.toNonIndexed() : source;
  const pos = geo.getAttribute('position');
  const fascia: number[] = [], soffit: number[] = [], uv: number[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), e = new THREE.Vector3();
  for (let i = 0; i + 2 < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    n.subVectors(b, a).cross(e.subVectors(c, a)).normalize();
    const under = Math.abs(n.y) > 0.25;
    for (const v of [a, b, c]) {
      (under ? soffit : fascia).push(v.x, v.y, v.z);
      if (under) uv.push(v.x, v.z);
    }
  }
  if (geo !== source) geo.dispose();
  const f = new THREE.BufferGeometry();
  f.setAttribute('position', new THREE.Float32BufferAttribute(fascia, 3));
  f.computeVertexNormals();
  const u = new THREE.BufferGeometry();
  u.setAttribute('position', new THREE.Float32BufferAttribute(soffit, 3));
  u.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  u.computeVertexNormals();
  return { fascia: f, soffit: u };
}

/** A roof window: a frame set into the covering with dark glass in it. */
function RoofWindow({ light, lift = 0 }: { light: RoofLight; lift?: number }) {
  const quaternion = useMemo(() => {
    const x = light.along.clone();
    const y = light.up.clone();
    let z = new THREE.Vector3().crossVectors(x, y).normalize();
    // The glass looks at the sky whichever way round the slope was described.
    if (z.y < 0) {
      x.negate();
      z = new THREE.Vector3().crossVectors(x, y).normalize();
    }
    return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  }, [light]);
  return (
    <group position={light.position} quaternion={quaternion}>
      {/* Among modelled tiles the window stands on an upstand that clears them,
          as a roof window's flashing kit does; set flush it would be buried. */}
      {lift > 0 && (
        <mesh position={[0, 0, lift / 2]} castShadow receiveShadow>
          <boxGeometry args={[0.94, 1.34, lift]} />
          <meshStandardMaterial color="#5b6067" roughness={0.6} metalness={0.3} />
        </mesh>
      )}
      <group position={[0, 0, lift]}>
      {/* flashing, frame, glass: each a little prouder of the tiles than the last */}
      <mesh position={[0, 0, 0.012]} receiveShadow>
        <boxGeometry args={[0.94, 1.34, 0.024]} />
        <meshStandardMaterial color="#5b6067" roughness={0.6} metalness={0.3} />
      </mesh>
      <mesh position={[0, 0, 0.04]} castShadow>
        <boxGeometry args={[0.78, 1.18, 0.07]} />
        <meshStandardMaterial color="#3a3f45" roughness={0.5} metalness={0.2} />
      </mesh>
      <mesh position={[0, 0, 0.077]}>
        <planeGeometry args={[0.62, 1.02]} />
        <meshStandardMaterial color="#1f2a33" roughness={0.07} metalness={0.6} envMapIntensity={1.6} />
      </mesh>
      </group>
    </group>
  );
}

/** A fired clay tile after a few summers: the picked colour, dusted with lime.
 *  The stronger the colour the more it fades; a grey or black tile stays put. */
const weathered = (color: string) => {
  const c = new THREE.Color(color);
  const { s } = c.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
  return `#${c.lerp(new THREE.Color('#b9a58f'), 0.3 * Math.max(0, Math.min(1, (s - 0.12) / 0.3))).getHexString()}`;
};

/** The colour the roof is drawn in, and with it a fascia or porch set to match. */
const roofTone = (roof: Roof) => (roof.covering === 'tile' && !roof.texture ? weathered(roof.color) : roof.color);

function RoofMesh({ walls, rooms, roof, eaveY, aboveWalls, riseTo }: { walls: Wall[]; rooms: Room[]; roof: Roof; eaveY: number; aboveWalls?: Wall[]; riseTo?: number }) {
  const built = useMemo(() => {
    // The outlines and the parapet's walls (it stops at any wall on its line
    // that rises past the roof, and sits on each wall's own face) are worked
    // out in roofGeometry, so the IFC export builds exactly this roof.
    return buildStoreyRoof(walls, roof, eaveY, aboveWalls, riseTo)?.built ?? null;
  }, [walls, roof, eaveY, aboveWalls, riseTo]);

  // The gable end is part of the OUTSIDE of the building, so it has to match
  // whatever the outside is clad in — brick, render, timber. Taking the plain
  // wall colour instead left a brick house with a beige triangle over its front
  // door. Look up the finish actually applied to the exterior faces; fall back
  // to the dominant wall colour when nothing has been clad.
  const infill = useMemo(() => {
    const tally = new Map<string, { n: number; color: string; texture?: CustomTexture }>();
    const bump = (color: string, texture?: CustomTexture) => {
      const key = `${color}|${texture?.src ?? ''}`;
      const hit = tally.get(key);
      if (hit) hit.n++;
      else tally.set(key, { n: 1, color, texture });
    };
    const byId = new Map(walls.map((w) => [w.id, w]));
    for (const { wallId, face } of exteriorFaces(structuralWalls(walls), rooms)) {
      const w = byId.get(wallId);
      if (!w) continue;
      const f = finishForFace(w, face);
      if (f) bump(f.color, f.texture);
      else bump(w.color, w.texture);
    }
    if (!tally.size) for (const w of walls) bump(w.color, w.texture);
    let best: { n: number; color: string; texture?: CustomTexture } = { n: 0, color: '#f2efe9' };
    tally.forEach((v) => {
      if (v.n > best.n) best = v;
    });
    return best;
  }, [walls, rooms]);

  const infillMap = useMemo(() => {
    if (!infill.texture) return null;
    const t = customTexture(infill.texture.src);
    const patternM = Math.max(0.02, infill.texture.scaleCm * M);
    t.repeat.set(1 / patternM, 1 / patternM);
    return t;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [infill.texture?.src, infill.texture?.scaleCm]);

  const tone = useMemo(() => roofTone(roof), [roof]);
  // Roof UVs are in metres, so repeat maps directly to tiles-per-metre.
  const customSrc = roof.texture?.src;
  const patternM = Math.max(0.05, (roof.texture?.scaleCm ?? roof.coveringScaleCm) * M);
  const map = useMemo(() => {
    const t = customSrc ? customTexture(customSrc) : getRoofTexture(roof.covering, tone);
    t.repeat.set(1 / patternM, 1 / patternM);
    return t;
  }, [customSrc, roof.covering, tone, patternM]);
  const normal = useMemo(() => {
    if (!RELIEF || !customSrc) return null; // procedural coverings paint their own shading
    const n = derivedNormalTexture(customSrc, 1);
    n.repeat.set(1 / patternM, 1 / patternM);
    return n;
  }, [customSrc, patternM]);

  const parts = useMemo(() => {
    if (!built) return null;
    const split = built.parts ? { top: built.parts.covering, trim: built.parts.trim } : splitRoof(built.geometry);
    // Indoors the ceiling is what you see, not the roof's lower face under it.
    const trim = cutOverRooms(split.trim, roomsUnderRoof(rooms, walls, eaveY / M));
    if (trim !== split.trim) split.trim.dispose();
    return { top: split.top, trim };
  }, [built, rooms, walls, eaveY]);
  useEffect(() => () => {
    built?.geometry.dispose();
    built?.infill?.dispose();
  }, [built]);
  useEffect(() => () => {
    parts?.top.dispose();
    parts?.trim.dispose();
  }, [parts]);
  // Tiles are modelled, not painted: half-round covers, pans, courses and ridge
  // caps. Not on the lowest tier (a roof is tens of thousands of triangles) and
  // not under a custom image, which is the covering the user asked for.
  const tileScale = roof.coveringScaleCm / 100;
  const tiles = useMemo(() => {
    if (!parts || !RELIEF || customSrc || roof.covering !== 'tile') return null;
    return buildBarrelTiles(parts.top, { scale: tileScale, overhang: Math.max(0, roof.overhang) * M });
  }, [parts, customSrc, roof.covering, tileScale, roof.overhang]);
  useEffect(() => () => tiles?.dispose(), [tiles]);
  // Under the tiles the deck is only seen down the pans, in their shade.
  const deckColor = useMemo(() => '#' + new THREE.Color(roof.color).multiplyScalar(0.55).getHexString(), [roof.color]);
  // Wood under the eaves: the soffit comes out of the trim and is boarded.
  const boarded = useMemo(() => (parts && roof.soffit === 'wood' ? splitSoffit(parts.trim) : null), [parts, roof.soffit]);
  useEffect(() => () => {
    boarded?.fascia.dispose();
    boarded?.soffit.dispose();
  }, [boarded]);
  const boards = useMemo(() => (roof.soffit === 'wood' ? soffitTexture() : null), [roof.soffit]);
  if (!built || !parts) return null;
  const fasciaColor = roof.fascia === 'roof' ? tone : '#f1efea';
  return (
    <>
      <mesh geometry={boarded ? boarded.fascia : parts.trim} castShadow receiveShadow>
        <meshStandardMaterial color={fasciaColor} roughness={0.6} side={THREE.DoubleSide} />
      </mesh>
      {boarded && (
        <mesh geometry={boarded.soffit} castShadow receiveShadow>
          <meshStandardMaterial map={boards} roughness={0.8} side={THREE.DoubleSide} />
        </mesh>
      )}
      {built.lights?.map((light, i) => <RoofWindow key={i} light={light} lift={tiles ? BARREL_TILE_HEIGHT * Math.max(0.8, Math.min(2.5, tileScale)) + 0.005 : 0} />)}
      {tiles ? (
        <>
          <mesh geometry={parts.top} castShadow receiveShadow>
            <meshStandardMaterial color={deckColor} roughness={0.9} side={THREE.DoubleSide} />
          </mesh>
          <mesh geometry={tiles} receiveShadow>
            <meshStandardMaterial color={tone} vertexColors roughness={0.82} />
          </mesh>
        </>
      ) : (
      <mesh geometry={parts.top} castShadow receiveShadow>
        <meshStandardMaterial
          map={map}
          normalMap={normal}
          normalScale={NORMAL_SCALE}
          // The procedural covering already carries its colour; tinting it again
          // would double up. Only a custom image needs the roof colour as a tint.
          color={customSrc ? roof.color : '#ffffff'}
          roughness={roof.texture?.roughness ?? (roof.covering === 'metal' ? 0.45 : 0.85)}
          metalness={roof.texture?.metalness ?? (roof.covering === 'metal' ? 0.5 : 0)}
          side={THREE.DoubleSide}
        />
      </mesh>
      )}
      {built.infill && (
        // Gable ends and the strip under the eaves are masonry, so they take the
        // wall finish rather than the roof covering.
        <mesh geometry={built.infill} castShadow receiveShadow>
          <meshStandardMaterial
            map={infillMap}
            color={infillMap ? '#ffffff' : infill.color}
            roughness={infill.texture?.roughness ?? 0.9}
            metalness={infill.texture?.metalness ?? 0}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}
    </>
  );
}

/** The roughness FloorMesh gives a room's floor (same rules, without the textures). */
function floorRoughness(room: Room): number {
  const mat = FLOOR_BY_ID[room.floorMaterial];
  if (room.texture) return room.texture.roughness ?? 0.6;
  const builtIn = mat?.texture ? MATERIAL_BY_ID[mat.texture]?.roughness : undefined;
  return builtIn ?? FLOOR_ROUGHNESS[mat?.kind ?? 'wood'];
}

/** Indoor floors polished enough to mirror the room, for the floor reflection. */
function polishedFloors(rooms: Room[], stairsBelow: FurnitureItem[]) {
  return rooms
    .filter((r) => !r.outdoor && r.points.length >= 3 && floorRoughness(r) <= GLOSS_ROUGHNESS)
    .flatMap((r) => roomShape(r, stairsBelow).map((shape) => ({ shape, gloss: glossOf(floorRoughness(r)) })));
}

function FloorMesh({ room, stairsBelow, onTap, tint, y = 0.002 }: { room: Room; stairsBelow: FurnitureItem[]; onTap?: (tap: SurfaceTap) => void; /** Outdoor ground: sinks back at night. */ tint?: THREE.Color; /** Height above the storey's floor level (m). */ y?: number }) {
  const mesh = useRef<THREE.Mesh>(null);
  useChangedGlow(mesh, room.id);
  const geometry = useMemo(() => {
    return new THREE.ShapeGeometry(roomShape(room, stairsBelow));
  }, [room.points, stairsBelow]); // eslint-disable-line react-hooks/exhaustive-deps

  const shade = useRoomShadeProps();
  const mat = FLOOR_BY_ID[room.floorMaterial];
  const kind = mat?.kind ?? 'wood';
  const color = mat?.color ?? room.color;
  // Outdoor surfaces (patio, deck, driveway, path, lawn) are generated rather
  // than sampled from a photo — same reason as the site lawn, no APK cost. They
  // bypass the whole indoor floor-material path below.
  const ground = room.outdoor ? mat?.ground ?? 'paving' : null;
  const groundDef = ground ? GROUND_DEFAULTS[ground] : null;
  const groundTex = useMemo(() => {
    if (!ground) return null;
    if (ground === 'grass') return sceneTexture('lawn', 'drawn', 1 / OUTDOOR_PATCH_M);
    if (ground === 'paving') return sceneTexture('paving', 'drawn', 1 / OUTDOOR_PATCH_M);
    const t = getGroundTexture(ground, groundDef?.color ?? color, OUTDOOR_PATCH_M);
    // Room ShapeGeometry UVs are in world metres, so repeat == tiles per metre.
    t.repeat.set(1 / OUTDOOR_PATCH_M, 1 / OUTDOOR_PATCH_M);
    return t;
  }, [ground, groundDef?.color, color]);
  const proc = useMemo(() => getFloorTexture(kind, color), [kind, color]);
  // Room ShapeGeometry UVs are already in world metres, so `repeat` maps
  // directly to "tiles per metre" — 1/patternMetres tiles once per pattern.
  const custom = useMemo(() => {
    if (!room.texture) return null;
    const t = customTexture(room.texture.src);
    const patternM = Math.max(0.02, room.texture.scaleCm * M);
    t.repeat.set(1 / patternM, 1 / patternM);
    return t;
    // Fine-grained on purpose: rebuild only when the image or scale changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.texture?.src, room.texture?.scaleCm]);

  // Built-in floor materials carry a photoreal image id (FloorMaterial.texture)
  // that the 2D plan already renders. Use it here too instead of falling back to
  // the low-res procedural canvas — same UV maths as the custom branch above.
  // Carpets deliberately have no image and keep the procedural weave.
  const builtInId = mat?.texture;
  const builtIn = useMemo(() => {
    if (!builtInId) return null;
    const entry = MATERIAL_BY_ID[builtInId];
    const t = customTexture(materialUrl(builtInId));
    const patternM = Math.max(0.02, (entry?.scaleCm ?? 200) * M);
    t.repeat.set(1 / patternM, 1 / patternM);
    return { texture: t, roughness: entry?.roughness, metalness: entry?.metalness };
  }, [builtInId]);

  // Relief for photoreal floors (tile grout, plank seams, stone). Only for real
  // image textures — the procedural canvas ones are already flat by design.
  const reliefSrc = room.texture?.src ?? (builtInId ? materialUrl(builtInId) : null);
  const normal = useMemo(
    () => (RELIEF && reliefSrc && !isFlat(reliefSrc) ? derivedNormalTexture(reliefSrc, 1) : null),
    [reliefSrc],
  );
  useEffect(() => {
    if (!normal) return;
    const r = (custom ?? builtIn?.texture)?.repeat;
    if (r) normal.repeat.copy(r);
  }, [normal, custom, builtIn]);

  const useCustom = !!custom;
  const roughness = useCustom
    ? room.texture?.roughness ?? 0.6
    : builtIn?.roughness ?? FLOOR_ROUGHNESS[kind];
  const metalness = useCustom
    ? room.texture?.metalness ?? 0
    : builtIn?.metalness ?? (kind === 'marble' || kind === 'tile' ? 0.08 : 0);

  return (
    <mesh
      ref={mesh}
      geometry={geometry}
      rotation={[Math.PI / 2, 0, 0]}
      position={[0, y, 0]}
      receiveShadow
      onClick={
        onTap
          ? (e) => {
              if (e.delta > 4) return; // orbit drag, not a tap
              e.stopPropagation();
              onTap({
                kind: 'room',
                id: room.id,
                x: e.nativeEvent.clientX,
                y: e.nativeEvent.clientY,
                position: { x: e.point.x / M, y: e.point.z / M },
                elevation: 0,
              });
            }
          : undefined
      }
    >
      <meshStandardMaterial
        map={groundTex ?? custom ?? builtIn?.texture ?? proc}
        normalMap={groundTex ? null : normal}
        normalScale={NORMAL_SCALE}
        roughness={groundDef?.roughness ?? roughness}
        metalness={groundTex ? 0 : metalness}
        color={tint ?? WHITE}
        side={THREE.DoubleSide}
        {...shade}
      />
    </mesh>
  );
}

/** Camera framing derived from every storey in the design. */
function useVisibleFloors() {
  const scope = useContext(RoomScope);
  const floors = useDesign(s => scope?.floors ?? s.floors);
  const floorGeom = useDesign(s => shownFloors(scope?.floorGeom ?? s.floorGeom, viewNow(s)));
  return { floors, floorGeom };
}

export function useDesignBounds() {
  const { floors, floorGeom } = useVisibleFloors();
  const isolated = !!useContext(RoomScope);
  return useMemo(() => {
    const pts = [];
    let topElevation = 0;
    let wallTop = 0;
    for (const f of floors) {
      const g = floorGeom[f.id];
      if (!g) continue;
      topElevation = Math.max(topElevation, f.elevation);
      wallTop = Math.max(wallTop, f.elevation + g.walls.reduce((m, w) => Math.max(m, w.height), 0));
      pts.push(
        ...g.walls.flatMap((w) => [w.start, w.end]),
        ...g.rooms.flatMap((r) => r.points),
        ...g.furniture.map((fi) => fi.position),
      );
    }
    if (pts.length === 0) {
      return { center: [0, 0, 0] as [number, number, number], radius: 8 };
    }
    const { min, max } = boundsOf(pts);
    const cx = ((min.x + max.x) / 2) * M;
    const cz = ((min.y + max.y) / 2) * M;
    if (isolated) {
      const span = (max.x - min.x + max.y - min.y) * M / Math.SQRT2;
      return { center: [cx, wallTop * M * 0.32, cz] as [number, number, number],
        radius: Math.max(span * 0.79, 1.8 + wallTop * M * 0.65) };
    }
    // A roof extends the model both ways, and these bounds also drive the fog
    // range and the sun's shadow frustum — miss it and the roof silently clips.
    const roof = roofOf(floors);
    const halfPlan = Math.max(max.x - min.x, max.y - min.y) / 2;
    const grow = roof ? roof.overhang : 0;
    // Pitched roofs rise across the SHORT axis, which is what halfB works out to.
    const halfShort = Math.min(max.x - min.x, max.y - min.y) / 2 + (roof?.overhang ?? 0);
    const rise = roof && roof.type !== 'flat' ? halfShort * Math.tan((roof.pitch * Math.PI) / 180) : 0;
    // Frame the whole stack: half-extent plus padding, with extra for storeys.
    const plan = (halfPlan + grow) * M + 4;
    const parapet = roof?.type === 'flat' ? roof.parapet ?? 0 : 0;
    const modelTop = roof ? wallTop * M + rise * M + roof.thickness * M + parapet * M : topElevation * M;
    const r = plan + modelTop * 0.6;
    return { center: [cx, modelTop * 0.5, cz] as [number, number, number], radius: r };
  }, [floors, floorGeom, isolated]);
}

/** The storey with the walls, openings and rooms it had before, wherever nothing
 *  in them changed. Every edit hands out new lists, so without this, turning a
 *  chair worked out the roof, the bays and the floors under the doors again. */
function useSteadyPlan(geom: FloorGeom): FloorGeom {
  const kept = useRef(geom);
  return useMemo(() => {
    const was = kept.current;
    kept.current = {
      ...geom,
      walls: sameItems(was.walls, geom.walls) ? was.walls : geom.walls,
      openings: sameItems(was.openings, geom.openings) ? was.openings : geom.openings,
      rooms: sameItems(was.rooms, geom.rooms) ? was.rooms : geom.rooms,
    };
    return kept.current;
  }, [geom]);
}

const SPECK = new THREE.PlaneGeometry(0.01, 0.01);
/** A see-through wall that is never drawn. The view's shaders are all compiled
 *  before it opens; without this the faded walls' one was missed, and compiled
 *  in the first frame instead. */
function FadedWallProgram({ at }: { at: [number, number, number] }) {
  const shade = useRoomShadeProps();
  const material = useMemo(() => {
    const m = wallMaterial('#ffffff', undefined, shade);
    m.transparent = true;
    return m;
  }, [shade]);
  useEffect(() => () => material.dispose(), [material]);
  return <mesh name="faded-wall-program" visible={false} geometry={SPECK} material={material} position={at} receiveShadow />;
}

/** Walls + floors + furniture for one storey, positioned at its elevation. */
function FloorContent({
  geom: latest,
  stairsBelow,
  elevation,
  interactive,
  isTop,
  riseTo,
  above,
  nextStorey,
  roof,
  trim,
  dollhouse,
  exploded = false,
  lift = 0,
  ghostAbove,
  center,
  register,
  unregister,
  onSurfaceTap,
  useRenderModels,
  stairCut,
  shadeMode,
  fromRoom,
  ground,
  below,
}: {
  geom: FloorGeom;
  stairsBelow: FurnitureItem[];
  elevation: number;
  interactive: boolean;
  isTop: boolean;
  /** Height (cm) from this storey's floor to the next drawn storey's, if any. */
  riseTo?: number;
  /** That storey's geometry: what it covers needs no roof of its own here. */
  above?: FloorGeom;
  /** The storey directly above among ALL storeys, drawn or not (`above` is
   *  only the next visible one): its rooms and how far up it is (cm). It
   *  decides where this storey's stairs are cut off. */
  nextStorey?: { rooms: Room[]; rise: number };
  /** Set only on the storey that carries the roof (the highest one overall —
   *  `isTop` is relative to the currently VISIBLE storeys, which in the
   *  active-floor cutaway would put the roof on the wrong level). */
  roof?: Roof;
  /** Facade trim for this storey's outside walls. */
  trim?: { plinth: boolean; band: boolean };
  dollhouse: boolean;
  /** Exploded view is open (or still settling back): the roof and the top
   *  ceilings are drawn even with Dollhouse on, so they can lift off, and wall
   *  tops get their caps, as nothing sits on them. */
  exploded?: boolean;
  /** How far (m) the exploded view lifts this storey when fully open; 0 when
   *  closed. The stair cut-offs are world-space planes, so they rise with it. */
  lift?: number;
  /** Dollhouse is on: a drawn shape whose top is above this height (cm above
   *  this storey's floor) goes see-through. Undefined with Dollhouse off. */
  ghostAbove?: number;
  center: [number, number, number];
  register: (id: string, f: WallFade) => void;
  unregister: (id: string) => void;
  onSurfaceTap?: (tap: SurfaceTap) => void;
  useRenderModels: boolean;
  stairCut: 'planes' | 'geometry';
  shadeMode: RoomShadeMode;
  /** By day, seen from inside a closed room (plotHaze.ts). */
  fromRoom: boolean;
  /** The lowest storey: its outside walls stand on the ground. */
  ground: boolean;
  /** The storey this one stands on: its floor slab is that storey's ceiling. */
  below?: { geom: FloorGeom; elevation: number };
}) {
  const geom = useSteadyPlan(latest);
  const scope = useContext(RoomScope);
  const selection = useDesign((s) => s.selection);
  const selectedIds = useDesign((s) => s.selectedIds);
  const select = useDesign((s) => s.select);
  const polished = useMemo(() => polishedFloors(geom.rooms, stairsBelow), [geom.rooms, stairsBelow]);
  const sunTime = useDesign((s) => s.sunTime);
  // What the user drew outside is as bright through a window as the site round it.
  const groundTint = useMemo(() => outdoorGroundTint(sunModel(sunTime)).multiplyScalar(fromRoom ? SITE_GAIN : 1), [sunTime, fromRoom]);
  const lawns = useMemo(
    () => geom.rooms.filter((r) => r.outdoor && r.points.length >= 3 && FLOOR_BY_ID[r.floorMaterial]?.ground === 'grass').map((r) => r.points),
    [geom.rooms],
  );
  // Bay windows add three short walls, their glazing and a floor patch each.
  const bays = useMemo(() => bayParts(geom.walls, geom.openings, geom.rooms), [geom.walls, geom.openings, geom.rooms]);
  const openingsByWall = useMemo(() => {
    const m = new Map<string, Opening[]>();
    for (const o of [...geom.openings, ...bays.openings]) {
      const arr = m.get(o.wallId) ?? [];
      arr.push(o);
      m.set(o.wallId, arr);
    }
    return m;
  }, [geom.openings, bays.openings]);
  // What the storey above leaves uncovered: single-storey wings, and bays with
  // no bay over them.
  const { openWings, coveredBays } = useMemo(() => {
    if (!above) return { openWings: [] as Room[], coveredBays: new Set<string>() };
    const upper = above.rooms.filter((r) => !r.outdoor && r.points.length >= 3);
    const upperBays = bayParts(above.walls, above.openings, above.rooms).floors;
    const centre = (pts: Point[]): Point => ({
      x: pts.reduce((sum, p) => sum + p.x, 0) / pts.length,
      y: pts.reduce((sum, p) => sum + p.y, 0) / pts.length,
    });
    return {
      openWings: geom.rooms.filter((r) => !r.outdoor && r.points.length >= 3
        && !upper.some((u) => pointInPolygon(centre(r.points), u.points))),
      coveredBays: new Set(bays.floors
        .filter((f) => upperBays.some((u) => pointInPolygon(centre(f.points), u.points)))
        .map((f) => f.id)),
    };
  }, [above, geom.rooms, bays.floors]);
  const bayFloors = useMemo(
    () => bays.floors.map((f) => ({
      ...(f.room ?? { name: '', floorMaterial: 'oak', color: '#d9c7a6' }),
      id: f.id,
      points: f.points,
      outdoor: false,
    }) as Room),
    [bays.floors],
  );
  // The floor under each doorway, finished like the room on its side of the
  // wall. A room traced along the inside of its walls stops short of the
  // opening, and the lawn used to show through there (lib/openingFloors.ts).
  const doorFloors = useMemo(
    () => openingFloors(geom.walls, geom.openings, geom.rooms).map((f) => ({ ...f.room, id: f.id, points: f.points }) as Room),
    [geom.walls, geom.openings, geom.rooms],
  );

  // Ceiling only matters for the top storey (lower storeys get the slab of
  // the storey above); hidden in dollhouse so you can look inside from above.
  const ceilingHeight = storeyTop(geom.walls) * M;
  const sun = sunModel(sunTime);
  const shade = useRoomShade(geom, {
    mode: shadeMode,
    // World heights in the shader: the exploded lift moves them too.
    elevation: elevation * M + lift,
    ceiling: riseTo != null ? riseTo * M - SLAB_T : ceilingHeight,
    closed: !dollhouse && !exploded,
    ground,
    daylight: Math.min(1, sun.day * 2.5),
  });
  const shadeBelow = useRoomShade(below?.geom, {
    mode: shadeMode,
    // This storey's slab is that storey's ceiling, and it rides with this storey.
    elevation: (below?.elevation ?? 0) * M + lift,
    ceiling: (elevation - (below?.elevation ?? 0)) * M - SLAB_T,
    closed: true,
    ground: false,
    daylight: Math.min(1, sun.day * 2.5),
  });
  // The roof and its parapet sit on the height most of the walls are built to;
  // a taller wall rises through the roof (EXEC cycle 213).
  const eaveY = useMemo(() => roofEaveHeight(geom.walls) * M, [geom.walls]);
  // Each room's ceiling sits on that room's own walls, so raising one wall
  // does not lift every ceiling in the house off the rest.
  const roomCeilings = useMemo(() => roomCeilingHeights(geom.rooms, geom.walls), [geom.rooms, geom.walls]);
  // A room built taller than the rest has the roof running through it: from
  // inside, the roof's underside is its ceiling.
  // The lid: the roof and the top ceilings. Dollhouse takes it off; the
  // exploded view puts a roof back on so it can be seen lifting off.
  const lidOn = !dollhouse || (exploded && !!roof);
  const raised = useMemo(() => {
    if (!roof || !lidOn) return [];
    const under = new Set(roomsUnderRoof(geom.rooms, geom.walls, eaveY / M));
    return geom.rooms.filter((r) => !r.outdoor && r.points.length >= 3 && !under.has(r));
  }, [roof, lidOn, geom.rooms, geom.walls, eaveY]);
  // Ceiling lights hang from the ceiling of the room they are in.
  const fixtureCeilings = useMemo(() => {
    const m = new Map<string, number>();
    for (const f of geom.furniture) {
      m.set(f.id, ceilingHeightAt(f.position, geom.rooms, roomCeilings, storeyTop(geom.walls)) * M);
    }
    return m;
  }, [geom.furniture, geom.rooms, geom.walls, roomCeilings]);

  // Tapping a wall or floor selects it (so the Properties/Edit panel can edit
  // its height, thickness, paint or delete it — wall editing right in 3D) AND
  // opens the quick paint popover at the tap point.
  const tapSurface = (tap: SurfaceTap) => {
    const localTap = tap.elevation == null ? tap : { ...tap, elevation: Math.max(0, tap.elevation - elevation) };
    if (scope) {
      // A new cupboard may be put down by tapping the wall it goes against.
      if ((localTap.kind === 'room' || (localTap.kind === 'wall' && scope.placing())) && localTap.position) scope.place(localTap.position);
      return;
    }
    select({ kind: localTap.kind, id: localTap.id, wallFace: localTap.kind === 'wall' ? localTap.wallFace : undefined });
    onSurfaceTap?.(localTap);
  };
  const onTap = interactive ? tapSurface : undefined;
  // Where each stair on this storey is cut off in the drawing: under the roof,
  // or under the floor above when that floor has no stairwell for it
  // (lib/stairCut.ts, the rule the IFC export shares). World metres, because
  // three clips in world space and the storey group sits at its elevation.
  // Stairs with a proper stairwell (or open sky) above are not in the map.
  // A stair sized for the storey above lands on it exactly, whatever height
  // was typed for it (lib/stairs.ts stairFitHeight). Everything below draws
  // the stair from this list, so the cut, the canopy gap and the steps agree.
  const rise = nextStorey?.rise;
  const furniture = useMemo(() => {
    if (rise == null || !geom.furniture.some(isStairs)) return geom.furniture;
    const fitted = geom.furniture.map((item) => fitStairToStorey(item, rise));
    return fitted.some((item, i) => item !== geom.furniture[i]) ? fitted : geom.furniture;
  }, [geom.furniture, rise]);
  const stairClipY = useMemo(() => {
    let map: Map<string, number> | null = null;
    for (const item of furniture) {
      if (!isStairs(item)) continue;
      const capY = stairCapY(item, { walls: geom.walls, roof, riseTo: nextStorey?.rise, roomsAbove: nextStorey?.rooms });
      if (capY == null) continue;
      (map ??= new Map()).set(item.id, elevation * M + lift + capY);
    }
    return map;
  }, [furniture, geom.walls, roof, nextStorey, elevation, lift]);

  // The stairs a covered room's canopy is cut around: this storey's own, but
  // not one already cut off under the roof or the floor above (stairClipY).
  // That one stops below the canopy, so a gap would only show its sawn-off top.
  const canopyStairs = useMemo(() => {
    const stairs = furniture.filter((item) => isStairs(item) && !stairClipY?.has(item.id));
    return stairs.length ? stairs : NO_STAIRS;
  }, [furniture, stairClipY]);

  return (
    // The named groups are identity transforms. They only label each kind of
    // part so a scene export (tools/export-web-model.mjs) can tell them apart.
    <RoomShadeContext.Provider value={shade}>
    <group name="storey" position={[0, elevation * M, 0]}>
      <group name="slabs">
      {elevation > 0 && geom.rooms.filter((r) => !r.outdoor).map((r) => <SlabMesh key={`slab-${r.id}`} room={r} stairsBelow={stairsBelow} shade={shadeBelow} />)}
      {elevation > 0 && bayFloors.map((r) => <SlabMesh key={`slab-${r.id}`} room={r} stairsBelow={NO_STAIRS} shade={shadeBelow} />)}
      </group>
      <group name="ceilings">
      {isTop && lidOn && geom.rooms.filter((r) => !r.outdoor).map((r) => (
        <CeilingMesh key={`ceil-${r.id}`} room={r} height={(roomCeilings.get(r.id) ?? storeyTop(geom.walls)) * M} interactive={interactive} />
      ))}
      </group>
      <group name="roof">
      {roof && lidOn && (
        <RoofMesh walls={geom.walls} rooms={geom.rooms} roof={roof} eaveY={eaveY} aboveWalls={above?.walls} riseTo={riseTo} />
      )}
      {lidOn && geom.rooms.filter((r) => r.covered && r.points.length >= 3).map((r) => {
        // On the main roof's eave, as thick as it, and a hair lower so the two
        // never fight where a covered room also sits under a flat roof.
        const thickness = roof?.thickness ?? 14;
        // With the fascia in the roof's colour the canopy is the same band
        // carried on: one fascia line and one colour. Otherwise a pale slab.
        const color = roof?.fascia === 'roof' ? roofTone(roof) : undefined;
        return <CanopyRoof key={`canopy-${r.id}`} room={r} stairs={canopyStairs} top={canopyTop(geom.walls, thickness) * M} depth={thickness * M} color={color} boarded={roof?.soffit === 'wood'} />;
      })}
      {riseTo != null && openWings.map((r) => (
        <WingRoof key={`wing-${r.id}`} room={r} top={riseTo * M + 0.1} />
      ))}
      {/* Seen from inside it is a ceiling like the room's next door. */}
      {raised.map((r) => (
        <CeilingMesh key={`raised-ceil-${r.id}`} room={r} height={eaveY - 0.006} interactive={false} />
      ))}
      {riseTo != null && openWings.map((r) => (
        <CeilingMesh key={`wing-ceil-${r.id}`} room={r} height={riseTo * M - SLAB_T} interactive={false} />
      ))}
      </group>
      <group name="floors">
      {geom.rooms.map((r) => (
        <FloorMesh key={r.id} room={r} stairsBelow={stairsBelow} onTap={onTap} tint={r.outdoor ? groundTint : undefined} />
      ))}
      {bayFloors.map((r) => (
        <FloorMesh key={r.id} room={r} stairsBelow={NO_STAIRS} />
      ))}
      {/* A hair under the rooms' own floors: where a room already runs under
          the wall the two are the same finish, and the room's stays on top. */}
      {doorFloors.map((r) => (
        <FloorMesh key={r.id} room={r} stairsBelow={NO_STAIRS} y={0.0015} />
      ))}
      <FloorGloss rooms={polished} />
      <GrassTufts lawns={lawns} texture={getGroundTexture('grass', LAWN_GREEN, OUTDOOR_PATCH_M)} patchM={OUTDOOR_PATCH_M} tint={groundTint} />
      </group>
      <group name="walls">
      <FadedWallProgram at={center} />
      {geom.walls.map((w) => (
        isFence(w) ? (
          // Fences take no part in the dollhouse fade — they are already open,
          // so there is no near-side face to dissolve to see past.
          <FenceMesh key={w.id} wall={w.work ? { ...w, color: WORK_COLOR[w.work] } : w} openings={openingsByWall.get(w.id) ?? []} onTap={onTap} />
        ) : w.work === 'remove' ? (
          <ComesOut key={w.id} wall={w} rooms={geom.rooms} onTap={onTap} />
        ) : (
          <WallMesh
            key={w.id}
            wall={w.work === 'new' ? newWallPaint(w) : w}
            furniture={w.work ? undefined : w.panels?.some(p=>p.auto) ? furniture : undefined}
            rooms={geom.rooms}
            openings={openingsByWall.get(w.id) ?? []}
            center={center}
            register={register}
            unregister={unregister}
            fadeable={!isHalfWall(w)}
            fillTo={isHalfWall(w) ? undefined : riseTo}
            skirt={elevation > 0 ? SLAB_T : 0}
            roofed={!!roof && !dollhouse && !exploded && !isHalfWall(w)}
            trim={isHalfWall(w) ? undefined : trim}
            onTap={onTap}
          />
        )
      ))}
      {bays.walls.map((w) => (
        <WallMesh
          key={w.id}
          wall={w}
          rooms={geom.rooms}
          openings={openingsByWall.get(w.id) ?? []}
          center={center}
          register={register}
          unregister={unregister}
          fillTo={riseTo}
          skirt={elevation > 0 ? SLAB_T : 0}
          outward={bays.outward[w.id]}
        />
      ))}
      {/* A bay keeps its cap unless this is the storey cut open to look into,
          or another bay stands on it. */}
      {(riseTo != null || !dollhouse) && bays.floors.filter((f) => !coveredBays.has(f.id)).map((f) => (
        <BayCap key={`cap-${f.id}`} points={f.points} top={riseTo != null ? riseTo * M - 0.012 : ceilingHeight + 0.07} />
      ))}
      </group>
      <group name="furniture">
      {furniture.map((f) => (
        <Furniture3D
          key={f.id}
          item={f}
          selected={interactive && ((selection.kind === 'furniture' && selection.id === f.id) || (!scope && selectedIds.includes(f.id)))}
          onSelect={() => interactive && select({ kind: 'furniture', id: f.id })}
          interactive={interactive}
          draggable={interactive}
          ceilingHeight={fixtureCeilings.get(f.id) ?? ceilingHeight}
          preferRenderModel={useRenderModels}
          clipY={stairClipY?.get(f.id)}
          // Storey-local height of the same cut, for the path tracer.
          cutY={stairCut === 'geometry' && stairClipY?.has(f.id) ? stairClipY.get(f.id)! - elevation * M - lift : undefined}
          // Dollhouse opens the storey being edited: a drawn shape that stands
          // or hangs above head height there (a wall panel, a lifted slab) goes
          // see-through with the walls instead of blocking the view in. That
          // holds for a shape drawn on a storey below too, once it rises that
          // high: a canopy over the roof terrace, drawn from the ground floor.
          ghost={ghostAbove != null && isUserShape(f.type) && (f.elevation ?? 0) + f.height > ghostAbove}
        />
      ))}
      </group>
    </group>
    </RoomShadeContext.Provider>
  );
}

/**
 * The actual home geometry for every storey, stacked at their elevations.
 * Shared by the live editor view and the path-traced Photo mode so both render
 * the same design. Only the active storey's furniture is interactive.
 */
export default function DesignScene({
  interactive = true,
  dollhouse = false,
  dollhouseInstant = false,
  onSurfaceTap,
  useRenderModels = false,
  stairCut = 'planes',
  reflections = 'glass',
  transmission = true,
  shade = 'off',
  fromRoom = false,
  exploded = false,
}: {
  interactive?: boolean;
  dollhouse?: boolean;
  /** Snap wall fades instead of lerping — for progressive renders (photo
   *  mode) where the fade must be settled the moment the camera stops. */
  dollhouseInstant?: boolean;
  onSurfaceTap?: (tap: SurfaceTap) => void;
  /** Load optional higher-detail catalogue tiers only for explicit renders. */
  useRenderModels?: boolean;
  /** How a stair is cut off under the roof or the floor above: material
   *  clipping planes (the 3D view and raster Photo), or its geometry itself
   *  for the path tracer, which ignores clipping planes. */
  stairCut?: 'planes' | 'geometry';
  /** Sky reflections on glass ('glass'), plus the room mirrored in polished
   *  floors ('full', a second scene render). 'off' for the path tracer. */
  reflections?: 'off' | 'glass' | 'full';
  transmission?: boolean;
  /** Corner shade and window daylight in the rooms (roomShade.ts). 'full' where
   *  nothing else shades the corners, 'light' beside the composer's AO, 'off'
   *  for the path tracer, which works both out for itself. */
  shade?: RoomShadeMode;
  /** By day, seen from inside a closed room: the garden looks brighter. */
  fromRoom?: boolean;
  /** Exploded view (live 3D view only): every storey lifts apart, the roof
   *  lifts off the top one, and the orbit camera backs off to frame the stack.
   *  View-only while open: nothing can be tapped, moved or painted. */
  exploded?: boolean;
}) {
  const reflect = useMemo(() => ({ glass: reflections !== 'off', floors: reflections === 'full', transmission }), [reflections, transmission]);
  // Subscribe once for the entire scene so a cached/fetched cloud manifest can
  // replace procedural fallbacks even if 3D opened before the request finished.
  const cloudCatalog = useRemoteCatalog();
  void cloudCatalog.remoteCount;
  const { floors, floorGeom } = useVisibleFloors();
  const activeFloorId = useDesign((s) => s.activeFloorId);
  const walkMode = useDesign((s) => s.walkMode);
  const { center, radius } = useDesignBounds();

  // One place computes the dollhouse fade for every wall (all storeys), per frame.
  const fades = useRef(new Map<string, WallFade>());
  const register = useCallback((id: string, f: WallFade) => fades.current.set(id, f), []);
  const unregister = useCallback((id: string) => fades.current.delete(id), []);
  useFrame(({ camera, invalidate }) => {
    let transitioning = false;
    fades.current.forEach((w) => {
      const m = w.mat;
      if (!dollhouse) {
        if (m.opacity !== 1 || m.transparent) {
          m.opacity = 1;
          m.transparent = false;
          m.depthWrite = true;
          m.needsUpdate = true;
        }
        return;
      }
      const camDot = w.nx * (camera.position.x - w.mx) + w.nz * (camera.position.z - w.mz);
      const target = camDot > 0.25 ? (w.print ? 0 : 0.18) : 1;
      if (dollhouseInstant || Math.abs(m.opacity - target) < 0.01) {
        m.opacity = target;
      } else {
        m.opacity += (target - m.opacity) * 0.2;
        transitioning = true;
      }
      // Only a wall that is actually see-through is drawn as transparent. A
      // solid wall left in the transparent pass is depth-sorted against the
      // faded ones by its centre, and each time that order swapped as the
      // camera turned, the faded wall in front of it blinked out or back in.
      const seeThrough = m.opacity < 0.995;
      if (m.transparent !== seeThrough) {
        m.transparent = seeThrough;
        m.needsUpdate = true;
      }
      m.depthWrite = m.opacity > 0.85;
    });
    // Orbit view uses demand rendering. Finish the short wall fade after the
    // controls stop requesting frames, then sleep again when fully settled.
    if (transitioning) invalidate();
  });

  // Planner-style storey visibility: storeys ABOVE the active floor hide, so
  // zooming into (say) the ground floor is never blocked by the slab of the
  // storey above — switching floors in the FloorSwitcher reveals them again.
  const activeElevation = floors.find((f) => f.id === activeFloorId)?.elevation ?? 0;
  // The cutaway exists so the storey above does not put its slab between you
  // and the floor you are editing — which only matters when you are looking
  // INTO the building. With dollhouse off you are looking at the outside of it,
  // and hiding the upper storeys there made a two-storey house read as a
  // bungalow: the roof sat on the ground floor and the first floor was missing
  // entirely. Walk mode has always kept the whole building for the same reason.
  // Exploded view. `open` holds while the storeys settle back too, so the
  // cutaway does not hide the upper ones (or the roof) half-way down.
  const explodeOn = exploded && !walkMode;
  const [settling, setSettling] = useState(explodeOn);
  if (explodeOn && !settling) setSettling(true);
  const open = explodeOn || settling;
  const cutaway = dollhouse && !walkMode && !open;
  // Floors the user hid from the floor menu stay hidden, except the one being
  // edited: hiding what you are working on would only look like a bug.
  const shown = floors.filter((f) => !f.hidden || f.id === activeFloorId);
  const visible = cutaway ? shown.filter((f) => f.elevation <= activeElevation) : shown;
  const orderedFloors = useMemo(() => [...floors].sort((a, b) => a.elevation - b.elevation), [floors]);
  const stairsBelowByFloor = useMemo(() => {
    const result = new Map<string, FurnitureItem[]>();
    orderedFloors.forEach((floor, index) => {
      if (index === 0) return;
      const below = floorGeom[orderedFloors[index - 1].id];
      result.set(floor.id, below?.furniture.filter(isStairs) ?? NO_STAIRS);
    });
    return result;
  }, [orderedFloors, floorGeom]);
  const belowByFloor = useMemo(() => {
    const result = new Map<string, { geom: FloorGeom; elevation: number }>();
    orderedFloors.forEach((floor, index) => {
      const prev = orderedFloors[index - 1];
      if (prev && floorGeom[prev.id]) result.set(floor.id, { geom: floorGeom[prev.id], elevation: prev.elevation });
    });
    return result;
  }, [orderedFloors, floorGeom]);
  // The storey directly above each storey, among all of them (hidden ones too):
  // a stair is cut by the floor that is really there, drawn or not.
  const nextStoreyByFloor = useMemo(() => {
    const result = new Map<string, { rooms: Room[]; rise: number }>();
    orderedFloors.forEach((floor, index) => {
      const next = orderedFloors[index + 1];
      const rooms = next && floorGeom[next.id]?.rooms;
      if (rooms) result.set(floor.id, { rooms, rise: next.elevation - floor.elevation });
    });
    return result;
  }, [orderedFloors, floorGeom]);
  // Stair cut-offs are per-material clipping planes (Furniture3D StairMesh).
  const gl = useThree((s) => s.gl);
  useEffect(() => { gl.localClippingEnabled = true; }, [gl]);
  const topElevation = Math.max(...visible.map((x) => x.elevation));

  // Exploded view: each drawn storey lifts by its rank times one gap, and the
  // roof and top ceilings ("ceilings"/"roof" groups) one gap more. The lift is
  // set on the three.js objects in useFrame, so the animation costs no React
  // render and allocates nothing per frame (lib/explodedView.ts has the maths).
  const visibleKey = visible.map((f) => `${f.id}@${f.elevation}`).join('|');
  const explode = useMemo(() => {
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (const f of visible) {
      for (const w of floorGeom[f.id]?.walls ?? []) {
        for (const p of [w.start, w.end]) {
          minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
          minZ = Math.min(minZ, p.y); maxZ = Math.max(maxZ, p.y);
        }
      }
    }
    const gap = minX <= maxX ? explodeGap(Math.min(maxX - minX, maxZ - minZ) * M) : EXPLODE_GAP_MIN;
    const elevations = visible.map((f) => f.elevation);
    return { gap, ids: visible.map((f) => f.id), offsets: storeyOffsets(elevations, gap), extra: explodedExtraHeight(elevations, gap) };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- visibleKey stands for `visible`
  }, [visibleKey, floorGeom]);
  const storeyGroups = useRef(new Map<string, THREE.Group>());
  const lift = useRef(0); // 0 = together, 1 = fully exploded (linear time)
  const applied = useRef(0); // eased lift last set on the objects
  /** What the lift has added to the orbit camera. It stays on through a walk, and comes off after it. */
  const moved = useRef<{ zoom: number; up: number; by: unknown }>({ zoom: 1, up: 0, by: null });
  const camOffset = useMemo(() => new THREE.Vector3(), []);
  const invalidateScene = useThree((s) => s.invalidate);
  useEffect(() => { invalidateScene(); }, [explodeOn, invalidateScene]);
  useFrame((state, delta) => {
    const target = explodeOn ? 1 : 0;
    // Low-power phones (and progressive renders) snap, as the dollhouse fade does.
    if (lift.current !== target) lift.current = explodeStep(lift.current, target, delta, dollhouseInstant || walkMode);
    const e = easeInOut(lift.current);
    const prev = applied.current;
    if (e === 0 && prev === 0 && (walkMode || moved.current.zoom === 1)) {
      if (settling && !explodeOn) setSettling(false);
      return;
    }
    const { gap, ids, offsets, extra } = explode;
    for (let i = 0; i < ids.length; i++) {
      const g = storeyGroups.current.get(ids[i]);
      if (!g) continue;
      g.position.y = offsets[i] * e;
      const storey = g.children[0];
      if (!storey) continue;
      for (const c of storey.children) if (c.name === 'ceilings' || c.name === 'roof') c.position.y = gap * e;
    }
    // Frame the whole stack: the orbit target rises with the stack's middle
    // and the camera backs off in proportion, keeping the angle the user chose.
    const controls = state.controls as unknown as { target?: THREE.Vector3; update?: () => void } | null;
    const zoom = 1 + explodedZoom(extra, radius) * e, up = (extra * e) / 2;
    if (!walkMode && controls?.target && (zoom !== moved.current.zoom || up !== moved.current.up)) {
      // After a walk the camera is back where it was, but the controls are new and look at the home's own middle.
      if (moved.current.by && moved.current.by !== controls) controls.target.y += moved.current.up;
      camOffset.copy(state.camera.position).sub(controls.target).multiplyScalar(zoom / moved.current.zoom);
      controls.target.y += up - moved.current.up;
      moved.current = { zoom, up, by: controls };
      state.camera.position.copy(controls.target).add(camOffset);
      controls.update?.();
    }
    applied.current = e;
    if (lift.current !== target) state.invalidate();
    else if (target === 0 && settling) setSettling(false);
  });
  // Facade trim: the plinth goes round the lowest storey only.
  const facade = facadeOf(floors);
  const groundElevation = Math.min(...floors.map((x) => x.elevation));
  // How far each drawn storey's walls must run to meet the storey drawn above it.
  const riseByFloor = new Map<string, number>();
  const aboveByFloor = new Map<string, FloorGeom>();
  for (const f of visible) {
    const next = visible.filter((x) => x.elevation > f.elevation).sort((a, b) => a.elevation - b.elevation)[0];
    if (!next) continue;
    riseByFloor.set(f.id, next.elevation - f.elevation);
    if (floorGeom[next.id]) aboveByFloor.set(f.id, floorGeom[next.id]);
  }
  return (
    <ReflectionsContext.Provider value={reflect}>
      {visible.map((f, i) => {
        const geom = floorGeom[f.id];
        if (!geom) return null;
        const stairsBelow = stairsBelowByFloor.get(f.id) ?? NO_STAIRS;
        const id = f.id;
        return (
          // Carries the exploded view's lift; an identity transform otherwise.
          <group
            key={id}
            ref={(g) => { if (g) storeyGroups.current.set(id, g); else storeyGroups.current.delete(id); }}
            position-y={(explode.offsets[i] ?? 0) * applied.current}
          >
          <FloorContent
            geom={geom}
            stairsBelow={stairsBelow}
            elevation={f.elevation}
            // Exploded is view-only: taps and drags work out heights from the
            // storey's real elevation, which the lift would throw off.
            interactive={interactive && f.id === activeFloorId && !open}
            isTop={f.elevation >= topElevation}
            riseTo={riseByFloor.get(f.id)}
            above={aboveByFloor.get(f.id)}
            nextStorey={nextStoreyByFloor.get(f.id)}
            roof={f.roof}
            trim={facade ? { plinth: f.elevation <= groundElevation, band: facade === 'bands' } : undefined}
            // Dollhouse fade cuts open only the storey being edited; the
            // storeys below stay solid (context, not subject).
            dollhouse={dollhouse && f.id === activeFloorId}
            exploded={open}
            // The full lift while open (also while settling back): a stair cut
            // is a fixed plane, so it sits where the storey ends up, and the
            // storey above is clear of it throughout the move.
            lift={open ? explode.offsets[i] ?? 0 : 0}
            ghostAbove={dollhouse && !open ? activeElevation + DOLLHOUSE_GHOST_CM - f.elevation : undefined}
            center={center}
            onSurfaceTap={onSurfaceTap}
            register={register}
            unregister={unregister}
            useRenderModels={useRenderModels}
            stairCut={stairCut}
            shadeMode={shade}
            fromRoom={fromRoom}
            ground={f.elevation <= groundElevation}
            below={belowByFloor.get(f.id)}
          />
          </group>
        );
      })}
      {/* A flue runs through the storeys and out of the roof: pulled apart, it
          would hang in the gaps, so it leaves while the view is exploded. */}
      {!open && <Flues floors={floors} floorGeom={floorGeom} activeFloorId={activeFloorId} cutOpen={cutaway} />}
    </ReflectionsContext.Provider>
  );
}
