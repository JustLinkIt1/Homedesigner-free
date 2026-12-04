import { useMemo } from 'react';
import * as THREE from 'three';
import { pointInPolygon } from '../../lib/geometry';
import { roofEaveHeight, storeyTop } from '../../lib/ceilings';
import { buildStoreyRoof } from '../../lib/roofGeometry';
import type { FloorGeom, FloorInfo, Roof } from '../../types';

const M = 0.01; // cm -> m
const NO_RAYCAST = () => null;

/**
 * What a fire needs above it. `back` is how far behind the item's centre the
 * flue rises, as a share of its depth (the stove's collar sits behind centre;
 * a chimney breast is the whole depth of the fireplace).
 */
const FLUES: Record<string, { kind: 'pipe' | 'stack'; back: number }> = {
  wood_stove: { kind: 'pipe', back: 0.182 },
  fireplace_modern: { kind: 'stack', back: 0.06 },
};

/** How far a flue stands above the roof where it comes through (m). */
const ABOVE_ROOF = 0.9;
const PIPE_R = 0.075;

interface FlueStorey {
  geom: FloorGeom;
  /** cm above the ground. */
  elevation: number;
  roof?: Roof;
  /** The storey drawn above this one, for the roof's parapet. */
  above?: FloorGeom;
  riseTo?: number;
}

interface Run {
  key: string;
  kind: 'pipe' | 'stack';
  x: number;
  z: number;
  yaw: number;
  from: number;
  to: number;
  /** Where it comes through the roof, when it does: the flashing goes here. */
  through: number | null;
  width: number;
  depth: number;
}

const down = new THREE.Vector3(0, -1, 0);

/**
 * A wood stove's flue and a fireplace's chimney, carried from the fire up
 * through the house and out of the roof. Worked out from the building, not the
 * item: the item only knows its own height, and a stub of pipe ending in mid-air
 * above a stove is what a tester saw first.
 *
 * `cutOpen` is the dollhouse view: the roof and ceilings are off, so the flue
 * is cut at the top of the walls with them.
 */
export default function Flues({ floors, floorGeom, activeFloorId, cutOpen }: {
  floors: FloorInfo[];
  floorGeom: Record<string, FloorGeom>;
  activeFloorId: string;
  cutOpen: boolean;
}) {
  const runs = useMemo(() => {
    // The storeys that are drawn: the same rule as DesignScene.
    const activeElevation = floors.find((f) => f.id === activeFloorId)?.elevation ?? 0;
    const shown = floors
      .filter((f) => (!f.hidden || f.id === activeFloorId) && (!cutOpen || f.elevation <= activeElevation) && floorGeom[f.id])
      .sort((a, b) => a.elevation - b.elevation);
    const storeys: FlueStorey[] = shown.map((f, i) => {
      const next = shown[i + 1];
      return {
        geom: floorGeom[f.id], elevation: f.elevation, roof: f.roof ?? undefined,
        above: next ? floorGeom[next.id] : undefined, riseTo: next ? next.elevation - f.elevation : undefined,
      };
    });
    if (storeys.length === 0) return [] as Run[];
    const fires = storeys.flatMap((s) => s.geom.furniture
      .filter((f) => FLUES[f.type])
      .map((f) => ({ storey: s, item: f })));
    if (fires.length === 0) return [] as Run[];
    const top = storeys.reduce((a, b) => (b.elevation > a.elevation ? b : a));
    const cutY = (top.elevation + storeyTop(top.geom.walls)) * M;
    // The roofs, as meshes to drop a ray on. Built only when there is a fire.
    const roofs = cutOpen ? [] : storeys.flatMap((s) => {
      if (!s.roof) return [];
      const built = buildStoreyRoof(s.geom.walls, s.roof, roofEaveHeight(s.geom.walls) * M, s.above?.walls, s.riseTo)?.built;
      if (!built) return [];
      const mesh = new THREE.Mesh(built.geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
      mesh.position.y = s.elevation * M;
      mesh.updateMatrixWorld(true);
      return [mesh];
    });
    const ray = new THREE.Raycaster();
    const result = fires.map(({ storey, item }): Run | null => {
      const spec = FLUES[item.type];
      const turn = (-item.rotation * Math.PI) / 180;
      // The item's own back is -z; turn that into the plan.
      const lz = -item.depth * M * spec.back;
      const x = item.position.x * M + lz * Math.sin(turn);
      const z = item.position.y * M + lz * Math.cos(turn);
      const from = storey.elevation * M + (item.elevation ?? 0) * M + item.height * M - 0.02;
      let to = cutY;
      let through: number | null = null;
      if (!cutOpen) {
        ray.set(new THREE.Vector3(x, 500, z), down);
        const hit = ray.intersectObjects(roofs, false)[0];
        if (hit) through = hit.point.y;
        else {
          // No pitched or flat roof over it: out through the highest ceiling above the fire.
          const p = { x: item.position.x, y: item.position.y };
          const over = storeys
            .filter((s) => s.elevation >= storey.elevation && s.geom.rooms.some((r) => !r.outdoor && r.points.length >= 3 && pointInPolygon(p, r.points)))
            .reduce<FlueStorey | null>((a, b) => (!a || b.elevation > a.elevation ? b : a), null) ?? storey;
          through = (over.elevation + storeyTop(over.geom.walls)) * M + 0.12;
        }
        to = through + ABOVE_ROOF;
      }
      if (to <= from + 0.05) return null;
      return {
        key: item.id, kind: spec.kind, x, z, yaw: turn, from, to, through,
        width: spec.kind === 'pipe' ? PIPE_R * 2 : Math.min(0.9, item.width * M * 0.5),
        depth: spec.kind === 'pipe' ? PIPE_R * 2 : Math.min(0.45, item.depth * M * 0.88),
      };
    }).filter((r): r is Run => r !== null);
    roofs.forEach((m) => (m.material as THREE.Material).dispose());
    return result;
  }, [floors, floorGeom, activeFloorId, cutOpen]);

  if (runs.length === 0) return null;
  return (
    <group name="flues">
      {runs.map((r) => (r.kind === 'pipe' ? <Pipe key={r.key} run={r} /> : <Stack key={r.key} run={r} />))}
    </group>
  );
}

/** A black steel stove pipe with a storm collar at the roof and a rain cap. */
function Pipe({ run }: { run: Run }) {
  const length = run.to - run.from;
  return (
    <group position={[run.x, 0, run.z]}>
      <mesh position={[0, run.from + length / 2, 0]} castShadow receiveShadow raycast={NO_RAYCAST}>
        <cylinderGeometry args={[PIPE_R, PIPE_R, length, 20]} />
        <meshStandardMaterial color="#17181a" metalness={0.65} roughness={0.5} />
      </mesh>
      {/* A joint ring every 1.2 m: stove pipe comes in lengths. */}
      {Array.from({ length: Math.max(0, Math.floor(length / 1.2)) }, (_, i) => (
        <mesh key={i} position={[0, run.from + (i + 1) * 1.2, 0]} raycast={NO_RAYCAST}>
          <cylinderGeometry args={[PIPE_R + 0.006, PIPE_R + 0.006, 0.03, 20]} />
          <meshStandardMaterial color="#101113" metalness={0.7} roughness={0.45} />
        </mesh>
      ))}
      {run.through != null && (
        <>
          {/* Flashing where it comes through the roof. */}
          <mesh position={[0, run.through + 0.07, 0]} castShadow raycast={NO_RAYCAST}>
            <cylinderGeometry args={[PIPE_R + 0.012, PIPE_R + 0.13, 0.2, 20]} />
            <meshStandardMaterial color="#5d6166" metalness={0.5} roughness={0.55} />
          </mesh>
          {/* Rain cap: a band, an open gap and a shallow cone over it. */}
          <mesh position={[0, run.to + 0.01, 0]} raycast={NO_RAYCAST}>
            <cylinderGeometry args={[PIPE_R + 0.012, PIPE_R + 0.012, 0.05, 20]} />
            <meshStandardMaterial color="#101113" metalness={0.7} roughness={0.45} />
          </mesh>
          {[0, 1, 2].map((i) => (
            <mesh key={i} position={[Math.cos((i * 2 * Math.PI) / 3) * PIPE_R, run.to + 0.075, Math.sin((i * 2 * Math.PI) / 3) * PIPE_R]} raycast={NO_RAYCAST}>
              <boxGeometry args={[0.012, 0.09, 0.012]} />
              <meshStandardMaterial color="#101113" metalness={0.7} roughness={0.45} />
            </mesh>
          ))}
          <mesh position={[0, run.to + 0.15, 0]} castShadow raycast={NO_RAYCAST}>
            <coneGeometry args={[PIPE_R + 0.075, 0.07, 20]} />
            <meshStandardMaterial color="#17181a" metalness={0.65} roughness={0.5} />
          </mesh>
        </>
      )}
    </group>
  );
}

/** A rendered chimney: the breast carried up through the house, a stack above
 *  the roof with a capping stone and a pot. */
function Stack({ run }: { run: Run }) {
  const length = run.to - run.from;
  return (
    <group position={[run.x, 0, run.z]} rotation={[0, run.yaw, 0]}>
      <mesh position={[0, run.from + length / 2, 0]} castShadow receiveShadow raycast={NO_RAYCAST}>
        <boxGeometry args={[run.width, length, run.depth]} />
        <meshStandardMaterial color="#d9d5cc" roughness={0.9} />
      </mesh>
      {run.through != null && (
        <>
          <mesh position={[0, run.to + 0.03, 0]} castShadow raycast={NO_RAYCAST}>
            <boxGeometry args={[run.width + 0.1, 0.06, run.depth + 0.1]} />
            <meshStandardMaterial color="#8d8a84" roughness={0.85} />
          </mesh>
          <mesh position={[0, run.to + 0.2, 0]} castShadow raycast={NO_RAYCAST}>
            <cylinderGeometry args={[0.09, 0.115, 0.3, 16]} />
            <meshStandardMaterial color="#a2553a" roughness={0.8} />
          </mesh>
        </>
      )}
    </group>
  );
}
