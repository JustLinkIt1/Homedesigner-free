import { shownFloors, viewNow } from '../../lib/wallWork';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useDesign } from '../../store/designStore';
import { streetPlan, type StreetPlan } from '../../lib/streetPlan';
import { getGroundTexture, type GroundKind } from '../../lib/textures';
import { sceneTexture } from '../../lib/sceneTextures';
import { PLOT_HAZE } from './plotHaze';

const M = 0.01; // cm -> m
const STREET_LENGTH = 180; // m, well past the fog
const noRay = () => null; // scenery: taps go through to the lawn and the house

/** Append an axis-aligned box (centre + size, metres) to a triangle list. */
function box(out: number[], cx: number, cy: number, cz: number, w: number, h: number, d: number) {
  const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2, z0 = cz - d / 2, z1 = cz + d / 2;
  const quad = (a: number[], b: number[], c: number[], e: number[]) => out.push(...a, ...b, ...c, ...a, ...c, ...e);
  quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
  quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]);
  quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]);
  quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
  quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]);
  quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
}

function geometryOf(positions: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.computeVertexNormals();
  return g;
}

/** Half a clipped hedge's outline, foot to crown, as shares of its half width and
 *  height: slightly battered sides and rounded shoulders. */
const HEDGE_PROFILE: [number, number][] = [[1, 0], [1.02, 0.35], [0.97, 0.78], [0.8, 0.95], [0.42, 1.0]];

/** One clipped hedge from a to b (metres, on the ground) added to the lists. The
 *  outline wanders a little along its length, as a real one does. */
function hedge(out: { pos: number[]; uv: number[]; col: number[] }, ax: number, az: number, bx: number, bz: number, width: number, height: number) {
  const len = Math.hypot(bx - ax, bz - az);
  if (len < 0.1) return;
  const ux = (bx - ax) / len, uz = (bz - az) / len;
  const ring = [...HEDGE_PROFILE, ...[...HEDGE_PROFILE].reverse().map(([x, y]): [number, number] => [-x, y])];
  const steps = Math.max(1, Math.round(len / 0.7));
  const at = (i: number, k: number) => {
    const t = (len * i) / steps;
    const [px, py] = ring[k];
    const wx = ax + ux * t, wz = az + uz * t;
    const n = Math.sin(wx * 2.3 + wz * 1.7 + k) * 0.6 + Math.sin(wx * 5.1 - wz * 4.3 + k * 2.1) * 0.4;
    const side = px * (width / 2) * (1 + 0.09 * n * Math.min(1, py * 3));
    const y = py * height * (1 + 0.035 * n * py);
    return { p: [wx - uz * side, y, wz + ux * side], t, y, py };
  };
  // Distance round the outline, so the leaves keep their size over the top.
  const round = [0];
  for (let k = 1; k < ring.length; k++) round.push(round[k - 1] + Math.hypot((ring[k][0] - ring[k - 1][0]) * width / 2, (ring[k][1] - ring[k - 1][1]) * height));
  const LEAF = 1.25; // metres of hedge across the picture
  const push = (v: ReturnType<typeof at>, k: number) => {
    out.pos.push(v.p[0], v.p[1], v.p[2]);
    out.uv.push(v.t / LEAF, round[k] / LEAF);
    const lit = 0.5 + 0.62 * v.py ** 0.8; // dark at the foot, sun on the crown
    out.col.push(lit * 1.02, lit, lit * 0.94);
  };
  for (let i = 0; i < steps; i++) {
    for (let k = 0; k + 1 < ring.length; k++) {
      const a = at(i, k), b = at(i + 1, k), c = at(i + 1, k + 1), d = at(i, k + 1);
      push(a, k); push(b, k); push(c, k + 1);
      push(a, k); push(c, k + 1); push(d, k + 1);
    }
  }
  for (const i of [0, steps]) {
    for (let k = 1; k + 1 < ring.length; k++) {
      const [q, r] = i ? [k + 1, k] : [k, k + 1];
      push(at(i, 0), 0); push(at(i, q), q); push(at(i, r), r);
    }
  }
}

function hedgesOf(list: Parameters<typeof hedge> extends [unknown, ...infer R] ? R[] : never): THREE.BufferGeometry {
  const out = { pos: [] as number[], uv: [] as number[], col: [] as number[] };
  for (const h of list) hedge(out, ...h);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(out.pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(out.uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(out.col, 3));
  g.computeVertexNormals();
  return g;
}

/** Metres across the paving picture on the pavement and the path. */
const PAVED_M = 1.8;

/** A flat slab of ground with a tiling texture at real scale. */
function Slab({ kind, color, patch, x, z, w, d, top }: { kind: GroundKind; color: string; patch: number; x: number; z: number; w: number; d: number; top: number }) {
  // Paving is one shared picture: its scale is in the slab's own UVs, so a path
  // that grows as the plan is edited needs no texture of its own.
  const geometry = useMemo(() => {
    const g = new THREE.PlaneGeometry(w, d);
    if (kind === 'paving') {
      const uv = g.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (w / PAVED_M), uv.getY(i) * (d / PAVED_M));
    }
    return g;
  }, [kind, w, d]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const map = useMemo(() => {
    if (kind === 'paving') return sceneTexture('paving', 'slab', 1);
    // The cached texture is shared; this slab needs its own repeat.
    const t = getGroundTexture(kind, color, patch).clone();
    t.repeat.set(w / patch, d / patch);
    t.needsUpdate = true;
    return t;
  }, [kind, color, patch, w, d]);
  useEffect(() => () => { if (kind !== 'paving') map.dispose(); }, [kind, map]);
  return (
    <mesh geometry={geometry} position={[x, top, z]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow raycast={noRay}>
      <meshStandardMaterial map={map} roughness={0.92} {...PLOT_HAZE} />
    </mesh>
  );
}

/** White picket fence along x from `x0` to `x1` at depth z, with gaps. */
function fenceGeometry(x0: number, x1: number, z: number, gaps: [number, number][]): THREE.BufferGeometry {
  const out: number[] = [];
  const cuts = gaps.filter(([a, b]) => b > x0 && a < x1).sort((p, q) => p[0] - q[0]);
  const runs: [number, number][] = [];
  let from = x0;
  for (const [a, b] of cuts) {
    if (a > from) runs.push([from, a]);
    from = Math.max(from, b);
  }
  if (x1 > from) runs.push([from, x1]);
  for (const [a, b] of runs) {
    const len = b - a;
    if (len < 0.3) continue;
    // A post at each end and about every 1.8 m between.
    const bays = Math.max(1, Math.round(len / 1.8));
    for (let i = 0; i <= bays; i++) box(out, a + (len * i) / bays, 0.55, z, 0.09, 1.1, 0.09);
    box(out, (a + b) / 2, 0.3, z, len, 0.07, 0.035);
    box(out, (a + b) / 2, 0.78, z, len, 0.07, 0.035);
    const pickets = Math.max(1, Math.round(len / 0.13));
    for (let i = 0; i < pickets; i++) box(out, a + (len * (i + 0.5)) / pickets, 0.52, z + 0.03, 0.07, 0.92, 0.02);
  }
  return geometryOf(out);
}

function Street({ plan }: { plan: StreetPlan }) {
  const s = useMemo(() => {
    const cm = ([a, b]: [number, number]) => ({ mid: ((a + b) / 2) * M, size: (b - a) * M });
    const plotMid = ((plan.plot[0] + plan.plot[1]) / 2) * M;
    const edge = plan.pavement[0] * M - 0.12; // the boundary line at the back of the pavement
    const gaps: [number, number][] = [[(plan.path.at - plan.path.width / 2) * M - 0.1, (plan.path.at + plan.path.width / 2) * M + 0.1]];
    if (plan.drive) gaps.push([(plan.drive.at - plan.drive.width / 2) * M - 0.15, (plan.drive.at + plan.drive.width / 2) * M + 0.15]);
    const dashes: number[] = [];
    const roadMid = ((plan.road[0] + plan.road[1]) / 2) * M;
    for (let x = -STREET_LENGTH / 2; x < STREET_LENGTH / 2; x += 9) box(dashes, plotMid + x + 1.5, 0.016, roadMid, 3, 0.004, 0.1);
    const back = plan.back * M;
    const [left, right] = [plan.plot[0] * M, plan.plot[1] * M];
    const far = plan.farPavement[1] * M + 0.6;
    const hedges = hedgesOf([
      [left, edge, left, back, 0.75, 1.3],
      [right, edge, right, back, 0.75, 1.3],
      [left - 0.3, back, right + 0.3, back, 0.75, 1.3],
      // A hedge along the far side of the street closes the view.
      [plotMid - STREET_LENGTH / 2, far, plotMid + STREET_LENGTH / 2, far, 1.1, 2.2],
    ]);
    return {
      pavement: cm(plan.pavement), road: cm(plan.road), far: cm(plan.farPavement), plotMid, edge,
      fence: fenceGeometry(plan.plot[0] * M, plan.plot[1] * M, edge, gaps),
      dashes: geometryOf(dashes),
      hedges,
    };
  }, [plan]);
  useEffect(() => () => {
    s.fence.dispose();
    s.dashes.dispose();
    s.hedges.dispose();
  }, [s]);

  const strip = (item: { at: number; width: number; from: number }, kind: GroundKind, color: string, patch: number, top: number) => {
    const z0 = item.from * M, z1 = plan.pavement[0] * M;
    if (z1 - z0 < 0.2) return null;
    return <Slab kind={kind} color={color} patch={patch} x={item.at * M} z={(z0 + z1) / 2} w={item.width * M} d={z1 - z0} top={top} />;
  };
  // Local x runs along the street and local z out from the house towards it.
  const yaw = Math.atan2(-plan.right.y, plan.right.x);
  return (
    <group name="street" position={[plan.origin.x * M, 0, plan.origin.y * M]} rotation={[0, yaw, 0]}>
      <Slab kind="asphalt" color="#6b6864" patch={4} x={s.plotMid} z={s.road.mid} w={STREET_LENGTH} d={s.road.size} top={0.012} />
      <mesh geometry={s.dashes} raycast={noRay}>
        <meshStandardMaterial color="#e6e5df" roughness={0.8} {...PLOT_HAZE} />
      </mesh>
      {[s.pavement, s.far].map((band, i) => (
        <group key={i}>
          <Slab kind="paving" color="#b4b2ac" patch={1.2} x={s.plotMid} z={band.mid} w={STREET_LENGTH} d={band.size} top={0.09} />
          {/* Kerb: the raised edge of the pavement, on its road side. */}
          <mesh position={[s.plotMid, 0.045, i === 0 ? band.mid + band.size / 2 : band.mid - band.size / 2]} receiveShadow raycast={noRay}>
            <boxGeometry args={[STREET_LENGTH, 0.09, 0.14]} />
            <meshStandardMaterial color="#a3a19a" roughness={0.9} {...PLOT_HAZE} />
          </mesh>
          <mesh position={[s.plotMid, 0.045, i === 0 ? band.mid - band.size / 2 : band.mid + band.size / 2]} raycast={noRay}>
            <boxGeometry args={[STREET_LENGTH, 0.09, 0.04]} />
            <meshStandardMaterial color="#a3a19a" roughness={0.9} {...PLOT_HAZE} />
          </mesh>
        </group>
      ))}
      {strip(plan.path, 'paving', '#c4c0b6', 0.9, 0.02)}
      {plan.drive && strip(plan.drive, 'gravel', '#a39f95', 1.6, 0.018)}
      <mesh geometry={s.fence} castShadow receiveShadow raycast={noRay}>
        <meshStandardMaterial color="#f1efe9" roughness={0.7} {...PLOT_HAZE} />
      </mesh>
      <mesh geometry={s.hedges} castShadow receiveShadow raycast={noRay}>
        <meshStandardMaterial map={sceneTexture('hedge', 'street', 1)} vertexColors roughness={1} {...PLOT_HAZE} />
      </mesh>
    </group>
  );
}

/**
 * The street in front of the house: road, pavements, a path to the front door,
 * a drive, a fence along the front and hedges round the plot. Scenery only: it
 * is worked out from the ground floor's plan and none of it can be selected.
 */
export default function StreetScene() {
  const on = useDesign((st) => st.street);
  const ground = useDesign((st) => {
    const lowest = [...st.floors].sort((a, b) => a.elevation - b.elevation)[0];
    return lowest ? shownFloors(st.floorGeom, viewNow(st))[lowest.id] : undefined;
  });
  const plan = useMemo(() => (on && ground ? streetPlan(ground) : null), [on, ground]);
  return plan ? <Street plan={plan} /> : null;
}
