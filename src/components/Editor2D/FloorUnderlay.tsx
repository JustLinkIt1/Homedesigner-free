// "Show the floor below" (1.22.59), visible half: the walls of the storey
// underneath the one being edited, drawn as a faint ghost so an upper floor
// can be lined up on the one below.
//
// Reference only, never editable: the whole thing is ONE non-listening Konva
// Shape (no per-wall nodes, shadows, filters or hit graph), so it cannot be
// tapped, selected or dragged and costs a single path fill on weak phones.
// Wall bodies are the same true-mitered polygons the editor draws for the
// active floor, filled translucent in one pass (so joints never double up),
// with a cased, dashed centre-line on top: "dashed + pale" is the plan convention for
// "something on another level", and it stays readable over a traced
// background image where a pale fill alone would wash out.
import { memo, useMemo } from 'react';
import { Shape } from 'react-konva';
import type Konva from 'konva';
import type { Wall } from '../../types';
import { computeWallPolygons } from '../../lib/wallGeometry';
import { isFence } from '../../lib/fence';

interface Props {
  walls: readonly Wall[];
  /** Translucent wall-body fill. */
  fill: string;
  /** Dashed centre-line ink. */
  line: string;
  /** Solid casing under the dashes, for contrast over room floor textures. */
  halo: string;
}

/** Flat [x0, y0, x1, y1, ...] rings, all wound the same way so a single
 *  nonzero fill never punches a hole where two bodies overlap. */
function bodyRings(walls: readonly Wall[]): number[][] {
  const solid = walls.filter((w) => !isFence(w));
  const polys = computeWallPolygons(solid as Wall[]);
  const rings: number[][] = [];
  for (const w of solid) {
    const poly = polys.get(w.id);
    if (!poly || poly.length < 3) continue;
    let area = 0;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      area += a.x * b.y - b.x * a.y;
    }
    const pts = area < 0 ? [...poly].reverse() : poly;
    rings.push(pts.flatMap((p) => [p.x, p.y]));
  }
  return rings;
}

function FloorUnderlay({ walls, fill, line, halo }: Props) {
  const rings = useMemo(() => bodyRings(walls), [walls]);
  if (walls.length === 0) return null;
  return (
    <Shape
      name="floor-underlay"
      listening={false}
      perfectDrawEnabled={false}
      shadowForStrokeEnabled={false}
      sceneFunc={(context: Konva.Context, shape: Konva.Shape) => {
        const ctx = context._context;
        // Screen-constant line weights without re-rendering React on zoom.
        const px = 1 / (shape.getAbsoluteScale().x || 1);
        ctx.beginPath();
        for (const r of rings) {
          ctx.moveTo(r[0], r[1]);
          for (let i = 2; i < r.length; i += 2) ctx.lineTo(r[i], r[i + 1]);
          ctx.closePath();
        }
        ctx.fillStyle = fill;
        ctx.fill('nonzero');

        ctx.beginPath();
        for (const w of walls) {
          ctx.moveTo(w.start.x, w.start.y);
          ctx.lineTo(w.end.x, w.end.y);
        }
        ctx.lineCap = 'butt';
        // Casing first, then the dashes on the same path: the ghost now sits
        // on top of this floor's room fills, and one grey cannot contrast with
        // both dark oak and white tile. A pale casing under a darker dash (the
        // reverse in dark theme) reads on any floor and vanishes on bare canvas.
        ctx.strokeStyle = halo;
        ctx.lineWidth = 3.5 * px;
        ctx.stroke();
        ctx.strokeStyle = line;
        ctx.lineWidth = 1.5 * px;
        ctx.setLineDash([7 * px, 5 * px]);
        ctx.stroke();
        ctx.setLineDash([]);
      }}
    />
  );
}

export default memo(FloorUnderlay);
