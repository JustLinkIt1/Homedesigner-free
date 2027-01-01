import { shownWalls } from '../../lib/wallWork';
import { useMemo } from 'react';
import { Group, Line, Text, Rect } from 'react-konva';
import { useDesign } from '../../store/designStore';
import { dist, boundsOf } from '../../lib/geometry';
import { formatLength, type Units } from '../../lib/units';
import { useCanvasColors } from './useCanvasColors';
import { buildOpeningTags, openingKey } from '../../lib/planSchedule';
import type { Point, Wall } from '../../types';
import {
  boxAround, hitsAny, turnedBox, chainStops, chainShown, type Box,
  CHAIN_GAP, CHAIN_TICK, CHAIN_FS, CHAIN_MIN_SEGMENT, OVERALL_GAP, OVERALL_TICK, OVERALL_FS,
} from './annotationLayout';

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
  /** Where the room name plates are, so tags and wall lengths keep off them. */
  labelBoxes?: Box[];
}

const NO_BOXES: Box[] = [];

export default function DimensionsLayer({ zoom, onEditWall, labelBoxes = NO_BOXES }: Props) {
  const walls = useDesign((s) => shownWalls(s.walls, s.workView));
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

  const tags = useOpeningTagLayout(walls, zoom, labelBoxes);

  // Where each wall's length goes: the middle of the wall, or slid along it to
  // get clear of a room name, a tag or another length. A wall with no clear
  // spot goes without at this zoom rather than print over something.
  const lengths = useMemo(() => {
    if (!bounds) return [];
    const solid = walls.filter(isStructural).flatMap((w) => [w.start, w.end]);
    const shell = solid.length ? boundsOf(solid) : null;
    const taken: Box[] = [...labelBoxes, ...tags.map((t) => t.box)];
    const out: { wall: Wall; at: Point }[] = [];
    for (const w of walls) {
      const len = dist(w.start, w.end);
      if (len * zoom < 30) continue; // too short to label legibly
      // Outside walls are measured by the running and overall dimensions.
      if (isPerimeterDuplicate(w, bounds) || (shell && isStructural(w) && isOnShell(w, shell))) continue;
      const label = formatLength(len, units);
      const { width, height } = plateSize(label, WALL_FS / zoom, WALL_PAD / zoom);
      const rot = wallTextAngle(w);
      for (const t of [0.5, 0.36, 0.64, 0.24, 0.76]) {
        if (t !== 0.5 && Math.min(t, 1 - t) * len < width / 2 + 4 / zoom) continue;
        const at = { x: w.start.x + (w.end.x - w.start.x) * t, y: w.start.y + (w.end.y - w.start.y) * t };
        const box = turnedBox(at.x, at.y, width, height, rot);
        if (hitsAny(box, taken, 1 / zoom)) continue;
        taken.push(box);
        out.push({ wall: w, at });
        break;
      }
    }
    return out;
  }, [walls, bounds, zoom, units, labelBoxes, tags]);

  if (walls.length === 0 && rooms.length === 0) return null;

  // Interactive only enables the small clickable wall labels; every decorative
  // shape stays listening={false} so clicks still fall through to the walls.
  return (
    <Group listening={!!onEditWall}>
      {/* Inside-wall lengths, placed clear of room names and tags. */}
      {lengths.map(({ wall, at }) => (
        <WallDimension key={wall.id} wall={wall} at={at} px={px} units={units} onEdit={onEditWall} />
      ))}

      {/* Running dimensions along each side, broken where a cross wall meets it. */}
      <ChainDimensions walls={walls} px={px} zoom={zoom} units={units} />

      {/* Building overall dimensions (top + left exterior) */}
      <OverallDimension walls={walls} px={px} units={units} />

      {/* Door and window tags (D1, W1 ...), matching the schedule in the PDF. */}
      <OpeningTags tags={tags} px={px} />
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

/** True when a straight wall lies along one of the building's four outer sides. */
function isOnShell(w: Wall, shell: { min: Point; max: Point }): boolean {
  const tol = 6; // cm
  if (near(w.start.y, w.end.y, tol)) return near(w.start.y, shell.min.y, tol) || near(w.start.y, shell.max.y, tol);
  if (near(w.start.x, w.end.x, tol)) return near(w.start.x, shell.min.x, tol) || near(w.start.x, shell.max.x, tol);
  return false;
}

// Wall-length plate, screen px.
const WALL_FS = 11.5;
const WALL_PAD = 7;
// Door / window tag plate, screen px.
const TAG_FS = 10;
const TAG_PAD = 8;

/** The size DimensionPlate gives a label; shared so layout and drawing agree. */
const plateSize = (label: string, fontSize: number, padding: number) => ({
  width: padding + label.length * fontSize * 0.56,
  height: fontSize + padding * 0.72,
});

/** Angle for text along a wall, never upside-down. */
function wallTextAngle(w: Wall): number {
  let rot = (Math.atan2(w.end.y - w.start.y, w.end.x - w.start.x) * 180) / Math.PI;
  if (rot > 90 || rot < -90) rot += 180;
  return rot;
}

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
  const { width, height } = plateSize(label, fontSize, padding);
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
  at,
  px,
  units,
  onEdit,
}: {
  wall: Wall;
  /** Where on the wall the plate sits (chosen clear of other labels). */
  at: Point;
  px: (n: number) => number;
  units: Units;
  onEdit?: (wallId: string) => void;
}) {
  // Themed inks (legible on the light or dark canvas).
  const C = useCanvasColors();
  const TEXT_COLOR = C.dimensionText;
  const PLATE_FILL = C.dimensionPlate;
  const PLATE_STROKE = C.dimensionPlateStroke;
  const a = wall.start;
  const b = wall.end;
  const len = dist(a, b);
  if (len < 1) return null;

  // Inline label centered ON the wall (no offset dimension line): the old
  // offset pushed interior-wall numbers into the neighbouring room, over its
  // name and furniture. A small rounded plate keeps the number legible over
  // any floor fill; click-to-edit is preserved. Perimeter lengths still read
  // cleanly from the overall building dimensions.
  const rot = wallTextAngle(wall);
  const lc = at;
  const fs = px(WALL_FS);
  const label = formatLength(len, units);

  return (
    <Group x={lc.x} y={lc.y} rotation={rot}>
      <DimensionPlate
        label={label}
        fontSize={fs}
        padding={px(WALL_PAD)}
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
  const OVERALL_COLOR = useCanvasColors().dimensionOverall;
  if (walls.length === 0) return null;
  const pts = walls.flatMap((w) => [w.start, w.end]);
  const { min, max } = boundsOf(pts);
  const w = max.x - min.x;
  const h = max.y - min.y;
  if (w < 1 && h < 1) return null;

  const gap = px(OVERALL_GAP); // outside the running dimensions
  const tick = px(OVERALL_TICK);
  const fs = px(OVERALL_FS);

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
  const COLOR = useCanvasColors().dimensionOverall;
  const chains = useMemo(() => chainStops(walls), [walls]);
  if (!chains) return null;

  const { min, max, outer } = chains;
  const gap = px(CHAIN_GAP);
  const tick = px(CHAIN_TICK);
  const fs = px(CHAIN_FS);
  const labelW = px(64);

  const side = (stopsAt: number[], horizontal: boolean, line: number, outward: 1 | -1, always: boolean) => {
    if (!chainShown(stopsAt, always)) return null;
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
          if ((v - a) * zoom < CHAIN_MIN_SEGMENT) return null; // no room for a legible figure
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

interface PlacedTag { id: string; tag: string; x: number; y: number; box: Box }

/**
 * D1 / W1 tags beside each door and window. A tag goes on the side of the wall
 * facing out of the building; if a room name is there it tries the other side,
 * then either end of the opening, before settling for the first spot.
 */
function useOpeningTagLayout(walls: Wall[], zoom: number, labelBoxes: Box[]): PlacedTag[] {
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

  return useMemo(() => {
    const pts = walls.filter(isStructural).flatMap((w) => [w.start, w.end]);
    if (pts.length === 0 || openings.length === 0) return [];
    const { min, max } = boundsOf(pts);
    const centre = { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2 };
    const byId = new Map(walls.map((w) => [w.id, w]));
    const px = (n: number) => n / zoom;
    const taken: Box[] = [...labelBoxes];
    const out: PlacedTag[] = [];
    for (const o of openings) {
      const w = byId.get(o.wallId);
      const tag = tags.get(openingKey(o));
      if (!w || !tag || o.width * zoom < 16) continue;
      const len = dist(w.start, w.end);
      if (len < 1) continue;
      const ux = (w.end.x - w.start.x) / len;
      const uy = (w.end.y - w.start.y) / len;
      const along = o.offset * len;
      const p = { x: w.start.x + ux * along, y: w.start.y + uy * along };
      // Outward = the side of the wall facing away from the middle of the house.
      let nx = -uy;
      let ny = ux;
      if (nx * (p.x - centre.x) + ny * (p.y - centre.y) < 0) { nx = -nx; ny = -ny; }
      const { width, height } = plateSize(tag, px(TAG_FS), px(TAG_PAD));
      const off = w.thickness / 2 + px(11);
      const slide = o.width / 2 + width / 2 + px(3);
      const spots: [number, number][] = [[1, 0], [-1, 0], [1, slide], [1, -slide], [-1, slide], [-1, -slide]];
      let placed: { x: number; y: number; box: Box } | null = null;
      for (const [sideways, shift] of spots) {
        if (shift !== 0 && (along + shift < width / 2 || along + shift > len - width / 2)) continue;
        const x = p.x + ux * shift + nx * off * sideways;
        const y = p.y + uy * shift + ny * off * sideways;
        const box = boxAround(x, y, width, height);
        if (!placed) placed = { x, y, box }; // the usual spot, kept if nothing is clear
        if (hitsAny(box, taken, px(1))) continue;
        placed = { x, y, box };
        break;
      }
      if (!placed) continue;
      taken.push(placed.box);
      out.push({ id: o.id, tag, ...placed });
    }
    return out;
  }, [walls, openings, tags, zoom, labelBoxes]);
}

function OpeningTags({ tags, px }: { tags: PlacedTag[]; px: (n: number) => number }) {
  const C = useCanvasColors();
  if (tags.length === 0) return null;
  return (
    <Group listening={false}>
      {tags.map((t) => (
        <Group key={t.id} x={t.x} y={t.y}>
          <DimensionPlate
            label={t.tag}
            fontSize={px(TAG_FS)}
            padding={px(TAG_PAD)}
            fill={C.dimensionPlate}
            stroke={C.dimensionOverall}
            strokeWidth={px(0.8)}
            textColor={C.dimensionOverall}
          />
        </Group>
      ))}
    </Group>
  );
}
