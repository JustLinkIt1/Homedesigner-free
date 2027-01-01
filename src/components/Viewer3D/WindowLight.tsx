import { shownFloors, viewNow } from '../../lib/wallWork';
import { useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useDesign } from '../../store/designStore';
import { pointInPolygon } from '../../lib/geometry';
import { roomDaylight, roomField, type RoomField } from '../../lib/roomField';

const DAY = new THREE.Color('#f9fafb');
const SKY = new THREE.Color('#cdd8ff');

/**
 * The soft second light of the scene.
 *
 * Outside it is the cool sky opposite the sun. In a room it is the light of
 * that room's own windows: it comes from the side they are on, a little above,
 * so the arm of a sofa toward the window is bright and the far one is not.
 * One light without a shadow map, turned as you go from room to room.
 */
export default function WindowLight({ center, sunDir, outside, indoors }: {
  center: readonly number[];
  sunDir: readonly number[];
  /** Strength of the sky fill outdoors and over an open dollhouse. */
  outside: number;
  /** Strength in a room full of window light; 0 when the camera is not in one. */
  indoors: number;
}) {
  const ref = useRef<THREE.DirectionalLight>(null);
  const invalidate = useThree((s) => s.invalidate);
  const memo = useRef<{ field: RoomField; rooms: Map<string, [number, number, number]> } | null>(null);
  const now = useMemo(() => ({ dir: new THREE.Vector3(-sunDir[0], 0.85, -sunDir[2]).normalize(), power: outside }), []); // eslint-disable-line react-hooks/exhaustive-deps
  const want = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera }) => {
    const light = ref.current;
    if (!light) return;
    want.set(-sunDir[0], 0.85, -sunDir[2]).normalize();
    let power = outside;
    if (indoors > 0) {
      const st = useDesign.getState();
      const y = camera.position.y * 100;
      const floor = st.floors.find((f) => y >= f.elevation && y <= f.elevation + 300);
      const geom = floor && shownFloors(st.floorGeom, viewNow(st))[floor.id];
      const field = geom && roomField(geom.walls, geom.openings, geom.rooms);
      const p = { x: camera.position.x * 100, y: camera.position.z * 100 };
      const room = field && geom.rooms.find((r) => !r.outdoor && r.points.length >= 3 && pointInPolygon(p, r.points));
      if (field && room) {
        if (memo.current?.field !== field) memo.current = { field, rooms: new Map() };
        let d = memo.current.rooms.get(room.id);
        if (!d) memo.current.rooms.set(room.id, (d = roomDaylight(field, room.points)));
        const side = Math.hypot(d[0], d[1]);
        // From the windows, 35 degrees up; straight down where there are none.
        if (side > 0.02) want.set((-d[0] / side) * 0.82, 0.57, (-d[1] / side) * 0.82).normalize();
        else want.set(0.15, 1, 0.1).normalize();
        power = indoors * (0.35 + 0.65 * Math.min(1, d[2] * 1.3));
      }
    }
    const settled = now.dir.distanceToSquared(want) < 1e-5 && Math.abs(now.power - power) < 0.005;
    if (settled) { now.dir.copy(want); now.power = power; } else {
      now.dir.lerp(want, 0.18).normalize();
      now.power += (power - now.power) * 0.18;
      invalidate();
    }
    light.position.set(center[0] + now.dir.x * 20, center[1] + now.dir.y * 20, center[2] + now.dir.z * 20);
    light.target.position.set(center[0], center[1], center[2]);
    light.target.updateMatrixWorld();
    light.intensity = now.power;
    light.color.copy(indoors > 0 ? DAY : SKY);
  });
  return <directionalLight ref={ref} intensity={outside} />;
}
