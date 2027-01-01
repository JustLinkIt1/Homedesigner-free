import { Component, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { RoomScope } from '../RoomScope';
import { createPortal } from 'react-dom';
import { canCompileAsync, compileAsync, setComposited } from './compileAsync';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { AdaptiveDpr, OrbitControls, Grid, Stars, Html, useProgress } from '@react-three/drei';
import FreshContactShadows from './FreshContactShadows';
import { EffectComposer, N8AO, Bloom, ToneMapping, Vignette } from '@react-three/postprocessing';
import { setReflectionDaylight } from './reflections';
import { daylightRig, INDOOR_SKY, StudioEnvironment, useSiteLawn, LAWN_GEOMETRY, useCameraInside, CameraInsideProbe } from './daylightRig';
import { ToneMappingMode } from 'postprocessing';
import { MoveVertical, Paintbrush, X } from 'lucide-react';
import DesignScene, { useDesignBounds, type SurfaceTap } from './DesignScene';
import { snapToGrid } from '../../lib/geometry';
import { activeTier, liveSampling, markStruggled, tierCaps, nextAndroidFrame } from '../../lib/perfTier';
import { Capacitor } from '@capacitor/core';
import { buildSnapElements, nearestSnap, lockToAngle } from '../../lib/snapping';
import { formatLength } from '../../lib/units';
import { drawBridge, useDraw } from '../../lib/ui';
import type { Point } from '../../types';
import WalkControls, { WalkTouchControls } from './WalkControls';
import WalkHud, { type WalkBridge } from './WalkHud';
import * as THREE from 'three';
import { sceneCapture, sceneSnapshot, sceneView, orbitZoom, orbitFocus, buildReplay } from '../../lib/renderBridge';
import BuildAnimation from './BuildAnimation';
import { autoBuildDue, markBuildPlayed } from '../../lib/buildPlay';
import { getActiveId } from '../../lib/projects';
import { renderViewOf } from '../../lib/renderView';
import { captureRenderer } from '../../lib/renderCapture';
import { saveImage } from '../../lib/native';
import { notePositiveMoment, noteRendered3D, noteWallsDrawn } from '../../lib/appReview';
import { AI_TRY, useDesign } from '../../store/designStore';
import { useProStore } from '../../store/proStore';
import { applyWatermark } from '../../lib/watermark';
import { slugify } from '../../lib/appInfo';
import { sunModel } from '../../lib/sun';
import { GradientSky, horizonHaze, skyPalette } from './GradientSky';
import { SunShade, shadeStrength } from './FakeShadows';
import StreetScene from './StreetScene';
import { PLOT_HAZE, setPlotHaze } from './plotHaze';
import Treeline from './Treeline';
import WindowLight from './WindowLight';
import { onSceneTexture } from '../../lib/sceneTextures';
import OpeningPopover from './OpeningPopover';
import { finishForFace, withFaceFinish } from '../../lib/wallFaces';
import { CATALOG_BY_TYPE, FLOOR_MATERIALS } from '../../data/furnitureCatalog';
import { WALL_PAINTS, MATERIAL_GROUPS, floorMaterials, wallMaterials, materialUrl, swatchUrl } from '../../data/materials';
import { useI18n } from '../../lib/i18n';
import { hangOnWall, hasBack, placePiece, wallPlace } from '../../lib/furnitureSnap';
import { isSurfacePlaceable, isWallPlaceable, supportElevationAt } from '../../lib/furniturePlacement';
import { isKitchenUnit } from '../../lib/kitchenUnits';
import { startMultiPick } from '../../lib/multiPick';
import { openSwap, useCanSwap, useSwapPick } from '../../lib/swapPick';
import { usePieceMotion } from '../../lib/usePieceMotion';
import { isDiningTable } from '../../lib/seating';
import { moreChairs } from '../moreChairs';
import SelectionRing from '../SelectionRing';
import SelectionGlow from './SelectionGlow';
import ChangeSparks from './ChangeSparks';
import { heldView } from '../../lib/changeGlow';
import { WorkChoice } from '../WorkBar';
import { shownWalls, viewNow } from '../../lib/wallWork';
import { HEIGHT_STEP_CM, baseElevation, clampElevation, cmPerPixel, dragElevation, liftable, maxElevation } from '../../lib/heightHandle';
import { norm360, snapAngleTo } from '../Editor2D/editHandles';
import { notifyPlacementComplete } from '../../lib/placementFeedback';

/** cm -> m, matching DesignScene's M. */
const M3 = 0.01;
/** A phone: touch, and narrow enough that index.css shows the material strip
 *  (.mobile-material-strip lives in the max-width: 880px block). Read when
 *  needed, so turning the phone is picked up. */
const phoneStrip = () =>
  typeof window !== 'undefined' && window.matchMedia('(pointer: coarse) and (max-width: 880px)').matches;

export { sunModel };

/**
 * Planner-style decorate popover: tapping a wall or floor in 3D opens a palette
 * right at the tap point, grouped into material families (Paint/Basic + Wood,
 * Tile, Marble, …). Picking a swatch repaints via the normal store commits (so
 * paint jobs are undoable from the 2D editor).
 */
function PaintPopover({ tap, onClose }: { tap: SurfaceTap; onClose: () => void }) {
  if (tap.kind === 'opening') return <OpeningPopover id={tap.id} x={tap.x} y={tap.y} onClose={onClose} />;
  return <SurfacePopover tap={tap} onClose={onClose} />;
}

function SurfacePopover({ tap, onClose }: { tap: SurfaceTap; onClose: () => void }) {
  const t = useI18n();
  const wall = useDesign((st) => (tap.kind === 'wall' ? st.walls.find((w) => w.id === tap.id) : undefined));
  const room = useDesign((st) => (tap.kind === 'room' ? st.rooms.find((r) => r.id === tap.id) : undefined));
  const exists = tap.kind === 'wall' ? !!wall : !!room;
  // The tapped element may not exist anymore (undo, floor switch).
  useEffect(() => {
    if (!exists) onClose();
  }, [exists, onClose]);
  if (!exists) return null;

  const left = Math.min(Math.max(tap.x, 130), window.innerWidth - 130);
  const top = Math.max(86, tap.y - 14);
  const st = useDesign.getState();
  const items = tap.kind === 'wall' ? wallMaterials() : floorMaterials();
  const faceFinish = wall ? finishForFace(wall, tap.wallFace) : undefined;
  const activeWallColor = faceFinish?.color ?? wall?.color;
  const activeWallTexture = faceFinish?.texture ?? wall?.texture;
  const activeSrc = tap.kind === 'wall' ? activeWallTexture?.src : room?.texture?.src;
  const paintWall = (color: string, texture?: NonNullable<typeof wall>['texture']) => {
    const current = useDesign.getState().walls.find((candidate) => candidate.id === tap.id);
    if (!current) return;
    if (tap.wallFace) {
      st.updateWall(tap.id, { faceFinishes: withFaceFinish(current, tap.wallFace, { color, texture }) });
    } else {
      st.updateWall(tap.id, { color, texture });
    }
  };
  const pickMaterial = (m: (typeof items)[number]) => {
    const src = materialUrl(m.id);
    const texture = { src, scaleCm: m.scaleCm, roughness: m.roughness, metalness: m.metalness };
    if (tap.kind === 'wall') paintWall(activeWallColor ?? m.color, texture);
    else st.updateRoom(tap.id, { floorMaterial: '', color: m.color, texture });
  };

  return (
    <div className="paint-pop" style={{ left, top }}>
      <div className="pp-head">
        <Paintbrush className="icon" />
        {tap.kind === 'wall' ? (tap.wallFace ? t('Wall section') : t('Wall paint')) : t('Flooring')}
        <button className="pp-close" onClick={onClose} aria-label={t('Close')}>
          <X className="icon" />
        </button>
      </div>
      <div className="pp-scroll">
        {wall && <WorkChoice wall={wall} />}
        <div className="mat-group-title">{tap.kind === 'wall' ? t('Paint') : t('Basic')}</div>
        <div className="pp-swatches">
          {tap.kind === 'wall'
            ? WALL_PAINTS.map((c) => (
                <button
                  key={c}
                  className={`pp-swatch ${!activeWallTexture && activeWallColor === c ? 'on' : ''}`}
                  style={{ background: c }}
                  data-tip={c} aria-label={c}
                  onClick={() => paintWall(c, undefined)}
                />
              ))
            : FLOOR_MATERIALS.map((m) => (
                <button
                  key={m.id}
                  className={`pp-swatch ${!room?.texture && room?.floorMaterial === m.id ? 'on' : ''}`}
                  style={{ background: m.color }}
                  data-tip={t(m.name)} aria-label={t(m.name)}
                  onClick={() => st.updateRoom(tap.id, { floorMaterial: m.id, texture: undefined })}
                />
              ))}
        </div>
        {MATERIAL_GROUPS.map((g) => {
          const group = items.filter((m) => m.group === g);
          if (!group.length) return null;
          return (
            <div key={g}>
              <div className="mat-group-title">{t(g)}</div>
              <div className="pp-swatches">
                {group.map((m) => {
                  const src = materialUrl(m.id);
                  return (
                    <button
                      key={m.id}
                      className={`pp-swatch ${activeSrc === src ? 'on' : ''}`}
                      style={{ backgroundImage: `url(${swatchUrl(m.id)})`, backgroundSize: 'cover' }}
                      data-tip={t(m.name)} aria-label={t(m.name)}
                      onClick={() => pickMaterial(m)}
                    />
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * WebGL context loss recovery.
 *
 * A lost context is what "the 3D view showed for a second and then went blank"
 * actually is: the scene draws its first frames, the driver drops the context,
 * and the canvas stays black forever. Android drops contexts readily — when
 * memory is tight, when the app is backgrounded, and when a SECOND context is
 * created (the catalog preview does exactly that beside the live scene).
 *
 * Nothing here was handled before, and the single most important line is
 * `event.preventDefault()`: without it the browser will never fire
 * `webglcontextrestored`, so the loss is permanent by default. Reported by a
 * tester on a Pixel 10 Pro.
 */
function ContextLossGuard({
  onLost,
  onRestored,
}: {
  onLost: () => void;
  onRestored: () => void;
}) {
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  const getState = useThree((s) => s.get);
  // Dev-only test seam, like window.useDesign: tools/export-web-model.mjs reads
  // the scene through it. R3F keeps no handle on the canvas element.
  useEffect(() => {
    if (import.meta.env.DEV) (window as unknown as { __r3f?: typeof getState }).__r3f = getState;
  }, [getState]);
  useEffect(() => {
    const canvas = gl.domElement;
    const lost = (event: Event) => {
      // Opts into restoration. Omitting this is what makes a blank view final.
      event.preventDefault();
      onLost();
    };
    const restored = () => {
      onRestored();
      invalidate();
    };
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', restored);
    return () => {
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', restored);
    };
  }, [gl, invalidate, onLost, onRestored]);
  return null;
}

/** This device draws real sun shadows. Resolved once, like the tier itself. */
const SHADOWED = tierCaps(activeTier()).shadows;

/** Coarse pointer (no hover) → treat as touch and show on-screen controls. */
const IS_TOUCH =
  typeof window !== 'undefined' &&
  window.matchMedia &&
  window.matchMedia('(pointer: coarse)').matches;

function LawnMaterial({ tint }: { tint: THREE.Color }) {
  const lawn = useSiteLawn();
  return <meshStandardMaterial map={lawn.map} aoMap={lawn.macro} aoMapIntensity={0.8} color={tint} roughness={lawn.roughness} {...PLOT_HAZE} />;
}

function FrameRoom({ center, radius, roomId }: { center: number[]; radius: number; roomId: string }) {
  const { camera, size, invalidate } = useThree();
  const controls = useThree(s => s.controls) as { target: THREE.Vector3; update: () => void } | null;
  const scope = useContext(RoomScope);
  // Look across the worktop towards the appliance fronts, rather than at
  // the back of a tall unit. Sample only on entry so editing never moves the camera.
  const [kitchenAngle] = useState(() => {
    const items = scope?.geom.furniture ?? [];
    const sink = items.find(f=>f.type==='kitchen_sink');
    const tall = items.find(f=>f.type==='kitchen_oven_tower') ?? items.find(f=>f.type==='kitchen_fridge_tall');
    if (!sink || !tall) return null;
    const angle = -sink.rotation*Math.PI/180;
    const turn = Math.sin((sink.rotation-tall.rotation)*Math.PI/180);
    return angle + (Math.abs(turn)>0.5 ? Math.sign(turn)*0.46 : 0.18);
  });
  const [x, y, z] = center;
  // Reframe each room without replacing the canvas or its shaders.
  useEffect(() => {
    if (!controls) return;
    const d = radius * Math.max(1.05, 0.99 * size.height / Math.max(1, size.width));
    controls.target.set(x, y, z);
    if (kitchenAngle == null) camera.position.set(x + 0.95 * d, y + d, z + 0.95 * d);
    else camera.position.set(x + d*Math.sin(kitchenAngle), y + 1.28*d, z + d*Math.cos(kitchenAngle));
    controls.update();
    invalidate();
  }, [roomId, x, y, z, radius, camera, controls, size.width, size.height, invalidate, kitchenAngle]);
  return null;
}

/** The chat's and the assistant's window: aims at the storey that is shown, not at
 *  the middle of the whole stack, and starts again when another home is drawn.
 *  Another storey of the same home only moves the view up or down. */
function FrameHome({ center, radius, pull, y }: { center: number[]; radius: number; pull: number; y: number }) {
  const { camera, invalidate } = useThree();
  const controls = useThree(s => s.controls) as { target: THREE.Vector3; update: () => void } | null;
  const seen = useRef<{ x: number; z: number; radius: number; y: number; controls: unknown } | null>(null);
  const [x, , z] = center;
  useEffect(() => {
    if (!controls?.target) return;
    const was = seen.current;
    if (was && was.x === x && was.z === z && was.radius === radius) {
      // Back from a walk: new controls, and the camera is where it was before.
      if (was.controls !== controls) controls.target.y = was.y;
      controls.target.y += y - was.y;
      camera.position.y += y - was.y;
    } else {
      const d = radius * pull;
      controls.target.set(x, y, z);
      camera.position.set(x + 0.95 * d, y + d, z + 0.95 * d);
    }
    seen.current = { x, z, radius, y, controls };
    controls.update();
    invalidate();
  }, [x, y, z, radius, pull, camera, controls, invalidate]);
  return null;
}

/** On a portrait phone the bottom fifth of the canvas sits under the tab bar
 *  and the render/view chips, so a model framed on the canvas centre looks low
 *  and half covered. Shift the projection up a little instead of moving the
 *  orbit target: pointer rays use the same matrix, so taps still land true. */
function PortraitLift({ enabled }: { enabled: boolean }) {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    if (!cam.isPerspectiveCamera) return;
    const portrait = enabled && size.height > size.width * 1.15;
    if (portrait) cam.setViewOffset(size.width, size.height, 0, size.height * 0.09, size.width, size.height);
    else cam.clearViewOffset();
    cam.updateProjectionMatrix();
    invalidate();
    return () => {
      cam.clearViewOffset();
      cam.updateProjectionMatrix();
    };
  }, [camera, size.width, size.height, enabled, invalidate]);
  return null;
}

/** Draws the anchor-puck icon (white directional triangles around a disc with
 *  a blue move-cross) onto a canvas texture — matches the IKEA-style widget. */
function makeAnchorTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const cx = 128;
  const cy = 128;
  g.fillStyle = 'rgba(255,255,255,0.96)';
  g.strokeStyle = 'rgba(40,50,60,0.25)';
  g.lineWidth = 4;
  const tri = (angle: number) => {
    g.save(); g.translate(cx, cy); g.rotate(angle);
    g.beginPath(); g.moveTo(0, -120); g.lineTo(-30, -80); g.lineTo(30, -80); g.closePath();
    g.fill(); g.stroke(); g.restore();
  };
  for (let i = 0; i < 4; i++) tri((i * Math.PI) / 2);
  g.beginPath();
  g.arc(cx, cy, 62, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.strokeStyle = '#4c9fc8';
  g.fillStyle = '#4c9fc8';
  g.lineWidth = 9;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(cx - 32, cy); g.lineTo(cx + 32, cy);
  g.moveTo(cx, cy - 32); g.lineTo(cx, cy + 32);
  g.stroke();
  const head = (angle: number) => {
    g.save(); g.translate(cx, cy); g.rotate(angle);
    g.beginPath(); g.moveTo(0, -52); g.lineTo(-13, -32); g.lineTo(13, -32); g.closePath();
    g.fill(); g.restore();
  };
  for (let i = 0; i < 4; i++) head((i * Math.PI) / 2);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The camera anchor stays fully shown this long after the view last moved. */
export const ANCHOR_HOLD_MS = 2500;
/** ...then fades out over this long. */
export const ANCHOR_FADE_MS = 400;
/** Anchor opacity for a given idle time (ms since the view last moved). */
export const anchorAlpha = (idleMs: number): number => {
  if (idleMs <= ANCHOR_HOLD_MS) return 0.92;
  const t = (idleMs - ANCHOR_HOLD_MS) / ANCHOR_FADE_MS;
  return t >= 1 ? 0 : 0.92 * (1 - t);
};

/**
 * Movable camera anchor (IKEA-kitchen-planner style): a puck lying on the floor
 * at the orbit target. Dragging it pans camera + target together, so orbit and
 * pinch-zoom then revolve around wherever it was parked — the discoverable
 * replacement for the old hidden double-tap focus gesture.
 */
function FocusAnchor() {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as
    | (THREE.EventDispatcher & { target: THREE.Vector3; enabled: boolean; update: () => void })
    | null;
  const invalidate = useThree((s) => s.invalidate);
  const { center, radius } = useDesignBounds();
  const group = useRef<THREE.Group>(null);
  const meshRef = useRef<THREE.Mesh>(null);
  const texture = useMemo(() => makeAnchorTexture(), []);
  // Gizmo grab priority: report our hits at distance 0 so R3F sorts the puck
  // before furniture proxies that are physically nearer the camera — otherwise
  // the anchor is visible above objects (depthTest off) but ungrabbable there.
  useEffect(() => {
    const m = meshRef.current;
    if (!m) return;
    const base = m.raycast.bind(m);
    m.raycast = (rc: THREE.Raycaster, hits: THREE.Intersection[]) => {
      if (!(materialRef.current && materialRef.current.opacity > 0)) return;
      const tmp: THREE.Intersection[] = [];
      base(rc, tmp);
      for (const h of tmp) {
        h.distance = 0;
        hits.push(h);
      }
    };
  }, []);
  // Shown while the view is being moved and for a moment after, then faded out:
  // a puck parked in the middle of the room read as a stray control in still
  // views (store screenshots, promo video, a user just looking). It comes back
  // on the first touch, so it stays discoverable and grabbable while orbiting.
  const materialRef = useRef<THREE.MeshBasicMaterial>(null);
  const lastActive = useRef(performance.now());
  /** A finger (or mouse button) is down on the orbit controls. */
  const held = useRef(false);
  const firstFrame = useRef(false);
  const fadeTimer = useRef<number | undefined>(undefined);
  // The orbit view renders on demand, so nothing would draw the fade: one
  // render is asked for when the hold ends, and the fade frames ask for the rest.
  const scheduleFade = () => {
    window.clearTimeout(fadeTimer.current);
    fadeTimer.current = window.setTimeout(() => invalidate(), ANCHOR_HOLD_MS + 20);
  };
  const wake = () => { lastActive.current = performance.now(); scheduleFade(); invalidate(); };
  useEffect(() => {
    if (!controls) return;
    // Only real touches wake it: 'change' also fires from damping and our own renders,
    // which would keep it shown and the demand loop rendering forever.
    const press = () => { held.current = true; wake(); };
    const release = () => { held.current = false; wake(); };
    controls.addEventListener('start' as never, press);
    controls.addEventListener('end' as never, release);
    return () => {
      controls.removeEventListener('start' as never, press);
      controls.removeEventListener('end' as never, release);
    };
  }, [controls, invalidate]); // eslint-disable-line react-hooks/exhaustive-deps
  // Shown on entering 3D too, then the same hold and fade.
  useEffect(() => {
    scheduleFade();
    return () => window.clearTimeout(fadeTimer.current);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const raycaster = useMemo(() => new THREE.Raycaster(), []);
  const FLOOR = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), []);
  const drag = useRef<{
    cam: THREE.Camera; hit0: THREE.Vector3; target0: THREE.Vector3; camPos0: THREE.Vector3;
  } | null>(null);

  // Follow the live orbit target; keep a roughly constant screen size.
  useFrame(() => {
    const g = group.current;
    // During walk-mode transitions the default controls are briefly
    // PointerLockControls, which have no target — skip those frames.
    if (!g || !controls || !controls.target) return;
    // The drag handler below clamps the anchor to the design's neighbourhood,
    // but OrbitControls' OWN pan (two-finger drag / right-drag) moves the
    // target without that clamp — so after enough panning the anchor ended up
    // far outside the design and off screen, with no way to get it back. A
    // tester reported exactly that. Apply the same clamp continuously, moving
    // the camera by the identical delta so the view stops at the boundary
    // instead of jumping.
    if (!drag.current) {
      const m = radius + 2;
      const tx = Math.min(center[0] + m, Math.max(center[0] - m, controls.target.x));
      const tz = Math.min(center[2] + m, Math.max(center[2] - m, controls.target.z));
      if (tx !== controls.target.x || tz !== controls.target.z) {
        camera.position.x += tx - controls.target.x;
        camera.position.z += tz - controls.target.z;
        controls.target.set(tx, controls.target.y, tz);
        controls.update();
      }
    }
    g.position.set(controls.target.x, 0.02, controls.target.z);
    const s = Math.min(1.8, Math.max(0.55, camera.position.distanceTo(controls.target) * 0.075));
    g.scale.setScalar(s);
    // Fade: full while moving and ANCHOR_HOLD_MS after, then out over ANCHOR_FADE_MS.
    // The hold starts at the first frame actually drawn, not at mount: a cold 3D
    // load can take seconds, and the puck was gone before the scene appeared.
    if (!firstFrame.current) { firstFrame.current = true; lastActive.current = performance.now(); scheduleFade(); }
    if (drag.current || held.current) lastActive.current = performance.now();
    const idle = performance.now() - lastActive.current;
    const alpha = anchorAlpha(idle);
    const mat = materialRef.current;
    if (mat && mat.opacity !== alpha) mat.opacity = alpha;
    g.visible = alpha > 0;
    // Only the 0.4 s fade itself renders frame after frame; the hold costs nothing.
    if (alpha > 0 && idle > ANCHOR_HOLD_MS) invalidate();
  });

  // Intersections use a camera FROZEN at pointer-down: the live camera pans
  // during the drag, and raycasting from it would feed its own motion back
  // into the delta (runaway pan).
  const planeHit = (e: ThreeEvent<PointerEvent>, cam: THREE.Camera): THREE.Vector3 | null => {
    raycaster.setFromCamera(e.pointer, cam as THREE.PerspectiveCamera);
    const out = new THREE.Vector3();
    return raycaster.ray.intersectPlane(FLOOR, out) ? out : null;
  };

  const down = (e: ThreeEvent<PointerEvent>) => {
    if (!controls) return;
    e.stopPropagation();
    (e.target as Element | null)?.setPointerCapture?.(e.pointerId);
    const cam = camera.clone();
    cam.updateMatrixWorld(true);
    const hit0 = planeHit(e, cam);
    if (!hit0) return;
    drag.current = { cam, hit0, target0: controls.target.clone(), camPos0: camera.position.clone() };
    controls.enabled = false; // orbit pauses while the anchor is being moved
  };
  const move = (e: ThreeEvent<PointerEvent>) => {
    const st = drag.current;
    if (!st || !controls) return;
    e.stopPropagation();
    const hit = planeHit(e, st.cam);
    if (!hit) return;
    // Clamp the anchor to the design's neighbourhood — parking the camera
    // target far outside (or dragging toward the horizon) ends in blank views.
    const m = radius + 2;
    const tx = Math.min(center[0] + m, Math.max(center[0] - m, st.target0.x + (hit.x - st.hit0.x)));
    const tz = Math.min(center[2] + m, Math.max(center[2] - m, st.target0.z + (hit.z - st.hit0.z)));
    const dx = tx - st.target0.x;
    const dz = tz - st.target0.z;
    controls.target.set(tx, st.target0.y, tz);
    camera.position.set(st.camPos0.x + dx, st.camPos0.y, st.camPos0.z + dz);
    controls.update();
    invalidate();
  };
  const up = (e: ThreeEvent<PointerEvent>) => {
    if (!drag.current) return;
    e.stopPropagation();
    drag.current = null;
    held.current = false; // orbit is paused during an anchor drag, so its end event may not come
    wake();
    if (controls) controls.enabled = true;
    invalidate();
  };

  return (
    <group ref={group}>
      {/* Gizmo semantics: always visible (depthTest off, late renderOrder) so
          the anchor can be found even when it sits among furniture. */}
      <mesh
        ref={meshRef}
        rotation={[-Math.PI / 2, 0, 0]}
        renderOrder={999}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onClick={(e) => e.stopPropagation()}
      >
        <circleGeometry args={[0.5, 24]} />
        <meshBasicMaterial ref={materialRef} map={texture} transparent depthWrite={false} depthTest={false} opacity={0.92} />
      </mesh>
    </group>
  );
}

/** Draggable endpoint gizmos for the selected wall — "after [drawing] you
 *  should be able to drag the points to change the wall". Live preview shows
 *  a guide + dimension; release commits through the corner-aware moveCorner
 *  so joined walls stay joined. Same gizmo tricks as FocusAnchor: raycast
 *  distance forced to 0 (grab priority), frozen camera for drag raycasts,
 *  orbit paused during the drag. */
function WallEndpointHandles() {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as (THREE.EventDispatcher & { enabled: boolean }) | null;
  const invalidate = useThree((s) => s.invalidate);
  const wall = useDesign((s) =>
    s.selection.kind === 'wall' ? s.walls.find((w) => w.id === s.selection.id) : undefined,
  );
  const units = useDesign((s) => s.units);
  const raycaster = useMemo(() => new THREE.Raycaster(), []);
  const FLOOR = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), []);
  const [preview, setPreviewState] = useState<{ end: 'start' | 'end'; p: Point } | null>(null);
  // Handlers fire from stale R3F closures — mirror live values in refs.
  const previewRef = useRef<typeof preview>(null);
  const setPreview = (v: typeof preview) => {
    previewRef.current = v;
    setPreviewState(v);
  };
  const dragRef = useRef<{ end: 'start' | 'end'; cam: THREE.Camera; orig: Point; wallId: string } | null>(null);
  const meshA = useRef<THREE.Mesh>(null);
  const meshB = useRef<THREE.Mesh>(null);
  useEffect(() => {
    for (const r of [meshA, meshB]) {
      const m = r.current;
      if (!m) continue;
      const base = m.raycast.bind(m);
      m.raycast = (rc: THREE.Raycaster, hits: THREE.Intersection[]) => {
        const tmp: THREE.Intersection[] = [];
        base(rc, tmp);
        for (const h of tmp) {
          h.distance = 0;
          hits.push(h);
        }
      };
    }
  }, [wall?.id]);
  useEffect(() => setPreview(null), [wall?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const planeHit = (e: ThreeEvent<PointerEvent>, cam: THREE.Camera): THREE.Vector3 | null => {
    raycaster.setFromCamera(e.pointer, cam as THREE.PerspectiveCamera);
    const out = new THREE.Vector3();
    return raycaster.ray.intersectPlane(FLOOR, out) ? out : null;
  };
  const down = (end: 'start' | 'end') => (e: ThreeEvent<PointerEvent>) => {
    const st = useDesign.getState();
    const w = st.selection.kind === 'wall' ? st.walls.find((x) => x.id === st.selection.id) : undefined;
    if (!w || !controls) return;
    e.stopPropagation();
    (e.target as Element | null)?.setPointerCapture?.(e.pointerId);
    const cam = camera.clone();
    cam.updateMatrixWorld(true);
    dragRef.current = { end, cam, orig: { ...w[end] }, wallId: w.id };
    controls.enabled = false;
  };
  const move = (e: ThreeEvent<PointerEvent>) => {
    const dg = dragRef.current;
    if (!dg) return;
    e.stopPropagation();
    const hit = planeHit(e, dg.cam);
    if (!hit) return;
    const st = useDesign.getState();
    const w = st.walls.find((x) => x.id === dg.wallId);
    if (!w) return;
    const other = dg.end === 'start' ? w.end : w.start;
    const p = snapCornerPoint({ x: hit.x * 100, y: hit.z * 100 }, other, dg.orig);
    setPreview({ end: dg.end, p });
    invalidate();
  };
  const up = (e: ThreeEvent<PointerEvent>) => {
    const dg = dragRef.current;
    if (!dg) return;
    e.stopPropagation();
    dragRef.current = null;
    if (controls) controls.enabled = true;
    const pv = previewRef.current;
    setPreview(null);
    if (pv && Math.hypot(pv.p.x - dg.orig.x, pv.p.y - dg.orig.y) > 1) {
      // Corner-aware: every wall sharing the original corner moves with it.
      useDesign.getState().moveCorner(dg.orig, pv.p, 3);
    }
    invalidate();
  };

  if (!wall) return null;
  const at = (end: 'start' | 'end'): Point =>
    preview && preview.end === end ? preview.p : wall[end];
  const a = at('start');
  const b = at('end');
  const segLen = Math.hypot(b.x - a.x, b.y - a.y);
  const handle = (end: 'start' | 'end', ref: typeof meshA) => {
    const p = at(end);
    return (
      <mesh
        ref={ref}
        position={[p.x * 0.01, 0.03, p.y * 0.01]}
        rotation={[-Math.PI / 2, 0, 0]}
        renderOrder={999}
        onPointerDown={down(end)}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onClick={(e) => e.stopPropagation()}
      >
        <ringGeometry args={[0.1, 0.24, 24]} />
        <meshBasicMaterial color="#f2b705" transparent depthWrite={false} depthTest={false} opacity={0.95} />
      </mesh>
    );
  };
  return (
    <group>
      {handle('start', meshA)}
      {handle('end', meshB)}
      {preview && (
        <>
          <GuideStrip
            at={preview.end === 'start' ? b : a}
            dir={Math.atan2(b.y - a.y, b.x - a.x)}
          />
          <GhostDim
            x={((a.x + b.x) / 2) * 0.01}
            z={((a.y + b.y) / 2) * 0.01}
            y={0.6}
            text={formatLength(segLen, units)}
          />
        </>
      )}
    </group>
  );
}

/** World-cm snap radius for 3D drafting (finger-scale taps are coarse). */
const SNAP_RADIUS_CM = 30;

/** Snap a 3D-drafted point IKEA-style: existing wall endpoints/edges win
 *  (same prioritized engine as the 2D editor), then segments square up via
 *  the shared `lockToAngle` (identical to 2D) so walls stay truly square. */
export function snapDraftPoint(raw: Point, draft: Point[]): Point {
  const st = useDesign.getState();
  const prev = draft.length ? draft[draft.length - 1] : null;
  const els = buildSnapElements({ walls: shownWalls(st.walls, viewNow(st)), draft, prev, radius: SNAP_RADIUS_CM, guides: true });
  const hit = nearestSnap(els, raw);
  if (hit && hit.kind !== 'guide') return { ...hit.point };
  const p = hit ? { ...hit.point } : { ...raw };
  const grid = st.showGrid ? (pt: Point) => snapToGrid(pt, st.gridSize) : undefined;
  if (prev) {
    const locked = lockToAngle(prev, p, grid, undefined, st.wallAngleLock);
    if (locked !== p) return locked;
  }
  return grid ? grid(p) : p;
}

/** Snap for dragging an existing corner: joins to another wall's endpoint
 *  when close (ignoring the corner being moved), else squares up against the
 *  wall's fixed endpoint like snapDraftPoint. */
export function snapCornerPoint(raw: Point, other: Point, orig: Point): Point {
  const st = useDesign.getState();
  let best: Point | null = null;
  let bd = SNAP_RADIUS_CM;
  for (const w of shownWalls(st.walls, viewNow(st))) {
    for (const q of [w.start, w.end]) {
      if (Math.hypot(q.x - orig.x, q.y - orig.y) < 5) continue;
      const d = Math.hypot(q.x - raw.x, q.y - raw.y);
      if (d < bd) {
        bd = d;
        best = q;
      }
    }
  }
  if (best) return { ...best };
  const p = { ...raw };
  const grid = st.showGrid ? (pt: Point) => snapToGrid(pt, st.gridSize) : undefined;
  const locked = lockToAngle(other, p, grid, undefined, st.wallAngleLock);
  if (locked !== p) return locked;
  return grid ? grid(p) : p;
}

/** IKEA-style yellow guide: a long thin strip on the floor through `at`,
 *  along `dir` (radians). */
function GuideStrip({ at, dir }: { at: Point; dir: number }) {
  return (
    <mesh
      position={[at.x * 0.01, 0.015, at.y * 0.01]}
      rotation={[0, -dir, 0]}
      renderOrder={997}
    >
      <boxGeometry args={[80, 0.002, 0.02]} />
      <meshBasicMaterial color="#f2b705" transparent opacity={0.55} depthWrite={false} />
    </mesh>
  );
}

/**
 * The touch selection ring, anchored over the selected object in 3D.
 *
 * Same component and same four actions as the 2D plan, so the two views behave
 * identically. drei's `Html` projects the world position and updates the
 * transform imperatively, which is why this costs no React render per frame and
 * does not fight the demand-render loop — the same reason `GhostDim` below uses
 * it. Because `Html` cannot clamp to the viewport, the ring is given no bounds
 * and a forced upward fan; an object right at the edge of the view can have
 * part of its fan clipped, which is the accepted trade for tracking the camera.
 */
function SelectionRing3D({ onEdit }: { onEdit?: () => void }) {
  const t = useI18n();
  const selection = useDesign((s) => s.selection);
  const item = useDesign((s) =>
    s.selection.kind === 'furniture' ? s.furniture.find((f) => f.id === s.selection.id) : undefined);
  const alone = useDesign((s) => s.selectedIds.length <= 1 && !s.multiPick);
  const floors = useDesign((s) => s.floors);
  const activeFloorId = useDesign((s) => s.activeFloorId);
  const swappable = useCanSwap(item?.type);
  const motion = usePieceMotion(item);
  const swapping = useSwapPick((s) => s.open);
  // While other models are tried out, nothing hangs in front of the piece.
  if (selection.kind !== 'furniture' || !item || !alone || swapping) return null;

  const storey = (floors.find((f) => f.id === activeFloorId)?.elevation ?? 0) * M3;
  // Sit just above the object so the fan clears it rather than passing through.
  const top = storey + ((item.elevation ?? 0) + item.height) * M3 + 0.12;
  const st = useDesign.getState();
  return (
    <Html
      position={[item.position.x * M3, top, item.position.y * M3]}
      center
      zIndexRange={[40, 0]}
      style={{ pointerEvents: 'none' }}
    >
      <SelectionRing
        x={0}
        y={0}
        place="above"
        actions={[
          {
            id: 'rotate',
            run: () => st.updateFurniture(item.id, { rotation: (item.rotation + 90) % 360 }),
            // 3D had no free-rotate affordance at all before this — the ring is
            // shared, so it arrives here for free.
            drag: (deg) => st.updateFurniture(item.id, {
              rotation: norm360(snapAngleTo(deg, 15, 5)),
            }),
          },
          // Inside the chat window the bar below has its own chairs control.
          ...(motion ? [{ id: 'motion' as const, run: motion.run, label: motion.label, moved: motion.moved }] : []),
          ...(onEdit && swappable ? [{ id: 'swap' as const, run: () => openSwap(item.id) }] : []),
          ...(onEdit && isDiningTable(item) ? [{ id: 'chairs' as const, run: () => moreChairs(item.id, t) }] : []),
          { id: 'duplicate', run: () => st.duplicateSelection() },
          ...(onEdit ? [{ id: 'more' as const, run: startMultiPick }] : []),
          ...(onEdit ? [{ id: 'edit' as const, run: onEdit }] : []),
          { id: 'delete', run: () => st.deleteSelected() },
        ]}
      />
    </Html>
  );
}

/** The 2D plan's keys for whatever is selected, in 3D too. */
function SelectionKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target;
      if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) return;
      const st = useDesign.getState();
      const ctrl = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (key === 'escape') st.clearSelection();
      else if (key === 'delete' || key === 'backspace') {
        if (!st.selection.id && !st.selectedIds.length) return;
        st.deleteSelected();
      } else if (ctrl && key === 'z') {
        if (e.shiftKey) st.redo();
        else st.undo();
      } else if (ctrl && key === 'd') st.duplicateSelection();
      else if (ctrl && key === 'a') st.setSelectedIds(st.furniture.map((f) => f.id));
      else return;
      if (key !== 'escape') e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return null;
}

/**
 * Height handle under the selected object: drag it up or down and the object
 * rises or sinks with the finger, with its height above the floor shown live.
 *
 * Dragging an object in 3D slides it across the floor and nothing else, so a
 * mirror or a picture could only be raised by typing a number in the Edit
 * sheet. The handle is for objects that belong at a height (see `liftable`).
 * It sits below the object because the action ring fans out above it.
 *
 * While the finger is down the furniture is only previewed (no undo entries);
 * letting go restores it and commits once, so a whole drag is one undo step.
 */
function HeightHandle3D() {
  const t = useI18n();
  const item = useDesign((s) =>
    s.selection.kind === 'furniture' && s.selectedIds.length <= 1 && !s.multiPick
      ? s.furniture.find((f) => f.id === s.selection.id)
      : undefined);
  const units = useDesign((s) => s.units);
  const storeyCm = useDesign((s) => s.floors.find((f) => f.id === s.activeFloorId)?.elevation ?? 0);
  const ceilingCm = useDesign((s) => s.walls.reduce((m, w) => Math.max(m, w.height), 0) || s.defaultWallHeight);
  const getThree = useThree((s) => s.get);
  const drag = useRef<{ y0: number; start: number; cmPerPx: number; original: ReturnType<typeof useDesign.getState>['furniture']; last: number; trying: ReturnType<typeof useDesign.getState>['styleTry'] } | null>(null);
  const [dragging, setDragging] = useState(false);
  if (!item || !liftable(item)) return null;

  const base = baseElevation(item);
  const setHeight = (cm: number) => {
    const next = clampElevation(cm, item, ceilingCm);
    if (next !== base) useDesign.getState().updateFurniture(item.id, { elevation: next });
  };
  const end = () => {
    const d = drag.current;
    drag.current = null;
    setDragging(false);
    const three = getThree();
    const controls = three.controls as { enabled: boolean } | null;
    if (controls) controls.enabled = true;
    if (!d) return;
    const st = useDesign.getState();
    if (st.styleTry !== d.trying) return; // undone meanwhile: `original` is the tried style
    st.previewFurniture(d.original);
    if (d.last !== d.start) st.updateFurniture(item.id, { elevation: d.last });
  };

  return (
    <Html
      position={[item.position.x * M3, (storeyCm + base) * M3, item.position.y * M3]}
      center
      zIndexRange={[40, 0]}
      style={{ pointerEvents: 'none' }}
    >
      <div
        className={`height-handle${dragging ? ' dragging' : ''}`}
        style={{ transform: 'translateY(34px)' }}
        role="slider"
        tabIndex={0}
        aria-label={t('Height above floor (cm)')}
        aria-orientation="vertical"
        aria-valuemin={0}
        aria-valuemax={maxElevation(item, ceilingCm)}
        aria-valuenow={Math.round(base)}
        onPointerDown={(e) => {
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          const three = getThree();
          const camera = three.camera;
          const at = new THREE.Vector3(item.position.x * M3, (storeyCm + base + item.height / 2) * M3, item.position.y * M3);
          const ortho = camera as THREE.OrthographicCamera;
          const persp = camera as THREE.PerspectiveCamera;
          const metresPerPx = ortho.isOrthographicCamera
            ? (ortho.top - ortho.bottom) / ortho.zoom / three.size.height
            : (2 * camera.position.distanceTo(at) * Math.tan((persp.fov * Math.PI) / 360)) / three.size.height;
          const dir = camera.getWorldDirection(new THREE.Vector3());
          const controls = three.controls as { enabled: boolean } | null;
          if (controls) controls.enabled = false;
          drag.current = {
            y0: e.clientY,
            start: base,
            last: base,
            cmPerPx: cmPerPixel(metresPerPx, Math.sqrt(Math.max(0, 1 - dir.y * dir.y))),
            original: useDesign.getState().furniture,
            trying: useDesign.getState().styleTry,
          };
          setDragging(true);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d || useDesign.getState().styleTry !== d.trying) return;
          e.stopPropagation();
          const next = dragElevation(d.start, d.y0 - e.clientY, d.cmPerPx, item, ceilingCm);
          if (next === d.last) return;
          d.last = next;
          useDesign.getState().previewFurniture(
            d.original.map((f) => (f.id === item.id ? { ...f, elevation: next } : f)));
        }}
        onPointerUp={end}
        onPointerCancel={end}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp') { e.preventDefault(); setHeight(base + HEIGHT_STEP_CM); }
          if (e.key === 'ArrowDown') { e.preventDefault(); setHeight(base - HEIGHT_STEP_CM); }
        }}
      >
        <MoveVertical className="icon" />
        {formatLength(base, units)}
      </div>
      {/* The finger covers the pill, so the height is repeated at the top of the view. */}
      {dragging && createPortal(
        <div className="height-readout" aria-hidden="true">
          <MoveVertical className="icon" />
          {formatLength(base, units)}
        </div>,
        document.body,
      )}
    </Html>
  );
}

/** Floating dimension pill over a drafted segment. */
function GhostDim({ x, z, y, text }: { x: number; z: number; y: number; text: string }) {
  return (
    <Html position={[x, y, z]} center zIndexRange={[30, 0]} style={{ pointerEvents: 'none' }}>
      <div className="ghost-dim">{text}</div>
    </Html>
  );
}

/** Translucent preview of the wall/room chain (or kitchen-run start post)
 *  being drawn on the 3D floor — build-in-3D's equivalent of the 2D draft. */
function BuildGhost({ draft, tool }: { draft: Point[]; tool: string }) {
  const st = useDesign.getState();
  const h = st.defaultWallHeight * 0.01;
  const th = Math.max(st.defaultWallThickness * 0.01, 0.06);
  const segs: { mid: Point; len: number; yaw: number }[] = [];
  if (tool !== 'kitchen') {
    for (let i = 0; i < draft.length - 1; i++) {
      const a = draft[i];
      const b = draft[i + 1];
      const len = Math.hypot(b.x - a.x, b.y - a.y) * 0.01;
      if (len < 0.01) continue;
      segs.push({
        mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        len,
        yaw: -Math.atan2(b.y - a.y, b.x - a.x),
      });
    }
  }
  const units = st.units;
  const last = draft[draft.length - 1];
  const prev = draft.length >= 2 ? draft[draft.length - 2] : null;
  const lastDir = prev ? Math.atan2(last.y - prev.y, last.x - prev.x) : 0;
  return (
    <group>
      {/* IKEA-style guides: axis cross through the latest point, plus the
          extended line of the segment just drawn — the next tap will snap
          along these, so show where "square" is. */}
      {tool !== 'kitchen' && last && (
        <>
          <GuideStrip at={last} dir={0} />
          <GuideStrip at={last} dir={Math.PI / 2} />
          {prev && <GuideStrip at={last} dir={lastDir} />}
        </>
      )}
      {draft.map((pt, i) => (
        <mesh key={`p${i}`} position={[pt.x * 0.01, h / 2, pt.y * 0.01]}>
          <cylinderGeometry args={[0.05, 0.05, h, 10]} />
          <meshBasicMaterial color="#4c6ef5" transparent opacity={0.85} depthWrite={false} />
        </mesh>
      ))}
      {segs.map((sg, i) => (
        <mesh key={`s${i}`} position={[sg.mid.x * 0.01, h / 2, sg.mid.y * 0.01]} rotation={[0, sg.yaw, 0]}>
          <boxGeometry args={[sg.len, h, th]} />
          <meshBasicMaterial color="#4c6ef5" transparent opacity={0.4} depthWrite={false} />
        </mesh>
      ))}
      {/* Live dimensions over every drafted segment (exact lengths matter —
          "beginner to architect"). */}
      {segs.map((sg, i) => (
        <GhostDim
          key={`d${i}`}
          x={sg.mid.x * 0.01}
          z={sg.mid.y * 0.01}
          y={h + 0.25}
          text={formatLength(sg.len * 100, units)}
        />
      ))}
    </group>
  );
}

/** Registers a dolly function so the on-screen +/- buttons can zoom the orbit
 *  camera (moving it toward/away from the controls' target). */
function ZoomBridge() {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as
    | (THREE.EventDispatcher & { target: THREE.Vector3; minDistance: number; maxDistance: number; update: () => void })
    | null;
  const { center, radius } = useDesignBounds();
  useEffect(() => {
    if (!controls) return;
    orbitZoom.current = (factor: number) => {
      if (!controls.target) return; // walk-transition frame
      const offset = camera.position.clone().sub(controls.target);
      const dist = Math.max(controls.minDistance, Math.min(controls.maxDistance, offset.length() * factor));
      offset.setLength(dist);
      camera.position.copy(controls.target).add(offset);
      controls.update();
    };
    // Focus anchor (IKEA-style): move the orbit target to a floor point and
    // dolly part-way in, so subsequent pinch/orbit revolve around that area.
    orbitFocus.current = (x: number, z: number) => {
      if (!controls.target) return; // walk-transition frame
      const offset = camera.position.clone().sub(controls.target);
      const dist = Math.max(3.5, offset.length() * 0.55);
      offset.setLength(dist);
      // Aim slightly above the floor (counter height) so the view doesn't tilt
      // straight down at the boards; clamp to the design's neighbourhood so a
      // programmatic focus can never park the camera in the void.
      const m = radius + 2;
      const tx = Math.min(center[0] + m, Math.max(center[0] - m, x));
      const tz = Math.min(center[2] + m, Math.max(center[2] - m, z));
      controls.target.set(tx, 0.6, tz);
      camera.position.copy(controls.target).add(offset);
      controls.update();
    };
    return () => {
      orbitZoom.current = null;
      orbitFocus.current = null;
    };
  }, [camera, controls, center, radius]);
  return null;
}

/**
 * Isolates the post-processing composer so a driver/context failure in it
 * (seen as "Cannot read properties of null (reading 'alpha')" from
 * EffectComposer.addPass on some GPUs, e.g. Pixel 10 Pro) degrades to the plain
 * 3D scene instead of taking down the whole view via the app error boundary.
 */
class PostFXBoundary extends Component<{ onFail: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onFail();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Draws again when one of the scene's own pictures arrives. */
function SceneTextureWake() {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => onSceneTexture(() => invalidate()), [invalidate]);
  return null;
}

/** Reports the first drawn frame of the 3D view (an import or the user's own plan seen in 3D is a good moment). */
function RenderedBeacon() {
  const done = useRef(false);
  useFrame(() => {
    if (done.current) return;
    done.current = true;
    noteRendered3D();
  });
  return null;
}

/** Registers a high-resolution PNG capture function for the toolbar button. */
function CaptureBridge({ composerRef, buildFinish }: {
  composerRef: React.MutableRefObject<any>;
  buildFinish: React.MutableRefObject<(() => void) | null>;
}) {
  const { gl, size, scene, camera, invalidate } = useThree();
  useEffect(() => {
    const capture = (scale: number, mobile: boolean, format: 'image/png' | 'image/jpeg' = 'image/png') => {
      // Never a half-built house: a capture during the build animation ends it first.
      buildFinish.current?.();
      // A saved picture shows the design, not the editor: the view anchor, wall
      // handles, drawing guides and the selection glow are taken out for it.
      const hidden: THREE.Object3D[] = [];
      scene.traverse((o) => {
        if (o.userData.overlay && o.visible) {
          o.visible = false;
          hidden.push(o);
        }
      });
      try { return captureRenderer(gl, scene, camera, size, composerRef.current, scale, mobile, format); }
      finally {
        for (const o of hidden) o.visible = true;
        invalidate();
      }
    };
    sceneSnapshot.current = () => capture(Math.min(1, 1280 / Math.max(size.width, size.height)), true, 'image/jpeg');
    // The scene is in metres with y up; the plan is in centimetres.
    sceneView.current = () => renderViewOf(useDesign.getState(),
      { x: camera.position.x * 100, y: camera.position.z * 100, height: camera.position.y * 100 });
    sceneCapture.current = async (scale = 3) => {
      let dataUrl = capture(scale, IS_TOUCH);
      // Free tier ships a small corner ribbon; Pro exports clean.
      if (!useProStore.getState().isPro) dataUrl = await applyWatermark(dataUrl);
      // true only when the picture was saved (a cancelled share sheet is false).
      const saved = await saveImage(dataUrl, `${slugify(useDesign.getState().projectName)}-render.png`);
      if (saved) notePositiveMoment();
      return saved;
    };
    return () => {
      sceneCapture.current = null;
      sceneSnapshot.current = null;
      sceneView.current = null;
    };
  }, [gl, size, scene, camera, composerRef, buildFinish, invalidate]);
  return null;
}

/**
 * ANR fix (1.22.92): Play vitals traced the Android app's freezes to the
 * WebView draw thread waiting on the GPU (stuck in the Adreno driver or behind
 * Chromium's GPU thread) on budget phones, mostly 4 GB ones in India. While you
 * orbit or walk the view rendered as fast as the phone allowed, which keeps a
 * weak GPU's queue full, so the screen's own frame waits until Android gives
 * up. Rate-limit the actual draw. A timer calling invalidate() can't enforce
 * the cap as OrbitControls, wall fades and other components invalidate too.
 * Positive priority replaces Fiber's automatic render on this canvas only.
 * Input, damping and animation still update before we decide to draw.
 */
const CAP_CONTINUOUS_FPS = typeof window !== 'undefined' && Capacitor.getPlatform() === 'android';
function AndroidDraw() {
  const due = useRef(0);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    const resume = () => { if (!document.hidden) invalidate(); };
    document.addEventListener('visibilitychange', resume);
    return () => document.removeEventListener('visibilitychange', resume);
  }, [invalidate]);
  useFrame(({ gl, scene, camera }) => {
    if (document.hidden) return;
    const next = nextAndroidFrame(performance.now(), due.current);
    if (next === null) {
      // Even a single tap or a final damping step must reach the screen.
      invalidate();
      return;
    }
    due.current = next;
    gl.render(scene, camera);
  }, 1);
  return null;
}

/**
 * Safety net for the GPU guess: on Android with shadows or MSAA enabled, a
 * gap of 2.5 s between animation frames while the app is on screen means the
 * GPU stalled (the same stall that becomes an ANR at 5 s). The device is then
 * remembered as struggling and Auto gives it low without MSAA next time;
 * the canvas's context settings cannot change while it is open.
 */
const FREEZE_MS = 2500;

function FreezeWatch() {
  useEffect(() => {
    let last = performance.now();
    let raf = 0;
    let done = false;
    const onVisible = () => { last = performance.now(); };
    const tick = (now: number) => {
      if (document.hidden) last = now;
      else if (now - last > FREEZE_MS && !done) { done = true; markStruggled(); }
      last = now;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    document.addEventListener('visibilitychange', onVisible);
    return () => { cancelAnimationFrame(raf); document.removeEventListener('visibilitychange', onVisible); };
  }, []);
  return null;
}

/**
 * First-3D freeze fix (1.22.49): three compiles each material's shader
 * synchronously inside the first frame (getProgramInfoLog blocks the main
 * thread ~28 s on an Intel HD 530). Canvas frameloop is held at 'never' until
 * `gl.compileAsync` has compiled the assembled scene on the GPU process
 * (KHR_parallel_shader_compile), so the page stays responsive meanwhile.
 * Falls back to rendering normally if compileAsync is missing or rejects.
 */
function CompileGate({ ready, onReady, composited }: { ready: boolean; onReady: () => void; composited: boolean }) {
  const { gl, scene, camera, invalidate } = useThree();
  // A view that was compiled before is drawn at once.
  const [known] = useState(ready);
  useEffect(() => {
    if (known) return;
    let live = true;
    const done = () => { if (live) onReady(); };
    const t0 = performance.now();
    setComposited(gl, composited);
    if (!canCompileAsync(gl)) { done(); return; }
    // Compile only once the scene has settled: a lamp's stand-in light goes
    // when its model arrives, and any change in the light count changes every
    // material's program, which would throw the compile away. So wait until
    // the model/texture loads have been quiet for 400 ms (at most 12 s).
    // Safety net: never hold the view longer than 60 s in total.
    const timer = setTimeout(done, 60000);
    let quiet = 0;
    const poll = setInterval(() => {
      quiet = useProgress.getState().active ? 0 : quiet + 100;
      if (quiet < 400 && performance.now() - t0 < 12000) return;
      clearInterval(poll);
      if (!live) return;
      let job: Promise<unknown>;
      try { job = compileAsync(gl, scene, camera); } catch { job = Promise.reject(new Error('compile')); }
      job.catch(() => { /* fall back to a normal first render */ }).finally(() => { clearTimeout(timer); done(); });
    }, 100);
    return () => { live = false; clearTimeout(timer); clearInterval(poll); };
  }, [gl, scene, camera, onReady, composited, known]);
  useEffect(() => { if (ready) invalidate(); }, [ready, invalidate]);
  return null;
}

/** What decides how many lamps are drawn: in the chat's window the storey and
 *  the roof, in the app the style on trial (every style brings its own lamps). */
type ViewState = { dollhouse: boolean; activeFloorId: string; floors: { id: string }[]; savedTick: number; lampView: number; styleTry: { id: string } | null };
function viewOf(s: ViewState, canvasKey: number, embedded: boolean): string {
  if (!embedded) return s.styleTry && s.styleTry.id !== AI_TRY ? `${canvasKey}|${s.styleTry.id}|${s.savedTick}|${s.activeFloorId}` : `${canvasKey}|own${s.lampView}`;
  return `${canvasKey}|${s.dollhouse}|${s.dollhouse ? s.activeFloorId : ''}|${s.floors.map((f) => f.id).join()}`;
}

/** Stops drawing in the same moment the view changes. Waiting for the canvas's
 *  own property let one frame through, and so did the frames already asked for,
 *  which are drawn even at 'never'; that one frame compiled everything.
 *  Compiling also empties the canvas, so a still of the old view covers it. */
function HoldNewView({ known, canvasKey, embedded, still }: { known: ReadonlySet<string>; canvasKey: number; embedded: boolean; still: React.RefObject<HTMLCanvasElement> }) {
  const get = useThree((s) => s.get);
  useEffect(() => useDesign.subscribe((s) => {
    if (s.walkMode || known.has(viewOf(s, canvasKey, embedded))) return;
    const { gl, frameloop, setFrameloop, internal, advance } = get();
    if (frameloop === 'never') return; // held already: the still is the last view that was drawn
    setFrameloop('never');
    internal.frames = 0;
    const el = still.current;
    if (!el) return;
    // The store has changed but the scene has not yet, so this draws the old view.
    advance(0);
    el.width = gl.domElement.width;
    el.height = gl.domElement.height;
    el.getContext('2d')?.drawImage(gl.domElement, 0, 0);
  }), [known, canvasKey, embedded, still, get]);
  return null;
}

export default function Scene3D({ onEditSelection, onRender, embedded = false, shape }: {
  /** The assistant plugin's window: furniture and paint can be changed, walls
   *  and openings cannot, because only the first two travel with its link. */
  embedded?: boolean;
  /** Width by height of the picture, where it is only a part of the page. */
  shape?: number;
  onEditSelection?: () => void;
  onRender?: (p: import('../../lib/walkPhotos').WalkPhoto) => void;
} = {}) {
  const { center, radius } = useDesignBounds();
  const composerRef = useRef<any>(null);
  const scope = useContext(RoomScope);
  const dollhouse = useDesign((s) => s.dollhouse) || !!scope;
  const walkMode = useDesign((s) => s.walkMode);
  // Exploded view: storeys lifted apart (DesignScene). Not in a single-room scope.
  const exploded = useDesign((s) => s.exploded) && !scope;
  // Build-in-3D: when a floor-drawing tool is armed (from the Build sheet),
  // floor taps place draft points instead of opening the paint palette.
  const tool = useDesign((s) => s.tool);
  const buildArmed = !walkMode && (tool === 'wall' || tool === 'halfWall' || tool === 'fence' || tool === 'room' || tool === 'kitchen');
  // In-canvas pointer handlers can hold stale closures (R3F doesn't reliably
  // refresh an object's handler set), so they re-read the store at event time.
  const armedTool = (): string | null => {
    const st = useDesign.getState();
    return !st.walkMode && (st.tool === 'wall' || st.tool === 'halfWall' || st.tool === 'fence' || st.tool === 'room' || st.tool === 'kitchen') ? st.tool : null;
  };
  const [draft, setDraftState] = useState<Point[]>([]);
  // Handlers fire from stale R3F closures, so the live draft also lives in a
  // ref; and store commits must NEVER run inside a setState updater (React dev
  // double-invokes updaters — that shipped a double-wall bug once).
  const draftRef = useRef<Point[]>([]);
  const setDraft = (d: Point[]) => {
    draftRef.current = d;
    drawBridge.drafting3D = d.length > 0;
    setDraftState(d);
  };
  useEffect(() => () => { drawBridge.drafting3D = false; }, []);
  const sunTime = useDesign((s) => s.sunTime);

  // Time-of-day sun rig (drives sky + key light + fill so window light and
  // the visible sky always agree).
  const sun = sunModel(sunTime);
  // Place the key light exactly along `sun.dir` (uniform scale, no per-axis
  // fudge) so the shadow direction matches the sky's sun instead of drifting
  // from it. Distance is irrelevant to a directional light — only the angle is.
  const sunDist = radius * 2.5 + 10;
  const sunPos: [number, number, number] = [
    center[0] + sun.dir[0] * sunDist,
    center[1] + sun.dir[1] * sunDist,
    center[2] + sun.dir[2] * sunDist,
  ];
  // A low sun throws long shadows, so the ortho shadow frustum has to widen as
  // the sun drops or the far end of every shadow is clipped away.
  const shadowExtent = radius * (1.25 + (1 - sun.day) * 0.9);

  // Textured site ground. The old flat #eceae4 plane read as "no ground at all"
  // from outside — the building floated and cast shadows onto nothing. Procedural
  // (see textures.ts) so this costs no APK bytes.
  // Grid is a drawing aid, not scenery: show it only when a build tool is armed.
  const gridVisible = !walkMode && (tool === 'wall' || tool === 'halfWall' || tool === 'fence' || tool === 'room' || tool === 'kitchen');


  // One palette drives the sky dome, the fog and the sky fill light, so the
  // lawn fades into the horizon and the light always matches the sky.
  const sky = skyPalette(sun.day, sun.moon);
  setReflectionDaylight(sun.day); // glass mirrors a bright sky by day, almost nothing at night
  // Looking AT the house with its roof on, or INTO its rooms: the light balance
  // differs (see daylightRig).
  const cameraInside = useCameraInside();
  const outdoors = !dollhouse && !walkMode && !cameraInside;
  // Walking always has the ceilings on, whatever the Dollhouse switch says.
  const enclosed = cameraInside && (walkMode || !dollhouse);
  const fromRoom = enclosed && sun.moon === 0;
  setPlotHaze(center, radius, fromRoom);
  const rig = useMemo(() => daylightRig(sun, outdoors, enclosed, SHADOWED), [sun.day, sun.light, sun.moon, sun.ambient, sun.sunIntensity, outdoors, enclosed]); // eslint-disable-line react-hooks/exhaustive-deps

  const hemiSky = useMemo(() => new THREE.Color(fromRoom ? INDOOR_SKY : sky.hemi).multiplyScalar(rig.hemiSky), [fromRoom, sky.hemi, rig.hemiSky]);

  // Touch input state shared between the HTML overlay and the in-Canvas controller.
  const moveRef = useRef({ x: 0, y: 0 });
  const lookRef = useRef({ x: 0, y: 0 });
  const wakeWalk = useRef<(() => void) | null>(null);
  const walkBridge = useMemo<WalkBridge>(() => ({ report: null, visit: null }), []);

  // Decorate popover state (tap a wall/floor to repaint it in place).
  const [paintTap, setPaintTap] = useState<SurfaceTap | null>(null);
  // If post-processing fails on this GPU, drop it and render the plain scene.
  const [postFailed, setPostFailed] = useState(false);
  // A dropped GPU context leaves a permanently black canvas unless we both opt
  // into restoration and rebuild the scene. `canvasKey` forces a fresh Canvas
  // when the driver never restores on its own.
  const t3 = useI18n();
  const [contextLost, setContextLost] = useState(false);
  const [canvasKey, setCanvasKey] = useState(0);
  // The canvas key whose shaders are compiled (-1: none). Holds the first draw back.
  const [compiledKey, setCompiledKey] = useState(-1);
  // Another storey, the roof or another home brings its own lamps, and a new
  // number of lights gives every material a new shader. Drawn at once, that held
  // the page still for 11 to 15 s on a weak PC. In the chat's window, and in the
  // app when the home's style changes, the picture before stays up until the new
  // view is compiled. Never during a walk.
  const viewKey = useDesign((s) => viewOf(s, canvasKey, embedded));
  const [knownViews, setKnownViews] = useState<ReadonlySet<string>>(() => new Set());
  const stillRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => { heldView.shown = true; heldView.room = !!scope; return () => { heldView.shown = false; }; }, [scope]);
  const opened = compiledKey === canvasKey;
  const holding = opened && !walkMode && !knownViews.has(viewKey);
  const compiled = opened && !holding;
  const markCompiled = useCallback(() => {
    setCompiledKey(canvasKey);
    setKnownViews((was) => new Set(was).add(viewKey));
    heldView.ready = true;
  }, [canvasKey, viewKey]);
  // Graded device capability (+ user override) instead of a bare touch check, so
  // capable phones keep shadows instead of losing every effect at once.
  const caps = useMemo(() => tierCaps(activeTier(), IS_TOUCH || CAP_CONTINUOUS_FPS), []);
  // `lowPower` now means "skip the expensive extras", not "is touch" — a capable
  // phone keeps shadows. Post-processing stays off for any non-`post` tier, and a
  // driver crash (postFailed) disables it permanently for this session.
  const lowPower = !caps.shadows;
  // MSAA is a context attribute. Choose it once, using the full viewport
  // so switching from room planning to a fullscreen walk stays in budget.
  const [sampling] = useState(() => liveSampling(caps.tier, window.innerWidth * window.innerHeight));
  const antialias = sampling.antialias && canvasKey === 0;
  // The 50° field of view is vertical, so a portrait phone sees less than half
  // the width a desktop does and the opening view cropped the house at both
  // sides. Start further back there; pinch still zooms in as far as before.
  const portraitPull = useMemo(() => {
    const aspect = shape ?? window.innerWidth / Math.max(1, window.innerHeight);
    if (scope) return aspect < 0.75 ? Math.min(1.65, 0.65 / aspect) : 1;
    // The assistant's window is small: start closer, so the house fills it.
    return (aspect < 1 ? Math.min(1.7, Math.max(1, 0.8 / aspect)) : 1) * (embedded ? 0.7 : 1);
  }, [scope, embedded, shape]);
  const shownElevation = useDesign((s) => s.floors.find((f) => f.id === s.activeFloorId)?.elevation ?? 0);
  const wholeHouse = useDesign((s) => !s.dollhouse);
  const aimHeight = wholeHouse ? center[1] : shownElevation / 100 + 1.2;
  const noPost = postFailed || !caps.post;
  useEffect(() => {
    if (walkMode) setPaintTap(null);
  }, [walkMode]);

  // "Watch your plan build itself": once per project on this device (see
  // buildPlay), again from the toolbar's replay button. `buildRun` re-keys it
  // so a replay starts from the beginning.
  const [autoBuild] = useState(() => {
    if (scope) return false;
    const geom = Object.values(useDesign.getState().floorGeom);
    return autoBuildDue(getActiveId(), geom.reduce((n, g) => n + (g?.walls.length ?? 0), 0));
  });
  const [buildOn, setBuildOn] = useState(autoBuild);
  const [buildRun, setBuildRun] = useState(0);
  const buildFinish = useRef<(() => void) | null>(null);
  // Only an automatic play uses up the project's one play; a replay does not.
  useEffect(() => {
    if (autoBuild) markBuildPlayed(getActiveId());
  }, [autoBuild]);
  useEffect(() => {
    if (walkMode) setBuildOn(false);
  }, [walkMode]);
  useEffect(() => {
    buildReplay.current = () => {
      if (useDesign.getState().walkMode) return;
      buildFinish.current?.();
      setBuildRun((n) => n + 1);
      setBuildOn(true);
    };
    return () => {
      buildReplay.current = null;
    };
  }, []);

  // Close the paint palette as soon as the selection moves off the surface it
  // belongs to. Tapping furniture goes through a different path than
  // handleSurfaceTap, so a floor's palette used to stay open over an unrelated
  // selection — a 3D probe caught the popover still showing while a chair was
  // selected. Anchoring it to the selection keeps the two in step whatever
  // route the tap took.
  const selectedId = useDesign((st) => st.selection.id);
  const pieceSelected = useDesign((st) => st.selection.kind === 'furniture');
  useEffect(() => {
    if (paintTap && selectedId !== paintTap.id) setPaintTap(null);
  }, [selectedId, paintTap]);

  const addDraftPoint = (raw: Point) => {
    const st = useDesign.getState();
    const d = draftRef.current;
    // IKEA-grade snapping: existing wall points/edges, then square-to-grid.
    const p = snapDraftPoint(raw, d);
    if (st.tool === 'kitchen') {
      if (d.length === 0) {
        setDraft([p]);
      } else {
        const a = d[0];
        setDraft([]);
        st.addKitchenRun(a, p);
      }
    } else {
      setDraft([...d, p]);
    }
  };
  const finishDraft = () => {
    const st = useDesign.getState();
    const d = draftRef.current;
    setDraft([]);
    if ((st.tool === 'wall' || st.tool === 'halfWall' || st.tool === 'fence') && d.length >= 2) {
      const kind = st.tool === 'fence' ? 'fence' : st.tool === 'halfWall' ? 'half' : 'wall';
      noteWallsDrawn(() => { for (let i = 0; i < d.length - 1; i++) st.addWall(d[i], d[i + 1], kind); });
      if (st.tool === 'wall') st.detectRoomsFromWalls();
    } else if (st.tool === 'room' && d.length >= 3) {
      st.addRoom(d);
    }
  };
  // Reset the draft when the tool changes; expose Finish/Cancel to the shared
  // draw affordance (the same pill the 2D editor shows).
  useEffect(() => setDraft([]), [tool]);
  useEffect(() => {
    if (!buildArmed) return;
    drawBridge.finish = finishDraft;
    drawBridge.cancel = () => setDraft([]);
    drawBridge.undoPoint = () => setDraft(draftRef.current.slice(0, -1));
    // Exact dimensions: retype the just-drawn segment to a precise length
    // along its (snapped) direction — wired to the draw-affordance input.
    drawBridge.setLength = (cm: number) => {
      const st = useDesign.getState();
      if (st.tool === 'kitchen' || !(cm > 0)) return;
      const d = draftRef.current;
      if (d.length < 2) return;
      const a = d[d.length - 2];
      const b = d[d.length - 1];
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const nb = { x: a.x + ((b.x - a.x) / len) * cm, y: a.y + ((b.y - a.y) / len) * cm };
      setDraft([...d.slice(0, -1), nb]);
    };
    const min = tool === 'room' ? 3 : tool === 'wall' || tool === 'halfWall' || tool === 'fence' ? 2 : 1;
    useDraw.getState().setActive(draft.length >= min);
    return () => {
      drawBridge.finish = null;
      drawBridge.cancel = null;
      drawBridge.undoPoint = null;
      drawBridge.setLength = null;
      useDraw.getState().setActive(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buildArmed, draft, tool]);

  const handleSurfaceTap = (tap: SurfaceTap) => {
    if (embedded && tap.kind === 'opening') return;
    if (armedTool()) {
      // Drawing owns surface taps — floors AND walls (wall taps carry their
      // plan position too, so a kitchen run can be tapped out along a wall,
      // and the snap engine tidies the point onto the wall line).
      if (tap.position) addDraftPoint(tap.position);
      setPaintTap(null);
      return;
    }
    const st = useDesign.getState();
    const pending = st.pendingFurnitureType;
    if (pending) {
      const entry = CATALOG_BY_TYPE[pending];
      if (!entry?.opening && tap.position && tap.kind === 'wall' && isWallPlaceable(entry)) {
        const wall = st.walls.find((candidate) => candidate.id === tap.id);
        if (wall) {
          // A wall panel (mountY 0) stands on the floor wherever the wall was tapped.
          const preferredBase = tap.elevation != null && entry.mountY !== 0
            ? tap.elevation - entry.height / 2
            : entry.mountY ?? 110;
          const maxBase = Math.max(0, wall.height - entry.height);
          // Kitchen wall units hang in one line, above the units below them.
          const unit = isKitchenUnit(pending) && entry.mountY != null
            ? wallPlace({ type: pending, position: tap.position, rotation: 0, width: entry.width, depth: entry.depth, height: entry.height, elevation: entry.mountY }, tap.position, st, wall)
            : null;
          const { position, rotation } = unit ?? hangOnWall(wall, tap.position, entry.depth);
          const id = st.addFurniture(pending, position, {
            rotation,
            elevation: Math.max(0, Math.min(maxBase, unit ? entry.mountY! : preferredBase)),
          });
          st.select({ kind: 'furniture', id });
          st.setPendingFurniture(null);
          st.setTool('select');
          notifyPlacementComplete(pending);
        }
      } else if (entry && !entry.opening && tap.position && !isWallPlaceable(entry) && (tap.kind === 'room' || (tap.kind === 'wall' && hasBack(entry)))) {
        const wall = tap.kind === 'wall' ? st.walls.find((w) => w.id === tap.id) : undefined;
        const elevation = isSurfacePlaceable(entry)
          ? supportElevationAt(tap.position, st.furniture)
          : 0;
        // A chair takes a free place at its table, a cupboard stands against its wall.
        const at = elevation ? null
          : placePiece({ type: pending, position: tap.position, rotation: 0, width: entry.width, depth: entry.depth, height: entry.height }, tap.position, st, wall);
        const id = st.addFurniture(pending, at?.position ?? tap.position, { elevation, rotation: at?.rotation });
        st.select({ kind: 'furniture', id });
        st.setPendingFurniture(null);
        st.setTool('select');
        notifyPlacementComplete(pending);
      }
      // Placement mode owns surface taps; never open the paint palette while
      // the user is trying to add an object.
      setPaintTap(null);
      return;
    }
    // Choosing several pieces: a missed tap must not open the paint palette.
    if (st.multiPick) return;
    setPaintTap(tap);
  };

  // Fluid interaction on demand-rendering: 'demand' keeps an idle scene at
  // 0 fps (battery), but orbit damping needs continuous frames — relying on the
  // invalidate chain stutters on loaded phones (each dropped link kills the
  // inertia). So while a pointer is down (or a wheel/pinch is happening) we
  // switch to 'always', then fall back to 'demand' shortly after the gesture —
  // long enough for the damping tail to ease out smoothly.
  const [interacting, setInteracting] = useState(false);
  const interactEndTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const beginInteract = () => {
    if (CAP_CONTINUOUS_FPS) return;
    if (interactEndTimer.current) clearTimeout(interactEndTimer.current);
    setInteracting(true);
  };
  const scheduleInteractEnd = () => {
    if (CAP_CONTINUOUS_FPS) return;
    if (interactEndTimer.current) clearTimeout(interactEndTimer.current);
    interactEndTimer.current = setTimeout(() => setInteracting(false), 1200);
  };
  useEffect(() => () => {
    if (interactEndTimer.current) clearTimeout(interactEndTimer.current);
  }, []);

  return (
    <div
      style={{ position: 'absolute', inset: 0 }}
      onPointerDownCapture={() => {
        // A tap or click anywhere on the 3D view skips the build animation.
        buildFinish.current?.();
        beginInteract();
      }}
      onPointerUpCapture={scheduleInteractEnd}
      onPointerCancelCapture={scheduleInteractEnd}
      onWheelCapture={() => {
        beginInteract();
        scheduleInteractEnd();
      }}
    >
    {CAP_CONTINUOUS_FPS && (!lowPower || antialias) && compiled && !contextLost && <FreezeWatch />}
    {/* Unmounted while the context is lost. three.js keeps drawing against the
        dead context otherwise and throws on its null attributes — the view is
        already blank at that point, so there is nothing to preserve. */}
    {!contextLost && (
    <Canvas
      key={canvasKey}
      // Mobile perf tier: touch devices drop post-processing + shadows and cap
      // DPR — the biggest GPU costs — to keep 3D navigation smooth on Android.
      // (High-res photo/plan exports are separate and stay full quality.)
      flat={!noPost} // when post is dropped, let three apply its own tone mapping
      shadows={caps.softShadows ? 'soft' : caps.shadows}
      frameloop={!compiled ? 'never' : (walkMode || interacting) && !CAP_CONTINUOUS_FPS ? 'always' : 'demand'}
      dpr={[1, caps.maxDpr]}
      performance={{ min: lowPower && !antialias ? 0.6 : sampling.minScale, debounce: 250 }}
      gl={{
        antialias,
        preserveDrawingBuffer: false,
        powerPreference: lowPower ? 'low-power' : 'high-performance',
        // Same curve on every tier: the composer applies it when post is on,
        // three itself when it is off. Neutral keeps a chosen paint or fabric
        // the colour it was picked as; ACES shifted hues and greyed the whites.
        toneMapping: noPost ? THREE.NeutralToneMapping : THREE.NoToneMapping,
      }}
      camera={{ position: [center[0] + radius * 0.95 * portraitPull, radius * 1.0 * portraitPull, center[2] + radius * 0.95 * portraitPull], fov: 50 }}
      style={{ position: 'absolute', inset: 0 }}
      onPointerMissed={() => {
        useDesign.getState().clearSelection();
        setPaintTap(null);
      }}
    >
      {/* Demand rendering keeps 120 Hz phones from redrawing an idle scene;
          AdaptiveDpr lowers interaction cost further if a frame budget slips. */}
      <ContextLossGuard
        onLost={() => {
          if (CAP_CONTINUOUS_FPS && antialias) markStruggled();
          setCompiledKey(-1);
          setContextLost(true);
        }}
        onRestored={() => setContextLost(false)}
      />
      <AdaptiveDpr pixelated={false} />
      {/* Soft daytime sky + gentle distance fog: gives renders a horizon and
          natural light falloff instead of a flat grey void. */}
      {/* Dome radius must sit inside the camera far plane (default 1000). */}
      <GradientSky palette={sky} glowDir={sun.dir} glowColor={sun.sunColor} day={sun.day} moon={sun.moon} />
      {/* Distance fog for a soft horizon — kept BEYOND the max orbit distance
          (radius*8+20) so it only fades the far ground/grid, never the building
          itself. The old radius*5..14 range sat inside the zoom range, so zooming
          out washed the whole model to the fog colour ("fades to white"). */}
      <fog attach="fog" args={[horizonHaze(sky, sun.day, sun.moon), radius * 8 + 15, radius * 18 + 80]} />
      {sun.moon > 0.3 && <Stars radius={260} depth={50} count={caps.post ? 1600 : 700} factor={7} saturation={0} fade speed={0} />}
      {/* drei <SoftShadows> (PCSS) is gone (1.22.49): it patched the shadow code of every material and
          forced a full gl.compile, ~21 s of frozen first 3D on an Intel HD 530. Soft shadows now come from
          three's own PCFSoftShadowMap via the Canvas `shadows="soft"` prop above. */}

      {/* Airier interiors: lifted ambient/hemisphere + softened shadows so
          rooms behind walls read bright and clean instead of murky. */}
      {/* An idle walk can sleep after one frame. Check indoor lighting
          immediately after the camera jumps between orbit and eye level. */}
      <CameraInsideProbe key={walkMode ? 'walk' : 'orbit'} />
      <ambientLight intensity={rig.ambient} color={rig.ambientColor} />
      <hemisphereLight intensity={rig.hemi} groundColor={rig.hemiGround} color={hemiSky} />
      {/* Sun key light — position, colour and intensity track time of day, so
          shadows and the light spilling through windows match the sky. */}
      <directionalLight
        // Aim at the design, not the world origin (the default target). The
        // light sits at centre + dir, so anything else skews the shadows off
        // the sky's sun and, on a plan drawn away from the origin, slides the
        // shadow frustum off the building altogether.
        ref={(light: THREE.DirectionalLight | null) => {
          if (!light) return;
          light.target.position.set(center[0], center[1], center[2]);
          light.target.updateMatrixWorld();
        }}
        position={sunPos}
        intensity={rig.sun}
        color={sun.sunColor}
        castShadow={caps.shadows}
        shadow-intensity={rig.shadow}
        // 2048 over a frustum tightened to the design (was 1024 over ±radius*2,
        // i.e. ~4x fewer texels per metre) — shadow edges now read as edges.
        shadow-mapSize={[caps.shadowMapSize, caps.shadowMapSize]}
        // normalBias is what actually fixes acne on large flat surfaces (floors,
        // and later the roof); with it the depth bias can be much gentler, which
        // stops contact points detaching ("peter-panning").
        shadow-bias={-0.0001}
        shadow-normalBias={0.02}
        shadow-camera-left={-shadowExtent}
        shadow-camera-right={shadowExtent}
        shadow-camera-top={shadowExtent}
        shadow-camera-bottom={-shadowExtent}
        // A fixed 80 m far plane silently clipped shadows on large plans; the
        // light now sits sunDist away, so scale the far plane past it.
        shadow-camera-far={sunDist + radius * 2 + 20}
      />
      {/* Cool sky fill outside; in a room, the light of its windows. */}
      <WindowLight center={center} sunDir={sun.dir} outside={rig.skyFill} indoors={rig.windowKey} />
      <StudioEnvironment key={Math.round(sun.light * 4)} day={sun.light} envResolution={caps.envResolution} gain={rig.envGain} />

      {/* ContactShadows renders the scene and four blur passes outside
          AndroidDraw. Keep the sun map on capable Android devices instead. */}
      {caps.contactShadows && !CAP_CONTINUOUS_FPS && (
        <FreshContactShadows
          position={[center[0], 0.015, center[2]]}
          // Sized to the plan, not twice past it: the same 1024 px now covers
          // half the width, so a chair leg is a few texels instead of one and
          // the contact shadow reads as a shadow rather than a faint haze.
          scale={Math.max(20, radius * 2)}
          resolution={1024}
          blur={2}
          far={2.2}
          opacity={0.55}
          color="#100d0a"
        />
      )}

      {/* Battery saver tier: the walls' sun shadows, baked on the CPU into one
          small texture on one quad (no shadow map, no extra pass). */}
      {!scope && !caps.shadows && !caps.contactShadows && (
        // Baked from the plan, not the scene, so it would show the walls'
        // shadows before the walls: held back while the build animation plays.
        <group name="build-hold">
          <SunShade center={center} radius={radius} dir={sun.dir} strength={0.5 * shadeStrength(sun.sunIntensity, sun.dir[1])} />
        </group>
      )}

      {/* Ground + grid */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        name="site-lawn"
        position={[center[0], -0.01, center[2]]}
        receiveShadow
        // NB: attached unconditionally — R3F doesn't reliably re-register an
        // object whose handler toggles between undefined and a function.
        onClick={(e) => {
          if (!armedTool()) {
            // A tap on the ground outside the house lets go of whatever is
            // selected, as a tap on empty paper does in 2D. Not at the end of
            // an orbit drag, and not while an object is waiting to be placed.
            if (e.delta <= 4 && !useDesign.getState().pendingFurnitureType && !useDesign.getState().multiPick
              && !e.nativeEvent.shiftKey) {
              useDesign.getState().clearSelection();
              setPaintTap(null);
            }
            return;
          }
          e.stopPropagation();
          addDraftPoint({ x: e.point.x / 0.01, y: e.point.z / 0.01 });
        }}
      >
        <planeGeometry args={LAWN_GEOMETRY} />
        {/* White, not the grass colour: the texture already carries it, and
            multiplying the two squared the green into a dark, garish lawn. */}
        {scope ? <meshStandardMaterial color="#536477" roughness={1} /> : <LawnMaterial tint={rig.groundTint} />}
      </mesh>
      {/* CAD grid only while actually drawing. It used to render unconditionally,
          which put survey lines across the lawn in every exterior view (and every
          render). Building tools still get their alignment reference. */}
      {gridVisible && (
        <Grid
          position={[center[0], 0, center[2]]}
          args={[120, 120]}
          cellSize={1}
          cellColor="#dadce0"
          sectionSize={5}
          sectionColor="#c6c9ce"
          fadeDistance={radius * 6}
          infiniteGrid
        />
      )}

      {/* Force solid walls while walking so the real interior is visible. */}
      {/* Not in walk mode: indoors it is out of sight, and it is not walkable ground. */}
      {CAP_CONTINUOUS_FPS && <AndroidDraw />}
      {!scope && !walkMode && <StreetScene />}
      {!scope && <Treeline center={center} radius={radius} day={sun.day} moon={sun.moon} indoors={enclosed} />}
      <SceneTextureWake />
      <DesignScene
        interactive={!walkMode}
        dollhouse={walkMode ? false : dollhouse}
        dollhouseInstant={CAP_CONTINUOUS_FPS && lowPower}
        transmission={!noPost}
        shade={noPost ? 'full' : 'light'}
        fromRoom={fromRoom}
        exploded={exploded}
        onSurfaceTap={walkMode ? undefined : handleSurfaceTap}
        // The floor mirror needs a ceiling over it. In the cut-away view there is
        // none, so polished floors mirrored the open sky: seen from low down they
        // washed out to white and came back as the camera rose (a tester saw the
        // floor flicker and vanish while orbiting). Exploded opens every storey
        // to the sky the same way.
        reflections={noPost || ((dollhouse || exploded) && !walkMode) ? 'glass' : 'full'}
      />
      {buildOn && !walkMode && (
        <BuildAnimation
          key={buildRun}
          lite={caps.tier === 'low'}
          finishRef={buildFinish}
          onDone={() => setBuildOn(false)}
        />
      )}

      {/* Touch selection actions over the selected object. Suppressed while
          walking or while a draw tool is armed — both own the tap surface.
          Not touch-gated: this replaces the old ±45° rotate pill, which desktop
          had too, so gating it would have removed rotate from 3D on desktop. */}
      {/* The exploded view is view-only: these sit at the storeys' real
          heights, so they leave while the storeys are lifted apart. */}
      {!scope && !walkMode && !exploded && !armedTool() && <SelectionRing3D onEdit={embedded ? undefined : () => onEditSelection?.()} />}
      {!scope && !walkMode && !exploded && !armedTool() && <HeightHandle3D />}
      {!scope && !walkMode && !exploded && !armedTool() && (!embedded || pieceSelected) && <SelectionKeys />}

      <SelectionGlow />
      <ChangeSparks />

      {!noPost && (
        <PostFXBoundary onFail={() => setPostFailed(true)}>
          <EffectComposer ref={composerRef} multisampling={4} enableNormalPass>
            {/* Tight and light: at 1.1 m and twice the strength the corners of a pale
                room went grey, as if the paint were dirty. */}
            <N8AO aoRadius={0.75} intensity={1.5} distanceFalloff={1} halfRes />
            {/* Lamps and lit shades glow more as daylight fades. */}
            <Bloom mipmapBlur intensity={0.16 + (1 - sun.day) * 0.26} luminanceThreshold={1.0} />
            <Vignette offset={0.3} darkness={0.38} />
            <ToneMapping mode={ToneMappingMode.NEUTRAL} />
          </EffectComposer>
        </PostFXBoundary>
      )}

      {opened && <HoldNewView known={knownViews} canvasKey={canvasKey} embedded={embedded} still={stillRef} />}
      <CompileGate key={viewKey} ready={compiled} onReady={markCompiled} composited={!noPost} />
      <CaptureBridge composerRef={composerRef} buildFinish={buildFinish} />
      <RenderedBeacon />
      {!walkMode && <ZoomBridge />}
      <PortraitLift enabled={!scope && !walkMode} />
      {embedded && !scope && !walkMode && <FrameHome center={center} radius={radius} pull={portraitPull} y={aimHeight} />}
      {scope && <FrameRoom key={scope.geom.rooms[0].id} center={center} radius={radius} roomId={scope.geom.rooms[0].id} />}
      <group userData={{ overlay: true }}>
        {!scope && !walkMode && !buildArmed && !exploded && <FocusAnchor />}
        {!scope && !walkMode && !buildArmed && !exploded && !embedded && <WallEndpointHandles />}
        {buildArmed && draft.length > 0 && <BuildGhost draft={draft} tool={tool} />}
      </group>

      {walkMode ? (
        <WalkControls isTouch={IS_TOUCH} moveRef={moveRef} lookRef={lookRef} wakeRef={wakeWalk} bridge={walkBridge} />
      ) : (
        <OrbitControls
          target={center}
          enableDamping
          dampingFactor={0.09}
          rotateSpeed={0.8}
          zoomSpeed={1.1}
          panSpeed={0.8}
          zoomToCursor
          screenSpacePanning
          minPolarAngle={0.05}
          maxPolarAngle={Math.PI / 2.05}
          minDistance={3}
          maxDistance={radius * 8 + 20}
          makeDefault
          regress
        />
      )}
    </Canvas>
    )}

    <canvas ref={stillRef} aria-hidden style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', display: holding && !contextLost ? 'block' : 'none' }} />
    {holding && !contextLost && (
      <div role="status" className="stage-holding" style={{ position: 'absolute', top: embedded ? 12 : '38%', left: '50%', transform: 'translateX(-50%)', display: 'flex', gap: 8, alignItems: 'center', padding: '8px 14px', borderRadius: 999, background: 'rgba(17,20,27,0.86)', color: '#fff', fontSize: 14, pointerEvents: 'none', zIndex: 5 }}><span className="spin" /> {t3('Loading 3D…')}</div>
    )}
    {!contextLost && !opened && (
      <div className="stage-loading" style={{ background: 'var(--bg, #fff)' }}><span className="spin" /> {t3('Loading 3D…')}</div>
    )}

    {/* Decorate popover, anchored at the tapped surface. */}
    {/* On a phone the wall and floor palette is the strip above the selection dock
        (MobileMaterialStrip): a popover here would cover the surface being painted. */}
    {paintTap && !walkMode && (paintTap.kind === 'opening' || embedded || !phoneStrip()) && (
      <PaintPopover tap={paintTap} onClose={() => setPaintTap(null)} />
    )}
    {/* A dropped context used to leave a silent black rectangle with no way
        back. Say so, and offer the rebuild — the driver often does not restore
        on its own, and remounting the Canvas gets a fresh context. */}
    {contextLost && (
      <div className="gl-lost" role="alert">
        <p>{t3('The 3D view was interrupted by your device.')}</p>
        <button
          className="btn primary"
          onClick={() => {
            setContextLost(false);
            setCanvasKey((k) => k + 1);
          }}
        >
          {t3('Reload 3D')}
        </button>
      </div>
    )}

    {/* Walk-mode HUD: hint, exit, and (on touch) on-screen movement controls. */}
    {walkMode && (
      <>
        <WalkHud bridge={walkBridge} touch={IS_TOUCH} onRender={onRender} />
        {IS_TOUCH && <WalkTouchControls moveRef={moveRef} lookRef={lookRef} wakeRef={wakeWalk} />}
      </>
    )}
    </div>
  );
}
