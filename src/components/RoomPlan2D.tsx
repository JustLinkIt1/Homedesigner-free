import { useRef, useState, type PointerEvent } from 'react';
import { FLOOR_BY_ID } from '../data/furnitureCatalog';
import { topPicture } from '../lib/topPicture';
import { MATERIAL_BY_ID, materialUrl } from '../data/materials';
import { boundsOf } from '../lib/geometry';
import { settlePiece } from '../lib/roomPlanner';
import { rugsFirst, type SnapGuide } from '../lib/furnitureSnap';
import { cornerFootprint } from '../lib/kitchenUnits';
import { selectionTick } from '../lib/haptics';
import { useChangeGlow } from '../lib/changeGlow';
import type { FloorGeom, FurnitureItem, Point } from '../types';

const turned = (p: Point, deg: number): Point => {
  const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
};

export default function RoomPlan2D({ geom, angle = 0, selected, placing, select, place, drop }: {
  geom: FloorGeom;
  /** The way the room faces (lib/roomPlanner.ts roomAngle). The plan is drawn
   *  turned back by it, so the room sits square on the screen. */
  angle?: number;
  selected?: FurnitureItem;
  placing: boolean;
  select: (id: string) => void;
  place: (p: Point) => void;
  drop: (moved: FurnitureItem, to: { position: Point; rotation: number }) => void;
}) {
  const room = geom.rooms[0];
  const lit = useChangeGlow(s => s.ids), fading = useChangeGlow(s => s.fading);
  // Everything drawn in plan space sits in one group turned by -angle. Its
  // bounds, the guide lines and their clip are worked out in the turned space.
  const square = angle ? room.points.map(p => turned(p, -angle)) : room.points;
  const { min, max } = boundsOf(square);
  const frame = useRef<SVGGElement>(null);
  const width = max.x - min.x, height = max.y - min.y;
  const unit = Math.max(width, height) / 360;
  const pad = 17 * unit + 8;
  const floor = FLOOR_BY_ID[room.floorMaterial];
  const src = room.texture?.src ?? (floor?.texture && materialUrl(floor.texture));
  const size = room.texture?.scaleCm ?? (floor?.texture && MATERIAL_BY_ID[floor.texture]?.scaleCm) ?? 200;
  const drag = useRef<{ item?: FurnitureItem; start: Point; pointer: number }>();
  const [preview, show] = useState<Point & { rotation: number; guides: SnapGuide[] }>();
  const lastKey = useRef('');
  const locate = (e: PointerEvent<SVGSVGElement>) =>
    new DOMPoint(e.clientX, e.clientY).matrixTransform((frame.current ?? e.currentTarget).getScreenCTM()!.inverse());
  const cancel = () => { drag.current = undefined; lastKey.current = ''; show(undefined); };
  const path = room.points.map(p => p.x + ',' + p.y).join(' ');
  return <svg className="rp-plan" viewBox={[min.x - pad, min.y - pad, width + pad * 2, height + pad * 2].join(' ')}
    onPointerDown={e => {
      if (!e.isPrimary || e.button !== 0) return;
      const id = (e.target as Element).closest('[data-piece]')?.getAttribute('data-piece');
      const item = !placing ? geom.furniture.find(f => f.id === id) : undefined;
      if (item) select(item.id);
      else if (!(e.target as Element).closest('[data-floor],[data-piece]')) return;
      drag.current = { item, start: locate(e), pointer: e.pointerId };
      e.currentTarget.setPointerCapture(e.pointerId);
    }}
    onPointerMove={e => {
      const d = drag.current;
      if (!d?.item || d.pointer !== e.pointerId) return;
      const p = locate(e);
      const m = frame.current?.getScreenCTM();
      const zoom = m ? Math.hypot(m.a, m.b) : 1;
      if (!preview && Math.hypot(p.x - d.start.x, p.y - d.start.y) < unit * 3) return;
      const to = settlePiece(geom, d.item, {
        x: d.item.position.x + p.x - d.start.x, y: d.item.position.y + p.y - d.start.y,
      }, {
        // The main plan's magnets: about the same distance on screen at any zoom.
        tol: e.pointerType === 'touch' ? Math.max(10, Math.min(28, 18 / zoom)) : Math.max(8, Math.min(22, 12 / zoom)),
        free: e.altKey,
      });
      const pos = to && { ...to.position, rotation: to.rotation, guides: to.guides };
      if (!pos || (preview && pos.x === preview.x && pos.y === preview.y && pos.rotation === preview.rotation)) return;
      if (to.key && to.key !== lastKey.current) selectionTick();
      lastKey.current = to.key;
      show(pos);
    }}
    onPointerCancel={cancel}
    onPointerUp={e => {
      const d = drag.current;
      if (!d || d.pointer !== e.pointerId) return;
      if (!d.item) place(locate(e));
      else if (preview) drop(d.item, { position: { x: preview.x, y: preview.y }, rotation: preview.rotation });
      cancel();
    }}>
    <defs>
      {src && <pattern id="rp-floor" width={size} height={size} patternUnits="userSpaceOnUse">
        <image href={src} width={size} height={size} preserveAspectRatio="none" />
      </pattern>}
    </defs>
    <g ref={frame} transform={angle ? `rotate(${-angle})` : undefined}>
    <polygon points={path} data-floor="" fill={floor?.color ?? room.color} stroke="#ffffff85" strokeWidth={2 * unit} />
    {src && <polygon points={path} data-floor="" fill="url(#rp-floor)" />}
    {geom.walls.map(w => {
      const dx = w.end.x - w.start.x, dy = w.end.y - w.start.y;
      const len = Math.hypot(dx, dy);
      return <g key={w.id} transform={`translate(${w.start.x} ${w.start.y}) rotate(${Math.atan2(dy, dx) * 180 / Math.PI})`}>
        <path d={'M0 0H' + len} stroke="#263445" strokeWidth={w.thickness + unit * 2} strokeLinecap="square" />
        <path d={'M0 0H' + len} stroke={w.faceFinishes?.[0]?.color ?? w.color} strokeWidth={w.thickness} strokeLinecap="square" />
        {geom.openings.filter(o => o.wallId === w.id).map(o =>
          <rect key={o.id} x={o.offset * len - o.width / 2} y={-w.thickness / 2 - unit} width={o.width} height={w.thickness + unit * 2}
            fill={o.type === 'door' ? '#f3e5cf' : '#8cd7ff'} stroke="#243449" strokeWidth={unit} />)}
      </g>;
    })}
    {rugsFirst(geom.furniture).map(f => {
      const active = f.id === selected?.id;
      const p = active && preview ? preview : f.position;
      const socket = f.type === 'elec_socket' || f.type === 'elec_socket_double';
      const corner = f.type === 'kitchen_upper_corner';
      const upper = corner || f.type === 'wall_cabinet' || f.type === 'kitchen_wall_microwave';
      const sprite = socket || upper ? undefined : topPicture(f.type, f.pose);
      return <g key={f.id} data-piece={f.id} transform={`translate(${p.x} ${p.y}) rotate(${active && preview ? preview.rotation : f.rotation})`}>
        {corner ? <polygon points={cornerFootprint(f.width,f.depth,35,f.mirrored).map(p=>p.x+','+p.y).join(' ')}
          fill={f.color} fillOpacity={0.25} stroke={f.underLight?'#cb7c11':'#145e65'} strokeWidth={unit} strokeDasharray="5 3" /> :
        <rect x={-f.width / 2} y={-f.depth / 2} width={f.width} height={f.depth} rx={4 * unit}
          stroke={socket?'none':upper?'#145e65':'#19223570'} strokeWidth={unit}
          strokeDasharray={upper?'5 3':undefined} fill={f.color} fillOpacity={socket?0:upper?0.25:sprite?0.3:1} />}
        {upper && !corner && f.underLight && <path d={`M${-f.width/2+2} ${f.depth/2-2} h${f.width-4}`} stroke="#e5a839" strokeWidth={2} />}
        {socket && <g stroke="#0c5865" strokeWidth={1.4} pointerEvents="none">
          <rect x={-10} y={-6} width={20} height={12} rx={2} fill="white" />
          {(f.type==='elec_socket_double'?[-4.5,4.5]:[0]).map(x=><path key={x} d={`M${x-1.6} -2.5 v5 m3.2 -5 v5`} />)}
        </g>}
        {sprite && <image href={sprite} x={-f.width / 2} y={-f.depth / 2}
          width={f.width} height={f.depth} preserveAspectRatio="none" />}
        {sprite && f.tinted && <rect x={-f.width / 2} y={-f.depth / 2} width={f.width} height={f.depth}
          rx={4 * unit} fill={f.color} fillOpacity={0.65} />}
        {active && <rect x={-f.width / 2 - 3 * unit} y={-f.depth / 2 - 3 * unit} width={f.width + 6 * unit}
          height={f.depth + 6 * unit} fill="#3878ff26" stroke="#1b65ff" strokeWidth={3 * unit} rx={5 * unit} />}
      </g>;
    })}
    {lit.size > 0 && <g className={`rp-glow${fading ? ' off' : ''}`} fill="none" strokeWidth={3 * unit} pointerEvents="none">
      {lit.has(room.id) && <polygon points={path} />}
      {geom.walls.filter(w => lit.has(w.id.replace(/:\d+$/, ''))).map(w => <path key={w.id} d={`M${w.start.x} ${w.start.y}L${w.end.x} ${w.end.y}`} strokeWidth={w.thickness + 2 * unit} />)}
      {geom.furniture.filter(f => lit.has(f.id)).map(f => <rect key={f.id} x={-f.width / 2} y={-f.depth / 2} width={f.width} height={f.depth} rx={4 * unit}
        transform={`translate(${f.position.x} ${f.position.y}) rotate(${f.rotation})`} />)}
    </g>}
    {preview?.guides.map(({ from, to }, i) => <path key={i} d={`M${from.x} ${from.y}L${to.x} ${to.y}`}
      stroke="white" strokeWidth={1.5 * unit} strokeDasharray={5 * unit} pointerEvents="none" />)}
    </g>
  </svg>;
}
