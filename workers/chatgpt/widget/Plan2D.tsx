import { FURNITURE_SPRITES, spriteUrl } from '../../../src/data/furnitureSprites';
import { ROOM_FILL, type Blueprint, type BlueprintFloor, type BlueprintOpening } from '../../../src/lib/aiPlan';
import type { FurnitureItem } from '../../../src/types';

const WALL = '#2d3646';

function Gap({ o }: { o: BlueprintOpening }) {
  const half = o.width / 2;
  const glass = o.kind === 'window' || o.kind === 'small_window' || o.kind === 'bay';
  // Everything is drawn along x and turned for a vertical wall.
  return (
    <g transform={`translate(${o.x} ${o.y})${o.vertical ? ' rotate(90)' : ''}`}>
      <rect x={-half} y={-8} width={o.width} height={16} fill={glass ? '#dff0fb' : '#fbfaf7'} />
      {glass && <path d={`M${-half} -8H${half}M${-half} 0H${half}M${-half} 8H${half}`} stroke="#5b86ad" strokeWidth={3} />}
      {(o.kind === 'door' || o.kind === 'entrance') && (
        <path d={`M${-half} 0V${-o.width}A${o.width} ${o.width} 0 0 1 ${half} 0`} fill="none" stroke={WALL} strokeWidth={3} strokeOpacity={0.55} />
      )}
      {o.kind === 'garage' && <path d={`M${-half} 0H${half}`} stroke={WALL} strokeWidth={4} strokeDasharray="18 10" />}
    </g>
  );
}

/** One storey from above: rooms, furniture, walls, doors, windows, names and sizes. */
export default function Plan2D({ plan, floor, furniture, imperial }: {
  plan: Blueprint; floor: BlueprintFloor; furniture: FurnitureItem[]; imperial: boolean;
}) {
  const pad = 45;
  const area = (cm2: number) => (imperial ? `${Math.round(cm2 / 929.0304)} ft²` : `${(cm2 / 10_000).toFixed(1).replace(/\.0$/, '')} m²`);
  return (
    <svg className="plan2d" viewBox={`${-pad} ${-pad} ${plan.widthCm + pad * 2} ${plan.depthCm + pad * 2}`} role="img"
      aria-label={`${plan.title}: ${floor.rooms.map((r) => `${r.name} ${area(r.w * r.h)}`).join(', ')}`}>
      {floor.rooms.map((r) => <rect key={r.id} x={r.x} y={r.y} width={r.w} height={r.h} fill={ROOM_FILL[r.type]} />)}
      <g opacity={0.5}>
        {furniture.map((f) => FURNITURE_SPRITES.has(f.type)
          ? <image key={f.id} href={spriteUrl(f.type)} x={-f.width / 2} y={-f.depth / 2} width={f.width} height={f.depth} preserveAspectRatio="none"
            transform={`translate(${f.position.x} ${f.position.y}) rotate(${f.rotation})`} />
          : <rect key={f.id} x={-f.width / 2} y={-f.depth / 2} width={f.width} height={f.depth} rx={4} fill="#fff" fillOpacity={0.6} stroke="#7c8698" strokeWidth={2}
            transform={`translate(${f.position.x} ${f.position.y}) rotate(${f.rotation})`} />)}
      </g>
      {floor.rooms.map((r) => <rect key={r.id} x={r.x} y={r.y} width={r.w} height={r.h} fill="none" stroke={WALL} strokeWidth={14} strokeLinejoin="round" />)}
      {floor.openings.map((o, i) => <Gap key={i} o={o} />)}
      {floor.rooms.map((r) => {
        const size = Math.min(34, (r.w / Math.max(5, r.name.length)) * 1.7, r.h / 2.7);
        if (size < 13) return null;
        const cx = r.x + r.w / 2;
        const cy = r.y + r.h / 2;
        return (
          <text key={r.id} x={cx} y={cy} fontSize={size} textAnchor="middle" fill="#1e2532" stroke="#fff" strokeWidth={size / 4} strokeLinejoin="round" paintOrder="stroke">
            <tspan x={cx} dy={-size * 0.1} fontWeight={650}>{r.name}</tspan>
            <tspan x={cx} dy={size * 1.15} fontSize={size * 0.82}>{area(r.w * r.h)}</tspan>
          </text>
        );
      })}
    </svg>
  );
}
