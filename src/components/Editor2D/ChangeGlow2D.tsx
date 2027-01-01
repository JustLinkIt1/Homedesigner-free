import { useEffect, useRef } from 'react';
import type Konva from 'konva';
import { Group, Line, Rect } from 'react-konva';
import { GLOW_FADE_MS, useChangeGlow } from '../../lib/changeGlow';
import { useDesign } from '../../store/designStore';

const BLUE = '#4c8dff';

/** What the AI bar has just changed, lit in blue on the 2D plan: it follows the pieces and walls while they move. */
export default function ChangeGlow2D({ zoom }: { zoom: number }) {
  const on = useChangeGlow((s) => s.ids.size > 0);
  return on ? <Lit zoom={zoom} /> : null;
}

function Lit({ zoom }: { zoom: number }) {
  const { ids, fading, since } = useChangeGlow();
  const walls = useDesign((s) => s.walls);
  const rooms = useDesign((s) => s.rooms);
  const openings = useDesign((s) => s.openings);
  const furniture = useDesign((s) => s.furniture);
  const group = useRef<Konva.Group>(null), floors = useRef<Konva.Group>(null);
  useEffect(() => { group.current?.opacity(1); floors.current?.opacity(1); floors.current?.to({ opacity: 0.35, duration: 1.2 }); }, [since]);
  useEffect(() => { if (fading) group.current?.to({ opacity: 0, duration: GLOW_FADE_MS / 1000 }); }, [fading]);
  const px = 1 / zoom;
  // Three strokes, wide and faint to thin and bright: a soft light without a blur, which phones cannot draw in time.
  const light = [[16, 0.16], [9, 0.28], [2.5, 0.95]] as const;
  const common = { stroke: BLUE, listening: false, perfectDrawEnabled: false, shadowForStrokeEnabled: false, lineJoin: 'round' as const, lineCap: 'round' as const };
  return (
    <Group ref={group} listening={false}>
      <Group ref={floors} listening={false}>
        {rooms.filter((r) => ids.has(r.id)).map((r) => (
          <Line key={r.id} points={r.points.flatMap((p) => [p.x, p.y])} closed fill={BLUE} opacity={0.3} listening={false} perfectDrawEnabled={false} />
        ))}
      </Group>
      {walls.filter((w) => ids.has(w.id)).flatMap((w) => light.map(([width, opacity]) => (
        <Line key={`${w.id}-${width}`} points={[w.start.x, w.start.y, w.end.x, w.end.y]} {...common} strokeWidth={w.thickness * (width > 3 ? 1 : 0.4) + width * px} opacity={opacity} />
      )))}
      {openings.filter((o) => ids.has(o.id)).flatMap((o) => {
        const w = walls.find((x) => x.id === o.wallId);
        if (!w) return [];
        const len = Math.hypot(w.end.x - w.start.x, w.end.y - w.start.y) || 1, half = o.width / 2 / len;
        const at = (u: number) => [w.start.x + (w.end.x - w.start.x) * u, w.start.y + (w.end.y - w.start.y) * u];
        return light.map(([width, opacity]) => (
          <Line key={`${o.id}-${width}`} points={[...at(o.offset - half), ...at(o.offset + half)]} {...common} strokeWidth={w.thickness * 0.5 + width * px} opacity={opacity} />
        ));
      })}
      {furniture.filter((f) => ids.has(f.id)).flatMap((f) => light.map(([width, opacity]) => (
        <Rect key={`${f.id}-${width}`} x={f.position.x} y={f.position.y} rotation={f.rotation} offsetX={f.width / 2} offsetY={f.depth / 2}
          width={f.width} height={f.depth} cornerRadius={6} {...common} strokeWidth={width * px} opacity={opacity} />
      )))}
    </Group>
  );
}
