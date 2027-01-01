import { shownFloors, shownWalls, viewNow } from '../../lib/wallWork';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { PointerLockControls } from '@react-three/drei';
import * as THREE from 'three';
import { useDesign } from '../../store/designStore';
import { ChevronUp } from 'lucide-react';
import { approachVelocity, EYE_HEIGHT, firstRoom, walkStart, PLAYER_RADIUS, roomView, slideFurniture, WALK_SPEED, walkFov, walkObstacles } from '../../lib/walkView';
import type { Room } from '../../types';
import type { WalkBridge } from './WalkHud';
import {
  buildWalkWallSegments,
  isAtStairEnd,
  stairLanding,
  type WalkWallSegment,
} from '../../lib/walkNavigation';
import { isStairs } from '../../lib/stairs';
import { useDesignBounds, M } from './DesignScene';
import { crosses, doorInReach, useWalkDoors, walkDoors, type WalkDoor } from '../../lib/walkDoors';
import { isMoved, motionOf, pieceInReach } from '../../lib/motion';
import { movePiece } from '../../lib/usePieceMotion';
import { useRemoteCatalog } from '../../lib/remoteCatalog';

/**
 * First-person "walk through" controller for the 3D view.
 *
 * Desktop: drei <PointerLockControls> (click canvas to lock, Esc to exit) +
 *   WASD / arrow keys to move, Shift to run. Movement is delta-time smoothed
 *   and locked to the floor plane (no flying).
 * Touch:   on-screen left joystick to move + right-side drag to look.
 *
 * Movement is collision-checked against wall segments so you can't walk
 * through walls, and clamped to the building bounds as a safety net.
 */

const RUN_MULT = 1.85;
const LOOK_SPEED = 1.85;

/** A dialog the visitor can see, which takes the keys (the saved photos, say).
 * Only a visible one: the phone's Build sheet is on the page all the time,
 * closed, and counting it left every computer unable to walk. */
const dialogShown = () => [...document.querySelectorAll('[role="dialog"]')]
  .some((d) => d.getAttribute('aria-hidden') !== 'true' && d.getClientRects().length > 0);

/** Closest point on segment AB to point P (all in XZ), returned as {x,z,d2}. */
function closestOnSeg(px: number, pz: number, s: WalkWallSegment) {
  const dx = s.bx - s.ax;
  const dz = s.bz - s.az;
  const len2 = dx * dx + dz * dz || 1e-9;
  let t = ((px - s.ax) * dx + (pz - s.az) * dz) / len2;
  t = Math.max(0, Math.min(1, t));
  const cx = s.ax + dx * t;
  const cz = s.az + dz * t;
  const ddx = px - cx;
  const ddz = pz - cz;
  return { x: cx, z: cz, d2: ddx * ddx + ddz * ddz };
}

/** Slide a desired XZ position out of any wall it penetrates. */
function resolveCollisions(px: number, pz: number, segs: WalkWallSegment[]): [number, number] {
  let x = px;
  let z = pz;
  // A couple of passes so corners (two walls at once) settle.
  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    for (const s of segs) {
      const minDist = s.pad + PLAYER_RADIUS;
      const c = closestOnSeg(x, z, s);
      const d2 = c.d2;
      if (d2 < minDist * minDist) {
        const d = Math.sqrt(d2) || 1e-4;
        let nx = (x - c.x) / d;
        let nz = (z - c.z) / d;
        if (d < 1e-4) {
          // On the wall line — push along its normal direction.
          const wdx = s.bx - s.ax;
          const wdz = s.bz - s.az;
          const wl = Math.hypot(wdx, wdz) || 1;
          nx = -wdz / wl;
          nz = wdx / wl;
        }
        const push = minDist - d;
        x += nx * push;
        z += nz * push;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return [x, z];
}

/** On-screen touch controls. Rendered as an HTML overlay (outside Canvas). */
type WalkInput = {
  moveRef: React.MutableRefObject<{ x: number; y: number }>;
  lookRef: React.MutableRefObject<{ x: number; y: number }>;
  wakeRef: React.MutableRefObject<(() => void) | null>;
};

export function WalkTouchControls({ moveRef, lookRef, wakeRef }: WalkInput) {
  const joyBase = useRef<HTMLDivElement>(null);
  const joyKnob = useRef<HTMLDivElement>(null);
  const joyId = useRef<number | null>(null);
  const joyOrigin = useRef({ x: 0, y: 0 });

  const lookId = useRef<number | null>(null);
  const lookLast = useRef({ x: 0, y: 0 });
  const lookFrom = useRef({ x: 0, y: 0, at: 0 });

  const JOY_R = 38; // px travel radius

  const onJoyStart = (e: React.PointerEvent) => {
    if (joyId.current !== null) return;
    joyId.current = e.pointerId;
    joyOrigin.current = { x: e.clientX, y: e.clientY };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onJoyMove = (e: React.PointerEvent) => {
    if (joyId.current !== e.pointerId) return;
    let dx = e.clientX - joyOrigin.current.x;
    let dy = e.clientY - joyOrigin.current.y;
    const len = Math.hypot(dx, dy);
    if (len > JOY_R) {
      dx = (dx / len) * JOY_R;
      dy = (dy / len) * JOY_R;
    }
    if (joyKnob.current) joyKnob.current.style.transform = `translate(${dx}px, ${dy}px)`;
    const gain = Math.max(0, Math.min(1, (len - 3) / (JOY_R - 3))) / (Math.min(len, JOY_R) || 1);
    moveRef.current = { x: dx * gain, y: dy * gain };
    wakeRef.current?.();
  };
  const onJoyEnd = (e: React.PointerEvent) => {
    if (joyId.current !== e.pointerId) return;
    joyId.current = null;
    if (joyKnob.current) joyKnob.current.style.transform = 'translate(0px, 0px)';
    moveRef.current = { x: 0, y: 0 };
  };

  const onLookStart = (e: React.PointerEvent) => {
    if (lookId.current !== null) return;
    lookId.current = e.pointerId;
    lookLast.current = { x: e.clientX, y: e.clientY };
    lookFrom.current = { x: e.clientX, y: e.clientY, at: e.timeStamp };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onLookMove = (e: React.PointerEvent) => {
    if (lookId.current !== e.pointerId) return;
    const dx = e.clientX - lookLast.current.x;
    const dy = e.clientY - lookLast.current.y;
    lookLast.current = { x: e.clientX, y: e.clientY };
    lookRef.current = { x: lookRef.current.x + dx, y: lookRef.current.y + dy };
    wakeRef.current?.();
  };
  const onLookEnd = (e: React.PointerEvent) => {
    if (lookId.current !== e.pointerId) return;
    lookId.current = null;
    // A tap that is not a look round opens or shuts the door in front.
    const from = lookFrom.current;
    if (e.type === 'pointerup' && e.timeStamp - from.at < 300 && Math.hypot(e.clientX - from.x, e.clientY - from.y) < 8) useWalkDoors.getState().toggle();
  };

  return (
    <div className="walk-touch">
      <div
        ref={joyBase}
        className="walk-joystick"
        onPointerDown={onJoyStart}
        onPointerMove={onJoyMove}
        onPointerUp={onJoyEnd}
        onPointerCancel={onJoyEnd}
        onLostPointerCapture={onJoyEnd}
      >
        {[0, 90, 180, 270].map(deg => <ChevronUp key={deg} size={16} style={{ transform: `rotate(${deg}deg) translateY(-45px)` }} />)}
        <div ref={joyKnob} className="walk-joystick-knob" />
      </div>
      <div
        className="walk-look"
        onPointerDown={onLookStart}
        onPointerMove={onLookMove}
        onPointerUp={onLookEnd}
        onPointerCancel={onLookEnd}
        onLostPointerCapture={onLookEnd}
      />
    </div>
  );
}

export default function WalkControls({
  isTouch,
  moveRef,
  lookRef,
  wakeRef,
  bridge,
}: WalkInput & { isTouch: boolean; bridge: WalkBridge }) {
  const { camera, gl, invalidate, frameloop, size } = useThree();
  const reduced = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches, []);
  const motion = useRef({ vx: 0, vz: 0, distance: 0, lift: 0 });
  // The overlay lives outside Canvas. Wake a sleeping Android walk on input,
  // then keep requesting frames only while moving or climbing stairs.
  useEffect(() => {
    if (frameloop !== 'demand') return;
    wakeRef.current = invalidate;
    invalidate();
    return () => { wakeRef.current = null; };
  }, [frameloop, invalidate, wakeRef]);
  useEffect(() => () => {
    moveRef.current = { x: 0, y: 0 };
    lookRef.current = { x: 0, y: 0 };
  }, [moveRef, lookRef]);
  const { center, radius } = useDesignBounds();
  const walls = useDesign((s) => shownWalls(s.walls, viewNow(s)));
  const openings = useDesign((s) => s.openings);
  const floors = useDesign((s) => s.floors);
  const floorGeom = useDesign((s) => shownFloors(s.floorGeom, viewNow(s)));
  const activeFloorId = useDesign((s) => s.activeFloorId);
  const setActiveFloor = useDesign((s) => s.setActiveFloor);
  const setWalkMode = useDesign((s) => s.setWalkMode);

  // Build padded collision segments from the current walls.
  const segs = useMemo(() => buildWalkWallSegments(walls, openings), [walls, openings]);
  // Doors: a shut one is as solid as the wall, and the one in front can be moved.
  const rooms = useDesign((s) => s.rooms);
  const moved = useWalkDoors((s) => s.moved);
  const doors = useMemo(() => walkDoors(walls, openings, rooms), [walls, openings, rooms]);
  const solids = useMemo(() => [...segs, ...doors.filter((d) => !(moved[d.id] ?? d.open))], [segs, doors, moved]);
  useEffect(() => () => useWalkDoors.getState().reset(), []);
  useEffect(() => { invalidate(); }, [moved, invalidate]);
  const obstacles = useMemo(() => walkObstacles(floorGeom[activeFloorId]?.furniture ?? []), [floorGeom, activeFloorId]);
  const { entries } = useRemoteCatalog();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `entries`: how pieces move comes with the online list
  const movers = useMemo(() => (floorGeom[activeFloorId]?.furniture ?? []).filter((f) => motionOf(f.type)), [floorGeom, activeFloorId, entries]);
  const orderedFloors = useMemo(() => [...floors].sort((a, b) => a.elevation - b.elevation), [floors]);
  const activeIndex = orderedFloors.findIndex((floor) => floor.id === activeFloorId);
  const activeElevation = (orderedFloors[activeIndex]?.elevation ?? 0) * M;

  // Keyboard state for desktop movement.
  const keys = useRef<Record<string, boolean>>({});
  // Touch look orientation (yaw/pitch) so it survives across frames.
  const euler = useRef(new THREE.Euler(0, 0, 0, 'YXZ'));
  const transition = useRef<null | {
    elapsed: number;
    fromY: number;
    toY: number;
    targetX: number;
    targetZ: number;
  }>(null);
  const stairCooldown = useRef(0);

  // Keep the orbit camera intact across a visit. A change of phone orientation
  // adjusts the lens without moving the visitor back to the starting point.
  useLayoutEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    const pos = cam.position.clone(), rotation = cam.quaternion.clone();
    const { fov, near } = cam;
    cam.near = 0.045;
    return () => {
      cam.position.copy(pos);
      cam.quaternion.copy(rotation);
      cam.fov = fov;
      cam.near = near;
      cam.updateProjectionMatrix();
    };
  }, [camera]);
  useLayoutEffect(() => {
    const cam = camera as THREE.PerspectiveCamera;
    cam.fov = walkFov(size.width / Math.max(1, size.height));
    cam.updateProjectionMatrix();
    invalidate();
  }, [camera, size.width, size.height, invalidate]);

  useLayoutEffect(() => {
    const visit = (room?: Room) => {
      const pose = room ? roomView(room, segs, obstacles, walls, openings) : { x: center[0], z: center[2], yaw: 0, pitch: -0.15 };
      camera.position.set(pose.x, activeElevation + EYE_HEIGHT, pose.z);
      euler.current.set(pose.pitch, pose.yaw, 0, 'YXZ');
      camera.quaternion.setFromEuler(euler.current);
      transition.current = null;
      motion.current = { vx: 0, vz: 0, distance: 0, lift: 0 };
      moveRef.current = { x: 0, y: 0 };
      lookRef.current = { x: 0, y: 0 };
      invalidate();
    };
    bridge.visit = visit;
    return () => { bridge.visit = null; };
  }, [activeElevation, bridge, camera, center, invalidate, lookRef, moveRef, obstacles, segs, walls, openings]);

  useLayoutEffect(() => {
    const { rooms: all } = useDesign.getState();
    bridge.visit?.(all.find((r) => r.id === walkStart.roomId) ?? firstRoom(all));
  }, [bridge, camera]);

  useEffect(() => {
    const stop = () => {
      keys.current = {};
      moveRef.current = { x: 0, y: 0 };
      lookRef.current = { x: 0, y: 0 };
      motion.current.vx = motion.current.vz = 0;
      invalidate();
    };
    window.addEventListener('blur', stop);
    return () => window.removeEventListener('blur', stop);
  }, [invalidate, moveRef, lookRef]);

  // Desktop keyboard listeners.
  useEffect(() => {
    if (isTouch) return;
    const down = (e: KeyboardEvent) => {
      if (dialogShown()) return;
      if (e.code === 'Escape' && !document.pointerLockElement) {
        const close = document.querySelector<HTMLButtonElement>('.close-camera');
        if (close) close.click();
        else setWalkMode(false);
        return;
      }
      if (e.code === 'KeyE' && !e.repeat) useWalkDoors.getState().toggle();
      keys.current[e.code] = true;
      wakeRef.current?.();
    };
    const up = (e: KeyboardEvent) => {
      keys.current[e.code] = false;
    };
    // With the pointer held for looking round, a click is the hand on the door.
    const press = () => { if (document.pointerLockElement === gl.domElement) useWalkDoors.getState().toggle(); };
    window.addEventListener('mousedown', press);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('mousedown', press);
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      keys.current = {};
    };
  }, [isTouch, wakeRef, setWalkMode, gl]);

  const forward = useRef(new THREE.Vector3());
  const right = useRef(new THREE.Vector3());

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.075); // clamp to avoid tunnelling on stalls
    stairCooldown.current = Math.max(0, stairCooldown.current - dt);

    if (transition.current) {
      wakeRef.current?.();
      const current = transition.current;
      current.elapsed += dt;
      const t = reduced ? 1 : Math.min(1, current.elapsed / 1.3);
      const eased = t * t * (3 - 2 * t);
      camera.position.y = THREE.MathUtils.lerp(current.fromY, current.toY, eased);
      camera.position.x = THREE.MathUtils.lerp(camera.position.x, current.targetX, Math.min(1, dt * 5));
      camera.position.z = THREE.MathUtils.lerp(camera.position.z, current.targetZ, Math.min(1, dt * 5));
      if (t >= 1) {
        camera.position.set(current.targetX, current.toY, current.targetZ);
        transition.current = null;
        stairCooldown.current = 1.25;
      }
      bridge.report?.(camera);
      return;
    }

    // --- Look (touch only; desktop look is handled by PointerLockControls) ---
    if (isTouch && (lookRef.current.x !== 0 || lookRef.current.y !== 0)) {
      const w = Math.min(gl.domElement.clientWidth, gl.domElement.clientHeight) || 1;
      euler.current.setFromQuaternion(camera.quaternion);
      // Consume a short tail of the drag on the next frames. Integrate every
      // pixel once regardless of the phone's refresh rate.
      const fraction = reduced ? 1 : 1 - Math.exp(-dt * 36);
      const look = lookRef.current;
      const dx = Math.abs(look.x) < 0.4 ? look.x : look.x * fraction;
      const dy = Math.abs(look.y) < 0.4 ? look.y : look.y * fraction;
      euler.current.y -= (dx / w) * LOOK_SPEED;
      euler.current.x -= (dy / w) * LOOK_SPEED * 0.78;
      look.x -= dx;
      look.y -= dy;
      if (look.x || look.y) wakeRef.current?.();
      const lim = Math.PI / 2 - 0.05;
      euler.current.x = Math.max(-lim, Math.min(lim, euler.current.x));
      camera.quaternion.setFromEuler(euler.current);
    }

    // --- Movement input ---
    let mf = 0; // forward (+) / back (-)
    let ms = 0; // strafe right (+) / left (-)
    if (isTouch) {
      mf = -moveRef.current.y; // joystick up = forward
      ms = moveRef.current.x;
    } else {
      const k = keys.current;
      if (k['KeyW'] || k['ArrowUp']) mf += 1;
      if (k['KeyS'] || k['ArrowDown']) mf -= 1;
      if (k['KeyD'] || k['ArrowRight']) ms += 1;
      if (k['KeyA'] || k['ArrowLeft']) ms -= 1;
    }
    const running = !isTouch && (keys.current['ShiftLeft'] || keys.current['ShiftRight']);

    const m = motion.current;
    let travelled = 0;
    if (mf || ms || m.vx || m.vz) {
      wakeRef.current?.();
      // Camera-relative directions flattened onto the floor plane.
      camera.getWorldDirection(forward.current);
      forward.current.y = 0;
      forward.current.normalize();
      // right = forward × up  (up = +Y). The previous sign was flipped, which
      // strafed/steered left–right the wrong way.
      right.current.set(-forward.current.z, 0, forward.current.x);

      let vx = forward.current.x * mf + right.current.x * ms;
      let vz = forward.current.z * mf + right.current.z * ms;
      const vl = Math.hypot(vx, vz);
      if (vl > 1) {
        vx /= vl;
        vz /= vl;
      }
      const speed = WALK_SPEED * (running ? RUN_MULT : 1);
      m.vx = approachVelocity(m.vx, vx * speed, dt);
      m.vz = approachVelocity(m.vz, vz * speed, dt);
      const x = camera.position.x, z = camera.position.z;
      let [nx, nz] = slideFurniture(x, z, x + m.vx * dt, z + m.vz * dt, obstacles);

      // Wall collision, then clamp to building bounds.
      [nx, nz] = resolveCollisions(nx, nz, solids);
      const margin = radius + 4;
      nx = Math.max(center[0] - margin, Math.min(center[0] + margin, nx));
      nz = Math.max(center[2] - margin, Math.min(center[2] + margin, nz));

      travelled = Math.hypot(nx - x, nz - z);
      camera.position.x = nx;
      camera.position.z = nz;
    }

    // A very small rise per step, driven by real distance, never by a clock
    // while standing still or pushing against a wall. No camera roll.
    m.distance += travelled;
    const lift = reduced ? 0 : 0.017 * Math.sin(m.distance * 2 * Math.PI / 0.73) * Math.min(1, travelled / (dt || 1));
    m.lift += (lift - m.lift) * (1 - Math.exp(-18 * dt));
    if (Math.abs(m.lift) < 0.0004) m.lift = 0;
    if (m.lift) wakeRef.current?.();
    camera.position.y = activeElevation + EYE_HEIGHT + m.lift;
    bridge.report?.(camera);
    if (doors.length || movers.length) {
      camera.getWorldDirection(forward.current);
      const state = useWalkDoors.getState();
      const isOpen = (d: WalkDoor) => state.moved[d.id] ?? d.open;
      const d = doorInReach(camera.position.x, camera.position.z, forward.current.x, forward.current.z, doors, segs, isOpen, PLAYER_RADIUS);
      const x = camera.position.x, z = camera.position.z;
      const f = d ? null : pieceInReach(x, z, forward.current.x, forward.current.z, movers, (px, pz) => solids.some((s) => crosses(x, z, px, pz, s)));
      const near = d ? { id: d.id, open: isOpen(d) } : f ? { id: f.id, open: isMoved(f), act: () => { movePiece(f.id, isMoved(f) ? 0 : 1); } } : null;
      if (near?.id !== state.near?.id || near?.open !== state.near?.open) useWalkDoors.setState({ near });
    } else if (useWalkDoors.getState().near) useWalkDoors.setState({ near: null });

    if (travelled > 0 && stairCooldown.current <= 0 && activeIndex >= 0) {
      const above = orderedFloors[activeIndex + 1];
      const below = orderedFloors[activeIndex - 1];
      const upwardStair = floorGeom[activeFloorId]?.furniture.find(
        (item) => isStairs(item) && isAtStairEnd(item, camera.position.x, camera.position.z, 'low'),
      );
      const downwardStair = below
        ? floorGeom[below.id]?.furniture.find(
            (item) => isStairs(item) && isAtStairEnd(item, camera.position.x, camera.position.z, 'high'),
          )
        : undefined;
      const stair = above && upwardStair ? upwardStair : downwardStair;
      const targetFloor = above && upwardStair ? above : downwardStair ? below : undefined;
      if (stair && targetFloor) {
        const goingUp = targetFloor.elevation > (orderedFloors[activeIndex]?.elevation ?? 0);
        const targetRooms = floorGeom[targetFloor.id]?.rooms ?? [];
        const landing = stairLanding(stair, goingUp ? 'high' : 'low', targetRooms);
        transition.current = {
          elapsed: 0,
          fromY: camera.position.y,
          toY: targetFloor.elevation * M + EYE_HEIGHT,
          targetX: landing.x,
          targetZ: landing.z,
        };
        m.vx = m.vz = m.lift = 0;
        setActiveFloor(targetFloor.id);
        wakeRef.current?.();
      }
    }
  });

  // Release the pointer to use the map or take a photo. A second Esc exits.
  if (!isTouch) {
    return (
      <PointerLockControls
        selector=".walking .stage-wrap canvas"
        makeDefault
        onUnlock={() => { keys.current = {}; }}
      />
    );
  }
  return null;
}
