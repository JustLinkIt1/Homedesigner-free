import { useMemo } from 'react';
import { Group, Line, Text, Rect } from 'react-konva';
import { useDesign } from '../../store/designStore';
import { dist, midpoint, boundsOf } from '../../lib/geometry';
import { formatLength, type Units } from '../../lib/units';
import { useTheme, canvasColors } from '../../lib/theme';
import { buildOpeningTags, openingKey } from '../../lib/planSchedule';
import type { Opening, Point, Wall } from '../../types';

/**
 * Architectural dimension annotations drawn over the 2D plan.
 *
 * Rendered INSIDE Canvas2D's transformed <Layer>, so all coordinates here are
 * in world space (cm). Sizes that should stay visually constant while zooming
 * (offsets, tick lengths, text) are divided by `zoom` so a screen-space "px"
 * value maps to the right number of cm at the current scale.
 */


interface Props {
  zoom: number;
  /** When set, per-wall length labels become clickable to type an exact length. */
  onEditWall?: (wallId: string) => void;
}

export default function DimensionsLayer({ zoom, onEditWall }: Props) {
  const walls = useDesign((s) => s.walls);
  const rooms = useDesign((s) => s.rooms);
  const units = useDesign((s) => s.units);

  // Screen-space sizes expressed in cm at the current zoom.
  const px = (n: number) => n / zoom;

  // Building bounds — used to centre dimension lines and to skip per-wall
  // dimensions that merely duplicate the overall building dimension.
  const bounds = useMemo(() => {
    const pts = walls.flatMap((w) => [w.start, w.end]);
    if (pts.length === 0) return null;
    return boundsOf(pts);
  }, [walls]);

  if (walls.length === 0 && rooms.length === 0) return null;

  // Interactive only enables the small clickable wall labels; every decorative
  // shape stays listening={false} so clicks still fall through to the walls.
  return (
    <Group listening={!!onEditWall}>
      {/* Per-wall dimensions (skips perimeter walls that duplicate the overall,
          and walls too short to label legibly at the current zoom). */}
      {bounds &&
        walls.map((w) => {
          if (dist(w.start, w.end) * zoom < 30) return null;
          if (isPerimeterDuplicate(w, bounds)) return null;
          return (
            <WallDimension key={w.id} wall={w} px={px} units={units} onEdit={onEditWall} />
          );
        })}

      {/* Running dimensions along each side, broken where a cross wall meets it. */}
      <ChainDimensions walls={walls} px={px} zoom={zoom} units={units} />

      {/* Building overall dimensions (top + left exterior) */}
      <OverallDimension walls={walls} px={px} units={units} />

      {/* Door and window tags (D1, W1 ...), matching the schedule in the PDF. */}
      <OpeningTags walls={walls} px={px} zoom={zoom} />
    </Group>
  );
}

/** True when an axis-aligned wall runs along an outer edge for ~the full extent
 *  (so its length already shows in the overall building dimension). */
function isPerimeterDuplicate(
  w: Wall,
  bounds: { min: Point; max: Point },
): boolean {
  const tol = 6; // cm
  const fullW = bounds.max.x - bounds.min.x;
  const fullH = bounds.max.y - bounds.min.y;
  const horiz = Math.abs(w.start.y - w.end.y) < tol;
  const vert = Math.abs(w.start.x - w.end.x) < tol;
  const span = (a: number, b: number) => Math.abs(a - b);
  if (horiz && (near(w.start.y, bounds.min.y, tol) || near(w.start.y, bounds.max.y, tol))) {
    return span(w.start.x, w.end.x) > fullW * 0.92;
  }
  if (vert && (near(w.start.x, bounds.min.x, tol) || near(w.start.x, bounds.max.x, tol))) {
    return span(w.start.y, w.end.y) > fullH * 0.92;
  }
  return false;
}

const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

/**
 * A rounded plate carrying a length, sized to its own text.
 *
 * Shared with the selected-item distance guides in Canvas2D so the plan's two
 * annotation systems can't drift into two different-looking labels. Sizes are
 * passed in already converted to world units by the caller's `px()`.
 */
export function DimensionPlate({
  label,
  fontSize,
  padding,
  fill,
  stroke,
  strokeWidth,
  textColor,
  children,
}: {
  label: string;
  fontSize: number;
  padding: number;
  fill: string;
  stroke: string;
  strokeWidth: number;
  textColor: string;
  /** Optional interactive <Text> replacement (the wall labels are clickable). */
  children?: (geom: { width: number; height: number }) => React.ReactNode;
}) {
  const width = padding + label.length * fontSize * 0.56;
  const height = fontSize + padding * 0.72;
  return (
    <>
      <Rect
        x={-width / 2}
        y={-height / 2}
        width={width}
        height={height}
        cornerRadius={height / 2}
        fill={fill}
        stroke={stroke}
        strokeWidth={strokeWidth}
        listening={false}
      />
      {children ? children({ width, height }) : (
        <Text
          x={-width / 2}
          y={-fontSize / 2}
          text={label}
          fontSize={fontSize}
          fontStyle="bold"
          fill={textColor}
          width={width}
          align="center"
          listening={false}
        />
      )}
    </>
  );
}

/** A small length label centered on a single interior wall. */
function WallDimension({
  wall,
  px,
  units,
  onEdit,
}: {
  wall: Wall;
  px: (n: number) => number;
  units: Units;
  onEdit?: (wallId: string) => void;
}) {
  // Themed inks (legible on the light or dark canvas).
  const C = canvasColors(useTheme((t) => t.theme));
  const TEXT_COLOR = C.dimensionText;
  const PLATE_FILL = C.dimensionPlate;
  const PLATE_STROKE = C.dimensionPlateStroke;
  const a = wall.start;
  const b = wall.end;
  const len = dist(a, b);
  if (len < 1) return null;

  const dx = (b.x - a.x) / len;
  const dy = (b.y - a.y) / len;

  // Inline label centered ON the wall (no offset dimension line): the old
  // offset pushed interior-wall numbers into the neighbouring room, over its
  // name and furniture. A small rounded plate keeps the number legible over
  // any floor fill; click-to-edit is preserved. Perimeter lengths still read
  // cleanly from the overall building dimensions.
  let rot = (Math.atan2(dy, dx) * 180) / Math.PI;
  if (rot > 90 || rot < -90) rot += 180; // keep text from being upside-down
  const lc = midpoint(a, b);
  const fs = px(11.5);
  const label = formatLength(len, units);

  return (
    <Group x={lc.x} y={lc.y} rotation={rot}>
      <DimensionPlate
        label={label}
        fontSize={fs}
        padding={px(7)}
        fill={PLATE_FILL}
        stroke={PLATE_STROKE}
        strokeWidth={px(0.6)}
        textColor={TEXT_COLOR}
      >
        {({ width }) => (
          <Text
            x={-width / 2}
            y={-fs / 2}
            text={label}
            fontSize={fs}
            fontStyle="bold"
            fill={TEXT_COLOR}
            width={width}
            align="center"
            listening={!!onEdit}
            // 20px of slop in every direction made this plate a ~40px-wider
            // target than it looks, and it sits at the wall midpoint — exactly
            // where a centred door is. A tester aiming at a door kept opening
            // the wall-length editor instead. 6px keeps the plate comfortably
            // tappable without claiming the door's pixels.
            hitStrokeWidth={px(6)}
            onMouseEnter={(e) => {
              const st = e.target.getStage();
              if (st) st.container().style.cursor = 'text';
            }}
            onMouseLeave={(e) => {
              const st = e.target.getStage();
              if (st) st.container().style.cursor = 'default';
            }}
            onClick={(e) => {
              if (!onEdit) return;
              e.cancelBubble = true;
              onEdit(wall.id);
            }}
            onTap={(e) => {
              if (!onEdit) return;
              e.cancelBubble = true;
              onEdit(wall.id);
            }}
          />
        )}
      </DimensionPlate>
    </Group>
  );
}

/** Exterior overall width (top) and height (left) for the whole building. */
function OverallDimension({ walls, px, units }: { walls: Wall[]; px: (n: number) => number; units: Units }) {
  const OVERALL_COLOR = canvasColors(useTheme((t) => t.theme)).dimensionOverall;
  if (walls.length === 0) return null;
  const pts = walls.flatMap((w) => [w.start, w.end]);
  const { min, max } = boundsOf(pts);
  const w = max.x - min.x;
  const h = max.y - min.y;
  if (w < 1 && h < 1) return null;

  const gap = px(48); // sit well outside per-wall dimensions
  const tick = px(7);
  const fs = px(13);

  const topY = min.y - gap;
  const leftX = min.x - gap;

  // Witness lines connecting the plan extents to the overall dimension lines.
  const witness = (x1: number, y1: number, x2: number, y2: number) => (
    <Line points={[x1, y1, x2, y2]} stroke={OVERALL_COLOR} strokeWidth={px(0.7)} />
  );
  const tickAt = (x: number, y: number) => (
    <Line points={[x - tick, y - tick, x + tick, y + tick]} stroke={OVERALL_COLOR} strokeWidth={px(1.1)} />
  );

  return (
    <Group listening={false}>
      {/* top: overall width */}
      {witness(min.x, min.y, min.x, topY - tick)}
      {witness(max.x, min.y, max.x, topY - tick)}
      <Line points={[min.x, topY, max.x, topY]} stroke={OVERALL_COLOR} strokeWidth={px(1.1)} />
      {tickAt(min.x, topY)}
      {tickAt(max.x, topY)}
      <Text
        x={(min.x + max.x) / 2}
        y={topY - px(4)}
        text={formatLength(w, units)}
        fontSize={fs}
        fill={OVERALL_COLOR}
        fontStyle="bold"
        offsetX={px(34)}
        offsetY={fs + px(4)}
        width={px(68)}
        align="center"
      />
      {/* left: overall height */}
      {witness(min.x, min.y, leftX - tick, min.y)}
      {witness(min.x, max.y, leftX - tick, max.y)}
      <Line points={[leftX, min.y, leftX, max.y]} stroke={OVERALL_COLOR} strokeWidth={px(1.1)} />
      {tickAt(leftX, min.y)}
      {tickAt(leftX, max.y)}
      <Text
        x={leftX - px(4)}
        y={(min.y + max.y) / 2}
        text={formatLength(h, units)}
        fontSize={fs}
        fill={OVERALL_COLOR}
        fontStyle="bold"
        rotation={-90}
        offsetX={px(34)}
        offsetY={fs + px(4)}
        width={px(68)}
        align="center"
      />
    </Group>
  );
}

const isStructural = (w: Wall) => w.kind !== 'fence';

/**
 * Running ("chain") dimensions on all four sides of the building: one line per
 * side, ticked wherever a wall end lies on that side, with each segment's
 * length. This is what turns the plan into something a builder can set out
 * from. Top and left sit inside the overall dimension; a side with nothing to
 * break it up is left to the overall figure (top, left) or shown whole.
 */
function ChainDimensions({ walls, px, zoom, units }: { walls: Wall[]; px: (n: number) => number; zoom: number; units: Units }) {
  const COLOR = canvasColors(useTheme((t) => t.theme)).dimensionOverall;
  const chains = useMemo(() => {
    const solid = walls.filter(isStructural);
    if (solid.length === 0) return null;
    const pts = solid.flatMap((w) => [w.start, w.end]);
    const { min, max } = boundsOf(pts);
    if (max.x - min.x < 1 || max.y - min.y < 1) return null;
    const tol = 6;
    // Positions along a side: every wall end lying on it, merged within 3 cm.
    const stops = (onSide: (p: Point) => boolean, along: (p: Point) => number, lo: number, hi: number) => {
      const raw = [lo, hi, ...pts.filter(onSide).map(along)].sort((a, b) => a - b);
      const out: number[] = [];
      for (const v of raw) if (out.length === 0 || v - out[out.length - 1] > 3) out.push(v);
      return out;
    };
    // The lines themselves sit outside everything drawn, railings and fences
    // included, so a balcony does not end up under its own dimensions.
    const outer = boundsOf(walls.flatMap((w) => [w.start, w.end]));
    return {
      min, max, outer,
      top: stops((p) => Math.abs(p.y - min.y) <= tol, (p) => p.x, min.x, max.x),
      bottom: stops((p) => Math.abs(p.y - max.y) <= tol, (p) => p.x, min.x, max.x),
      left: stops((p) => Math.abs(p.x - min.x) <= tol, (p) => p.y, min.y, max.y),
      right: stops((p) => Math.abs(p.x - max.x) <= tol, (p) => p.y, min.y, max.y),
    };
  }, [walls]);
  if (!chains) return null;

  const { min, max, outer } = chains;
  const gap = px(24);
  const tick = px(5);
  const fs = px(11);
  const labelW = px(64);

  const side = (stopsAt: number[], horizontal: boolean, line: number, outward: 1 | -1, always: boolean) => {
    if (stopsAt.length < 2 || (!always && stopsAt.length < 3)) return null;
    const P = (v: number): [number, number] => (horizontal ? [v, line] : [line, v]);
    const edge = horizontal ? (outward < 0 ? min.y : max.y) : (outward < 0 ? min.x : max.x);
    const [x0, y0] = P(stopsAt[0]);
    const [x1, y1] = P(stopsAt[stopsAt.length - 1]);
    return (
      <Group>
        <Line points={[x0, y0, x1, y1]} stroke={COLOR} strokeWidth={px(0.9)} />
        {stopsAt.map((v) => {
          const [x, y] = P(v);
          // Witness line from the building to just past the chain, and a tick.
          const w0 = edge + outward * px(5);
          const w1 = line + outward * px(5);
          return (
            <Group key={v}>
              <Line points={horizontal ? [x, w0, x, w1] : [w0, y, w1, y]} stroke={COLOR} strokeWidth={px(0.6)} />
              <Line points={[x - tick, y + tick, x + tick, y - tick]} stroke={COLOR} strokeWidth={px(1)} />
            </Group>
          );
        })}
        {stopsAt.slice(1).map((v, i) => {
          const a = stopsAt[i];
          if ((v - a) * zoom < 38) return null; // no room for a legible figure
          const [x, y] = P((a + v) / 2);
          return (
            <Text
              key={`${a}-${v}`}
              x={x}
              y={y}
              text={formatLength(v - a, units)}
              fontSize={fs}
              fontStyle="bold"
              fill={COLOR}
              rotation={horizontal ? 0 : -90}
              width={labelW}
              align="center"
              offsetX={labelW / 2}
              offsetY={outward < 0 ? fs + px(3) : -px(3)}
            />
          );
        })}
      </Group>
    );
  };

  return (
    <Group listening={false}>
      {side(chains.top, true, outer.min.y - gap, -1, false)}
      {side(chains.bottom, true, outer.max.y + gap, 1, true)}
      {side(chains.left, false, outer.min.x - gap, -1, false)}
      {side(chains.right, false, outer.max.x + gap, 1, true)}
    </Group>
  );
}

/** D1 / W1 tags beside each door and window, on the side facing out of the building. */
function OpeningTags({ walls, px, zoom }: { walls: Wall[]; px: (n: number) => number; zoom: number }) {
  const C = canvasColors(useTheme((t) => t.theme));
  const openings = useDesign((s) => s.openings);
  const floors = useDesign((s) => s.floors);
  const floorGeom = useDesign((s) => s.floorGeom);
  const activeFloorId = useDesign((s) => s.activeFloorId);

  const tags = useMemo(() => {
    // The active storey's live openings stand in for its stored copy, so a door
    // added a moment ago is tagged at once.
    const geom = activeFloorId && floorGeom[activeFloorId]
      ? { ...floorGeom, [activeFloorId]: { ...floorGeom[activeFloorId], openings } }
      : floorGeom;
    return buildOpeningTags(floors, geom);
  }, [floors, floorGeom, activeFloorId, openings]);

  const centre = useMemo(() => {
    const pts = walls.filter(isStructural).flatMap((w) => [w.start, w.end]);
    if (pts.length === 0) return null;
    const { min, max } = boundsOf(pts);
    return { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2 };
  }, [walls]);
  if (!centre || openings.length === 0) return null;

  const byId = new Map(walls.map((w) => [w.id, w]));
  const fs = px(10);
  return (
    <Group listening={false}>
      {openings.map((o: Opening) => {
        const w = byId.get(o.wallId);
        const tag = tags.get(openingKey(o));
        if (!w || !tag || o.width * zoom < 16) return null;
        const len = dist(w.start, w.end);
        if (len < 1) return null;
        const ux = (w.end.x - w.start.x) / len;
        const uy = (w.end.y - w.start.y) / len;
        const p = { x: w.start.x + (w.end.x - w.start.x) * o.offset, y: w.start.y + (w.end.y - w.start.y) * o.offset };
        // Put the tag on the side of the wall facing away from the middle of the house.
        let nx = -uy;
        let ny = ux;
        if (nx * (p.x - centre.x) + ny * (p.y - centre.y) < 0) { nx = -nx; ny = -ny; }
        const off = w.thickness / 2 + px(11);
        return (
          <Group key={o.id} x={p.x + nx * off} y={p.y + ny * off}>
            <DimensionPlate
              label={tag}
              fontSize={fs}
              padding={px(8)}
              fill={C.dimensionPlate}
              stroke={C.dimensionOverall}
              strokeWidth={px(0.8)}
              textColor={C.dimensionOverall}
            />
          </Group>
        );
      })}
    </Group>
  );
}
