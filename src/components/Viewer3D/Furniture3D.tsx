import { useContext, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { RoomScope } from '../RoomScope';
import { settlePiece } from '../../lib/roomPlanner';
import { placePiece, snapFurniture, snapGroup } from '../../lib/furnitureSnap';
import { selectionTick, tapMedium } from '../../lib/haptics';
import * as THREE from 'three';
import { useThree, type ThreeEvent } from '@react-three/fiber';
import { CATALOG_BY_TYPE, type Shape3D } from '../../data/furnitureCatalog';
import { ResilientGltfFurniture, PENDANT_REACH } from './GltfFurniture';
import KitchenUnit3D from './KitchenUnit3D';
import { isKitchenUnit, unitHeightCm } from '../../lib/kitchenUnits';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { useDesign } from '../../store/designStore';
import { ExtBollard, ExtUplight, ExtWallLight, MODEL_GLOW, ModelGlow } from './ExteriorLights';
import { tvScreenTexture } from './tvScreen';
import { useRetainedTexture } from './sharedTexture';
import Radiator from './Radiator3D';
import Flames, { FIRES } from './Flames';
import { getFoliageTexture, getBarkTexture, derivedNormalTexture } from '../../lib/textures';
import { sceneTexture, sceneTextureUrl } from '../../lib/sceneTextures';
import { activeTier, tierCaps } from '../../lib/perfTier';
import { sunModel } from '../../lib/sun';
import { ItemShade } from './FakeShadows';
import { useRoomShadeProps } from './roomShade';
import type { FurnitureItem } from '../../types';
import { isSurfacePlaceable, isWallPlaceable, supportElevationAt } from '../../lib/furniturePlacement';
import { notifyPlacementComplete } from '../../lib/placementFeedback';
import { stairPlan, stairRailsFor, type StairPlan, type StairRail, type StairRailing, type StairShape } from '../../lib/stairs';
import { pointInPolygon } from '../../lib/geometry';
import { useCameraInside } from './daylightRig';
import { METAL_RAILING_COLOR } from '../../lib/fence';
import { clipGeometryBelowY, stairPostHeight } from '../../lib/stairCut';
import { stairBodyGeometry } from '../../lib/stairBody';
import { discCm, outlineCm } from '../../lib/shapeOutline';
import type { Point } from '../../types';

const M = 0.01; // cm -> m
/** Battery saver tier has no shadow maps: floor-standing items carry a soft
 *  stand-in quad instead (see FakeShadows). Resolved once, not per item. */
const FAKE_SHADE = !tierCaps(activeTier()).shadows;
/** Tiers with shadow maps but no contact shadows (phones): the contact shade only. */
const CONTACT_SHADE = !FAKE_SHADE && !tierCaps(activeTier()).contactShadows;
/** Open underneath: they touch the ground at a few posts or a flight of steps,
 *  so a soft dark rectangle under the middle would shade nothing. */
const STANDS_ON_POSTS = new Set(['pergola', 'porch', 'parasol']);
const standsOpen = (type: string, shape: string) => STANDS_ON_POSTS.has(type) || shape === 'parasol' || shape.startsWith('stairs');

/** Metres of rug across the weave picture. */
const RUG_TILE = 0.3;
const RUG_RELIEF = tierCaps(activeTier()).derivedNormals;
const weaveRelief = () => {
  const t = derivedNormalTexture(sceneTextureUrl('weave'), 0.7);
  t.repeat.set(1 / RUG_TILE, 1 / RUG_TILE);
  return t;
};

/** React Three Fiber marks every texture passed as a prop as a colour picture.
 *  A relief map is directions, not colour: read as colour it tilted the whole
 *  rug, which went dark or bright as it was turned. Set back right after. */
const RUG_RELIEF_PROPS = () => ({ normalMap: weaveRelief(), 'normalMap-colorSpace': THREE.NoColorSpace });

const rugGeos = new Map<string, THREE.BufferGeometry>();
/** A flat rug, 12 mm thick, with a woven border a shade darker set in from its
 *  edge. Rings of vertices round a rectangle or an oval, colours in the
 *  vertices, so one mesh and one material whatever the design. */
function rugGeometry(w: number, d: number, round: boolean): THREE.BufferGeometry {
  const key = `${w.toFixed(2)}:${d.toFixed(2)}:${round}`;
  const hit = rugGeos.get(key);
  if (hit) return hit;
  const T = 0.012;
  const n = round ? 48 : 4;
  const min = Math.min(w, d);
  const a = Math.min(0.14, min * 0.08), b = a + Math.min(0.07, min * 0.05);
  const outline = (inset: number): [number, number][] => Array.from({ length: n }, (_, i) => {
    if (!round) return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]): [number, number] => [x * (w / 2 - inset), z * (d / 2 - inset)])[i];
    const t = (i / n) * Math.PI * 2;
    return [Math.cos(t) * (w / 2 - inset), Math.sin(t) * (d / 2 - inset)];
  });
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [];
  const put = (x: number, y: number, z: number, nx: number, ny: number, nz: number, c: number) => {
    pos.push(x, y, z); nor.push(nx, ny, nz); uv.push(x, z + y); col.push(c, c, c);
  };
  const band = (o: [number, number][], i: [number, number][], c: number) => {
    for (let k = 0; k < n; k++) {
      const m = (k + 1) % n;
      for (const p of [o[k], i[k], i[m], o[k], i[m], o[m]]) put(p[0], T, p[1], 0, 1, 0, c);
    }
  };
  const [o0, o1, o2] = [outline(0), outline(a), outline(b)];
  // The weave picture averages 0.6 in light, so 1.2 brings a rug to its chosen colour.
  band(o0, o1, 1.2);
  band(o1, o2, 0.87);
  for (let k = 0; k < n; k++) for (const p of [[0, 0], o2[(k + 1) % n], o2[k]]) put(p[0], T, p[1], 0, 1, 0, 1.2);
  for (let k = 0; k < n; k++) {
    const p = o0[k], q = o0[(k + 1) % n];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const nx = (q[1] - p[1]) / l, nz = -(q[0] - p[0]) / l;
    for (const [v, y] of [[p, 0], [p, T], [q, T], [p, 0], [q, T], [q, 0]] as [[number, number], number][]) put(v[0], y, v[1], nx, 0, nz, 1.2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  if (rugGeos.size > 60) rugGeos.clear();
  rugGeos.set(key, g);
  return g;
}

/** White for an item left at its catalogue colour, else its colour made light
 *  enough to tint a picture that already carries the usual one. */
function tintOver(color: string, usual: string): THREE.Color {
  if (color.toLowerCase() === usual) return new THREE.Color('#ffffff');
  const c = new THREE.Color(color), u = new THREE.Color(usual);
  return new THREE.Color(Math.min(2, c.r / u.r), Math.min(2, c.g / u.g), Math.min(2, c.b / u.b));
}

/** Lighten (amt>0) / darken (amt<0) a hex color by an integer amount. */
function shade(hex: string, amt: number): string {
  const h = hex.replace('#', '');
  if (h.length < 6) return hex;
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const r = clamp(parseInt(h.slice(0, 2), 16) + amt);
  const g = clamp(parseInt(h.slice(2, 4), 16) + amt);
  const b = clamp(parseInt(h.slice(4, 6), 16) + amt);
  return `rgb(${r},${g},${b})`;
}

/** Build a recognizable 3D representation per furniture shape. */
// Shapes that belong on the ceiling rather than the floor. Their procedural
// geometry is modelled pointing up toward the ceiling, so the whole group is
// raised to the storey's ceiling height (see mountY below).
const CEILING_SHAPES = new Set<Shape3D>(['pendant', 'ceiling_light', 'spotlight', 'elec_light', 'hung']);
/** Pendants whose fitting is a model: where its bulb is (as a share of the height) and how bright. */
const MODEL_LAMP: Record<string, { y: number; intensity: number; distance: number }> = {
  woven_pendant: { y: 0.04, intensity: 2.2, distance: 4 },
  brass_pendant: { y: -0.04, intensity: 3, distance: 4 },
};

/** Lamps from the cloud list: where they shine from (as a share of the height, and of the
 *  depth towards the room). A hanging one brings its own ceiling plate. */
const CLOUD_LAMP: Partial<Record<Shape3D, { y: number; z: number; intensity: number; distance: number }>> = {
  hung: { y: 0.1, z: 0, intensity: 2.6, distance: 4 },
  lamp: { y: 0.7, z: 0, intensity: 3, distance: 4 },
  desk_lamp: { y: 0.6, z: 0, intensity: 1.6, distance: 2.5 },
  sconce: { y: 0.5, z: 0.5, intensity: 1.8, distance: 3 },
};

let roseGeo: THREE.LatheGeometry | null = null;
/** A ceiling rose: 15 cm across, a stepped rim, a domed face and the cord grip.
 *  Its flat back is at y = 0, so it is placed at the ceiling itself. */
function roseGeometry(): THREE.LatheGeometry {
  roseGeo ??= new THREE.LatheGeometry(
    [[0.0001, -0.055], [0.009, -0.055], [0.013, -0.04], [0.036, -0.035], [0.06, -0.025], [0.067, -0.014], [0.077, -0.012], [0.077, 0.002]]
      .map(([x, y]) => new THREE.Vector2(x, y)),
    28,
  );
  return roseGeo;
}

/** Where a hanging lamp meets the ceiling. `top` is the end of the lamp's own
 *  cord and `ceiling` the ceiling, both above the lamp's origin; a lamp hung
 *  lower than it reaches gets the rest of its cord too. */
function CeilingRose({ top, ceiling, brass }: { top: number; ceiling: number; brass: boolean }) {
  const gap = ceiling - top;
  const metal = brass
    ? <meshStandardMaterial color="#b08a45" roughness={0.3} metalness={0.85} side={THREE.DoubleSide} />
    : <meshStandardMaterial color="#232325" roughness={0.5} metalness={0.2} side={THREE.DoubleSide} />;
  return (
    <group>
      <mesh geometry={roseGeometry()} position={[0, ceiling, 0]}>{metal}</mesh>
      {gap > 0.01 && (
        <mesh position={[0, top + gap / 2 - 0.02, 0]}>
          <cylinderGeometry args={[0.004, 0.004, gap + 0.04, 6]} />
          {metal}
        </mesh>
      )}
    </group>
  );
}

export default function Furniture3D({
  item,
  selected,
  onSelect,
  interactive = true,
  draggable = false,
  ceilingHeight = 2.7,
  preferRenderModel = false,
  clipY,
  cutY,
  ghost = false,
}: {
  item: FurnitureItem;
  selected: boolean;
  onSelect: () => void;
  /** Whether this object participates in pointer hit-testing. */
  interactive?: boolean;
  draggable?: boolean;
  /** Storey ceiling height in metres — ceiling fixtures mount against it. */
  ceilingHeight?: number;
  /** Load the optional 150k/2048 cloud tier for explicit photo renders. */
  preferRenderModel?: boolean;
  /** Stairs only: world height (m) of the roof or floor above, where the stair
   *  is cut off in the drawing. Undefined = drawn whole. */
  clipY?: number;
  /** Stairs only, path-traced Photo: the same cut as a height (m) above the
   *  storey's floor. When set the stair's geometry itself is cut there and no
   *  clipping planes are used (the tracer ignores them). */
  cutY?: number;
  /** A tall or lifted user shape in Dollhouse: drawn see-through, so it does
   *  not hide the rooms behind it (walls fade the same way). */
  ghost?: boolean;
}) {
  const scope = useContext(RoomScope);
  const w = item.width * M;
  const d = item.depth * M;
  // Modular kitchen units draw through their own parametric renderer.
  const kitchenUnit = isKitchenUnit(item.type);
  const h = (kitchenUnit ? unitHeightCm(item) : item.height) * M;
  const entry = CATALOG_BY_TYPE[item.type];
  const shape: Shape3D = entry?.shape ?? 'box';
  const cloudLamp = entry?.cloud && entry.category === 'Lighting' ? CLOUD_LAMP[shape] : undefined;
  const color = item.color;
  // Smallest footprint side of the invisible grab box, in metres.
  const grabMin = Math.min(w, d) <= 0.15 && h > 0.15 ? 0.24 : 0.05;

  // Ceiling fixtures hang/mount from the top of the storey. A pendant reaches
  // up ~1.9× its height (shade + cord), so its origin drops that far below the
  // ceiling; flush/recessed fixtures (ceiling light, downlight) sit right under.
  const mountY = item.elevation != null
    ? item.elevation * M
    : CEILING_SHAPES.has(shape)
    ? shape === 'pendant'
      ? ceilingHeight - h * PENDANT_REACH
      : ceilingHeight - h
    : entry?.mountY != null
      ? entry.mountY * M // wall-mounted (e.g. upper cabinets) — base above floor
      : 0;

  // Drag-to-move on the storey's floor plane. The group's position is moved
  // live (no store churn); a single updateFurniture commit on release keeps
  // one undo entry per drag, matching the 2D editor.
  const groupRef = useRef<THREE.Group>(null);
  const controls = useThree((st) => st.controls) as { enabled: boolean } | null;
  const invalidate = useThree((st) => st.invalidate);
  const drag = useRef<{
    plane: THREE.Plane; grab: THREE.Vector3; moved: boolean;
    /** Where the press started on screen, and how far it may wander as a tap. */
    x: number; y: number; slop: number;
    /** Every piece that moves, as it was when picked up. */
    pieces: FurnitureItem[];
    key: string;
  } | null>(null);
  /** The press the coming click belongs to. */
  const press = useRef<{ was: boolean; moved: boolean } | null>(null);
  const adds = (e: ThreeEvent<PointerEvent | MouseEvent>) =>
    e.nativeEvent.shiftKey || e.nativeEvent.ctrlKey || e.nativeEvent.metaKey || useDesign.getState().multiPick;
  /** The scene node of a piece standing in the same storey. */
  const nodeOf = (id: string) => groupRef.current?.parent?.children.find((c) => c.userData.furnitureId === id);

  // While a build tool is armed, furniture must not swallow taps — the tap
  // belongs to the floor beneath (draft points). Read at event time (R3F
  // handlers hold stale closures).
  const buildToolArmed = () => {
    const st = useDesign.getState();
    return !st.walkMode && (st.tool === 'wall' || st.tool === 'halfWall' || st.tool === 'fence' || st.tool === 'room' || st.tool === 'kitchen');
  };

  const beginDrag = (e: ThreeEvent<PointerEvent>) => {
    const g = groupRef.current;
    press.current = null;
    // Non-interactive storeys keep normal camera behaviour over furniture.
    // moveLock: objects stay put so the camera can be navigated freely.
    const st = useDesign.getState();
    if (buildToolArmed()) return; // let the tap fall through to the floor
    if (st.pendingFurnitureType || scope?.placing()) return; // click may be placing décor on this object
    if (!draggable || !g || st.walkMode || (st.moveLock && !scope)) return;
    e.stopPropagation();
    // Shift adds a piece; taking one out again waits for the click, so a drag
    // that starts on a selected piece moves the whole group.
    const was = !scope && st.selectedIds.includes(item.id);
    press.current = { was, moved: false };
    if (!was) {
      if (!scope && adds(e)) st.toggleSelected(item.id);
      else onSelect();
    }
    const wp = new THREE.Vector3();
    g.getWorldPosition(wp);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -wp.y);
    const hit = new THREE.Vector3();
    if (!e.ray.intersectPlane(plane, hit)) return;
    (e.target as Element | null)?.setPointerCapture?.(e.pointerId);
    const ids = scope ? [item.id] : useDesign.getState().selectedIds;
    drag.current = {
      plane, grab: hit.sub(wp), moved: false,
      x: e.nativeEvent.clientX, y: e.nativeEvent.clientY, slop: e.nativeEvent.pointerType === 'touch' ? 10 : 3,
      pieces: ids.includes(item.id) ? st.furniture.filter((f) => ids.includes(f.id)) : [item],
      key: '',
    };
    if (controls) controls.enabled = false; // orbit pauses while dragging
  };

  const moveDrag = (e: ThreeEvent<PointerEvent>) => {
    const st = drag.current;
    const g = groupRef.current;
    if (!st || !g || !g.parent) return;
    e.stopPropagation();
    // A tap wobbles by a pixel or two; that must not move anything.
    if (!st.moved && Math.hypot(e.nativeEvent.clientX - st.x, e.nativeEvent.clientY - st.y) < st.slop) return;
    const hit = new THREE.Vector3();
    if (!e.ray.intersectPlane(st.plane, hit)) return;
    // World position the group origin should take, then into parent space.
    const local = g.parent.worldToLocal(hit.sub(st.grab));
    if (scope) {
      const to = settlePiece(scope.geom, item, { x: local.x / M, y: local.z / M });
      if (!to) return;
      g.position.set(to.position.x * M, mountY, to.position.y * M);
      g.rotation.y = (-to.rotation * Math.PI) / 180;
    } else {
      const { walls, furniture } = useDesign.getState();
      const raw = { x: local.x / M, y: local.z / M };
      const free = e.nativeEvent.altKey; // Alt: place it exactly where the mouse is
      const tol = e.nativeEvent.pointerType === 'touch' ? 22 : 16;
      let key = '';
      if (st.pieces.length > 1) {
        const delta = { x: raw.x - item.position.x, y: raw.y - item.position.y };
        const to = free ? { delta, key } : snapGroup(st.pieces, delta, walls, tol);
        key = to.key;
        for (const piece of st.pieces) {
          const node = nodeOf(piece.id);
          node?.position.set((piece.position.x + to.delta.x) * M, node.position.y, (piece.position.y + to.delta.y) * M);
        }
      } else {
        const to = free ? { position: raw, rotation: item.rotation, key } : snapFurniture(item, raw, { walls, furniture }, tol);
        key = to.key;
        g.position.set(to.position.x * M, mountY, to.position.y * M);
        g.rotation.y = (-to.rotation * Math.PI) / 180;
      }
      if (key && key !== st.key) selectionTick();
      st.key = key;
    }
    st.moved = true;
    if (press.current) press.current.moved = true;
    // The orbit view uses frameloop="demand". This transform is an imperative
    // ref mutation, so React Three Fiber cannot know that it needs to draw.
    // Explicit invalidation keeps the object attached to the pointer instead
    // of appearing to update only when some unrelated UI state changes.
    invalidate();
  };

  const endDrag = (e: ThreeEvent<PointerEvent>) => {
    const st = drag.current;
    drag.current = null;
    if (controls) controls.enabled = true;
    if (st) e.stopPropagation();
    if (st?.moved && groupRef.current) {
      const p = groupRef.current.position;
      if (scope) tapMedium();
      const position = { x: p.x / M, y: p.z / M };
      const by = { x: position.x - item.position.x, y: position.y - item.position.y };
      const turn = ((((-groupRef.current.rotation.y * 180) / Math.PI - item.rotation) % 360) + 360) % 360;
      const turned = turn > 0.01 && turn < 359.99;
      if (!scope && !turned && Math.abs(by.x) < 0.01 && Math.abs(by.y) < 0.01) {
        // Back where it was: nothing to save, nothing to undo.
      } else if (st.pieces.length > 1) {
        useDesign.getState().moveFurnitureGroup(st.pieces.map((f) => f.id), by.x, by.y);
      } else useDesign.getState().updateFurniture(item.id, {
        position,
        ...(turned ? { rotation: Math.round((item.rotation + turn) * 100) / 100 % 360 } : {}),
        ...(scope && isSurfacePlaceable(entry)
          ? { elevation: supportElevationAt(position, scope.geom.furniture, item.id) } : {}),
      });
    }
    invalidate();
  };

  return (
    <group
      ref={groupRef}
      userData={{ furnitureId: item.id }}
      position={[item.position.x * M, mountY, item.position.y * M]}
      rotation={[0, (-item.rotation * Math.PI) / 180, 0]}
    >
      {interactive && (
        // Keep pointer interaction on one cheap cuboid. Attaching handlers to
        // the parent group makes R3F recursively raycast every decorative mesh
        // in a sofa/bookshelf/GLB on every pointer move. The material is hidden
        // from rendering but remains raycastable, so this costs no draw call.
        <mesh
          position={[0, h / 2, 0]}
          onClick={(e) => {
            if (buildToolArmed() || scope?.placing()) return; // tap belongs to the floor beneath
            const st = useDesign.getState();
            const pending = st.pendingFurnitureType;
            const pendingEntry = pending ? CATALOG_BY_TYPE[pending] : undefined;
            // A couch tapped onto a rug stands on the floor there.
            if (pending && entry?.shape === 'rug' && !isSurfacePlaceable(pendingEntry)) return;
            if (pending && isSurfacePlaceable(pendingEntry)) {
              e.stopPropagation();
              const position = { x: e.point.x / M, y: e.point.z / M };
              const id = st.addFurniture(pending, position, {
                elevation: supportElevationAt(position, st.furniture),
              });
              st.select({ kind: 'furniture', id });
              st.setPendingFurniture(null);
              st.setTool('select');
              notifyPlacementComplete(pending);
              return;
            }
            // A new chair tapped onto the table, or onto a chair there: it sits down at
            // it. A cupboard tapped onto the one beside it goes next to it.
            const at = { x: e.point.x / M, y: e.point.z / M };
            const hung = isWallPlaceable(pendingEntry);
            const spot = pending && pendingEntry && !scope && (!hung || isKitchenUnit(pending))
              ? placePiece({ type: pending, position: at, rotation: 0, width: pendingEntry.width, depth: pendingEntry.depth, height: pendingEntry.height,
                  ...(hung ? { elevation: pendingEntry.mountY } : {}) }, at, st)
              : null;
            if (pending && spot) {
              e.stopPropagation();
              const id = st.addFurniture(pending, spot.position, { rotation: spot.rotation, ...(hung ? { elevation: pendingEntry?.mountY } : {}) });
              st.select({ kind: 'furniture', id });
              st.setPendingFurniture(null);
              st.setTool('select');
              notifyPlacementComplete(pending);
              return;
            }
            e.stopPropagation();
            const p = press.current;
            press.current = null;
            if (p?.moved || (p && !p.was)) return; // a drag, or chosen on the way down
            if (!scope && adds(e)) st.toggleSelected(item.id);
            else if (!p || st.selectedIds.length > 1) onSelect();
          }}
          onPointerDown={beginDrag}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onPointerOver={(e) => {
            if (draggable && !buildToolArmed()) {
              e.stopPropagation();
              document.body.style.cursor = 'grab';
            }
          }}
          onPointerOut={() => {
            if (draggable && !drag.current) document.body.style.cursor = '';
          }}
        >
          {/* A mirror or a picture is 4 cm deep: seen from above, as the orbit
              view mostly is, that is a sliver no finger can pick up. Thin
              upright objects get a grab box as deep as a hand. */}
          <boxGeometry args={[Math.max(w, grabMin), Math.max(h, 0.05), Math.max(d, grabMin)]} />
          <meshBasicMaterial visible={false} />
        </mesh>
      )}
      {selected && LOOK === 'box' && (
        // Editor chrome: left out of saved renders (see CaptureBridge).
        <mesh position={[0, h / 2 + 0.01, 0]} userData={{ overlay: true }}>
          <boxGeometry args={[w + 0.06, h + 0.06, d + 0.06]} />
          <meshBasicMaterial color="#4c8dff" wireframe transparent opacity={0.7} />
        </mesh>
      )}
      {selected && LOOK === 'floor' && (
        <group userData={{ overlay: true }} position={[0, 0.012 - mountY, 0]}>
          <FloorRing w={w} d={d} />
        </group>
      )}
      {/* Not in photo renders that ask for the render models: those are path
          traced or shadow mapped, and a painted shadow would double up. */}
      {(FAKE_SHADE || (CONTACT_SHADE && shape !== 'tree' && !standsOpen(item.type, shape))) && !preferRenderModel && mountY < 0.05 && h > 0.08 && !entry?.opening && !CEILING_SHAPES.has(shape) && shape !== 'slab' && shape !== 'disc' && (
        <group userData={{ noOutline: true }}>
          <ItemShade
            w={w}
            d={d}
            h={h}
            rotationDeg={item.rotation}
            contactOnly={CONTACT_SHADE}
            at={[item.position.x * M, item.position.y * M]}
            canopy={shape === 'tree' ? { height: h * 0.42 + (Math.max(w, d) / 2) * 0.62, radius: Math.max(w, d) / 2 } : undefined}
          />
        </group>
      )}
      {kitchenUnit ? (
        <KitchenUnit3D item={item} w={w} d={d} h={h} />
      ) : (
        <ResilientGltfFurniture
          item={item}
          preferRender={preferRenderModel}
          fallback={<ShapeMesh shape={shape} w={w} d={d} h={h} color={color} outline={item.outline} floorDrop={mountY} mirrored={!!item.mirrored} railing={item.railing} supports={item.supports !== false} clipY={clipY} cutY={cutY == null ? undefined : cutY - mountY} ghost={ghost} round={item.type === 'round_rug'} seed={item.position.x * 0.013 + item.position.y * 0.029} />}
        />
      )}
      {(shape === 'pendant' || MODEL_LAMP[item.type]) && (
        <CeilingRose top={shape === 'pendant' ? h * PENDANT_REACH : h} ceiling={ceilingHeight - mountY} brass={item.type === 'brass_pendant'} />
      )}
      {MODEL_LAMP[item.type] && (
        <LampLight position={[0, h * MODEL_LAMP[item.type].y, 0]} intensity={MODEL_LAMP[item.type].intensity} distance={MODEL_LAMP[item.type].distance} />
      )}
      {cloudLamp && (
        <LampLight position={[0, h * cloudLamp.y, d * cloudLamp.z]} intensity={cloudLamp.intensity} distance={cloudLamp.distance} />
      )}
      {MODEL_GLOW[item.type] && <ModelGlow kind={MODEL_GLOW[item.type]} d={d} h={h} floorDrop={mountY} />}
      {/* The model is fitted to the footprint with one scale; the fire goes with it. */}
      {FIRES[item.type] && entry && (
        <Flames spec={FIRES[item.type]} scale={Math.min(item.width / entry.width, item.depth / entry.depth)} />
      )}
    </group>
  );
}

function Box({
  w, d, h, y, color, dx = 0, dz = 0, radius = 0, roughness = 0.7, metalness = 0.05,
}: { w: number; d: number; h: number; y: number; color: string; dx?: number; dz?: number; radius?: number; roughness?: number; metalness?: number }) {
  void radius;
  return (
    <mesh position={[dx, y, dz]} castShadow receiveShadow>
      <boxGeometry args={[w, h, d]} />
      <meshStandardMaterial color={color} roughness={roughness} metalness={metalness} />
    </mesh>
  );
}

/**
 * A television. With room for one (a footprint 25 cm deep or more) it stands on
 * a low media unit with a soundbar; a slimmer footprint, as older designs have,
 * gets the set on a floor stand. Either way the panel is 16:9, thin-bezelled,
 * and showing an advert for the app that drew the room.
 */
function Television({ w, d, h, color }: { w: number; d: number; h: number; color: string }) {
  const screen = tvScreenTexture();
  useRetainedTexture(screen);
  const unit = d >= 0.25;
  const unitH = unit ? Math.min(0.46, h * 0.37) : 0;
  const gap = unit ? 0.05 : Math.max(0.06, h * 0.1);    // feet, or the stand's neck
  // The biggest 16:9 panel that fits the width and the height left over.
  const panelH = Math.min((unit ? w * 0.8 : w * 0.98) * 0.5625, h - unitH - gap - 0.01);
  const panelW = panelH / 0.5625;
  const panelD = 0.035;
  const z = unit ? -d * 0.18 : 0;
  const cy = unitH + gap + panelH / 2;
  const wood = color && color !== '#1c1c22' ? color : '#6a4a34';
  return (
    <group>
      {unit ? (
        <>
          {/* media unit: a wooden carcass on a recessed plinth, three dark push fronts */}
          <Box w={w * 0.96} d={d * 0.86} h={0.06} y={0.03} color="#1d1d21" roughness={0.6} />
          <Box w={w} d={d} h={unitH - 0.06} y={0.06 + (unitH - 0.06) / 2} color={wood} roughness={0.55} />
          {[-1, 0, 1].map((k) => (
            <mesh key={k} position={[k * (w / 3 - 0.004), 0.06 + (unitH - 0.06) / 2, d / 2 + 0.002]}>
              <boxGeometry args={[w / 3 - 0.03, unitH - 0.11, 0.012]} />
              <meshStandardMaterial color="#2a2c31" roughness={0.45} metalness={0.1} />
            </mesh>
          ))}
          {/* soundbar */}
          <Box w={Math.min(0.95, w * 0.6)} d={0.09} h={0.06} y={unitH + 0.03} dz={d * 0.2} color="#18181b" roughness={0.7} />
          {/* two blade feet */}
          {[-1, 1].map((k) => (
            <Box key={k} w={0.03} d={0.24} h={gap + 0.02} y={unitH + (gap + 0.02) / 2} dx={k * panelW * 0.34} dz={z} color="#1b1b1f" roughness={0.4} metalness={0.5} />
          ))}
        </>
      ) : (
        <>
          <Box w={w * 0.34} d={Math.max(d * 0.9, 0.2)} h={0.015} y={0.008} color="#26262b" roughness={0.4} metalness={0.4} />
          <Box w={0.07} d={0.04} h={gap + panelH * 0.3} y={(gap + panelH * 0.3) / 2} dz={-0.02} color="#2a2a30" roughness={0.5} metalness={0.35} />
        </>
      )}
      {/* the set: a thin dark body, the picture nearly to its edge */}
      <mesh position={[0, cy, z]} castShadow>
        <boxGeometry args={[panelW, panelH, panelD]} />
        <meshStandardMaterial color="#0d0d10" roughness={0.35} metalness={0.3} />
      </mesh>
      <mesh position={[0, cy + panelH * 0.008, z + panelD / 2 + 0.002]}>
        <planeGeometry args={[panelW * 0.975, panelH * 0.95]} />
        <meshStandardMaterial map={screen} emissive="#ffffff" emissiveMap={screen} emissiveIntensity={0.85} roughness={0.25} />
      </mesh>
    </group>
  );
}

/** A fixture light that only emits when artificial lighting is switched on.
 *  Emissive geometry stays visible either way; only the cast light toggles. */
function LampLight({
  position, intensity, distance, color = '#ffe9c0', castShadow = false,
}: { position: [number, number, number]; intensity: number; distance: number; color?: string; castShadow?: boolean }) {
  const on = useDesign((s) => s.lightsOn);
  const sunTime = useDesign((s) => s.sunTime);
  const inside = useCameraInside();
  const outdoors = useDesign((s) => !s.dollhouse && !s.walkMode) && !inside;
  if (!on) return null;
  // Lamps left on in full daylight barely register next to the sun. At full
  // strength they filled every sun shadow in the room back in and flattened
  // it; they come up to full again as the daylight goes (unchanged by dusk).
  const day = sunModel(sunTime).day;
  // A lamp's light takes no notice of walls, so one standing near an outside
  // wall also lights that wall's garden side. Looking into the rooms nobody
  // sees it. Looking at the house by day it was an orange glow on the
  // brickwork, so from outside the lamps all but go out until dusk.
  // From outside they are also gone earlier: by mid-afternoon the old curve
  // still left them at a third, which was the glow.
  const dim = outdoors ? 0.97 : 0.92;
  const t = Math.max(0, Math.min(1, outdoors ? (day - 0.08) / 0.25 : (day - 0.25) / 0.4));
  const daylight = 1 - dim * t * t * (3 - 2 * t);
  return <pointLight position={position} intensity={intensity * daylight} distance={distance} color={color} castShadow={castShadow} />;
}

/** Cylindrical leg / post helper. */
function Leg({
  r, h, y, color = '#4a3a28', dx = 0, dz = 0,
}: { r: number; h: number; y: number; color?: string; dx?: number; dz?: number }) {
  return (
    <mesh position={[dx, y, dz]} castShadow>
      <cylinderGeometry args={[r, r, h, 10]} />
      <meshStandardMaterial color={color} roughness={0.6} metalness={0.2} />
    </mesh>
  );
}

/** Four legs (box or cylinder) at the corners of a w x d footprint. */
function FourLegs({
  w, d, h, y, color = '#4a3a28', inset = 0.42, thick = 0.07,
}: { w: number; d: number; h: number; y: number; color?: string; inset?: number; thick?: number }) {
  const corners: Array<[number, number]> = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  return (
    <>
      {corners.map(([sx, sz], i) => (
        <Box key={i} w={w * thick} d={d * thick} h={h} y={y}
          dx={sx * w * inset} dz={sz * d * inset} color={color} />
      ))}
    </>
  );
}

/** TRIAL: which selection look to show (?look=box|line|glow|tint|floor). */
export const LOOK = new URLSearchParams(location.search).get('look') ?? 'line';

/** TRIAL: a rounded ring of light on the floor round the piece. */
function FloorRing({ w, d }: { w: number; d: number }) {
  const parts = useMemo(() => {
    const round = (grow: number, hole?: number) => {
      const path = (g: number) => {
        const [x, y] = [w / 2 + g, d / 2 + g], r = Math.min(x, y, 0.12 + g);
        const s = new THREE.Shape();
        s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.absarc(x - r, -y + r, r, -Math.PI / 2, 0, false);
        s.lineTo(x, y - r); s.absarc(x - r, y - r, r, 0, Math.PI / 2, false);
        s.lineTo(-x + r, y); s.absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false);
        s.lineTo(-x, -y + r); s.absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false);
        return s;
      };
      const s = path(grow);
      if (hole !== undefined) s.holes.push(path(hole));
      return new THREE.ShapeGeometry(s, 16);
    };
    return [[round(0.06), 0.22], [round(0.085, 0.06), 1], [round(0.115, 0.085), 0.4], [round(0.15, 0.115), 0.18]] as const;
  }, [w, d]);
  return <>{parts.map(([g, o], i) => (
    <mesh key={i} geometry={g} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
      <meshBasicMaterial color="#4c8dff" transparent opacity={o} depthWrite={false} toneMapped={false} side={THREE.DoubleSide} />
    </mesh>
  ))}</>;
}

/** The plain rectangle a user shape without an outline is (local metres). */
const rectCm = (w: number, d: number): Point[] => [
  { x: -w / 2, y: -d / 2 }, { x: w / 2, y: -d / 2 }, { x: w / 2, y: d / 2 }, { x: -w / 2, y: d / 2 },
];

/** A user shape: a plan outline (local metres, plan y = scene z) extruded
 *  upwards from 0 to h. */
function ExtrudedOutline({ points, h, color, ghost = false }: { points: Point[]; h: number; color: string; /** Dollhouse: see-through, like a faded wall. */ ghost?: boolean }) {
  const key = points.map((p) => `${p.x.toFixed(4)},${p.y.toFixed(4)}`).join(' ');
  const geometry = useMemo(() => {
    // The shape is drawn in x/-y so that laying it flat (-90° about X) puts
    // plan y on scene +z, the way every other object maps the plan.
    const shape = new THREE.Shape(points.map((p) => new THREE.Vector2(p.x, -p.y)));
    const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(h, 0.001), bevelEnabled: false, curveSegments: 1 });
    g.rotateX(-Math.PI / 2);
    g.computeVertexNormals();
    return g;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, h]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry} castShadow={!ghost} receiveShadow={!ghost}>
      <meshStandardMaterial key={ghost ? 'ghost' : 'solid'} color={color} roughness={0.75} metalness={0.04} transparent={ghost} opacity={ghost ? GHOST_OPACITY : 1} depthWrite={!ghost} />
    </mesh>
  );
}

/** How faint a tall user shape is drawn in Dollhouse: the same as a wall the
 *  camera looks through (DesignScene's wall fade). */
const GHOST_OPACITY = 0.18;

export function ShapeMesh({
  shape, w, d, h, color, outline, seed = 0, mirrored = false, railing, supports = true, clipY, cutY, floorDrop = 0, ghost = false, round = false,
}: {
  /** A rug: oval instead of rectangular. */
  round?: boolean;
  shape: Shape3D; w: number; d: number; h: number; color: string;
  /** User shapes: the drawn outline in -0.5..0.5 of width/depth. */
  outline?: Point[];
  /** User shapes in Dollhouse: drawn see-through. */
  ghost?: boolean;
  /** Wall-mounted items: how far below the item's base the floor is (m). */
  floorDrop?: number;
  /** Turns otherwise identical garden shapes so two trees never match. */
  seed?: number;
  /** Turning stairs: the other hand. */
  mirrored?: boolean;
  /** Stairs: which sides carry a handrail. */
  railing?: StairRailing;
  /** Stairs: posts under a landing (on unless switched off). */
  supports?: boolean;
  /** Stairs: world height (m) to cut the drawing at. */
  clipY?: number;
  /** Stairs: cut the geometry at this height (m, the stair's own frame) instead. */
  cutY?: number;
}) {
  // A rug lies in the floor's light: same corners, same windows.
  const floorShade = useRoomShadeProps();
  switch (shape) {
    case 'sofa': {
      const seatTop = h * 0.45;
      return (
        <group>
          {/* base / frame */}
          <Box w={w} d={d} h={h * 0.32} y={h * 0.16} color={shade(color, -18)} />
          {/* seat cushions */}
          <Box w={w * 0.46} d={d * 0.7} h={h * 0.16} y={seatTop} dx={-w * 0.24} dz={d * 0.06} color={color} roughness={0.95} />
          <Box w={w * 0.46} d={d * 0.7} h={h * 0.16} y={seatTop} dx={w * 0.24} dz={d * 0.06} color={color} roughness={0.95} />
          {/* back cushions */}
          <Box w={w * 0.46} d={d * 0.24} h={h * 0.5} y={h * 0.55} dx={-w * 0.24} dz={-d * 0.34} color={shade(color, 10)} roughness={0.95} />
          <Box w={w * 0.46} d={d * 0.24} h={h * 0.5} y={h * 0.55} dx={w * 0.24} dz={-d * 0.34} color={shade(color, 10)} roughness={0.95} />
          {/* arms */}
          <Box w={w * 0.1} d={d} h={h * 0.6} y={h * 0.36} dx={-w * 0.45} color={color} />
          <Box w={w * 0.1} d={d} h={h * 0.6} y={h * 0.36} dx={w * 0.45} color={color} />
          {/* feet */}
          <FourLegs w={w} d={d} h={h * 0.12} y={h * 0.06} color={'#2c2c30'} inset={0.42} thick={0.05} />
        </group>
      );
    }
    case 'bed':
      return (
        <group>
          {/* frame */}
          <Box w={w} d={d} h={h * 0.32} y={h * 0.28} color={'#8a6f4e'} />
          {/* mattress */}
          <Box w={w * 0.96} d={d * 0.94} h={h * 0.26} y={h * 0.57} color={'#e9e3d6'} roughness={0.9} />
          {/* duvet (foot two-thirds) */}
          <Box w={w * 0.96} d={d * 0.6} h={h * 0.3} y={h * 0.6} dz={d * 0.18} color={shade(color, 6)} roughness={0.95} />
          {/* headboard */}
          <Box w={w} d={d * 0.1} h={h * 1.3} y={h * 0.65} dz={-d * 0.46} color={'#7a5f40'} />
          {/* pillows */}
          <Box w={w * 0.4} d={d * 0.18} h={h * 0.2} y={h * 0.78} dz={-d * 0.32} dx={-w * 0.22} color={'#ffffff'} roughness={0.95} />
          <Box w={w * 0.4} d={d * 0.18} h={h * 0.2} y={h * 0.78} dz={-d * 0.32} dx={w * 0.22} color={'#ffffff'} roughness={0.95} />
          {/* legs */}
          <FourLegs w={w} d={d} h={h * 0.12} y={h * 0.06} color={'#5a4530'} inset={0.46} thick={0.05} />
        </group>
      );
    case 'chair':
      return (
        <group>
          {/* seat */}
          <Box w={w} d={d} h={h * 0.1} y={h * 0.45} color={color} roughness={0.85} />
          {/* seat cushion */}
          <Box w={w * 0.86} d={d * 0.86} h={h * 0.06} y={h * 0.53} color={shade(color, 14)} roughness={0.95} />
          {/* backrest */}
          <Box w={w} d={d * 0.1} h={h * 0.5} y={h * 0.72} dz={-d * 0.44} color={color} />
          <FourLegs w={w} d={d} h={h * 0.45} y={h * 0.225} color={shade(color, -45)} inset={0.42} thick={0.08} />
        </group>
      );
    case 'stool':
      return (
        <group>
          <mesh position={[0, h * 0.92, 0]} castShadow>
            <cylinderGeometry args={[w * 0.5, w * 0.5, h * 0.12, 16]} />
            <meshStandardMaterial color={color} roughness={0.85} />
          </mesh>
          <Leg r={w * 0.05} h={h * 0.86} y={h * 0.43} color={shade(color, -30)} dx={-w * 0.32} dz={-d * 0.32} />
          <Leg r={w * 0.05} h={h * 0.86} y={h * 0.43} color={shade(color, -30)} dx={w * 0.32} dz={-d * 0.32} />
          <Leg r={w * 0.05} h={h * 0.86} y={h * 0.43} color={shade(color, -30)} dx={-w * 0.32} dz={d * 0.32} />
          <Leg r={w * 0.05} h={h * 0.86} y={h * 0.43} color={shade(color, -30)} dx={w * 0.32} dz={d * 0.32} />
        </group>
      );
    case 'ottoman':
      return (
        <group>
          <Box w={w} d={d} h={h * 0.75} y={h * 0.45} color={color} roughness={0.95} />
          <FourLegs w={w} d={d} h={h * 0.2} y={h * 0.1} color={'#3a2c1e'} inset={0.4} thick={0.07} />
        </group>
      );
    case 'side_table':
      return (
        <group>
          <Box w={w} d={d} h={h * 0.1} y={h * 0.95} color={color} roughness={0.55} />
          <Box w={w} d={d} h={h * 0.08} y={h * 0.5} color={shade(color, -10)} roughness={0.6} />
          <FourLegs w={w} d={d} h={h * 0.9} y={h * 0.45} color={shade(color, -35)} inset={0.42} thick={0.08} />
        </group>
      );
    case 'table':
      return (
        <group>
          <Box w={w} d={d} h={h * 0.08} y={h * 0.94} color={color} roughness={0.55} />
          <FourLegs w={w} d={d} h={h * 0.9} y={h * 0.45} color={shade(color, -35)} inset={0.44} thick={0.07} />
        </group>
      );
    case 'lamp':
      return (
        <group>
          <mesh position={[0, h * 0.5, 0]} castShadow>
            <cylinderGeometry args={[0.02, 0.02, h, 8]} />
            <meshStandardMaterial color="#3a3a3a" />
          </mesh>
          <mesh position={[0, h, 0]} castShadow>
            <coneGeometry args={[w * 0.6, h * 0.18, 16, 1, true]} />
            <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.4} />
          </mesh>
          <LampLight position={[0, h * 0.95, 0]} intensity={6} distance={4} />
        </group>
      );
    case 'plant':
      return (
        <group>
          <mesh position={[0, h * 0.15, 0]} castShadow>
            <cylinderGeometry args={[w * 0.35, w * 0.28, h * 0.3, 12]} />
            <meshStandardMaterial color="#9c6b3f" />
          </mesh>
          <mesh position={[0, h * 0.62, 0]} castShadow>
            <sphereGeometry args={[w * 0.55, 12, 12]} />
            <meshStandardMaterial color={color} roughness={0.9} />
          </mesh>
        </group>
      );
    case 'rug':
      return (
        <mesh geometry={rugGeometry(w, d, round)} receiveShadow>
          <meshStandardMaterial map={sceneTexture('weave', 'rug', 1 / RUG_TILE)} {...(RUG_RELIEF ? RUG_RELIEF_PROPS() : null)} color={color} vertexColors roughness={1} {...floorShade} />
        </mesh>
      );
    // ---- garden shapes ------------------------------------------------------
    // Generated rather than modelled: see getFoliageTexture for why scanned
    // trees cannot ship (36MB each after full compression) and low-poly ones
    // clash with the photoreal furniture.
    case 'tree': {
      const canopy = getFoliageTexture(color);
      const bark = getBarkTexture('#6b5136');
      const trunkH = h * 0.42;
      const r = Math.max(w, d) / 2;
      // The crown is one merged mesh of nine bumpy, overlapping lobes (see
      // canopyGeometry): an irregular silhouette, and shading baked into its
      // vertex colours so it has depth on tiers with no shadows at all.
      return (
        <group>
          <mesh position={[0, (trunkH + r * 0.3) / 2, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[w * 0.05, w * 0.11, trunkH + r * 0.3, 10]} />
            <meshStandardMaterial map={bark} roughness={0.95} />
          </mesh>
          <mesh
            geometry={canopyGeometry()}
            position={[0, trunkH + r * 0.62, 0]}
            rotation={[0, seed, 0]}
            scale={r * 1.02}
            castShadow
            receiveShadow
          >
            <meshStandardMaterial map={canopy} vertexColors roughness={1} />
          </mesh>
        </group>
      );
    }
    case 'hedge': {
      const leaf = sceneTexture('hedge', 'item', 1.1);
      // One softly rounded, slightly lumpy block (see hedgeGeometry) instead
      // of a sharp box with a lid: a clipped hedge, not a painted crate.
      return (
        <mesh geometry={hedgeGeometry(w, h, d)} castShadow receiveShadow>
          <meshStandardMaterial map={leaf} color={tintOver(color, '#3f6b3a')} vertexColors roughness={1} />
        </mesh>
      );
    }
    case 'parasol': {
      const r = Math.max(w, d) / 2;
      return (
        <group>
          <mesh position={[0, h * 0.02, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[r * 0.34, r * 0.38, h * 0.04, 16]} />
            <meshStandardMaterial color="#5a5a5e" roughness={0.7} metalness={0.3} />
          </mesh>
          <mesh position={[0, h * 0.5, 0]} castShadow>
            <cylinderGeometry args={[w * 0.02, w * 0.02, h, 10]} />
            <meshStandardMaterial color="#8a7a62" roughness={0.6} metalness={0.2} />
          </mesh>
          <mesh position={[0, h * 0.86, 0]} castShadow receiveShadow>
            <coneGeometry args={[r, h * 0.22, 10, 1, true]} />
            <meshStandardMaterial color={color} roughness={0.85} side={THREE.DoubleSide} />
          </mesh>
        </group>
      );
    }
    case 'lounger': {
      // Head end raised: a flat slab is a bed, the incline is what makes it read
      // as a sun lounger from across the garden.
      const legH = h * 0.32;
      const deck = h * 0.10;
      return (
        <group>
          {[-1, 1].map((s) => (
            <mesh key={s} position={[s * w * 0.36, legH / 2, 0]} castShadow>
              <boxGeometry args={[w * 0.06, legH, d * 0.86]} />
              <meshStandardMaterial color="#6f6f74" roughness={0.6} metalness={0.35} />
            </mesh>
          ))}
          <mesh position={[0, legH + deck / 2, d * 0.12]} castShadow receiveShadow>
            <boxGeometry args={[w, deck, d * 0.72]} />
            <meshStandardMaterial color={color} roughness={0.9} />
          </mesh>
          <mesh
            position={[0, legH + h * 0.26, -d * 0.30]}
            rotation={[-Math.PI / 3.1, 0, 0]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[w, deck, d * 0.44]} />
            <meshStandardMaterial color={color} roughness={0.9} />
          </mesh>
        </group>
      );
    }
    case 'bbq': {
      const legH = h * 0.42;
      return (
        <group>
          {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz], i) => (
            <mesh key={i} position={[sx * w * 0.32, legH / 2, sz * d * 0.28]} castShadow>
              <cylinderGeometry args={[w * 0.035, w * 0.035, legH, 8]} />
              <meshStandardMaterial color="#3f3f43" roughness={0.5} metalness={0.5} />
            </mesh>
          ))}
          <mesh position={[0, legH + h * 0.12, 0]} castShadow receiveShadow>
            <boxGeometry args={[w, h * 0.24, d]} />
            <meshStandardMaterial color={color} roughness={0.45} metalness={0.55} />
          </mesh>
          {/* Domed lid — the single feature that says "barbecue" and not "cart". */}
          <mesh position={[0, legH + h * 0.24, 0]} castShadow>
            <sphereGeometry args={[Math.max(w, d) * 0.5, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2]} />
            <meshStandardMaterial color={color} roughness={0.35} metalness={0.6} />
          </mesh>
          <mesh position={[0, legH + h * 0.24 + Math.max(w, d) * 0.5, 0]} castShadow>
            <sphereGeometry args={[w * 0.05, 8, 6]} />
            <meshStandardMaterial color="#2a2a2e" roughness={0.6} />
          </mesh>
        </group>
      );
    }
    case 'tv':
      return <Television w={w} d={d} h={h} color={color} />;
    case 'fridge': {
      // Modern two-door: tall fridge over a shorter freezer, brushed-metal body
      // with a slim seam and two vertical bar handles.
      const upH = h * 0.6;
      const loH = h * 0.34;
      const upCy = h - upH * 0.5 - h * 0.02;
      const loCy = loH * 0.5 + h * 0.02;
      return (
        <group>
          {/* stainless body */}
          <Box w={w} d={d} h={h} y={h * 0.5} color={color} roughness={0.3} metalness={0.6} />
          {/* door fronts, slightly proud + a touch darker for definition */}
          <mesh position={[0, upCy, d * 0.5 + 0.004]}>
            <planeGeometry args={[w * 0.94, upH]} />
            <meshStandardMaterial color={shade(color, -6)} roughness={0.28} metalness={0.6} />
          </mesh>
          <mesh position={[0, loCy, d * 0.5 + 0.004]}>
            <planeGeometry args={[w * 0.94, loH]} />
            <meshStandardMaterial color={shade(color, -6)} roughness={0.28} metalness={0.6} />
          </mesh>
          {/* vertical bar handles near the centre seam */}
          <Box w={w * 0.03} d={d * 0.05} h={upH * 0.7} y={upCy} dx={w * 0.38} dz={d * 0.53} color={'#9aa0a6'} roughness={0.25} metalness={0.8} />
          <Box w={w * 0.03} d={d * 0.05} h={loH * 0.6} y={loCy} dx={w * 0.38} dz={d * 0.53} color={'#9aa0a6'} roughness={0.25} metalness={0.8} />
        </group>
      );
    }
    case 'toilet':
      return (
        <group>
          <Box w={w} d={d * 0.5} h={h} y={h * 0.5} dz={-d * 0.25} color={color} />
          <mesh position={[0, h * 0.4, d * 0.1]} castShadow>
            <cylinderGeometry args={[w * 0.45, w * 0.4, h * 0.5, 16]} />
            <meshStandardMaterial color={color} roughness={0.3} />
          </mesh>
        </group>
      );
    case 'bathtub':
      return (
        <group>
          <Box w={w} d={d} h={h} y={h * 0.5} color={color} />
          <mesh position={[0, h * 0.7, 0]}>
            <boxGeometry args={[w * 0.85, h * 0.5, d * 0.8]} />
            <meshStandardMaterial color="#cfe6f0" />
          </mesh>
        </group>
      );
    case 'door':
      return <Box w={w} d={d} h={h} y={h * 0.5} color={color} />;
    case 'window':
      return (
        <mesh position={[0, h * 0.5 + 0.9, 0]}>
          <boxGeometry args={[w, h, d]} />
          <meshStandardMaterial color={color} transparent opacity={0.4} roughness={0.1} metalness={0.2} />
        </mesh>
      );
    case 'bookshelf': {
      const shelves = Math.max(3, Math.round(h / 0.4));
      const t = h * 0.012; // shelf thickness
      const sideT = w * 0.06;
      const items: ReactNode[] = [];
      // sides, top, bottom, back
      items.push(<Box key="ls" w={sideT} d={d} h={h} y={h * 0.5} dx={-w * 0.5 + sideT * 0.5} color={color} />);
      items.push(<Box key="rs" w={sideT} d={d} h={h} y={h * 0.5} dx={w * 0.5 - sideT * 0.5} color={color} />);
      items.push(<Box key="bk" w={w} d={d * 0.06} h={h} y={h * 0.5} dz={-d * 0.47} color={shade(color, -25)} />);
      for (let i = 0; i <= shelves; i++) {
        const sy = (i / shelves) * h;
        items.push(<Box key={`sh${i}`} w={w - sideT * 2} d={d * 0.9} h={t} y={Math.min(h - t * 0.5, Math.max(t * 0.5, sy))} color={shade(color, 12)} />);
      }
      // a few colored "books" on alternating shelves
      const bookColors = ['#a23b3b', '#3b6ea2', '#3ba25b', '#a2913b', '#7a3ba2'];
      for (let i = 1; i < shelves; i += 1) {
        if (i % 1 !== 0) continue;
        const sy = (i / shelves) * h + t;
        const bw = (w - sideT * 2) * 0.7;
        items.push(
          <Box key={`bk${i}`} w={bw} d={d * 0.7} h={(h / shelves) * 0.7} y={sy + (h / shelves) * 0.35}
            dx={-(w - sideT * 2) * 0.08} color={bookColors[i % bookColors.length]} roughness={0.85} />,
        );
      }
      return <group>{items}</group>;
    }
    case 'crib':
      return (
        <group>
          {/* mattress base */}
          <Box w={w * 0.92} d={d * 0.92} h={h * 0.18} y={h * 0.4} color={'#f3ecdd'} roughness={0.9} />
          {/* rails (slatted look via thin top/bottom rails) */}
          <Box w={w} d={d * 0.05} h={h * 0.06} y={h * 0.95} dz={-d * 0.47} color={color} />
          <Box w={w} d={d * 0.05} h={h * 0.06} y={h * 0.95} dz={d * 0.47} color={color} />
          <Box w={w * 0.05} d={d} h={h * 0.06} y={h * 0.95} dx={-w * 0.47} color={color} />
          <Box w={w * 0.05} d={d} h={h * 0.06} y={h * 0.95} dx={w * 0.47} color={color} />
          {/* corner posts */}
          <FourLegs w={w} d={d} h={h} y={h * 0.5} color={color} inset={0.47} thick={0.06} />
        </group>
      );
    case 'pendant':
      return (
        <group>
          {/* cord up to the ceiling rose */}
          <mesh position={[0, h * 1.2, 0]}>
            <cylinderGeometry args={[0.006, 0.006, h * 1.4, 6]} />
            <meshStandardMaterial color="#222" />
          </mesh>
          {/* shade */}
          <mesh position={[0, h * 0.5, 0]} castShadow>
            <coneGeometry args={[w * 0.5, h * 0.7, 20, 1, true]} />
            <meshStandardMaterial color={color} side={2} roughness={0.5} metalness={0.3} />
          </mesh>
          {/* bulb */}
          <mesh position={[0, h * 0.3, 0]}>
            <sphereGeometry args={[w * 0.16, 12, 12]} />
            <meshStandardMaterial color="#fff6d8" emissive="#ffe9b0" emissiveIntensity={1.4} />
          </mesh>
          <LampLight position={[0, h * 0.25, 0]} intensity={8} distance={5} castShadow />
        </group>
      );
    case 'ceiling_light':
      return (
        <group>
          <mesh position={[0, h * 0.4, 0]}>
            <cylinderGeometry args={[w * 0.5, w * 0.5, h, 24]} />
            <meshStandardMaterial color={color} emissive="#fff4d6" emissiveIntensity={0.8} roughness={0.4} />
          </mesh>
          <LampLight position={[0, 0, 0]} intensity={7} distance={6} color="#fff1d0" />
        </group>
      );
    case 'desk_lamp':
      return (
        <group>
          {/* base */}
          <mesh position={[0, h * 0.04, 0]} castShadow>
            <cylinderGeometry args={[w * 0.45, w * 0.5, h * 0.08, 16]} />
            <meshStandardMaterial color={shade(color, -10)} roughness={0.4} metalness={0.3} />
          </mesh>
          {/* arm */}
          <mesh position={[0, h * 0.45, -d * 0.05]} rotation={[0.25, 0, 0]} castShadow>
            <cylinderGeometry args={[w * 0.06, w * 0.06, h * 0.8, 8]} />
            <meshStandardMaterial color={color} roughness={0.4} metalness={0.4} />
          </mesh>
          {/* head */}
          <mesh position={[0, h * 0.85, d * 0.18]} rotation={[1.0, 0, 0]} castShadow>
            <coneGeometry args={[w * 0.45, h * 0.35, 16, 1, true]} />
            <meshStandardMaterial color={color} side={2} emissive="#ffe9b0" emissiveIntensity={0.5} roughness={0.5} />
          </mesh>
          <LampLight position={[0, h * 0.8, d * 0.3]} intensity={3} distance={2.5} />
        </group>
      );
    case 'led_strip': {
      // A slim luminous bar (under-cabinet / shelf accent). `color` tints it.
      const glow = color || '#ffd9a0';
      return (
        <group>
          <mesh position={[0, h / 2, 0]}>
            <boxGeometry args={[w, Math.max(h, 0.03), d * 0.5]} />
            <meshStandardMaterial color={glow} emissive={glow} emissiveIntensity={2.2} />
          </mesh>
          <LampLight position={[0, -h, 0]} intensity={3} distance={Math.max(2, w * 3)} color={glow} />
        </group>
      );
    }
    case 'cove_light': {
      // Niche / cove up-light: a recessed channel washing the wall above it.
      const glow = color || '#ffe6c0';
      return (
        <group>
          <mesh position={[0, h / 2, 0]}>
            <boxGeometry args={[w, h, d]} />
            <meshStandardMaterial color="#2a2c31" roughness={0.7} />
          </mesh>
          <mesh position={[0, h * 0.9, d * 0.1]}>
            <boxGeometry args={[w * 0.9, h * 0.25, d * 0.3]} />
            <meshStandardMaterial color={glow} emissive={glow} emissiveIntensity={2.4} />
          </mesh>
          <LampLight position={[0, h * 2, 0]} intensity={5} distance={Math.max(3, w * 4)} color={glow} />
        </group>
      );
    }
    case 'elec_socket':
    case 'elec_socket_double':
    case 'elec_switch':
    case 'elec_data': {
      // A real-size faceplate on the wall face: the footprint (w, d) is only the
      // size of the plan symbol, so the plate ignores it. The item backs onto
      // the wall at -d/2.
      const double = shape === 'elec_socket_double';
      const pw = double ? 0.146 : 0.086;
      const ph = 0.086;
      const z = -d / 2 + 0.006;
      const dark = '#3b3f45';
      return (
        <group position={[0, h / 2, z]}>
          <mesh castShadow>
            <boxGeometry args={[pw, ph, 0.012]} />
            <meshStandardMaterial color={color || '#f4f4f2'} roughness={0.45} />
          </mesh>
          {shape === 'elec_switch' && (
            <mesh position={[0, 0, 0.009]}>
              <boxGeometry args={[0.03, 0.045, 0.008]} />
              <meshStandardMaterial color="#ffffff" roughness={0.35} />
            </mesh>
          )}
          {shape === 'elec_data' && (
            <mesh position={[0, -0.008, 0.007]}>
              <boxGeometry args={[0.018, 0.014, 0.004]} />
              <meshStandardMaterial color={dark} roughness={0.6} />
            </mesh>
          )}
          {(shape === 'elec_socket' || double) && (double ? [-0.034, 0.034] : [0]).map((x) => (
            <group key={x} position={[x, 0, 0.007]}>
              <mesh rotation={[Math.PI / 2, 0, 0]}>
                <cylinderGeometry args={[0.02, 0.02, 0.004, 20]} />
                <meshStandardMaterial color="#e6e6e3" roughness={0.5} />
              </mesh>
              {[-0.009, 0.009].map((px) => (
                <mesh key={px} position={[px, 0, 0.003]} rotation={[Math.PI / 2, 0, 0]}>
                  <cylinderGeometry args={[0.0028, 0.0028, 0.003, 10]} />
                  <meshStandardMaterial color={dark} roughness={0.7} />
                </mesh>
              ))}
            </group>
          ))}
        </group>
      );
    }
    case 'elec_light': {
      // A ceiling rose: marks where a light fitting goes. Not a light source.
      return (
        <mesh position={[0, h * 0.5, 0]} castShadow>
          <cylinderGeometry args={[0.05, 0.055, h, 24]} />
          <meshStandardMaterial color={color || '#f4f4f2'} roughness={0.5} />
        </mesh>
      );
    }
    case 'elec_panel': {
      // Fuse box: a shallow cabinet with a door seam and a row of breakers.
      return (
        <group position={[0, h / 2, 0]}>
          <mesh castShadow>
            <boxGeometry args={[w, h, d]} />
            <meshStandardMaterial color={color || '#d9dbde'} roughness={0.5} metalness={0.2} />
          </mesh>
          <mesh position={[0, 0, d / 2 + 0.003]}>
            <boxGeometry args={[w * 0.86, h * 0.9, 0.006]} />
            <meshStandardMaterial color="#eceef0" roughness={0.45} />
          </mesh>
          <mesh position={[0, h * 0.12, d / 2 + 0.008]}>
            <boxGeometry args={[w * 0.6, h * 0.12, 0.006]} />
            <meshStandardMaterial color="#3b3f45" roughness={0.6} />
          </mesh>
        </group>
      );
    }
    case 'radiator':
      return <Radiator w={w} d={d} h={h} color={color} floorDrop={floorDrop} />;
    case 'ext_wall_light':
      return <ExtWallLight w={w} d={d} h={h} floorDrop={floorDrop} />;
    case 'ext_bollard':
      return <ExtBollard w={w} h={h} />;
    case 'ext_uplight':
      return <ExtUplight w={w} h={h} />;
    case 'sconce': {
      // Wall sconce: a small shade throwing light up and down.
      const glow = color || '#ffe9c0';
      return (
        <group>
          <mesh position={[0, h / 2, -d * 0.3]} castShadow>
            <boxGeometry args={[w * 0.4, h * 0.5, d * 0.3]} />
            <meshStandardMaterial color="#4a4a50" roughness={0.5} metalness={0.4} />
          </mesh>
          <mesh position={[0, h / 2, 0]}>
            <cylinderGeometry args={[w * 0.4, w * 0.5, h * 0.7, 16, 1, true]} />
            <meshStandardMaterial color={glow} emissive={glow} emissiveIntensity={1.2} side={2} roughness={0.5} />
          </mesh>
          <LampLight position={[0, h * 0.5, d * 0.2]} intensity={4} distance={3.5} color={glow} />
        </group>
      );
    }
    case 'spotlight': {
      // Recessed ceiling spot / downlight.
      const glow = '#fff4e0';
      return (
        <group>
          <mesh position={[0, h * 0.5, 0]}>
            <cylinderGeometry args={[w * 0.5, w * 0.5, h, 20]} />
            <meshStandardMaterial color="#d8dade" roughness={0.4} metalness={0.5} />
          </mesh>
          <mesh position={[0, h * 0.02, 0]}>
            <cylinderGeometry args={[w * 0.38, w * 0.38, h * 0.1, 20]} />
            <meshStandardMaterial color={glow} emissive={glow} emissiveIntensity={2.6} />
          </mesh>
          <LampLight position={[0, -h * 0.3, 0]} intensity={6} distance={5} color={glow} />
        </group>
      );
    }
    case 'mirror':
      return (
        <group>
          {/* frame */}
          <Box w={w} d={d} h={h} y={h * 0.5} color={shade(color, -60)} roughness={0.5} metalness={0.4} />
          {/* glass */}
          <mesh position={[0, h * 0.5, d * 0.55]}>
            <planeGeometry args={[w * 0.88, h * 0.9]} />
            <meshStandardMaterial color="#dfeef4" roughness={0.05} metalness={0.9} envMapIntensity={1} />
          </mesh>
        </group>
      );
    case 'wall_art':
      return (
        <group>
          <Box w={w} d={d} h={h} y={h * 0.5} color={shade(color, -50)} roughness={0.5} />
          <mesh position={[0, h * 0.5, d * 0.55]}>
            <planeGeometry args={[w * 0.86, h * 0.86]} />
            <meshStandardMaterial color={color} roughness={0.85} />
          </mesh>
        </group>
      );
    case 'exhaust_fan': {
      // Wall exhaust fan: a square housing, a dark round opening, three
      // blades on a hub and a ring of grille bars across the front.
      const r = Math.min(w, h) * 0.38;
      const zf = d / 2;
      return (
        <group>
          <Box w={w} d={d * 0.7} h={h} y={h / 2} dz={-d * 0.15} color={color} roughness={0.5} />
          <mesh position={[0, h / 2, zf - d * 0.3 + 0.002]}>
            <circleGeometry args={[r, 28]} />
            <meshStandardMaterial color="#1e2024" roughness={0.8} />
          </mesh>
          {[0, 1, 2].map((i) => (
            <mesh key={i} position={[0, h / 2, zf - d * 0.3 + 0.008]} rotation={[0, 0, (i * Math.PI * 2) / 3 + 0.3]}>
              <boxGeometry args={[r * 0.36, r * 1.7, 0.004]} />
              <meshStandardMaterial color={shade(color, -25)} roughness={0.5} />
            </mesh>
          ))}
          <mesh position={[0, h / 2, zf - d * 0.3 + 0.012]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[r * 0.18, r * 0.18, 0.012, 16]} />
            <meshStandardMaterial color={shade(color, -10)} roughness={0.4} />
          </mesh>
          {/* Grille: concentric rings standing proud of the opening. */}
          {[0.45, 0.75, 1].map((k) => (
            <mesh key={k} position={[0, h / 2, zf - d * 0.3 + 0.016]}>
              <torusGeometry args={[r * k, 0.0025, 4, 32]} />
              <meshStandardMaterial color={color} roughness={0.4} metalness={0.2} />
            </mesh>
          ))}
        </group>
      );
    }
    case 'ac_split': {
      // Indoor split air conditioner: a rounded white body high on the wall,
      // a dark louvre slot along the bottom front and a small status light.
      const zf = d / 2;
      return (
        <group>
          <Box w={w} d={d * 0.8} h={h * 0.82} y={h * 0.55} dz={-d * 0.1} color={color} roughness={0.35} />
          {/* The curved front lip that folds under to the outlet. */}
          <mesh position={[0, h * 0.18, zf * 0.55]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[h * 0.16, h * 0.16, w * 0.995, 20, 1, false, 0, Math.PI]} />
            <meshStandardMaterial color={color} roughness={0.35} side={THREE.DoubleSide} />
          </mesh>
          <mesh position={[0, h * 0.12, zf * 0.62]} rotation={[-0.5, 0, 0]}>
            <boxGeometry args={[w * 0.86, h * 0.06, 0.004]} />
            <meshStandardMaterial color="#2a2d31" roughness={0.7} />
          </mesh>
          <mesh position={[0, h * 0.55, zf - d * 0.1 + 0.002]}>
            <planeGeometry args={[w * 0.96, 0.003]} />
            <meshStandardMaterial color={shade(color, -18)} roughness={0.5} />
          </mesh>
          <mesh position={[w * 0.38, h * 0.32, zf - d * 0.1 + 0.003]}>
            <circleGeometry args={[0.004, 10]} />
            <meshStandardMaterial color="#5fd27a" emissive="#5fd27a" emissiveIntensity={1.5} />
          </mesh>
        </group>
      );
    }
    case 'shoe_rack': {
      // Open rack: two sides, a top and sloping shelves with pairs of shoes.
      const rows = Math.max(2, Math.round(h / 0.28));
      const sideT = Math.min(0.025, w * 0.05);
      const inner = w - sideT * 2;
      const pairs = Math.max(1, Math.floor(inner / 0.26));
      const shoeColors = ['#2b2b30', '#7a4a2a', '#e8e6e1', '#3b5a7a', '#8a2f2f'];
      const items: ReactNode[] = [
        <Box key="ls" w={sideT} d={d} h={h} y={h * 0.5} dx={-w * 0.5 + sideT * 0.5} color={color} />,
        <Box key="rs" w={sideT} d={d} h={h} y={h * 0.5} dx={w * 0.5 - sideT * 0.5} color={color} />,
        <Box key="tp" w={w} d={d} h={0.02} y={h - 0.01} color={shade(color, 10)} />,
      ];
      for (let i = 0; i < rows; i++) {
        const sy = ((i + 0.3) / rows) * (h - 0.04);
        const shoes: ReactNode[] = [];
        for (let p = 0; p < pairs; p++) {
          const cx = -inner / 2 + (inner * (p + 0.5)) / pairs;
          const c = shoeColors[(i * 2 + p) % shoeColors.length];
          for (const side of [-1, 1]) {
            shoes.push(
              <mesh key={`${p}-${side}`} position={[cx + side * 0.055, 0.04, 0]} castShadow>
                <boxGeometry args={[0.085, 0.065, d * 0.72]} />
                <meshStandardMaterial color={c} roughness={0.8} />
              </mesh>,
            );
          }
        }
        items.push(
          <group key={`row${i}`} position={[0, sy, 0]} rotation={[0.2, 0, 0]}>
            <mesh castShadow receiveShadow>
              <boxGeometry args={[inner, 0.012, d * 0.94]} />
              <meshStandardMaterial color={shade(color, 14)} roughness={0.7} />
            </mesh>
            {shoes}
          </group>,
        );
      }
      return <group>{items}</group>;
    }
    case 'showcase': {
      // Crockery unit: glass doors over shelves of plates, bowls and cups. A
      // tall one stands on a closed cupboard; a short one is all glass and
      // hangs on the wall.
      const tall = h > 1.2;
      const frame = Math.min(0.03, w * 0.05);
      const zf = d / 2;
      const inner = w - frame * 2;
      const baseH = tall ? h * 0.36 : 0;
      const g0 = baseH + frame;
      const g1 = h - frame;
      const levels = Math.max(2, Math.round((g1 - g0) / 0.33));
      const pieces = Math.max(2, Math.floor(inner / 0.24));
      const glaze = ['#f6f4ee', '#dfe9ec', '#f1dcc9', '#cfe0d2'];
      const items: ReactNode[] = [
        <Box key="bk" w={w} d={d * 0.06} h={h} y={h * 0.5} dz={-d * 0.47} color={shade(color, -22)} />,
        <Box key="ls" w={frame} d={d} h={h} y={h * 0.5} dx={-w * 0.5 + frame * 0.5} color={color} />,
        <Box key="rs" w={frame} d={d} h={h} y={h * 0.5} dx={w * 0.5 - frame * 0.5} color={color} />,
        <Box key="tp" w={w} d={d} h={frame} y={h - frame * 0.5} color={color} />,
        <Box key="bt" w={w} d={d} h={frame} y={baseH + frame * 0.5} color={color} />,
      ];
      if (tall) {
        items.push(<Box key="cb" w={inner} d={d * 0.96} h={baseH} y={baseH * 0.5} color={shade(color, 8)} />);
        items.push(<Box key="cg" w={0.005} d={0.004} h={baseH * 0.92} y={baseH * 0.5} dz={zf * 0.96 + 0.002} color={shade(color, -35)} />);
        for (const side of [-1, 1]) {
          items.push(<Box key={`ch${side}`} w={0.012} d={0.016} h={baseH * 0.22} y={baseH * 0.6} dx={side * 0.035} dz={zf * 0.96 + 0.008} color="#c9c4b8" roughness={0.3} metalness={0.7} />);
        }
      }
      for (let i = 0; i < levels; i++) {
        const sy = g0 + ((g1 - g0) * i) / levels;
        if (i > 0) {
          items.push(
            <mesh key={`sh${i}`} position={[0, sy, -d * 0.03]}>
              <boxGeometry args={[inner, 0.008, d * 0.84]} />
              <meshStandardMaterial color="#dfe9ec" roughness={0.1} transparent opacity={0.55} />
            </mesh>,
          );
        }
        for (let p = 0; p < pieces; p++) {
          const cx = -inner / 2 + (inner * (p + 0.5)) / pieces;
          const kind = (i + p) % 3;
          const c = glaze[(i * 3 + p) % glaze.length];
          // A stack of plates, a bowl, or a cup.
          const [rTop, rBottom, ph] = kind === 0 ? [0.085, 0.085, 0.045] : kind === 1 ? [0.07, 0.04, 0.06] : [0.035, 0.03, 0.07];
          items.push(
            <mesh key={`c${i}-${p}`} position={[cx, sy + 0.006 + ph / 2, -d * 0.05]} castShadow>
              <cylinderGeometry args={[rTop, rBottom, ph, 18]} />
              <meshStandardMaterial color={c} roughness={0.25} />
            </mesh>,
          );
        }
      }
      // Glass doors, the stile between them and two small handles.
      items.push(
        <mesh key="gl" position={[0, (g0 + g1) / 2, zf - 0.006]}>
          <boxGeometry args={[inner, g1 - g0, 0.006]} />
          <meshStandardMaterial color="#cfe6f0" roughness={0.05} metalness={0.1} transparent opacity={0.2} depthWrite={false} />
        </mesh>,
      );
      items.push(<Box key="st" w={0.014} d={0.012} h={g1 - g0} y={(g0 + g1) / 2} dz={zf - 0.006} color={color} />);
      for (const side of [-1, 1]) {
        items.push(<Box key={`gh${side}`} w={0.01} d={0.016} h={Math.min(0.14, (g1 - g0) * 0.25)} y={(g0 + g1) / 2} dx={side * 0.03} dz={zf + 0.004} color="#c9c4b8" roughness={0.3} metalness={0.7} />);
      }
      return <group>{items}</group>;
    }
    case 'ac_outdoor': {
      // Outdoor condenser: a metal cabinet with a round fan grille on the
      // front-left and louvres on the right, on two feet.
      const r = Math.min(w * 0.3, h * 0.38);
      const zf = d / 2;
      const fx = -w / 2 + r + w * 0.06;
      const body = h * 0.92;
      return (
        <group>
          {[-1, 1].map((s) => (
            <Box key={s} w={0.05} d={d * 1.05} h={h * 0.08} y={h * 0.04} dx={s * w * 0.36} color="#55585c" roughness={0.6} />
          ))}
          <Box w={w} d={d} h={body} y={h * 0.08 + body / 2} color={color} roughness={0.45} metalness={0.15} />
          <mesh position={[fx, h * 0.08 + body / 2, zf + 0.002]}>
            <circleGeometry args={[r, 32]} />
            <meshStandardMaterial color="#26282c" roughness={0.8} />
          </mesh>
          {[0.35, 0.6, 0.85, 1].map((k) => (
            <mesh key={k} position={[fx, h * 0.08 + body / 2, zf + 0.006]}>
              <torusGeometry args={[r * k, 0.003, 4, 36]} />
              <meshStandardMaterial color="#c9cbce" roughness={0.4} metalness={0.4} />
            </mesh>
          ))}
          {[-1, 1].map((s) => (
            <mesh key={s} position={[fx, h * 0.08 + body / 2, zf + 0.006]} rotation={[0, 0, s > 0 ? Math.PI / 4 : -Math.PI / 4]}>
              <boxGeometry args={[r * 2, 0.005, 0.004]} />
              <meshStandardMaterial color="#c9cbce" roughness={0.4} metalness={0.4} />
            </mesh>
          ))}
          {Array.from({ length: 7 }, (_, i) => (
            <mesh key={i} position={[w * 0.3, h * 0.08 + body * (0.18 + i * 0.11), zf + 0.004]}>
              <boxGeometry args={[w * 0.28, 0.008, 0.006]} />
              <meshStandardMaterial color={shade(color, -30)} roughness={0.6} />
            </mesh>
          ))}
        </group>
      );
    }
    case 'curtains':
      return (
        <group>
          {/* rod */}
          <mesh position={[0, h * 0.99, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[w * 0.02, w * 0.02, w * 1.04, 8]} />
            <meshStandardMaterial color="#5a5a5a" metalness={0.5} roughness={0.4} />
          </mesh>
          {/* folded panels: several thin vertical pleats */}
          {Array.from({ length: 10 }).map((_, i) => {
            const fx = (i / 9 - 0.5) * w * 0.94;
            const fd = (i % 2 === 0 ? 1 : -1) * d * 0.18;
            return (
              <Box key={i} w={w * 0.12} d={d * 0.2} h={h * 0.96} y={h * 0.48} dx={fx} dz={fd}
                color={i % 2 === 0 ? color : shade(color, -18)} roughness={0.95} />
            );
          })}
        </group>
      );
    case 'stove':
      return (
        <group>
          {/* body */}
          <Box w={w} d={d} h={h} y={h * 0.5} color={color} roughness={0.4} metalness={0.3} />
          {/* oven door / window */}
          <mesh position={[0, h * 0.32, d * 0.51]}>
            <planeGeometry args={[w * 0.8, h * 0.45]} />
            <meshStandardMaterial color="#1a1a1f" roughness={0.2} metalness={0.5} />
          </mesh>
          {/* control panel */}
          <Box w={w} d={d * 0.96} h={h * 0.08} y={h * 0.66} dz={-d * 0.02} color={shade(color, -25)} />
          {/* cooktop */}
          <Box w={w * 0.98} d={d * 0.98} h={h * 0.02} y={h * 1.0} color={'#26262b'} roughness={0.3} />
          {/* burners */}
          {([[-1, -1], [1, -1], [-1, 1], [1, 1]] as Array<[number, number]>).map(([sx, sz], i) => (
            <mesh key={i} position={[sx * w * 0.26, h * 1.01, sz * d * 0.26]} rotation={[-Math.PI / 2, 0, 0]}>
              <ringGeometry args={[w * 0.06, w * 0.14, 20]} />
              <meshStandardMaterial color="#3a3a40" roughness={0.4} metalness={0.5} side={2} />
            </mesh>
          ))}
        </group>
      );
    case 'sink':
      return (
        <group>
          {/* counter / cabinet body */}
          <Box w={w} d={d} h={h * 0.9} y={h * 0.45} color={color} roughness={0.5} />
          {/* counter top */}
          <Box w={w} d={d} h={h * 0.06} y={h * 0.92} color={shade(color, -8)} roughness={0.35} />
          {/* basin (recessed) */}
          <mesh position={[0, h * 0.86, 0]}>
            <boxGeometry args={[w * 0.55, h * 0.16, d * 0.6]} />
            <meshStandardMaterial color="#cfd6da" roughness={0.2} metalness={0.4} />
          </mesh>
          {/* faucet */}
          <mesh position={[0, h * 1.0, -d * 0.28]} castShadow>
            <cylinderGeometry args={[w * 0.03, w * 0.03, h * 0.2, 8]} />
            <meshStandardMaterial color="#b8bcc0" metalness={0.8} roughness={0.2} />
          </mesh>
          <mesh position={[0, h * 1.1, -d * 0.18]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[w * 0.025, w * 0.025, d * 0.22, 8]} />
            <meshStandardMaterial color="#b8bcc0" metalness={0.8} roughness={0.2} />
          </mesh>
        </group>
      );
    case 'vanity':
      return (
        <group>
          {/* cabinet */}
          <Box w={w} d={d} h={h * 0.85} y={h * 0.425} color={color} roughness={0.6} />
          {/* counter */}
          <Box w={w * 1.02} d={d * 1.02} h={h * 0.07} y={h * 0.88} color={'#e9e6df'} roughness={0.3} />
          {/* basin */}
          <mesh position={[0, h * 0.9, 0]}>
            <cylinderGeometry args={[w * 0.18, w * 0.14, h * 0.1, 18]} />
            <meshStandardMaterial color="#f2f4f6" roughness={0.2} />
          </mesh>
          {/* faucet */}
          <mesh position={[0, h * 1.0, -d * 0.25]}>
            <cylinderGeometry args={[w * 0.02, w * 0.02, h * 0.16, 8]} />
            <meshStandardMaterial color="#b8bcc0" metalness={0.8} roughness={0.2} />
          </mesh>
        </group>
      );
    case 'cabinets':
      return (
        <group>
          {/* body */}
          <Box w={w} d={d} h={h * 0.9} y={h * 0.45} color={color} roughness={0.6} />
          {/* counter top */}
          <Box w={w * 1.02} d={d * 1.04} h={h * 0.08} y={h * 0.94} color={shade(color, -30)} roughness={0.35} />
          {/* doors split */}
          <mesh position={[-w * 0.25, h * 0.45, d * 0.51]}>
            <planeGeometry args={[w * 0.44, h * 0.78]} />
            <meshStandardMaterial color={shade(color, -12)} roughness={0.55} />
          </mesh>
          <mesh position={[w * 0.25, h * 0.45, d * 0.51]}>
            <planeGeometry args={[w * 0.44, h * 0.78]} />
            <meshStandardMaterial color={shade(color, -12)} roughness={0.55} />
          </mesh>
          {/* handles */}
          <Box w={w * 0.015} d={d * 0.04} h={h * 0.18} y={h * 0.45} dx={-w * 0.05} dz={d * 0.54} color={'#888'} metalness={0.7} />
          <Box w={w * 0.015} d={d * 0.04} h={h * 0.18} y={h * 0.45} dx={w * 0.05} dz={d * 0.54} color={'#888'} metalness={0.7} />
        </group>
      );
    case 'counter': {
      // Base run / island: recessed toe-kick, cabinet body, an overhanging
      // countertop, and evenly split door fronts with bar handles. Sized from
      // the footprint so a 2 m counter reads as ~4 doors, an island fewer.
      const toeH = h * 0.1;
      const topH = h * 0.05;
      const bodyH = h - toeH - topH;
      const bodyCy = toeH + bodyH * 0.5;
      const doors = Math.max(1, Math.min(6, Math.round(w / 0.55)));
      const doorW = (w * 0.96) / doors;
      return (
        <group>
          {/* toe kick */}
          <Box w={w * 0.94} d={d * 0.88} h={toeH} y={toeH * 0.5} color={'#38352f'} roughness={0.85} />
          {/* cabinet body */}
          <Box w={w} d={d} h={bodyH} y={bodyCy} color={color} roughness={0.55} />
          {/* countertop with a slight overhang all round */}
          <Box w={w * 1.02} d={d * 1.06} h={topH} y={toeH + bodyH + topH * 0.5} color={shade(color, -32)} roughness={0.28} metalness={0.12} />
          {/* door fronts + handles */}
          {Array.from({ length: doors }).map((_, i) => {
            const cx = -w * 0.48 + doorW * (i + 0.5);
            return (
              <group key={i}>
                <mesh position={[cx, bodyCy, d * 0.5 + 0.004]}>
                  <planeGeometry args={[doorW * 0.9, bodyH * 0.9]} />
                  <meshStandardMaterial color={shade(color, -10)} roughness={0.6} />
                </mesh>
                <Box w={doorW * 0.06} d={d * 0.04} h={bodyH * 0.16} y={toeH + bodyH * 0.82} dx={cx + doorW * 0.34} dz={d * 0.54} color={'#8a9096'} roughness={0.3} metalness={0.75} />
              </group>
            );
          })}
        </group>
      );
    }
    case 'dishwasher':
    case 'washer':
      return (
        <group>
          <Box w={w} d={d} h={h} y={h * 0.5} color={color} roughness={0.35} metalness={0.3} />
          {/* door */}
          <mesh position={[0, h * 0.48, d * 0.51]}>
            <planeGeometry args={[w * 0.82, h * 0.7]} />
            <meshStandardMaterial color={shade(color, -18)} roughness={0.3} metalness={0.2} />
          </mesh>
          {/* round window for washer */}
          {shape === 'washer' && (
            <mesh position={[0, h * 0.45, d * 0.52]}>
              <circleGeometry args={[w * 0.28, 24]} />
              <meshStandardMaterial color="#2a3a44" roughness={0.1} metalness={0.6} />
            </mesh>
          )}
          {/* control strip */}
          <Box w={w * 0.96} d={d * 0.02} h={h * 0.08} y={h * 0.9} dz={d * 0.5} color={shade(color, -30)} />
        </group>
      );
    case 'shower':
      return (
        <group>
          {/* tray */}
          <Box w={w} d={d} h={h * 0.04} y={h * 0.02} color={'#e6ebee'} roughness={0.3} />
          {/* glass walls (two sides) */}
          <mesh position={[0, h * 0.5, d * 0.5]}>
            <boxGeometry args={[w, h, 0.01]} />
            <meshStandardMaterial color="#cfe6ee" transparent opacity={0.22} roughness={0.05} metalness={0.2} />
          </mesh>
          <mesh position={[-w * 0.5, h * 0.5, 0]}>
            <boxGeometry args={[0.01, h, d]} />
            <meshStandardMaterial color="#cfe6ee" transparent opacity={0.22} roughness={0.05} metalness={0.2} />
          </mesh>
          {/* shower head */}
          <mesh position={[w * 0.3, h * 0.92, -d * 0.3]}>
            <cylinderGeometry args={[w * 0.1, w * 0.1, h * 0.03, 16]} />
            <meshStandardMaterial color="#b8bcc0" metalness={0.8} roughness={0.2} />
          </mesh>
        </group>
      );
    case 'monitor':
      return (
        <group>
          {/* screen */}
          <Box w={w} d={d * 0.2} h={h * 0.75} y={h * 0.7} color={'#15151a'} />
          <mesh position={[0, h * 0.7, d * 0.12]}>
            <planeGeometry args={[w * 0.92, h * 0.66]} />
            <meshStandardMaterial color="#1b3a6b" emissive="#16335f" emissiveIntensity={0.6} />
          </mesh>
          {/* stand neck + base */}
          <Box w={w * 0.06} d={d * 0.1} h={h * 0.35} y={h * 0.2} color={'#2a2a30'} />
          <Box w={w * 0.4} d={d} h={h * 0.04} y={h * 0.02} color={'#2a2a30'} />
        </group>
      );
    case 'stairs':
    case 'stairs_l':
    case 'stairs_u':
    case 'stairs_spiral':
      return <StairMesh shape={shape} w={w} d={d} h={h} color={color} mirrored={mirrored} railing={railing} supports={supports} clipY={clipY} cutY={cutY} />;
    case 'slab': {
      // w/d are metres here; the outline helpers work in the same unit.
      const pts = outlineCm(outline, w, d);
      return <ExtrudedOutline points={pts ?? rectCm(w, d)} h={h} color={color} ghost={ghost} />;
    }
    case 'disc':
      return <ExtrudedOutline points={discCm(w, d)} h={h} color={color} ghost={ghost} />;
    default:
      return <Box w={w} d={d} h={h} y={h * 0.5} color={color} />;
  }
}

/** Handrail height above the treads, and the sizes of its parts (m). */
const RAIL_HEIGHT = 0.9;
const RAIL_BAR = { w: 0.05, h: 0.04 };
const RAIL_NEWEL = 0.05;
const RAIL_BALUSTER = 0.02;
const RAIL_BALUSTER_EVERY = 0.125;

/**
 * Handrails for a stair: a bar that climbs with the treads, a post at every
 * corner of its line and slim balusters between, all merged into one geometry.
 * Each upright starts on the tread it stands over, so nothing hangs below a
 * step or stops short of one.
 */
function stairRailGeometry(plan: StairPlan, rails: StairRail[], rise: number): THREE.BufferGeometry | null {
  if (rails.length === 0) return null;
  const parts: THREE.BufferGeometry[] = [];
  /** Top of the tread under a plan point (m), or null where there is none. */
  const treadTop = (x: number, y: number): number | null => {
    const tread = plan.treads.find((t) => pointInPolygon({ x, y }, t.poly));
    return tread ? tread.level * rise : null;
  };
  const upright = (x: number, y: number, level: number, size: number, top: number) => {
    const base = treadTop(x, y) ?? Math.max(0, (level - 0.5) * rise);
    const height = top - base;
    if (height <= 0.02) return;
    const g = new THREE.BoxGeometry(size, height, size);
    g.translate(x * M, base + height / 2, y * M);
    parts.push(g);
  };
  const up = new THREE.Vector3(0, 1, 0);
  for (const rail of rails) {
    const pts = rail.pts;
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const from = new THREE.Vector3(a.x * M, a.level * rise + RAIL_HEIGHT, a.y * M);
      const to = new THREE.Vector3(b.x * M, b.level * rise + RAIL_HEIGHT, b.y * M);
      const along = to.clone().sub(from);
      const length = along.length();
      if (length < 1e-4) continue;
      // The bar, laid along the slope with its flat faces kept upright.
      const x = along.clone().normalize();
      const z = new THREE.Vector3().crossVectors(x, up).normalize();
      const y = new THREE.Vector3().crossVectors(z, x);
      const bar = new THREE.BoxGeometry(length + RAIL_BAR.w, RAIL_BAR.h, RAIL_BAR.w);
      bar.applyMatrix4(new THREE.Matrix4().makeBasis(x, y, z));
      bar.translate((from.x + to.x) / 2, (from.y + to.y) / 2 - RAIL_BAR.h / 2, (from.z + to.z) / 2);
      parts.push(bar);
      // Balusters between this stretch's two posts, evenly spaced.
      const run = Math.hypot((b.x - a.x) * M, (b.y - a.y) * M);
      const bays = Math.max(1, Math.round(run / RAIL_BALUSTER_EVERY));
      for (let k = 1; k < bays; k++) {
        const f = k / bays;
        const level = a.level + (b.level - a.level) * f;
        upright(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, level, RAIL_BALUSTER, level * rise + RAIL_HEIGHT - RAIL_BAR.h);
      }
    }
    // A sturdier post wherever the rail starts, ends or turns a corner. On a
    // curve (the rim of a spiral) the corners are only facets, so those stay slim.
    const curved = pts.length > 8;
    pts.forEach((p, i) => {
      const end = i === 0 || i === pts.length - 1;
      upright(p.x, p.y, p.level, curved && !end ? RAIL_BALUSTER : RAIL_NEWEL, p.level * rise + RAIL_HEIGHT);
    });
  }
  if (parts.length === 0) return null;
  const merged = mergeGeometries(parts, false);
  parts.forEach((g) => g.dispose());
  return merged;
}

// Stair cut-off planes (lib/stairCut.ts): one horizontal plane per cut height,
// in WORLD space (three clips materials in world space), shared by every stair
// material cut at that height. Keyed by the millimetre, so a house holds one or
// two of these for its whole life and nothing is allocated per frame.
const STAIR_CLIP_PLANES = new Map<number, THREE.Plane[]>();
const DOWN = new THREE.Vector3(0, -1, 0);
function stairClipPlanes(worldY: number): THREE.Plane[] {
  const key = Math.round(worldY * 1000);
  let planes = STAIR_CLIP_PLANES.get(key);
  if (!planes) {
    if (STAIR_CLIP_PLANES.size > 64) STAIR_CLIP_PLANES.clear();
    planes = [new THREE.Plane(DOWN, key / 1000)];
    STAIR_CLIP_PLANES.set(key, planes);
  }
  return planes;
}

/**
 * Every stair shape, from the same geometry as its plan symbol (lib/stairs.ts).
 * Treads are solid blocks one rise tall, like the original straight stair; a
 * spiral's are thin wedges on a central post. Merged into two meshes (the
 * alternating tread colours) whatever the step count.
 */
function StairMesh({ shape, w, d, h, color, mirrored, railing, supports = true, clipY, cutY }: {
  shape: StairShape; w: number; d: number; h: number; color: string; mirrored: boolean;
  railing?: StairRailing;
  /** Posts under a landing (lib/stairBody.ts). */
  supports?: boolean;
  clipY?: number;
  /** Path-traced Photo: cut the geometry at this local height (m) and use no
   *  clipping planes, which three-gpu-pathtracer ignores (lib/stairCut.ts). */
  cutY?: number;
}) {
  // Undefined planes leave the materials exactly as they were (no clip define).
  // The materials are keyed on the clipped state so three builds the right
  // program when a stair gains or loses its cut.
  const planes = clipY == null || cutY != null ? undefined : stairClipPlanes(clipY);
  const clipKey = planes ? 'clip' : 'whole';
  const { even, odd, body, post, postH, rail } = useMemo(() => {
    // The part at or below the cut. The helper hands back the same object when
    // nothing is above it, so the original is disposed only when replaced.
    const cut = (geo: THREE.BufferGeometry | null) => {
      if (!geo || cutY == null) return geo;
      const below = clipGeometryBelowY(geo, cutY);
      if (below !== geo) geo.dispose();
      return below;
    };
    const plan = stairPlan(shape, w / M, d / M, h / M, mirrored);
    const rise = plan.rise * M;
    const spiral = !!plan.post;
    const parts: [THREE.BufferGeometry[], THREE.BufferGeometry[]] = [[], []];
    for (const tread of plan.treads) {
      const outline = new THREE.Shape(tread.poly.map((p) => new THREE.Vector2(p.x * M, -p.y * M)));
      const thick = spiral ? Math.min(0.05, rise * 0.4) : rise;
      const geo = new THREE.ExtrudeGeometry(outline, { depth: thick, bevelEnabled: false });
      // Shape XY -> plan XZ, extruded upward, top at this tread's level.
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, tread.level * rise - thick, 0);
      parts[tread.level % 2].push(geo);
    }
    const merge = (list: THREE.BufferGeometry[]) => {
      if (list.length === 0) return null;
      const merged = mergeGeometries(list, false);
      list.forEach((g) => g.dispose());
      return merged;
    };
    return {
      even: cut(merge(parts[0])),
      odd: cut(merge(parts[1])),
      // The concrete that carries the steps and the landing (lib/stairBody.ts).
      body: cut(stairBodyGeometry(plan, supports)),
      post: plan.post ? plan.post.radius * M : 0,
      postH: stairPostHeight(plan.steps * rise + 0.9, cutY),
      rail: cut(stairRailGeometry(plan, stairRailsFor(plan, railing), rise)),
    };
  }, [shape, w, d, h, mirrored, railing, supports, cutY]);
  useEffect(() => () => { even?.dispose(); odd?.dispose(); body?.dispose(); rail?.dispose(); }, [even, odd, body, rail]);
  return (
    <group>
      {even && (
        <mesh geometry={even} castShadow receiveShadow>
          <meshStandardMaterial key={clipKey} color={color} roughness={0.7} metalness={0.05} {...(planes && { clippingPlanes: planes, clipShadows: true })} />
        </mesh>
      )}
      {odd && (
        <mesh geometry={odd} castShadow receiveShadow>
          <meshStandardMaterial key={clipKey} color={shade(color, -14)} roughness={0.7} metalness={0.05} {...(planes && { clippingPlanes: planes, clipShadows: true })} />
        </mesh>
      )}
      {body && (
        <mesh geometry={body} castShadow receiveShadow>
          <meshStandardMaterial key={clipKey} color={shade(color, -8)} roughness={0.75} metalness={0.05} {...(planes && { clippingPlanes: planes, clipShadows: true })} />
        </mesh>
      )}
      {post > 0 && postH > 0 && (
        <mesh position={[0, postH / 2, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[post * 0.55, post * 0.55, postH, 20]} />
          <meshStandardMaterial key={clipKey} color={shade(color, -30)} roughness={0.4} metalness={0.5} {...(planes && { clippingPlanes: planes, clipShadows: true })} />
        </mesh>
      )}
      {/* Powder-coated steel, the same charcoal as a steel balcony railing. */}
      {rail && (
        <mesh geometry={rail} castShadow receiveShadow>
          <meshStandardMaterial key={clipKey} color={METAL_RAILING_COLOR} roughness={0.4} metalness={0.65} {...(planes && { clippingPlanes: planes, clipShadows: true })} />
        </mesh>
      )}
    </group>
  );
}

const smooth01 = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

let canopyGeo: THREE.BufferGeometry | null = null;
/**
 * Tree crown, built once and shared by every tree (unit radius, origin at the
 * crown centre; trees scale it). Three plain spheres read as a lollipop, so
 * this is nine lobes with a lumpy surface, merged into ONE mesh: fewer draw
 * calls than the three spheres it replaces. Two things are baked in so the
 * crown has form even where nothing casts a shadow:
 *  - normals lean toward the centre-out direction of the whole crown, so it
 *    shades as one soft mass rather than nine separate balls;
 *  - vertex colours darken the underside, the core and the dips between lumps.
 */
function canopyGeometry(): THREE.BufferGeometry {
  if (canopyGeo) return canopyGeo;
  // x, y, z, radius
  const lobes: [number, number, number, number][] = [
    [0, 0.08, 0, 0.66],
    [0.46, -0.12, 0.14, 0.44],
    [-0.4, -0.02, -0.3, 0.42],
    [0.06, -0.16, -0.5, 0.4],
    [-0.2, -0.14, 0.48, 0.42],
    [0.3, 0.34, -0.22, 0.4],
    [-0.3, 0.4, 0.16, 0.38],
    [0.1, 0.56, 0.2, 0.34],
    [-0.5, -0.24, 0.1, 0.32],
  ];
  const parts = lobes.map(([cx, cy, cz, rad], i) => {
    const geo = new THREE.IcosahedronGeometry(1, i === 0 ? 3 : 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const nor = geo.attributes.normal as THREE.BufferAttribute;
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    const col = new Float32Array(pos.count * 3);
    const tint = 0.93 + 0.14 * ((i * 0.618) % 1);
    for (let v = 0; v < pos.count; v++) {
      const nx = pos.getX(v);
      const ny = pos.getY(v);
      const nz = pos.getZ(v);
      // Lumps: a function of direction only, so shared corners stay welded.
      const bump =
        0.1 * Math.sin(nx * 6.3 + i * 2.1) * Math.sin(ny * 5.7 + i * 1.3) * Math.sin(nz * 6.9 + i * 0.7) +
        0.05 * Math.sin(nx * 13 + nz * 11 + ny * 9 + i);
      const k = rad * (1 + bump);
      const x = cx + nx * k;
      const y = cy + ny * k;
      const z = cz + nz * k;
      pos.setXYZ(v, x, y, z);
      const out = Math.hypot(x, y - 0.1, z) || 1;
      const mx = nx * 0.6 + (x / out) * 0.4;
      const my = ny * 0.6 + ((y - 0.1) / out) * 0.4;
      const mz = nz * 0.6 + (z / out) * 0.4;
      const ml = Math.hypot(mx, my, mz) || 1;
      nor.setXYZ(v, mx / ml, my / ml, mz / ml);
      uv.setXY(v, uv.getX(v) * rad * 3.2 + i * 0.37, uv.getY(v) * rad * 3.2 + i * 0.21);
      const up = smooth01(-0.6, 0.75, y);
      const shadeV = (0.5 + 0.58 * up) * (0.74 + 0.32 * Math.min(1, out / 0.85)) * (1 + 2.2 * bump) * tint;
      col[v * 3] = shadeV * (0.95 + 0.11 * up);
      col[v * 3 + 1] = shadeV;
      col[v * 3 + 2] = shadeV * (0.97 - 0.1 * up);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return geo;
  });
  canopyGeo = mergeGeometries(parts) ?? parts[0];
  return canopyGeo;
}

const hedgeGeos = new Map<string, THREE.BufferGeometry>();
/**
 * Clipped hedge: a box with rounded top and side edges and a gently lumpy
 * surface, darker toward the ground and in the dips. Sized in metres (base on
 * y = 0) rather than scaled from a unit box, so the lumps and the leaf texture
 * keep the same real-world size on a long hedge and a short one.
 */
function hedgeGeometry(w: number, h: number, d: number): THREE.BufferGeometry {
  const key = `${w.toFixed(2)}:${h.toFixed(2)}:${d.toFixed(2)}`;
  const hit = hedgeGeos.get(key);
  if (hit) return hit;
  const seg = (len: number) => Math.max(2, Math.min(22, Math.round(len / 0.11)));
  const geo = new THREE.BoxGeometry(w, h, d, seg(w), seg(h), seg(d));
  geo.translate(0, h / 2, 0);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const nor = geo.attributes.normal as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  const rr = Math.min(w, d, h) * 0.3;
  for (let v = 0; v < pos.count; v++) {
    let x = pos.getX(v);
    let y = pos.getY(v);
    let z = pos.getZ(v);
    const fx = nor.getX(v);
    const fy = nor.getY(v);
    // Leaf map in world metres, picked per box face.
    if (Math.abs(fx) > 0.5) uv.setXY(v, z / 1.4, y / 1.4);
    else if (Math.abs(fy) > 0.5) uv.setXY(v, x / 1.4, z / 1.4);
    else uv.setXY(v, x / 1.4, y / 1.4);
    // Rounded box: clamp to an inner box, then go out at most `rr` from it.
    // The base stays square so the hedge still meets the ground cleanly.
    const ix = Math.max(-(w / 2 - rr), Math.min(w / 2 - rr, x));
    const iy = Math.min(h - rr, y);
    const iz = Math.max(-(d / 2 - rr), Math.min(d / 2 - rr, z));
    let ox = x - ix;
    let oy = y - iy;
    let oz = z - iz;
    const ol = Math.hypot(ox, oy, oz);
    let bump = 0;
    if (ol > 1e-6) {
      ox /= ol;
      oy /= ol;
      oz /= ol;
      // Position-only, so the duplicated edge vertices of the box move together.
      bump =
        Math.sin(x * 9.1 + z * 3.3) * Math.sin(y * 8.3 + x * 2.1) * Math.sin(z * 10.7 + y * 1.9) +
        0.5 * Math.sin(x * 23 + y * 19 + z * 17);
      const k = Math.min(ol, rr) + 0.03 * bump * Math.min(1, y / 0.15);
      x = ix + ox * k;
      y = iy + oy * k;
      z = iz + oz * k;
      pos.setXYZ(v, x, y, z);
      nor.setXYZ(v, ox, oy, oz);
    }
    const shadeV = (0.5 + 0.5 * smooth01(0, 0.5, y)) * (1 + 0.16 * bump) * (0.96 + 0.1 * (y / h));
    col[v * 3] = shadeV;
    col[v * 3 + 1] = shadeV;
    col[v * 3 + 2] = shadeV * 0.96;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  hedgeGeos.set(key, geo);
  return geo;
}
